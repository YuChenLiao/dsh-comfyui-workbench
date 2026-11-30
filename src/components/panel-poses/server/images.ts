/**
 * 姿势线稿的取图层兼容入口。
 *
 * 完整实现已抽到 `shared/materials/image-cache.ts` 供所有素材库共用；
 * 本文件保留白名单正则与历史导出名（`createPoseImages` / `PoseImage` / `PoseImages`），
 * 既不破既有导入，也让 `tests/arch.mjs` 的白名单成对校验继续指向姿势库。
 */
import { createImageCache as createSharedImageCache } from '../../../shared/materials/image-cache.js'
import type { CachedImage, ImageCache, ImageCacheOptions } from '../../../shared/materials/image-cache.js'
import type { ImageCacheStats } from '../../../shared/materials/types.js'

/** 允许的相对路径。与 `scripts/import-poses.mjs` 里那条必须完全一致。 */
export const SAFE_PATH = /^(thumbs|img)\/[A-Za-z0-9_]+\.(jpg|png)$/

export type PoseImage = CachedImage
export type PoseImages = ImageCache
export type PoseImageStats = ImageCacheStats
export type PoseImagesOptions = ImageCacheOptions

export function createImageCache(options: PoseImagesOptions): PoseImages {
  return createSharedImageCache({
    ...options,
    pathPattern: options.pathPattern ?? SAFE_PATH,
  })
}

export const createPoseImages = createImageCache
