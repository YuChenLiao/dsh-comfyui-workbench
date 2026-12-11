/**
 * 工作流整包分享引擎（`cwb-workflow-bundle/v1` / `.cwb.zip`）。
 *
 * 把一套工作流连同 `<id>.json`、`<id>.schema.json`、`<id>.meta.json`、`<id>.skill.md`
 * 与节点/模型清单（`manifest.json`）打包为单个跨机可分享文件：
 * - 导出自动脱敏：`secret: true` 槽位、敏感凭据键与本机绝对路径一律清零并计入 `redactedCount`；
 * - 导入两阶段：先只读预检（解包校验 + 缺失节点/模型对比 + 同类替代建议），再按 `modelMap` 替身替换落盘。
 */
import fs from 'node:fs'

import { buildZip, readZip } from '../foundation/zip.js'
import { detectFormat } from './detect.js'
import { readWorkflowSkill, writeWorkflowSkill } from './skill.js'
import {
  isSafeWorkflowId,
  pathsOf,
  readEntry,
  sanitizeId,
  WorkflowExistsError,
  writeMeta,
  writeSchema,
  writeWorkflow,
} from './store.js'
import type { WorkflowEntry } from './store.js'
import { buildSurface, hashWorkflow } from './surface.js'
import type { ApiWorkflow, ModelRef, WorkflowIOSurface, WorkflowMeta, WorkflowSchema } from './types.js'
import { matchesBind } from './variables.js'

export const WORKFLOW_BUNDLE_FORMAT = 'cwb-workflow-bundle/v1'
export const WORKFLOW_BUNDLE_MAX_BYTES = 16 * 1024 * 1024

const SECRET_KEY = /(api_?key|token|secret|passw(or)?d|credential|auth)/i
const WINDOWS_ABS = /^[A-Za-z]:[\\/]/
const UNC_ABS = /^\\\\[^\\/]+[\\/]/
const POSIX_ABS = /^\/(?:Users|home|tmp|var|opt|etc|mnt|media|Volumes|root|srv)\//

/** 工作流包中的模型需求声明（预留可选校验和与来源字段）。 */
export interface BundleModelRequirement {
  name: string
  kind: ModelRef['kind']
  nodeId: string
  primary?: boolean
  sha256?: string
  sourceUrl?: string
  managerPackage?: string
}

/** `manifest.json` 结构。 */
export interface WorkflowBundleManifest {
  format: typeof WORKFLOW_BUNDLE_FORMAT
  exportedAt: string
  workflowId: string
  title: string
  description: string
  requiredNodes: string[]
  requiredModels: BundleModelRequirement[]
  hasSchema: boolean
  hasMeta: boolean
  hasSkill: boolean
  redactedCount: number
}

/** 解包后在内存中的整包结构。 */
export interface ParsedWorkflowBundle {
  manifest: WorkflowBundleManifest
  workflow: ApiWorkflow
  schema?: WorkflowSchema
  meta?: WorkflowMeta
  skill?: string
}

/** 预检返回结构。 */
export interface WorkflowBundlePreview {
  suggestedId: string
  title: string
  description: string
  manifest: WorkflowBundleManifest
  surface: WorkflowIOSurface
  missingNodes: string[]
  missingModels: string[]
  suggestModels: Record<string, string[]>
  availableModels: string[]
}

/** 体积超限错误。 */
export class WorkflowBundleTooLargeError extends Error {
  readonly code = 'bundle_too_large'

  constructor(message = '工作流分享包不能超过 16 MB。') {
    super(message)
    this.name = 'WorkflowBundleTooLargeError'
  }
}

/** 格式或结构错误。 */
export class WorkflowBundleFormatError extends Error {
  readonly code = 'invalid_bundle'

  constructor(message: string) {
    super(message)
    this.name = 'WorkflowBundleFormatError'
  }
}

function isAbsoluteLocalPath(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return false
  return WINDOWS_ABS.test(trimmed) || UNC_ABS.test(trimmed) || POSIX_ABS.test(trimmed)
}

function isSecretInput(key: string, surface: WorkflowIOSurface, bindOf: string): boolean {
  if (SECRET_KEY.test(key)) return true
  return surface.inputs.some(slot => slot.secret === true && matchesBind(slot.bind, bindOf))
}

