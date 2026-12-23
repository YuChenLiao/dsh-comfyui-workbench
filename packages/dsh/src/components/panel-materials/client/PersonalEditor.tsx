/**
 * 个人素材新建 / 编辑弹层。
 *
 * 三个入口共用同一组件：
 * 1. 个人素材库内「+ 新建素材」或卡片点「编辑」；
 * 2. 外部素材库卡片/详情点「★ 收藏到个人库」（预填名称/分类/提示词并带入单图或裁好单格）；
 * 3. 相册 Lightbox 点「存为素材」（预填文件名、完整正负向提示词与 `fromAssetPath` 服务端复制）。
 */
import { useEffect, useState } from 'react'

import { createPersonalMaterial, materialImageUrl, updatePersonalMaterial } from '../../../client/api.js'
import type { MaterialHitView } from '../../../client/api.js'
import { isImeComposing } from '../../../client/ime.js'
import type { Translate } from '../../../client/i18n.js'
import type { MaterialRole } from '@cwb/core/materials'

const ROLES: Array<{ id: MaterialRole; labelKey: string }> = [
  { id: 'character', labelKey: 'materialsRole_character' },
  { id: 'costume', labelKey: 'materialsRole_costume' },
  { id: 'pose', labelKey: 'materialsRole_pose' },
  { id: 'style', labelKey: 'materialsRole_style' },
  { id: 'detail', labelKey: 'materialsRole_detail' },
  { id: 'scene', labelKey: 'materialsRole_scene' },
  { id: 'prompt', labelKey: 'materialsRole_prompt' },
  { id: 'other', labelKey: 'materialsRole_other' },
]

export interface PersonalEditorInitial {
  /** 存在表示编辑已有个人条目；省略表示新建。 */
  editId?: string
  name?: string
  en?: string
  role?: MaterialRole
  category?: string
  tags?: string[]
  prompt?: string
  negativePrompt?: string
  description?: string
  adult?: boolean
  /** 已有槽位（编辑模式）。 */
  existingMedia?: Array<{ slot: string; label: string; ref: string }>
  /** 预装待上传图片（外部素材收藏或裁切单格）。 */
  pendingImages?: Array<{ slot: string; label: string; dataUrl: string }>
  /** 从相册原图复制入库的路径（服务端校验并复制）。 */
  fromAssetPath?: string
  fromAssetPreviewUrl?: string
}

export interface PersonalEditorProps {
  t: Translate
  initial: PersonalEditorInitial
  onClose: () => void
  onSaved: (entry: MaterialHitView) => void
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('读取文件失败'))
    }
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}

