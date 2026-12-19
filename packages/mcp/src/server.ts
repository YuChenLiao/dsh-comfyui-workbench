import fs from 'node:fs'
import path from 'node:path'

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import type { StandaloneRuntime } from '@cwb/core'
import { WORKBENCH_LITE_SKILL_BODY, WORKBENCH_SKILL_BODY } from '@cwb/core/foundation'
import { mimeOfPath } from '@cwb/core/media'
import type { ToolSpec } from '@cwb/core/tools'

const MAX_PREVIEW_IMAGES = 2
const MAX_PREVIEW_BYTES = 2 * 1024 * 1024

export type McpToolset = 'full' | 'core' | 'lite'

const TOOLSET_NAMES: Record<Exclude<McpToolset, 'full'>, ReadonlySet<string>> = {
  core: new Set([
    'comfyui_doctor',
    'comfyui_workflow',
    'comfyui_run',
    'comfyui_runs',
    'comfyui_run_batch',
    'comfyui_rerun',
    'comfyui_workflow_edit',
    'comfyui_node_search',
  ]),
  lite: new Set([
    'comfyui_doctor',
    'comfyui_workflow',
    'comfyui_run',
    'comfyui_runs',
    'comfyui_rerun',
  ]),
}

export interface CreateWorkbenchMcpServerOptions {
  /** 服务器名称（默认 `comfyui-workbench-mcp`）。 */
  name?: string
  /** 服务器版本（默认取包版本）。 */
  version?: string
  /** 工具集档位：full（默认 15 工具）/ core（8 核心工具）/ lite（5 轻量工具 + 精简 instructions）。 */
  toolset?: McpToolset
  /** 是否在出图结果后附带轻量图片预览 content 块（默认 false）。 */
  imagePreview?: boolean
  /** 当前会话隔离键（供 SkillReadGate 区分不同连接会话）。 */
  sessionId?: string
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function resolvePackageVersion(): string {
  try {
    const pkgPath = new URL('../package.json', import.meta.url)
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version : '0.11.1'
  } catch {
    return '0.11.1'
  }
}

function buildImagePreviewBlocks(result: unknown): Array<{ type: 'image'; data: string; mimeType: string }> {
  if (!isPlainRecord(result) || !Array.isArray(result.artifacts)) return []
  const blocks: Array<{ type: 'image'; data: string; mimeType: string }> = []
  for (const item of result.artifacts) {
    if (blocks.length >= MAX_PREVIEW_IMAGES) break
    const filePath = isPlainRecord(item) && typeof item.path === 'string'
      ? item.path
      : (typeof item === 'string' ? item : '')
    if (filePath === '' || !fs.existsSync(filePath)) continue
    const mimeType = mimeOfPath(filePath)
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) continue
    try {
      const stat = fs.statSync(filePath)
      if (stat.size <= 0 || stat.size > MAX_PREVIEW_BYTES) continue
      const data = fs.readFileSync(filePath).toString('base64')
      blocks.push({ type: 'image', data, mimeType })
    } catch {
      // skip unreadable preview file
    }
  }
  return blocks
}

/**
 * 基于 `StandaloneRuntime` 构造标准 MCP `Server`：
 * - 1:1 透传全套核心工具的 JSON Schema；
 * - 桥接 `onProgress` → `notifications/progress` 与取消信号 `AbortSignal`；
 * - 暴露 `cwb://skill/workbench` 与 `cwb://workflow/{id}/skill` 资源。
 */
