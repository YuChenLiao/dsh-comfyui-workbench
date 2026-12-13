/**
 * `LocalDriver`：将本地工作流仓库、本地 `ComfyClient` / `ComfySupervisor`、
 * `RunRegistry`、资产扫描索引、素材注册表与终端输出收口为标准 `WorkbenchDriver`。
 */
import type { HostRootDirs } from '../authz/roots.js'
import type { ComfyClient } from '../comfy/client.js'
import { runDoctor } from '../comfy/doctor.js'
import { discoverComfyInstances } from '../comfy/discover.js'
import type { TerminalBuffer } from '../comfy/output-buffer.js'
import type { ComfySupervisor } from '../comfy/supervisor.js'
import type { Settings } from '../foundation/config.js'
import type { LoggerLike } from '../foundation/logger.js'
import type { MaterialRegistry } from '../materials/types.js'
import type { RunRegistry } from '../run/registry.js'
import {
  createAssetsOps,
  createComfyClientRunsOps,
  createMaterialsOps,
  createWorkflowOps,
  readWorkflowCount,
} from './shared-ops.js'
import type { LocalDriverDelegates } from './shared-ops.js'
import type { WorkbenchDriver } from './types.js'

export type {
  LocalAssetsDelegate,
  LocalDriverDelegates,
  LocalTagsDelegate,
} from './shared-ops.js'

export interface LocalDriverDeps {
  settings: Settings
  client: ComfyClient
  supervisor: ComfySupervisor
  terminal: TerminalBuffer
  runs: RunRegistry
  workflowsDir: string
  outputDir: string
  uploadsDir: string
  materialRegistry: MaterialRegistry
  /** 宿主层提供的纯目录列表回调（替代在 driver 内直接读 ctx.get）。 */
  resolveHostDirs?: (() => HostRootDirs) | undefined
  assertWritable: (dir: string, sessionDir?: string) => void
  resolveOutputDirFor?: (sessionDir?: string) => string
  logger?: LoggerLike | undefined
  delegates?: LocalDriverDelegates
}

export function createLocalDriver(deps: LocalDriverDeps): WorkbenchDriver {
  const {
    settings,
    client,
    supervisor,
    terminal,
    runs,
    workflowsDir,
    outputDir,
    uploadsDir,
    materialRegistry,
    resolveHostDirs,
    assertWritable,
    resolveOutputDirFor,
    logger,
  } = deps
  const delegates: LocalDriverDelegates = deps.delegates ?? {}

  return {
    mode: 'local',
    capabilities: {
      graphEdit: true,
      localService: true,
      wsPreview: true,
      workflowBundle: true,
      objectInfo: true,
    },

    workflows: createWorkflowOps({
      workflowsDir,
      getObjectInfo: (refresh = false, opts) => client.objectInfo(refresh, opts),
      lastInfoWasCached: () => client.lastInfoWasCached,
      logger,
      allowObjectInfo: true,
    }),

    runs: createComfyClientRunsOps({
      client,
      settings,
      runs,
      outputDir,
      assertWritable,
      resolveOutputDirFor,
      logger,
    }),

    assets: createAssetsOps({ settings, outputDir, resolveHostDirs, delegates }),

    materials: createMaterialsOps({ materialRegistry, uploadsDir, delegates }),

    nodes: {
      baseUrl: () => supervisor.status().baseUrl,
      status: () => supervisor.status(),
      start: () => supervisor.ensureReady(),
      stop: () => supervisor.stop(),
      recheckExternal: () => supervisor.recheckExternal(),
      objectInfo: (refresh = false, options) => client.objectInfo(refresh, options),
      lastInfoWasCached: () => client.lastInfoWasCached,
      systemStats: options => client.systemStats(options),
      queue: () => client.queue(),
      doctor: async options => {
        const refresh = options?.refresh ?? true
        let info: unknown = null
        try {
          info = await client.objectInfo(refresh, { timeoutMs: 2_000, skipEnsure: true })
        } catch {
          info = null
        }
        const hostContractErrors = options?.hostContractErrors ?? delegates.hostContractErrors?.()
        return await runDoctor({
          baseUrl: () => supervisor.status().baseUrl,
          systemStats: () => client.systemStats({ timeoutMs: 2_000, skipEnsure: true }),
          objectInfo: async () => info,
          workflowCount: () => readWorkflowCount(workflowsDir),
          outputDir,
          assertWritable: dir => assertWritable(dir),
          ...(hostContractErrors === undefined ? {} : { hostContractErrors }),
        })
      },
      terminalSince: since => terminal.since(since),
      clearTerminal: () => terminal.clear(),
      discover: () => discoverComfyInstances({ currentBaseUrl: supervisor.status().baseUrl }),
    },
  }
}
