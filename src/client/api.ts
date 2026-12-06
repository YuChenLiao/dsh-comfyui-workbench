/** 宿主 API 前缀。与 src/http/router.ts 的 PREFIX 必须一致。 */
import type { DirectRunResult, WorkflowListItem, WorkflowSurface } from './types.js'

export const API = '/comfyui-workbench/api'

/**
 * 调一个 JSON 接口。
 *
 * 非 2xx 或 `ok !== true` 一律抛错，并把宿主给的 message 带出来 ——
 * 宿主的中文错误信息比 "HTTP 500" 有用得多。
 *
 * @param route - 以 `/` 开头的子路径。
 * @param params - 查询参数。
 */
export async function apiJson(route: string, params?: Record<string, string>): Promise<Record<string, unknown>> {
  const qs = params !== undefined ? `?${new URLSearchParams(params).toString()}` : ''
  const res = await fetch(API + route + qs)
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag === null || bag.ok !== true) {
    const message = typeof bag?.message === 'string' ? bag.message : `请求失败：HTTP ${res.status}`
    throw new Error(message)
  }
  return bag ?? {}
}

/** 面板开关的当前状态。`source` 说明这个值是面板改的还是配置来的。 */
export interface TogglesView {
  progressStream: boolean
  progressStreamSource: 'toggle' | 'config'
  /** 出图默认等不等：`async` 提交完就还控制权，`sync` 等到产物落盘。 */
  runWait: 'async' | 'sync'
  runWaitSource: 'toggle' | 'config'
}

/** 宿主接口契约异常记录（与服务端 HostContractIssue 同形）。 */
export interface HostContractIssueView {
  surface: 'server' | 'client'
  capability: string
  feature: string
  expected: string
  actual: string
  timestamp: number
  severity: 'fatal' | 'degraded'
  message: string
}

/** 宿主配置（界面上要显示的默认路径等）。 */
export interface HostConfig {
  baseUrl: string
  outputDir: string
  uploadsDir: string
  workflowsDir: string
  runMode: string
  returnImages: string
  timeoutMs: number
  /** 各组件是否启用。 */
  components?: Record<string, boolean>
  tools?: { registered: string[]; failed: Array<{ name: string; message: string }>; skipped: string[] }
  /** 宿主契约异常列表（仅异常时出现）。 */
  hostContractErrors?: HostContractIssueView[]
  /** 面板开关（`progressStream` 等）。 */
  toggles?: TogglesView
}

/**
 * 切一个面板开关。
 *
 * 写的是插件数据目录的 `settings.json`（不是 profile 的 `cordis.patch.yml`），
 * 所以改完**下一次提交就生效**、不用重启。传 `null` 表示清掉覆盖、回退到配置默认值。
 *
 * @param progressStream - 目标状态，或 `null` 清掉覆盖。
 */
export async function setProgressStream(progressStream: boolean | null): Promise<TogglesView> {
  return postToggles({ progressStream })
}

/**
 * 切「出图默认等不等」这个面板开关。
 *
 * 与 {@link setProgressStream} 同一条路：写 `settings.json`，下一次提交就生效。
 * 传 `null` 表示清掉覆盖、回退到配置里的 `runWait`。
 */
export async function setRunWait(runWait: 'async' | 'sync' | null): Promise<TogglesView> {
  return postToggles({ runWait })
}

