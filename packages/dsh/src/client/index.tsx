/**
 * 客户端入口：把**工作流管理**面板接到宿主的三个位置上。
 *
 *   1. sidebar.panellist 图标 → 主面板（DSH 原生左侧栏）
 *   2. main key = 'comfyui-workbench'（与上面 id 对齐，点了就切过去）
 *   3. betterSidebar.registerTab（装了 dsh-better-sidebar 才有，未装则安静缺席）
 *
 * 面板只做工作流管理（列表 / 是否可用 / 用途备注）—— 生图能力是给模型的，
 * 用户想自己出图直接开 ComfyUI 即可，这里不再复制一套前端。
 *
 * 打包后整体被 `window.__ModuleLoader__.load` 包住（见 scripts/build.mjs 的 banner），
 * React 由宿主通过 factory 的 require 注入。
 */
import { OnboardingStrip } from '../components/panel-workflow/client/OnboardingStrip.js'
import { WorkflowAdmin, WorkflowRow } from '../components/panel-workflow/client/WorkflowAdmin.js'
import { groupWorkflows, groupsToExpandForAudit, isFiltering, matchesFilter, modelGroupOf, resolveExpanded, TAIL_LABEL } from '../components/panel-workflow/client/grouping.js'
import { TagsPanel } from '../components/panel-tags/client/TagsPanel.js'
import TAGS_CSS from '../components/panel-tags/client/styles.css'
import { CloudPanel } from '../components/panel-cloud/client/CloudPanel.js'
import { CloudProfileModal } from '../components/panel-cloud/client/CloudProfileModal.js'
import CLOUD_CSS from '../components/panel-cloud/client/styles.css'
import { MaterialsPanel } from '../components/panel-materials/client/MaterialsPanel.js'
import { MaterialCard } from '../components/panel-materials/client/MaterialCard.js'
import { MaterialDetail } from '../components/panel-materials/client/MaterialDetail.js'
import { PersonalEditor } from '../components/panel-materials/client/PersonalEditor.js'
import { cropAspectOf, cropViewportStyle } from '../components/panel-materials/client/crop-canvas.js'
import MATERIALS_CSS from '../components/panel-materials/client/styles.css'
import { Card } from '../components/panel-gallery/client/Card.js'
import { ConfirmBulkRemove, ConfirmRemove } from '../components/panel-gallery/client/Confirm.js'
import { Gallery } from '../components/panel-gallery/client/Gallery.js'
import { isEditableEventTarget, Lightbox } from '../components/panel-gallery/client/Lightbox.js'
import { MaskEditor } from '../components/panel-gallery/client/MaskEditor.js'
import {
  buildAnnotateComposerText,
  buildSketchComposerText,
  hasCanvasContent,
  nextAnnotationIndex,
  normalizeBBox,
  SKETCH_COLORS,
  SKETCH_DIMENSIONS,
} from '../components/panel-gallery/client/mask-canvas.js'
import { TrashModal } from '../components/panel-gallery/client/TrashModal.js'
import CSS from '../components/panel-gallery/client/styles.css'
import { Workbench } from './components/Workbench.js'
import { ComposerStatusDot, dotKind, statusLabel } from './components/ComposerStatusDot.js'
import { ToolRunCard, artifactPathsOf, expectedCountFromArgs, isVideoPath, parseToolResult, trackedPromptIdsOf } from './components/ToolRunCard.js'
import { Terminal } from '../components/panel-terminal/client/Terminal.js'
import { terminalActions } from '../components/panel-terminal/client/buttons.js'
import { copyPrompt } from './actions.js'
import { addImageToConversation, addToConversation, findComposerEditor, isVisibleElement, pasteFile, pickComposerEditor } from './conversation.js'
import { HostContractError, isHostContractError } from '@cwb/core/foundation/contract-error'
import { hostLocale, navigateToConversation, navigateToWorkbench } from './host/runtime.js'
import { composerStatusPropsFrom, inputDockPropsFrom, toolViewPropsFrom } from './host/props.js'
import { clearClientHostContractIssues, getClientHostContractIssues, mountComposerStatus, mountInputDock, mountToolView, mountWorkbenchEntries, SIDEBAR_RIGHT_KIND, SIDEBAR_RIGHT_TAB_ID, TAB_ID } from './host/slots.js'
import type { ClientHostContext } from './host/types.js'
import { shouldAutoFill, shouldLoadMore } from './scroll.js'
import { metaLine, planPage } from './format.js'
import { Icon } from './icons.js'
import { DICT } from './i18n-data.js'
import { makeTranslate } from './i18n.js'
import WORKBENCH_CSS from './styles.css'

export const name = 'dsh-comfyui-workbench'

/**
 * 需要挂出图卡片的三个工具（与 `tool.generate` 组件注册的工具一致）。
 *
 * 三张共用一个视图组件，按 wire name 各注册一次 —— `tool.call.toolview` 是 keyed 槽位，
 * key 必须与工具名逐字一致，写错就永远不渲染。
 */