export function createWorkbenchMcpServer(
  runtime: StandaloneRuntime,
  options: CreateWorkbenchMcpServerOptions = {},
): Server {
  const serverName = options.name ?? 'comfyui-workbench-mcp'
  const serverVersion = options.version ?? resolvePackageVersion()
  const toolset: McpToolset = options.toolset ?? 'full'
  const imagePreview = options.imagePreview === true
  const defaultSessionId = options.sessionId ?? 'mcp-default'

  const allowedSet = toolset === 'full' ? undefined : TOOLSET_NAMES[toolset]
  const exposedTools = allowedSet === undefined
    ? runtime.tools
    : runtime.tools.filter(tool => allowedSet.has(tool.name))
  const toolMap = new Map<string, ToolSpec>(exposedTools.map(tool => [tool.name, tool]))
  const instructions = toolset === 'lite' ? WORKBENCH_LITE_SKILL_BODY : WORKBENCH_SKILL_BODY

  const server = new Server(
    { name: serverName, version: serverVersion },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
      instructions,
    },
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: exposedTools.map(tool => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.parameters as {
        type: 'object'
        properties?: Record<string, object>
        required?: string[]
        [key: string]: unknown
      },
      ...(tool.outputSchema === undefined
        ? {}
        : {
          outputSchema: tool.outputSchema as {
            type: 'object'
            properties?: Record<string, object>
            required?: string[]
            [key: string]: unknown
          },
        }),
    })),
  }))

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const tool = toolMap.get(request.params.name)
    if (tool === undefined) {
      throw new McpError(ErrorCode.MethodNotFound, `未知工具：${request.params.name}`)
    }

    const args = isPlainRecord(request.params.arguments) ? request.params.arguments : {}
    const progressToken = request.params._meta?.progressToken ?? extra._meta?.progressToken
    const sessionId = extra.sessionId ?? defaultSessionId

    const result = await tool.execute(args, {
      sessionId,
      signal: extra.signal,
      outputDir: runtime.outputDir,
      ...(progressToken === undefined
        ? {}
        : {
          onProgress: tick => {
            void extra.sendNotification({
              method: 'notifications/progress',
              params: {
                progressToken,
                progress: tick.value,
                ...(tick.max > 0 ? { total: tick.max } : {}),
                ...(tick.node !== undefined ? { message: `node ${tick.node}` } : {}),
              },
            }).catch(() => {})
          },
        }),
    })

    const isError = isPlainRecord(result) && result.ok === false
    const text = JSON.stringify(result)
    const content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = [
      { type: 'text', text },
      ...(imagePreview && !isError ? buildImagePreviewBlocks(result) : []),
    ]

    return {
      content,
      ...(isPlainRecord(result) ? { structuredContent: result } : {}),
      ...(isError ? { isError: true } : {}),
    }
  })

  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    const resources: Array<{
      uri: string
      name: string
      description?: string
      mimeType?: string
    }> = [
      {
        uri: 'cwb://skill/workbench',
        name: 'ComfyUI 工作台核心指南',
        description: 'WorkBench 操作规范、参数绑定、模板与素材排障指南',
        mimeType: 'text/markdown',
      },
    ]

    const listed = await runtime.driver.workflows.list()
    for (const entry of listed.entries) {
      if (entry.skill === undefined) continue
      const title = entry.meta?.title?.trim() || entry.id
      resources.push({
        uri: `cwb://workflow/${encodeURIComponent(entry.id)}/skill`,
        name: `${title} Skill`,
        description: entry.skill.summary || `工作流 ${entry.id} 的专属操作经验`,
        mimeType: 'text/markdown',
      })
    }

    return { resources }
  })

  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
    resourceTemplates: [
      {
        uriTemplate: 'cwb://workflow/{id}/skill',
        name: '工作流专属 Skill',
        description: '读取指定工作流模板的 <id>.skill.md 操作规范',
        mimeType: 'text/markdown',
      },
    ],
  }))

  server.setRequestHandler(ReadResourceRequestSchema, async request => {
    const uri = request.params.uri
    if (uri === 'cwb://skill/workbench') {
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: WORKBENCH_SKILL_BODY,
          },
        ],
      }
    }

    const match = /^cwb:\/\/workflow\/([^/]+)\/skill$/.exec(uri)
    if (match !== null) {
      const workflowId = decodeURIComponent(match[1] ?? '')
      const entry = runtime.driver.workflows.get(workflowId)
      if (entry === undefined) {
        throw new McpError(ErrorCode.InvalidParams, `找不到工作流：${workflowId}`)
      }
      if (entry.skill === undefined) {
        throw new McpError(ErrorCode.InvalidParams, `工作流 ${workflowId} 未附带专属 Skill`)
      }
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: entry.skill.content,
          },
        ],
      }
    }

    throw new McpError(ErrorCode.InvalidParams, `未知资源 URI：${path.posix.normalize(uri)}`)
  })

  return server
}
