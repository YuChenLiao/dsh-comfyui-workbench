import type { RunRecord } from './registry.js'

/** 一条运行的状态。 */
export type RunState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'unknown'

export const RUN_STATES: readonly RunState[] = ['queued', 'running', 'done', 'failed', 'cancelled', 'unknown']
const ALL_STATES: ReadonlySet<RunState> = new Set(RUN_STATES)

/**
 * 进程内状态转移表。
 *
 * 不是所有“终态”都必须吸收：`failed` 可能是重试耗尽或鉴权失败，后续拿到了
 * 真实产物仍应升级为 `done`；`unknown` 只是本次观察结束，新证据可以恢复活跃态。
 * 反过来，`running` 不能被迟到的 `/queue` pending 快照拉回 `queued`，已经确认的
 * `done` 也不能被另一条路径的失败回写覆盖。
 */
const ALLOWED_RUN_TRANSITIONS: Record<RunState, ReadonlySet<RunState>> = {
  queued: ALL_STATES,
  running: new Set<RunState>(['running', 'done', 'failed', 'cancelled', 'unknown']),
  unknown: ALL_STATES,
  done: new Set<RunState>(['done']),
  failed: new Set<RunState>(['failed', 'done']),
  cancelled: new Set<RunState>(['cancelled', 'done']),
}

/** 判断一个状态转移是否符合 RunRegistry 的单调契约。 */
export function canTransitionRunState(current: RunState, next: RunState): boolean {
  return ALLOWED_RUN_TRANSITIONS[current]?.has(next) === true
}

/** 调用方可写的运行字段；身份与登记时间只能由 RunRegistry 自己维护。 */
export type RunRecordPatch = Omit<Partial<RunRecord>, 'promptId' | 'workflowId' | 'seq' | 'submittedAt'>

const RUN_RECORD_PATCH_FIELDS: readonly (keyof RunRecordPatch)[] = [
  'state',
  'batchId',
  'callId',
  'startedAt',
  'finishedAt',
  'queuePosition',
  'progress',
  'artifacts',
  'error',
  'stale',
]

/** 运行时白名单：即使 JS 调用方强传身份字段，也不能污染内部记录。 */
export function pickRunRecordPatch(patch: object): RunRecordPatch {
  const source = patch as Record<string, unknown>
  const clean: Record<string, unknown> = {}
  for (const field of RUN_RECORD_PATCH_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(source, field)) clean[field] = source[field]
  }
  if (clean.state === undefined) delete clean.state
  return clean as RunRecordPatch
}
