import { useEffect } from 'react'

import { isImeComposing } from '../../../client/ime.js'
import type { Translate } from '../../../client/i18n.js'

export type PendingDelete =
  | { kind: 'entry'; id: string; name: string }
  | { kind: 'collection'; id: string; name: string }

export interface DeleteConfirmModalProps {
  t: Translate
  target: PendingDelete
  onCancel: () => void
  onConfirm: () => Promise<void>
}

/**
 * 素材 / 组合卡内置删除确认层：独立接管 Escape，不连带关掉底下的详情弹层。
 */
export function DeleteConfirmModal({ t, target, onCancel, onConfirm }: DeleteConfirmModalProps): React.ReactElement {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCancel()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  return (
    <div className="cma-modal" role="dialog" aria-modal="true" onClick={onCancel}>
      <div className="cma-confirm-card" onClick={e => e.stopPropagation()}>
        <div className="cma-modal-head">
          <strong>{t('materialsDeleteTitle')}</strong>
          <button type="button" className="cma-btn" onClick={onCancel}>{t('close')}</button>
        </div>
        <p className="cma-confirm-body">
          {(target.kind === 'entry' ? t('materialsDeleteConfirm') : t('materialsColDeleteConfirm')).replace('{name}', target.name)}
        </p>
        <div className="cma-modal-foot">
          <button type="button" className="cma-btn" onClick={onCancel}>{t('cancel')}</button>
          <button type="button" className="cma-btn cma-btn-danger" onClick={() => { void onConfirm() }}>{t('remove')}</button>
        </div>
      </div>
    </div>
  )
}
