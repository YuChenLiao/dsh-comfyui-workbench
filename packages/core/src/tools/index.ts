import type { AssetIndex } from '../assets/store/index.js'
import type { ComfyClient } from '../comfy/client.js'
import type { WorkbenchDriver } from '../driver/types.js'
import type { LoggerLike } from '../foundation/logger.js'
import type { NotifyMode, Settings } from '../foundation/config.js'
import { resolveSettings } from '../foundation/config.js'
import { pluginDataDir, workflowsDir as defaultWorkflowsDir } from '../foundation/paths.js'
import type { MaterialRegistry } from '../materials/types.js'
import { characterTool } from './character-tool.js'
import type { CharacterToolDeps } from './character-tool.js'
import { costumeTool } from './costume-tool.js'
import type { CostumeToolDeps } from './costume-tool.js'
import { createTagCache, danbooruLookupTool } from './danbooru/lookup.js'
import { danbooruSyncTool } from './danbooru/sync-tool.js'
import { DEFAULT_SYNC } from './danbooru/index.js'
import { doctorTool } from './doctor-tool.js'
import { composeTool } from './generate/compose.js'
import { nodeSearchTool } from './generate/node-search.js'
import { createTools, registerTools, TOOL_GROUPS } from './generate/registry.js'
import { rerunTool } from './generate/rerun.js'
import { runBatchTool } from './generate/run-batch.js'
import { runTool } from './generate/run.js'
import { runsTool } from './generate/runs.js'
import { workflowTool } from './generate/workflow.js'
import { materialTool } from './material-tool.js'
import { poseTool } from './pose-tool.js'
import type { PoseToolDeps } from './pose-tool.js'
import type { Override, RunsLike, ToolDeps, ToolSpec } from './types.js'
import { workflowEditTool } from './workflow-edit.js'

export * from './types.js'
export { createTools, registerTools, TOOL_GROUPS } from './generate/registry.js'
export type { ToolGroupDef, ToolRegistrationReport } from './generate/registry.js'
export { composeTool, CHARACTER_VIEWS } from './generate/compose.js'
export { buildPrompt } from './generate/compose-prompt.js'
export { planSlots, ROLE_CN } from './generate/compose-slots.js'
export { nodeSearchTool, resetNodeIndexCache } from './generate/node-search.js'
export { rerunTool } from './generate/rerun.js'
export { planOrder, runBatchTool } from './generate/run-batch.js'
export { loadWorkflowForBatch, runTool } from './generate/run.js'
export { attachDriverBackground, pollViaDriver, shouldUseDriverRuns, submitViaDriver } from './generate/driver-bg.js'
export { runsTool } from './generate/runs.js'
export { auditWorkflows } from './generate/workflow-audit.js'
export type { AuditDeps } from './generate/workflow-audit.js'
export { inspectWorkflow } from './generate/workflow-inspect.js'
export { listWorkflows, toModelItem } from './generate/workflow-list.js'
export { listModels, modelKindsHint, wantsModels } from './generate/workflow-models.js'
export { workflowTool } from './generate/workflow.js'
export { workflowEditTool } from './workflow-edit.js'
export { materialTool } from './material-tool.js'
export type { MaterialToolDeps } from './material-tool.js'
export { poseTool } from './pose-tool.js'
export type { PoseToolDeps } from './pose-tool.js'
export { costumeTool } from './costume-tool.js'
export type { CostumeToolDeps } from './costume-tool.js'
export { characterTool } from './character-tool.js'
export type { CharacterToolDeps } from './character-tool.js'
export * from './danbooru/index.js'
export { doctorTool } from './doctor-tool.js'

export interface CreateToolDepsOptions {
  workflowsDir?: string
  outputDir?: string
  timeoutMs?: number
  pollIntervalMs?: number
  runWait?: () => 'async' | 'sync'
  notifyMode?: () => NotifyMode
  runWaitMaxMs?: number
  progressStream?: () => boolean
  workflowSkillGate?: ToolDeps['workflowSkillGate']
  skillGate?: ToolDeps['skillGate']
  presentDeliverables?: ToolDeps['presentDeliverables']
  resolveOutputDirFor?: ToolDeps['resolveOutputDirFor']
  resolveSessionDirFor?: ToolDeps['resolveSessionDirFor']
  assertWritable?: ToolDeps['assertWritable']
  overrides?: Map<string, Override[]>
  index?: AssetIndex
  logger?: LoggerLike
  client?: ComfyClient
  runs?: RunsLike
  materialRegistry?: MaterialRegistry
  getMaterialRegistry?: () => MaterialRegistry | undefined
  uploadsDir?: () => string
}

/**
 * 基于 `WorkbenchDriver` 装配 `ToolDeps` 的统一工厂：
 * 收口驱动委托、运行注册表适配器与默认目录，供 `createCoreTools` 与各宿主壳复用。
 */
