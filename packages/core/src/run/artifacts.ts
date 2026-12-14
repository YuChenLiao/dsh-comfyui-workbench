import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { ensureDir } from '../foundation/paths.js'
import { getProcessSlot } from '../foundation/process-state.js'
import { mimeOfPath } from '../media/constants.js'
import { readPngTextChunks } from '../media/png-text.js'
import { codeOf } from './policy.js'
import { forgetRun } from './pending-store.js'
import type { PendingContext } from './pending-store.js'
import type { ComfyClient, HistoryEntry } from '../comfy/index.js'
import { noOutput, outputTimeout, outputUnreadable, RunError } from '../comfy/index.js'
import type { ApiWorkflow } from '../workflow/types.js'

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
 * 进程内跨 bundle 共享的产物收集单飞表：promptId → 无界收集 promise。
 *
 * 通过 `getProcessSlot` 跨 `lib/index.js` 与 `lib/entries/*.js` 共享，配合磁盘 sidecar 幂等
 * （`collectedBefore`）共同消除重复下载与重复落盘。
 */
const collecting = getProcessSlot('run-collecting-inflight', () => new Map<string, Promise<RunOutcome>>())

/** 输出节点是"存盘"还是"预览"。 */
function outputKindOf(classType: string): 'save' | 'preview' {
  return /^(preview|image\s*comparer)/i.test(classType) ? 'preview' : 'save'
}

/** 保存类节点：SaveImage / PreviewImage / ImageComparer（排除中转节点 PreviewBridge）。 */
function isSavingNode(classType: string): boolean {
  if (/^preview\s*bridge$/i.test(classType)) return false
  return /^(save|preview|image\s*comparer)/i.test(classType)
}

/** 找出「保存的是中间产物」的那些保存节点（来源还被下游计算节点消费）。 */
function intermediateSaves(workflow?: ApiWorkflow | undefined): Set<string> {
  const out = new Set<string>()
  if (workflow === undefined) return out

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
  // 无论运行在 POSIX 还是 Windows，都要把盘符/UNC 绝对路径视为绝对路径，避免在 Linux 上被拆成 subfolder。
  const isAbsPath = path.isAbsolute(filename)
    || filename.startsWith('/')
    || /^[A-Za-z]:[\\/]/.test(filename)
    || filename.startsWith('\\\\')
  if (subfolder === '' && /[\\/]/.test(filename) && !isAbsPath) {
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
    const kind = intermediate.has(nodeId) ? 'intermediate' : outputKindOf(classType)
    if (bag === null || typeof bag !== 'object') continue
    for (const value of Object.values(bag)) {
      collectRefsFromBag(value, nodeId, kind, found)
    }
  }
  return found
}

/**
 * 从 history 的全部文件引用里挑出「这次的产物」。
 * 四档递退：正式产物(非 temp) → 正式产物(含 temp) → 中间产物(非 temp) → 全部兜底。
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
  const skippedPreview = all.length - refs.length - dropped.length
  return { refs, dropped, skippedPreview }
}

/** sha256 前 12 位。 */
function digestOf(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12)
}

/** 落盘文件名：保留 ComfyUI 给的名字，冲突时加毫秒级时间戳前缀而不是覆盖。 */
function targetFor(outputDir: string, filename: string): string {
  const safe = path.basename(filename)
  const first = path.join(outputDir, safe)
  if (!fs.existsSync(first)) return first
  const stamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 17)
  return path.join(outputDir, `${stamp}-${safe}`)
}

interface ParsedSidecarSummary {
  file: string
  promptId: unknown
  artifacts: Array<{
    path: string
    source?: { nodeId?: unknown; subfolder?: unknown; type?: unknown; filename?: unknown }
  }>
}

/**
 * 读输出目录里的主产物 sidecar 清单。
 *
 * 只解析「确实是某个现存文件的 sidecar」的 `<文件>.json`：`runs.json`、`*.workflow.json`
 * 与孤儿 json 直接跳过 —— 输出目录动辄几千个文件，没必要每个都读。
 */
function loadOutputSidecars(outputDir: string, dirNames: readonly string[]): ParsedSidecarSummary[] {
  const out: ParsedSidecarSummary[] = []
  const present = new Set(dirNames)
  for (const name of dirNames) {
    if (!name.toLowerCase().endsWith('.json')) continue
    if (!present.has(name.slice(0, -'.json'.length))) continue
    const file = path.join(outputDir, name)
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (parsed === null || typeof parsed !== 'object') continue
      const bag = parsed as { comfy?: { promptId?: unknown }; artifacts?: unknown }
      const rawArtifacts = Array.isArray(bag.artifacts) ? bag.artifacts : []
      const artifacts: ParsedSidecarSummary['artifacts'] = []
      for (const item of rawArtifacts) {
        if (item === null || typeof item !== 'object') continue
        const rec = item as { path?: unknown; source?: unknown }
        if (typeof rec.path !== 'string' || rec.path === '') continue
        const src = rec.source !== null && typeof rec.source === 'object'
          ? (rec.source as { nodeId?: unknown; subfolder?: unknown; type?: unknown; filename?: unknown })
          : undefined
        artifacts.push({ path: rec.path, ...(src === undefined ? {} : { source: src }) })
      }
      out.push({ file, promptId: bag.comfy?.promptId, artifacts })
    } catch {
      continue
    }
  }
  return out
}

