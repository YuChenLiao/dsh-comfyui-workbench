/**
 * Danbooru 标签库：把角色 / 画师 / 作品 / 通用四类的 Danbooru tag 与中文名对上，供模型查询。
 *
 * 与生图组件分开：它不碰 ComfyUI，只维护一份本地标签库（`<数据目录>/danbooru/*.jsonl`）。
 * 数据来自 Danbooru 的 tags + wiki 两个接口，同步是显式动作（几千次请求，不该被动触发）。
 */
export { createTagCache, danbooruLookupTool, searchOnline, searchOnlineDetailed } from './lookup.js'
export { batchLookup, MAX_BATCH_QUERIES } from './lookup-batch.js'
export type { DanbooruDeps, TagCache } from './lookup.js'
export { danbooruSyncTool, runSync } from './sync-tool.js'
export type { SyncDefaults } from './sync-tool.js'
export { currentMirrors, fetchJson, getJson, MIRRORS, useMirrors, useTimeout } from '../../materials/danbooru/api.js'
export { TagIndex, searchTagsLinear } from '../../materials/danbooru/tag-index.js'
export type { IndexMatch, MatchHow } from '../../materials/danbooru/tag-index.js'
export { bundledDir, ownStorePath, pickNames, pruneSharedAliases, readStore, searchTags, storePath, TAG_KINDS, worthKeeping, writeStore } from '../../materials/danbooru/store.js'
export type { Match, TagKind, TagRecord } from '../../materials/danbooru/store.js'
export { syncKind } from '../../materials/danbooru/sync.js'
export type { SyncOptions, SyncProgress } from '../../materials/danbooru/sync.js'
export { importUpstream, KIND_OF_CATEGORY, parseCsvLine, rowToRecord, UPSTREAM_BASE, UPSTREAM_FILES } from '../../materials/danbooru/upstream.js'
export type { UpstreamResult, UpstreamRow } from '../../materials/danbooru/upstream.js'
export { categoryMapPath, categoryOf, GROUP_INDEX_TITLE, groupsPath, normalizeTag, parseGroupIndex, parseGroupPage, readCategoryMap, readGroups, syncGroups } from '../../materials/danbooru/groups.js'
export type { CategoryMap, GroupRecord, GroupsResult } from '../../materials/danbooru/groups.js'

/** 本组工具在 `disabledComponents` 里的开关名。 */
export const DANBOORU_COMPONENT = 'tool.danbooru'

/** 默认同步参数：先把热门段拉下来，够日常写提示词用。 */
export const DEFAULT_SYNC: { minPostCount: number; pageSize: number; maxTags: number; concurrency: number } = {
  minPostCount: 100,
  pageSize: 1000,
  maxTags: 3000,
  concurrency: 8,
}
