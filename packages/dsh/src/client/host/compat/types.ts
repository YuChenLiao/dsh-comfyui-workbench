/**
 * 客户端宿主代际兼容层的共享契约类型与辅助函数。
 */
import type { HostContractError, HostContractSeverity } from '@cwb/core/foundation/contract-error'
import type { ClientHostContext, SlotRegistryLike } from '../types.js'

/** 挂载工作台入口所需的渲染与文案回调。 */
export interface WorkbenchEntryHandlers {
  title: () => string
  description: () => string
  renderTabIcon: (size?: number) => unknown
  renderPanelIcon: (props?: { size?: number }) => unknown
  renderTab: (props?: { visible?: boolean }) => unknown
  renderMain: () => unknown
}

/** 单个代际侧栏挂载器返回的控制器。 */
export interface SidebarController {
  /** 当前代际的侧栏服务是否已注入并激活。 */
  isActive: () => boolean
  /** 尝试在当前代际侧栏中打开工作台页签。 */
  open: () => boolean
}

/** 传给代际侧栏挂载器的公共依赖。 */
export interface SidebarMountDeps {
  handlers: WorkbenchEntryHandlers
  resolveSlots: (ctx: ClientHostContext) => SlotRegistryLike | undefined
  recordContractError: (error: HostContractError, severity?: HostContractSeverity) => void
}

/** 在作用域 `effect` 可用时托管清理函数，否则降级直接注册。 */
export function attachScopeEffect(
  scope: { effect?: (run: () => void | (() => void), label?: string) => void },
  label: string,
  register: () => () => void,
): void {
  if (typeof scope.effect === 'function') {
    scope.effect(register, label)
  } else {
    register()
  }
}
