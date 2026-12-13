/**
 * 从 ComfyUI 的 WebSocket 读精确进度。
 *
 * 轮询只能答"在跑吗、排队第几"，答不了"这张图画到 37% 了"。ComfyUI 在 `/ws`
 * 上推 `progress` 事件（`{value, max}`），接上就能给百分比。
 *
 * **设计成"连不上就静默什么都不做"**：WebSocket 是本插件唯一的长连接，
 * 也是最容易在别人的网络环境里翻车的东西（代理、反代、鉴权层）。所以：
 * - 连不上 / 报错 / 超时 → 立刻返回一个空的取消函数，不抛、不记 error
 * - 调用方（`sweepRun`）本来就在轮询，拿不到进度只是少了个百分比，
 *   不会影响"能不能出图"
 *
 * 真机事实（对照本机 ComfyUI 源码 + 实测核实）：
 * - `progress` 带 sid 发出（`main.py:475`），`server.client_id` 在**开始执行**时由
 *   `extra_data["client_id"]` 赋值（`execution.py:740`）—— 也就是本任务的提交方。
 *   所以订阅**必须复用提交时的 `clientId`**，随机 id 永远收不到（实测 20 步 0 事件）。
 * - `server.py:341-345` 同 sid 再连会 `self.sockets.pop(sid, None)`：旧连接不 close、
 *   只是不再收消息。因此同一个 `client_id` 只能有一条活着的订阅，并发两条运行时
 *   先建的那条会静默没有百分比。
 * - 默认**开**（`config.ts` 的 `progressStream ?? true`）；面板开关
 *   （`toggles.progressStream`）可临时关掉，`COMFYUI_PROGRESS_WS=0` 可压死。
 *   接线已覆盖面板 `/run` `/rerun` 与工具侧 `watchRun` / `sweepRun`。
 * - Node 20 没有全局 `WebSocket`（engines 写的是 >=20），那时会静默不生效。
 */

import { normalizeApiPrefix } from '../foundation/config.js'
import { getProcessSlot } from '../foundation/process-state.js'
import { bytesOfMessage, parsePreviewFrame } from './preview-frame.js'
import type { PreviewFrame } from './preview-frame.js'

/** 进度回调。 */
export interface ProgressTick {
  /** 已完成步数。 */
  value: number
  /** 总步数；0 表示未知。 */
  max: number
  /** 当前正在执行的节点 id（ComfyUI progress 事件提供）。 */
  node?: string
}

export type { PreviewFrame }

/** ComfyUI 在 `/ws` 上推的事件形状（只取用得到的字段）。 */
interface WsMessage {
  type?: unknown
  data?: { value?: unknown; max?: unknown; prompt_id?: unknown; node?: unknown }
}

/** 单条任务的回调项。 */
interface ProgressSubscriber {
  onTick: (tick: ProgressTick) => void
  onPreview?: (frame: PreviewFrame) => void
}

/** 按 `(WebSocket 构造器, url)` 复用的共享连接，避免同 `clientId` 并发互踢。 */
interface SharedWsConnection {
  ctor: typeof WebSocket
  url: string
  socket: WebSocket
  timer: ReturnType<typeof setTimeout>
  closed: boolean
  /** 当前正在执行的 promptId（由 `executing` / `progress` 追踪，用于归属二进制预览帧）。 */
  activePromptId: string | undefined
  subscribers: Map<string, Set<ProgressSubscriber>>
}

function getHub(): Map<string, SharedWsConnection> {
  return getProcessSlot('progress-ws-hub', () => new Map<string, SharedWsConnection>())
}

function closeConnection(hub: Map<string, SharedWsConnection>, key: string, conn: SharedWsConnection): void {
  if (conn.closed) return
  conn.closed = true
  clearTimeout(conn.timer)
  if (hub.get(key) === conn) hub.delete(key)
  try {
    conn.socket.close()
  } catch {
    // 已经断了
  }
}

/**
 * 把收到的二进制预览帧路由给当前正在执行的任务。
 *
 * ComfyUI 的二进制帧头只含事件类型与图像格式、不含 `prompt_id`：
 * - 优先发给由 `executing` / `progress` 确认的 `activePromptId`；
 * - 若尚未收到过 `executing` / `progress`（如仅有一条任务且帧先到），退回首个订阅者。
 */
function pickPreviewTarget(conn: SharedWsConnection): Set<ProgressSubscriber> | undefined {
  if (conn.activePromptId !== undefined) {
    const matched = conn.subscribers.get(conn.activePromptId)
    if (matched !== undefined && matched.size > 0) return matched
  }
  if (conn.subscribers.size === 1) {
    for (const set of conn.subscribers.values()) return set
  }
  return undefined
}

