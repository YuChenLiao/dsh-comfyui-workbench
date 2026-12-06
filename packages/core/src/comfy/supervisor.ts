import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

import { homeDir } from '../foundation/paths.js'
import type { LoggerLike } from '../foundation/logger.js'
import { isQueueBusy } from './queue.js'

/** `recheckExternal()` 的明确结果，避免把"本来就不是外部实例"和"外部实例已退出"混成一个布尔值。 */
export type RecheckExternalResult = 'alive' | 'gone' | 'not-external'

/** 服务当前状态。 */
export type ServiceState = 'unknown' | 'external' | 'starting' | 'ready' | 'failed'

/** 托管配置。 */
export interface SupervisorOptions {
  /** 期望的服务地址，形如 `http://127.0.0.1:8188`。 */
  baseUrl: string
  /** 是否自动探测安装位置。 */
  autoDetect: boolean
  /** 未运行且已安装时是否拉起。 */
  autoStart: boolean
  /** 特殊情况下的完整启动命令（覆盖自动拼装）。 */
  startCommand?: string[]
  /** 就绪等待上限（ComfyUI 冷启比模型服务慢）。 */
  readyTimeoutMs: number
  /** 空闲多久后停止自己拉起的进程；0 表示不回收。 */
  idleShutdownMs: number
  /**
   * 子进程的输出回调（终端面板用）。
   *
   * 这里只接**插件自己拉起的**进程。外部实例的 stdout 在别的终端里，接不到 ——
   * 那种情况由终端面板改读 ComfyUI 写的 `user/comfyui.log`（见 shared/gallery 同级的
   * log-tail.ts）。两条路只走一条，因为这个回调一旦有数据就说明进程是我们起的。
   */
  onOutput?: ((stream: 'out' | 'err', text: string) => void) | undefined
  /** 安装探测器（测试可替换，默认走 detectInstallation）。 */
  detect?: (() => string | undefined) | undefined
  logger?: LoggerLike | undefined
}

/** 托管状态快照。 */
export interface ServiceStatus {
  state: ServiceState
  baseUrl: string
  /** 进程是否由本插件拉起（只有这种情况才会被停掉）。 */
  managed: boolean
  pid?: number
  installDir?: string
  /** 最近一次探测/拉起的说明。 */
  detail?: string
}

/** 校验 `/system_stats` 响应特征，避免把监听同端口的其他 HTTP 200 服务误认成 ComfyUI。 */
export function isComfySystemStats(body: unknown): boolean {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return false
  const bag = body as { system?: unknown; devices?: unknown }
  const hasSystem = bag.system !== null && typeof bag.system === 'object' && !Array.isArray(bag.system)
  const hasDevices = Array.isArray(bag.devices)
  return hasSystem || hasDevices
}

/** 一次轻量探测的结果（支持外部取消信号，避免 stop() 后还要干等超时）。 */
async function probe(baseUrl: string, timeoutMs = 3_000, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted === true) return false
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = (): void => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const res = await fetch(`${baseUrl}/system_stats`, { signal: controller.signal })
    if (!res.ok) return false
    const body: unknown = await res.json()
    return isComfySystemStats(body)
  } catch {
    return false
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** 改写或安全追加 `--port <port>`，兼容内置启动参数与自定义 `startCommand`。 */
export function rewritePortArgs(argv: readonly string[], port: number): string[] {
  const out = [...argv]
  const portStr = String(port)
  let replaced = false
  for (let i = 0; i < out.length; i += 1) {
    const token = out[i] as string
    if (token === '--port') {
      if (i + 1 < out.length) {
        out[i + 1] = portStr
        i += 1
      } else {
        out.push(portStr)
      }
      replaced = true
      continue
    }
    if (token.startsWith('--port=')) {
      out[i] = `--port=${portStr}`
      replaced = true
    }
  }
  if (!replaced) out.push('--port', portStr)
  return out
}

function parseLoopbackUrl(baseUrl: string): { hostname: string; bindHost: string; port: number } | undefined {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    return undefined
  }
  const rawHost = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (rawHost !== '127.0.0.1' && rawHost !== 'localhost' && rawHost !== '::1') return undefined
  const port = url.port !== '' ? Number.parseInt(url.port, 10) : 8188
  if (!Number.isFinite(port) || port <= 0 || port > 65535) return undefined
  return {
    hostname: rawHost,
    bindHost: rawHost === '::1' ? '::1' : '127.0.0.1',
    port,
  }
}

