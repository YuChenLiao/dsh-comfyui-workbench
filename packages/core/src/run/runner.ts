import type { LoggerLike } from '../foundation/logger.js'
import { codeOf, isFatalRunError, isRetryable, TRANSIENT_LIMIT } from './policy.js'
import { collectArtifacts, fileRefsOf, pickArtifacts } from './artifacts.js'
import type { Artifact, RunOutcome } from './artifacts.js'
import { clearInterrupted, forgetRun, isInterrupted, markInterrupted, recallRun, rememberRun } from './pending-store.js'
import type { PendingContext } from './pending-store.js'
import type { ComfyClient, HistoryEntry } from '../comfy/index.js'
import { watchProgress } from '../comfy/progress.js'
import {
  asRunError,
  availableModels,
  executionFailed,
  executionInterrupted,
  isInterruptedHistory,
  materializeImages,
  nodeMissing,
  RunError,
} from '../comfy/index.js'
import type { ApiWorkflow, IOSlot } from '../workflow/types.js'
import { applyVariables, VariableError } from '../workflow/variables.js'

export { clearInterrupted, collectArtifacts, fileRefsOf, forgetRun, isInterrupted, markInterrupted, pickArtifacts, recallRun, rememberRun }
export type { Artifact, PendingContext, RunOutcome }

/**
 * 还没跑完。
 *
 * 这不是错误：ComfyUI 出图动辄几分钟，工具调用不能一直占着对话
 * （用户会以为连接断了）。拿到 promptId 后可用同一次调用的 `promptId` 续查。
 */
export interface PendingRun {
  ok: true
  pending: true
  promptId: string
  waitedMs: number
  hint: string
  /** 这次返回是调用被取消导致的，而不是等满超时。 */
  aborted?: boolean
  /** 细分的 pending 原因：`timeout`、`aborted`、`output_timeout`。 */
  reason?: 'timeout' | 'aborted' | 'output_timeout'
  /** 提交阶段就已经知道的备注（含 200 响应里 `node_errors` 翻出来的警告）。 */
  notes?: string[]
  /** 提交阶段解析后的实际生效变量（含模板槽位默认值补全），供异步/批量结果回显。 */
  effective?: Record<string, unknown>
}

/** 运行参数。 */
export interface RunOptions {
  client: ComfyClient
  workflow: ApiWorkflow
  slots: readonly IOSlot[]
  vars: Record<string, unknown>
  outputDir: string
  timeoutMs: number
  pollIntervalMs: number
  workflowId: string
  workflowHash: string
  writeMetadata?: boolean
  /** 产物标签：随上下文进入登记表，异步路径收图时写入 sidecar 与索引。 */
  tags?: string[]
  onStage?: (stage: 'preflight' | 'queued' | 'waiting' | 'fetching') => void
}

/** 同步等待期间写入进度与队列状态的最小注册表面。 */
interface WaitRegistry {
  update: (promptId: string, patch: object) => void
  get: (promptId: string) => { state?: string; startedAt?: number } | undefined
  setPreview?: (promptId: string, mime: string, bytes: Uint8Array) => void
}

/** 工作流里用到的全部 class_type。 */
function requiredNodes(workflow: ApiWorkflow): string[] {
  const set = new Set<string>()
  for (const node of Object.values(workflow)) {
    if (node !== null && typeof node === 'object' && typeof node.class_type === 'string' && node.class_type !== '') {
      set.add(node.class_type)
    }
  }
  return [...set]
}

/** 可被取消信号打断的 sleep。 */
function sleepUnlessAborted(ms: number, signal?: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted === true) return Promise.resolve()
  return new Promise<void>(resolve => {
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener('abort', finish, { once: true })
  })
}

