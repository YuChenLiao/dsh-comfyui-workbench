/**
 * 运行注册表：把"提交之后那几分钟"变成可查的状态。
 *
 * 补的是插件原来的空白：出图要 2～6 分钟（实测中位 115 秒、最长 336 秒），
 * 这段时间里用户与模型都不知道任务在跑、排队第几、卡住了还是死了。
 * 完成时才有一条 `followup`。
 *
 * 两条硬约束：
 *
 * ① **进度绝不进对话**。进度是秒级/每 step 的高频数据，对话是回合制 ——
 *    每写一次就要排一轮、唤醒驱动。这里只往内存和盘上写，不碰 session。
 *    一张 30 步的图有 30 条进度、一批 10 张有 300 条；若每条都通知，
 *    比"每张一条"糟一个数量级。
 *
 * ② **状态必须落盘**。通知可能投递失败（会话已关、被压缩替换），用户也可能
 *    想查"上周那批出完了没"。内存里的丢了不影响 ComfyUI 侧，但查不到就白问。
 */

import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { RunEventHub, snapshotRunRecord } from './events.js'
import type { RunRegistryListener } from './events.js'
import { canTransitionRunState, pickRunRecordPatch, RUN_STATES } from './record-schema.js'
import type { RunRecordPatch, RunState } from './record-schema.js'

export { canTransitionRunState } from './record-schema.js'
export type { RunRecordPatch, RunState } from './record-schema.js'

/** 缓存的一帧预览图（内存态，不落盘）。 */
export interface CachedPreview {
  /** `image/jpeg` 或 `image/png`。 */
  mime: string
  /** 图像字节。 */
  bytes: Uint8Array
  /** 收到时刻（毫秒）。 */
  at: number
  /** 单调递增的帧序号：供 `/run-status` 通知前端“已有新帧”，避免空刷与误触发 onError。 */
  seq: number
}

/** 进度（P2 接 WebSocket 后会更细；P1 只有排队位）。 */
export interface RunProgress {
  /** 已完成步数。 */
  value: number
  /** 总步数。 */
  max: number
  /** 当前节点 id（P2 才有）。 */
  node?: string
}

/** 产物摘要。 */
export interface RunArtifactRef {
  path: string
  bytes: number
  width?: number
  height?: number
}

/** 一条运行记录。 */
export interface RunRecord {
  promptId: string
  workflowId: string
  /**
   * 单调递增的登记序号。
   *
   * 排序不能只靠 `submittedAt` —— 批量提交的几条会挤在同一毫秒，
   * 时间戳相同时顺序不确定，"最近提交的在最前"就会失效。
   */
  seq: number
  state: RunState
  /** 属于哪一批（批量提交时）。 */
  batchId?: string
  /** 发起这次运行的工具调用 id（与对话流 ToolRunCard 的 callId 同源，供同步执行期轮询进度）。 */
  callId?: string
  submittedAt: number
  startedAt?: number
  finishedAt?: number
  /** 排队位次；1 表示下一个就轮到它。 */
  queuePosition?: number
  progress?: RunProgress
  artifacts?: RunArtifactRef[]
  error?: { code: string; message: string; kind?: string }
  /** 进程重启后从盘上读回的、当时还在跑的那些 —— 状态已不可知。 */
  stale?: boolean
}

/** 最多保留多少条。更早的丢弃，避免 runs.json 无限增长。 */
const MAX_RECORDS = 200

/** 单帧潜空间预览上限（2 MB）：正常 JPEG 几十 KB，超大帧直接丢弃以防异常节点占内存。 */
export const MAX_PREVIEW_BYTES = 2 * 1024 * 1024

/** 文件名。 */
const FILE_NAME = 'runs.json'

/** 已收敛终态集合：一旦进入这些状态，禁止被迟到的活跃态（queued / running / unknown）或纯进度补丁覆写回退。 */
const TERMINAL_STATES = new Set<RunState>(['done', 'failed', 'cancelled'])

