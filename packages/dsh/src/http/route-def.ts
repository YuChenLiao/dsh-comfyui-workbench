import type { IncomingMessage, ServerResponse } from 'node:http'

/** 路由允许的 HTTP 方法。 */
export type HttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** 路由处理器。 */
export type RouteHandler = (url: URL, res: ServerResponse, req: IncomingMessage) => void | Promise<void>

/** 自描述路由定义：把"支持哪些方法"内聚到路由声明本身，避免在 router.ts 另建集中白名单。 */
export interface RouteDef {
  readonly methods: readonly HttpMethod[]
  readonly handle: RouteHandler
}

/** 动态前缀路由定义（如 `/workflows/<id>`）。 */
export interface PrefixRouteDef extends RouteDef {
  readonly base: string
}

/** 一个组件的路由表（挂入共享 runtime 路由注册表）。 */
export interface RouteTable {
  exact: Record<string, RouteDef>
  prefix?: PrefixRouteDef[]
}

const WRITE_METHODS = new Set<HttpMethod>(['POST', 'PUT', 'PATCH', 'DELETE'])

/** 声明一条只读路由（自动允许 GET 与 HEAD）。 */
export function get(handle: RouteHandler): RouteDef {
  return { methods: ['GET', 'HEAD'], handle }
}

/** 声明一条只接受 POST 的写路由。 */
export function post(handle: RouteHandler): RouteDef {
  return { methods: ['POST'], handle }
}

/** 声明一条接受 POST 或 DELETE 的写路由。 */
export function postOrDelete(handle: RouteHandler): RouteDef {
  return { methods: ['POST', 'DELETE'], handle }
}

/** 声明一条支持自定义多方法的路由（若含 GET 则自动兼容 HEAD）。 */
export function route(methods: readonly HttpMethod[], handle: RouteHandler): RouteDef {
  const normalized = methods.includes('GET') && !methods.includes('HEAD')
    ? (['GET', 'HEAD', ...methods.filter(m => m !== 'GET')] as readonly HttpMethod[])
    : methods
  return { methods: normalized, handle }
}

/** 判断请求方法是否被该路由允许。 */
export function isMethodAllowed(methods: readonly HttpMethod[], method: string | undefined): boolean {
  const upper = (method ?? 'GET').toUpperCase() as HttpMethod
  if (methods.includes(upper)) return true
  if (upper === 'HEAD' && methods.includes('GET')) return true
  return false
}

/** 判断路由是否包含任意写方法（供架构门禁动态自省）。 */
export function isWriteRoute(methods: readonly HttpMethod[]): boolean {
  return methods.some(method => WRITE_METHODS.has(method))
}
