import { describeActual, HostContractError, HOST_TEST_CONTEXT, isHostContractError, isTestContext, markTestContext } from '@cwb/core/foundation'
import type { LoggerLike } from '@cwb/core/foundation'
import type { ToolSpec } from '@cwb/core/tools'
import { wrapToolForDsh } from './tool-wrap.js'
import type { DshToolSpec, WrapToolDeps } from './tool-wrap.js'
import type { Disposer, HostContext } from './types.js'

export { HOST_TEST_CONTEXT, HostContractError, isHostContractError, isTestContext, markTestContext }

/** 宿主工具规格的最小面（只要求有工具名）。 */
export interface HostToolSpec {
  name: string
}

/** 宿主 `tools` 服务的最小面。 */
export interface HostToolsService {
  register: (spec: unknown) => Disposer | void
}

/** 注册宿主工具时的可选参数。 */
export interface RegisterHostToolOptions {
  /** 生命周期标签前缀（用于 `ctx.effect`）。 */
  label?: string
  /** 自定义 disposer 追踪器（例如共享 runtime 的 `rt.track`）。 */
  track?: (dispose: Disposer | void) => void
  /** 降级或失败时的日志回调（默认 `console.warn`）。 */
  warn?: (message: string) => void
  /** 拿不到 `tools` 服务时的提示文案。 */
  missingMessage?: string
  /** 注册失败时是否向上抛出（供 `registerTools` 自行收集 `report.failed`）。 */
  throwOnError?: boolean
  /** 宿主服务契约破坏回调（必选服务契约破坏仍会抛出 `HostContractError`）。 */
  onContractError?: (error: HostContractError) => void
  /** 为无 `output.render` 的核心 `ToolSpec` 自动包装 DSH 适配器时的附加依赖。 */
  wrapDeps?: WrapToolDeps
  /** 预留给 v0.9.0 deliverables/presented（局部探测 `sessionProjections`）的挂钩点。 */
  onRegistered?: (spec: HostToolSpec, ctx: HostContext) => void
}

/**
 * 统一封装 `ctx.effect` 存在性检查与生命周期注册。
 *
 * 只有显式标记为测试上下文（`markTestContext(ctx)`）时才允许缺省 `ctx.effect`；
 * 生产环境下缺少 `ctx.effect` 属于宿主核心契约破坏，直接抛 `HostContractError`。
 */
export function onHostDispose(ctx: HostContext, label: string, cleanup: () => void): void {
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => cleanup, label)
    return
  }
  if (isTestContext(ctx)) return
  throw new HostContractError({
    surface: 'server',
    capability: 'cordis.ctx',
    feature: 'effect',
    expected: 'function',
    actual: describeActual(ctx.effect),
  })
}

/**
 * 统一封装路由生命周期注册。
 *
 * `ctx.effect` 存在时把 `mountFn` 挂进作用域，卸载时自动执行返回的清理函数；
 * 显式测试上下文缺省时直接执行 `mountFn`；生产缺失 `ctx.effect` 直接 Fail-Fast 抛 `HostContractError`。
 */
export function mountHostRoutes(ctx: HostContext, label: string, mountFn: () => Disposer): Disposer {
  if (typeof ctx.effect === 'function') {
    let mounted = false
    ctx.effect(() => {
      mounted = true
      return mountFn()
    }, label)
    if (mounted) return () => {}
    return mountFn()
  }
  if (isTestContext(ctx)) return mountFn()
  throw new HostContractError({
    surface: 'server',
    capability: 'cordis.ctx',
    feature: 'effect',
    expected: 'function',
    actual: describeActual(ctx.effect),
  })
}

/** 从宿主上下文安全读取 `tools` 服务（未安装返回 `undefined`；存在但契约破坏抛 `HostContractError`）。 */
export function resolveHostTools(
  ctx: HostContext,
  options?: { onContractError?: (error: HostContractError) => void },
): HostToolsService | undefined {
  const tools = ctx.get?.('tools') as Partial<HostToolsService> | undefined
  if (tools === undefined || tools === null) return undefined
  if (typeof tools.register !== 'function') {
    const err = new HostContractError({
      surface: 'server',
      capability: 'tools',
      feature: 'register',
      expected: 'function',
      actual: describeActual(typeof tools === 'object' ? (tools as { register?: unknown }).register ?? tools : tools),
    })
    options?.onContractError?.(err)
    throw err
  }
  return tools as HostToolsService
}

