import { getProcessSlot } from '../foundation/process-state.js'
import type { ApiWorkflow } from '../workflow/types.js'

/** 提交后仍需记住的上下文（续查与后台收图时用来写 sidecar）。 */
export interface PendingContext {
  workflowId: string
  workflowHash: string
  outputDir: string
  effective: Record<string, unknown>
  writeMetadata: boolean
  submittedAt: number
  /**
   * 提交时给的产物标签。
   *
   * 异步路径的登记发生在几十分钟后（后台 watcher），那时调用方已经不在了，
   * 标签只能从这里取回 —— 所以它必须和 `effective` 一样进登记表并写进 sidecar。
   */
  tags?: string[]
  /** 提交时的工作流：续查要靠它区分 SaveImage 与 PreviewImage。 */
  workflow?: ApiWorkflow | undefined
}

/** 进程内跨 bundle 共享登记表：promptId → 上下文。插件重启即丢，丢了不影响 ComfyUI 侧的结果。 */
const pending = getProcessSlot('run-pending-context', () => new Map<string, PendingContext>())

/** 登记一次提交。 */
export function rememberRun(promptId: string, context: PendingContext): void {
  pending.set(promptId, context)
  if (pending.size > 50) {
    const oldest = [...pending.entries()].sort((a, b) => a[1].submittedAt - b[1].submittedAt)[0]
    if (oldest !== undefined) pending.delete(oldest[0])
  }
}

/** 取回登记；可能来自别处提交或插件重启过，所以允许 undefined。 */
export function recallRun(promptId: string): PendingContext | undefined {
  return pending.get(promptId)
}

/** 忘掉一条。 */
export function forgetRun(promptId: string): void {
  pending.delete(promptId)
}

/**
 * 进程内跨 bundle 共享的手动中断登记表（promptId → 中断时间戳）。
 *
 * 面板点击「中断当前任务」后立即写入，使不同 entry 里的 `checkRun` / `watchRun` /
 * `sweepRun` / `waitForRun` 第一时间识别为 `cancelled`（已中断）而不是 `failed`（执行失败），
 * 绝不再往对话推送失败提醒。
 */
const interrupted = getProcessSlot('run-interrupted', () => new Map<string, number>())

/** 标记某条运行已被用户手动中断。 */
export function markInterrupted(promptId: string): void {
  if (promptId === '') return
  interrupted.set(promptId, Date.now())
  if (interrupted.size > 200) {
    const oldest = [...interrupted.entries()].sort((a, b) => a[1] - b[1])[0]
    if (oldest !== undefined) interrupted.delete(oldest[0])
  }
}

/** 查询某条运行是否已被标记为手动中断。 */
export function isInterrupted(promptId: string): boolean {
  return interrupted.has(promptId)
}

/** 清除某条运行的中断标记（测试清理用）。 */
export function clearInterrupted(promptId?: string): void {
  if (promptId === undefined) interrupted.clear()
  else interrupted.delete(promptId)
}
