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

/** 判定 IPv4 四段是否为回环、私有、链路本地（含云元服务 169.254.169.254）、CGNAT、未指定或保留段。 */
function isPrivateOrLoopbackIpv4(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

/** 将标准或压缩 IPv6 字面量解析为 8 个 16-bit 组（兼容尾部 IPv4 映射）。 */
function parseIpv6Groups(raw: string): number[] | null {
  const withoutZone = raw.split('%')[0] ?? ''
  let input = withoutZone.toLowerCase()
  const lastColon = input.lastIndexOf(':')
  if (lastColon !== -1 && input.slice(lastColon + 1).includes('.')) {
    const v4Parts = input.slice(lastColon + 1).split('.').map(part => Number(part))
    if (v4Parts.length !== 4 || v4Parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null
    const hi = ((v4Parts[0]! << 8) | v4Parts[1]!).toString(16)
    const lo = ((v4Parts[2]! << 8) | v4Parts[3]!).toString(16)
    input = `${input.slice(0, lastColon)}:${hi}:${lo}`
  }

  const halves = input.split('::')
  if (halves.length > 2) return null
  const left = halves[0] === '' ? [] : halves[0]!.split(':')
  const right = halves.length === 2 && halves[1] !== '' ? halves[1]!.split(':') : []
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0
  if (halves.length === 1 && left.length !== 8) return null
  if (halves.length === 2 && missing < 1) return null

  const tokens = [...left, ...Array<string>(missing).fill('0'), ...right]
  if (tokens.length !== 8) return null
  const groups: number[] = []
  for (const token of tokens) {
    if (!/^[0-9a-f]{1,4}$/.test(token)) return null
    groups.push(Number.parseInt(token, 16))
  }
  return groups
}

/**
 * 判断主机名或 IP 字面量是否指向本机回环、内网私有地址或云元数据段（SSRF 守卫）。
 * 依赖 WHATWG `URL.hostname` 已对十进制/八进制/十六进制 IPv4 与压缩 IPv6 做过归一。
 */
export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')
  if (normalized === '') return true
  if (
    normalized === 'localhost'
    || normalized.endsWith('.localhost')
    || normalized.endsWith('.local')
    || normalized.endsWith('.internal')
  ) {
    return true
  }

  const v4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalized)
  if (v4Match !== null) {
    return isPrivateOrLoopbackIpv4(
      Number(v4Match[1]),
      Number(v4Match[2]),
      Number(v4Match[3]),
      Number(v4Match[4]),
    )
  }

  if (normalized.includes(':')) {
    const groups = parseIpv6Groups(normalized)
    if (groups === null) return true
    const allZeroPrefix5 = groups.slice(0, 5).every(g => g === 0)
    const allZeroPrefix6 = allZeroPrefix5 && groups[5] === 0
    if (allZeroPrefix6 && groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) return true
    // IPv4-mapped (::ffff:0:0/96)、IPv4-compatible (::/96) 与 NAT64 (64:ff9b::/96)
    const isV4Mapped = allZeroPrefix5 && groups[5] === 0xffff
    const isV4Compat = allZeroPrefix6 && (groups[6] !== 0 || groups[7]! > 1)
    const isNat64 = groups[0] === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every(g => g === 0)
    if (isV4Mapped || isV4Compat || isNat64) {
      const g6 = groups[6]!
      const g7 = groups[7]!
      return isPrivateOrLoopbackIpv4((g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff)
    }
    const first = groups[0]!
    if ((first & 0xfe00) === 0xfc00) return true // fc00::/7 ULA
    if ((first & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
    if ((first & 0xffc0) === 0xfec0) return true // fec0::/10 deprecated site-local
    if ((first & 0xff00) === 0xff00) return true // ff00::/8 multicast
  }

  return false
}

/**
 * 安全的 `/view` 取产物请求：手工跟随 3xx（最多 3 跳），跨 origin 时强制剥离全部鉴权头，
 * 公网起点严禁请求或重定向至本机回环/内网地址（SSRF 防护），并把剩余超时与外部 `AbortSignal` 贯穿每一跳。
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
  const parsedInitial = new URL(initialUrl)
  const initialOrigin = parsedInitial.origin
  let baselineHost = parsedInitial.hostname
  try {
    baselineHost = new URL(baseUrl).hostname
  } catch {
    // baseUrl 非完整 URL 时退回 initialUrl 的主机名
  }
  const originIsPublic = !isPrivateOrLoopbackHost(baselineHost)
  if (parsedInitial.protocol !== 'https:' && parsedInitial.protocol !== 'http:') {
    throw new RunError('output_unreadable', `不允许的下载协议：${parsedInitial.protocol}`)
  }
  if (originIsPublic && isPrivateOrLoopbackHost(parsedInitial.hostname)) {
    throw new RunError('output_unreadable', `禁止从公网服务下载本机或内网目标（SSRF 防护）：${parsedInitial.hostname}`)
  }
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
      if (originIsPublic && isPrivateOrLoopbackHost(nextUrl.hostname)) {
        throw new RunError('output_unreadable', `禁止从公网地址跳转至本机或内网目标（SSRF 防护）：${nextUrl.hostname}`)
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
