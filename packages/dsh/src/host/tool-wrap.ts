import type { LoggerLike } from '@cwb/core/foundation'
import type { ToolDeps, ToolExec, ToolSpec } from '@cwb/core/tools'
import { deliverSessionNotice } from './session.js'
import type { NotifyTarget } from './session.js'

/** 为 DSH 宿主工具调用注入会话项目根、异步 followup 通知与交付物登记回调。 */
export function wrapToolForDsh(
  spec: ToolSpec,
  deps: Pick<ToolDeps, 'resolveSessionDirFor' | 'presentDeliverables' | 'logger'>,
): ToolSpec {
  return {
    ...spec,
    execute: (args, exec?: ToolExec) => {
      const sessionDir = exec?.sessionDir ?? deps.resolveSessionDirFor?.(exec?.agent)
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
      return spec.execute(args, {
        ...exec,
        ...(sessionDir === undefined ? {} : { sessionDir }),
        ...(deliverNotice === undefined ? {} : { deliverNotice }),
        ...(onDeliverables === undefined ? {} : { onDeliverables }),
      })
    },
  }
}
