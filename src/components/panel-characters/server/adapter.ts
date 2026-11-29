/**
 * AI 娘角色设定库 → `MaterialPackProvider` 运行时适配器。
 *
 * 一个角色挂 5 个固定槽位（turnaround / expression / outfit / props / sheet），
 * 落盘显式改名为 `${id}_${slot}.${ext}` 防止角色之间同名覆盖。
 */
import path from 'node:path'

import { formatRef } from '../../../shared/materials/types.js'
import type {
  MaterialEntry,
  MaterialHit,
  MaterialMedia,
  MaterialPackManifest,
  MaterialPackProvider,
  TaxonomyFacet,
} from '../../../shared/materials/types.js'
import type { PoseImages } from '../../panel-poses/server/images.js'
import type { CharacterRecord, CharactersIndex } from './catalog.js'

const PACK_ID = 'characters'
const PACK_NAME = '角色设定'
const SLOT_ORDER = ['turnaround', 'expression', 'outfit', 'props', 'sheet'] as const

function toEntry(item: CharacterRecord): MaterialEntry {
  const slotKeys = [
    ...SLOT_ORDER.filter(key => item.slots[key] !== undefined),
    ...Object.keys(item.slots).filter(key => !(SLOT_ORDER as readonly string[]).includes(key)),
  ]
  const media: MaterialMedia[] = slotKeys.map(key => {
    const slot = item.slots[key]!
    return {
      slot: key,
      label: slot.label,
      // 列表封面统一用轻量的 preview webp；详情点开取 full 原图
      thumb: key === slotKeys[0] ? item.preview : slot.path,
      full: slot.path,
    }
  })
  return {
    id: item.id,
    role: 'character',
    name: item.name,
    subtitle: item.subtitle,
    description: item.alt,
    taxonomy: [item.brand],
    tags: [item.brand, item.subtitle].filter(Boolean),
    adult: false,
    media,
    extra: { preview: item.preview },
  }
}

export function charactersPackAdapter(index: CharactersIndex, images: PoseImages): MaterialPackProvider {
  return {
    id: PACK_ID,

    manifest: (): MaterialPackManifest => {
      const st = index.stats()
      const facets: TaxonomyFacet[] = Object.entries(st.brands).map(([name, count]) => ({ name, count }))
      return {
        id: PACK_ID,
        name: PACK_NAME,
        version: '1',
        kind: 'remote',
        writable: false,
        defaultRole: 'character',
        license: st.license,
        attribution: st.attribution,
        source: st.source,
        origin: st.origin,
        count: st.characterCount,
        adultCount: 0,
        safeCount: st.characterCount,
        collectionCount: 0,
        facets,
        roles: { character: st.characterCount },
      }
    },

    search: options => {
      if (options.role !== undefined && options.role !== '' && options.role !== 'character') {
        return { items: [], total: 0 }
      }
      const res = index.search({
        ...(options.query === undefined ? {} : { query: options.query }),
        ...(options.category === undefined || options.category === '' ? {} : { brand: options.category }),
        ...(options.limit === undefined ? {} : { limit: options.limit }),
        ...(options.offset === undefined ? {} : { offset: options.offset }),
      })
      const items: MaterialHit[] = []
      for (const hit of res.items) {
        const full = index.get(hit.id)
        if (full === undefined) continue
        items.push({
          ...toEntry(full),
          packId: PACK_ID,
          packName: PACK_NAME,
          ref: formatRef(PACK_ID, full.id),
        })
      }
      return { total: res.total, items }
    },

    get: id => {
      const full = index.get(id)
      return full === undefined ? undefined : toEntry(full)
    },

    fetchImage: async (id, slot, size) => {
      const full = index.get(id)
      if (full === undefined) throw new Error(`没有这个角色：${id}`)
      const key = slot !== '' ? slot : 'turnaround'
      if (size === 'thumb' && (slot === '' || slot === 'turnaround' || slot === 'preview')) {
        return images.fetch(full.preview)
      }
      const picked = full.slots[key] ?? full.slots.turnaround ?? Object.values(full.slots)[0]
      if (picked === undefined) throw new Error(`${full.name} 没有可用视图`)
      return images.fetch(picked.path)
    },

    materialize: async (id, slot, _size, uploadsDir) => {
      const full = index.get(id)
      if (full === undefined) throw new Error(`没有这个角色：${id}`)
      const key = slot !== '' ? slot : 'turnaround'
      const picked = full.slots[key] ?? full.slots.turnaround ?? Object.values(full.slots)[0]
      if (picked === undefined) throw new Error(`${full.name} 没有可用视图`)
      const ext = /\.(png|jpe?g|webp)$/i.exec(picked.path)?.[1]?.toLowerCase() ?? 'jpg'
      return images.materialize(picked.path, path.join(uploadsDir, PACK_ID), `${id}_${key}.${ext}`)
    },

    cacheStats: () => images.stats(),
    invalidate: () => index.invalidate(),
  }
}