function redactBundleContents(entry: WorkflowEntry): {
  workflow: ApiWorkflow
  schema?: WorkflowSchema
  meta?: WorkflowMeta
  redactedCount: number
} {
  let redactedCount = 0
  const workflow = structuredClone(entry.workflow)
  const secretSlotNames = new Set(entry.surface.inputs.filter(slot => slot.secret === true).map(slot => slot.name))

  for (const [nodeId, node] of Object.entries(workflow)) {
    if (node === null || typeof node !== 'object' || node.inputs === undefined) continue
    for (const [key, value] of Object.entries(node.inputs)) {
      const bindOf = `${nodeId}.inputs.${key}`
      const secret = isSecretInput(key, entry.surface, bindOf)
      if (secret) {
        if (value !== '' && value !== undefined && value !== null) {
          node.inputs[key] = typeof value === 'number' ? 0 : typeof value === 'boolean' ? false : ''
          redactedCount += 1
        }
        continue
      }
      if (typeof value === 'string' && isAbsoluteLocalPath(value)) {
        node.inputs[key] = ''
        redactedCount += 1
      }
    }
  }

  let schema: WorkflowSchema | undefined
  if (entry.schema !== undefined) {
    schema = structuredClone(entry.schema)
    if (Array.isArray(schema.vars)) {
      for (const item of schema.vars) {
        if (item.secret === true && item.default !== undefined && item.default !== '') {
          delete item.default
          redactedCount += 1
        } else if (typeof item.default === 'string' && isAbsoluteLocalPath(item.default)) {
          delete item.default
          redactedCount += 1
        }
      }
    }
    schema.workflowHash = hashWorkflow(workflow)
  }

  let meta: WorkflowMeta | undefined
  if (entry.meta !== undefined) {
    meta = structuredClone(entry.meta)
    delete meta.updatedBy
    if (meta.presets !== undefined) {
      for (const preset of Object.values(meta.presets)) {
        if (preset === null || typeof preset !== 'object') continue
        for (const [key, val] of Object.entries(preset)) {
          if (secretSlotNames.has(key) || SECRET_KEY.test(key) || (typeof val === 'string' && isAbsoluteLocalPath(val))) {
            delete preset[key]
            redactedCount += 1
          }
        }
      }
    }
  }

  return {
    workflow,
    ...(schema === undefined ? {} : { schema }),
    ...(meta === undefined ? {} : { meta }),
    redactedCount,
  }
}

function collectRequiredNodes(workflow: ApiWorkflow): string[] {
  const nodes = new Set<string>()
  for (const node of Object.values(workflow)) {
    if (node !== null && typeof node === 'object' && typeof node.class_type === 'string' && node.class_type !== '') {
      nodes.add(node.class_type)
    }
  }
  return [...nodes].sort()
}

function toRequirements(entry: WorkflowEntry): BundleModelRequirement[] {
  const schemaModels = entry.schema?.models ?? []
  return entry.surface.models.map(model => {
    const extra = schemaModels.find(item => item.name === model.name) as
      | { sha256?: unknown; sourceUrl?: unknown; managerPackage?: unknown }
      | undefined
    return {
      name: model.name,
      kind: model.kind,
      nodeId: model.nodeId,
      ...(model.primary === true ? { primary: true } : {}),
      ...(typeof extra?.sha256 === 'string' ? { sha256: extra.sha256 } : {}),
      ...(typeof extra?.sourceUrl === 'string' ? { sourceUrl: extra.sourceUrl } : {}),
      ...(typeof extra?.managerPackage === 'string' ? { managerPackage: extra.managerPackage } : {}),
    }
  })
}

