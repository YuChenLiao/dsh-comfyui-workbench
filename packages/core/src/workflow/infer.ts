import type { ApiNode, ApiWorkflow, IOSlot, ModelRef, OutputSlot, VarType } from './types.js'

/** 推断结果：UI 面需要的全部素材。 */
export interface Inferred {
  slots: IOSlot[]
  models: ModelRef[]
  outputs: OutputSlot[]
  /** 推断过程中值得让人知道的事（同名冲突、未识别的末端节点等）。 */
  notes: string[]
}

/** 内部参数：这些是"模板的实现细节"或 ComfyUI UI 导出残留噪声键，不是用户该调的旋钮。 */
const INTERNAL_INPUT: RegExp[] = [
  /^(ckpt_name|unet_name|model_name|lora_name|vae_name|control_net_name|clip_name|style_model_name)$/i,
  /^(vae|clip|batch_size|filename_prefix|sampler_state|widgets_values|noise_seed_offset)$/i,
  /^(save_prefix|save_to_comfyui|output_dir|control_after_generate|upload)$/i,
  /^(Select to add (LoRA|Wildcard)|lora_syntax|wildcard_mode)$/i,
]

const LOADER_ENV_INPUT = /^(weight_dtype|dtype|device|device_mode|load_device|offload_device|attention_mode|sage_attention)$/i

/**
 * 结合节点 `class_type` 判断某个输入是否为底层运行环境或架构常量。
 * - `Loader` / `Provider` / `TorchCompile` / `PatchModel` 上的设备/精度开关默认隐藏；
 * - `CLIPLoader` / `DualCLIPLoader` 上的 `type` 为模型架构常量，默认隐藏；
 * - 若用户或模型在 `.schema.json` 中显式声明，仍会由 `mergeDeclaredVars` 保留。
 */
function isInternalNodeInput(classType: string, key: string, node: ApiNode): boolean {
  if (/(Loader|Provider|TorchCompile|PatchModel)/i.test(classType) && LOADER_ENV_INPUT.test(key)) {
    return true
  }
  if (/CLIPLoader/i.test(classType) && /^type$/i.test(key)) {
    return true
  }
  // ImpactWildcardEncode 同时持有 wildcard_text 与 populated_text 时，后者是展开镜像，跳过以免重复暴露
  if (key.toLowerCase() === 'populated_text' && typeof node.inputs.wildcard_text === 'string') {
    return true
  }
  return false
}

const MAX_TRACE_DEPTH = 9
const TEXT_INPUT_KEY = /^(text|prompt|text_g|text_l|positive|negative|caption|string|clip_l|t5xxl|wildcard_text|populated_text)$/i
const NON_TEXT_BRANCH_KEY = /^(model|clip|vae|latent|latent_image|sigmas|noise|guider|samples|images|pixels|mask)$/i

/** ComfyUI 的连线：`[nodeId, outputIndex]`。 */
function isLink(value: unknown): value is [string | number, number] {
  return Array.isArray(value) &&
    value.length === 2 &&
    typeof value[1] === 'number' &&
    (typeof value[0] === 'string' || typeof value[0] === 'number')
}

/** 把工作流筛成"真节点"列表。 */
function nodesOf(workflow: ApiWorkflow): Array<[string, ApiNode]> {
  const out: Array<[string, ApiNode]> = []
  for (const [id, node] of Object.entries(workflow)) {
    if (node === null || typeof node !== 'object') continue
    if (typeof node.class_type !== 'string') continue
    if (node.inputs === null || typeof node.inputs !== 'object') continue
    out.push([id, node])
  }
  return out
}

/** 节点标题：`_meta.title` → class_type。 */
function titleOf(node: ApiNode): string {
  const title = node._meta !== undefined && node._meta !== null ? node._meta.title : undefined
  if (typeof title === 'string' && title.trim() !== '') return title
  return typeof node.class_type === 'string' ? node.class_type : 'node'
}

/**
 * 沿一条连线找到真正持有文本的节点（允许空字符串默认值、防环、最多下钻 10 层）。
 */
