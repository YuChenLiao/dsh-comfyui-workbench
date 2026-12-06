/**
 * 宿主契约错误（`HostContractError`）与测试上下文显式标记。
 *
 * 严格区分两件事：
 * 1. **可选插件/服务未安装**（`ctx.get(name)` 返回 `undefined`/`null` 或可选 `inject` 未触发）：静默降级，不算错误；
 * 2. **宿主接口契约破坏**（服务存在但缺少预期方法、或 `ctx.effect`/`slots` 等核心依赖不合法）：
 *    必选核心依赖 Fail-Fast 抛错；可选依赖破坏性变更隔离捕获并上报至 `hostContractErrors`。
 *
 * 注意：本模块零 `node:*` 依赖，服务端与 Web 客户端适配层共用。
 */

export type HostSurface = 'server' | 'client'
export type HostContractSeverity = 'fatal' | 'degraded'

export interface HostContractDetails {
  surface: HostSurface
  capability: string
  feature: string
  expected: string
  actual: string
}

export interface HostContractIssue extends HostContractDetails {
  timestamp: number
  severity: HostContractSeverity
  message: string
}

/** 显式测试上下文标记（单测传空 `{}` 等假上下文时必须显式标记，而不是在生产路径放松判空）。 */
export const HOST_TEST_CONTEXT: symbol = Symbol.for('cwb.host.testContext')

export function markTestContext<T extends object>(ctx: T): T {
  try {
    Object.defineProperty(ctx, HOST_TEST_CONTEXT, {
      value: true,
      configurable: true,
      enumerable: false,
      writable: true,
    })
  } catch {
    ;(ctx as Record<symbol, unknown>)[HOST_TEST_CONTEXT] = true
  }
  return ctx
}

export function isTestContext(ctx: unknown): boolean {
  if (ctx === null || typeof ctx !== 'object') return false
  try {
    const bag = ctx as Record<symbol, unknown> & { __cwbTest?: unknown }
    return bag[HOST_TEST_CONTEXT] === true || bag.__cwbTest === true
  } catch {
    return false
  }
}

/** 用简洁无敏感信息的方式描述实际拿到的值形状。 */
export function describeActual(value: unknown): string {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (Array.isArray(value)) return `array(len=${value.length})`
  if (typeof value === 'object') {
    try {
      const keys = Object.keys(value as Record<string, unknown>).slice(0, 6)
      return keys.length === 0 ? 'object(empty)' : `object(${keys.join(',')})`
    } catch {
      return 'object'
    }
  }
  return typeof value
}

export class HostContractError extends Error {
  readonly surface: HostSurface
  readonly capability: string
  readonly feature: string
  readonly expected: string
  readonly actual: string

  constructor(details: HostContractDetails, message?: string) {
    super(
      message
        ?? `[host-contract:${details.surface}] ${details.capability}.${details.feature} 契约不匹配：期望 ${details.expected}，实际 ${details.actual}`,
    )
    this.name = 'HostContractError'
    this.surface = details.surface
    this.capability = details.capability
    this.feature = details.feature
    this.expected = details.expected
    this.actual = details.actual
  }

  toIssue(severity: HostContractSeverity = 'degraded'): HostContractIssue {
    return {
      surface: this.surface,
      capability: this.capability,
      feature: this.feature,
      expected: this.expected,
      actual: this.actual,
      timestamp: Date.now(),
      severity,
      message: this.message,
    }
  }
}

/** 跨 esbuild 多 bundle 结构化判定是否是 HostContractError。 */
export function isHostContractError(error: unknown): error is HostContractError {
  if (error instanceof HostContractError) return true
  if (error === null || typeof error !== 'object') return false
  const bag = error as Record<string, unknown>
  return bag.name === 'HostContractError'
    && (bag.surface === 'server' || bag.surface === 'client')
    && typeof bag.capability === 'string'
    && typeof bag.feature === 'string'
    && typeof bag.expected === 'string'
    && typeof bag.actual === 'string'
}

export function hostContractKey(details: Pick<HostContractDetails, 'surface' | 'capability' | 'feature' | 'expected' | 'actual'>): string {
  return `${details.surface}:${details.capability}:${details.feature}:${details.expected}:${details.actual}`
}

export interface HostContractCollector {
  list: () => HostContractIssue[]
  record: (error: HostContractError, severity?: HostContractSeverity) => HostContractIssue
  clear: () => void
}

/** 去重收集契约告警，避免高频轮询 / 多次渲染无限膨胀。 */
export function createHostContractCollector(limit = 50): HostContractCollector {
  const byKey = new Map<string, HostContractIssue>()
  return {
    list: () => [...byKey.values()],
    record: (error, severity = 'degraded') => {
      const key = hostContractKey(error)
      const prev = byKey.get(key)
      const nextSeverity: HostContractSeverity = prev?.severity === 'fatal' || severity === 'fatal' ? 'fatal' : 'degraded'
      const issue = error.toIssue(nextSeverity)
      if (!byKey.has(key) && byKey.size >= limit) {
        const firstKey = byKey.keys().next().value
        if (firstKey !== undefined) byKey.delete(firstKey)
      }
      byKey.set(key, issue)
      return issue
    },
    clear: () => {
      byKey.clear()
    },
  }
}
