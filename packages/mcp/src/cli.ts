#!/usr/bin/env node
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createStandaloneRuntime } from '@cwb/core'
import type { StandaloneRuntime } from '@cwb/core'
import { createWorkbenchMcpServer } from './server.js'
import type { McpToolset } from './server.js'

export interface CliOptions {
  transport: 'stdio' | 'http'
  host: string
  port: number
  token?: string
  comfyUrl?: string
  mode?: 'local' | 'cloud'
  cloudProfile?: string
  toolset: McpToolset
  imagePreview: boolean
  configPath?: string
  showVersion: boolean
  showHelp: boolean
}

function parseToolset(raw: string | undefined): McpToolset {
  if (raw === undefined || raw.trim() === '') return 'full'
  const val = raw.trim().toLowerCase()
  if (val === 'full' || val === 'core' || val === 'lite') return val
  throw new Error(`不支持的 toolset: ${raw}（仅支持 full | core | lite）`)
}

export function parseCliArgs(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): CliOptions {
  const opts: CliOptions = {
    transport: 'stdio',
    host: '127.0.0.1',
    port: 3188,
    toolset: parseToolset(env.CWB_MCP_TOOLSET),
    imagePreview: false,
    showVersion: false,
    showHelp: false,
    ...(typeof env.CWB_MCP_TOKEN === 'string' && env.CWB_MCP_TOKEN.trim() !== '' ? { token: env.CWB_MCP_TOKEN.trim() } : {}),
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--version' || arg === '-v') {
      opts.showVersion = true
    } else if (arg === '--help' || arg === '-h') {
      opts.showHelp = true
    } else if (arg === '--image-preview') {
      opts.imagePreview = true
    } else if (arg === '--transport') {
      const val = argv[++i]
      if (val !== 'stdio' && val !== 'http') throw new Error(`不支持的 --transport: ${String(val)}（仅支持 stdio | http）`)
      opts.transport = val
    } else if (arg === '--host') {
      opts.host = argv[++i] ?? '127.0.0.1'
    } else if (arg === '--port') {
      const raw = argv[++i]
      const port = Number.parseInt(String(raw ?? ''), 10)
      if (!Number.isFinite(port) || port < 0 || port > 65535) throw new Error(`无效端口号: ${String(raw)}`)
      opts.port = port
    } else if (arg === '--token') {
      opts.token = argv[++i] ?? ''
    } else if (arg === '--comfy-url') {
      opts.comfyUrl = argv[++i] ?? ''
    } else if (arg === '--mode') {
      const val = argv[++i]
      if (val !== 'local' && val !== 'cloud') throw new Error(`不支持的 --mode: ${String(val)}（仅支持 local | cloud）`)
      opts.mode = val
    } else if (arg === '--cloud-profile') {
      opts.cloudProfile = argv[++i] ?? ''
    } else if (arg === '--toolset') {
      opts.toolset = parseToolset(argv[++i])
    } else if (arg === '--config') {
      opts.configPath = argv[++i] ?? ''
    } else if (arg !== undefined && arg.startsWith('-')) {
      throw new Error(`未知参数：${arg}`)
    }
  }
  return opts
}

function readVersion(): string {
  try {
    const parsed = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version : '0.11.2'
  } catch {
    return '0.11.2'
  }
}

function printHelp(): void {
  process.stdout.write(
    [
      'comfyui-workbench-mcp — ComfyUI 工作台标准 MCP 服务（支持本地 ComfyUI 与托管云）',
      '',
      '用法:',
      '  comfyui-workbench-mcp [选项]',
      '',
      '选项:',
      '  --transport <stdio|http>  传输方式（默认 stdio）',
      '  --host <addr>             HTTP 绑定地址（默认 127.0.0.1）',
      '  --port <port>             HTTP 端口（默认 3188）',
      '  --token <secret>          HTTP Bearer 鉴权令牌（也可用 CWB_MCP_TOKEN）',
      '  --comfy-url <url>         覆盖本机 ComfyUI 地址',
      '  --mode <local|cloud>      强制运行模式（默认读取配置/激活的云档案）',
      '  --cloud-profile <id>      指定云端档案 ID（来自 ~/.dsh-comfyui-workbench/cloud-profiles.json）',
      '  --toolset <full|core|lite> 暴露的工具集档位（默认 full=15 工具；core=8；lite=5，亦可用 CWB_MCP_TOOLSET）',
      '  --image-preview           在出图结果附带轻量图片预览块',
      '  --config <path>           指定 config.json 路径',
      '  -v, --version             输出版本号',
      '  -h, --help                输出帮助',
      '',
    ].join('\n'),
  )
}

function redirectStdoutLogsToStderr(): void {
  const toStderr = (...args: unknown[]): void => {
    console.error(...args)
  }
  console.log = toStderr
  console.info = toStderr
  console.debug = toStderr
}

function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
}

function isAllowedOrigin(origin: string, reqHost: string | undefined): boolean {
  try {
    const parsed = new URL(origin)
    if (isLoopbackHost(parsed.hostname)) return true
    if (reqHost !== undefined && parsed.host === reqHost) return true
    return false
  } catch {
    return false
  }
}

