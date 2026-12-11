import { useEffect, useState } from 'react'

import {
  importWorkflow,
  importWorkflowBundle,
  importWorkflowPng,
  previewWorkflowBundle,
  WorkflowExistsError,
} from '../../../client/api.js'
import type { BundlePreview } from '../../../client/api.js'
import type { Translate } from '../../../client/i18n.js'
import { Icon } from '../../../client/icons.js'

export interface DroppedJsonDraft {
  name: string
  text: string
  seq: number
  bundleFile?: File
}

export interface DropImportCallbacks {
  t: Translate
  typedName?: string
  onSingleJson: (name: string, text: string) => void
  onBundleFile?: (file: File) => void
  onNotice: (message: string) => void
  onError: (message: string) => void
  onBatchReport: (lines: string[]) => void
  onImported: () => void
}

function isZipFile(file: File): boolean {
  return file.type === 'application/zip' || /\.(?:cwb\.)?zip$/i.test(file.name)
}

/**
 * 处理拖放 / 文件选择器送进来的一个或多个工作流文件（JSON / PNG / .cwb.zip）：
 * - 单个 `.cwb.zip` 触发整包预检；
 * - 单个 PNG 直接导入；
 * - 单个 JSON 回调 `onSingleJson` 供预览确认；
 * - 多文件逐条处理并汇总报告，单个坏文件不中断整批。
 */
export async function handleWorkflowFileDrop(
  list: FileList | undefined,
  callbacks: DropImportCallbacks,
): Promise<void> {
  const { t, typedName, onSingleJson, onBundleFile, onNotice, onError, onBatchReport, onImported } = callbacks
  const files = list === undefined ? [] : Array.from(list)
  if (files.length === 0) return

  if (files.length === 1) {
    const file = files[0]
    if (file === undefined) return
    if (isZipFile(file)) {
      if (onBundleFile !== undefined) {
        onBundleFile(file)
        return
      }
      try {
        const result = await importWorkflowBundle(file, typedName?.trim() ? { workflowId: typedName.trim() } : {})
        onNotice((result.replaced ? t('importReplaced') : t('importDone')).replace('{id}', result.workflowId))
        onError('')
        onImported()
      } catch (reason) {
        onError(reason instanceof Error ? reason.message : String(reason))
      }
      return
    }
    const isPng = file.type === 'image/png' || /\.png$/i.test(file.name)
    if (isPng) {
      try {
        const name = typedName !== undefined && typedName.trim() !== ''
          ? typedName.trim()
          : file.name.replace(/\.png$/i, '')
        const result = await importWorkflowPng(file, name)
        const notes = result.conversionNotes ?? []
        const base = (result.replaced ? t('importReplaced') : t('importDone')).replace('{id}', result.workflowId)
        onNotice(notes.length === 0 ? base : `${base} (${notes.join(' ')})`)
        onError('')
        onImported()
      } catch (reason) {
        if (reason instanceof WorkflowExistsError) {
          onError(t('importNameTaken').replace('{id}', reason.workflowId))
          return
        }
        onError(reason instanceof Error ? reason.message : String(reason))
      }
      return
    }
    try {
      const content = await file.text()
      onSingleJson(file.name.replace(/\.json$/i, ''), content)
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason))
    }
    return
  }

  onBatchReport([])
  const done: string[] = []
  const failed: string[] = []
  for (const file of files) {
    try {
      if (isZipFile(file)) {
        const result = await importWorkflowBundle(file)
        done.push(result.workflowId)
      } else if (file.type === 'image/png' || /\.png$/i.test(file.name)) {
        const result = await importWorkflowPng(file, file.name.replace(/\.png$/i, ''))
        done.push(result.workflowId)
      } else {
        const parsed: unknown = JSON.parse(await file.text())
        const stem = file.name.replace(/\.json$/i, '').trim()
        const result = await importWorkflow({ ...(stem === '' ? {} : { name: stem }), workflow: parsed })
        done.push(result.workflowId)
      }
    } catch (reason) {
      failed.push(`${file.name}：${reason instanceof Error ? reason.message : String(reason)}`)
    }
  }
  onBatchReport([
    ...(done.length === 0 ? [] : [t('importBatchDone').replace('{n}', String(done.length)).replace('{names}', done.join('、'))]),
    ...(failed.length === 0 ? [] : [t('importBatchFailed').replace('{n}', String(failed.length)), ...failed]),
  ])
  onImported()
}

export interface ImportModalProps {
  t: Translate
  draft: DroppedJsonDraft | null
  onClose: () => void
  onNotice: (message: string) => void
  onError: (message: string) => void
  onBatchReport: (lines: string[]) => void
  onImported: () => void
}

interface BundleState {
  file: File
  preview: BundlePreview
  modelMap: Record<string, string>
}