function traceText(
  byId: Map<string, ApiNode>,
  link: unknown,
  depth = 0,
  visited: Set<string> = new Set(),
): Array<{ nodeId: string; key: string }> {
  if (depth > MAX_TRACE_DEPTH || !isLink(link)) return []
  const nodeId = String(link[0])
  if (visited.has(nodeId)) return []
  visited.add(nodeId)

  const node = byId.get(nodeId)
  if (node === undefined) return []
  const classType = typeof node.class_type === 'string' ? node.class_type : ''
  // ConditioningZeroOut 清零条件权重，不是透传提示词文本
  if (/ConditioningZeroOut/i.test(classType)) return []

  const direct: Array<{ nodeId: string; key: string }> = []
  for (const [key, value] of Object.entries(node.inputs)) {
    if (typeof value === 'string' && TEXT_INPUT_KEY.test(key)) {
      direct.push({ nodeId, key })
    }
  }
  if (direct.length > 0) {
    // 同一节点同时存在 wildcard_text 与 populated_text 时优先绑定主编辑字段 wildcard_text
    const hasWildcard = direct.some(item => item.key.toLowerCase() === 'wildcard_text')
    return hasWildcard
      ? direct.filter(item => item.key.toLowerCase() !== 'populated_text')
      : direct
  }

  for (const [key, value] of Object.entries(node.inputs)) {
    if (!isLink(value) || NON_TEXT_BRANCH_KEY.test(key)) continue
    const found = traceText(byId, value, depth + 1, visited)
    if (found.length > 0) return found
  }
  return []
}

function collectPromptBindings(
  nodes: Array<[string, ApiNode]>,
  byId: Map<string, ApiNode>,
): { positive: Set<string>; negative: Set<string> } {
  const positive = new Set<string>()
  const negative = new Set<string>()

  const traceInto = (target: Set<string>, link: unknown, skip?: Set<string>): void => {
    if (link === undefined) return
    for (const hit of traceText(byId, link)) {
      const bindKey = `${hit.nodeId}.inputs.${hit.key}`
      if (skip === undefined || !skip.has(bindKey)) target.add(bindKey)
    }
  }

  // 透传管道节点（ToBasicPipe / EditBasicPipe）：直接提取其 positive / negative 分支
  const tracePipeOrDirect = (link: unknown, kind: 'positive' | 'negative'): void => {
    if (!isLink(link)) return
    const srcNode = byId.get(String(link[0]))
    const srcClass = typeof srcNode?.class_type === 'string' ? srcNode.class_type : ''
    if (/(ToBasicPipe|EditBasicPipe)/i.test(srcClass) && srcNode !== undefined) {
      if (kind === 'positive') traceInto(positive, srcNode.inputs.positive)
      else traceInto(negative, srcNode.inputs.negative, positive)
      return
    }
    if (kind === 'positive') traceInto(positive, link)
    else traceInto(negative, link, positive)
  }

  for (const [, node] of nodes) {
    const classType = typeof node.class_type === 'string' ? node.class_type : ''
    const isSamplerOrGuider = /(sampler|guider|fluxguidance)/i.test(classType)
    const isDetailer = /detailer/i.test(classType)
    const isBasicPipe = /(ToBasicPipe|EditBasicPipe)/i.test(classType)
    if (!isSamplerOrGuider && !isDetailer && !isBasicPipe) continue

    if (/dualcfgguider/i.test(classType)) {
      traceInto(positive, node.inputs.cond1)
      traceInto(positive, node.inputs.cond2)
      traceInto(negative, node.inputs.negative, positive)
      continue
    }

    const posLink = node.inputs.positive ?? (
      /(basicguider|fluxguidance)/i.test(classType) ? node.inputs.conditioning : undefined
    )
    if (posLink !== undefined) {
      tracePipeOrDirect(posLink, 'positive')
    } else if (node.inputs.basic_pipe !== undefined) {
      tracePipeOrDirect(node.inputs.basic_pipe, 'positive')
    }
    if (node.inputs.negative !== undefined) {
      tracePipeOrDirect(node.inputs.negative, 'negative')
    } else if (node.inputs.basic_pipe !== undefined) {
      tracePipeOrDirect(node.inputs.basic_pipe, 'negative')
    }
  }

  return { positive, negative }
}

