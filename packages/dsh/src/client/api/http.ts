/**
 * 客户端 HTTP 底层封装：统一处理 API 前缀、JSON 解析与 `ok !== true` 报错。
 *
 * 使用 document-relative 相对路径（无前导 `/`），与 DSH 0.3.0 Web 约定对齐，
 * 既支持根路径直连也兼容反代子路径挂载；与服务端 `PREFIX = '/comfyui-workbench/api'` 对应。
 */
export const API = 'comfyui-workbench/api'

export interface JsonRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  params?: Record<string, string | number | boolean | undefined>
  body?: unknown
  headers?: Record<string, string>
  /** 请求失败时若后端没给 message，用这句作为前缀（默认「请求失败」）。 */
  errorLabel?: string
  /** 是否要求 `res.ok === true`（默认 true）。 */
  requireHttpOk?: boolean
}

/** 构造查询串（忽略空串与 undefined）。 */
export function buildQuery(params?: Record<string, string | number | boolean | undefined>): string {
  if (params === undefined) return ''
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    qs.set(key, String(value))
  }
  const str = qs.toString()
  return str === '' ? '' : `?${str}`
}

/**
 * 统一发送一个返回 JSON 对象（带 `{ ok: true }` 约定）的请求。
 */
export async function apiRequest(route: string, options: JsonRequestOptions = {}): Promise<Record<string, unknown>> {
  const { method = 'GET', params, body, headers, errorLabel = '请求失败', requireHttpOk = true } = options
  const url = `${API}${route}${buildQuery(params)}`
  const init: RequestInit = { method }
  const nextHeaders: Record<string, string> = { ...(headers ?? {}) }

  if (body !== undefined) {
    if (typeof Blob !== 'undefined' && body instanceof Blob) {
      init.body = body
    } else if (typeof body === 'string') {
      init.body = body
    } else {
      if (nextHeaders['Content-Type'] === undefined) nextHeaders['Content-Type'] = 'application/json'
      init.body = JSON.stringify(body)
    }
  }
  if (Object.keys(nextHeaders).length > 0) init.headers = nextHeaders

  const res = await fetch(url, init)
  const data: unknown = await res.json().catch(() => null)
  const bag = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null
  if ((requireHttpOk && !res.ok) || bag === null || bag.ok !== true) {
    const message = typeof bag?.message === 'string' ? bag.message : `${errorLabel}：HTTP ${res.status}`
    throw new Error(message)
  }
  return bag
}

/** 调一个 GET JSON 接口（兼容原有签名）。 */
export async function apiJson(route: string, params?: Record<string, string>): Promise<Record<string, unknown>> {
  return apiRequest(route, { method: 'GET', ...(params === undefined ? {} : { params }) })
}

/** 调一个 POST JSON 接口。 */
export async function apiPost(
  route: string,
  body?: unknown,
  options: Omit<JsonRequestOptions, 'method' | 'body'> = {},
): Promise<Record<string, unknown>> {
  return apiRequest(route, { ...options, method: 'POST', ...(body === undefined ? {} : { body }) })
}

/** 调一个 PUT JSON 接口。 */
export async function apiPut(
  route: string,
  body?: unknown,
  options: Omit<JsonRequestOptions, 'method' | 'body'> = {},
): Promise<Record<string, unknown>> {
  return apiRequest(route, { ...options, method: 'PUT', ...(body === undefined ? {} : { body }) })
}

/** 调一个 DELETE JSON 接口。 */
export async function apiDelete(
  route: string,
  options: Omit<JsonRequestOptions, 'method'> = {},
): Promise<Record<string, unknown>> {
  return apiRequest(route, { ...options, method: 'DELETE' })
}
