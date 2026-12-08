import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { mimeOfPath } from '../media/constants.js'

import { ensureDir } from '../foundation/paths.js'
import type { LoggerLike } from '../foundation/logger.js'
import { readPngTextChunks } from '../media/png-text.js'
import { codeOf, isFatalRunError, isRetryable, TRANSIENT_LIMIT } from './policy.js'
import type { ComfyClient, HistoryEntry } from '../comfy/index.js'
import { watchProgress } from '../comfy/progress.js'
import {
  asRunError,
  availableModels,
  executionFailed,
  materializeImages,
  nodeMissing,
  noOutput,
  outputTimeout,
  outputUnreadable,
  RunError,
} from '../comfy/index.js'
import type { ApiWorkflow, IOSlot } from '../workflow/types.js'
import { applyVariables, VariableError } from '../workflow/variables.js'

/** 一次运行的产物。 */
export interface Artifact {
  path: string
  digest: string
  mime: string
  bytes: number
  width?: number
  height?: number
}

/** 运行完成的结果。 */
export interface RunOutcome {
  ok: true
  promptId: string
  /** 提交时记下的工作流 id（续查时从登记表取回，取不到就是 unknown）。 */
  workflowId: string
  artifacts: Artifact[]
  durationMs: number
  effective: Record<string, unknown>
  notes: string[]
  metadataPath?: string
}

/**
 * 还没跑完。
 *
 * 这不是错误：ComfyUI 出图动辄几分钟，工具调用不能一直占着对话
 * （用户会以为连接断了）。拿到 promptId 后可用同一次调用的 `promptId` 续查。
 */
export interface PendingRun {
  ok: true
  pending: true
  promptId: string
  waitedMs: number
  hint: string
  /**
   * 这次返回是**调用被取消**导致的，而不是等满超时。
   *
   * 两者对上层语义完全不同：取消时任务仍在 ComfyUI 侧执行，必须转后台继续收集；
   * 而"等满超时"是调用方自己选的预算，按原样返回就行。
   */
  aborted?: boolean
  /**
   * 细分的 pending 原因：`timeout`（还在出图）、`aborted`（调用被取消）、
   * `output_timeout`（图已经生成，但等待预算内没下载完）。
   */
  reason?: 'timeout' | 'aborted' | 'output_timeout'
  /**
   * 提交阶段就已经知道的备注（含 200 响应里 `node_errors` 翻出来的警告）。
   *
   * "参数被判非法 → 那条链不产出"的典型后果就是一直等到超时，所以 pending
   * 出口也必须带上它，否则最需要这句话的时刻恰好没有。
   */
  notes?: string[]
}

/** 运行参数。 */
export interface RunOptions {
  client: ComfyClient
  workflow: ApiWorkflow
  slots: readonly IOSlot[]
  vars: Record<string, unknown>
  outputDir: string
  timeoutMs: number
  pollIntervalMs: number
  workflowId: string
  workflowHash: string
  writeMetadata?: boolean
  /**
   * 产物标签。
   *
   * 必须随上下文走：同步分支拿到产物就能登记，异步分支要等后台收完 —— 那时提交方
   * 早就返回了，标签只能从 `PendingContext` 里取回。不透传的话，默认模式
   * （`runWait: async`）下 `tags` 参数等于没写。
   */
  tags?: string[]
  onStage?: (stage: 'preflight' | 'queued' | 'waiting' | 'fetching') => void
}

/** 提交后仍需记住的上下文（续查时用来写 sidecar）。 */
export interface PendingContext {
  workflowId: string
  workflowHash: string
  outputDir: string
  effective: Record<string, unknown>
  writeMetadata: boolean
  submittedAt: number
  /**
   * 提交时给的产物标签。
   *
   * 异步路径的登记发生在几十分钟后（后台 watcher），那时调用方已经不在了，
   * 标签只能从这里取回 —— 所以它必须和 `effective` 一样进登记表并写进 sidecar。
   */
  tags?: string[]
  /** 提交时的工作流：续查要靠它区分 SaveImage 与 PreviewImage。 */
  workflow?: ApiWorkflow | undefined
}

/** 进程内登记表：promptId → 上下文。插件重启即丢，丢了不影响 ComfyUI 侧的结果。 */
const pending = new Map<string, PendingContext>()

/**
 * 正在收取的产物：promptId → 那一次的 promise。
 *
 * **这只在同一个 bundle 内有效**：本仓库每条组件 entry 是独立的 esbuild bundle，
 * 本模块会被各内联一份 —— 面板（`lib/index.js`）与工具（`lib/entries/generate.js`）
 * 各持一张表，互不可见。所以它只是**同 bundle 内的并发快速路径**，
 * 真正跨 bundle 的幂等判据是磁盘上的 sidecar（见 `collectedBefore`）。
 *
 * 它仍然值得留着：同一条 entry 内 `sweepRun` 的并发 tick、或 `waitForRun` 与
 * watcher 撞在同一时刻时，能让第二个调用方等第一个的结果，而不是再跑一遍 `view`。
 */
const collecting = new Map<string, Promise<RunOutcome>>()

/** 登记一次提交。 */
export function rememberRun(promptId: string, context: PendingContext): void {
  pending.set(promptId, context)
  if (pending.size > 50) {
    const oldest = [...pending.entries()].sort((a, b) => a[1].submittedAt - b[1].submittedAt)[0]
    if (oldest !== undefined) pending.delete(oldest[0])
  }
}

/** 取回登记；可能来自别处提交或插件重启过，所以允许 undefined。 */
export function recallRun(promptId: string): PendingContext | undefined {
  return pending.get(promptId)
}

/** 忘掉一条。 */
export function forgetRun(promptId: string): void {
  pending.delete(promptId)
}

/** 工作流里用到的全部 class_type。 */
function requiredNodes(workflow: ApiWorkflow): string[] {
  const set = new Set<string>()
  for (const node of Object.values(workflow)) {
    if (node !== null && typeof node === 'object' && typeof node.class_type === 'string' && node.class_type !== '') {
      set.add(node.class_type)
    }
  }
  return [...set]
}

/**
 * 输出节点是"存盘"还是"预览"。
 *
 * 预览节点（`PreviewImage` 之类）在 ComfyUI 里把图写进 temp，只是给你在界面上看一眼——
 * MOSS 图生图就有一个接在"对齐到 1MP"之后，于是**参考图**也被当成产物收了下来。
 * 认不出的节点按"存盘"处理，宁可多收也不要漏。
 */
