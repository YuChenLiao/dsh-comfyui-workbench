/**
 * 外观图鉴（`GladosAI/female-appearance-atlas`）运行时素材包。
 *
 * 特点：
 * - 元数据随包（`data/atlas/pack.json`，标准 `cwb-material-pack/v1`）；
 * - 图片不随包，走 `createImageCache` 运行时按需代理 GitHub Pages 的 `.webp` 拼图板；
 * - 落盘给工作流时（`materialize`），优先用本地裁剪器（sharp / Python Pillow）把拼图板裁成干净单格 PNG 并缓存；
 *   若本机无可用裁剪器，则诚实返回 `cropped: false` + 坐标 + 英文提示词，绝不伪装整板为单图。
 */
import fs from 'node:fs'
import path from 'node:path'

import { bundledPackPath, createPackIndex } from '../../../shared/materials/pack-index.js'
import { createImageCache } from '../../../shared/materials/image-cache.js'
import { cropSheetToPng } from '../../../shared/materials/crop.js'
import type { CropSheetOptions } from '../../../shared/materials/crop.js'
import type { ImageCache } from '../../../shared/materials/image-cache.js'
import type {
  MaterialMedia,
  MaterialPackProvider,
} from '../../../shared/materials/types.js'

export const ATLAS_PACK_ID = 'atlas'

/** 与 `scripts/import-atlas.mjs` 中的 `SAFE_PATH` 必须逐字一致（受 `tests/arch.mjs` 守卫）。 */
export const ATLAS_PATH = /^images\/[A-Za-z0-9._-]+\.webp$/

export const ATLAS_MAX_BYTES = 8_000_000

export interface CreateAtlasPackOptions {
  dataDir: string
  origin: string
  bundledFile?: string
  fetchImpl?: typeof fetch
  now?: () => number
  /** 提供 ComfyUI 安装目录（用于探测其 Python+Pillow 环境裁切单格）。 */
  comfyInstallDir?: () => string | undefined
  /** 可注入测试裁剪器或禁用原生裁剪探测。 */
  cropOptions?: CropSheetOptions
}

export function bundledAtlasPackPath(fromUrl: string = import.meta.url): string {
  return bundledPackPath('atlas', fromUrl, 'pack.json')
}

export function atlasImageOptions(
  cacheDir: string,
  origin: string,
  extra?: { fetchImpl?: typeof fetch; now?: () => number },
): Parameters<typeof createImageCache>[0] {
  return {
    cacheDir,
    origin,
    pathPattern: ATLAS_PATH,
    cacheSubdirs: ['images'],
    maxBytes: ATLAS_MAX_BYTES,
    ...(extra?.fetchImpl === undefined ? {} : { fetchImpl: extra.fetchImpl }),
    ...(extra?.now === undefined ? {} : { now: extra.now }),
  }
}

function pickMedia(media: readonly MaterialMedia[], slot: string): MaterialMedia | undefined {
  if (slot !== '') {
    const exact = media.find(item => item.slot === slot)
    if (exact !== undefined) return exact
  }
  return media.find(item => item.slot === 'main') ?? media[0]
}

