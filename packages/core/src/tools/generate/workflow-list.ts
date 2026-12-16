import { availableModels, missingModels, suggestModels } from '../../comfy/index.js'
import { listEntries, normalizedPresets } from '../../workflow/index.js'
import type { WorkflowIOSurface } from '../../workflow/types.js'
import { asString } from '../types.js'
import type { ToolDeps } from '../types.js'

/**
 * 列表项（**模型侧**）：够判断「该用哪个」，又不把节点拓扑塞进上下文。
 *
 * 与面板侧那份（`panel-workflow/server/workflows-api.ts` 的 `toPanelItem`）字段已分叉，
 * 理由见那边的注释。共同字段（workflowId / title / description / undescribed / enabled）
 * 由 `tests/workflow-list-shape.test.mjs` 钉住不能漂。
 */
export function toModelItem(
  surface: WorkflowIOSurface,
  presetNames: readonly string[] = [],
  skill?: { hash?: string; summary?: string; highlights?: string },
): Record<string, unknown> {
  const primary = surface.models.find(model => model.primary === true) ?? surface.models[0]
  const others = surface.models.filter(model => model !== primary).map(model => model.name)
  const hasSkill = skill !== undefined
  const skillSummary = typeof skill?.summary === 'string' ? skill.summary : ''
  const skillHighlights = typeof skill?.highlights === 'string' ? skill.highlights : ''
  return {
    workflowId: surface.workflowId,
    title: surface.title,
    description: surface.description,
    undescribed: surface.description === '',
    hasSkill,
    ...(skillSummary === '' ? {} : { skillSummary }),
    ...(skillHighlights === '' || skillHighlights === skillSummary ? {} : { skillHighlights }),
    models: {
      primary: primary?.name ?? '',
      kind: primary?.kind ?? '',
      others,
    },
    inputKinds: [...new Set(surface.inputs.map(slot => slot.type).filter(type => type !== 'number' && type !== 'boolean' && type !== 'enum'))],
    inputs: surface.inputs.map(slot => ({ name: slot.name, type: slot.type, required: slot.required })),
    outputs: surface.outputs.map(slot => ({ kind: slot.kind, count: slot.count })),
    nodes: surface.meta.nodeCount,
    enabled: surface.enabled,
    // 预设名列表：模型据此知道能 `comfyui_run { preset }` 套哪几组常用参数
    ...(presetNames.length === 0 ? {} : { presets: [...presetNames] }),
  }
}

/**
 * 列出可用工作流（`comfyui_workflow` 的列表路径）。
 *
 * 用户没指定工作流时，模型全靠这个清单挑。所以每项都带**模型名**与**作用备注** ——
 * 这两个是区分"同名但不同底模/不同用途"的唯一依据，只给 id 等于让模型瞎猜。
 *
 * @param deps - 依赖（工作流目录）。
 * @param args - `q` / `inputs` / `includeDisabled`。
 */
export async function listWorkflows(deps: ToolDeps, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const query = asString(args.q).trim().toLowerCase()
  const wantInput = asString(args.inputs).trim().toLowerCase()
  const explicitRefresh = args.refresh === true
  const listed = deps.driver !== undefined
    ? await deps.driver.workflows.list({ refresh: explicitRefresh })
    : undefined
  const { entries, broken } = listed ?? listEntries(deps.workflowsDir)

  // 本机有哪些模型：拿不到 object_info（ComfyUI 离线）就跳过这项检查，
  // 而不是把"没联网"报成"缺模型"。
  let available: Set<string> | null = listed !== undefined ? listed.available : null
  if (listed === undefined) {
    try {
      available = availableModels(await deps.client!.objectInfo(explicitRefresh))
    } catch {
      available = null
    }
  }

  // 被停用的工作流默认不出现在清单里：它们不该被模型挑中。
  const showDisabled = args.includeDisabled === true
  const hidden = showDisabled ? 0 : entries.filter(entry => !entry.surface.enabled).length
  const visible = showDisabled ? entries : entries.filter(entry => entry.surface.enabled)

  const cached = deps.driver !== undefined
    ? deps.driver.nodes.lastInfoWasCached()
    : deps.client!.lastInfoWasCached !== false
  if (
    available !== null
    && !explicitRefresh
    && cached
    && visible.some(entry => missingModels(entry.surface.models, available as Set<string>).length > 0)
  ) {
    try {
      const refreshed = deps.driver !== undefined
        ? await deps.driver.nodes.objectInfo(true)
        : await deps.client!.objectInfo(true)
      available = availableModels(refreshed)
    } catch {
      // 刷新失败沿用初版结果
    }
  }

  const items = visible
    .map(entry => {
      // 与运行侧共用同一份归一化：各写一份的话会出现"清单里列着 broken、点了却说没有"
      const presets = Object.keys(normalizedPresets(entry.meta?.presets))
      const item = toModelItem(entry.surface, presets, entry.skill)
      if (available === null) return item
      const missing = missingModels(entry.surface.models, available)
      if (missing.length === 0) return item
      const primary = entry.surface.models.find(model => model.primary === true) ?? entry.surface.models[0]
      return {
        ...item,
        missingModels: missing,
        modelHint: `本机没有：${missing.join('、')}。可用的替代：${suggestModels(available, primary?.kind ?? 'checkpoint').join('、') || '（一个都没有）'}`,
      }
    })
    .filter(item => {
      // 按输入类型筛：找"能吃图 / 吃音频的工作流"时用这个，比让模型自己翻 inputKinds 强
      if (wantInput !== '') {
        const slots = Array.isArray(item.inputs) ? (item.inputs as Array<{ name?: unknown; type?: unknown }>) : []
        const matched = slots.filter(slot => String(slot.type ?? '').toLowerCase() === wantInput)
        if (matched.length === 0) return false
        const names = matched.map(slot => String(slot.name ?? ''))
        if (wantInput === 'audio') {
          item.audioSlots = names
          item.needsAudio = true
        } else {
          // 把"该往哪个键里传图"直接告诉模型，省掉一次 inspect
          item.imageSlots = names
          item.needsImage = wantInput === 'image'
        }
      }
      if (query === '') return true
      const haystack = `${String(item.title)} ${String(item.description)} ${String((item.models as { primary?: unknown }).primary)}`.toLowerCase()
      return haystack.includes(query)
    })

  return {
    ok: true,
    mode: 'list',
    count: items.length,
    workflows: items,
    ...(broken.length > 0 ? { broken, brokenHint: '这些文件不是可用的 API 格式工作流，已跳过。' } : {}),
    ...(hidden > 0 ? { hiddenCount: hidden, hiddenHint: `另有 ${hidden} 个工作流被停用（面板里可重新启用）。` } : {}),
    ...(items.length === 0 && broken.length === 0
      ? {
        // 按输入类型筛空时要专门说 —— 通用那句会让人以为"一个工作流都没有"
        hint: wantInput === ''
          ? '没有可用的工作流。用面板启用一个，或导入一份 API 格式工作流（ComfyUI 里 Export (API)）。'
          : `本机没有需要 ${wantInput} 输入的工作流。去掉 inputs 参数可以看全部。`,
      }
      : {}),
  }
}
