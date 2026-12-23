import type { NotifyMode } from '../../foundation/config.js'
import { getProcessSlot } from '../../foundation/process-state.js'
import type { BatchCollector } from '../../run/batch-notify.js'
import {
  BG_WATCH_MAX_MS,
  codeOrDefault,
  finalStateOf,
  formatNoticeEnvelope,
  hasWatcher,
  promptIdOf,
  recordArtifacts,
  registerBackgroundWatcher,
  settleRunError,
  stopWatcher,
  submitNotesOf,
} from '../../run/index.js'
import type { PendingRun, RunOutcome } from '../../run/runner.js'
import type { OverridePatch } from '../../run/overrides.js'
import type { ApiWorkflow, IOSlot } from '../../workflow/types.js'
import type { ToolDeps, ToolExecContext } from '../types.js'

const settledDriverRuns = getProcessSlot('driver-bg-settled', () => new Set<string>())
const SETTLED_LIMIT = 500

function markDriverRunSettled(promptId: string): void {
  if (promptId === '') return
  settledDriverRuns.add(promptId)
  if (settledDriverRuns.size > SETTLED_LIMIT) {
    const oldest = settledDriverRuns.values().next().value
    if (oldest !== undefined) settledDriverRuns.delete(oldest)
  }
}

function isDriverRunSettled(promptId: string): boolean {
  return settledDriverRuns.has(promptId)
}

/** 是否走 `driver.runs` 统一抽象路径：只要装配了 `driver` 就经由 `driver.runs`，避免本机↔云端热切换绕开 `taskDrivers`。 */
export function shouldUseDriverRuns(deps: ToolDeps): boolean {
  return deps.driver !== undefined
}

export async function submitViaDriver(
  deps: ToolDeps,
  input: {
    workflowId: string
    workflow: ApiWorkflow
    slots: readonly IOSlot[]
    vars: Record<string, unknown>
    outputDir: string
    workflowHash: string
    patches?: readonly OverridePatch[]
    shouldWait: boolean
    waitMs: number
    tags?: string[]
    batchId?: string
    exec?: ToolExecContext | undefined
    onSubmitted?: ((promptId: string) => void) | undefined
  },
): Promise<RunOutcome | PendingRun> {
  const runsApi = deps.driver!.runs
  const outcome = await runsApi.submit({
    workflowId: input.workflowId,
    workflow: input.workflow,
    slots: [...input.slots],
    vars: input.vars,
    outputDir: input.outputDir,
    workflowHash: input.workflowHash,
    ...(input.patches !== undefined && input.patches.length > 0 ? { patches: input.patches } : {}),
    timeoutMs: input.shouldWait ? input.waitMs : 0,
    pollIntervalMs: deps.pollIntervalMs,
    ...(input.batchId === undefined ? {} : { batchId: input.batchId }),
    ...(input.exec?.callId === undefined ? {} : { callId: input.exec.callId }),
    ...(input.tags === undefined || input.tags.length === 0 ? {} : { tags: input.tags }),
    progressStream: deps.progressStream?.() === true,
    ...(input.exec?.signal === undefined ? {} : { signal: input.exec.signal }),
    ...(input.exec?.onProgress === undefined ? {} : { onProgress: input.exec.onProgress }),
    ...(input.onSubmitted === undefined ? {} : { onSubmitted: input.onSubmitted }),
  })
  if (!('pending' in outcome)) {
    markDriverRunSettled(outcome.promptId)
    recordArtifacts(outcome, {
      index: deps.index,
      workflowId: outcome.workflowId !== '' ? outcome.workflowId : input.workflowId,
      workflowHash: input.workflowHash,
      ...(input.tags === undefined || input.tags.length === 0 ? {} : { tags: input.tags }),
      ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
    })
  }
  return outcome
}

