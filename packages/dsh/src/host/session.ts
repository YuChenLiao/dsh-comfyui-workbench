import crypto from 'node:crypto'

import { describeActual, HostContractError } from '@cwb/core/foundation'
import type { HostContext, LoggerLike } from './types.js'

/**
 * 插件通知的 source kind。
 *
 * 会话格式 v4 拒绝 `kind: 'plugin'`：`message-sources.ts` 要求每条消息带 producer
 * 自己的 kind，插件消息的统一形状是 `plugin:<包名>`（正是 v3→v4 迁移把
 * `{ kind: 'plugin', plugin: ... }` 改写成的东西）。写成 `kind: 'plugin'` 会让
 * `followup` 在落事件时抛 `SessionFormatError`，通知永远发不出去，而且异常发生在
 * agent 的 inbox 写入路径上，会把发起会话的驱动留在异常态。
 */
export const NOTICE_SOURCE_KIND = 'plugin:dsh-comfyui-workbench'

/**
 * 能给会话塞消息的对象（宿主 Agent 上只用到这一个方法）。
 *
 * 宿主 `Agent.followup(message)` 会排一轮普通回合并唤醒驱动 —— 子代理就是这样
 * 把结果送回父对话的。插件走同一条路，所以出图完成后对话能自己收到结果。
 */
export interface NotifyTarget {
  followup: (message: {
    id: string
    role: 'user'
    content: Array<{ type: 'text'; text: string }>
    source: { kind: string }
  }) => void
}

/** 构造一条插件通知消息。 */
export function noticeMessage(
  text: string,
  id: string = crypto.randomUUID(),
): Parameters<NotifyTarget['followup']>[0] {
  return {
    id,
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: NOTICE_SOURCE_KIND },
  }
}

/**
 * 投递一条会话通知：失败只记日志。
 *
 * 会话可能已经被关闭、被压缩替换，或宿主拒绝了这次写入；通知是尽力而为的旁路，
 * 不能让它把插件的定时器或宿主的驱动带崩。
 */
export function deliverSessionNotice(
  target: NotifyTarget,
  text: string,
  options?: { id?: string; logger?: LoggerLike | undefined; tag?: string },
): void {
  const tag = options?.tag ?? 'notify'
  try {
    target.followup(noticeMessage(text, options?.id))
  } catch (error) {
    // 日志同样要兜住：这是 catch 分支里的最后一句话，它自己抛错就会逃逸成
    // unhandledRejection（Node 默认因此结束进程），比"没送达"严重得多。
    try {
      options?.logger?.warn?.(`[${tag}] 通知未送达：${error instanceof Error ? error.message : String(error)}`)
    } catch {
      // 连日志都写不了，只能放弃
    }
  }
}

/** 一条交付物引用（与 DSH `deliverables/presented` 的 `files` 项同形）。 */
export interface PresentedFileRef {
  /** 产物绝对路径。 */
  path: string
  /** 给用户看的一句话说明。 */
  description?: string
}

/**
 * 登记交付物的回调：`comfyui_run` 等工具在真的出图成功后调用它。
 *
 * 拿不到 `sessionProjections` 时这条链路整体缺席（返回 `undefined`），
 * 工具侧用可选链调用即可 —— 交付物卡片是增强，不是出图的前提。
 */
export type DeliverablesPresenter = (
  agent: unknown,
  files: readonly PresentedFileRef[],
  callId?: string,
) => void

/** 宿主 `agents` 服务的最小面（0.3.0-alpha.1 起推荐的 turnBoundary 读取入口）。 */
interface HostAgentsLike {
  turnBoundaryOf: (session: unknown) => unknown
}

/** 宿主 `sessionProjections` 服务的最小面（0.2.x 兼容回退）。 */
interface SessionProjectionsLike {
  stateOf: (session: unknown, key: string) => unknown
}

/** 会话最小面（只要 append）。 */
interface AppendableSession {
  append: (type: string, payload: unknown) => void
}

