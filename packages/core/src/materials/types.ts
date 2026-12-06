/**
 * 统一素材契约：`cwb-material-pack/v1`。
 *
 * 把外部视觉素材库（姿势 / 衣装 / 角色 / 外观图鉴）与本地个人素材库收口到同一套模型，
 * 既保留各库差异（多角度 / 多槽位 / 拼图板裁切 / 纯提示词卡 / 组合卡），又让检索、
 * 面板、模型工具和 `comfyui_compose` 走一套统一协议。
 */

/** 语义角色：用于筛选与 `comfyui_compose` 的工作流槽位匹配。 */
export type MaterialRole =
  | 'character'
  | 'pose'
  | 'costume'
  | 'style'
  | 'detail'
  | 'scene'
  | 'prompt'
  | 'other'

export const MATERIAL_ROLES: readonly MaterialRole[] = [
  'character',
  'pose',
  'costume',
  'style',
  'detail',
  'scene',
  'prompt',
  'other',
]

/** 拼图板裁切框：精确像素矩形或等分网格。 */
export type MaterialCrop =
  | {
    kind: 'rect'
    x: number
    y: number
    w: number
    h: number
    sheetW: number
    sheetH: number
  }
  | {
    kind: 'grid'
    col: number
    row: number
    cols: number
    rows: number
  }

/** 素材关联的一张图（0 张=纯提示词卡，1 张=单图，N 张=多角度或固定多槽位）。 */
export interface MaterialMedia {
  /** 槽位 id：单图库为 `default`；姿势为角度 id；角色为 `turnaround`/`outfit`…；图鉴为 `main`/`wearing`/`fullbody`。 */
  slot: string
  /** 展示标签（如「正面」「三视图」「近景」「全身」）。 */
  label: string
  /** 相对路径（远端代理路径或本地 personal 相对路径）。 */
  thumb: string
  full: string
  /** 可选宽高比（拼图板单格卡片占位用）。 */
  aspect?: number
  /** 可选裁切框（仅拼图板素材携带）。 */
  crop?: MaterialCrop
}

/** 一条统一素材记录。 */
export interface MaterialEntry {
  /** 包内稳定 id；跨包引用统一写成 `${packId}:${id}`。 */
  id: string
  role: MaterialRole
  /** 主显示名（中文优先）。 */
  name: string
  /** 英文标准名 / 美术术语。 */
  en?: string
  /** 副标题 / 细分维度。 */
  subtitle?: string
  /** 简介 / 设计要点 / 个人备注。 */
  description?: string
  /** 1~2 级分类路径，如 `['画风与视觉表现', '各地漫画与动画表现']` 或 `['春季穿搭']`。 */
  taxonomy: string[]
  /** 检索词、别名、风格标签。 */
  tags: string[]
  /** 可直接拼入正向提示词的文本（衣装 keywords / 图鉴 en / 个人提示词或 LoRA 触发词）。 */
  prompt?: string
  /** 可选负向提示词（个人库重点使用）。 */
  negativePrompt?: string
  /** 成人向标记：只用于可选收窄（`onlySafe`），不是默认过滤门槛。 */
  adult?: boolean
  media: MaterialMedia[]
  /** 原库特有扩展信息（如 designTip / styles / sourceAsset / updatedAt）。 */
  extra?: Record<string, unknown>
}

/** 检索命中条目（带所属包标识与全局引用）。 */
export interface MaterialHit extends MaterialEntry {
  packId: string
  packName: string
  /** 全局引用：`${packId}:${id}`。 */
  ref: string
}

/** 角色/外观组合卡（图鉴 246 套系统搭配 + 个人组合卡共用）。 */
export interface MaterialCollection {
  id: string
  name: string
  description?: string
  palette?: string
  /** 成员引用列表（如 `['atlas:HT012', 'atlas:AC016']`）。 */
  refs: string[]
  /** 可选预拼提示词。 */
  prompt?: string
}

/** 带包信息的组合卡命中项。 */
export interface MaterialCollectionHit extends MaterialCollection {
  packId: string
  packName: string
  ref: string
}

/** 分类计数树节点（支持 1 级或 2 级分类）。 */
export interface TaxonomyFacet {
  name: string
  count: number
  children?: Record<string, number>
}

/** 磁盘上的标准素材包文件格式。 */
export interface MaterialPackFile {
  schema: 'cwb-material-pack/v1'
  id: string
  name: string
  version: string
  kind: 'remote' | 'local'
  writable?: boolean
  defaultRole: MaterialRole
  origin?: string
  commit?: string
  license?: string
  attribution?: string
  source?: string
  entries: MaterialEntry[]
  collections?: MaterialCollection[]
}

