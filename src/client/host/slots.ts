import { createHostContractCollector, describeActual, HostContractError } from '../../shared/host/contract-error.js'
import type { HostContractIssue, HostContractSeverity } from '../../shared/host/contract-error.js'
import { composerStatusPropsFrom, inputDockPropsFrom, toolViewPropsFrom } from './props.js'
import type { ComposerStatusProps, InputDockProps, ToolViewProps } from './props.js'
import type { BetterSidebarLike, ClientHostContext, SlotRegistryLike } from './types.js'

const clientContracts = createHostContractCollector()

/** 读取前端契约告警列表（由 slots / betterSidebar / layout / props 适配器汇总）。 */
export function getClientHostContractIssues(): HostContractIssue[] {
  return clientContracts.list()
}

/** 记录一条前端宿主契约错误（按特征去重）。 */
export function recordClientContractError(error: HostContractError, severity: HostContractSeverity = 'degraded'): HostContractIssue {
  return clientContracts.record(error, severity)
}

/** 测试用：清空前端契约告警缓冲。 */
export function clearClientHostContractIssues(): void {
  clientContracts.clear()
}

/** 主面板 id（`sidebar.panellist` 与 `main` 的 key 必须一致，否则点图标切不过去）。 */
export const PANEL_ID = 'comfyui-workbench'

/**
 * better-sidebar 页签 id。
 *
 * better-sidebar 在 localStorage 的 prefs.tabsEnabled 里按这个 id 记"启用/禁用"
 * （`isTabEnabled = prefs.tabsEnabled[id] !== false`）。历史 id（`:assets`）可能
 * 被写成 false 过，那样无论怎么注册都不会出现 —— 换一个干净的 id，默认即启用。
 */
export const TAB_ID = 'comfyui-workbench:workbench'

/** 挂载工作台入口所需的渲染与文案回调。 */
export interface WorkbenchEntryHandlers {
  title: () => string
  description: () => string
  renderTabIcon: (size?: number) => unknown
  renderPanelIcon: (props?: { size?: number }) => unknown
  renderTab: (props?: { visible?: boolean }) => unknown
  renderMain: () => unknown
}

/** 通用槽位注册参数（供 v0.9.0 扩展槽位复用）。 */
export interface SlotMountOptions {
  [key: string]: unknown
}

function resolveSlots(ctx: ClientHostContext): SlotRegistryLike | undefined {
  const raw = ctx.get?.('slots')
  if (raw === undefined || raw === null) return undefined
  const slots = raw as Partial<SlotRegistryLike>
  if (typeof slots !== 'object' || typeof slots.inject !== 'function' || typeof slots.register !== 'function') {
    const feature = typeof slots !== 'object'
      ? 'service'
      : typeof slots.inject !== 'function'
        ? 'inject'
        : 'register'
    const err = new HostContractError({
      surface: 'client',
      capability: 'slots',
      feature,
      expected: 'object({ inject: fn, register: fn })',
      actual: describeActual(typeof raw === 'object' ? (raw as Record<string, unknown>)[feature] ?? raw : raw),
    })
    recordClientContractError(err, 'fatal')
    throw err
  }
  return slots as SlotRegistryLike
}

/** 宿主 props → 组件 props 的归一化函数。 */
export type SlotPropsAdapter = (
  hostProps: Record<string, unknown>,
  onContractError?: (error: HostContractError) => void,
) => unknown

/**
 * 往一个槽位注册组件。
 *
 * `adapter` 是适配层的另一半：给了它，组件收到的是**归一化后**的 props，
 * 而不是宿主原始形状；没给就原样透传（用于不需要映射的位置）。
 */
function mountSlot(
  ctx: ClientHostContext,
  slotName: string,
  options: SlotMountOptions,
  component: unknown,
  adapter?: SlotPropsAdapter,
): boolean {
  const slots = resolveSlots(ctx)
  if (slots === undefined) return false

  const onContractError = (error: HostContractError): void => {
    recordClientContractError(error, 'degraded')
  }
  const rendered = adapter === undefined
    ? component
    : (hostProps: Record<string, unknown>) => (component as (props: unknown) => unknown)(adapter(hostProps, onContractError))

  try {
    slots.inject(slotName, () => slots.register({ ...options, name: slotName }, rendered))
  } catch (error) {
    const err = new HostContractError({
      surface: 'client',
      capability: 'slots',
      feature: `inject(${slotName})`,
      expected: 'successful slot registration',
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
    })
    recordClientContractError(err, 'fatal')
    throw err
  }
  return true
}

/**
 * 挂载工作台的宿主入口：
 *   1. `betterSidebar.registerTab`（可选注入 + `scope.effect` 降级）
 *   2. `sidebar.panellist` 图标
 *   3. `main` 主面板
 */
