/**
 * 个人素材库（`personal`）本地可写存储。
 *
 * 目录布局（完全符合 `cwb-material-pack/v1`）：
 *   <personalDir>/pack.json
 *   <personalDir>/images/<entryId>/<slot>.<ext>
 *
 * 安全边界：
 * - `id` / `slot` 严格校验白名单字符，禁止路径穿越；
 * - 图片字节必须通过 PNG / JPEG / WebP magic bytes 校验且 ≤ 16 MB；
 * - 从相册复制图片（`fromAssetPath`）必须通过 `canReadAsset` 授权检查（与相册同根），
 *   并将文件**复制一份**到个人库目录，确保以后删相册或清理 output 目录不会断链；
 * - 写入 `pack.json` 一律采用 `tmp + rename` 原子写；遇到损坏文件自动备份为 `.corrupt.<ts>`。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { extOfMediaType, mediaTypeOf } from '../../../shared/materials/image-cache.js'
import { buildPackManifest } from '../../../shared/materials/pack-index.js'
import { formatRef, isMaterialRole } from '../../../shared/materials/types.js'
import type {
  MaterialCollection,
  MaterialEntry,
  MaterialHit,
  MaterialMedia,
  MaterialPackFile,
  MaterialPackProvider,
  MaterialRole,
} from '../../../shared/materials/types.js'
import { buildZip, readZip } from '../../../shared/materials/zip.js'
import type { ZipEntry } from '../../../shared/materials/zip.js'
import { searchWithPrefixFallback } from '../../../shared/search/fallback.js'

export const PERSONAL_PACK_ID = 'personal'
export const PERSONAL_PACK_NAME = '我的素材'

const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/
const SAFE_SLOT = /^[a-zA-Z0-9_-]{1,40}$/
const MAX_IMAGE_BYTES = 16 * 1024 * 1024
const DEFAULT_LIMIT = 40
const MAX_LIMIT = 100

export interface PersonalImageInput {
  slot: string
  label: string
  buffer: Buffer
}

export interface CreatePersonalEntryInput {
  id?: string
  role: MaterialRole
  name: string
  en?: string
  subtitle?: string
  description?: string
  taxonomy?: string[]
  tags?: string[]
  prompt?: string
  negativePrompt?: string
  adult?: boolean
  extra?: Record<string, unknown>
  images?: PersonalImageInput[]
  /** 从相册原图复制一份入库（必须经 canReadAsset 授权校验）。 */
  fromAssetPath?: string
  fromAssetSlot?: string
  fromAssetLabel?: string
}

export interface UpdatePersonalEntryPatch {
  role?: MaterialRole
  name?: string
  en?: string
  subtitle?: string
  description?: string
  taxonomy?: string[]
  tags?: string[]
  prompt?: string
  negativePrompt?: string
  adult?: boolean
  extra?: Record<string, unknown>
  /** 追加或覆盖指定槽位图片。 */
  putImages?: PersonalImageInput[]
  /** 删除指定槽位图片。 */
  removeSlots?: string[]
}

export interface ImportBundleResult {
  added: number
  skipped: number
  renamed: number
  collectionsAdded: number
}

export interface PersonalMaterialsStore extends MaterialPackProvider {
  dir: string
  canReadAsset: (filePath: string) => boolean
  createEntry: (input: CreatePersonalEntryInput) => MaterialHit
  updateEntry: (id: string, patch: UpdatePersonalEntryPatch) => MaterialHit
  deleteEntry: (id: string) => boolean
  upsertCollection: (col: Omit<MaterialCollection, 'id'> & { id?: string }) => MaterialCollection
  deleteCollection: (id: string) => boolean
  exportZip: () => Buffer
  importPackObject: (
    incoming: MaterialPackFile,
    mode?: 'merge' | 'rename',
    resolveImage?: (media: MaterialMedia) => Buffer | undefined,
  ) => ImportBundleResult
  importDirectory: (dirOrPackFile: string, mode?: 'merge' | 'rename') => ImportBundleResult
  importBundle: (buffer: Buffer, mode?: 'merge' | 'rename') => ImportBundleResult
}

