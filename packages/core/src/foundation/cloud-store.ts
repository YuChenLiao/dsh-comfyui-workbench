import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { maskSecret, normalizeApiPrefix, normalizeCloudEndpoint } from './config.js'
import type { CloudSettings, Settings } from './config.js'
import { ensureDir, pluginDataDir } from './paths.js'

export type StoredCloudProvider = 'comfy-cloud' | 'runninghub' | 'custom-comfy'

/**
 * 默认允许在 `apiKeyEnv` 中引用的环境变量名白名单。
 *
 * 刻意不放行宽泛的 `CWB_*` 前缀，避免误引 `CWB_MCP_TOKEN` 等非云端凭据变量；
 * 外部宿主如需自定义策略，可通过可选 `isAllowedApiKeyEnv` 钩子覆盖。
 */
export const DEFAULT_CLOUD_API_KEY_ENV_RE = /^(?:CWB_CLOUD_|COMFY_|COMFYUI_|RUNNINGHUB_)[A-Z0-9_]+$/

export type CloudApiKeyEnvValidator = (envName: string) => boolean

export function isAllowedCloudApiKeyEnv(envName: string): boolean {
  return DEFAULT_CLOUD_API_KEY_ENV_RE.test(envName.trim())
}

function assertAllowedApiKeyEnv(envName: string, validator?: CloudApiKeyEnvValidator): void {
  const check = validator ?? isAllowedCloudApiKeyEnv
  if (!check(envName)) {
    throw new Error(
      `环境变量名「${envName}」不在允许范围内：仅允许 CWB_CLOUD_* / COMFY_* / COMFYUI_* / RUNNINGHUB_*（大写字母、数字与下划线）。`,
    )
  }
}

export interface CloudProfile {
  id: string
  name: string
  provider: StoredCloudProvider
  endpoint: string
  /** 密钥二选一：直接保存或引用环境变量（推荐，不落明文）。 */
  apiKey?: string
  apiKeyEnv?: string
  /** 原生兼容协议参数（comfy-cloud / custom-comfy）。 */
  apiPrefix?: string
  authHeader?: string
  authScheme?: string
  wsTokenParam?: string
  /** RunningHub 专属参数。 */
  runninghub?: {
    defaultAppId?: string
    pollIntervalMs?: number
  }
  updatedAt: string
}

export interface CloudProfilesFile {
  version: 1
  /** 当前激活的云端档案 id；null 表示使用本机 ComfyUI 或基础配置。 */
  activeProfileId: string | null
  /** 用户显式切换回本机（即使基础配置 mode="cloud" 也回落到 local）。 */
  preferLocal?: boolean
  profiles: CloudProfile[]
}

export interface PublicCloudProfile {
  id: string
  name: string
  provider: StoredCloudProvider
  endpoint: string
  authMode: 'inline' | 'env' | 'none'
  apiKeyEnv?: string
  hasApiKey: boolean
  apiKeyMasked: string
  apiPrefix: string
  authHeader: string
  authScheme: string
  wsTokenParam: string
  runninghub?: {
    defaultAppId?: string
    pollIntervalMs?: number
  }
  updatedAt: string
}

export function cloudProfilesPath(baseDir = pluginDataDir()): string {
  return path.join(baseDir, 'cloud-profiles.json')
}

function sanitizeProfileId(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return cleaned === '' ? `cloud-${crypto.randomBytes(4).toString('hex')}` : cleaned.slice(0, 64)
}

function generateUniqueProfileId(name: string, existingProfiles: readonly CloudProfile[]): string {
  const taken = new Set(existingProfiles.map(p => p.id))
  const cleaned = name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  const base = (cleaned === '' ? 'cloud' : cleaned).slice(0, 55)
  for (;;) {
    const candidate = `${base}-${crypto.randomBytes(3).toString('hex')}`
    if (!taken.has(candidate)) return candidate
  }
}

function normalizeStoredProvider(raw: unknown): StoredCloudProvider {
  if (raw === 'comfy-cloud' || raw === 'runninghub' || raw === 'custom-comfy') return raw
  return 'custom-comfy'
}

