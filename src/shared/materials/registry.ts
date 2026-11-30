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
  MaterialEntry,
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

/**
 * 计算词条与检索词的相关度得分（供单包与跨库合并排序共用）。
 *
 * 权重阶梯：精确命中 id/name/en (+100) > 标题包含 (+40) > 标签/分类/提示词 (+18) > 仅长简介/副标题 (+6)。
 */
export function scoreMaterialMatch(
  entry: Pick<MaterialEntry, 'id' | 'name' | 'en' | 'subtitle' | 'description' | 'taxonomy' | 'tags' | 'prompt'>,
  terms: readonly string[],
): number {
  if (terms.length === 0) return 0
  const idLower = entry.id.toLowerCase()
  const nameLower = entry.name.toLowerCase()
  const enLower = (entry.en ?? '').toLowerCase()
  const midLower = [...entry.taxonomy, ...entry.tags, entry.prompt ?? ''].join(' ').toLowerCase()
  const tailLower = `${entry.subtitle ?? ''} ${entry.description ?? ''}`.toLowerCase()

  let score = 0
  const full = terms.join(' ')
  if (terms.length > 1 && (idLower === full || nameLower === full || enLower === full)) {
    score += 100
  }
  for (const term of terms) {
    if (term === '') continue
    if (idLower === term || nameLower === term || enLower === term) {
      score += 100
    } else if (nameLower.includes(term) || enLower.includes(term)) {
      score += 40
    } else if (midLower.includes(term)) {
      score += 18
    } else if (tailLower.includes(term)) {
      score += 6
    }
  }
  return score
}

/** 按包拉取最多 `target` 条（自动按 MAX_LIMIT 翻页）。 */
function fetchPackWindow(
  provider: MaterialPackProvider,
  rest: Omit<MaterialSearchOptions, 'pack' | 'offset' | 'limit'>,
  target: number,
): { total: number; items: MaterialHit[] } {
  const first = provider.search({ ...rest, offset: 0, limit: Math.min(MAX_LIMIT, Math.max(1, target)) })
  if (first.total === 0) return { total: 0, items: [] }
  const items = [...first.items]
  while (items.length < target && items.length < first.total) {
    const more = provider.search({
      ...rest,
      offset: items.length,
      limit: Math.min(MAX_LIMIT, target - items.length),
    })
    if (more.items.length === 0) break
    items.push(...more.items)
  }
  return { total: first.total, items }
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

      // 跨库搜索：始终计算全部包的真实 countsByPack
      const countsByPack: Record<string, number> = {}
      let total = 0
      const { pack: _ignored, ...rest } = options
      const needUpTo = offset + limit
      const terms = (options.query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)

      if (terms.length > 0) {
        // 带关键词时各包拉取窗口候选，按相关度降序 + 同分轮换交错，防止大库独占首屏
        interface RankedHit {
          hit: MaterialHit
          score: number
          sameScoreIdx: number
          pRank: number
        }
        const ranked: RankedHit[] = []
        const providers = orderedProviders()
        for (let pIdx = 0; pIdx < providers.length; pIdx += 1) {
          const provider = providers[pIdx]!
          const win = fetchPackWindow(provider, rest, needUpTo)
          if (win.total === 0) continue
          countsByPack[provider.id] = win.total
          total += win.total
          const scoreCounts = new Map<number, number>()
          for (const hit of win.items) {
            const score = scoreMaterialMatch(hit, terms)
            const seen = scoreCounts.get(score) ?? 0
            scoreCounts.set(score, seen + 1)
            ranked.push({ hit, score, sameScoreIdx: seen, pRank: pIdx })
          }
        }
        ranked.sort((a, b) => (
          b.score - a.score
          || a.sameScoreIdx - b.sameScoreIdx
          || a.pRank - b.pRank
        ))
        return {
          items: ranked.slice(offset, offset + limit).map(r => r.hit),
          total,
          countsByPack,
        }
      }

      // 无关键词浏览：保持既定子库顺序（个人素材置顶）
      const allHits: MaterialHit[] = []
      for (const provider of orderedProviders()) {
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
