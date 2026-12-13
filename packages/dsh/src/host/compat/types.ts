/**
 * 服务端宿主代际兼容层的共享契约类型。
 */

/** 根上下文探测结果：命中返回值，抛错记录原始异常以便聚合诊断。 */
export interface RootResolveAttempt {
  value?: unknown
  error?: unknown
}

/** 回合边界读取器（用于 `deliverables/presented` 确认 open turn 与 turn 号）。 */
export interface TurnBoundaryReader {
  source: 'agents' | 'sessionProjections'
  read: (session: unknown) => unknown
}