/** 两个开关共用的一次 POST：写 `settings.json` 并回读生效值。 */
async function postToggles(patch: Record<string, unknown>): Promise<TogglesView> {
  const res = await fetch(`${API}/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const bag = data !== null && typeof data === 'object' ? (data as { ok?: unknown; message?: unknown; toggles?: unknown }) : null
  if (bag?.ok !== true) throw new Error(typeof bag?.message === 'string' ? bag.message : `保存失败：HTTP ${res.status}`)
  const toggles = bag.toggles !== null && typeof bag.toggles === 'object' ? (bag.toggles as TogglesView) : null
  if (toggles === null) throw new Error('宿主没有返回开关状态。')
  return toggles
}

/** 改工作流设置（是否可用 / 备注 / 标题），返回服务端确认后的值。 */
export async function updateWorkflow(
  id: string,
  body: { enabled?: boolean; description?: string; title?: string; removePreset?: string },
): Promise<{ enabled: boolean; description: string; title: string; presets?: string[] }> {
  const res = await fetch(`${API}/workflows/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const bag = data !== null && typeof data === 'object' ? (data as { ok?: unknown; message?: unknown }) : null
  if (bag?.ok !== true) throw new Error(typeof bag?.message === 'string' ? bag.message : `保存失败：HTTP ${res.status}`)
  return data as { enabled: boolean; description: string; title: string; presets: string[] }
}

/** 标签面板的一行。 */
export interface TagHit {
  tag: string
  kind: string
  postCount: number
  zh: string
  aliases: string[]
  category: string
  groups: string[]
}

/** 标签面板首屏要的统计。 */
export interface TagStats {
  kinds: Record<string, number>
  categories: Record<string, number>
  labels: Record<string, string>
  total: number
}

/** 查标签（面板用）。 */
export async function fetchTags(
  options: { query?: string; kind?: string; category?: string; offset?: number; limit?: number },
): Promise<{ items: TagHit[]; total: number }> {
  const params = new URLSearchParams()
  if (options.query !== undefined && options.query !== '') params.set('q', options.query)
  if (options.kind !== undefined && options.kind !== '') params.set('kind', options.kind)
  if (options.category !== undefined && options.category !== '') params.set('category', options.category)
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  const res = await fetch(`${API}/tags?${params.toString()}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; items?: unknown; total?: unknown; message?: unknown })
    : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取标签失败：HTTP ${res.status}`)
  }
  return {
    items: Array.isArray(bag.items) ? (bag.items as TagHit[]) : [],
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

/** 取标签库的统计（四类与大类的计数）。 */
export async function fetchTagStats(): Promise<TagStats> {
  const res = await fetch(`${API}/tags/stats`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; kinds?: unknown; categories?: unknown; labels?: unknown; total?: unknown; message?: unknown })
    : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取标签统计失败：HTTP ${res.status}`)
  }
  return {
    kinds: (bag.kinds !== null && typeof bag.kinds === 'object' ? bag.kinds : {}) as Record<string, number>,
    categories: (bag.categories !== null && typeof bag.categories === 'object' ? bag.categories : {}) as Record<string, number>,
    labels: (bag.labels !== null && typeof bag.labels === 'object' ? bag.labels : {}) as Record<string, string>,
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

/** 「更新标签」任务的状态。 */
export interface TagSyncState {
  state: 'idle' | 'running' | 'done' | 'failed'
  stage: string
  done: number
  total: number
  message: string
  lastSuccessAt: number
  results: Array<{ kind: string; records: number; withNames: number }>
  groups: { groups: number; tags: number; failed: string[]; fromCache: boolean } | null
}

/** 开始一次标签更新（后台跑，立刻返回当前状态）。 */
export async function startTagSync(): Promise<TagSyncState> {
  const res = await fetch(`${API}/tags/sync`, { method: 'POST' })
  return readSyncState(res)
}

/** 查更新进度。 */
export async function fetchTagSync(): Promise<TagSyncState> {
  const res = await fetch(`${API}/tags/sync`)
  return readSyncState(res)
}

async function readSyncState(res: Response): Promise<TagSyncState> {
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as Partial<TagSyncState> & { ok?: unknown; message?: unknown })
    : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `更新失败：HTTP ${res.status}`)
  }
  return {
    state: (bag.state ?? 'idle') as TagSyncState['state'],
    stage: typeof bag.stage === 'string' ? bag.stage : '',
    done: typeof bag.done === 'number' ? bag.done : 0,
    total: typeof bag.total === 'number' ? bag.total : 0,
    message: typeof bag.message === 'string' ? bag.message : '',
    lastSuccessAt: typeof bag.lastSuccessAt === 'number' ? bag.lastSuccessAt : 0,
    results: Array.isArray(bag.results) ? bag.results : [],
    groups: bag.groups ?? null,
  }
}

/** 单条运行的状态（面板提交后轮询用）。 */
export interface RunStatus {
  found: boolean
  state: string
  queuePosition?: number
  progress?: { value: number; max: number }
  error?: { code: string; message: string }
  artifacts?: Array<{ path: string; bytes: number }>
}

/** 查一条运行的状态。 */
export async function fetchRunStatus(promptId: string): Promise<RunStatus> {
  const res = await fetch(`${API}/run-status?promptId=${encodeURIComponent(promptId)}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; found?: unknown; state?: unknown; message?: unknown } & Partial<RunStatus>)
    : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `查运行状态失败：HTTP ${res.status}`)
  }
  return {
    found: bag.found === true,
    state: typeof bag.state === 'string' ? bag.state : 'unknown',
    ...(typeof bag.queuePosition === 'number' ? { queuePosition: bag.queuePosition } : {}),
    ...(bag.progress === undefined ? {} : { progress: bag.progress }),
    ...(bag.error === undefined ? {} : { error: bag.error }),
    ...(bag.artifacts === undefined ? {} : { artifacts: bag.artifacts }),
  }
}

/**
 * 同名工作流已存在，需要显式确认覆盖。
 *
 * 带上 `workflowId` 让调用方能直接问"要覆盖 X 吗"，不必再解析文案。
 */
export class WorkflowExistsError extends Error {
  readonly workflowId: string

  constructor(workflowId: string, message: string) {
    super(message)
    this.name = 'WorkflowExistsError'
    this.workflowId = workflowId
  }
}

/**
 * 导入一份工作流（粘贴的 JSON 对象）。
 *
 * 与 `POST /workflows` 不同：那是批量导出 ZIP，这条是导入。同名会**覆盖模板**，
 * 但保留面板里写过的备注与 schema —— 所以返回值里带 `replaced` 让界面能说清。
 *
 * @param body - `name`（只用来生成 id，可省）与已解析的 `workflow` 对象。
 */