function outputKindOf(classType: string): 'save' | 'preview' {
  return /^(preview|image\s*comparer)/i.test(classType) ? 'preview' : 'save'
}

/**
 * 保存类节点：SaveImage / PreviewImage / ImageComparer。
 *
 * `PreviewBridge` 名字带 preview，但它是"把预览图传给下游继续算"的中转节点，不落盘 ——
 * 把它算成保存节点，会让"某个来源只喂了中转节点"的情况被误判成没有计算下游。
 */
function isSavingNode(classType: string): boolean {
  if (/^preview\s*bridge$/i.test(classType)) return false
  return /^(save|preview|image\s*comparer)/i.test(classType)
}

/**
 * 找出「保存的是中间产物」的那些保存节点。
 *
 * 判据是**数据流**，不是文件名：一个 SaveImage 的图片来源如果**还被别的计算节点消费**，
 * 说明它存的是流程中间结果（后面还要接着算），而不是这次运行的成品。
 *
 * 实例（`moss_dual_pose_api`）：
 * - node 17 存 `VAEDecode(16)` 的结果，16 只被 17 消费 → 成品
 * - node 18 存 `ImageScaleToTotalPixels(9)` 的结果，而 9 还被 `ControlNet(12.depth_map)` 消费
 *   → node 18 存的是 depth 中间图，不该算这次运行的产物
 *
 * 只看"还会继续计算"的消费者：同一张图被两个 SaveImage 各存一遍不算中间产物。
 * 另有一条兜底 —— 若一个工作流的保存节点**全是**中间产物，调用方会退回全收，
 * 不会因为过滤把整个运行判成"没产物"。
 */
function intermediateSaves(workflow?: ApiWorkflow | undefined): Set<string> {
  const out = new Set<string>()
  if (workflow === undefined) return out

  /** 谁消费了谁：来源节点 → 消费者节点 id 列表。 */
  const consumers = new Map<string, string[]>()
  for (const [id, node] of Object.entries(workflow)) {
    for (const value of Object.values((node.inputs ?? {}) as Record<string, unknown>)) {
      if (!Array.isArray(value) || typeof value[0] !== 'string') continue
      const list = consumers.get(value[0]) ?? []
      list.push(id)
      consumers.set(value[0], list)
    }
  }

  for (const [id, node] of Object.entries(workflow)) {
    if (!isSavingNode(String(node.class_type ?? ''))) continue
    const images = (node.inputs as { images?: unknown } | undefined)?.images
    if (!Array.isArray(images) || typeof images[0] !== 'string') continue
    const source = images[0]
    const downstream = (consumers.get(source) ?? []).filter(other => {
      const otherType = String(workflow[other]?.class_type ?? '')
      // 只算"还要继续计算"的消费者；别的保存节点不算
      return !isSavingNode(otherType)
    })
    if (downstream.length > 0) out.add(id)
  }
  return out
}

function normalizeFileRef(
  raw: { filename?: unknown; subfolder?: unknown; type?: unknown; fullpath?: unknown; path?: unknown; file?: unknown },
): { filename: string; subfolder: string; type: string } | undefined {
  let filename = typeof raw.filename === 'string' ? raw.filename.trim() : ''
  let subfolder = typeof raw.subfolder === 'string' ? raw.subfolder.trim() : ''
  const type = typeof raw.type === 'string' && raw.type !== '' ? raw.type : 'output'

  if (filename === '') {
    const fallback = typeof raw.fullpath === 'string'
      ? raw.fullpath.trim()
      : typeof raw.path === 'string'
        ? raw.path.trim()
        : typeof raw.file === 'string'
          ? raw.file.trim()
          : ''
    if (fallback === '') return undefined
    filename = fallback
  }

  // 路径类/自定义输出节点常把子目录拼进 filename（如 `sub/dir/out.png`）而把 subfolder 留空；
  // ComfyUI 的 /view 禁止 filename 带路径分隔符，这里拆回 subfolder + basename。
  if (subfolder === '' && /[\\/]/.test(filename) && !path.isAbsolute(filename) && !filename.startsWith('/')) {
    const normalized = filename.replace(/\\/g, '/')
    const lastSlash = normalized.lastIndexOf('/')
    if (lastSlash > 0 && lastSlash < normalized.length - 1) {
      subfolder = normalized.slice(0, lastSlash)
      filename = normalized.slice(lastSlash + 1)
    }
  }

  return { filename, subfolder, type }
}

function collectRefsFromBag(
  value: unknown,
  nodeId: string,
  kind: 'save' | 'preview' | 'intermediate',
  found: Array<{ filename: string; subfolder: string; type: string; nodeId: string; kind: 'save' | 'preview' | 'intermediate' }>,
  depth = 0,
): void {
  if (depth > 4 || value === null || value === undefined) return
  if (Array.isArray(value)) {
    for (const item of value) collectRefsFromBag(item, nodeId, kind, found, depth + 1)
    return
  }
  if (typeof value !== 'object') return
  const bag = value as Record<string, unknown>
  const direct = normalizeFileRef(bag as {
    filename?: unknown
    subfolder?: unknown
    type?: unknown
    fullpath?: unknown
    path?: unknown
    file?: unknown
  })
  if (direct !== undefined) {
    found.push({ ...direct, nodeId, kind })
    return
  }
  for (const nested of Object.values(bag)) {
    if (nested !== null && typeof nested === 'object') {
      collectRefsFromBag(nested, nodeId, kind, found, depth + 1)
    }
  }
}

/** history.outputs → 文件引用。按节点类型标出存盘/预览/中间产物，遍历所有键。 */
export function fileRefsOf(
  outputs: Record<string, Record<string, unknown>> | undefined,
  workflow?: ApiWorkflow | undefined,
): Array<{ filename: string; subfolder: string; type: string; nodeId: string; kind: 'save' | 'preview' | 'intermediate' }> {
  const found: Array<{ filename: string; subfolder: string; type: string; nodeId: string; kind: 'save' | 'preview' | 'intermediate' }> = []
  if (outputs === undefined) return found
  const intermediate = intermediateSaves(workflow)
  for (const [nodeId, bag] of Object.entries(outputs)) {
    const classType = String(workflow?.[nodeId]?.class_type ?? '')
    // 中间产物优先：它也是 SaveImage，只看 class_type 分不出来
    const kind = intermediate.has(nodeId) ? 'intermediate' : outputKindOf(classType)
    if (bag === null || typeof bag !== 'object') continue
    for (const value of Object.values(bag)) {
      collectRefsFromBag(value, nodeId, kind, found)
    }
  }
  return found
}


