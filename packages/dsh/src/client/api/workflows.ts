import type { DirectRunResult, WorkflowListItem, WorkflowSurface } from '../types.js'
import { API, apiDelete, apiJson, apiPost, apiRequest } from './http.js'

/** 单条运行的状态（面板提交后轮询用）。 */
export interface RunStatus {
  found: boolean
  state: string
  queuePosition?: number
  progress?: { value: number; max: number }
  error?: { code: string; message: string }
  artifacts?: Array<{ path: string; bytes: number }>
}

/** 同名工作流已存在，需要显式确认覆盖。 */
export class WorkflowExistsError extends Error {
  readonly workflowId: string

  constructor(workflowId: string, message: string) {
    super(message)
    this.name = 'WorkflowExistsError'
    this.workflowId = workflowId
  }
}

/** 模板体检：与 `comfyui_workflow { audit: true }` 同一份结论。 */
export interface WorkflowAudit {
  ok: boolean
  error?: string
  healthy?: number
  total?: number
  dead: Array<{ workflowId: string; missingNodes: string[] }>
  degraded: Array<{ workflowId: string; missingModels: string[]; modelHint?: string }>
  verdict?: string
}

/** 一键生成结果。 */
export interface BootstrapResult {
  created: string[]
  skipped: string[]
  blocked?: string
}

/** `.cwb.zip` 整包预检结果。 */
export interface BundlePreview {
  suggestedId: string
  title: string
  description: string
  missingNodes: string[]
  missingModels: string[]
  suggestModels: Record<string, string[]>
  availableModels: string[]
  manifest: {
    workflowId: string
    hasSchema: boolean
    hasMeta: boolean
    hasSkill: boolean
    redactedCount: number
    requiredNodes: string[]
  }
}

/** 改工作流设置（是否可用 / 备注 / 标题 / Skill / 云端映射），返回服务端确认后的值。 */
export async function updateWorkflow(
  id: string,
  body: {
    enabled?: boolean
    description?: string
    title?: string
    removePreset?: string
    skill?: string
    expectSkillHash?: string
    cloud?: { provider: 'runninghub'; workflowId?: string; webappId?: string } | null
  },
): Promise<{
  enabled: boolean
  description: string
  title: string
  presets?: string[]
  hasSkill?: boolean
  skill?: string
  skillHash?: string
  skillSummary?: string
  cloud?: { provider: 'runninghub'; workflowId?: string; webappId?: string }
}> {
  const data = await apiPost(`/workflows/${encodeURIComponent(id)}`, body, { errorLabel: '保存失败', requireHttpOk: false })
  return data as unknown as {
    enabled: boolean
    description: string
    title: string
    presets: string[]
    hasSkill?: boolean
    skill?: string
    skillHash?: string
    skillSummary?: string
    cloud?: { provider: 'runninghub'; workflowId?: string; webappId?: string }
  }
}

/** 查一条运行的状态。 */
export async function fetchRunStatus(promptId: string): Promise<RunStatus> {
  const bag = await apiRequest('/run-status', {
    params: { promptId },
    errorLabel: '查运行状态失败',
    requireHttpOk: false,
  }) as Partial<RunStatus> & Record<string, unknown>
  return {
    found: bag.found === true,
    state: typeof bag.state === 'string' ? bag.state : 'unknown',
    ...(typeof bag.queuePosition === 'number' ? { queuePosition: bag.queuePosition } : {}),
    ...(bag.progress === undefined ? {} : { progress: bag.progress }),
    ...(bag.error === undefined ? {} : { error: bag.error }),
    ...(bag.artifacts === undefined ? {} : { artifacts: bag.artifacts }),
  }
}

async function parseImportResponse(res: Response): Promise<Record<string, unknown>> {
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (bag?.error === 'already-exists') {
    throw new WorkflowExistsError(String(bag.workflowId ?? ''), typeof bag.message === 'string' ? bag.message : '')
  }
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `导入失败：HTTP ${res.status}`)
  }
  return bag
}

/** 导入一份工作流（粘贴的 JSON 对象）。 */
export async function importWorkflow(
  body: { name?: string; workflow: unknown; overwrite?: boolean },
): Promise<{ workflowId: string; replaced: boolean }> {
  const res = await fetch(`${API}/workflows/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const bag = await parseImportResponse(res)
  return { workflowId: String(bag.workflowId ?? ''), replaced: bag.replaced === true }
}

/** 从 ComfyUI 保存的 PNG 导入工作流。 */
export async function importWorkflowPng(
  file: Blob,
  name?: string,
): Promise<{ workflowId: string; replaced: boolean; source?: string; conversionNotes?: string[] }> {
  const headers: Record<string, string> = { 'Content-Type': 'image/png' }
  if (name !== undefined && name.trim() !== '') headers['x-workflow-name'] = encodeURIComponent(name.trim())
  const res = await fetch(`${API}/workflows/import`, { method: 'POST', headers, body: file })
  const bag = await parseImportResponse(res)
  return {
    workflowId: String(bag.workflowId ?? ''),
    replaced: bag.replaced === true,
    ...(typeof bag.source === 'string' ? { source: bag.source } : {}),
    ...(Array.isArray(bag.conversionNotes) ? { conversionNotes: bag.conversionNotes.filter(item => typeof item === 'string') } : {}),
  }
}

/** 构造工作流 `.cwb.zip` 分享包下载地址。 */
export function exportWorkflowBundleUrl(id: string): string {
  return `${API}/workflows/${encodeURIComponent(id)}/export-bundle`
}

/** 预检 `.cwb.zip` 工作流整包（返回缺失节点、缺失模型与替身建议）。 */
export async function previewWorkflowBundle(file: Blob): Promise<BundlePreview> {
  const res = await fetch(`${API}/workflows/import-bundle?preview=1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/zip' },
    body: file,
  })
  const bag = await parseImportResponse(res)
  return bag as unknown as BundlePreview
}

