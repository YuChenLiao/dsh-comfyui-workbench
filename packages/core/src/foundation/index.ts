/// <reference path="./md.d.ts" />
import skillBody from './workbench.skill.md'

export const WORKBENCH_SKILL_BODY: string = skillBody

export { maskSecret, normalizeApiPrefix, normalizeCloudEndpoint, redactSettingsForView, resolveSettings } from './config.js'
export type { CloudProvider, CloudSettings, NotifyMode, Settings } from './config.js'
export {
  cloudProfilesPath,
  cloudSettingsFromProfile,
  deleteCloudProfile,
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
export type { CloudProfile, CloudProfilesFile, PublicCloudProfile, StoredCloudProvider } from './cloud-store.js'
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
