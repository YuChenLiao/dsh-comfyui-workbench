/**
 * run 域：把「一份模板 + 一组变量」变成「一次执行 + 一批产物」。
 *
 * 依赖 comfy（传输）、workflow（模板与变量）、scan（读 PNG 尺寸）、host（路径）。
 */
export {
  checkRun,
  clearInterrupted,
  collectArtifacts,
  fileRefsOf,
  isInterrupted,
  markInterrupted,
  pickArtifacts,
  forgetRun,
  recallRun,
  rememberRun,
  resumeRun,
  runWorkflow,
  submitWorkflow,
  waitForRun,
} from './runner.js'
export { reuseDoneOutcome, saveExternalArtifacts } from './artifacts.js'
export { formatNoticeEnvelope, hasWatcher, NOTICE_HEADER, registerBackgroundWatcher, stopAllWatchers, stopWatcher, sweepRun, watchRun } from './notify.js'
export type { CollectedCallback } from './notify.js'
export { recordArtifacts } from './record.js'
export type { RecordableOutcome, RecordOptions } from './record.js'
export { BatchCollector } from './batch-notify.js'
export type { SettledRun } from './batch-notify.js'
export type {
  Artifact,
  PendingContext,
  PendingRun,
  RunOptions,
  RunOutcome,
} from './runner.js'
export { canTransitionRunState, RunRegistry } from './registry.js'
export type { RunRecord, RunRecordPatch, RunState } from './registry.js'
export type { RunRegistryEvent, RunRegistryListener } from './events.js'
export { applyOverrides, overrideNotes } from './overrides.js'
export type { OverrideOutcome } from './overrides.js'
export { attachPromptId, attachSubmitNotes, BG_WATCH_MAX_MS, codeOf, codeOrDefault, finalStateOf, giveUpMessage, isFatalRunError, isRetryable, promptIdOf, settleRunError, submitNotesOf, SWEEP_MIN_BUDGET_MS, sweepBudgetOf, TRANSIENT_FINAL_STATE, TRANSIENT_LIMIT } from './policy.js'
export type { SettleErrorRegistry, SettleErrorResult } from './policy.js'
