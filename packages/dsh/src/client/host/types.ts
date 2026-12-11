/** Web 客户端 `betterSidebar` 服务的最小面（DSH 0.2.x 可选扩展）。 */
export interface BetterSidebarLike {
  registerTab: (options: Record<string, unknown>) => () => void
  openTab: (seed: { type: string }) => void
}

/** Web 客户端 `sidebarRight` 服务的最小面（DSH 0.3.0-alpha.1+ 内置右侧栏）。 */
export interface SidebarRightLike {
  mounted?: { getSnapshot?: () => unknown }
  openTab: (kind: string, options?: Record<string, unknown>) => void
}

/** Web 客户端 `sidebarRightTabs` 服务的最小面（DSH 0.3.0-alpha.1+ 右侧栏页签类型表）。 */
export interface SidebarRightTabRegistryLike {
  register: (definition: Record<string, unknown>) => () => void
}

/** Web 客户端 `slots` 服务的最小面。 */
export interface SlotRegistryLike {
  inject: (name: string, register: () => () => void) => (() => void) | void
  register: (options: Record<string, unknown>, component: unknown) => () => void
}

/** Web 客户端 `layout` 服务的最小面。 */
export interface LayoutServiceLike {
  /** 0.3.0-alpha.1+ 暴露当前激活的全局面板快照（`activePanelId === null` 代表对话视图）。 */
  panelInfo?: unknown
  selectPanel?: (panelId: string | null) => void
}

/** `ctx.inject([...], scope => ...)` 回调收到的作用域最小面。 */
export interface ClientHostScope {
  betterSidebar?: BetterSidebarLike
  sidebarRight?: SidebarRightLike
  sidebarRightTabs?: SidebarRightTabRegistryLike
  get?: (name: string) => unknown
  effect?: (run: () => void | (() => void), label?: string) => void
}

/** Web 客户端上下文的最小面。 */
export interface ClientHostContext {
  get?: (name: string) => unknown
  inject?: (names: string[], run: (scope: ClientHostScope) => void) => void
}
