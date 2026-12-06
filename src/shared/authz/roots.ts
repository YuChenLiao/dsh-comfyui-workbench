import fs from 'node:fs'
import path from 'node:path'

import type { HostContext } from '../host/types.js'
import { describeActual, HostContractError } from '../host/contract-error.js'
import { foldPathCase, isExcludedPath, pluginDataDir } from '../host/paths.js'
import { canonical, comfyImageOutputDir } from './legacy-paths.js'

/** 一个授权根目录。 */
export interface RootEntry {
  path: string
  label: string
  /** custom | workspace | output | cwd */
  kind: string
}

/** 根目录集合缓存：一屏缩略图会打几十次请求，每次重算 realpath 没必要。 */
let rootsCache: { at: number; key: string; value: RootEntry[] } = { at: 0, key: '', value: [] }

/** 自动根精细开关（默认全开）。 */
export interface AutoRootsOptions {
  cwd?: boolean | undefined
  workspaces?: boolean | undefined
  comfyOutput?: boolean | undefined
}

/** rootsOf 需要的配置面。 */
export interface RootsSettings {
  roots: string[]
  /** 本插件的产物目录：用户配了就必须能扫到，否则"生成了却看不见"。 */
  outputDir?: string | null | undefined
  /** 额外纳入索引的目录。 */
  assetRoots?: string[] | undefined
  /** 上传目录；缺省用数据目录下的 uploads。 */
  uploadsDir?: string | null | undefined
  /** 解析后的实际产物目录（插件启动时算好，通常在工作区下）。 */
  resolvedOutputDir?: string | undefined
  /** 要排除的根目录 / 路径 / glob（如 profile cwd、QQ 目录）。 */
  excludeRoots?: readonly string[] | undefined
  /** 自动根开关。 */
  autoRoots?: AutoRootsOptions | undefined
}

/**
 * 本插件允许读取的根目录集合。
 *
 * 来源：显式配置 → 默认工作目录 → 全部 workspace → comfyui 的 outputDir → 进程 cwd
 * → 本插件 outputDir → assetRoots。
 * 之所以不止一个：图片落在「生成时的项目根目录」，用户手上通常有好几个项目。
 *
 * @param ctx - 宿主上下文。
 * @param settings - 归一化配置。
 */
export function rootsOf(
  ctx: HostContext,
  settings: RootsSettings,
  onContractError?: (error: HostContractError) => void,
): RootEntry[] {
  const assetRoots = settings.assetRoots ?? []
  const excludeRoots = settings.excludeRoots ?? []
  const auto = {
    cwd: settings.autoRoots?.cwd !== false,
    workspaces: settings.autoRoots?.workspaces !== false,
    comfyOutput: settings.autoRoots?.comfyOutput !== false,
  }
  const cacheKey = JSON.stringify([
    settings.roots,
    settings.outputDir ?? '',
    settings.resolvedOutputDir ?? '',
    settings.uploadsDir ?? '',
    assetRoots,
    excludeRoots,
    auto,
  ])
  const now = Date.now()
  if (rootsCache.key === cacheKey && now - rootsCache.at < 2000) return rootsCache.value

  const candidates: Array<{ path: string; kind: string }> = []
  for (const item of settings.roots) candidates.push({ path: item, kind: 'custom' })

  if (auto.workspaces) {
    try {
      const cwd = ctx.get?.('workingDirectory') as { defaultDirectory?: unknown } | undefined
      if (cwd !== undefined && cwd !== null) {
        const dir = cwd.defaultDirectory
        if (typeof dir === 'string' && dir !== '') candidates.push({ path: dir, kind: 'workspace' })
        else if (dir !== undefined && dir !== null) {
          onContractError?.(new HostContractError({
            surface: 'server',
            capability: 'workingDirectory',
            feature: 'defaultDirectory',
            expected: 'string | undefined',
            actual: describeActual(dir),
          }))
        }
      }
    } catch {
      // 服务未挂载：下面还有其它来源
    }

    try {
      const registry = ctx.get?.('workspaceRegistry') as { list?: () => unknown } | undefined
      if (registry !== undefined && registry !== null) {
        if (typeof registry.list !== 'function') {
          onContractError?.(new HostContractError({
            surface: 'server',
            capability: 'workspaceRegistry',
            feature: 'list',
            expected: 'function',
            actual: describeActual(typeof registry === 'object' ? registry.list ?? registry : registry),
          }))
        } else {
          const list = registry.list()
          if (Array.isArray(list)) {
            for (const workspace of list) {
              const p = workspace !== null && typeof workspace === 'object' ? (workspace as { path?: unknown }).path : undefined
              if (typeof p === 'string') candidates.push({ path: p, kind: 'workspace' })
            }
          }
        }
      }
    } catch {
      // 注册表不可用时忽略
    }
  }

  if (auto.comfyOutput) {
    const outputDir = comfyImageOutputDir()
    if (outputDir !== undefined) candidates.push({ path: outputDir, kind: 'output' })
  }
  if (auto.cwd) {
    candidates.push({ path: process.cwd(), kind: 'cwd' })
  }

  // 上传的参考图：它们也是资产，必须能预览、能检索。
  candidates.push({
    path: settings.uploadsDir ?? path.join(pluginDataDir(), 'uploads'),
    kind: 'upload',
  })
  // 产物目录：插件启动时解析好的那个（默认在工作区下）+ 历史遗留的数据目录。
  // 两个都要收 —— 老图还在旧的 outputs 里，不能因为换了默认位置就看不见。
  if (typeof settings.resolvedOutputDir === 'string' && settings.resolvedOutputDir !== '') {
    candidates.push({ path: settings.resolvedOutputDir, kind: 'output' })
  }
  candidates.push({ path: path.join(pluginDataDir(), 'outputs'), kind: 'output' })

  // 本插件自己的产物目录与额外根：不写进来的话，用户配了 outputDir 却看不到产物。
  if (typeof settings.outputDir === 'string' && settings.outputDir !== '') {
    candidates.push({ path: settings.outputDir, kind: 'output' })
  }
  for (const extra of assetRoots) candidates.push({ path: extra, kind: 'custom' })

  const seen = new Set<string>()
  const roots: RootEntry[] = []
  for (const candidate of candidates) {
    const abs = canonical(candidate.path)
    if (isExcludedPath(abs, excludeRoots)) continue
    const key = foldPathCase(abs)
    if (seen.has(key)) continue
    seen.add(key)
    let exists = false
    try {
      exists = fs.statSync(abs).isDirectory()
    } catch {
      exists = false
    }
    if (!exists) continue
    roots.push({ path: abs, label: path.basename(abs) || abs, kind: candidate.kind })
  }

  rootsCache = { at: now, key: cacheKey, value: roots }
  return roots
}

/** 清空根目录缓存（配置变更或测试用）。 */
export function clearRootsCache(): void {
  rootsCache = { at: 0, key: '', value: [] }
}
