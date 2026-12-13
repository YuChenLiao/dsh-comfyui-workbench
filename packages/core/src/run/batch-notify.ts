/**
 * 批量提交的通知聚合。
 *
 * 问题：`run_batch` 逐条挂 `watchRun`，于是 10 张图 = 10 次 `followup` =
 * **10 轮对话打断**。一件本来可以一次说完的事被拆成十次汇报，观感跟子代理
 * 逐条回报一样碎。
 *
 * 但**不能改用 `inject`（不唤醒）** —— 模型不知道出图效果就没法继续迭代，
 * 「这张脸崩了换 seed 再来」这类对话根本进行不下去。所以保留唤醒，改**频次**：
 * 一批结束投递一条汇总。
 *
 * 单条 `comfyui_run` 不走这里 —— 那本来只有一次，汇总没有意义。
 */

import type { NotifyMode } from '../foundation/config.js'
import { formatNoticeEnvelope } from './watcher-pool.js'
import { BG_WATCH_MAX_MS } from './policy.js'

/** 一条运行结束时的结果。 */
export interface SettledRun {
  /** ComfyUI 的 promptId。 */
  promptId: string
  /** 调用方给的下标（对账用）。 */
  index?: number
  /** 成功还是失败。 */
  ok: boolean
  /** 是否为用户手动中断（绝不视为失败、全批中断时静默不唤醒对话）。 */
  cancelled?: boolean
  /** 原本要投递给会话的那段文本（失败时就是错误说明）。 */
  text: string
  /** 实际生效参数摘要（seed / steps / 尺寸 / prompt 摘要），便于通知直观核对。 */
  summary?: string
  /** 产物路径（成功时）。只给路径时汇总里就只有路径。 */
  artifacts?: string[]
  /** 产物的结构化信息（有就带上宽高与体积，汇总更像单条通知）。 */
  artifactDetails?: ArtifactLine[]
}

/** 汇总里一条产物的展示形状。 */
export interface ArtifactLine {
  path: string
  width?: number
  height?: number
  bytes?: number
  summary?: string
}

/**
 * 收集一批运行的结果，凑齐后投递一条汇总。
 *
 * 三条约束：
 * - **只投递一次**：`delivered` 标记防重入（同一个 tick 可能并发回报）
 * - **超时不无限等**：到 `maxWaitMs` 就发一条"还有 N 条在跑"的收尾通知
 * - **失败也汇总**：不能因为有一条失败就把整批的通知吞掉
 */
export class BatchCollector {
  private total: number
  private readonly deliver: (text: string) => void
  private readonly startedAt: number
  private readonly maxWaitMs: number
  private readonly notifyMode: NotifyMode
  private readonly logger: { warn?: (message: string) => void } | undefined
  /** 凑齐（或超时）汇总时回调一次产物路径 —— 交给交付物登记，只在批次级写一次。 */
  private readonly onFlushed: ((files: Array<{ path: string }>) => void) | undefined
  private readonly settled = new Map<string, SettledRun>()
  private delivered = false
  private timer: NodeJS.Timeout | undefined

  /**
   * @param options - 批大小、投递函数与超时。
   */
  constructor(options: {
    total: number
    deliver: (text: string) => void
    maxWaitMs?: number
    notifyMode?: NotifyMode
    startedAt?: number
    logger?: { warn?: (message: string) => void } | undefined
    /** 汇总时回调产物路径（可选）：批量出图只在批次级登记一次交付物。 */
    onFlushed?: (files: Array<{ path: string }>) => void
  }) {
    this.total = Math.max(1, options.total)
    this.deliver = options.deliver
    this.startedAt = options.startedAt ?? Date.now()
    this.maxWaitMs = options.maxWaitMs ?? BG_WATCH_MAX_MS
    this.notifyMode = options.notifyMode ?? 'all'
    this.logger = options.logger
    this.onFlushed = options.onFlushed
    // 到点还没凑齐也要说一声，别让用户一直等
    this.timer = setTimeout(() => {
      this.flush('timeout')
    }, this.maxWaitMs)
    this.timer.unref?.()
  }

  /** 还差几条。 */
  get pending(): number {
    return this.total - this.settled.size
  }

  /** 已经收到几条。 */
  get received(): number {
    return this.settled.size
  }

  /**
   * 批量调用中途被取消时缩减总数：只等已经提交的那几条，别为未提交的空等 30 分钟。
   * 传 0 或更小表示一条都没提交，直接销毁定时器。
   */
  shrinkTotal(actualTotal: number): void {
    if (this.delivered) return
    if (actualTotal <= 0) {
      this.dispose()
      return
    }
    this.total = Math.max(1, actualTotal)
    if (this.settled.size >= this.total) this.flush('complete')
  }

