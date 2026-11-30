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
import { scoreMaterialMatch } from './registry.js'
import { formatRef } from './types.js'
import type {
  MaterialCollection,
  MaterialEntry,
  MaterialHit,
  MaterialPackFile,
  MaterialPackManifest,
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
