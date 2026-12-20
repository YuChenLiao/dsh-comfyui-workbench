import { RunError } from '../comfy/errors.js'
import { attachPromptId, reuseDoneOutcome, settleRunError } from '../run/index.js'
import type { RunRegistry } from '../run/registry.js'
import type { PendingRun, RunOutcome } from '../run/runner.js'
import type { DriverRunPollOptions } from './types.js'

export interface RunningHubTaskContext {
  outputDir: string
  workflowId: string
  workflowHash: string
  effective: Record<string, unknown>
  tags?: string[]
  submittedAt: number
}

interface TaskEntry {
  ctx: RunningHubTaskContext
  status: 'active' | 'done' | 'failed' | 'cancelled'
  inFlightCollect?: Promise<RunOutcome>
  completedOutcome?: RunOutcome
  terminalAt?: number
  lastTouchedAt: number
}

export interface RunningHubTaskManagerOptions {
  runs: RunRegistry
  defaultOutputDir: string
  defaultTimeoutMs: number
  defaultPollMs: number
  viewTimeoutMs: number
  postJson: (apiPath: string, payload: Record<string, unknown>, signal?: AbortSignal) => Promise<Record<string, unknown>>
  apiKey: string
  downloadOutputs: (taskId: string, ctx: RunningHubTaskContext, deadline: number) => Promise<RunOutcome>
  maxEntries?: number
  terminalTtlMs?: number
}

export interface RunningHubTaskManager {
  register: (taskId: string, ctx: RunningHubTaskContext) => void
  poll: (taskId: string, opts?: DriverRunPollOptions) => Promise<RunOutcome | PendingRun>
  cancel: (taskId: string) => Promise<boolean>
  interrupt: () => Promise<boolean>
  /** 测试 / 诊断只读观测：当前缓存条目数。 */
  cacheSize: () => number
}

const DEFAULT_MAX_ENTRIES = 200
const DEFAULT_TERMINAL_TTL_MS = 30 * 60_000
const ABORTED_SENTINEL = Symbol('rh-aborted-wait')

function nonEmpty(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function pickWorkflowId(
  existingId: string | undefined,
  optId: string | undefined,
  recordId: string | undefined,
): string {
  const e = nonEmpty(existingId)
  if (e !== undefined && e !== 'unknown') return e
  const o = nonEmpty(optId)
  if (o !== undefined && o !== 'unknown') return o
  return nonEmpty(recordId) ?? e ?? o ?? 'unknown'
}

function sleepUnlessAborted(ms: number, signal?: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted === true) return Promise.resolve()
  return new Promise(resolve => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })
}

