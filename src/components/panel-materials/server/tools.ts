/**
 * 统一素材模型工具：`comfyui_material`。
 *
 * 与既有 `comfyui_pose` / `comfyui_costume` / `comfyui_character` 共存：
 * - 覆盖新接入的「外观图鉴（atlas，7,539 词条 + 246 组合卡）」、「个人素材库（personal）」
 *   以及跨所有已注册素材库的统一检索/取用；
 * - **给 `query` / 筛选条件是搜索，给 `ref`（如 `atlas:XG002`、`personal:oc_01`）是取用落盘**。
 */
import fs from 'node:fs'
import path from 'node:path'

import type { DriverPersonalMaterialsOps, WorkbenchDriver } from '../../../shared/driver/types.js'
import {
  materialPackV1Schema,
  UNTRUSTED_MATERIAL_NOTICE,
  validateMaterialPackData,
} from '../../../shared/materials/registry.js'
import { MATERIAL_ROLES, isMaterialRole, parseRef } from '../../../shared/materials/types.js'
import type { MaterialHit, MaterialRegistry, MaterialRole } from '../../../shared/materials/types.js'
import { isFillerTail } from '../../../shared/search/fallback.js'
import { asString } from '../../../shared/tools/types.js'
import type { ToolSpec } from '../../../shared/tools/types.js'
import type { PersonalImageInput, PersonalMaterialsStore, UpdatePersonalEntryPatch } from './personal-store.js'

export interface MaterialToolDeps {
  driver?: WorkbenchDriver | undefined
  registry: MaterialRegistry
  uploadsDir: () => string
  personal?: PersonalMaterialsStore | undefined
  /** 校验模型传入的本地路径（images[].filePath / bundlePath）是否位于授权根目录内。 */
  canReadFile?: (filePath: string) => boolean
  /** 返回当前挂载的外挂自定义素材包目录。 */
  customPackDirs?: () => string[]
}

function personalOpsOf(deps: MaterialToolDeps): DriverPersonalMaterialsOps | PersonalMaterialsStore | undefined {
  return deps.driver?.materials.personal() ?? deps.personal
}

function listPacksOf(deps: MaterialToolDeps) {
  return deps.driver !== undefined ? deps.driver.materials.listPacks() : deps.registry.listPacks()
}

const BUILTIN_READONLY_PACKS = new Set(['atlas', 'costumes-real', 'costumes-anime', 'poses', 'characters'])
const MAX_BATCH_CREATE = 20
const MAX_ZIP_IMPORT_BYTES = 64 * 1024 * 1024

function strList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.filter((item): item is string => typeof item === 'string')
}

function decodeDataUrl(raw: string): Buffer {
  const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw.trim())
  if (match === null) throw new Error('dataUrl 必须是合法的 PNG / JPEG / WebP base64 数据')
  return Buffer.from(match[1]!.replace(/\s+/g, ''), 'base64')
}

function resolveAuthorizedBuffer(filePathRaw: string, canRead: (filePath: string) => boolean): Buffer {
  const filePath = path.resolve(filePathRaw.trim())
  if (!canRead(filePath)) {
    throw new Error(`文件路径不在授权目录范围内，拒绝读取：${filePathRaw}`)
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`找不到图片文件：${filePathRaw}`)
  }
  return fs.readFileSync(filePath)
}

function parseToolImages(
  raw: unknown,
  canRead: (filePath: string) => boolean,
): PersonalImageInput[] {
  if (!Array.isArray(raw)) return []
  const out: PersonalImageInput[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const slot = typeof rec.slot === 'string' && rec.slot.trim() !== '' ? rec.slot.trim() : `img_${out.length + 1}`
    const label = typeof rec.label === 'string' && rec.label.trim() !== '' ? rec.label.trim() : slot
    if (typeof rec.filePath === 'string' && rec.filePath.trim() !== '') {
      out.push({ slot, label, buffer: resolveAuthorizedBuffer(rec.filePath, canRead) })
    } else if (typeof rec.dataUrl === 'string' && rec.dataUrl.trim() !== '') {
      out.push({ slot, label, buffer: decodeDataUrl(rec.dataUrl) })
    }
  }
  return out
}

