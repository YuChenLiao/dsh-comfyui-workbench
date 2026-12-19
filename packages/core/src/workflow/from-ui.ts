import type { ApiWorkflow } from './types.js'

/** UI 格式里的一个节点。 */
interface UiNode {
  id: number | string
  type?: unknown
  title?: unknown
  mode?: unknown
  inputs?: Array<{ name?: unknown; type?: unknown; link?: unknown }>
  outputs?: Array<{ name?: unknown; type?: unknown; links?: unknown }>
  widgets_values?: unknown
  [key: string]: unknown
}

/** UI 格式里的一个子图定义（ComfyUI 原生 `definitions.subgraphs`）。 */
interface UiSubgraphDef {
  id?: unknown
  nodes?: unknown
  links?: unknown
  inputs?: Array<{ id?: unknown; name?: unknown; type?: unknown; linkIds?: unknown }>
  outputs?: Array<{ id?: unknown; name?: unknown; type?: unknown; linkIds?: unknown }>
  inputNode?: { id?: unknown }
  outputNode?: { id?: unknown }
  [key: string]: unknown
}

/** UI 格式工作流（ComfyUI 界面保存的那种）。导出是为了让 store.ts 能标注入口类型。 */
export interface UiWorkflow {
  nodes?: unknown
  links?: unknown
  definitions?: { subgraphs?: unknown; [key: string]: unknown }
  [key: string]: unknown
}

/** `/object_info` 里一个节点的输入定义。 */
interface NodeInputSpec {
  required?: Record<string, unknown>
  optional?: Record<string, unknown>
}

/** 转换时发现的悬空连线（上游节点缺失或未在 `/object_info` 中定义）。 */
export interface DanglingLink {
  nodeId: string
  input: string
  targetNodeId: string
}

/** 转换结果。 */
export interface UiConversion {
  workflow: ApiWorkflow
  /** 转换过程中值得记录的取舍（被丢掉的 UI 专用节点等）。 */
  notes: string[]
  /** 因不在 `/object_info` 而被跳过的节点类型（去重）。 */
  skippedTypes?: string[]
  /** 转换后指向不存在节点的悬空连线。 */
  danglingLinks?: DanglingLink[]
}

/** UI 专用、不该进 API 格式的节点类型。 */
const UI_ONLY = new Set(['Note', 'MarkdownNote', 'Reroute', 'PrimitiveNode', 'PreviewAny'])

/** widget 值里表示"生成后再随机"的控制项，占一个槽位但不是输入。 */
const CONTROL_VALUES = new Set(['fixed', 'randomize', 'increment', 'decrement'])

/** 输入的声明是否代表一个可填值的 widget（而不是连线）。 */
function isWidget(decl: unknown): boolean {
  if (!Array.isArray(decl) || decl.length === 0) return false
  const type = decl[0]
  if (Array.isArray(type)) return true // COMBO：候选值数组
  if (typeof type !== 'string') return false
  return ['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO'].includes(type)
}

/**
 * 按 object_info 的声明顺序列出某个 class_type 的 widget 输入名。
 *
 * ComfyUI 前端就是按这个顺序把 `widgets_values` 逐个配上去的，所以顺序必须与
 * `required` 后接 `optional` 的键序一致 —— 顺序错了会把 steps 填进 cfg。
 */
/** 该输入是否是可选项列表（COMBO）。 */
function comboOptionsOf(decl: unknown): string[] | undefined {
  if (!Array.isArray(decl) || decl.length === 0) return undefined
  return Array.isArray(decl[0]) ? (decl[0] as string[]) : undefined
}

function widgetSpecsOf(spec: NodeInputSpec): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const bag of [spec.required, spec.optional]) {
    if (bag === undefined || bag === null) continue
    for (const [name, decl] of Object.entries(bag)) {
      if (isWidget(decl)) out.set(name, decl)
    }
  }
  return out
}

