/** 列表缓存默认时长：点一次刷新能看到新图，又不至于每滚一屏就重扫。 */
export const DEFAULT_CACHE_MS = 30_000

/** ComfyUI 默认地址（与 dsh-comfyui-image 一致）。 */
export const DEFAULT_BASE_URL = 'http://127.0.0.1:8188'

/** 姿势线稿的默认图床。上游是 Cloudflare 上的静态站，实测 thumbs/img 两条路径都在。 */
export const DEFAULT_POSES_ORIGIN = 'https://ai-pose-gallery.anhao.app'

/** 外观图鉴（female-appearance-atlas）的默认图床（GitHub Pages WebP 拼图板）。 */
export const DEFAULT_ATLAS_ORIGIN = 'https://gladosai.github.io/female-appearance-atlas'

/** 后台出图提醒策略：off（默认，静默后台不唤醒对话）| done-only（仅成功提醒一次）| all（成功与真实失败提醒，不含手动中断）。 */
export type NotifyMode = 'off' | 'done-only' | 'all'

/** 托管云服务提供商：none（未配置）| comfy-cloud（Comfy 官方云）| runninghub（节点覆写型）| custom-comfy（自建/算力平台反代）。 */
export type CloudProvider = 'none' | 'comfy-cloud' | 'runninghub' | 'custom-comfy'

/** 托管云连接配置。 */
export interface CloudSettings {
  provider: CloudProvider
  endpoint: string
  apiKey: string
  apiPrefix: string
  authHeader: string
  authScheme: string
  wsTokenParam: string
  runninghub: {
    defaultAppId: string
    pollIntervalMs: number
  }
}

/** 归一化后的宿主配置。 */
export interface Settings {
  // ── 资产库 ──
  /** 额外纳入资产库的目录（绝对路径）。 */
  roots: string[]
  /** 扫描深度，0 表示只看根目录本身。 */
  maxDepth: number
  /** 单个根目录的收集上限。 */
  maxItems: number
  /** 列表缓存毫秒数。 */
  cacheMs: number
  /** 扫描时额外跳过的目录名（与内置 SKIP_DIRS 合并）。 */
  excludeDirs: string[]
  /** 排除的根目录/路径或 glob（如 DSH profile cwd、QQ 等目录）。 */
  excludeRoots: string[]
  /** 自动纳入的根开关（默认全开；可单独关闭 cwd / workspaces / comfyOutput）。 */
  autoRoots: { cwd: boolean; workspaces: boolean; comfyOutput: boolean }
  /** 是否进入 `.` 开头的目录。 */
  includeHidden: boolean