function readExistingArtifact(target: string): Artifact | undefined {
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
    return undefined
  }
}

function sourceMatches(
  recorded: { nodeId?: unknown; subfolder?: unknown; type?: unknown; filename?: unknown } | undefined,
  ref: { nodeId: string; subfolder: string; type: string; filename: string } | undefined,
): boolean {
  if (ref === undefined || recorded === undefined) return true
  if (recorded.filename !== ref.filename || recorded.subfolder !== ref.subfolder || recorded.type !== ref.type) {
    return false
  }
  if (typeof recorded.nodeId === 'string' && recorded.nodeId !== ref.nodeId) return false
  return true
}

/**
 * 检查这份产物是否已经为本 promptId 收过（支持同名 sidecar 与主产物 manifest 反查）。
 *
 * 目录里没有同名文件就不可能复用 —— 直接返回，不碰任何 sidecar；这是首次收图的常见路径。
 * manifest 通过 `getSidecars` 惰性加载，只有「有同名文件但没有自己的 sidecar」时才读。
 */
function collectedBefore(
  outputDir: string,
  filename: string,
  promptId: string,
  ref?: { nodeId: string; subfolder: string; type: string; filename: string },
  cachedDirNames?: readonly string[],
  getSidecars?: () => readonly ParsedSidecarSummary[],
): Artifact | undefined {
  const safe = path.basename(filename)
  let names: readonly string[]
  if (cachedDirNames !== undefined) {
    names = cachedDirNames
  } else {
    try {
      names = fs.readdirSync(outputDir)
    } catch {
      return undefined
    }
  }
  const candidateNames = names.filter(name => name === safe || name.endsWith(`-${safe}`))
  if (candidateNames.length === 0) return undefined
  const candidates = candidateNames.map(name => path.join(outputDir, name))

  const orphanNames = new Set<string>()
  for (const target of candidates) {
    let meta: unknown
    try {
      meta = JSON.parse(fs.readFileSync(`${target}.json`, 'utf8'))
    } catch {
      orphanNames.add(path.basename(target))
      continue
    }
    if (meta === null || typeof meta !== 'object') continue
    const bag = meta as {
      comfy?: { promptId?: unknown }
      source?: { nodeId?: unknown; subfolder?: unknown; type?: unknown; filename?: unknown }
    }
    if (bag.comfy?.promptId !== promptId) continue
    if (!sourceMatches(bag.source, ref)) continue
    const artifact = readExistingArtifact(target)
    if (artifact !== undefined) return artifact
  }

  // 主产物 sidecar 内的 artifacts 清单反查（多图运行时第 2..N 张图共享主图的 .json 凭据）。
  // 只有「同名文件存在却没有自己的 sidecar」才可能是副图，否则不必加载清单。
  if (orphanNames.size === 0) return undefined
  const sidecars = getSidecars?.() ?? loadOutputSidecars(outputDir, names)
  for (const sc of sidecars) {
    if (sc.promptId !== promptId) continue
    for (const entry of sc.artifacts) {
      if (!sourceMatches(entry.source, ref)) continue
      const base = path.basename(entry.path)
      // 清单条目必须指向本目录里那个没有自己 sidecar 的同名文件：
      // 不信任清单里的绝对路径（目录搬过家就会指到别处）
      if (!orphanNames.has(base)) continue
      const artifact = readExistingArtifact(path.join(outputDir, base))
      if (artifact !== undefined) return artifact
    }
  }
  return undefined
}

