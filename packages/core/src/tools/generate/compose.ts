/**
 * `comfyui_compose`：把素材整理成一次可以直接交给 `comfyui_run` 的调用。
 *
 * 补的是链路最后一段：素材库能搜、能取图，但"这套衣服这张姿势该塞进哪个槽、
 * 提示词怎么拼"原来全靠模型临场推理 —— 它每次都要重新判断，还不稳定。
 * 这里把这段固化成一次确定性调用，把不确定性压进 `assumptions` 那几行文字里。
 *
 * **不执行**：只产出参数。出图仍然只有 `comfyui_run` 一条路，这样 seed 记录、
 * 运行记录、产物归处都还是同一条链路。
 */
import fs from 'node:fs'
import path from 'node:path'

import type { MaterialRegistry } from '../../materials/types.js'
import type { MaterialItem, ToolDeps, ToolSpec } from '../types.js'
import { asRecord, asString } from '../types.js'
import { getSharedSkillReadGate, readEntry } from '../../workflow/index.js'
import type { WorkflowSkill } from '../../workflow/index.js'
import type { IOSlot } from '../../workflow/types.js'
import { buildPrompt } from './compose-prompt.js'
import { planSlots, ROLE_CN } from './compose-slots.js'
import type { MaterialRole } from './compose-slots.js'

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

/** 素材角色能放进的槽位类型：mask 专门接蒙版，其余走 image。 */
const IMAGE_SLOTS = new Set(['image', 'mask'])

/**
 * 角色的视图清单。
 *
 * 与 `panel-characters/server/tools.ts` 的 `VIEWS` 是两处手写（组件之间不能互相 import，
 * 只能经 `shared` 的形状接触），由 `tests/compose.test.mjs` 的对账用例钉住两者一致。
 * 漂移的后果不对称：**多**一个视图会被这里硬拒（模型用不了、还难归因），
 * **少**一个则靠 `fetchCharacter` 抛错兜住。
 */
export const CHARACTER_VIEWS = ['turnaround', 'expression', 'outfit', 'props', 'sheet'] as const

/** 列工作流目录里的 id（不带 .json）。 */
function requireList(dir: string): string[] | undefined {
  try {
    return fs
      .readdirSync(dir)
      .filter(name => name.endsWith('.json') && !name.endsWith('.meta.json'))
      .map(name => path.basename(name, '.json'))
  } catch {
    return undefined
  }
}

/** 槽位「靠语义」还是「靠顺序」：顺序推断出来的不能当成工作流适配的证据。 */
function isByOrder(why: string): boolean {
  return why.startsWith('按槽位顺序')
}

function imageSlotsOf(inputs: readonly IOSlot[]): IOSlot[] {
  return inputs.filter(slot => IMAGE_SLOTS.has(String(slot.type)))
}

/**
 * 没指定工作流时挑一个。
 *
 * 两条判据，缺一不可：
 *
 * 1. **角色必须靠语义匹配上至少一个槽**（`label` 或默认文件名）。只按图槽数量挑会把
 *    服装参考塞进"img2img 要重绘的底图"—— 那等于把底图换成衣服。
 * 2. 角色为 0（只给 prompt）时**优先无图槽的纯文生图工作流**，否则会误用一个
 *    "等着默认 LoadImage 文件名"的 img2img 模板。
 *
 * 返回完整输入面：提示词、seed 这些槽后面还要用，只留图片槽会让它们凭空消失。
 */