/** 从 `submit_rejected` 的 detail 里提取因模型/LoRA 不在枚举列表中被拒的值。 */
function extractRejectedModelValues(error: unknown): Array<{ field: string; value: string }> {
  const bag = error !== null && typeof error === 'object'
    ? (error as { code?: unknown; detail?: unknown })
    : null
  if (bag?.code !== 'submit_rejected') return []
  const detail = bag.detail
  if (detail === null || typeof detail !== 'object') return []
  const nodeErrors = (detail as { node_errors?: unknown }).node_errors
  if (nodeErrors === null || typeof nodeErrors !== 'object') return []
  const out: Array<{ field: string; value: string }> = []
  for (const nodeBag of Object.values(nodeErrors as Record<string, unknown>)) {
    if (nodeBag === null || typeof nodeBag !== 'object') continue
    const errors = (nodeBag as { errors?: unknown }).errors
    if (!Array.isArray(errors)) continue
    for (const item of errors) {
      if (item === null || typeof item !== 'object') continue
      const row = item as { type?: unknown; message?: unknown; details?: unknown; extra_info?: unknown }
      const text = `${String(row.type ?? '')} ${String(row.message ?? '')} ${String(row.details ?? '')}`
      if (!/value_not_in_list|not in list/i.test(text)) continue
      const extra = row.extra_info !== null && typeof row.extra_info === 'object'
        ? (row.extra_info as { input_name?: unknown; received_value?: unknown })
        : undefined
      const field = typeof extra?.input_name === 'string' ? extra.input_name : ''
      const value = typeof extra?.received_value === 'string' ? extra.received_value : ''
      if (value === '') continue
      if (/(ckpt|checkpoint|unet|diffusion|gguf|model|lora|vae).*name$/i.test(field) || /\.(safetensors|ckpt|pt|pth|gguf|bin)$/i.test(value)) {
        out.push({ field, value })
      }
    }
  }
  return out
}

/** 同步等待期间顺带同步一次 `/queue` 状态，供卡片显示排队位次与“出图中”。 */
async function syncWaitQueue(
  client: ComfyClient,
  promptId: string,
  registry: WaitRegistry | undefined,
): Promise<void> {
  if (registry === undefined || typeof client.queue !== 'function') return
  const canUpdate = (): boolean => {
    if (isInterrupted(promptId)) return false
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
      registry.update(promptId, {
        state: 'running',
        startedAt: registry.get(promptId)?.startedAt ?? Date.now(),
        queuePosition: 0,
      })
    } else if (pendingAt >= 0) {
      registry.update(promptId, { state: 'queued', queuePosition: pendingAt + 1 })
    }
  } catch {
    // 观测类查询失败不影响等待主流程
  }
}

/**
 * 提交一次工作流：变量应用 → 预检 → 送图 → 提交。
 *
 * 预检放在提交之前：缺节点时立刻报错，不要让用户排几十秒队之后才失败。
 */