export async function importWorkflow(body: { name?: string; workflow: unknown; overwrite?: boolean }): Promise<{ workflowId: string; replaced: boolean }> {
  const res = await fetch(`${API}/workflows/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; message?: unknown; error?: unknown; workflowId?: unknown; replaced?: unknown })
    : null
  // 同名且没带 overwrite：抛一个带 id 的错误，让调用方确认后再重发
  if (bag?.error === 'already-exists') {
    throw new WorkflowExistsError(String(bag.workflowId ?? ''), typeof bag.message === 'string' ? bag.message : '')
  }
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `导入失败：HTTP ${res.status}`)
  }
  return { workflowId: String(bag.workflowId ?? ''), replaced: bag.replaced === true }
}

/**
 * 从 ComfyUI 保存的 PNG 导入工作流。
 *
 * ComfyUI 存图时会把工作流写进 PNG 文本块（`prompt` 是 API 格式、`workflow` 是 UI 格式），
 * 所以一张图就能还原出模板 —— 不用回 ComfyUI 里再导一次。
 *
 * 文件名走 `x-workflow-name`：HTTP 头只接受 latin1，中文名先 `encodeURIComponent`。
 */
export async function importWorkflowPng(
  file: Blob,
  name?: string,
): Promise<{ workflowId: string; replaced: boolean; source?: string; conversionNotes?: string[] }> {
  const headers: Record<string, string> = { 'Content-Type': 'image/png' }
  if (name !== undefined && name.trim() !== '') headers['x-workflow-name'] = encodeURIComponent(name.trim())
  const res = await fetch(`${API}/workflows/import`, { method: 'POST', headers, body: file })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; message?: unknown; error?: unknown; workflowId?: unknown; replaced?: unknown; source?: unknown; conversionNotes?: unknown })
    : null
  if (bag?.error === 'already-exists') {
    throw new WorkflowExistsError(String(bag.workflowId ?? ''), typeof bag.message === 'string' ? bag.message : '')
  }
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `导入失败：HTTP ${res.status}`)
  }
  return {
    workflowId: String(bag.workflowId ?? ''),
    replaced: bag.replaced === true,
    ...(typeof bag.source === 'string' ? { source: bag.source } : {}),
    ...(Array.isArray(bag.conversionNotes) ? { conversionNotes: bag.conversionNotes.filter(item => typeof item === 'string') } : {}),
  }
}

/** 取宿主配置。 */
export async function fetchConfig(): Promise<HostConfig> {
  const data = await apiJson('/config')
  const bag = data.config !== null && typeof data.config === 'object' ? (data.config as HostConfig) : null
  if (bag === null) throw new Error('宿主没有返回配置。')
  return bag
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
  return surface as WorkflowSurface
}

/**
 * 直接运行（direct 模式）。
 *
 * 走 HTTP 而不是工具：这条路不消耗模型往返，代价是图片不会进对话。
 */
export async function runDirect(input: {
  workflowId: string
  vars: Record<string, unknown>
  outputPath?: string
}): Promise<DirectRunResult> {
  const res = await fetch(`${API}/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const bag = data !== null && typeof data === 'object' ? (data as DirectRunResult) : null
  if (bag === null) throw new Error(`运行失败：HTTP ${res.status}`)
  return bag
}

/** 查一次已提交的运行。 */
export async function pollRun(promptId: string): Promise<DirectRunResult> {
  const res = await fetch(`${API}/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ promptId }),
  })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const bag = data !== null && typeof data === 'object' ? (data as DirectRunResult) : null
  if (bag === null) throw new Error(`查询失败：HTTP ${res.status}`)
  return bag
}

/** 让 ComfyUI 释放显存。 */
export async function freeMemory(): Promise<void> {
  const res = await fetch(`${API}/free`, { method: 'POST' })
  const body = await res.json().catch(() => null)
  if (body?.ok !== true) throw new Error(body?.message ?? `释放失败：HTTP ${res.status}`)
}

/** 控制条要的状态：显存 + 活跃任务 + 服务。三样一起拿，少一次往返。 */
export interface ServiceStats {
  service: unknown
  gpu: Array<{ name: string; vramTotal: number; vramFree: number; vramUsedPct: number }>
  active: Array<{
    promptId?: string
    state?: string
    workflowId?: string
    /** 排队位次（`queued` 时才有）。 */
    queuePosition?: number
    /** 采样进度（开了 `progressStream` 且是面板提交的运行才有）。 */
    progress?: { value: number; max: number }
  }>
}

/** 取显存与活跃任务。服务离线时 gpu 为空、service 仍然有状态。 */
export async function fetchServiceStats(): Promise<ServiceStats> {
  const data = await apiJson('/service/stats')
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const gpu = Array.isArray(bag.gpu)
    ? bag.gpu.flatMap(item => {
      if (item === null || typeof item !== 'object') return []
      const row = item as Record<string, unknown>
      const total = Number(row.vramTotal)
      if (Number.isFinite(total) === false) return []
      return [{
        name: String(row.name ?? 'GPU'),
        vramTotal: total,
        vramFree: Number(row.vramFree) || 0,
        vramUsedPct: Number(row.vramUsedPct) || 0,
      }]
    })
    : []
  const active = Array.isArray(bag.active)
    ? bag.active.filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
      .map(item => {
        // `progress` 与 `queuePosition` 服务端一直在返回，这里漏掉的话面板就只能显示
        // "有个任务在跑"，看不到排队位次与百分比 —— 控制条的信息密度全靠它们。
        const rawProgress = item.progress
        const progress = rawProgress !== null && typeof rawProgress === 'object'
          ? (() => {
              const value = Number((rawProgress as { value?: unknown }).value)
              const max = Number((rawProgress as { max?: unknown }).max)
              return Number.isFinite(value) && Number.isFinite(max) && max > 0 ? { value, max } : undefined
            })()
          : undefined
        // 只认数字：`Number(null)` 与 `Number('')` 都是 0，会把"没有位次"显示成排队第 0 位
        const queuePosition = typeof item.queuePosition === 'number' ? item.queuePosition : Number.NaN
        return {
          ...(typeof item.promptId === 'string' ? { promptId: item.promptId } : {}),
          ...(typeof item.state === 'string' ? { state: item.state } : {}),
          ...(typeof item.workflowId === 'string' ? { workflowId: item.workflowId } : {}),
          ...(Number.isFinite(queuePosition) ? { queuePosition } : {}),
          ...(progress === undefined ? {} : { progress }),
        }
      })
    : []
  return { service: bag.service ?? null, gpu, active }
}

/** 中断当前任务。 */
export async function interruptRun(): Promise<void> {
  const res = await fetch(`${API}/interrupt`, { method: 'POST' })
  const body = await res.json().catch(() => null)
  if (body?.ok !== true) throw new Error(body?.message ?? `中断失败：HTTP ${res.status}`)
}

/** 把一张图（Blob）落到 uploads，返回本机绝对路径。蒙版画笔走这条。 */
export async function uploadImage(
  blob: Blob,
  filename: string,
): Promise<{ path: string; bytes: number; name: string; width?: number; height?: number }> {
  const res = await fetch(`${API}/upload?filename=${encodeURIComponent(filename)}`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type === '' ? 'image/png' : blob.type },
    body: blob,
  })
  const body = await res.json().catch(() => null)
  if (res.ok === false || body?.ok !== true) {
    throw new Error(typeof body?.message === 'string' ? body.message : `上传失败：HTTP ${res.status}`)
  }
  return {
    path: String(body.path ?? ''),
    bytes: Number(body.bytes) || 0,
    name: String(body.name ?? filename),
    ...(typeof body.width === 'number' ? { width: body.width } : {}),
    ...(typeof body.height === 'number' ? { height: body.height } : {}),
  }
}

/** 读一张图的完整 sidecar（`vars` 里的参数只有这里有）。 */
export async function fetchMeta(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const data = await apiJson('/meta', { path })
    const meta = data.meta
    return meta !== null && typeof meta === 'object' && Array.isArray(meta) === false
      ? (meta as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

/** 回收站：列出可恢复的条目。 */
export interface TrashEntry {
  dir: string
  path: string
  original: string
  name: string
  bytes: number
  trashedAt: string
}

export async function fetchTrash(): Promise<{ entries: TrashEntry[] }> {
  const data = await apiJson('/trash')
  const list = Array.isArray(data.entries) ? data.entries : []
  return {
    entries: list.flatMap(item => {
      if (item === null || typeof item !== 'object') return []
      const row = item as Record<string, unknown>
      if (typeof row.dir !== 'string' || typeof row.original !== 'string') return []
      return [{
        dir: row.dir,
        path: String(row.path ?? ''),
        original: row.original,
        name: String(row.name ?? ''),
        bytes: Number(row.bytes) || 0,
        trashedAt: String(row.trashedAt ?? ''),
      }]
    }),
  }
}

/** 从回收站恢复一份（`dir` 来自 `fetchTrash`）。 */
export async function restoreTrash(dir: string): Promise<string> {
  // 裸 fetch：`apiJson` 只支持 GET 查询参数，这条要 POST body
  const res = await fetch(`${API}/trash/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dir }),
  })
  const body = await res.json().catch(() => null)
  if (res.ok === false || body?.ok !== true) {
    throw new Error(typeof body?.message === 'string' ? body.message : `恢复失败：HTTP ${res.status}`)
  }
  return String(body.restored ?? '')
}

