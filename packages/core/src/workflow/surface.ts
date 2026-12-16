import crypto from 'node:crypto'

import { inferSurface } from './infer.js'
import { bindTargetsOf } from './variables.js'
import type { ApiWorkflow, IOSlot, ModelRef, OutputSlot, WorkflowIOSurface, WorkflowMeta, WorkflowSchema } from './types.js'

const MAX_ENUM_OPTIONS = 80

/**
 * 模板内容哈希。
 *
 * IO 面 / 预检结果 / 运行记录都绑这个值：模板一改，hash 就变，缓存自然失效，
 * 也让"落盘时覆盖了别人的修改"能被发现（persist 要带 expectHash）。
 *
 * @param workflow - API 格式工作流。
 */
export function hashWorkflow(workflow: ApiWorkflow): string {
  return crypto.createHash('sha256').update(JSON.stringify(workflow)).digest('hex')
}

function bindsOverlap(a: IOSlot['bind'], b: IOSlot['bind']): boolean {
  const listA = bindTargetsOf(a)
  if (listA.length === 0) return false
  const listB = bindTargetsOf(b)
  if (listB.length === 0) return false
  return listA.some(target => listB.includes(target))
}

/** 用 schema 覆盖一个推断出来的槽位。 */
function mergeSlot(base: IOSlot, override: Partial<IOSlot> & { name: string }): IOSlot {
  const merged: IOSlot = { ...base, ...override, name: override.name }
  // schema 没写的字段保持推断值；写了空值的按"显式清空"处理。
  if (override.bind === undefined && base.bind !== undefined) merged.bind = base.bind
  return merged
}

/** 构造一条 schema 新增的手工槽位。 */
function buildDeclaredSlot(declared: Partial<IOSlot> & { name: string }): IOSlot {
  return {
    name: declared.name,
    label: declared.label ?? declared.name,
    type: declared.type ?? 'string',
    required: declared.required ?? false,
    group: declared.group ?? 'advanced',
    ...(declared.bind === undefined ? {} : { bind: declared.bind }),
    ...(declared.default === undefined ? {} : { default: declared.default }),
    ...(declared.options === undefined ? {} : { options: declared.options }),
    ...(declared.min === undefined ? {} : { min: declared.min }),
    ...(declared.max === undefined ? {} : { max: declared.max }),
    ...(declared.step === undefined ? {} : { step: declared.step }),
    ...(declared.hint === undefined ? {} : { hint: declared.hint }),
    ...(declared.secret === undefined ? {} : { secret: declared.secret }),
  }
}

/**
 * 合并推断槽位与人工声明（先按 `name` 匹配，找不到时按 `bind` 兜底），
 * 防止反推升级重命名槽位后老预设/重跑失配或产生重复槽位。
 */
function mergeDeclaredVars(inferredSlots: readonly IOSlot[], schema: WorkflowSchema | undefined): IOSlot[] {
  const declared = schema?.vars ?? []
  if (declared.length === 0) return [...inferredSlots]

  const matched = new Set<number>()
  const mergedSlots: IOSlot[] = inferredSlots.map(slot => {
    let idx = declared.findIndex((entry, i) => !matched.has(i) && entry.name === slot.name)
    if (idx < 0 && slot.bind !== undefined) {
      idx = declared.findIndex((entry, i) => !matched.has(i) && bindsOverlap(entry.bind, slot.bind))
    }
    if (idx < 0) return slot
    matched.add(idx)
    return mergeSlot(slot, declared[idx]!)
  })

  for (let i = 0; i < declared.length; i += 1) {
    if (matched.has(i)) continue
    mergedSlots.push(buildDeclaredSlot(declared[i]!))
  }
  return mergedSlots
}

/** schema 里的模型声明覆盖自动提取。 */
function mergeModels(inferred: ModelRef[], schema: WorkflowSchema | undefined): ModelRef[] {
  const declared = schema?.models
  if (declared === undefined || declared.length === 0) return inferred
  const out = declared.map(entry => ({
    name: entry.name,
    kind: entry.kind ?? 'other',
    nodeId: entry.nodeId ?? '',
    ...(entry.primary === undefined ? {} : { primary: entry.primary }),
  }))
  if (!out.some(entry => entry.primary === true) && out.length > 0 && out[0] !== undefined) out[0].primary = true
  return out
}

