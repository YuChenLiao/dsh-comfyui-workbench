/**
 * 包根入口（name 必须是不带子路径的包名）。
 *
 * 为什么需要它：宿主只给**包根说明符**装配浏览器端
 * （`dsh-client-modules` 的 `exactPackageSpecifier` 明确排除包子路径）。
 * 十个组件是 `dsh-comfyui-workbench/<name>` 这样的子路径 entry，能注册服务端，
 * 但挂不上 client —— 少了这条包根 entry，侧栏图标与 better-sidebar 页签根本不会被加载。
 *
 * 所以这条 entry 只做两件事：让包根的 `exports["./client"]` 被装配、
 * 把共享运行时初始化好（十条组件 entry 直接复用）。
 */
import { apply as applyCloud } from './entries/cloud.js'
import { apply as applyDanbooru } from './entries/danbooru.js'
import { apply as applyEdit } from './entries/edit.js'
import { apply as applyGallery } from './entries/gallery.js'
import { apply as applyGenerate } from './entries/generate.js'
import { apply as applyTerminal } from './entries/terminal.js'
import { apply as applyTags } from './entries/tags.js'
import { apply as applyPoses } from './entries/poses.js'
import { apply as applyCostumes } from './entries/costumes.js'
import { apply as applyCharacters } from './entries/characters.js'
import { apply as applyMaterials } from './entries/materials.js'
import { apply as applyWorkflow } from './entries/workflow.js'
import type { HostContext } from './host/types.js'
import { mountHostRoutes, onHostDispose } from './host/adapter.js'
import { mountWorkbenchSkill } from './host/skill.js'
import { wrapToolForDsh } from './host/tool-wrap.js'
import type { DshToolSpec } from './host/tool-wrap.js'
import { readToggles, writeToggles } from '@cwb/core/foundation'
import { rerunTool as coreRerunTool, runBatchTool as coreRunBatchTool, runTool as coreRunTool } from '@cwb/core/tools'
import type { ToolDeps, ToolSpec } from '@cwb/core/tools'
import { acquire, componentStateOf, ensureHttp, mountRoutes, release } from './runtime.js'
import type { Runtime } from './runtime.js'
import { route } from './http/route-def.js'
import { createConfigHandler } from './components/panel-workflow/server/config-api.js'
export { handleWorkflowImport, handleWorkflowList } from './components/panel-workflow/server/workflows-api.js'
export { enrichSurfaceWithObjectInfo, matchesBind } from '@cwb/core/workflow'
export { readPngTextChunksFromBuffer } from '@cwb/core/media'
export { createRunHandler } from './components/panel-workflow/server/run-api.js'
export { createWorkflowRoutes } from './components/panel-workflow/server/routes.js'

export const name = 'dsh-comfyui-workbench'

/**
 * 注入清单。
 *
 * - `webServer`：HTTP 前缀由这里兜底注册。若 core 拿不到，前缀会落到第一个拿到它的
 *   组件 entry 身上 —— 那样单独关掉那个组件，其余面板就跟着失效。
 * - `workspaceRegistry`：产物目录要落在用户当前的工作区。注入的作用是**时序**：
 *   服务未就绪时 fiber 处于 INACTIVE、`apply` 不执行，探测会等它 ACTIVE 之后再跑
 *   （`ctx.reflect.get` 本身不要求注入）。另一个坑是服务名 —— 它叫 `workspaceRegistry`，
 *   `workspace` 只是它在 storages 里的域名（`workspace.json` 的 `unit.name`），
 *   两者混淆过一次，导致探测静默失效。
 */
export const inject = ['webServer', 'workspaceRegistry']

/**
 * 挂上 `/config`。
 *
 * 必须由 core 提供：界面靠它决定"哪些页签该出现"。它曾只在工作流组件里注册，
 * 于是关掉工作流后 `/config` 404，前端 catch 退化成全开 —— 被关掉的页签照样显示。
 *
 * `apply` 与 `applyAll` 都要调它，否则测试路径（走 applyAll）拿不到 components 字段。
 */
