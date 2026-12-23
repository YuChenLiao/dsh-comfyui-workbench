import type { IncomingMessage, ServerResponse } from 'node:http'

import { ComfyClient } from '@cwb/core/comfy'
import type { CloudDriverDeps } from '@cwb/core/driver'
import { buildCloudHeaders } from '@cwb/core/driver'
import type { CloudProfile, Settings, StoredCloudProvider } from '@cwb/core/foundation'
import {
  cloudProfilesPath,
  cloudSettingsFromProfile,
  isAllowedCloudApiKeyEnv,
  normalizeApiPrefix,
  normalizeCloudEndpoint,
  pluginDataDir,
  prepareActiveCloudProfile,
  prepareCloudProfileUpsert,
  prepareDeleteCloudProfile,
  readCloudProfiles,
  resolveSettings,
  toPublicCloudProfile,
  writeCloudProfiles,
} from '@cwb/core/foundation'
import type { Runtime } from '../../../runtime.js'
import { readJsonBody, sendJson } from '../../../http/respond.js'
import { post, route } from '../../../http/route-def.js'
import type { RouteDef } from '../../../http/route-def.js'

function activeCloudSummary(rt: Runtime): { id: string; name: string; provider: string } | null {
  if (rt.activeCloudProfile !== null) {
    return {
      id: rt.activeCloudProfile.id,
      name: rt.activeCloudProfile.name,
      provider: rt.activeCloudProfile.provider,
    }
  }
  if (rt.driver.mode === 'cloud') {
    return {
      id: 'config',
      name: rt.settings.cloud.provider,
      provider: rt.settings.cloud.provider,
    }
  }
  return null
}

function buildTestSettings(bag: Record<string, unknown>, existing: CloudProfile | undefined): Settings {
  const providerRaw = typeof bag.provider === 'string' ? bag.provider : existing?.provider ?? 'custom-comfy'
  const provider: StoredCloudProvider = providerRaw === 'comfy-cloud' || providerRaw === 'runninghub' || providerRaw === 'custom-comfy'
    ? providerRaw
    : 'custom-comfy'
  const endpoint = normalizeCloudEndpoint(typeof bag.endpoint === 'string' ? bag.endpoint : existing?.endpoint ?? '')
  if (endpoint === '') {
    throw new Error('云端地址仅允许 https://（或本机回环 http://127.0.0.1 / localhost 调试地址）。')
  }
  const sameTarget = existing !== undefined
    && endpoint === existing.endpoint
    && provider === existing.provider
  const rawEnvName = typeof bag.apiKeyEnv === 'string' ? bag.apiKeyEnv.trim() : undefined
  const reusedOldEnv = existing !== undefined
    && !sameTarget
    && typeof existing.apiKeyEnv === 'string'
    && existing.apiKeyEnv !== ''
    && rawEnvName === existing.apiKeyEnv
    && bag.confirmCredentialReuse !== true
  const envName = rawEnvName !== undefined
    ? (reusedOldEnv ? '' : rawEnvName)
    : (sameTarget ? (existing.apiKeyEnv ?? '') : '')
  if (envName !== '' && !isAllowedCloudApiKeyEnv(envName)) {
    throw new Error(
      `环境变量名「${envName}」不在允许范围内：仅允许 CWB_CLOUD_* / COMFY_* / COMFYUI_* / RUNNINGHUB_*（大写字母、数字与下划线）。`,
    )
  }
  const rawInlineKey = typeof bag.apiKey === 'string' ? bag.apiKey.trim() : undefined
  const resolvedKey = envName !== ''
    ? (process.env[envName] ?? '').trim()
    : (rawInlineKey !== undefined ? rawInlineKey : (sameTarget ? (existing.apiKey ?? '').trim() : ''))

  const base = resolveSettings({}, process.env)
  return {
    ...base,
    mode: 'cloud' as const,
    cloud: {
      provider,
      endpoint,
      apiKey: resolvedKey,
      apiPrefix: normalizeApiPrefix(typeof bag.apiPrefix === 'string' ? bag.apiPrefix : existing?.apiPrefix ?? ''),
      authHeader: typeof bag.authHeader === 'string' ? bag.authHeader.trim() : (existing?.authHeader ?? ''),
      authScheme: typeof bag.authScheme === 'string' ? bag.authScheme.trim() : (existing?.authScheme ?? ''),
      wsTokenParam: typeof bag.wsTokenParam === 'string' ? bag.wsTokenParam.trim() : (existing?.wsTokenParam ?? ''),
      runninghub: {
        defaultAppId: existing?.runninghub?.defaultAppId ?? '',
        pollIntervalMs: existing?.runninghub?.pollIntervalMs ?? 2_000,
      },
    },
  }
}