/** 导出脱敏后的工作流整包（`.cwb.zip`）。 */
export function exportWorkflowBundle(
  dir: string,
  workflowId: string,
): { buffer: Buffer; filename: string; manifest: WorkflowBundleManifest; redactedCount: number } {
  const entry = readEntry(dir, workflowId)
  if (entry === undefined) throw new Error(`没有这个工作流：${workflowId}`)

  const skill = entry.skill ?? readWorkflowSkill(dir, workflowId)
  const { workflow, schema, meta, redactedCount } = redactBundleContents(entry)

  const manifest: WorkflowBundleManifest = {
    format: WORKFLOW_BUNDLE_FORMAT,
    exportedAt: new Date().toISOString(),
    workflowId: entry.id,
    title: entry.surface.title,
    description: entry.surface.description,
    requiredNodes: collectRequiredNodes(workflow),
    requiredModels: toRequirements(entry),
    hasSchema: schema !== undefined,
    hasMeta: meta !== undefined,
    hasSkill: skill !== undefined,
    redactedCount,
  }

  const zipEntries = [
    { name: 'manifest.json', data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8') },
    { name: 'workflow.json', data: Buffer.from(`${JSON.stringify(workflow, null, 2)}\n`, 'utf8') },
    ...(schema === undefined ? [] : [{ name: 'schema.json', data: Buffer.from(`${JSON.stringify(schema, null, 2)}\n`, 'utf8') }]),
    ...(meta === undefined ? [] : [{ name: 'meta.json', data: Buffer.from(`${JSON.stringify(meta, null, 2)}\n`, 'utf8') }]),
    ...(skill === undefined ? [] : [{ name: 'skill.md', data: Buffer.from(skill.content, 'utf8') }]),
  ]

  const buffer = buildZip(zipEntries)
  if (buffer.length > WORKFLOW_BUNDLE_MAX_BYTES) {
    throw new WorkflowBundleTooLargeError()
  }

  return {
    buffer,
    filename: `${entry.id}.cwb.zip`,
    manifest,
    redactedCount,
  }
}

function parseJsonEntry<T>(buffer: Buffer, label: string): T {
  let parsed: unknown
  try {
    parsed = JSON.parse(buffer.toString('utf8'))
  } catch (error) {
    throw new WorkflowBundleFormatError(`${label} 不是合法 JSON：${error instanceof Error ? error.message : String(error)}`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new WorkflowBundleFormatError(`${label} 必须是 JSON 对象。`)
  }
  return parsed as T
}

/** 解包并严格校验 `.cwb.zip` 整包。 */
export function parseWorkflowBundle(buffer: Buffer): ParsedWorkflowBundle {
  if (buffer.length === 0) throw new WorkflowBundleFormatError('分享包内容为空。')
  if (buffer.length > WORKFLOW_BUNDLE_MAX_BYTES) throw new WorkflowBundleTooLargeError()

  let rawEntries
  try {
    rawEntries = readZip(buffer, {
      maxEntries: 32,
      maxEntryBytes: WORKFLOW_BUNDLE_MAX_BYTES,
      maxTotalBytes: WORKFLOW_BUNDLE_MAX_BYTES,
    })
  } catch (error) {
    throw new WorkflowBundleFormatError(error instanceof Error ? error.message : String(error))
  }

  const byName = new Map(rawEntries.map(item => [item.name, item.data]))
  const manifestBuf = byName.get('manifest.json')
  if (manifestBuf === undefined) throw new WorkflowBundleFormatError('分享包缺少 manifest.json。')
  const manifest = parseJsonEntry<WorkflowBundleManifest>(manifestBuf, 'manifest.json')
  if (manifest.format !== WORKFLOW_BUNDLE_FORMAT) {
    throw new WorkflowBundleFormatError(`不支持的分享包版本：${String(manifest.format ?? '')}（期望 ${WORKFLOW_BUNDLE_FORMAT}）`)
  }

  const wfBuf = byName.get('workflow.json')
  if (wfBuf === undefined) throw new WorkflowBundleFormatError('分享包缺少 workflow.json。')
  const workflow = parseJsonEntry<ApiWorkflow>(wfBuf, 'workflow.json')
  if (detectFormat(workflow) !== 'api') {
    throw new WorkflowBundleFormatError('workflow.json 不是合法的 ComfyUI API 格式工作流。')
  }

  const schemaBuf = byName.get('schema.json')
  const metaBuf = byName.get('meta.json')
  const skillBuf = byName.get('skill.md')

  const schema = schemaBuf === undefined ? undefined : parseJsonEntry<WorkflowSchema>(schemaBuf, 'schema.json')
  const meta = metaBuf === undefined ? undefined : parseJsonEntry<WorkflowMeta>(metaBuf, 'meta.json')
  const skill = skillBuf === undefined ? undefined : skillBuf.toString('utf8')

  return {
    manifest,
    workflow,
    ...(schema === undefined ? {} : { schema }),
    ...(meta === undefined ? {} : { meta }),
    ...(skill === undefined || skill.trim() === '' ? {} : { skill }),
  }
}

/** 按 `modelMap`（原模型名 → 本机替代模型名）精准替换节点输入与 schema.models。 */
export function applyModelMap(
  workflow: ApiWorkflow,
  modelMap: Record<string, string>,
  schema?: WorkflowSchema,
): { workflow: ApiWorkflow; schema?: WorkflowSchema; replacedCount: number } {
  const nextWorkflow = structuredClone(workflow)
  const cleanMap = new Map<string, string>()
  for (const [from, to] of Object.entries(modelMap)) {
    if (from.trim() !== '' && typeof to === 'string' && to.trim() !== '') {
      cleanMap.set(from, to.trim())
    }
  }
  if (cleanMap.size === 0) {
    return { workflow: nextWorkflow, ...(schema === undefined ? {} : { schema: structuredClone(schema) }), replacedCount: 0 }
  }

  let replacedCount = 0
  for (const node of Object.values(nextWorkflow)) {
    if (node === null || typeof node !== 'object' || node.inputs === undefined) continue
    for (const [key, value] of Object.entries(node.inputs)) {
      if (typeof value === 'string' && cleanMap.has(value)) {
        node.inputs[key] = cleanMap.get(value) as string
        replacedCount += 1
      }
    }
  }

  let nextSchema = schema === undefined ? undefined : structuredClone(schema)
  if (nextSchema?.models !== undefined) {
    for (const item of nextSchema.models) {
      if (cleanMap.has(item.name)) {
        item.name = cleanMap.get(item.name) as string
      }
    }
  }
  if (nextSchema !== undefined && replacedCount > 0) {
    nextSchema.workflowHash = hashWorkflow(nextWorkflow)
  }

  return {
    workflow: nextWorkflow,
    ...(nextSchema === undefined ? {} : { schema: nextSchema }),
    replacedCount,
  }
}

/** 只读预检整包：返回缺失节点、缺失模型与同类替身建议。 */
export function previewWorkflowBundle(
  parsed: ParsedWorkflowBundle,
  context: {
    knownNodes?: ReadonlySet<string> | null
    availableModels?: ReadonlySet<string> | null
    missingModels?: (models: readonly ModelRef[], available: ReadonlySet<string>) => string[]
    suggestModels?: (available: ReadonlySet<string>, kind: ModelRef['kind']) => string[]
  } = {},
): WorkflowBundlePreview {
  const suggestedId = sanitizeId(parsed.manifest.workflowId || 'workflow')
  const surface = buildSurface({
    workflowId: suggestedId,
    workflow: parsed.workflow,
    schema: parsed.schema,
    meta: parsed.meta,
  })

  const knownNodes = context.knownNodes
  const missingNodes = knownNodes === undefined || knownNodes === null || knownNodes.size === 0
    ? []
    : collectRequiredNodes(parsed.workflow).filter(name => !knownNodes.has(name))

  const available = context.availableModels
  let missing: string[] = []
  const suggestMap: Record<string, string[]> = {}
  if (available !== undefined && available !== null) {
    missing = context.missingModels !== undefined
      ? context.missingModels(surface.models, available)
      : surface.models.filter(m => !available.has(m.name)).map(m => m.name)
    for (const modelName of missing) {
      const ref = surface.models.find(m => m.name === modelName)
      suggestMap[modelName] = context.suggestModels !== undefined
        ? context.suggestModels(available, ref?.kind ?? 'checkpoint')
        : [...available].slice(0, 8)
    }
  }

  return {
    suggestedId,
    title: parsed.manifest.title || surface.title,
    description: parsed.manifest.description || surface.description,
    manifest: parsed.manifest,
    surface,
    missingNodes,
    missingModels: missing,
    suggestModels: suggestMap,
    availableModels: available === undefined || available === null ? [] : [...available].sort(),
  }
}

/** 将校验并替身替换后的整包落地到工作流目录（`.json` / `.schema.json` / `.meta.json` / `.skill.md`）。 */
export function commitWorkflowBundle(
  dir: string,
  parsed: ParsedWorkflowBundle,
  options: {
    workflowId?: string
    overwrite?: boolean
    modelMap?: Record<string, string>
  } = {},
): { id: string; replaced: boolean; replacedModels: number; entry: WorkflowEntry } {
  const rawName = options.workflowId?.trim() || parsed.manifest.workflowId || 'workflow'
  const id = sanitizeId(rawName)
  if (!isSafeWorkflowId(id)) {
    throw new WorkflowBundleFormatError(`非法工作流 id：${id}`)
  }

  const files = pathsOf(dir, id)
  const replaced = fs.existsSync(files.workflow)
  if (replaced && options.overwrite !== true) {
    throw new WorkflowExistsError(id)
  }

  const mapped = applyModelMap(parsed.workflow, options.modelMap ?? {}, parsed.schema)
  if (replaced) {
    try {
      fs.copyFileSync(files.workflow, `${files.workflow}.bak`)
    } catch {
      // 备份失败不阻塞导入
    }
  }

  writeWorkflow(dir, id, mapped.workflow)
  if (mapped.schema !== undefined) {
    writeSchema(dir, id, mapped.schema)
  }
  if (parsed.meta !== undefined) {
    writeMeta(dir, id, { ...parsed.meta, updatedBy: 'user' })
  }
  if (parsed.skill !== undefined && parsed.skill.trim() !== '') {
    writeWorkflowSkill(dir, id, parsed.skill, { mode: 'replace', requireExpectHashWhenReplacing: false })
  }

  const entry = readEntry(dir, id)
  if (entry === undefined) {
    throw new WorkflowBundleFormatError('导入整包后无法读回工作流，请检查磁盘权限。')
  }
  return {
    id,
    replaced,
    replacedModels: mapped.replacedCount,
    entry,
  }
}
