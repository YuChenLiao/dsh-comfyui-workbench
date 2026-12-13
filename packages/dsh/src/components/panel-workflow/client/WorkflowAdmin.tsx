import { useEffect, useState } from 'react'

import {
  bootstrapWorkflowTemplates,
  discoverService,
  fetchConfig,
  fetchDoctor,
  fetchWorkflowAudit,
  fetchWorkflowDetail,
  fetchWorkflowList,
  removeWorkflow,
  startService,
  updateWorkflow,
} from '../../../client/api.js'
import type { ActiveCloudSummary, DoctorActionKind, DriverCapabilitiesView, TogglesView, WorkflowAudit } from '../../../client/api.js'
import { sendTextToComposer } from '../../../client/conversation.js'
import type { WorkflowListItem, WorkflowSurface } from '../../../client/types.js'
import type { Translate } from '../../../client/i18n.js'
import { Icon } from '../../../client/icons.js'
import WORKBENCH_CSS from '../../../client/styles.css'
import { readPref, writePref } from '@cwb/core/foundation/prefs'

import { DoctorModal } from './DoctorModal.js'
import type { DoctorState } from './DoctorModal.js'
import { groupWorkflows, groupsToExpandForAudit, isFiltering, resolveExpanded } from './grouping.js'
import type { WorkflowFilter, WorkflowGroup } from './grouping.js'
import { handleWorkflowFileDrop, ImportModal } from './ImportModal.js'
import type { DroppedJsonDraft } from './ImportModal.js'
import { OnboardingStrip } from './OnboardingStrip.js'
import { ServiceStrip } from './ServiceStrip.js'
import { SettingsDrawer } from './SettingsDrawer.js'
import { WorkflowRow } from './WorkflowRow.js'

export { WorkflowRow } from './WorkflowRow.js'
export type { WorkflowRowProps } from './WorkflowRow.js'

export interface WorkflowAdminProps {
  t: Translate
  visible: boolean
  /** 跳回对话面板（「送进对话」要用）。宿主没给时按钮点了只会复制到剪贴板之外无路可走，所以可选。 */
  goToConversation?: () => void
  onOpenCloud?: () => void
}

/** 正在保存的条目（用于禁用输入与显示状态）。 */
type Saving = Record<string, boolean>

/** 筛选胶囊的顺序与文案键。 */
const FILTERS: Array<{ value: WorkflowFilter; label: string }> = [
  { value: 'all', label: 'filterAll' },
  { value: 'enabled', label: 'filterEnabled' },
  { value: 'image', label: 'filterImage' },
  { value: 'warning', label: 'filterWarning' },
  { value: 'disabled', label: 'filterDisabled' },
]

/**
 * 分组的持久化键。
 * 兜底组的 key 里有 `\u0000`（保证不与真实底模撞名），给它一个固定名字。
 */
function prefKeyOf(group: WorkflowGroup): string {
  return group.tail ? 'workflow.group.tail' : `workflow.group.${group.key}`
}

/**
 * 工作流管理面板。
 *
 * 职责：列出工作流、按底模分组折叠、设置是否对模型可用、写一句用途备注、看模板能不能跑。
 * 控制条 / 自检 / 运行设置 / 导入区 / 卡片行已拆至同目录子组件，本组件只保留列表与协调状态。
 */
