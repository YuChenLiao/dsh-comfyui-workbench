import { exportPersonalMaterialsUrl } from '../../../client/api.js'
import type { MaterialPackManifestView } from '../../../client/api.js'
import type { Translate } from '../../../client/i18n.js'
import type { MaterialRole, TaxonomyFacet } from '@cwb/core/materials'

const ROLE_FILTERS: Array<MaterialRole | ''> = ['', 'character', 'costume', 'pose', 'style', 'detail', 'scene', 'prompt']

export type MaterialViewMode = 'entries' | 'collections'

export interface MaterialFilterBarProps {
  t: Translate
  packs: MaterialPackManifestView[]
  activePack: string
  viewMode: MaterialViewMode
  query: string
  role: MaterialRole | ''
  category: string
  subcategory: string
  onlySafe: boolean
  total: number
  packCounts: Record<string, number> | null
  currentFacets: TaxonomyFacet[]
  currentFacetNode: TaxonomyFacet | undefined
  subCategories: string[]
  hasCollections: boolean
  onSelectPack: (packId: string) => void
  onQueryChange: (q: string) => void
  onToggleSafe: (next: boolean) => void
  onToggleViewMode: (next: MaterialViewMode) => void
  onOpenNewEntry: () => void
  onOpenNewCollection: () => void
  onImportFiles: (files: FileList | null) => void
  onSelectRole: (role: MaterialRole | '') => void
  onSelectCategory: (cat: string) => void
  onSelectSubcategory: (sub: string) => void
}

/** 素材库吸顶子库切换与多级筛选栏。 */
export function MaterialFilterBar({
  t,
  packs,
  activePack,
  viewMode,
  query,
  role,
  category,
  subcategory,
  onlySafe,
  total,
  packCounts,
  currentFacets,
  currentFacetNode,
  subCategories,
  hasCollections,
  onSelectPack,
  onQueryChange,
  onToggleSafe,
  onToggleViewMode,
  onOpenNewEntry,
  onOpenNewCollection,
  onImportFiles,
  onSelectRole,
  onSelectCategory,
  onSelectSubcategory,
}: MaterialFilterBarProps): React.ReactElement {
  const totalCountAll = packs.reduce((sum, p) => sum + p.count, 0)
  const filteringAll = activePack === 'all' && viewMode === 'entries' && (query.trim() !== '' || role !== '') && packCounts !== null

  return (
    <div className="cma-bar">
      <div className="cma-packs" role="tablist" aria-label={t('tabMaterials')}>
        <button
          type="button"
          role="tab"
          aria-selected={activePack === 'all'}
          className={`cma-pack-btn${activePack === 'all' ? ' on' : ''}`}
          onClick={() => onSelectPack('all')}
        >
          <span>{t('materialsAllPacks')}</span>
          <span className="cma-pack-cnt">{filteringAll ? total : totalCountAll}</span>
        </button>
        {packs.map(p => {
          const shownCount = filteringAll ? (packCounts[p.id] ?? 0) : p.count
          const dimmed = filteringAll && shownCount === 0
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={activePack === p.id}
              className={`cma-pack-btn${activePack === p.id ? ' on' : ''}${dimmed ? ' dim' : ''}`}
              onClick={() => onSelectPack(p.id)}
            >
              <span>{p.name}</span>
              <span className="cma-pack-cnt">{shownCount}</span>
            </button>
          )
        })}
      </div>

      <div className="cma-controls">
        <input
          type="search"
          className="cma-search"
          value={query}
          onChange={e => onQueryChange(e.target.value)}
          placeholder={t('materialsSearchPh')}
        />
        <label className="cma-check">
          <input type="checkbox" checked={onlySafe} onChange={e => onToggleSafe(e.target.checked)} />
          <span>{t('materialsOnlySafe')}</span>
        </label>
        {hasCollections ? (
          <button
            type="button"
            className={`cma-chip${viewMode === 'collections' ? ' on' : ''}`}
            onClick={() => onToggleViewMode(viewMode === 'collections' ? 'entries' : 'collections')}
          >
            {t('materialsCollectionsTab')}
          </button>
        ) : null}
        {activePack === 'personal' ? (
          <>
            <button type="button" className="cma-btn cma-btn-primary" onClick={onOpenNewEntry}>
              {t('materialsNewBtn')}
            </button>
            {viewMode === 'collections' ? (
              <button type="button" className="cma-btn" onClick={onOpenNewCollection}>
                {t('materialsNewColBtn')}
              </button>
            ) : null}
            <label className="cma-btn">
              {t('materialsImportBtn')}
              <input
                type="file"
                accept=".zip,.json,application/zip,application/json"
                hidden
                onChange={e => { onImportFiles(e.target.files); e.target.value = '' }}
              />
            </label>
            <a className="cma-btn" href={exportPersonalMaterialsUrl()} download>
              {t('materialsExportBtn')}
            </a>
          </>
        ) : null}
      </div>

      {viewMode === 'entries' && activePack === 'all' ? (
        <div className="cma-facets">
          {ROLE_FILTERS.map(r => (
            <button
              key={r || 'all'}
              type="button"
              className={`cma-chip${role === r ? ' on' : ''}`}
              onClick={() => onSelectRole(r)}
            >
              {r === '' ? t('materialsRoleAll') : t(`materialsRole_${r}` as Parameters<Translate>[0])}
            </button>
          ))}
        </div>
      ) : null}

      {viewMode === 'entries' && activePack !== 'all' && currentFacets.length > 0 ? (
        <div className="cma-facets">
          <button
            type="button"
            className={`cma-chip${category === '' ? ' on' : ''}`}
            onClick={() => onSelectCategory('')}
          >
            {t('materialsAllCategories')}
          </button>
          {currentFacets.map(f => (
            <button
              key={f.name}
              type="button"
              className={`cma-chip${category === f.name ? ' on' : ''}`}
              onClick={() => onSelectCategory(f.name)}
            >
              {`${f.name} (${f.count})`}
            </button>
          ))}
        </div>
      ) : null}

      {viewMode === 'entries' && subCategories.length > 0 ? (
        <div className="cma-facets">
          <button
            type="button"
            className={`cma-chip${subcategory === '' ? ' on' : ''}`}
            onClick={() => onSelectSubcategory('')}
          >
            {t('materialsAllCategories')}
          </button>
          {subCategories.map(sub => (
            <button
              key={sub}
              type="button"
              className={`cma-chip${subcategory === sub ? ' on' : ''}`}
              onClick={() => onSelectSubcategory(sub)}
            >
              {`${sub} (${currentFacetNode?.children?.[sub] ?? 0})`}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
