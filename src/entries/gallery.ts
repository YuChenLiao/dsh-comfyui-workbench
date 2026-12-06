/**
 * 组件：用户面板 · 相册。
 *
 * 独立的 loader entry —— 宿主插件页里能看到它、能单独关掉。
 * 关掉后相册的路由随之下线（404），工作流与工具不受影响。
 */
import { clearScanCache } from '../components/panel-gallery/server/assets/scan-cache.js'
import { deleteMany, deleteOne, queryItems } from '../components/panel-gallery/server/assets/service.js'
import type { ItemQuery } from '../components/panel-gallery/server/assets/service.js'
import { emptyTrash, listTrash, restoreTrash } from '../components/panel-gallery/server/assets/trash.js'
import { readFullSidecar } from '../components/panel-gallery/server/scan/index.js'
import { rebuildFromSidecars } from '../components/panel-gallery/server/store/index.js'
import { createGalleryRoutes } from '../components/panel-gallery/server/routes.js'
import type { RootEntry } from '../shared/authz/roots.js'
import { mountHostRoutes, onHostDispose } from '../shared/host/adapter.js'
import type { HostContext } from '../shared/host/types.js'
import { resolveSettings } from '../shared/host/config.js'
import { acquire, ensureHttp, mountRoutes, release } from '../runtime.js'

export const name = 'dsh-comfyui-workbench:gallery'

/** 组件被配置关闭时的统一提示。 */
function warnDisabled(id: string): void {
  console.warn(`[comfyui-workbench] 组件 ${id} 已按配置关闭。`)
}

/** 相册要提供 HTTP 接口。 */
export const inject = ['webServer', 'workspaceRegistry']

export function apply(ctx: HostContext, config: unknown): void {
  if (new Set(resolveSettings(config, process.env).disabledComponents).has('panel.gallery')) {
    warnDisabled('panel.gallery')
    return
  }

  const rt = acquire(ctx, config)

  onHostDispose(ctx, 'gallery: runtime', () => release(ctx))
  ensureHttp(ctx, rt)

  rt.driverDelegates.extraRoots = () => [...rt.sessionOutputDirs]
  rt.driverDelegates.assets = {
    listItems: (roots, query) => {
      const q: ItemQuery = {
        root: typeof query.root === 'string' && query.root !== '' ? query.root : 'all',
        q: typeof query.q === 'string' ? query.q : '',
        all: query.all === true,
        refresh: query.refresh === true,
        dedupe: query.dedupe !== false,
        contentDedupe: query.contentDedupe === true,
        offset: typeof query.offset === 'number' && query.offset >= 0 ? Math.floor(query.offset) : 0,
        limit: typeof query.limit === 'number' && query.limit >= 1 ? Math.min(500, Math.floor(query.limit)) : 60,
        ...(typeof query.workflow === 'string' && query.workflow !== '' ? { workflow: query.workflow } : {}),
        ...(typeof query.checkpoint === 'string' && query.checkpoint !== '' ? { checkpoint: query.checkpoint } : {}),
        ...(query.aspect === 'landscape' || query.aspect === 'portrait' || query.aspect === 'square'
          ? { aspect: query.aspect }
          : {}),
      }
      const page = queryItems(roots as RootEntry[], rt.settings, q)
      return { ok: true, ...page }
    },
    getMeta: (_roots, assetPath) => readFullSidecar(assetPath) as Record<string, unknown> | undefined,
    deleteAsset: (roots, assetPath, trash = true) => {
      const result = deleteOne(assetPath, roots as RootEntry[], { soft: trash })
      if (result.error === undefined) clearScanCache()
      return result as unknown as Record<string, unknown>
    },
    deleteMany: (roots, assetPaths, trash = true) => {
      const result = deleteMany([...assetPaths], roots as RootEntry[], { soft: trash })
      clearScanCache()
      return result as unknown as Record<string, unknown>
    },
    listTrash: roots => {
      const entries = listTrash(roots as RootEntry[])
      return { ok: true, total: entries.length, entries }
    },
    restoreTrash: (roots, id) => {
      const result = restoreTrash(id, roots as RootEntry[])
      if (result.ok === true) clearScanCache()
      return result as unknown as Record<string, unknown>
    },
    emptyTrash: roots => {
      const result = emptyTrash(roots as RootEntry[])
      clearScanCache()
      return result as unknown as Record<string, unknown>
    },
    rebuildIndex: roots => {
      if (roots.length === 0) return { ok: true, rebuilt: 0, roots: 0 }
      const records = rebuildFromSidecars(roots.map(root => root.path), {
        maxDepth: rt.settings.maxDepth,
        maxItems: rt.settings.maxItems,
        includeHidden: rt.settings.includeHidden,
        excludeDirs: rt.settings.excludeDirs,
        excludeRoots: rt.settings.excludeRoots,
      })
      rt.index.rewrite(records)
      return { ok: true, rebuilt: records.length, roots: roots.length }
    },
  }

  const table = createGalleryRoutes({
    driver: rt.driver,
    ctx,
    settings: rt.settings,
    index: rt.index,
    uploadsDir: rt.uploadsDir,
    defaultOutputDir: rt.outputDir,
    extraRoots: () => [...rt.sessionOutputDirs],
  })

  // 批量导出的实现在这里，但路由归工作流组件（同一路径的 GET 是列表）。
  // 这里只把它交给 runtime，由工作流的 POST /workflows 转发，避免两边抢同一路径。
  const { ['/workflows']: exporter, ...exact } = table
  rt.exportWorkflows = exporter

  mountHostRoutes(ctx, 'gallery: routes', () => {
    // 工具侧出图完成后会写共享的 rt.index：订阅它的变更来清掉本 bundle 里的扫描缓存，
    // 否则 30 秒 TTL 内切到相册页签看不到刚出的新图。
    const offMutate = rt.index.onMutate(clearScanCache)
    const unmount = mountRoutes(ctx, 'panel.gallery', { exact })
    return () => {
      offMutate()
      rt.exportWorkflows = undefined
      rt.driverDelegates.extraRoots = undefined
      rt.driverDelegates.assets = undefined
      unmount()
    }
  })
  rt.info('[comfyui-workbench] 相册已上线')
}