/** 落盘文件名：保留 ComfyUI 给的名字，冲突时加时间戳前缀而不是覆盖。 */
function targetFor(outputDir: string, filename: string): string {
  const safe = path.basename(filename)
  const first = path.join(outputDir, safe)
  if (!fs.existsSync(first)) return first
  // 毫秒级（17 位）：同一秒内的两次收集会算出同一个名字而不是两份。
  // 小数点要去掉，否则 slice 出来是 `20261101062331.96` —— 带点的文件名在 Windows
  // 上会被当成扩展名的一部分，而 `endsWith('-原名')` 的匹配也会失手。
  const stamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 17)
  return path.join(outputDir, `${stamp}-${safe}`)
}

/**
 * 这份产物**是否已经为本 promptId 收过**；收过就直接从盘上复用。
 *
 * 为什么判据必须落在磁盘上：`resumeRun`（面板按 promptId 轮询）与 `sweepRun`
 * （后台兜底）可能先后或同时处理同一个 promptId。而本仓库每条组件 entry 都是
 * **独立 bundle**，esbuild 会把本模块各内联一份 —— 模块级 Map 在 `lib/index.js`
 * 与 `lib/entries/generate.js` 里各有一份，**跨 bundle 不共享**
 * （`runtime.ts` 的注释记过这个坑，`RunRegistry` 也因此挂在 runtime 上）。
 *
 * 没有这层时，顺序的第二次收集会走 `targetFor` 的时间戳分支再落一份图；而且
 * 此时 `forgetRun` 已把上下文清掉（跨 bundle 时 `recallRun` 恒空），那份副本的
 * sidecar 里 `workflowId` 会是 `"unknown"` —— 面板上点「作为输入出图」会直接
 * 报 `no-workflow`，成为死链资产。
 *
 * 判据是产物旁边 sidecar 里的 `comfy.promptId`：同名但不同任务仍会新建副本。
 *
 * **候选文件名要扫一遍目录**：`targetFor` 在原名已存在时会改落 `<时间戳>-原名`，
 * 所以第一次收集可能落在时间戳名下。只查原名的话第二次永远不命中，照样落副本。
 *
 * @param outputDir - 产物目录。
 * @param filename - ComfyUI 给的文件名。
 * @param promptId - 本次运行的 id。
 * @returns 已收过的产物（重新读盘算 digest / 尺寸），没有则 undefined。
 */
function collectedBefore(outputDir: string, filename: string, promptId: string): Artifact | undefined {
  const safe = path.basename(filename)
  let candidates: string[]
  try {
    // 一次 readdir 同时覆盖原名与它的时间戳变体（`<17 位>-原名`）
    candidates = fs.readdirSync(outputDir)
      .filter(name => name === safe || name.endsWith(`-${safe}`))
      .map(name => path.join(outputDir, name))
  } catch {
    return undefined
  }

  for (const target of candidates) {
    let recorded: unknown
    try {
      const meta: unknown = JSON.parse(fs.readFileSync(`${target}.json`, 'utf8'))
      recorded = meta !== null && typeof meta === 'object'
        ? (meta as { comfy?: { promptId?: unknown } }).comfy?.promptId
        : undefined
    } catch {
      continue
    }
    if (recorded !== promptId) continue
    try {
      const bytes = fs.readFileSync(target)
      const artifact: Artifact = { path: target, digest: digestOf(bytes), mime: mimeOfPath(target), bytes: bytes.length }
      if (path.extname(target).toLowerCase() === '.png') {
        const parsed = readPngTextChunks(target, bytes.length)
        if (parsed !== undefined && parsed.width > 0 && parsed.height > 0) {
          artifact.width = parsed.width
          artifact.height = parsed.height
        }
      }
      return artifact
    } catch {
      // 这个候选读不了就跳过，继续看下一个（原名与时间戳变体都在候选里）
      continue
    }
  }
  return undefined
}

/** sha256 前 12 位。 */
function digestOf(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12)
}

/** 等一小会儿。 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * 可被取消信号打断的 sleep。
 *
 * 同步等待动辄几分钟，用户点"停止"时不该还卡满一个轮询周期（默认 1 秒，
 * 配置大时更久）才返回；更不该在取消之后继续一轮轮打 `/history`。
 *
 * @param ms - 等待时长。
 * @param signal - 取消信号；已取消则立刻返回。
 */
function sleepUnlessAborted(ms: number, signal?: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted === true) return Promise.resolve()
  return new Promise<void>(resolve => {
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener('abort', finish, { once: true })
  })
}

/** 从 `submit_rejected` 的 detail 里提取因模型/LoRA 不在枚举列表中被拒的值。 */
function extractRejectedModelValues(error: unknown): Array<{ field: string; value: string }> {
  const bag = error !== null && typeof error === 'object'
    ? (error as { code?: unknown; detail?: unknown })
    : null
  if (bag?.code !== 'submit_rejected') return []
  const detail = bag.detail
  if (detail === null || typeof detail !== 'object') return []
  const nodeErrors = (detail as { node_errors?: unknown }).node_errors
  if (nodeErrors === null || typeof nodeErrors !== 'object') return []
  const out: Array<{ field: string; value: string }> = []
  for (const nodeBag of Object.values(nodeErrors as Record<string, unknown>)) {
    if (nodeBag === null || typeof nodeBag !== 'object') continue
    const errors = (nodeBag as { errors?: unknown }).errors
    if (!Array.isArray(errors)) continue
    for (const item of errors) {
      if (item === null || typeof item !== 'object') continue
      const row = item as { type?: unknown; message?: unknown; details?: unknown; extra_info?: unknown }
      const text = `${String(row.type ?? '')} ${String(row.message ?? '')} ${String(row.details ?? '')}`
      if (!/value_not_in_list|not in list/i.test(text)) continue
      const extra = row.extra_info !== null && typeof row.extra_info === 'object'
        ? (row.extra_info as { input_name?: unknown; received_value?: unknown })
        : undefined
      const field = typeof extra?.input_name === 'string' ? extra.input_name : ''
      const value = typeof extra?.received_value === 'string' ? extra.received_value : ''
      if (value === '') continue
      if (/(ckpt|checkpoint|unet|diffusion|gguf|model|lora|vae).*name$/i.test(field) || /\.(safetensors|ckpt|pt|pth|gguf|bin)$/i.test(value)) {
        out.push({ field, value })
      }
    }
  }
  return out
}

