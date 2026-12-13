/**
 * 对话流里的出图卡片（`tool.call.toolview`）。
 *
 * 为什么自己画而不复用宿主的 `tool.call.images`：那个子槽位是 `single`，且已被内置
 * `read_image` 的 toolview 占用 —— 第二个占位者会在加载时抛错。所以图片/视频预览
 * 都在本组件里自绘，走 `/api/file` 与 `/api/run-preview`。
 *
 * 覆盖三个工具的全部形态（`comfyui_run` / `comfyui_run_batch` / `comfyui_rerun`）：
 * - preparing / start：准备中；
 * - 异步提交（单图 `pending:true + promptId` 或批量/重跑 `promptIds[]`）：
 *   轮询 `/run-status` 拿排队位次、实时采样百分比、当前活跃任务的 `previewSeq` 潜空间预览，
 *   并随各条完成逐张追加缩略图；全部进终态后自动停表；
 * - 同步完成（顶层 `artifacts` 或 `results[].artifacts`）：直接渲染全部产物缩略图。
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { API, fileUrl } from '../api.js'
import type { ToolViewProps } from '../host/props.js'
import CARD_CSS from './ToolRunCard.css'

/** `/run-status` 的单条响应（只声明用得到的字段）。 */
interface RunSnapshot {
  found: boolean
  promptId?: string
  state?: string
  queuePosition?: number
  progress?: { value: number; max: number }
  /** 非空表示后端内存里已有最新潜空间预览帧，每次新帧递增。 */
  previewSeq?: number
  artifacts?: Array<{ path: string }>
  error?: { code?: string; message?: string }
}

/** 批量/重跑结果里的单条条目。 */
interface ToolResultItem {
  index?: number
  ok?: boolean
  promptId?: string
  pending?: boolean
  artifacts?: Array<string | { path?: string }>
  error?: string
  code?: string
}

/** 我们工具结果的形状（`jsonOutput` 保证它是 JSON 文本）。 */
interface ToolResult {
  ok?: boolean
  pending?: boolean
  cancelled?: boolean
  code?: string
  promptId?: string
  promptIds?: unknown[]
  submitted?: number
  failed?: number
  count?: number
  results?: ToolResultItem[]
  artifacts?: Array<string | { path?: string }>
  message?: string
  error?: string
  note?: string
  notes?: string[]
}

/** 轮询间隔。异步追踪 2 秒一次；同步等待中（start 阶段）1.2 秒一次以便尽快抓到首帧与百分比。 */
const POLL_MS = 2_000
const START_POLL_MS = 1_200

/** 从 start 阶段的 argsRaw 预估批量总条数（如 runs.length / grid 笛卡尔积 / rerun count）。 */
export function expectedCountFromArgs(argsRaw: string): number {
  const trimmed = argsRaw.trim()
  if (trimmed === '' || trimmed[0] !== '{') return 0
  try {
    const parsed = JSON.parse(trimmed) as {
      runs?: unknown
      grid?: unknown
      count?: unknown
    }
    if (Array.isArray(parsed.runs) && parsed.runs.length > 0) return parsed.runs.length
    if (parsed.grid !== null && typeof parsed.grid === 'object' && !Array.isArray(parsed.grid)) {
      const dims = Object.values(parsed.grid as Record<string, unknown>)
      if (dims.length > 0 && dims.every(item => Array.isArray(item) && item.length > 0)) {
        const product = dims.reduce<number>((acc, item) => acc * (item as unknown[]).length, 1)
        if (product > 0 && product <= 20) return product
      }
    }
    if (typeof parsed.count === 'number' && Number.isFinite(parsed.count) && parsed.count >= 1) {
      return Math.min(20, Math.round(parsed.count))
    }
  } catch {
    // 参数未完整传输或非 JSON 时安全退回 0
  }
  return 0
}

/** 终态判定：进入这些状态后不再有进度或预览帧。 */
function isTerminalState(state: string | undefined): boolean {
  return state === 'done' || state === 'failed' || state === 'cancelled' || state === 'unknown'
}