/**
 * 组装 IO 面（纯离线同步）。
 *
 * 优先人工声明，其次自动推断 —— 两份描述必然漂移，所以自动推断是基线，
 * schema 只覆盖要改的部分。
 */
export function buildSurface(input: {
  workflowId: string
  workflow: ApiWorkflow
  schema?: WorkflowSchema | undefined
  meta?: WorkflowMeta | undefined
}): WorkflowIOSurface {
  const { workflowId, workflow, schema, meta } = input
  const inferred = inferSurface(workflow, schema?.internalInputs ?? [])
  const declared = schema?.vars ?? []
  const slots = mergeDeclaredVars(inferred.slots, schema)

  return {
    workflowId,
    title: meta?.title ?? schema?.title ?? workflowId,
    description: meta?.description ?? schema?.description ?? '',
    workflowHash: hashWorkflow(workflow),
    enabled: (typeof meta?.enabled === 'boolean' ? meta.enabled : true),
    models: mergeModels(inferred.models, schema),
    inputs: slots,
    outputs: inferred.outputs,
    meta: {
      nodeCount: Object.keys(workflow).length,
      missingNodes: [],
      source: declared.length > 0 ? 'declared' : 'inferred',
    },
  }
}

function inputSpecFrom(objectInfo: Record<string, unknown>, classType: string, key: string): unknown {
  const nodeDef = objectInfo[classType]
  if (nodeDef === null || typeof nodeDef !== 'object') return undefined
  const input = (nodeDef as { input?: unknown }).input
  if (input === null || typeof input !== 'object') return undefined
  const bag = input as Record<string, unknown>
  for (const group of ['required', 'optional']) {
    const section = bag[group]
    if (section === null || typeof section !== 'object') continue
    if (key in (section as Record<string, unknown>)) return (section as Record<string, unknown>)[key]
  }
  return undefined
}

function fallbackSpecByInputName(objectInfo: Record<string, unknown>, key: string): unknown {
  const hits: unknown[] = []
  for (const classType of Object.keys(objectInfo)) {
    const spec = inputSpecFrom(objectInfo, classType, key)
    if (spec !== undefined) hits.push(spec)
    if (hits.length > 1) return hits[0]
  }
  return hits[0]
}

function enrichSlot(slot: IOSlot, spec: unknown): IOSlot {
  if (!Array.isArray(spec) || spec.length === 0) return slot
  const next: IOSlot = { ...slot }
  const first = spec[0]
  const meta = spec[1] !== null && typeof spec[1] === 'object' && !Array.isArray(spec[1])
    ? (spec[1] as Record<string, unknown>)
    : undefined

  // 1. tooltip → hint（仅补缺）
  if (next.hint === undefined && typeof meta?.tooltip === 'string' && meta.tooltip.trim() !== '') {
    next.hint = meta.tooltip.trim()
  }

  // 2. COMBO → enum/options（跳过 image/mask/audio 槽位，避免破坏传文件自动上传语义；超长列表截断）
  const rawOptions = Array.isArray(first)
    ? first.filter((item): item is string => typeof item === 'string')
    : first === 'COMBO' && Array.isArray(meta?.options)
      ? meta.options.filter((item): item is string => typeof item === 'string')
      : undefined

  if (rawOptions !== undefined && rawOptions.length > 0 && next.type !== 'image' && next.type !== 'mask' && next.type !== 'audio') {
    next.type = 'enum'
    if (next.options === undefined) {
      if (rawOptions.length > MAX_ENUM_OPTIONS) {
        const sliced = rawOptions.slice(0, MAX_ENUM_OPTIONS)
        if (typeof next.default === 'string' && rawOptions.includes(next.default) && !sliced.includes(next.default)) {
          sliced[sliced.length - 1] = next.default
        }
        next.options = sliced
        const note = `可选项共 ${rawOptions.length} 项（已截断展示前 ${MAX_ENUM_OPTIONS} 项）`
        next.hint = next.hint === undefined ? note : `${next.hint}（${note}）`
      } else {
        next.options = rawOptions
      }
    }
  }

  // 3. 数值约束（min / max / step，仅补缺）
  if (next.type === 'number' && meta !== undefined) {
    if (next.min === undefined && typeof meta.min === 'number' && Number.isFinite(meta.min)) next.min = meta.min
    if (next.max === undefined && typeof meta.max === 'number' && Number.isFinite(meta.max)) next.max = meta.max
    if (next.step === undefined && typeof meta.step === 'number' && Number.isFinite(meta.step) && meta.step > 0) {
      next.step = meta.step
    }
  }

  return next
}