export function normalizeCloudProfile(
  input: Partial<CloudProfile> & { name: string; endpoint: string },
  options?: { isAllowedApiKeyEnv?: CloudApiKeyEnvValidator },
): CloudProfile {
  const endpoint = normalizeCloudEndpoint(input.endpoint)
  if (endpoint === '') {
    throw new Error('云端地址仅允许 https://（或本机回环 http://127.0.0.1 / localhost 调试地址）。')
  }
  const provider = normalizeStoredProvider(input.provider)
  const name = input.name.trim()
  if (name === '') throw new Error('云端档案名称不能为空。')
  const id = sanitizeProfileId(typeof input.id === 'string' && input.id.trim() !== '' ? input.id : name)

  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : undefined
  const apiKeyEnv = typeof input.apiKeyEnv === 'string' ? input.apiKeyEnv.trim() : undefined
  if (apiKeyEnv !== undefined && apiKeyEnv !== '') {
    assertAllowedApiKeyEnv(apiKeyEnv, options?.isAllowedApiKeyEnv)
  }
  const apiPrefix = normalizeApiPrefix(input.apiPrefix)
  const authHeader = typeof input.authHeader === 'string' ? input.authHeader.trim() : undefined
  const authScheme = typeof input.authScheme === 'string' ? input.authScheme.trim() : undefined
  const wsTokenParam = typeof input.wsTokenParam === 'string' ? input.wsTokenParam.trim() : undefined

  const rh = input.runninghub
  const pollRaw = typeof rh?.pollIntervalMs === 'number' && Number.isFinite(rh.pollIntervalMs)
    ? Math.min(30_000, Math.max(500, Math.round(rh.pollIntervalMs)))
    : undefined
  const defaultAppId = typeof rh?.defaultAppId === 'string' ? rh.defaultAppId.trim() : undefined

  return {
    id,
    name,
    provider,
    endpoint,
    ...(apiKey !== undefined && apiKey !== '' ? { apiKey } : {}),
    ...(apiKeyEnv !== undefined && apiKeyEnv !== '' ? { apiKeyEnv } : {}),
    ...(apiPrefix !== '' ? { apiPrefix } : {}),
    ...(authHeader !== undefined && authHeader !== '' ? { authHeader } : {}),
    ...(authScheme !== undefined && authScheme !== '' ? { authScheme } : {}),
    ...(wsTokenParam !== undefined && wsTokenParam !== '' ? { wsTokenParam } : {}),
    ...(defaultAppId !== undefined || pollRaw !== undefined
      ? {
        runninghub: {
          ...(defaultAppId !== undefined && defaultAppId !== '' ? { defaultAppId } : {}),
          ...(pollRaw !== undefined ? { pollIntervalMs: pollRaw } : {}),
        },
      }
      : {}),
    updatedAt: new Date().toISOString(),
  }
}