/** link 表：linkId → 源节点与源槽位。 */
function linkMapOf(links: unknown): Map<number, { nodeId: string; slot: number }> {
  const map = new Map<number, { nodeId: string; slot: number }>()
  if (!Array.isArray(links)) return map
  for (const link of links) {
    if (!Array.isArray(link) || link.length < 5) continue
    const [id, originId, originSlot] = link as [unknown, unknown, unknown]
    if (typeof id !== 'number' || typeof originSlot !== 'number') continue
    map.set(id, { nodeId: String(originId), slot: originSlot })
  }
  return map
}

/**
 * 沿连线找到真正的来源。
 *
 * Reroute 只是转发、PrimitiveNode 提供常量 —— 两者都不进 API 格式，
 * 必须在转换时展开，否则提交会在这些节点上报未知类型。
 */
function resolveOrigin(
  linkId: number,
  byId: Map<string, UiNode>,
  links: Map<number, { nodeId: string; slot: number }>,
  depth = 0,
): { kind: 'link'; nodeId: string; slot: number } | { kind: 'value'; value: unknown } | undefined {
  if (depth > 8) return undefined
  const origin = links.get(linkId)
  if (origin === undefined) return undefined
  const node = byId.get(origin.nodeId)
  if (node === undefined) return undefined

  const type = typeof node.type === 'string' ? node.type : ''
  if (type === 'Reroute') {
    const inner = node.inputs?.find(input => typeof input.link === 'number')
    return typeof inner?.link === 'number' ? resolveOrigin(inner.link, byId, links, depth + 1) : undefined
  }

  // bypass（mode 4）在 ComfyUI 里的语义是"直通"：输出等于类型匹配的那个输入。
  // 直接删掉节点会留下悬空引用，所以这里顺着它的输入继续往上找。
  if (node.mode === 4) {
    const forwarded = bypassSourceOf(node, origin.slot)
    return forwarded === undefined ? undefined : resolveOrigin(forwarded, byId, links, depth + 1)
  }
  if (type === 'PrimitiveNode') {
    const values = Array.isArray(node.widgets_values) ? node.widgets_values : []
    return { kind: 'value', value: values[0] }
  }
  return { kind: 'link', nodeId: origin.nodeId, slot: origin.slot }
}

/**
 * bypass 节点的直通源：按输出槽的类型，找第一个类型相同的已连线输入。
 *
 * ComfyUI 界面就是这么做的（旁路节点的输出直接由同类型输入顶替）。
 */
function bypassSourceOf(node: UiNode, outputSlot: number): number | undefined {
  const outputs = node.outputs
  if (!Array.isArray(outputs)) return undefined
  const slot = outputs[outputSlot] as { type?: unknown } | undefined
  const wanted = typeof slot?.type === 'string' ? slot.type : ''
  if (wanted === '') return undefined
  for (const input of node.inputs ?? []) {
    if (input === null || typeof input !== 'object') continue
    const type = typeof input.type === 'string' ? input.type : ''
    if (type !== wanted) continue
    if (typeof input.link === 'number') return input.link
  }
  return undefined
}

/** 把 widgets_values 按 widget 名配对（含 seed 后面那个 control_after_generate 槽位）。 */
function widgetValuesOf(node: UiNode, names: readonly string[]): Record<string, unknown> {
  const raw = node.widgets_values
  const out: Record<string, unknown> = {}

  // 新版 ComfyUI 对部分节点直接给对象，按名取即可。
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const name of names) {
      if (name in (raw as Record<string, unknown>)) out[name] = (raw as Record<string, unknown>)[name]
    }
    return out
  }

  const list = Array.isArray(raw) ? raw : []
  let cursor = 0
  for (const name of names) {
    if (cursor >= list.length) break
    out[name] = list[cursor]
    cursor += 1
    // seed / noise_seed 后面常跟着一个控制项（fixed / randomize…），它不是输入。
    const next = list[cursor]
    if (typeof next === 'string' && CONTROL_VALUES.has(next) && /seed/i.test(name)) cursor += 1
  }
  return out
}

const MAX_SUBGRAPH_DEPTH = 4

