import crypto from 'node:crypto'

import { normalizeApiPrefix } from '../foundation/config.js'
import type { ApiWorkflow } from '../workflow/types.js'
import { authFailed, comfyUnreachable, describeNodeErrors, outputTimeout, outputUnreadable, RunError, submitRejected } from './errors.js'
import { fetchViewWithSafeRedirects, isAbortLike, isSignalAborted, parseCloudHistoryPayload } from './http-cloud.js'
import { parseQueue } from './queue.js'
import type { FileRef, HistoryEntry, ObjectInfo } from './types.js'

/** 客户端配置。 */
export interface ComfyClientOptions {
  /** 形如 `http://127.0.0.1:8188`（不带尾斜杠），或动态读取活跃地址的回调。 */
  baseUrl: string | (() => string)
  /** 透传请求头：反代鉴权、Cookie 之类。插件不内置任何默认值。 */
  headers?: Record<string, string>
  /** 云端 API 路径前缀（如 `/api`）；默认空串。 */
  apiPrefix?: string
  /** WebSocket URL query 参数名（如 `token`）。 */
  wsTokenParam?: string
  /** WebSocket query token 值（日志打码不落明文）。 */
  wsToken?: string
  /** 跨 origin 302 重定向时额外需要剥离的自定义鉴权头名称列表。 */
  authHeaders?: string[]
  /** 是否开启云端 history_v2 / api/jobs 兼容回退（本地服务默认 false，零额外请求）。 */
  cloudCompat?: boolean
  /** 单次 HTTP 上限（毫秒）。长任务不靠它兜，靠轮询超时。 */
  requestTimeoutMs?: number
  /**
   * 单次取产物的下载上限（毫秒）。
   *
   * 与 `requestTimeoutMs` 分开：大图/视频的传输天生比普通请求慢，用通用超时
   * 会把"下载慢"误判成失败。同步等待时还会被剩余等待时间进一步收窄。
   */
  viewTimeoutMs?: number
  /** `/object_info` 缓存 TTL（毫秒，默认 30 秒；传 0 关闭缓存）。 */
  objectInfoTtlMs?: number
  /**
   * 请求前的"确保服务可用"钩子（服务托管用）。
   * 返回 false 表示拉不起来，直接归成 comfy_unreachable。
   */
  ensure?: () => Promise<boolean>
}

/** 默认单请求超时：`/object_info` 可能几 MB，给足但不无限等。 */
const DEFAULT_REQUEST_TIMEOUT = 120_000
/** `/object_info` 默认缓存 TTL：兼顾性能与新放入 LoRA/模型的热感知。 */
const DEFAULT_OBJECT_INFO_TTL_MS = 30_000
/** 单次取产物的默认上限：11MB 级别的 PNG 在本地回环远低于这个数，留足余量。 */
const DEFAULT_VIEW_TIMEOUT_MS = 120_000

/**
 * ComfyUI 的 HTTP 客户端。
 *
 * 只做传输与错误分类，不含业务：什么时候预检、轮询多久、产物怎么命名都不在这里。
 * 端点按 ComfyUI 的既有 API：`/system_stats`、`/object_info`、`/prompt`、
 * `/history/{id}`、`/view`、`/interrupt`。
 */
