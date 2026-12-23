import { useEffect, useState } from 'react'

import { savePersonalCollection } from '../../../client/api.js'
import { isImeComposing } from '../../../client/ime.js'
import type { Translate } from '../../../client/i18n.js'

export interface CollectionEditorModalProps {
  t: Translate
  onClose: () => void
  onSaved: (name: string) => void
  onError: (message: string) => void
}

/**
 * 新建个人组合卡弹窗：独立承载表单字段、提交与 Escape 关闭。
 */
export function CollectionEditorModal({ t, onClose, onSaved, onError }: CollectionEditorModalProps): React.ReactElement {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [palette, setPalette] = useState('')
  const [refsText, setRefsText] = useState('')
  const [prompt, setPrompt] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (name.trim() === '') {
      onError(t('materialsColNameRequired'))
      return
    }
    setSaving(true)
    onError('')
    try {
      const refs = refsText.split(/[,，\s\n]+/).map(s => s.trim()).filter(Boolean)
      await savePersonalCollection({
        name: name.trim(),
        ...(desc.trim() === '' ? {} : { description: desc.trim() }),
        ...(palette.trim() === '' ? {} : { palette: palette.trim() }),
        refs,
        ...(prompt.trim() === '' ? {} : { prompt: prompt.trim() }),
      })
      onSaved(name.trim())
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cma-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <form
        className="cma-modal-card"
        onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (isImeComposing(e) && e.key === 'Enter') e.preventDefault() }}
        onSubmit={e => { void submit(e) }}
      >
        <div className="cma-modal-head">
          <strong>{t('materialsColTitle')}</strong>
          <button type="button" className="cma-btn" onClick={onClose}>{t('close')}</button>
        </div>
        <div className="cma-form">
          <label className="cma-field">
            <span>{t('materialsColFieldName')}</span>
            <input
              type="text"
              className="cma-input"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={t('materialsColFieldNamePh')}
              required
            />
          </label>
          <label className="cma-field">
            <span>{t('materialsColFieldPalette')}</span>
            <input
              type="text"
              className="cma-input"
              value={palette}
              onChange={e => setPalette(e.target.value)}
            />
          </label>
          <label className="cma-field">
            <span>{t('materialsColFieldRefs')}</span>
            <input
              type="text"
              className="cma-input"
              value={refsText}
              onChange={e => setRefsText(e.target.value)}
            />
          </label>
          <label className="cma-field">
            <span>{t('materialsFieldPrompt')}</span>
            <textarea
              className="cma-textarea"
              rows={2}
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
            />
          </label>
          <label className="cma-field">
            <span>{t('materialsFieldDesc')}</span>
            <textarea
              className="cma-textarea"
              rows={2}
              value={desc}
              onChange={e => setDesc(e.target.value)}
            />
          </label>
        </div>
        <div className="cma-modal-foot">
          <button type="button" className="cma-btn" onClick={onClose} disabled={saving}>{t('cancel')}</button>
          <button type="submit" className="cma-btn cma-btn-primary" disabled={saving}>
            {saving ? t('materialsSaving') : t('materialsSaveBtn')}
          </button>
        </div>
      </form>
    </div>
  )
}
