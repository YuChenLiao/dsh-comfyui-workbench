import { comfyUnreachable, outputTimeout, RunError } from './errors.js'
import type { FileRef, HistoryEntry } from './types.js'

const MAX_VIEW_REDIRECTS = 3

const SENSITIVE_HEADERS = new Set([
  'authorization',
  'x-api-key',
  'cookie',
  'proxy-authorization',
])

export function isAbortLike(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'TimeoutError' || error.name === 'AbortError'
}

export function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}

/** 剥离跨 origin 重定向时不可外泄的鉴权与会话头。 */
export function stripAuthHeaders(
  headers: Record<string, string>,
  extraAuthHeaders: readonly string[] = [],
): Record<string, string> {
  const blocked = new Set(SENSITIVE_HEADERS)
  for (const name of extraAuthHeaders) {
    const lower = name.trim().toLowerCase()
    if (lower !== '') blocked.add(lower)
  }
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (!blocked.has(key.toLowerCase())) out[key] = value
  }
  return out
}

/**
 * 安全的 `/view` 取产物请求：手工跟随 3xx（最多 3 跳），跨 origin 时强制剥离全部鉴权头，
 * 并把剩余超时与外部 `AbortSignal` 贯穿每一跳。
 */
export async function fetchViewWithSafeRedirects(options: {
  initialUrl: string
  baseUrl: string
  headers: Record<string, string>
  extraAuthHeaders: readonly string[]
  ref: FileRef
  timeoutMs: number
  signal?: AbortSignal | undefined
}): Promise<Response> {
  const { initialUrl, baseUrl, headers, extraAuthHeaders, ref, timeoutMs, signal: externalSignal } = options
  const initialOrigin = new URL(initialUrl).origin
  const deadline = Date.now() + timeoutMs
  let currentUrl = initialUrl
  let stripped = false

  for (let hop = 0; hop <= MAX_VIEW_REDIRECTS; hop += 1) {
    if (isSignalAborted(externalSignal)) throw new RunError('cancelled', '已取消。')
    const remaining = Math.max(1, deadline - Date.now())
    const timeoutSignal = AbortSignal.timeout(remaining)
    const signal = externalSignal === undefined ? timeoutSignal : AbortSignal.any([timeoutSignal, externalSignal])
    const requestHeaders = stripped ? stripAuthHeaders(headers, extraAuthHeaders) : { ...headers }

    let res: Response
    try {
      res = await fetch(currentUrl, {
        method: 'GET',
        headers: requestHeaders,
        redirect: 'manual',
        signal,
      })
    } catch (error) {
      if (isSignalAborted(externalSignal)) throw new RunError('cancelled', '已取消。')
      throw isAbortLike(error)
        ? outputTimeout(ref.filename, timeoutMs, error)
        : comfyUnreachable(baseUrl, error)
    }

    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {})
      const location = res.headers.get('location')
      if (location === null || location.trim() === '') {
        throw new RunError('output_unreadable', `取产物重定向缺少 Location 头（HTTP ${res.status}，${ref.filename}）`)
      }
      if (hop === MAX_VIEW_REDIRECTS) {
        throw new RunError('output_unreadable', `取产物重定向超过 ${MAX_VIEW_REDIRECTS} 次（${ref.filename}）`)
      }
      let nextUrl: URL
      try {
        nextUrl = new URL(location, currentUrl)
      } catch {
        throw new RunError('output_unreadable', `取产物重定向地址非法：${location}`)
      }
      if (nextUrl.protocol !== 'https:' && nextUrl.protocol !== 'http:') {
        throw new RunError('output_unreadable', `不允许的重定向协议：${nextUrl.protocol}`)
      }
      if (nextUrl.origin !== initialOrigin) stripped = true
      currentUrl = nextUrl.toString()
      continue
    }

    return res
  }

  throw new RunError('output_unreadable', `取产物重定向失败（${ref.filename}）`)
}

/** 兼容 ComfyUI `/history/{id}`、`/history_v2/{id}` 与 `/api/jobs/{id}` 响应结构。 */
export function parseCloudHistoryPayload(parsed: unknown, promptId: string): HistoryEntry | undefined {
  if (parsed === null || typeof parsed !== 'object') return undefined
  const bag = parsed as Record<string, unknown>

  const keyed = bag[promptId]
  if (keyed !== null && typeof keyed === 'object') {
    return keyed as HistoryEntry
  }

  if (bag.outputs !== undefined || bag.status !== undefined) {
    const rawStatus = bag.status
    if (typeof rawStatus === 'string') {
      const normalized = rawStatus.trim().toLowerCase()
      if (['pending', 'queued', 'running', 'in_progress', 'processing'].includes(normalized)) {
        return undefined
      }
      if (['cancelled', 'canceled', 'interrupted'].includes(normalized)) {
        return {
          status: { status_str: 'error', completed: false, messages: [['execution_interrupted', {}]] },
          outputs: {},
        }
      }
      if (['failed', 'error'].includes(normalized)) {
        const message = typeof bag.error_message === 'string'
          ? bag.error_message
          : (typeof bag.error === 'string' ? bag.error : '云端执行失败')
        return {
          status: {
            status_str: 'error',
            completed: false,
            messages: [['execution_error', { exception_message: message }]],
          },
          outputs: (bag.outputs !== null && typeof bag.outputs === 'object' ? bag.outputs : {}) as HistoryEntry['outputs'],
        }
      }
      if (['completed', 'success', 'succeeded', 'done'].includes(normalized)) {
        return {
          status: { status_str: 'success', completed: true },
          outputs: (bag.outputs !== null && typeof bag.outputs === 'object' ? bag.outputs : {}) as HistoryEntry['outputs'],
        }
      }
    }
    return bag as unknown as HistoryEntry
  }

  return undefined
}
