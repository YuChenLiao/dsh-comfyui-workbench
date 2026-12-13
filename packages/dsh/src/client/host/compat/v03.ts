/**
 * 客户端宿主兼容层：DSH 0.3.x。
 *
 * 仅收口与 0.2.x 分叉的两处客户端契约：
 *   1. 内置右侧栏：`sidebarRight` + `sidebarRightTabs` + `sidebar.right.pane.tab`（含 `useTabInfo`）
 *   2. 跳回对话视图：`layout.panelInfo` 存在时调用 `layout.selectPanel(null)`
 */
import { describeActual, HostContractError } from '@cwb/core/foundation/contract-error'
import type {
  ClientHostContext,
  LayoutServiceLike,
  SidebarRightLike,
  SidebarRightTabRegistryLike,
  SlotRegistryLike,
} from '../types.js'
import { attachScopeEffect } from './types.js'
import type { SidebarController, SidebarMountDeps } from './types.js'

/** DSH 0.3.x 内置右侧栏的页签类型实现 id 与 kind。 */
export const SIDEBAR_RIGHT_TAB_ID = 'dsh-comfyui-workbench:workbench'
export const SIDEBAR_RIGHT_KIND = 'comfyui-workbench'

function resolveSidebarRightVisible(tabProps: Record<string, unknown> | undefined): boolean {
  if (tabProps === undefined || tabProps === null) return true
  const useTabInfo = tabProps.useTabInfo
  if (typeof useTabInfo === 'function') {
    try {
      const info = (useTabInfo as () => { tab?: { visible?: unknown } } | undefined)()
      if (typeof info?.tab?.visible === 'boolean') return info.tab.visible
    } catch {
      // 拿不到 tabInfo 时退回 visible 属性
    }
  }
  return tabProps.visible !== false
}

/**
 * 挂载 DSH 0.3.x 内置右侧栏入口（可选注入；未安装或处于 0.2.x 时不激活）。
 */
export function mountSidebarV03(
  ctx: ClientHostContext,
  deps: SidebarMountDeps,
): SidebarController {
  const { handlers, resolveSlots, recordContractError } = deps
  let sidebarRight: SidebarRightLike | null = null

  ctx.inject?.(['sidebarRight', 'sidebarRightTabs'], scope => {
    const bag = (scope ?? {}) as Record<string, unknown>
    const right = (scope?.sidebarRight ?? scope?.get?.('sidebarRight')) as Partial<SidebarRightLike> | undefined
    const tabs = (scope?.sidebarRightTabs ?? scope?.get?.('sidebarRightTabs')) as Partial<SidebarRightTabRegistryLike> | undefined
    const hasExplicitKey = 'sidebarRight' in bag || 'sidebarRightTabs' in bag
    if (right === undefined && tabs === undefined && !hasExplicitKey) return

    if (right === undefined || right === null || typeof right.openTab !== 'function') {
      const feature = right === undefined || right === null ? 'service' : 'openTab'
      const err = new HostContractError({
        surface: 'client',
        capability: 'sidebarRight',
        feature,
        expected: 'object({ openTab: fn })',
        actual: describeActual(right),
      })
      recordContractError(err, 'degraded')
      console.warn(err.message)
      return
    }
    if (tabs === undefined || tabs === null || typeof tabs.register !== 'function') {
      const feature = tabs === undefined || tabs === null ? 'service' : 'register'
      const err = new HostContractError({
        surface: 'client',
        capability: 'sidebarRightTabs',
        feature,
        expected: 'object({ register: fn })',
        actual: describeActual(tabs),
      })
      recordContractError(err, 'degraded')
      console.warn(err.message)
      return
    }

    attachScopeEffect(scope, 'comfyui-workbench: sidebar-right tab', () => {
      let disposeTab: (() => void) | undefined
      let disposeSlot: (() => void) | void
      try {
        disposeTab = tabs.register!({
          id: SIDEBAR_RIGHT_TAB_ID,
          kind: SIDEBAR_RIGHT_KIND,
          multiple: false,
          priority: 'extension',
          title: () => handlers.title(),
          guide: [{
            id: 'workbench',
            order: 40,
            title: handlers.title,
            description: handlers.description,
            icon: (props?: { size?: number }) => handlers.renderTabIcon(props?.size),
          }],
        })
        sidebarRight = right as SidebarRightLike
      } catch (error) {
        recordContractError(new HostContractError({
          surface: 'client',
          capability: 'sidebarRightTabs',
          feature: 'register()',
          expected: 'disposer function',
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
        }), 'degraded')
        return () => {}
      }

      let targetSlots: SlotRegistryLike | undefined
      try {
        targetSlots = resolveSlots(scope as ClientHostContext) ?? resolveSlots(ctx)
      } catch {
        targetSlots = undefined
      }
      if (targetSlots !== undefined) {
        try {
          disposeSlot = targetSlots.inject('sidebar.right.pane.tab', () => targetSlots!.register(
            { name: 'sidebar.right.pane.tab', key: SIDEBAR_RIGHT_TAB_ID },
            (tabProps: Record<string, unknown> = {}) => handlers.renderTab({
              visible: resolveSidebarRightVisible(tabProps),
            }),
          ))
        } catch (error) {
          recordContractError(new HostContractError({
            surface: 'client',
            capability: 'slots',
            feature: 'inject(sidebar.right.pane.tab)',
            expected: 'successful slot registration',
            actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
          }), 'degraded')
        }
      }

      return () => {
        sidebarRight = null
        if (typeof disposeSlot === 'function') disposeSlot()
        disposeTab?.()
      }
    })
  })

  return {
    isActive: () => sidebarRight !== null,
    open: () => {
      if (sidebarRight === null) return false
      try {
        // DSH 0.3.x 中仅当对话处于主列（mounted !== undefined）时才可在右侧栏打开页签
        const mounted = typeof sidebarRight.mounted?.getSnapshot === 'function'
          ? sidebarRight.mounted.getSnapshot()
          : 'unknown'
        if (mounted === undefined) return false
        sidebarRight.openTab(SIDEBAR_RIGHT_KIND)
        return true
      } catch (error) {
        recordContractError(new HostContractError({
          surface: 'client',
          capability: 'sidebarRight',
          feature: 'openTab',
          expected: 'openTab(kind) without error',
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
        }), 'degraded')
        return false
      }
    },
  }
}

/**
 * DSH 0.3.x 切回对话视图：`layout.panelInfo` 存在时约定 `activePanelId === null` 为对话视图。
 *
 * 返回 `true` 表示命中 0.3.x 路径并已处理；返回 `false` 时交由 0.2.x 兼容层处理。
 */
export function tryNavigateToConversationV03(layout: LayoutServiceLike): boolean {
  if (layout.panelInfo === undefined || layout.selectPanel === undefined) return false
  layout.selectPanel(null)
  return true
}
