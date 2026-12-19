/**
 * workflow 域：模板 → IO 面 → 变量应用。
 *
 * 依赖方向只有 host（数据目录与路径工具）。不依赖 scan / assets / http：
 * "怎么读磁盘上的图" 与 "怎么跑一个工作流" 是两件事，混在一起就没法单独测试。
 */
export { detectFormat, formatHint } from './detect.js'
export { convertUiToApi } from './from-ui.js'
export type { DanglingLink, UiConversion } from './from-ui.js'
export type { WorkflowFormat } from './detect.js'
export { inferSurface } from './infer.js'
export type { Inferred } from './infer.js'
export { buildSurface, enrichSurfaceWithObjectInfo, hashWorkflow } from './surface.js'
export {
  extractSkillHighlights,
  extractSkillSummary,
  getSharedSkillReadGate,
  readWorkflowSkill,
  SKILL_GATE_MAX_SESSIONS,
  SKILL_MAX_BYTES,
  SKILL_SOFT_WARN_BYTES,
  skillAckOf,
  skillHashOf,
  skillPathOf,
  SkillReadGate,
  WorkflowSkillHashError,
  WorkflowSkillTooLargeError,
  writeWorkflowSkill,
} from './skill.js'
export type {
  SkillGateBlockReason,
  SkillGateCheckResult,
  WorkflowSkill,
  WorkflowSkillGateMode,
  WriteWorkflowSkillOptions,
  WriteWorkflowSkillResult,
} from './skill.js'
export {
  applyModelMap,
  commitWorkflowBundle,
  exportWorkflowBundle,
  parseWorkflowBundle,
  previewWorkflowBundle,
  WORKFLOW_BUNDLE_FORMAT,
  WORKFLOW_BUNDLE_MAX_BYTES,
  WorkflowBundleFormatError,
  WorkflowBundleTooLargeError,
} from './bundle.js'
export type {
  BundleModelRequirement,
  ParsedWorkflowBundle,
  WorkflowBundleManifest,
  WorkflowBundlePreview,
} from './bundle.js'
export {
  importWorkflowFile,
  importWorkflowValue,
  listEntries,
  listWorkflowIds,
  pathsOf,
  readEntry,
  removeWorkflow,
  isSafeWorkflowId,
  normalizedPresets,
  hasPreset,
  sanitizeId,
  WorkflowExistsError,
  WorkflowFormatError,
  writeMeta,
  writeSchema,
  writeWorkflow,
} from './store.js'
export type { WorkflowEntry } from './store.js'
export { applyVariables, bindTargetsOf, matchesBind, reconcileHistoricalVars, VariableError } from './variables.js'
export type { AppliedVariables, ReconciledVars, VariableErrorCode } from './variables.js'
export type {
  ApiNode,
  ApiWorkflow,
  IOSlot,
  ModelRef,
  OutputSlot,
  VarType,
  WorkflowIOSurface,
  WorkflowMeta,
  WorkflowSchema,
} from './types.js'
