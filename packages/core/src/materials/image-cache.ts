/**
 * 第三方图床取图层：按需代理、双级缓存（内存 + 磁盘 LRU）、单飞合并、失败冷却与字节头校验。
 *
 * 从 `panel-poses/server/images.ts` 抽到 `shared/materials/`，供姿势 / 衣装 / 角色 / 图鉴等
 * 所有远端素材包共用，避免重复实现产生漂移。
 */
import fs from 'node:fs'
import path from 'node:path'

import type { ImageCacheStats } from './types.js'

/** 允许的默认相对路径（姿势库形状）。 */
export const DEFAULT_IMAGE_PATH = /^(thumbs|img)\/[A-Za-z0-9_]+\.(jpg|png)$/

/** 响应大小上下界：太小不是图，太大不该是常规参考图。 */
const MIN_BYTES = 32
const MAX_BYTES = 8_000_000

/** 内存里留多少张。 */
const MEMORY_LIMIT = 32

/** 磁盘缓存上限（256 MB），超过按最久未用清理。 */
const DISK_LIMIT_BYTES = 256 * 1024 * 1024

/** 连续失败几次开始冷却，冷却多久。 */
const FAIL_THRESHOLD = 3
const COOLDOWN_MS = 30_000

export interface CachedImage {
  mediaType: string
  buffer: Buffer
  from: 'memory' | 'disk' | 'network'
}

export interface ImageCache {
  fetch: (relativePath: string) => Promise<CachedImage>
  /** 取回并落盘到指定目录，返回绝对路径。 */
  materialize: (relativePath: string, dir: string, targetName?: string) => Promise<{ file: string; mediaType: string }>
  stats: () => ImageCacheStats
}

export interface ImageCacheOptions {
  /** 磁盘缓存目录。 */
  cacheDir: string
  /** 上游图床根地址，必须 https。 */
  origin: string
  fetchImpl?: typeof fetch
  now?: () => number
  memoryLimit?: number
  diskLimitBytes?: number
  /** 路径白名单。默认姿势库形状，每个库应传各自钉死的正则。 */
  pathPattern?: RegExp
  /** 计入磁盘占用与 LRU 清理的子目录列表。 */
  cacheSubdirs?: string[]
  /** 是否递归扫描子目录。 */
  recursiveCache?: boolean
  /** 单张图字节上限。默认 8 MB。 */
  maxBytes?: number
}

/** 按字节头识别 PNG / JPEG / WebP，拒绝只靠扩展名蒙混过关。 */
export function mediaTypeOf(buffer: Buffer): string | undefined {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png'
  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  // WebP: "RIFF" .... "WEBP"
  if (buffer.length >= 12
    && buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46
    && buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50) return 'image/webp'
  return undefined
}

/** 根据已识别的 MIME 返回标准扩展名。 */
export function extOfMediaType(mediaType: string): string {
  if (mediaType === 'image/png') return 'png'
  if (mediaType === 'image/webp') return 'webp'
  return 'jpg'
}

