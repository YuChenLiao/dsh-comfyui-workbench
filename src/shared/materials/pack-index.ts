/**
 * 通用只读素材包索引（读取 `cwb-material-pack/v1` 标准 JSON）。
 *
 * - 支持 `mtimeMs:size` 自动热重载（重跑导入脚本立即生效，无需重启）
 * - 预构建每条目的小写检索串，7,000+ 词条线性过滤毫秒级
 * - 支持 1~2 级 taxonomy 过滤、语义角色筛选、`onlySafe`、前缀砍尾回退与组合卡检索
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { searchWithPrefixFallback } from '../search/fallback.js'
import { extOfMediaType, mediaTypeOf } from './image-cache.js'
import { scoreMaterialMatch, validateMaterialPackData } from './registry.js'
import { formatRef } from './types.js'
import type {
  MaterialCollection,
  MaterialEntry,
  MaterialHit,
  MaterialPackFile,
  MaterialPackManifest,
  MaterialPackProvider,
  MaterialSearchOptions,
  MaterialSearchResult,
  TaxonomyFacet,
} from './types.js'

const DEFAULT_LIMIT = 40
const MAX_LIMIT = 100

/** 沿路径向上找随包 `data/<packDir>/pack.json`（源码 `src/` 与产物 `lib/` 层数不同）。 */
export function bundledPackPath(packDir: string, fromUrl: string = import.meta.url, fileName = 'pack.json'): string {
  let dir = path.dirname(fileURLToPath(fromUrl))
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'data'))) {
      return path.join(dir, 'data', packDir, fileName)
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return path.join(path.dirname(fileURLToPath(fromUrl)), '..', '..', '..', 'data', packDir, fileName)
}

export interface PackIndex {
  packFile: () => MaterialPackFile
  manifest: () => MaterialPackManifest
  search: (options: Omit<MaterialSearchOptions, 'pack'>) => MaterialSearchResult
  get: (id: string) => MaterialEntry | undefined
  collections: (query?: string) => MaterialCollection[]
  invalidate: () => void
}

export interface CreatePackIndexOptions {
  /** 插件数据目录（优先读 `<dataDir>/<packDir>/pack.json`，回退随包文件）。 */
  dataDir: string
  /** 子目录名（如 `'atlas'`）。 */
  packDir: string
  /** 随包文件路径（省略时自动按 `packDir` 探测）。 */
  bundledFile?: string
  /** 文件名，默认 `'pack.json'`。 */
  fileName?: string
}

function buildHaystack(entry: MaterialEntry): string {
  const parts: string[] = [
    entry.id,
    entry.name,
    entry.en ?? '',
    entry.subtitle ?? '',
    entry.description ?? '',
    entry.prompt ?? '',
    ...entry.taxonomy,
    ...entry.tags,
  ]
  return parts.join(' ').toLowerCase()
}

/** 构造 1~2 级分类统计树。 */
export function buildTaxonomyFacets(entries: readonly MaterialEntry[]): TaxonomyFacet[] {
  const map = new Map<string, { count: number; children: Map<string, number> }>()
  for (const entry of entries) {
    const first = entry.taxonomy[0]
    if (first === undefined || first === '') continue
    let node = map.get(first)
    if (node === undefined) {
      node = { count: 0, children: new Map() }
      map.set(first, node)
    }
    node.count += 1
    const second = entry.taxonomy[1]
    if (second !== undefined && second !== '') {
      node.children.set(second, (node.children.get(second) ?? 0) + 1)
    }
  }
  const facets: TaxonomyFacet[] = []
  for (const [name, node] of map.entries()) {
    const children: Record<string, number> = {}
    for (const [sub, cnt] of node.children.entries()) children[sub] = cnt
    facets.push({
      name,
      count: node.count,
      ...(Object.keys(children).length > 0 ? { children } : {}),
    })
  }
  return facets
}

/** 按条目列表构造标准 manifest（只读包与个人库均可复用）。 */
export function buildPackManifest(pack: MaterialPackFile): MaterialPackManifest {
  let adultCount = 0
  const roles: Record<string, number> = {}
  for (const entry of pack.entries) {
    if (entry.adult === true) adultCount += 1
    roles[entry.role] = (roles[entry.role] ?? 0) + 1
  }
  return {
    id: pack.id,
    name: pack.name,
    version: pack.version,
    kind: pack.kind,
    writable: pack.writable === true,
    defaultRole: pack.defaultRole,
    ...(pack.license === undefined ? {} : { license: pack.license }),
    ...(pack.attribution === undefined ? {} : { attribution: pack.attribution }),
    ...(pack.source === undefined ? {} : { source: pack.source }),
    ...(pack.origin === undefined ? {} : { origin: pack.origin }),
    count: pack.entries.length,
    adultCount,
    safeCount: pack.entries.length - adultCount,
    collectionCount: pack.collections?.length ?? 0,
    facets: buildTaxonomyFacets(pack.entries),
    roles,
  }
}