function pickWorkflow(
  deps: ToolDeps,
  roles: readonly MaterialRole[],
): { workflowId: string; inputs: IOSlot[]; matched: number; skill?: WorkflowSkill } | undefined {
  const names = requireList(deps.workflowsDir)
  if (names === undefined) return undefined

  interface Candidate { workflowId: string; inputs: IOSlot[]; imageCount: number; matched: number; skill?: WorkflowSkill }
  const candidates: Candidate[] = []

  for (const workflowId of names) {
    let entry: ReturnType<typeof readEntry>
    try {
      entry = readEntry(deps.workflowsDir, workflowId)
    } catch {
      continue
    }
    if (entry === undefined || !entry.surface.enabled) continue
    const inputs = entry.surface.inputs
    const imageCount = imageSlotsOf(inputs).length

    const plan = planSlots(
      imageSlotsOf(inputs).map(slot => ({ name: slot.name, label: slot.label, default: slot.default, required: slot.required, type: slot.type })),
      roles,
    )
    const matched = plan.assignments.filter(assignment => !isByOrder(assignment.why)).length
    // 有素材要放，却一个都没靠语义匹配上：这个工作流跟这组素材没关系
    if (roles.length > 0 && matched === 0) continue
    if (roles.length > 0 && imageCount === 0) continue
    candidates.push({ workflowId, inputs, imageCount, matched, ...(entry.skill === undefined ? {} : { skill: entry.skill }) })
  }

  if (candidates.length === 0) return undefined

  candidates.sort((a, b) => {
    // 只给 prompt：优先没有图槽的（真正的文生图），否则会误用等默认 LoadImage 的模板
    if (roles.length === 0) return a.imageCount - b.imageCount || a.workflowId.localeCompare(b.workflowId)
    if (a.matched !== b.matched) return b.matched - a.matched
    return Math.abs(a.imageCount - roles.length) - Math.abs(b.imageCount - roles.length) || a.workflowId.localeCompare(b.workflowId)
  })
  const best = candidates[0]
  return best === undefined ? undefined : {
    workflowId: best.workflowId,
    inputs: best.inputs,
    matched: best.matched,
    ...(best.skill === undefined ? {} : { skill: best.skill }),
  }
}

/** 提示词槽：只认「明确是正向」的那个，宁可退回模板默认也不塞进别的文本槽。 */
const NEGATIVE_WORDS = /negative|负向|反向|反面/i
const PREFIX_WORDS = /prefix|文件名|前缀/i
const POSITIVE_WORDS = /prompt|positive|正面|正向/i

function pickPromptSlot(inputs: readonly IOSlot[]): IOSlot | undefined {
  const text = inputs.filter(slot => slot.type === 'string')
  const usable = text.filter(slot => {
    const words = `${slot.name} ${slot.label ?? ''}`
    return !NEGATIVE_WORDS.test(words) && !PREFIX_WORDS.test(words)
  })
  const explicit = usable.find(slot => POSITIVE_WORDS.test(`${slot.name} ${slot.label ?? ''}`))
  if (explicit !== undefined) return explicit
  // 没有任何正向标记时，只有一个候选才敢写 —— 多个文本槽里猜哪个是正向，猜错的代价是毁图
  return usable.length === 1 ? usable[0] : undefined
}

function pickNegativeSlot(inputs: readonly IOSlot[]): IOSlot | undefined {
  return inputs.find(slot => slot.type === 'string' && NEGATIVE_WORDS.test(`${slot.name} ${slot.label ?? ''}`))
}

const IMAGE_SLOT_ROLES = new Set<MaterialRole>(['character', 'pose', 'costume', 'style'])

interface ComposeMaterialRef {
  ref: string
  slot: string
  role?: string
  allowUncroppedSheet?: boolean
}

function parseMaterialRefs(raw: unknown): ComposeMaterialRef[] {
  if (!Array.isArray(raw)) return []
  const out: ComposeMaterialRef[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item.trim() !== '') {
      out.push({ ref: item.trim(), slot: '' })
      continue
    }
    if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>
      const ref = asString(rec.ref).trim()
      if (ref === '') continue
      const slot = asString(rec.slot).trim()
      const role = asString(rec.role).trim()
      out.push({
        ref,
        slot,
        ...(role === '' ? {} : { role }),
        ...(rec.allowUncroppedSheet === true ? { allowUncroppedSheet: true } : {}),
      })
    }
  }
  return out
}

type MaterialLookupSource = Pick<MaterialRegistry, 'listPacks' | 'getEntry' | 'materialize'>