/** 从数组项里提取产物路径。 */
function collectPaths(list: unknown, out: string[], seen: Set<string>): void {
  if (!Array.isArray(list)) return
  for (const item of list) {
    const p = typeof item === 'string'
      ? item
      : (item !== null && typeof item === 'object' && typeof (item as { path?: unknown }).path === 'string'
        ? (item as { path: string }).path
        : '')
    if (p !== '' && !seen.has(p)) {
      seen.add(p)
      out.push(p)
    }
  }
}

/** 把工具结果文本解析成结构化对象；不是 JSON 就返回 undefined。 */
export function parseToolResult(text: string): ToolResult | undefined {
  const trimmed = text.trim()
  if (trimmed === '' || trimmed[0] !== '{') return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return parsed !== null && typeof parsed === 'object' ? (parsed as ToolResult) : undefined
  } catch {
    return undefined
  }
}

/** 从结果里取出产物路径（兼容单图顶层 `artifacts` 与批量/重跑 `results[].artifacts`）。 */
export function artifactPathsOf(result: ToolResult | undefined): string[] {
  if (result === undefined) return []
  const out: string[] = []
  const seen = new Set<string>()
  collectPaths(result.artifacts, out, seen)
  if (Array.isArray(result.results)) {
    for (const item of result.results) {
      if (item !== null && typeof item === 'object') collectPaths(item.artifacts, out, seen)
    }
  }
  return out
}

/**
 * 提取仍需向 `/run-status` 轮询跟踪的 `promptId` 列表。
 *
 * 三个工具的异步返回形状不同：
 * - `comfyui_run`：`{ pending: true, promptId }`
 * - `comfyui_run_batch`：`{ promptIds: [...], results: [{ ok: true, promptId }] }`（异步项无 `artifacts`）
 * - `comfyui_rerun`：`{ promptIds: [...] }`（异步时无 `results` 与 `artifacts`）
 *
 * 同步完成的项已经带了 `artifacts`，不会放进跟踪列表。
 */
