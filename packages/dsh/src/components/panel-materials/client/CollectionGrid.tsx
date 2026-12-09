import type { MaterialCollectionHitView } from '../../../client/api.js'
import type { Translate } from '../../../client/i18n.js'

export interface CollectionGridProps {
  t: Translate
  collections: MaterialCollectionHitView[]
  loading: boolean
  busy: string
  onOpenRef: (ref: string) => Promise<void>
  onSendPrompt: (text: string) => Promise<void>
  onSaveCollection: (col: MaterialCollectionHitView) => Promise<void>
  onRequestDelete: (col: MaterialCollectionHitView) => void
  onNotice: (message: string) => void
}

/**
 * 组合卡列表视图：支持点击成员 ref 预览、复制/发送组合提示词、一键另存或删除个人组合。
 */
export function CollectionGrid({
  t,
  collections,
  loading,
  busy,
  onOpenRef,
  onSendPrompt,
  onSaveCollection,
  onRequestDelete,
  onNotice,
}: CollectionGridProps): React.ReactElement {
  if (collections.length === 0 && !loading) {
    return <div className="cma-empty">{t('materialsEmpty')}</div>
  }

  return (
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
            {col.refs.map(ref => (
              <button
                key={ref}
                type="button"
                className="cma-badge cma-ref-btn"
                disabled={busy === ref}
                onClick={() => { void onOpenRef(ref) }}
              >
                {ref}
              </button>
            ))}
          </div>
          <div className="cma-card-actions">
            {col.prompt !== undefined && col.prompt !== '' ? (
              <>
                <button
                  type="button"
                  className="cma-btn"
                  onClick={() => {
                    void navigator.clipboard.writeText(col.prompt ?? '').then(() => {
                      onNotice(`${t('materialsCopiedPrompt')}${(col.prompt ?? '').slice(0, 80)}`)
                    }).catch(() => onNotice(col.prompt ?? ''))
                  }}
                >
                  {t('materialsCopyPrompt')}
                </button>
                <button
                  type="button"
                  className="cma-btn"
                  onClick={() => { void onSendPrompt(col.prompt ?? '') }}
                >
                  {t('materialsSendPrompt')}
                </button>
              </>
            ) : null}
            {col.packId === 'personal' ? (
              <button
                type="button"
                className="cma-btn cma-btn-danger"
                onClick={() => onRequestDelete(col)}
              >
                {t('remove')}
              </button>
            ) : (
              <button type="button" className="cma-btn" onClick={() => { void onSaveCollection(col) }}>
                {t('materialsSaveCol')}
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  )
}