export interface CreatePersonalStoreOptions {
  dir: string
  /** 校验 `fromAssetPath` 是否在相册已授权目录内。默认一律拒绝，由装配层注入 `isAuthorized`。 */
  canReadAsset?: (filePath: string) => boolean
}

function emptyPack(): MaterialPackFile {
  return {
    schema: 'cwb-material-pack/v1',
    id: PERSONAL_PACK_ID,
    name: PERSONAL_PACK_NAME,
    version: '1',
    kind: 'local',
    writable: true,
    defaultRole: 'character',
    entries: [],
    collections: [],
  }
}

function generateId(prefix: string): string {
  const ts = Date.now().toString(36)
  const rand = crypto.randomBytes(3).toString('hex')
  return `${prefix}_${ts}_${rand}`
}

function cleanStrings(list: readonly unknown[] | undefined, max = 40): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const item of list) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (trimmed === '' || out.includes(trimmed)) continue
    out.push(trimmed)
    if (out.length >= max) break
  }
  return out
}

function validateImage(buffer: Buffer): { mediaType: string; ext: string } {
  if (buffer.length < 32) throw new Error('图片内容为空或过小')
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error(`单张图片不能超过 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB`)
  const mediaType = mediaTypeOf(buffer)
  if (mediaType === undefined) throw new Error('只支持 PNG / JPEG / WebP 格式图片')
  return { mediaType, ext: extOfMediaType(mediaType) }
}

function assertSafeId(value: string, kind: 'id' | 'slot'): string {
  const trimmed = value.trim()
  const pattern = kind === 'id' ? SAFE_ID : SAFE_SLOT
  if (!pattern.test(trimmed)) {
    throw new Error(`无效的 ${kind}：「${value}」（只允许字母、数字、下划线与连字符）`)
  }
  return trimmed
}

/** 将相对路径解析到 dir 内部，防止任何 `..` 逃逸。 */
function resolveInside(rootDir: string, relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.includes('..')) {
    throw new Error(`非法路径：${relativePath}`)
  }
  const full = path.resolve(rootDir, normalized)
  const base = path.resolve(rootDir)
  if (full !== base && !full.startsWith(`${base}${path.sep}`)) {
    throw new Error(`路径越界：${relativePath}`)
  }
  return full
}

function buildHaystack(entry: MaterialEntry): string {
  return [
    entry.id,
    entry.name,
    entry.en ?? '',
    entry.subtitle ?? '',
    entry.description ?? '',
    entry.prompt ?? '',
    entry.negativePrompt ?? '',
    ...entry.taxonomy,
    ...entry.tags,
  ].join(' ').toLowerCase()
}

