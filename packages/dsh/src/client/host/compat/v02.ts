/**
 * 客户端宿主兼容层：DSH 0.2.x（遗留契约）。
 *
 * 将来正式放弃 0.2.x 支持时，删除本文件及公共适配层中的回退引用即可。
 * 仅收口与 0.3.x 分叉的两处遗留契约：
 *   1. 可选右侧栏：`betterSidebar.registerTab` / `betterSidebar.openTab({ type })`
 *   2. 跳回对话视图：`layout.selectPanel('conversation')`
 */
import { describeActual, HostContractError } from '@cwb/core/foundation/contract-error'
import type { BetterSidebarLike, ClientHostContext, LayoutServiceLike } from '../types.js'
import { attachScopeEffect } from './types.js'
import type { SidebarController, SidebarMountDeps } from './types.js'

/**
 * better-sidebar 页签 id（DSH 0.2.x）。
 *
 * better-sidebar 在 localStorage 的 prefs.tabsEnabled 里按这个 id 记"启用/禁用"
 * （`isTabEnabled = prefs.tabsEnabled[id] !== false`）。历史 id（`:assets`）可能
 * 被写成 false 过，那样无论怎么注册都不会出现 —— 换一个干净的 id，默认即启用。
 */
export const TAB_ID = 'comfyui-workbench:workbench'

/**
 * 挂载 DSH 0.2.x `betterSidebar` 页签入口（可选注入；未安装时不激活）。
 */
export function mountSidebarV02(
  ctx: ClientHostContext,
  deps: SidebarMountDeps,
): SidebarController {
  const { handlers, recordContractError } = deps
  let sidebar: BetterSidebarLike | null = null

  ctx.inject?.(['betterSidebar'], scope => {
    const bag = (scope ?? {}) as Record<string, unknown>
    const service = (scope?.betterSidebar ?? scope?.get?.('betterSidebar')) as Partial<BetterSidebarLike> | undefined
    if (service === undefined && !('betterSidebar' in bag)) return

    if (service === undefined || service === null || typeof service.registerTab !== 'function' || typeof service.openTab !== 'function') {
      const feature = service === undefined || service === null
        ? 'service'
        : typeof service.registerTab !== 'function'
          ? 'registerTab'
          : 'openTab'
      const err = new HostContractError({
        surface: 'client',
        capability: 'betterSidebar',
        feature,
        expected: 'object({ registerTab: fn, openTab: fn })',
        actual: describeActual(service),
      })
      recordContractError(err, 'degraded')
      console.warn(err.message)
      return
    }

    attachScopeEffect(scope, 'comfyui-workbench: better-sidebar tab', () => {
      try {
        const dispose = service.registerTab!({
          id: TAB_ID,
          title: handlers.title,
          description: handlers.description,
          icon: handlers.renderTabIcon,
          order: 40,
          single: true,
          component: handlers.renderTab,
        })
        sidebar = service as BetterSidebarLike
        return () => {
          sidebar = null
          dispose()
        }
      } catch (error) {
        recordContractError(new HostContractError({
          surface: 'client',
          capability: 'betterSidebar',
          feature: 'registerTab()',
          expected: 'disposer function',
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
        }), 'degraded')
        return () => {}
      }
    })
  })

  return {
    isActive: () => sidebar !== null,
    open: () => {
      if (sidebar === null) return false
      try {
        sidebar.openTab({ type: TAB_ID })
        return true
      } catch (error) {
        recordContractError(new HostContractError({
          surface: 'client',
          capability: 'betterSidebar',
          feature: 'openTab',
          expected: 'openTab({ type: string }) without error',
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
        }), 'degraded')
        return false
      }
    },
  }
}

/**
 * DSH 0.2.x 切回对话视图：无 `panelInfo` 时调用 `selectPanel('conversation')`，抛错时兜底 `null`。
 */
export function navigateToConversationV02(layout: LayoutServiceLike): void {
  if (layout.selectPanel === undefined) return
  try {
    layout.selectPanel('conversation')
  } catch {
    layout.selectPanel(null)
  }
}