/**
 * 提交一次工作流：变量应用 → 预检 → 送图 → 提交。
 *
 * 预检放在提交之前：缺节点时立刻报错，不要让用户排几十秒队之后才失败。
 *
 * @param options - 运行参数。
 */
export async function submitWorkflow(
  options: RunOptions,
): Promise<{ promptId: string; effective: Record<string, unknown>; notes: string[] }> {
  const { client, slots, vars } = options
  const notes: string[] = []

  let applied
  try {
    applied = applyVariables(options.workflow, slots, vars)
  } catch (error) {
    if (error instanceof VariableError) {
      throw new RunError(error.code, error.message, '检查参数名与类型；不认识的参数不会被静默忽略。', error.detail)
    }
    throw asRunError(error, 'workflow_invalid')
  }

  options.onStage?.('preflight')
  let info = await client.objectInfo()
  let known = new Set(Object.keys(info))
  if (known.size > 0) {
    let missing = requiredNodes(applied.workflow).filter(name => !known.has(name))
    if (missing.length > 0 && client.lastInfoWasCached === true) {
      info = await client.objectInfo(true)
      known = new Set(Object.keys(info))
      if (known.size > 0) {
        missing = requiredNodes(applied.workflow).filter(name => !known.has(name))
      }
    }
    if (missing.length > 0) throw nodeMissing(missing)
  } else {
    notes.push('/object_info 为空，跳过节点预检（可能是刚启动的 ComfyUI）。')
  }

  // 图像类参数要送进 ComfyUI 的 input 目录：LoadImage 只认自己目录里的文件名，
  // 直接写绝对路径会被判成 Invalid image file。
  const imageSlots = slots.filter(slot => slot.type === 'image' || slot.type === 'mask').map(slot => slot.name)
  if (imageSlots.length > 0) {
    const moved = await materializeImages(client, applied.effective, imageSlots)
    notes.push(...moved.notes)
    if (moved.notes.length > 0) {
      applied = applyVariables(options.workflow, slots, { ...moved.vars })
    }
  }

  let submitted: { promptId: string; warnings: string[] }
  try {
    submitted = await client.queuePrompt(applied.workflow)
  } catch (error) {
    const rejectedModels = extractRejectedModelValues(error)
    if (rejectedModels.length > 0) {
      let freshAvailable: Set<string> | undefined
      try {
        const freshInfo = await client.objectInfo(true)
        freshAvailable = availableModels(freshInfo)
      } catch {
        freshAvailable = undefined
      }
      if (freshAvailable !== undefined && rejectedModels.every(item => freshAvailable.has(item.value))) {
        submitted = await client.queuePrompt(applied.workflow)
      } else {
        if (freshAvailable !== undefined && error !== null && typeof error === 'object') {
          const bag = error as { message?: unknown; hint?: unknown; detail?: unknown }
          const sample = [...freshAvailable].slice(0, 5)
          const extraHint = sample.length > 0
            ? `已自动刷新 /object_info；当前可用模型示例：${sample.join('、')}。可用 comfyui_workflow { models: true, refresh: true } 查看完整列表。`
            : '已自动刷新 /object_info；请确认模型文件已放进 ComfyUI 对应目录。'
          const baseHint = typeof bag.hint === 'string' ? bag.hint : ''
          const msg = error instanceof Error ? error.message : String(bag.message ?? error)
          throw new RunError('submit_rejected', msg, `${baseHint} ${extraHint}`.trim(), bag.detail)
        }
        throw error
      }
    } else {
      throw error
    }
  }
  const promptId = submitted.promptId
  // 200 响应里可能带 node_errors：提交被接受、但某些输出链不会产出文件。
  // 当场说出来，别让用户等十几秒从「没有产物」倒推。
  notes.push(...submitted.warnings)
  options.onStage?.('queued')

  rememberRun(promptId, {
    workflowId: options.workflowId,
    workflowHash: options.workflowHash,
    outputDir: options.outputDir,
    effective: applied.effective,
    writeMetadata: options.writeMetadata !== false,
    submittedAt: Date.now(),
    ...(options.tags === undefined ? {} : { tags: options.tags }),
    workflow: options.workflow,
  })

  return { promptId, effective: applied.effective, notes }
}

/** 查一次状态；执行出错时抛 execution_failed。 */
export async function checkRun(
  client: ComfyClient,
  promptId: string,
  options?: { signal?: AbortSignal | undefined },
): Promise<{ done: boolean; entry?: HistoryEntry }> {
  const entry = options?.signal === undefined
    ? await client.history(promptId)
    : await client.history(promptId, { signal: options.signal })
  if (entry === undefined) return { done: false }
  if (entry.status?.status_str === 'error') {
    // 把当时那次运行的宽高带上：OOM 的建议要说"从 1312×1840 降到 704×1024"，
    // 只给"长边降到 1024 以内"等于让人自己算。尺寸在 recallRun 的 effective 里。
    const effective = recallRun(promptId)?.effective
    const width = typeof effective?.width === 'number' ? effective.width : undefined
    const height = typeof effective?.height === 'number' ? effective.height : undefined
    throw executionFailed(
      entry,
      promptId,
      width === undefined || height === undefined ? undefined : { width, height },
    )
  }
  const hasOutputs = entry.outputs !== undefined && Object.keys(entry.outputs).length > 0
  return { done: entry.status?.completed === true || hasOutputs, entry }
}

