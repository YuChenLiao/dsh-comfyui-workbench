import { useEffect, useRef, useState } from 'react'

import { exportWorkflowBundleUrl } from '../../../client/api.js'
import type { WorkflowAudit } from '../../../client/api.js'
import type { WorkflowListItem, WorkflowSurface } from '../../../client/types.js'
import type { Translate } from '../../../client/i18n.js'
import { Icon } from '../../../client/icons.js'
import { isImeComposing } from '../../../client/ime.js'

export interface WorkflowRowProps {
  item: WorkflowListItem
  t: Translate
  saving: boolean
  audit: WorkflowAudit | null
  open: boolean
  detail: WorkflowSurface | undefined
  workflowBundleCap?: boolean
  runninghubMode?: boolean
  onToggleOpen: () => void
  onEnabled: (next: boolean) => Promise<void>
  onSave: (body: {
    title?: string
    description?: string
    skill?: string
    cloud?: { provider: 'runninghub'; workflowId?: string; webappId?: string } | null
  }) => Promise<void>
  onRemovePreset: (name: string) => Promise<void>
  onSendToChat: () => Promise<void>
  onRemove: () => Promise<void>
}

/**
 * 一张工作流卡。
 *
 * 收起态只占两行（开关 + 标题 + 能力标 + 一行备注预览），点开才露出编辑区与 IO 面 ——
 * 之前在每张卡上常驻大 textarea 和红按钮，工作流一多整屏都是输入框。
 */
