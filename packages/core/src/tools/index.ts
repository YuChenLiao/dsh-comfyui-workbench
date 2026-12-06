import type { AssetIndex } from '../assets/store/index.js'
import type { ComfyClient } from '../comfy/client.js'
import type { WorkbenchDriver } from '../driver/types.js'
import type { LoggerLike } from '../foundation/logger.js'
import { pluginDataDir, workflowsDir as defaultWorkflowsDir } from '../foundation/paths.js'
import type { MaterialRegistry } from '../materials/types.js'
import { characterTool } from './character-tool.js'
import type { CharacterToolDeps } from './character-tool.js'
import { costumeTool } from './costume-tool.js'
import type { CostumeToolDeps } from './costume-tool.js'
import { createTagCache, danbooruLookupTool } from './danbooru/lookup.js'
import { danbooruSyncTool } from './danbooru/sync-tool.js'
import { DEFAULT_SYNC } from './danbooru/index.js'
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
import type { MaterialSource, Override, RunsLike, ToolDeps, ToolSpec } from './types.js'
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

export interface CreateCoreToolsOptions {
  workflowsDir?: string
  outputDir?: string
  dataDir?: string
  timeoutMs?: number
  pollIntervalMs?: number
  runWait?: () => 'async' | 'sync'
  runWaitMaxMs?: number
  syncWait?: boolean
  progressStream?: () => boolean
  overrides?: Map<string, Override[]>
  index?: AssetIndex
  logger?: LoggerLike
  client?: ComfyClient
  runs?: RunsLike
  materialRegistry?: MaterialRegistry
  getMaterials?: () => MaterialSource | undefined
  canReadFile?: (filePath: string) => boolean
  customPackDirs?: () => string[]
  poses?: PoseToolDeps
  costumes?: CostumeToolDeps
  characters?: CharacterToolDeps
}

/**
 * 宿主无关的标准工具集合工厂（供 MCP、OpenCode、Pi、DSH 壳复用）。
 *
 * 所有工具共享同一份 `WorkbenchDriver`，仅返回标准的 `{ name, description, parameters, output, execute }`。
 */
export function createCoreTools(driver: WorkbenchDriver, options: CreateCoreToolsOptions = {}): ToolSpec[] {
  const dataDir = options.dataDir ?? pluginDataDir()
  const danbooruCache = createTagCache(dataDir)
  const runsAdapter: RunsLike = options.runs ?? {
    submit: (promptId, workflowId, batchId) => driver.runs.recordSubmit(promptId, workflowId, batchId),
    update: (promptId, patch) => driver.runs.recordUpdate(promptId, patch),
    get: promptId => driver.runs.get(promptId),
    list: filter => driver.runs.list(filter as Parameters<WorkbenchDriver['runs']['list']>[0]),
    activeCount: () => driver.runs.activeCount(),
    flush: () => {},
  }
  const deps: ToolDeps = {
    driver,
    ...(options.client === undefined ? {} : { client: options.client }),
    workflowsDir: options.workflowsDir ?? defaultWorkflowsDir(),
    outputDir: options.outputDir ?? driver.runs.resolveOutputDir(undefined),
    timeoutMs: options.timeoutMs ?? 600_000,
    pollIntervalMs: options.pollIntervalMs ?? 2_000,
    ...(options.runWait === undefined ? {} : { runWait: options.runWait }),
    ...(options.runWaitMaxMs === undefined ? {} : { runWaitMaxMs: options.runWaitMaxMs }),
    ...(options.syncWait === undefined ? {} : { syncWait: options.syncWait }),
    ...(options.progressStream === undefined ? {} : { progressStream: options.progressStream }),
    runs: runsAdapter,
    overrides: options.overrides ?? new Map(),
    ...(options.index === undefined ? {} : { index: options.index }),
    assertWritable: (dir, sessionDir) => driver.runs.assertWritable(dir, typeof sessionDir === 'string' ? sessionDir : undefined),
    ...(options.logger === undefined ? {} : { logger: options.logger }),
    ...(options.getMaterials === undefined ? {} : { getMaterials: options.getMaterials }),
    ...(options.materialRegistry === undefined ? {} : { getMaterialRegistry: () => options.materialRegistry }),
    uploadsDir: () => driver.materials.uploadsDir(),
  }

  const tools: ToolSpec[] = [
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
  ]

  if (options.client !== undefined) {
    tools.push(runBatchTool(deps), rerunTool(deps))
  }
  if (options.poses !== undefined) tools.push(poseTool(options.poses))
  if (options.costumes !== undefined) tools.push(costumeTool(options.costumes))
  if (options.characters !== undefined) tools.push(characterTool(options.characters))

  return tools
}