/** 构造 `driver.runs.submit` 遇到非确定性瞬时等待错误时的降级 pending 返回值；非此类错误返回 `undefined`。 */
export function transientDriverSubmitPending(
  error: unknown,
  workflowId: string,
  preNotes: readonly string[],
): Record<string, unknown> | undefined {
  const submittedId = promptIdOf(error)
  if (submittedId === undefined) return undefined
  const finalState = finalStateOf(error)
  if (finalState === 'failed' || finalState === 'cancelled') return undefined
  const code = codeOrDefault(error, 'wait_failed')
  return {
    ok: true,
    pending: true,
    promptId: submittedId,
    workflowId,
    message: `提交成功，但查询状态时出错（${code}）：${error instanceof Error ? error.message : String(error)}`,
    hint: '任务可能还在 ComfyUI 那边跑，请不要重复提交新任务。稍后用 comfyui_run 传这个 promptId 续查。',
    notes: [...preNotes, ...submitNotesOf(error)],
  }
}

/** 将 `driver.runs.submit` 返回的 `PendingRun` 规范化为与本机路径一致的工具返回值（补齐 `detached` 与原因文案）。 */
export function formatDriverPendingResult(
  outcome: PendingRun,
  formatted: Record<string, unknown>,
  workflowId: string,
  shouldWait: boolean,
  notes: readonly string[],
): Record<string, unknown> {
  if (!shouldWait) {
    return { ...formatted, workflowId, notes: [...notes] }
  }
  if (outcome.aborted === true) {
    return {
      ...formatted,
      detached: true,
      workflowId,
      message: '这次调用被取消，但任务仍在 ComfyUI 侧执行，已静默转入后台收图。',
      notes: [...notes],
    }
  }
  if (outcome.reason === 'output_timeout') {
    return {
      ...formatted,
      detached: true,
      workflowId,
      message: `图已经生成，等了 ${Math.round(outcome.waitedMs / 1000)} 秒未完成下载，已转入后台继续取回。`,
      notes: [...notes],
    }
  }
  return { ...formatted, detached: true, workflowId, notes: [...notes] }
}

/** 统一执行 `driver.runs.submit` 并处理瞬时降级、后台盯守挂接与交付物回调。 */
export async function executeDriverRun(
  deps: ToolDeps,
  opts: {
    workflowId: string
    workflow: ApiWorkflow
    slots: readonly IOSlot[]
    vars: Record<string, unknown>
    outputDir: string
    workflowHash: string
    patches?: readonly OverridePatch[]
    shouldWait: boolean
    waitMs: number
    tags?: string[]
    preNotes: readonly string[]
    notifyMode: NotifyMode
    deliverNotice?: ((text: string) => void) | undefined
    onDeliverables?: ((files: ReadonlyArray<{ path: string; description?: string }>) => void) | undefined
    exec?: ToolExecContext | undefined
    formatOutcome: (outcome: RunOutcome | PendingRun) => Record<string, unknown>
  },
): Promise<Record<string, unknown>> {
  let outcome: RunOutcome | PendingRun
  try {
    outcome = await submitViaDriver(deps, {
      workflowId: opts.workflowId,
      workflow: opts.workflow,
      slots: opts.slots,
      vars: opts.vars,
      outputDir: opts.outputDir,
      workflowHash: opts.workflowHash,
      ...(opts.patches !== undefined && opts.patches.length > 0 ? { patches: opts.patches } : {}),
      shouldWait: opts.shouldWait,
      waitMs: opts.waitMs,
      ...(opts.tags === undefined || opts.tags.length === 0 ? {} : { tags: opts.tags }),
      exec: opts.exec,
      onSubmitted: () => {
        if (opts.patches !== undefined && opts.patches.length > 0) deps.overrides.delete(opts.workflowId)
      },
    })
  } catch (error) {
    if (promptIdOf(error) !== undefined && opts.patches !== undefined && opts.patches.length > 0) {
      deps.overrides.delete(opts.workflowId)
    }
    const fallbackPending = transientDriverSubmitPending(error, opts.workflowId, opts.preNotes)
    if (fallbackPending !== undefined) return fallbackPending
    throw error
  }
  if (opts.patches !== undefined && opts.patches.length > 0) deps.overrides.delete(opts.workflowId)
  const outcomeNotes = 'notes' in outcome && Array.isArray(outcome.notes) ? outcome.notes : []
  const notes = [...opts.preNotes, ...outcomeNotes]
  if ('pending' in outcome) {
    attachDriverBackground(deps, {
      promptId: outcome.promptId,
      outputDir: opts.outputDir,
      workflowId: opts.workflowId,
      workflowHash: opts.workflowHash,
      ...(opts.tags === undefined || opts.tags.length === 0 ? {} : { tags: opts.tags }),
      notifyMode: opts.notifyMode,
      deliverNotice: opts.deliverNotice,
      onDeliverables: opts.onDeliverables,
    })
    return formatDriverPendingResult(outcome, opts.formatOutcome(outcome), opts.workflowId, opts.shouldWait, notes)
  }
  opts.onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))
  return { ...opts.formatOutcome(outcome), workflowId: opts.workflowId, notes }
}

