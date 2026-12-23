/**
 * 统一素材详情弹层：多槽位切换、图鉴单格/整板切换、完整简介与设计要点、收藏到个人库。
 */
import { useEffect, useState } from 'react'

import { materialMediaUrl } from '../../../client/api.js'
import type { MaterialHitView } from '../../../client/api.js'
import { isImeComposing } from '../../../client/ime.js'
import type { Translate } from '../../../client/i18n.js'
import { cropViewportStyle } from './crop-canvas.js'

export interface MaterialDetailProps {
  item: MaterialHitView
  t: Translate
  busy: string
  disableEsc?: boolean
  onClose: () => void
  onCopyPrompt: (item: MaterialHitView) => void
  onSendPrompt?: (item: MaterialHitView) => void
  onAddToChat: (item: MaterialHitView, slot: string) => void
  onMaterialize: (item: MaterialHitView, slot: string) => void
  onCollect: (item: MaterialHitView, slot: string) => void
  onCollectAll?: (item: MaterialHitView) => void
  onEdit?: (item: MaterialHitView) => void
  onDelete?: (item: MaterialHitView) => void
}

export function MaterialDetail({
  item,
  t,
  busy,
  disableEsc,
  onClose,
  onCopyPrompt,
  onSendPrompt,
  onAddToChat,
  onMaterialize,
  onCollect,
  onCollectAll,
  onEdit,
  onDelete,
}: MaterialDetailProps): React.ReactElement {
  const [activeSlot, setActiveSlot] = useState(item.media[0]?.slot ?? '')
  const [showFullSheet, setShowFullSheet] = useState(false)

  useEffect(() => {
    setActiveSlot(item.media[0]?.slot ?? '')
    setShowFullSheet(false)
  }, [item.ref])

  useEffect(() => {
    if (disableEsc === true) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [disableEsc, onClose])

  const currentMedia = item.media.find(m => m.slot === activeSlot) ?? item.media[0]
  const currentSlot = currentMedia?.slot ?? ''
  const imgUrl = currentMedia !== undefined ? materialMediaUrl(item, currentMedia, 'full') : ''
  const designTip = typeof item.extra?.designTip === 'string' ? item.extra.designTip : ''
  const isPersonal = item.packId === 'personal'
  const isBusy = busy === item.ref

  return (
    <div className="cma-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="cma-detail-card" onClick={e => e.stopPropagation()}>
        <div className="cma-modal-head">
          <div className="cma-detail-title">
            <strong>{item.name}</strong>
            <span className="cma-badge">{item.packName}</span>
            <span className="cma-badge">{item.ref}</span>
          </div>
          <button type="button" className="cma-btn" onClick={onClose}>{t('close')}</button>
        </div>

        <div className="cma-detail-body">
          {currentMedia !== undefined ? (
            <div className="cma-detail-stage">
              {currentMedia.crop !== undefined && !showFullSheet ? (
                <div className="cma-detail-crop-wrap">
                  <div
                    className="cma-detail-crop"
                    style={cropViewportStyle(imgUrl, currentMedia.crop, currentMedia.aspect)}
                    aria-label={item.name}
                  />
                </div>
              ) : (
                <img className="cma-detail-img" src={imgUrl} alt={item.name} />
              )}

              <div className="cma-detail-stage-bar">
                {item.media.length > 1 ? (
                  <div className="cma-slot-tabs">
                    {item.media.map(m => (
                      <button
                        key={m.slot}
                        type="button"
                        className={`cma-chip${m.slot === currentSlot ? ' on' : ''}`}
                        onClick={() => setActiveSlot(m.slot)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                {currentMedia.crop !== undefined ? (
                  <button
                    type="button"
                    className="cma-chip"
                    onClick={() => setShowFullSheet(v => !v)}
                  >
                    {showFullSheet ? t('materialsViewSingle') : t('materialsViewSheet')}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="cma-detail-info">
            {item.en !== undefined && item.en !== '' ? (
              <div className="cma-detail-kv">
                <div className="cma-detail-k">{t('materialsFieldEn')}</div>
                <div>{item.en}</div>
              </div>
            ) : null}

            <div className="cma-detail-kv">
              <div className="cma-detail-k">{t('materialsFieldCategory')}</div>
              <div>{item.taxonomy.join(' / ')}</div>
            </div>

            {item.description !== undefined && item.description !== '' ? (
              <div className="cma-detail-kv">
                <div className="cma-detail-k">{t('materialsFieldDesc')}</div>
                <p className="cma-detail-text">{item.description}</p>
              </div>
            ) : null}

            {designTip !== '' ? (
              <div className="cma-detail-kv">
                <div className="cma-detail-k">{t('materialsDesignTip')}</div>
                <p className="cma-detail-text">{designTip}</p>
              </div>
            ) : null}

            {item.prompt !== undefined && item.prompt !== '' ? (
              <div className="cma-detail-kv">
                <div className="cma-detail-k">{t('prompt')}</div>
                <pre className="cma-detail-prompt">{item.prompt}</pre>
              </div>
            ) : null}

            {item.negativePrompt !== undefined && item.negativePrompt !== '' ? (
              <div className="cma-detail-kv">
                <div className="cma-detail-k">{t('negativePrompt')}</div>
                <pre className="cma-detail-prompt">{item.negativePrompt}</pre>
              </div>
            ) : null}

            {item.tags.length > 0 ? (
              <div className="cma-detail-tags">
                {item.tags.slice(0, 20).map(tag => (
                  <span key={tag} className="cma-badge">{tag}</span>
                ))}
              </div>
            ) : null}

            <div className="cma-detail-actions">
              {item.prompt !== undefined && item.prompt !== '' ? (
                <>
                  <button type="button" className="cma-btn" onClick={() => onCopyPrompt(item)}>
                    {t('materialsCopyPrompt')}
                  </button>
                  {onSendPrompt !== undefined ? (
                    <button type="button" className="cma-btn" onClick={() => onSendPrompt(item)}>
                      {t('materialsSendPrompt')}
                    </button>
                  ) : null}
                </>
              ) : null}
              {currentMedia !== undefined ? (
                <button type="button" className="cma-btn" disabled={isBusy} onClick={() => onAddToChat(item, currentSlot)}>
                  {t('materialsToChat')}
                </button>
              ) : null}
              {currentMedia !== undefined ? (
                <button type="button" className="cma-btn cma-btn-primary" disabled={isBusy} onClick={() => onMaterialize(item, currentSlot)}>
                  {isBusy ? t('costumesFetching') : t('materialsFetch')}
                </button>
              ) : null}
              {isPersonal ? (
                <>
                  {onEdit !== undefined ? (
                    <button type="button" className="cma-btn" onClick={() => onEdit(item)}>{t('materialsEdit')}</button>
                  ) : null}
                  {onDelete !== undefined ? (
                    <button type="button" className="cma-btn cma-btn-danger" onClick={() => onDelete(item)}>{t('remove')}</button>
                  ) : null}
                </>
              ) : (
                <>
                  <button type="button" className="cma-btn" disabled={isBusy} onClick={() => onCollect(item, currentSlot)}>
                    {t('materialsCollect')}
                  </button>
                  {item.media.length > 1 && onCollectAll !== undefined ? (
                    <button type="button" className="cma-btn" disabled={isBusy} onClick={() => onCollectAll(item)}>
                      {t('materialsCollectAll')}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
