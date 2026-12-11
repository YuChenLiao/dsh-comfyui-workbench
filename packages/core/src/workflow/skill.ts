import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { ensureDir } from '../foundation/paths.js'
import { getProcessSlot } from '../foundation/process-state.js'

/** 单个工作流 Skill 的体积上限（16 KB）。 */
export const SKILL_MAX_BYTES = 16 * 1024

/** 单个工作流 Skill 的软预警上限（4 KB）：超出仍允许写入，但提示模型合并精简。 */
export const SKILL_SOFT_WARN_BYTES = 4 * 1024

/** 阅读门禁保留的最大会话数（LRU 淘汰）。 */
export const SKILL_GATE_MAX_SESSIONS = 500

const NO_SKILL_MARKER = '__none__'
const DEFAULT_SESSION_KEY = '__default__'

/** Skill 必读门禁策略。 */
export type WorkflowSkillGateMode = 'with-skill' | 'always' | 'off'

/** 解析后的工作流 Skill。 */
export interface WorkflowSkill {
  content: string
  hash: string
  /** 上下文自证凭证（仅 inspect/edit 返回，不从未读拦截与列表泄露）。 */
  ack: string
  summary: string
  /** 跳过空洞标题后的实质性要点摘要（供 list 阶段快速筛选）。 */
  highlights: string
  bytes: number
}

/** 写入工作流 Skill 的选项。 */
export interface WriteWorkflowSkillOptions {
  mode?: 'replace' | 'append'
  expectSkillHash?: string
  /** 默认替换已有非空 Skill 时强制校验 expectSkillHash；面板直改等用户显式操作可关闭。 */
  requireExpectHashWhenReplacing?: boolean
}

/** 写入结果。 */
export interface WriteWorkflowSkillResult {
  skillHash: string
  skillAck: string
  summary: string
  highlights: string
  bytes: number
  overSoftLimit: boolean
  cleared: boolean
}

/** `expectSkillHash` 缺失或不一致。 */
export class WorkflowSkillHashError extends Error {
  readonly code = 'skill_hash_mismatch'
  readonly currentSkillHash: string

  constructor(message: string, currentSkillHash: string) {
    super(message)
    this.name = 'WorkflowSkillHashError'
    this.currentSkillHash = currentSkillHash
  }
}

/** Skill 超过 16 KB 上限。 */
export class WorkflowSkillTooLargeError extends Error {
  readonly code = 'skill_too_large'
  readonly bytes: number

  constructor(bytes: number) {
    super(`工作流 Skill 不能超过 ${SKILL_MAX_BYTES} 字节（16 KB），当前 ${bytes} 字节。请精简经验条目。`)
    this.name = 'WorkflowSkillTooLargeError'
    this.bytes = bytes
  }
}

function isSafeId(id: string): boolean {
  if (id === '' || id === '.' || id === '..' || id.startsWith('.')) return false
  return /[/\\\u0000-\u001f]/.test(id) === false
}

/** `<id>.skill.md` 的磁盘路径。 */
export function skillPathOf(dir: string, id: string): string {
  return path.join(dir, `${id}.skill.md`)
}

function normalizeSkillContent(raw: string): string {
  return raw.replace(/\r\n/g, '\n')
}

/** 计算工作流 Skill 的 12 位短哈希（仅空白视作无 Skill，返回空串）。 */
export function skillHashOf(raw: string): string {
  const normalized = normalizeSkillContent(raw)
  if (normalized.trim() === '') return ''
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 12)
}

/**
 * 计算工作流 Skill 的上下文自证凭证（12 位 hex）。
 *
 * 与 `skillHash` 隔离：仅在读取全文（`inspect`）或写入（`workflow_edit`）时返回，
 * 不在 `list` 或 `workflow_skill_unread` 拦截报错中暴露，从而既能证明模型上下文中
 * 确实持有该份 Skill，又可抵抗服务重启与 LRU 淘汰。
 */