export async function pollViaDriver(
  deps: ToolDeps,
  promptId: string,
  input: {
    outputDir: string
    workflowId: string
    workflowHash: string
    shouldWait: boolean
    waitMs: number
    tags?: string[]
    exec?: ToolExecContext | undefined
  },
): Promise<RunOutcome | PendingRun> {
  const poller = deps.driver?.runs.poll
  if (poller === undefined) {
    throw new Error('当前驱动未实现 runs.poll 续查能力。')
  }
  const outcome = await poller(promptId, {
    outputDir: input.outputDir,
    workflowId: input.workflowId,
    workflowHash: input.workflowHash,
    timeoutMs: input.shouldWait ? input.waitMs : 0,
    pollIntervalMs: deps.pollIntervalMs,
    ...(input.tags === undefined || input.tags.length === 0 ? {} : { tags: input.tags }),
    progressStream: deps.progressStream?.() === true,
    ...(input.exec?.signal === undefined ? {} : { signal: input.exec.signal }),
    ...(input.exec?.onProgress === undefined ? {} : { onProgress: input.exec.onProgress }),
  })
  if (!('pending' in outcome)) {
    markDriverRunSettled(promptId)
    stopWatcher(promptId)
    recordArtifacts(outcome, {
      index: deps.index,
      workflowId: outcome.workflowId !== '' ? outcome.workflowId : input.workflowId,
      workflowHash: input.workflowHash,
      ...(input.tags === undefined || input.tags.length === 0 ? {} : { tags: input.tags }),
      ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
    })
  }
  return outcome
}

