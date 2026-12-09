/**
 * 姿势库 → `MaterialPackProvider` 运行时适配器。
 *
 * 不改 `data/poses/catalog.json`、不改旧 `/poses/*` 路由和 `comfyui_pose`，
 * 只把现有 `PosesIndex + PoseImages` 映射进统一 `MaterialRegistry`。
 */
import path from 'node:path'

import { formatRef } from '../types.js'
import type {
  MaterialEntry,
  MaterialHit,
  MaterialMedia,
  MaterialPackManifest,
  MaterialPackProvider,
  TaxonomyFacet,
} from '../types.js'
import type { PoseRecord, PosesIndex } from './catalog.js'
import type { PoseImages } from './images.js'

const PACK_ID = 'poses'
const PACK_NAME = '姿势库'

function toEntry(pose: PoseRecord): MaterialEntry {
  const media: MaterialMedia[] = pose.views.map(view => ({
    slot: view.angleId,
    label: view.angle,
    thumb: view.thumb,
    full: view.full,
  }))
  // 正面优先放第一位作为默认封面
  media.sort((a, b) => (a.slot === 'front' ? -1 : b.slot === 'front' ? 1 : 0))
  const tags = pose.aliases !== undefined && pose.aliases !== ''
    ? pose.aliases.split(/\s+/).filter(Boolean)
    : []
  return {
    id: pose.id,
    role: 'pose',
    name: pose.name,
    subtitle: `${pose.system} · ${pose.code}`,
    taxonomy: [pose.system, pose.category],
    tags,
    adult: pose.adult,
    media,
    extra: { systemId: pose.systemId, code: pose.code },
  }
}

export function posesPackAdapter(index: PosesIndex, images: PoseImages): MaterialPackProvider {
  const systemNameToId = (name: string): string => {
    const found = index.stats().systems.find(s => s.name === name || s.id === name)
    return found?.id ?? name
  }

  return {
    id: PACK_ID,

    manifest: (): MaterialPackManifest => {
      const st = index.stats()
      const facets: TaxonomyFacet[] = st.systems.map(sys => ({
        name: sys.name,
        count: sys.poseCount,
        children: index.stats(sys.id).categories,
      }))
      return {
        id: PACK_ID,
        name: PACK_NAME,
        version: '1',
        kind: 'remote',
        writable: false,
        defaultRole: 'pose',
        attribution: st.attribution,
        source: st.source,
        origin: st.origin,
        count: st.poseCount,
        adultCount: st.adultPoseCount,
        safeCount: st.safePoseCount,
        collectionCount: 0,
        facets,
        roles: { pose: st.poseCount },
      }
    },

    search: options => {
      // 姿势库全是 pose；指定了其它角色时直接空命中
      if (options.role !== undefined && options.role !== '' && options.role !== 'pose') {
        return { items: [], total: 0 }
      }
      const systemId = options.category !== undefined && options.category !== ''
        ? systemNameToId(options.category)
        : ''
      const res = index.search({
        ...(options.query === undefined ? {} : { query: options.query }),
        ...(systemId === '' ? {} : { systemId }),
        ...(options.subcategory === undefined || options.subcategory === '' ? {} : { category: options.subcategory }),
        ...(options.onlySafe === undefined ? {} : { onlySafe: options.onlySafe }),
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
      return {
        total: res.total,
        items,
        ...(res.usedQuery === undefined ? {} : { usedQuery: res.usedQuery }),
        ...(res.fellBack === undefined ? {} : { fellBack: res.fellBack }),
        ...(res.droppedTail === undefined ? {} : { droppedTail: res.droppedTail }),
      }
    },

    get: id => {
      const direct = index.get(id)
      if (direct !== undefined) return toEntry(direct)
      const byView = index.findView(id)
      return byView === undefined ? undefined : toEntry(byView.pose)
    },

    fetchImage: async (id, slot, size) => {
      const direct = index.get(id)
      const byView = direct === undefined ? index.findView(id) : undefined
      const pose = direct ?? byView?.pose
      if (pose === undefined) throw new Error(`没有这个姿势：${id}`)
      const view = (slot !== '' ? pose.views.find(v => v.angleId === slot || v.id === slot) : undefined)
        ?? byView?.view
        ?? pose.views.find(v => v.angleId === 'front')
        ?? pose.views[0]
      if (view === undefined) throw new Error(`姿势 ${id} 没有可用视角`)
      const rel = size === 'full' ? view.full : view.thumb
      return images.fetch(rel)
    },

    materialize: async (id, slot, size, uploadsDir) => {
      const direct = index.get(id)
      const byView = direct === undefined ? index.findView(id) : undefined
      const pose = direct ?? byView?.pose
      if (pose === undefined) throw new Error(`没有这个姿势：${id}`)
      const view = (slot !== '' ? pose.views.find(v => v.angleId === slot || v.id === slot) : undefined)
        ?? byView?.view
        ?? pose.views.find(v => v.angleId === 'front')
        ?? pose.views[0]
      if (view === undefined) throw new Error(`姿势 ${id} 没有可用视角`)
      const rel = size === 'full' ? view.full : view.thumb
      return images.materialize(rel, path.join(uploadsDir, 'poses'))
    },

    cacheStats: () => images.stats(),
    invalidate: () => index.invalidate(),
  }
}