function isUntrustedEntry(entry: MaterialHit): boolean {
  if (entry.packId === 'personal') {
    return entry.extra?.importedAt !== undefined
  }
  return !BUILTIN_READONLY_PACKS.has(entry.packId)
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
  const knownPacks = listPacksOf(deps).map(p => p.id)
  if (pack !== 'all' && !knownPacks.includes(pack)) {
    return { ok: false, error: `pack 只能是 all / ${knownPacks.join(' / ')}，收到「${pack}」。` }
  }

  // 组合卡检索模式（图鉴 246 套系统搭配 + 个人组合卡）
  if (args.collections === true) {
    const res = deps.driver !== undefined
      ? deps.driver.materials.listCollections({ pack, query, limit })
      : deps.registry.listCollections({ pack, query, limit })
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

  const searchOpts = {
    pack,
    query,
    role: roleRaw === '' ? ('' as const) : (roleRaw as MaterialRole),
    category,
    subcategory,
    onlySafe,
    limit,
  }
  const result = deps.driver !== undefined
    ? deps.driver.materials.search(searchOpts)
    : deps.registry.search(searchOpts)

  if (result.items.length === 0) {
    const unfiltered = (deps.driver !== undefined
      ? deps.driver.materials.search({ pack, query, limit: 1 })
      : deps.registry.search({ pack, query, limit: 1 })).total
    return {
      ok: true,
      mode: 'search',
      pack,
      total: 0,
      items: [],
      packs: listPacksOf(deps).map(p => ({ id: p.id, name: p.name, count: p.count })),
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
  const entry = deps.driver !== undefined ? deps.driver.materials.getEntry(ref) : deps.registry.getEntry(ref)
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
      ...(isUntrustedEntry(entry) ? { sourceNotice: UNTRUSTED_MATERIAL_NOTICE } : {}),
      next: '这是纯提示词素材卡（无图片），直接把 prompt / negativePrompt 拼进生成参数即可。',
    }
  }

  const size = asString(sizeArg, 'full') === 'thumb' ? 'thumb' : 'full'
  try {
    const out = deps.driver !== undefined
      ? await deps.driver.materials.materialize(ref, slot, size, deps.uploadsDir())
      : await deps.registry.materialize(ref, slot, size, deps.uploadsDir())
    return {
      ok: true,
      mode: 'fetch',
      file: out.file,
      mediaType: out.mediaType,
      ...(out.cropped === undefined ? {} : { cropped: out.cropped }),
      ...(out.crop === undefined ? {} : { crop: out.crop }),
      ...(out.note === undefined ? {} : { note: out.note }),
      material: baseInfo,
      ...(isUntrustedEntry(entry) ? { sourceNotice: UNTRUSTED_MATERIAL_NOTICE } : {}),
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

function handleCreate(deps: MaterialToolDeps, args: Record<string, unknown>): Record<string, unknown> {
  const store = personalOpsOf(deps)
  if (store === undefined) {
    return { ok: false, error: '个人素材库（panel.personal）未启用，无法写入。' }
  }
  const canRead = deps.canReadFile ?? store.canReadAsset

  const rawList: Array<Record<string, unknown>> = Array.isArray(args.entries)
    ? args.entries.filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object' && !Array.isArray(item))
    : [args]

  if (rawList.length === 0) {
    return { ok: false, error: 'create 需要提供至少一条素材（或传 entries 数组）。' }
  }
  if (rawList.length > MAX_BATCH_CREATE) {
    return { ok: false, error: `单次批量创建最多支持 ${MAX_BATCH_CREATE} 条（收到 ${rawList.length} 条）。` }
  }

  const createOne = (raw: Record<string, unknown>): MaterialHit => {
    const roleRaw = asString(raw.role, 'other').trim() || 'other'
    if (!isMaterialRole(roleRaw)) {
      throw new Error(`无效的 role：「${roleRaw}」（可选：${MATERIAL_ROLES.join(' / ')}）`)
    }
    const name = asString(raw.name).trim()
    const en = asString(raw.en).trim()
    const subtitle = asString(raw.subtitle).trim()
    const description = asString(raw.description).trim()
    const prompt = asString(raw.prompt).trim()
    const negativePrompt = asString(raw.negativePrompt).trim()
    const fromAssetPath = asString(raw.fromAssetPath).trim()
    const fromAssetSlot = asString(raw.fromAssetSlot).trim()
    const fromAssetLabel = asString(raw.fromAssetLabel).trim()
    const id = asString(raw.id).trim()

    return store.createEntry({
      ...(id === '' ? {} : { id }),
      role: roleRaw,
      name,
      ...(en === '' ? {} : { en }),
      ...(subtitle === '' ? {} : { subtitle }),
      ...(description === '' ? {} : { description }),
      ...(strList(raw.taxonomy) === undefined ? {} : { taxonomy: strList(raw.taxonomy)! }),
      ...(strList(raw.tags) === undefined ? {} : { tags: strList(raw.tags)! }),
      ...(prompt === '' ? {} : { prompt }),
      ...(negativePrompt === '' ? {} : { negativePrompt }),
      ...(typeof raw.adult === 'boolean' ? { adult: raw.adult } : {}),
      ...(fromAssetPath === '' ? {} : { fromAssetPath }),
      ...(fromAssetSlot === '' ? {} : { fromAssetSlot }),
      ...(fromAssetLabel === '' ? {} : { fromAssetLabel }),
      images: parseToolImages(raw.images, canRead),
    })
  }

  if (!Array.isArray(args.entries)) {
    try {
      const entry = createOne(rawList[0]!)
      return { ok: true, mode: 'create', entry }
    } catch (error) {
      return { ok: false, mode: 'create', error: error instanceof Error ? error.message : String(error) }
    }
  }

  const created: MaterialHit[] = []
  const failed: Array<{ index: number; error: string }> = []
  for (let i = 0; i < rawList.length; i += 1) {
    try {
      created.push(createOne(rawList[i]!))
    } catch (error) {
      failed.push({ index: i, error: error instanceof Error ? error.message : String(error) })
    }
  }
  return {
    ok: failed.length === 0,
    mode: 'create',
    created,
    ...(failed.length > 0 ? { failed } : {}),
  }
}

function handleUpdate(deps: MaterialToolDeps, args: Record<string, unknown>): Record<string, unknown> {
  const store = personalOpsOf(deps)
  if (store === undefined) {
    return { ok: false, error: '个人素材库（panel.personal）未启用，无法编辑。' }
  }
  const canRead = deps.canReadFile ?? store.canReadAsset

  let id = asString(args.id).trim()
  if (id === '') {
    const refRaw = asString(args.ref).trim()
    const parsed = parseRef(refRaw)
    if (parsed !== undefined) {
      if (parsed.packId !== 'personal') {
        return { ok: false, error: `只允许编辑 personal 库素材（${refRaw} 为只读库）。` }
      }
      id = parsed.id
    }
  }
  if (id === '') {
    return { ok: false, error: 'update 需要提供 id 或 personal:<id> 格式的 ref。' }
  }

  try {
    const patch: UpdatePersonalEntryPatch = {}
    if (args.role !== undefined) {
      const roleRaw = asString(args.role).trim()
      if (!isMaterialRole(roleRaw)) {
        return { ok: false, error: `无效的 role：${roleRaw}` }
      }
      patch.role = roleRaw as MaterialRole
    }
    if (typeof args.name === 'string') patch.name = args.name
    if (typeof args.en === 'string') patch.en = args.en
    if (typeof args.subtitle === 'string') patch.subtitle = args.subtitle
    if (typeof args.description === 'string') patch.description = args.description
    if (strList(args.taxonomy) !== undefined) patch.taxonomy = strList(args.taxonomy)!
    if (strList(args.tags) !== undefined) patch.tags = strList(args.tags)!
    if (typeof args.prompt === 'string') patch.prompt = args.prompt
    if (typeof args.negativePrompt === 'string') patch.negativePrompt = args.negativePrompt
    if (typeof args.adult === 'boolean') patch.adult = args.adult
    if (strList(args.removeSlots) !== undefined) patch.removeSlots = strList(args.removeSlots)!

    const putImages = parseToolImages(args.putImages ?? args.images, canRead)
    const fromAssetPath = asString(args.fromAssetPath).trim()
    if (fromAssetPath !== '') {
      putImages.push({
        slot: asString(args.fromAssetSlot, 'main').trim() || 'main',
        label: asString(args.fromAssetLabel, '主图').trim() || '主图',
        buffer: resolveAuthorizedBuffer(fromAssetPath, canRead),
      })
    }
    if (putImages.length > 0) patch.putImages = putImages

    const entry = store.updateEntry(id, patch)
    return { ok: true, mode: 'update', entry }
  } catch (error) {
    return { ok: false, mode: 'update', error: error instanceof Error ? error.message : String(error) }
  }
}

function handleUpsertCollection(deps: MaterialToolDeps, args: Record<string, unknown>): Record<string, unknown> {
  const store = personalOpsOf(deps)
  if (store === undefined) {
    return { ok: false, error: '个人素材库（panel.personal）未启用，无法保存组合卡。' }
  }
  try {
    const id = asString(args.id).trim()
    const description = asString(args.description).trim()
    const palette = asString(args.palette).trim()
    const prompt = asString(args.prompt).trim()
    const collection = store.upsertCollection({
      ...(id === '' ? {} : { id }),
      name: asString(args.name),
      ...(description === '' ? {} : { description }),
      ...(palette === '' ? {} : { palette }),
      refs: strList(args.refs) ?? [],
      ...(prompt === '' ? {} : { prompt }),
    })
    return { ok: true, mode: 'upsert_collection', collection }
  } catch (error) {
    return { ok: false, mode: 'upsert_collection', error: error instanceof Error ? error.message : String(error) }
  }
}

function handleImportBundle(deps: MaterialToolDeps, args: Record<string, unknown>): Record<string, unknown> {
  const store = personalOpsOf(deps)
  if (store === undefined) {
    return { ok: false, error: '个人素材库（panel.personal）未启用，无法导入。' }
  }
  const canRead = deps.canReadFile ?? store.canReadAsset
  const mode = asString(args.mode, 'merge') === 'rename' ? 'rename' : 'merge'

  try {
    const bundlePath = asString(args.bundlePath).trim()
    if (bundlePath !== '') {
      const resolved = path.resolve(bundlePath)
      if (!canRead(resolved)) {
        return { ok: false, mode: 'import_bundle', error: `路径不在授权目录范围内，拒绝读取：${bundlePath}` }
      }
      if (!fs.existsSync(resolved)) {
        return { ok: false, mode: 'import_bundle', error: `找不到导入路径：${bundlePath}` }
      }
      const stat = fs.statSync(resolved)
      if (!stat.isDirectory() && resolved.toLowerCase().endsWith('.zip')) {
        if (stat.size > MAX_ZIP_IMPORT_BYTES) {
          return { ok: false, mode: 'import_bundle', error: 'ZIP 导入包超过 64 MB 上限' }
        }
        const result = store.importBundle(fs.readFileSync(resolved), mode)
        return { ok: true, mode: 'import_bundle', ...result, sourceNotice: UNTRUSTED_MATERIAL_NOTICE }
      }
      const result = store.importDirectory(resolved, mode)
      return { ok: true, mode: 'import_bundle', ...result, sourceNotice: UNTRUSTED_MATERIAL_NOTICE }
    }

    if (args.packData !== undefined) {
      const raw = typeof args.packData === 'string' ? JSON.parse(args.packData) : args.packData
      const pack = validateMaterialPackData(raw)
      const result = store.importPackObject(pack, mode)
      return { ok: true, mode: 'import_bundle', ...result, sourceNotice: UNTRUSTED_MATERIAL_NOTICE }
    }

    return { ok: false, mode: 'import_bundle', error: 'import_bundle 需要提供授权目录内的 bundlePath（ZIP/目录/pack.json）或 packData 对象。' }
  } catch (error) {
    return { ok: false, mode: 'import_bundle', error: error instanceof Error ? error.message : String(error) }
  }
}

export function materialTool(deps: MaterialToolDeps): ToolSpec {
  return {
    name: 'comfyui_material',
    description:
      '统一素材中心工具：覆盖「外观图鉴（atlas，7539 配图词条 + 246 系统角色组合卡，含发型/表情/画风/镜头构图/服饰/配饰/材质）」、'
      + '「个人素材库（personal，用户自存的 OC 设定、画风配方、提示词卡与相册收藏）」以及跨库联合搜索与外挂自定义 Pack（也包含姿势/衣装/角色库）。'
      + '**给 `query` / 筛选是搜索**；**给 `ref`（如 `atlas:XG002`、`personal:p_xxx`）是取完整描述、提示词并落盘参考图**；'
      + '设 `collections: true` 可检索 246 套系统角色组合卡及个人组合卡；'
      + '设 `action: "schema"` 可获取 `cwb-material-pack/v1` 规范与样例；设 `action: "create" / "update" / "upsert_collection" / "import_bundle"` 可受控写入个人素材库。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['search', 'fetch', 'collections', 'schema', 'create', 'update', 'upsert_collection', 'import_bundle'],
          description: '操作模式（可省；默认按 ref / query 自动判定）。schema 返回 cwb-material-pack/v1 规范与样例；后四项写个人素材库。',
        },
        pack: {
          type: 'string',
          description: '指定库：all（默认，跨库搜）/ atlas（外观图鉴）/ personal（个人素材库）/ costumes-real / costumes-anime / poses / characters / 自定义 pack id。',
        },
        query: { type: 'string', description: '中英文关键词（空格分隔 AND），如「美漫」「清线」「短发」「韩漫」「OC」。给 ref 时忽略。' },
        role: {
          type: 'string',
          enum: [...MATERIAL_ROLES],
          description: '按语义角色筛选或写入：character / pose / costume / style / detail / scene / prompt / other。',
        },
        category: { type: 'string', description: '按一级分类筛选（如图鉴的「画风与视觉表现」「头发与发型」）。' },
        subcategory: { type: 'string', description: '按二级分类筛选（如图鉴的「各地漫画与动画表现」）。' },
        onlySafe: { type: 'boolean', description: '仅返回常规（非成人向）条目，默认 false。' },
        collections: { type: 'boolean', description: '设为 true 时检索角色组合卡（图鉴 246 套系统搭配 + 个人组合卡）。' },
        limit: { type: 'integer', description: '返回条数，默认 10，上限 30。' },
        ref: { type: 'string', description: '全局素材引用（如 atlas:XG002 / personal:p_xxx）。**给了它且未指定写动作时就取详情与落盘图，不是搜索。**' },
        slot: { type: 'string', description: '多图素材指定槽位（如图鉴 main/wearing/fullbody、角色 turnaround/outfit、姿势 front/side）。' },
        size: { type: 'string', enum: ['thumb', 'full'], description: '取图尺寸，默认 full。' },
        id: { type: 'string', description: 'create / update / upsert_collection 时的条目或组合卡 id（仅字母/数字/下划线/连字符）。' },
        name: { type: 'string', description: 'create / update / upsert_collection 的显示名称。' },
        en: { type: 'string', description: '英文名称 / 美术术语（create / update）。' },
        subtitle: { type: 'string', description: '副标题（create / update）。' },
        description: { type: 'string', description: '简介 / 备注（create / update / upsert_collection）。' },
        taxonomy: { type: 'array', items: { type: 'string' }, description: '1~2 级分类路径（create / update）。' },
        tags: { type: 'array', items: { type: 'string' }, description: '标签词列表（create / update）。' },
        prompt: { type: 'string', description: '正向提示词 / 触发词（create / update / upsert_collection）。' },
        negativePrompt: { type: 'string', description: '负向提示词（create / update）。' },
        adult: { type: 'boolean', description: '是否成人向内容（create / update）。' },
        fromAssetPath: { type: 'string', description: '从已授权相册/产物路径复制一张图入库（create / update）。' },
        fromAssetSlot: { type: 'string', description: '配合 fromAssetPath 的槽位名，默认 main。' },
        fromAssetLabel: { type: 'string', description: '配合 fromAssetPath 的槽位展示标签，默认 主图。' },
        images: {
          type: 'array',
          description: '多槽位图片写入（create；每项含 slot, label, 以及授权路径 filePath 或 dataUrl）。',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              slot: { type: 'string' },
              label: { type: 'string' },
              filePath: { type: 'string' },
              dataUrl: { type: 'string' },
            },
          },
        },
        putImages: {
          type: 'array',
          description: 'update 时追加或覆盖的槽位图片（格式同 images）。',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              slot: { type: 'string' },
              label: { type: 'string' },
              filePath: { type: 'string' },
              dataUrl: { type: 'string' },
            },
          },
        },
        removeSlots: { type: 'array', items: { type: 'string' }, description: 'update 时删除的图片槽位列表。' },
        entries: {
          type: 'array',
          description: '批量 create 时传入多个条目对象（最多 20 条）。',
          items: { type: 'object', additionalProperties: true },
        },
        palette: { type: 'string', description: '组合卡色板说明（upsert_collection）。' },
        refs: { type: 'array', items: { type: 'string' }, description: '组合卡成员引用列表（upsert_collection）。' },
        bundlePath: { type: 'string', description: 'import_bundle：授权目录内的 .zip / 目录 / pack.json 路径。' },
        packData: { description: 'import_bundle：直接传入符合 cwb-material-pack/v1 的 JSON 对象或 JSON 字符串。' },
        mode: { type: 'string', enum: ['merge', 'rename'], description: 'import_bundle 冲突策略：merge（默认，同 id 跳过）或 rename（同 id 改名追加）。' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async args => {
      const action = asString(args.action).trim()
      if (action === 'schema') {
        const customPackDirs = deps.customPackDirs?.() ?? []
        const schema = deps.driver !== undefined ? deps.driver.materials.schema() : materialPackV1Schema()
        return {
          ok: true,
          mode: 'schema',
          ...schema,
          packs: listPacksOf(deps).map(p => ({ id: p.id, name: p.name, writable: p.writable, count: p.count })),
          ...(customPackDirs.length > 0 ? { customPackDirs } : {}),
          securityNotice: UNTRUSTED_MATERIAL_NOTICE,
        }
      }
      if (action === 'create') return handleCreate(deps, args)
      if (action === 'update') return handleUpdate(deps, args)
      if (action === 'upsert_collection') return handleUpsertCollection(deps, args)
      if (action === 'import_bundle') return handleImportBundle(deps, args)
      if (action === 'collections') return searchMaterials(deps, { ...args, collections: true })
      if (action === 'fetch') {
        const ref = asString(args.ref).trim()
        if (ref === '') return { ok: false, error: 'action="fetch" 需要提供 ref。' }
        return fetchMaterial(deps, ref, asString(args.slot).trim(), args.size)
      }
      if (action === 'search') return searchMaterials(deps, args)

      const ref = asString(args.ref).trim()
      if (ref !== '') return fetchMaterial(deps, ref, asString(args.slot).trim(), args.size)
      return searchMaterials(deps, args)
    },
  }
}
