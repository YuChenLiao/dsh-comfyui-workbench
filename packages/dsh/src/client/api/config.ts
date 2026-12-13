import type { ActiveCloudSummary, DriverCapabilitiesView } from './cloud.js'
import { apiJson, apiPost } from './http.js'

/** 面板开关的当前状态。`source` 说明这个值是面板改的还是配置来的。 */
export interface TogglesView {
  progressStream: boolean
  progressStreamSource: 'toggle' | 'config'
  /** 出图默认等不等：`async` 提交完就还控制权，`sync` 等到产物落盘。 */
  runWait: 'async' | 'sync'
  runWaitSource: 'toggle' | 'config'
  /** 后台出图提醒策略：`off`（默认静默）| `done-only`（仅成功提醒）| `all`（成功与真实失败提醒）。 */
  notifyMode: 'off' | 'done-only' | 'all'
  notifyModeSource: 'toggle' | 'config'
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
  /** 当前运行模式与能力矩阵（支持免重启热切换）。 */
  mode?: string
  capabilities?: DriverCapabilitiesView
  activeCloud?: ActiveCloudSummary | null
}

/** 控制条要的状态：显存 + 活跃任务 + 服务。三样一起拿，少一次往返。 */
export interface ServiceStats {
  service: unknown
  mode?: string
  capabilities?: DriverCapabilitiesView
  activeCloud?: ActiveCloudSummary | null
  gpu: Array<{ name: string; vramTotal: number; vramFree: number; vramUsedPct: number }>
  active: Array<{
    promptId?: string
    state?: string
    workflowId?: string
    queuePosition?: number
    progress?: { value: number; max: number }
  }>
}

/** 诊断项可执行的一步动作。 */
export type DoctorActionKind = 'discover' | 'start-service' | 'open-settings' | 'bootstrap' | 'copy-report'

/** 一条环境自检结论（与服务端 `DoctorItem` 同形）。 */
export interface DoctorItem {
  id: string
  title: string
  level: 'ok' | 'warn' | 'fail'
  detail: string
  fix?: string
  action?: { kind: DoctorActionKind; label: string }
}

/** 本机端口与安装目录自动探测结果。 */
export interface DiscoverResult {
  probedEndpoints: Array<{ baseUrl: string; label: string; reachable: boolean; gpuSummary?: string }>
  recommendedBaseUrl?: string
  installDir?: string
  installCandidates: string[]
}

/** 一次自检的结论。 */
export interface DoctorReport {
  ok: boolean
  items: DoctorItem[]
  hostContractErrors?: HostContractIssueView[]
}

/** 切一个面板开关（写 `settings.json`，下一次提交生效，不用重启）。 */
export async function setProgressStream(progressStream: boolean | null): Promise<TogglesView> {
  return postToggles({ progressStream })
}

/** 切「出图默认等不等」这个面板开关。 */
export async function setRunWait(runWait: 'async' | 'sync' | null): Promise<TogglesView> {
  return postToggles({ runWait })
}

/** 切「后台出图提醒策略」这个面板开关。 */
export async function setNotifyMode(notifyMode: 'off' | 'done-only' | 'all' | null): Promise<TogglesView> {
  return postToggles({ notifyMode })
}

async function postToggles(patch: Record<string, unknown>): Promise<TogglesView> {
  const bag = await apiPost('/config', patch, { errorLabel: '保存失败', requireHttpOk: false })
  const toggles = bag.toggles !== null && typeof bag.toggles === 'object' ? (bag.toggles as TogglesView) : null
  if (toggles === null) throw new Error('宿主没有返回开关状态。')
  return toggles
}

/** 取宿主配置。 */
export async function fetchConfig(): Promise<HostConfig> {
  const data = await apiJson('/config')
  const bag = data.config !== null && typeof data.config === 'object' ? (data.config as HostConfig) : null
  if (bag === null) throw new Error('宿主没有返回配置。')
  return bag
}

/** 只读探测本机 ComfyUI 端口与安装目录。 */
export async function discoverService(): Promise<DiscoverResult> {
  const bag = await apiPost('/service/discover', undefined, { errorLabel: '探测失败', requireHttpOk: false })
  return bag as unknown as DiscoverResult
}

/** 让 ComfyUI 释放显存。 */
export async function freeMemory(): Promise<void> {
  await apiPost('/free', undefined, { errorLabel: '释放失败', requireHttpOk: false })
}

/** 取显存与活跃任务。服务离线时 gpu 为空、service 仍然有状态。 */
export async function fetchServiceStats(): Promise<ServiceStats> {
  const bag = await apiJson('/service/stats')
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
    ? bag.active
      .filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
      .map(item => {
        const rawProgress = item.progress
        const progress = rawProgress !== null && typeof rawProgress === 'object'
          ? (() => {
              const value = Number((rawProgress as { value?: unknown }).value)
              const max = Number((rawProgress as { max?: unknown }).max)
              return Number.isFinite(value) && Number.isFinite(max) && max > 0 ? { value, max } : undefined
            })()
          : undefined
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
  return {
    service: bag.service ?? null,
    ...(typeof bag.mode === 'string' ? { mode: bag.mode } : {}),
    ...(bag.capabilities !== null && typeof bag.capabilities === 'object'
      ? { capabilities: bag.capabilities as DriverCapabilitiesView }
      : {}),
    ...(bag.activeCloud !== undefined ? { activeCloud: (bag.activeCloud as ActiveCloudSummary | null) } : {}),
    gpu,
    active,
  }
}

/** 中断当前任务。 */
export async function interruptRun(): Promise<void> {
  await apiPost('/interrupt', undefined, { errorLabel: '中断失败', requireHttpOk: false })
}

/** 触发拉起本机托管或复用外部 ComfyUI（非阻塞，进度由 `/service/stats` 反映）。 */
export async function startService(): Promise<{ started: boolean; service?: unknown }> {
  const body = await apiPost('/service/start', undefined, { errorLabel: '启动失败' })
  return {
    started: body.started === true,
    ...(body.service === undefined ? {} : { service: body.service }),
  }
}

/** 停掉本插件拉起的 ComfyUI 进程（外部实例不会被停）。 */
export async function stopService(): Promise<{ stopped: boolean; message?: string }> {
  const body = await apiPost('/service/stop', undefined, { errorLabel: '停止失败', requireHttpOk: false })
  return {
    stopped: body.stopped === true,
    ...(typeof body.message === 'string' ? { message: body.message } : {}),
  }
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