export function createPackIndex(options: CreatePackIndexOptions): PackIndex {
  const fileName = options.fileName ?? 'pack.json'
  const bundled = options.bundledFile ?? bundledPackPath(options.packDir, import.meta.url, fileName)

  let loaded: MaterialPackFile | null = null
  let byId = new Map<string, MaterialEntry>()
  let haystacks = new Map<string, string>()
  let cachedManifest: MaterialPackManifest | null = null
  let stamp = ''

  const fileOf = (): string => {
    const own = path.join(options.dataDir, options.packDir, fileName)
    return fs.existsSync(own) ? own : bundled
  }

  const stampOf = (): string => {
    try {
      const stat = fs.statSync(fileOf())
      return `${stat.mtimeMs}:${stat.size}`
    } catch {
      return '-'
    }
  }

  const reset = (): void => {
    loaded = null
    byId = new Map()
    haystacks = new Map()
    cachedManifest = null
  }

  const ensure = (): MaterialPackFile => {
    const now = stampOf()
    if (now !== stamp) {
      stamp = now
      reset()
    }
    if (loaded === null) {
      const file = fileOf()
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as MaterialPackFile
      if (parsed.schema !== 'cwb-material-pack/v1' || !Array.isArray(parsed.entries)) {
        throw new Error(`素材包格式不对（期望 cwb-material-pack/v1）：${file}`)
      }
      // 读取时无损补全精简包省略的冗余字段（prompt ??= en，thumb ||= full）
      for (const entry of parsed.entries) {
        if (entry.prompt === undefined && entry.en !== undefined && entry.en !== '') {
          entry.prompt = entry.en
        }
        if (Array.isArray(entry.media)) {
          for (const media of entry.media) {
            if (typeof media.thumb !== 'string' || media.thumb === '') {
              media.thumb = media.full
            }
          }
        }
      }
      loaded = parsed
      for (const entry of parsed.entries) {
        byId.set(entry.id, entry)
        haystacks.set(entry.id, buildHaystack(entry))
      }
    }
    return loaded
  }

  const toHit = (pack: MaterialPackFile, entry: MaterialEntry): MaterialHit => ({
    ...entry,
    packId: pack.id,
    packName: pack.name,
    ref: formatRef(pack.id, entry.id),
  })

  return {
    packFile: () => ensure(),
    manifest: () => {
      const pack = ensure()
      if (cachedManifest === null) cachedManifest = buildPackManifest(pack)
      return cachedManifest
    },
    search: searchOpts => {
      const pack = ensure()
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
            const hay = haystacks.get(entry.id) ?? ''
            if (!terms.every(term => hay.includes(term))) continue
          }
          list.push(entry)
        }
        return list
      }

      const outcome = searchWithPrefixFallback(query, filterWith)
      const usedTerms = outcome.usedQuery.trim() === ''
        ? []
        : outcome.usedQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
      const ranked = usedTerms.length > 0
        ? [...outcome.list].sort((a, b) => scoreMaterialMatch(b, usedTerms) - scoreMaterialMatch(a, usedTerms))
        : outcome.list
      return {
        total: ranked.length,
        items: ranked.slice(offset, offset + limit).map(entry => toHit(pack, entry)),
        usedQuery: outcome.usedQuery,
        fellBack: outcome.fellBack,
        droppedTail: outcome.droppedTail,
      }
    },
    get: id => {
      ensure()
      return byId.get(id)
    },
    collections: query => {
      const pack = ensure()
      const list = pack.collections ?? []
      const trimmed = (query ?? '').trim().toLowerCase()
      if (trimmed === '') return list
      const terms = trimmed.split(/\s+/).filter(Boolean)
      return list.filter(col => {
        const hay = `${col.id} ${col.name} ${col.description ?? ''} ${col.palette ?? ''} ${col.prompt ?? ''}`.toLowerCase()
        return terms.every(term => hay.includes(term))
      })
    },
    invalidate: () => {
      reset()
      stamp = ''
    },
  }
}

const LOCAL_MAX_IMAGE_BYTES = 16 * 1024 * 1024

function resolvePackInside(rootDir: string, relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/')
  if (normalized === '' || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.includes('..')) {
    throw new Error(`非法素材路径：${relativePath}`)
  }
  const full = path.resolve(rootDir, normalized)
  const base = path.resolve(rootDir)
  if (full !== base && !full.startsWith(`${base}${path.sep}`)) {
    throw new Error(`素材路径越界：${relativePath}`)
  }
  return full
}