export function WorkflowAdmin({ t, visible, goToConversation, onOpenCloud }: WorkflowAdminProps): React.ReactElement {
  const [items, setItems] = useState<WorkflowListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<Saving>({})
  const [notice, setNotice] = useState<string>('')
  const [error, setError] = useState<string>('')
  /** 面板开关：`null` 表示还没拿到（或这个部署不给改）。 */
  const [toggles, setToggles] = useState<TogglesView | null>(null)
  /** 体检状态与结果。 */
  const [auditBusy, setAuditBusy] = useState(false)
  const [audit, setAudit] = useState<WorkflowAudit | null>(null)
  /** 展开面板状态：导入区、运行设置、环境自检。 */
  const [importOpen, setImportOpen] = useState(false)
  const [droppedDraft, setDroppedDraft] = useState<DroppedJsonDraft | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [doctor, setDoctor] = useState<DoctorState | null>(null)
  const [bootstrapNote, setBootstrapNote] = useState('')
  /** 搜索词、筛选胶囊、分组折叠与详情缓存。 */
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<WorkflowFilter>('all')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [openCard, setOpenCard] = useState<string>('')
  const [details, setDetails] = useState<Record<string, WorkflowSurface>>({})
  const [serviceOnline, setServiceOnline] = useState(false)
  const [capabilities, setCapabilities] = useState<DriverCapabilitiesView | null>(null)
  const [activeCloud, setActiveCloud] = useState<ActiveCloudSummary | null>(null)
  /** 整面拖放高亮与批量导入逐条报告。 */
  const [dropActive, setDropActive] = useState(false)
  const [batchReport, setBatchReport] = useState<string[]>([])

  const auditWarnIds = audit === null
    ? undefined
    : new Set([...audit.dead.map(row => row.workflowId), ...audit.degraded.map(row => row.workflowId)])
  const groups = groupWorkflows(items, { query, filter, ...(auditWarnIds === undefined ? {} : { auditWarnIds }) })
  const filtering = isFiltering(query, filter)
  const shown = resolveExpanded(groups, expanded, filtering)

  useEffect(() => {
    if (items.length === 0) return
    setExpanded(previous => {
      const next: Record<string, boolean> = { ...previous }
      for (const group of groupWorkflows(items)) {
        if (next[group.key] === undefined) next[group.key] = readPref(prefKeyOf(group), false)
      }
      return next
    })
  }, [items])

  const load = (): void => {
    setLoading(true)
    Promise.all([
      fetchWorkflowList(),
      // 拿不到开关不影响列表：老宿主 / 关掉面板时这里会失败
      fetchConfig().catch(() => null),
    ])
      .then(([data, config]) => {
        setItems(data.workflows)
        setToggles(config?.toggles ?? null)
        setCapabilities(config?.capabilities ?? null)
        setActiveCloud(config?.activeCloud ?? null)
        setError('')
      })
      .catch(reason => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (!visible) return undefined
    load()
    return undefined
  }, [visible])

  useEffect(() => {
    if (notice === '') return undefined
    const timer = setTimeout(() => setNotice(''), 2200)
    return () => clearTimeout(timer)
  }, [notice])

  const patch = async (
    id: string,
    body: {
      enabled?: boolean
      description?: string
      title?: string
      skill?: string
      cloud?: { provider: 'runninghub'; workflowId?: string; webappId?: string } | null
    },
  ): Promise<void> => {
    setSaving(previous => ({ ...previous, [id]: true }))
    try {
      const next = await updateWorkflow(id, body)
      setItems(previous => previous.map(item => (item.workflowId === id ? { ...item, ...next } : item)))
      if (next.skill !== undefined || next.skillHash !== undefined || next.hasSkill !== undefined) {
        setDetails(previous => {
          const cur = previous[id]
          if (cur === undefined) return previous
          return {
            ...previous,
            [id]: {
              ...cur,
              ...(next.hasSkill === undefined ? {} : { hasSkill: next.hasSkill }),
              ...(next.skill === undefined ? {} : { skill: next.skill }),
              ...(next.skillHash === undefined ? {} : { skillHash: next.skillHash }),
            },
          }
        })
      }
      setNotice(t('adminSaved'))
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(previous => ({ ...previous, [id]: false }))
    }
  }

  const runDoctorCheck = async (): Promise<void> => {
    setDoctor({ busy: true, items: [], ok: true, error: '' })
    try {
      const report = await fetchDoctor()
      setDoctor({ busy: false, items: report.items, ok: report.ok, error: '' })
    } catch (reason) {
      setDoctor({
        busy: false,
        items: [],
        ok: false,
        error: reason instanceof Error ? reason.message : String(reason),
      })
    }
  }

  const runBootstrap = async (): Promise<void> => {
    try {
      const result = await bootstrapWorkflowTemplates()
      if (result.blocked !== undefined) {
        setBootstrapNote(t('bootstrapBlocked').replace('{message}', result.blocked))
        return
      }
      const skipped = result.skipped.length > 0 ? t('bootstrapSkipped').replace('{n}', String(result.skipped.length)) : ''
      setBootstrapNote(t('bootstrapDone').replace('{n}', String(result.created.length)) + skipped)
      load()
    } catch (reason) {
      setBootstrapNote(t('bootstrapBlocked').replace('{message}', reason instanceof Error ? reason.message : String(reason)))
    }
  }

  const runAudit = async (): Promise<void> => {
    setAuditBusy(true)
    try {
      const result = await fetchWorkflowAudit()
      setAudit(result)
      setNotice(result.ok ? (result.verdict ?? '') : (result.error ?? t('auditFailed')))
      setError('')
      const flagged = new Set([...result.dead, ...result.degraded].map(row => row.workflowId))
      const keys = groupsToExpandForAudit(groupWorkflows(items), flagged)
      if (keys.length > 0) {
        setExpanded(previous => {
          const next = { ...previous }
          for (const key of keys) next[key] = true
          return next
        })
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setAuditBusy(false)
    }
  }

  const runDoctorAction = async (kind: DoctorActionKind): Promise<void> => {
    if (kind === 'bootstrap') { await runBootstrap(); return }
    if (kind === 'open-settings') { setSettingsOpen(true); return }
    if (kind === 'start-service') {
      await startService()
      setNotice(t('serviceStarting'))
      return
    }
    if (kind === 'discover') {
      const res = await discoverService()
      setNotice(res.recommendedBaseUrl !== undefined
        ? t('onboardFoundEndpoint').replace('{url}', res.recommendedBaseUrl)
        : (res.installDir !== undefined ? t('onboardFoundDir').replace('{dir}', res.installDir) : t('onboardNotFound')))
      return
    }
    const text = (doctor?.items ?? []).map(i => `[${i.level}] ${i.title}: ${i.detail}${i.fix ? ` (${i.fix})` : ''}`).join('\n')
    void navigator.clipboard?.writeText(text).catch(() => {})
    setNotice(t('doctorReportCopied'))
  }

  const removeTemplate = async (id: string): Promise<void> => {
    setSaving(previous => ({ ...previous, [id]: true }))
    try {
      await removeWorkflow(id)
      setNotice(t('workflowDeleted').replace('{id}', id))
      setError('')
      setOpenCard('')
      setDetails(previous => {
        const next = { ...previous }
        delete next[id]
        return next
      })
      load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(previous => ({ ...previous, [id]: false }))
    }
  }

  const removePreset = async (id: string, name: string): Promise<void> => {
    setSaving(previous => ({ ...previous, [id]: true }))
    try {
      const next = await updateWorkflow(id, { removePreset: name })
      setItems(previous => previous.map(item => (item.workflowId === id ? { ...item, ...next } : item)))
      setNotice(t('presetDeleted').replace('{name}', name))
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(previous => ({ ...previous, [id]: false }))
    }
  }

  const toggleGroup = (group: WorkflowGroup): void => {
    const next = shown[group.key] !== true
    setExpanded(previous => ({ ...previous, [group.key]: next }))
    writePref(prefKeyOf(group), next)
  }

  const setAllGroups = (open: boolean): void => {
    const next: Record<string, boolean> = {}
    for (const group of groups) {
      next[group.key] = open
      writePref(prefKeyOf(group), open)
    }
    setExpanded(previous => ({ ...previous, ...next }))
  }

  const loadDetail = (id: string): void => {
    if (details[id] !== undefined) return
    void fetchWorkflowDetail(id)
      .then(surface => setDetails(previous => ({ ...previous, [id]: surface })))
      .catch(reason => setError(reason instanceof Error ? reason.message : String(reason)))
  }

  const sendToChat = async (item: WorkflowListItem): Promise<void> => {
    const text = t('sendToChatPrompt').replace('{id}', item.workflowId)
    const ok = await sendTextToComposer(text, { goToConversation: goToConversation ?? (() => {}) })
    if (ok) setNotice(t('sendToChatDone'))
    else setError(t('sendToChatFailed'))
  }

  const dropOnRoot = (files: FileList | undefined): void => {
    void handleWorkflowFileDrop(files, {
      t,
      onSingleJson: (name, text) => {
        setDroppedDraft({ name, text, seq: Date.now() })
        setImportOpen(true)
      },
      onBundleFile: file => {
        setDroppedDraft({ name: file.name.replace(/\.cwb\.zip$|\.zip$/i, ''), text: '', seq: Date.now(), bundleFile: file })
        setImportOpen(true)
      },
      onNotice: setNotice,
      onError: setError,
      onBatchReport: setBatchReport,
      onImported: load,
    })
  }

  if (loading) {
    return (
      <div className="cwb-root">
        <style>{WORKBENCH_CSS}</style>
        <div className="cwf-empty">
          <Icon name="workflow" size={24} />
          <div className="cwf-empty-title">{t('loadingWorkflows')}</div>
        </div>
      </div>
    )
  }

  const enabledCount = items.filter(item => item.enabled !== false).length

  return (
    <div
      className={`cwb-root${dropActive ? ' cwa-dropping' : ''}`}
      onDragOver={event => { event.preventDefault(); setDropActive(true) }}
      onDragLeave={() => setDropActive(false)}
      onDrop={event => {
        event.preventDefault()
        setDropActive(false)
        dropOnRoot(event.dataTransfer.files)
      }}
    >
      <style>{WORKBENCH_CSS}</style>
      <header className="cwa-head">
        <div>
          <div className="cwa-title">{t('adminTitle')}</div>
          <div className="cwa-sub">{t('adminSub').replace('{on}', String(enabledCount)).replace('{all}', String(items.length))}</div>
        </div>
        <div className="cwa-head-actions">
          <button
            type="button"
            className="cwf-ghost cwa-import-btn"
            onClick={() => setImportOpen(open => !open)}
            title={t('importWorkflow')}
          >
            <Icon name="download" size={15} />
            <span>{t('importWorkflow')}</span>
          </button>
          <button type="button" className="cwf-ghost" onClick={load} title={t('refresh')}>
            <Icon name="refresh" size={15} />
          </button>
        </div>
      </header>

      <ServiceStrip
        t={t}
        visible={visible}
        settingsOpen={settingsOpen}
        auditBusy={auditBusy}
        onToggleSettings={() => setSettingsOpen(open => !open)}
        onRunAudit={runAudit}
        onRunDoctor={runDoctorCheck}
        onNotice={setNotice}
        onError={setError}
        onServiceState={setServiceOnline}
        {...(onOpenCloud === undefined ? {} : { onOpenCloud })}
      />

      <OnboardingStrip
        t={t}
        serviceOnline={serviceOnline}
        workflowCount={enabledCount}
        bootstrapNote={bootstrapNote}
        {...(goToConversation === undefined ? {} : { goToConversation })}
        {...(onOpenCloud === undefined ? {} : { onOpenCloud })}
        onBootstrap={runBootstrap}
        onOpenImport={() => setImportOpen(true)}
        onNotice={setNotice}
        onError={setError}
      />

      {doctor !== null ? (
        <DoctorModal
          t={t}
          doctor={doctor}
          showBootstrap={items.length === 0}
          onClose={() => setDoctor(null)}
          onBootstrap={runBootstrap}
          onAction={runDoctorAction}
        />
      ) : null}

      {settingsOpen ? (
        <SettingsDrawer
          t={t}
          toggles={toggles}
          onTogglesChange={setToggles}
          onNotice={setNotice}
          onError={setError}
        />
      ) : null}

      {error !== '' ? <div className="cwa-error">{error}</div> : null}
      {notice !== '' ? <div className="cwa-notice">{notice}</div> : null}
      {batchReport.length > 0 ? (
        <div className="cwa-notice cwa-batch-report">
          {batchReport.map((line, index) => <div key={index}>{line}</div>)}
          <button type="button" className="cwa-link" onClick={() => setBatchReport([])}>{t('close')}</button>
        </div>
      ) : null}

      {importOpen ? (
        <ImportModal
          t={t}
          draft={droppedDraft}
          onClose={() => { setImportOpen(false); setDroppedDraft(null) }}
          onNotice={setNotice}
          onError={setError}
          onBatchReport={setBatchReport}
          onImported={load}
        />
      ) : null}

      {/* 搜索 + 筛选 + 全部展开/收起：列表一长，这三样比任何排版都管用 */}
      <div className="cwa-toolbar">
        <input
          className="cwa-search"
          type="search"
          value={query}
          placeholder={t('searchWorkflows')}
          aria-label={t('searchWorkflows')}
          onChange={event => setQuery(event.target.value)}
        />
        <div className="cwa-filters">
          {FILTERS.map(entry => (
            <button
              key={entry.value}
              type="button"
              className={`cwa-chip${filter === entry.value ? ' on' : ''}`}
              onClick={() => setFilter(entry.value)}
            >
              {t(entry.label)}
            </button>
          ))}
        </div>
        <div className="cwa-toolbar-actions">
          <button type="button" className="cwf-ghost" onClick={() => setAllGroups(true)}>{t('expandAll')}</button>
          <button type="button" className="cwf-ghost" onClick={() => setAllGroups(false)}>{t('collapseAll')}</button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="cwf-empty">
          <Icon name="workflow" size={26} />
          <div className="cwf-empty-title">{t('emptyWorkflows')}</div>
          <div>{t('emptyWorkflowsHint')}</div>
          {/* 空库是最常见的冷启动状态：给一条"按本机模型直接生成"的出路 */}
          <div className="cwa-empty-actions">
            <button type="button" className="cwf-ghost" onClick={() => { void runBootstrap() }}>
              {t('bootstrap')}
            </button>
            {bootstrapNote !== '' ? <span className="cwa-fact">{bootstrapNote}</span> : null}
          </div>
        </div>
      ) : groups.length === 0 ? (
        <div className="cwf-empty">
          <Icon name="workflow" size={26} />
          <div className="cwf-empty-title">{t('emptyWorkflowFiltered')}</div>
          <div>{t('emptyWorkflowFilteredHint')}</div>
        </div>
      ) : (
        <div className="cwa-list">
          {groups.map(group => (
            <section key={group.key} className={`cwa-group${shown[group.key] === true ? ' open' : ''}`}>
              <button type="button" className="cwa-group-head" disabled={filtering} onClick={() => toggleGroup(group)}>
                <span className="cwa-group-arrow" aria-hidden="true">{shown[group.key] === true ? '▾' : '▸'}</span>
                <span className="cwa-group-name" title={group.items[0]?.model ?? group.label}>{group.label}</span>
                {group.kind !== '' ? <span className="cwa-badge">{group.kind}</span> : null}
                <span className="cwa-fact">{group.enabledCount}/{group.items.length}</span>
                {group.warning ? <span className="cwa-group-warn" title={t('groupWarningHint')}>!</span> : null}
              </button>
              {shown[group.key] === true ? (
                <div className="cwa-group-body">
                  {group.items.map(item => (
                    <WorkflowRow
                      key={item.workflowId}
                      item={item}
                      t={t}
                      saving={saving[item.workflowId] === true}
                      audit={audit}
                      open={openCard === item.workflowId}
                      detail={details[item.workflowId]}
                      workflowBundleCap={capabilities?.workflowBundle !== false}
                      runninghubMode={activeCloud?.provider === 'runninghub' || capabilities?.objectInfo === false}
                      onToggleOpen={() => {
                        const next = openCard === item.workflowId ? '' : item.workflowId
                        setOpenCard(next)
                        if (next !== '') loadDetail(next)
                      }}
                      onEnabled={next => patch(item.workflowId, { enabled: next })}
                      onSave={body => patch(item.workflowId, body)}
                      onRemovePreset={name => removePreset(item.workflowId, name)}
                      onSendToChat={() => sendToChat(item)}
                      onRemove={() => removeTemplate(item.workflowId)}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
