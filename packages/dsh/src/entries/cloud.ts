/**
 * 组件：用户面板 · 云端配置（多档案管理 + 免重启热切换）。
 */
import { resolveSettings } from '@cwb/core/foundation'
import { createCloudRoutes } from '../components/panel-cloud/server/routes.js'
import { mountHostRoutes, onHostDispose } from '../host/adapter.js'
import type { HostContext } from '../host/types.js'
import { acquire, ensureHttp, mountRoutes, release } from '../runtime.js'

export const name = 'dsh-comfyui-workbench:cloud'

export const inject = ['webServer', 'workspaceRegistry']

export const COMPONENT = 'panel.cloud'

export function apply(ctx: HostContext, config: unknown): void {
  if (new Set(resolveSettings(config, process.env).disabledComponents).has(COMPONENT)) {
    console.warn(`[comfyui-workbench] 组件 ${COMPONENT} 已按配置关闭。`)
    return
  }

  const rt = acquire(ctx, config)
  onHostDispose(ctx, 'cloud: runtime', () => release(ctx))
  ensureHttp(ctx, rt)

  const exact = createCloudRoutes(rt)
  mountHostRoutes(ctx, 'cloud: routes', () => mountRoutes(ctx, COMPONENT, { exact }))
  rt.info('[comfyui-workbench] 云端配置面板已上线')
}