export async function submitWorkflow(
  options: RunOptions,
): Promise<{ promptId: string; effective: Record<string, unknown>; notes: string[] }> {
  const { client, slots, vars } = options
  const notes: string[] = []

  let applied
  try {
    applied = applyVariables(options.workflow, slots, vars)
  } catch (error) {
    if (error instanceof VariableError) {
      throw new RunError(error.code, error.message, '检查参数名与类型；不认识的参数不会被静默忽略。', error.detail)
    }
    throw asRunError(error, 'workflow_invalid')
  }

  options.onStage?.('preflight')
  let info = await client.objectInfo()
  let known = new Set(Object.keys(info))
  if (known.size > 0) {
    let missing = requiredNodes(applied.workflow).filter(name => !known.has(name))
    if (missing.length > 0 && client.lastInfoWasCached === true) {
      info = await client.objectInfo(true)
      known = new Set(Object.keys(info))
      if (known.size > 0) {
        missing = requiredNodes(applied.workflow).filter(name => !known.has(name))
      }
    }
    if (missing.length > 0) throw nodeMissing(missing)
  } else {
    notes.push('/object_info 为空，跳过节点预检（可能是刚启动的 ComfyUI）。')
  }

  const mediaSlots = slots
    .filter(slot => slot.type === 'image' || slot.type === 'mask' || slot.type === 'audio')
    .map(slot => slot.name)
  if (mediaSlots.length > 0) {
    const moved = await materializeImages(client, applied.effective, mediaSlots)
    notes.push(...moved.notes)
    if (moved.notes.length > 0) {
      applied = applyVariables(options.workflow, slots, { ...moved.vars })
    }
  }

  let submitted: { promptId: string; warnings: string[] }
  try {
    submitted = await client.queuePrompt(applied.workflow)
  } catch (error) {
    const rejectedModels = extractRejectedModelValues(error)
    if (rejectedModels.length > 0) {
      let freshAvailable: Set<string> | undefined
      try {
        const freshInfo = await client.objectInfo(true)
        freshAvailable = availableModels(freshInfo)
      } catch {
        freshAvailable = undefined
      }
      if (freshAvailable !== undefined && rejectedModels.every(item => freshAvailable.has(item.value))) {
        submitted = await client.queuePrompt(applied.workflow)
      } else {
        if (freshAvailable !== undefined && error !== null && typeof error === 'object') {
          const bag = error as { message?: unknown; hint?: unknown; detail?: unknown }
          const sample = [...freshAvailable].slice(0, 5)
          const extraHint = sample.length > 0
            ? `已自动刷新 /object_info；当前可用模型示例：${sample.join('、')}。可用 comfyui_workflow { models: true, refresh: true } 查看完整列表。`
            : '已自动刷新 /object_info；请确认模型文件已放进 ComfyUI 对应目录。'
          const baseHint = typeof bag.hint === 'string' ? bag.hint : ''
          const msg = error instanceof Error ? error.message : String(bag.message ?? error)
          throw new RunError('submit_rejected', msg, `${baseHint} ${extraHint}`.trim(), bag.detail)
        }
        throw error
      }
    } else {
      throw error
    }
  }

  const promptId = submitted.promptId
  notes.push(...submitted.warnings)
  options.onStage?.('queued')

  rememberRun(promptId, {
    workflowId: options.workflowId,
    workflowHash: options.workflowHash,
    outputDir: options.outputDir,
    effective: applied.effective,
    writeMetadata: options.writeMetadata !== false,
    submittedAt: Date.now(),
    ...(options.tags === undefined ? {} : { tags: options.tags }),
    workflow: options.workflow,
  })

  return { promptId, effective: applied.effective, notes }
}

/** 查一次状态；用户中断抛 execution_interrupted，执行出错时抛 execution_failed。 */
export async function checkRun(
  client: ComfyClient,
  promptId: string,
  options?: { signal?: AbortSignal | undefined },
): Promise<{ done: boolean; entry?: HistoryEntry }> {
  if (isInterrupted(promptId)) {
    throw executionInterrupted(promptId)
  }
  const entry = options?.signal === undefined
    ? await client.history(promptId)
    : await client.history(promptId, { signal: options.signal })
  if (entry === undefined) {
    if (isInterrupted(promptId)) throw executionInterrupted(promptId)
    return { done: false }
  }
  // ComfyUI 被中断后在 history 里写 status_str: 'error' + ['execution_interrupted', ...]。
  // 必须先于 execution_failed 判断，否则会把用户主动中断当成模型/显存错误。
  if (isInterrupted(promptId) || isInterruptedHistory(entry)) {
    throw executionInterrupted(promptId, entry)
  }
  if (entry.status?.status_str === 'error') {
    const effective = recallRun(promptId)?.effective
    const width = typeof effective?.width === 'number' ? effective.width : undefined
    const height = typeof effective?.height === 'number' ? effective.height : undefined
    throw executionFailed(
      entry,
      promptId,
      width === undefined || height === undefined ? undefined : { width, height },
    )
  }
  const hasOutputs = entry.outputs !== undefined && Object.keys(entry.outputs).length > 0
  return { done: entry.status?.completed === true || hasOutputs, entry }
}