function mountConfig(ctx: HostContext, rt: ReturnType<typeof acquire>): void {
  const table = {
    exact: {
      '/config': route(['GET', 'POST'], createConfigHandler({
        settings: rt.settings,
        getSettings: () => rt.settings,
        getBaseUrl: () => rt.driver.nodes.baseUrl(),
        outputDir: rt.outputDir,
        workflowsDir: rt.flowDir,
        outputSource: rt.outputSource,
        workspaceProbe: rt.outputProbe as unknown as Record<string, unknown>,
        // 缺了这两项，界面拿不到"哪些组件被关掉"，会退化成全开。
        getDiagnostics: () => ({
          components: componentStateOf(rt),
          tools: rt.tools,
          ...(rt.hostContractErrors.length === 0 ? {} : { hostContractErrors: rt.hostContractErrors }),
        }),
        getDriverMeta: () => ({
          mode: rt.driver.mode,
          capabilities: rt.driver.capabilities,
          activeCloud: rt.activeCloudProfile !== null
            ? { id: rt.activeCloudProfile.id, name: rt.activeCloudProfile.name, provider: rt.activeCloudProfile.provider }
            : (rt.driver.mode === 'cloud'
              ? { id: 'config', name: rt.settings.cloud.provider, provider: rt.settings.cloud.provider }
              : null),
        }),
        // 面板开关：写在插件数据目录的 settings.json，改完下一次提交就生效，
        // 不用碰 profile 里的 cordis.patch.yml（那要重启）。
        toggles: { read: readToggles, write: writeToggles },
      })),
    },
  }
  mountHostRoutes(ctx, 'core: config', () => mountRoutes(ctx, 'core.config', table))
}

export function apply(ctx: HostContext, config: unknown): void {
  const rt = acquire(ctx, config)
  // 必须配对：只 acquire 不 release 会让 refs 永不到 0，旧 Runtime 带着失效的 ctx 存活，
  // 重载时注册 effect 会抛 INACTIVE_EFFECT（相册整块消失，要等第二次重载才自愈）。
  onHostDispose(ctx, 'core: runtime', () => release(ctx))

  // 前缀也由 core 兜一次：核心 entry 不会被单独关掉，重载后它能把 API 重新挂上。
  ensureHttp(ctx, rt)
  mountConfig(ctx, rt)
  mountWorkbenchSkill(ctx, err => rt.recordHostContractError(err, 'degraded'))
}

/**
 * 一次装载全部十个组件（测试与"只想挂一条 entry"的场景用）。
 *
 * 生产环境不用它：`cordis.patch.yml` 里是十一条 entry（一条包根 + 十条组件），
 * 每条各自注册，宿主才能单独开关。
 */
export function applyAll(ctx: HostContext, config: unknown): Runtime {
  // 与 apply 一致：先建 runtime 并挂 /config，再逐个装组件。
  // **返回 runtime** 是为了让测试能验装配结果（例如"运行记录确实落在 outputDir 下"）——
  // 不返回的话，`new RunRegistry(outputDir)` 漏传目录这种事没有任何测试守得住。
  const rt = acquire(ctx, config)
  mountConfig(ctx, rt)
  mountWorkbenchSkill(ctx, err => rt.recordHostContractError(err, 'degraded'))
  applyGallery(ctx, config)
  applyWorkflow(ctx, config)
  applyTags(ctx, config)
  applyPoses(ctx, config)
  applyCostumes(ctx, config)
  applyCharacters(ctx, config)
  applyMaterials(ctx, config)
  applyGenerate(ctx, config)
  applyEdit(ctx, config)
  applyDanbooru(ctx, config)
  applyCloud(ctx, config)
  applyTerminal(ctx, config)
  return rt
}

