import { useEffect, useState } from 'react'

import { importWorkflow, importWorkflowPng, WorkflowExistsError } from '../../../client/api.js'
import type { Translate } from '../../../client/i18n.js'
import { Icon } from '../../../client/icons.js'

export interface DroppedJsonDraft {
  name: string
  text: string
  seq: number
}

export interface DropImportCallbacks {
  t: Translate
  typedName?: string
  onSingleJson: (name: string, text: string) => void
  onNotice: (message: string) => void
  onError: (message: string) => void
  onBatchReport: (lines: string[]) => void
  onImported: () => void
}

/**
 * 处理拖放 / 文件选择器送进来的一个或多个工作流文件（JSON / PNG）：
 * - 单张 PNG 直接导入；
 * - 单个 JSON 回调 `onSingleJson`，交给导入表单预览与确认；
 * - 多文件逐条处理并汇总报告，单个坏文件不中断整批。
 */
export async function handleWorkflowFileDrop(
  list: FileList | undefined,
  callbacks: DropImportCallbacks,
): Promise<void> {
  const { t, typedName, onSingleJson, onNotice, onError, onBatchReport, onImported } = callbacks
  const files = list === undefined ? [] : Array.from(list)
  if (files.length === 0) return

  if (files.length === 1) {
    const file = files[0]
    if (file === undefined) return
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
      if (file.type === 'image/png' || /\.png$/i.test(file.name)) {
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

/**
 * 工作流导入区：支持粘贴 JSON、内联同名覆盖确认、选文件（JSON/PNG）与多文件拖放。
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
  const [pendingOverwrite, setPendingOverwrite] = useState<{ workflowId: string; name?: string; workflow: unknown } | null>(null)

  useEffect(() => {
    if (draft === null) return
    setImportText(draft.text)
    setImportName(previous => (previous.trim() === '' ? draft.name : previous))
    setPendingOverwrite(null)
  }, [draft])

  const resetAndClose = (): void => {
    setImportText('')
    setImportName('')
    setPendingOverwrite(null)
    onClose()
  }

  /**
   * 导入粘贴的 JSON。
   * `JSON.parse` 在前端做：语法错误要当场说清，格式校验（API / UI）在服务端。
   */
  const submitImport = async (): Promise<void> => {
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
    const name = importName.trim() === '' ? undefined : importName.trim()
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
      const result = await importWorkflow({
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
          setImportText(content)
          if (importName.trim() === '') setImportName(name)
          setPendingOverwrite(null)
        },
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
        // 内层必须 stopPropagation：根容器上也挂了 onDrop，不拦的话同一个文件会被提交两次。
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
      <textarea
        className="cwa-note"
        value={importText}
        placeholder={t('importPlaceholder')}
        disabled={importing}
        rows={6}
        onChange={event => { setImportText(event.target.value); setPendingOverwrite(null) }}
      />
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
            accept=".json,.png,application/json,image/png"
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
