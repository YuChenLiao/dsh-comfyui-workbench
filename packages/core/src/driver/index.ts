/**
 * `shared/driver` 出口：统一工作台驱动边界与工厂。
 */
import { createLocalDriver } from './local-driver.js'
import type { LocalDriverDeps } from './local-driver.js'
import type { WorkbenchDriver } from './types.js'

export { createLocalDriver } from './local-driver.js'
export type {
  LocalAssetsDelegate,
  LocalDriverDelegates,
  LocalDriverDeps,
  LocalTagsDelegate,
} from './local-driver.js'
export type {
  DriverAssets,
  DriverAuditReport,
  DriverAuditRow,
  DriverCapabilities,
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
  WorkbenchDriver,
} from './types.js'

/**
 * 按配置选择驱动模式；默认 `local`。
 *
 * `remote` 模式将在下一阶段（`comfyui-workbench-server` M2 联调）提供完整的 `RemoteDriver`；
 * 在未接入 `remote` 实现之前，显式告知用户切回 `local` 或等待 M2 联调实现。
 */
export function createWorkbenchDriver(deps: LocalDriverDeps): WorkbenchDriver {
  if (deps.settings.mode === 'remote') {
    const endpoint = deps.settings.remote.endpoint
    if (endpoint === '') {
      throw new Error('mode="remote" 必须配置 remote.endpoint（例如 http://127.0.0.1:8090）。')
    }
    throw new Error(`RemoteDriver 尚未接通（endpoint=${endpoint}）；当前版本仅 local 模式可直接运行，将在 comfyui-workbench-server M2 阶段激活 remote。`)
  }
  if (deps.settings.mode === 'cloud') {
    throw new Error('CloudDriver 尚未接通；当前版本仅 local 模式可直接运行。')
  }
  return createLocalDriver(deps)
}
