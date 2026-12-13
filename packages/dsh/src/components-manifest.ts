/**
 * 工作台组件与顶层页签清单（前后端共享单一事实来源 SSOT）。
 *
 * 零 Node 依赖，供服务端 `runtime.ts`（`componentStateOf`）与客户端 `Workbench.tsx`
 * （`TABS` / 初始 `enabled`）共同消费，消除多处手抄导致页签与诊断表漂移。
 */

export type WorkbenchTabId = 'assets' | 'workflow' | 'materials' | 'tags' | 'cloud' | 'terminal'
export type WorkbenchTabLabel = 'tabAssets' | 'tabWorkflowAdmin' | 'tabMaterials' | 'tabTags' | 'tabCloud' | 'tabTerminal'

export interface WorkbenchTabDef {
  readonly id: WorkbenchTabId
  readonly component: string
  readonly label: WorkbenchTabLabel
}

/** 顶层页签（6 个）：视觉素材库统一收口在「素材库」页签内，「云端配置」支持多档案热切换。 */
export const WORKBENCH_TABS: readonly WorkbenchTabDef[] = [
  { id: 'assets', component: 'panel.gallery', label: 'tabAssets' },
  { id: 'workflow', component: 'panel.workflow', label: 'tabWorkflowAdmin' },
  { id: 'materials', component: 'panel.materials', label: 'tabMaterials' },
  { id: 'tags', component: 'panel.tags', label: 'tabTags' },
  { id: 'cloud', component: 'panel.cloud', label: 'tabCloud' },
  { id: 'terminal', component: 'panel.terminal', label: 'tabTerminal' },
]

/** 挂在「素材库」顶层页签下的子库组件：全部关闭时一并隐藏顶层页签。 */
export const MATERIAL_SUB_COMPONENTS = [
  'panel.personal',
  'panel.atlas',
  'panel.costumes',
  'panel.poses',
  'panel.characters',
] as const

/** 工具组件。 */
export const TOOL_COMPONENTS = [
  'tool.generate',
  'tool.workflow-edit',
  'tool.danbooru',
] as const

/** 全量面板组件 id（顶层页签 + 素材子库）。 */
export const PANEL_COMPONENTS: readonly string[] = [
  ...WORKBENCH_TABS.map(tab => tab.component),
  ...MATERIAL_SUB_COMPONENTS,
]

/** 全量组件 id（供 `/config` 诊断输出）。 */
export const ALL_COMPONENT_IDS: readonly string[] = [
  ...PANEL_COMPONENTS,
  ...TOOL_COMPONENTS,
]

/** 按 `disabledComponents` 生成全量组件启用状态表。 */
export function buildComponentState(disabled: ReadonlySet<string>): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const id of ALL_COMPONENT_IDS) out[id] = !disabled.has(id)
  return out
}

/** 客户端首帧默认启用的面板表（未拉到 `/config` 前按全开渲染）。 */
export function defaultEnabledPanels(): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const id of PANEL_COMPONENTS) out[id] = true
  return out
}
