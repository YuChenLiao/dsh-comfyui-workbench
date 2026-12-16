import {
  bindTargetsOf,
  getSharedSkillReadGate,
  hashWorkflow,
  matchesBind,
  readEntry,
  WorkflowSkillHashError,
  WorkflowSkillTooLargeError,
  writeMeta,
  writeSchema,
  writeWorkflow,
  writeWorkflowSkill,
} from '../workflow/index.js'
import type { ApiWorkflow, IOSlot, ModelRef, VarType, WorkflowMeta, WorkflowSchema } from '../workflow/types.js'
import { asRecord, asString } from './types.js'
import type { Override, ToolDeps, ToolSpec } from './types.js'

const VALID_VAR_TYPES = new Set<VarType>(['string', 'number', 'boolean', 'enum', 'image', 'mask', 'audio'])
const VALID_MODEL_KINDS = new Set<ModelRef['kind']>(['checkpoint', 'diffusion', 'lora', 'vae', 'upscale', 'other'])

/** 一个 input 是否被工作流的变量控制。 */
function boundSlot(slots: readonly IOSlot[], nodeId: string, input: string): IOSlot | undefined {
  const bind = `${nodeId}.inputs.${input}`
  return slots.find(slot => matchesBind(slot.bind, bind))
}

function isLinkValue(value: unknown): boolean {
  return Array.isArray(value) && value.length === 2 && typeof value[1] === 'number'
}

function sanitizeSchemaUpdate(
  raw: Record<string, unknown>,
  workflow: ApiWorkflow,
  prev: WorkflowSchema | undefined,
  workflowHash: string,
): WorkflowSchema {
  const next: WorkflowSchema = {
    ...(prev ?? {}),
    workflowHash,
  }
  if (typeof raw.title === 'string') next.title = raw.title
  if (typeof raw.description === 'string') next.description = raw.description
  if (Array.isArray(raw.internalInputs)) {
    next.internalInputs = raw.internalInputs.filter((s): s is string => typeof s === 'string' && s.trim() !== '')
  }
  if (Array.isArray(raw.models)) {
    const models: Array<Partial<ModelRef> & { name: string }> = []
    for (const item of raw.models) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
      const rec = item as Record<string, unknown>
      const name = typeof rec.name === 'string' ? rec.name.trim() : ''
      if (name === '') throw new Error('schema.models 每项都需要非空 name。')
      const kind = typeof rec.kind === 'string' && VALID_MODEL_KINDS.has(rec.kind as ModelRef['kind'])
        ? (rec.kind as ModelRef['kind'])
        : undefined
      models.push({
        name,
        ...(kind === undefined ? {} : { kind }),
        ...(typeof rec.nodeId === 'string' ? { nodeId: rec.nodeId } : {}),
        ...(typeof rec.primary === 'boolean' ? { primary: rec.primary } : {}),
      })
    }
    next.models = models
  }
  if (Array.isArray(raw.vars)) {
    const vars: Array<Partial<IOSlot> & { name: string }> = []
    for (const item of raw.vars) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
      const rec = item as Record<string, unknown>
      const name = typeof rec.name === 'string' ? rec.name.trim() : ''
      if (name === '') throw new Error('schema.vars 每项都需要非空 name。')
      let bind: string | string[] | undefined
      if (rec.bind !== undefined) {
        const targets = bindTargetsOf(
          Array.isArray(rec.bind)
            ? rec.bind.filter((v): v is string => typeof v === 'string')
            : typeof rec.bind === 'string'
              ? rec.bind
              : undefined,
        )
        if (targets.length === 0) throw new Error(`schema.vars.${name}.bind 不能为空。`)
        for (const target of targets) {
          const parts = target.split('.')
          if (parts.length !== 3 || parts[1] !== 'inputs') {
            throw new Error(`无效的 bind 路径「${target}」（期望 <nodeId>.inputs.<key>）。`)
          }
          const node = workflow[parts[0]!]
          if (node === undefined) throw new Error(`bind 指向不存在的节点：${parts[0]}`)
          if (!(parts[2]! in node.inputs)) throw new Error(`节点 ${parts[0]} 没有输入 ${parts[2]}`)
          if (isLinkValue(node.inputs[parts[2]!])) {
            throw new Error(`${target} 是上游连线，不能作为可编辑变量 bind。`)
          }
        }
        bind = Array.isArray(rec.bind) ? targets : targets[0]
      }
      if (rec.type !== undefined && (typeof rec.type !== 'string' || !VALID_VAR_TYPES.has(rec.type as VarType))) {
        throw new Error(`schema.vars.${name}.type 无效：${String(rec.type)}`)
      }
      if (rec.group !== undefined && rec.group !== 'basic' && rec.group !== 'advanced') {
        throw new Error(`schema.vars.${name}.group 只能是 basic / advanced`)
      }
      vars.push({
        name,
        ...(bind === undefined ? {} : { bind }),
        ...(typeof rec.label === 'string' ? { label: rec.label } : {}),
        ...(typeof rec.type === 'string' ? { type: rec.type as VarType } : {}),
        ...(typeof rec.required === 'boolean' ? { required: rec.required } : {}),
        ...(rec.default !== undefined && (typeof rec.default === 'string' || typeof rec.default === 'number' || typeof rec.default === 'boolean')
          ? { default: rec.default }
          : {}),
        ...(typeof rec.min === 'number' && Number.isFinite(rec.min) ? { min: rec.min } : {}),
        ...(typeof rec.max === 'number' && Number.isFinite(rec.max) ? { max: rec.max } : {}),
        ...(typeof rec.step === 'number' && Number.isFinite(rec.step) ? { step: rec.step } : {}),
        ...(Array.isArray(rec.options) ? { options: rec.options.filter((v): v is string => typeof v === 'string') } : {}),
        ...(rec.group === 'basic' || rec.group === 'advanced' ? { group: rec.group } : {}),
        ...(typeof rec.hint === 'string' ? { hint: rec.hint } : {}),
        ...(typeof rec.secret === 'boolean' ? { secret: rec.secret } : {}),
      })
    }
    next.vars = vars
  }
  return next
}