function verifyBearerToken(authHeader: string | undefined, expected: string): boolean {
  if (typeof authHeader !== 'string') return false
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  if (match === null) return false
  const actualBuf = Buffer.from(match[1] ?? '', 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  if (actualBuf.length !== expectedBuf.length) return false
  return crypto.timingSafeEqual(actualBuf, expectedBuf)
}

export async function startHttpMcpServer(
  runtime: StandaloneRuntime,
  options: { host: string; port: number; token?: string; imagePreview?: boolean; toolset?: McpToolset },
): Promise<{ url: string; port: number; close: () => Promise<void> }> {
  const sessions = new Map<string, { server: ReturnType<typeof createWorkbenchMcpServer>; transport: StreamableHTTPServerTransport }>()

  const httpServer = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`)
    if (reqUrl.pathname !== '/mcp' && reqUrl.pathname !== '/') {
      res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, error: 'not_found' }))
      return
    }

    const origin = req.headers.origin
    if (typeof origin === 'string' && isLoopbackHost(options.host) && !isAllowedOrigin(origin, req.headers.host)) {
      res.writeHead(403, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, error: 'forbidden_origin' }))
      return
    }

    if (options.token !== undefined && options.token !== '') {
      if (!verifyBearerToken(req.headers.authorization, options.token)) {
        res.writeHead(401, {
          'Content-Type': 'application/json',
          'WWW-Authenticate': 'Bearer',
        }).end(JSON.stringify({ ok: false, error: 'unauthorized' }))
        return
      }
    }

    const sessionIdHeader = req.headers['mcp-session-id']
    const sessionId = typeof sessionIdHeader === 'string' ? sessionIdHeader.trim() : ''

    if (sessionId !== '') {
      const existing = sessions.get(sessionId)
      if (existing === undefined) {
        res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, error: 'session_not_found' }))
        return
      }
      await existing.transport.handleRequest(req, res)
      return
    }

    if (req.method !== 'POST') {
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, error: 'missing_session_id' }))
      return
    }

    let transport: StreamableHTTPServerTransport
    const newId = crypto.randomUUID()
    const mcpServer = createWorkbenchMcpServer(runtime, {
      ...(options.imagePreview === undefined ? {} : { imagePreview: options.imagePreview }),
      ...(options.toolset === undefined ? {} : { toolset: options.toolset }),
      sessionId: newId,
    })
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => newId,
      onsessioninitialized: id => {
        sessions.set(id, { server: mcpServer, transport })
      },
      onsessionclosed: id => {
        sessions.delete(id)
      },
    })
    transport.onclose = () => {
      if (transport.sessionId !== undefined) sessions.delete(transport.sessionId)
    }
    await mcpServer.connect(transport)
    await transport.handleRequest(req, res)
  })

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(options.port, options.host, () => {
      httpServer.off('error', reject)
      resolve()
    })
  })

  const addr = httpServer.address()
  const actualPort = typeof addr === 'object' && addr !== null ? addr.port : options.port
  const url = `http://${options.host}:${actualPort}/mcp`

  return {
    url,
    port: actualPort,
    close: async () => {
      for (const entry of sessions.values()) {
        await entry.transport.close().catch(() => {})
        await entry.server.close().catch(() => {})
      }
      sessions.clear()
      await new Promise<void>(resolve => httpServer.close(() => resolve()))
    },
  }
}

export async function runCli(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const opts = parseCliArgs(argv)
  if (opts.showVersion) {
    process.stdout.write(`${readVersion()}\n`)
    return
  }
  if (opts.showHelp) {
    printHelp()
    return
  }

  if (opts.transport === 'stdio') {
    redirectStdoutLogsToStderr()
  }

  const overrides: Record<string, unknown> = {}
  if (opts.comfyUrl !== undefined && opts.comfyUrl !== '') overrides.baseUrl = opts.comfyUrl
  if (opts.mode !== undefined) overrides.mode = opts.mode

  const stderrLogger = {
    info: (...args: unknown[]) => console.error(...args),
    warn: (...args: unknown[]) => console.error(...args),
    error: (...args: unknown[]) => console.error(...args),
  }

  const runtime = createStandaloneRuntime({
    ...(opts.configPath === undefined || opts.configPath === '' ? {} : { configPath: opts.configPath }),
    ...(Object.keys(overrides).length === 0 ? {} : { overrides }),
    ...(opts.cloudProfile === undefined || opts.cloudProfile === '' ? {} : { cloudProfileId: opts.cloudProfile }),
    logger: stderrLogger,
  })

  let cleanupTransport: (() => Promise<void>) | undefined
  let closing = false
  const shutdown = async (): Promise<void> => {
    if (closing) return
    closing = true
    try {
      await cleanupTransport?.()
    } finally {
      runtime.dispose()
    }
  }

  process.once('SIGINT', () => { void shutdown().finally(() => process.exit(0)) })
  process.once('SIGTERM', () => { void shutdown().finally(() => process.exit(0)) })

  if (opts.transport === 'stdio') {
    const server = createWorkbenchMcpServer(runtime, { imagePreview: opts.imagePreview, toolset: opts.toolset })
    const transport = new StdioServerTransport()
    cleanupTransport = async () => {
      await transport.close().catch(() => {})
      await server.close().catch(() => {})
    }
    await server.connect(transport)
    return
  }

  const started = await startHttpMcpServer(runtime, {
    host: opts.host,
    port: opts.port,
    ...(opts.token === undefined ? {} : { token: opts.token }),
    imagePreview: opts.imagePreview,
    toolset: opts.toolset,
  })
  cleanupTransport = started.close
  console.error(`[comfyui-workbench-mcp] Streamable HTTP listening at ${started.url}`)
}

function isEntrypoint(): boolean {
  if (process.argv[1] === undefined) return false
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isEntrypoint()) {
  runCli().catch(err => {
    console.error(`[comfyui-workbench-mcp] fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}`)
    process.exit(1)
  })
}