/**
 * 向宿主注册单个工具，并统一处理判空、disposer 追踪与降级警告。
 */
export function registerHostTool(
  ctx: HostContext,
  spec: HostToolSpec,
  options?: RegisterHostToolOptions,
): boolean {
  const warn = options?.warn ?? ((message: string) => console.warn(message))
  const tools = resolveHostTools(ctx, options?.onContractError === undefined ? undefined : { onContractError: options.onContractError })
  if (tools === undefined) {
    if (options?.missingMessage !== undefined) warn(options.missingMessage)
    return false
  }

  const adaptedSpec: HostToolSpec = (
    typeof (spec as Partial<ToolSpec>).execute === 'function'
    && (spec as Partial<DshToolSpec>).output === undefined
  )
    ? wrapToolForDsh(spec as ToolSpec, options?.wrapDeps)
    : spec

  try {
    const dispose = tools.register(adaptedSpec)
    if (options?.track !== undefined) {
      options.track(dispose)
    } else if (typeof dispose === 'function') {
      onHostDispose(ctx, `${options?.label ?? 'host'}: tool ${adaptedSpec.name}`, dispose)
    }
    options?.onRegistered?.(adaptedSpec, ctx)
    return true
  } catch (error) {
    if (options?.throwOnError === true) throw error
    const message = error instanceof Error ? error.message : String(error)
    warn(`[comfyui-workbench] 工具 ${adaptedSpec.name} 未注册：${message}`)
    return false
  }
}

/**
 * 批量向宿主注册工具；`tools` 服务不可用时只告警一次。
 */
export function registerHostTools(
  ctx: HostContext,
  specs: HostToolSpec[],
  options?: RegisterHostToolOptions,
): number {
  const warn = options?.warn ?? ((message: string) => console.warn(message))
  if (resolveHostTools(ctx, options?.onContractError === undefined ? undefined : { onContractError: options.onContractError }) === undefined) {
    if (options?.missingMessage !== undefined) warn(options.missingMessage)
    return 0
  }

  let registered = 0
  for (const spec of specs) {
    if (registerHostTool(ctx, spec, { ...options, warn })) {
      registered += 1
    }
  }
  return registered
}

/**
 * 为 `registerTools(TOOL_GROUPS, deps, ...)` 生成适配器回调。
 *
 * 拿不到 `tools` 服务时返回 `undefined`，由调用方决定降级提示；
 * 拿到后返回的回调在注册抛错时会向上抛出，让 `registerTools` 正常收集 `report.failed`。
 */
export function createHostToolRegistrar(
  ctx: HostContext,
  options?: Omit<RegisterHostToolOptions, 'missingMessage' | 'throwOnError'>,
): ((spec: unknown) => void) | undefined {
  if (resolveHostTools(ctx, options?.onContractError === undefined ? undefined : { onContractError: options.onContractError }) === undefined) return undefined
  return (spec: unknown) => {
    registerHostTool(ctx, spec as HostToolSpec, { ...options, throwOnError: true })
  }
}

/**
 * cordis 根上下文的候选 symbol 键（`Symbol.for('cordis.root')`）。
 *
 * 用 `Symbol.for` 而不是 `import { Context }`：本包没有 cordis 的运行时依赖，
 * 硬 import 会把宿主提供的类型变成真实依赖。
 *
 * **这不是唯一取法，也不该当成事实断言**：本地打包进 DSH 的 cordis（实测 4.0.2 /
 * DSH 0.2.2-rc.5）里根本没有这个 symbol，根上下文是普通属性 `this.root = self`；
 * 只有 issue #3 报告的 0.2.3-alpha.2（cordis 4.2.0-alpha.1）才换成 symbol。
 * 所以这里只把它当"先试一下"，真正的兜底是下面的 `ctx.root`。
 */
export const HOST_ROOT_SYMBOL: symbol = Symbol.for('cordis.root')