export function skillAckOf(workflowId: string, raw: string): string {
  const normalized = normalizeSkillContent(raw)
  if (normalized.trim() === '') return ''
  return crypto
    .createHash('sha256')
    .update(`cwb-skill-ack:v1:${workflowId}\n${normalized}`, 'utf8')
    .digest('hex')
    .slice(0, 12)
}

function truncateCodePoints(text: string, maxChars: number): string {
  const cps = [...text]
  return cps.length <= maxChars ? text : `${cps.slice(0, maxChars).join('')}…`
}

function parseFrontmatter(normalized: string): { summary?: string; body: string } {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized)
  if (match === null) return { body: normalized }
  const yamlBlock = match[1] ?? ''
  const body = normalized.slice(match[0].length)
  for (const line of yamlBlock.split('\n')) {
    const m = /^summary\s*:\s*(.+)$/.exec(line.trim())
    if (m === null) continue
    const val = m[1]!.trim().replace(/^(['"])(.*)\1$/, '$2').trim()
    if (val !== '') return { summary: val, body }
  }
  return { body }
}

/** 提取首行摘要（优先 frontmatter summary，否则去 Markdown 前缀按码位截断至 80 字）。 */
export function extractSkillSummary(raw: string): string {
  const normalized = normalizeSkillContent(raw)
  const fm = parseFrontmatter(normalized)
  if (fm.summary !== undefined) return truncateCodePoints(fm.summary, 80)
  for (const line of fm.body.split('\n')) {
    const cleaned = line
      .trim()
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s*/, '')
      .replace(/^[-*+]\s+/, '')
      .trim()
    if (cleaned === '') continue
    return truncateCodePoints(cleaned, 80)
  }
  return ''
}

/**
 * 提取实质性要点摘要（跳过纯 `#` 标题行，最多拼合前 3 条规则并截断至 `maxChars`）。
 *
 * 供工作流 `list` 视图补充给模型，避免首行仅写了 `# 经验` 时需要盲目 `inspect`。
 */
export function extractSkillHighlights(raw: string, maxChars = 160): string {
  const normalized = normalizeSkillContent(raw)
  const fm = parseFrontmatter(normalized)
  if (fm.summary !== undefined) return truncateCodePoints(fm.summary, maxChars)
  const parts: string[] = []
  let len = 0
  for (const line of fm.body.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '' || /^#{1,6}\s+/.test(trimmed) || /^[-*_]{3,}$/.test(trimmed) || /^```/.test(trimmed)) {
      continue
    }
    const cleaned = trimmed
      .replace(/^>\s*/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .trim()
    if (cleaned === '') continue
    parts.push(cleaned)
    len += [...cleaned].length
    if (parts.length >= 3 || len >= maxChars) break
  }
  if (parts.length === 0) return ''
  return truncateCodePoints(parts.join('；'), maxChars)
}

/** 读取工作流 Skill（不存在或纯空白时返回 undefined）。 */
export function readWorkflowSkill(dir: string, id: string): WorkflowSkill | undefined {
  if (!isSafeId(id)) return undefined
  let raw: string
  try {
    raw = fs.readFileSync(skillPathOf(dir, id), 'utf8')
  } catch {
    return undefined
  }
  const content = normalizeSkillContent(raw)
  if (content.trim() === '') return undefined
  return {
    content,
    hash: skillHashOf(content),
    ack: skillAckOf(id, content),
    summary: extractSkillSummary(content),
    highlights: extractSkillHighlights(content),
    bytes: Buffer.byteLength(content, 'utf8'),
  }
}

/** 原子写入 `<id>.skill.md`（支持 replace / append 与 expectSkillHash 乐观锁）。 */
export function writeWorkflowSkill(
  dir: string,
  id: string,
  rawContent: string,
  options: WriteWorkflowSkillOptions = {},
): WriteWorkflowSkillResult {
  if (!isSafeId(id)) {
    throw new Error(`非法工作流 id：${id}`)
  }
  const mode = options.mode ?? 'replace'
  const existing = readWorkflowSkill(dir, id)
  const incoming = normalizeSkillContent(rawContent)

  let nextContent: string
  if (mode === 'append') {
    if (options.expectSkillHash !== undefined && existing !== undefined && options.expectSkillHash.trim() !== existing.hash) {
      throw new WorkflowSkillHashError(
        `工作流 ${id} 的 Skill 已被更新（当前 ${existing.hash}，你传的是 ${options.expectSkillHash.trim()}）。请先 inspect 再追加。`,
        existing.hash,
      )
    }
    if (incoming.trim() === '') {
      return existing === undefined
        ? { skillHash: '', skillAck: '', summary: '', highlights: '', bytes: 0, overSoftLimit: false, cleared: false }
        : {
          skillHash: existing.hash,
          skillAck: existing.ack,
          summary: existing.summary,
          highlights: existing.highlights,
          bytes: existing.bytes,
          overSoftLimit: existing.bytes > SKILL_SOFT_WARN_BYTES,
          cleared: false,
        }
    }
    nextContent = existing === undefined
      ? incoming
      : `${existing.content.trimEnd()}\n\n${incoming.trimStart()}`
  } else {
    const requireExpect = options.requireExpectHashWhenReplacing !== false
    if (existing !== undefined && requireExpect) {
      const expected = options.expectSkillHash?.trim() ?? ''
      if (expected === '') {
        throw new WorkflowSkillHashError(
          `覆盖已有工作流 Skill 必须传 expectSkillHash（先用 comfyui_workflow inspect 获取 skillHash「${existing.hash}」），或使用 skillMode: "append"。`,
          existing.hash,
        )
      }
      if (expected !== existing.hash) {
        throw new WorkflowSkillHashError(
          `工作流 ${id} 的 Skill 已被改动（当前 ${existing.hash}，你读到的是 ${expected}）。请重新 inspect 后再覆盖。`,
          existing.hash,
        )
      }
    }
    nextContent = incoming
  }

  const file = skillPathOf(dir, id)
  if (nextContent.trim() === '') {
    try {
      fs.unlinkSync(file)
    } catch {
      // 本来就不存在
    }
    return { skillHash: '', skillAck: '', summary: '', highlights: '', bytes: 0, overSoftLimit: false, cleared: true }
  }

  const finalContent = nextContent.endsWith('\n') ? nextContent : `${nextContent}\n`
  const bytes = Buffer.byteLength(finalContent, 'utf8')
  if (bytes > SKILL_MAX_BYTES) {
    throw new WorkflowSkillTooLargeError(bytes)
  }

  ensureDir(dir)
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`
  fs.writeFileSync(tmp, finalContent, 'utf8')
  fs.renameSync(tmp, file)

  return {
    skillHash: skillHashOf(finalContent),
    skillAck: skillAckOf(id, finalContent),
    summary: extractSkillSummary(finalContent),
    highlights: extractSkillHighlights(finalContent),
    bytes,
    overSoftLimit: bytes > SKILL_SOFT_WARN_BYTES,
    cleared: false,
  }
}

export type SkillGateBlockReason = 'unread' | 'stale_ack' | 'context_compacted' | 'missing_session_id'

export type SkillGateCheckResult =
  | { allowed: true }
  | {
    allowed: false
    code: 'workflow_skill_unread'
    reason: SkillGateBlockReason
    workflowId: string
    skillHash?: string
    message: string
  }

interface SessionReadState {
  workflows: Map<string, string>
  epoch?: string
}

/**
 * 工作流级 Skill 必读门禁：按会话记录已 inspect 的 `skillHash`，并支持 `skillAck` 上下文自证与 `contextEpoch` 压缩失效。
 * 默认实例通过 `getProcessSlot('cwb.skillReadGate')` 在 13 条 esbuild bundle 间共享。
 */
export class SkillReadGate {
  private readonly sessions = new Map<string, SessionReadState>()
  private readonly maxSessions: number

  constructor(maxSessions = SKILL_GATE_MAX_SESSIONS) {
    this.maxSessions = Math.max(1, maxSessions)
  }

  private hasSessionId(sessionId?: string): sessionId is string {
    return sessionId !== undefined && sessionId.trim() !== ''
  }

  private normalizeSession(sessionId?: string): string {
    return this.hasSessionId(sessionId) ? sessionId.trim() : DEFAULT_SESSION_KEY
  }

  private normalizeEpoch(epoch?: string | number): string | undefined {
    if (epoch === undefined) return undefined
    const text = String(epoch).trim()
    return text === '' ? undefined : text
  }

  private markerOf(currentHash?: string): string {
    return currentHash !== undefined && currentHash !== '' ? currentHash : NO_SKILL_MARKER
  }

  private touchSession(key: string): SessionReadState {
    let state = this.sessions.get(key)
    if (state !== undefined) {
      this.sessions.delete(key)
      this.sessions.set(key, state)
      return state
    }
    state = { workflows: new Map<string, string>() }
    this.sessions.set(key, state)
    while (this.sessions.size > this.maxSessions) {
      const oldest = this.sessions.keys().next().value
      if (oldest === undefined) break
      this.sessions.delete(oldest)
    }
    return state
  }

  /**
   * 标记当前会话已阅读某工作流的最新 Skill。
   *
   * 仅当具备有效 `sessionId`（或目标工作流无 Skill 且需适配 `always` 模式）时才写入内存缓存，
   * 避免无 `sessionId` 的多调用方通过 `__default__` 互相穿透。
   */
  markRead(
    sessionId: string | undefined,
    workflowId: string,
    currentHash?: string,
    contextEpoch?: string | number,
  ): void {
    const hasSkill = currentHash !== undefined && currentHash !== ''
    if (!this.hasSessionId(sessionId) && hasSkill) return

    const key = this.normalizeSession(sessionId)
    const state = this.touchSession(key)
    const nextEpoch = this.normalizeEpoch(contextEpoch)
    if (nextEpoch !== undefined) {
      if (state.epoch !== undefined && state.epoch !== nextEpoch) {
        state.workflows.clear()
      }
      state.epoch = nextEpoch
    }
    state.workflows.set(workflowId, this.markerOf(currentHash))
  }

  /** 只读检查当前会话是否已读（不改变 LRU 顺序与缓存状态，供 compose / rerun 轻量提示用）。 */
  hasRead(input: {
    sessionId?: string
    contextEpoch?: string | number
    workflowId: string
    currentHash?: string
  }): boolean {
    const hasSkill = input.currentHash !== undefined && input.currentHash !== ''
    if (!this.hasSessionId(input.sessionId) && hasSkill) return false
    const key = this.normalizeSession(input.sessionId)
    const state = this.sessions.get(key)
    if (state === undefined) return false
    const nextEpoch = this.normalizeEpoch(input.contextEpoch)
    if (nextEpoch !== undefined && state.epoch !== undefined && state.epoch !== nextEpoch) return false
    return state.workflows.get(input.workflowId) === this.markerOf(input.currentHash)
  }

  /** 校验当前会话在运行前是否已读取过最新 Skill（或提供了匹配的上下文 `skillAck` 自证凭证）。 */
  check(input: {
    mode: WorkflowSkillGateMode
    sessionId?: string
    contextEpoch?: string | number
    workflowId: string
    currentHash?: string
    ack?: string
    expectedAck?: string
  }): SkillGateCheckResult {
    if (input.mode === 'off') return { allowed: true }
    const hasSkill = input.currentHash !== undefined && input.currentHash !== ''
    if (input.mode === 'with-skill' && !hasSkill) return { allowed: true }

    const providedAck = input.ack?.trim() ?? ''
    if (hasSkill && providedAck !== '') {
      if (input.expectedAck !== undefined && input.expectedAck !== '' && providedAck === input.expectedAck) {
        // 上下文自证通过：若具备 sessionId 则顺手自愈进程缓存（抵抗服务重启或 LRU 淘汰）
        this.markRead(input.sessionId, input.workflowId, input.currentHash, input.contextEpoch)
        return { allowed: true }
      }
      return {
        allowed: false,
        code: 'workflow_skill_unread',
        reason: 'stale_ack',
        workflowId: input.workflowId,
        skillHash: input.currentHash,
        message:
          `工作流 ${input.workflowId} 的 Skill 凭证（workflow.skillAck）已过期或不匹配（最新 Skill hash ${input.currentHash}）。`
          + `请先调用 comfyui_workflow({ workflowId: "${input.workflowId}", section: "skill" }) 轻量重读最新经验后再执行。`,
      }
    }

    if (!this.hasSessionId(input.sessionId) && hasSkill) {
      return {
        allowed: false,
        code: 'workflow_skill_unread',
        reason: 'missing_session_id',
        workflowId: input.workflowId,
        skillHash: input.currentHash,
        message:
          `工作流 ${input.workflowId} 附有专属使用经验（Skill hash ${input.currentHash}），且当前运行上下文缺少会话标识。`
          + `请先调用 comfyui_workflow({ workflowId: "${input.workflowId}", section: "skill" }) 获取经验与 skillAck，再在 workflow.skillAck 中传入该凭证。`,
      }
    }

    const key = this.normalizeSession(input.sessionId)
    const state = this.sessions.get(key)
    const nextEpoch = this.normalizeEpoch(input.contextEpoch)
    if (state !== undefined && nextEpoch !== undefined && state.epoch !== undefined && state.epoch !== nextEpoch) {
      state.workflows.clear()
      state.epoch = nextEpoch
      return {
        allowed: false,
        code: 'workflow_skill_unread',
        reason: 'context_compacted',
        workflowId: input.workflowId,
        ...(hasSkill ? { skillHash: input.currentHash } : {}),
        message: hasSkill
          ? `检测到会话上下文已压缩或重置，为避免遗忘工作流 ${input.workflowId} 的使用禁忌，请先调用 comfyui_workflow({ workflowId: "${input.workflowId}", section: "skill" }) 轻量复核经验后再执行。`
          : `检测到会话上下文已压缩或重置，请先调用 comfyui_workflow({ workflowId: "${input.workflowId}", section: "surface" }) 复核槽位后再执行。`,
      }
    }

    const expected = this.markerOf(input.currentHash)
    if (state?.workflows.get(input.workflowId) === expected) {
      this.touchSession(key)
      return { allowed: true }
    }

    return {
      allowed: false,
      code: 'workflow_skill_unread',
      reason: 'unread',
      workflowId: input.workflowId,
      ...(hasSkill ? { skillHash: input.currentHash } : {}),
      message: hasSkill
        ? `工作流 ${input.workflowId} 附有专属使用经验（Skill hash ${input.currentHash}），当前会话尚未读取或内容已更新。请先调用 comfyui_workflow({ workflowId: "${input.workflowId}" }) 阅读后再执行（若已看过槽位只需补读经验，可传 section: "skill"）。`
        : `当前启用了强制先读再跑策略（workflowSkillGate=always），请先调用 comfyui_workflow({ workflowId: "${input.workflowId}" }) 查看槽位与说明后再执行。`,
    }
  }

  /** 清除所有会话记录（供单测使用）。 */
  clear(): void {
    this.sessions.clear()
  }
}

/** 返回跨 esbuild bundle 共享的进程级 SkillReadGate 单例。 */
export function getSharedSkillReadGate(): SkillReadGate {
  return getProcessSlot('cwb.skillReadGate', () => new SkillReadGate())
}