// 测试与诊断用：这些能力要能被单独验证。
export { stripAnsi, TerminalBuffer } from '@cwb/core/comfy'
export { TagIndex, searchTagsLinear } from '@cwb/core/materials'
export { applyOverrides, overrideNotes } from '@cwb/core/run'
export { fileRefsOf, pickArtifacts } from '@cwb/core/run'
export { parseWait, resolveWait, waitSchema, WAIT_MAX_MS, WAIT_MIN_MS } from '@cwb/core/tools'
export { isFillerTail, searchWithPrefixFallback } from '@cwb/core/search'
export { resolveSettings } from '@cwb/core/foundation'
export type { Settings } from '@cwb/core/foundation'
export { readPref, writePref } from '@cwb/core/foundation'
export { createHostToolRegistrar, HOST_ROOT_SYMBOL, HOST_TEST_CONTEXT, HostContractError, isHostContractError, isTestContext, markTestContext, mountHostRoutes, onHostDispose, registerHostTool, registerHostTools, resetRootFallbackWarning, resolveHostRoot, resolveHostTools } from './host/adapter.js'
export { createHostContractCollector, describeActual } from '@cwb/core/foundation'
export type { HostContractIssue, HostContractSeverity, HostSurface } from '@cwb/core/foundation'
export { createDeliverablesPresenter, deliverSessionNotice, NOTICE_SOURCE_KIND, noticeMessage } from './host/session.js'
export { wrapToolForDsh } from './host/tool-wrap.js'
export { mountWorkbenchSkill, WORKBENCH_SKILL_DESCRIPTION, WORKBENCH_SKILL_NAME } from './host/skill.js'
export { dedupeItems, looseKey } from '@cwb/core/assets'
export { queryItems } from '@cwb/core/assets'
export { collectImages } from '@cwb/core/assets'
export { scanRoot, clearScanCache } from '@cwb/core/assets'
export { adviceFor, classifyFailure, modelNameIn } from '@cwb/core/comfy'
export { describeNodeErrors, executionFailed, executionInterrupted, isInterruptedHistory } from '@cwb/core/comfy'
export type { FailureKind } from '@cwb/core/comfy'
export { NodeIndex } from '@cwb/core/comfy'
export { watchProgress } from '@cwb/core/comfy'
export { bytesOfMessage, parsePreviewFrame } from '@cwb/core/comfy'
export type { ProgressTick } from '@cwb/core/comfy'
export { nodeSearchTool, resetNodeIndexCache } from '@cwb/core/tools'
export { planOrder } from '@cwb/core/tools'
export function runBatchTool(deps: ToolDeps): DshToolSpec {
  return wrapToolForDsh(coreRunBatchTool(deps), deps)
}
export { composeTool, CHARACTER_VIEWS } from '@cwb/core/tools'
export { workflowEditTool } from '@cwb/core/tools'
export { catalogModels, readTriggers } from '@cwb/core/comfy'
export { planSlots, ROLE_CN } from '@cwb/core/tools'
export { buildPrompt } from '@cwb/core/tools'
export { runsTool } from '@cwb/core/tools'
export function rerunTool(deps: ToolDeps): DshToolSpec {
  return wrapToolForDsh(coreRerunTool(deps), deps)
}
export { loadWorkflowForBatch } from '@cwb/core/tools'
export { listWorkflows } from '@cwb/core/tools'
export { inspectWorkflow } from '@cwb/core/tools'
export { auditWorkflows } from '@cwb/core/tools'
export { workflowTool } from '@cwb/core/tools'
export { ComfyClient } from '@cwb/core/comfy'
export { RunRegistry } from '@cwb/core/run'
export { clearInterrupted, formatNoticeEnvelope, hasWatcher, isInterrupted, markInterrupted, NOTICE_HEADER, stopAllWatchers, stopWatcher, sweepRun, watchRun } from '@cwb/core/run'
export { BatchCollector } from '@cwb/core/run'
export type { SettledRun } from '@cwb/core/run'
export { BG_WATCH_MAX_MS, codeOf, codeOrDefault, finalStateOf, giveUpMessage, isFatalRunError, isRetryable, SWEEP_MIN_BUDGET_MS, sweepBudgetOf, TRANSIENT_FINAL_STATE, TRANSIENT_LIMIT } from '@cwb/core/run'
export { waitForRun } from '@cwb/core/run'
export type { RunRecord, RunState } from '@cwb/core/run'
export { COSTUME_ANIME_ORIGIN, COSTUME_ANIME_PATH, COSTUME_PATH } from './entries/costumes.js'
export { batchLookup, MAX_BATCH_QUERIES } from '@cwb/core/tools'
export { isNsfw, nsfwVerdictOf } from '@cwb/core/gallery'
export { ComfySupervisor, isComfySystemStats, rewritePortArgs } from '@cwb/core/comfy'
export { LogTail, readTail } from '@cwb/core/comfy'
export { createTerminalRoutes } from './components/panel-terminal/server/routes.js'
export { bootstrapWorkflows, diffusionModelsOf, discoverComfyInstances, enumOf, gpuSummary, img2imgWorkflow, inpaintWorkflow, runDoctor, txt2imgWorkflow, unetTxt2imgWorkflow } from '@cwb/core/comfy'
export { availableModels, missingModels, suggestModels } from '@cwb/core/comfy'
export function runTool(deps: ToolDeps): DshToolSpec {
  return wrapToolForDsh(coreRunTool(deps), deps)
}
export { createGalleryRoutes } from './components/panel-gallery/server/routes.js'
export { probeWorkspace, resolveOutputDir, sessionWorkspaceDir, workspaceDirOf } from './host/workspace.js'
export { effectiveNotifyMode, effectiveProgressStream, effectiveRunWait, readToggles, resetToggleCache, togglesPath, writeToggles } from '@cwb/core/foundation'
export type { NotifyMode, TogglePatch, Toggles } from '@cwb/core/foundation'
export { isAuthorized } from '@cwb/core/authz'
export { clearRootsCache, rootsOf } from '@cwb/core/authz'
export { foldPathCase, isExcludedPath, resolveOutputDir as resolveOutputPath } from '@cwb/core/foundation'
export {
  bundledDir,
  createTagCache,
  danbooruLookupTool,
  danbooruSyncTool,
  ownStorePath,
  pickNames,
  pruneSharedAliases,
  readStore,
  runSync,
  currentMirrors,
  fetchJson,
  MIRRORS,
  searchOnline,
  searchOnlineDetailed,
  searchTags,
  storePath,
  syncKind,
  useMirrors,
  useTimeout,
  worthKeeping,
  writeStore,
  DEFAULT_SYNC,
  DANBOORU_COMPONENT,
  importUpstream,
  KIND_OF_CATEGORY,
  parseCsvLine,
  rowToRecord,
  TAG_KINDS,
  UPSTREAM_BASE,
  UPSTREAM_FILES,
  GROUP_INDEX_TITLE,
  groupsPath,
  normalizeTag,
  parseGroupIndex,
  parseGroupPage,
  readGroups,
  syncGroups,
  categoryMapPath,
  categoryOf,
  readCategoryMap,
} from '@cwb/core/tools'
export type { TagKind, UpstreamResult, UpstreamRow } from '@cwb/core/tools'
export { registerTools, TOOL_GROUPS } from '@cwb/core/tools'
export { toModelItem } from '@cwb/core/tools'
export { toPanelItem } from './components/panel-workflow/server/workflows-api.js'
export { createTagsIndex } from '@cwb/core/materials'
export type { TagHit, TagsIndex, TagSearchResult, TagStats } from '@cwb/core/materials'
export { createTagsRoutes } from './components/panel-tags/server/routes.js'
export { createSyncJob } from '@cwb/core/materials'
export { createPosesIndex, bundledCatalogPath } from '@cwb/core/materials'
export type { PoseHit, PoseCatalog, PosesIndex, PoseStats } from '@cwb/core/materials'
export { createImageCache, createPoseImages } from '@cwb/core/materials'
export type { PoseImage, PoseImages, PoseImageStats } from '@cwb/core/materials'
export { createPosesRoutes } from './components/panel-poses/server/routes.js'
export { createCostumesIndex, bundledCostumePath } from '@cwb/core/materials'
export type { CostumeItem, CostumeCatalog, CostumesIndex, CostumeStats } from '@cwb/core/materials'
export { createCostumeRoutes } from './components/panel-costumes/server/routes.js'
export { costumeTool } from '@cwb/core/tools'
export { CHARACTER_ORIGIN, CHARACTER_PATH } from './entries/characters.js'
export { createCharactersIndex, bundledCharacterCatalogPath } from '@cwb/core/materials'
export type { CharacterRecord, CharacterCatalog, CharactersIndex, CharacterStats } from '@cwb/core/materials'
export { createCharacterRoutes } from './components/panel-characters/server/routes.js'
export { characterTool } from '@cwb/core/tools'
export { poseTool } from '@cwb/core/tools'
export { posesPackAdapter } from '@cwb/core/materials'
export { costumesPackAdapter } from '@cwb/core/materials'
export { charactersPackAdapter } from '@cwb/core/materials'
export {
  createMaterialRegistry,
  createPackIndex,
  createLocalMaterialPack,
  scanCustomMaterialPackDirs,
  materialPackV1Schema,
  validateMaterialPackData,
  UNTRUSTED_MATERIAL_NOTICE,
  bundledPackPath,
  scoreMaterialMatch,
  resolveCropRect,
  cropSheetToPng,
  resetCropperCache,
  buildZip as buildMaterialZip,
  readZip as readMaterialZip,
  parseRef,
  formatRef,
  mediaTypeOf,
} from '@cwb/core/materials'
export {
  ATLAS_PACK_ID,
  ATLAS_PATH,
  atlasImageOptions,
  bundledAtlasPackPath,
  createAtlasPack,
} from '@cwb/core/materials'
export {
  PERSONAL_PACK_ID,
  createPersonalMaterialsStore,
} from '@cwb/core/materials'
export { createMaterialsRoutes } from './components/panel-materials/server/routes.js'
export { materialTool } from '@cwb/core/tools'
export type { SyncJob, SyncJobState } from '@cwb/core/materials'
export { createLocalDriver, createWorkbenchDriver } from '@cwb/core/driver'
export type {
  DriverAssets,
  DriverAuditReport,
  DriverAuditRow,
  DriverMaterials,
  DriverMode,
  DriverNodes,
  DriverPersonalEntryInput,
  DriverPersonalEntryPatch,
  DriverPersonalMaterialsOps,
  DriverRootEntry,
  DriverRunSubmitInput,
  DriverRuns,
  DriverWorkflowInspectResult,
  DriverWorkflows,
  LocalAssetsDelegate,
  LocalDriverDelegates,
  LocalDriverDeps,
  LocalTagsDelegate,
  WorkbenchDriver,
} from '@cwb/core/driver'
export { acquire, release, componentStateOf, mergedRoutes } from './runtime.js'
export { isWriteRoute } from './http/route-def.js'
