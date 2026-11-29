/**
 * 运行时素材注册表（`MaterialRegistry`）。
 *
 * 挂在共享 `Runtime` 上：
 * - 各组件 entry（`materials` / `poses` / `costumes` / `characters`）按任意顺序注册或反注册；
 * - 面板、HTTP 路由、`comfyui_material`、`comfyui_compose` 全部只面向这一套接口，不直接耦合具体库。
 */
import { formatRef, parseRef } from './types.js'
import type {
  MaterialCollectionHit,
  MaterialHit,
  MaterialPackManifest,
  MaterialPackProvider,
  MaterialRegistry,
  MaterialSearchOptions,
  MaterialSearchResult,
} from './types.js'

const DEFAULT_LIMIT = 40
const MAX_LIMIT = 100

/** 默认子库展示顺序：个人素材与图鉴优先，其次衣装/姿势/角色，其余按 id 排序。 */
const PACK_ORDER = ['personal', 'atlas', 'costumes-real', 'costumes-anime', 'poses', 'characters']

function packRank(id: string): number {
  const idx = PACK_ORDER.indexOf(id)
  return idx >= 0 ? idx : PACK_ORDER.length
}

export function createMaterialRegistry(): MaterialRegistry {
  const packs = new Map<string, MaterialPackProvider>()

  const orderedProviders = (): MaterialPackProvider[] =>
    [...packs.values()].sort((a, b) => packRank(a.id) - packRank(b.id) || a.id.localeCompare(b.id))

  const getEntry = (ref: string): MaterialHit | undefined => {
    const parsed = parseRef(ref)
    if (parsed === undefined) return undefined
    const provider = packs.get(parsed.packId)
    if (provider === undefined) return undefined
    const entry = provider.get(parsed.id)
    if (entry === undefined) return undefined
    const manifest = provider.manifest()
    return {
      ...entry,
      packId: manifest.id,
      packName: manifest.name,
      ref: formatRef(manifest.id, entry.id),
    }
  }

  return {
    register: provider => {
      packs.set(provider.id, provider)
      return () => {
        if (packs.get(provider.id) === provider) packs.delete(provider.id)
      }
    },

    listPacks: () => orderedProviders().map(provider => provider.manifest()),

    getPack: packId => packs.get(packId),

    search: (options: MaterialSearchOptions): MaterialSearchResult => {
      const packId = (options.pack ?? '').trim()
      const limit = Math.min(Math.max(Number(options.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT)
      const offset = Math.max(Number(options.offset ?? 0) || 0, 0)

      // 单包直查：保留单包原生的前缀砍尾回退信息
      if (packId !== '' && packId !== 'all') {
        const provider = packs.get(packId)
        if (provider === undefined) return { items: [], total: 0 }
        const { pack: _ignored, ...rest } = options
        return provider.search({ ...rest, limit, offset })
      }

      // 跨库搜索：逐包取全量计数与所需窗口
      const allHits: MaterialHit[] = []
      const countsByPack: Record<string, number> = {}
      let total = 0
      const { pack: _ignored, ...rest } = options
      const needUpTo = offset + limit

      for (const provider of orderedProviders()) {
        // 跨库时先把每个包命中的条数都算出来，同时仅拉取窗口内实际需要的条目
        const remainingNeed = Math.max(0, needUpTo - allHits.length)
        const res = provider.search({
          ...rest,
          offset: 0,
          limit: remainingNeed > 0 ? Math.min(MAX_LIMIT, remainingNeed) : 1,
        })
        if (res.total > 0) {
          countsByPack[provider.id] = res.total
          total += res.total
          if (remainingNeed > 0) {
            // 若该包需要超过单页 MAX_LIMIT，继续分页拉满
            allHits.push(...res.items)
            let fetched = res.items.length
            while (allHits.length < needUpTo && fetched < res.total) {
              const more = provider.search({
                ...rest,
                offset: fetched,
                limit: Math.min(MAX_LIMIT, needUpTo - allHits.length),
              })
              if (more.items.length === 0) break
              allHits.push(...more.items)
              fetched += more.items.length
            }
          }
        }
      }

      return {
        items: allHits.slice(offset, offset + limit),
        total,
        countsByPack,
      }
    },

    getEntry,

    listCollections: (options = {}) => {
      const packId = (options.pack ?? '').trim()
      const query = options.query ?? ''
      const limit = Math.min(Math.max(Number(options.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT)
      const offset = Math.max(Number(options.offset ?? 0) || 0, 0)
      const targets = packId !== '' && packId !== 'all'
        ? (packs.has(packId) ? [packs.get(packId)!] : [])
        : orderedProviders()

      const all: MaterialCollectionHit[] = []
      for (const provider of targets) {
        if (provider.collections === undefined) continue
        const manifest = provider.manifest()
        for (const col of provider.collections(query)) {
          all.push({
            ...col,
            packId: manifest.id,
            packName: manifest.name,
            ref: formatRef(manifest.id, col.id),
          })
        }
      }
      return {
        total: all.length,
        items: all.slice(offset, offset + limit),
      }
    },

    fetchImage: async (ref, slot, size) => {
      const parsed = parseRef(ref)
      if (parsed === undefined) throw new Error(`无效的素材引用：${ref}`)
      const provider = packs.get(parsed.packId)
      if (provider === undefined) throw new Error(`素材库未启用或不存在：${parsed.packId}`)
      return provider.fetchImage(parsed.id, slot, size)
    },

    materialize: async (ref, slot, size, uploadsDir) => {
      const parsed = parseRef(ref)
      if (parsed === undefined) throw new Error(`无效的素材引用：${ref}`)
      const provider = packs.get(parsed.packId)
      if (provider === undefined) throw new Error(`素材库未启用或不存在：${parsed.packId}`)
      const entry = getEntry(ref)
      if (entry === undefined) throw new Error(`找不到素材：${ref}`)
      const out = await provider.materialize(parsed.id, slot, size, uploadsDir)
      return { ...out, entry }
    },
  }
}