/** 清空回收站。 */
export async function emptyTrash(): Promise<number> {
  const res = await fetch(`${API}/trash/empty`, { method: 'POST' })
  const body = await res.json().catch(() => null)
  if (res.ok === false || body?.ok !== true) {
    throw new Error(typeof body?.message === 'string' ? body.message : `清空失败：HTTP ${res.status}`)
  }
  return Number(body.removed) || 0
}

/** 触发拉起本机托管或复用外部 ComfyUI（非阻塞，进度由 `/service/stats` 反映）。 */
export async function startService(): Promise<{ started: boolean; service?: unknown }> {
  const res = await fetch(`${API}/service/start`, { method: 'POST' })
  const body = await res.json().catch(() => null)
  if (!res.ok || body?.ok !== true) throw new Error(body?.message ?? `启动失败：HTTP ${res.status}`)
  return {
    started: body.started === true,
    ...(body.service === undefined ? {} : { service: body.service }),
  }
}

/** 停掉本插件拉起的 ComfyUI 进程（外部实例不会被停）。 */
export async function stopService(): Promise<{ stopped: boolean; message?: string }> {
  const res = await fetch(`${API}/service/stop`, { method: 'POST' })
  const body = await res.json().catch(() => null)
  if (body?.ok !== true) throw new Error(body?.message ?? `停止失败：HTTP ${res.status}`)
  return {
    stopped: body.stopped === true,
    ...(typeof body.message === 'string' ? { message: body.message } : {}),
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

export async function fetchWorkflowAudit(): Promise<WorkflowAudit> {
  // 裸 fetch 而不是 `apiJson`：体检的"正常失败分支"（服务离线 / 空库 /
  // object_info 为空）是 HTTP 200 + `ok:false`，而 `apiJson` 会把 `ok !== true`
  // 直接抛成"请求失败：HTTP 200" —— 真正的原因与提示就全丢了。
  const res = await fetch(`${API}/workflows/audit`)
  if (res.ok === false) throw new Error(`体检失败：HTTP ${res.status}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const rows = <T,>(value: unknown): T[] => (Array.isArray(value) ? value.filter(item => item !== null && typeof item === 'object') as T[] : [])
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
  const res = await fetch(`${API}/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' })
  const body = await res.json().catch(() => null)
  if (res.ok === false || body?.ok !== true) {
    throw new Error(body?.message ?? `删除失败：HTTP ${res.status}`)
  }
}

/** 文件字节地址。`thumb` 为真时走缩略图。 */
export function fileUrl(path: string, thumb?: boolean): string {
  return `${API}/file?path=${encodeURIComponent(path)}${thumb === true ? '&thumb=1' : ''}`
}

/** 取一张图的字节。 */
export async function fetchBlob(path: string): Promise<Blob> {
  const res = await fetch(fileUrl(path))
  if (!res.ok) throw new Error(`读取图片失败：HTTP ${res.status}`)
  return await res.blob()
}

/** 触发浏览器下载。 */
export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// ── 姿势库 ──

/** 面板上的一组姿势。字段与 `panel-poses/server/catalog.ts` 的 `PoseHit` 对齐。 */
export interface PoseHit {
  id: string
  name: string
  system: string
  systemId: string
  code: string
  category: string
  adult: boolean
  viewCount: number
  /** 实际存在哪些角度。有一组只有 4 个，前端不能写死五个。 */
  angleIds: string[]
  cover: { viewId: string; thumb: string; full: string; angle: string }
}

export interface PoseStats {
  systems: Array<{ id: string; name: string; adult: boolean; poseCount: number; viewCount: number }>
  categories: Record<string, number>
  poseCount: number
  viewCount: number
  adultPoseCount: number
  safePoseCount: number
  attribution: string
  source: string
  origin: string
}

/** 查姿势（面板用）。默认全给，`safe` 才收窄。 */
export async function fetchPoses(
  options: { query?: string; system?: string; category?: string; safe?: boolean; offset?: number; limit?: number },
): Promise<{ items: PoseHit[]; total: number }> {
  const params = new URLSearchParams()
  if (options.query !== undefined && options.query !== '') params.set('q', options.query)
  if (options.system !== undefined && options.system !== '') params.set('system', options.system)
  if (options.category !== undefined && options.category !== '') params.set('category', options.category)
  if (options.safe === true) params.set('safe', '1')
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  const res = await fetch(`${API}/poses?${params.toString()}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; items?: unknown; total?: unknown; message?: unknown })
    : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取姿势失败：HTTP ${res.status}`)
  }
  return {
    items: Array.isArray(bag.items) ? (bag.items as PoseHit[]) : [],
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

/** 取姿势库统计（体系、分类、成人向计数）。 */
export async function fetchPoseStats(system?: string): Promise<PoseStats> {
  const query = system !== undefined && system !== '' ? `?system=${encodeURIComponent(system)}` : ''
  const res = await fetch(`${API}/poses/stats${query}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (bag?.ok !== true) {
    const message = typeof bag?.message === 'string' ? bag.message : `取姿势统计失败：HTTP ${res.status}`
    throw new Error(message)
  }
  return {
    systems: Array.isArray(bag.systems) ? (bag.systems as PoseStats['systems']) : [],
    categories: (bag.categories !== null && typeof bag.categories === 'object' ? bag.categories : {}) as Record<string, number>,
    poseCount: typeof bag.poseCount === 'number' ? bag.poseCount : 0,
    viewCount: typeof bag.viewCount === 'number' ? bag.viewCount : 0,
    adultPoseCount: typeof bag.adultPoseCount === 'number' ? bag.adultPoseCount : 0,
    safePoseCount: typeof bag.safePoseCount === 'number' ? bag.safePoseCount : 0,
    attribution: typeof bag.attribution === 'string' ? bag.attribution : '',
    source: typeof bag.source === 'string' ? bag.source : '',
    origin: typeof bag.origin === 'string' ? bag.origin : '',
  }
}

/** 线稿的字节地址（服务端代理，浏览器不直连第三方图床）。 */
export function poseImageUrl(viewId: string, size: 'thumb' | 'full' = 'thumb'): string {
  return `${API}/poses/image?id=${encodeURIComponent(viewId)}&size=${size}`
}

/** 把某张线稿落盘到 uploads，返回本机路径（给工作流当输入图）。 */
export async function fetchPoseFile(viewId: string, size: 'thumb' | 'full' = 'full'): Promise<{ file: string }> {
  const res = await fetch(`${API}/poses/fetch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: viewId, size }),
  })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; file?: unknown; message?: unknown })
    : null
  if (bag?.ok !== true || typeof bag.file !== 'string') {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取线稿失败：HTTP ${res.status}`)
  }
  return { file: bag.file }
}

// ── 服装库 ──

/** 一套服装。字段与 `panel-costumes/server/catalog.ts` 的 `CostumeItem` 对齐。 */
export interface CostumeItem {
  id: string
  category: string
  name: string
  tags: string[]
  /** 英文关键词，可直接拼进提示词。 */
  keywords: string
  adult: boolean
  thumb: string
  preview: string
  full: string
}

export interface CostumeStats {
  total: number
  adultCount: number
  safeCount: number
  categories: Record<string, number>
  attribution: string
  source: string
  origin: string
}

/** 衣装库的两个画风版本。 */
export type CostumeSource = 'real' | 'anime'

/** 查服装（面板用）。默认全给，`safe` 才收窄。 */
export async function fetchCostumes(
  options: { source?: CostumeSource; query?: string; category?: string; safe?: boolean; offset?: number; limit?: number },
): Promise<{ items: CostumeItem[]; total: number }> {
  const params = new URLSearchParams()
  if (options.source === 'anime') params.set('source', 'anime')
  if (options.query !== undefined && options.query !== '') params.set('q', options.query)
  if (options.category !== undefined && options.category !== '') params.set('category', options.category)
  if (options.safe === true) params.set('safe', '1')
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  const res = await fetch(`${API}/costumes?${params.toString()}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; items?: unknown; total?: unknown; message?: unknown })
    : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取服装失败：HTTP ${res.status}`)
  }
  return {
    items: Array.isArray(bag.items) ? (bag.items as CostumeItem[]) : [],
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

/** 取服装库统计。 */
export async function fetchCostumeStats(source?: CostumeSource): Promise<CostumeStats> {
  const suffix = source === 'anime' ? '?source=anime' : ''
  const res = await fetch(`${API}/costumes/stats${suffix}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取服装统计失败：HTTP ${res.status}`)
  }
  return {
    total: typeof bag.total === 'number' ? bag.total : 0,
    adultCount: typeof bag.adultCount === 'number' ? bag.adultCount : 0,
    safeCount: typeof bag.safeCount === 'number' ? bag.safeCount : 0,
    categories: (bag.categories !== null && typeof bag.categories === 'object' ? bag.categories : {}) as Record<string, number>,
    attribution: typeof bag.attribution === 'string' ? bag.attribution : '',
    source: typeof bag.source === 'string' ? bag.source : '',
    origin: typeof bag.origin === 'string' ? bag.origin : '',
  }
}

/** 角色库的一条（列表用）。 */
export interface CharacterHit {
  id: string
  name: string
  subtitle: string
  brand: string
  alt: string
  preview: string
  slots: string[]
}

export interface CharacterStatsView {
  characterCount: number
  brands: Record<string, number>
  slotCount: number
  license: string
  attribution: string
  source: string
  origin: string
  commit: string
}

/** 查角色（面板用）。 */
export async function fetchCharacters(
  options: { query?: string; brand?: string; offset?: number; limit?: number },
): Promise<{ items: CharacterHit[]; total: number }> {
  const params = new URLSearchParams()
  if (options.query !== undefined && options.query !== '') params.set('q', options.query)
  if (options.brand !== undefined && options.brand !== '') params.set('brand', options.brand)
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  const res = await fetch(`${API}/characters?${params.toString()}`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; items?: unknown; total?: unknown; message?: unknown })
    : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取角色失败：HTTP ${res.status}`)
  }
  return {
    items: Array.isArray(bag.items) ? (bag.items as CharacterHit[]) : [],
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

/** 取角色库统计（品牌分布、许可、来源）。 */
export async function fetchCharacterStats(): Promise<CharacterStatsView> {
  const res = await fetch(`${API}/characters/stats`)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取角色统计失败：HTTP ${res.status}`)
  }
  return {
    characterCount: typeof bag.characterCount === 'number' ? bag.characterCount : 0,
    brands: (bag.brands !== null && typeof bag.brands === 'object' ? bag.brands : {}) as Record<string, number>,
    slotCount: typeof bag.slotCount === 'number' ? bag.slotCount : 0,
    license: typeof bag.license === 'string' ? bag.license : '',
    attribution: typeof bag.attribution === 'string' ? bag.attribution : '',
    source: typeof bag.source === 'string' ? bag.source : '',
    origin: typeof bag.origin === 'string' ? bag.origin : '',
    commit: typeof bag.commit === 'string' ? bag.commit : '',
  }
}

/** 角色图的字节地址（服务端代理，浏览器不直连 GitHub）。 */
export function characterImageUrl(id: string, slot: string): string {
  return `${API}/characters/image?id=${encodeURIComponent(id)}&slot=${encodeURIComponent(slot)}`
}

/** 把某个槽位落盘到 uploads，返回绝对路径。 */
export async function fetchCharacterFile(id: string, slot: string): Promise<{ file: string; mediaType: string }> {
  const res = await fetch(`${API}/characters/fetch?id=${encodeURIComponent(id)}&slot=${encodeURIComponent(slot)}`, { method: 'POST' })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取图失败：HTTP ${res.status}`)
  }
  return {
    file: typeof bag.file === 'string' ? bag.file : '',
    mediaType: typeof bag.mediaType === 'string' ? bag.mediaType : '',
  }
}