async function testCloudConnection(
  settings: Settings,
): Promise<{ ok: boolean; latencyMs: number; provider: string; detail: string; modelCount?: number }> {
  const startedAt = Date.now()
  const { provider, endpoint, apiKey } = settings.cloud
  if (provider === 'runninghub') {
    if (apiKey === '') {
      return { ok: false, latencyMs: Date.now() - startedAt, provider, detail: 'RunningHub 需要配置 API Key。' }
    }
    try {
      const res = await fetch(`${endpoint}/uc/openapi/accountStatus`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ apikey: apiKey, apiKey }),
        signal: AbortSignal.timeout(5_000),
      })
      const latencyMs = Date.now() - startedAt
      if (res.status === 401 || res.status === 403) {
        return { ok: false, latencyMs, provider, detail: `鉴权失败（HTTP ${res.status}）` }
      }
      if (!res.ok) {
        return { ok: false, latencyMs, provider, detail: `HTTP ${res.status}` }
      }
      const parsed = (await res.json().catch(() => null)) as { code?: unknown; msg?: unknown } | null
      if (parsed !== null && parsed.code !== undefined && parsed.code !== 0) {
        return { ok: false, latencyMs, provider, detail: String(parsed.msg ?? `code ${parsed.code}`) }
      }
      return { ok: true, latencyMs, provider, detail: 'RunningHub 账户接口连通正常' }
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        provider,
        detail: error instanceof Error ? error.message : String(error),
      }
    }
  }

  const { headers, authHeaders } = buildCloudHeaders(settings)
  const client = new ComfyClient({
    baseUrl: endpoint,
    headers,
    apiPrefix: settings.cloud.apiPrefix,
    authHeaders,
    cloudCompat: true,
    requestTimeoutMs: 5_000,
  })
  try {
    await client.systemStats({ timeoutMs: 5_000, skipEnsure: true })
    let modelCount: number | undefined
    try {
      const info = await client.objectInfo(false, { timeoutMs: 3_000, skipEnsure: true })
      const ckpt = (info.CheckpointLoaderSimple as { input?: { required?: { ckpt_name?: unknown[] } } } | undefined)
        ?.input?.required?.ckpt_name?.[0]
      if (Array.isArray(ckpt)) modelCount = ckpt.length
    } catch {
      // /object_info 非强制
    }
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      provider,
      detail: 'ComfyUI 云端服务连通正常',
      ...(modelCount === undefined ? {} : { modelCount }),
    }
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      provider,
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

/** 保持未使用类型引用的静默兼容导出，便于与 CloudDriverDeps 互认。 */
export type CloudRoutesDeps = Pick<CloudDriverDeps, 'settings'>

