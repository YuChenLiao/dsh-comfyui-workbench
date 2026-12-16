/**
 * comfy 域：与 ComfyUI 服务通信。
 *
 * 只依赖 host 与 workflow 的类型定义。不含"什么时候跑、产物叫什么"这类业务，
 * 那些在 run/ 里；这样换 HTTP 实现或加 /ws 都不影响上层。
 */
export { ComfyClient } from './client.js'
export type { ComfyClientOptions } from './client.js'
export { fetchViewWithSafeRedirects, isPrivateOrLoopbackHost, stripAuthHeaders } from './http-cloud.js'
export { describeNodeErrors } from './errors.js'
export {
  asRunError,
  authFailed,
  comfyUnreachable,
  executionFailed,
  executionInterrupted,
  isInterruptedHistory,
  nodeMissing,
  noOutput,
  outputTimeout,
  outputUnreadable,
  RunError,
  submitRejected,
  timedOut,
} from './errors.js'
export type { RunErrorCode } from './errors.js'
export { ComfySupervisor, detectInstallation, isComfySystemStats, queueBusy, rewritePortArgs, shouldReclaim } from './supervisor.js'
export { bootstrapWorkflows, enumOf, gpuSummary, img2imgWorkflow, inpaintWorkflow, runDoctor, txt2imgWorkflow, unetTxt2imgWorkflow } from './doctor.js'
export type { BootstrapKind, BootstrapResult, DoctorActionKind, DoctorDeps, DoctorItem, DoctorLevel, DoctorReport } from './doctor.js'
export { discoverComfyInstances } from './discover.js'
export type { DiscoverResult, ProbedEndpoint } from './discover.js'
export { isQueueBusy, parseQueue } from './queue.js'
export type { QueueSnapshot } from './queue.js'
export { ensureComfyImage, materializeImages } from './upload.js'
export { availableModels, missingModels, suggestModels } from './models.js'
// 模板体检：工具（`comfyui_workflow { audit: true }`）与面板（`/workflows/audit`）共用。
// 放进 barrel，避免下一个人靠 deep import 去找它。
export { catalogModels, readTriggers } from './catalog.js'
export type { ModelCatalog, ModelKind } from './catalog.js'
export { auditWorkflows } from './audit.js'
export type { AuditDeps } from './audit.js'
export { adviceFor, classifyFailure, modelNameIn } from './failure-kind.js'
export type { FailureKind } from './failure-kind.js'
export { LogTail, readTail } from './log-tail.js'
export { NodeIndex } from './node-index.js'
export type { NodeQuery, NodeSearchResult } from './node-index.js'
export { stripAnsi, TerminalBuffer } from './output-buffer.js'
export { bytesOfMessage, parsePreviewFrame } from './preview-frame.js'
export { watchProgress } from './progress.js'
export type { ProgressTick } from './progress.js'
export { diffusionModelsOf } from './doctor.js'
export type { UploadedImage } from './upload.js'
export type { RecheckExternalResult, ServiceState, ServiceStatus, SupervisorOptions } from './supervisor.js'
export type { FileRef, HistoryEntry, ObjectInfo, ObjectInfoNode } from './types.js'