/** 等一次已提交的运行出结果。超时不报错、也不中断 ComfyUI 侧的任务，只返回 pending。 */
export async function waitForRun(
  client: ComfyClient,
  promptId: string,
  options: {
    timeoutMs: number
    pollIntervalMs: number
    fallback: {
      outputDir: string
      workflowId?: string
      workflowHash?: string
      effective?: Record<string, unknown>
      tags?: string[]
    }
    onStage?: (stage: 'waiting' | 'fetching') => void
    signal?: AbortSignal | undefined
    registry?: WaitRegistry | undefined
    progressStream?: boolean
    onProgress?: ((progress: { value: number; max: number; node?: string }) => void) | undefined
    logger?: LoggerLike | undefined
  },
): Promise<RunOutcome | PendingRun> {
  const startedAt = Date.now()
  options.onStage?.('waiting')
  const deadline = startedAt + options.timeoutMs
  const cancelled = (): boolean => options.signal?.aborted === true
  const abortedPending = (): PendingRun => ({
    ok: true,
    pending: true,
    aborted: true,
    reason: 'aborted',
    promptId,
    waitedMs: Date.now() - startedAt,
    hint: '这次调用已被取消，ComfyUI 侧的任务仍在后台运行。插件已转入后台自动收图，'
      + '请不要重复调用 comfyui_run 提交新任务；如需查看结果可调用 comfyui_runs 或传此 promptId 续查。',
  })

  if (cancelled()) return abortedPending()

  let stopProgress: () => void = () => {}
  if (
    options.progressStream === true
    && (options.registry !== undefined || options.onProgress !== undefined)
    && typeof client.baseUrl === 'string'
    && client.baseUrl !== ''
  ) {
    const wsInfo = typeof (client as { wsConnectInfo?: () => { apiPrefix: string; wsTokenParam: string; wsToken: string } }).wsConnectInfo === 'function'
      ? (client as { wsConnectInfo: () => { apiPrefix: string; wsTokenParam: string; wsToken: string } }).wsConnectInfo()
      : undefined
    stopProgress = watchProgress(client.baseUrl, promptId, tick => {
      try {
        const current = options.registry?.get(promptId)
        if (isInterrupted(promptId)) return
        if (current !== undefined && current.state !== 'queued' && current.state !== 'running') return
        const patch: Record<string, unknown> = {
          progress: {
            value: tick.value,
            max: tick.max,
            ...(tick.node === undefined ? {} : { node: tick.node }),
          },
        }
        if (current?.state === 'queued') {
          patch.state = 'running'
          patch.startedAt = current.startedAt ?? Date.now()
          patch.queuePosition = 0
        }
        options.registry?.update(promptId, patch)
      } catch {
        // 写不进去不影响等待
      }
      try {
        options.onProgress?.(tick)
      } catch {
        // 外部进度回调抛错不影响出图
      }
    }, {
      ...(typeof client.clientId === 'string' && client.clientId.length > 0 ? { clientId: client.clientId } : {}),
      ...(wsInfo === undefined ? {} : {
        apiPrefix: wsInfo.apiPrefix,
        wsTokenParam: wsInfo.wsTokenParam,
        wsToken: wsInfo.wsToken,
      }),
      onPreview: frame => {
        try {
          options.registry?.setPreview?.(promptId, frame.mime, frame.bytes)
        } catch {
          // 预览帧存储失败不影响出图
        }
      },
      ...(options.logger === undefined ? {} : { logger: options.logger }),
    })
  }

  try {
    let transientFailures = 0
    let collectFailures = 0

    for (;;) {
      if (cancelled()) return abortedPending()
      await syncWaitQueue(client, promptId, options.registry)
      if (cancelled()) return abortedPending()
      let state
      try {
        state = await checkRun(client, promptId, options.signal === undefined ? undefined : { signal: options.signal })
        transientFailures = 0
      } catch (error) {
        if (cancelled()) return abortedPending()
        if (isFatalRunError(error)) throw error
        transientFailures += 1
        if (transientFailures >= TRANSIENT_LIMIT) throw error
        if (Date.now() > deadline) {
          return {
            ok: true,
            pending: true,
            reason: 'timeout',
            promptId,
            waitedMs: Date.now() - startedAt,
            hint: `连续 ${transientFailures} 次查询失败（${error instanceof Error ? error.message : String(error)}）。任务可能还在跑，用 comfyui_run 传这个 promptId 续查。`,
          }
        }
        await sleepUnlessAborted(options.pollIntervalMs, options.signal)
        continue
      }

      if (state.done && state.entry !== undefined) {
        options.onStage?.('fetching')
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
          return {
            ok: true,
            pending: true,
            reason: 'output_timeout',
            promptId,
            waitedMs: Date.now() - startedAt,
            hint: '图已经生成，但这次调用的等待预算用完了，产物还没下载。用同一个工具传 promptId 续查即可取回。',
          }
        }
        const context = recallRun(promptId) ?? {
          workflowId: options.fallback.workflowId ?? 'unknown',
          workflowHash: options.fallback.workflowHash ?? '',
          outputDir: options.fallback.outputDir,
          effective: options.fallback.effective ?? {},
          writeMetadata: true,
          submittedAt: startedAt,
          ...(options.fallback.tags === undefined ? {} : { tags: options.fallback.tags }),
        }
        try {
          return await collectArtifacts(client, promptId, state.entry, context, {
            budgetMs: remaining,
            ...(options.signal === undefined ? {} : { signal: options.signal }),
          })
        } catch (error) {
          if (cancelled()) return abortedPending()
          if (codeOf(error) === 'output_timeout') {
            return {
              ok: true,
              pending: true,
              reason: 'output_timeout',
              promptId,
              waitedMs: Date.now() - startedAt,
              hint: '图已经生成，但等待预算内没下载完。用同一个工具传 promptId 续查即可取回；'
                + '也可以直接去 ComfyUI 的 output 目录拿。',
            }
          }
          if (!isRetryable(error)) throw error
          collectFailures += 1
          if (collectFailures >= TRANSIENT_LIMIT) throw error
          await sleepUnlessAborted(options.pollIntervalMs, options.signal)
          continue
        }
      }
      if (Date.now() > deadline) {
        return {
          ok: true,
          pending: true,
          reason: 'timeout',
          promptId,
          waitedMs: Date.now() - startedAt,
          hint: '还在出图，任务已在后台正常运行，请不要重复提交新任务。稍后可用 comfyui_runs 查看状态或传 promptId 续查。',
        }
      }
      await sleepUnlessAborted(options.pollIntervalMs, options.signal)
    }
  } finally {
    try {
      stopProgress()
    } catch {
      // 忽略退订错误
    }
  }
}