export function PersonalEditor({ t, initial, onClose, onSaved }: PersonalEditorProps): React.ReactElement {
  const isEdit = initial.editId !== undefined && initial.editId !== ''
  const [name, setName] = useState(initial.name ?? '')
  const [en, setEn] = useState(initial.en ?? '')
  const [role, setRole] = useState<MaterialRole>(initial.role ?? 'character')
  const [category, setCategory] = useState(initial.category ?? '')
  const [tagsText, setTagsText] = useState((initial.tags ?? []).join(', '))
  const [prompt, setPrompt] = useState(initial.prompt ?? '')
  const [negativePrompt, setNegativePrompt] = useState(initial.negativePrompt ?? '')
  const [description, setDescription] = useState(initial.description ?? '')
  const [adult, setAdult] = useState(initial.adult === true)
  const [existingMedia, setExistingMedia] = useState(initial.existingMedia ?? [])
  const [removedSlots, setRemovedSlots] = useState<string[]>([])
  const [pendingImages, setPendingImages] = useState<Array<{ slot: string; label: string; dataUrl: string }>>(
    initial.pendingImages ?? [],
  )
  const [useAssetCopy, setUseAssetCopy] = useState(Boolean(initial.fromAssetPath))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // 捕获阶段优先接管 Esc，确保从灯箱或详情弹层之上打开时只关编辑器本身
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

  const pickFiles = async (files: FileList | null): Promise<void> => {
    if (files === null || files.length === 0) return
    setError('')
    try {
      const added: Array<{ slot: string; label: string; dataUrl: string }> = []
      const existingCount = existingMedia.length + pendingImages.length
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i]
        if (file === undefined) continue
        const dataUrl = await fileToDataUrl(file)
        const idx = existingCount + added.length
        const slot = idx === 0 && !useAssetCopy ? 'main' : `slot_${idx + 1}`
        const label = idx === 0 && !useAssetCopy ? '主图' : (file.name.replace(/\.[^.]+$/, '') || `视图 ${idx + 1}`)
        added.push({ slot, label, dataUrl })
      }
      setPendingImages(prev => [...prev, ...added])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const removeExisting = (slot: string): void => {
    setExistingMedia(prev => prev.filter(m => m.slot !== slot))
    setRemovedSlots(prev => (prev.includes(slot) ? prev : [...prev, slot]))
  }

  const removePending = (index: number): void => {
    setPendingImages(prev => prev.filter((_, i) => i !== index))
  }

  const updatePendingSlot = (index: number, field: 'slot' | 'label', value: string): void => {
    setPendingImages(prev => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)))
  }

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (name.trim() === '') {
      setError(t('materialsNameRequired'))
      return
    }
    setSaving(true)
    setError('')
    try {
      const tags = tagsText.split(/[,，\n]/).map(s => s.trim()).filter(Boolean)
      const taxonomy = category.trim() === '' ? ['默认分类'] : category.split('/').map(s => s.trim()).filter(Boolean).slice(0, 2)
      const saved = isEdit
        ? await updatePersonalMaterial({
          id: initial.editId!,
          name: name.trim(),
          en: en.trim(),
          role,
          taxonomy,
          tags,
          prompt: prompt.trim(),
          negativePrompt: negativePrompt.trim(),
          description: description.trim(),
          adult,
          ...(pendingImages.length > 0 ? { putImages: pendingImages } : {}),
          ...(removedSlots.length > 0 ? { removeSlots: removedSlots } : {}),
        })
        : await createPersonalMaterial({
          name: name.trim(),
          en: en.trim(),
          role,
          taxonomy,
          tags,
          prompt: prompt.trim(),
          negativePrompt: negativePrompt.trim(),
          description: description.trim(),
          adult,
          ...(useAssetCopy && initial.fromAssetPath !== undefined ? { fromAssetPath: initial.fromAssetPath } : {}),
          images: pendingImages,
        })
      onSaved(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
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
          <strong>{isEdit ? t('materialsEditTitle') : t('materialsCreateTitle')}</strong>
          <button type="button" className="cma-btn" onClick={onClose}>{t('close')}</button>
        </div>

        <div className="cma-form">
          <div className="cma-form-row">
            <label className="cma-field">
              <span>{t('materialsFieldName')}</span>
              <input
                type="text"
                className="cma-input"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={t('materialsFieldNamePh')}
                required
              />
            </label>
            <label className="cma-field">
              <span>{t('materialsFieldRole')}</span>
              <select className="cma-select" value={role} onChange={e => setRole(e.target.value as MaterialRole)}>
                {ROLES.map(r => (
                  <option key={r.id} value={r.id}>{t(r.labelKey as Parameters<Translate>[0])}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="cma-form-row">
            <label className="cma-field">
              <span>{t('materialsFieldCategory')}</span>
              <input
                type="text"
                className="cma-input"
                value={category}
                onChange={e => setCategory(e.target.value)}
                placeholder={t('materialsFieldCategoryPh')}
              />
            </label>
            <label className="cma-field">
              <span>{t('materialsFieldTags')}</span>
              <input
                type="text"
                className="cma-input"
                value={tagsText}
                onChange={e => setTagsText(e.target.value)}
                placeholder={t('materialsFieldTagsPh')}
              />
            </label>
          </div>

          <label className="cma-field">
            <span>{t('materialsFieldEn')}</span>
            <input
              type="text"
              className="cma-input"
              value={en}
              onChange={e => setEn(e.target.value)}
              placeholder="Optional English title / trigger name"
            />
          </label>

          <label className="cma-field">
            <span>{t('materialsFieldPrompt')}</span>
            <textarea
              className="cma-textarea"
              rows={3}
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder={t('materialsFieldPromptPh')}
            />
          </label>

          <label className="cma-field">
            <span>{t('materialsFieldNegPrompt')}</span>
            <textarea
              className="cma-textarea"
              rows={2}
              value={negativePrompt}
              onChange={e => setNegativePrompt(e.target.value)}
              placeholder={t('materialsFieldNegPromptPh')}
            />
          </label>

          <label className="cma-field">
            <span>{t('materialsFieldDesc')}</span>
            <textarea
              className="cma-textarea"
              rows={2}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder={t('materialsFieldDescPh')}
            />
          </label>

          <div className="cma-field">
            <div className="cma-media-head">
              <span>{t('materialsFieldImages')}</span>
              <label className="cma-btn">
                {t('materialsAddImage')}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  hidden
                  onChange={e => { void pickFiles(e.target.files); e.target.value = '' }}
                />
              </label>
            </div>
            <div className="cma-media-list">
              {useAssetCopy && initial.fromAssetPath !== undefined ? (
                <div className="cma-media-item">
                  {initial.fromAssetPreviewUrl !== undefined ? (
                    <img src={initial.fromAssetPreviewUrl} alt={name} className="cma-media-thumb" />
                  ) : null}
                  <div className="cma-media-meta">
                    <span className="cma-badge">{t('materialsCopyFromGallery')}</span>
                    <button type="button" className="cma-btn cma-btn-danger" onClick={() => setUseAssetCopy(false)}>
                      {t('remove')}
                    </button>
                  </div>
                </div>
              ) : null}
              {existingMedia.map(m => (
                <div key={m.slot} className="cma-media-item">
                  <img src={materialImageUrl(m.ref, m.slot, 'thumb')} alt={m.label} className="cma-media-thumb" />
                  <div className="cma-media-meta">
                    <span>{m.label} ({m.slot})</span>
                    <button type="button" className="cma-btn cma-btn-danger" onClick={() => removeExisting(m.slot)}>
                      {t('remove')}
                    </button>
                  </div>
                </div>
              ))}
              {pendingImages.map((img, i) => (
                <div key={`${img.slot}-${i}`} className="cma-media-item">
                  <img src={img.dataUrl} alt={img.label} className="cma-media-thumb" />
                  <div className="cma-media-meta">
                    <input
                      type="text"
                      className="cma-input cma-input-sm"
                      value={img.label}
                      onChange={e => updatePendingSlot(i, 'label', e.target.value)}
                      placeholder="槽位名（如三视图）"
                    />
                    <input
                      type="text"
                      className="cma-input cma-input-sm"
                      value={img.slot}
                      onChange={e => updatePendingSlot(i, 'slot', e.target.value.replace(/[^a-zA-Z0-9_-]/g, '_'))}
                      placeholder="slot id"
                    />
                    <button type="button" className="cma-btn cma-btn-danger" onClick={() => removePending(i)}>
                      {t('remove')}
                    </button>
                  </div>
                </div>
              ))}
              {!useAssetCopy && existingMedia.length === 0 && pendingImages.length === 0 ? (
                <div className="cma-muted">{t('materialsNoImageHint')}</div>
              ) : null}
            </div>
          </div>

          <label className="cma-check">
            <input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} />
            <span>{t('materialsFieldAdult')}</span>
          </label>
        </div>

        {error !== '' ? <div className="cma-err">{error}</div> : null}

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
