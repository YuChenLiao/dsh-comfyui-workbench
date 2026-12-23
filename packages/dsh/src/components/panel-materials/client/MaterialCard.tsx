/**
 * 统一素材卡片：自动适配 4 种素材形态（单图 / 拼图板 crop 裁切 / 多槽位 / 0 图纯提示词卡）。
 */
import { useState } from 'react'

import { materialMediaUrl } from '../../../client/api.js'
import type { MaterialHitView } from '../../../client/api.js'
import { isImeComposing } from '../../../client/ime.js'
import type { Translate } from '../../../client/i18n.js'
import { cropViewportStyle } from './crop-canvas.js'

export interface MaterialCardProps {
  item: MaterialHitView
  t: Translate
  busy: string
  showPackBadge?: boolean
  onOpen: (item: MaterialHitView) => void
  onCopyPrompt: (item: MaterialHitView) => void
  onSendPrompt?: (item: MaterialHitView) => void
  onAddToChat: (item: MaterialHitView) => void
  onMaterialize: (item: MaterialHitView) => void
  onCollect: (item: MaterialHitView) => void
  onEdit?: (item: MaterialHitView) => void
  onDelete?: (item: MaterialHitView) => void
}

export function MaterialCard({
  item,
  t,
  busy,
  showPackBadge,
  onOpen,
  onCopyPrompt,
  onSendPrompt,
  onAddToChat,
  onMaterialize,
  onCollect,
  onEdit,
  onDelete,
}: MaterialCardProps): React.ReactElement {
  const [imgBroken, setImgBroken] = useState(false)
  const cover = item.media[0]
  const isPersonal = item.packId === 'personal'
  const coverUrl = cover !== undefined ? materialMediaUrl(item, cover, 'thumb') : ''
  const isBusy = busy === item.ref

  return (
    <article className="cma-card">
      <div className="cma-thumb" onClick={() => onOpen(item)} role="button" tabIndex={0} onKeyDown={e => { if (!isImeComposing(e) && e.key === 'Enter') onOpen(item) }}>
        {cover === undefined ? (
          <div className="cma-prompt-card">
            <span className="cma-prompt-card-tag">{t(`materialsRole_${item.role}` as Parameters<Translate>[0])}</span>
            <p className="cma-prompt-card-text">{item.prompt ?? item.description ?? item.name}</p>
          </div>
        ) : cover.crop !== undefined ? (
          <div
            className="cma-crop-box"
            style={cropViewportStyle(coverUrl, cover.crop, cover.aspect)}
            aria-label={item.name}
          />
        ) : imgBroken ? (
          <div className="cma-img-fail">{t('materialsImageFail')}</div>
        ) : (
          <img
            src={coverUrl}
            alt={item.name}
            loading="lazy"
            onError={() => setImgBroken(true)}
          />
        )}
        <div className="cma-badges">
          {showPackBadge === true ? <span className="cma-badge">{item.packName}</span> : null}
          {item.media.length > 1 ? <span className="cma-badge">{`${item.media.length} ${t('materialsViewsUnit')}`}</span> : null}
          {item.adult === true ? <span className="cma-badge cma-badge-adult">{t('costumesAdultBadge')}</span> : null}
        </div>
      </div>

      <div className="cma-card-body">
        <div className="cma-card-title" title={item.name} onClick={() => onOpen(item)}>{item.name}</div>
        {item.en !== undefined && item.en !== '' ? (
          <div className="cma-card-en" title={item.en}>{item.en}</div>
        ) : item.subtitle !== undefined && item.subtitle !== '' ? (
          <div className="cma-card-en" title={item.subtitle}>{item.subtitle}</div>
        ) : null}
        {item.prompt !== undefined && item.prompt !== '' && item.prompt !== item.en ? (
          <div className="cma-card-prompt" title={item.prompt}>{item.prompt}</div>
        ) : null}
      </div>

      <div className="cma-card-actions">
        {item.prompt !== undefined && item.prompt !== '' ? (
          <>
            <button type="button" className="cma-btn" onClick={() => onCopyPrompt(item)} title={t('materialsCopyPrompt')}>
              {t('materialsCopyPromptShort')}
            </button>
            {onSendPrompt !== undefined ? (
              <button type="button" className="cma-btn" onClick={() => onSendPrompt(item)}>
                {t('materialsSendPrompt')}
              </button>
            ) : null}
          </>
        ) : null}
        {cover !== undefined ? (
          <button type="button" className="cma-btn" disabled={isBusy} onClick={() => onAddToChat(item)}>
            {t('materialsToChat')}
          </button>
        ) : null}
        {cover !== undefined ? (
          <button type="button" className="cma-btn" disabled={isBusy} onClick={() => onMaterialize(item)}>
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
          <button type="button" className="cma-btn" disabled={isBusy} onClick={() => onCollect(item)} title={t('materialsCollectHint')}>
            {t('materialsCollect')}
          </button>
        )}
      </div>
    </article>
  )
}