  // ── ComfyUI ──
  /** 服务地址（设置里的输入框写这里）。 */
  baseUrl: string
  /** 透传请求头：反代鉴权用。不内置任何默认值。 */
  headers: Record<string, string>
  /** 产物落盘目录；null 表示用 workspace 根。 */
  outputDir: string | null
  /** 工作流模板目录；null 表示用默认（~/.dsh-comfyui-workbench/workflows）。 */
  workflowsDir: string | null
  /** 上传的参考图目录；null 表示用默认（~/.dsh-comfyui-workbench/uploads）。 */
  uploadsDir: string | null
  /** 资产索引文件；null 表示用默认（~/.dsh-comfyui-workbench/assets.jsonl）。 */
  indexFile: string | null
  /**
   * 关掉的组件 id。可用的有（与 `runtime.ts` 的 `componentStateOf` 一一对应）：
   * `panel.gallery` / `panel.workflow` / `panel.materials` / `panel.atlas` / `panel.personal`
   * / `panel.tags` / `panel.poses` / `panel.costumes` / `panel.characters` / `panel.terminal`
   * / `tool.generate` / `tool.workflow-edit` / `tool.danbooru`。
   * 空数组表示全开；某个组件出问题时可以单独关掉，不影响其他。
   */
  disabledComponents: string[]
  /** 除 outputDir 外纳入索引的目录。 */
  assetRoots: string[]
  /** 未绑定变量是否报错（默认报错）。 */
  strictVars: boolean
  /** 工作流 Skill 必读门禁策略：with-skill（默认，仅含 Skill 的工作流先 inspect 后运行）| always | off。 */
  workflowSkillGate: 'with-skill' | 'always' | 'off'
  /** 点生成时走哪条路：conversation（发进对话）| direct（UI 直连）。 */
  runMode: 'conversation' | 'direct'
  /** 已弃用：工具响应只给路径；该字段仅为兼容旧配置而解析。 */
  returnImages: 'first' | 'all' | 'none'
  /** 自动探测 ComfyUI 安装位置。 */
  autoDetect: boolean
  /** 未运行时按需拉起。 */
  autoStart: boolean
  /** 特殊情况下的完整启动命令（覆盖自动拼装）。 */
  startCommand: string[]
  /** 冷启就绪上限。 */
  readyTimeoutMs: number
  /** 空闲回收毫秒数；0 表示不回收。 */
  idleShutdownMs: number
  /** 单次 HTTP 请求超时（同步等待上限见 `runWaitMaxMs`，两者不是一回事）。 */
  timeoutMs: number
  /**
   * 单次取产物的下载上限。
   *
   * 与 `timeoutMs` 分开：那是通用请求上限，这里是 11MB 级大图/视频的专用预算。
   * 同步等待时还会被剩余等待时间进一步收窄。
   */
  viewTimeoutMs: number
  /** 轮询 /history 的间隔。 */
  pollIntervalMs: number
  /** 索引模式：auto（有 sqlite 就建）| off（只扫描）。 */
  indexMode: 'auto' | 'off'
  /** better-sidebar 页签：auto | on | off。 */
  betterSidebarTab: 'auto' | 'on' | 'off'
  /**
   * 是否用 ComfyUI 的 `/ws` 读精确进度（默认开，`COMFYUI_PROGRESS_WS=0` 可关）。
   *
   * 开了之后 `sweepRun` / `watchRun` 会复用提交时的 `client_id` 订阅 `progress`
   * 事件，把 `{value, max}` 写进运行记录，对话卡片据此显示百分比。
   * 连不上只是没有百分比，出图不受影响。
   */
  progressStream: boolean

  /** 出图工具默认等不等：`async` 提交完就还控制权（默认），`sync` 等到产物落盘。 */
  runWait: 'async' | 'sync'
  /**
   * 后台出图完成后要不要主动唤醒对话（`Agent.followup`）：
   * - `off`（默认）：完全静默后台收图、写索引并更新卡片，绝不主动唤醒对话；
   * - `done-only`：仅真正出图成功时提醒一次，中断/失败/超时均静默；
   * - `all`：成功与真实失败时提醒（用户手动中断与转后台仍静默）。
   */
  notifyMode: NotifyMode
  /**
   * 同步等待的上限（毫秒），默认 30 分钟。
   *
   * 不能借 `timeoutMs`：那个是单次 HTTP 请求超时（默认 2 分钟），而出图普遍比它久。
   * 当初共用一个数，「同步」就变成「最多等 2 分钟然后返回 pending」，与用户开这个开关的
   * 意图相反。`parseWait` 会把它夹到 `[1s, 30min]`，所以超过 30 分钟的值没有意义。
   */
  runWaitMaxMs: number

  // ── 姿势库 ──
  /**
   * 姿势线稿的图床根地址。**必须 https**，非 https 一律回退默认。
   *
   * 收到配置里而不是硬编码：上游换域名时不必发版；但也不能让一条配置把
   * 「服务端代理」变成任意地址的出口，所以只接受 https。
   */
  posesOrigin: string
  /** 外观图鉴（female-appearance-atlas）的图床根地址，必须 https。 */
  atlasOrigin: string
  /** 个人素材库目录；null 表示用默认（~/.dsh-comfyui-workbench/personal-materials）。 */
  personalMaterialsDir: string | null
  /** 额外挂载的本地 `cwb-material-pack/v1` 自定义素材包目录列表（含 pack.json 的目录或其父目录）。 */
  customMaterialPackDirs: string[]

  // ── 运行模式（多模式驱动边界，默认 local） ──
  /** 驱动模式：local（默认本机直连/托管）| remote（对接独立后端 comfyui-workbench-server）| cloud（托管云）。 */
  mode: 'local' | 'remote' | 'cloud'
  /** remote 模式连接参数（endpoint + apiKey）。 */
  remote: { endpoint: string; apiKey: string }
  /** cloud 模式连接参数。 */
  cloud: CloudSettings
}

