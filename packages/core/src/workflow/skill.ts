import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { ensureDir } from '../foundation/paths.js'
import { getProcessSlot } from '../foundation/process-state.js'

/** 单个工作流 Skill 的体积上限（16 KB）。 */
export const SKILL_MAX_BYTES = 16 * 1024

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
  summary: string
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
  summary: string
  bytes: number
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

/** 提取首行摘要（去 Markdown 标题/引用/列表前缀，按码位截断至 80 字）。 */
export function extractSkillSummary(raw: string): string {
  const normalized = normalizeSkillContent(raw)
  for (const line of normalized.split('\n')) {
    const cleaned = line
      .trim()
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s*/, '')
      .replace(/^[-*+]\s+/, '')
      .trim()
    if (cleaned === '') continue
    const cps = [...cleaned]
    return cps.length <= 80 ? cleaned : `${cps.slice(0, 80).join('')}…`
  }
  return ''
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
    summary: extractSkillSummary(content),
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
        ? { skillHash: '', summary: '', bytes: 0, cleared: false }
        : { skillHash: existing.hash, summary: existing.summary, bytes: existing.bytes, cleared: false }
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
    return { skillHash: '', summary: '', bytes: 0, cleared: true }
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
    summary: extractSkillSummary(finalContent),
    bytes,
    cleared: false,
  }
}

export type SkillGateCheckResult =
  | { allowed: true }
  | {
    allowed: false
    code: 'workflow_skill_unread'
    workflowId: string
    skillHash?: string
    message: string
  }

/**
 * 工作流级 Skill 必读门禁：按会话记录已 inspect 的 `skillHash`。
 * 默认实例通过 `getProcessSlot('cwb.skillReadGate')` 在 13 条 esbuild bundle 间共享。
 */
export class SkillReadGate {
  private readonly sessions = new Map<string, Map<string, string>>()
  private readonly maxSessions: number

  constructor(maxSessions = SKILL_GATE_MAX_SESSIONS) {
    this.maxSessions = Math.max(1, maxSessions)
  }

  private normalizeSession(sessionId?: string): string {
    return sessionId !== undefined && sessionId.trim() !== '' ? sessionId.trim() : DEFAULT_SESSION_KEY
  }

  private markerOf(currentHash?: string): string {
    return currentHash !== undefined && currentHash !== '' ? currentHash : NO_SKILL_MARKER
  }

  private touchSession(key: string): Map<string, string> {
    let bag = this.sessions.get(key)
    if (bag !== undefined) {
      this.sessions.delete(key)
      this.sessions.set(key, bag)
      return bag
    }
    bag = new Map<string, string>()
    this.sessions.set(key, bag)
    while (this.sessions.size > this.maxSessions) {
      const oldest = this.sessions.keys().next().value
      if (oldest === undefined) break
      this.sessions.delete(oldest)
    }
    return bag
  }

  /** 标记当前会话已阅读某工作流的最新 Skill。 */
  markRead(sessionId: string | undefined, workflowId: string, currentHash?: string): void {
    const key = this.normalizeSession(sessionId)
    const bag = this.touchSession(key)
    bag.set(workflowId, this.markerOf(currentHash))
  }

  /** 校验当前会话在运行前是否已读取过最新 Skill。 */
  check(input: {
    mode: WorkflowSkillGateMode
    sessionId?: string
    workflowId: string
    currentHash?: string
  }): SkillGateCheckResult {
    if (input.mode === 'off') return { allowed: true }
    const hasSkill = input.currentHash !== undefined && input.currentHash !== ''
    if (input.mode === 'with-skill' && !hasSkill) return { allowed: true }

    const key = this.normalizeSession(input.sessionId)
    const bag = this.sessions.get(key)
    const expected = this.markerOf(input.currentHash)
    if (bag?.get(input.workflowId) === expected) {
      this.touchSession(key)
      return { allowed: true }
    }

    return {
      allowed: false,
      code: 'workflow_skill_unread',
      workflowId: input.workflowId,
      ...(hasSkill ? { skillHash: input.currentHash } : {}),
      message: hasSkill
        ? `工作流 ${input.workflowId} 附有专属使用经验（Skill hash ${input.currentHash}），当前会话尚未读取或内容已更新。请先调用 comfyui_workflow({ workflowId: "${input.workflowId}" }) 阅读后再执行。`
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
