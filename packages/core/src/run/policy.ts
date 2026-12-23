/**
 * 失败容忍策略：哪些错误该继续等，哪些该放弃，放弃时终态写什么。
 *
 * 这块原来散在四处，各推各的：
 * - `watchRun` 计累计（成功但未完成的 tick 不复位）
 * - `sweepRun` 只特判 `execution_failed`（`auth_failed` 也要等 6 次），且把"恒 500"写成 failed
 * - `waitForRun` 零容忍（首次 5xx 就在 46ms 内放弃）
 * - `run.ts` 又手写了一遍 `code !== 'execution_failed' && code !== 'auth_failed'`
 *
 * 同一份 `client.history()` 抛出的同一个错误，四个消费者给出四种结论。所以集中到这里。
 *
 * **两条判据是独立的**，不能合成一个布尔：
 * - `isRetryable`：还要不要继续等
 * - `finalStateOf`：放弃时这条记录写成什么状态
 *
 * 典型的分叉是 `no_output`（执行完成了但没有产物文件）：它还值得继续等 ——
 * 产物可能稍后才被收集到（竞态窗）；但真的放弃时终态必须是 **failed** 而不是
 * unknown ——"完成了但没产物"是个确定的结论，说"不知道"会让用户一直等。
 */

/** 连续多少次可重试失败才放弃。三处共用这一个值（文案里也引用它）。 */
export const TRANSIENT_LIMIT = 6

/**
 * 后台盯一次运行的最短预算（60 分钟）。
 *
 * 面板 `/run` 与 `/rerun` 的 `timeoutMs` 是「调用方愿意等多久」，但它**只该放宽
 * 后台的盯守时长，不能收紧** —— 高清图、视频流或连续排队动辄十余分钟，拿默认
 * 120s（`COMFYUI_TIMEOUT_MS`）或 300s 去当 `maxWaitMs`，会把真在跑的任务标成
 * `unknown`。所以折算取 `max(60min, timeoutMs)`。
 */
export const SWEEP_MIN_BUDGET_MS = 60 * 60_000

/** 后台 watcher / 批次聚合器的默认最长盯守时长（60 分钟）。 */
export const BG_WATCH_MAX_MS = 60 * 60_000

/**
 * 把调用方的 `timeoutMs` 折算成 `sweepRun` 的 `maxWaitMs`。
 *
 * `/run` 与 `/rerun` 的 `timeoutMs` 原先被原样传给 `submitWorkflow`，而那个函数
 * **一次都没读过它** —— 参数声明了、校验了 1s~1h、然后被丢掉，属于「声明即承诺」。
 *
 * @param timeoutMs - 调用方给的等待上限（可为 undefined / NaN / 负数）。
 * @returns 实际用于 `sweepRun` 的盯守时长，永不小于 {@link SWEEP_MIN_BUDGET_MS}。
 */
export function sweepBudgetOf(timeoutMs: number | undefined): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return SWEEP_MIN_BUDGET_MS
  return Math.max(SWEEP_MIN_BUDGET_MS, Math.round(timeoutMs))
}

/**
 * 可重试失败攒够次数后，记录该写成什么状态。
 *
 * 一般写 `unknown` —— 连续查不到 `/history` 只说明我们观测不到，不代表任务失败。
 * 但 `no_output` 例外：它是个确定结论，见 {@link finalStateOf}。
 */
export const TRANSIENT_FINAL_STATE = 'unknown' as const

/** 从错误上取 code；对 null / 非对象一律返回空串（不能直接 .code，会 TypeError）。 */
export function codeOf(error: unknown): string {
  if (error === null || typeof error !== 'object') return ''
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : ''
}

/**
 * 还要不要继续等。
 *
 * 只有 ComfyUI **明确告知**的失败（`execution_failed`）与凭据错误（`auth_failed`）
 * 才立即放弃。网络 / 5xx / `no_output` 都继续等 —— ComfyUI 重启窗口里那些很常见，
 * 而 `no_output` 的产物可能稍后才到。
 *
 * @param error - 抛出来的错误（任何值，包括 null）。
 */
export function isRetryable(error: unknown): boolean {
  const code = codeOf(error)
  // `output_timeout` 不重试：单次已经等满了整个下载预算，再重试只是把同样的
  // 等待翻倍，而且大概率还是同一个慢 IO。续查（不带预算）才是正确出路。
  // `execution_interrupted` / `cancelled` 是用户主动中断，绝不重试。
  return code !== 'execution_failed'
    && code !== 'execution_interrupted'
    && code !== 'cancelled'
    && code !== 'auth_failed'
    && code !== 'output_timeout'
}