/**
 * 落盘合并：盘上记录为底，本实例改过（dirty）的记录覆盖上去。
 *
 * 规则：
 * - 本实例没改过的记录一律以盘为准（别的写入者可能已经推进了它）；
 * - 盘上已是终态而内存仍是活跃 / unknown，保留盘上终态（禁止回退）；
 * - 盘上是 `done` 而内存是其它终态，保留 `done`：产物已落盘是最强事实，
 *   不能被另一个实例迟到的「全部中断」改成 cancelled / failed。
 *
 * **只合并到写出的文件，不回灌内存**：外来记录进了内存会被当成本实例的活跃任务
 * （面板常驻 running、「全部中断」去取消别人的任务）。
 */
function mergeRecordsForFlush(
  diskRecords: readonly RunRecord[],
  memRecords: ReadonlyMap<string, RunRecord>,
  dirtyIds: ReadonlySet<string>,
): RunRecord[] {
  const merged = new Map<string, RunRecord>()
  for (const diskRec of diskRecords) {
    merged.set(diskRec.promptId, diskRec)
  }
  for (const [id, memRec] of memRecords) {
    const diskRec = merged.get(id)
    if (diskRec === undefined) {
      merged.set(id, memRec)
      continue
    }
    if (!dirtyIds.has(id)) {
      merged.set(id, diskRec)
      continue
    }
    const diskTerminal = TERMINAL_STATES.has(diskRec.state)
    if (diskTerminal && !TERMINAL_STATES.has(memRec.state)) {
      merged.set(id, diskRec)
    } else if (diskRec.state === 'done' && memRec.state !== 'done') {
      merged.set(id, diskRec)
    } else {
      merged.set(id, memRec)
    }
  }
  return [...merged.values()]
    .sort((a, b) => {
      const ta = Math.max(a.finishedAt ?? 0, a.startedAt ?? 0, a.submittedAt)
      const tb = Math.max(b.finishedAt ?? 0, b.startedAt ?? 0, b.submittedAt)
      return tb - ta || b.seq - a.seq
    })
    .slice(0, MAX_RECORDS)
}

/**
 * 运行注册表。
 *
 * 单例由 runtime 持有（不是模块级变量）—— 多 entry 各有一份 bundle，
 * 模块级状态会各自分裂（终端面板踩过这个坑）。
 */
export class RunRegistry {
  private readonly records = new Map<string, RunRecord>()
  /** 自上次落盘后本实例修改过的 promptId，供多写入者 flush 合并时判定归属。 */
  private readonly dirtyIds = new Set<string>()
  /** 下一个登记序号；从盘上读回时取最大值 +1，重启后仍单调。 */
  private nextSeq = 1
  /** 下一个预览帧序号（纯内存，每次写入新帧自增）。 */
  private nextPreviewSeq = 1
  /** 落盘路径；为空则只在内存里。 */
  private readonly filePath: string | undefined
  private writeTimer: NodeJS.Timeout | undefined
  private dirty = false
  /**
   * 最新一帧潜空间预览图。
   *
   * **只在内存、运行结束即清、绝不落盘**：一帧几十 KB，30 步的图会推几十帧，
   * 写盘纯属浪费；而且它是"此刻正在画什么"的瞬时信息，重启后毫无意义。
   */
  private readonly previews = new Map<string, CachedPreview>()
  private readonly events = new RunEventHub()

  /**
   * @param outputDir - 会话产物目录（写 `<dir>/runs.json`）。不传则纯内存。
   */
  constructor(outputDir?: string) {
    this.filePath = outputDir === undefined ? undefined : path.join(outputDir, FILE_NAME)
    if (this.filePath !== undefined) this.load()
  }

