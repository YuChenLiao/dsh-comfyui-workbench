import { watchProgress } from '../comfy/progress.js'
import type { ComfyClient } from '../comfy/index.js'
import type { LoggerLike } from '../foundation/logger.js'
import { getProcessSlot } from '../foundation/process-state.js'
import { isInterrupted } from './pending-store.js'
import type { RunOutcome } from './runner.js'

/** 后台通知统一抬头：防止模型把插件状态回报误当成用户的新指令而擅自重跑。 */
export const NOTICE_HEADER = '[插件状态回传，非用户新指令] 以下为后台出图状态回报，请仅向用户汇报结果，除非用户先前明确要求后续步骤，否则不要擅自重新提交出图。'

/** 给后台通知包上防误触抬头。 */
export function formatNoticeEnvelope(body: string): string {
  return `${NOTICE_HEADER}\n\n${body}`
}

/**
 * 产物收完后的回调。
 *
 * **回调抛错会被吞掉**：索引是派生的（真源是 sidecar），登记失败不该让一次成功的
 * 出图变成失败，更不该挡住已经攒好的通知。
 */
export type CollectedCallback = (outcome: RunOutcome) => void

/** 调一次回调，只兜错不上报（登记失败会由调用方自己 `warn`）。 */
export function notifyCollected(callback: CollectedCallback | undefined, outcome: RunOutcome): void {
  if (callback === undefined) return
  try {
    callback(outcome)
  } catch {
    // 派生数据：登记失败不影响这次运行，也不影响通知
  }
}

/** 正在等待的运行。 */
export interface Watcher {
  timer: NodeJS.Timeout
  startedAt: number
  stop: () => void
  cancel?: () => void
}

/**
 * 注册表里后台轮询用到的最小方法面。
 *
 * `run` 与 `tools` 互不允许依赖（`tests/arch.mjs` 双向检查），
 * 所以不 import `RunRegistry` 的类型，只声明用到的形状。
 */
export interface QueueRegistry {
  update: (promptId: string, patch: object) => void
  get: (promptId: string) => { state?: string; startedAt?: number } | undefined
  /** 存一帧潜空间预览（可选：裁剪过的部署可能不提供）。 */
  setPreview?: (promptId: string, mime: string, bytes: Uint8Array) => void
}

/** 活跃的等待者：promptId → watcher（跨 bundle 共享，插件卸载或续查可统一感知）。 */
export const watchers = getProcessSlot('run-watchers', () => new Map<string, Watcher>())

/** 所有活着的进度订阅（跨 bundle 共享）；插件卸载时要一起断。 */
export const progressStops = getProcessSlot('run-progress-stops', () => new Set<() => void>())

/** 查询某条运行是否已有活跃后台 watcher（续查路径避免重复替换带 BatchCollector 的 watcher）。 */
export function hasWatcher(promptId: string): boolean {
  return watchers.has(promptId)
}

/**
 * 将由驱动层后台协程接管的任务纳入统一 watcher 表，
 * 确保同一 `promptId` 最多只挂一个后台盯守，且可被 `hasWatcher` / `stopWatcher` / `stopAllWatchers` 感知与取消。
 */
export function registerBackgroundWatcher(
  promptId: string,
  hooks: { stop: () => void; cancel?: () => void },
): () => void {
  const dummyTimer = setTimeout(() => {}, 0)
  clearTimeout(dummyTimer)
  const entry: Watcher = {
    timer: dummyTimer,
    startedAt: Date.now(),
    stop: () => {
      if (watchers.get(promptId) === entry) watchers.delete(promptId)
      hooks.stop()
    },
    ...(hooks.cancel === undefined
      ? {}
      : {
        cancel: () => {
          if (watchers.get(promptId) === entry) watchers.delete(promptId)
          hooks.cancel?.()
        },
      }),
  }
  watchers.set(promptId, entry)
  return () => {
    if (watchers.get(promptId) === entry) watchers.delete(promptId)
  }
}

/**
 * 停止指定 `promptId` 的后台 watcher / sweep 及其进度订阅。
 *
 * - 续查拿到终态时调 `stopWatcher(id)`，防止旧 watcher 再发一次重复提醒；
 * - 面板点中断时调 `stopWatcher(id, { cancelled: true })`，立即静默停表并通知批次收集器收敛。
 */
