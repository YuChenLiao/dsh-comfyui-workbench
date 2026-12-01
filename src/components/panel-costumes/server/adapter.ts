/**
 * 服装库（写实版 + 动画版）→ `MaterialPackProvider` 运行时适配器。
 *
 * 两库各自注册为独立包（`costumes-real` / `costumes-anime`），
 * 落盘目录也各自隔离在 `uploads/costumes-real` 与 `uploads/costumes-anime`，彻底杜绝 `SPR-xxxx` 撞号。
 */
import path from 'node:path'

import { formatRef } from '../../../shared/materials/types.js'
import type {
  MaterialEntry,
  MaterialHit,
  MaterialPackManifest,
  MaterialPackProvider,
  TaxonomyFacet,
} from '../../../shared/materials/types.js'
import type { PoseImages } from '../../panel-poses/server/images.js'
import type { CostumeItem, CostumeStyle, CostumesIndex } from './catalog.js'

function toEntry(item: CostumeItem): MaterialEntry {
  return {
    id: item.id,
    role: 'costume',
    name: item.name,
    taxonomy: [item.category],
    tags: item.tags,
    prompt: item.keywords,
    adult: item.adult,
    media: [
      {
        slot: 'default',
        label: '默认',
        thumb: item.thumb,
        full: item.full,
      },
    ],
    extra: { preview: item.preview },
  }
}

export function costumesPackAdapter(
  style: CostumeStyle,
  index: CostumesIndex,
  images: PoseImages,
): MaterialPackProvider {
  const packId = style === 'anime' ? 'costumes-anime' : 'costumes-real'
  const packName = style === 'anime' ? '衣装·二次元' : '衣装·写实'

  return {
    id: packId,

    manifest: (): MaterialPackManifest => {
      const st = index.stats()
      const facets: TaxonomyFacet[] = Object.entries(st.categories).map(([name, count]) => ({ name, count }))
      return {
        id: packId,
        name: packName,
        version: '1',
        kind: 'remote',
        writable: false,
        defaultRole: 'costume',
        attribution: st.attribution,
        source: st.source,
        origin: st.origin,
        count: st.total,
        adultCount: st.adultCount,
        safeCount: st.safeCount,
        collectionCount: 0,
        facets,
        roles: { costume: st.total },
      }
    },

    search: options => {
      if (options.role !== undefined && options.role !== '' && options.role !== 'costume') {
        return { items: [], total: 0 }
      }
      const res = index.search({
        ...(options.query === undefined ? {} : { query: options.query }),
        ...(options.category === undefined || options.category === '' ? {} : { category: options.category }),
        ...(options.onlySafe === undefined ? {} : { onlySafe: options.onlySafe }),
        ...(options.limit === undefined ? {} : { limit: options.limit }),
        ...(options.offset === undefined ? {} : { offset: options.offset }),
      })
      const items: MaterialHit[] = res.items.map(item => ({
        ...toEntry(item),
        packId,
        packName,
        ref: formatRef(packId, item.id),
      }))
      return {
        total: res.total,
        items,
        ...(res.usedQuery === undefined ? {} : { usedQuery: res.usedQuery }),
        ...(res.fellBack === undefined ? {} : { fellBack: res.fellBack }),
        ...(res.droppedTail === undefined ? {} : { droppedTail: res.droppedTail }),
      }
    },

    get: id => {
      const item = index.get(id)
      return item === undefined ? undefined : toEntry(item)
    },

    fetchImage: async (id, _slot, size) => {
      const item = index.get(id)
      if (item === undefined) throw new Error(`没有这套服装：${id}`)
      const rel = size === 'full' ? item.full : item.thumb
      return images.fetch(rel)
    },

    materialize: async (id, _slot, size, uploadsDir) => {
      const item = index.get(id)
      if (item === undefined) throw new Error(`没有这套服装：${id}`)
      const rel = size === 'full' ? item.full : item.thumb
      return images.materialize(rel, path.join(uploadsDir, packId))
    },

    cacheStats: () => images.stats(),
    invalidate: () => index.invalidate(),
  }
}