const TOOL_VIEW_TOOLS = ['comfyui_run', 'comfyui_run_batch', 'comfyui_rerun'] as const

/** 只需要槽位注册；betterSidebar 走可选注入，所以不写进必需依赖。 */
export const inject = ['slots']

/**
 * 客户端插件主体。
 *
 * @param ctx - Web Client 根上下文。
 */
export function apply(ctx: ClientHostContext): void {
  const t = makeTranslate(hostLocale(ctx))
  const goToConversation = (): void => navigateToConversation(ctx)

  let openSidebarFn = (): boolean => false
  const openSidebar = (): boolean => openSidebarFn()
  // 装了 better-sidebar 时在右侧栏打开（不打断当前对话），否则切到工作台主面板。
  const openWorkbench = (): void => {
    if (openSidebar() === false) navigateToWorkbench(ctx)
  }

  const Tab = (tabProps?: { visible?: boolean }): React.ReactElement => (
    <Workbench
      t={t}
      visible={tabProps === undefined || tabProps.visible !== false}
      embedded
      goToConversation={goToConversation}
      openSidebar={openSidebar}
    />
  )

  // 出图卡片：三个工具共用一个视图，按 wire name 各挂一次。
  // `tool.call.images` 是 single 且已被内置 read_image 占用，所以这里只能挂 toolview。
  for (const toolName of TOOL_VIEW_TOOLS) mountToolView(ctx, toolName, ToolRunCard)
  // 输入框工具行左侧的迷你状态点（`conversation.input.left`；Plan 里写的
  // `conversation.composer.tools` 在当前 Slot 契约里不存在）。
  mountComposerStatus(ctx, 'comfyui-workbench:status', dotProps => (
    <ComposerStatusDot {...dotProps} onOpenWorkbench={openWorkbench} />
  ))

  const mounted = mountWorkbenchEntries(ctx, {
    title: () => t('title'),
    description: () => t('sidebarDescription'),
    renderTabIcon: (size?: number) => <Icon name="album" size={size ?? 16} />,
    renderPanelIcon: (props?: { size?: number }) => (
      <span style={{ display: 'grid', placeItems: 'center' }}>
        <Icon name="album" size={props?.size ?? 18} />
      </span>
    ),
    renderTab: Tab,
    renderMain: () => (
      <Workbench t={t} visible goToConversation={goToConversation} openSidebar={openSidebar} />
    ),
  })
  openSidebarFn = mounted.openSidebar
}

/** 自检导出：`tests/render.mjs` 靠它把组件挂起来渲染。 */
export const __test = {
  Gallery,
  Card,
  Lightbox,
  MaskEditor,
  buildAnnotateComposerText,
  buildSketchComposerText,
  hasCanvasContent,
  nextAnnotationIndex,
  normalizeBBox,
  SKETCH_COLORS,
  SKETCH_DIMENSIONS,
  isEditableEventTarget,
  TrashModal,
  ConfirmRemove,
  ConfirmBulkRemove,
  Workbench,
  OnboardingStrip,
  WorkflowAdmin,
  WorkflowRow,
  TagsPanel,
  TAGS_CSS,
  CloudPanel,
  CloudProfileModal,
  CLOUD_CSS,
  Terminal,
  terminalActions,
  MaterialsPanel,
  MaterialCard,
  MaterialDetail,
  PersonalEditor,
  cropAspectOf,
  cropViewportStyle,
  MATERIALS_CSS,
  metaLine,
  planPage,
  shouldLoadMore,
  shouldAutoFill,
  copyPrompt,
  addToConversation,
  addImageToConversation,
  pasteFile,
  findComposerEditor,
  pickComposerEditor,
  isVisibleElement,
  DICT,
  CSS,
  WORKBENCH_CSS,
  // 工作流面板的分组/筛选纯函数：React 之外的逻辑，单独用单测钉住
  groupWorkflows,
  groupsToExpandForAudit,
  isFiltering,
  matchesFilter,
  modelGroupOf,
  resolveExpanded,
  TAIL_LABEL,
  // 客户端 DSH 适配层：供 host-adapter.test.mjs 验证降级与槽位挂载
  mountWorkbenchEntries,
  SIDEBAR_RIGHT_TAB_ID,
  SIDEBAR_RIGHT_KIND,
  TAB_ID,
  mountToolView,
  ToolRunCard,
  ComposerStatusDot,
  statusLabel,
  dotKind,
  parseToolResult,
  artifactPathsOf,
  trackedPromptIdsOf,
  expectedCountFromArgs,
  isVideoPath,
  mountComposerStatus,
  mountInputDock,
  toolViewPropsFrom,
  composerStatusPropsFrom,
  inputDockPropsFrom,
  navigateToConversation,
  navigateToWorkbench,
  hostLocale,
  getClientHostContractIssues,
  clearClientHostContractIssues,
  HostContractError,
  isHostContractError,
}
