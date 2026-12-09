import { apiPost, apiRequest } from './http.js'

/** 标签面板的一行。 */
export interface TagHit {
  tag: string
  kind: string
  postCount: number
  zh: string
  aliases: string[]
  category: string
  groups: string[]
}

/** 标签面板首屏要的统计。 */
export interface TagStats {
  kinds: Record<string, number>
  categories: Record<string, number>
  labels: Record<string, string>
  total: number
}

/** 「更新标签」任务的状态。 */
export interface TagSyncState {
  state: 'idle' | 'running' | 'done' | 'failed'
  stage: string
  done: number
  total: number
  message: string
  lastSuccessAt: number
  results: Array<{ kind: string; records: number; withNames: number }>
  groups: { groups: number; tags: number; failed: string[]; fromCache: boolean } | null
}

/** 查标签（面板用）。 */
export async function fetchTags(
  options: { query?: string; kind?: string; category?: string; offset?: number; limit?: number },
): Promise<{ items: TagHit[]; total: number }> {
  const bag = await apiRequest('/tags', {
    params: {
      q: options.query,
      kind: options.kind,
      category: options.category,
      offset: options.offset,
      limit: options.limit,
    },
    errorLabel: '取标签失败',
    requireHttpOk: false,
  })
  return {
    items: Array.isArray(bag.items) ? (bag.items as TagHit[]) : [],
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

/** 取标签库的统计（四类与大类的计数）。 */
export async function fetchTagStats(): Promise<TagStats> {
  const bag = await apiRequest('/tags/stats', { errorLabel: '取标签统计失败', requireHttpOk: false })
  return {
    kinds: (bag.kinds !== null && typeof bag.kinds === 'object' ? bag.kinds : {}) as Record<string, number>,
    categories: (bag.categories !== null && typeof bag.categories === 'object' ? bag.categories : {}) as Record<string, number>,
    labels: (bag.labels !== null && typeof bag.labels === 'object' ? bag.labels : {}) as Record<string, string>,
    total: typeof bag.total === 'number' ? bag.total : 0,
  }
}

function normalizeSyncState(bag: Record<string, unknown>): TagSyncState {
  return {
    state: (bag.state ?? 'idle') as TagSyncState['state'],
    stage: typeof bag.stage === 'string' ? bag.stage : '',
    done: typeof bag.done === 'number' ? bag.done : 0,
    total: typeof bag.total === 'number' ? bag.total : 0,
    message: typeof bag.message === 'string' ? bag.message : '',
    lastSuccessAt: typeof bag.lastSuccessAt === 'number' ? bag.lastSuccessAt : 0,
    results: Array.isArray(bag.results) ? (bag.results as TagSyncState['results']) : [],
    groups: (bag.groups ?? null) as TagSyncState['groups'],
  }
}

/** 开始一次标签更新（后台跑，立刻返回当前状态）。 */
export async function startTagSync(): Promise<TagSyncState> {
  return normalizeSyncState(await apiPost('/tags/sync', undefined, { errorLabel: '更新失败', requireHttpOk: false }))
}

/** 查更新进度。 */
export async function fetchTagSync(): Promise<TagSyncState> {
  return normalizeSyncState(await apiRequest('/tags/sync', { errorLabel: '更新失败', requireHttpOk: false }))
}
