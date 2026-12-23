import { apiJson, apiPost } from './http.js'

export type CloudProviderId = 'comfy-cloud' | 'runninghub' | 'custom-comfy'

export interface DriverCapabilitiesView {
  graphEdit: boolean
  localService: boolean
  wsPreview: boolean
  workflowBundle: boolean
  objectInfo: boolean
}

export interface ActiveCloudSummary {
  id: string
  name: string
  provider: string
}

export interface CloudProfileView {
  id: string
  name: string
  provider: CloudProviderId
  endpoint: string
  authMode: 'inline' | 'env' | 'none'
  hasApiKey: boolean
  apiKeyMasked?: string
  apiKeyEnv?: string
  apiPrefix?: string
  authHeader?: string
  authScheme?: string
  wsTokenParam?: string
  runninghub?: {
    defaultAppId?: string
    pollIntervalMs?: number
  }
  updatedAt: string
}

export interface CloudProfilesState {
  activeProfileId: string | null
  mode: string
  capabilities: DriverCapabilitiesView
  activeCloud: ActiveCloudSummary | null
  profiles: CloudProfileView[]
}

export interface CloudProfileDraft {
  id?: string
  name: string
  provider: CloudProviderId
  endpoint: string
  apiKey?: string
  apiKeyEnv?: string
  confirmCredentialReuse?: boolean
  apiPrefix?: string
  authHeader?: string
  authScheme?: string
  wsTokenParam?: string
  runninghub?: {
    defaultAppId?: string
    pollIntervalMs?: number
  }
  activate?: boolean
}

export interface CloudTestResult {
  ok: boolean
  latencyMs: number
  provider: string
  detail: string
  modelCount?: number
}

function asCapabilities(raw: unknown): DriverCapabilitiesView {
  const bag = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    graphEdit: bag.graphEdit !== false,
    localService: bag.localService !== false,
    wsPreview: bag.wsPreview !== false,
    workflowBundle: bag.workflowBundle !== false,
    objectInfo: bag.objectInfo !== false,
  }
}

function asActiveCloud(raw: unknown): ActiveCloudSummary | null {
  if (raw === null || raw === undefined || typeof raw !== 'object') return null
  const bag = raw as Record<string, unknown>
  if (typeof bag.id !== 'string' || typeof bag.name !== 'string') return null
  return {
    id: bag.id,
    name: bag.name,
    provider: typeof bag.provider === 'string' ? bag.provider : 'custom-comfy',
  }
}

export async function fetchCloudProfiles(): Promise<CloudProfilesState> {
  const bag = await apiJson('/cloud/profiles')
  return {
    activeProfileId: typeof bag.activeProfileId === 'string' ? bag.activeProfileId : null,
    mode: typeof bag.mode === 'string' ? bag.mode : 'local',
    capabilities: asCapabilities(bag.capabilities),
    activeCloud: asActiveCloud(bag.activeCloud),
    profiles: Array.isArray(bag.profiles) ? (bag.profiles as CloudProfileView[]) : [],
  }
}

export async function saveCloudProfile(draft: CloudProfileDraft): Promise<{
  profile: CloudProfileView
  activeProfileId: string | null
  mode: string
  capabilities: DriverCapabilitiesView
  activeCloud: ActiveCloudSummary | null
}> {
  const bag = await apiPost('/cloud/profiles', draft, { errorLabel: '保存云端档案失败', requireHttpOk: false })
  return {
    profile: bag.profile as CloudProfileView,
    activeProfileId: typeof bag.activeProfileId === 'string' ? bag.activeProfileId : null,
    mode: typeof bag.mode === 'string' ? bag.mode : 'local',
    capabilities: asCapabilities(bag.capabilities),
    activeCloud: asActiveCloud(bag.activeCloud),
  }
}

export async function deleteCloudProfileApi(id: string): Promise<{
  deleted: boolean
  resetToLocal: boolean
  activeProfileId: string | null
  mode: string
  capabilities: DriverCapabilitiesView
  activeCloud: ActiveCloudSummary | null
}> {
  const bag = await apiPost('/cloud/profiles/delete', { id }, { errorLabel: '删除云端档案失败', requireHttpOk: false })
  return {
    deleted: bag.deleted === true,
    resetToLocal: bag.resetToLocal === true,
    activeProfileId: typeof bag.activeProfileId === 'string' ? bag.activeProfileId : null,
    mode: typeof bag.mode === 'string' ? bag.mode : 'local',
    capabilities: asCapabilities(bag.capabilities),
    activeCloud: asActiveCloud(bag.activeCloud),
  }
}

export async function activateCloudProfile(profileId: string | null): Promise<{
  activeProfileId: string | null
  mode: string
  capabilities: DriverCapabilitiesView
  activeCloud: ActiveCloudSummary | null
}> {
  const bag = await apiPost('/cloud/active', { profileId }, { errorLabel: '切换算力失败', requireHttpOk: false })
  return {
    activeProfileId: typeof bag.activeProfileId === 'string' ? bag.activeProfileId : null,
    mode: typeof bag.mode === 'string' ? bag.mode : 'local',
    capabilities: asCapabilities(bag.capabilities),
    activeCloud: asActiveCloud(bag.activeCloud),
  }
}

export async function testCloudProfile(
  payload: { profileId: string } | CloudProfileDraft,
): Promise<CloudTestResult> {
  const bag = await apiPost('/cloud/test', payload, { errorLabel: '云端连通测试失败', requireHttpOk: false })
  return {
    ok: bag.ok === true,
    latencyMs: typeof bag.latencyMs === 'number' ? bag.latencyMs : 0,
    provider: typeof bag.provider === 'string' ? bag.provider : 'custom-comfy',
    detail: typeof bag.detail === 'string' ? bag.detail : '',
    ...(typeof bag.modelCount === 'number' ? { modelCount: bag.modelCount } : {}),
  }
}