/**
 * 放弃时，这条记录该写成什么终态。
 *
 * - `execution_interrupted` / `cancelled` → `cancelled`（用户主动中断，绝不视为失败）
 * - `execution_failed` / `auth_failed` / `no_output` → `failed`（都是确定结论）
 * - 其余（网络、5xx）→ `unknown`（我们只是观测不到，没有证据说任务失败）
 *
 * @param error - 抛出来的错误（任何值）。
 */
export function finalStateOf(error: unknown): 'failed' | 'cancelled' | 'unknown' {
  const code = codeOf(error)
  if (code === 'execution_interrupted' || code === 'cancelled') return 'cancelled'
  // `output_unreadable` 也是确定结论：执行完了，但产物读不出来（权限/磁盘/截断）。
  // 漏了它就会落 unknown，而 giveUpMessage 早已按确定语气写"检查权限与磁盘"——
  // 同一处判据缺口换个 code 复发。
  if (
    code === 'execution_failed'
    || code === 'auth_failed'
    || code === 'no_output'
    || code === 'output_unreadable'
    || code === 'output_timeout'
  ) return 'failed'
  return TRANSIENT_FINAL_STATE
}

/**
 * 取 code，空时用兜底值。
 *
 * 兜底**不能是 `execution_failed`** —— 无 code 的错误（比如 TypeError）会被记成
 * "执行失败"而 state 可能是 unknown，按 code 分支的消费方会误判。
 *
 * @param error - 任意错误值。
 * @param fallback - code 为空时用什么。
 */
export function codeOrDefault(error: unknown, fallback = 'wait_failed'): string {
  const code = codeOf(error)
  return code === '' ? fallback : code
}

/**
 * 是否确定失败（= 不值得继续等）。
 *
 * @param error - 抛出来的错误（任何值）。
 */
export function isFatalRunError(error: unknown): boolean {
  return !isRetryable(error)
}

/**
 * 放弃时给用户看的那句话。
 *
 * **按错误类型分开写**：`no_output` 说"执行完成了但没有产物"，
 * 网络类说"连续 N 次查不到 /history"。两者说反了就是撒谎。
 *
 * @param error - 抛出来的错误。
 * @param promptId - 运行 id。
 * @param failures - 已经连续失败了几次。
 */
export function giveUpMessage(error: unknown, promptId: string, failures: number): string {
  const code = codeOf(error)
  const detail = error instanceof Error ? error.message : String(error)

  if (code === 'no_output') {
    // 成因只有两种（对照 ComfyUI execution.py:1187-1194、1232-1300 与 server.py:1234-1238 核实）：
    // ① 后端没回传任何带 `filename` 的产物引用（末端只连纯文本/纯数据节点最常见，
    //    自定义节点不回报 filename 也落这里）；② 原本写文件的那条链被 validate 拒、
    //    剩下能跑完的链都不写文件。
    // ② 不能简化成"某条链被拒"：只有那条链被拒、别的链仍在写文件时产物照样有，走不到这里；
    //    全部链被拒时 ComfyUI 回 400 `prompt_outputs_failed_validation`，也走不到这里。
    // 所以不能说"末端缺少 SaveImage / PreviewImage"：一个 OUTPUT_NODE 都没有的模板
    // 在提交阶段就被 `prompt_no_outputs` 拒了。真机就是这么被误导的 —— 把一个拼错的
    // sampler_name 说成了缺输出节点。
    return `工作流执行完成了，但没有拿到任何产物文件（promptId ${promptId}）。两种成因：① 后端没有回传任何带 filename 的产物引用（常见是末端只连了纯文本/纯数据节点，而不是 SaveImage / PreviewImage 这类写文件的节点；自定义节点把文件写到 ComfyUI 目录外也会这样）；② 原本要写文件的那条输出链参数被判为非法（validate 失败只让那条链被忽略），剩下能跑完的链都不写文件，所以整体仍算"成功" —— 在终端面板搜 "Failed to validate prompt" 就能确认是哪一种（外部启动的 ComfyUI 读不到日志时，去它自己的控制台搜）。`
  }
  if (code === 'output_unreadable') {
    return `执行完成了，但产物文件读不出来（promptId ${promptId}）：${detail}。检查输出目录的权限与磁盘空间。`
  }
  if (code === 'output_timeout') {
    return `图已经生成，但产物下载超时（promptId ${promptId}）：${detail}。`
      + '可以直接去 ComfyUI 的 output 目录取这个文件，或调大配置里的 viewTimeoutMs 后用同一个 promptId 续查。'
  }
  if (code === 'execution_interrupted' || code === 'cancelled') {
    return `任务已被用户手动中断（promptId ${promptId}）。请不要自动重试，等待用户下一步指示。`
  }
  if (code === 'execution_failed') {
    return `工作流执行失败（promptId ${promptId}）：${detail}`
  }
  if (code === 'auth_failed') {
    return `ComfyUI 认证失败（promptId ${promptId}）：${detail}。检查 baseUrl 与凭据配置。`
  }
  return `连续 ${failures} 次查不到 /history（promptId ${promptId}）：${detail}\n任务可能还在 ComfyUI 那边跑。稍后用 comfyui_run 传这个 promptId 续查。`
}