/** 规范化 link 表：兼容数组 `[id, originId, originSlot, targetId, targetSlot, type]` 与子图对象形式。 */
function normalizeLinks(rawLinks: unknown): Array<[number, string, number, string, number, string]> {
  if (!Array.isArray(rawLinks)) return []
  const out: Array<[number, string, number, string, number, string]> = []
  for (const link of rawLinks) {
    if (Array.isArray(link) && link.length >= 5) {
      const [id, originId, originSlot, targetId, targetSlot, type] = link as [unknown, unknown, unknown, unknown, unknown, unknown]
      if (typeof id !== 'number' || typeof originSlot !== 'number' || typeof targetSlot !== 'number') continue
      out.push([id, String(originId), originSlot, String(targetId), targetSlot, typeof type === 'string' ? type : '*'])
      continue
    }
    if (link !== null && typeof link === 'object') {
      const rec = link as { id?: unknown; origin_id?: unknown; origin_slot?: unknown; target_id?: unknown; target_slot?: unknown; type?: unknown }
      if (typeof rec.id !== 'number' || typeof rec.origin_slot !== 'number' || typeof rec.target_slot !== 'number') continue
      out.push([rec.id, String(rec.origin_id), rec.origin_slot, String(rec.target_id), rec.target_slot, typeof rec.type === 'string' ? rec.type : '*'])
    }
  }
  return out
}

