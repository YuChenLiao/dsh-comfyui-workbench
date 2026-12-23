/**
 * 双模式驱动统一契约：`WorkbenchDriver`。
 *
 * 覆盖 5 大领域：`workflows` / `runs` / `assets` / `materials` / `nodes`，
 * 面板与模型工具面向该抽象编程，底层可无损切换 `LocalDriver`（v0.10.0 默认）
 * 与 `RemoteDriver`（对接独立后端 `comfyui-workbench-server`）。
 */
import type { BootstrapKind, BootstrapResult, DoctorReport } from '../comfy/doctor.js'
import type { ServiceStatus } from '../comfy/supervisor.js'
import type { ObjectInfo } from '../comfy/types.js'
import type { HostContractIssue } from '../foundation/contract-error.js'
import type {
  MaterialCollection,
  MaterialCollectionHit,
  MaterialHit,
  MaterialImageResult,
  MaterialPackFile,
  MaterialPackManifest,
  MaterialRole,
  MaterialSearchOptions,
  MaterialSearchResult,
  MaterializeResult,
} from '../materials/types.js'
import type { OverridePatch } from '../run/overrides.js'
import type { RunRecord, RunState } from '../run/registry.js'
import type { PendingRun, RunOutcome } from '../run/runner.js'
import type {
  ApiWorkflow,
  WorkflowIOSurface,
  WorkflowMeta,
  WorkflowSchema,
} from '../workflow/types.js'
import type { WorkflowEntry } from '../workflow/store.js'

export type DriverMode = 'local' | 'remote' | 'cloud'

export interface DriverCapabilities {
  readonly graphEdit: boolean
  readonly localService: boolean
  readonly wsPreview: boolean
  readonly workflowBundle: boolean
  readonly objectInfo: boolean
}

export interface DriverWorkflowInspectResult {
  entry: WorkflowEntry
  surface: WorkflowIOSurface
  missingNodes: string[]
  missingModels: string[]
  suggestModels: string[]
  schemaStale: boolean
}

export interface DriverAuditRow {
  workflowId: string
  title: string
  missingNodes: string[]
  missingModels: string[]
  modelHint?: string
}

export interface DriverAuditReport {
  ok: boolean
  mode?: string
  total: number
  healthy: number
  disabledCount?: number
  disabled?: string[]
  disabledHint?: string
  dead: DriverAuditRow[]
  degraded: DriverAuditRow[]
  skippedFiles?: string[]
  verdict?: string
  hint?: string
  note?: string
}

export interface DriverWorkflows {
  list: (options?: { refresh?: boolean; timeoutMs?: number }) => Promise<{
    entries: WorkflowEntry[]
    broken: string[]
    available: Set<string> | null
  }>
  get: (workflowId: string) => WorkflowEntry | undefined
  inspect: (workflowId: string, options?: { refresh?: boolean }) => Promise<DriverWorkflowInspectResult | undefined>
  importValue: (value: unknown, options?: {
    name?: string
    overwrite?: boolean
    fetchObjectInfo?: boolean
  }) => Promise<{ workflowId: string; overwritten: boolean; convertedFromUi: boolean }>
  updateMeta: (workflowId: string, patch: Partial<WorkflowMeta>, options?: { updatedBy?: 'user' | 'agent' }) => WorkflowMeta
  updateSchema: (workflowId: string, schema: WorkflowSchema, expectHash: string) => { schema: WorkflowSchema; workflowHash: string }
  updateWorkflow: (workflowId: string, workflow: ApiWorkflow, expectHash: string) => { workflowHash: string }
  updateSkill?: (
    workflowId: string,
    skill: string,
    options?: { mode?: 'replace' | 'append'; expectSkillHash?: string },
  ) => { skillHash: string; skillAck: string; bytes: number; overSoftLimit: boolean }
  exportBundle?: (workflowId: string, options?: Record<string, unknown>) => unknown
  importBundle?: (buffer: Buffer, options?: Record<string, unknown>) => Promise<unknown>
  remove: (workflowId: string) => boolean
  audit: (options?: { refresh?: boolean; timeoutMs?: number }) => Promise<DriverAuditReport>
  bootstrap: (options?: { kinds?: readonly BootstrapKind[] }) => Promise<BootstrapResult>
}

