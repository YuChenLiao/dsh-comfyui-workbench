/**
 * `shared/driver` 出口：统一工作台驱动边界与工厂。
 */
import { createCloudComfyDriver } from './cloud-comfy.js'
import type { CloudDriverDeps } from './cloud-comfy.js'
import { createRunningHubDriver } from './cloud-runninghub.js'
import { createLocalDriver } from './local-driver.js'
import type { LocalDriverDeps } from './local-driver.js'
import type { WorkbenchDriver } from './types.js'

export { buildCloudHeaders, createCloudComfyClient, createCloudComfyDriver } from './cloud-comfy.js'
export type { CloudDriverDeps } from './cloud-comfy.js'
export { buildNodeInfoList, createRunningHubDriver } from './cloud-runninghub.js'
export type { RunningHubNodeInfo } from './cloud-runninghub.js'
export { createRunningHubTaskManager } from './runninghub-tasks.js'
export type { RunningHubTaskContext, RunningHubTaskManager, RunningHubTaskManagerOptions } from './runninghub-tasks.js'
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
  DriverRunPollOptions,
  DriverRunSubmitInput,
  DriverRuns,
  DriverWorkflowInspectResult,
  DriverWorkflows,
  WorkbenchDriver,
} from './types.js'

export type WorkbenchDriverDeps = Omit<LocalDriverDeps, 'client' | 'supervisor' | 'terminal'> & {
  client?: LocalDriverDeps['client'] | undefined
  /** 云端自定义/测试用 client；与本机 `client` 物理隔离，防止误把本机客户端注入云驱动。 */
  cloudClient?: LocalDriverDeps['client'] | undefined
  supervisor?: LocalDriverDeps['supervisor'] | undefined
  terminal?: LocalDriverDeps['terminal'] | undefined
}

/**
 * 按配置选择驱动模式；默认 `local`。
 *
 * - `local`：本机直连/托管 `ComfySupervisor`；
 * - `cloud`：按 `settings.cloud.provider` 路由至 `CloudComfyDriver`（`comfy-cloud` / `custom-comfy`）
 *   或 `RunningHubDriver`（`runninghub`）；
 * - `remote`：预留独立后端 `comfyui-workbench-server`。
 */
export function createWorkbenchDriver(deps: WorkbenchDriverDeps): WorkbenchDriver {
  if (deps.settings.mode === 'remote') {
    const endpoint = deps.settings.remote.endpoint
    if (endpoint === '') {
      throw new Error('mode="remote" 必须配置 remote.endpoint（例如 http://127.0.0.1:8090）。')
    }
    throw new Error(`RemoteDriver 尚未接通（endpoint=${endpoint}）；当前版本仅 local / cloud 模式可直接运行，将在 comfyui-workbench-server M2 阶段激活 remote。`)
  }
  if (deps.settings.mode === 'cloud') {
    const { provider, endpoint, apiKey } = deps.settings.cloud
    if (provider === 'none') {
      throw new Error('mode="cloud" 必须配置 cloud.provider（comfy-cloud / runninghub / custom-comfy）。')
    }
    if (endpoint === '') {
      throw new Error(`mode="cloud"（provider=${provider}）必须配置合法的 https:// cloud.endpoint。`)
    }
    if ((provider === 'comfy-cloud' || provider === 'runninghub') && apiKey === '') {
      throw new Error(`mode="cloud"（provider=${provider}）必须配置 cloud.apiKey。`)
    }
    const cloudDeps: CloudDriverDeps = {
      settings: deps.settings,
      runs: deps.runs,
      workflowsDir: deps.workflowsDir,
      outputDir: deps.outputDir,
      uploadsDir: deps.uploadsDir,
      materialRegistry: deps.materialRegistry,
      ...(deps.cloudClient === undefined ? {} : { client: deps.cloudClient }),
      ...(deps.resolveHostDirs === undefined ? {} : { resolveHostDirs: deps.resolveHostDirs }),
      assertWritable: deps.assertWritable,
      ...(deps.resolveOutputDirFor === undefined ? {} : { resolveOutputDirFor: deps.resolveOutputDirFor }),
      ...(deps.logger === undefined ? {} : { logger: deps.logger }),
      ...(deps.delegates === undefined ? {} : { delegates: deps.delegates }),
    }
    if (provider === 'runninghub') return createRunningHubDriver(cloudDeps)
    return createCloudComfyDriver(cloudDeps)
  }
  if (deps.client === undefined || deps.supervisor === undefined || deps.terminal === undefined) {
    throw new Error('mode="local" 需要 client、supervisor 与 terminal 依赖。')
  }
  return createLocalDriver({
    ...deps,
    client: deps.client,
    supervisor: deps.supervisor,
    terminal: deps.terminal,
  })
}