/** 展开 ComfyUI 原生 `definitions.subgraphs`（递归上限 4 层），返回扁平化后的节点与连线。 */
function flattenSubgraphs(
  ui: UiWorkflow,
  notes: string[],
): { nodes: UiNode[]; links: Array<[number, string, number, string, number, string]> } {
  const rawNodes = Array.isArray(ui.nodes) ? (ui.nodes as UiNode[]) : []
  const rawLinks = normalizeLinks(ui.links)
  const defsRaw = ui.definitions?.subgraphs
  if (!Array.isArray(defsRaw) || defsRaw.length === 0) {
    return { nodes: rawNodes, links: rawLinks }
  }

  const defs = new Map<string, UiSubgraphDef>()
  for (const item of defsRaw) {
    if (item !== null && typeof item === 'object' && typeof (item as UiSubgraphDef).id === 'string') {
      defs.set(String((item as UiSubgraphDef).id), item as UiSubgraphDef)
    }
  }
  if (defs.size === 0) return { nodes: rawNodes, links: rawLinks }

  let nextLinkId = rawLinks.reduce((max, l) => Math.max(max, l[0]), 0) + 1
  const allocLink = (): number => {
    const id = nextLinkId
    nextLinkId += 1
    return id
  }

  let expandedCount = 0

  const expandGraph = (
    nodes: UiNode[],
    links: Array<[number, string, number, string, number, string]>,
    depth: number,
  ): { nodes: UiNode[]; links: Array<[number, string, number, string, number, string]> } => {
    const linkById = new Map(links.map(l => [l[0], l]))
    const outNodes: UiNode[] = []
    const outLinks = new Map<number, [number, string, number, string, number, string]>(links.map(l => [l[0], l]))

    for (const node of nodes) {
      if (node === null || typeof node !== 'object' || Array.isArray(node)) {
        outNodes.push(node)
        continue
      }
      const nodeType = typeof node.type === 'string' ? node.type : ''
      const subDef = nodeType !== '' ? defs.get(nodeType) : undefined
      if (subDef === undefined || depth >= MAX_SUBGRAPH_DEPTH) {
        if (subDef !== undefined && depth >= MAX_SUBGRAPH_DEPTH) {
          notes.push(`子图节点 ${node.id}（${nodeType}）超过最大展开深度 ${MAX_SUBGRAPH_DEPTH}，已保留原状。`)
        }
        outNodes.push(node)
        continue
      }

      expandedCount += 1
      const outerId = String(node.id)
      const rawInnerNodes = Array.isArray(subDef.nodes) ? (subDef.nodes as UiNode[]) : []
      const rawInnerLinks = normalizeLinks(subDef.links)
      const inputNodeId = subDef.inputNode?.id !== undefined ? String(subDef.inputNode.id) : '-10'
      const outputNodeId = subDef.outputNode?.id !== undefined ? String(subDef.outputNode.id) : '-20'

      // 命名空间化内部节点，并构建 proxyWidgets 覆写（若存在）
      const proxyOverrides = new Map<string, Map<string, unknown>>()
      const props = node.properties !== null && typeof node.properties === 'object'
        ? (node.properties as { proxyWidgets?: unknown })
        : undefined
      if (Array.isArray(props?.proxyWidgets) && Array.isArray(node.widgets_values)) {
        props.proxyWidgets.forEach((entry, idx) => {
          if (!Array.isArray(entry) || entry.length < 2) return
          const targetInnerId = String(entry[0])
          const widgetName = String(entry[1])
          const val = (node.widgets_values as unknown[])[idx]
          if (val === undefined) return
          let bag = proxyOverrides.get(targetInnerId)
          if (bag === undefined) {
            bag = new Map()
            proxyOverrides.set(targetInnerId, bag)
          }
          bag.set(widgetName, val)
        })
      }

      const clonedInnerNodes: UiNode[] = []
      const innerLinkMap = new Map<number, number>() // oldInnerLinkId -> newGlobalLinkId
      const newInnerLinks: Array<[number, string, number, string, number, string]> = []

      for (const l of rawInnerLinks) {
        const nid = allocLink()
        innerLinkMap.set(l[0], nid)
        newInnerLinks.push([nid, l[1], l[2], l[3], l[4], l[5]])
      }

      const clonedByInnerId = new Map<string, UiNode>()
      for (const inner of rawInnerNodes) {
        if (inner === null || typeof inner !== 'object' || Array.isArray(inner)) continue
        const innerId = String(inner.id)
        const namespacedId = `${outerId}:${innerId}`
        const cloned: UiNode = {
          ...inner,
          id: namespacedId,
          inputs: Array.isArray(inner.inputs)
            ? inner.inputs.map(inp => (inp !== null && typeof inp === 'object' ? { ...inp } : inp))
            : [],
          outputs: Array.isArray(inner.outputs)
            ? inner.outputs.map(out => (out !== null && typeof out === 'object' ? { ...out } : out))
            : [],
        }
        const ov = proxyOverrides.get(innerId)
        if (ov !== undefined) {
          if (cloned.widgets_values !== null && typeof cloned.widgets_values === 'object' && !Array.isArray(cloned.widgets_values)) {
            cloned.widgets_values = { ...(cloned.widgets_values as Record<string, unknown>), ...Object.fromEntries(ov) }
          }
        }
        clonedByInnerId.set(innerId, cloned)
        clonedInnerNodes.push(cloned)
      }

      // 内部 → 内部连线重写 id
      const innerGlobalLinks: Array<[number, string, number, string, number, string]> = []
      for (const [newId, origId, origSlot, tgtId, tgtSlot, type] of newInnerLinks) {
        if (origId === inputNodeId || tgtId === outputNodeId) continue
        innerGlobalLinks.push([newId, `${outerId}:${origId}`, origSlot, `${outerId}:${tgtId}`, tgtSlot, type])
      }

      // 将子图内节点的 input.link / output.links 同步到新 link id
      for (const [innerId, cloned] of clonedByInnerId) {
        for (const inp of cloned.inputs ?? []) {
          if (inp !== null && typeof inp === 'object' && typeof inp.link === 'number') {
            const mapped = innerLinkMap.get(inp.link)
            inp.link = mapped ?? null
          }
        }
        for (const out of cloned.outputs ?? []) {
          if (out !== null && typeof out === 'object' && Array.isArray(out.links)) {
            out.links = (out.links as unknown[])
              .map(lid => (typeof lid === 'number' ? innerLinkMap.get(lid) : undefined))
              .filter((lid): lid is number => typeof lid === 'number')
          }
        }
        void innerId
      }

      // 边界输入：外层 node.inputs[slotIdx].link → 内部节点连接自 inputNodeId:slotIdx 的目标
      const outerInputs = Array.isArray(node.inputs) ? node.inputs : []
      for (let slotIdx = 0; slotIdx < outerInputs.length; slotIdx += 1) {
        const outerInp = outerInputs[slotIdx]
        if (outerInp === null || typeof outerInp !== 'object' || typeof outerInp.link !== 'number') continue
        const outerLink = linkById.get(outerInp.link)
        if (outerLink === undefined) continue
        outLinks.delete(outerLink[0])

        for (const [, origId, origSlot, tgtId, tgtSlot, type] of newInnerLinks) {
          if (origId !== inputNodeId || origSlot !== slotIdx) continue
          const targetNode = clonedByInnerId.get(tgtId)
          if (targetNode === undefined) continue
          const bridgedId = allocLink()
          const targetInput = targetNode.inputs?.[tgtSlot]
          if (targetInput !== undefined && targetInput !== null && typeof targetInput === 'object') {
            targetInput.link = bridgedId
          }
          innerGlobalLinks.push([bridgedId, outerLink[1], outerLink[2], `${outerId}:${tgtId}`, tgtSlot, type])
        }
      }

      // 边界输出：内部节点连接至 outputNodeId:slotIdx 的源 → 外层 node.outputs[slotIdx].links 的目标
      const outerOutputs = Array.isArray(node.outputs) ? node.outputs : []
      for (let slotIdx = 0; slotIdx < outerOutputs.length; slotIdx += 1) {
        const outerOut = outerOutputs[slotIdx]
        if (outerOut === null || typeof outerOut !== 'object' || !Array.isArray(outerOut.links)) continue
        const innerSrc = newInnerLinks.find(([, origId, , tgtId, tgtSlot]) => (
          tgtId === outputNodeId && tgtSlot === slotIdx && origId !== inputNodeId
        ))
        if (innerSrc === undefined) continue

        for (const rawOuterLinkId of outerOut.links as unknown[]) {
          if (typeof rawOuterLinkId !== 'number') continue
          const outerLink = linkById.get(rawOuterLinkId)
          if (outerLink === undefined) continue
          outLinks.set(rawOuterLinkId, [rawOuterLinkId, `${outerId}:${innerSrc[1]}`, innerSrc[2], outerLink[3], outerLink[4], outerLink[5]])
        }
      }

      const expanded = expandGraph(clonedInnerNodes, innerGlobalLinks, depth + 1)
      outNodes.push(...expanded.nodes)
      for (const l of expanded.links) outLinks.set(l[0], l)
    }

    return { nodes: outNodes, links: [...outLinks.values()] }
  }

  const flattened = expandGraph(rawNodes, rawLinks, 0)
  if (expandedCount > 0) {
    notes.push(`已展开 ${expandedCount} 个 ComfyUI 原生子图节点（Subgraph）。`)
  }
  return flattened
}