function canBindAddress(port: number, host: string): Promise<boolean> {
  return new Promise(resolve => {
    const srv = net.createServer()
    srv.unref()
    srv.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') resolve(false)
      else resolve(true)
    })
    srv.once('listening', () => {
      srv.close(() => resolve(true))
    })
    srv.listen(port, host)
  })
}

async function isPortFree(port: number, hostname: string): Promise<boolean> {
  if (hostname === '::1') return await canBindAddress(port, '::1')
  if (hostname === '127.0.0.1') return await canBindAddress(port, '127.0.0.1')
  const v4 = await canBindAddress(port, '127.0.0.1')
  if (!v4) return false
  return await canBindAddress(port, '::1')
}

async function pickAvailablePort(
  preferredPort: number,
  hostname: string,
  bindHost: string,
): Promise<{ port: number; switched: boolean } | undefined> {
  if (await isPortFree(preferredPort, hostname)) {
    return { port: preferredPort, switched: false }
  }
  const upper = Math.min(65535, preferredPort + 20)
  for (let p = preferredPort + 1; p <= upper; p += 1) {
    if (await isPortFree(p, hostname)) {
      return { port: p, switched: true }
    }
  }
  const ephemeral = await new Promise<number | undefined>(resolve => {
    const srv = net.createServer()
    srv.unref()
    srv.once('error', () => resolve(undefined))
    srv.listen(0, bindHost, () => {
      const addr = srv.address()
      const p = addr !== null && typeof addr === 'object' ? addr.port : 0
      srv.close(() => resolve(p > 0 ? p : undefined))
    })
  })
  return ephemeral === undefined ? undefined : { port: ephemeral, switched: true }
}

function withPortUrl(baseUrl: string, port: number): string {
  const u = new URL(baseUrl)
  u.port = String(port)
  return u.toString().replace(/\/+$/, '')
}

