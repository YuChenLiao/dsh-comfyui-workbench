import type { IncomingMessage, ServerResponse } from 'node:http'

import { isMethodAllowed } from './route-def.js'
import { sendJson } from './respond.js'
import type { HostContext } from '../host/types.js'
import { mergedRoutes } from '../runtime.js'

/** API 前缀。统一挂在独立前缀下，避免和 SPA fallback 抢路径。 */
export const PREFIX = '/comfyui-workbench/api'

/**
 * 构造分派器。
 *
 * 只做三件事：解析 URL、按路由自身声明的 `methods` 校验方法、分派给组件 handler。
 * 路由表由各组件 entry 在上线时经 `mountRoutes` 挂入 —— 关掉某个组件，它的路径即返回 404；
 * HTTP 方法白名单内聚在每条 `RouteDef` 自身，不再维护集中式 `WRITABLE` / `POST_ONLY` / `selfManaged` 表。
 */
export function createDispatch(ctx: HostContext): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const sub = url.pathname.slice(PREFIX.length) || '/'

      if (sub === '/') {
        sendJson(res, 200, { ok: true, plugin: 'dsh-comfyui-workbench' })
        return
      }

      const { exact, prefix } = mergedRoutes(ctx)
      let matched = exact[sub]
      if (matched === undefined && prefix !== undefined) {
        // 动态段：/workflows/<id> 这类，最长前缀优先
        const hit = [...prefix].sort((a, b) => b.base.length - a.base.length).find(item => sub.startsWith(item.base))
        if (hit !== undefined) matched = hit
      }
      if (matched === undefined) {
        sendJson(res, 404, { ok: false, error: 'unknown-route', message: `没有这个接口：${sub}` })
        return
      }

      if (!isMethodAllowed(matched.methods, req.method)) {
        const display = matched.methods.filter(m => m !== 'HEAD')
        res.setHeader('Allow', matched.methods.join(', '))
        sendJson(res, 405, {
          ok: false,
          error: 'method-not-allowed',
          message: display.length === 1 && display[0] === 'GET'
            ? '这个接口是只读的。'
            : `这个接口只接受 ${display.join(' / ')}。`,
        })
        return
      }

      await matched.handle(url, res, req)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'internal', message })
      else res.destroy()
    }
  }
}
