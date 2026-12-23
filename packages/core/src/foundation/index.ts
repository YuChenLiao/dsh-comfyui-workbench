/// <reference path="./md.d.ts" />
import skillBody from './workbench.skill.md'

export const WORKBENCH_SKILL_BODY: string = skillBody

/** 精简版工作台核心契约（供 MCP `--toolset lite` 降低静态起步税；完整指南见 `cwb://skill/workbench`）。 */
export const WORKBENCH_LITE_SKILL_BODY: string = [
  '# ComfyUI Workbench (Lite)',
  '',
  '- 先用 `comfyui_doctor { action: "check" }` 确认连通性与 `mode`（local/cloud）。',
  '- 用 `comfyui_workflow { compact: true }` 列模板；若 `readyToRun: true` 且 `varsSummary` 已够用，**直接 `comfyui_run`，无需先 `inspect`**。',
  '- 若 `hasSkill: true` 或报 `workflow_skill_unread`，调用 `comfyui_workflow { workflowId, section: "brief" }`（或仅补读经验时传 `section: "skill"`），并将返回的 `skillAck` 传给 `comfyui_run.workflow.skillAck`。',
  '- 改参数一律走 `vars`；复现/微调旧图用 `comfyui_rerun { from, vars?, seed? }`。',
  '- 默认异步提交（`runWait: async`）：返回 `pending`/`detached` 后**禁止重复提交或调用 `wait_agent`/`sleep` 死等**，直接结束回合；新回合用 `comfyui_runs` 或 `comfyui_run { promptId }` 查结果。',
  '- 完整操作手册与进阶参数见 MCP 资源 `cwb://skill/workbench`。',
].join('\n')

export { maskSecret, normalizeApiPrefix, normalizeCloudEndpoint, redactSettingsForView, resolveSettings } from './config.js'
export type { CloudProvider, CloudSettings, NotifyMode, Settings } from './config.js'
export {
  cloudProfilesPath,
  cloudSettingsFromProfile,
  DEFAULT_CLOUD_API_KEY_ENV_RE,
  deleteCloudProfile,
  isAllowedCloudApiKeyEnv,
  normalizeCloudProfile,
  prepareActiveCloudProfile,
  prepareCloudProfileUpsert,
  prepareDeleteCloudProfile,
  readCloudProfiles,
  resolveEffectiveCloudSettings,
  setActiveCloudProfile,
  toPublicCloudProfile,
  upsertCloudProfile,
  writeCloudProfiles,
} from './cloud-store.js'
export type { CloudApiKeyEnvValidator, CloudProfile, CloudProfilesFile, PublicCloudProfile, StoredCloudProvider } from './cloud-store.js'
export { createHostContractCollector, describeActual, HOST_TEST_CONTEXT, HostContractError, isHostContractError, isTestContext, markTestContext } from './contract-error.js'
export type { HostContractCollector, HostContractIssue, HostContractSeverity, HostSurface } from './contract-error.js'
export { resolveDataDir } from './data-dir.js'
export type { LoggerLike } from './logger.js'
export { canonical, ensureDir, foldPathCase, homeDir, isExcludedPath, pluginDataDir, resolveOutputDir, runsDir, workflowsDir } from './paths.js'
export { readPref, writePref } from './prefs.js'
export { getProcessSlot } from './process-state.js'
export { effectiveNotifyMode, effectiveProgressStream, effectiveRunWait, readToggles, resetToggleCache, togglesPath, writeToggles } from './toggles.js'
export type { TogglePatch, Toggles } from './toggles.js'
export { buildZip, readZip } from './zip.js'
export type { ReadZipLimits, ZipEntry } from './zip.js'
