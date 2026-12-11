import type { LoggerLike } from '@cwb/core/foundation'
import type { ToolDeps, ToolExec, ToolSpec } from '@cwb/core/tools'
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
  for (const key of ['contextEpoch', 'compactionSeq', 'compactionCount', 'epoch']) {
    const val = rec[key]
    if (typeof val === 'number' && Number.isFinite(val)) return val
    if (typeof val === 'string' && val.trim() !== '') return val.trim()
  }
  return undefined
}

/**
 * 将宿主无关 `ToolSpec` 适配为 DSH 宿主工具规格：
 *   1. 统一挂载 DSH 要求的 `output: { schema, render }`（结构化 JSON 文本供模型与 ToolRunCard 共用）；
 *   2. 在闭包内把 DSH 的 `exec.agent` 翻译为 `sessionDir`、`sessionId`、`deliverNotice` 与 `onDeliverables`。
 */
export function wrapToolForDsh(
  spec: ToolSpec | DshToolSpec,
  deps: WrapToolDeps = {},
): DshToolSpec {
  const existingOutput = (spec as { output?: DshToolOutput }).output
  const output: DshToolOutput = existingOutput ?? {
    schema: spec.outputSchema ?? { type: 'object', additionalProperties: true },
    render: (_args, value) => [
      { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) },
    ],
  }

  return {
    ...spec,
    output,
    execute: (args, exec?: DshToolExec) => {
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
        ...(exec?.onProgress === undefined ? {} : { onProgress: exec.onProgress }),
        ...(sessionDir === undefined ? {} : { sessionDir }),
        ...(outputDir === undefined ? {} : { outputDir }),
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(contextEpoch === undefined ? {} : { contextEpoch }),
        ...(deliverNotice === undefined ? {} : { deliverNotice }),
        ...(onDeliverables === undefined ? {} : { onDeliverables }),
      }
      return spec.execute(args, cleanExec)
    },
  }
}