/** 按槽位类型校验值。 */
function coerce(slot: IOSlot | undefined, value: unknown): string | number | boolean {
  if (slot === undefined) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
    throw new Error('值只能是字符串、数字或布尔。')
  }
  if (slot.type === 'number') {
    const n = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(n)) throw new Error(`${slot.name} 需要数字。`)
    return n
  }
  if (slot.type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${slot.name} 需要 true / false。`)
    return value
  }
  if (slot.type === 'enum') {
    const text = String(value)
    if (slot.options !== undefined && slot.options.length > 0 && !slot.options.includes(text)) {
      throw new Error(`${slot.name} 只接受：${slot.options.join(' / ')}。`)
    }
    return text
  }
  return typeof value === 'string' ? value : String(value)
}

/**
 * `comfyui_workflow_edit`：改说明、调参数。
 *
 * 两个关键边界（见设计 §3.10）：
 *   - `patches` 默认只作用于**下一次运行**，模板文件不动 —— 模型随手调个 seed，
 *     一旦写进模板，用户之后每张图都被固定住且完全无感。
 *   - `persist: true` 必须带 `expectHash`：模板在读取之后被改过就拒绝写入。
 *
 * @param deps - 依赖。
 */
export function workflowEditTool(deps: ToolDeps): ToolSpec {
  return {
    name: 'comfyui_workflow_edit',
    description:
      '维护工作流模板的四个受控面：用途备注（notes → <id>.meta.json）、节点参数（patches，默认只影响下一次运行，传 persist=true + expectHash 才写回模板）、'
      + '固化输入输出声明（schema → <id>.schema.json，须带 expectHash）以及工作流专属经验（skill → <id>.skill.md，支持 replace/append 与 expectSkillHash 乐观锁）。'
      + '**一次性的参数不要用这个** —— 直接用 `comfyui_run` 的 vars；被变量控制（bind）的参数不能直接 patch，应先改那个变量。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['workflowId'],
      properties: {
        workflowId: { type: 'string' },
        notes: {
          type: 'object',
          description: '用途备注：title / description / tags。写进 <id>.meta.json，用户与模型都可改。',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
        },
        patches: {
          type: 'array',
          description: '节点参数修改',
          items: {
            type: 'object',
            required: ['nodeId', 'input', 'value'],
            properties: {
              nodeId: { type: 'string' },
              input: { type: 'string' },
              value: { type: ['string', 'number', 'boolean'] },
            },
          },
        },
        persist: { type: 'boolean', description: 'true 才写回模板（默认 false）' },
        expectHash: { type: 'string', description: 'persist=true 或写 schema 时必填：读取时拿到的 workflowHash' },
        skill: {
          type: 'string',
          description:
            '工作流专属使用经验（Markdown，硬上限 16 KB，建议控制在 4 KB 内），落盘到 <id>.skill.md。'
            + '推荐顶部写硬约束红线（参数范围/触发词/禁忌，可选 YAML frontmatter summary），下方放调参心得；'
            + '避免流水账式 append，条目变长时请用 replace 合并去重。空串表示清空（append 除外）。',
        },
        skillMode: {
          type: 'string',
          enum: ['replace', 'append'],
          description: '写 skill 的模式：replace（默认，整体替换；覆盖已有非空 Skill 须带 expectSkillHash）| append（在末尾追加一条经验）。',
        },
        expectSkillHash: {
          type: 'string',
          description: '当前 <id>.skill.md 的 skillHash（替换已有非空 Skill 时必填，防多人/多会话覆盖冲突）。',
        },
        schema: {
          type: 'object',
          description: '受控更新 <id>.schema.json（绑定 workflowHash 防漂移；需传 expectHash）。',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            internalInputs: { type: 'array', items: { type: 'string' } },
            vars: {
              type: 'array',
              items: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  bind: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
                  label: { type: 'string' },
                  type: { type: 'string', enum: ['string', 'number', 'boolean', 'enum', 'image', 'mask', 'audio'] },
                  required: { type: 'boolean' },
                  default: { type: ['string', 'number', 'boolean'] },
                  min: { type: 'number' },
                  max: { type: 'number' },
                  step: { type: 'number' },
                  options: { type: 'array', items: { type: 'string' } },
                  group: { type: 'string', enum: ['basic', 'advanced'] },
                  hint: { type: 'string' },
                  secret: { type: 'boolean' },
                },
              },
            },
            models: {
              type: 'array',
              items: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  kind: { type: 'string', enum: ['checkpoint', 'diffusion', 'lora', 'vae', 'upscale', 'other'] },
                  nodeId: { type: 'string' },
                  primary: { type: 'boolean' },
                },
              },
            },
          },
        },
      },
    },
    outputSchema: { type: 'object', additionalProperties: true },
    async execute(args, exec) {
      const workflowId = asString(args.workflowId).trim()
      if (workflowId === '') return { ok: false, message: '需要 workflowId。' }

      const entry = deps.driver !== undefined
        ? deps.driver.workflows.get(workflowId)
        : readEntry(deps.workflowsDir, workflowId)
      if (entry === undefined) return { ok: false, message: `没有这个工作流：${workflowId}。` }

      const changed: Array<{ nodeId: string; input: string; before: unknown; after: unknown }> = []
      const notes = asRecord(args.notes)
      const schemaRaw = asRecord(args.schema)
      const hasSchemaUpdate = Object.keys(schemaRaw).length > 0
      const patchesRaw = Array.isArray(args.patches) ? args.patches : []
      const persist = args.persist === true
      const expectHash = asString(args.expectHash).trim()

      // ── 先验 hash（防写入竞态/漂移：persist=true 或 schema 更新都要对得上当前 workflowHash） ──
      if ((persist && patchesRaw.length > 0) || hasSchemaUpdate) {
        if (expectHash === '') {
          return { ok: false, message: 'persist=true 或修改 schema 需要 expectHash（读取时拿到的 workflowHash）。' }
        }
        if (expectHash !== entry.surface.workflowHash) {
          return {
            ok: false,
            code: 'hash_mismatch',
            message: `模板已被改动（当前 ${entry.surface.workflowHash.slice(0, 8)}，你读到的是 ${expectHash.slice(0, 8)}）。`,
            hint: '重新 inspect 一次拿到新 hash，再决定是否覆盖。',
            currentHash: entry.surface.workflowHash,
          }
        }
      }

      // ── 备注 ──
      if (Object.keys(notes).length > 0) {
        if (deps.driver !== undefined) {
          deps.driver.workflows.updateMeta(workflowId, {
            ...(typeof notes.title === 'string' ? { title: notes.title } : {}),
            ...(typeof notes.description === 'string' ? { description: notes.description } : {}),
            ...(Array.isArray(notes.tags)
              ? { tags: notes.tags.filter((tag): tag is string => typeof tag === 'string') }
              : {}),
          }, { updatedBy: 'agent' })
        } else {
          // **必须先摊开已有的 meta**：这份文件里还住着 `enabled` 与 `presets`，
          // 从零重建的话，"改一句备注"会把它们静默抹掉 —— 面板那侧的
          // `handleWorkflowUpdate` 一直是摊开的，两条写入路径不能语义相反。
          const next: WorkflowMeta = {
            ...(entry.meta ?? {}),
            ...(typeof notes.title === 'string' ? { title: notes.title } : {}),
            ...(typeof notes.description === 'string' ? { description: notes.description } : {}),
            ...(Array.isArray(notes.tags)
              ? { tags: notes.tags.filter((tag): tag is string => typeof tag === 'string') }
              : {}),
            updatedBy: 'agent',
          }
          writeMeta(deps.workflowsDir, workflowId, next)
        }
      }

      // ── 参数 ──
      const overrides: Override[] = []
      for (const item of patchesRaw) {
        const patch = item !== null && typeof item === 'object' ? (item as Record<string, unknown>) : {}
        const nodeId = asString(patch.nodeId)
        const input = asString(patch.input)
        if (nodeId === '' || input === '') return { ok: false, message: '每条 patch 都需要 nodeId 与 input。' }

        const node = entry.workflow[nodeId]
        if (node === undefined) {
          return { ok: false, message: `工作流 ${workflowId} 里没有节点 ${nodeId}。`, nodes: Object.keys(entry.workflow) }
        }
        if (!(input in node.inputs)) {
          return { ok: false, message: `节点 ${nodeId} 没有输入 ${input}。`, inputs: Object.keys(node.inputs) }
        }
        const current = node.inputs[input]
        if (Array.isArray(current) && current.length === 2 && typeof current[1] === 'number') {
          return {
            ok: false,
            code: 'param_not_editable',
            message: `${nodeId}.inputs.${input} 是上游连线，改它不会生效。`,
            hint: '沿着连线找到真正持有值的节点，改那一个。',
          }
        }

        const slot = boundSlot(entry.surface.inputs, nodeId, input)
        if (slot !== undefined) {
          return {
            ok: false,
            code: 'param_bound',
            message: `${nodeId}.inputs.${input} 由变量 ${slot.name} 控制，直接改会被变量替换覆盖。`,
            hint: `用 comfyui_run 传 ${slot.name}，而不是 patch 节点。`,
          }
        }

        let value: string | number | boolean
        try {
          value = coerce(slot, patch.value)
        } catch (error) {
          return { ok: false, code: 'param_type', message: error instanceof Error ? error.message : String(error) }
        }

        overrides.push({ nodeId, input, value })
        changed.push({ nodeId, input, before: current, after: value })
      }

      // ── 落盘（可选） ──
      let persisted = false
      let effectiveWorkflow = entry.workflow
      if (persist && overrides.length > 0) {
        const next: ApiWorkflow = structuredClone(entry.workflow)
        for (const patch of overrides) {
          const node = next[patch.nodeId]
          if (node !== undefined) node.inputs[patch.input] = patch.value
        }
        if (deps.driver !== undefined) {
          deps.driver.workflows.updateWorkflow(workflowId, next, expectHash)
        } else {
          writeWorkflow(deps.workflowsDir, workflowId, next)
        }
        effectiveWorkflow = next
        persisted = true
      } else if (overrides.length > 0) {
        // 不落盘：进内存覆盖表，由下一次 run 消费。
        deps.overrides.set(workflowId, overrides)
      }

      // ── 受控写入 <id>.schema.json（绑定 workflowHash） ──
      let schemaUpdated = false
      const effectiveHash = persisted ? hashWorkflow(effectiveWorkflow) : entry.surface.workflowHash
      if (hasSchemaUpdate) {
        let nextSchema: WorkflowSchema
        try {
          nextSchema = sanitizeSchemaUpdate(schemaRaw, effectiveWorkflow, entry.schema, effectiveHash)
        } catch (error) {
          return {
            ok: false,
            code: 'invalid_schema',
            message: error instanceof Error ? error.message : String(error),
          }
        }
        if (deps.driver !== undefined) {
          deps.driver.workflows.updateSchema(workflowId, nextSchema, effectiveHash)
        } else {
          writeSchema(deps.workflowsDir, workflowId, nextSchema)
        }
        schemaUpdated = true
      }

      // ── 写入工作流专属 Skill（<id>.skill.md） ──
      let skillUpdated = false
      let nextSkillHash = entry.skill?.hash ?? ''
      let nextSkillAck = entry.skill?.ack ?? ''
      let nextSkillBytes = entry.skill?.bytes ?? 0
      let overSoftLimit = false
      if (typeof args.skill === 'string') {
        const skillMode = args.skillMode === 'append' ? 'append' : 'replace'
        const expectSkillHash = typeof args.expectSkillHash === 'string' ? args.expectSkillHash.trim() : undefined
        try {
          if (deps.driver?.workflows.updateSkill !== undefined) {
            const res = deps.driver.workflows.updateSkill(workflowId, args.skill, {
              mode: skillMode,
              ...(expectSkillHash === undefined ? {} : { expectSkillHash }),
            })
            nextSkillHash = res.skillHash
            nextSkillAck = res.skillAck
            nextSkillBytes = res.bytes
            overSoftLimit = res.overSoftLimit
          } else {
            const res = writeWorkflowSkill(deps.workflowsDir, workflowId, args.skill, {
              mode: skillMode,
              ...(expectSkillHash === undefined ? {} : { expectSkillHash }),
            })
            nextSkillHash = res.skillHash
            nextSkillAck = res.skillAck
            nextSkillBytes = res.bytes
            overSoftLimit = res.overSoftLimit
          }
          // 刷新本会话已读哈希；其他会话持有的旧 hash 会自动失效并在下次运行前触发重读
          const gate = deps.skillGate ?? getSharedSkillReadGate()
          gate.markRead(exec?.sessionId, workflowId, nextSkillHash, exec?.contextEpoch)
          skillUpdated = true
        } catch (error) {
          if (error instanceof WorkflowSkillHashError) {
            return {
              ok: false,
              code: error.code,
              message: error.message,
              currentSkillHash: error.currentSkillHash,
            }
          }
          if (error instanceof WorkflowSkillTooLargeError) {
            return {
              ok: false,
              code: error.code,
              message: error.message,
              bytes: error.bytes,
            }
          }
          return {
            ok: false,
            code: 'skill_write_failed',
            message: error instanceof Error ? error.message : String(error),
          }
        }
      }

      const softWarning = skillUpdated && overSoftLimit
        ? `当前 Skill 已达 ${(nextSkillBytes / 1024).toFixed(1)} KB（建议 ≤ 4 KB，上限 16 KB）；下次更新请用 skillMode: "replace" 合并精简条目，避免挤占上下文。`
        : undefined

      return {
        ok: true,
        workflowId,
        workflowHash: effectiveHash,
        changed,
        persisted,
        schemaUpdated,
        skillUpdated,
        ...(nextSkillHash === '' ? {} : { skillHash: nextSkillHash }),
        ...(nextSkillAck === '' ? {} : { skillAck: nextSkillAck }),
        ...(skillUpdated ? { skillBytes: nextSkillBytes } : {}),
        ...(softWarning === undefined ? {} : { skillWarning: softWarning }),
        scope: persisted ? 'template' : 'next-run',
        hint: softWarning !== undefined
          ? softWarning
          : persisted || schemaUpdated || skillUpdated
            ? '已写回模板/schema/Skill，之后的运行会按最新定义生效。'
            : '只对下一次运行生效；要写回模板请再调用一次并带 persist + expectHash。',
        notesUpdated: Object.keys(notes).length > 0,
      }
    },
  }
}
