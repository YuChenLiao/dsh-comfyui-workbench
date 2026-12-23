import fs from 'node:fs'
import path from 'node:path'

import {
  AssetIndex,
  clearScanCache,
  deleteMany,
  deleteOne,
  emptyTrash,
  listTrash,
  queryItems,
  readFullSidecar,
  rebuildFromSidecars,
  restoreTrash,
} from './assets/index.js'
import type { ItemQuery } from './assets/index.js'
import { isAuthorized, rootsOf } from './authz/index.js'
import type { RootEntry } from './authz/index.js'
import { ComfyClient, ComfySupervisor, TerminalBuffer } from './comfy/index.js'
import { createCloudComfyClient, createWorkbenchDriver } from './driver/index.js'
import type { LocalDriverDelegates, WorkbenchDriver } from './driver/index.js'
import {
  cloudProfilesPath,
  effectiveNotifyMode,
  effectiveProgressStream,
  effectiveRunWait,
  ensureDir,
  pluginDataDir,
  readToggles,
  resolveDataDir,
  resolveEffectiveCloudSettings,
  resolveSettings,
  workflowsDir as defaultWorkflowsDir,
} from './foundation/index.js'
import type { CloudApiKeyEnvValidator, LoggerLike, Settings, Toggles } from './foundation/index.js'
import {
  bundledAtlasPackPath,
  charactersPackAdapter,
  costumesPackAdapter,
  createAtlasPack,
  createCharactersIndex,
  createCostumesIndex,
  createImageCache,
  createLocalMaterialPack,
  createMaterialRegistry,
  createPersonalMaterialsStore,
  createPoseImages,
  createPosesIndex,
  createTagsIndex,
  posesPackAdapter,
  scanCustomMaterialPackDirs,
} from './materials/index.js'
import type { MaterialRegistry, PersonalMaterialsStore } from './materials/index.js'
import { RunRegistry, stopAllWatchers } from './run/index.js'
import { createCoreTools } from './tools/index.js'
import type { CharacterToolDeps, CostumeToolDeps, PoseToolDeps, ToolSpec } from './tools/index.js'
import { SkillReadGate } from './workflow/index.js'

const COSTUME_PATH_RE = /^(thumbs|img)\/costume\/[A-Za-z0-9_-]+\.webp$/
const COSTUME_ANIME_PATH_RE = /^(thumbs|img)\/[A-Z]+-\d+\.webp$|^png\/[A-Z]+-\d+\.png$/
const COSTUME_ANIME_ORIGIN = 'https://ai-costume-anime-gallery.pages.dev'
const CHARACTER_PATH_RE = /^(设定图|docs)\/(?!.*\.\.\/)[\p{Script=Han}A-Za-z0-9_./·（）() -]+\.(png|jpe?g|webp)$/iu

export interface CreateStandaloneRuntimeOptions {
  /** 配置文件路径（默认 `~/.dsh-comfyui-workbench/config.json`）。 */
  configPath?: string
  /** 覆盖项（如 CLI 参数 `--comfy-url` / `--mode` 等）。 */
  overrides?: Record<string, unknown>
  /** 指定云端档案 id（覆盖 `cloud-profiles.json` 当前激活档案）；`null` 表示强制走本机。 */
  cloudProfileId?: string | null
  /** 环境变量（测试可注入）。 */
  env?: NodeJS.ProcessEnv
  /** 工作区/产物根路径列表（供授权文件读写判定）。 */
  roots?: string[]
  /** 随包 `data/` 目录（默认 `resolveDataDir()`）。 */
  dataDir?: string
  /** 个人数据目录（默认 `pluginDataDir()`）。 */
  pluginDir?: string
  logger?: LoggerLike
  skillGate?: SkillReadGate
  canReadFile?: (filePath: string) => boolean
  /**
   * 面板运行时开关来源（默认 `'file'`，读取 `pluginDir/settings.json`；
   * 传 `'disabled'` 则完全忽略磁盘 `settings.json`；传函数则由宿主动态提供）。
   * 在默认 `'file'` 模式下，`overrides` 显式传入的 `runWait` / `notifyMode` / `progressStream`
   * 优先级高于磁盘残留的 `settings.json`。
   */
  toggles?: 'file' | 'disabled' | (() => Toggles)
  /** 注入自定义个人素材库（例如数据库型宿主），同时供 `materialRegistry` 读与 `comfyui_material` 写共用。 */
  personalMaterialStore?: PersonalMaterialsStore
  /** 自定义 `apiKeyEnv` 环境变量名白名单校验钩子。 */
  isAllowedApiKeyEnv?: CloudApiKeyEnvValidator
}