async function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal | undefined): Promise<T | typeof ABORTED_SENTINEL> {
  if (signal === undefined) return await promise
  if (signal.aborted) {
    promise.catch(() => {})
    return ABORTED_SENTINEL
  }
  return await new Promise<T | typeof ABORTED_SENTINEL>((resolve, reject) => {
    let settled = false
    const onAbort = (): void => {
      if (settled) return
      settled = true
      promise.catch(() => {})
      resolve(ABORTED_SENTINEL)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      val => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        resolve(val)
      },
      err => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

export function createRunningHubTaskManager(options: RunningHubTaskManagerOptions): RunningHubTaskManager {
  const {
    runs,
    defaultOutputDir,
    defaultTimeoutMs,
    defaultPollMs,
    viewTimeoutMs,
    postJson,
    apiKey,
    downloadOutputs,
  } = options
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES)
  const terminalTtlMs = Math.max(1, options.terminalTtlMs ?? DEFAULT_TERMINAL_TTL_MS)
  const tasks = new Map<string, TaskEntry>()

  /**
   * 「名义活跃、实际已无人盯」：注册表已不再是 queued / running（后台 60 分钟超时被收敛成
   * unknown，或记录已被裁剪），且超过终态 TTL 没被碰过。这类条目不淘汰会永久占位 ——
   * 超时一多缓存就无界增长。淘汰后若再续查，`poll` 会用调用参数与注册表重建上下文。
   */
  const isAbandoned = (taskId: string, entry: TaskEntry, now: number): boolean => {
    if (entry.status !== 'active' || entry.inFlightCollect !== undefined) return false
    if (now - entry.lastTouchedAt < terminalTtlMs) return false
    const state = runs.get(taskId)?.state
    return state !== 'queued' && state !== 'running'
  }

  const prune = (): void => {
    const now = Date.now()
    for (const [id, entry] of tasks) {
      const expiredTerminal = entry.status !== 'active'
        && entry.inFlightCollect === undefined
        && entry.terminalAt !== undefined
        && now - entry.terminalAt >= terminalTtlMs
      if (expiredTerminal || isAbandoned(id, entry, now)) {
        tasks.delete(id)
      }
    }
    if (tasks.size <= maxEntries) return
    const candidates: Array<[string, TaskEntry]> = []
    for (const item of tasks.entries()) {
      if (item[1].status !== 'active' && item[1].inFlightCollect === undefined) {
        candidates.push(item)
      }
    }
    candidates.sort((a, b) => (a[1].terminalAt ?? a[1].lastTouchedAt) - (b[1].terminalAt ?? b[1].lastTouchedAt))
    for (const [id] of candidates) {
      if (tasks.size <= maxEntries) break
      tasks.delete(id)
    }
  }

  const ensureEntry = (taskId: string, ctx: RunningHubTaskContext): TaskEntry => {
    const existing = tasks.get(taskId)
    if (existing !== undefined) {
      existing.ctx = ctx
      existing.lastTouchedAt = Date.now()
      return existing
    }
    const created: TaskEntry = {
      ctx,
      status: 'active',
      lastTouchedAt: Date.now(),
    }
    tasks.set(taskId, created)
    prune()
    return created
  }

  const register = (taskId: string, ctx: RunningHubTaskContext): void => {
    tasks.set(taskId, {
      ctx,
      status: 'active',
      lastTouchedAt: Date.now(),
    })
    prune()
  }

  const markTerminal = (taskId: string, state: 'done' | 'failed' | 'cancelled'): void => {
    const entry = tasks.get(taskId)
    if (entry === undefined) return
    entry.status = state
    entry.terminalAt = Date.now()
    entry.lastTouchedAt = entry.terminalAt
    prune()
  }

  const collectOnce = (
    taskId: string,
    ctx: RunningHubTaskContext,
    deadline: number,
    knownSubmittedAt?: number,
  ): Promise<RunOutcome> => {
    const entry = ensureEntry(taskId, ctx)
    if (entry.completedOutcome !== undefined) {
      return Promise.resolve(entry.completedOutcome)
    }
    if (entry.inFlightCollect !== undefined) {
      return entry.inFlightCollect
    }
    const pending = (async () => {
      try {
        const outcome = await downloadOutputs(taskId, entry.ctx, deadline)
        entry.completedOutcome = outcome
        entry.status = 'done'
        entry.terminalAt = Date.now()
        entry.lastTouchedAt = entry.terminalAt
        runs.upsert(taskId, entry.ctx.workflowId, {
          state: 'done',
          finishedAt: entry.terminalAt,
          queuePosition: undefined,
          progress: undefined,
          artifacts: outcome.artifacts.map(artifact => ({
            path: artifact.path,
            bytes: artifact.bytes,
            ...(artifact.width === undefined ? {} : { width: artifact.width }),
            ...(artifact.height === undefined ? {} : { height: artifact.height }),
          })),
        }, {
          ...(knownSubmittedAt === undefined ? {} : { submittedAt: knownSubmittedAt }),
          durationMs: outcome.durationMs,
        })
        return outcome
      } catch (error) {
        attachPromptId(error, taskId)
        const settled = settleRunError(runs, taskId, error, {
          workflowId: entry.ctx.workflowId,
          ...(knownSubmittedAt === undefined ? {} : { submittedAt: knownSubmittedAt }),
        })
        if (settled === 'failed' || settled === 'cancelled') {
          markTerminal(taskId, settled)
        }
        throw error
      } finally {
        entry.inFlightCollect = undefined
        prune()
      }
    })()
    entry.inFlightCollect = pending
    return pending
  }

  const tryReuseDoneRecord = (taskId: string, existing: TaskEntry | undefined): RunOutcome | undefined => {
    if (existing?.completedOutcome !== undefined) return existing.completedOutcome
    const record = runs.get(taskId)
    if (record?.state !== 'done') return undefined
    const outcome = reuseDoneOutcome(record, existing?.ctx.effective ?? {})
    if (outcome === undefined) return undefined
    if (existing !== undefined) {
      existing.completedOutcome = outcome
      existing.status = 'done'
      existing.terminalAt = existing.terminalAt ?? record.finishedAt ?? Date.now()
    }
    return outcome
  }

  const poll = async (taskId: string, opts?: DriverRunPollOptions): Promise<RunOutcome | PendingRun> => {
    prune()
    const existing = tasks.get(taskId)
    const cachedOutcome = tryReuseDoneRecord(taskId, existing)
    if (cachedOutcome !== undefined) return cachedOutcome

    const record = runs.get(taskId)
    const knownSubmittedAt = existing?.ctx.submittedAt ?? record?.submittedAt
    const submittedAtOption = knownSubmittedAt === undefined
      ? undefined
      : { submittedAt: knownSubmittedAt }
    const ctx: RunningHubTaskContext = {
      outputDir: nonEmpty(existing?.ctx.outputDir) ?? nonEmpty(opts?.outputDir) ?? defaultOutputDir,
      workflowId: pickWorkflowId(existing?.ctx.workflowId, opts?.workflowId, record?.workflowId),
      workflowHash: nonEmpty(existing?.ctx.workflowHash) ?? nonEmpty(opts?.workflowHash) ?? '',
      effective: existing?.ctx.effective ?? {},
      ...(existing?.ctx.tags !== undefined
        ? { tags: existing.ctx.tags }
        : opts?.tags !== undefined && opts.tags.length > 0
          ? { tags: opts.tags }
          : {}),
      submittedAt: knownSubmittedAt ?? Date.now(),
    }

    const timeoutMs = opts?.timeoutMs ?? defaultTimeoutMs
    const pollMs = Math.max(25, opts?.pollIntervalMs ?? defaultPollMs)
    const startedAt = Date.now()
    const deadline = startedAt + timeoutMs

    const isAborted = (): boolean => opts?.signal?.aborted === true

    const abortedPending = (): PendingRun => {
      runs.upsert(taskId, ctx.workflowId, { state: 'queued' }, submittedAtOption)
      return {
        ok: true,
        pending: true,
        aborted: true,
        reason: 'aborted',
        promptId: taskId,
        waitedMs: Date.now() - startedAt,
        hint: '这次调用已停止等待，RunningHub 云端任务仍在后台执行。插件会由后台继续收图，请勿重复提交；稍后可用此 promptId 续查。',
      }
    }

    if (isAborted()) return abortedPending()

    // 若同一任务已有在途收集 Promise，直接复用并等待（支持调用端 AbortSignal 提前脱身）
    if (existing?.inFlightCollect !== undefined) {
      const result = await raceWithAbort(existing.inFlightCollect, opts?.signal)
      return result === ABORTED_SENTINEL ? abortedPending() : result
    }

    try {
      for (;;) {
        if (isAborted()) return abortedPending()

        let statusRes: Record<string, unknown>
        try {
          statusRes = await postJson('/task/openapi/status', { apiKey, taskId }, opts?.signal)
        } catch (error) {
          if (isAborted()) return abortedPending()
          throw error
        }
        if (statusRes.code !== 0) {
          throw new RunError('execution_failed', `RunningHub 查询状态失败：${String(statusRes.msg ?? statusRes.code)}`)
        }
        const state = typeof statusRes.data === 'string' ? statusRes.data.trim().toUpperCase() : ''
        if (state === 'SUCCESS') {
          const collectPromise = collectOnce(taskId, ctx, Math.max(deadline, Date.now() + viewTimeoutMs), knownSubmittedAt)
          const result = await raceWithAbort(collectPromise, opts?.signal)
          return result === ABORTED_SENTINEL ? abortedPending() : result
        }
        if (state === 'FAILED') {
          const msg = typeof statusRes.msg === 'string' && statusRes.msg !== '' ? statusRes.msg : 'RunningHub 任务执行失败'
          throw new RunError('execution_failed', msg)
        }
        runs.upsert(taskId, ctx.workflowId, { state: state === 'QUEUED' ? 'queued' : 'running' }, submittedAtOption)
        if (timeoutMs <= 0 || Date.now() > deadline) {
          return {
            ok: true,
            pending: true,
            reason: 'timeout',
            promptId: taskId,
            waitedMs: Date.now() - startedAt,
            hint: 'RunningHub 云端仍在执行中，可用 comfyui_run 传此 promptId 续查。',
          }
        }
        await sleepUnlessAborted(pollMs, opts?.signal)
        if (isAborted()) return abortedPending()
      }
    } catch (error) {
      if (isAborted()) return abortedPending()
      attachPromptId(error, taskId)
      const settled = settleRunError(runs, taskId, error, {
        keepActiveOnTransient: timeoutMs <= 0,
        workflowId: ctx.workflowId,
        ...(knownSubmittedAt === undefined ? {} : { submittedAt: knownSubmittedAt }),
      })
      if (settled === 'active' && runs.get(taskId) === undefined) {
        runs.upsert(taskId, ctx.workflowId, { state: 'queued' }, submittedAtOption)
      }
      if (settled === 'failed' || settled === 'cancelled') {
        markTerminal(taskId, settled)
      }
      throw error
    }
  }

  const cancel = async (taskId: string): Promise<boolean> => {
    try {
      const body = await postJson('/task/openapi/cancel', { apiKey, taskId })
      if (body.code !== 0) return false
      markTerminal(taskId, 'cancelled')
      runs.update(taskId, {
        state: 'cancelled',
        finishedAt: Date.now(),
        queuePosition: undefined,
        progress: undefined,
        error: { code: 'execution_interrupted', message: '任务已被用户手动中断。' },
      })
      return true
    } catch {
      return false
    }
  }

  const interrupt = async (): Promise<boolean> => {
    const active = runs.list({ limit: 200 }).filter(r => r.state === 'queued' || r.state === 'running')
    if (active.length === 0) return false
    const results = await Promise.all(active.map(r => cancel(r.promptId)))
    return results.some(Boolean)
  }

  return {
    register,
    poll,
    cancel,
    interrupt,
    cacheSize: () => tasks.size,
  }
}