export function WorkflowRow({
  item,
  t,
  saving,
  audit,
  open,
  detail,
  workflowBundleCap = true,
  runninghubMode = false,
  onToggleOpen,
  onEnabled,
  onSave,
  onRemovePreset,
  onSendToChat,
  onRemove,
}: WorkflowRowProps): React.ReactElement {
  const [titleDraft, setTitleDraft] = useState(item.title)
  const [noteDraft, setNoteDraft] = useState(item.description)
  const [skillDraft, setSkillDraft] = useState(detail?.skill ?? '')
  const [rhWebappDraft, setRhWebappDraft] = useState(item.cloud?.webappId ?? '')
  const [rhWorkflowDraft, setRhWorkflowDraft] = useState(item.cloud?.workflowId ?? '')
  const [skillOpen, setSkillOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const detailSkill = detail?.skill ?? ''
  const skillDirty = detail !== undefined && skillDraft !== detailSkill
  const rhDirty = rhWebappDraft.trim() !== (item.cloud?.webappId ?? '') || rhWorkflowDraft.trim() !== (item.cloud?.workflowId ?? '')
  const dirty = titleDraft !== item.title || noteDraft !== item.description || skillDirty || rhDirty

  // 外部更新（模型用 comfyui_workflow_edit 改过、或列表刷新）要把草稿同步过来，
  // 否则输入框里永远停着旧值 —— 受控输入不做这一步就是之前的 defaultValue 老毛病。
  const syncedRef = useRef({
    title: item.title,
    description: item.description,
    webappId: item.cloud?.webappId ?? '',
    workflowId: item.cloud?.workflowId ?? '',
  })
  useEffect(() => {
    const nextWebapp = item.cloud?.webappId ?? ''
    const nextWorkflow = item.cloud?.workflowId ?? ''
    if (
      syncedRef.current.title === item.title
      && syncedRef.current.description === item.description
      && syncedRef.current.webappId === nextWebapp
      && syncedRef.current.workflowId === nextWorkflow
    ) return
    syncedRef.current = { title: item.title, description: item.description, webappId: nextWebapp, workflowId: nextWorkflow }
    setTitleDraft(item.title)
    setNoteDraft(item.description)
    setRhWebappDraft(nextWebapp)
    setRhWorkflowDraft(nextWorkflow)
  }, [item.title, item.description, item.cloud?.webappId, item.cloud?.workflowId])

  const syncedSkillRef = useRef<string | undefined>(detail?.skill)
  useEffect(() => {
    if (detail === undefined) return
    const nextSkill = detail.skill ?? ''
    if (syncedSkillRef.current === nextSkill) return
    syncedSkillRef.current = nextSkill
    setSkillDraft(nextSkill)
  }, [detail])

  const buildSaveBody = (): {
    title?: string
    description?: string
    skill?: string
    cloud?: { provider: 'runninghub'; workflowId?: string; webappId?: string } | null
  } => {
    const webappId = rhWebappDraft.trim()
    const workflowId = rhWorkflowDraft.trim()
    return {
      title: titleDraft.trim(),
      description: noteDraft.trim(),
      ...(skillDirty ? { skill: skillDraft } : {}),
      ...(rhDirty
        ? {
            cloud: webappId === '' && workflowId === ''
              ? null
              : {
                  provider: 'runninghub',
                  ...(webappId !== '' ? { webappId } : {}),
                  ...(workflowId !== '' ? { workflowId } : {}),
                },
          }
        : {}),
    }
  }

  const dead = audit !== null && audit.dead.some(row => row.workflowId === item.workflowId)
  const degraded = audit !== null && audit.degraded.some(row => row.workflowId === item.workflowId)
  const missing = item.missingModels ?? []
  const deadNodes = dead ? (audit?.dead.find(row => row.workflowId === item.workflowId)?.missingNodes ?? []) : []
  const degradedModels = degraded ? (audit?.degraded.find(row => row.workflowId === item.workflowId)?.missingModels ?? []) : []

  /** 能力标签：吃图 / 出视频 / 出音频 —— 由 IO 面推出来，用户扫一眼就知道这模板能干什么。 */
  const chips: string[] = []
  if ((item.imageSlots?.length ?? 0) > 0) chips.push(t('chipImage'))
  if (item.outputs.some(output => output.kind === 'video')) chips.push(t('chipVideo'))
  if (item.outputs.some(output => output.kind === 'audio')) chips.push(t('chipAudio'))

  const basics = detail?.inputs.filter(slot => slot.group === 'basic') ?? []
  const advanced = detail?.inputs.filter(slot => slot.group === 'advanced') ?? []

  return (
    <article className={`cwa-row cwa-card${item.enabled === false ? ' off' : ''}${open ? ' open' : ''}`}>
      <div className="cwa-row-head">
        <label className="cwa-switch" title={item.enabled === false ? t('enableHint') : t('disableHint')}>
          <input
            type="checkbox"
            checked={item.enabled !== false}
            disabled={saving}
            onChange={event => { void onEnabled(event.target.checked) }}
          />
          <span className="cwa-track" aria-hidden="true"><span className="cwa-knob" /></span>
        </label>

        <div className="cwa-meta">
          <div className="cwa-card-title">
            <span className="cwa-name" title={item.workflowId}>{item.title}</span>
            {item.enabled === false ? <span className="cwa-badge">{t('disabledBadge')}</span> : null}
            {item.hasSkill === true ? <span className="cwa-badge cwa-skill-badge" title={item.skillSummary ?? ''}>Skill</span> : null}
            {chips.map(chip => <span key={chip} className="cwa-badge cwa-chip-badge">{chip}</span>)}
          </div>
          <div className="cwa-facts">
            <span className="cwa-mono">{item.workflowId}</span>
            <span>·</span>
            <span>{item.inputCount} {t('inputsCount')}</span>
            <span>·</span>
            <span>{item.nodes} {t('nodesCount')}</span>
            {item.description !== '' ? <span className="cwa-note-preview">· {item.description}</span> : null}
          </div>
          {missing.length > 0 ? <div className="cwa-warn">{t('missingModels').replace('{names}', missing.join('、'))}</div> : null}
          {dead ? <div className="cwa-warn">{t('auditDead').replace('{names}', deadNodes.join('、'))}</div> : null}
          {degraded ? <div className="cwa-warn">{t('auditDegraded').replace('{names}', degradedModels.join('、'))}</div> : null}
        </div>

        <button type="button" className="cwa-expand" onClick={onToggleOpen} title={open ? t('collapseCard') : t('expandCard')}>
          <Icon name="chevronRight" size={14} />
        </button>
      </div>

      {open ? (
        <div
          className="cwa-card-body"
          onKeyDown={event => {
            if (isImeComposing(event)) return
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
              event.preventDefault()
              if (!saving && dirty) void onSave(buildSaveBody())
            }
          }}
        >
          <label className="cwa-field">
            <span className="cwa-field-label">{t('titleField')}</span>
            <input
              className="cwa-note"
              type="text"
              value={titleDraft}
              disabled={saving}
              onChange={event => setTitleDraft(event.target.value)}
            />
          </label>
          <label className="cwa-field">
            <span className="cwa-field-label">{t('noteField')}</span>
            <textarea
              className="cwa-note"
              value={noteDraft}
              placeholder={t('notePlaceholder')}
              disabled={saving}
              rows={2}
              onChange={event => setNoteDraft(event.target.value)}
            />
          </label>

          {/* 工作流专属 Skill（<id>.skill.md）：写明提示词约定、避坑经验与推荐参数 */}
          <div className="cwa-skill-box">
            <div className="cwa-skill-head">
              <button type="button" className="cwa-link" onClick={() => setSkillOpen(value => !value)}>
                {skillOpen ? t('hideSkill') : (item.hasSkill === true ? t('editSkill') : t('addSkill'))}
              </button>
              {skillOpen && skillDraft.trim() === '' ? (
                <button
                  type="button"
                  className="cwa-link"
                  disabled={saving}
                  onClick={() => setSkillDraft(t('skillSkeleton'))}
                >
                  {t('insertSkillSkeleton')}
                </button>
              ) : null}
            </div>
            {skillOpen ? (
              <textarea
                className="cwa-note cwa-skill-editor"
                value={skillDraft}
                placeholder={t('skillPlaceholder')}
                disabled={saving || detail === undefined}
                rows={6}
                onChange={event => setSkillDraft(event.target.value)}
              />
            ) : null}
          </div>

          {/* 槽位预览：导入新模板后用户最想知道的就是"插件认出了哪些参数" */}
          {detail === undefined ? null : (
            <div className="cwa-slots">
              <div className="cwa-field-label">{t('slotsTitle')}</div>
              {basics.length === 0 && advanced.length === 0
                ? <div className="cwa-fact">{t('slotsEmpty')}</div>
                : (
                  <ul className="cwa-slot-list">
                    {basics.map(slot => (
                      <li key={slot.name} className="cwa-slot">
                        <span className="cwa-mono">{slot.name}</span>
                        <span className="cwa-badge">{slot.type}</span>
                        {slot.required ? <span className="cwa-badge cwa-req">{t('slotRequired')}</span> : null}
                        {slot.default !== undefined ? <span className="cwa-fact">{t('slotDefault').replace('{value}', String(slot.default))}</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
              {advanced.length > 0 ? (
                <>
                  <button type="button" className="cwa-link" onClick={() => setAdvancedOpen(value => !value)}>
                    {advancedOpen ? t('hideAdvanced') : t('showAdvanced').replace('{n}', String(advanced.length))}
                  </button>
                  {advancedOpen ? (
                    <ul className="cwa-slot-list">
                      {advanced.map(slot => (
                        <li key={slot.name} className="cwa-slot">
                          <span className="cwa-mono">{slot.name}</span>
                          <span className="cwa-badge">{slot.type}</span>
                          {slot.required ? <span className="cwa-badge cwa-req">{t('slotRequired')}</span> : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : null}
            </div>
          )}

          {/* 缺模型时后端已经算好了本机替代，直接摊开比只报一句"缺模型"有用 */}
          {item.modelHint !== undefined ? <div className="cwa-hint">{item.modelHint}</div> : null}

          {runninghubMode || item.cloud !== undefined ? (
            <div className="cwa-presets">
              <div className="cwa-field-label">{t('cloudWorkflowRhTitle')}</div>
              <label className="cwa-field">
                <span className="cwa-field-label">{t('cloudWorkflowRhWebappId')}</span>
                <input
                  className="cwa-note"
                  type="text"
                  value={rhWebappDraft}
                  disabled={saving}
                  onChange={event => setRhWebappDraft(event.target.value)}
                />
              </label>
              <label className="cwa-field">
                <span className="cwa-field-label">{t('cloudWorkflowRhWorkflowId')}</span>
                <input
                  className="cwa-note"
                  type="text"
                  value={rhWorkflowDraft}
                  disabled={saving}
                  onChange={event => setRhWorkflowDraft(event.target.value)}
                />
              </label>
              <div className="cwa-hint">{t('cloudWorkflowRhHint')}</div>
            </div>
          ) : null}

          {/* 预设：`<id>.meta.json` 里配好的参数组合，模型用 `comfyui_run { preset }` 套用 */}
          {item.presets !== undefined && item.presets.length > 0 ? (
            <div className="cwa-presets">
              <div className="cwa-field-label">{t('presetsTitle')}</div>
              <ul className="cwa-slot-list">
                {item.presets.map(name => (
                  <li key={name} className="cwa-slot">
                    <span className="cwa-mono">{name}</span>
                    <button
                      type="button"
                      className="cwa-link cwa-preset-del"
                      disabled={saving}
                      onClick={() => { void onRemovePreset(name) }}
                    >
                      {t('presetDelete')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="cwa-actions">
            {confirmDelete ? (
              <>
                <span className="cwa-warn cwa-confirm-text">{t('deleteWorkflowConfirm').replace('{id}', item.workflowId)}</span>
                <button type="button" className="cwf-ghost" onClick={() => setConfirmDelete(false)}>{t('importCancel')}</button>
                <button
                  type="button"
                  className="cwf-ghost cfa-danger"
                  disabled={saving}
                  onClick={() => { void onRemove() }}
                >
                  {t('deleteWorkflow')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="cwf-ghost"
                  disabled={saving || !workflowBundleCap}
                  onClick={() => {
                    const link = document.createElement('a')
                    link.href = exportWorkflowBundleUrl(item.workflowId)
                    link.download = `${item.workflowId}.cwb.zip`
                    document.body.appendChild(link)
                    link.click()
                    link.remove()
                  }}
                  title={workflowBundleCap ? t('exportBundleHint') : t('cloudBundleDisabledTip')}
                >
                  <Icon name="download" size={14} />
                  {t('exportBundle')}
                </button>
                <button
                  type="button"
                  className="cwf-ghost"
                  disabled={saving}
                  onClick={() => { void onSendToChat() }}
                  title={t('sendToChatHint')}
                >
                  <Icon name="chat" size={14} />
                  {t('sendToChat')}
                </button>
                <button
                  type="button"
                  className="cwf-ghost cfa-danger"
                  disabled={saving}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Icon name="trash" size={14} />
                  {t('deleteWorkflow')}
                </button>
                <button
                  type="button"
                  className="cwf-ghost cwa-save"
                  disabled={saving || dirty === false}
                  onClick={() => { void onSave(buildSaveBody()) }}
                >
                  {saving ? t('adminSaving') : t('adminSave')}
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </article>
  )
}