export class ComfyClient {
  private readonly resolveBaseUrl: () => string
  private readonly headers: Record<string, string>
  private readonly apiPrefix: string
  private readonly wsTokenParam: string
  private readonly wsToken: string
  private readonly authHeaders: string[]
  private readonly cloudCompat: boolean
  private readonly requestTimeoutMs: number
  private readonly viewTimeoutMs: number
  private readonly objectInfoTtlMs: number
  private readonly ensure: (() => Promise<boolean>) | undefined
  /** `/queue` 的短缓存：同一 tick 里多条任务共用一次查询（按 baseUrl 隔离）。 */
  private queueCache: { at: number; baseUrl: string; value: { running: string[]; pending: string[] } } | undefined
  /**
   * 正在飞的那次 `/queue` 请求。
   *
   * 只靠 `queueCache` 挡不住并发：缓存要等结果回来才写，20 个任务在冷启动那一瞬间
   * 看到的是同一个空缓存，于是同时发 20 个请求。共享 in-flight promise 才是真去重。
   */
  private queueInflight: Promise<{ running: string[]; pending: string[] }> | undefined
  /** `/object_info` 短 TTL 缓存（按 baseUrl 隔离）。 */
  private infoCache: { at: number; baseUrl: string; value: ObjectInfo } | undefined
  private infoInflight: { baseUrl: string; promise: Promise<ObjectInfo> } | undefined
  /** 最近一次 `objectInfo()` 调用是否命中缓存（供上层遇未知模型/节点时自动刷新重检）。 */
  lastInfoWasCached = false
  /**
   * 提交时带的 client_id（ComfyUI 用它区分来源），也是订阅 `/ws` 进度时必须复用的那个。
   *
   * 机制（对照本机 ComfyUI 源码核实）：
   * - `progress` 事件带 sid 发出（`main.py:475` 的 `send_sync("progress", progress, client_id)`）；
   * - 那个 `server.client_id` 在**开始执行**时由 `extra_data["client_id"]` 赋值
   *   （`execution.py:740`），所以是"本任务的提交方"，不是"最后提交的那个"；
   * - 自己另造一个随机 id 去订阅，握手会成功、`status` 能收到，但永远收不到
   *   `progress`（真机实测：20 步跑完，相关事件 0 条）。
   *
   * 注意 `server.py:341-345`：同 sid 再连会 `self.sockets.pop(sid, None)`（旧连接
   * 被摘出字典、不会被 close），所以**同一个 client_id 只能有一条活着的订阅**——
   * 并发两条运行同时开进度时，先建的那条会静默收不到。
   */
  readonly clientId = crypto.randomUUID()

  constructor(options: ComfyClientOptions) {
    const raw = options.baseUrl
    this.resolveBaseUrl = typeof raw === 'function' ? raw : () => raw
    this.headers = options.headers ?? {}
    this.apiPrefix = normalizeApiPrefix(options.apiPrefix)
    this.wsTokenParam = typeof options.wsTokenParam === 'string' ? options.wsTokenParam.trim() : ''
    this.wsToken = typeof options.wsToken === 'string' ? options.wsToken.trim() : ''
    this.authHeaders = Array.isArray(options.authHeaders) ? options.authHeaders.filter(Boolean) : []
    this.cloudCompat = options.cloudCompat === true
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT
    this.viewTimeoutMs = options.viewTimeoutMs ?? DEFAULT_VIEW_TIMEOUT_MS
    this.objectInfoTtlMs = Math.max(0, options.objectInfoTtlMs ?? DEFAULT_OBJECT_INFO_TTL_MS)
    this.ensure = options.ensure
  }

  /** 当前活跃的 ComfyUI 根地址（换端口后实时跟随 supervisor 状态）。 */
  get baseUrl(): string {
    return this.resolveBaseUrl().replace(/\/+$/, '')
  }