/** 从错误对象上取出附带的 `promptId`。 */
export function promptIdOf(error: unknown): string | undefined {
  if (error === null || typeof error !== 'object') return undefined
  const id = (error as { promptId?: unknown }).promptId
  return typeof id === 'string' && id.trim() !== '' ? id.trim() : undefined
}

/**
 * 将已生成的 `promptId` 附着在抛出的错误对象上（仅首次附着有效，不覆盖已有值）。
 * 便于上层工具 / 批量收集器在驱动层抛错时仍能识别并关联对应任务 ID。
 */
export function attachPromptId<T>(error: T, promptId: string): T {
  if (error !== null && typeof error === 'object' && promptId.trim() !== '') {
    try {
      const bag = error as { promptId?: unknown }
      if (typeof bag.promptId !== 'string' || bag.promptId.trim() === '') {
        bag.promptId = promptId.trim()
      }
    } catch {
      // 冻结对象不可写时静默忽略
    }
  }
  return error
}

/** 从错误对象上取出提交阶段附带的备注（如 node_errors 警告）。 */
export function submitNotesOf(error: unknown): string[] {
  if (error === null || typeof error !== 'object') return []
  const notes = (error as { submitNotes?: unknown }).submitNotes
  return Array.isArray(notes) ? notes.filter((n): n is string => typeof n === 'string') : []
}

/** 将提交阶段已收集的备注附着在等待期抛出的错误对象上，避免瞬时降级 pending 时丢失警告。 */
export function attachSubmitNotes<T>(error: T, notes: readonly string[]): T {
  if (error !== null && typeof error === 'object' && notes.length > 0) {
    try {
      const bag = error as { submitNotes?: unknown }
      if (!Array.isArray(bag.submitNotes) || bag.submitNotes.length === 0) {
        bag.submitNotes = [...notes]
      }
    } catch {
      // 冻结对象不可写时静默忽略
    }
  }
  return error
}

export interface SettleErrorRegistry {
  update: (promptId: string, patch: object) => void
  upsert?: (
    promptId: string,
    workflowId: string,
    patch: object,
    options?: { submittedAt?: number; durationMs?: number },
  ) => boolean
}

export type SettleErrorResult = 'active' | 'failed' | 'cancelled' | 'unknown'

/**
 * 统一将执行/等待异常收敛到 RunRegistry，同时守住「超时不丢任务」契约：
 * - `output_timeout` / `timeout`：任务仍在后端运行，绝不标终态，返回 `'active'`；
 * - `execution_interrupted` / `cancelled`：记 `cancelled`；
 * - 确定失败（`execution_failed`、`auth_failed`、`no_output`、`output_unreadable`）：记 `failed`；
 * - 其余可重试网络/5xx 异常：默认记 `unknown`（同步写 `finishedAt` 冻结已用时长），`keepActiveOnTransient: true` 时保持活跃。
 */
export function settleRunError(
  registry: SettleErrorRegistry | undefined,
  promptId: string | undefined,
  error: unknown,
  options?: {
    keepActiveOnTransient?: boolean
    workflowId?: string
    submittedAt?: number
    durationMs?: number
  },
): SettleErrorResult {
  const code = codeOf(error)
  if (code === 'output_timeout' || code === 'timeout') return 'active'
  const finalState = finalStateOf(error)
  if (finalState === 'unknown' && options?.keepActiveOnTransient === true) return 'active'
  if (registry !== undefined && promptId !== undefined && promptId.trim() !== '') {
    const kind = error !== null && typeof error === 'object'
      ? (error as { kind?: unknown }).kind
      : undefined
    const patch: Record<string, unknown> = {
      state: finalState,
      finishedAt: Date.now(),
      queuePosition: undefined,
      progress: undefined,
      error: {
        code: code === '' ? 'wait_failed' : code,
        message: error instanceof Error ? error.message : String(error),
        ...(typeof kind === 'string' ? { kind } : {}),
      },
    }
    if (registry.upsert !== undefined && options?.workflowId !== undefined) {
      registry.upsert(promptId, options.workflowId, patch, {
        ...(options.submittedAt === undefined ? {} : { submittedAt: options.submittedAt }),
        ...(options.durationMs === undefined ? {} : { durationMs: options.durationMs }),
      })
    } else {
      registry.update(promptId, patch)
    }
  }
  return finalState
}
