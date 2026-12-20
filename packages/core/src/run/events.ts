import type { RunRecord } from './registry.js'

/** RunRegistry 对外派发的同步事件（仅同进程）。 */
export type RunRegistryEvent =
  | { kind: 'submit'; promptId: string; record: Readonly<RunRecord> }
  | { kind: 'update'; promptId: string; record: Readonly<RunRecord> }
  | { kind: 'preview'; promptId: string; record: Readonly<RunRecord>; preview: { mime: string; seq: number; bytes: Uint8Array } }
  | { kind: 'preview_dropped'; promptId: string }
  | { kind: 'evict'; promptId: string; reason: 'trim' }
  | { kind: 'clear' }

export type RunRegistryListener = (event: RunRegistryEvent) => void

/** 给回调的快照必须与内部存储断开；嵌套的产物/进度/错误也要一起复制。 */
export function snapshotRunRecord(record: RunRecord): RunRecord {
  return structuredClone(record)
}

function copyEvent(event: RunRegistryEvent): RunRegistryEvent {
  if (event.kind === 'preview') {
    return {
      ...event,
      record: snapshotRunRecord(event.record as RunRecord),
      preview: { ...event.preview, bytes: new Uint8Array(event.preview.bytes) },
    }
  }
  if (event.kind === 'submit' || event.kind === 'update') {
    return { ...event, record: snapshotRunRecord(event.record as RunRecord) }
  }
  return { ...event }
}

/**
 * 进程内监听者集合。单个 listener 抛错只吞掉该回调；派发前给集合拍快照，
 * 回调内退订/新增不会改变本次遍历。多个 listener 各拿独立事件副本，避免前一个
 * 回调改坏后一个将要读到的快照。
 */
export class RunEventHub {
  private readonly listeners = new Set<RunRegistryListener>()

  get hasListeners(): boolean {
    return this.listeners.size > 0
  }

  subscribe(listener: RunRegistryListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  emit(event: RunRegistryEvent): void {
    if (this.listeners.size === 0) return
    const targets = [...this.listeners]
    for (const listener of targets) {
      try {
        listener(targets.length === 1 ? event : copyEvent(event))
      } catch {
        // 清单播报失败不能影响其他订阅者，也不能影响注册表自身落盘。
      }
    }
  }
}