  /** 从盘上读回历史。进程重启时还在跑的，标成 stale。 */
  private load(): void {
    if (this.filePath === undefined) return
    let parsed: unknown
    try {
      if (!fs.existsSync(this.filePath)) return
      parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'))
    } catch {
      // 文件坏了不该让注册表起不来 —— 当作空表，下次写会覆盖
      return
    }
    if (!Array.isArray(parsed)) return
    for (const raw of parsed) {
      if (raw === null || typeof raw !== 'object') continue
      const record = raw as RunRecord
      if (typeof record.promptId !== 'string' || record.promptId === '') continue
      // 重启后原来在跑/排队的已经无从得知，标 stale 而不是留在 running 让人等
      if (record.state === 'queued' || record.state === 'running') {
        record.state = 'unknown'
        record.stale = true
      }
      this.records.set(record.promptId, record)
      if (typeof record.seq === 'number' && record.seq >= this.nextSeq) this.nextSeq = record.seq + 1
    }
  }

  /**
   * 内存裁剪。
   *
   * **先淘汰终态**（done / failed / unknown），只有全是 active 时才退回按 seq 淘汰 ——
   * 否则 200 条都在跑的时候，新提交一条会把最老的 running 删掉：面板上那条正在跑的
   * 任务凭空消失，之后的 update 也变成静默空操作。
   */
  private trim(): void {
    if (this.records.size < MAX_RECORDS) return
    const all = [...this.records.values()]
    const finished = all.filter(record => record.state !== 'queued' && record.state !== 'running')
      .sort((a, b) => a.seq - b.seq)
    const active = all.filter(record => record.state === 'queued' || record.state === 'running')
      .sort((a, b) => a.seq - b.seq)
    const need = this.records.size - MAX_RECORDS + 1
    // 终态不够就再动 active（极端情况：全都在跑），但那是不得已
    for (const record of [...finished, ...active].slice(0, Math.max(0, need))) {
      this.records.delete(record.promptId)
      this.previews.delete(record.promptId)
      if (this.events.hasListeners) this.events.emit({ kind: 'evict', promptId: record.promptId, reason: 'trim' })
    }
  }

  /** 攒一下再写：进度更新很频繁，每次落盘会拖慢轮询。 */
  private scheduleFlush(): void {
    if (this.filePath === undefined) return
    this.dirty = true
    if (this.writeTimer !== undefined) return
    this.writeTimer = setTimeout(() => {
      this.writeTimer = undefined
      this.flush()
    }, 1_000)
    this.writeTimer.unref?.()
  }