/**
 * 纯同步用 `/object_info` 渐进增强 IO 面（不改变 `buildSurface` 的离线纯净性）：
 * - 补齐 `COMBO` 候选枚举（超长截断至 80 项）与 `enum` 类型
 * - 补齐数字槽位 `min` / `max` / `step` 与 `tooltip → hint`
 * - 若传入 `workflow`，同步补全 `missingNodes` 与真实 `output_node: true` 标记
 */
export function enrichSurfaceWithObjectInfo(
  surface: WorkflowIOSurface,
  objectInfo: unknown,
  workflow?: ApiWorkflow,
): WorkflowIOSurface {
  if (objectInfo === null || typeof objectInfo !== 'object' || Array.isArray(objectInfo)) return surface
  const info = objectInfo as Record<string, unknown>
  const knownClasses = new Set(Object.keys(info))
  if (knownClasses.size === 0) return surface

  const inputs = surface.inputs.map(slot => {
    const targets = bindTargetsOf(slot.bind)
    let spec: unknown
    if (workflow !== undefined && targets.length > 0) {
      for (const target of targets) {
        const parts = target.split('.')
        if (parts.length !== 3 || parts[1] !== 'inputs') continue
        const node = workflow[parts[0]!]
        const classType = typeof node?.class_type === 'string' ? node.class_type : ''
        if (classType === '') continue
        spec = inputSpecFrom(info, classType, parts[2]!)
        if (spec !== undefined) break
      }
    } else if (targets.length > 0) {
      const key = targets[0]!.split('.')[2] ?? slot.name
      spec = fallbackSpecByInputName(info, key)
    }
    return spec === undefined ? slot : enrichSlot(slot, spec)
  })

  const outputs: OutputSlot[] = surface.outputs.map(out => {
    const ct = typeof workflow?.[out.nodeId]?.class_type === 'string' ? String(workflow[out.nodeId]!.class_type) : ''
    const def = ct !== '' ? info[ct] : undefined
    if (def !== null && typeof def === 'object' && (def as { output_node?: unknown }).output_node === true) {
      return { ...out, outputNode: true }
    }
    return out
  })

  let missingNodes = surface.meta.missingNodes
  if (workflow !== undefined) {
    const seenOutputs = new Set(outputs.map(o => o.nodeId))
    const missingSet = new Set<string>()
    for (const [id, node] of Object.entries(workflow)) {
      if (node === null || typeof node !== 'object' || typeof node.class_type !== 'string') continue
      const ct = node.class_type
      if (!knownClasses.has(ct)) {
        missingSet.add(ct)
        continue
      }
      const def = info[ct]
      if (!seenOutputs.has(id) && def !== null && typeof def === 'object' && (def as { output_node?: unknown }).output_node === true) {
        const title = typeof node._meta?.title === 'string' && node._meta.title.trim() !== '' ? node._meta.title : ct
        outputs.push({ nodeId: id, key: 'images', kind: 'image', count: 'dynamic', label: title, outputNode: true })
        seenOutputs.add(id)
      }
    }
    missingNodes = [...missingSet]
  }

  return {
    ...surface,
    inputs,
    outputs,
    meta: {
      ...surface.meta,
      missingNodes,
    },
  }
}
