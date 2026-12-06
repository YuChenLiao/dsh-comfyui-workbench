import crypto from 'node:crypto'
import fs from 'node:fs'

import type { ListItem } from '../scan/index.js'

/** 合并后仍在列表项上的附加信息。 */
export interface DedupedItem extends ListItem {
  duplicateCount?: number
  duplicates?: string[]
}

/** 去重附加选项。 */
export interface DedupeOptions {
  /** 是否开启按文件内容（仅对相同 size 文件算 SHA-256）去重。 */
  contentDedupe?: boolean | undefined
  /** 可选自定义内容指纹函数（测试可注入）。 */
  digestOf?: ((item: ListItem) => string | undefined) | undefined
}

const SHA_CACHE_LIMIT = 4000
const shaCache = new Map<string, { size: number; mtime: number; digest: string }>()

/** 计算文件 SHA-256（带 mtime + size 内存缓存，分块读取防大视频内存峰值）。 */
export function contentSha256Of(filePath: string, size: number, mtime: number): string | undefined {
  const cached = shaCache.get(filePath)
  if (cached !== undefined && cached.size === size && cached.mtime === mtime) return cached.digest
  let fd: number | undefined
  try {
    fd = fs.openSync(filePath, 'r')
    const hash = crypto.createHash('sha256')
    const buf = Buffer.allocUnsafe(64 * 1024)
    for (;;) {
      const read = fs.readSync(fd, buf, 0, buf.length, null)
      if (read <= 0) break
      hash.update(read === buf.length ? buf : buf.subarray(0, read))
    }
    const digest = hash.digest('hex')
    if (shaCache.size >= SHA_CACHE_LIMIT) {
      const oldest = shaCache.keys().next().value
      if (oldest !== undefined) shaCache.delete(oldest)
    }
    shaCache.set(filePath, { size, mtime, digest })
    return digest
  } catch {
    return undefined
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch { /* ignore */ }
    }
  }
}

/**
 * 宽松签名：**同一次运行的副本一定同这个 key**，但不同运行也可能撞上。
 *
 * 典型场景：跑一次 ComfyUI，ComfyUI 自己存了一份（`moss_8step_00017_.png`），
 * 插件又把结果另存一份（`comfyui-….png`）—— 两张图 seed、像素尺寸、提示词完全一致，
 * 只有路径与文件名不同。
 *
 * 两条历史教训：
 *
 * 1. **提示词不能截断**。之前取前 160 字符，长提示词（模板 + 服装 + 场景，动辄上千字）
 *    前半段都一样，于是不同图撞成同一个 key。实测一条 160 字符的上限造出 124 个假簇，
 *    比"缺运行标识"这一条还狠。
 * 2. **这个 key 不足以判定重复** —— 同一个固定 seed 跑多次时，key 必然相同而图完全不同。
 *    所以它只用来**聚类**，簇内还要看 `promptId`（见 `dedupeItems`）。
 *
 * 刻意**不用内容哈希**：同图经不同编码/后处理后字节不同，哈希不同，反而漏合并。
 *
 * @param item - 列表项。
 */
export function looseKey(item: ListItem): string | undefined {
  const base = looseKeyLegacy(item)
  if (base === undefined) return undefined
  // **必须含媒体类别**：图片与视频若共享同一组 sidecar 字段（同 seed、同提示词），
  // 会被合成一条 —— 视频只剩灯箱里一行路径，删除合并项时还会被一起删掉。
  return `${item.kind ?? 'image'}|${base}`
}

function looseKeyLegacy(item: ListItem): string | undefined {
  if (typeof item.seed !== 'number') return undefined
  const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : ''
  if (prompt === '') return undefined
  return `${item.seed}|${item.width ?? 0}x${item.height ?? 0}|${prompt}`
}

function promptIdOf(item: ListItem): string | undefined {
  return typeof item.promptId === 'string' && item.promptId !== '' ? item.promptId : undefined
}

/**
 * 合并一组"确认是同一张图"的副本。
 *
 * 谁当主项：sidecar 优先（元数据更完整）→ 路径更短（更靠近输出根）→ 修改时间更新。
 */
function mergeGroup(members: Array<ListItem | DedupedItem>): DedupedItem {
  const sorted = members.slice().sort((a, b) => {
    const bySource = (a.metaSource === 'sidecar' ? 0 : 1) - (b.metaSource === 'sidecar' ? 0 : 1)
    if (bySource !== 0) return bySource
    const byDepth = a.path.length - b.path.length
    if (byDepth !== 0) return byDepth
    return b.mtime - a.mtime
  })
  const first = sorted[0] as DedupedItem
  const primary: DedupedItem = { ...first }
  const totalCount = sorted.reduce((sum, item) => sum + (typeof item.duplicateCount === 'number' && item.duplicateCount > 1 ? item.duplicateCount : 1), 0)
  const dupPaths: string[] = []
  const seenDup = new Set<string>([first.path])
  const pushDup = (p: string): void => {
    if (seenDup.has(p) || dupPaths.length >= 20) return
    seenDup.add(p)
    dupPaths.push(p)
  }
  if (Array.isArray(first.duplicates)) {
    for (const extra of first.duplicates) {
      if (typeof extra === 'string') pushDup(extra)
    }
  }
  for (const other of sorted.slice(1)) {
    pushDup(other.path)
    if (Array.isArray(other.duplicates)) {
      for (const extra of other.duplicates) {
        if (typeof extra === 'string') pushDup(extra)
      }
    }
  }
  if (totalCount > 1) {
    primary.duplicateCount = totalCount
    primary.duplicates = dupPaths
  }
  return primary
}