/**
 * 从 history 的全部文件引用里挑出「这次的产物」。
 *
 * 四档，从最像成品往后退：
 *
 * 1. **正式产物**：SaveImage 存的、不是中间产物、不是 temp
 * 2. **正式产物（含 temp）**：只剩 temp 时也认 —— ComfyUI 会清 temp 目录、下载常 404，
 *    但"有一个能拿的"比"报没有产物"强
 * 3. **只要中间产物**：这一档不能省。缺了它，一个"唯一保存节点被判成中间产物"的工作流
 *    会直接掉到第 4 档，把 PreviewImage 的临时预览一起收进来（实测某模板 1 张变 8 张）
 * 4. **全都要**：兜底，至少让用户看到点什么
 *
 * 抽成纯函数是为了能被测：这条链错一档就会静默多收或漏收文件，
 * 而它原来埋在 `collectArtifacts` 里（要起假 ComfyUI 才能碰到）。
 *
 * @param all - `fileRefsOf` 的结果。
 */
export function pickArtifacts<T extends { kind: 'save' | 'preview' | 'intermediate'; type: string }>(
  all: readonly T[],
): { refs: T[]; dropped: T[]; skippedPreview: number } {
  const durable = all.filter(ref => ref.kind === 'save' && ref.type !== 'temp')
  const durableWithTemp = all.filter(ref => ref.kind === 'save')
  const intermediateOnly = all.filter(ref => ref.kind === 'intermediate' && ref.type !== 'temp')
  const refs = durable.length > 0
    ? durable
    : durableWithTemp.length > 0
      ? durableWithTemp
      : intermediateOnly.length > 0
        ? intermediateOnly
        : [...all]

  const chosen = new Set<T>(refs)
  const dropped = all.filter(ref => ref.kind === 'intermediate' && !chosen.has(ref))
  // `skipped` 里混着两种完全不同的东西：中间产物与预览图。分开说，别笼统写成"预览图"
  const skippedPreview = all.length - refs.length - dropped.length
  return { refs, dropped, skippedPreview }
}

/**
 * 取产物并落盘，顺带写 sidecar。
 *
 * @param client - ComfyUI 客户端。
 * @param promptId - 运行 id。
 * @param entry - 已完成的 history 条目。
 * @param context - 提交时记下的上下文。
 * @param options.budgetMs - 本次收集的总预算（同步等待传剩余等待时间）。
 *   超出后不再开始新的下载，把"图已生成但没取回"如实报出来，而不是让
 *   一次慢下载把整个 `wait` 拖穿。
 */
export async function collectArtifacts(
  client: ComfyClient,
  promptId: string,
  entry: HistoryEntry,
  context: PendingContext,
  options: { budgetMs?: number | undefined; signal?: AbortSignal | undefined } = {},
): Promise<RunOutcome> {
  const bounded = options.budgetMs !== undefined || options.signal !== undefined
  const inflight = collecting.get(promptId)
  if (inflight !== undefined) {
    return bounded
      ? waitWithinConstraints(inflight, promptId, options.budgetMs, options.signal)
      : inflight
  }
  // 带预算或取消信号的调用不入共享表：防止 200ms 剩余预算或取消信号污染并发的
  // 无限期收集（watchRun / sweepRun / resumeRun），把后者一起判成 output_timeout。
  if (bounded) {
    return await collectArtifactsOnce(client, promptId, entry, context, options)
  }
  const task = collectArtifactsOnce(client, promptId, entry, context, options)
  collecting.set(promptId, task)
  try {
    return await task
  } finally {
    // 只清自己那一条：并发时后到的调用方进来又会建一条新的
    if (collecting.get(promptId) === task) collecting.delete(promptId)
  }
}