/** 环境变量 → 配置键（与既有插件同名，保证三个插件指向同一台服务）。 */
const ENV_KEYS: Array<[string, keyof Settings]> = [
  ['COMFYUI_URL', 'baseUrl'],
  ['COMFYUI_BASE_URL', 'baseUrl'],
  ['COMFYUI_TIMEOUT_MS', 'timeoutMs'],
  ['COMFYUI_RUN_WAIT', 'runWait'],
  ['COMFYUI_NOTIFY_MODE', 'notifyMode'],
  ['CWB_MODE', 'mode'],
]

/** 校验云端地址：仅接受 https://（本机回环调试例外），非合法地址回退空串。 */
export function normalizeCloudEndpoint(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (trimmed === '') return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:') return trimmed
    if (
      parsed.protocol === 'http:'
      && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]' || parsed.hostname === '::1')
    ) {
      return trimmed
    }
    return ''
  } catch {
    return ''
  }
}

/** 规范化云端 API 前缀：如 `api` / `/api/` -> `/api`，空或 `/` -> `''`。 */
export function normalizeApiPrefix(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, '')
  return trimmed === '' ? '' : `/${trimmed}`
}

/** 密钥掩码：只保留末 4 位，短密钥统一返回 `****`。 */
export function maskSecret(value: string): string {
  const trimmed = value.trim()
  if (trimmed === '') return ''
  return trimmed.length >= 8 ? `****${trimmed.slice(-4)}` : '****'
}

/** 供日志 / HTTP / Doctor 输出的脱敏配置视图，绝不外泄 apiKey 或请求头凭据。 */
export function redactSettingsForView(settings: Settings): Omit<Settings, 'headers' | 'remote' | 'cloud'> & {
  headers: Record<string, string>
  remote: { endpoint: string; hasApiKey: boolean; apiKeyMasked: string }
  cloud: Omit<CloudSettings, 'apiKey'> & { hasApiKey: boolean; apiKeyMasked: string }
} {
  const safeHeaders: Record<string, string> = {}
  for (const [key, val] of Object.entries(settings.headers)) {
    safeHeaders[key] = val === '' ? '' : '[redacted]'
  }
  const { apiKey: _cloudKey, ...cloudRest } = settings.cloud
  return {
    ...settings,
    headers: safeHeaders,
    remote: {
      endpoint: settings.remote.endpoint,
      hasApiKey: settings.remote.apiKey !== '',
      apiKeyMasked: maskSecret(settings.remote.apiKey),
    },
    cloud: {
      ...cloudRest,
      runninghub: { ...cloudRest.runninghub },
      hasApiKey: settings.cloud.apiKey !== '',
      apiKeyMasked: maskSecret(settings.cloud.apiKey),
    },
  }
}

/** 从环境变量读一层。 */
function fromEnv(env: NodeJS.ProcessEnv): Partial<Settings> {
  const out: Record<string, unknown> = {}
  for (const [envKey, configKey] of ENV_KEYS) {
    const value = env[envKey]
    if (typeof value === 'string' && value.trim() !== '') out[configKey] = value
  }
  return out as Partial<Settings>
}

/**
 * 归一化 loader 传进来的 config。
 *
 * 所有字段都可省略；越界值夹到区间内而不是抛错 —— 插件装错了配置不该让 DSH 起不来。
 * 优先级：cloud-profiles.json 活跃云端档案 > 环境变量 CWB_CLOUD_* / CWB_MODE > profile 配置（cordis.patch.yml） > 环境变量 COMFYUI_* > 内置默认。
 *
 * @param input - loader 传入的原始 config。
 * @param env - 环境变量（测试时可注入）。
 */
