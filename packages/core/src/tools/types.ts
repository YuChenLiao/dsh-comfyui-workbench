import type { AssetIndex } from '../assets/store/index.js'
import type { ComfyClient } from '../comfy/index.js'
import type { WorkbenchDriver } from '../driver/types.js'
import type { LoggerLike } from '../foundation/logger.js'
import type { MaterialRegistry } from '../materials/types.js'

/** 文本块。 */
export interface ToolText {
  type: 'text'
  text: string
}

/**
 * 工具响应块：只有文本。
 *
 * MCP 风格的 `{ type: 'image', data, mimeType }` 块不是宿主认可的模型内容：请求装配按
 * `{ type: 'image', attachment }` 重建请求，裸 base64 块会让它读到空 attachment 而抛错，
 * 被 LLM 适配器包装成 TRANSPORT 失败；该块一旦落进会话历史，之后每次请求都失败。
 * 图片只能以文件路径交付。
 */
export type ToolBlock = ToolText

/** 宿主要求的输出声明。 */
export interface ToolOutput {
  schema: Record<string, unknown>
  render: (args: unknown, value: unknown) => ToolBlock[]
}

/** 执行上下文：标准宿主无关参数为主（sessionDir/信号/回调），DSH 侧兼顾 agent/callId 透传。 */
export interface ToolExec {
  /** 发起这次调用的 Agent（仅 DSH 宿主壳兼容透传，core 工具不应读取其内部结构）。 */
  agent?: unknown
  /** 这次调用的 id（与 `tool.call.toolview` 收到的 `callId` 同源）。 */
  callId?: string
  /** 当前会话项目根目录（纯字符串；由宿主工具壳注入）。 */
  sessionDir?: string
  /** 异步通知回调（纯文本；由宿主工具壳注入）。 */
  deliverNotice?: (text: string) => void
  /** 交付物登记回调（由宿主工具壳注入）。 */
  onDeliverables?: (files: ReadonlyArray<{ path: string; description?: string }>) => void
  /** 取消信号。 */
  signal?: AbortSignal
  /** 进度上报回调。 */
  onProgress?: (progress: { value: number; max: number; node?: string }) => void
}

/** 宿主无关的工具执行上下文别名。 */
export type ToolExecContext = ToolExec

/** 工具规格（形状对齐 memory-ledger 的 ToolSpec）。 */
export interface ToolSpec {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: ToolOutput
  execute: (args: Record<string, unknown>, exec?: ToolExec) => Promise<unknown>
}

/** 一次节点级参数覆盖（只作用于下一次运行，不写模板）。 */
export interface Override {
  nodeId: string
  input: string
  value: string | number | boolean
}

/**
 * 运行表的最小面。
 *
 * 与 `shared/run/registry.ts` 的 `RunRegistry` 结构相同，但这里不 import 它 ——
 * `shared/tools` 不允许依赖 `shared/run`（同级单向约束，见 tests/arch.mjs）。
 * TS 的结构化类型让两者可以直接互传。
 */
export interface RunsLike {
  submit: (promptId: string, workflowId: string, batchId?: string, callId?: string) => void
  update: (promptId: string, patch: object) => void
  get: (promptId: string) => RunRecordLike | undefined
  list: (filter?: { state?: string; batchId?: string; callId?: string; limit?: number }) => RunRecordLike[]
  activeCount: () => number
  flush: () => void
  /** 存一帧潜空间预览（可选：测试 mock 或裁剪部署可不提供）。 */
  setPreview?: (promptId: string, mime: string, bytes: Uint8Array) => void
}

/** 一条运行记录的读出形状（只声明工具层用到的字段）。 */
export interface RunRecordLike {
  promptId: string
  workflowId: string
  state: string
  batchId?: string
  callId?: string
  submittedAt: number
  startedAt?: number
  finishedAt?: number
  queuePosition?: number
  progress?: { value: number; max: number; node?: string }
  artifacts?: Array<{ path: string; bytes: number; width?: number; height?: number }>
  error?: { code: string; message: string; kind?: string }
  stale?: boolean
}