export function createPersonalMaterialsStore(options: CreatePersonalStoreOptions): PersonalMaterialsStore {
  const { dir } = options
  const canReadAsset = options.canReadAsset ?? (() => false)
  const packFile = path.join(dir, 'pack.json')

  let cached: MaterialPackFile | null = null
  let stamp = ''

  const stampOf = (): string => {
    try {
      const stat = fs.statSync(packFile)
      return `${stat.mtimeMs}:${stat.size}`
    } catch {
      return 'missing'
    }
  }

  const readPack = (): MaterialPackFile => {
    const now = stampOf()
    if (cached !== null && now === stamp) return cached
    if (!fs.existsSync(packFile)) {
      cached = emptyPack()
      stamp = now
      return cached
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(packFile, 'utf8')) as MaterialPackFile
      if (parsed.schema !== 'cwb-material-pack/v1' || !Array.isArray(parsed.entries)) {
        throw new Error('schema mismatch')
      }
      cached = {
        ...emptyPack(),
        ...parsed,
        id: PERSONAL_PACK_ID,
        name: PERSONAL_PACK_NAME,
        kind: 'local',
        writable: true,
        entries: parsed.entries,
        collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      }
      stamp = now
      return cached
    } catch {
      // 损坏的 pack.json 自动备份，绝不静默覆盖抹掉用户数据
      try {
        fs.copyFileSync(packFile, `${packFile}.corrupt.${Date.now()}`)
      } catch {
        // 备份失败也不崩
      }
      cached = emptyPack()
      stamp = now
      return cached
    }
  }

  const writePack = (pack: MaterialPackFile): void => {
    fs.mkdirSync(dir, { recursive: true })
    const tmp = `${packFile}.${process.pid}.tmp`
    fs.writeFileSync(tmp, `${JSON.stringify(pack, null, 2)}\n`, 'utf8')
    fs.renameSync(tmp, packFile)
    cached = pack
    stamp = stampOf()
  }

  const writeSlotImage = (entryId: string, slotRaw: string, labelRaw: string, buffer: Buffer): MaterialMedia => {
    const slot = assertSafeId(slotRaw || 'main', 'slot')
    const { ext } = validateImage(buffer)
    const rel = `images/${entryId}/${slot}.${ext}`
    const target = resolveInside(dir, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    // 若同槽位之前是其它扩展名，先清掉避免孤儿文件
    for (const oldExt of ['png', 'jpg', 'webp']) {
      if (oldExt === ext) continue
      const stale = resolveInside(dir, `images/${entryId}/${slot}.${oldExt}`)
      if (fs.existsSync(stale)) {
        try { fs.unlinkSync(stale) } catch { /* ignore */ }
      }
    }
    const tmp = `${target}.${process.pid}.tmp`
    fs.writeFileSync(tmp, buffer)
    fs.renameSync(tmp, target)
    return {
      slot,
      label: labelRaw.trim() || slot,
      thumb: rel,
      full: rel,
    }
  }

  const toHit = (entry: MaterialEntry): MaterialHit => ({
    ...entry,
    packId: PERSONAL_PACK_ID,
    packName: PERSONAL_PACK_NAME,
    ref: formatRef(PERSONAL_PACK_ID, entry.id),
  })

  const findMedia = (entry: MaterialEntry, slot: string): MaterialMedia | undefined => {
    if (slot !== '') {
      const exact = entry.media.find(m => m.slot === slot)
      if (exact !== undefined) return exact
    }
    return entry.media.find(m => m.slot === 'main') ?? entry.media[0]
  }

  const importPackObject = (
    incoming: MaterialPackFile,
    mode: 'merge' | 'rename' = 'merge',
    resolveImage?: (media: MaterialMedia) => Buffer | undefined,
  ): ImportBundleResult => {
    if (incoming.schema !== 'cwb-material-pack/v1' || !Array.isArray(incoming.entries)) {
      throw new Error('素材包格式不对（期望 cwb-material-pack/v1）')
    }

    const current = readPack()
    const existingIds = new Set(current.entries.map(e => e.id))
    const addedEntries: MaterialEntry[] = []
    const idRemap = new Map<string, string>()
    let added = 0
    let skipped = 0
    let renamed = 0

    for (const raw of incoming.entries) {
      if (typeof raw.name !== 'string' || raw.name.trim() === '') continue
      const rawId = typeof raw.id === 'string' && SAFE_ID.test(raw.id) ? raw.id : generateId('p')
      let finalId = rawId
      if (existingIds.has(finalId)) {
        if (mode === 'merge') {
          skipped += 1
          continue
        }
        finalId = generateId('p')
        renamed += 1
      }
      existingIds.add(finalId)
      idRemap.set(rawId, finalId)

      const media: MaterialMedia[] = []
      if (resolveImage !== undefined) {
        for (const m of Array.isArray(raw.media) ? raw.media : []) {
          const imgBuf = resolveImage(m)
          if (imgBuf === undefined) continue
          const written = writeSlotImage(finalId, m.slot || 'main', m.label || m.slot || '主图', imgBuf)
          media.push(written)
        }
      }

      const role: MaterialRole = isMaterialRole(raw.role) ? raw.role : 'other'
      const taxonomy = cleanStrings(raw.taxonomy, 2)
      if (taxonomy.length === 0) taxonomy.push('导入素材')

      addedEntries.push({
        id: finalId,
        role,
        name: raw.name.trim(),
        ...(typeof raw.en === 'string' && raw.en.trim() !== '' ? { en: raw.en.trim() } : {}),
        ...(typeof raw.subtitle === 'string' && raw.subtitle.trim() !== '' ? { subtitle: raw.subtitle.trim() } : {}),
        ...(typeof raw.description === 'string' && raw.description.trim() !== '' ? { description: raw.description.trim() } : {}),
        taxonomy,
        tags: cleanStrings(raw.tags, 40),
        ...(typeof raw.prompt === 'string' && raw.prompt.trim() !== '' ? { prompt: raw.prompt.trim() } : {}),
        ...(typeof raw.negativePrompt === 'string' && raw.negativePrompt.trim() !== '' ? { negativePrompt: raw.negativePrompt.trim() } : {}),
        ...(raw.adult === true ? { adult: true } : {}),
        media,
        extra: {
          ...(raw.extra ?? {}),
          importedAt: new Date().toISOString(),
        },
      })
      added += 1
    }

    const existingColIds = new Set((current.collections ?? []).map(c => c.id))
    const addedCols: MaterialCollection[] = []
    for (const rawCol of Array.isArray(incoming.collections) ? incoming.collections : []) {
      if (typeof rawCol.name !== 'string' || rawCol.name.trim() === '') continue
      let colId = typeof rawCol.id === 'string' && SAFE_ID.test(rawCol.id) ? rawCol.id : generateId('col')
      if (existingColIds.has(colId)) {
        if (mode === 'merge') continue
        colId = generateId('col')
      }
      existingColIds.add(colId)
      const refs = cleanStrings(rawCol.refs, 64).map(ref => {
        if (ref.startsWith(`${PERSONAL_PACK_ID}:`)) {
          const oldId = ref.slice(PERSONAL_PACK_ID.length + 1)
          const mapped = idRemap.get(oldId)
          if (mapped !== undefined) return `${PERSONAL_PACK_ID}:${mapped}`
        }
        return ref
      })
      addedCols.push({
        id: colId,
        name: rawCol.name.trim(),
        ...(typeof rawCol.description === 'string' && rawCol.description.trim() !== '' ? { description: rawCol.description.trim() } : {}),
        ...(typeof rawCol.palette === 'string' && rawCol.palette.trim() !== '' ? { palette: rawCol.palette.trim() } : {}),
        refs,
        ...(typeof rawCol.prompt === 'string' && rawCol.prompt.trim() !== '' ? { prompt: rawCol.prompt.trim() } : {}),
      })
    }

    if (addedEntries.length > 0 || addedCols.length > 0) {
      writePack({
        ...current,
        entries: [...addedEntries, ...current.entries],
        collections: [...addedCols, ...(current.collections ?? [])],
      })
    }

    return { added, skipped, renamed, collectionsAdded: addedCols.length }
  }

  return {
    id: PERSONAL_PACK_ID,
    dir,
    canReadAsset,

    manifest: () => buildPackManifest(readPack()),

    search: searchOpts => {
      const pack = readPack()
      const query = (searchOpts.query ?? '').trim().toLowerCase()
      const role = searchOpts.role ?? ''
      const category = (searchOpts.category ?? '').trim()
      const subcategory = (searchOpts.subcategory ?? '').trim()
      const onlySafe = searchOpts.onlySafe === true
      const limit = Math.min(Math.max(Number(searchOpts.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT)
      const offset = Math.max(Number(searchOpts.offset ?? 0) || 0, 0)

      const filterWith = (raw: string): MaterialEntry[] => {
        const terms = raw.trim() === '' ? [] : raw.trim().toLowerCase().split(/\s+/).filter(Boolean)
        const list: MaterialEntry[] = []
        for (const entry of pack.entries) {
          if (onlySafe && entry.adult === true) continue
          if (role !== '' && entry.role !== role) continue
          if (category !== '' && entry.taxonomy[0] !== category) continue
          if (subcategory !== '' && entry.taxonomy[1] !== subcategory) continue
          if (terms.length > 0) {
            const hay = buildHaystack(entry)
            if (!terms.every(term => hay.includes(term))) continue
          }
          list.push(entry)
        }
        return list
      }

      const outcome = searchWithPrefixFallback(query, filterWith)
      return {
        total: outcome.list.length,
        items: outcome.list.slice(offset, offset + limit).map(toHit),
        usedQuery: outcome.usedQuery,
        fellBack: outcome.fellBack,
        droppedTail: outcome.droppedTail,
      }
    },

    get: id => readPack().entries.find(entry => entry.id === id),

    collections: query => {
      const list = readPack().collections ?? []
      const trimmed = (query ?? '').trim().toLowerCase()
      if (trimmed === '') return list
      const terms = trimmed.split(/\s+/).filter(Boolean)
      return list.filter(col => {
        const hay = `${col.id} ${col.name} ${col.description ?? ''} ${col.palette ?? ''} ${col.prompt ?? ''}`.toLowerCase()
        return terms.every(term => hay.includes(term))
      })
    },

    fetchImage: async (id, slot) => {
      const entry = readPack().entries.find(item => item.id === id)
      if (entry === undefined) throw new Error(`个人素材库没有：${id}`)
      const media = findMedia(entry, slot)
      if (media === undefined) throw new Error(`素材 ${id} 没有图片`)
      const file = resolveInside(dir, media.full)
      const buffer = fs.readFileSync(file)
      const mediaType = mediaTypeOf(buffer)
      if (mediaType === undefined) throw new Error(`本地素材图片损坏：${media.full}`)
      return { buffer, mediaType, from: 'local' }
    },

    materialize: async (id, slot, _size, uploadsDir) => {
      const entry = readPack().entries.find(item => item.id === id)
      if (entry === undefined) throw new Error(`个人素材库没有：${id}`)
      const media = findMedia(entry, slot)
      if (media === undefined) throw new Error(`素材 ${id} 没有图片`)
      const src = resolveInside(dir, media.full)
      const buffer = fs.readFileSync(src)
      const { mediaType, ext } = validateImage(buffer)
      const outDir = path.join(uploadsDir, PERSONAL_PACK_ID)
      fs.mkdirSync(outDir, { recursive: true })
      const safeSlot = assertSafeId(media.slot, 'slot')
      const target = path.join(outDir, `${entry.id}_${safeSlot}.${ext}`)
      const tmp = `${target}.${process.pid}.tmp`
      fs.writeFileSync(tmp, buffer)
      fs.renameSync(tmp, target)
      return { file: target, mediaType }
    },

    createEntry: input => {
      const pack = readPack()
      const name = input.name.trim()
      if (name === '') throw new Error('素材名称不能为空')
      if (!isMaterialRole(input.role)) throw new Error(`无效的素材角色：${String(input.role)}`)

      const id = input.id !== undefined && input.id.trim() !== ''
        ? assertSafeId(input.id, 'id')
        : generateId('p')
      if (pack.entries.some(item => item.id === id)) {
        throw new Error(`已存在同 id 素材：${id}`)
      }

      const media: MaterialMedia[] = []
      const extra: Record<string, unknown> = {
        ...(input.extra ?? {}),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }

      // 相册复制入库：强制授权根校验，复制一份脱离原相册生命周期
      if (input.fromAssetPath !== undefined && input.fromAssetPath.trim() !== '') {
        const assetPath = input.fromAssetPath.trim()
        if (!canReadAsset(assetPath)) {
          throw new Error('来源图片不在授权目录范围内，拒绝读取。')
        }
        if (!fs.existsSync(assetPath)) throw new Error('来源图片不存在')
        const buf = fs.readFileSync(assetPath)
        const item = writeSlotImage(id, input.fromAssetSlot ?? 'main', input.fromAssetLabel ?? '主图', buf)
        media.push(item)
        extra.sourceAsset = assetPath
      }

      for (const img of input.images ?? []) {
        const written = writeSlotImage(id, img.slot, img.label, img.buffer)
        const existingIdx = media.findIndex(m => m.slot === written.slot)
        if (existingIdx >= 0) media[existingIdx] = written
        else media.push(written)
      }

      const taxonomy = cleanStrings(input.taxonomy, 2)
      if (taxonomy.length === 0) taxonomy.push('默认分类')

      const entry: MaterialEntry = {
        id,
        role: input.role,
        name,
        ...(input.en !== undefined && input.en.trim() !== '' ? { en: input.en.trim() } : {}),
        ...(input.subtitle !== undefined && input.subtitle.trim() !== '' ? { subtitle: input.subtitle.trim() } : {}),
        ...(input.description !== undefined && input.description.trim() !== '' ? { description: input.description.trim() } : {}),
        taxonomy,
        tags: cleanStrings(input.tags, 40),
        ...(input.prompt !== undefined && input.prompt.trim() !== '' ? { prompt: input.prompt.trim() } : {}),
        ...(input.negativePrompt !== undefined && input.negativePrompt.trim() !== '' ? { negativePrompt: input.negativePrompt.trim() } : {}),
        ...(input.adult === true ? { adult: true } : {}),
        media,
        extra,
      }

      // 新建条目置顶（最近收藏/创建的排最前）
      const next: MaterialPackFile = {
        ...pack,
        entries: [entry, ...pack.entries],
      }
      writePack(next)
      return toHit(entry)
    },

    updateEntry: (id, patch) => {
      const pack = readPack()
      const idx = pack.entries.findIndex(item => item.id === id)
      if (idx < 0) throw new Error(`找不到要编辑的个人素材：${id}`)
      const current = pack.entries[idx]!

      const nextName = patch.name !== undefined ? patch.name.trim() : current.name
      if (nextName === '') throw new Error('素材名称不能为空')
      const nextRole = patch.role !== undefined ? patch.role : current.role
      if (!isMaterialRole(nextRole)) throw new Error(`无效的素材角色：${String(nextRole)}`)

      let nextMedia = [...current.media]
      for (const removeSlot of patch.removeSlots ?? []) {
        const found = nextMedia.find(m => m.slot === removeSlot)
        if (found !== undefined) {
          try {
            fs.unlinkSync(resolveInside(dir, found.full))
          } catch {
            // 忽略已缺失的文件
          }
          nextMedia = nextMedia.filter(m => m.slot !== removeSlot)
        }
      }
      for (const img of patch.putImages ?? []) {
        const written = writeSlotImage(current.id, img.slot, img.label, img.buffer)
        const existingIdx = nextMedia.findIndex(m => m.slot === written.slot)
        if (existingIdx >= 0) nextMedia[existingIdx] = written
        else nextMedia.push(written)
      }

      const nextTaxonomy = patch.taxonomy !== undefined
        ? (cleanStrings(patch.taxonomy, 2).length > 0 ? cleanStrings(patch.taxonomy, 2) : ['默认分类'])
        : current.taxonomy

      const pickOptional = (patched: string | undefined, prev: string | undefined): string | undefined => {
        if (patched === undefined) return prev
        const trimmed = patched.trim()
        return trimmed === '' ? undefined : trimmed
      }

      const en = pickOptional(patch.en, current.en)
      const subtitle = pickOptional(patch.subtitle, current.subtitle)
      const description = pickOptional(patch.description, current.description)
      const prompt = pickOptional(patch.prompt, current.prompt)
      const negativePrompt = pickOptional(patch.negativePrompt, current.negativePrompt)
      const adult = patch.adult !== undefined ? patch.adult : current.adult

      const updated: MaterialEntry = {
        id: current.id,
        role: nextRole,
        name: nextName,
        ...(en === undefined ? {} : { en }),
        ...(subtitle === undefined ? {} : { subtitle }),
        ...(description === undefined ? {} : { description }),
        taxonomy: nextTaxonomy,
        tags: patch.tags !== undefined ? cleanStrings(patch.tags, 40) : current.tags,
        ...(prompt === undefined ? {} : { prompt }),
        ...(negativePrompt === undefined ? {} : { negativePrompt }),
        ...(adult === true ? { adult: true } : {}),
        media: nextMedia,
        extra: {
          ...(current.extra ?? {}),
          ...(patch.extra ?? {}),
          updatedAt: new Date().toISOString(),
        },
      }

      const nextEntries = [...pack.entries]
      nextEntries[idx] = updated
      writePack({ ...pack, entries: nextEntries })
      return toHit(updated)
    },

    deleteEntry: id => {
      const pack = readPack()
      const idx = pack.entries.findIndex(item => item.id === id)
      if (idx < 0) return false
      const target = pack.entries[idx]!
      const nextEntries = pack.entries.filter(item => item.id !== id)
      writePack({ ...pack, entries: nextEntries })
      // 清理图片子目录，不留孤儿文件
      try {
        const imgDir = resolveInside(dir, `images/${target.id}`)
        fs.rmSync(imgDir, { recursive: true, force: true })
      } catch {
        // 清理失败不影响已删除记录
      }
      return true
    },

    upsertCollection: col => {
      const pack = readPack()
      const name = col.name.trim()
      if (name === '') throw new Error('组合卡名称不能为空')
      const id = col.id !== undefined && col.id.trim() !== '' ? assertSafeId(col.id, 'id') : generateId('col')
      const refs = cleanStrings(col.refs, 64)
      const nextCol: MaterialCollection = {
        id,
        name,
        ...(col.description !== undefined && col.description.trim() !== '' ? { description: col.description.trim() } : {}),
        ...(col.palette !== undefined && col.palette.trim() !== '' ? { palette: col.palette.trim() } : {}),
        refs,
        ...(col.prompt !== undefined && col.prompt.trim() !== '' ? { prompt: col.prompt.trim() } : {}),
      }
      const list = [...(pack.collections ?? [])]
      const idx = list.findIndex(c => c.id === id)
      if (idx >= 0) list[idx] = nextCol
      else list.unshift(nextCol)
      writePack({ ...pack, collections: list })
      return nextCol
    },

    deleteCollection: id => {
      const pack = readPack()
      const list = pack.collections ?? []
      if (!list.some(c => c.id === id)) return false
      writePack({ ...pack, collections: list.filter(c => c.id !== id) })
      return true
    },

    exportZip: () => {
      const pack = readPack()
      const files: ZipEntry[] = [
        { name: 'pack.json', data: Buffer.from(`${JSON.stringify(pack, null, 2)}\n`, 'utf8') },
      ]
      const seen = new Set<string>()
      for (const entry of pack.entries) {
        for (const media of entry.media) {
          if (seen.has(media.full)) continue
          seen.add(media.full)
          try {
            const fullPath = resolveInside(dir, media.full)
            if (fs.existsSync(fullPath)) {
              files.push({ name: media.full.replace(/\\/g, '/'), data: fs.readFileSync(fullPath) })
            }
          } catch {
            // 缺失单张图不阻断整包导出
          }
        }
      }
      return buildZip(files)
    },

    importPackObject,

    importDirectory: (dirOrPackFile, mode = 'merge') => {
      const target = path.resolve(dirOrPackFile)
      if (!fs.existsSync(target)) throw new Error(`素材包目录或文件不存在：${dirOrPackFile}`)
      const stat = fs.statSync(target)
      const packJsonPath = stat.isDirectory() ? path.join(target, 'pack.json') : target
      const packDir = path.dirname(packJsonPath)
      if (!fs.existsSync(packJsonPath)) throw new Error(`目录里找不到 pack.json：${packDir}`)
      const incoming = JSON.parse(fs.readFileSync(packJsonPath, 'utf8')) as MaterialPackFile
      return importPackObject(incoming, mode, media => {
        const rel = media.full || media.thumb
        if (typeof rel !== 'string' || rel.trim() === '') return undefined
        const resolved = resolveInside(packDir, rel)
        return fs.existsSync(resolved) ? fs.readFileSync(resolved) : undefined
      })
    },

    importBundle: (buffer, mode = 'merge') => {
      let incoming: MaterialPackFile
      const imageMap = new Map<string, Buffer>()

      // 识别 ZIP（PK\x03\x04）还是裸 JSON
      const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b
      if (isZip) {
        const entries = readZip(buffer)
        const manifestFile = entries.find(e => e.name === 'pack.json' || e.name.endsWith('/pack.json'))
        if (manifestFile === undefined) throw new Error('ZIP 里找不到 pack.json')
        const prefix = manifestFile.name === 'pack.json' ? '' : manifestFile.name.slice(0, -'pack.json'.length)
        incoming = JSON.parse(manifestFile.data.toString('utf8')) as MaterialPackFile
        for (const file of entries) {
          if (file === manifestFile) continue
          const rel = prefix !== '' && file.name.startsWith(prefix) ? file.name.slice(prefix.length) : file.name
          imageMap.set(rel, file.data)
        }
      } else {
        incoming = JSON.parse(buffer.toString('utf8')) as MaterialPackFile
      }

      return importPackObject(incoming, mode, media => imageMap.get(media.full) ?? imageMap.get(media.thumb))
    },

    invalidate: () => {
      cached = null
      stamp = ''
    },
  }
}