export function createAtlasPack(options: CreateAtlasPackOptions): MaterialPackProvider {
  const index = createPackIndex({
    dataDir: options.dataDir,
    packDir: 'atlas',
    ...(options.bundledFile === undefined ? {} : { bundledFile: options.bundledFile }),
  })
  const images: ImageCache = createImageCache(
    atlasImageOptions(path.join(options.dataDir, 'cache', 'atlas'), options.origin, {
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
      ...(options.now === undefined ? {} : { now: options.now }),
    }),
  )
  const cropCacheDir = path.join(options.dataDir, 'cache', 'atlas-crops')

  return {
    id: ATLAS_PACK_ID,
    manifest: () => index.manifest(),
    search: opts => index.search(opts),
    get: id => index.get(id),
    collections: query => index.collections(query),

    fetchImage: async (id, slot, size) => {
      const entry = index.get(id)
      if (entry === undefined) throw new Error(`图鉴里没有这个词条：${id}`)
      const media = pickMedia(entry.media, slot)
      if (media === undefined) throw new Error(`图鉴词条 ${id} 没有配图`)
      return images.fetch(size === 'full' ? media.full : media.thumb)
    },

    fetchFile: async relativePath => {
      if (!ATLAS_PATH.test(relativePath)) {
        throw new Error(`图鉴图片路径无效：${relativePath}`)
      }
      return images.fetch(relativePath)
    },

    materialize: async (id, slot, size, uploadsDir) => {
      const entry = index.get(id)
      if (entry === undefined) throw new Error(`图鉴里没有这个词条：${id}`)
      const media = pickMedia(entry.media, slot)
      if (media === undefined) throw new Error(`图鉴词条 ${id} 没有配图`)

      const outDir = path.join(uploadsDir, 'atlas')
      fs.mkdirSync(outDir, { recursive: true })
      const safeSlot = media.slot.replace(/[^a-zA-Z0-9_-]/g, '_')

      // 优先查已裁好的单格 PNG 缓存
      if (media.crop !== undefined) {
        const cachedCrop = path.join(cropCacheDir, `${id}_${safeSlot}.png`)
        if (fs.existsSync(cachedCrop)) {
          const target = path.join(outDir, `${id}_${safeSlot}.png`)
          const tmp = `${target}.${process.pid}.tmp`
          fs.copyFileSync(cachedCrop, tmp)
          fs.renameSync(tmp, target)
          return { file: target, mediaType: 'image/png', cropped: true, crop: media.crop }
        }
      }

      const sheet = await images.fetch(size === 'full' ? media.full : media.thumb)

      // 有裁切框时尝试服务端裁出单格 PNG
      if (media.crop !== undefined) {
        const comfyDir = options.comfyInstallDir?.()
        const cropRes = await cropSheetToPng(sheet.buffer, media.crop, {
          ...(comfyDir === undefined ? {} : { comfyInstallDir: comfyDir }),
          ...options.cropOptions,
        })
        if (cropRes.ok) {
          try {
            fs.mkdirSync(cropCacheDir, { recursive: true })
            const cacheFile = path.join(cropCacheDir, `${id}_${safeSlot}.png`)
            const tmpCache = `${cacheFile}.${process.pid}.tmp`
            fs.writeFileSync(tmpCache, cropRes.buffer)
            fs.renameSync(tmpCache, cacheFile)
          } catch {
            // 写缓存失败不影响落盘主输出
          }
          const target = path.join(outDir, `${id}_${safeSlot}.png`)
          const tmp = `${target}.${process.pid}.tmp`
          fs.writeFileSync(tmp, cropRes.buffer)
          fs.renameSync(tmp, target)
          return { file: target, mediaType: 'image/png', cropped: true, crop: media.crop }
        }

        // 诚实降级：落整板并明确告知 cropped: false，不假装它是干净单图
        const fallbackFile = path.join(outDir, `${id}_${safeSlot}_sheet.webp`)
        const tmp = `${fallbackFile}.${process.pid}.tmp`
        fs.writeFileSync(tmp, sheet.buffer)
        fs.renameSync(tmp, fallbackFile)
        return {
          file: fallbackFile,
          mediaType: sheet.mediaType,
          cropped: false,
          crop: media.crop,
          note: `本机无可用图片裁剪器（${cropRes.message}），已落盘完整拼图板。请优先使用英文提示词「${entry.prompt ?? entry.en ?? entry.name}」，或在工作流中按 crop 裁切后再作为参考图。`,
        }
      }

      // 无裁切框的普通单图直接落盘
      const ext = sheet.mediaType === 'image/png' ? 'png' : sheet.mediaType === 'image/webp' ? 'webp' : 'jpg'
      const target = path.join(outDir, `${id}_${safeSlot}.${ext}`)
      const tmp = `${target}.${process.pid}.tmp`
      fs.writeFileSync(tmp, sheet.buffer)
      fs.renameSync(tmp, target)
      return { file: target, mediaType: sheet.mediaType }
    },

    cacheStats: () => images.stats(),
    invalidate: () => index.invalidate(),
  }
}