/** 一件能塞进工作流的素材（姿势线稿 / 衣装图 / 角色设定板 / 统一素材）。 */
export interface MaterialItem {
  /** 库 id（衣装 `SPR-0001`、姿势视角 `full_single_P012_front`、角色 `c01` 或统一 `ref`）。 */
  id: string
  /** 中文名，给模型认人用。 */
  name: string
  /** 可直接拼进提示词的关键词串（衣装与统一素材有，姿势与角色通常没有）。 */
  keywords?: string
}

/**
 * 工具执行需要的依赖。
 *
 * 按职责分为 5 段（驱动与直连、目录与会话、执行与等待策略、状态表与素材注册表、诊断），
 * 生产装配推荐经 `createToolDepsFromDriver()` 构造；保持扁平字段以兼容现有单测 mock。
 */
export interface ToolDeps {
  // ── 驱动与后端连接 ──
  /** 统一工作台驱动：装配层注入，未传时各工具回退到本地直连依赖以保持单测兼容。 */
  driver?: WorkbenchDriver | undefined
  client?: ComfyClient | undefined

  // ── 目录与会话边界 ──
  workflowsDir: string
  outputDir: string
  /** 按会话解析产物目录（多工作区）；拿不到会话信息就回退 outputDir。 */
  resolveOutputDirFor?: (agent: unknown) => string
  /** 按会话解析项目根目录（相对 outputPath 必须基于它解析，缺失则拒绝）。 */
  resolveSessionDirFor?: (agent: unknown) => string | undefined
  /** 供 `comfyui_compose` 将注册表素材落盘到 uploads 目录。 */
  uploadsDir?: () => string
  /** 输出目录授权校验（注入，避免 tools 直接依赖 assets/authz）。 */
  assertWritable: (dir: string, agent?: unknown) => void

  // ── 执行与等待策略 ──
  timeoutMs: number
  pollIntervalMs: number
  /** 出图默认同步还是异步（面板开关 > 配置 `runWait`）；每次调用时求值，省略按 `async`。 */
  runWait?: () => 'async' | 'sync'
  /** 同步等待的上限（配置 `runWaitMaxMs`，默认 30 分钟）；省略时退回 `timeoutMs`。 */
  runWaitMaxMs?: number
  /** 是否暴露 `wait` 参数（组件 `tool.sync-wait`）；关掉时三个出图工具一律异步，省略按开启。 */
  syncWait?: boolean
  /** 是否订阅 `/ws` 进度与潜空间预览（面板开关 > 配置 `progressStream`）；省略按关闭。 */
  progressStream?: () => boolean
  /** 把产物登记成本轮交付物（`deliverables/presented`）；宿主缺席时静默跳过。 */
  presentDeliverables?: (agent: unknown, files: ReadonlyArray<{ path: string; description?: string }>, callId?: string) => void

  // ── 状态表与素材注册表 ──
  /** 运行注册表：提交后把状态写进去，供面板与 comfyui_runs 读。 */
  runs: RunsLike
  /** workflowId → 下一次运行要应用的节点级覆盖。进程内有效，重启即清。 */
  overrides: Map<string, Override[]>
  /** 资产索引：产物落盘后登记，相册面板据此列出。 */
  index?: AssetIndex | undefined
  /** 统一素材注册表（惰性取：所有视觉素材包、老三库 Adapter 与个人库均注册在此）。 */
  getMaterialRegistry?: () => MaterialRegistry | undefined

  // ── 诊断 ──
  logger?: LoggerLike | undefined
}