/**
 * 工作流导入区：支持粘贴 JSON、`.cwb.zip` 整包预检与缺失模型替身映射、同名覆盖确认与批量拖放。
 */
export function ImportModal({
  t,
  draft,
  onClose,
  onNotice,
  onError,
  onBatchReport,
  onImported,
}: ImportModalProps): React.ReactElement {
  const [importName, setImportName] = useState('')
  const [importText, setImportText] = useState('')
  const [importing, setImporting] = useState(false)
  const [bundleState, setBundleState] = useState<BundleState | null>(null)
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    workflowId: string
    name?: string
    workflow?: unknown
    bundle?: BundleState
  } | null>(null)

  const inspectBundle = async (file: File): Promise<void> => {
    setImporting(true)
    setPendingOverwrite(null)
    try {
      const preview = await previewWorkflowBundle(file)
      const initialMap: Record<string, string> = {}
      for (const name of preview.missingModels) {
        const candidates = preview.suggestModels[name] ?? preview.availableModels
        if (candidates[0] !== undefined) initialMap[name] = candidates[0]
      }
      setBundleState({ file, preview, modelMap: initialMap })
      setImportName(previous => (previous.trim() === '' ? preview.suggestedId : previous))
      setImportText('')
      onError('')
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setImporting(false)
    }
  }

  useEffect(() => {
    if (draft === null) return
    if (draft.bundleFile !== undefined) {
      void inspectBundle(draft.bundleFile)
      return
    }
    setBundleState(null)
    setImportText(draft.text)
    setImportName(previous => (previous.trim() === '' ? draft.name : previous))
    setPendingOverwrite(null)
  }, [draft])

  const resetAndClose = (): void => {
    setImportText('')
    setImportName('')
    setBundleState(null)
    setPendingOverwrite(null)
    onClose()
  }

  const submitImport = async (): Promise<void> => {
    const name = importName.trim() === '' ? undefined : importName.trim()
    if (bundleState !== null) {
      setImporting(true)
      setPendingOverwrite(null)
      try {
        const result = await importWorkflowBundle(bundleState.file, {
          ...(name === undefined ? {} : { workflowId: name }),
          modelMap: bundleState.modelMap,
        })
        onNotice((result.replaced ? t('importReplaced') : t('importDone')).replace('{id}', result.workflowId))
        onError('')
        resetAndClose()
        onImported()
      } catch (reason) {
        if (reason instanceof WorkflowExistsError) {
          setPendingOverwrite({ ...(name === undefined ? {} : { name }), workflowId: reason.workflowId, bundle: bundleState })
          return
        }
        onError(reason instanceof Error ? reason.message : String(reason))
      } finally {
        setImporting(false)
      }
      return
    }

    const text = importText.trim()
    if (text === '') {
      onError(t('importEmpty'))
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (reason) {
      onError(`JSON 解析失败：${reason instanceof Error ? reason.message : String(reason)}`)
      return
    }
    setImporting(true)
    setPendingOverwrite(null)
    try {
      const result = await importWorkflow({ ...(name === undefined ? {} : { name }), workflow: parsed })
      onNotice((result.replaced ? t('importReplaced') : t('importDone')).replace('{id}', result.workflowId))
      onError('')
      resetAndClose()
      onImported()
    } catch (reason) {
      if (reason instanceof WorkflowExistsError) {
        setPendingOverwrite({ ...(name === undefined ? {} : { name }), workflow: parsed, workflowId: reason.workflowId })
        return
      }
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setImporting(false)
    }
  }

  const confirmOverwriteImport = async (): Promise<void> => {
    if (pendingOverwrite === null) return
    setImporting(true)
    try {
      const result = pendingOverwrite.bundle !== undefined
        ? await importWorkflowBundle(pendingOverwrite.bundle.file, {
            ...(pendingOverwrite.name === undefined ? {} : { workflowId: pendingOverwrite.name }),
            overwrite: true,
            modelMap: pendingOverwrite.bundle.modelMap,
          })
        : await importWorkflow({
            ...(pendingOverwrite.name === undefined ? {} : { name: pendingOverwrite.name }),
            workflow: pendingOverwrite.workflow,
            overwrite: true,
          })
      onNotice((result.replaced ? t('importReplaced') : t('importDone')).replace('{id}', result.workflowId))
      onError('')
      resetAndClose()
      onImported()
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setImporting(false)
    }
  }

  const handleFiles = async (list: FileList | undefined): Promise<void> => {
    setImporting(true)
    try {
      await handleWorkflowFileDrop(list, {
        t,
        typedName: importName,
        onSingleJson: (name, content) => {
          setBundleState(null)
          setImportText(content)
          if (importName.trim() === '') setImportName(name)
          setPendingOverwrite(null)
        },
        onBundleFile: file => { void inspectBundle(file) },
        onNotice,
        onError,
        onBatchReport,
        onImported: () => {
          resetAndClose()
          onImported()
        },
      })
    } finally {
      setImporting(false)
    }
  }

  return (
    <article
      className="cwa-row cwa-import"
      onDragOver={event => { event.preventDefault() }}
      onDrop={event => {
        event.preventDefault()
        event.stopPropagation()
        void handleFiles(event.dataTransfer.files)
      }}
    >
      <div className="cwa-row-head">
        <div className="cwa-meta">
          <div className="cwa-name">{t('importWorkflow')}</div>
          <div className="cwa-facts"><span>{t('importHint')}</span></div>
        </div>
      </div>
      <input
        className="cwa-note"
        type="text"
        value={importName}
        placeholder={t('importName')}
        disabled={importing}
        onChange={event => { setImportName(event.target.value); setPendingOverwrite(null) }}
      />
      {bundleState === null ? (
        <textarea
          className="cwa-note"
          value={importText}
          placeholder={t('importPlaceholder')}
          disabled={importing}
          rows={6}
          onChange={event => { setImportText(event.target.value); setPendingOverwrite(null) }}
        />
      ) : (
        <div className="cwa-bundle-preview">
          <div className="cwa-facts">
            <span>{t('bundleSummary').replace('{nodes}', String(bundleState.preview.manifest.requiredNodes.length))}</span>
            {bundleState.preview.manifest.hasSkill ? <span className="cwa-badge cwa-skill-badge">Skill</span> : null}
            {bundleState.preview.manifest.hasSchema ? <span className="cwa-badge">Schema</span> : null}
          </div>
          {bundleState.preview.missingNodes.length > 0 ? (
            <div className="cwa-bundle-warn">
              <span className="cwa-warn">
                {t('bundleMissingNodes').replace('{names}', bundleState.preview.missingNodes.join('、'))}
              </span>
              <button
                type="button"
                className="cwa-link"
                onClick={() => {
                  void navigator.clipboard?.writeText(bundleState.preview.missingNodes.join('\n')).catch(() => {})
                  onNotice(t('bundleCopiedNodes'))
                }}
              >
                {t('bundleCopyNodes')}
              </button>
            </div>
          ) : null}
          {bundleState.preview.missingModels.length > 0 ? (
            <div className="cwa-bundle-models">
              <div className="cwa-field-label">{t('bundleModelMapTitle')}</div>
              {bundleState.preview.missingModels.map(missing => {
                const candidates = (bundleState.preview.suggestModels[missing]?.length ?? 0) > 0
                  ? (bundleState.preview.suggestModels[missing] as string[])
                  : bundleState.preview.availableModels
                return (
                  <label key={missing} className="cwa-bundle-model-row">
                    <span className="cwa-mono" title={missing}>{missing}</span>
                    <select
                      className="cfa-select"
                      value={bundleState.modelMap[missing] ?? ''}
                      disabled={importing}
                      onChange={event => {
                        const val = event.target.value
                        setBundleState(prev => (prev === null ? null : {
                          ...prev,
                          modelMap: { ...prev.modelMap, [missing]: val },
                        }))
                      }}
                    >
                      <option value="">{t('bundleKeepOriginal')}</option>
                      {candidates.map(item => <option key={item} value={item}>{item}</option>)}
                    </select>
                  </label>
                )
              })}
            </div>
          ) : null}
        </div>
      )}
      {pendingOverwrite !== null ? (
        <div className="cwa-confirm-bar">
          <span className="cwa-warn cwa-confirm-text">{t('importConfirmOverwrite').replace('{id}', pendingOverwrite.workflowId)}</span>
          <button type="button" className="cwf-ghost" disabled={importing} onClick={() => setPendingOverwrite(null)}>{t('importCancel')}</button>
          <button type="button" className="cwf-ghost cfa-danger" disabled={importing} onClick={() => { void confirmOverwriteImport() }}>{t('importConfirmBtn')}</button>
        </div>
      ) : null}
      <div className="cwa-actions">
        <label className="cwf-ghost" title={t('importPickFile')}>
          <input
            type="file"
            accept=".json,.png,.zip,.cwb.zip,application/json,image/png,application/zip"
            multiple
            className="cwf-sr-only"
            disabled={importing}
            onChange={event => {
              void handleFiles(event.target.files ?? undefined)
              event.target.value = ''
            }}
          />
          <Icon name="image" size={15} />
          <span>{t('importPickFile')}</span>
        </label>
        <button type="button" className="cwf-ghost" disabled={importing} onClick={resetAndClose}>
          {t('importCancel')}
        </button>
        <button type="button" className="cwf-ghost" disabled={importing} onClick={() => { void submitImport() }}>
          {t('importSubmit')}
        </button>
      </div>
    </article>
  )
}
