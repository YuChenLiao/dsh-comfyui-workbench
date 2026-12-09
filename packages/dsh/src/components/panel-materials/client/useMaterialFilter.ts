import { useState } from 'react'

import type { MaterialPackManifestView } from '../../../client/api.js'
import type { MaterialRole } from '@cwb/core/materials'

const LAST_PACK_KEY = 'dsh-comfyui-workbench:materials.lastPack'

function readLastPack(): string {
  try {
    const view = (globalThis as { window?: { localStorage?: Storage } }).window
    return view?.localStorage?.getItem(LAST_PACK_KEY) ?? 'all'
  } catch {
    return 'all'
  }
}

function writeLastPack(packId: string): void {
  try {
    const view = (globalThis as { window?: { localStorage?: Storage } }).window
    view?.localStorage?.setItem(LAST_PACK_KEY, packId)
  } catch {
    // 忽略存储限制
  }
}

export interface MaterialFilterState {
  activePack: string
  setActivePack: (packId: string) => void
  viewMode: 'entries' | 'collections'
  setViewMode: (mode: 'entries' | 'collections') => void
  query: string
  setQuery: (q: string) => void
  role: MaterialRole | ''
  setRole: (role: MaterialRole | '') => void
  category: string
  setCategory: (category: string) => void
  subcategory: string
  setSubcategory: (subcategory: string) => void
  currentPackMeta: MaterialPackManifestView | null
  currentFacets: NonNullable<MaterialPackManifestView['facets']>
  currentFacetNode: NonNullable<MaterialPackManifestView['facets']>[number] | undefined
  subCategories: string[]
  hasCollections: boolean
  selectPackState: (packId: string) => void
}

/**
 * 统一素材库筛选状态机：管理子库切换（含 localStorage 记忆）、视图模式、搜索词、角色/一二级分类级联。
 */
export function useMaterialFilter(packs: MaterialPackManifestView[]): MaterialFilterState {
  const [activePack, setActivePack] = useState<string>(() => readLastPack())
  const [viewMode, setViewMode] = useState<'entries' | 'collections'>('entries')
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<MaterialRole | ''>('')
  const [category, setCategory] = useState('')
  const [subcategory, setSubcategory] = useState('')

  const currentPackMeta = packs.find(p => p.id === activePack) ?? null
  const currentFacets = currentPackMeta?.facets ?? []
  const currentFacetNode = currentFacets.find(f => f.name === category)
  const subCategories = currentFacetNode?.children !== undefined ? Object.keys(currentFacetNode.children) : []
  const hasCollections = activePack === 'personal'
    || (activePack === 'all' ? packs.some(p => p.collectionCount > 0) : (currentPackMeta?.collectionCount ?? 0) > 0)

  const selectPackState = (packId: string): void => {
    setActivePack(packId)
    writeLastPack(packId)
    // 切库时清空分类与子分类：不同库的 taxonomy 不通用
    setCategory('')
    setSubcategory('')
    setRole('')
    setViewMode('entries')
  }

  return {
    activePack,
    setActivePack,
    viewMode,
    setViewMode,
    query,
    setQuery,
    role,
    setRole,
    category,
    setCategory,
    subcategory,
    setSubcategory,
    currentPackMeta,
    currentFacets,
    currentFacetNode,
    subCategories,
    hasCollections,
    selectPackState,
  }
}