/** 对未同步等待完成的 driver 任务挂接后台轮询与索引/通知收口。 */
export function attachDriverBackground(
  deps: ToolDeps,
  opts: {
    promptId: string
    outputDir: string
    workflowId: string
    workflowHash: string
    tags?: string[]
    notifyMode: NotifyMode
    deliverNotice?: ((text: string) => void) | undefined
    onDeliverables?: ((files: ReadonlyArray<{ path: string; description?: string }>) => void) | undefined
    collector?: BatchCollector | undefined
    index?: number | undefined
    summary?: string | undefined
  },
): void {
  const runsApi = deps.driver?.runs
  const poller = runsApi?.poll
  if (poller === undefined) return
  if (hasWatcher(opts.promptId) || isDriverRunSettled(opts.promptId)) return

  const ac = new AbortController()
  let cancelledByPanel = false
  let settledByCancel = false
  const unregister = registerBackgroundWatcher(opts.promptId, {
    stop: () => {
      ac.abort()
    },
    cancel: () => {
      cancelledByPanel = true
      ac.abort()
      if (opts.collector !== undefined && !settledByCancel) {
        settledByCancel = true
        opts.collector.settle({
          promptId: opts.promptId,
          ...(opts.index === undefined ? {} : { index: opts.index }),
          ok: false,
          cancelled: true,
          text: '任务已被用户手动中断。',
        })
      }
    },
  })

  void (async () => {
    try {
      const outcome = await poller(opts.promptId, {
        outputDir: opts.outputDir,
        workflowId: opts.workflowId,
        workflowHash: opts.workflowHash,
        timeoutMs: BG_WATCH_MAX_MS,
        pollIntervalMs: deps.pollIntervalMs,
        ...(opts.tags === undefined || opts.tags.length === 0 ? {} : { tags: opts.tags }),
        progressStream: deps.progressStream?.() === true,
        signal: ac.signal,
      })
      if (ac.signal.aborted || cancelledByPanel) return
      if ('pending' in outcome) {
        // 前台续查或别的路径已经把它收掉了：注册表会挡住回退，但通知不能再发一次
        const settledState = deps.runs.get(opts.promptId)?.state
        if (isDriverRunSettled(opts.promptId) || settledState === 'done' || settledState === 'failed' || settledState === 'cancelled') return
        const timeoutMinutes = Math.round(BG_WATCH_MAX_MS / 60_000)
        deps.runs.update(opts.promptId, {
          state: 'unknown',
          finishedAt: Date.now(),
          queuePosition: undefined,
          progress: undefined,
          error: {
            code: 'wait_timeout',
            message: `等了 ${timeoutMinutes} 分钟仍未出图。`,
          },
        })
        if (opts.collector !== undefined) {
          opts.collector.settle({
            promptId: opts.promptId,
            ...(opts.index === undefined ? {} : { index: opts.index }),
            ok: false,
            text: `工作流 ${opts.workflowId} 仍在跑（promptId ${opts.promptId}），已经等了 ${timeoutMinutes} 分钟，先不盯了；请用 comfyui_run 传此 promptId 续查。`,
          })
        } else if (opts.deliverNotice !== undefined && opts.notifyMode === 'all') {
          try {
            opts.deliverNotice(formatNoticeEnvelope(
              `工作流仍在跑（promptId ${opts.promptId}），已经等了 ${timeoutMinutes} 分钟，先不盯了。\n请不要自动重新提交；需要结果时用 comfyui_run 传这个 promptId 续查。`,
            ))
          } catch {
            // ignore notice delivery errors
          }
        }
        return
      }
      if (isDriverRunSettled(opts.promptId)) return
      markDriverRunSettled(opts.promptId)
      recordArtifacts(outcome, {
        index: deps.index,
        workflowId: outcome.workflowId !== '' ? outcome.workflowId : opts.workflowId,
        workflowHash: opts.workflowHash,
        ...(opts.tags === undefined || opts.tags.length === 0 ? {} : { tags: opts.tags }),
        ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
      })
      const artifactPaths = outcome.artifacts.map(a => a.path)
      if (opts.collector !== undefined) {
        opts.collector.settle({
          promptId: opts.promptId,
          ...(opts.index === undefined ? {} : { index: opts.index }),
          ok: true,
          text: `工作流 ${opts.workflowId} 出图完成。`,
          ...(opts.summary === undefined || opts.summary === '' ? {} : { summary: opts.summary }),
          artifacts: artifactPaths,
          artifactDetails: outcome.artifacts.map(a => ({
            path: a.path,
            ...(a.width === undefined ? {} : { width: a.width }),
            ...(a.height === undefined ? {} : { height: a.height }),
            ...(a.bytes === undefined ? {} : { bytes: a.bytes }),
          })),
        })
        return
      }
      opts.onDeliverables?.(outcome.artifacts.map(a => ({ path: a.path })))
      if (opts.deliverNotice !== undefined && opts.notifyMode !== 'off') {
        try {
          opts.deliverNotice(formatNoticeEnvelope(
            `工作流 ${opts.workflowId} 出图完成（${artifactPaths.length} 个产物）：\n${artifactPaths.join('\n')}`,
          ))
        } catch {
          // ignore notice delivery errors
        }
      }
    } catch (error) {
      if (ac.signal.aborted || cancelledByPanel) return
      const settledState = deps.runs.get(opts.promptId)?.state
      if (isDriverRunSettled(opts.promptId) || settledState === 'done' || settledState === 'failed' || settledState === 'cancelled') return
      const message = error instanceof Error ? error.message : String(error)
      const finalState = finalStateOf(error)
      settleRunError(deps.runs, opts.promptId, error)
      if (opts.collector !== undefined) {
        opts.collector.settle({
          promptId: opts.promptId,
          ...(opts.index === undefined ? {} : { index: opts.index }),
          ok: false,
          ...(finalState === 'cancelled' ? { cancelled: true } : {}),
          text: message,
        })
        return
      }
      if (opts.deliverNotice !== undefined && opts.notifyMode === 'all' && finalState !== 'cancelled') {
        try {
          opts.deliverNotice(formatNoticeEnvelope(`工作流 ${opts.workflowId} 后台执行失败：${message}`))
        } catch {
          // ignore notice delivery errors
        }
      }
    } finally {
      unregister()
    }
  })()
}