  /** 拼接含可选 `apiPrefix` 的完整 HTTP URL。 */
  private urlOf(endpointPath: string): string {
    const normalizedPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`
    return `${this.baseUrl}${this.apiPrefix}${normalizedPath}`
  }

  /** 返回当前 WebSocket 连接信息与脱敏日志 URL。 */
  wsConnectInfo(): {
    url: string
    maskedUrl: string
    apiPrefix: string
    wsTokenParam: string
    wsToken: string
  } {
    const wsBase = `${this.baseUrl}${this.apiPrefix}`.replace(/^http/i, 'ws')
    const baseQuery = new URLSearchParams({ clientId: this.clientId })
    const cleanUrl = `${wsBase}/ws?${baseQuery.toString()}`
    if (this.wsTokenParam !== '' && this.wsToken !== '') {
      const fullQuery = new URLSearchParams({ clientId: this.clientId, [this.wsTokenParam]: this.wsToken })
      const maskedQuery = new URLSearchParams({ clientId: this.clientId, [this.wsTokenParam]: '***' })
      return {
        url: `${wsBase}/ws?${fullQuery.toString()}`,
        maskedUrl: `${wsBase}/ws?${maskedQuery.toString()}`,
        apiPrefix: this.apiPrefix,
        wsTokenParam: this.wsTokenParam,
        wsToken: this.wsToken,
      }
    }
    return {
      url: cleanUrl,
      maskedUrl: cleanUrl,
      apiPrefix: this.apiPrefix,
      wsTokenParam: this.wsTokenParam,
      wsToken: '',
    }
  }

  /** 清空 `/object_info` 缓存。 */
  invalidateObjectInfo(): void {
    this.infoCache = undefined
    this.lastInfoWasCached = false
  }

  /**
   * 发一个请求；网络层失败默认归成 `comfy_unreachable`。
   *
   * @param wrapNetworkError - 覆盖默认的网络错误分类。取产物时用它把
   *   `AbortError` / `TimeoutError` 区分成 `output_timeout` —— 否则"下载慢"
   *   会被说成"服务连不上"，排查方向从一开始就是错的。
   */
  private async request(
    path: string,
    init: RequestInit = {},
    timeoutMs = this.requestTimeoutMs,
    skipEnsure = false,
    wrapNetworkError?: (error: unknown) => Error,
    externalSignal?: AbortSignal,
  ): Promise<Response> {
    if (isSignalAborted(externalSignal)) throw new RunError('cancelled', '已取消。')
    if (this.ensure !== undefined && !skipEnsure) {
      const ready = await this.ensure()
      if (!ready) throw comfyUnreachable(this.baseUrl, new Error('服务未就绪，自动拉起也失败了'))
    }
    const url = this.urlOf(path)
    const timeoutSignal = AbortSignal.timeout(timeoutMs)
    const signal = externalSignal === undefined ? timeoutSignal : AbortSignal.any([timeoutSignal, externalSignal])
    try {
      return await fetch(url, {
        ...init,
        headers: { ...this.headers, ...(init.headers ?? {}) },
        signal,
      })
    } catch (error) {
      if (isSignalAborted(externalSignal)) throw new RunError('cancelled', '已取消。')
      throw wrapNetworkError === undefined ? comfyUnreachable(this.baseUrl, error) : wrapNetworkError(error)
    }
  }

  /**
   * 存活探测：轻量、不缓存。
   *
   * **给 `skipEnsure` 是因为它会被面板每 5 秒轮询一次**：走 `ensure` 的话，
   * 服务没起时会顺手把它拉起来（"停止托管服务"五秒后又被撤销），
   * 而拉起失败没有失败记忆，每轮都重试 —— 面板开着就等于一个拉起循环。
   * 读接口的既有约定是"不触发拉起"（`/workflows` 列表也是这么做的）。
   */
  async systemStats(options: { timeoutMs?: number; skipEnsure?: boolean } = {}): Promise<unknown> {
    const res = await this.request(
      '/system_stats',
      { method: 'GET' },
      options.timeoutMs ?? 10_000,
      options.skipEnsure === true,
    )
    if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status)
    if (!res.ok) throw comfyUnreachable(this.baseUrl, new Error(`/system_stats 返回 ${res.status}`))
    return await res.json()
  }

  /**
   * 节点清单。
   *
   * @param refresh - 强制重新拉（用户显式刷新时用）。
   */
  async objectInfo(
    refresh = false,
    options?: { timeoutMs?: number; skipEnsure?: boolean },
  ): Promise<ObjectInfo> {
    const currentBaseUrl = this.baseUrl
    const now = Date.now()
    if (
      !refresh
      && this.objectInfoTtlMs > 0
      && this.infoCache !== undefined
      && this.infoCache.baseUrl === currentBaseUrl
      && now - this.infoCache.at < this.objectInfoTtlMs
    ) {
      this.lastInfoWasCached = true
      return this.infoCache.value
    }
    if (!refresh && this.infoInflight !== undefined && this.infoInflight.baseUrl === currentBaseUrl) {
      const value = await this.infoInflight.promise
      this.lastInfoWasCached = false
      return value
    }

    const fetchTask = (async (): Promise<ObjectInfo> => {
      const res = await this.request('/object_info', { method: 'GET' }, options?.timeoutMs, options?.skipEnsure === true)
      if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status)
      if (!res.ok) throw comfyUnreachable(this.baseUrl, new Error(`/object_info 返回 ${res.status}`))
      const parsed: unknown = await res.json()
      const info = parsed !== null && typeof parsed === 'object' ? (parsed as ObjectInfo) : {}
      const activeUrl = this.baseUrl
      this.infoCache = { at: Date.now(), baseUrl: activeUrl, value: info }
      this.lastInfoWasCached = false
      return info
    })()

    const inflightRecord = { baseUrl: currentBaseUrl, promise: fetchTask }
    if (!refresh) this.infoInflight = inflightRecord
    try {
      return await fetchTask
    } finally {
      if (this.infoInflight === inflightRecord) this.infoInflight = undefined
    }
  }

  /**
   * 查队列：哪些在跑、哪些在排。
   *
   * ComfyUI 的 `/queue` 响应是 `{ queue_running: [...], queue_pending: [...] }`，
   * 每项形如 `[number, prompt_id, {...}, extra, outputs]`。这个结构的字段在
   * 0.3 前后调整过（曾经叫 `queue_running` / 也出现过 `running`），所以按
   * "取到就用、取不到当空"写，不假定某一种精确形状 —— 与 `/object_info` 的处理一致。
   *
   * @returns 运行中与排队中的 promptId（顺序即队列顺序）。
   */
  async queue(): Promise<{ running: string[]; pending: string[] }> {
    // 批量提交时 20 条任务各自轮询，如果不缓存，同一秒会打出 20 次 /queue。
    // 这个数据本来就滞后于真实队列，1 秒的陈旧度不影响判定。
    const now = Date.now()
    const currentBaseUrl = this.baseUrl
    if (
      this.queueCache !== undefined
      && this.queueCache.baseUrl === currentBaseUrl
      && now - this.queueCache.at < 1_000
    ) return this.queueCache.value
    // **single-flight**：缓存只在结果回来之后才写，所以 20 个并发调用在"冷启动那
    // 一瞬间"会全部穿透 —— 它们看到的是同一个空缓存。共享同一个 in-flight promise
    // 才能真的只打一次。
    if (this.queueInflight !== undefined) return this.queueInflight
    const inflight = this.fetchQueue().then(value => {
      this.queueCache = { at: Date.now(), baseUrl: this.baseUrl, value }
      this.queueInflight = undefined
      return value
    }).catch(error => {
      // 失败不能把 promise 挂在那里：否则后续调用会一直拿到同一个 rejected promise
      this.queueInflight = undefined
      throw error
    })
    this.queueInflight = inflight
    return inflight
  }

  /** 真正去拉一次队列。 */
  private async fetchQueue(): Promise<{ running: string[]; pending: string[] }> {
    let body: unknown
    try {
      // skipEnsure: 查队列不该把 ComfyUI 拉起来
      const res = await this.request('/queue', { method: 'GET' }, this.requestTimeoutMs, true)
      if (!res.ok) return { running: [], pending: [] }
      body = await res.json()
    } catch {
      // 离线/超时都当"查不到"，调用方据此显示未知而不是崩
      return { running: [], pending: [] }
    }
    if (body === null || typeof body !== 'object') return { running: [], pending: [] }
    // 解析在 `queue.ts`：空闲回收那边也要读同一份数据，两套解析迟早会漂
    return parseQueue(body)
  }

  /**
   * 提交一份工作流，返回 prompt_id 与**提交时就能看到的警告**。
   *
   * `POST /prompt` 的 **200** 响应里可能带 `node_errors`：ComfyUI 接受了这次提交
   * （有 `prompt_id`、会执行），但某些输出链的参数被判非法，那部分不会产出文件。
   * 早期版本把整个 `node_errors` 扔了，于是只能等十几秒后从"没有产物"倒推原因 ——
   * 现在当场就能说出「节点 6 的 sampler_name 不在候选里」。
   */
  async queuePrompt(workflow: ApiWorkflow): Promise<{ promptId: string; warnings: string[] }> {
    const res = await this.request('/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: this.clientId }),
    })
    if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status)
    if (res.status === 400) {
      let body: unknown = null
      try {
        body = await res.json()
      } catch {
        body = null
      }
      throw submitRejected(body)
    }
    if (!res.ok) {
      throw new RunError('submit_rejected', `提交失败：HTTP ${res.status}`, '检查 ComfyUI 日志里的拒绝原因。')
    }
    const parsed: unknown = await res.json()
    const bag = parsed !== null && typeof parsed === 'object'
      ? (parsed as { prompt_id?: unknown; node_errors?: unknown })
      : {}
    const promptId = bag.prompt_id
    if (typeof promptId !== 'string' || promptId === '') {
      throw new RunError('submit_rejected', 'ComfyUI 没有返回 prompt_id。', '确认 ComfyUI 版本支持 POST /prompt。')
    }
    const warnings = describeNodeErrors(bag.node_errors)
    return { promptId, warnings }
  }

  /** 查一次 history：没完成时返回 undefined。 */
  async history(promptId: string, options?: { signal?: AbortSignal }): Promise<HistoryEntry | undefined> {
    const encodedId = encodeURIComponent(promptId)
    const primaryPath = `/history/${encodedId}`
    // `skipEnsure`：这条会被 poll 循环每秒打一次，走 `ensure()` 等于每秒探活一次。
    // 服务是否活着由提交那次判断；轮询期间再探活，只会在 ComfyUI 忙于写盘时
    // 3 秒超时被误判成"连不上"，进而触发 `supervisor.start()` 另起实例、端口漂移。
    const res = await this.request(
      primaryPath,
      { method: 'GET' },
      30_000,
      true,
      undefined,
      options?.signal,
    )
    // 404 表示"这条记录还没有"（任务没跑完时 history 本来就是空的）—— 返回 undefined 让它继续等。
    // 但 5xx / 401 / 403 不是"没完成"，而是查询本身出了问题。原来一律 return undefined，
    // 于是 poller 会永远认为任务在跑：记录停在 queued，activeCount 虚高，而 ComfyUI 那边
    // 可能早挂了。抛一个**可重试**的错误，让上层按瞬时失败累计，别静默卡死。
    if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status)
    if (res.ok) {
      const parsed: unknown = await res.json()
      return this.cloudCompat
        ? parseCloudHistoryPayload(parsed, promptId)
        : (() => {
          if (parsed === null || typeof parsed !== 'object') return undefined
          const entry = (parsed as Record<string, unknown>)[promptId]
          return entry !== null && typeof entry === 'object' ? (entry as HistoryEntry) : undefined
        })()
    }
    if (res.status === 404 && !this.cloudCompat) return undefined
    if (this.cloudCompat && (res.status === 404 || res.status === 405)) {
      const jobsPath = this.apiPrefix === '/api' ? `/jobs/${encodedId}` : `/api/jobs/${encodedId}`
      for (const fallbackPath of [`/history_v2/${encodedId}`, jobsPath]) {
        const fbRes = await this.request(fallbackPath, { method: 'GET' }, 30_000, true, undefined, options?.signal)
        if (fbRes.status === 401 || fbRes.status === 403) throw authFailed(this.baseUrl, fbRes.status)
        if (fbRes.status === 404 || fbRes.status === 405) continue
        if (!fbRes.ok) {
          throw new RunError(
            'comfy_unreachable',
            `ComfyUI 查询失败：${fallbackPath} 返回 ${fbRes.status}`,
            '云端服务可能正在重启或后端异常。稍后重试。',
          )
        }
        const entry = parseCloudHistoryPayload(await fbRes.json(), promptId)
        if (entry !== undefined) return entry
      }
      return undefined
    }
    throw new RunError(
      'comfy_unreachable',
      `ComfyUI 查询失败：/history 返回 ${res.status}`,
      '服务可能正在重启或后端异常。稍后重试；持续失败请看 ComfyUI 控制台日志。',
    )
  }

  /**
   * 取产物字节。
   *
   * @param options.timeoutMs - 单次下载上限，默认取 `viewTimeoutMs`（120 秒）。
   *   同步等待路径传入剩余等待预算时，只收窄不放大（`Math.min(this.viewTimeoutMs, timeoutMs)`）。
   * @param options.signal - 可选外部取消信号，打断正在等待响应头或读取 body 的下载。
   */
  async view(ref: FileRef, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Buffer> {
    // 传入的 timeoutMs 只能收窄、不能放大 `this.viewTimeoutMs` —— 同步等待还剩
    // 29 分钟时，不能顺手把单次取图预算也拉到 29 分钟。
    const timeoutMs = options.timeoutMs === undefined
      ? this.viewTimeoutMs
      : Math.min(this.viewTimeoutMs, Math.max(1, options.timeoutMs))
    const params = new URLSearchParams({
      filename: ref.filename,
      subfolder: ref.subfolder ?? '',
      type: ref.type ?? 'output',
    })
    // 同上：`/history` 刚刚成功返回，说明服务活着；取图前再探活一次纯属多余，
    // 而且出图瞬间 ComfyUI 正在写大文件，探活很容易被 3 秒超时误判。
    const res = await fetchViewWithSafeRedirects({
      initialUrl: this.urlOf(`/view?${params.toString()}`),
      baseUrl: this.baseUrl,
      headers: this.headers,
      extraAuthHeaders: this.authHeaders,
      ref,
      timeoutMs,
      signal: options.signal,
    })
    if (!res.ok) {
      throw new RunError('output_unreadable', `取产物失败：HTTP ${res.status}（${ref.filename}）`, '重试一次；持续失败就用 GET /view 手工下载验证。')
    }
    let array: ArrayBuffer
    try {
      array = await res.arrayBuffer()
    } catch (error) {
      if (isSignalAborted(options.signal)) throw new RunError('cancelled', '已取消。')
      // 响应头回来了、body 读到一半超时：同样是下载超时，不是服务不可达。
      if (isAbortLike(error)) throw outputTimeout(ref.filename, timeoutMs, error)
      throw outputUnreadable(ref.filename, error)
    }
    if (array.byteLength === 0) throw new RunError('output_unreadable', `产物是空的：${ref.filename}`)
    return Buffer.from(array)
  }

  /**
   * 上传图片到 ComfyUI 的 input 目录。
   *
   * 不手动设 Content-Type：multipart 的 boundary 必须由 fetch 自己生成。
   *
   * @param form - 已装好 `image` 字段的表单。
   */
  async uploadImage(form: FormData): Promise<{ name: string; subfolder: string }> {
    const res = await this.request('/upload/image', { method: 'POST', body: form }, 120_000)
    if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status)
    if (!res.ok) {
      throw new RunError('output_unreadable', `图片上传到 ComfyUI 失败：HTTP ${res.status}`, '确认 ComfyUI 版本支持 POST /upload/image。')
    }
    const parsed: unknown = await res.json()
    const bag = parsed !== null && typeof parsed === 'object' ? (parsed as { name?: unknown; subfolder?: unknown }) : null
    const name = typeof bag?.name === 'string' ? bag.name : ''
    if (name === '') throw new RunError('output_unreadable', 'ComfyUI 没有返回文件名。', '检查 /upload/image 的返回格式。')
    return { name, subfolder: typeof bag?.subfolder === 'string' ? bag.subfolder : '' }
  }

  /**
   * 让 ComfyUI 释放显存与模型缓存。
   *
   * 对应界面上的"释放内存"：出完图后主动腾出显存，避免占着不放。
   */
  async free(): Promise<void> {
    const res = await this.request('/free', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
    }, 20_000)
    if (!res.ok) {
      throw new RunError('comfy_unreachable', `释放内存失败：HTTP ${res.status}`, '确认 ComfyUI 在线且版本支持 POST /free。')
    }
  }

  /**
   * 取消执行（超时收尾必发，否则队列被一条已放弃的任务堵住）。
   *
   * 返回是否真的发出去了：原来的 `catch {}` 让所有失败都看起像成功，
   * 面板上"已中断"永远显示，服务离线和真中断分辨不出来。
   * 收尾路径不看返回值（取消失败不该掩盖"超时"这个原始结论），面板按钮看。
   */
  async interrupt(): Promise<boolean> {
    try {
      const res = await this.request('/interrupt', { method: 'POST' }, 10_000)
      return res.ok
    } catch {
      // 取消失败不该掩盖"超时"这个原始结论
      return false
    }
  }
}