function resolveTurnBoundary(
  ctx: HostContext,
  onContractError?: (error: HostContractError) => void,
): { read: (session: unknown) => unknown; source: 'agents' | 'sessionProjections' } | undefined {
  // 1. DSH 0.3.0-alpha.1+：`ctx.agents.turnBoundaryOf(session)` 为非废弃官方入口
  //    （`sessionProjections.stateOf` 在 0.3.0 起会打印废弃警告）。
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
    rawAgents = undefined
  }
  if (rawAgents !== undefined && rawAgents !== null) {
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
  }

  // 2. DSH 0.2.x 回退：`sessionProjections.stateOf(session, 'turnBoundary')`。
  let raw: unknown
  try {
    raw = ctx.get?.('sessionProjections')
  } catch (error) {
    // 宿主读取服务时抛错：隔离降级，同时上报契约异常。
    onContractError?.(new HostContractError({
      surface: 'server',
      capability: 'sessionProjections',
      feature: 'get',
      expected: 'SessionProjections service | undefined',
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
    }))
    return undefined
  }
  // 可选服务未安装：静默缺席，不上报契约错误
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
 * 造一个"把产物登记成本轮交付物"的写入器。
 *
 * 与内置 `present` 工具写的是**同一个 durable event**（`deliverables/presented`，
 * 形状 `{ turn, callId, files }`），所以对话里会走同一套交付物渲染。
 *
 * 三条硬约束（照抄宿主 `tool-present` 的实现）：
 * 1. 必须 `openTurnStartSeq !== null` —— 回合已关闭时写进去的交付物不会有人渲染；
 * 2. `turn` 用 `turnBoundary.lastTurn`，不是自己数；
 * 3. 全程 try/catch：优先走 DSH 0.3+ `agents.turnBoundaryOf`，回退 0.2.x `sessionProjections.stateOf`，
 *    均不可用时静默降级，不能让出图失败。
 *
 * @param ctx - 服务端上下文。
 * @returns 写入器；宿主不支持时 `undefined`。
 */
export function createDeliverablesPresenter(
  ctx: HostContext,
  onContractError?: (error: HostContractError) => void,
): DeliverablesPresenter | undefined {
  const reader = resolveTurnBoundary(ctx, onContractError)
  if (reader === undefined) return undefined

  return (agent, files, callId) => {
    if (files.length === 0) return
    try {
      const session = (agent as { session?: unknown } | undefined)?.session as AppendableSession | undefined
      if (session === undefined || session === null) return
      if (typeof session.append !== 'function') {
        onContractError?.(new HostContractError({
          surface: 'server',
          capability: 'session',
          feature: 'append',
          expected: 'function',
          actual: describeActual(typeof session === 'object' ? (session as { append?: unknown }).append ?? session : session),
        }))
        return
      }

      const boundary = reader.read(session) as
        | { lastTurn?: unknown; openTurnStartSeq?: unknown }
        | undefined
      if (boundary !== undefined && boundary !== null && typeof boundary !== 'object') {
        onContractError?.(new HostContractError({
          surface: 'server',
          capability: reader.source,
          feature: 'turnBoundary',
          expected: 'object | undefined',
          actual: describeActual(boundary),
        }))
        return
      }
      // 回合已关闭：写进去也没人渲染，不如不写（会污染 durable log）
      if (boundary === undefined || boundary === null || boundary.openTurnStartSeq === null || boundary.openTurnStartSeq === undefined) return
      const turn = boundary.lastTurn
      if (typeof turn !== 'number') {
        onContractError?.(new HostContractError({
          surface: 'server',
          capability: reader.source,
          feature: 'turnBoundary.lastTurn',
          expected: 'number',
          actual: describeActual(turn),
        }))
        return
      }

      session.append('deliverables/presented', {
        turn,
        ...(callId === undefined ? {} : { callId }),
        files: files.map(file => ({
          path: file.path,
          ...(file.description === undefined ? {} : { description: file.description }),
        })),
      })
    } catch {
      // 宿主拒绝了这次写入：交付物卡片缺席，但图已经在盘上，不影响任何后续步骤
    }
  }
}
