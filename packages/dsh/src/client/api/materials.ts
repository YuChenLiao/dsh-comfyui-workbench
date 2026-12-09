import type {
  MaterialCollectionHit,
  MaterialHit,
  MaterialMedia,
  MaterialPackManifest,
  MaterialRole,
} from '@cwb/core/materials'
import { API, apiDelete, apiJson, apiPost, apiPut, apiRequest } from './http.js'

// ── 姿势库 ──

export interface PoseHit {
  id: string
  name: string
  system: string
  systemId: string
  code: string
  category: string
  adult: boolean
  viewCount: number
  angleIds: string[]
  cover: { viewId: string; thumb: string; full: string; angle: string }
}

export interface PoseStats {
  systems: Array<{ id: string; name: string; adult: boolean; poseCount: number; viewCount: number }>
  categories: Record<string, number>
  poseCount: number
  viewCount: number
  adultPoseCount: number
  safePoseCount: number
  attribution: string
  source: string
  origin: string
}

export async function fetchPoses(
  options: { query?: string; system?: string; category?: string; safe?: boolean; offset?: number; limit?: number },
): Promise<{ items: PoseHit[]; total: number }> {
  const bag = await apiRequest('/poses', {
    params: {
      q: options.query,
      system: options.system,
      category: options.category,
      safe: options.safe === true ? '1' : undefined,
      offset: options.offset,
      limit: options.limit,
    },
    errorLabel: '取姿势失败',
    requireHttpOk: false,
  })
  return {
    items: Array.isArray(bag.items) ? (bag.items as PoseHit[]) : [],
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

export async function fetchPoseStats(system?: string): Promise<PoseStats> {
  const bag = await apiRequest('/poses/stats', {
    params: { system },
    errorLabel: '取姿势统计失败',
    requireHttpOk: false,
  })
  return {
    systems: Array.isArray(bag.systems) ? (bag.systems as PoseStats['systems']) : [],
    categories: (bag.categories !== null && typeof bag.categories === 'object' ? bag.categories : {}) as Record<string, number>,
    poseCount: typeof bag.poseCount === 'number' ? bag.poseCount : 0,
    viewCount: typeof bag.viewCount === 'number' ? bag.viewCount : 0,
    adultPoseCount: typeof bag.adultPoseCount === 'number' ? bag.adultPoseCount : 0,
    safePoseCount: typeof bag.safePoseCount === 'number' ? bag.safePoseCount : 0,
    attribution: typeof bag.attribution === 'string' ? bag.attribution : '',
    source: typeof bag.source === 'string' ? bag.source : '',
    origin: typeof bag.origin === 'string' ? bag.origin : '',
  }
}

export function poseImageUrl(viewId: string, size: 'thumb' | 'full' = 'thumb'): string {
  return `${API}/poses/image?id=${encodeURIComponent(viewId)}&size=${size}`
}

export async function fetchPoseFile(viewId: string, size: 'thumb' | 'full' = 'full'): Promise<{ file: string }> {
  const bag = await apiPost('/poses/fetch', { id: viewId, size }, { errorLabel: '取线稿失败', requireHttpOk: false })
  if (typeof bag.file !== 'string') throw new Error('取线稿失败：缺少文件路径。')
  return { file: bag.file }
}

// ── 服装库 ──

export interface CostumeItem {
  id: string
  category: string
  name: string
  tags: string[]
  keywords: string
  adult: boolean
  thumb: string
  preview: string
  full: string
}

export interface CostumeStats {
  total: number
  adultCount: number
  safeCount: number
  categories: Record<string, number>
  attribution: string
  source: string
  origin: string
}

export type CostumeSource = 'real' | 'anime'

export async function fetchCostumes(
  options: { source?: CostumeSource; query?: string; category?: string; safe?: boolean; offset?: number; limit?: number },
): Promise<{ items: CostumeItem[]; total: number }> {
  const bag = await apiRequest('/costumes', {
    params: {
      source: options.source === 'anime' ? 'anime' : undefined,
      q: options.query,
      category: options.category,
      safe: options.safe === true ? '1' : undefined,
      offset: options.offset,
      limit: options.limit,
    },
    errorLabel: '取服装失败',
    requireHttpOk: false,
  })
  return {
    items: Array.isArray(bag.items) ? (bag.items as CostumeItem[]) : [],
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

export async function fetchCostumeStats(source?: CostumeSource): Promise<CostumeStats> {
  const bag = await apiRequest('/costumes/stats', {
    params: { source: source === 'anime' ? 'anime' : undefined },
    errorLabel: '取服装统计失败',
    requireHttpOk: false,
  })
  return {
    total: typeof bag.total === 'number' ? bag.total : 0,
    adultCount: typeof bag.adultCount === 'number' ? bag.adultCount : 0,
    safeCount: typeof bag.safeCount === 'number' ? bag.safeCount : 0,
    categories: (bag.categories !== null && typeof bag.categories === 'object' ? bag.categories : {}) as Record<string, number>,
    attribution: typeof bag.attribution === 'string' ? bag.attribution : '',
    source: typeof bag.source === 'string' ? bag.source : '',
    origin: typeof bag.origin === 'string' ? bag.origin : '',
  }
}

export function costumeImageUrl(id: string, size: 'thumb' | 'preview' | 'full' = 'thumb', source?: CostumeSource): string {
  const suffix = source === 'anime' ? '&source=anime' : ''
  return `${API}/costumes/image?id=${encodeURIComponent(id)}&size=${size}${suffix}`
}

export async function fetchCostumeFile(id: string, size: 'thumb' | 'preview' | 'full' = 'full', source?: CostumeSource): Promise<{ file: string; keywords: string }> {
  const bag = await apiPost(
    '/costumes/fetch',
    source === 'anime' ? { id, size, source: 'anime' } : { id, size },
    { errorLabel: '取服装图失败', requireHttpOk: false },
  )
  if (typeof bag.file !== 'string') throw new Error('取服装图失败：缺少文件路径。')
  const costume = bag.costume !== null && typeof bag.costume === 'object' ? (bag.costume as { keywords?: unknown }) : undefined
  return { file: bag.file, keywords: typeof costume?.keywords === 'string' ? costume.keywords : '' }
}

// ── 角色库 ──

export interface CharacterHit {
  id: string
  name: string
  subtitle: string
  brand: string
  alt: string
  preview: string
  slots: string[]
}

export interface CharacterStatsView {
  characterCount: number
  brands: Record<string, number>
  slotCount: number
  license: string
  attribution: string
  source: string
  origin: string
  commit: string
}

export async function fetchCharacters(
  options: { query?: string; brand?: string; offset?: number; limit?: number },
): Promise<{ items: CharacterHit[]; total: number }> {
  const bag = await apiRequest('/characters', {
    params: { q: options.query, brand: options.brand, offset: options.offset, limit: options.limit },
    errorLabel: '取角色失败',
    requireHttpOk: false,
  })
  return {
    items: Array.isArray(bag.items) ? (bag.items as CharacterHit[]) : [],
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

export async function fetchCharacterStats(): Promise<CharacterStatsView> {
  const bag = await apiRequest('/characters/stats', { errorLabel: '取角色统计失败', requireHttpOk: false })
  return {
    characterCount: typeof bag.characterCount === 'number' ? bag.characterCount : 0,
    brands: (bag.brands !== null && typeof bag.brands === 'object' ? bag.brands : {}) as Record<string, number>,
    slotCount: typeof bag.slotCount === 'number' ? bag.slotCount : 0,
    license: typeof bag.license === 'string' ? bag.license : '',
    attribution: typeof bag.attribution === 'string' ? bag.attribution : '',
    source: typeof bag.source === 'string' ? bag.source : '',
    origin: typeof bag.origin === 'string' ? bag.origin : '',
    commit: typeof bag.commit === 'string' ? bag.commit : '',
  }
}

export function characterImageUrl(id: string, slot: string): string {
  return `${API}/characters/image?id=${encodeURIComponent(id)}&slot=${encodeURIComponent(slot)}`
}

export async function fetchCharacterFile(id: string, slot: string): Promise<{ file: string; mediaType: string }> {
  const bag = await apiPost('/characters/fetch', undefined, {
    params: { id, slot },
    errorLabel: '取图失败',
    requireHttpOk: false,
  })
  return {
    file: typeof bag.file === 'string' ? bag.file : '',
    mediaType: typeof bag.mediaType === 'string' ? bag.mediaType : '',
  }
}

// ── 统一素材中心 API ──

export type MaterialPackManifestView = MaterialPackManifest
export type MaterialHitView = MaterialHit
export type MaterialCollectionHitView = MaterialCollectionHit

export async function fetchMaterialPacks(): Promise<MaterialPackManifestView[]> {
  const data = await apiJson('/materials/packs')
  return Array.isArray(data.packs) ? (data.packs as MaterialPackManifestView[]) : []
}

export async function searchMaterials(params: {
  pack?: string
  query?: string
  role?: MaterialRole | ''
  category?: string
  subcategory?: string
  safe?: boolean
  limit?: number
  offset?: number
}): Promise<{ items: MaterialHitView[]; total: number; countsByPack?: Record<string, number> }> {
  const data = await apiRequest('/materials/search', {
    params: {
      pack: params.pack,
      q: params.query,
      role: params.role,
      category: params.category,
      subcategory: params.subcategory,
      safe: params.safe === true ? '1' : undefined,
      limit: params.limit,
      offset: params.offset !== undefined && params.offset > 0 ? params.offset : undefined,
    },
  })
  return {
    items: Array.isArray(data.items) ? (data.items as MaterialHitView[]) : [],
    total: typeof data.total === 'number' ? data.total : 0,
    ...(data.countsByPack !== undefined ? { countsByPack: data.countsByPack as Record<string, number> } : {}),
  }
}

export async function fetchMaterialCollections(params: {
  pack?: string
  query?: string
  limit?: number
  offset?: number
}): Promise<{ items: MaterialCollectionHitView[]; total: number }> {
  const data = await apiRequest('/materials/collections', {
    params: {
      pack: params.pack,
      q: params.query,
      limit: params.limit,
      offset: params.offset !== undefined && params.offset > 0 ? params.offset : undefined,
    },
  })
  return {
    items: Array.isArray(data.items) ? (data.items as MaterialCollectionHitView[]) : [],
    total: typeof data.total === 'number' ? data.total : 0,
  }
}

export async function fetchMaterialEntry(ref: string): Promise<MaterialHitView> {
  const data = await apiJson('/materials/entry', { ref })
  if (data.entry === undefined || data.entry === null) throw new Error(`找不到素材：${ref}`)
  return data.entry as MaterialHitView
}

export function materialImageUrl(ref: string, slot = '', size: 'thumb' | 'full' = 'thumb'): string {
  const qs = new URLSearchParams({ ref, size })
  if (slot !== '') qs.set('slot', slot)
  return `${API}/materials/image?${qs.toString()}`
}

export function materialMediaUrl(
  item: Pick<MaterialHitView, 'packId' | 'ref'>,
  media: Pick<MaterialMedia, 'slot' | 'thumb' | 'full' | 'crop'>,
  size: 'thumb' | 'full' = 'thumb',
): string {
  if (media.crop !== undefined && item.packId === 'atlas') {
    const file = size === 'full' ? media.full : (media.thumb || media.full)
    if (file !== '') {
      const qs = new URLSearchParams({ pack: item.packId, file })
      return `${API}/materials/image?${qs.toString()}`
    }
  }
  return materialImageUrl(item.ref, media.slot, size)
}

export async function materializeMaterial(body: {
  ref: string
  slot?: string
  size?: 'thumb' | 'full'
  croppedDataUrl?: string
}): Promise<{ file: string; mediaType: string; cropped?: boolean; note?: string }> {
  const bag = await apiPost('/materials/fetch', body, { errorLabel: '落盘失败' })
  if (typeof bag.file !== 'string') throw new Error('落盘失败：缺少文件路径。')
  return {
    file: bag.file,
    mediaType: typeof bag.mediaType === 'string' ? bag.mediaType : 'image/png',
    ...(typeof bag.cropped === 'boolean' ? { cropped: bag.cropped } : {}),
    ...(typeof bag.note === 'string' ? { note: bag.note } : {}),
  }
}

export async function createPersonalMaterial(body: Record<string, unknown>): Promise<MaterialHitView> {
  const bag = await apiPost('/materials/personal/entries', body, { errorLabel: '创建失败' })
  if (bag.entry === undefined) throw new Error('创建失败：缺少返回条目。')
  return bag.entry as MaterialHitView
}

export async function updatePersonalMaterial(body: Record<string, unknown>): Promise<MaterialHitView> {
  const bag = await apiPut('/materials/personal/entry', body, { errorLabel: '更新失败' })
  if (bag.entry === undefined) throw new Error('更新失败：缺少返回条目。')
  return bag.entry as MaterialHitView
}

export async function deletePersonalMaterial(id: string): Promise<void> {
  await apiDelete('/materials/personal/entry', { params: { id }, errorLabel: '删除失败' })
}

export async function savePersonalCollection(body: {
  id?: string
  name: string
  description?: string
  palette?: string
  refs: string[]
  prompt?: string
}): Promise<void> {
  await apiPost('/materials/personal/collections', body, { errorLabel: '保存组合卡失败' })
}

export async function deletePersonalCollection(id: string): Promise<void> {
  await apiDelete('/materials/personal/collections', { params: { id }, errorLabel: '删除组合卡失败' })
}

export function exportPersonalMaterialsUrl(): string {
  return `${API}/materials/personal/export`
}

export async function importPersonalMaterials(
  file: Blob,
  mode: 'merge' | 'rename' = 'merge',
): Promise<{ added: number; skipped: number; renamed: number; collectionsAdded: number }> {
  const bag = await apiPost('/materials/personal/import', file, {
    params: { mode },
    errorLabel: '导入失败',
  })
  return {
    added: typeof bag.added === 'number' ? bag.added : 0,
    skipped: typeof bag.skipped === 'number' ? bag.skipped : 0,
    renamed: typeof bag.renamed === 'number' ? bag.renamed : 0,
    collectionsAdded: typeof bag.collectionsAdded === 'number' ? bag.collectionsAdded : 0,
  }
}