export function createImageCache(options: ImageCacheOptions): ImageCache {
  const { cacheDir, origin, fetchImpl = fetch, now = Date.now } = options
  const memoryLimit = options.memoryLimit ?? MEMORY_LIMIT
  const diskLimitBytes = options.diskLimitBytes ?? DISK_LIMIT_BYTES
  const pathPattern = options.pathPattern ?? DEFAULT_IMAGE_PATH
  const cacheSubdirs = options.cacheSubdirs ?? ['thumbs', 'img']
  const recursiveCache = options.recursiveCache === true
  const maxBytes = options.maxBytes ?? MAX_BYTES

  if (!/^https:\/\//.test(origin)) throw new Error(`图床地址必须是 https：${origin}`)

  const memory = new Map<string, CachedImage>()
  const inflight = new Map<string, Promise<CachedImage>>()
  let failures = 0
  let lastFailureAt = 0
  let cooldownUntil = 0

  const diskPathOf = (relativePath: string): string => path.join(cacheDir, relativePath)

  const remember = (key: string, value: CachedImage): void => {
    if (memory.has(key)) memory.delete(key)
    memory.set(key, value)
    while (memory.size > memoryLimit) {
      const oldest = memory.keys().next().value
      if (oldest === undefined) break
      memory.delete(oldest)
    }
  }

  const readDisk = (relativePath: string): CachedImage | undefined => {
    try {
      const file = diskPathOf(relativePath)
      const buffer = fs.readFileSync(file)
      const mediaType = mediaTypeOf(buffer)
      if (mediaType === undefined || buffer.length < MIN_BYTES || buffer.length > maxBytes) return undefined
      const stamp = new Date()
      try {
        fs.utimesSync(file, stamp, stamp)
      } catch {
        // 时间戳改不动不影响读
      }
      return { mediaType, buffer, from: 'disk' }
    } catch {
      return undefined
    }
  }

  const walkCacheFiles = (): Array<{ file: string; size: number; at: number }> => {
    const files: Array<{ file: string; size: number; at: number }> = []
    const visit = (dir: string, depth: number): void => {
      if (depth > 6) return
      let entries: fs.Dirent[] = []
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        const file = path.join(dir, entry.name)
        if (entry.isDirectory() && recursiveCache) {
          visit(file, depth + 1)
          continue
        }
        try {
          const stat = fs.statSync(file)
          if (stat.isFile()) files.push({ file, size: stat.size, at: stat.atimeMs })
        } catch {
          // 并发删掉了就算了
        }
      }
    }
    for (const sub of cacheSubdirs) visit(path.join(cacheDir, sub), 0)
    return files
  }

  const pruneDisk = (): void => {
    const files = walkCacheFiles()
    const total = files.reduce((sum, item) => sum + item.size, 0)
    if (total <= diskLimitBytes) return
    files.sort((a, b) => a.at - b.at)
    let left = total
    for (const item of files) {
      if (left <= diskLimitBytes) break
      try {
        fs.unlinkSync(item.file)
        left -= item.size
      } catch {
        // 删不掉就跳过
      }
    }
  }

  const download = async (relativePath: string): Promise<CachedImage> => {
    if (!pathPattern.test(relativePath)) throw new Error('图片路径无效')

    // 磁盘优先于冷却：已缓存的图不受远端短时故障影响
    const cached = readDisk(relativePath)
    if (cached !== undefined) {
      remember(relativePath, cached)
      return cached
    }

    const stampNow = now()
    if (cooldownUntil > stampNow) {
      throw new Error(`图床暂时读不到（冷却 ${Math.ceil((cooldownUntil - stampNow) / 1000)} 秒）`)
    }

    const noteFailure = (): void => {
      const at = now()
      failures = at - lastFailureAt > COOLDOWN_MS ? 1 : failures + 1
      lastFailureAt = at
      if (failures >= FAIL_THRESHOLD) cooldownUntil = at + COOLDOWN_MS
    }

    let response: Response
    try {
      const encoded = relativePath.split('/').map(segment => encodeURIComponent(segment)).join('/')
      response = await fetchImpl(`${origin}/${encoded}`, {
        signal: AbortSignal.timeout(20_000),
        redirect: 'error',
      })
    } catch (error) {
      noteFailure()
      throw error
    }
    if (!response.ok) {
      noteFailure()
      throw new Error(`图片暂时读不到（${response.status}）`)
    }

    const declared = Number(response.headers.get('content-length') ?? '')
    if (Number.isFinite(declared) && declared > maxBytes) {
      noteFailure()
      throw new Error(`图片大小异常（声明 ${declared} 字节）`)
    }

    const buffer = await (async (): Promise<Buffer> => {
      const body = response.body
      if (body === null) return Buffer.from(await response.arrayBuffer())
      const reader = body.getReader()
      const chunks: Buffer[] = []
      let total = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done === true) break
        if (value !== undefined) {
          total += value.byteLength
          if (total > maxBytes) {
            await reader.cancel()
            throw new Error('图片大小异常')
          }
          chunks.push(Buffer.from(value))
        }
      }
      return Buffer.concat(chunks)
    })()

    if (buffer.length < MIN_BYTES) {
      noteFailure()
      throw new Error('图片大小异常')
    }
    const mediaType = mediaTypeOf(buffer)
    if (mediaType === undefined) throw new Error('图片不是 PNG/JPEG/WebP')

    failures = 0
    lastFailureAt = 0
    cooldownUntil = 0

    try {
      const file = diskPathOf(relativePath)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const temp = `${file}.${process.pid}.tmp`
      fs.writeFileSync(temp, buffer)
      fs.renameSync(temp, file)
      setImmediate(pruneDisk)
    } catch {
      // 缓存目录不可写不影响返回已下载字节
    }

    return { mediaType, buffer, from: 'network' }
  }

  const fetchImage = async (relativePath: string): Promise<CachedImage> => {
    const hit = memory.get(relativePath)
    if (hit !== undefined) {
      remember(relativePath, hit)
      return hit
    }
    const running = inflight.get(relativePath)
    if (running !== undefined) return running
    const task = download(relativePath).then(value => {
      remember(relativePath, value)
      return value
    }).finally(() => {
      inflight.delete(relativePath)
    })
    inflight.set(relativePath, task)
    return task
  }

  return {
    fetch: fetchImage,
    materialize: async (relativePath, dir, targetName) => {
      const image = await fetchImage(relativePath)
      const name = targetName !== undefined && targetName !== '' ? targetName : path.basename(relativePath)
      const file = path.join(dir, name)
      fs.mkdirSync(dir, { recursive: true })
      const temp = `${file}.${process.pid}.tmp`
      fs.writeFileSync(temp, image.buffer)
      fs.renameSync(temp, file)
      return { file, mediaType: image.mediaType }
    },
    stats: () => {
      const files = walkCacheFiles()
      return {
        memoryEntries: memory.size,
        diskFiles: files.length,
        diskBytes: files.reduce((sum, item) => sum + item.size, 0),
        cooldownRemainingMs: Math.max(0, cooldownUntil - now()),
      }
    },
  }
}