/** 可被 AbortSignal 立刻唤醒的延时，避免取消启动后 sleep 残留 1 秒。 */
function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise(resolve => {
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * 队列里还有没有活（正在跑或排队中）。
 *
 * 空闲回收必须问这一句。`lastUsedAt` 只在 `ensureReady()` 时刷新，而**异步提交之后
 * 模型根本不会再调用任何工具** —— 于是一个正在跑图的实例会被判成"空闲"，到点就被
 * 插件自己 kill 掉。那和用户手动杀进程是同一个后果，只是更隐蔽：任务丢了，
 * 而界面上只说"已停止本插件拉起的进程"。
 *
 * 读不到的**当作没活**：连不上时回收才是正确动作，卡着不放手反而更糟。
 *
 * 导出是为了能被测：它决定"会不会误杀正在跑图的进程"，不该只靠读代码确认。
 */
export async function queueBusy(baseUrl: string, timeoutMs = 2_000): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/queue`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return false
    // 键名与元素形状交给 `queue.ts`：与 `client.queue()` 共用同一份解析，
    // 上游改字段名时两边一起跟上，不会一边认得出、一边当成"没活"
    return isQueueBusy(await res.json())
  } catch {
    return false
  }
}

/**
 * 空闲回收的判定（不含"怎么探测队列"那一步）。
 *
 * 三条语义分开测：`idleShutdownMs <= 0` 是关掉回收、没到点不回收、**忙就不回收**。
 * 抽出来是因为主路径依赖 spawn 真进程，端到端测成本太高，而错一条就会误杀实例。
 *
 * @param input - 已空闲多久、配置的阈值、队列是否忙。
 */
export function shouldReclaim(input: { idledMs: number; idleShutdownMs: number; busy: boolean }): boolean {
  if (input.idleShutdownMs <= 0) return false
  if (input.idledMs < input.idleShutdownMs) return false
  return !input.busy
}

/** 从 baseUrl 里取端口。 */
function portOf(baseUrl: string): string {
  try {
    const url = new URL(baseUrl)
    return url.port !== '' ? url.port : '8188'
  } catch {
    return '8188'
  }
}

/** 判定一个目录像不像 ComfyUI 安装：有 main.py 且有 models 目录。 */
function looksLikeComfy(dir: string): boolean {
  try {
    if (!fs.statSync(path.join(dir, 'main.py')).isFile()) return false
    return fs.statSync(path.join(dir, 'models')).isDirectory()
  } catch {
    return false
  }
}

/**
 * 探测 ComfyUI 安装位置。
 *
 * 顺序：环境变量 → 上次成功路径 → 常见位置。判据是"有 main.py 且有 models 目录"，
 * 不是"目录叫 ComfyUI" —— 用户可能改过名，也可能装了多个。
 */
export function detectInstallation(extraRoots: readonly string[] = []): string | undefined {
  const candidates: string[] = []

  for (const key of ['COMFYUI_HOME', 'COMFYUI_PATH', 'COMFYUI_DIR']) {
    const value = process.env[key]
    if (typeof value === 'string' && value.trim() !== '') candidates.push(value.trim())
  }
  for (const root of extraRoots) candidates.push(root)

  const home = homeDir()
  if (home !== '') {
    candidates.push(path.join(home, 'ComfyUI'))
    candidates.push(path.join(home, 'comfyui'))
    candidates.push(path.join(home, '.dsh-comfyui-workbench', 'ComfyUI'))
  }
  const localAppData = process.env.LOCALAPPDATA
  if (typeof localAppData === 'string' && localAppData !== '') {
    candidates.push(path.join(localAppData, 'ComfyUI'))
    candidates.push(path.join(localAppData, 'Programs', 'ComfyUI'))
  }
  for (const drive of ['C:', 'D:', 'E:', 'F:']) {
    candidates.push(path.join(`${drive}${path.sep}`, 'ComfyUI'))
    candidates.push(path.join(`${drive}${path.sep}`, 'comfyui'))
    // 整合包：ComfyUI_windows_portable/ComfyUI
    candidates.push(path.join(`${drive}${path.sep}`, 'ComfyUI_windows_portable', 'ComfyUI'))
    // Desktop 版：Comfy-Desktop/ComfyUI-Installs/<实例名>/ComfyUI
    candidates.push(...desktopCandidates(`${drive}${path.sep}`))
  }

  const seen = new Set<string>()
  for (const candidate of candidates) {
    const key = candidate.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (looksLikeComfy(candidate)) return candidate
  }
  return undefined
}

/**
 * Desktop 版的安装结构：`<drive>/Comfy-Desktop/ComfyUI-Installs/<实例>/ComfyUI`。
 *
 * 实例名由用户的安装决定（可能叫 comfyui、default……），所以列一层再逐个看。
 */
function desktopCandidates(root: string): string[] {
  const installs = path.join(root, 'Comfy-Desktop', 'ComfyUI-Installs')
  let names: string[]
  try {
    names = fs.readdirSync(installs)
  } catch {
    return []
  }
  return names.map(name => path.join(installs, name, 'ComfyUI'))
}

/** 选出可用的解释器：优先目录内的 venv / python_embeded，其次 Desktop 的 standalone-env。 */
function interpreterOf(dir: string): string {
  const parent = path.dirname(dir)
  const candidates = [
    path.join(dir, 'venv', 'Scripts', 'python.exe'),
    path.join(dir, 'venv', 'bin', 'python'),
    path.join(dir, 'python_embeded', 'python.exe'),
    path.join(dir, '.venv', 'Scripts', 'python.exe'),
    // Desktop 版：解释器在 ComfyUI 的上一级（ComfyUI-Installs/<实例>/standalone-env）
    path.join(parent, 'standalone-env', 'python.exe'),
    path.join(parent, 'standalone-env', 'bin', 'python'),
  ]
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate
    } catch {
      // 换下一个
    }
  }
  return process.platform === 'win32' ? 'python' : 'python3'
}

/**
 * ComfyUI 服务托管。
 *
 * 三条硬约束（`dsh-plugin-strata` 已踩过并验证）：
 *   - 只停**自己拉起的**进程，不碰外部实例；
 *   - 懒启动：第一次真正要用时才拉；
 *   - 拉起期间到达的请求排队等待，不立刻失败。
 */
export class ComfySupervisor {
  private readonly options: SupervisorOptions
  private activeBaseUrl: string
  private state: ServiceState = 'unknown'
  private child: ChildProcess | null = null
  private installDir: string | undefined
  private detail = ''
  private lastUsedAt = 0
  private starting: Promise<boolean> | null = null
  /** 当前 `start()` 轮询的取消信号：`stop()` 触发它立刻唤醒 sleep/中断 probe。 */
  private startAbort: AbortController | null = null
  /** 外部实例复查的单飞锁：多个面板同时轮询时只发一次探测。 */
  private rechecking: Promise<RecheckExternalResult> | null = null
  private idleTimer: NodeJS.Timeout | null = null

  constructor(options: SupervisorOptions) {
    this.options = options
    this.activeBaseUrl = options.baseUrl.replace(/\/+$/, '')
  }

  private get preferredBaseUrl(): string {
    return this.options.baseUrl.replace(/\/+$/, '')
  }

  /** 当前状态快照。 */
  /**
   * 探测到的安装目录（日志文件在它下面的 `user/` 里）。
   *
   * **不能只靠 `start()` 里那次赋值**：外部实例（Desktop 自己起的）根本不会走到
   * `start()`，那时 `installDir` 永远是 undefined，日志就永远读不到 —— 而"想知道
   * 启动进度"恰恰多半发生在外部实例上。所以这里补一次惰性探测。
   */
  installDirOf(): string | undefined {
    if (this.installDir === undefined && !this.detectTried) {
      this.detectTried = true
      if (this.options.autoDetect) {
        try {
          this.installDir = (this.options.detect ?? detectInstallation)()
        } catch {
          // 探测失败就当没装，别把异常抛给调用方（它只是来读日志的）
        }
      }
    }
    return this.installDir
  }

  /** 是否已经尝试过安装探测（负缓存：没装也不能每 2 秒重扫一次盘）。 */
  private detectTried = false

  status(): ServiceStatus {
    return {
      state: this.state,
      baseUrl: this.activeBaseUrl,
      managed: this.child !== null,
      ...(this.child?.pid === undefined ? {} : { pid: this.child.pid }),
      ...(this.installDir === undefined ? {} : { installDir: this.installDir }),
      ...(this.detail === '' ? {} : { detail: this.detail }),
    }
  }

  /**
   * 确保服务可用：外部在跑就直接用；没跑就拉起；拉不起来返回 false。
   *
   * @returns 是否可用。
   */
  async ensureReady(): Promise<boolean> {
    this.lastUsedAt = Date.now()
    if (this.child === null && this.state !== 'starting') {
      this.activeBaseUrl = this.preferredBaseUrl
    }

    if (await probe(this.activeBaseUrl)) {
      if (this.state !== 'starting' && this.state !== 'ready') {
        const next = this.child === null ? 'external' : 'ready'
        if (next !== this.state) {
          this.state = next
          // 外部实例也要写 detail：否则从 failed（"连不上…"）切过来时，
          // 面板会带着一句过期的错误原因显示"外部实例"。
          this.detail = next === 'external' ? '复用已在运行的外部实例。' : ''
        }
      }
      return true
    }

    // 已经在拉起中：等同一个 promise，避免并发拉起两个进程。
    if (this.starting !== null) return await this.starting

    if (!this.options.autoDetect && this.options.startCommand === undefined) {
      this.state = 'failed'
      this.detail = `连不上 ${this.activeBaseUrl}，且未开启自动探测。`
      return false
    }

    const abort = new AbortController()
    this.startAbort = abort
    const run = this.start(abort.signal)
    this.starting = run
    try {
      return await run
    } finally {
      if (this.starting === run) this.starting = null
      if (this.startAbort === abort) this.startAbort = null
    }
  }

  /**
   * 复查"外部实例"是否还在。
   *
   * `external` 是 `ensureReady()` 探测到"别人已经在跑"时的状态，但没有任何事件能
   * 告诉插件那个实例被关掉了 —— 不复查的话，面板会永久停在"外部实例"，启动按钮
   * 也永远不出现，只能重启 Harness 才能恢复。
   *
   * 超时取 **2 秒**（比 `ensureReady` 的 3 秒短）：它挂在一次 GET 上，不能把面板
   * 拖住；本机回环的 `/system_stats` 远低于这个量级，只有防火墙 DROP 或进程卡死
   * 才会走到超时。
   *
   * @param timeoutMs - 探测超时。
   * @returns `'alive'`（仍在运行）| `'gone'`（已退出并切回 `unknown`）| `'not-external'`（当前不是外部实例）。
   */
  async recheckExternal(timeoutMs = 2_000): Promise<RecheckExternalResult> {
    // 多个终端面板可能同时轮询：合并成一次探测，避免打一串请求。
    if (this.rechecking !== null) return await this.rechecking
    this.rechecking = this.runRecheck(timeoutMs)
    try {
      return await this.rechecking
    } finally {
      this.rechecking = null
    }
  }

  private async runRecheck(timeoutMs: number): Promise<RecheckExternalResult> {
    // 不是外部实例（自己拉起的 / 已经失败 / 未知）就没有可复查的东西。
    if (this.state !== 'external' || this.child !== null) return 'not-external'
    const alive = await probe(this.activeBaseUrl, timeoutMs)
    if (alive) return 'alive'
    // 探测期间可能已经被 ensureReady 重新拉起或换成了别的状态，别覆盖新状态。
    if (this.state === 'external' && this.child === null) {
      this.state = 'unknown'
      this.detail = '外部实例已不在运行。'
      return 'gone'
    }
    return 'not-external'
  }

  /** 拉起进程并等待就绪。 */
  private async start(signal: AbortSignal): Promise<boolean> {
    if (!this.options.autoStart && this.options.startCommand === undefined) {
      this.state = 'failed'
      this.activeBaseUrl = this.preferredBaseUrl
      this.detail = `连不上 ${this.preferredBaseUrl}，且 autoStart 已关闭。`
      return false
    }

    this.state = 'starting'
    this.activeBaseUrl = this.preferredBaseUrl
    const install = this.options.startCommand === undefined ? detectInstallation() : undefined
    if (this.options.startCommand === undefined && install === undefined) {
      this.state = 'failed'
      this.detail = '没有探测到 ComfyUI 安装（需要含 main.py 与 models 目录）。'
      return false
    }
    if (install !== undefined) this.installDir = install

    let targetUrl = this.preferredBaseUrl
    let targetPort = Number.parseInt(portOf(targetUrl), 10)
    let switchedFrom: number | undefined

    const loopback = parseLoopbackUrl(this.preferredBaseUrl)
    if (loopback !== undefined) {
      const picked = await pickAvailablePort(loopback.port, loopback.hostname, loopback.bindHost)
      if (signal.aborted) {
        this.activeBaseUrl = this.preferredBaseUrl
        return false
      }
      if (picked === undefined) {
        this.state = 'failed'
        this.activeBaseUrl = this.preferredBaseUrl
        this.detail = `目标端口 ${loopback.port} 被其他程序占用，且未能找到可用空闲端口。`
        return false
      }
      if (picked.switched) {
        switchedFrom = loopback.port
        targetPort = picked.port
        targetUrl = withPortUrl(this.preferredBaseUrl, targetPort)
      }
    }

    this.activeBaseUrl = targetUrl

    const argv = this.options.startCommand !== undefined
      ? (switchedFrom === undefined ? [...this.options.startCommand] : rewritePortArgs(this.options.startCommand, targetPort))
      : [interpreterOf(install as string), 'main.py', '--port', String(targetPort)]
    const cwd = install ?? undefined

    let spawned: ChildProcess
    try {
      const child = spawn(argv[0] as string, argv.slice(1), {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false,
        windowsHide: true,
        env: {
          ...process.env,
          // 不指定的话 Windows 上 Python 按控制台代码页输出（GBK），
          // 面板里就是满屏乱码。统一成 UTF-8，解码侧才稳定。
          PYTHONIOENCODING: 'utf-8',
          PYTHONUNBUFFERED: '1',
        },
      })
      this.pipeOutput(child)
      child.on('exit', () => {
        if (this.child === child) {
          this.child = null
          this.activeBaseUrl = this.preferredBaseUrl
          this.clearIdleTimer()
          if (this.state === 'ready') this.state = 'unknown'
          // 进程没了还留着「已拉起：python main.py …」就是在骗人：面板会把这句话
          // 当成"服务还在"的证据。
          if (this.state === 'unknown') this.detail = '本插件拉起的进程已退出。'
        }
      })
      spawned = child
      this.child = child
      this.detail = switchedFrom === undefined
        ? `已拉起：${argv.join(' ')}`
        : `原端口 ${switchedFrom} 被其他进程占用，已自动换端口至 ${targetUrl} 拉起并纳管：${argv.join(' ')}`
      this.options.logger?.info?.(`[comfy] 拉起服务：${argv.join(' ')}（url=${targetUrl}，cwd=${cwd ?? '默认'}）`)
    } catch (error) {
      this.state = 'failed'
      this.activeBaseUrl = this.preferredBaseUrl
      this.detail = `拉起失败：${error instanceof Error ? error.message : String(error)}`
      return false
    }

    const abortIfGone = (): boolean => {
      // 本轮已被 stop() 主动取消：直接退出，绝不触碰（可能已被新一轮 start() 占用的）状态。
      if (signal.aborted) return true
      if (this.child === spawned) return false
      // 只有仍在 starting 且无新子进程时才算本轮异常退出；
      // 若已被用户 stop() 切回 unknown，决不能覆盖成 failed 或把已停进程标成 ready。
      if (this.state === 'starting' && this.child === null) {
        this.state = 'failed'
        this.activeBaseUrl = this.preferredBaseUrl
        this.detail = '进程已退出（可能缺少依赖或端口被占用）。'
      }
      return true
    }

    const deadline = Date.now() + this.options.readyTimeoutMs
    while (Date.now() < deadline) {
      if (abortIfGone()) return false
      const ready = await probe(targetUrl, 2_000, signal)
      if (abortIfGone()) return false
      if (ready) {
        this.state = 'ready'
        this.armIdleTimer()
        return true
      }
      await sleepAbortable(1_000, signal)
    }

    if (abortIfGone()) return false
    this.state = 'failed'
    this.activeBaseUrl = this.preferredBaseUrl
    this.detail = `等待 ${Math.round(this.options.readyTimeoutMs / 1000)} 秒仍未就绪（${targetUrl}）。`
    return false
  }

  /**
   * 把子进程的 stdout/stderr 接到 options.onOutput。
   *
   * 用 TextDecoder 而不是 `setEncoding('utf8')`：进程退出时可能把多字节字符截断在
   * 半个字符上，`decode(..., { stream: true })` 能跨块拼接，最后再 flush 一次。
   */
  private pipeOutput(child: ChildProcess): void {
    const sink = this.options.onOutput
    const attach = (stream: 'out' | 'err', readable: NodeJS.ReadableStream | null): void => {
      if (readable === null) return
      const decoder = new TextDecoder('utf-8', { fatal: false })
      readable.on('data', (chunk: Buffer | string) => {
        const text = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true })
        if (text !== '') sink?.(stream, text)
      })
      readable.on('end', () => {
        const rest = decoder.decode()
        if (rest !== '') sink?.(stream, rest)
      })
      // 流错误不该影响服务本身
      readable.on('error', () => { /* 忽略 */ })
    }
    attach('out', child.stdout)
    attach('err', child.stderr)
  }

  /** 启动空闲回收定时器（只针对自己拉起的进程）。 */
  private armIdleTimer(): void {
    if (this.options.idleShutdownMs <= 0 || this.idleTimer !== null) return
    this.idleTimer = setInterval(() => {
      void this.reclaimIdle()
    }, Math.min(60_000, Math.max(5_000, Math.floor(this.options.idleShutdownMs / 4))))
    // 不阻止进程退出
    this.idleTimer.unref?.()
  }

  /**
  * 到点看一眼，真空闲才回收。
   *
   * 判"空闲"不能只看 `lastUsedAt`：异步提交之后模型不再发任何调用，正在跑图的实例
   * 会被当成空闲。所以先问队列，有活就把计时往后推。
   *
   * **`await` 之后必须复查**：探测要花最多 2 秒，这期间别的工具可能已经调了
   * `ensureReady` 刷新 `lastUsedAt`，旧进程也可能退出、`ensureReady` 又拉起了一个新的。
   * 不复查就会杀掉"刚被用过"或"刚拉起来"的实例 —— 与用户抱怨的症状一模一样。
   */
  private async reclaimIdle(): Promise<void> {
    const child = this.child
    if (child === null) {
      this.clearIdleTimer()
      return
    }
    const idled = Date.now() - this.lastUsedAt
    if (!shouldReclaim({ idledMs: idled, idleShutdownMs: this.options.idleShutdownMs, busy: false })) return
    const busy = await queueBusy(this.activeBaseUrl)
    if (busy) {
      // 有任务在跑/在排队：这不是空闲，杀掉会丢任务。顺延一整轮。
      this.lastUsedAt = Date.now()
      return
    }
    // 探测期间发生了两种情况之一，这次就别动了：
    // 1. 别的工具调了 ensureReady，刷新了 lastUsedAt（实例刚被用过）
    // 2. 旧进程退出、ensureReady 又拉起了一个新的（child 换了对象）
    if (this.child !== child) return
    if (!shouldReclaim({
      idledMs: Date.now() - this.lastUsedAt,
      idleShutdownMs: this.options.idleShutdownMs,
      busy: false,
    })) return
    this.stop()
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearInterval(this.idleTimer)
      this.idleTimer = null
    }
  }

  /** 停掉自己拉起的进程。外部实例永不触碰。 */
  stop(): boolean {
    this.clearIdleTimer()
    // 立刻取消在飞的启动轮询并释放 starting 槽：
    // 用户点「取消启动」后紧接着再点「启动」，不能被旧启动的 sleep/probe 静默吞掉。
    const activeAbort = this.startAbort
    this.startAbort = null
    this.starting = null
    activeAbort?.abort()
    this.activeBaseUrl = this.preferredBaseUrl
    const child = this.child
    if (child === null) {
      this.detail = '没有本插件拉起的进程，未停止任何东西。'
      return false
    }
    try {
      child.kill()
    } catch {
      // 已经退出
    }
    this.child = null
    this.state = 'unknown'
    this.detail = '已停止本插件拉起的进程。'
    return true
  }

  /** 释放定时器（插件卸载时调用）。 */
  dispose(): void {
    this.clearIdleTimer()
  }
}