/** 输入名看起来是图像/遮罩，或值本身就是图片路径。 */
function imageKindOf(key: string, value: unknown): 'image' | 'mask' | undefined {
  const nameHit = /(input_?image|image|mask|init_image|reference)/i.test(key)
  const pathHit = typeof value === 'string' && /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(value)
  if (!nameHit && !pathHit) return undefined
  return /mask/i.test(key) ? 'mask' : 'image'
}

/** 输入名看起来是音频文件，或值本身就是音频路径（仅字符串，避免误伤 audio_scale 等数值旋钮）。 */
function isAudioInput(key: string, value: unknown, classType = ''): boolean {
  if (typeof value !== 'string') return false
  if (/\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i.test(value.trim())) return true
  if (/^(audio|audio_?file|audio_?path|input_?audio|ref_?audio|reference_?audio)$/i.test(key)) return true
  if (/loadaudio/i.test(classType) && /^(file|path)$/i.test(key)) return true
  return false
}

/** 值 → 类型。数组与对象（非连线）不是可编辑的字面量，直接跳过。 */
function typeOf(key: string, value: unknown, classType = ''): VarType | undefined {
  if (isAudioInput(key, value, classType)) return 'audio'
  const image = imageKindOf(key, value)
  if (image !== undefined) return image
  if (typeof value === 'string') return 'string'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  return undefined
}

/** 模型加载节点：class_type 特征 → 字段名 → kind。 */
const MODEL_RULES: Array<{ pattern: RegExp; fields: string[]; kind: ModelRef['kind'] }> = [
  { pattern: /checkpoint/i, fields: ['ckpt_name'], kind: 'checkpoint' },
  { pattern: /(unet|diffusion)/i, fields: ['unet_name', 'model_name'], kind: 'diffusion' },
  { pattern: /lora/i, fields: ['lora_name'], kind: 'lora' },
  { pattern: /vae/i, fields: ['vae_name'], kind: 'vae' },
  { pattern: /upscale/i, fields: ['model_name'], kind: 'upscale' },
]

const MODEL_EXT = /\.(safetensors|ckpt|pt|pth|gguf|bin)$/i
const TEMPLATE_PLACEHOLDER = /\{\{[^{}]+\}\}/