  /** 立即落盘（插件卸载时用）。合并同目录其他写入者已落盘的记录，且写入失败时保留 dirty 以便后续重试。 */
  flush(): void {
    if (this.filePath === undefined || !this.dirty) return
    let tmp: string | undefined
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      let diskRecords: RunRecord[] = []
      try {
        if (fs.existsSync(this.filePath)) {
          const raw: unknown = JSON.parse(fs.readFileSync(this.filePath, 'utf8'))
          if (Array.isArray(raw)) {
            diskRecords = raw.filter((item): item is RunRecord =>
              item !== null && typeof item === 'object' && typeof (item as { promptId?: unknown }).promptId === 'string' && (item as { promptId: string }).promptId !== '')
          }
        }
      } catch {
        diskRecords = []
      }
      const all = mergeRecordsForFlush(diskRecords, this.records, this.dirtyIds)
      // 外来记录不回灌内存，但序号要跟上：减少两个实例从同一基数递增撞号
      for (const rec of diskRecords) {
        if (typeof rec.seq === 'number' && rec.seq >= this.nextSeq) this.nextSeq = rec.seq + 1
      }
      // 先写进程+时间戳唯一临时文件再 rename：避免多写入者踩同一个 .tmp 文件
      tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`
      fs.writeFileSync(tmp, `${JSON.stringify(all, null, 1)}\n`, 'utf8')
      fs.renameSync(tmp, this.filePath)
      tmp = undefined
      this.dirty = false
      this.dirtyIds.clear()
    } catch {
      // 保留 dirty=true 以便后续写入重试；内存查询仍可用。
      // rename 失败（Windows 上目标被占用常见 EPERM/EBUSY）时清掉本次临时文件，不留垃圾。
      if (tmp !== undefined) {
        try {
          fs.unlinkSync(tmp)
        } catch {
          // 已不存在
        }
      }
    }
  }

  /**
   * 登记一次提交。
   *
   * @param promptId - ComfyUI 给的 id。
   * @param workflowId - 工作流 id。
   * @param batchId - 批量提交时的批次标识。
   * @param callId - 工具调用 id（同步/异步卡片实时查询进度用）。
   */
  submit(promptId: string, workflowId: string, batchId?: string, callId?: string): void {
    this.trim()
    const record: RunRecord = {
      promptId,
      workflowId,
      seq: this.nextSeq++,
      state: 'queued',
      submittedAt: Date.now(),
      ...(batchId === undefined ? {} : { batchId }),
      ...(callId === undefined || callId === '' ? {} : { callId }),
    }
    this.records.set(promptId, record)
    this.dirtyIds.add(promptId)
    this.scheduleFlush()
    if (this.events.hasListeners) this.events.emit({ kind: 'submit', promptId, record: snapshotRunRecord(record) })
  }

  /**
   * 更新状态。只合并传入的字段。
   *
   * 终态（done / failed / cancelled）不允许被迟到的队列快照或进度心跳改回活跃态；
   * cancelled 也不允许被迟到的 failed 覆盖。
   *
   * @param promptId - 运行 id。
   * @param patch - 要改的字段。
   */
  update(promptId: string, patch: object): void {
    const current = this.records.get(promptId)
    if (current === undefined) return
    const clean = pickRunRecordPatch(patch)
    const nextState = clean.state as RunState | undefined
    if (nextState !== undefined && (typeof nextState !== 'string' || !RUN_STATES.includes(nextState) || !canTransitionRunState(current.state, nextState))) {
      return
    }
    if (TERMINAL_STATES.has(current.state) && nextState === undefined) {
      const keys = Object.keys(clean)
      if (keys.length === 0 || keys.every(k => k === 'progress' || k === 'queuePosition' || k === 'startedAt')) return
    }
    if (current.state === 'unknown' && (nextState === 'running' || nextState === 'queued')) {
      delete current.error
      delete current.finishedAt
      delete current.stale
      if (!Object.prototype.hasOwnProperty.call(clean, 'queuePosition')) delete current.queuePosition
      if (!Object.prototype.hasOwnProperty.call(clean, 'progress')) delete current.progress
    }
    const before = structuredClone(current)
    Object.assign(current, clean)
    if (isDeepStrictEqual(before, current)) return
    this.dirtyIds.add(promptId)
    // 进终态就丢掉预览帧：再没有谁会看"上一张已经画完的中间态"。
    const state = current.state
    const previewDropped = (state === 'done' || state === 'failed' || state === 'cancelled' || state === 'unknown')
      && this.previews.delete(promptId)
    this.scheduleFlush()
    if (this.events.hasListeners) {
      this.events.emit({ kind: 'update', promptId, record: snapshotRunRecord(current) })
      if (previewDropped) this.events.emit({ kind: 'preview_dropped', promptId })
    }
  }

  /**
   * 有则更新、无则补建。供续查在记录被 `MAX_RECORDS` 淘汰或 `runs.json` 被清后，
   * 把真实观测到的活跃/终态写回注册表；仍走同一套状态转移与字段白名单。
   *
   * 满 200 条且全部活跃时不回填历史终态，避免旧任务挤掉正在跑的任务。
   */
  upsert(
    promptId: string,
    workflowId: string,
    patch: RunRecordPatch,
    options?: { submittedAt?: number; durationMs?: number },
  ): boolean {
    const clean = pickRunRecordPatch(patch)
    const nextState = clean.state as RunState | undefined
    if (nextState !== undefined && (typeof nextState !== 'string' || !RUN_STATES.includes(nextState))) {
      return false
    }
    if (this.records.has(promptId)) {
      this.update(promptId, patch)
      return true
    }
    if (
      this.records.size >= MAX_RECORDS
      && this.activeCount() >= MAX_RECORDS
      && (nextState === 'done' || nextState === 'failed' || nextState === 'cancelled' || nextState === 'unknown')
    ) {
      return false
    }
    this.trim()
    const now = Date.now()
    const submittedAt = options?.submittedAt
      ?? (options?.durationMs === undefined
        ? now
        : Math.max(0, (clean.finishedAt ?? now) - options.durationMs))
    this.records.set(promptId, {
      promptId,
      workflowId,
      seq: this.nextSeq++,
      state: 'queued',
      submittedAt,
    })
    this.dirtyIds.add(promptId)
    this.scheduleFlush()
    if (this.events.hasListeners) {
      this.events.emit({ kind: 'submit', promptId, record: snapshotRunRecord(this.records.get(promptId)!) })
    }
    if (Object.keys(clean).length > 0) this.update(promptId, clean)
    return true
  }

  /**
   * 存一帧预览图（覆盖上一帧）。
   *
   * 只保留最新一帧：预览的用途是"现在画到什么样"，历史帧没有任何消费方。
   *
   * @param promptId - 运行 id。
   * @param mime - 图像 MIME。
   * @param bytes - 图像字节。
   */
  setPreview(promptId: string, mime: string, bytes: Uint8Array): void {
    // 没有这条运行记录就别攒垃圾（可能是上一条已结束的迟到帧）。
    const record = this.records.get(promptId)
    if (record === undefined) return
    // 终态/unknown 之后到来的帧同样是迟到的，缓存它会留下永远不会清的陈旧预览。
    if (record.state !== 'queued' && record.state !== 'running') return
    // 空帧或超过上限（2 MB）的异常帧直接丢弃，不占内存。
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_PREVIEW_BYTES) return
    const entry = { mime, bytes, at: Date.now(), seq: this.nextPreviewSeq++ }
    this.previews.set(promptId, entry)
    if (this.events.hasListeners) {
      this.events.emit({
        kind: 'preview',
        promptId,
        record: snapshotRunRecord(record),
        preview: { mime, seq: entry.seq, bytes: new Uint8Array(bytes) },
      })
    }
  }

  /**
   * 取最新一帧预览图。
   *
   * @param promptId - 运行 id。
   */
  preview(promptId: string): CachedPreview | undefined {
    return this.previews.get(promptId)
  }

  /** 丢弃某条运行的预览帧（运行结束时）。 */
  dropPreview(promptId: string): void {
    if (this.previews.delete(promptId) && this.events.hasListeners) {
      this.events.emit({ kind: 'preview_dropped', promptId })
    }
  }

  /** 订阅同进程内的运行状态/预览变化；返回幂等退订函数。 */
  subscribe(listener: RunRegistryListener): () => void {
    return this.events.subscribe(listener)
  }

  /** 查询一条。 */
  get(promptId: string): RunRecord | undefined {
    return this.records.get(promptId)
  }

  /**
   * 列出记录。
   *
   * @param filter - 按状态 / 批次 / 工具调用 id 筛；不传则全部。
   * @param limit - 最多几条，默认 20。
   */
  list(filter?: { state?: string; batchId?: string; callId?: string; limit?: number }): RunRecord[] {
    let all = [...this.records.values()]
    if (filter?.state !== undefined) all = all.filter(record => record.state === filter.state)
    if (filter?.batchId !== undefined) all = all.filter(record => record.batchId === filter.batchId)
    if (filter?.callId !== undefined) all = all.filter(record => record.callId === filter.callId)
    all.sort((a, b) => b.seq - a.seq)
    return all.slice(0, Math.max(1, Math.min(200, filter?.limit ?? 20)))
  }

  /** 还有几条在跑/排队。 */
  activeCount(): number {
    let count = 0
    for (const record of this.records.values()) {
      if (record.state === 'queued' || record.state === 'running') count += 1
    }
    return count
  }

  /** 清空（测试用）。 */
  clear(): void {
    this.records.clear()
    this.previews.clear()
    this.dirtyIds.clear()
    this.dirty = false
    if (this.events.hasListeners) this.events.emit({ kind: 'clear' })
  }
}
