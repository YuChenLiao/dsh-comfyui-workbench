/**
 * 统一「素材库」面板：聚合个人素材库、外观图鉴、衣装（写实/二次元）、姿势与角色设定。
 *
 * 特性：
 * - 顶部子库切换 +「全部」跨库搜索（切库自动清理不兼容分类筛选，记住上次子库）；
 * - 吸顶筛选栏（搜索防抖 250ms + 请求序号守卫 + 持久化 `materials.onlySafe` 隐私开关）；
 * - 支持图鉴 9 领域 → 二级分类级联、246 套系统角色组合卡浏览与一键另存；
 * - 图鉴条目走前端 Canvas 裁切单格 PNG，100% 零依赖产出干净单格图给对话/工作流/个人库。
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import {
  deletePersonalMaterial,
  exportPersonalMaterialsUrl,
  fetchMaterialCollections,
  fetchMaterialPacks,
  importPersonalMaterials,
  materialImageUrl,
  materializeMaterial,
  savePersonalCollection,
  searchMaterials,
} from '../../../client/api.js'
import type {
  MaterialCollectionHitView,
  MaterialHitView,
  MaterialPackManifestView,
} from '../../../client/api.js'
import { addImageToConversation } from '../../../client/conversation.js'
import type { Translate } from '../../../client/i18n.js'
import { shouldAutoFill, shouldLoadMore } from '../../../client/scroll.js'
import { readPref, writePref } from '../../../shared/host/prefs.js'
import type { MaterialRole } from '../../../shared/materials/types.js'
import { cropImageUrlToPng, fetchUrlAsDataUrl } from './crop-canvas.js'
import { MaterialCard } from './MaterialCard.js'
import { MaterialDetail } from './MaterialDetail.js'
import { PersonalEditor } from './PersonalEditor.js'
import type { PersonalEditorInitial } from './PersonalEditor.js'

const PAGE = 40
const DEBOUNCE_MS = 250
const LAST_PACK_KEY = 'dsh-comfyui-workbench:materials.lastPack'

const ROLE_FILTERS: Array<MaterialRole | ''> = ['', 'character', 'costume', 'pose', 'style', 'detail', 'scene', 'prompt']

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

export interface MaterialsPanelProps {
  t: Translate
  visible: boolean
  goToConversation: () => void
}

export function MaterialsPanel({ t, visible, goToConversation }: MaterialsPanelProps): React.ReactElement {
  const [packs, setPacks] = useState<MaterialPackManifestView[]>([])
  const [activePack, setActivePack] = useState<string>(() => readLastPack())
  const [viewMode, setViewMode] = useState<'entries' | 'collections'>('entries')
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<MaterialRole | ''>('')
  const [category, setCategory] = useState('')
  const [subcategory, setSubcategory] = useState('')
  /**
   * 持久化「只看常规」隐私开关（`materials.onlySafe`）：
   * 首次迁移时兼容读取历史 `poses.onlySafe` / `costumes.onlySafe`。
   */
  const [onlySafe, setOnlySafe] = useState(() =>
    readPref('materials.onlySafe', readPref('poses.onlySafe', false) || readPref('costumes.onlySafe', false)),
  )

  const [items, setItems] = useState<MaterialHitView[]>([])
  const [total, setTotal] = useState(0)
  const [collections, setCollections] = useState<MaterialCollectionHitView[]>([])
  const [collectionsTotal, setCollectionsTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [detailItem, setDetailItem] = useState<MaterialHitView | null>(null)
  const [editorInitial, setEditorInitial] = useState<PersonalEditorInitial | null>(null)

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seq = useRef(0)
  const itemsRef = useRef<MaterialHitView[]>([])
  const scroller = useRef<HTMLDivElement | null>(null)
  const live = useRef({ loading: false, shown: 0, total: 0, busyAt: 0 })
  live.current.loading = loading
  live.current.shown = items.length
  live.current.total = total
  const autoFill = useRef(-1)

  const currentPackMeta = packs.find(p => p.id === activePack) ?? null
  const currentFacets = currentPackMeta?.facets ?? []
  const currentFacetNode = currentFacets.find(f => f.name === category)
  const subCategories = currentFacetNode?.children !== undefined ? Object.keys(currentFacetNode.children) : []
  const hasCollections = activePack === 'all'
    ? packs.some(p => p.collectionCount > 0)
    : (currentPackMeta?.collectionCount ?? 0) > 0

  const refreshPacks = useCallback(async (): Promise<MaterialPackManifestView[]> => {
    const list = await fetchMaterialPacks()
    setPacks(list)
    return list
  }, [])

  const loadEntries = useCallback(async (params: {
    pack: string
    q: string
    role: MaterialRole | ''
    category: string
    subcategory: string
    safe: boolean
    append?: boolean
  }): Promise<void> => {
    const mine = seq.current + 1
    seq.current = mine
    setLoading(true)
    if (params.append !== true) setError('')
    try {
      const res = await searchMaterials({
        pack: params.pack,
        query: params.q,
        role: params.role,
        category: params.category,
        subcategory: params.subcategory,
        safe: params.safe,
        limit: PAGE,
        offset: params.append === true ? itemsRef.current.length : 0,
      })
      if (seq.current !== mine) return
      const next = params.append === true ? [...itemsRef.current, ...res.items] : res.items
      itemsRef.current = next
      setItems(next)
      setTotal(res.total)
    } catch (err) {
      if (seq.current !== mine) return
      setError(err instanceof Error ? err.message : String(err))
      if (params.append !== true) {
        itemsRef.current = []
        setItems([])
        setTotal(0)
      }
    } finally {
      if (seq.current === mine) setLoading(false)
    }
  }, [])

  const loadCollections = useCallback(async (pack: string, q: string): Promise<void> => {
    const mine = seq.current + 1
    seq.current = mine
    setLoading(true)
    setError('')
    try {
      const res = await fetchMaterialCollections({ pack, query: q, limit: 100, offset: 0 })
      if (seq.current !== mine) return
      setCollections(res.items)
      setCollectionsTotal(res.total)
    } catch (err) {
      if (seq.current !== mine) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (seq.current === mine) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!visible) return undefined
    let alive = true
    void refreshPacks()
      .then(list => {
        if (!alive) return
        const valid = activePack === 'all' || list.some(p => p.id === activePack)
        const targetPack = valid ? activePack : 'all'
        if (targetPack !== activePack) setActivePack(targetPack)
        if (viewMode === 'collections') void loadCollections(targetPack, query)
        else void loadEntries({ pack: targetPack, q: query, role, category, subcategory, safe: onlySafe })
      })
      .catch(err => {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      alive = false
      if (timer.current !== null) clearTimeout(timer.current)
      seq.current += 1
    }
  }, [visible])

  const triggerLoad = useCallback((next: {
    pack?: string
    mode?: 'entries' | 'collections'
    q?: string
    role?: MaterialRole | ''
    category?: string
    subcategory?: string
    safe?: boolean
    immediate?: boolean
  }) => {
    const p = next.pack ?? activePack
    const m = next.mode ?? viewMode
    const q = next.q ?? query
    const r = next.role ?? role
    const c = next.category ?? category
    const sc = next.subcategory ?? subcategory
    const s = next.safe ?? onlySafe

    if (timer.current !== null) clearTimeout(timer.current)
    seq.current += 1
    autoFill.current = -1

    const run = (): void => {
      if (m === 'collections') void loadCollections(p, q)
      else void loadEntries({ pack: p, q, role: r, category: c, subcategory: sc, safe: s })
    }
    if (next.immediate === true) run()
    else timer.current = setTimeout(run, DEBOUNCE_MS)
  }, [activePack, viewMode, query, role, category, subcategory, onlySafe, loadCollections, loadEntries])

  const selectPack = (packId: string): void => {
    setActivePack(packId)
    writeLastPack(packId)
    // 切库时清空分类与子分类：不同库的 taxonomy 不通用
    setCategory('')
    setSubcategory('')
    setRole('')
    setViewMode('entries')
    triggerLoad({ pack: packId, mode: 'entries', role: '', category: '', subcategory: '', immediate: true })
  }

  const toggleSafe = (checked: boolean): void => {
    setOnlySafe(checked)
    writePref('materials.onlySafe', checked)
    triggerLoad({ safe: checked, immediate: true })
  }

  // 滚动自动续页
  const onScroll = (): void => {
    if (viewMode !== 'entries') return
    const el = scroller.current
    if (el === null) return
    const state = live.current
    if (shouldLoadMore({
      scrollTop: el.scrollTop,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      loading: state.loading,
      shown: state.shown,
      total: state.total,
      busyAt: state.busyAt,
      now: Date.now(),
    })) {
      live.current.busyAt = Date.now()
      void loadEntries({ pack: activePack, q: query, role, category, subcategory, safe: onlySafe, append: true })
    }
  }

  useEffect(() => {
    if (!visible || viewMode !== 'entries') return
    const el = scroller.current
    if (el === null) return
    if (shouldAutoFill({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      loading,
      shown: items.length,
      total,
      lastFilledShown: autoFill.current,
    })) {
      autoFill.current = items.length
      void loadEntries({ pack: activePack, q: query, role, category, subcategory, safe: onlySafe, append: true })
    }
  }, [visible, viewMode, loading, items.length, total, activePack, query, role, category, subcategory, onlySafe, loadEntries])

  const handleCopyPrompt = async (item: MaterialHitView): Promise<void> => {
    const text = item.prompt ?? item.en ?? item.name
    try {
      await navigator.clipboard.writeText(text)
      setNotice(`${t('materialsCopiedPrompt')}${text.slice(0, 80)}`)
    } catch {
      setNotice(text)
    }
  }

  const handleAddToChat = async (item: MaterialHitView, slotArg?: string): Promise<void> => {
    const media = (slotArg !== undefined && slotArg !== '' ? item.media.find(m => m.slot === slotArg) : undefined) ?? item.media[0]
    if (media === undefined) return
    setBusy(item.ref)
    setError('')
    try {
      const url = materialImageUrl(item.ref, media.slot, 'full')
      if (media.crop !== undefined) {
        const { blob } = await cropImageUrlToPng(url, media.crop)
        await addImageToConversation(blob, `${item.id}_${media.slot}.png`, { goToConversation })
      } else {
        const res = await fetch(url)
        if (!res.ok) throw new Error(`图片读取失败：HTTP ${res.status}`)
        const blob = await res.blob()
        await addImageToConversation(blob, `${item.id}_${media.slot}.png`, { goToConversation })
      }
      setNotice(t('added'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  const handleMaterialize = async (item: MaterialHitView, slotArg?: string): Promise<void> => {
    const media = (slotArg !== undefined && slotArg !== '' ? item.media.find(m => m.slot === slotArg) : undefined) ?? item.media[0]
    if (media === undefined) return
    setBusy(item.ref)
    setError('')
    try {
      let croppedDataUrl: string | undefined
      if (media.crop !== undefined) {
        try {
          const url = materialImageUrl(item.ref, media.slot, 'full')
          const { dataUrl } = await cropImageUrlToPng(url, media.crop)
          croppedDataUrl = dataUrl
        } catch {
          // 浏览器 Canvas 裁切失败时退回服务端裁切
        }
      }
      const res = await materializeMaterial({
        ref: item.ref,
        slot: media.slot,
        size: 'full',
        ...(croppedDataUrl === undefined ? {} : { croppedDataUrl }),
      })
      setNotice(`${t('materialsFetched')}${res.file}${res.note === undefined ? '' : `（${res.note}）`}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  const handleCollect = async (item: MaterialHitView, slotArg?: string): Promise<void> => {
    const media = (slotArg !== undefined && slotArg !== '' ? item.media.find(m => m.slot === slotArg) : undefined) ?? item.media[0]
    setBusy(item.ref)
    setError('')
    try {
      const pendingImages: Array<{ slot: string; label: string; dataUrl: string }> = []
      if (media !== undefined) {
        const url = materialImageUrl(item.ref, media.slot, 'full')
        const dataUrl = media.crop !== undefined
          ? (await cropImageUrlToPng(url, media.crop)).dataUrl
          : await fetchUrlAsDataUrl(url)
        pendingImages.push({ slot: 'main', label: media.label || '主图', dataUrl })
      }
      setEditorInitial({
        name: item.name,
        ...(item.en === undefined ? {} : { en: item.en }),
        role: item.role,
        category: item.taxonomy.join(' / '),
        tags: item.tags,
        ...(item.prompt === undefined ? {} : { prompt: item.prompt }),
        ...(item.description === undefined ? {} : { description: item.description }),
        adult: item.adult === true,
        pendingImages,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  const handleEdit = (item: MaterialHitView): void => {
    setDetailItem(null)
    setEditorInitial({
      editId: item.id,
      name: item.name,
      ...(item.en === undefined ? {} : { en: item.en }),
      role: item.role,
      category: item.taxonomy.join(' / '),
      tags: item.tags,
      ...(item.prompt === undefined ? {} : { prompt: item.prompt }),
      ...(item.negativePrompt === undefined ? {} : { negativePrompt: item.negativePrompt }),
      ...(item.description === undefined ? {} : { description: item.description }),
      adult: item.adult === true,
      existingMedia: item.media.map(m => ({ slot: m.slot, label: m.label, ref: item.ref })),
    })
  }

  const handleDelete = async (item: MaterialHitView): Promise<void> => {
    if (typeof window !== 'undefined' && !window.confirm(t('materialsDeleteConfirm').replace('{name}', item.name))) return
    setBusy(item.ref)
    setError('')
    try {
      await deletePersonalMaterial(item.id)
      setDetailItem(null)
      setNotice(`${t('materialsDeleted')}${item.name}`)
      await refreshPacks()
      triggerLoad({ immediate: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  const handleImportFile = async (files: FileList | null): Promise<void> => {
    const file = files?.[0]
    if (file === undefined) return
    setError('')
    try {
      const res = await importPersonalMaterials(file)
      setNotice(
        t('materialsImported')
          .replace('{added}', String(res.added))
          .replace('{skipped}', String(res.skipped))
          .replace('{renamed}', String(res.renamed))
          .replace('{cols}', String(res.collectionsAdded)),
      )
      await refreshPacks()
      triggerLoad({ immediate: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleSaveCollection = async (col: MaterialCollectionHitView): Promise<void> => {
    try {
      await savePersonalCollection({
        name: col.name,
        ...(col.description === undefined ? {} : { description: col.description }),
        ...(col.palette === undefined ? {} : { palette: col.palette }),
        refs: col.refs,
        ...(col.prompt === undefined ? {} : { prompt: col.prompt }),
      })
      setNotice(`${t('materialsColSaved')}${col.name}`)
      await refreshPacks()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const totalCountAll = packs.reduce((sum, p) => sum + p.count, 0)

  return (
    <div className="cma-root" ref={scroller} onScroll={onScroll}>
      <div className="cma-bar">
        <div className="cma-packs" role="tablist" aria-label={t('tabMaterials')}>
          <button
            type="button"
            role="tab"
            aria-selected={activePack === 'all'}
            className={`cma-pack-btn${activePack === 'all' ? ' on' : ''}`}
            onClick={() => selectPack('all')}
          >
            <span>{t('materialsAllPacks')}</span>
            <span className="cma-pack-cnt">{totalCountAll}</span>
          </button>
          {packs.map(p => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={activePack === p.id}
              className={`cma-pack-btn${activePack === p.id ? ' on' : ''}`}
              onClick={() => selectPack(p.id)}
            >
              <span>{p.name}</span>
              <span className="cma-pack-cnt">{p.count}</span>
            </button>
          ))}
        </div>

        <div className="cma-controls">
          <input
            type="search"
            className="cma-search"
            value={query}
            onChange={e => {
              const v = e.target.value
              setQuery(v)
              triggerLoad({ q: v })
            }}
            placeholder={t('materialsSearchPh')}
          />
          <label className="cma-check">
            <input type="checkbox" checked={onlySafe} onChange={e => toggleSafe(e.target.checked)} />
            <span>{t('materialsOnlySafe')}</span>
          </label>
          {hasCollections ? (
            <button
              type="button"
              className={`cma-chip${viewMode === 'collections' ? ' on' : ''}`}
              onClick={() => {
                const next = viewMode === 'collections' ? 'entries' : 'collections'
                setViewMode(next)
                triggerLoad({ mode: next, immediate: true })
              }}
            >
              {t('materialsCollectionsTab')}
            </button>
          ) : null}
          {activePack === 'personal' ? (
            <>
              <button
                type="button"
                className="cma-btn cma-btn-primary"
                onClick={() => setEditorInitial({ role: 'character' })}
              >
                {t('materialsNewBtn')}
              </button>
              <label className="cma-btn">
                {t('materialsImportBtn')}
                <input
                  type="file"
                  accept=".zip,.json,application/zip,application/json"
                  hidden
                  onChange={e => { void handleImportFile(e.target.files); e.target.value = '' }}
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
                onClick={() => {
                  setRole(r)
                  triggerLoad({ role: r, immediate: true })
                }}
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
              onClick={() => {
                setCategory('')
                setSubcategory('')
                triggerLoad({ category: '', subcategory: '', immediate: true })
              }}
            >
              {t('materialsAllCategories')}
            </button>
            {currentFacets.map(f => (
              <button
                key={f.name}
                type="button"
                className={`cma-chip${category === f.name ? ' on' : ''}`}
                onClick={() => {
                  setCategory(f.name)
                  setSubcategory('')
                  triggerLoad({ category: f.name, subcategory: '', immediate: true })
                }}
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
              onClick={() => {
                setSubcategory('')
                triggerLoad({ subcategory: '', immediate: true })
              }}
            >
              {t('materialsAllCategories')}
            </button>
            {subCategories.map(sub => (
              <button
                key={sub}
                type="button"
                className={`cma-chip${subcategory === sub ? ' on' : ''}`}
                onClick={() => {
                  setSubcategory(sub)
                  triggerLoad({ subcategory: sub, immediate: true })
                }}
              >
                {`${sub} (${currentFacetNode?.children?.[sub] ?? 0})`}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {notice !== '' ? <div className="cma-notice">{notice}</div> : null}
      {error !== '' ? <div className="cma-err">{error}</div> : null}

      <div className="cma-status">
        <span>
          {t('materialsStatus').replace('{total}', String(viewMode === 'collections' ? collectionsTotal : total))}
        </span>
        {currentPackMeta?.attribution !== undefined ? (
          <span>{currentPackMeta.attribution}</span>
        ) : null}
      </div>

      {viewMode === 'collections' ? (
        collections.length === 0 && !loading ? (
          <div className="cma-empty">{t('materialsEmpty')}</div>
        ) : (
          <div className="cma-col-grid">
            {collections.map(col => (
              <article key={col.ref} className="cma-col-card">
                <div className="cma-col-head">
                  <strong>{col.name}</strong>
                  <span className="cma-badge">{col.packName}</span>
                </div>
                {col.description !== undefined ? <p className="cma-col-desc">{col.description}</p> : null}
                {col.palette !== undefined ? <div className="cma-muted">{`${t('materialsPalette')}${col.palette}`}</div> : null}
                <div className="cma-col-refs">
                  {col.refs.map(ref => <span key={ref} className="cma-badge">{ref}</span>)}
                </div>
                <div className="cma-card-actions">
                  {col.prompt !== undefined ? (
                    <button
                      type="button"
                      className="cma-btn"
                      onClick={() => {
                        void navigator.clipboard.writeText(col.prompt ?? '').then(() => {
                          setNotice(`${t('materialsCopiedPrompt')}${(col.prompt ?? '').slice(0, 80)}`)
                        }).catch(() => setNotice(col.prompt ?? ''))
                      }}
                    >
                      {t('materialsCopyPrompt')}
                    </button>
                  ) : null}
                  {col.packId !== 'personal' ? (
                    <button type="button" className="cma-btn" onClick={() => { void handleSaveCollection(col) }}>
                      {t('materialsSaveCol')}
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )
      ) : items.length === 0 && !loading ? (
        <div className="cma-empty">
          {activePack === 'personal' && query === '' ? t('materialsPersonalEmpty') : t('materialsEmpty')}
        </div>
      ) : (
        <div className="cma-grid">
          {items.map(item => (
            <MaterialCard
              key={item.ref}
              item={item}
              t={t}
              busy={busy}
              showPackBadge={activePack === 'all'}
              onOpen={setDetailItem}
              onCopyPrompt={it => { void handleCopyPrompt(it) }}
              onAddToChat={it => { void handleAddToChat(it) }}
              onMaterialize={it => { void handleMaterialize(it) }}
              onCollect={it => { void handleCollect(it) }}
              {...(item.packId === 'personal' ? { onEdit: handleEdit, onDelete: it => { void handleDelete(it) } } : {})}
            />
          ))}
        </div>
      )}

      {loading ? <div className="cma-more">{t('materialsLoading')}</div> : null}

      {currentPackMeta?.license !== undefined ? (
        <div className="cma-footer">{`${currentPackMeta.name} · ${currentPackMeta.license}`}</div>
      ) : null}

      {detailItem !== null ? (
        <MaterialDetail
          item={detailItem}
          t={t}
          busy={busy}
          onClose={() => setDetailItem(null)}
          onCopyPrompt={it => { void handleCopyPrompt(it) }}
          onAddToChat={(it, slot) => { void handleAddToChat(it, slot) }}
          onMaterialize={(it, slot) => { void handleMaterialize(it, slot) }}
          onCollect={(it, slot) => { void handleCollect(it, slot) }}
          {...(detailItem.packId === 'personal' ? { onEdit: handleEdit, onDelete: it => { void handleDelete(it) } } : {})}
        />
      ) : null}

      {editorInitial !== null ? (
        <PersonalEditor
          t={t}
          initial={editorInitial}
          onClose={() => setEditorInitial(null)}
          onSaved={saved => {
            setEditorInitial(null)
            setNotice(`${t('savedAsMaterial')}${saved.name}`)
            void refreshPacks().then(() => {
              if (activePack === 'personal' || activePack === 'all') triggerLoad({ immediate: true })
            })
          }}
        />
      ) : null}
    </div>
  )
}