/** 提取工作流引用的模型。 */
function inferModels(nodes: Array<[string, ApiNode]>): ModelRef[] {
  const found: ModelRef[] = []
  for (const [id, node] of nodes) {
    const classType = typeof node.class_type === 'string' ? node.class_type : ''
    const rule = MODEL_RULES.find(entry => entry.pattern.test(classType))
    for (const key of rule?.fields ?? []) {
      const value = node.inputs[key]
      if (typeof value === 'string' && value !== '' && !TEMPLATE_PLACEHOLDER.test(value)) {
        found.push({ name: value, kind: rule?.kind ?? 'other', nodeId: id })
        break
      }
    }
    if (rule !== undefined) continue
    // 兜底：字段名像模型、值也像模型文件。
    for (const [key, value] of Object.entries(node.inputs)) {
      if (
        /(ckpt|checkpoint|unet|model|lora|vae).*name$/i.test(key)
        && typeof value === 'string'
        && !TEMPLATE_PLACEHOLDER.test(value)
        && MODEL_EXT.test(value)
      ) {
        found.push({ name: value, kind: 'other', nodeId: id })
        break
      }
    }
  }

  // primary：checkpoint 优先，其次 diffusion，再次第一个。
  const primary = found.find(entry => entry.kind === 'checkpoint')
    ?? found.find(entry => entry.kind === 'diffusion')
    ?? found[0]
  if (primary !== undefined) primary.primary = true

  // 去重（同名同 kind 只留一条）。
  const seen = new Set<string>()
  return found.filter(entry => {
    const key = `${entry.kind}|${entry.name}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** 被其它节点引用过的节点 id（即"不是末端"）。 */
function referencedIds(nodes: Array<[string, ApiNode]>): Set<string> {
  const used = new Set<string>()
  for (const [, node] of nodes) {
    for (const value of Object.values(node.inputs)) {
      if (isLink(value)) used.add(String(value[0]))
    }
  }
  return used
}

/** 末端节点的产物类型。不按节点全名匹配，只按类名里的关键词。 */
function outputKindOf(classType: string): OutputSlot['kind'] {
  if (/video|animated|gif|mp4|webm|h264/i.test(classType)) return 'video'
  if (/audio|sound|wave|mp3|flac/i.test(classType)) return 'audio'
  if (/image|png|jpeg|webp|preview|save/i.test(classType)) return 'image'
  return 'file'
}

/** 推断输出槽位。 */
function inferOutputs(nodes: Array<[string, ApiNode]>, notes: string[]): OutputSlot[] {
  const used = referencedIds(nodes)
  const terminals = nodes.filter(([id]) => !used.has(id))
  const outputs: OutputSlot[] = []

  for (const [id, node] of terminals) {
    const classType = typeof node.class_type === 'string' ? node.class_type : ''
    // 明显的非输出末端（比如只喂给别处的编码器）跳过，但保留带 save/preview/combine/output 的节点（如 VHS_VideoCombine）。
    if (/loader|encode|sampler|conditioning|lora|vae|clip/i.test(classType) && !/save|preview|combine|output/i.test(classType)) continue
    outputs.push({ nodeId: id, key: 'images', kind: outputKindOf(classType), count: 'dynamic', label: titleOf(node) })
  }

  if (outputs.length === 0) {
    // 这里只能说出"插件按类名没认出末端输出节点"，**不能**断言 ComfyUI 也不认：
    // 上面那个过滤是类名启发式（:170），自定义的输出节点若名字里含 sampler / vae 之类
    // 又没带 save / preview，就会被漏判。所以措辞留退路，只把"真没有输出节点"的
    // 后果说清 —— 那种模板在提交阶段就被 prompt_no_outputs 拒掉（execution.py:1187-1194），
    // 不会"跑完没产物"，去查执行日志是白查。
    notes.push('没有识别出末端输出节点（按类名判断）：模板可能缺少 SaveImage / PreviewImage 这类输出节点。若确实一个输出节点都没有，提交时会被 ComfyUI 以 "Prompt has no outputs" 拒掉；用的是自定义输出节点的话可以忽略这条。')
  }
  return outputs
}

/** 从输出节点反向可达性裁剪，跳过完全不连向输出的僵尸/孤立节点。 */
function activeNodesFromOutputs(
  nodes: Array<[string, ApiNode]>,
  byId: Map<string, ApiNode>,
  outputs: readonly OutputSlot[],
  notes: string[],
): Array<[string, ApiNode]> {
  if (outputs.length === 0) return nodes
  const visited = new Set<string>()
  const missingLinkTargets = new Set<string>()
  const queue = outputs.map(out => out.nodeId)
  while (queue.length > 0) {
    const id = queue.shift()!
    if (visited.has(id)) continue
    const node = byId.get(id)
    if (node === undefined) continue
    visited.add(id)
    for (const value of Object.values(node.inputs)) {
      if (isLink(value)) {
        const srcId = String(value[0])
        if (!byId.has(srcId)) {
          missingLinkTargets.add(srcId)
          continue
        }
        if (!visited.has(srcId)) queue.push(srcId)
      }
    }
  }
  // 若反向遍历遇到断链（历史残损模板缺中间节点），放弃裁剪以免把上游底模与提示词误判成僵尸节点
  if (missingLinkTargets.size > 0) {
    notes.push(`检测到断链（引用了不存在的节点 ${[...missingLinkTargets].slice(0, 5).join('、')}），已跳过孤立节点裁剪以保留上游参数。`)
    return nodes
  }
  const active = nodes.filter(([id]) => visited.has(id))
  const dropped = nodes.length - active.length
  if (dropped > 0) {
    notes.push(`已忽略 ${dropped} 个未连向输出的孤立节点（僵尸节点）。`)
  }
  return active
}

function hasCustomTitle(node: ApiNode): boolean {
  const title = node._meta !== undefined && node._meta !== null ? node._meta.title : undefined
  if (typeof title !== 'string') return false
  const trimmed = title.trim()
  if (trimmed === '') return false
  const classType = typeof node.class_type === 'string' ? node.class_type.trim() : ''
  if (trimmed.toLowerCase() === classType.toLowerCase()) return false
  if (/^(load\s*image(\s*mask)?|load\s*video)$/i.test(trimmed)) return false
  return true
}

function buildConsumersMap(
  nodes: Array<[string, ApiNode]>,
): Map<string, Array<{ id: string; node: ApiNode; inputKey: string }>> {
  const map = new Map<string, Array<{ id: string; node: ApiNode; inputKey: string }>>()
  for (const [id, node] of nodes) {
    for (const [inputKey, value] of Object.entries(node.inputs)) {
      if (!isLink(value)) continue
      const srcId = String(value[0])
      const list = map.get(srcId)
      if (list === undefined) map.set(srcId, [{ id, node, inputKey }])
      else list.push({ id, node, inputKey })
    }
  }
  return map
}

/** 沿输出下探 1–2 跳，按真实下游消费节点识别图像/蒙版槽位语义角色。 */
function inferDownstreamRole(
  startNodeId: string,
  slotType: VarType,
  consumersOf: Map<string, Array<{ id: string; node: ApiNode; inputKey: string }>>,
): { label: string; hint: string } | undefined {
  if (slotType !== 'image' && slotType !== 'mask') return undefined
  const visited = new Set<string>([startNodeId])
  const queue: Array<{ id: string; depth: number; viaInput: string; node?: ApiNode }> = []
  for (const edge of consumersOf.get(startNodeId) ?? []) {
    queue.push({ id: edge.id, depth: 1, viaInput: edge.inputKey, node: edge.node })
  }

  let foundVaeEncode = false
  let foundUpscale = false

  while (queue.length > 0) {
    const cur = queue.shift()!
    if (visited.has(cur.id)) continue
    visited.add(cur.id)
    const node = cur.node
    if (node === undefined) continue
    const ct = typeof node.class_type === 'string' ? node.class_type : ''

    if (slotType === 'mask' || /SetLatentNoiseMask/i.test(ct) || (/Inpaint/i.test(ct) && /mask/i.test(cur.viaInput))) {
      return { label: '重绘蒙版', hint: '下游节点使用该蒙版指定局部重绘区域（Inpaint）' }
    }
    if (/VAEEncodeForInpaint|InpaintModelConditioning/i.test(ct)) {
      return { label: '底图（重绘原图）', hint: '下游用于局部重绘原图（Inpaint）' }
    }
    if (/Openpose|DWPreprocessor|DWPose|Pose/i.test(ct)) {
      return { label: '姿势参考（ControlNet）', hint: '下游经姿态预处理器送入 ControlNet' }
    }
    if (/ControlNet/i.test(ct)) {
      return { label: '控制图参考（ControlNet）', hint: '下游用于 ControlNet 结构/线稿控制' }
    }
    if (/IPAdapter/i.test(ct)) {
      return { label: '画风/参考图（IP-Adapter）', hint: '下游用于 IP-Adapter 风格或主体参考' }
    }
    if (/Redux|StyleModel/i.test(ct)) {
      return { label: '风格参考（Redux）', hint: '下游用于 StyleModel / Redux 风格迁移' }
    }
    if (/Upscale|ImageScale/i.test(ct)) foundUpscale = true
    if (/VAEEncode/i.test(ct)) foundVaeEncode = true

    if (cur.depth < 2) {
      for (const next of consumersOf.get(cur.id) ?? []) {
        if (!visited.has(next.id)) {
          queue.push({ id: next.id, depth: 2, viaInput: next.inputKey, node: next.node })
        }
      }
    }
  }

  if (foundVaeEncode) {
    return { label: '参考底图（图生图）', hint: '下游经 VAEEncode 编码后进入采样（图生图底图）' }
  }
  if (foundUpscale) {
    return { label: '待放大底图（Upscale）', hint: '下游用于图像超分 / 放大' }
  }
  return undefined
}

function appendBind(slot: IOSlot, nextBind: string): void {
  if (slot.bind === undefined) {
    slot.bind = nextBind
    return
  }
  if (Array.isArray(slot.bind)) {
    if (!slot.bind.includes(nextBind)) slot.bind.push(nextBind)
    return
  }
  if (slot.bind !== nextBind) slot.bind = [slot.bind, nextBind]
}

/**
 * 从 API 格式工作流推断 IO 面。
 *
 * @param workflow - API 格式工作流。
 * @param extraInternal - 额外视为内部参数的 input 名（来自 schema）。
 */
export function inferSurface(workflow: ApiWorkflow, extraInternal: readonly string[] = []): Inferred {
  const allNodes = nodesOf(workflow)
  const notes: string[] = []
  const allById = new Map(allNodes.map(([id, node]) => [id, node]))
  const outputs = inferOutputs(allNodes, notes)
  const nodes = activeNodesFromOutputs(allNodes, allById, outputs, notes)
  const byId = new Map(nodes.map(([id, node]) => [id, node]))

  const prompts = collectPromptBindings(nodes, byId)
  const consumersOf = buildConsumersMap(nodes)

  const slots: IOSlot[] = []
  const taken = new Map<string, IOSlot>()

  for (const [id, node] of nodes) {
    const customTitle = hasCustomTitle(node)
    const classType = typeof node.class_type === 'string' ? node.class_type : ''
    for (const [key, value] of Object.entries(node.inputs)) {
      if (isLink(value)) continue
      if (INTERNAL_INPUT.some(pattern => pattern.test(key))) continue
      if (isInternalNodeInput(classType, key, node)) continue
      if (extraInternal.includes(key)) continue
      const type = typeOf(key, value, classType)
      if (type === undefined) continue

      const bindPath = `${id}.inputs.${key}`
      // 语义命名：正负提示词优先，其次 input 键名。
      let name = key
      if (prompts.positive.has(bindPath)) name = 'prompt'
      else if (prompts.negative.has(bindPath)) name = 'negative_prompt'

      const existing = taken.get(name)
      if (existing !== undefined) {
        if (existing.type === type && existing.default === (value as string | number | boolean)) {
          appendBind(existing, bindPath)
          continue
        }
        // 同名不同值：若同一节点已占该名（如 SDXL text_g/text_l 取值不同），保留 input 键后缀区分
        const firstExistingBind = Array.isArray(existing.bind) ? existing.bind[0] : existing.bind
        const sameNode = firstExistingBind?.startsWith(`${id}.inputs.`) === true
        let renamed = sameNode ? `${name}_${key}` : `${name}_${id}`
        if (taken.has(renamed)) renamed = `${name}_${id}_${key}`
        notes.push(`参数 ${name} 在节点 ${id} 上另有取值，已重命名为 ${renamed}。`)
        name = renamed
      }

      const empty = value === '' || value === null || value === undefined
      const required = empty && (type === 'image' || type === 'mask' || type === 'audio')
      const downstream = inferDownstreamRole(id, type, consumersOf)
      const label = !customTitle && downstream !== undefined ? downstream.label : titleOf(node)
      const slot: IOSlot = {
        name,
        bind: bindPath,
        label,
        type,
        required,
        group: classify({ name, type, required }),
        ...(downstream === undefined ? {} : { hint: downstream.hint }),
        ...(required ? {} : { default: value as string | number | boolean }),
      }
      slots.push(slot)
      taken.set(name, slot)
    }
  }

  // basic 兜底：整合包的提示词常叫 text / character / action，不叫 prompt。
  // 一个 basic 都没有时，把最像提示词的提上来 —— 否则界面第一屏是空的。
  if (!slots.some(slot => slot.group === 'basic')) {
    const candidates = slots.filter(slot => slot.type === 'string' && /text|prompt|character|action|caption|description|wildcard/i.test(slot.name))
    for (const slot of candidates.slice(0, 2)) {
      slot.group = 'basic'
      notes.push(`没有识别出标准提示词参数，已把 ${slot.name} 提为常用参数。`)
    }
  }

  // basic 段上限 3：提示词优先，其余下沉。
  const basicCount = slots.filter(slot => slot.group === 'basic').length
  if (basicCount > 3) {
    let kept = 0
    for (const slot of slots) {
      if (slot.group !== 'basic') continue
      kept += 1
      if (kept > 3) slot.group = 'advanced'
    }
    notes.push(`基础参数超过 3 个，其余 ${basicCount - 3} 个已折进"更多参数"。`)
  }

  return {
    slots: limitSlots(slots, notes),
    models: inferModels(nodes),
    outputs,
    notes,
  }
}

/** 单份工作流最多暴露多少个参数。整合包的 PromptAndLoraLoader 能塞出三百个（lora_name_1..49）。 */
const MAX_EXPOSED_SLOTS = 24

/** 参数名的优先级：提示词 > 常见旋钮（含视频与 Flux 高频字段）> 采样/模型 > 其余。 */
const PRIORITY: RegExp[] = [
  /^(prompt|negative_prompt|text|text_g|text_l|clip_l|t5xxl|caption|character|action|wildcard)$/i,
  /^(seed|noise_seed|steps|cfg|denoise|strength|width|height|length|num_frames|fps|frame_rate|shift|guidance|batch_size)$/i,
  /^(sampler_name|scheduler|checkpoint|model|lora_name)$/i,
]

/** 一个槽位的排序权重（越小越靠前）。 */
function rankOf(slot: IOSlot): number {
  if (slot.group === 'basic') return 0
  if (slot.type === 'audio' || slot.type === 'image' || slot.type === 'mask') return 1
  for (let index = 0; index < PRIORITY.length; index += 1) {
    if ((PRIORITY[index] as RegExp).test(slot.name)) return index + 1
  }
  return PRIORITY.length + 1
}

/**
 * 限制暴露的参数数量。
 *
 * 三百个 lora 权重对用户和模型都是灾难：模型选不出该改哪个，界面上也无从下手。
 * 按优先级保留前 N 个，其余不暴露（仍然留在模板里，需要时用 `persist` 改节点）。
 */
function limitSlots(slots: IOSlot[], notes: string[]): IOSlot[] {
  if (slots.length <= MAX_EXPOSED_SLOTS) return slots
  const kept = slots
    .map((slot, index) => ({ slot, index, rank: rankOf(slot) }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.index - b.index))
    .slice(0, MAX_EXPOSED_SLOTS)
    .sort((a, b) => a.index - b.index)
    .map(item => item.slot)

  notes.push(`参数太多（${slots.length} 个），只暴露了最相关的 ${MAX_EXPOSED_SLOTS} 个；其余仍可用 persist 改节点。`)
  return kept
}

/**
 * 哪些参数进第一屏：提示词与**必填的**图像输入。
 *
 * 非必填的 mask（noise_mask、sam_mask_hint_threshold 之类）是节点的高级选项，
 * 归进 basic 只会把用户的注意力从"填提示词"上带走。
 */
function classify(slot: { name: string; type: VarType; required: boolean }): IOSlot['group'] {
  if (slot.required && (slot.type === 'image' || slot.type === 'mask' || slot.type === 'audio')) return 'basic'
  if (slot.type === 'image' && /^(input_image|image|init_image|reference|image_path)$/i.test(slot.name)) return 'basic'
  if (slot.type === 'audio' && /^(audio|audio_?file|audio_?path|input_?audio)$/i.test(slot.name)) return 'basic'
  if (slot.type === 'string' && /^(prompt|negative_prompt|text)$/i.test(slot.name)) return 'basic'
  return 'advanced'
}