export function stopWatcher(promptId: string, options?: { cancelled?: boolean }): boolean {
  const current = watchers.get(promptId)
  if (current === undefined) return false
  if (options?.cancelled === true && current.cancel !== undefined) {
    current.cancel()
  } else {
    current.stop()
  }
  return true
}

/** 停掉全部等待者（插件卸载时调用）。 */
export function stopAllWatchers(): void {
  for (const watcher of [...watchers.values()]) watcher.stop()
  watchers.clear()
  // 进度连接也要断：插件卸载/热重载时不清的话，socket 会残留到进程结束
  for (const stopProgress of progressStops) {
    try {
      stopProgress()
    } catch {
      // 已经断了
    }
  }
  progressStops.clear()
}

/**
 * 从 `/queue` 同步「正在跑 / 排队第几」。
 *
 * `watchRun` 与 `sweepRun` 共用。纯观测动作：查不到就保持上一次的状态，绝不影响判完成。
 */
export async function syncQueueState(
  client: ComfyClient,
  promptId: string,
  registry: QueueRegistry | undefined,
  options?: { isStillValid?: () => boolean },
): Promise<void> {
  if (registry === undefined) return
  const canUpdate = (): boolean => {
    if (isInterrupted(promptId)) return false
    if (options?.isStillValid?.() === false) return false
    const state = registry.get(promptId)?.state
    return state === undefined || state === 'queued' || state === 'running'
  }
  if (!canUpdate()) return
  try {
    const queue = await client.queue()
    if (!canUpdate()) return
    const runningAt = queue.running.indexOf(promptId)
    const pendingAt = queue.pending.indexOf(promptId)
    if (runningAt >= 0) {
      // queuePosition 0 表示"正在跑"；1 表示"下一个就轮到"。
      registry.update(promptId, {
        state: 'running',
        startedAt: registry.get(promptId)?.startedAt ?? Date.now(),
        queuePosition: 0,
      })
    } else if (pendingAt >= 0) {
      registry.update(promptId, { state: 'queued', queuePosition: pendingAt + 1 })
    }
  } catch {
    // 查不到就保持上一次的状态，不影响下面判完成
  }
}

/**
 * 订阅一条运行的 `/ws` 进度与潜空间预览帧。
 *
 * `watchRun`（对话工具）与 `sweepRun`（面板/无会话通道）共用同一份接线。
 */
export function attachProgress(options: {
  enabled: boolean
  client: ComfyClient
  promptId: string
  registry?: QueueRegistry | undefined
  logger?: LoggerLike | undefined
}): () => void {
  if (!options.enabled) return () => {}

  const wsInfo = typeof (options.client as { wsConnectInfo?: () => { apiPrefix: string; wsTokenParam: string; wsToken: string } }).wsConnectInfo === 'function'
    ? (options.client as { wsConnectInfo: () => { apiPrefix: string; wsTokenParam: string; wsToken: string } }).wsConnectInfo()
    : undefined
  const unsubscribe = watchProgress(options.client.baseUrl, options.promptId, tick => {
    try {
      const current = options.registry?.get(options.promptId)
      if (isInterrupted(options.promptId)) return
      if (current !== undefined && current.state !== 'queued' && current.state !== 'running') return
      const patch: Record<string, unknown> = {
        progress: {
          value: tick.value,
          max: tick.max,
          ...(tick.node === undefined ? {} : { node: tick.node }),
        },
      }
      // ComfyUI 开始推本任务的采样进度时它一定已经在跑了：不必等到下一次 /queue 轮询
      if (current?.state === 'queued') {
        patch.state = 'running'
        patch.startedAt = current.startedAt ?? Date.now()
        patch.queuePosition = 0
      }
      options.registry?.update(options.promptId, patch)
    } catch {
      // 写不进去就算了
    }
  }, {
    clientId: options.client.clientId,
    ...(wsInfo === undefined ? {} : {
      apiPrefix: wsInfo.apiPrefix,
      wsTokenParam: wsInfo.wsTokenParam,
      wsToken: wsInfo.wsToken,
    }),
    onPreview: frame => {
      try {
        options.registry?.setPreview?.(options.promptId, frame.mime, frame.bytes)
      } catch {
        // 存不进去不影响出图
      }
    },
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  })

  let stopped = false
  const stop = (): void => {
    if (stopped) return
    stopped = true
    progressStops.delete(stop)
    try {
      unsubscribe()
    } catch {
      // 已经断了
    }
  }
  progressStops.add(stop)
  return stop
}