export function trackedPromptIdsOf(result: ToolResult | undefined): string[] {
  if (result === undefined || result.ok === false) return []
  const out: string[] = []
  const seen = new Set<string>()
  const push = (id: unknown): void => {
    if (typeof id === 'string' && id !== '' && !seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }

  // 1. 单图异步（comfyui_run）
  if (result.pending === true) push(result.promptId)

  // 2. 批量/重跑带 results（comfyui_run_batch，以及同步模式的 comfyui_rerun）
  if (Array.isArray(result.results) && result.results.length > 0) {
    for (const item of result.results) {
      if (item === null || typeof item !== 'object' || item.ok === false) continue
      const hasArtifacts = Array.isArray(item.artifacts) && item.artifacts.length > 0
      if (item.pending === true || !hasArtifacts) push(item.promptId)
    }
    return out
  }

  // 3. 批量/重跑不带 results，只有 promptIds（如异步 comfyui_rerun）
  if (Array.isArray(result.promptIds) && result.promptIds.length > 0) {
    const hasTopArtifacts = Array.isArray(result.artifacts) && result.artifacts.length > 0
    if (!hasTopArtifacts) {
      for (const id of result.promptIds) push(id)
    }
  }

  return out
}

/** 按扩展名判断是不是视频（相册那边同一套判定，这里只用得着这两种）。 */
export function isVideoPath(path: string): boolean {
  return /\.(mp4|webm|mkv|avi|mov)$/i.test(path)
}

/**
 * 出图卡片。
 *
 * @param props - 适配层归一化后的 props。
 */
export function ToolRunCard(props: ToolViewProps): React.ReactElement {
  const { callId, toolName, phase, text, isError, errorCode, argsRaw } = props
  const result = phase === 'result' ? parseToolResult(text) : undefined

  const resultTrackedIds = useMemo(
    () => (phase === 'result' && !isError ? trackedPromptIdsOf(result) : []),
    [phase, isError, result],
  )
  const resultTrackedKey = resultTrackedIds.join(',')
  const resultTracking = resultTrackedIds.length > 0
  const startTracking = phase === 'start' && !isError && callId !== ''
  const expectedBatchTotal = useMemo(() => expectedCountFromArgs(argsRaw), [argsRaw])
  const done = useMemo(() => artifactPathsOf(result), [result])

  const [callRunIds, setCallRunIds] = useState<string[]>([])
  const [snapshots, setSnapshots] = useState<Record<string, RunSnapshot>>({})
  /** 只记坏掉的那一帧 `${promptId}:${previewSeq}`，新帧到达自动恢复，不永久锁死。 */
  const [brokenKey, setBrokenKey] = useState('')
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // 1) 同步等待阶段（phase === 'start'）：按 callId 轮询后端已提交的 run，实时展示排队/百分比/预览/已完成缩略图
  useEffect(() => {
    if (!startTracking) return undefined
    let alive = true

    const pullByCall = async (): Promise<void> => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      try {
        const res = await fetch(`${API}/run-status?callId=${encodeURIComponent(callId)}`)
        if (!res.ok) return
        const data = (await res.json()) as { ok?: boolean; runs?: RunSnapshot[] }
        if (!alive || data.ok !== true || !Array.isArray(data.runs)) return

        const ids: string[] = []
        const nextMap: Record<string, RunSnapshot> = {}
        for (const snap of data.runs) {
          if (typeof snap.promptId === 'string' && snap.promptId !== '') {
            ids.push(snap.promptId)
            nextMap[snap.promptId] = snap
          }
        }
        if (ids.length > 0) {
          setCallRunIds(prev => (prev.join(',') === ids.join(',') ? prev : ids))
          setSnapshots(prev => ({ ...prev, ...nextMap }))
        }
      } catch {
        // 轮询失败不打断界面：下一轮继续
      }
    }

    void pullByCall()
    const quickTimer = setTimeout(() => { void pullByCall() }, 350)
    const interval = setInterval(() => { void pullByCall() }, START_POLL_MS)

    const onVisibility = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void pullByCall()
      }
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)

    return () => {
      alive = false
      clearTimeout(quickTimer)
      clearInterval(interval)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [startTracking, callId])

  // 2) 结果阶段（phase === 'result'）：若有异步或超时转后台的 promptId，继续按 promptId(s) 轮询至终态
  useEffect(() => {
    if (!resultTracking) return undefined
    let alive = true
    const ids = resultTrackedKey.split(',').filter(Boolean)

    const stopTimer = (): void => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current)
        timerRef.current = null
      }
    }

    const pull = async (): Promise<void> => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      try {
        const endpoint = ids.length === 1
          ? `${API}/run-status?promptId=${encodeURIComponent(ids[0]!)}`
          : `${API}/run-status?promptIds=${encodeURIComponent(ids.join(','))}`
        const res = await fetch(endpoint)
        if (!res.ok) return
        const data = (await res.json()) as (RunSnapshot & { ok?: boolean; runs?: RunSnapshot[] })
        if (!alive || data.ok !== true) return

        const incoming: RunSnapshot[] = Array.isArray(data.runs)
          ? data.runs
          : [{ ...data, promptId: data.promptId ?? ids[0] }]

        const nextMap: Record<string, RunSnapshot> = {}
        for (const snap of incoming) {
          if (typeof snap.promptId === 'string' && snap.promptId !== '') nextMap[snap.promptId] = snap
        }
        setSnapshots(prev => ({ ...prev, ...nextMap }))

        // 全部已进终态（或重启后记录已无）→ 立即停表，历史卡片不空转
        const settled = ids.every(id => {
          const snap = nextMap[id]
          return snap !== undefined && (!snap.found || isTerminalState(snap.state))
        })
        if (settled) stopTimer()
      } catch {
        // 轮询失败不打断界面：下一轮继续
      }
    }

    void pull()
    timerRef.current = setInterval(() => { void pull() }, POLL_MS)

    const onVisibility = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && timerRef.current !== null) {
        void pull()
      }
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)

    return () => {
      alive = false
      stopTimer()
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [resultTracking, resultTrackedKey])

  const trackedIds = phase === 'result' ? resultTrackedIds : callRunIds
  const tracking = phase === 'result' ? resultTracking : (startTracking && callRunIds.length > 0)

  const trackedSnaps = trackedIds
    .map(id => snapshots[id])
    .filter((snap): snap is RunSnapshot => snap !== undefined)

  const preDoneCount = Array.isArray(result?.results)
    ? result.results.filter(item => item.ok !== false && Array.isArray(item.artifacts) && item.artifacts.length > 0).length
    : 0
  const preFailedCount = Array.isArray(result?.results)
    ? result.results.filter(item => item.ok === false).length
    : (typeof result?.failed === 'number' ? result.failed : 0)

  const liveDoneCount = trackedSnaps.filter(snap => snap.state === 'done').length
  const liveFailedCount = trackedSnaps.filter(snap => snap.state === 'failed').length
  const liveCancelledCount = trackedSnaps.filter(snap => snap.state === 'cancelled').length
  const liveUnknownCount = trackedSnaps.filter(snap => !snap.found || snap.state === 'unknown').length
  const doneTotal = preDoneCount + liveDoneCount
  const failedTotal = preFailedCount + liveFailedCount

  const totalCount = phase === 'result'
    ? (Array.isArray(result?.results) && result.results.length > 0
      ? result.results.length
      : Math.max(
        trackedIds.length,
        Array.isArray(result?.promptIds) ? result.promptIds.length : 0,
        done.length > 0 ? 1 : 0,
      ))
    : Math.max(trackedIds.length, expectedBatchTotal)
  const isBatch = totalCount > 1 || toolName === 'comfyui_run_batch'

  // start 阶段工具尚未返回：即使当前已提交的某一条刚完成，只要还在 start 阶段且总数未满，都不算 allSettled
  const allSettled = phase === 'result' && tracking && trackedIds.every(id => {
    const snap = snapshots[id]
    return snap !== undefined && (!snap.found || isTerminalState(snap.state))
  })

  // 当前活跃的一条（优先 running，其次带 previewSeq 的非终态，再其次 queued）
  const runningSnap = trackedSnaps.find(snap => snap.state === 'running')
  const queuedSnap = trackedSnaps.find(snap => snap.state === 'queued')
  const activeSnap = runningSnap ?? queuedSnap ?? trackedSnaps[0]

  const progress = runningSnap?.progress ?? (!allSettled ? activeSnap?.progress : undefined)
  const percent = progress !== undefined && progress.max > 0
    ? Math.min(100, Math.round((progress.value / progress.max) * 100))
    : undefined

  // 潜空间预览：仅在后端通过 previewSeq 明确告知"有帧"时渲染，绝不盲查 404/JSON
  const previewSnap = !allSettled
    ? (runningSnap?.previewSeq !== undefined
      ? runningSnap
      : trackedSnaps.find(snap => !isTerminalState(snap.state) && snap.previewSeq !== undefined))
    : undefined
  const previewPromptId = previewSnap?.promptId ?? ''
  const previewSeq = previewSnap?.previewSeq
  const previewKey = previewPromptId !== '' && previewSeq !== undefined ? `${previewPromptId}:${previewSeq}` : ''

  // 汇总产物：同步结果 + 轮询回来的已完成条目（去重保序，批量出图时逐张浮现）
  const shots = useMemo(() => {
    const out: string[] = []
    const seen = new Set<string>()
    collectPaths(done, out, seen)
    for (const id of trackedIds) {
      collectPaths(snapshots[id]?.artifacts, out, seen)
    }
    return out
  }, [done, trackedIds, snapshots])

  // 失败判定：工具自身报错（排除用户手动中断），或单图 failed，或批量全部失败
  const singleSnap = trackedIds.length === 1 ? snapshots[trackedIds[0]!] : undefined
  const resultCancelled = result?.cancelled === true
    || result?.code === 'execution_interrupted'
    || result?.code === 'cancelled'
  const singleCancelled = resultCancelled || (phase === 'result' && !isBatch && singleSnap?.state === 'cancelled')
  const allBatchCancelled = isBatch && allSettled && doneTotal === 0 && failedTotal === 0 && liveCancelledCount > 0
  const allBatchFailed = isBatch && allSettled && doneTotal === 0 && failedTotal > 0
  const failure = isError
    || (result?.ok === false && !resultCancelled)
    || (phase === 'result' && !isBatch && singleSnap?.state === 'failed')
    || allBatchFailed

  const firstFailedSnap = trackedSnaps.find(snap => snap.state === 'failed')
  const firstFailedItem = Array.isArray(result?.results) ? result.results.find(item => item.ok === false) : undefined
  const failureText = firstFailedSnap?.error?.message
    ?? firstFailedItem?.error
    ?? result?.error
    ?? result?.message
    ?? (isError ? text || '工具执行失败' : '')

  const stateLabel = (() => {
    if (failure) return errorCode ?? firstFailedSnap?.error?.code ?? 'failed'
    if (singleCancelled || allBatchCancelled) return '已中断'
    if (phase === 'preparing') return '准备中'
    if (phase === 'start') {
      if (!tracking) return '准备中'
      if (isBatch && totalCount > 0) {
        return runningSnap !== undefined || queuedSnap === undefined
          ? `出图中 ${doneTotal}/${totalCount}`
          : `排队中 ${doneTotal}/${totalCount}`
      }
      return singleSnap?.state === 'queued' ? '排队中' : '出图中'
    }
    if (isBatch && totalCount > 0) {
      if (tracking && !allSettled) {
        return runningSnap !== undefined || queuedSnap === undefined
          ? `出图中 ${doneTotal}/${totalCount}`
          : `排队中 ${doneTotal}/${totalCount}`
      }
      if (failedTotal > 0 && liveCancelledCount > 0) return `完成 ${doneTotal}/${totalCount} · 失败 ${failedTotal} · 已中断 ${liveCancelledCount}`
      if (failedTotal > 0) return `完成 ${doneTotal}/${totalCount} · 失败 ${failedTotal}`
      if (liveCancelledCount > 0) return `完成 ${doneTotal}/${totalCount} · 已中断 ${liveCancelledCount}`
      if (liveUnknownCount > 0) return `完成 ${doneTotal}/${totalCount} · 未知 ${liveUnknownCount}`
      return `已完成 ${doneTotal}/${totalCount}`
    }
    if (tracking && !allSettled) return singleSnap?.state === 'queued' ? '排队中' : '出图中'
    if (tracking && singleSnap !== undefined && (!singleSnap.found || singleSnap.state === 'unknown')) return '状态未知'
    return '已完成'
  })()

  const notes: string[] = []
  if (typeof result?.note === 'string' && result.note !== '') notes.push(result.note)
  if (Array.isArray(result?.notes)) {
    for (const item of result.notes) {
      if (typeof item === 'string' && item !== '') notes.push(item)
    }
  }

  return (
    <div className="ctv-card">
      <style>{CARD_CSS}</style>
      <div className="ctv-head">
        <span className="ctv-tool">{toolName}</span>
        <span className={`ctv-state${failure ? ' err' : ''}`}>{stateLabel}</span>
        {activeSnap?.queuePosition !== undefined && activeSnap.queuePosition > 0 && !allSettled
          ? <span className="ctv-meta">队列第 {activeSnap.queuePosition} 位</span>
          : null}
        {percent !== undefined && !allSettled ? <span className="ctv-meta">{percent}%</span> : null}
        {callId !== '' ? <span className="ctv-id">{callId.slice(0, 8)}</span> : null}
      </div>

      {percent !== undefined && !allSettled && !failure ? (
        <div className="ctv-bar"><span style={{ width: `${percent}%` }} /></div>
      ) : null}

      {/* 运行中：潜空间预览帧。后端确认已有 previewSeq 才挂，坏帧随下次 previewSeq 自愈。 */}
      {previewKey !== '' && brokenKey !== previewKey ? (
        <img
          className="ctv-preview"
          alt="潜空间预览"
          src={`${API}/run-preview?promptId=${encodeURIComponent(previewPromptId)}&v=${previewSeq}`}
          onError={() => setBrokenKey(previewKey)}
        />
      ) : null}

      {shots.length > 0 ? (
        <div className="ctv-shots">
          {shots.map(path => (
            <a key={path} className="ctv-shot" href={fileUrl(path)} target="_blank" rel="noreferrer">
              {isVideoPath(path)
                ? <video className="ctv-media" src={fileUrl(path)} controls preload="metadata" />
                : <img className="ctv-media" src={fileUrl(path, true)} alt={path.split(/[\\/]/).pop() ?? '产物'} loading="lazy" />}
            </a>
          ))}
        </div>
      ) : null}

      {failure || (!isBatch && firstFailedSnap !== undefined) ? (
        <div className="ctv-err">{failureText}</div>
      ) : null}

      {notes.length > 0 ? (
        <div className="ctv-note">{notes.join(' · ')}</div>
      ) : null}
    </div>
  )
}