/** 对外暴露的素材包元信息（供 `/materials/packs` 与前端子库切换栏）。 */
export interface MaterialPackManifest {
  id: string
  name: string
  version: string
  kind: 'remote' | 'local'
  writable: boolean
  defaultRole: MaterialRole
  license?: string
  attribution?: string
  source?: string
  origin?: string
  count: number
  adultCount: number
  safeCount: number
  collectionCount: number
  /** 一级分类 → 计数及可选二级子分类计数。 */
  facets: TaxonomyFacet[]
  /** 按语义角色的条目计数。 */
  roles: Record<string, number>
}

/** 检索参数。 */
export interface MaterialSearchOptions {
  /** 指定包 id；省略或 `'all'` 表示跨所有已注册包搜索。 */
  pack?: string
  query?: string
  role?: MaterialRole | ''
  /** 一级分类名。 */
  category?: string
  /** 二级分类名（可选）。 */
  subcategory?: string
  /** 只看常规（排除 `adult: true`）。默认 false。 */
  onlySafe?: boolean
  limit?: number
  offset?: number
}

/** 检索返回。 */
export interface MaterialSearchResult {
  items: MaterialHit[]
  total: number
  /** 跨库搜索时各包命中条数。 */
  countsByPack?: Record<string, number>
  usedQuery?: string
  fellBack?: boolean
  droppedTail?: string
}

/** 取图结果。 */
export interface MaterialImageResult {
  buffer: Buffer
  mediaType: string
  from: 'memory' | 'disk' | 'network' | 'local'
}

/** 落盘给工作流用的结果。 */
export interface MaterializeResult {
  file: string
  mediaType: string
  /** 仅拼图板素材出现：true=已裁成单格，false=无本地裁剪器而退回整板。 */
  cropped?: boolean
  crop?: MaterialCrop
  note?: string
}

/** 取图缓存状态。 */
export interface ImageCacheStats {
  memoryEntries: number
  diskFiles: number
  diskBytes: number
  cooldownRemainingMs: number
}

/** 运行时素材包提供者（只读外链包、老三库 Adapter、本地个人库均实现此接口）。 */
export interface MaterialPackProvider {
  readonly id: string
  manifest: () => MaterialPackManifest
  search: (options: Omit<MaterialSearchOptions, 'pack'>) => MaterialSearchResult
  get: (id: string) => MaterialEntry | undefined
  collections?: (query?: string) => MaterialCollection[]
  fetchImage: (id: string, slot: string, size: 'thumb' | 'full') => Promise<MaterialImageResult>
  /** 可选：按图板相对路径取图（远端拼图板用于同板多格共享浏览器 HTTP 缓存）。 */
  fetchFile?: (relativePath: string) => Promise<MaterialImageResult>
  materialize: (id: string, slot: string, size: 'thumb' | 'full', uploadsDir: string) => Promise<MaterializeResult>
  cacheStats?: () => ImageCacheStats
  invalidate?: () => void
}

/** 跨 entry 共享的运行时素材注册表。 */
export interface MaterialRegistry {
  register: (provider: MaterialPackProvider) => () => void
  listPacks: () => MaterialPackManifest[]
  getPack: (packId: string) => MaterialPackProvider | undefined
  search: (options: MaterialSearchOptions) => MaterialSearchResult
  getEntry: (ref: string) => MaterialHit | undefined
  listCollections: (options?: { pack?: string; query?: string; limit?: number; offset?: number }) => {
    items: MaterialCollectionHit[]
    total: number
  }
  fetchImage: (ref: string, slot: string, size: 'thumb' | 'full') => Promise<MaterialImageResult>
  materialize: (ref: string, slot: string, size: 'thumb' | 'full', uploadsDir: string) => Promise<MaterializeResult & { entry: MaterialHit }>
}

export const VALID_PACK_ID = /^[a-z0-9][a-z0-9_-]{0,48}$/

export function isValidPackId(value: unknown): value is string {
  return typeof value === 'string' && VALID_PACK_ID.test(value)
}

/** 拼全局引用。 */
export function formatRef(packId: string, id: string): string {
  return `${packId}:${id}`
}

/**
 * 解析全局引用（`${packId}:${id}`）。
 *
 * 只按第一个冒号切分，并校验 packId 不含路径字符。
 */
export function parseRef(ref: string): { packId: string; id: string } | undefined {
  const trimmed = ref.trim()
  const idx = trimmed.indexOf(':')
  if (idx <= 0 || idx === trimmed.length - 1) return undefined
  const packId = trimmed.slice(0, idx)
  const id = trimmed.slice(idx + 1)
  if (!VALID_PACK_ID.test(packId)) return undefined
  if (id === '' || id.includes('..') || id.includes('/') || id.includes('\\')) return undefined
  return { packId, id }
}

/** 判断值是否是合法 MaterialRole。 */
export function isMaterialRole(value: unknown): value is MaterialRole {
  return typeof value === 'string' && (MATERIAL_ROLES as readonly string[]).includes(value)
}