/** 统一输出：结果按 JSON 文本渲染。 */
export function jsonOutput(): ToolOutput {
  return {
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => [
      { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
    ],
  }
}

/** 取字符串参数。 */
export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

/** 取数字参数（带上下界）。 */
export function asInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? Math.round(value) : Number.parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

/** 取对象参数。 */
export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** 同步等待的下限/上限（毫秒）。下限 1 秒：更短的等待没有意义，轮询一次就过去了。 */
export const WAIT_MIN_MS = 1_000
export const WAIT_MAX_MS = 1_800_000

/**
 * 解析 `wait` 参数：**布尔表示等不等，数字表示等多久**。
 *
 * 三处（`run` / `rerun` / `run_batch`）共用这一份，因为语义必须一致 —— 三份各写一遍时
 * 已经出现过跑偏：`run_batch` 解析出了数字却没拿它决定同步与否，等于参数是摆设。
 *
 * 规则：
 * - 数字 `<= 0` → 当作 **不等**。`wait: 0` 最可能表达"别等"，把它变成"同步等 1 秒"是反直觉的。
 * - 数字夹到 `[WAIT_MIN_MS, WAIT_MAX_MS]`。
 * - 只给 `true` 时用 `defaultMs`，**同样夹上限** —— 否则 `runWaitMaxMs` 被调到 30 分钟以上时
 *   （或调用方省略它、退回 `timeoutMs` 这一兼容兜底时），`wait: true` 的同步等待会跟着翻倍。
 * - 字符串数字也认（模型偶尔给 `"120000"`）。
 * - `undefined` 时用 `fallback`：配置项 `runWait` 决定全局默认等不等，
 *   调用方给了明确的 `wait` 就覆盖它。
 *
 * @param value - 原始参数值。
 * @param defaultMs - 只给 `true` 时用的默认等待上限（取自配置）。
 * @param fallback - 没给 `wait` 时的默认同步/异步（取自配置 `runWait`）。
 */
export function parseWait(
  value: unknown,
  defaultMs: number,
  fallback: 'async' | 'sync' = 'async',
): { shouldWait: boolean; waitMs: number } {
  const clampDefault = (): number => Math.min(WAIT_MAX_MS, Math.max(WAIT_MIN_MS, defaultMs))
  const numeric = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : undefined

  if (numeric !== undefined) {
    if (numeric <= 0) return { shouldWait: false, waitMs: clampDefault() }
    return { shouldWait: true, waitMs: Math.min(WAIT_MAX_MS, Math.max(WAIT_MIN_MS, numeric)) }
  }
  // 模型偶尔把布尔写成字符串。不认的话 `"false"` 会掉进下面的 fallback 分支，
  // 配置成 sync 时就从"不等"变成"阻塞到超时" —— 与模型明确的意图相反。
  const lowered = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (lowered === 'true' || lowered === 'false') {
    return parseWait(lowered === 'true', defaultMs, fallback)
  }
  if (value === true) return { shouldWait: true, waitMs: clampDefault() }
  if (value === false) return { shouldWait: false, waitMs: clampDefault() }
  // 没给：看配置默认值。sync 时等默认上限，async 时立刻返回。
  return { shouldWait: fallback === 'sync', waitMs: clampDefault() }
}

/**
 * 三个出图工具统一取「这次要不要等、等多久」。
 *
 * 这段本来在 `run` / `rerun` / `run_batch` 里各抄一遍。三份手抄最容易出的错是
 * **某一份忘了接 `runWait`**：那份会静默按 async 走，配置成 sync 也不生效，而且不报错。
 * 收成一个函数之后，接线只有一处可漏。
 *
 * @param deps - 取上限与默认模式。
 * @param value - 调用方传的 `wait` 原值。
 */
export function resolveWait(
  deps: Pick<ToolDeps, 'runWaitMaxMs' | 'runWait' | 'timeoutMs' | 'syncWait'>,
  value: unknown,
): { shouldWait: boolean; waitMs: number } {
  const ceiling = deps.runWaitMaxMs ?? deps.timeoutMs
  // 组件 `tool.sync-wait` 关掉 = 一律异步。不能只靠 schema 里没有 wait 参数：
  // 配置里若还是 sync，这里会照着等，行为与「关掉同步等待」自相矛盾。
  if (deps.syncWait === false) return { shouldWait: false, waitMs: ceiling }
  return parseWait(value, ceiling, deps.runWait?.() ?? 'async')
}

/**
 * 三个出图工具共用的 `wait` 参数声明。
 *
 * 组件 `tool.sync-wait` 关掉时返回空对象 —— 参数从 schema 里消失，模型看不到也就不会传。
 * 与 `resolveWait` 配套：那边负责"传了怎么解析"，这边负责"要不要让它出现在台面上"。
 *
 * @param deps - 看 `syncWait`。
 * @param description - 每个工具自己的措辞。
 */
export function waitSchema(
  deps: Pick<ToolDeps, 'syncWait'>,
  description: string,
): Record<string, unknown> {
  if (deps.syncWait === false) return {}
  return { wait: { type: ['boolean', 'integer'], description } }
}