export interface StandaloneRuntime {
  settings: Settings
  driver: WorkbenchDriver
  tools: ToolSpec[]
  materialRegistry: MaterialRegistry
  runs: RunRegistry
  index: AssetIndex
  skillGate: SkillReadGate
  client?: ComfyClient
  supervisor?: ComfySupervisor
  terminal?: TerminalBuffer
  workflowsDir: string
  outputDir: string
  uploadsDir: string
  dispose: () => void
}

function readJsonConfig(filePath: string): Record<string, unknown> {
  try {
    if (!fs.existsSync(filePath)) return {}
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/**
 * 零宿主依赖独立装配工厂（供 `comfyui-workbench-mcp` / CLI / 独立 Node 集成复用）。
 *
 * 复用 `~/.dsh-comfyui-workbench` 下的工作流、素材库、资产索引与 `cloud-profiles.json`，
 * 一次性输出 `driver` + 全套 15 个宿主无关标准工具。
 */
export function createStandaloneRuntime(options: CreateStandaloneRuntimeOptions = {}): StandaloneRuntime {
  const env = options.env ?? process.env
  const pluginDir = options.pluginDir ?? pluginDataDir()
  ensureDir(pluginDir)

  const cfgPath = options.configPath ?? path.join(pluginDir, 'config.json')
  const fileConfig = readJsonConfig(cfgPath)
  const mergedRaw: Record<string, unknown> = {
    ...fileConfig,
    ...(options.overrides ?? {}),
    ...(options.roots !== undefined ? { roots: options.roots } : {}),
  }

  const baseSettings = resolveSettings(mergedRaw, env)
  const explicitMode = typeof options.overrides?.mode === 'string'
    ? (options.overrides.mode as Settings['mode'])
    : undefined
  const { settings } = resolveEffectiveCloudSettings(baseSettings, env, {
    ...(options.cloudProfileId !== undefined ? { profileId: options.cloudProfileId } : {}),
    filePath: cloudProfilesPath(pluginDir),
    ...(explicitMode !== undefined ? { forceMode: explicitMode } : {}),
    ...(options.isAllowedApiKeyEnv === undefined ? {} : { isAllowedApiKeyEnv: options.isAllowedApiKeyEnv }),
  })

  const dataDir = options.dataDir ?? resolveDataDir(undefined, import.meta.url)
  const flowDir = settings.workflowsDir ?? defaultWorkflowsDir()
  const uploadsDir = settings.uploadsDir ?? path.join(pluginDir, 'uploads')
  const outputDir = settings.outputDir ?? path.join(pluginDir, 'outputs')
  ensureDir(flowDir)
  ensureDir(uploadsDir)
  ensureDir(outputDir)

  const runs = new RunRegistry(outputDir)
  const index = new AssetIndex(settings.indexFile ?? path.join(pluginDir, 'assets.jsonl'))
  const skillGate = options.skillGate ?? new SkillReadGate()

  let terminal: TerminalBuffer | undefined
  let supervisor: ComfySupervisor | undefined
  let client: ComfyClient | undefined

  if (settings.mode === 'local') {
    terminal = new TerminalBuffer(2000)
    supervisor = new ComfySupervisor({
      baseUrl: settings.baseUrl,
      autoDetect: settings.autoDetect,
      autoStart: settings.autoStart,
      ...(settings.startCommand.length === 0 ? {} : { startCommand: settings.startCommand }),
      readyTimeoutMs: settings.readyTimeoutMs,
      idleShutdownMs: settings.idleShutdownMs,
      logger: options.logger,
      onOutput: (stream, text) => terminal?.push(stream, text),
    })
    client = new ComfyClient({
      baseUrl: () => supervisor!.status().baseUrl,
      headers: settings.headers,
      requestTimeoutMs: settings.timeoutMs,
      viewTimeoutMs: settings.viewTimeoutMs,
      ensure: () => supervisor!.ensureReady(),
    })
  } else if (settings.mode === 'cloud' && settings.cloud.provider !== 'runninghub') {
    client = createCloudComfyClient(settings)
  }

  const hostRoots = {
    cwd: process.cwd(),
    workspaces: options.roots ?? [],
  }
  const canReadAsset = (filePath: string): boolean => {
    if (options.canReadFile?.(filePath) === true) return true
    const roots = rootsOf({ ...settings, resolvedOutputDir: outputDir }, hostRoots)
    if (roots.length === 0) return false
    return isAuthorized(path.resolve(filePath), roots)
  }

  const materialRegistry = createMaterialRegistry()
  const disposers: Array<() => void> = []

  // 1. Atlas
  const bundledAtlas = fs.existsSync(path.join(dataDir, 'atlas', 'pack.json'))
    ? path.join(dataDir, 'atlas', 'pack.json')
    : bundledAtlasPackPath(import.meta.url)
  if (fs.existsSync(path.join(pluginDir, 'atlas', 'pack.json')) || fs.existsSync(bundledAtlas)) {
    disposers.push(materialRegistry.register(createAtlasPack({
      dataDir: pluginDir,
      origin: settings.atlasOrigin,
      ...(fs.existsSync(bundledAtlas) ? { bundledFile: bundledAtlas } : {}),
    })))
  }

  // 2. Personal
  const personal: PersonalMaterialsStore = options.personalMaterialStore
    ?? createPersonalMaterialsStore({
      dir: settings.personalMaterialsDir ?? path.join(pluginDir, 'personal-materials'),
      canReadAsset,
    })
  disposers.push(materialRegistry.register(personal))

  // 3. Poses
  let posesDeps: PoseToolDeps | undefined
  const posesCatalog = path.join(dataDir, 'poses', 'catalog.json')
  if (fs.existsSync(posesCatalog)) {
    const posesIndex = createPosesIndex(dataDir, posesCatalog)
    const posesImages = createPoseImages({ cacheDir: path.join(pluginDir, 'cache', 'poses'), origin: settings.posesOrigin })
    disposers.push(materialRegistry.register(posesPackAdapter(posesIndex, posesImages)))
    posesDeps = { index: posesIndex, images: posesImages, uploadsDir: () => uploadsDir }
  }

  // 4. Costumes (realistic + anime)
  let costumesDeps: CostumeToolDeps | undefined
  const realCostumeCatalog = path.join(dataDir, 'costumes', 'catalog.json')
  const animeCostumeCatalog = path.join(dataDir, 'costumes-anime', 'catalog.json')
  if (fs.existsSync(realCostumeCatalog)) {
    const realIndex = createCostumesIndex(dataDir, realCostumeCatalog, 'real')
    const realImages = createImageCache({
      cacheDir: path.join(pluginDir, 'cache', 'costumes'),
      origin: settings.posesOrigin,
      pathPattern: COSTUME_PATH_RE,
      cacheSubdirs: ['thumbs/costume', 'img/costume'],
    })
    const animeExists = fs.existsSync(animeCostumeCatalog)
    const animeIndex = animeExists ? createCostumesIndex(dataDir, animeCostumeCatalog, 'anime') : undefined
    const animeImages = animeExists
      ? createImageCache({
        cacheDir: path.join(pluginDir, 'cache', 'costumes-anime'),
        origin: COSTUME_ANIME_ORIGIN,
        pathPattern: COSTUME_ANIME_PATH_RE,
        cacheSubdirs: ['thumbs', 'img', 'png'],
      })
      : undefined
    disposers.push(materialRegistry.register(costumesPackAdapter('real', realIndex, realImages)))
    if (animeIndex !== undefined && animeImages !== undefined) {
      disposers.push(materialRegistry.register(costumesPackAdapter('anime', animeIndex, animeImages)))
    }
    costumesDeps = {
      index: realIndex,
      images: realImages,
      uploadsDir: () => uploadsDir,
      ...(animeIndex !== undefined && animeImages !== undefined
        ? { anime: { index: animeIndex, images: animeImages, uploadsDir: () => path.join(uploadsDir, 'anime') } }
        : {}),
    }
  }

  // 5. Characters
  let charactersDeps: CharacterToolDeps | undefined
  const characterCatalog = path.join(dataDir, 'characters', 'catalog.json')
  if (fs.existsSync(characterCatalog)) {
    const charIndex = createCharactersIndex(dataDir, characterCatalog)
    const commit = charIndex.stats().commit
    const origin = /^[0-9a-f]{40}$/.test(commit)
      ? `https://raw.githubusercontent.com/lmy414/ai-chan-sheets/${commit}`
      : 'https://raw.githubusercontent.com'
    const charImages = createImageCache({
      cacheDir: path.join(pluginDir, 'cache', 'characters'),
      origin,
      pathPattern: CHARACTER_PATH_RE,
      recursiveCache: true,
      maxBytes: 8_000_000,
    })
    disposers.push(materialRegistry.register(charactersPackAdapter(charIndex, charImages)))
    charactersDeps = { index: charIndex, images: charImages, uploadsDir: () => uploadsDir }
  }

  // 6. Custom local material packs
  const customPackDirs = scanCustomMaterialPackDirs([
    path.join(pluginDir, 'material-packs'),
    ...settings.customMaterialPackDirs,
  ])
  const mountedCustomDirs: string[] = []
  for (const packDir of customPackDirs) {
    try {
      const pack = createLocalMaterialPack({ dir: packDir })
      if (materialRegistry.getPack(pack.id) === undefined) {
        disposers.push(materialRegistry.register(pack))
        mountedCustomDirs.push(packDir)
      }
    } catch {
      // skip invalid pack dir in standalone mode
    }
  }

  const tagsIndex = fs.existsSync(path.join(dataDir, 'danbooru-zh.json')) || fs.existsSync(path.join(dataDir, 'tags.json'))
    ? createTagsIndex(dataDir)
    : undefined

  const delegates: LocalDriverDelegates = {
    personal,
    ...(tagsIndex === undefined ? {} : {
      tags: {
        search: q => tagsIndex.search(q) as unknown as Record<string, unknown>,
        stats: () => tagsIndex.stats() as unknown as Record<string, unknown>,
      },
    }),
    assets: {
      listItems: (roots, query) => {
        const q: ItemQuery = {
          root: typeof query.root === 'string' && query.root !== '' ? query.root : 'all',
          q: typeof query.q === 'string' ? query.q : '',
          all: query.all === true,
          refresh: query.refresh === true,
          dedupe: query.dedupe !== false,
          contentDedupe: query.contentDedupe === true,
          offset: typeof query.offset === 'number' && query.offset >= 0 ? Math.floor(query.offset) : 0,
          limit: typeof query.limit === 'number' && query.limit >= 1 ? Math.min(500, Math.floor(query.limit)) : 60,
        }
        return { ok: true, ...queryItems(roots as RootEntry[], settings, q) }
      },
      getMeta: (_roots, assetPath) => readFullSidecar(assetPath) as Record<string, unknown> | undefined,
      deleteAsset: (roots, assetPath, trash = true) => {
        const res = deleteOne(assetPath, roots as RootEntry[], { soft: trash })
        if (res.error === undefined) clearScanCache()
        return res as unknown as Record<string, unknown>
      },
      deleteMany: (roots, assetPaths, trash = true) => {
        const res = deleteMany([...assetPaths], roots as RootEntry[], { soft: trash })
        clearScanCache()
        return res as unknown as Record<string, unknown>
      },
      listTrash: roots => {
        const entries = listTrash(roots as RootEntry[])
        return { ok: true, total: entries.length, entries }
      },
      restoreTrash: (roots, id) => {
        const res = restoreTrash(id, roots as RootEntry[])
        if (res.ok === true) clearScanCache()
        return res as unknown as Record<string, unknown>
      },
      emptyTrash: roots => {
        const res = emptyTrash(roots as RootEntry[])
        clearScanCache()
        return res as unknown as Record<string, unknown>
      },
      rebuildIndex: roots => {
        if (roots.length === 0) return { ok: true, rebuilt: 0, roots: 0 }
        const records = rebuildFromSidecars(roots.map(r => r.path), {
          maxDepth: settings.maxDepth,
          maxItems: settings.maxItems,
          includeHidden: settings.includeHidden,
          excludeDirs: settings.excludeDirs,
          excludeRoots: settings.excludeRoots,
        })
        return { ok: true, rebuilt: records.length, roots: roots.length }
      },
    },
  }

  const assertWritable = (dir: string): void => {
    const roots = rootsOf({ ...settings, resolvedOutputDir: outputDir }, hostRoots)
    if (roots.length === 0 || isAuthorized(path.resolve(dir), roots)) return
    throw new Error(`输出目录不在授权范围内：${dir}`)
  }

  const driver = createWorkbenchDriver({
    settings,
    ...(client === undefined
      ? {}
      : (settings.mode === 'cloud' ? { cloudClient: client } : { client })),
    ...(supervisor === undefined ? {} : { supervisor }),
    ...(terminal === undefined ? {} : { terminal }),
    runs,
    workflowsDir: flowDir,
    outputDir,
    uploadsDir,
    materialRegistry,
    resolveHostDirs: () => hostRoots,
    assertWritable,
    resolveOutputDirFor: () => outputDir,
    logger: options.logger,
    delegates,
  })

  const togglesFile = path.join(pluginDir, 'settings.json')
  const togglesOption = options.toggles ?? 'file'
  const readStandaloneToggles = (): Toggles => {
    if (togglesOption === 'disabled') return {}
    if (typeof togglesOption === 'function') return togglesOption()
    return readToggles(togglesFile)
  }
  const preferExplicitOverride = togglesOption === 'file'
  const explicitRunWait = options.overrides !== undefined && options.overrides.runWait !== undefined
  const explicitNotifyMode = options.overrides !== undefined && options.overrides.notifyMode !== undefined
  const explicitProgressStream = options.overrides !== undefined && options.overrides.progressStream !== undefined

  const tools = createCoreTools(driver, {
    ...(client === undefined ? {} : { client }),
    workflowsDir: flowDir,
    outputDir,
    dataDir: pluginDir,
    timeoutMs: settings.timeoutMs,
    pollIntervalMs: settings.pollIntervalMs,
    runWait: () => (preferExplicitOverride && explicitRunWait
      ? settings.runWait
      : effectiveRunWait(settings, readStandaloneToggles())),
    notifyMode: () => (preferExplicitOverride && explicitNotifyMode
      ? settings.notifyMode
      : effectiveNotifyMode(settings, readStandaloneToggles())),
    runWaitMaxMs: settings.runWaitMaxMs,
    progressStream: () => (preferExplicitOverride && explicitProgressStream
      ? settings.progressStream
      : effectiveProgressStream(settings, readStandaloneToggles())),
    workflowSkillGate: () => settings.workflowSkillGate,
    skillGate,
    index,
    materialRegistry,
    getMaterialRegistry: () => materialRegistry,
    uploadsDir: () => uploadsDir,
    getSettings: () => settings,
    canReadFile: filePath => canReadAsset(filePath)
      || (mountedCustomDirs.length > 0 && isAuthorized(filePath, mountedCustomDirs.map(dirPath => ({ path: dirPath, label: 'custom-pack', kind: 'custom' as const })))),
    customPackDirs: () => [...mountedCustomDirs],
    ...(options.logger === undefined ? {} : { logger: options.logger }),
    ...(posesDeps === undefined ? {} : { poses: posesDeps }),
    ...(costumesDeps === undefined ? {} : { costumes: costumesDeps }),
    ...(charactersDeps === undefined ? {} : { characters: charactersDeps }),
  })

  let disposed = false
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    runs.flush()
    supervisor?.dispose()
    stopAllWatchers()
    for (const fn of disposers.reverse()) {
      try { fn() } catch { /* ignore */ }
    }
  }

  return {
    settings,
    driver,
    tools,
    materialRegistry,
    runs,
    index,
    skillGate,
    ...(client === undefined ? {} : { client }),
    ...(supervisor === undefined ? {} : { supervisor }),
    ...(terminal === undefined ? {} : { terminal }),
    workflowsDir: flowDir,
    outputDir,
    uploadsDir,
    dispose,
  }
}