function readLocalPackImage(rootDir: string, relativePath: string): { buffer: Buffer; mediaType: string; ext: string } {
  const full = resolvePackInside(rootDir, relativePath)
  if (!fs.existsSync(full)) throw new Error(`素材图片不存在：${relativePath}`)
  const buffer = fs.readFileSync(full)
  if (buffer.length < 32) throw new Error(`素材图片内容过小：${relativePath}`)
  if (buffer.length > LOCAL_MAX_IMAGE_BYTES) throw new Error(`素材图片超过 ${LOCAL_MAX_IMAGE_BYTES / 1024 / 1024} MB 上限`)
  const mediaType = mediaTypeOf(buffer)
  if (mediaType === undefined) throw new Error(`只支持 PNG / JPEG / WebP 图片：${relativePath}`)
  return { buffer, mediaType, ext: extOfMediaType(mediaType) }
}

/**
 * 从外挂本地目录（内含标准 `cwb-material-pack/v1` `pack.json` + 可选图片）挂载只读素材包。
 */
export function createLocalMaterialPack(options: { dir: string }): MaterialPackProvider {
  const dir = path.resolve(options.dir)
  const packJsonPath = path.join(dir, 'pack.json')
  if (!fs.existsSync(packJsonPath)) {
    throw new Error(`自定义素材包目录缺少 pack.json：${dir}`)
  }
  const initial = validateMaterialPackData(JSON.parse(fs.readFileSync(packJsonPath, 'utf8')))
  const index = createPackIndex({ dataDir: dir, packDir: '.', bundledFile: packJsonPath })

  const findMedia = (entry: MaterialEntry, slot: string): MaterialEntry['media'][number] | undefined => {
    if (slot !== '') {
      const exact = entry.media.find(m => m.slot === slot)
      if (exact !== undefined) return exact
    }
    return entry.media.find(m => m.slot === 'main') ?? entry.media[0]
  }

  return {
    id: initial.id,
    manifest: () => ({ ...index.manifest(), kind: 'local', writable: false }),
    search: opts => index.search(opts),
    get: id => index.get(id),
    collections: query => index.collections(query),
    fetchImage: async (id, slot, size) => {
      const entry = index.get(id)
      if (entry === undefined) throw new Error(`素材包 ${initial.id} 没有：${id}`)
      const media = findMedia(entry, slot)
      if (media === undefined) throw new Error(`素材 ${id} 没有图片`)
      const rel = size === 'thumb' && media.thumb !== '' ? media.thumb : media.full
      const { buffer, mediaType } = readLocalPackImage(dir, rel)
      return { buffer, mediaType, from: 'local' }
    },
    fetchFile: async relativePath => {
      const { buffer, mediaType } = readLocalPackImage(dir, relativePath)
      return { buffer, mediaType, from: 'local' }
    },
    materialize: async (id, slot, size, uploadsDir) => {
      const entry = index.get(id)
      if (entry === undefined) throw new Error(`素材包 ${initial.id} 没有：${id}`)
      const media = findMedia(entry, slot)
      if (media === undefined) throw new Error(`素材 ${id} 没有图片`)
      const rel = size === 'thumb' && media.thumb !== '' ? media.thumb : media.full
      const { buffer, mediaType, ext } = readLocalPackImage(dir, rel)
      const outDir = path.join(uploadsDir, initial.id)
      fs.mkdirSync(outDir, { recursive: true })
      const safeSlot = media.slot.replace(/[^a-zA-Z0-9_-]/g, '_') || 'main'
      const safeId = entry.id.replace(/[^a-zA-Z0-9_-]/g, '_')
      const target = path.join(outDir, `${safeId}_${safeSlot}.${ext}`)
      const tmp = `${target}.${process.pid}.tmp`
      fs.writeFileSync(tmp, buffer)
      fs.renameSync(tmp, target)
      return { file: target, mediaType }
    },
    invalidate: () => index.invalidate(),
  }
}

/** 发现一组外挂目录中所有包含 `pack.json` 的包目录（目录本身有 `pack.json`，或直接子目录里有）。 */
export function scanCustomMaterialPackDirs(roots: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (dirPath: string): void => {
    const resolved = path.resolve(dirPath)
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved
    if (seen.has(key)) return
    seen.add(key)
    out.push(resolved)
  }
  for (const raw of roots) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const abs = path.resolve(raw.trim())
    if (!fs.existsSync(abs)) continue
    let stat: fs.Stats
    try {
      stat = fs.statSync(abs)
    } catch {
      continue
    }
    if (!stat.isDirectory()) continue
    if (fs.existsSync(path.join(abs, 'pack.json'))) {
      push(abs)
      continue
    }
    try {
      for (const child of fs.readdirSync(abs, { withFileTypes: true })) {
        if (!child.isDirectory()) continue
        const sub = path.join(abs, child.name)
        if (fs.existsSync(path.join(sub, 'pack.json'))) push(sub)
      }
    } catch {
      // 忽略不可读目录
    }
  }
  return out
}