/** 导入 `.cwb.zip` 工作流整包（支持改名、覆盖与缺失模型替身映射 `modelMap`）。 */
export async function importWorkflowBundle(
  file: Blob,
  options: { workflowId?: string; overwrite?: boolean; modelMap?: Record<string, string> } = {},
): Promise<{ workflowId: string; replaced: boolean; replacedModels: number; redactedCount: number }> {
  const qs = new URLSearchParams()
  if (options.workflowId !== undefined && options.workflowId.trim() !== '') qs.set('workflowId', options.workflowId.trim())
  if (options.overwrite === true) qs.set('overwrite', '1')
  const headers: Record<string, string> = { 'Content-Type': 'application/zip' }
  if (options.modelMap !== undefined && Object.keys(options.modelMap).length > 0) {
    headers['x-workflow-model-map'] = encodeURIComponent(JSON.stringify(options.modelMap))
  }
  const suffix = qs.toString()
  const res = await fetch(`${API}/workflows/import-bundle${suffix === '' ? '' : `?${suffix}`}`, {
    method: 'POST',
    headers,
    body: file,
  })
  const bag = await parseImportResponse(res)
  return {
    workflowId: String(bag.workflowId ?? ''),
    replaced: bag.replaced === true,
    replacedModels: typeof bag.replacedModels === 'number' ? bag.replacedModels : 0,
    redactedCount: typeof bag.redactedCount === 'number' ? bag.redactedCount : 0,
  }
}

/** 工作流列表（IO 面摘要）。 */
export async function fetchWorkflowList(): Promise<{ workflows: WorkflowListItem[]; broken?: string[] }> {
  const data = await apiJson('/workflows')
  return {
    workflows: Array.isArray(data.workflows) ? (data.workflows as WorkflowListItem[]) : [],
    ...(Array.isArray(data.broken) ? { broken: data.broken as string[] } : {}),
  }
}

/** 单份工作流的完整 IO 面。 */
export async function fetchWorkflowDetail(workflowId: string): Promise<WorkflowSurface> {
  const data = await apiJson(`/workflows/${encodeURIComponent(workflowId)}`)
  const surface = data.surface
  if (surface === null || typeof surface !== 'object') throw new Error('宿主没有返回 IO 面。')
  return {
    ...(surface as WorkflowSurface),
    ...(typeof data.hasSkill === 'boolean' ? { hasSkill: data.hasSkill } : {}),
    ...(typeof data.skill === 'string' ? { skill: data.skill } : {}),
    ...(typeof data.skillHash === 'string' ? { skillHash: data.skillHash } : {}),
  }
}

async function postDirectRun(body: Record<string, unknown>, label: string): Promise<DirectRunResult> {
  const res = await fetch(`${API}/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as DirectRunResult) : null
  if (bag === null) throw new Error(`${label}：HTTP ${res.status}`)
  return bag
}

/** 直接运行（direct 模式）。 */
export async function runDirect(input: {
  workflowId: string
  vars: Record<string, unknown>
  outputPath?: string
}): Promise<DirectRunResult> {
  return postDirectRun(input, '运行失败')
}

/** 查一次已提交的运行。 */
export async function pollRun(promptId: string): Promise<DirectRunResult> {
  return postDirectRun({ promptId }, '查询失败')
}

/** 模板体检。 */
export async function fetchWorkflowAudit(): Promise<WorkflowAudit> {
  // 体检的正常失败分支（服务离线 / 空库）是 HTTP 200 + ok:false，需原样回传原因。
  const res = await fetch(`${API}/workflows/audit`)
  if (res.ok === false) throw new Error(`体检失败：HTTP ${res.status}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const rows = <T,>(value: unknown): T[] => (
    Array.isArray(value) ? (value.filter(item => item !== null && typeof item === 'object') as T[]) : []
  )
  return {
    ok: bag.ok === true,
    ...(typeof bag.error === 'string' ? { error: bag.error } : {}),
    ...(typeof bag.healthy === 'number' ? { healthy: bag.healthy } : {}),
    ...(typeof bag.total === 'number' ? { total: bag.total } : {}),
    ...(typeof bag.verdict === 'string' ? { verdict: bag.verdict } : {}),
    dead: rows<{ workflowId: string; missingNodes: string[] }>(bag.dead),
    degraded: rows<{ workflowId: string; missingModels: string[]; modelHint?: string }>(bag.degraded),
  }
}

/** 删模板（连 `.schema.json` / `.meta.json` 一起）。 */
export async function removeWorkflow(id: string): Promise<void> {
  await apiDelete(`/workflows/${encodeURIComponent(id)}`, { errorLabel: '删除失败' })
}

/** 按本机模型生成基础模板。 */
export async function bootstrapWorkflowTemplates(kinds?: readonly string[]): Promise<BootstrapResult> {
  const bag = await apiPost('/workflows/bootstrap', undefined, {
    ...(kinds === undefined || kinds.length === 0 ? {} : { params: { kinds: kinds.join(',') } }),
    errorLabel: '生成模板失败',
  })
  return {
    created: Array.isArray(bag.created) ? (bag.created as string[]) : [],
    skipped: Array.isArray(bag.skipped) ? (bag.skipped as string[]) : [],
    ...(typeof bag.blocked === 'string' ? { blocked: bag.blocked } : {}),
  }
}