/**
 * 合并重复项：**同一次运行**的多份副本只输出一张，其余记进 `duplicates`。
 *
 * 判据是两段式，缺一不可：
 *
 * 1. 先按 `looseKey`（seed / 尺寸 / 完整提示词）聚类 —— 同一次运行的副本必然落进同一簇
 * 2. 簇内看 `promptId`：出现 **≥2 个不同 promptId** 就说明这是"同一个固定 seed 的多次运行"，
 *    必须按 promptId 再拆开；只有一个 promptId（或一个都没有）才整簇合并
 *
 * 为什么不能直接拿 `promptId` 当唯一判据：ComfyUI 自己存的那份是 PNG 内嵌块，
 * **没有** `comfy.promptId`，而插件另存的那份有。直接要求 promptId 会让这种跨来源副本
 * 永远合不上 —— 实测那占真实数据的 142 组，是主体而不是边缘情况。
 *
 * 为什么簇要拆时"无 promptId 的条目各自独立"：没法确认它属于哪一次运行，
 * 宁可在列表里多显示一张，也不要把它塞进别人的副本组里跟着一起消失。
 *
 * @param items - 已过滤的列表项（保持原有顺序）。
 */
export function dedupeItems(items: ListItem[], options: DedupeOptions = {}): DedupedItem[] {
  interface Bucket { key: string; members: ListItem[] }
  const buckets = new Map<string, Bucket>()
  const order: Array<{ kind: 'single'; item: ListItem } | { kind: 'bucket'; bucket: Bucket }> = []

  for (const item of items) {
    const key = looseKey(item)
    if (key === undefined) {
      order.push({ kind: 'single', item })
      continue
    }
    let bucket = buckets.get(key)
    if (bucket === undefined) {
      bucket = { key, members: [] }
      buckets.set(key, bucket)
      order.push({ kind: 'bucket', bucket })
    }
    bucket.members.push(item)
  }

  const result: DedupedItem[] = []
  const emitted = new Set<string>()

  for (const entry of order) {
    if (entry.kind === 'single') {
      result.push(entry.item)
      continue
    }
    const { bucket } = entry
    const pids = new Set<string>()
    for (const member of bucket.members) {
      const pid = promptIdOf(member)
      if (pid !== undefined) pids.add(pid)
    }

    if (pids.size <= 1) {
      // 同一次运行（或全都缺 promptId）：整簇合并
      if (emitted.has(bucket.key)) continue
      emitted.add(bucket.key)
      result.push(mergeGroup(bucket.members))
      continue
    }

    // ≥2 个不同运行：按 promptId 拆开，无 promptId 的各自独立
    const byPid = new Map<string, ListItem[]>()
    for (const member of bucket.members) {
      const pid = promptIdOf(member)
      if (pid === undefined) continue
      const list = byPid.get(pid) ?? []
      list.push(member)
      byPid.set(pid, list)
    }
    for (const member of bucket.members) {
      const pid = promptIdOf(member)
      if (pid === undefined) {
        result.push(member)
        continue
      }
      if (emitted.has(pid)) continue
      emitted.add(pid)
      result.push(mergeGroup(byPid.get(pid) ?? [member]))
    }
  }
  if (options.contentDedupe !== true || result.length <= 1) return result

  // 第二阶段：可选的内容指纹 / SHA-256 去重（先按 size 分桶，只对 size 相同的候选算哈希）
  const sizeCounts = new Map<number, number>()
  for (const item of result) {
    if (item.size > 0) sizeCounts.set(item.size, (sizeCounts.get(item.size) ?? 0) + 1)
  }
  const digestOf = options.digestOf ?? ((item: ListItem): string | undefined => contentSha256Of(item.path, item.size, item.mtime))
  const byDigest = new Map<string, DedupedItem[]>()
  const itemDigest = new Map<DedupedItem, string>()
  for (const item of result) {
    if (item.size <= 0 || (sizeCounts.get(item.size) ?? 0) < 2) continue
    const digest = digestOf(item)
    if (digest === undefined || digest === '') continue
    const key = `${item.kind ?? 'image'}|${item.size}|${digest}`
    itemDigest.set(item, key)
    const group = byDigest.get(key) ?? []
    group.push(item)
    byDigest.set(key, group)
  }

  const finalOut: DedupedItem[] = []
  const emittedDigest = new Set<string>()
  for (const item of result) {
    const key = itemDigest.get(item)
    if (key === undefined) {
      finalOut.push(item)
      continue
    }
    if (emittedDigest.has(key)) continue
    emittedDigest.add(key)
    finalOut.push(mergeGroup(byDigest.get(key) ?? [item]))
  }
  return finalOut
}
