import type { LoggerLike } from '@cwb/core/foundation'
import type { ToolDeps, ToolExec, ToolSpec } from '@cwb/core/tools'
import { extractContextEpochV02 } from './compat/v02.js'
import { extractContextEpochV03, normalizeJsonSchemaForV03 } from './compat/v03.js'
import { deliverSessionNotice } from './session.js'
import type { NotifyTarget } from './session.js'

/** DSH 工具输出文本块。 */
export interface DshToolText {
  type: 'text'
  text: string
}

/** DSH 宿主要求的工具输出声明。 */
export interface DshToolOutput {
  schema: Record<string, unknown>
  render: (args: unknown, value: unknown) => DshToolText[]
}

/** DSH 宿主工具规格（在宿主无关 ToolSpec 基础上附加 `output.render`）。 */
export interface DshToolSpec extends ToolSpec {
  output: DshToolOutput
}

/** DSH 工具执行上下文（兼容宿主透传的 `agent` 对象）。 */
export interface DshToolExec extends ToolExec {
  agent?: unknown
}

export type WrapToolDeps = Partial<Pick<ToolDeps, 'resolveSessionDirFor' | 'resolveOutputDirFor' | 'presentDeliverables' | 'logger'>>

function extractSessionId(agent: unknown): string | undefined {
  if (agent === null || agent === undefined || typeof agent !== 'object') return undefined
  const session = (agent as { session?: unknown }).session
  if (session === null || session === undefined || typeof session !== 'object') return undefined
  const id = (session as { id?: unknown }).id
  return typeof id === 'string' && id !== '' ? id : undefined
}

function extractContextEpoch(agent: unknown): string | number | undefined {
  if (agent === null || agent === undefined || typeof agent !== 'object') return undefined
  const session = (agent as { session?: unknown }).session
  if (session === null || session === undefined || typeof session !== 'object') return undefined
  const rec = session as Record<string, unknown>
  // 优先走 DSH 0.3.x（surface.replaceGeneration），未命中再回退 DSH 0.2.x 遗留字段。
  return extractContextEpochV03(rec) ?? extractContextEpochV02(rec)
}

/**
 * 规整为 DSH `snapshotJsonValue`（0.3.0-alpha.1 工具执行管线）接受的无损 JSON 值：
 * 剔除对象上的 `undefined` 键值，将 `-0` 归一化为 `0`，非有限数字转为 `null`。
 */
function sanitizeLosslessJson(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    return Object.is(value, -0) ? 0 : value
  }
  if (typeof value !== 'object') return null
  if (seen.has(value)) return null
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      return value.map(item => (item === undefined ? null : sanitizeLosslessJson(item, seen)))
    }
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue
      out[key] = sanitizeLosslessJson(item, seen)
    }
    return out
  } finally {
    seen.delete(value)
  }
}

/**
 * 将宿主无关 `ToolSpec` 适配为 DSH 宿主工具规格：
 *   1. 统一挂载 DSH 要求的 `output: { schema, render }`（结构化 JSON 文本供模型与 ToolRunCard 共用）；
 *   2. 规整 `parameters` 与 `execute` 返回值为无损 JSON（兼容 DSH 0.3.0-alpha.1 `snapshotJsonValue`）；
 *   3. 在闭包内把 DSH 的 `exec.agent` 翻译为 `sessionDir`、`sessionId`、`contextEpoch`、`deliverNotice` 与 `onDeliverables`。
 */
export function wrapToolForDsh(
  spec: ToolSpec | DshToolSpec,
  deps: WrapToolDeps = {},
): DshToolSpec {
  const existingOutput = (spec as { output?: DshToolOutput }).output
  const rawSchema = existingOutput?.schema ?? spec.outputSchema ?? { type: 'object', additionalProperties: true }
  const output: DshToolOutput = {
    schema: normalizeJsonSchemaForV03(sanitizeLosslessJson(rawSchema)) as Record<string, unknown>,
    render: existingOutput?.render ?? ((_args, value) => [
      { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) },
    ]),
  }
  const parameters = normalizeJsonSchemaForV03(sanitizeLosslessJson(spec.parameters)) as Record<string, unknown>

  return {
    ...spec,
    parameters,
    output,
    execute: async (args, exec?: DshToolExec) => {
      const sessionDir = exec?.sessionDir ?? deps.resolveSessionDirFor?.(exec?.agent)
      const outputDir = exec?.outputDir ?? deps.resolveOutputDirFor?.(exec?.agent)
      const sessionId = exec?.sessionId ?? extractSessionId(exec?.agent)
      const contextEpoch = exec?.contextEpoch ?? extractContextEpoch(exec?.agent)
      const agent = exec?.agent as NotifyTarget | undefined
      const deliverNotice = exec?.deliverNotice ?? (
        agent !== undefined && typeof agent.followup === 'function'
          ? (text: string) => deliverSessionNotice(agent, text, {
              logger: deps.logger as LoggerLike | undefined,
              tag: spec.name === 'comfyui_run_batch' ? 'batch' : 'notify',
            })
          : undefined
      )
      const onDeliverables = exec?.onDeliverables ?? (
        deps.presentDeliverables === undefined
          ? undefined
          : files => deps.presentDeliverables?.(exec?.agent, files, exec?.callId)
      )
      const cleanExec: ToolExec = {
        ...(exec?.callId === undefined ? {} : { callId: exec.callId }),
        ...(exec?.signal === undefined ? {} : { signal: exec.signal }),
        // 注：DSH 0.3.0 `ToolRunContext` 不提供 `onProgress`；此处仅透传单测或自定义宿主显式注入的回调。
        ...(exec?.onProgress === undefined ? {} : { onProgress: exec.onProgress }),
        ...(sessionDir === undefined ? {} : { sessionDir }),
        ...(outputDir === undefined ? {} : { outputDir }),
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(contextEpoch === undefined ? {} : { contextEpoch }),
        ...(deliverNotice === undefined ? {} : { deliverNotice }),
        ...(onDeliverables === undefined ? {} : { onDeliverables }),
      }
      const result = await spec.execute(args, cleanExec)
      return sanitizeLosslessJson(result)
    },
  }
}