/** 跑一次工作流（提交 + 等到超时）。 */
export async function runWorkflow(options: RunOptions): Promise<RunOutcome | PendingRun> {
  const submitted = await submitWorkflow(options)
  const outcome = await waitForRun(options.client, submitted.promptId, {
    timeoutMs: options.timeoutMs,
    pollIntervalMs: options.pollIntervalMs,
    fallback: {
      outputDir: options.outputDir,
      workflowId: options.workflowId,
      workflowHash: options.workflowHash,
      effective: submitted.effective,
      ...(options.tags === undefined ? {} : { tags: options.tags }),
    },
    ...(options.onStage === undefined ? {} : { onStage: stage => options.onStage?.(stage) }),
  })
  if ('pending' in outcome) {
    return submitted.notes.length === 0 ? outcome : { ...outcome, notes: submitted.notes }
  }
  return { ...outcome, notes: [...submitted.notes, ...outcome.notes] }
}

/** 续查一次运行：完成就取产物，没完成返回 pending。 */
export async function resumeRun(
  client: ComfyClient,
  promptId: string,
  fallback: { outputDir: string },
): Promise<RunOutcome | PendingRun> {
  const context = recallRun(promptId) ?? {
    workflowId: 'unknown',
    workflowHash: '',
    outputDir: fallback.outputDir,
    effective: {},
    writeMetadata: true,
    submittedAt: Date.now(),
  }
  const state = await checkRun(client, promptId)
  if (!state.done || state.entry === undefined) {
    return {
      ok: true,
      pending: true,
      promptId,
      waitedMs: 0,
      hint: '还在出图。等一会儿再查一次；ComfyUI 侧不会因为调用结束而中断。',
    }
  }
  return await collectArtifacts(client, promptId, state.entry, context)
}