/**
 * UI 格式 → API 格式。
 *
 * 需要 `/object_info`：widget 顺序只能从节点定义里读，猜不出来。
 * 缺某个节点定义时该节点会被跳过并记一条 note（同时返回 `skippedTypes` 与 `danglingLinks`），
 * 而不是让整份工作流失败。
 *
 * @param ui - UI 格式工作流。
 * @param objectInfo - `/object_info` 的返回。
 */
export function convertUiToApi(ui: UiWorkflow, objectInfo: Record<string, unknown>): UiConversion {
  const notes: string[] = []
  const flattened = flattenSubgraphs(ui, notes)
  const nodes = flattened.nodes
  const links = linkMapOf(flattened.links)
  // `nodes` 里混进 null / 数组是真实会发生的（手改过的、别的工具导出的 JSON）。
  // 直接 `node.id` 会抛 TypeError，最后变成 500 + 内部栈文本 —— 那不该是
  // "用户粘了一份坏 JSON"得到的回应。
  const byId = new Map<string, UiNode>()
  let malformed = 0
  for (const node of nodes) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) {
      malformed += 1
      continue
    }
    byId.set(String((node as UiNode).id), node as UiNode)
  }

  const workflow: ApiWorkflow = {}
  const skippedTypesSet = new Set<string>()
  let skipped = 0
  let muted = 0
  let placeholders = 0
  let bypassed = 0

  for (const node of nodes) {
    // 结构不合法的条目上面已经数过，这里跳过（不能再 `node.type`）
    if (node === null || typeof node !== 'object' || Array.isArray(node)) continue
    const type = typeof node.type === 'string' ? node.type : ''
    if (type === '') continue
    if (UI_ONLY.has(type)) continue
    // mode: 0=正常, 2=静音, 4=旁路。两者都不写进提交：
    // - 旁路：下游对它的引用由 resolveOrigin 顺到它同类型的输入上（直通）；
    //   若把它也提交，它会成为没有下游的孤立节点被执行，反而报类型错。
    // - 静音：真不执行。
    if (node.mode === 2 || node.mode === 4) {
      if (node.mode === 2) muted += 1
      else bypassed += 1
      continue
    }

    const spec = objectInfo[type] as { input?: NodeInputSpec } | undefined
    if (spec === undefined) {
      notes.push(`节点 ${node.id}（${type}）不在 /object_info 里，已跳过（可能缺自定义节点）。`)
      skippedTypesSet.add(type)
      skipped += 1
      continue
    }

    const inputs: Record<string, unknown> = {}
    const specInput = spec.input ?? {}

    // 1. 连线：节点上明确标了 link 的输入。
    for (const input of node.inputs ?? []) {
      if (input === null || typeof input !== 'object') continue
      const name = typeof input.name === 'string' ? input.name : ''
      const linkId = input.link
      if (name === '' || typeof linkId !== 'number') continue
      const resolved = resolveOrigin(linkId, byId, links)
      if (resolved === undefined) continue
      inputs[name] = resolved.kind === 'link' ? [resolved.nodeId, resolved.slot] : resolved.value
    }

    // 2. widget 值。
    const specs = widgetSpecsOf(specInput)
    for (const [name, value] of Object.entries(widgetValuesOf(node, [...specs.keys()]))) {
      if (name in inputs) continue // 连线优先

      // UI 里有些 combo 的"当前值"其实是提示文案（"Select Wildcard 🟢 Full Cache"、
      // "Select the LoRA to add to the text"），提交上去 ComfyUI 会判 value_not_in_list。
      // 不在候选里的就丢掉，让它用节点默认。
      const options = comboOptionsOf(specs.get(name))
      if (options !== undefined && typeof value === 'string' && value !== '' && !options.includes(value)) {
        // 占位值不能用；但整个删掉会让必填项缺失，所以退到第一个有效选项。
        const fallback = options[0]
        placeholders += 1
        if (fallback !== undefined) inputs[name] = fallback
        continue
      }
      inputs[name] = value
    }

    workflow[String(node.id)] = {
      class_type: type,
      inputs,
      ...(typeof node.title === 'string' && node.title !== '' ? { _meta: { title: node.title } } : {}),
    }
  }

  // 检查悬空连线（上游节点被跳过或不存在）
  const danglingLinks: DanglingLink[] = []
  for (const [nodeId, node] of Object.entries(workflow)) {
    for (const [input, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value) && value.length === 2 && typeof value[1] === 'number') {
        const targetNodeId = String(value[0])
        if (!(targetNodeId in workflow)) {
          danglingLinks.push({ nodeId, input, targetNodeId })
        }
      }
    }
  }

  if (skipped > 0) notes.push(`${skipped} 个节点的定义缺失，转换结果可能无法直接运行。`)
  if (danglingLinks.length > 0) notes.push(`检测到 ${danglingLinks.length} 条悬空连线（上游节点缺失），可能导致工作流无法运行。`)
  if (malformed > 0) notes.push(`${malformed} 个节点条目的结构不合法（不是对象），已跳过。`)
  if (muted > 0) notes.push(`${muted} 个节点在 UI 里被静音（不执行），已跳过。`)
  if (bypassed > 0) notes.push(`${bypassed} 个节点在 UI 里被旁路，已按直通接续下游。`)
  if (placeholders > 0) notes.push(`${placeholders} 个下拉框的当前值是界面提示语（不是有效选项），已按节点默认处理。`)
  if (Object.keys(workflow).length === 0) notes.push('转换后没有任何节点可提交。')

  return {
    workflow,
    notes,
    ...(skippedTypesSet.size > 0 ? { skippedTypes: [...skippedTypesSet] } : {}),
    ...(danglingLinks.length > 0 ? { danglingLinks } : {}),
  }
}
