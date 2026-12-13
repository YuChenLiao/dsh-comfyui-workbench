/**
 * `CloudComfyDriver`：标准 ComfyUI HTTP/WS 原生协议云端驱动。
 *
 * 覆盖 Comfy Cloud 官方云（`comfy-cloud`）以及仙宫云 / AutoDL / RunPod / 自建反代镜像
 * （`custom-comfy`），复用本地工作流/素材/资产库并连接远端 ComfyUI API。
 */
import type { HostRootDirs } from '../authz/roots.js'
import { ComfyClient } from '../comfy/client.js'
import { runDoctor } from '../comfy/doctor.js'
import type { ServiceStatus } from '../comfy/supervisor.js'
import { isComfySystemStats } from '../comfy/supervisor.js'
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

export interface CloudDriverDeps {
  settings: Settings
  runs: RunRegistry
  workflowsDir: string
  outputDir: string
  uploadsDir: string
  materialRegistry: MaterialRegistry
  /** 可选自定义/测试用 client；未传时按 `settings.cloud` 自动装配。 */
  client?: ComfyClient | undefined
  resolveHostDirs?: (() => HostRootDirs) | undefined
  assertWritable: (dir: string, sessionDir?: string) => void
  resolveOutputDirFor?: (sessionDir?: string) => string
  logger?: LoggerLike | undefined
  delegates?: LocalDriverDelegates
}

/** 根据 `settings.cloud` 构造云端请求头与需在跨域 302 时剥离的鉴权头名。 */
export function buildCloudHeaders(settings: Settings): {
  headers: Record<string, string>
  authHeaders: string[]
} {
  const headers: Record<string, string> = { ...settings.headers }
  const authHeaders: string[] = []
  const { apiKey, provider, authHeader, authScheme } = settings.cloud
  if (apiKey !== '') {
    const headerName = authHeader !== ''
      ? authHeader
      : (provider === 'comfy-cloud' ? 'X-API-Key' : 'Authorization')
    const scheme = authScheme !== ''
      ? authScheme
      : (headerName.toLowerCase() === 'authorization' ? 'Bearer' : '')
    headers[headerName] = scheme !== '' ? `${scheme} ${apiKey}` : apiKey
    authHeaders.push(headerName)
  }
  return { headers, authHeaders }
}

export function createCloudComfyClient(settings: Settings): ComfyClient {
  const { headers, authHeaders } = buildCloudHeaders(settings)
  return new ComfyClient({
    baseUrl: settings.cloud.endpoint,
    headers,
    apiPrefix: settings.cloud.apiPrefix,
    wsTokenParam: settings.cloud.wsTokenParam,
    wsToken: settings.cloud.apiKey,
    authHeaders,
    cloudCompat: true,
    requestTimeoutMs: settings.timeoutMs,
    viewTimeoutMs: settings.viewTimeoutMs,
  })
}

export function createCloudComfyDriver(deps: CloudDriverDeps): WorkbenchDriver {
  const {
    settings,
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
  const endpoint = settings.cloud.endpoint
  const client = deps.client ?? createCloudComfyClient(settings)

  const cloudStatus = (): ServiceStatus => ({
    state: 'external',
    baseUrl: endpoint,
    managed: false,
    detail: `cloud:${settings.cloud.provider}`,
  })

  return {
    mode: 'cloud',
    capabilities: {
      graphEdit: true,
      localService: false,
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
      baseUrl: () => endpoint,
      status: cloudStatus,
      start: async () => false,
      stop: () => false,
      recheckExternal: async () => {
        try {
          const stats = await client.systemStats({ timeoutMs: 3_000, skipEnsure: true })
          return isComfySystemStats(stats) || (stats !== null && typeof stats === 'object') ? 'alive' : 'gone'
        } catch {
          return 'gone'
        }
      },
      objectInfo: (refresh = false, options) => client.objectInfo(refresh, options),
      lastInfoWasCached: () => client.lastInfoWasCached,
      systemStats: options => client.systemStats(options),
      queue: () => client.queue(),
      doctor: async options => {
        const refresh = options?.refresh ?? true
        let info: unknown = null
        try {
          info = await client.objectInfo(refresh, { timeoutMs: 3_000, skipEnsure: true })
        } catch {
          info = null
        }
        const hostContractErrors = options?.hostContractErrors ?? delegates.hostContractErrors?.()
        return await runDoctor({
          baseUrl: () => endpoint,
          systemStats: () => client.systemStats({ timeoutMs: 3_000, skipEnsure: true }),
          objectInfo: async () => info,
          workflowCount: () => readWorkflowCount(workflowsDir),
          outputDir,
          assertWritable: dir => assertWritable(dir),
          ...(hostContractErrors === undefined ? {} : { hostContractErrors }),
        })
      },
      terminalSince: () => ({ lines: [], cursor: 0, dropped: 0, epoch: 'cloud' }),
      clearTerminal: () => {},
      discover: async () => ({ probedEndpoints: [], installCandidates: [] }),
    },
  }
}
