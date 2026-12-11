import { describeActual, HostContractError } from '@cwb/core/foundation/contract-error'
import { activeLocaleOf } from '../i18n.js'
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
 * DSH 0.3.0-alpha.1+ 中 `layout.panelInfo` 约定 `activePanelId === null` 表示对话视图
 * （传 `'conversation'` 会导致 `data-global-panel` 误亮并让 `sidebarRight.mounted` 变成 `undefined`）；
 * DSH 0.2.x 无 `panelInfo` 时仍沿用 `'conversation'`。
 */
export function navigateToConversation(ctx: ClientHostContext): void {
  try {
    const layout = resolveLayout(ctx)
    if (layout?.selectPanel === undefined) return
    if (layout.panelInfo !== undefined) {
      layout.selectPanel(null)
      return
    }
    try {
      layout.selectPanel('conversation')
    } catch {
      layout.selectPanel(null)
    }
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