/**
 * 订阅一次运行的进度。
 *
 * 相同 `(baseUrl, clientId)` 复用同一条 WebSocket 连接（引用计数，最后一条任务结束才断），
 * 避免批量提交时同 `client_id` 建多条连接导致 ComfyUI 把旧连接踢掉。
 *
 * @param baseUrl - ComfyUI 根地址（`http://host:port`）。
 * @param promptId - 要盯的运行 id。
 * @param onTick - 收到进度时调用。
 * @param options - 超时与地址改写（`ws://` 由这里生成）。
 * @returns 取消函数（总是可调用，连不上时是空操作）。
 */
export function watchProgress(
  baseUrl: string | (() => string),
  promptId: string,
  onTick: (tick: ProgressTick) => void,
  options: {
    connectTimeoutMs?: number
    /** 云端 API 路径前缀（如 `/api`）。 */
    apiPrefix?: string
    /** WebSocket query token 参数名（如 `token`）。 */
    wsTokenParam?: string
    /** WebSocket query token 值（连接键与日志均脱敏）。 */
    wsToken?: string
    /**
     * 必须与**提交任务时**用的 `client_id` 一致。
     *
     * ComfyUI 发 `progress` 时带的是 `server.client_id`（`main.py:475` 的
     * `send_sync("progress", progress, client_id)`），也就是最后一个提交任务的
     * 那个客户端。自己另造一个随机 id 连上去，握手会成功、`status` 能收，
     * 但**永远收不到本任务的 progress** —— 真机实测过：20 步跑完，相关事件 0 条。
     *
     * 不传时才退回一个随机 id（只用于测试或独立调试）。
     */
    clientId?: string
    /**
     * 收到潜空间预览帧时调用。
     *
     * 不传就完全不解码二进制消息（省掉每帧一次 DataView 解析）。
     * 回调自己抛错会被吞掉 —— 预览坏了不能连带把百分比进度弄断。
     */
    onPreview?: (frame: PreviewFrame) => void
    /**
     * 只用来**告知**降级，不参与判断。
     *
     * 没有它的话，"以为开了、其实一直静默降级"没人能发现 ——
     * 这是静默降级类功能最容易积的债。
     */
    logger?: { info?: (message: string) => void; warn?: (message: string) => void } | undefined
  } = {},
): () => void {
  // 全局 WebSocket 是 Node 22+ 才有的；老运行时直接当没有
  const Ctor = (globalThis as { WebSocket?: typeof WebSocket }).WebSocket
  if (Ctor === undefined) {
    // Node 20 没有全局 WebSocket：一声不响地降级，这里至少留个痕
    safeInfo(options.logger, `[progress] 当前运行时没有全局 WebSocket，进度订阅不生效`)
    return () => {}
  }

  const clientId = options.clientId ?? `comfyui-workbench-${Math.random().toString(36).slice(2)}`
  const resolvedBaseUrl = (typeof baseUrl === 'function' ? baseUrl() : baseUrl).replace(/\/+$/, '')
  const prefix = normalizeApiPrefix(options.apiPrefix)
  const wsBase = `${resolvedBaseUrl.replace(/^http/i, 'ws')}${prefix}/ws`
  const hubKey = `${wsBase}?clientId=${encodeURIComponent(clientId)}`
  const tokenParam = typeof options.wsTokenParam === 'string' ? options.wsTokenParam.trim() : ''
  const tokenValue = typeof options.wsToken === 'string' ? options.wsToken.trim() : ''
  const connectUrl = tokenParam !== '' && tokenValue !== ''
    ? `${hubKey}&${encodeURIComponent(tokenParam)}=${encodeURIComponent(tokenValue)}`
    : hubKey
  const maskedUrl = tokenParam !== '' && tokenValue !== ''
    ? `${hubKey}&${encodeURIComponent(tokenParam)}=***`
    : hubKey
  const hub = getHub()
  const existing = hub.get(hubKey)

  let conn: SharedWsConnection
  if (existing !== undefined && !existing.closed && existing.ctor === Ctor) {
    conn = existing
  } else {
    let socket: WebSocket
    try {
      socket = new Ctor(connectUrl)
    } catch (error) {
      // 地址不合法之类：当作没有进度，不打扰调用方（脱敏 token）
      const rawMsg = error instanceof Error ? error.message : String(error)
      safeInfo(options.logger, `[progress] 建不了连接：${redactToken(rawMsg, tokenValue)}`)
      return () => {}
    }

    // **必须显式改成 arraybuffer**：Node 原生 WebSocket 的默认 binaryType 是 `'blob'`，
    // 而 `bytesOfMessage` 只认 ArrayBuffer / TypedArray —— 不设这一行，潜空间预览帧
    // 会在真机上被逐帧静默丢弃（单测直接喂 Uint8Array，所以测试照样绿）。
    try {
      socket.binaryType = 'arraybuffer'
    } catch {
      // 老实现不支持该属性：预览帧会拿不到，但百分比进度仍然可用
    }

    const created: SharedWsConnection = {
      ctor: Ctor,
      url: hubKey,
      socket,
      closed: false,
      activePromptId: undefined,
      subscribers: new Map(),
      timer: setTimeout(() => {
        // 连不上就别耗着：调用方的轮询本来就能兜底
        closeConnection(hub, hubKey, created)
      }, options.connectTimeoutMs ?? 3_000),
    }
    created.timer.unref?.()

    socket.addEventListener('message', event => {
      if (created.closed) return

      // 二进制消息 = 潜空间预览帧（不是 JSON）。只有存在想收帧的订阅者才解码。
      const binary = bytesOfMessage(event.data)
      if (binary !== null) {
        const targets = pickPreviewTarget(created)
        if (targets === undefined) return
        let hasPreviewListener = false
        for (const sub of targets) {
          if (sub.onPreview !== undefined) {
            hasPreviewListener = true
            break
          }
        }
        if (!hasPreviewListener) return
        const frame = parsePreviewFrame(binary)
        if (frame === null) return
        for (const sub of targets) {
          if (sub.onPreview === undefined) continue
          try {
            sub.onPreview(frame)
          } catch {
            // 回调自己抛错不该断掉订阅
          }
        }
        return
      }

      let parsed: WsMessage
      try {
        parsed = JSON.parse(typeof event.data === 'string' ? event.data : '') as WsMessage
      } catch {
        return
      }

      // 追踪当前正在执行的 prompt_id，让紧随其后的二进制预览帧能准确归属
      if (parsed.type === 'executing') {
        const id = typeof parsed.data?.prompt_id === 'string' ? parsed.data.prompt_id : undefined
        const node = parsed.data?.node
        if (id !== undefined) {
          created.activePromptId = node === null ? undefined : id
        }
        return
      }

      if (parsed.type !== 'progress') return
      // 只认带合法 prompt_id 的进度。缺失时**也要**忽略 —— 一条没有 id 的进度
      // 不该串到当前 run 上（多个任务共用同一个 /ws）。
      const id = typeof parsed.data?.prompt_id === 'string' ? parsed.data.prompt_id : undefined
      if (id === undefined) return
      created.activePromptId = id
      const subs = created.subscribers.get(id)
      if (subs === undefined || subs.size === 0) return

      const value = typeof parsed.data?.value === 'number' ? parsed.data.value : undefined
      const max = typeof parsed.data?.max === 'number' ? parsed.data.max : undefined
      const node = typeof parsed.data?.node === 'string' && parsed.data.node !== '' ? parsed.data.node : undefined
      if (value === undefined) return
      const tick: ProgressTick = { value, max: max ?? 0, ...(node === undefined ? {} : { node }) }
      for (const sub of subs) {
        try {
          sub.onTick(tick)
        } catch {
          // 回调自己抛错不该断掉订阅
        }
      }
    })

    // 连接建立前就把超时留着；建立后清掉（后面靠 close 收尾）
    socket.addEventListener('open', () => {
      clearTimeout(created.timer)
    })

    // 出错一律静默：拿不到进度不是错误。但要把 socket 关掉并摘出 hub，
    // 别指望底层自行回收（长时间跑的工作流会攒下一条断连）。
    socket.addEventListener('error', () => {
      safeInfo(options.logger, `[progress] ${maskedUrl} 连接失败，本次运行没有百分比`)
      closeConnection(hub, hubKey, created)
    })

    socket.addEventListener('close', () => {
      created.closed = true
      clearTimeout(created.timer)
      if (hub.get(hubKey) === created) hub.delete(hubKey)
    })

    hub.set(hubKey, created)
    conn = created
  }

  const subscriber: ProgressSubscriber = {
    onTick,
    ...(options.onPreview === undefined ? {} : { onPreview: options.onPreview }),
  }
  let bucket = conn.subscribers.get(promptId)
  if (bucket === undefined) {
    bucket = new Set()
    conn.subscribers.set(promptId, bucket)
  }
  bucket.add(subscriber)

  let unsubscribed = false
  return () => {
    if (unsubscribed) return
    unsubscribed = true
    const currentBucket = conn.subscribers.get(promptId)
    if (currentBucket !== undefined) {
      currentBucket.delete(subscriber)
      if (currentBucket.size === 0) {
        conn.subscribers.delete(promptId)
        if (conn.activePromptId === promptId) conn.activePromptId = undefined
      }
    }
    if (conn.subscribers.size === 0) {
      closeConnection(hub, hubKey, conn)
    }
  }
}

/** 脱敏错误信息中的 WS Token，避免日志外泄。 */
function redactToken(text: string, token: string): string {
  if (token === '') return text
  const encoded = encodeURIComponent(token)
  let out = text.split(token).join('***')
  if (encoded !== token) out = out.split(encoded).join('***')
  return out
}

/** 日志兜底：logger 自己抛错不该影响订阅。 */
function safeInfo(
  logger: { info?: (message: string) => void } | undefined,
  message: string,
): void {
  try {
    logger?.info?.(message)
  } catch {
    // 记不下就算了
  }
}