/** 从统一素材注册表解析经典参数（characterId / poseId / costumeId）。 */
async function resolvePackMaterial(
  registry: MaterialLookupSource | undefined,
  role: 'character' | 'pose' | 'costume',
  id: string,
  size: 'full' | 'thumb',
  costumeSource: 'real' | 'anime',
  uploads: string,
  view = 'turnaround',
): Promise<{ item: MaterialItem; file: string }> {
  const label = ROLE_CN[role]
  const packId = role === 'character'
    ? 'characters'
    : role === 'pose'
      ? 'poses'
      : costumeSource === 'anime' ? 'costumes-anime' : 'costumes-real'

  if (registry === undefined || !registry.listPacks().some(pack => pack.id === packId)) {
    throw new Error(`${label}库没有启用（或被关掉了），拿不到 ${id}。`)
  }
  const ref = `${packId}:${id}`
  const entry = registry.getEntry(ref)
  if (entry === undefined) {
    const toolName = role === 'character' ? 'comfyui_character' : role === 'pose' ? 'comfyui_pose' : 'comfyui_costume'
    throw new Error(`${label}库里没有 ${id}。先用 ${toolName} 搜一下（给 query，不是 id）。`)
  }
  const slot = role === 'character' ? view : ''
  const out = await registry.materialize(ref, slot, size, uploads)
  return {
    item: {
      id,
      name: entry.name,
      ...(entry.prompt === undefined ? {} : { keywords: entry.prompt }),
    },
    file: out.file,
  }
}

/**
 * 组装一次运行参数。
 *
 * @param deps - 工具依赖（只为读工作流目录与拿素材面）。
 */