/** 让带预算/取消约束的调用搭便车等待无界在途收集，超时或取消仅局部退出。 */
function waitWithinConstraints(
  inflight: Promise<RunOutcome>,
  promptId: string,
  budgetMs: number | undefined,
  signal: AbortSignal | undefined,
): Promise<RunOutcome> {
  if (signal?.aborted === true) return Promise.reject(new RunError('cancelled', '已取消。'))
  if (budgetMs !== undefined && budgetMs <= 0) {
    return Promise.reject(outputTimeout(promptId, 0, new Error('本次等待预算内未完成下载')))
  }
  return new Promise<RunOutcome>((resolve, reject) => {
    let settled = false
    let timer: NodeJS.Timeout | undefined
    const onAbort = (): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      reject(new RunError('cancelled', '已取消。'))
    }
    if (signal !== undefined) signal.addEventListener('abort', onAbort, { once: true })
    if (budgetMs !== undefined) {
      timer = setTimeout(() => {
        if (settled) return
        settled = true
        if (signal !== undefined) signal.removeEventListener('abort', onAbort)
        reject(outputTimeout(promptId, budgetMs, new Error('本次等待预算内未完成下载')))
      }, budgetMs)
      timer.unref?.()
    }
    inflight.then(
      outcome => {
        if (settled) return
        settled = true
        if (timer !== undefined) clearTimeout(timer)
        if (signal !== undefined) signal.removeEventListener('abort', onAbort)
        resolve(outcome)
      },
      error => {
        if (settled) return
        settled = true
        if (timer !== undefined) clearTimeout(timer)
        if (signal !== undefined) signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

/**
 * 真正收产物（`collectArtifacts` 的单次实现）。
 *
 * 抽出来是为了让「同一 promptId 复用同一个 promise」这层薄壳不淹没主逻辑。
 */
async function collectArtifactsOnce(
  client: ComfyClient,
  promptId: string,
  entry: HistoryEntry,
  context: PendingContext,
  options: { budgetMs?: number | undefined; signal?: AbortSignal | undefined } = {},
): Promise<RunOutcome> {
  const all = fileRefsOf(entry.outputs, context.workflow)
  const { refs, dropped: droppedIntermediate, skippedPreview } = pickArtifacts(all)

  /**
   * 被判成中间产物而没下载的那些，要**说出来**。
   *
   * 这个判据是启发式：它认为"保存的图还被别的计算节点消费"就是中间结果。对
   * `depth → ControlNet + SaveImage` 这种是准的，但对**两段式工作流**（先放大/精修存一张，
   * 再拿同一份往上做）会把前一段那张也排掉，而那张往往正是用户想看的。
   * 所以：不静默丢，列出来并给出出路（去 ComfyUI 自己的 output 目录找，或加进 assetRoots）。
   */
  const notes: string[] = []
  if (droppedIntermediate.length > 0) {
    const names = droppedIntermediate.slice(0, 3).map(ref => ref.filename).join('、')
    notes.push(
      `跳过了 ${droppedIntermediate.length} 张中间产物（${names}${droppedIntermediate.length > 3 ? '…' : ''}）：`
      + '它们的来源还被别的节点继续计算，按"存的是流程中间结果"处理。'
      + '若那张其实是你要的（例如两段式放大/精修的前一段），去 ComfyUI 自己的输出目录取，'
      + '或把那个目录加进 assetRoots。',
    )
  }
  if (refs.length === 0) throw noOutput()

  ensureDir(context.outputDir)
  const artifacts: Artifact[] = []
  const unreadable: string[] = []
  /** 这一轮真正落盘的产物路径（复用的不进来）。 */
  const fresh = new Set<string>()
  /**
   * 本次收集的截止时刻。
   *
   * 走到这里说明图已经生成，但同步等待可能只剩几秒预算。不设这个闸的话，
   * 一次慢下载会越过 `deadline` 继续跑，用户看到的就是"等了 10 分钟还在拉图"。
   */
  const budgetDeadline = options.budgetMs === undefined ? undefined : Date.now() + Math.max(0, options.budgetMs)
  /** 预算耗尽导致的未下载（与"无预算但 viewTimeoutMs 超时"分开统计）。 */
  let budgetExhausted = false
  /** 真实捕获到的 `output_timeout` 异常：保留原始超时时长，不改写成 `0 秒`。 */
  let lastTimeoutError: unknown
  const isCancelled = (): boolean => options.signal?.aborted === true

  for (const ref of refs) {
    if (isCancelled()) throw new RunError('cancelled', '已取消。')
    // 同一个 promptId 已经收过就直接复用，别落第二份 —— 详见 `collectedBefore`。
    const reused = collectedBefore(context.outputDir, ref.filename, promptId)
    if (reused !== undefined) {
      artifacts.push(reused)
      continue
    }
    const remaining = budgetDeadline === undefined ? undefined : budgetDeadline - Date.now()
    if (remaining !== undefined && remaining <= 0) {
      budgetExhausted = true
      unreadable.push(`${ref.filename}（等待预算已用完，未下载）`)
      continue
    }
    let bytes: Buffer
    try {
      const viewOpts: { timeoutMs?: number; signal?: AbortSignal } = {}
      if (remaining !== undefined) viewOpts.timeoutMs = remaining
      if (options.signal !== undefined) viewOpts.signal = options.signal
      bytes = await client.view(
        { filename: ref.filename, subfolder: ref.subfolder, type: ref.type },
        Object.keys(viewOpts).length === 0 ? {} : viewOpts,
      )
    } catch (error) {
      if (isCancelled() || codeOf(error) === 'cancelled') throw error
      // 单个文件取不到不该拖垮整次运行：ComfyUI 的 temp 会过期，输出目录也可能被清理。
      // 只要还有别的产物能取到，就照常交付，把失败的那些写进说明。
      if (codeOf(error) === 'output_timeout') {
        lastTimeoutError = error
        if (budgetDeadline !== undefined) budgetExhausted = true
      }
      unreadable.push(`${ref.filename}（${error instanceof Error ? error.message : String(error)}）`)
      continue
    }
    const target = targetFor(context.outputDir, ref.filename)
    fs.writeFileSync(target, bytes)
    fresh.add(target)

    const artifact: Artifact = { path: target, digest: digestOf(bytes), mime: mimeOfPath(target), bytes: bytes.length }
    if (path.extname(target).toLowerCase() === '.png') {
      const parsed = readPngTextChunks(target, bytes.length)
      if (parsed !== undefined && parsed.width > 0 && parsed.height > 0) {
        artifact.width = parsed.width
        artifact.height = parsed.height
      }
    }
    artifacts.push(artifact)
  }

  if (artifacts.length === 0) {
    // 预算是被我们自己掐断的（或无预算时单次 view 撞到 viewTimeoutMs）：
    // 图已经生成，错误要说成"没时间下 / 下载超时"而不是"取不回"。
    if (budgetExhausted) {
      if (lastTimeoutError !== undefined) throw lastTimeoutError
      throw outputTimeout(
        refs[0]?.filename ?? '',
        options.budgetMs ?? 0,
        new Error(`本次等待预算内未完成下载：${unreadable.join('；')}`),
      )
    }
    if (lastTimeoutError !== undefined) throw lastTimeoutError
    throw outputUnreadable(
      refs[0]?.filename ?? '',
      new Error(
        `全部 ${refs.length} 个 /history 输出都无法通过 /view 拉回目标目录 ${context.outputDir}：${unreadable.join('；')}。`
        + '若工作流使用了自定义路径或自定义输出节点将文件写到了 ComfyUI output 目录之外，请检查实际落盘路径或改用标准 SaveImage。',
      ),
    )
  }

  const durationMs = Date.now() - context.submittedAt
  const primary = artifacts[0]
  let metadataPath: string | undefined
  // 只给**本轮真正落盘**的主产物写 sidecar。
  //
  // 复用的那条（例如第二次收集命中了第一次的产物）不该被重写：第二次的 context 可能
  // 是跨 bundle 后丢掉的 fallback（`workflowId: 'unknown'`、`effective: {}`），
  // 写下去会把第一份正确的 sidecar 覆盖成死链资产。
  // 注意判据是「primary 自己在不在 fresh 里」，不是「本轮有没有新落盘其它文件」——
  // 后者在"部分复用 + 部分新落盘"时会让复用的 primary 被错写。
  if (context.writeMetadata && primary !== undefined && fresh.has(primary.path)) {
    metadataPath = `${primary.path}.json`
    const meta = {
      plugin: 'dsh-comfyui-workbench',
      createdAt: new Date().toISOString(),
      workflowId: context.workflowId,
      workflowHash: context.workflowHash,
      // 标签也写进 sidecar：索引是可删可重建的派生数据，重建时要靠 sidecar 找回标签，
      // 否则「重建索引」等于把用户打的标签全丢了。
      ...(context.tags === undefined ? {} : { tags: context.tags }),
      vars: context.effective,
      prompt: typeof context.effective.prompt === 'string'
        ? context.effective.prompt
        : (typeof context.effective.text === 'string' ? context.effective.text : undefined),
      negativePrompt: typeof context.effective.negative_prompt === 'string' ? context.effective.negative_prompt : undefined,
      seed: typeof context.effective.seed === 'number'
        ? context.effective.seed
        : (typeof context.effective.noise_seed === 'number' ? context.effective.noise_seed : undefined),
      width: primary.width,
      height: primary.height,
      durationMs,
      artifacts: artifacts.map(item => ({ path: item.path, digest: item.digest, bytes: item.bytes })),
      comfy: { url: client.baseUrl, promptId },
    }
    try {
      fs.writeFileSync(metadataPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
    } catch (error) {
      notes.push(`警告：产物已落盘到 ${primary.path}，但写入 sidecar（${metadataPath}）失败：${error instanceof Error ? error.message : String(error)}`)
      metadataPath = undefined
    }
  }

  forgetRun(promptId)
  return {
    ok: true,
    promptId,
    workflowId: context.workflowId,
    artifacts,
    durationMs,
    effective: context.effective,
    notes: [
      ...(skippedPreview > 0
        ? [`已跳过 ${skippedPreview} 张预览图：它们来自 PreviewImage 之类的节点，是 ComfyUI 的临时输出，不是产物。`]
        : []),
      ...notes,
      ...(unreadable.length > 0
        ? [`警告：有 ${unreadable.length} 个 /history 产物通过 /view 取不回（已跳过）：${unreadable.join('；')}。若工作流使用了自定义路径或自定义输出节点写到 ComfyUI output 目录之外，请检查实际落盘目录。`]
        : []),
    ],
    ...(metadataPath === undefined ? {} : { metadataPath }),
  }
}

/** 同步等待期间写入进度与队列状态的最小注册表面。 */
interface WaitRegistry {
  update: (promptId: string, patch: object) => void
  get: (promptId: string) => { state?: string; startedAt?: number } | undefined
  setPreview?: (promptId: string, mime: string, bytes: Uint8Array) => void
}

/** 同步等待期间顺带同步一次 `/queue` 状态，供卡片显示排队位次与“出图中”。 */
async function syncWaitQueue(
  client: ComfyClient,
  promptId: string,
  registry: WaitRegistry | undefined,
): Promise<void> {
  if (registry === undefined || typeof client.queue !== 'function') return
  try {
    const queue = await client.queue()
    const runningAt = queue.running.indexOf(promptId)
    const pendingAt = queue.pending.indexOf(promptId)
    if (runningAt >= 0) {
      registry.update(promptId, {
        state: 'running',
        startedAt: registry.get(promptId)?.startedAt ?? Date.now(),
        queuePosition: 0,
      })
    } else if (pendingAt >= 0) {
      registry.update(promptId, { state: 'queued', queuePosition: pendingAt + 1 })
    }
  } catch {
    // 观测类查询失败不影响等待主流程
  }
}

/**
 * 等一次已提交的运行出结果。
 *
 * 超时**不报错**、也不中断 ComfyUI 侧的任务，只返回 pending。
 *
 * @param client - ComfyUI 客户端。
 * @param promptId - 运行 id。
 * @param options - 等待上限、轮询间隔、以及续查用的回退上下文。
 */
export async function waitForRun(
  client: ComfyClient,
  promptId: string,
  options: {
    timeoutMs: number
    pollIntervalMs: number
    fallback: {
      outputDir: string
      workflowId?: string
      workflowHash?: string
      effective?: Record<string, unknown>
      tags?: string[]
    }
    onStage?: (stage: 'waiting' | 'fetching') => void
    /**
     * 调用方的取消信号。
     *
     * 取消只是"这次调用不再等了"，**不中断 ComfyUI 侧的任务**。返回 `pending` +
     * `aborted: true`，由上层决定是否转后台继续收集 —— 不返回的话，工具会在取消后
     * 继续空转，而宿主早已把结果改写成 `ABORTED`，图白跑。
     */
    signal?: AbortSignal | undefined
    /** 运行注册表：同步等待期间同步写入排队位次、采样百分比与潜空间预览帧。 */
    registry?: WaitRegistry | undefined
    /** 是否订阅 `/ws` 精确进度与潜空间预览。 */
    progressStream?: boolean
    /** 宿主工具进度回调（如 MCP / DSH 进度通道）。 */
    onProgress?: ((progress: { value: number; max: number; node?: string }) => void) | undefined
    /** 降级日志。 */
    logger?: LoggerLike | undefined
  },
): Promise<RunOutcome | PendingRun> {
  const startedAt = Date.now()
  options.onStage?.('waiting')
  const deadline = startedAt + options.timeoutMs
  const cancelled = (): boolean => options.signal?.aborted === true
  const abortedPending = (): PendingRun => ({
    ok: true,
    pending: true,
    aborted: true,
    reason: 'aborted',
    promptId,
    waitedMs: Date.now() - startedAt,
    hint: '这次调用已被取消，ComfyUI 侧的任务不会中断。插件已转入后台等图：'
      + '出图后会自动收进相册并通知你；也可以用 comfyui_run 传这个 promptId 手动续查。',
  })

  if (cancelled()) return abortedPending()

  let stopProgress: () => void = () => {}
  if (
    options.progressStream === true
    && (options.registry !== undefined || options.onProgress !== undefined)
    && typeof client.baseUrl === 'string'
    && client.baseUrl !== ''
  ) {
    stopProgress = watchProgress(client.baseUrl, promptId, tick => {
      try {
        const current = options.registry?.get(promptId)
        const patch: Record<string, unknown> = {
          progress: {
            value: tick.value,
            max: tick.max,
            ...(tick.node === undefined ? {} : { node: tick.node }),
          },
        }
        if (current?.state === 'queued') {
          patch.state = 'running'
          patch.startedAt = current.startedAt ?? Date.now()
          patch.queuePosition = 0
        }
        options.registry?.update(promptId, patch)
      } catch {
        // 写不进去不影响等待
      }
      try {
        options.onProgress?.(tick)
      } catch {
        // 外部进度回调抛错不影响出图
      }
    }, {
      ...(typeof client.clientId === 'string' && client.clientId.length > 0 ? { clientId: client.clientId } : {}),
      onPreview: frame => {
        try {
          options.registry?.setPreview?.(promptId, frame.mime, frame.bytes)
        } catch {
          // 预览帧存储失败不影响出图
        }
      },
      ...(options.logger === undefined ? {} : { logger: options.logger }),
    })
  }

  try {
    /**
     * 连续的可重试失败次数。
     *
     * 与 watchRun / sweepRun 共用同一套容忍度：ComfyUI 重启窗口里 `/history` 报 5xx
     * 很常见，一次就放弃会让 `wait: true` 在 46ms 内返回 pending，而任务其实还在跑。
     * 确定终态（execution_failed / auth_failed）仍然立即抛。
     */
    let transientFailures = 0
    /**
     * 收集产物失败的次数，与 {@link transientFailures} **分开计**。
     *
     * 共用一个计数器会死循环：`checkRun` 成功后会把计数清零，而 `collectArtifacts`
     * 的 `no_output` 在清零之后才抛 —— 每轮都从 0 开始数，永远到不了上限。
     */
    let collectFailures = 0

    for (;;) {
      if (cancelled()) return abortedPending()
      await syncWaitQueue(client, promptId, options.registry)
      if (cancelled()) return abortedPending()
      let state
      try {
        state = await checkRun(client, promptId, options.signal === undefined ? undefined : { signal: options.signal })
        transientFailures = 0
      } catch (error) {
        if (cancelled()) return abortedPending()
        if (isFatalRunError(error)) throw error
        transientFailures += 1
        if (transientFailures >= TRANSIENT_LIMIT) throw error
        // 还没到上限：当作"这次没查到"，继续等
        if (Date.now() > deadline) {
          return {
            ok: true,
            pending: true,
            reason: 'timeout',
            promptId,
            waitedMs: Date.now() - startedAt,
            hint: `连续 ${transientFailures} 次查询失败（${error instanceof Error ? error.message : String(error)}）。任务可能还在跑，用 comfyui_run 传这个 promptId 续查。`,
          }
        }
        await sleepUnlessAborted(options.pollIntervalMs, options.signal)
        continue
      }

      if (state.done && state.entry !== undefined) {
        options.onStage?.('fetching')
        const remaining = deadline - Date.now()
        // 预算已经用完：图是出来了，但再开始下载只会把调用挂得更久。
        // 返回 pending 让调用方续查（续查没有预算限制），比硬报失败友好。
        if (remaining <= 0) {
          return {
            ok: true,
            pending: true,
            reason: 'output_timeout',
            promptId,
            waitedMs: Date.now() - startedAt,
            hint: '图已经生成，但这次调用的等待预算用完了，产物还没下载。用同一个工具传 promptId 续查即可取回。',
          }
        }
        const context = recallRun(promptId) ?? {
          workflowId: options.fallback.workflowId ?? 'unknown',
          workflowHash: options.fallback.workflowHash ?? '',
          outputDir: options.fallback.outputDir,
          effective: options.fallback.effective ?? {},
          writeMetadata: true,
          submittedAt: startedAt,
          ...(options.fallback.tags === undefined ? {} : { tags: options.fallback.tags }),
        }
        try {
          return await collectArtifacts(client, promptId, state.entry, context, {
            budgetMs: remaining,
            ...(options.signal === undefined ? {} : { signal: options.signal }),
          })
        } catch (error) {
          if (cancelled()) return abortedPending()
          // 下载预算耗尽不是"任务失败"，只是这次没取回来：同样转成 pending。
          if (codeOf(error) === 'output_timeout') {
            return {
              ok: true,
              pending: true,
              reason: 'output_timeout',
              promptId,
              waitedMs: Date.now() - startedAt,
              hint: '图已经生成，但等待预算内没下载完。用同一个工具传 promptId 续查即可取回；'
                + '也可以直接去 ComfyUI 的 output 目录拿。',
            }
          }
          // `no_output`（完成了但产物还没落盘）也走"再等等"—— ComfyUI 写 outputs
          // 与 SaveImage 落盘之间有个竞态窗，首次读不到很常见。真正的确定终态
          //（execution_failed / auth_failed）仍立即抛。
          if (!isRetryable(error)) throw error
          collectFailures += 1
          if (collectFailures >= TRANSIENT_LIMIT) throw error
          await sleepUnlessAborted(options.pollIntervalMs, options.signal)
          continue
        }
      }
      if (Date.now() > deadline) {
        return {
          ok: true,
          pending: true,
          reason: 'timeout',
          promptId,
          waitedMs: Date.now() - startedAt,
          hint: '还在出图。用同一个工具传 promptId 续查；这次调用结束后 ComfyUI 侧不会中断。',
        }
      }
      await sleepUnlessAborted(options.pollIntervalMs, options.signal)
    }
  } finally {
    try {
      stopProgress()
    } catch {
      // 忽略退订错误
    }
  }
}

/**
 * 跑一次工作流（提交 + 等到超时）。
 *
 * @param options - 运行参数。
 */
export async function runWorkflow(options: RunOptions): Promise<RunOutcome | PendingRun> {
  const submitted = await submitWorkflow(options)
  const outcome = await waitForRun(options.client, submitted.promptId, {
    timeoutMs: options.timeoutMs,
    pollIntervalMs: options.pollIntervalMs,
    fallback: {
      outputDir: options.outputDir,
      workflowId: options.workflowId,
      workflowHash: options.workflowHash,
      effective: submitted.effective,
    },
    ...(options.onStage === undefined ? {} : { onStage: (stage) => options.onStage?.(stage) }),
  })
  // pending 出口也要带上提交阶段的备注 —— 上一行 `'pending' in outcome` 直接返回的话，
  // 200 响应里的 `node_errors` 警告就丢了，而那正是"等超时"最需要它的时候。
  if ('pending' in outcome) {
    return submitted.notes.length === 0 ? outcome : { ...outcome, notes: submitted.notes }
  }
  return { ...outcome, notes: [...submitted.notes, ...outcome.notes] }
}

/** 续查一次运行：完成就取产物，没完成返回 pending。 */
export async function resumeRun(
  client: ComfyClient,
  promptId: string,
  fallback: { outputDir: string },
): Promise<RunOutcome | PendingRun> {
  const context = recallRun(promptId) ?? {
    workflowId: 'unknown',
    workflowHash: '',
    outputDir: fallback.outputDir,
    effective: {},
    writeMetadata: true,
    submittedAt: Date.now(),
  }
  const state = await checkRun(client, promptId)
  if (!state.done || state.entry === undefined) {
    return {
      ok: true,
      pending: true,
      promptId,
      waitedMs: 0,
      hint: '还在出图。等一会儿再查一次；ComfyUI 侧不会因为调用结束而中断。',
    }
  }
  return await collectArtifacts(client, promptId, state.entry, context)
}
