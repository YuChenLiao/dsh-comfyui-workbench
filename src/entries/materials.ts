/**
 * 组件：统一素材中心（面板后端 + 外观图鉴 + 个人素材库 + `comfyui_material` 工具）。
 *
 * - 统一 `/materials/*` HTTP 路由操作共享 `rt.materialRegistry`（包含老三库 Adapter + 图鉴 + 个人库）；
 * - `panel.atlas` 可单独关闭外观图鉴，`panel.personal` 可单独关闭个人素材库；
 * - 关掉整个 `panel.materials` 时不再挂统一路由与新工具（老三库各自的旧路由与旧工具仍独立可用）。
 */
import fs from 'node:fs'
import path from 'node:path'

import { bundledAtlasPackPath, createAtlasPack } from '../components/panel-materials/server/atlas-pack.js'
import { createPersonalMaterialsStore } from '../components/panel-materials/server/personal-store.js'
import { createMaterialsRoutes } from '../components/panel-materials/server/routes.js'
import { materialTool } from '../components/panel-materials/server/tools.js'
import type { PersonalMaterialsStore } from '../components/panel-materials/server/personal-store.js'
import { isAuthorized } from '../shared/authz/authorize.js'
import { rootsOf } from '../shared/authz/roots.js'
import { mountHostRoutes, onHostDispose, registerHostTools } from '../shared/host/adapter.js'
import { resolveSettings } from '../shared/host/config.js'
import { pluginDataDir } from '../shared/host/paths.js'
import type { HostContext } from '../shared/host/types.js'
import type { MaterialPackProvider } from '../shared/materials/types.js'
import { acquire, ensureHttp, mountRoutes, release } from '../runtime.js'

export const name = 'dsh-comfyui-workbench:materials'

export const inject = ['webServer', 'workspaceRegistry', 'tools']

export const COMPONENT = 'panel.materials'

/** 模块级单例：保留图鉴缓存与冷却状态，避免重载清零。 */
let atlasSingleton: { key: string; pack: MaterialPackProvider } | null = null

function recordFailure(error: unknown): void {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
  try {
    const dir = pluginDataDir()
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'last-error.log'), `[${new Date().toISOString()}] materials entry\n${message}\n`, 'utf8')
  } catch {
    // 连日志都写不了就放弃
  }
}

export function apply(ctx: HostContext, config: unknown): void {
  try {
    applyInner(ctx, config)
  } catch (error) {
    recordFailure(error)
    throw error
  }
}

function applyInner(ctx: HostContext, config: unknown): void {
  const settings = resolveSettings(config, process.env)
  const disabled = new Set(settings.disabledComponents)
  if (disabled.has(COMPONENT)) {
    console.warn(`[comfyui-workbench] 组件 ${COMPONENT} 已按配置关闭。`)
    return
  }

  const rt = acquire(ctx, config)
  onHostDispose(ctx, 'materials: runtime', () => release(ctx))

  const dataDir = pluginDataDir()
  const uploadsDir = (): string => settings.uploadsDir ?? path.join(dataDir, 'uploads')

  // 1. 挂载外观图鉴（female-appearance-atlas）
  const disposers: Array<() => void> = []
  if (!disabled.has('panel.atlas')) {
    const hasAtlas = fs.existsSync(path.join(dataDir, 'atlas', 'pack.json'))
      || fs.existsSync(bundledAtlasPackPath(import.meta.url))
    if (hasAtlas) {
      const key = `${dataDir}|${settings.atlasOrigin}`
      if (atlasSingleton === null || atlasSingleton.key !== key) {
        atlasSingleton = {
          key,
          pack: createAtlasPack({
            dataDir,
            origin: settings.atlasOrigin,
            comfyInstallDir: () => rt.supervisor.installDirOf(),
          }),
        }
      }
      disposers.push(rt.materialRegistry.register(atlasSingleton.pack))
    } else {
      rt.warn('[comfyui-workbench] 外观图鉴缺少 data/atlas/pack.json，跳过挂载（跑 npm run atlas:import）。')
    }
  }

  // 2. 挂载个人素材库（本地可写）
  let personal: PersonalMaterialsStore | undefined
  if (!disabled.has('panel.personal')) {
    const personalDir = settings.personalMaterialsDir ?? path.join(dataDir, 'personal-materials')
    const canReadAsset = (filePath: string): boolean => {
      const roots = [
        ...rootsOf(ctx, { ...settings, resolvedOutputDir: rt.outputDir }),
        ...[...rt.sessionOutputDirs].map(dirPath => ({ path: dirPath, label: 'session-output', kind: 'workspace' as const })),
      ]
      if (roots.length === 0) return false
      return isAuthorized(filePath, roots)
    }
    personal = createPersonalMaterialsStore({ dir: personalDir, canReadAsset })
    disposers.push(rt.materialRegistry.register(personal))
  }

  if (disposers.length > 0) {
    onHostDispose(ctx, 'materials: packs', () => {
      for (const dispose of disposers) dispose()
    })
  }

  const routes = createMaterialsRoutes({
    registry: rt.materialRegistry,
    personal,
    uploadsDir,
  })

  ensureHttp(ctx, rt)
  mountHostRoutes(ctx, 'materials: routes', () => mountRoutes(ctx, COMPONENT, { exact: routes.exact }))

  registerHostTools(ctx, [materialTool({ registry: rt.materialRegistry, uploadsDir })], {
    label: 'materials',
    missingMessage: '[comfyui-workbench] 拿不到 tools 服务，统一素材工具未注册。',
  })

  const packCount = rt.materialRegistry.listPacks().length
  rt.info(`[comfyui-workbench] 统一素材中心已上线（当前已挂载 ${packCount} 个素材包）`)
}
