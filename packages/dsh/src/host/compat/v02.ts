/**
 * 服务端宿主兼容层：DSH 0.2.x（Cordis 4.0.x 遗留契约）。
 *
 * 将来正式放弃 0.2.x 支持时，删除本文件及公共适配层中的回退引用即可。
 * 仅收口与 0.3.x 分叉的三处遗留契约：
 *   1. 根上下文：`ctx.root` 普通属性（Cordis 4.0.x）
 *   2. 回合边界：`ctx.get('sessionProjections').stateOf(session, 'turnBoundary')`（0.3.0 起已 @deprecated）
 *   3. 上下文压缩世代：`session.contextEpoch / compactionSeq / compactionCount / epoch`
 */
import { describeActual, HostContractError } from '@cwb/core/foundation'
import type { HostContext } from '../types.js'
import type { RootResolveAttempt, TurnBoundaryReader } from './types.js'

/** 宿主 `sessionProjections` 服务的最小面（DSH 0.2.x 兼容回退）。 */
interface SessionProjectionsLike {
  stateOf: (session: unknown, key: string) => unknown
}

/** 尝试按 Cordis 4.0.x 契约读取根上下文普通属性（`ctx.root`）。 */
export function tryResolveHostRootV02(ctx: HostContext): RootResolveAttempt {
  const candidate = ctx as unknown as { root?: unknown }
  try {
    const viaProperty = candidate.root
    if (viaProperty !== undefined && viaProperty !== null) return { value: viaProperty }
    return {}
  } catch (error) {
    return { error }
  }
}

/**
 * 尝试按 DSH 0.2.x 契约解析回合边界读取器（`sessionProjections.stateOf(session, 'turnBoundary')`）。
 *
 * 可选服务未安装时静默返回 `undefined`；存在但契约损坏则上报 `HostContractError`。
 */
export function tryResolveTurnBoundaryV02(
  ctx: HostContext,
  onContractError?: (error: HostContractError) => void,
): TurnBoundaryReader | undefined {
  let raw: unknown
  try {
    raw = ctx.get?.('sessionProjections')
  } catch (error) {
    onContractError?.(new HostContractError({
      surface: 'server',
      capability: 'sessionProjections',
      feature: 'get',
      expected: 'SessionProjections service | undefined',
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
    }))
    return undefined
  }
  if (raw === undefined || raw === null) return undefined
  if (typeof (raw as Partial<SessionProjectionsLike>).stateOf !== 'function') {
    onContractError?.(new HostContractError({
      surface: 'server',
      capability: 'sessionProjections',
      feature: 'stateOf',
      expected: 'function',
      actual: describeActual(typeof raw === 'object' ? (raw as { stateOf?: unknown }).stateOf ?? raw : raw),
    }))
    return undefined
  }
  const service = raw as SessionProjectionsLike
  return {
    source: 'sessionProjections',
    read: session => service.stateOf(session, 'turnBoundary'),
  }
}

/**
 * 按 DSH 0.2.x 遗留字段探测上下文压缩世代。
 */
export function extractContextEpochV02(session: Record<string, unknown>): string | number | undefined {
  for (const key of ['contextEpoch', 'compactionSeq', 'compactionCount', 'epoch']) {
    const val = session[key]
    if (typeof val === 'number' && Number.isFinite(val)) return val
    if (typeof val === 'string' && val.trim() !== '') return val.trim()
  }
  return undefined
}