export function createCloudRoutes(rt: Runtime): Record<string, RouteDef> {
  const filePath = cloudProfilesPath(pluginDataDir())

  const stateSnapshot = () => {
    const store = readCloudProfiles(filePath)
    return {
      activeProfileId: store.activeProfileId,
      mode: rt.driver.mode,
      capabilities: rt.driver.capabilities,
      activeCloud: activeCloudSummary(rt),
      profiles: store.profiles.map(p => toPublicCloudProfile(p)),
    }
  }

  const removeById = (id: string, res: ServerResponse): void => {
    if (id === '') {
      sendJson(res, 400, { ok: false, error: 'bad-request', message: '缺少档案 id。' })
      return
    }
    const prepared = prepareDeleteCloudProfile(id, readCloudProfiles(filePath))
    if (!prepared.deleted) {
      sendJson(res, 404, { ok: false, error: 'not-found', message: `找不到云端档案：${id}` })
      return
    }
    try {
      if (prepared.resetToLocal) {
        rt.refreshDriver({ store: prepared.file, commit: () => writeCloudProfiles(prepared.file, filePath) })
      } else {
        writeCloudProfiles(prepared.file, filePath)
      }
      sendJson(res, 200, { ok: true, deleted: true, resetToLocal: prepared.resetToLocal, ...stateSnapshot() })
    } catch (error) {
      sendJson(res, 400, { ok: false, error: 'invalid-profile', message: error instanceof Error ? error.message : String(error) })
    }
  }

  return {
    '/cloud/profiles': route(['GET', 'POST', 'DELETE'], async (url: URL, res: ServerResponse, req: IncomingMessage) => {
      const method = req.method ?? 'GET'
      if (method === 'GET' || method === 'HEAD') {
        sendJson(res, 200, { ok: true, ...stateSnapshot() })
        return
      }
      if (method === 'DELETE') {
        const queryId = (url.searchParams.get('id') ?? '').trim()
        let id = queryId
        if (id === '') {
          const body = (await readJsonBody(req).catch(() => ({}))) as { id?: unknown }
          if (typeof body?.id === 'string') id = body.id.trim()
        }
        removeById(id, res)
        return
      }
      if (method === 'POST') {
        let body: unknown
        try {
          body = await readJsonBody(req)
        } catch {
          sendJson(res, 400, { ok: false, error: 'bad-body', message: '请求体不是合法 JSON。' })
          return
        }
        const bag = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {}
        try {
          const rhBag = bag.runninghub !== null && typeof bag.runninghub === 'object' ? (bag.runninghub as Record<string, unknown>) : undefined
          const prepared = prepareCloudProfileUpsert({
            ...(typeof bag.id === 'string' && bag.id.trim() !== '' ? { id: bag.id.trim() } : {}),
            name: typeof bag.name === 'string' ? bag.name : '',
            provider: (typeof bag.provider === 'string' ? bag.provider : 'custom-comfy') as StoredCloudProvider,
            endpoint: typeof bag.endpoint === 'string' ? bag.endpoint : '',
            ...(typeof bag.apiKey === 'string' ? { apiKey: bag.apiKey } : {}),
            ...(typeof bag.apiKeyEnv === 'string' ? { apiKeyEnv: bag.apiKeyEnv } : {}),
            ...(bag.confirmCredentialReuse === true ? { confirmCredentialReuse: true } : {}),
            ...(typeof bag.apiPrefix === 'string' ? { apiPrefix: bag.apiPrefix } : {}),
            ...(typeof bag.authHeader === 'string' ? { authHeader: bag.authHeader } : {}),
            ...(typeof bag.authScheme === 'string' ? { authScheme: bag.authScheme } : {}),
            ...(typeof bag.wsTokenParam === 'string' ? { wsTokenParam: bag.wsTokenParam } : {}),
            ...(rhBag !== undefined
              ? {
                runninghub: {
                  ...(typeof rhBag.defaultAppId === 'string' ? { defaultAppId: rhBag.defaultAppId } : {}),
                  ...(typeof rhBag.pollIntervalMs === 'number' ? { pollIntervalMs: rhBag.pollIntervalMs } : {}),
                },
              }
              : {}),
          }, readCloudProfiles(filePath), { activate: bag.activate === true })
          const affectsActive = bag.activate === true || prepared.file.activeProfileId === prepared.profile.id
          if (affectsActive) {
            rt.refreshDriver({ store: prepared.file, commit: () => writeCloudProfiles(prepared.file, filePath) })
          } else {
            writeCloudProfiles(prepared.file, filePath)
          }
          sendJson(res, 200, {
            ok: true,
            profile: toPublicCloudProfile(prepared.profile),
            ...stateSnapshot(),
          })
        } catch (error) {
          sendJson(res, 400, { ok: false, error: 'invalid-profile', message: error instanceof Error ? error.message : String(error) })
        }
        return
      }
      sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '仅支持 GET / POST / DELETE。' })
    }),

    '/cloud/profiles/delete': post(async (_url: URL, res: ServerResponse, req: IncomingMessage) => {
      const body = (await readJsonBody(req).catch(() => ({}))) as { id?: unknown }
      removeById(typeof body?.id === 'string' ? body.id.trim() : '', res)
    }),

    '/cloud/active': post(async (_url: URL, res: ServerResponse, req: IncomingMessage) => {
      let body: unknown
      try {
        body = await readJsonBody(req)
      } catch {
        sendJson(res, 400, { ok: false, error: 'bad-body', message: '请求体不是合法 JSON。' })
        return
      }
      const bag = body !== null && typeof body === 'object' ? (body as { profileId?: unknown }) : {}
      const profileId = bag.profileId === null
        ? null
        : (typeof bag.profileId === 'string' && bag.profileId.trim() !== '' ? bag.profileId.trim() : undefined)
      if (profileId === undefined) {
        sendJson(res, 400, { ok: false, error: 'bad-request', message: '需要 profileId（字符串或 null）。' })
        return
      }
      let nextStore
      try {
        nextStore = prepareActiveCloudProfile(profileId, readCloudProfiles(filePath))
      } catch (error) {
        sendJson(res, 404, { ok: false, error: 'not-found', message: error instanceof Error ? error.message : String(error) })
        return
      }
      try {
        rt.refreshDriver({ store: nextStore, commit: () => writeCloudProfiles(nextStore, filePath) })
        sendJson(res, 200, { ok: true, ...stateSnapshot() })
      } catch (error) {
        sendJson(res, 400, { ok: false, error: 'invalid-profile', message: error instanceof Error ? error.message : String(error) })
      }
    }),

    '/cloud/test': post(async (_url: URL, res: ServerResponse, req: IncomingMessage) => {
      let body: unknown
      try {
        body = await readJsonBody(req)
      } catch {
        sendJson(res, 400, { ok: false, error: 'bad-body', message: '请求体不是合法 JSON。' })
        return
      }
      const bag = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {}
      const store = readCloudProfiles(filePath)
      const profileId = typeof bag.profileId === 'string' ? bag.profileId.trim() : ''
      const existing = profileId !== ''
        ? store.profiles.find(p => p.id === profileId)
        : (typeof bag.id === 'string' && bag.id.trim() !== '' ? store.profiles.find(p => p.id === (bag.id as string).trim()) : undefined)

      if (profileId !== '' && existing === undefined) {
        sendJson(res, 404, { ok: false, error: 'not-found', message: `找不到云端档案：${profileId}` })
        return
      }

      try {
        const testSettings = profileId !== '' && existing !== undefined && bag.endpoint === undefined
          ? { ...resolveSettings({}, process.env), mode: 'cloud' as const, cloud: cloudSettingsFromProfile(existing) }
          : buildTestSettings(bag, existing)
        const result = await testCloudConnection(testSettings)
        sendJson(res, 200, result)
      } catch (error) {
        sendJson(res, 400, {
          ok: false,
          latencyMs: 0,
          provider: String(bag.provider ?? 'custom-comfy'),
          detail: error instanceof Error ? error.message : String(error),
        })
      }
    }),
  }
}