export function resolveSettings(input: unknown, env: NodeJS.ProcessEnv = process.env): Settings {
  const envSettings = fromEnv(env)
  const raw = input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {}

  const pick = (key: keyof Settings): unknown => (raw[key] !== undefined ? raw[key] : envSettings[key])
  /** `COMFYUI_PROGRESS_WS` 显式开关 WebSocket 进度；未设时默认开启（连不上静默降级）。 */
  const envProgressRaw = String(env.COMFYUI_PROGRESS_WS ?? '').trim().toLowerCase()
  const envProgress = ['0', 'false', 'no', 'off'].includes(envProgressRaw)
    ? false
    : ['1', 'true', 'yes', 'on'].includes(envProgressRaw)
      ? true
      : undefined

  const int = (value: unknown, fallback: number, min: number, max: number): number => {
    const n = typeof value === 'number' ? Math.round(value) : Number.parseInt(String(value ?? ''), 10)
    if (!Number.isFinite(n)) return fallback
    return Math.min(max, Math.max(min, n))
  }
  const str = (value: unknown, fallback: string): string =>
    (typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback)
  const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    (typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback)
  const listOf = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '') : []
  const recordOf = (value: unknown): Record<string, string> => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
    const out: Record<string, string> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (typeof item === 'string') out[key] = item
    }
    return out
  }

  const rawAuto = raw.autoRoots !== null && typeof raw.autoRoots === 'object' && !Array.isArray(raw.autoRoots)
    ? (raw.autoRoots as Record<string, unknown>)
    : {}
  const rawRemote = raw.remote !== null && typeof raw.remote === 'object' && !Array.isArray(raw.remote)
    ? (raw.remote as Record<string, unknown>)
    : {}
  const rawCloud = raw.cloud !== null && typeof raw.cloud === 'object' && !Array.isArray(raw.cloud)
    ? (raw.cloud as Record<string, unknown>)
    : {}
  const rawRunningHub = rawCloud.runninghub !== null && typeof rawCloud.runninghub === 'object' && !Array.isArray(rawCloud.runninghub)
    ? (rawCloud.runninghub as Record<string, unknown>)
    : {}
  const pickCloud = (key: string, envKey: string): unknown => {
    const envValue = env[envKey]
    if (typeof envValue === 'string' && envValue.trim() !== '') return envValue
    return rawCloud[key]
  }
  const cloudStr = (key: string, envKey: string): string => {
    const value = pickCloud(key, envKey)
    return typeof value === 'string' ? value.trim() : ''
  }
  const rawEnvMode = typeof env.CWB_MODE === 'string' ? env.CWB_MODE.trim() : ''
  const validEnvMode = rawEnvMode === 'local' || rawEnvMode === 'remote' || rawEnvMode === 'cloud'
    ? rawEnvMode
    : undefined
  const outputDir = raw.outputDir
  return {
    roots: listOf(raw.roots),
    maxDepth: int(raw.maxDepth, 3, 0, 8),
    maxItems: int(raw.maxItems, 4000, 50, 20000),
    cacheMs: int(raw.cacheMs, DEFAULT_CACHE_MS, 0, 60000),
    excludeDirs: listOf(raw.excludeDirs),
    excludeRoots: listOf(raw.excludeRoots),
    autoRoots: {
      cwd: rawAuto.cwd !== false,
      workspaces: rawAuto.workspaces !== false,
      comfyOutput: rawAuto.comfyOutput !== false,
    },
    includeHidden: raw.includeHidden === true,

    baseUrl: str(pick('baseUrl'), DEFAULT_BASE_URL).replace(/\/+$/, ''),
    headers: recordOf(raw.headers),
    outputDir: typeof outputDir === 'string' && outputDir.trim() !== '' ? outputDir.trim() : null,
    workflowsDir: typeof raw.workflowsDir === 'string' && raw.workflowsDir.trim() !== '' ? raw.workflowsDir.trim() : null,
    uploadsDir: typeof raw.uploadsDir === 'string' && raw.uploadsDir.trim() !== '' ? raw.uploadsDir.trim() : null,
    indexFile: typeof raw.indexFile === 'string' && raw.indexFile.trim() !== '' ? raw.indexFile.trim() : null,
    disabledComponents: Array.isArray(raw.disabledComponents)
      ? raw.disabledComponents.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map(item => item.trim())
      : [],
    assetRoots: listOf(raw.assetRoots),
    strictVars: raw.strictVars !== false,
    workflowSkillGate: oneOf(raw.workflowSkillGate, ['with-skill', 'always', 'off'] as const, 'with-skill'),
    runMode: oneOf(raw.runMode, ['conversation', 'direct'] as const, 'conversation'),
    returnImages: oneOf(raw.returnImages, ['first', 'all', 'none'] as const, 'first'),
    autoDetect: raw.autoDetect !== false,
    autoStart: raw.autoStart !== false,
    startCommand: listOf(raw.startCommand),
    readyTimeoutMs: int(raw.readyTimeoutMs, 180_000, 5_000, 900_000),
    // 默认**不回收**：`/queue` 只能看到 prompt 队列，看不到模型下载/安装。用户拉一个大模型
    // 超过 5 分钟、期间没有工具调用，实例就会被判成"空闲"杀掉 —— 那正是"下到一半被打断、
    // 卡在下载状态"的经典事故。想省显存自己设成 300000；开着时回收前会先问 `/queue`。
    idleShutdownMs: int(raw.idleShutdownMs, 0, 0, 3_600_000),
    timeoutMs: int(pick('timeoutMs'), 120_000, 1_000, 3_600_000),
    viewTimeoutMs: int(raw.viewTimeoutMs, 120_000, 10_000, 600_000),
    // 默认异步：出图要几分钟，让工具调用一直挂着会让用户以为连接断了。
    // 想每次都同步拿产物（顺带登记资产索引）就设成 sync。
    runWait: oneOf(pick('runWait'), ['async', 'sync'] as const, 'async'),
    // 默认关闭后台主动唤醒：后台仍自动收图、写 sidecar、登记相册索引并刷新卡片，
    // 避免长图/批量/中断场景下意外唤醒模型导致重复出图。
    notifyMode: oneOf(pick('notifyMode'), ['off', 'done-only', 'all'] as const, 'off'),
    runWaitMaxMs: int(raw.runWaitMaxMs, 1_800_000, 1_000, 1_800_000),
    pollIntervalMs: int(raw.pollIntervalMs, 1_000, 100, 10_000),
    indexMode: oneOf(raw.indexMode, ['auto', 'off'] as const, 'auto'),
    betterSidebarTab: oneOf(raw.betterSidebarTab, ['auto', 'on', 'off'] as const, 'auto'),
    progressStream: typeof raw.progressStream === 'boolean' ? raw.progressStream : (envProgress ?? true),
    posesOrigin: (() => {
      const value = str(raw.posesOrigin, DEFAULT_POSES_ORIGIN).replace(/\/+$/, '')
      // 代理只该指向一个 https 图床；配错了回退默认，而不是让配置把出口放开
      return /^https:\/\//.test(value) ? value : DEFAULT_POSES_ORIGIN
    })(),
    atlasOrigin: (() => {
      const value = str(raw.atlasOrigin, DEFAULT_ATLAS_ORIGIN).replace(/\/+$/, '')
      return /^https:\/\//.test(value) ? value : DEFAULT_ATLAS_ORIGIN
    })(),
    personalMaterialsDir: typeof raw.personalMaterialsDir === 'string' && raw.personalMaterialsDir.trim() !== ''
      ? raw.personalMaterialsDir.trim()
      : null,
    customMaterialPackDirs: listOf(raw.customMaterialPackDirs),
    mode: validEnvMode ?? oneOf(raw.mode, ['local', 'remote', 'cloud'] as const, 'local'),
    remote: {
      endpoint: str(rawRemote.endpoint, '').replace(/\/+$/, ''),
      apiKey: typeof rawRemote.apiKey === 'string' ? rawRemote.apiKey.trim() : '',
    },
    cloud: {
      provider: oneOf(
        (() => {
          const val = pickCloud('provider', 'CWB_CLOUD_PROVIDER')
          return typeof val === 'string' ? val.trim() : val
        })(),
        ['none', 'comfy-cloud', 'runninghub', 'custom-comfy'] as const,
        'none',
      ),
      endpoint: normalizeCloudEndpoint(pickCloud('endpoint', 'CWB_CLOUD_ENDPOINT')),
      apiKey: cloudStr('apiKey', 'CWB_CLOUD_API_KEY'),
      apiPrefix: normalizeApiPrefix(pickCloud('apiPrefix', 'CWB_CLOUD_API_PREFIX')),
      authHeader: cloudStr('authHeader', 'CWB_CLOUD_AUTH_HEADER'),
      authScheme: cloudStr('authScheme', 'CWB_CLOUD_AUTH_SCHEME'),
      wsTokenParam: cloudStr('wsTokenParam', 'CWB_CLOUD_WS_TOKEN_PARAM'),
      runninghub: {
        defaultAppId: typeof rawRunningHub.defaultAppId === 'string' ? rawRunningHub.defaultAppId.trim() : '',
        pollIntervalMs: int(rawRunningHub.pollIntervalMs, 2_000, 500, 30_000),
      },
    },
  }
}
