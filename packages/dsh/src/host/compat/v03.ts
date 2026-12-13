/**
 * 服务端宿主兼容层：DSH 0.3.x（含 Cordis 4.2+ / DSH 0.2.3-alpha.2+ 已提前迁入的能力）。
 *
 * 仅收口与 0.2.x 分叉或 0.3.x 专属的四处服务端契约：
 *   1. 根上下文：`ctx[Symbol.for('cordis.root')]`（Cordis 4.2+）
 *   2. 回合边界：`ctx.get('agents').turnBoundaryOf(session)`（DSH 0.3.0+ 非废弃入口）
 *   3. 上下文压缩世代：`session.surface.replaceGeneration`（DSH 0.3.0+）
 *   4. 工具 JSON Schema 规整：`type: [...]` / `anyOf` → `oneOf`（DSH 0.3.0 PTC `assertSupportedJsonSchema` 子集）
 */
import { describeActual, HostContractError } from '@cwb/core/foundation'
import type { HostContext } from '../types.js'
import type { RootResolveAttempt, TurnBoundaryReader } from './types.js'

/**
 * Cordis 4.2+ 根上下文 symbol 键（`Symbol.for('cordis.root')`）。
 *
 * 用 `Symbol.for` 而不是 `import { Context }`：本包不引入 cordis 运行时依赖。
 */
export const HOST_ROOT_SYMBOL: symbol = Symbol.for('cordis.root')

/** 宿主 `agents` 服务的最小面（DSH 0.3.0+ 推荐的 turnBoundary 读取入口）。 */
interface HostAgentsLike {
  turnBoundaryOf: (session: unknown) => unknown
}

/** 尝试按 Cordis 4.2+ 契约读取根上下文（`ctx[Symbol.for('cordis.root')]`）。 */
export function tryResolveHostRootV03(ctx: HostContext): RootResolveAttempt {
  const candidate = ctx as unknown as Record<symbol, unknown>
  try {
    const viaSymbol = candidate[HOST_ROOT_SYMBOL]
    if (viaSymbol !== undefined && viaSymbol !== null) return { value: viaSymbol }
    return {}
  } catch (error) {
    return { error }
  }
}

/**
 * 尝试按 DSH 0.3.0+ 契约解析回合边界读取器（`ctx.get('agents').turnBoundaryOf`）。
 *
 * 未安装 `agents` 时静默返回 `undefined`（交由上层回退 0.2.x）；
 * 若服务存在但接口契约损坏则上报 `HostContractError`。
 */
export function tryResolveTurnBoundaryV03(
  ctx: HostContext,
  onContractError?: (error: HostContractError) => void,
): TurnBoundaryReader | undefined {
  let rawAgents: unknown
  try {
    rawAgents = ctx.get?.('agents')
  } catch (error) {
    onContractError?.(new HostContractError({
      surface: 'server',
      capability: 'agents',
      feature: 'get',
      expected: 'AgentRegistry service | undefined',
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
    }))
    return undefined
  }
  if (rawAgents === undefined || rawAgents === null) return undefined
  if (typeof (rawAgents as Partial<HostAgentsLike>).turnBoundaryOf === 'function') {
    const agents = rawAgents as HostAgentsLike
    return {
      source: 'agents',
      read: session => agents.turnBoundaryOf(session),
    }
  }
  onContractError?.(new HostContractError({
    surface: 'server',
    capability: 'agents',
    feature: 'turnBoundaryOf',
    expected: 'function',
    actual: describeActual(typeof rawAgents === 'object' ? (rawAgents as { turnBoundaryOf?: unknown }).turnBoundaryOf ?? rawAgents : rawAgents),
  }))
  return undefined
}

/**
 * 按 DSH 0.3.0+ 契约从 `Session.surface.replaceGeneration` 提取上下文压缩世代。
 */
export function extractContextEpochV03(session: Record<string, unknown>): string | undefined {
  const surface = session.surface
  if (surface !== null && surface !== undefined && typeof surface === 'object') {
    const gen = (surface as { replaceGeneration?: unknown }).replaceGeneration
    if (typeof gen === 'number' && Number.isFinite(gen)) return `surface:${gen}`
  }
  return undefined
}

/**
 * 将通用 JSON Schema 规整为 DSH 0.3.0 `assertSupportedJsonSchema`（含 PTC `tools:sdk`）接受的子集：
 *   1. `type: ['a', 'b']` 数组联合类型 → `oneOf: [{ type: 'a' }, { type: 'b' }]`（保留注解字段）；
 *   2. `anyOf: [...]` → `oneOf: [...]`；
 *   3. 递归处理 `properties`、`items`、`oneOf`，不修改原始对象。
 *
 * 收口在 DSH 适配层，确保 `@cwb/core` 保持宿主无关、无需为 DSH 0.3.0 的子集约束改动工具声明。
 */
export function normalizeJsonSchemaForV03(node: unknown): unknown {
  if (node === null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(item => normalizeJsonSchemaForV03(item))

  const rec = node as Record<string, unknown>
  const out: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(rec)) {
    if (key === 'type' && Array.isArray(value)) {
      const types = value.filter((item): item is string => typeof item === 'string' && item !== '')
      out.oneOf = types.map(type => ({ type }))
      continue
    }
    if (key === 'anyOf' && Array.isArray(value)) {
      out.oneOf = value.map(branch => normalizeJsonSchemaForV03(branch))
      continue
    }
    if (key === 'properties' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const props: Record<string, unknown> = {}
      for (const [propKey, propSchema] of Object.entries(value as Record<string, unknown>)) {
        props[propKey] = normalizeJsonSchemaForV03(propSchema)
      }
      out.properties = props
      continue
    }
    if (key === 'items') {
      out.items = normalizeJsonSchemaForV03(value)
      continue
    }
    if (key === 'oneOf' && Array.isArray(value)) {
      out.oneOf = value.map(branch => normalizeJsonSchemaForV03(branch))
      continue
    }
    out[key] = value
  }

  return out
}