export interface DriverRunSubmitInput {
  workflowId: string
  workflow: ApiWorkflow
  slots: WorkflowIOSurface['inputs']
  vars: Record<string, unknown>
  outputDir: string
  workflowHash: string
  patches?: readonly OverridePatch[]
  timeoutMs?: number
  pollIntervalMs?: number
  batchId?: string
  callId?: string
  tags?: string[]
  progressStream?: boolean
  signal?: AbortSignal | undefined
  onProgress?: ((tick: { value: number; max: number; node?: string }) => void) | undefined
  /** 提交拿到 promptId/taskId 后、进入同步等待前立即触发，供上层及时登记路由与清理一次性覆盖。 */
  onSubmitted?: ((promptId: string) => void) | undefined
}

export interface DriverRunPollOptions {
  outputDir?: string
  workflowId?: string
  workflowHash?: string
  timeoutMs?: number
  pollIntervalMs?: number
  tags?: string[]
  progressStream?: boolean
  signal?: AbortSignal | undefined
  onProgress?: ((tick: { value: number; max: number; node?: string }) => void) | undefined
}

export interface DriverRuns {
  list: (filter?: { state?: RunState; batchId?: string; limit?: number }) => RunRecord[]
  get: (promptId: string) => RunRecord | undefined
  activeCount: () => number
  preview: (promptId: string) => { mime: string; bytes: Uint8Array; seq?: number } | undefined
  submit: (input: DriverRunSubmitInput) => Promise<RunOutcome | PendingRun>
  poll?: (promptId: string, options?: DriverRunPollOptions) => Promise<RunOutcome | PendingRun>
  cancel?: (promptId: string) => Promise<boolean>
  recordSubmit: (promptId: string, workflowId: string, batchId?: string, callId?: string) => void
  recordUpdate: (promptId: string, patch: object) => void
  /** 有则更新、无则补建；续查在注册表缺失记录时使用。 */
  recordUpsert?: (
    promptId: string,
    workflowId: string,
    patch: object,
    options?: { submittedAt?: number; durationMs?: number },
  ) => boolean
  interrupt: () => Promise<boolean>
  free: () => Promise<void>
  assertWritable: (dir: string, sessionDir?: string) => void
  resolveOutputDir: (sessionDir?: string) => string
}

export interface DriverRootEntry {
  path: string
  label: string
  kind: string
}

export interface DriverAssets {
  roots: (extraRoots?: readonly string[]) => DriverRootEntry[]
  isAuthorizedPath: (filePath: string, extraRoots?: readonly string[]) => boolean
  listItems: (query: Record<string, unknown>, extraRoots?: readonly string[]) => Record<string, unknown>
  getMeta: (assetPath: string, extraRoots?: readonly string[]) => Record<string, unknown> | undefined
  deleteAsset: (assetPath: string, trash?: boolean, extraRoots?: readonly string[]) => Record<string, unknown>
  deleteMany: (assetPaths: readonly string[], trash?: boolean, extraRoots?: readonly string[]) => Record<string, unknown>
  listTrash: (extraRoots?: readonly string[]) => Record<string, unknown>
  restoreTrash: (id: string, extraRoots?: readonly string[]) => Record<string, unknown>
  emptyTrash: (extraRoots?: readonly string[]) => Record<string, unknown>
  rebuildIndex: (extraRoots?: readonly string[]) => Record<string, unknown>
}