export function readCloudProfiles(filePath = cloudProfilesPath()): CloudProfilesFile {
  try {
    if (!fs.existsSync(filePath)) return { version: 1, activeProfileId: null, profiles: [] }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<CloudProfilesFile> | null
    if (raw === null || typeof raw !== 'object') return { version: 1, activeProfileId: null, profiles: [] }
    const profiles = Array.isArray(raw.profiles)
      ? raw.profiles.filter((item): item is CloudProfile =>
        item !== null && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string')
      : []
    const activeId = typeof raw.activeProfileId === 'string' && profiles.some(p => p.id === raw.activeProfileId)
      ? raw.activeProfileId
      : null
    return {
      version: 1,
      activeProfileId: activeId,
      ...(raw.preferLocal === true ? { preferLocal: true } : {}),
      profiles,
    }
  } catch {
    return { version: 1, activeProfileId: null, profiles: [] }
  }
}

export function writeCloudProfiles(file: CloudProfilesFile, filePath = cloudProfilesPath()): void {
  ensureDir(path.dirname(filePath))
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`
  const body = `${JSON.stringify(file, null, 2)}\n`
  fs.writeFileSync(tmpPath, body, { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(tmpPath, filePath)
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(filePath, 0o600)
    } catch {
      // ignore chmod errors on unsupported fs
    }
  }
}

export function prepareCloudProfileUpsert(
  input: Partial<CloudProfile> & {
    name: string
    endpoint: string
    preserveExistingKey?: boolean
    confirmCredentialReuse?: boolean
  },
  current: CloudProfilesFile,
  options?: { activate?: boolean; isAllowedApiKeyEnv?: CloudApiKeyEnvValidator },
): { file: CloudProfilesFile; profile: CloudProfile } {
  const explicitId = typeof input.id === 'string' ? input.id.trim() : ''
  const existing = explicitId !== '' ? current.profiles.find(p => p.id === explicitId) : undefined
  const resolvedId = explicitId !== ''
    ? explicitId
    : generateUniqueProfileId(input.name, current.profiles)
  const nextEndpoint = normalizeCloudEndpoint(input.endpoint)
  const nextProvider = normalizeStoredProvider(input.provider)
  // 仅当目标 endpoint 与 provider 均未变化、未切换为非空 apiKeyEnv 且未显式覆盖 apiKey 时保留原内联密钥；
  // 目标变化时也不自动沿用与原档案相同的 apiKeyEnv（除非调用方显式 confirmCredentialReuse），
  // 避免修改云端地址/服务商时把旧凭据静默发往新域名。
  const sameTarget = existing !== undefined
    && nextEndpoint !== ''
    && nextEndpoint === existing.endpoint
    && nextProvider === existing.provider
  const rawEnvName = typeof input.apiKeyEnv === 'string' ? input.apiKeyEnv.trim() : undefined
  const reusedOldEnv = existing !== undefined
    && !sameTarget
    && typeof existing.apiKeyEnv === 'string'
    && existing.apiKeyEnv !== ''
    && rawEnvName === existing.apiKeyEnv
    && input.confirmCredentialReuse !== true
  const resolvedApiKeyEnv = reusedOldEnv ? undefined : input.apiKeyEnv
  const hasEnvKey = typeof resolvedApiKeyEnv === 'string' && resolvedApiKeyEnv.trim() !== ''
  const mergedInput: Partial<CloudProfile> & { name: string; endpoint: string } = {
    ...input,
    id: resolvedId,
    apiKeyEnv: resolvedApiKeyEnv,
    apiKey: input.apiKey === undefined && input.preserveExistingKey !== false && !hasEnvKey && sameTarget
      ? existing.apiKey
      : input.apiKey,
  }
  const normalized = normalizeCloudProfile(
    mergedInput,
    options?.isAllowedApiKeyEnv === undefined ? undefined : { isAllowedApiKeyEnv: options.isAllowedApiKeyEnv },
  )
  const idx = current.profiles.findIndex(p => p.id === normalized.id)
  const profiles = [...current.profiles]
  if (idx >= 0) profiles[idx] = normalized
  else profiles.push(normalized)
  const activate = options?.activate === true
  const next: CloudProfilesFile = {
    version: 1,
    activeProfileId: activate ? normalized.id : current.activeProfileId,
    ...(!activate && current.preferLocal === true ? { preferLocal: true } : {}),
    profiles,
  }
  return { file: next, profile: normalized }
}

export function upsertCloudProfile(
  input: Partial<CloudProfile> & {
    name: string
    endpoint: string
    preserveExistingKey?: boolean
    confirmCredentialReuse?: boolean
  },
  filePath = cloudProfilesPath(),
  options?: { isAllowedApiKeyEnv?: CloudApiKeyEnvValidator },
): { file: CloudProfilesFile; profile: CloudProfile } {
  const current = readCloudProfiles(filePath)
  const prepared = prepareCloudProfileUpsert(input, current, options)
  writeCloudProfiles(prepared.file, filePath)
  return prepared
}

export function prepareDeleteCloudProfile(
  id: string,
  current: CloudProfilesFile,
): { file: CloudProfilesFile; deleted: boolean; resetToLocal: boolean } {
  const nextProfiles = current.profiles.filter(p => p.id !== id)
  if (nextProfiles.length === current.profiles.length) {
    return { file: current, deleted: false, resetToLocal: false }
  }
  const resetToLocal = current.activeProfileId === id
  const next: CloudProfilesFile = {
    version: 1,
    activeProfileId: resetToLocal ? null : current.activeProfileId,
    ...(resetToLocal || current.preferLocal === true ? { preferLocal: true } : {}),
    profiles: nextProfiles,
  }
  return { file: next, deleted: true, resetToLocal }
}

export function deleteCloudProfile(id: string, filePath = cloudProfilesPath()): { file: CloudProfilesFile; deleted: boolean; resetToLocal: boolean } {
  const current = readCloudProfiles(filePath)
  const prepared = prepareDeleteCloudProfile(id, current)
  if (!prepared.deleted) return prepared
  writeCloudProfiles(prepared.file, filePath)
  return prepared
}

export function prepareActiveCloudProfile(profileId: string | null, current: CloudProfilesFile): CloudProfilesFile {
  if (profileId !== null && !current.profiles.some(p => p.id === profileId)) {
    throw new Error(`找不到云端档案：${profileId}`)
  }
  return {
    version: 1,
    activeProfileId: profileId,
    ...(profileId === null ? { preferLocal: true } : {}),
    profiles: current.profiles,
  }
}

export function setActiveCloudProfile(profileId: string | null, filePath = cloudProfilesPath()): CloudProfilesFile {
  const current = readCloudProfiles(filePath)
  const next = prepareActiveCloudProfile(profileId, current)
  writeCloudProfiles(next, filePath)
  return next
}

/** 将 `CloudProfile` 脱敏为公共视图：绝不暴露 `apiKey` 明文。 */
export function toPublicCloudProfile(
  profile: CloudProfile,
  env: NodeJS.ProcessEnv = process.env,
  options?: { isAllowedApiKeyEnv?: CloudApiKeyEnvValidator },
): PublicCloudProfile {
  const envName = typeof profile.apiKeyEnv === 'string' ? profile.apiKeyEnv.trim() : ''
  const inlineKey = typeof profile.apiKey === 'string' ? profile.apiKey.trim() : ''
  const envAllowed = envName !== '' && (options?.isAllowedApiKeyEnv ?? isAllowedCloudApiKeyEnv)(envName)
  const envValue = envAllowed ? (env[envName] ?? '').trim() : ''

  const authMode: PublicCloudProfile['authMode'] = envName !== ''
    ? 'env'
    : (inlineKey !== '' ? 'inline' : 'none')
  const resolvedKey = authMode === 'env' ? envValue : inlineKey
  return {
    id: profile.id,
    name: profile.name,
    provider: profile.provider,
    endpoint: profile.endpoint,
    authMode,
    ...(envName !== '' ? { apiKeyEnv: envName } : {}),
    hasApiKey: resolvedKey !== '',
    apiKeyMasked: maskSecret(resolvedKey),
    apiPrefix: profile.apiPrefix ?? '',
    authHeader: profile.authHeader ?? '',
    authScheme: profile.authScheme ?? '',
    wsTokenParam: profile.wsTokenParam ?? '',
    ...(profile.runninghub === undefined ? {} : { runninghub: { ...profile.runninghub } }),
    updatedAt: profile.updatedAt,
  }
}

export function cloudSettingsFromProfile(
  profile: CloudProfile,
  env: NodeJS.ProcessEnv = process.env,
  options?: { isAllowedApiKeyEnv?: CloudApiKeyEnvValidator },
): CloudSettings {
  const envName = typeof profile.apiKeyEnv === 'string' ? profile.apiKeyEnv.trim() : ''
  const envAllowed = envName !== '' && (options?.isAllowedApiKeyEnv ?? isAllowedCloudApiKeyEnv)(envName)
  const resolvedKey = envName !== ''
    ? (envAllowed ? (env[envName] ?? '').trim() : '')
    : (profile.apiKey ?? '').trim()
  return {
    provider: profile.provider,
    endpoint: profile.endpoint,
    apiKey: resolvedKey,
    apiPrefix: normalizeApiPrefix(profile.apiPrefix),
    authHeader: profile.authHeader ?? '',
    authScheme: profile.authScheme ?? '',
    wsTokenParam: profile.wsTokenParam ?? '',
    runninghub: {
      defaultAppId: profile.runninghub?.defaultAppId ?? '',
      pollIntervalMs: profile.runninghub?.pollIntervalMs ?? 2_000,
    },
  }
}

/**
 * 解析运行时实际生效配置：结合 `cloud-profiles.json` 的激活档案（或指定 `profileId`）。
 */
export function resolveEffectiveCloudSettings(
  baseSettings: Settings,
  env: NodeJS.ProcessEnv = process.env,
  options: {
    profileId?: string | null
    filePath?: string
    forceMode?: Settings['mode']
    store?: CloudProfilesFile
    isAllowedApiKeyEnv?: CloudApiKeyEnvValidator
  } = {},
): { settings: Settings; activeProfile: CloudProfile | null } {
  const store = options.store ?? readCloudProfiles(options.filePath)
  if (options.forceMode === 'remote' || (options.forceMode === undefined && baseSettings.mode === 'remote')) {
    return { settings: baseSettings, activeProfile: null }
  }
  if (
    options.forceMode === 'local'
    || options.profileId === null
    || (options.profileId === undefined && store.activeProfileId === null && store.preferLocal === true)
  ) {
    return { settings: { ...baseSettings, mode: 'local' }, activeProfile: null }
  }

  const targetId = options.profileId !== undefined ? options.profileId : store.activeProfileId

  if (targetId !== null && targetId !== '') {
    const profile = store.profiles.find(p => p.id === targetId)
    if (profile !== undefined) {
      return {
        settings: {
          ...baseSettings,
          mode: 'cloud',
          cloud: cloudSettingsFromProfile(
            profile,
            env,
            options.isAllowedApiKeyEnv === undefined ? undefined : { isAllowedApiKeyEnv: options.isAllowedApiKeyEnv },
          ),
        },
        activeProfile: profile,
      }
    }
    if (options.profileId !== undefined && options.profileId !== null) {
      throw new Error(`找不到指定的云端档案：${options.profileId}`)
    }
  }

  return { settings: baseSettings, activeProfile: null }
}