/** 服装图的字节地址（服务端代理，浏览器不直连第三方图床）。 */
/**
 * 一张服装图的地址。
 *
 * `source` 必须带上：两库的 id 同格式（`SPR-xxxx`），不带的话服务端按写实版取，
 * 面板切到二次元后列表换了、图却没换 —— 这正是第一版漏掉的。
 */
export function costumeImageUrl(id: string, size: 'thumb' | 'preview' | 'full' = 'thumb', source?: CostumeSource): string {
  const suffix = source === 'anime' ? '&source=anime' : ''
  return `${API}/costumes/image?id=${encodeURIComponent(id)}&size=${size}${suffix}`
}

/** 把某套服装的图落盘到 uploads，返回本机路径。 */
export async function fetchCostumeFile(id: string, size: 'thumb' | 'preview' | 'full' = 'full', source?: CostumeSource): Promise<{ file: string; keywords: string }> {
  const res = await fetch(`${API}/costumes/fetch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(source === 'anime' ? { id, size, source: 'anime' } : { id, size }),
  })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object'
    ? (data as { ok?: unknown; file?: unknown; message?: unknown; costume?: { keywords?: unknown } })
    : null
  if (bag?.ok !== true || typeof bag.file !== 'string') {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `取服装图失败：HTTP ${res.status}`)
  }
  const keywords = bag.costume !== undefined && typeof bag.costume.keywords === 'string' ? bag.costume.keywords : ''
  return { file: bag.file, keywords }
}

/** 一条环境自检结论（与服务端 `DoctorItem` 同形）。 */
export interface DoctorItem {
  id: string
  title: string
  level: 'ok' | 'warn' | 'fail'
  detail: string
  fix?: string
}

/** 一次自检的结论。 */
export interface DoctorReport {
  ok: boolean
  items: DoctorItem[]
  hostContractErrors?: HostContractIssueView[]
}

/** 跑一次环境自检。 */
export async function fetchDoctor(): Promise<DoctorReport> {
  const data = await apiJson('/doctor')
  const report = data.report
  if (report === null || typeof report !== 'object') throw new Error('自检没有返回结论')
  const bag = report as { ok?: unknown; items?: unknown; hostContractErrors?: unknown }
  const hostErrors = Array.isArray(bag.hostContractErrors)
    ? (bag.hostContractErrors as HostContractIssueView[])
    : Array.isArray(data.hostContractErrors)
      ? (data.hostContractErrors as HostContractIssueView[])
      : undefined
  return {
    ok: bag.ok === true,
    items: Array.isArray(bag.items) ? (bag.items as DoctorItem[]) : [],
    ...(hostErrors === undefined ? {} : { hostContractErrors: hostErrors }),
  }
}

/** 一键生成结果。 */
export interface BootstrapResult {
  created: string[]
  skipped: string[]
  blocked?: string
}

/**
 * 按本机模型生成基础模板。
 *
 * @param kinds - 只生成这几类；省略则全部。
 */
export async function bootstrapWorkflowTemplates(kinds?: readonly string[]): Promise<BootstrapResult> {
  const qs = kinds === undefined || kinds.length === 0 ? '' : `?kinds=${encodeURIComponent(kinds.join(','))}`
  const res = await fetch(`${API}/workflows/bootstrap${qs}`, { method: 'POST' })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag === null || bag.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `生成模板失败：HTTP ${res.status}`)
  }
  return {
    created: Array.isArray(bag.created) ? (bag.created as string[]) : [],
    skipped: Array.isArray(bag.skipped) ? (bag.skipped as string[]) : [],
    ...(typeof bag.blocked === 'string' ? { blocked: bag.blocked } : {}),
  }
}

// ── 统一素材中心 API ──

import type {
  MaterialCollectionHit,
  MaterialHit,
  MaterialMedia,
  MaterialPackManifest,
  MaterialRole,
} from '../shared/materials/types.js'

export type MaterialPackManifestView = MaterialPackManifest
export type MaterialHitView = MaterialHit
export type MaterialCollectionHitView = MaterialCollectionHit

export async function fetchMaterialPacks(): Promise<MaterialPackManifestView[]> {
  const data = await apiJson('/materials/packs')
  return Array.isArray(data.packs) ? (data.packs as MaterialPackManifestView[]) : []
}

export async function searchMaterials(params: {
  pack?: string
  query?: string
  role?: MaterialRole | ''
  category?: string
  subcategory?: string
  safe?: boolean
  limit?: number
  offset?: number
}): Promise<{ items: MaterialHitView[]; total: number; countsByPack?: Record<string, number> }> {
  const qs: Record<string, string> = {}
  if (params.pack !== undefined && params.pack !== '') qs.pack = params.pack
  if (params.query !== undefined && params.query !== '') qs.q = params.query
  if (params.role !== undefined && params.role !== '') qs.role = params.role
  if (params.category !== undefined && params.category !== '') qs.category = params.category
  if (params.subcategory !== undefined && params.subcategory !== '') qs.subcategory = params.subcategory
  if (params.safe === true) qs.safe = '1'
  if (params.limit !== undefined) qs.limit = String(params.limit)
  if (params.offset !== undefined && params.offset > 0) qs.offset = String(params.offset)
  const data = await apiJson('/materials/search', qs)
  return {
    items: Array.isArray(data.items) ? (data.items as MaterialHitView[]) : [],
    total: typeof data.total === 'number' ? data.total : 0,
    ...(data.countsByPack !== undefined ? { countsByPack: data.countsByPack as Record<string, number> } : {}),
  }
}

export async function fetchMaterialCollections(params: {
  pack?: string
  query?: string
  limit?: number
  offset?: number
}): Promise<{ items: MaterialCollectionHitView[]; total: number }> {
  const qs: Record<string, string> = {}
  if (params.pack !== undefined && params.pack !== '') qs.pack = params.pack
  if (params.query !== undefined && params.query !== '') qs.q = params.query
  if (params.limit !== undefined) qs.limit = String(params.limit)
  if (params.offset !== undefined && params.offset > 0) qs.offset = String(params.offset)
  const data = await apiJson('/materials/collections', qs)
  return {
    items: Array.isArray(data.items) ? (data.items as MaterialCollectionHitView[]) : [],
    total: typeof data.total === 'number' ? data.total : 0,
  }
}

/** 读取单条素材完整详情（组合卡成员点击预览用）。 */
export async function fetchMaterialEntry(ref: string): Promise<MaterialHitView> {
  const data = await apiJson('/materials/entry', { ref })
  if (data.entry === undefined || data.entry === null) {
    throw new Error(`找不到素材：${ref}`)
  }
  return data.entry as MaterialHitView
}

/** 统一素材取图 URL：强制携带完整 `ref`（`${packId}:${id}`）与 `slot`，跨库零撞号。 */
export function materialImageUrl(ref: string, slot = '', size: 'thumb' | 'full' = 'thumb'): string {
  const qs = new URLSearchParams({ ref, size })
  if (slot !== '') qs.set('slot', slot)
  return `${API}/materials/image?${qs.toString()}`
}

/** 为带 crop 的远端拼图板返回按图板路径稳定寻址的 URL，同板多格共享浏览器缓存。 */
export function materialMediaUrl(
  item: Pick<MaterialHitView, 'packId' | 'ref'>,
  media: Pick<MaterialMedia, 'slot' | 'thumb' | 'full' | 'crop'>,
  size: 'thumb' | 'full' = 'thumb',
): string {
  if (media.crop !== undefined && item.packId === 'atlas') {
    const file = size === 'full' ? media.full : (media.thumb || media.full)
    if (file !== '') {
      const qs = new URLSearchParams({ pack: item.packId, file })
      return `${API}/materials/image?${qs.toString()}`
    }
  }
  return materialImageUrl(item.ref, media.slot, size)
}

export async function materializeMaterial(body: {
  ref: string
  slot?: string
  size?: 'thumb' | 'full'
  croppedDataUrl?: string
}): Promise<{ file: string; mediaType: string; cropped?: boolean; note?: string }> {
  const res = await fetch(`${API}/materials/fetch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag?.ok !== true || typeof bag.file !== 'string') {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `落盘失败：HTTP ${res.status}`)
  }
  return {
    file: bag.file,
    mediaType: typeof bag.mediaType === 'string' ? bag.mediaType : 'image/png',
    ...(typeof bag.cropped === 'boolean' ? { cropped: bag.cropped } : {}),
    ...(typeof bag.note === 'string' ? { note: bag.note } : {}),
  }
}