export function createToolDepsFromDriver(driver: WorkbenchDriver, options: CreateToolDepsOptions = {}): ToolDeps {
  const runsAdapter: RunsLike = options.runs ?? {
    submit: (promptId, workflowId, batchId, callId) => driver.runs.recordSubmit(promptId, workflowId, batchId, callId),
    update: (promptId, patch) => driver.runs.recordUpdate(promptId, patch),
    upsert: (promptId, workflowId, patch, options) => {
      if (driver.runs.recordUpsert !== undefined) {
        return driver.runs.recordUpsert(promptId, workflowId, patch, options)
      }
      if (driver.runs.get(promptId) !== undefined) {
        driver.runs.recordUpdate(promptId, patch)
        return true
      }
      driver.runs.recordSubmit(promptId, workflowId)
      driver.runs.recordUpdate(promptId, patch)
      return true
    },
    get: promptId => driver.runs.get(promptId),
    list: filter => driver.runs.list(filter as Parameters<WorkbenchDriver['runs']['list']>[0]),
    activeCount: () => driver.runs.activeCount(),
    flush: () => {},
  }
  const getMaterialRegistry = options.getMaterialRegistry
    ?? (options.materialRegistry === undefined ? undefined : () => options.materialRegistry)
  return {
    driver,
    ...(options.client === undefined ? {} : { client: options.client }),
    workflowsDir: options.workflowsDir ?? defaultWorkflowsDir(),
    outputDir: options.outputDir ?? driver.runs.resolveOutputDir(undefined),
    ...(options.resolveOutputDirFor === undefined ? {} : { resolveOutputDirFor: options.resolveOutputDirFor }),
    ...(options.resolveSessionDirFor === undefined ? {} : { resolveSessionDirFor: options.resolveSessionDirFor }),
    timeoutMs: options.timeoutMs ?? 600_000,
    pollIntervalMs: options.pollIntervalMs ?? 2_000,
    ...(options.runWait === undefined ? {} : { runWait: options.runWait }),
    ...(options.notifyMode === undefined ? {} : { notifyMode: options.notifyMode }),
    ...(options.runWaitMaxMs === undefined ? {} : { runWaitMaxMs: options.runWaitMaxMs }),
    ...(options.progressStream === undefined ? {} : { progressStream: options.progressStream }),
    ...(options.workflowSkillGate === undefined ? {} : { workflowSkillGate: options.workflowSkillGate }),
    ...(options.skillGate === undefined ? {} : { skillGate: options.skillGate }),
    ...(options.presentDeliverables === undefined ? {} : { presentDeliverables: options.presentDeliverables }),
    runs: runsAdapter,
    overrides: options.overrides ?? new Map(),
    ...(options.index === undefined ? {} : { index: options.index }),
    assertWritable: options.assertWritable
      ?? ((dir, sessionDir) => driver.runs.assertWritable(dir, typeof sessionDir === 'string' ? sessionDir : undefined)),
    ...(options.logger === undefined ? {} : { logger: options.logger }),
    ...(getMaterialRegistry === undefined ? {} : { getMaterialRegistry }),
    uploadsDir: options.uploadsDir ?? (() => driver.materials.uploadsDir()),
  }
}

export interface CreateCoreToolsOptions extends CreateToolDepsOptions {
  dataDir?: string
  canReadFile?: (filePath: string) => boolean
  customPackDirs?: () => string[]
  getSettings?: () => Settings
  poses?: PoseToolDeps
  costumes?: CostumeToolDeps
  characters?: CharacterToolDeps
}

/**
 * 宿主无关的标准工具集合工厂（供 MCP、OpenCode、Pi、DSH 壳复用）。
 *
 * 所有工具共享同一份 `WorkbenchDriver`，仅返回宿主无关的标准工具规格（不含特定宿主的 render 封装）。
 */
export function createCoreTools(driver: WorkbenchDriver, options: CreateCoreToolsOptions = {}): ToolSpec[] {
  const dataDir = options.dataDir ?? pluginDataDir()
  const danbooruCache = createTagCache(dataDir)
  const deps = createToolDepsFromDriver(driver, options)
  const getSettings = options.getSettings ?? (() => ({ ...resolveSettings({}, process.env), mode: driver.mode }))

  const tools: ToolSpec[] = [
    doctorTool({ driver, getSettings }),
    workflowTool(deps),
    composeTool(deps),
    runsTool(deps),
    nodeSearchTool(deps),
    runTool(deps),
    workflowEditTool(deps),
    materialTool({
      driver,
      ...(options.materialRegistry === undefined ? {} : { registry: options.materialRegistry }),
      uploadsDir: () => driver.materials.uploadsDir(),
      ...(options.canReadFile === undefined ? {} : { canReadFile: options.canReadFile }),
      ...(options.customPackDirs === undefined ? {} : { customPackDirs: options.customPackDirs }),
    }),
    danbooruLookupTool({ dataDir, cache: danbooruCache, ...(options.logger === undefined ? {} : { logger: options.logger }) }),
    danbooruSyncTool({ dataDir, cache: danbooruCache, ...(options.logger === undefined ? {} : { logger: options.logger }) }, DEFAULT_SYNC),
    runBatchTool(deps),
    rerunTool(deps),
  ]

  if (options.poses !== undefined) tools.push(poseTool(options.poses))
  if (options.costumes !== undefined) tools.push(costumeTool(options.costumes))
  if (options.characters !== undefined) tools.push(characterTool(options.characters))

  return tools
}
