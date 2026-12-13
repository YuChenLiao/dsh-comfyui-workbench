import { describeActual, HostContractError } from '@cwb/core/foundation/contract-error'
import { activeLocaleOf } from '../i18n.js'
import { navigateToConversationV02 } from './compat/v02.js'
import { tryNavigateToConversationV03 } from './compat/v03.js'
import { PANEL_ID, recordClientContractError } from './slots.js'
import type { ClientHostContext, LayoutServiceLike } from './types.js'

function resolveLayout(ctx: ClientHostContext): LayoutServiceLike | undefined {
  let raw: unknown
  try {
    raw = ctx.get?.('layout')
  } catch (error) {
    recordClientContractError(new HostContractError({
      surface: 'client',
      capability: 'layout',
      feature: 'get',
      expected: 'Layout service | undefined',
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
    }), 'degraded')
    return undefined
  }
  if (raw === null || raw === undefined) return undefined
  if (typeof raw !== 'object' || typeof (raw as Partial<LayoutServiceLike>).selectPanel !== 'function') {
    recordClientContractError(new HostContractError({
      surface: 'client',
      capability: 'layout',
      feature: 'selectPanel',
      expected: 'function',
      actual: describeActual(typeof raw === 'object' ? (raw as { selectPanel?: unknown }).selectPanel ?? raw : raw),
    }), 'degraded')
    return undefined
  }
  return raw as LayoutServiceLike
}

/**
 * 跳到会话面板（相册里的"加入当前对话"依赖它；面板服务缺席时由粘贴路径自行兜底）。
 *
 * 具体实现物理隔离在 `./compat/v03.ts`（`panelInfo` + `selectPanel(null)`）与
 * `./compat/v02.ts`（`selectPanel('conversation')`），按能力探测自动切换。
 */
export function navigateToConversation(ctx: ClientHostContext): void {
  try {
    const layout = resolveLayout(ctx)
    if (layout?.selectPanel === undefined) return
    if (tryNavigateToConversationV03(layout)) return
    navigateToConversationV02(layout)
  } catch {
    // 面板服务缺席时由粘贴路径自行兜底
  }
}

/** 切到工作台主面板；面板服务缺席或调用失败时返回 false。 */
export function navigateToWorkbench(ctx: ClientHostContext): boolean {
  try {
    const layout = resolveLayout(ctx)
    if (layout?.selectPanel !== undefined) {
      layout.selectPanel(PANEL_ID)
      return true
    }
  } catch {
    // 面板服务缺席时静默降级
  }
  return false
}

/** 从宿主上下文读取当前语言（拿不到时回退为中文）。 */
export function hostLocale(ctx: ClientHostContext): string {
  return activeLocaleOf(ctx.get?.('locale'))
}