export async function createPersonalMaterial(body: Record<string, unknown>): Promise<MaterialHitView> {
  const res = await fetch(`${API}/materials/personal/entries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag?.ok !== true || bag.entry === undefined) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `创建失败：HTTP ${res.status}`)
  }
  return bag.entry as MaterialHitView
}

export async function updatePersonalMaterial(body: Record<string, unknown>): Promise<MaterialHitView> {
  const res = await fetch(`${API}/materials/personal/entry`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag?.ok !== true || bag.entry === undefined) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `更新失败：HTTP ${res.status}`)
  }
  return bag.entry as MaterialHitView
}

export async function deletePersonalMaterial(id: string): Promise<void> {
  const res = await fetch(`${API}/materials/personal/entry?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `删除失败：HTTP ${res.status}`)
  }
}

export async function savePersonalCollection(body: {
  id?: string
  name: string
  description?: string
  palette?: string
  refs: string[]
  prompt?: string
}): Promise<void> {
  const res = await fetch(`${API}/materials/personal/collections`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `保存组合卡失败：HTTP ${res.status}`)
  }
}

export async function deletePersonalCollection(id: string): Promise<void> {
  const res = await fetch(`${API}/materials/personal/collections?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `删除组合卡失败：HTTP ${res.status}`)
  }
}

export function exportPersonalMaterialsUrl(): string {
  return `${API}/materials/personal/export`
}

export async function importPersonalMaterials(
  file: Blob,
  mode: 'merge' | 'rename' = 'merge',
): Promise<{ added: number; skipped: number; renamed: number; collectionsAdded: number }> {
  const res = await fetch(`${API}/materials/personal/import?mode=${mode}`, {
    method: 'POST',
    body: file,
  })
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if (!res.ok || bag?.ok !== true) {
    throw new Error(typeof bag?.message === 'string' ? bag.message : `导入失败：HTTP ${res.status}`)
  }
  return {
    added: typeof bag.added === 'number' ? bag.added : 0,
    skipped: typeof bag.skipped === 'number' ? bag.skipped : 0,
    renamed: typeof bag.renamed === 'number' ? bag.renamed : 0,
    collectionsAdded: typeof bag.collectionsAdded === 'number' ? bag.collectionsAdded : 0,
  }
}