export function composeTool(deps: ToolDeps): ToolSpec {
  return {
    name: 'comfyui_compose',
    description:
      '把统一素材（materials[]：外观图鉴 atlas:* / 个人素材库 personal:* / style 槽）、专库素材（角色设定板 / 衣装 / 姿势）、局部重绘底图与蒙版（baseImage / maskImage）、标签与自由描述整理成**一次可以直接交给 comfyui_run 的调用**：'
      + '选好工作流、把素材图落进 uploads、按槽位语义填好 vars、拼好提示词。'
      + '它**不出图**，只产出参数 —— 拿到返回里的 call 原样喂 comfyui_run 就行（若选中的模板有未读 Skill，会返回 skillUnread=true 与 recommendedInspect，先读完再跑）。'
      + '返回里的 assumptions 是槽位映射的推断依据，**请读一遍**：不对就用 extraVars 覆盖。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: [],
      properties: {
        characterId: {
          type: 'string',
          description: '角色设定图库的 id（如 c01），来自 comfyui_character 的搜索结果。给它就取那张设定板当人物参考。',
        },
        characterView: {
          type: 'string',
          enum: [...CHARACTER_VIEWS],
          description: '角色取哪个视图，默认 turnaround（三视图）。一张板里已排好正面/侧面/背面，通常不用再拼图。',
        },
        costumeId: { type: 'string', description: '衣装库的 id（如 SPR-0001），来自 comfyui_costume 的搜索结果。' },
        costumeSource: {
          type: 'string',
          enum: ['real', 'anime'],
          description: '衣装查哪个库：real 写实风（默认，1407 套）、anime 二次元风（1320 套）。**必须与搜出 id 时用的 source 一致** ——'
            + '两个库的编号格式相同，不一致会拿到同号的另一套衣服。',
        },
        poseId: {
          type: 'string',
          description: '姿势的 id 或视角 id（如 full_single_P012 或 full_single_P012_side），来自 comfyui_pose 的搜索结果。',
        },
        size: { type: 'string', enum: ['full', 'thumb'], description: '取图尺寸，默认 full（当参考图用 thumb 就够）。' },
        tags: { type: 'array', items: { type: 'string' }, description: '已转好的 Danbooru tag（由 danbooru_lookup 得到）。' },
        prompt: { type: 'string', description: '用户的自由描述，中文也行。' },
        workflowId: { type: 'string', description: '指定工作流；不给就按素材挑一个有对应图槽的。' },
        baseImage: { type: 'string', description: '要处理的底图绝对路径（局部重绘这类工作流用）。' },
        maskImage: { type: 'string', description: '重绘蒙版的绝对路径（工作流得有 type=mask 的槽）。' },
        materials: {
          type: 'array',
          description: '统一素材引用列表（来自 comfyui_material，如 { ref: "personal:p_xxx", slot?: "turnaround", role?: "character" } 或 { ref: "atlas:XG002" }）。纯提示词卡或无图槽角色会自动拼进提示词。',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['ref'],
            properties: {
              ref: { type: 'string', description: '全局素材引用（packId:id），如 atlas:XG002 / personal:p_xxx。' },
              slot: { type: 'string', description: '可选槽位（如 turnaround / front / fullbody）。' },
              role: {
                type: 'string',
                enum: ['character', 'pose', 'costume', 'style', 'prompt'],
                description: '可选覆盖素材语义角色；省略时按素材自身 role 决定。',
              },
              allowUncroppedSheet: {
                type: 'boolean',
                description: '仅图鉴拼图板且本机无裁剪器时有效：默认 false（拒绝把整张多格拼图板塞进图槽，改为只拼英文提示词）；明确 true 才放行。',
              },
            },
          },
        },
        extraVars: { type: 'object', additionalProperties: true, description: '原样并入 vars，优先级最高（用它覆盖任何推断）。' },
      },
    },
    outputSchema: { type: 'object', additionalProperties: true },
    execute: async (args, exec) => {
      const registry: MaterialLookupSource | undefined = deps.driver?.materials ?? deps.getMaterialRegistry?.()
      const uploads = deps.uploadsDir?.() ?? deps.driver?.materials.uploadsDir() ?? deps.outputDir
      const size = asString(args.size) === 'thumb' ? 'thumb' : 'full'

      // 1. 素材 → 角色 + 落盘路径
      const wanted: Array<{ role: MaterialRole; file: string; item?: MaterialItem }> = []
      const assumptions: string[] = []
      const costumeId = asString(args.costumeId).trim()
      const costumeSourceArg = asString(args.costumeSource, 'real').trim().toLowerCase()
      if (costumeSourceArg !== 'real' && costumeSourceArg !== 'anime') {
        return { ok: false, error: `costumeSource 只能是 real 或 anime，收到「${costumeSourceArg}」。` }
      }
      const costumeSource: 'real' | 'anime' = costumeSourceArg === 'anime' ? 'anime' : 'real'
      const characterId = asString(args.characterId).trim()
      const characterView = asString(args.characterView, 'turnaround').trim() || 'turnaround'
      // 模块级常量：每次调用重建一份没有意义，也让"与 tools.ts 对账"没处可对
      if (characterId !== '' && (CHARACTER_VIEWS as readonly string[]).includes(characterView) === false) {
        return { ok: false, error: `characterView 只能是 ${CHARACTER_VIEWS.join(' / ')}，收到「${characterView}」。` }
      }
      const poseId = asString(args.poseId).trim()
      const baseImage = asString(args.baseImage).trim()
      const maskImage = asString(args.maskImage).trim()

      // 顺序即优先级：角色（身份）→ 姿势 → 衣装 → 底图 → 蒙版。
      // 角色放最前是因为它决定"画的是谁"，其余是这个人物的姿态与穿着。
      if (characterId !== '') {
        const { item, file } = await resolvePackMaterial(registry, 'character', characterId, size, costumeSource, uploads, characterView)
        wanted.push({ role: 'character', file, item })
      }

      if (poseId !== '') {
        const { item, file } = await resolvePackMaterial(registry, 'pose', poseId, size, costumeSource, uploads)
        wanted.push({ role: 'pose', file, item })
      }
      if (costumeId !== '') {
        const { item, file } = await resolvePackMaterial(registry, 'costume', costumeId, size, costumeSource, uploads)
        wanted.push({ role: 'costume', file, item })
      }
      if (baseImage !== '') wanted.push({ role: 'base', file: baseImage })
      if (maskImage !== '') wanted.push({ role: 'mask', file: maskImage })

      // 统一素材注册表引用（图鉴 / 个人素材库 / 跨库统一入口）
      const extraPrompts: string[] = []
      const extraNegatives: string[] = []
      const materialRefs = parseMaterialRefs(args.materials)
      if (materialRefs.length > 0) {
        if (registry === undefined) {
          return { ok: false, error: '统一素材注册表未就绪，无法解析 materials。' }
        }
        for (const req of materialRefs) {
          const entry = registry.getEntry(req.ref)
          if (entry === undefined) {
            return { ok: false, error: `素材库里没有 ${req.ref}。先用 comfyui_material 搜一下拿到正确 ref。` }
          }
          if (entry.prompt !== undefined && entry.prompt.trim() !== '') extraPrompts.push(entry.prompt.trim())
          if (entry.negativePrompt !== undefined && entry.negativePrompt.trim() !== '') {
            extraNegatives.push(entry.negativePrompt.trim())
          }
          const effectiveRole = req.role ?? entry.role
          // 纯提示词卡（0 图）或非图槽语义（detail/scene/prompt/other）：只拼提示词，不占图槽
          if (entry.media.length === 0 || !IMAGE_SLOT_ROLES.has(effectiveRole as MaterialRole)) {
            assumptions.push(`素材 ${entry.ref}（${entry.name}）作为提示词片段拼入正向提示词，不占用工作流图槽`)
            continue
          }
          const out = await registry.materialize(req.ref, req.slot, size, uploads)
          // 图鉴未裁切整板防误塞保护：不默默把多格拼图板塞给参考图槽
          if (out.cropped === false && req.allowUncroppedSheet !== true) {
            assumptions.push(
              `素材 ${entry.ref}（${entry.name}）本机无裁剪器，已拦截未裁切拼图板进入图槽，改用其英文提示词拼入 prompt`
              + (out.note === undefined ? '' : `（${out.note}）`),
            )
            continue
          }
          wanted.push({
            role: effectiveRole as MaterialRole,
            file: out.file,
            item: {
              id: entry.ref,
              name: entry.name,
              ...(entry.prompt === undefined ? {} : { keywords: entry.prompt }),
            },
          })
        }
      }

      // 2. 选工作流
      const workflowIdArg = asString(args.workflowId).trim()
      let workflowId = workflowIdArg
      let inputs: IOSlot[]
      let selectedSkill: WorkflowSkill | undefined
      if (workflowId !== '') {
        const entry = deps.driver !== undefined ? deps.driver.workflows.get(workflowId) : readEntry(deps.workflowsDir, workflowId)
        if (entry === undefined) {
          return { ok: false, error: `没有这个工作流：${workflowId}。先用 comfyui_workflow 看有哪些。` }
        }
        if (!entry.surface.enabled) return { ok: false, error: `工作流 ${workflowId} 已被停用。` }
        inputs = entry.surface.inputs
        selectedSkill = entry.skill
      } else {
        if (
          wanted.length === 0
          && extraPrompts.length === 0
          && asString(args.prompt).trim() === ''
          && asStringArray(args.tags).length === 0
        ) {
          return {
            ok: false,
            error: '什么都没给：至少给一个素材（characterId / costumeId / poseId / materials / baseImage）、一段 prompt，或指定 workflowId。',
          }
        }
        const picked = pickWorkflow(deps, wanted.map(item => item.role))
        if (picked === undefined) {
          return {
            ok: false,
            error:
              wanted.length === 0
                ? `工作流目录读不到或没有可用模板：${deps.workflowsDir}`
                : `没有找到能放这些素材的工作流（${wanted.map(item => ROLE_CN[item.role]).join('、')}）。`
                  + '只按图槽数量硬塞会把参考图放进"待重绘的底图"，所以这种情况宁可报错。'
                  + '用 comfyui_workflow { inputs: "image" } 看看哪些带图槽，或直接指定 workflowId。',
          }
        }
        workflowId = picked.workflowId
        inputs = picked.inputs
        selectedSkill = picked.skill
        assumptions.push(
          `没指定工作流，按槽位语义匹配挑了 ${workflowId}（${picked.matched} 个槽位有语义依据）`,
        )
      }

      // 3. 槽位规划
      const imageSlots = imageSlotsOf(inputs)
      const plan = planSlots(
        imageSlots.map(slot => ({ name: slot.name, label: slot.label, default: slot.default, required: slot.required, type: slot.type })),
        wanted.map(item => item.role),
      )
      assumptions.push(...plan.assumptions)

      // 4. 拼 vars
      const vars: Record<string, unknown> = {}
      const filled: Array<{ slot: string; from: string; why: string }> = []
      for (const assignment of plan.assignments) {
        const material = wanted.find(item => item.role === assignment.role)
        if (material === undefined) continue
        vars[assignment.slot] = material.file
        filled.push({
          slot: assignment.slot,
          from: material.item === undefined ? assignment.role : `${assignment.role}:${material.item.id}`,
          why: assignment.why,
        })
      }

      // 提示词：衣装关键词 + 统一素材提示词 + 标签 + 自由描述
      const costume = wanted.find(item => item.role === 'costume')?.item
      const combinedKeywords = [costume?.keywords, ...extraPrompts]
        .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
        .join(', ')
      const prompt = buildPrompt({
        keywords: combinedKeywords === '' ? undefined : combinedKeywords,
        tags: asStringArray(args.tags),
        prompt: asString(args.prompt),
      })
      const promptSlot = pickPromptSlot(inputs)
      if (prompt !== '') {
        if (promptSlot !== undefined) vars[promptSlot.name] = prompt
        else assumptions.push('没有识别到明确的正向提示词槽（怕写进 negative 或文件名前缀），prompt 没有写进 vars')
      }
      if (extraNegatives.length > 0) {
        const negSlot = pickNegativeSlot(inputs)
        if (negSlot !== undefined) vars[negSlot.name] = extraNegatives.join(', ')
        else assumptions.push('素材带有负向提示词，但工作流未识别到负向提示词槽，未写入 negativePrompt')
      }

      // 5. 用户覆盖最后落，优先级最高
      Object.assign(vars, asRecord(args.extraVars))

      // 6. 必填但没给的槽，列出来而不是猜
      const unfilled = inputs
        .filter(slot => slot.required === true && vars[slot.name] === undefined)
        .map(slot => slot.name)

      const gateMode = deps.workflowSkillGate?.() ?? 'with-skill'
      const skillUnread = selectedSkill !== undefined
        && gateMode !== 'off'
        && !(deps.skillGate ?? getSharedSkillReadGate()).hasRead({
          sessionId: exec?.sessionId,
          contextEpoch: exec?.contextEpoch,
          workflowId,
          currentHash: selectedSkill.hash,
        })
      if (skillUnread && selectedSkill !== undefined) {
        const preview = selectedSkill.highlights || selectedSkill.summary
        assumptions.push(
          `工作流 ${workflowId} 附有专属 Skill（${preview}），当前会话尚未读取；提交 comfyui_run 前需先调用 comfyui_workflow({ workflowId: "${workflowId}", section: "skill" })。`,
        )
      }

      return {
        ok: true,
        call: { workflow: { id: workflowId }, vars },
        filled,
        dropped: plan.dropped.map(role => ({ role, why: '工作流没有多余的图槽放它' })),
        assumptions,
        unfilled,
        ...(selectedSkill === undefined ? {} : {
          hasSkill: true,
          skillSummary: selectedSkill.summary,
          ...(selectedSkill.highlights === '' || selectedSkill.highlights === selectedSkill.summary
            ? {}
            : { skillHighlights: selectedSkill.highlights }),
          ...(skillUnread ? { skillUnread: true, recommendedInspect: { workflowId, section: 'skill' } } : {}),
        }),
        ...(costumeId === '' ? {} : { costumeSource }),
        next: skillUnread
          ? `先调 comfyui_workflow({ workflowId: "${workflowId}", section: "skill" }) 确认约束，再把 call 交给 comfyui_run`
          : '把 call 原样交给 comfyui_run',
      }
    },
  }
}
