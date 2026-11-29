/**
 * 统一素材模型工具：`comfyui_material`。
 *
 * 与既有 `comfyui_pose` / `comfyui_costume` / `comfyui_character` 共存：
 * - 覆盖新接入的「外观图鉴（atlas，7,389 词条 + 246 组合卡）」、「个人素材库（personal）」
 *   以及跨所有已注册素材库的统一检索/取用；
 * - **给 `query` / 筛选条件是搜索，给 `ref`（如 `atlas:XG002`、`personal:oc_01`）是取用落盘**。
 */
import { MATERIAL_ROLES, isMaterialRole } from '../../../shared/materials/types.js'
import type { MaterialHit, MaterialRegistry } from '../../../shared/materials/types.js'
import { isFillerTail } from '../../../shared/search/fallback.js'
import { asString } from '../../../shared/tools/types.js'
import type { ToolSpec } from '../../../shared/tools/types.js'

export interface MaterialToolDeps {
  registry: MaterialRegistry
  uploadsDir: () => string
}

function clipText(text: string | undefined, max = 140): string | undefined {
  if (text === undefined || text === '') return undefined
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function brief(item: MaterialHit): Record<string, unknown> {
  const desc = clipText(item.description)
  return {
    ref: item.ref,
    pack: item.packId,
    role: item.role,
    name: item.name,
    ...(item.en === undefined ? {} : { en: item.en }),
    taxonomy: item.taxonomy,
    ...(item.prompt === undefined ? {} : { prompt: item.prompt }),
    ...(desc === undefined ? {} : { description: desc }),
    slots: item.media.map(m => m.slot),
    ...(item.adult === true ? { adult: true } : {}),
  }
}

function searchMaterials(deps: MaterialToolDeps, args: Record<string, unknown>): Record<string, unknown> {
  const pack = asString(args.pack, 'all').trim() || 'all'
  const query = asString(args.query).trim()
  const roleRaw = asString(args.role).trim()
  const category = asString(args.category).trim()
  const subcategory = asString(args.subcategory).trim()
  const onlySafe = args.onlySafe === true
  const limit = Math.min(Math.max(Number(args.limit ?? 10) || 10, 1), 30)

  if (roleRaw !== '' && !isMaterialRole(roleRaw)) {
    return { ok: false, error: `role 只能是 ${MATERIAL_ROLES.join(' / ')}，收到「${roleRaw}」。` }
  }
  const knownPacks = deps.registry.listPacks().map(p => p.id)
  if (pack !== 'all' && !knownPacks.includes(pack)) {
    return { ok: false, error: `pack 只能是 all / ${knownPacks.join(' / ')}，收到「${pack}」。` }
  }

  // 组合卡检索模式（图鉴 246 套系统搭配 + 个人组合卡）
  if (args.collections === true) {
    const res = deps.registry.listCollections({ pack, query, limit })
    return {
      ok: true,
      mode: 'collections',
      pack,
      total: res.total,
      collections: res.items.map(col => ({
        ref: col.ref,
        pack: col.packId,
        name: col.name,
        ...(col.description === undefined ? {} : { description: col.description }),
        ...(col.palette === undefined ? {} : { palette: col.palette }),
        refs: col.refs,
        ...(col.prompt === undefined ? {} : { prompt: col.prompt }),
      })),
      hint: '把某套组合卡里的 prompt 直接拼进提示词，或取其中某条 ref 传给本工具查看详情/取图。',
    }
  }

  const result = deps.registry.search({
    pack,
    query,
    role: roleRaw === '' ? '' : roleRaw,
    category,
    subcategory,
    onlySafe,
    limit,
  })

  if (result.items.length === 0) {
    const unfiltered = deps.registry.search({ pack, query, limit: 1 }).total
    return {
      ok: true,
      mode: 'search',
      pack,
      total: 0,
      items: [],
      packs: deps.registry.listPacks().map(p => ({ id: p.id, name: p.name, count: p.count })),
      note: unfiltered === 0
        ? '没有匹配的素材。换个关键词（中英文皆可），或把 pack 设为 "all" 跨库搜索。'
        : `有 ${unfiltered} 条符合关键词，但被 role / category / subcategory / onlySafe 过滤掉了。去掉筛选再查。`,
    }
  }

  // 单包查发生实词砍尾时拒绝误导性宽结果
  if (result.fellBack === true && !isFillerTail(result.droppedTail ?? '')) {
    return {
      ok: false,
      mode: 'search',
      pack,
      matchedQuery: result.usedQuery,
      droppedTail: result.droppedTail,
      error: `「${query}」没命中。自动砍短成「${result.usedQuery}」查到 ${result.total} 条，但砍掉的「${result.droppedTail}」是实词 —— 结果可能不包含它。`,
      hint: '换更精准的词（如英文术语、画风名、单品名），或设 pack: "all" 跨库检索。',
    }
  }

  return {
    ok: true,
    mode: 'search',
    pack,
    total: result.total,
    ...(result.countsByPack === undefined ? {} : { countsByPack: result.countsByPack }),
    items: result.items.map(brief),
    ...(result.fellBack === true
      ? {
        matchedQuery: result.usedQuery,
        droppedTail: result.droppedTail,
        matchedHint: `「${query}」没命中，砍掉「${result.droppedTail}」后按「${result.usedQuery}」查到 ${result.total} 条。`,
      }
      : {}),
    hint: '传 ref（如 "atlas:XG002" 或 "personal:p_xxx"）取完整描述/提示词并落盘参考图；也可把 ref 直接传给 comfyui_compose 的 materials。',
  }
}

async function fetchMaterial(deps: MaterialToolDeps, ref: string, slot: string, sizeArg: unknown): Promise<Record<string, unknown>> {
  const entry = deps.registry.getEntry(ref)
  if (entry === undefined) {
    return { ok: false, error: `找不到素材：${ref}。请先搜索拿到正确的 ref（格式为 packId:id）。` }
  }

  const baseInfo = {
    ref: entry.ref,
    pack: entry.packId,
    packName: entry.packName,
    role: entry.role,
    name: entry.name,
    ...(entry.en === undefined ? {} : { en: entry.en }),
    ...(entry.subtitle === undefined ? {} : { subtitle: entry.subtitle }),
    taxonomy: entry.taxonomy,
    tags: entry.tags,
    ...(entry.description === undefined ? {} : { description: entry.description }),
    ...(entry.prompt === undefined ? {} : { prompt: entry.prompt }),
    ...(entry.negativePrompt === undefined ? {} : { negativePrompt: entry.negativePrompt }),
    ...(entry.extra?.designTip !== undefined ? { designTip: entry.extra.designTip } : {}),
    slots: entry.media.map(m => ({ slot: m.slot, label: m.label })),
  }

  // 纯提示词卡（0 张图）无需落盘
  if (entry.media.length === 0) {
    return {
      ok: true,
      mode: 'fetch',
      file: null,
      material: baseInfo,
      next: '这是纯提示词素材卡（无图片），直接把 prompt / negativePrompt 拼进生成参数即可。',
    }
  }

  const size = asString(sizeArg, 'full') === 'thumb' ? 'thumb' : 'full'
  try {
    const out = await deps.registry.materialize(ref, slot, size, deps.uploadsDir())
    return {
      ok: true,
      mode: 'fetch',
      file: out.file,
      mediaType: out.mediaType,
      ...(out.cropped === undefined ? {} : { cropped: out.cropped }),
      ...(out.crop === undefined ? {} : { crop: out.crop }),
      ...(out.note === undefined ? {} : { note: out.note }),
      material: baseInfo,
      next: out.cropped === false
        ? '未裁切为单格，优先把 material.prompt 拼进提示词，不要直接把整张拼图板喂给参考图槽。'
        : '可把 file 传给工作流图片槽，或直接传 ref 给 comfyui_compose 的 materials 自动装配。',
    }
  } catch (error) {
    return {
      ok: false,
      error: `素材图取不到：${error instanceof Error ? error.message : String(error)}`,
      material: baseInfo,
      hint: '远端图床不可用时仍可使用 material.prompt / description 里的中英文术语。',
    }
  }
}

export function materialTool(deps: MaterialToolDeps): ToolSpec {
  return {
    name: 'comfyui_material',
    description:
      '统一素材中心工具：覆盖「外观图鉴（atlas，7389 配图词条 + 246 系统角色组合卡，含发型/表情/画风/镜头构图/服饰/配饰/材质）」、'
      + '「个人素材库（personal，用户自存的 OC 设定、画风配方、提示词卡与相册收藏）」以及跨库联合搜索（也包含姿势/衣装/角色库）。'
      + '**给 `query` / 筛选是搜索**；**给 `ref`（如 `atlas:XG002`、`personal:p_xxx`）是取完整描述、提示词并落盘参考图**。'
      + '设 `collections: true` 可检索 246 套系统角色组合卡及个人组合卡。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        pack: {
          type: 'string',
          description: '指定库：all（默认，跨库搜）/ atlas（外观图鉴）/ personal（个人素材库）/ costumes-real / costumes-anime / poses / characters。',
        },
        query: { type: 'string', description: '中英文关键词（空格分隔 AND），如「美漫」「清线」「短发」「韩漫」「OC」。给 ref 时忽略。' },
        role: {
          type: 'string',
          enum: [...MATERIAL_ROLES],
          description: '按语义角色筛选：character / pose / costume / style / detail / scene / prompt / other。',
        },
        category: { type: 'string', description: '按一级分类筛选（如图鉴的「画风与视觉表现」「头发与发型」）。' },
        subcategory: { type: 'string', description: '按二级分类筛选（如图鉴的「各地漫画与动画表现」）。' },
        onlySafe: { type: 'boolean', description: '仅返回常规（非成人向）条目，默认 false。' },
        collections: { type: 'boolean', description: '设为 true 时检索角色组合卡（图鉴 246 套系统搭配 + 个人组合卡）。' },
        limit: { type: 'integer', description: '返回条数，默认 10，上限 30。' },
        ref: { type: 'string', description: '全局素材引用（如 atlas:XG002 / personal:p_xxx）。**给了它就取详情与落盘图，不是搜索。**' },
        slot: { type: 'string', description: '多图素材指定槽位（如图鉴 main/wearing/fullbody、角色 turnaround/outfit、姿势 front/side）。' },
        size: { type: 'string', enum: ['thumb', 'full'], description: '取图尺寸，默认 full。' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async args => {
      const ref = asString(args.ref).trim()
      if (ref !== '') return fetchMaterial(deps, ref, asString(args.slot).trim(), args.size)
      return searchMaterials(deps, args)
    },
  }
}