/**
 * 取所有 entry 共同的原点上下文。
 *
 * cordis 里每条 entry 的 ctx 是 `parent.extend({ fiber })` 出来的独立对象，
 * 兄弟之间不共享自有属性；把共享状态挂在 entry 自己的 ctx 上等于各建一份。
 * 只有根上下文是所有 entry 共同的原点，因此取法必须跟着宿主版本走：
 *
 *   1. 新版 cordis（如 issue #3 实测的 DSH 0.2.3-alpha.2 / cordis 4.2.0-alpha.1；
 *      升级指南标注变更始于 cordis 4.0.0-rc.12）：根上下文是 `ctx[Context.root]`，
 *      直接读 `ctx.root` 会抛 `cannot get property "root" without inject`。
 *   2. 仍保留普通属性的 cordis（实测含本机 DSH 0.2.2-rc.5 / cordis 4.0.2）：
 *      根上下文是普通属性 `ctx.root`，且**没有** root symbol。
 *   3. 单测或非 cordis 环境：两者都不存在，退回 `ctx` 自身。
 *
 * 两条路都必须保留 —— 只认 symbol 会在仍用 `ctx.root` 的宿主上取到 undefined 并静默退回自身，
 * 表现为每个 entry 各建一份 Runtime，比启动失败更难排查。
 *
 * @param ctx - 任意 entry 的上下文。
 */
/** 本 bundle 内的兜底警告只打一次，避免同一 entry 反复调用 `sharedOf` 时刷屏。 */
let rootFallbackWarned = false

export function resolveHostRoot(
  ctx: HostContext,
  warn?: (message: string) => void,
  onContractError?: (error: HostContractError) => void,
): unknown {
  const candidate = ctx as unknown as Record<symbol, unknown> & { root?: unknown }
  let symbolError: unknown
  let propError: unknown

  try {
    const viaSymbol = candidate[HOST_ROOT_SYMBOL]
    if (viaSymbol !== undefined && viaSymbol !== null) return viaSymbol
  } catch (error) {
    symbolError = error
  }

  try {
    const viaProperty = candidate.root
    if (viaProperty !== undefined && viaProperty !== null) return viaProperty
  } catch (error) {
    propError = error
  }

  // 显式测试上下文允许无 root 退回 ctx 自身；生产上下文两条路都失效属于宿主契约破坏。
  if (isTestContext(ctx)) return ctx

  const actualParts = [
    symbolError !== undefined ? `symbol threw: ${symbolError instanceof Error ? symbolError.message : String(symbolError)}` : 'symbol missing',
    propError !== undefined ? `root threw: ${propError instanceof Error ? propError.message : String(propError)}` : `root=${describeActual(candidate.root)}`,
  ]
  onContractError?.(new HostContractError({
    surface: 'server',
    capability: 'cordis.ctx',
    feature: 'root',
    expected: 'Symbol.for("cordis.root") | ctx.root object',
    actual: actualParts.join('; '),
  }))

  // 两条路都没取到：退回 entry 自己的 ctx，避免阻塞自检路由注册，同时留痕告警。
  if (!rootFallbackWarned) {
    rootFallbackWarned = true
    const message = '[comfyui-workbench] 取不到 cordis 根上下文（symbol 与 ctx.root 都不可用），'
      + '共享运行时将退回各 entry 自身：跨组件路由与工具可能互相看不见。'
    if (warn !== undefined) warn(message)
    else console.warn(message)
  }
  return ctx
}

/** 仅测试用：重置兜底警告的一次性标记。 */
export function resetRootFallbackWarning(): void {
  rootFallbackWarned = false
}

/**
 * 解析宿主 logger（由 DSH 适配层提供；取不到时返回 undefined）。
 */
export function resolveLogger(ctx: HostContext, scope: string): LoggerLike | undefined {
  const direct = ctx.logger
  if (typeof direct === 'function') {
    try {
      const scoped = (direct as (name: string) => unknown)(scope)
      if (scoped !== null && typeof scoped === 'object') return scoped as LoggerLike
    } catch {
      // 取不到就走下面的兜底
    }
  }
  if (direct !== null && typeof direct === 'object') return direct as LoggerLike
  const viaGet = ctx.get?.('logger')
  if (viaGet !== null && typeof viaGet === 'object') return viaGet as LoggerLike
  return undefined
}