export function mountWorkbenchEntries(
  ctx: ClientHostContext,
  handlers: WorkbenchEntryHandlers,
): { openSidebar: () => boolean } {
  // better-sidebar 是可选依赖：未安装时 inject 永远不 resolve，这里也就不会注册任何东西。
  let sidebar: BetterSidebarLike | null = null

  const openSidebar = (): boolean => {
    if (sidebar === null) return false
    try {
      sidebar.openTab({ type: TAB_ID })
      return true
    } catch (error) {
      recordClientContractError(new HostContractError({
        surface: 'client',
        capability: 'betterSidebar',
        feature: 'openTab',
        expected: 'openTab({ type: string }) without error',
        actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
      }), 'degraded')
      return false
    }
  }

  ctx.inject?.(['betterSidebar'], scope => {
    const service = scope?.betterSidebar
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
      recordClientContractError(err, 'degraded')
      console.warn(err.message)
      return
    }

    const register = (): (() => void) => {
      try {
        const dispose = service.registerTab({
          id: TAB_ID,
          title: handlers.title,
          description: handlers.description,
          icon: handlers.renderTabIcon,
          order: 40,
          single: true,
          component: handlers.renderTab,
        })
        sidebar = service
        return () => {
          sidebar = null
          dispose()
        }
      } catch (error) {
        recordClientContractError(new HostContractError({
          surface: 'client',
          capability: 'betterSidebar',
          feature: 'registerTab()',
          expected: 'disposer function',
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
        }), 'degraded')
        return () => {}
      }
    }

    if (typeof scope.effect === 'function') {
      scope.effect(register, 'comfyui-workbench: better-sidebar tab')
    } else {
      register()
    }
  })

  const slots = resolveSlots(ctx)
  if (slots === undefined) {
    console.warn('[comfyui-workbench] 拿不到 slots 服务，工作流管理界面未注册。')
    return { openSidebar }
  }

  mountSlot(ctx, 'sidebar.panellist', {
    id: PANEL_ID,
    order: 40,
    label: handlers.title,
  }, handlers.renderPanelIcon)

  mountSlot(ctx, 'main', {
    key: PANEL_ID,
  }, handlers.renderMain)

  console.info('[comfyui-workbench] 工作流管理界面已注册（侧边栏入口 + 主面板）')
  return { openSidebar }
}

/**
 * 注册一次工具调用的原生卡片（`tool.call.toolview`）。
 *
 * 槽位是 **keyed by wire name**：`key` 必须与工具名逐字一致，写错就永远不渲染。
 * 注意不要碰它的子槽位 `tool.call.images` —— 那是 `single`，且已被内置
 * `read_image` 的 toolview 占用，第二个占位者会在加载时直接抛错。
 *
 * @param ctx - 客户端上下文。
 * @param toolName - 工具线名（`comfyui_run` 等）。
 * @param component - 卡片组件。
 */
export function mountToolView(
  ctx: ClientHostContext,
  toolName: string,
  component: (props: ToolViewProps) => unknown,
  adapter: SlotPropsAdapter = toolViewPropsFrom,
): boolean {
  return mountSlot(ctx, 'tool.call.toolview', { key: toolName }, component, adapter)
}

/**
 * 注册输入框工具行左侧的紧凑控件（`conversation.input.left`）。
 *
 * 计划里写的 `conversation.composer.tools` 在当前 Slot 契约里**不存在**；
 * 实测对应位置是这一条（list，`id`/`order`/`label`）。
 *
 * @param ctx - 客户端上下文。
 * @param id - 本条目的稳定 id。
 * @param component - 控件组件。
 * @param order - 排序，越小越靠左。
 */
export function mountComposerStatus(
  ctx: ClientHostContext,
  id: string,
  component: (props: ComposerStatusProps) => unknown,
  order = 40,
  adapter: SlotPropsAdapter = composerStatusPropsFrom,
): boolean {
  return mountSlot(ctx, 'conversation.input.left', { id, order }, component, adapter)
}

/**
 * 注册输入框上方的整宽停靠区（`conversation.input.dock`）。
 *
 * 计划里写的 `input.dock` 实际全名是 `conversation.input.dock`；
 * 另有 `conversation.composer.dock` 位于输入框**下方**，这里不用。
 *
 * @param ctx - 客户端上下文。
 * @param id - 本条目的稳定 id。
 * @param component - 组件。
 * @param order - 排序。
 */
export function mountInputDock(
  ctx: ClientHostContext,
  id: string,
  component: (props: InputDockProps) => unknown,
  order = 40,
  adapter: SlotPropsAdapter = inputDockPropsFrom,
): boolean {
  return mountSlot(ctx, 'conversation.input.dock', { id, order }, component, adapter)
}