/** 写主产物 sidecar（仅主产物写 `<primary>.json`；若主图复用且有新图补收，仅合并补齐 `artifacts` 清单）。 */
function writePrimarySidecar(options: {
  artifacts: readonly Artifact[]
  fresh: ReadonlySet<string>
  promptId: string
  workflowId: string
  workflowHash: string
  effective: Record<string, unknown>
  tags?: string[]
  durationMs: number
  sourceUrl: string
  sourceByPath?: ReadonlyMap<string, { nodeId: string; subfolder: string; type: string; filename: string }>
  notes: string[]
}): string | undefined {
  const { artifacts, fresh, promptId, workflowId, workflowHash, effective, tags, durationMs, sourceUrl, sourceByPath, notes } = options
  const primary = artifacts[0]
  if (primary === undefined) return undefined
  const metadataPath = `${primary.path}.json`
  const summaryArtifacts = artifacts.map(item => {
    const src = sourceByPath?.get(item.path)
    return {
      path: item.path,
      digest: item.digest,
      bytes: item.bytes,
      ...(src === undefined ? {} : { source: src }),
    }
  })

  if (!fresh.has(primary.path)) {
    if (fresh.size > 0 && fs.existsSync(metadataPath)) {
      try {
        const existing = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as Record<string, unknown>
        if (existing !== null && typeof existing === 'object') {
          const prev = Array.isArray(existing.artifacts) ? (existing.artifacts as Array<{ path?: unknown }>) : []
          const seen = new Set(prev.map(a => String(a?.path ?? '')))
          const additions = summaryArtifacts.filter(a => !seen.has(a.path))
          if (additions.length > 0) {
            existing.artifacts = [...prev, ...additions]
            fs.writeFileSync(metadataPath, `${JSON.stringify(existing, null, 2)}\n`, 'utf8')
          }
        }
      } catch {
        // 补写清单元数据失败不影响产物本身
      }
    }
    return undefined
  }

  const prompt = typeof effective.prompt === 'string'
    ? effective.prompt
    : (typeof effective.text === 'string' ? effective.text : undefined)
  const negativePrompt = typeof effective.negative_prompt === 'string' ? effective.negative_prompt : undefined
  const seed = typeof effective.seed === 'number'
    ? effective.seed
    : (typeof effective.noise_seed === 'number' ? effective.noise_seed : undefined)
  const primarySource = sourceByPath?.get(primary.path)

  const meta = {
    plugin: 'dsh-comfyui-workbench',
    createdAt: new Date().toISOString(),
    workflowId,
    workflowHash,
    ...(tags === undefined || tags.length === 0 ? {} : { tags }),
    vars: effective,
    prompt,
    negativePrompt,
    seed,
    width: primary.width,
    height: primary.height,
    durationMs,
    artifacts: summaryArtifacts,
    comfy: { url: sourceUrl, promptId },
    ...(primarySource === undefined ? {} : { source: primarySource }),
  }
  try {
    fs.writeFileSync(metadataPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
    return metadataPath
  } catch (error) {
    notes.push(`警告：产物已落盘到 ${primary.path}，但写入 sidecar（${metadataPath}）失败：${error instanceof Error ? error.message : String(error)}`)
    return undefined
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
 * 将已获取到的内存产物列表落盘、解析 PNG 尺寸并写入标准 sidecar（`<file>.json`）。
 *
 * 供 ComfyUI `/view` 收图（`collectArtifactsOnce`）与无 `/view` 协议的云驱动（如 RunningHub）共用，
 * 保证落盘命名、去重时间戳与 sidecar 字段完全一致。
 */
export function saveExternalArtifacts(options: {
  promptId: string
  workflowId: string
  workflowHash: string
  outputDir: string
  effective: Record<string, unknown>
  submittedAt: number
  sourceUrl: string
  tags?: string[]
  files: ReadonlyArray<{ filename: string; bytes: Buffer }>
  notes?: string[]
  writeMetadata?: boolean
}): RunOutcome {
  ensureDir(options.outputDir)
  const artifacts: Artifact[] = []
  const fresh = new Set<string>()
  const notes = [...(options.notes ?? [])]

  for (const file of options.files) {
    if (file.bytes.length === 0) continue
    const target = targetFor(options.outputDir, file.filename)
    fs.writeFileSync(target, file.bytes)
    fresh.add(target)

    const artifact: Artifact = {
      path: target,
      digest: digestOf(file.bytes),
      mime: mimeOfPath(target),
      bytes: file.bytes.length,
    }
    if (path.extname(target).toLowerCase() === '.png') {
      const parsed = readPngTextChunks(target, file.bytes.length)
      if (parsed !== undefined && parsed.width > 0 && parsed.height > 0) {
        artifact.width = parsed.width
        artifact.height = parsed.height
      }
    }
    artifacts.push(artifact)
  }

  if (artifacts.length === 0) throw noOutput()

  const durationMs = Math.max(0, Date.now() - options.submittedAt)
  const metadataPath = options.writeMetadata !== false
    ? writePrimarySidecar({
      artifacts,
      fresh,
      promptId: options.promptId,
      workflowId: options.workflowId,
      workflowHash: options.workflowHash,
      effective: options.effective,
      ...(options.tags === undefined ? {} : { tags: options.tags }),
      durationMs,
      sourceUrl: options.sourceUrl,
      notes,
    })
    : undefined

  return {
    ok: true,
    promptId: options.promptId,
    workflowId: options.workflowId,
    artifacts,
    durationMs,
    effective: options.effective,
    notes,
    ...(metadataPath === undefined ? {} : { metadataPath }),
  }
}

/**
 * 从已完成且产物仍在磁盘上的运行记录中直接复用 `RunOutcome`（避免重复向云端拉取和二次落盘）。
 */
export function reuseDoneOutcome(
  record: {
    promptId: string
    workflowId: string
    submittedAt: number
    finishedAt?: number
    artifacts?: ReadonlyArray<{ path: string; bytes: number; width?: number; height?: number }>
  } | undefined,
  effective: Record<string, unknown> = {},
): RunOutcome | undefined {
  if (record === undefined || !Array.isArray(record.artifacts) || record.artifacts.length === 0) {
    return undefined
  }
  if (!record.artifacts.every(a => fs.existsSync(a.path))) return undefined
  return {
    ok: true,
    promptId: record.promptId,
    workflowId: record.workflowId,
    durationMs: Math.max(0, (record.finishedAt ?? record.submittedAt) - record.submittedAt),
    artifacts: record.artifacts.map(a => ({
      path: a.path,
      bytes: a.bytes,
      mime: mimeOfPath(a.path),
      digest: '',
      ...(a.width === undefined ? {} : { width: a.width }),
      ...(a.height === undefined ? {} : { height: a.height }),
    })),
    effective,
    notes: [],
  }
}

/** 取产物并落盘，顺带写 sidecar。 */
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
  // 带预算或取消信号的调用不入共享表：防止短预算或取消信号污染并发的无界收集。
  if (bounded) {
    return await collectArtifactsOnce(client, promptId, entry, context, options)
  }
  const task = collectArtifactsOnce(client, promptId, entry, context, options)
  collecting.set(promptId, task)
  try {
    return await task
  } finally {
    if (collecting.get(promptId) === task) collecting.delete(promptId)
  }
}

async function collectArtifactsOnce(
  client: ComfyClient,
  promptId: string,
  entry: HistoryEntry,
  context: PendingContext,
  options: { budgetMs?: number | undefined; signal?: AbortSignal | undefined } = {},
): Promise<RunOutcome> {
  const all = fileRefsOf(entry.outputs, context.workflow)
  const { refs, dropped: droppedIntermediate, skippedPreview } = pickArtifacts(all)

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
  let dirNames: string[] = []
  try {
    dirNames = fs.readdirSync(context.outputDir)
  } catch {
    dirNames = []
  }
  // 惰性 + 单次收集内缓存：首次收图（目录里没有同名文件）完全不读任何 sidecar
  let cachedSidecars: ParsedSidecarSummary[] | undefined
  const getSidecars = (): ParsedSidecarSummary[] => {
    cachedSidecars ??= loadOutputSidecars(context.outputDir, dirNames)
    return cachedSidecars
  }
  const artifacts: Artifact[] = []
  const unreadable: string[] = []
  const fresh = new Set<string>()
  const sourceByPath = new Map<string, { nodeId: string; subfolder: string; type: string; filename: string }>()
  const budgetDeadline = options.budgetMs === undefined ? undefined : Date.now() + Math.max(0, options.budgetMs)
  let budgetExhausted = false
  let lastTimeoutError: unknown
  const isCancelled = (): boolean => options.signal?.aborted === true

  for (const ref of refs) {
    if (isCancelled()) throw new RunError('cancelled', '已取消。')
    const reused = collectedBefore(context.outputDir, ref.filename, promptId, ref, dirNames, getSidecars)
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
      if (codeOf(error) === 'output_timeout') {
        lastTimeoutError = error
        if (budgetDeadline !== undefined) budgetExhausted = true
      }
      unreadable.push(`${ref.filename}（${error instanceof Error ? error.message : String(error)}）`)
      continue
    }
    const target = targetFor(context.outputDir, ref.filename)
    fs.writeFileSync(target, bytes)
    dirNames.push(path.basename(target))
    fresh.add(target)
    sourceByPath.set(target, {
      nodeId: ref.nodeId,
      subfolder: ref.subfolder,
      type: ref.type,
      filename: ref.filename,
    })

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
  const metadataPath = context.writeMetadata
    ? writePrimarySidecar({
      artifacts,
      fresh,
      promptId,
      workflowId: context.workflowId,
      workflowHash: context.workflowHash,
      effective: context.effective,
      ...(context.tags === undefined ? {} : { tags: context.tags }),
      durationMs,
      sourceUrl: client.baseUrl,
      sourceByPath,
      notes,
    })
    : undefined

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