export interface DriverPersonalEntryInput {
  id?: string
  role: MaterialRole
  name: string
  en?: string
  subtitle?: string
  description?: string
  taxonomy?: string[]
  tags?: string[]
  prompt?: string
  negativePrompt?: string
  adult?: boolean
  extra?: Record<string, unknown>
  images?: Array<{ slot: string; label: string; buffer: Buffer }>
  fromAssetPath?: string
  fromAssetSlot?: string
  fromAssetLabel?: string
}

export interface DriverPersonalEntryPatch {
  role?: MaterialRole
  name?: string
  en?: string
  subtitle?: string
  description?: string
  taxonomy?: string[]
  tags?: string[]
  prompt?: string
  negativePrompt?: string
  adult?: boolean
  extra?: Record<string, unknown>
  putImages?: Array<{ slot: string; label: string; buffer: Buffer }>
  removeSlots?: string[]
}

export interface DriverPersonalMaterialsOps {
  canReadAsset: (filePath: string) => boolean
  createEntry: (input: DriverPersonalEntryInput) => MaterialHit
  updateEntry: (id: string, patch: DriverPersonalEntryPatch) => MaterialHit
  deleteEntry: (id: string) => boolean
  upsertCollection: (col: { id?: string; name: string; description?: string; palette?: string; refs: string[]; prompt?: string }) => MaterialCollection
  deleteCollection: (id: string) => boolean
  importBundle: (buffer: Buffer, mode?: 'merge' | 'rename') => { added: number; skipped: number; renamed: number; collectionsAdded: number }
  importDirectory: (dirOrPackFile: string, mode?: 'merge' | 'rename') => { added: number; skipped: number; renamed: number; collectionsAdded: number }
  importPackObject: (incoming: MaterialPackFile, mode?: 'merge' | 'rename') => { added: number; skipped: number; renamed: number; collectionsAdded: number }
  exportZip: () => Buffer
}

export interface DriverMaterials {
  listPacks: () => MaterialPackManifest[]
  search: (options: MaterialSearchOptions) => MaterialSearchResult
  getEntry: (ref: string) => MaterialHit | undefined
  listCollections: (options?: { pack?: string; query?: string; limit?: number; offset?: number }) => { items: MaterialCollectionHit[]; total: number }
  fetchImage: (ref: string, slot: string, size: 'thumb' | 'full') => Promise<MaterialImageResult>
  materialize: (ref: string, slot: string, size: 'thumb' | 'full', uploadsDir?: string) => Promise<MaterializeResult & { entry: MaterialHit }>
  schema: () => Record<string, unknown>
  uploadsDir: () => string
  personal: () => DriverPersonalMaterialsOps | undefined
  searchTags: (query: { query?: string; kind?: string; category?: string; limit?: number; offset?: number }) => Record<string, unknown> | undefined
  tagStats: () => Record<string, unknown> | undefined
}

export interface DriverNodes {
  baseUrl: () => string
  status: () => ServiceStatus
  start: () => Promise<boolean>
  stop: () => boolean
  recheckExternal: () => Promise<unknown>
  objectInfo: (refresh?: boolean, options?: { timeoutMs?: number; skipEnsure?: boolean }) => Promise<ObjectInfo>
  lastInfoWasCached: () => boolean
  systemStats: (options?: { timeoutMs?: number; skipEnsure?: boolean }) => Promise<unknown>
  queue: () => Promise<{ running: unknown[]; pending: unknown[] }>
  doctor: (options?: { refresh?: boolean; hostContractErrors?: readonly HostContractIssue[] }) => Promise<DoctorReport>
  terminalSince: (since: number) => { lines: unknown[]; cursor: number; dropped: number; epoch: string }
  clearTerminal: () => void
  discover?: () => Promise<unknown>
}

/** 统一工作台驱动边界（5 组契约 + 能力矩阵）。 */
export interface WorkbenchDriver {
  readonly mode: DriverMode
  readonly capabilities: DriverCapabilities
  readonly workflows: DriverWorkflows
  readonly runs: DriverRuns
  readonly assets: DriverAssets
  readonly materials: DriverMaterials
  readonly nodes: DriverNodes
}