  /**
   * 回报一条运行的结果。
   *
   * @param run - 结果。
   */
  settle(run: SettledRun): void {
    if (this.delivered) return
    // 同一个 promptId 只记一次（watcher 与 sweep 可能都回报）
    if (this.settled.has(run.promptId)) return
    this.settled.set(run.promptId, run)
    if (this.settled.size >= this.total) this.flush('complete')
  }

  /** 立即汇总（测试与超时用）。 */
  flush(reason: 'complete' | 'timeout'): void {
    if (this.delivered) return
    this.delivered = true
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }

    const all = [...this.settled.values()]
    const ok = all.filter(item => item.ok)
    const cancelled = all.filter(item => !item.ok && item.cancelled === true)
    const failed = all.filter(item => !item.ok && item.cancelled !== true)
    const seconds = Math.round((Date.now() - this.startedAt) / 1000)
    const duration = seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`

    // 产物逐行列出：模型要拿路径去读图，不能只给"完成了几张"
    const artifacts: ArtifactLine[] = []
    for (const item of ok) {
      for (const line of this.artifactsOf(item)) artifacts.push(line)
    }

    // 交付物登记：批次级只写一次（逐条写会在对话里冒出 N 条重复交付物）。
    // 即使通知被策略静默，交付物仍应登记。
    if (artifacts.length > 0) {
      try {
        this.onFlushed?.(artifacts.map(artifact => ({ path: artifact.path })))
      } catch {
        // 登记失败不影响汇总投递
      }
    }

    // 静默条件：
    // 1. notifyMode === 'off'；
    // 2. 整批全部由用户手动中断（无成功、无真实失败）；
    // 3. notifyMode === 'done-only' 且没有一条真正出图成功。
    if (this.notifyMode === 'off') return
    if (ok.length === 0 && failed.length === 0 && cancelled.length > 0) return
    if (this.notifyMode === 'done-only' && ok.length === 0) return

    const cancelledPart = cancelled.length > 0 ? `，${cancelled.length} 已中断` : ''
    const lines: string[] = []
    // 措辞按**实际收到的条数**算，不信调用方传的 reason ——
    // 传 'complete' 但只收到 2/3 条时，"全部结束"就是撒谎。
    if (this.pending > 0) {
      lines.push(`本批 ${this.total} 条里已结束 ${all.length} 条（${ok.length} 成功，${failed.length} 失败${cancelledPart}），还有 ${this.pending} 条在跑。请不要重复提交，稍后用 comfyui_runs 查。`)
    } else {
      lines.push(`本批 ${this.total} 条全部结束（${ok.length} 成功，${failed.length} 失败${cancelledPart}），用时 ${duration}。`)
    }

    if (artifacts.length > 0) {
      lines.push('')
      for (const artifact of artifacts) {
        const size = artifact.width !== undefined && artifact.height !== undefined
          ? ` · ${artifact.width}×${artifact.height}`
          : ''
        const bytes = artifact.bytes === undefined ? '' : ` · ${Math.round(artifact.bytes / 1024)} KB`
        const summary = artifact.summary !== undefined && artifact.summary !== '' ? ` · ${artifact.summary}` : ''
        lines.push(`- ${artifact.path}${size}${bytes}${summary}`)
      }
    }

    if (failed.length > 0) {
      lines.push('')
      for (const item of failed) {
        const label = item.index === undefined ? item.promptId : `第 ${item.index + 1} 条`
        lines.push(`失败：${label}（${item.text}）`)
      }
    }

    if (cancelled.length > 0) {
      lines.push('')
      for (const item of cancelled) {
        const label = item.index === undefined ? item.promptId : `第 ${item.index + 1} 条`
        lines.push(`已中断：${label}（由用户手动中断，不要自动重试）`)
      }
    }

    try {
      this.deliver(formatNoticeEnvelope(lines.join('\n')))
    } catch (error) {
      // 投递失败不该让聚合器抛到调用方（它在 watcher 的 tick 里跑）
      try {
        this.logger?.warn?.(`[batch] 汇总通知未送达：${error instanceof Error ? error.message : String(error)}`)
      } catch {
        // 连日志都写不了就算了
      }
    }
  }

  /** 从一条结果里取出产物行。`text` 里没有结构化信息时退回空数组。 */
  private artifactsOf(run: SettledRun): ArtifactLine[] {
    if (run.artifactDetails !== undefined && run.artifactDetails.length > 0) {
      return run.summary === undefined || run.summary === ''
        ? run.artifactDetails
        : run.artifactDetails.map(detail => (detail.summary === undefined ? { ...detail, summary: run.summary } : detail))
    }
    if (run.artifacts === undefined) return []
    return run.artifacts.map(path => (
      run.summary === undefined || run.summary === '' ? { path } : { path, summary: run.summary }
    ))
  }

  /** 停掉超时定时器（插件卸载或调用方取消）。 */
  dispose(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
  }
}
