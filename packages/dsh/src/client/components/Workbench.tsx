import { useEffect, useState } from 'react'

import { fetchConfig } from '../api.js'
import type { HostContractIssueView } from '../api.js'
import { getClientHostContractIssues } from '../host/slots.js'
import type { Translate } from '../i18n.js'
import WORKBENCH_CSS from '../styles.css'
import {
  defaultEnabledPanels,
  MATERIAL_SUB_COMPONENTS,
  WORKBENCH_TABS,
} from '../../components-manifest.js'
import type { WorkbenchTabId } from '../../components-manifest.js'
import { Gallery } from '../../components/panel-gallery/client/Gallery.js'
import { WorkflowAdmin } from '../../components/panel-workflow/client/WorkflowAdmin.js'
import { Terminal } from '../../components/panel-terminal/client/Terminal.js'
import TAGS_CSS from '../../components/panel-tags/client/styles.css'
import { TagsPanel } from '../../components/panel-tags/client/TagsPanel.js'
import MATERIALS_CSS from '../../components/panel-materials/client/styles.css'
import { MaterialsPanel } from '../../components/panel-materials/client/MaterialsPanel.js'
import CLOUD_CSS from '../../components/panel-cloud/client/styles.css'
import { CloudPanel } from '../../components/panel-cloud/client/CloudPanel.js'

export interface WorkbenchProps {
  t: Translate
  visible: boolean
  embedded?: boolean
  goToConversation: () => void
  openSidebar: () => boolean
}

/**
 * 工作台外壳：统一承载 6 个顶层面板（清单源自 `components-manifest.ts`）。
 */
export function Workbench({ t, visible, embedded, goToConversation, openSidebar }: WorkbenchProps): React.ReactElement {
  const [tab, setTab] = useState<WorkbenchTabId>('assets')
  /** 未取到配置前先按全开渲染，避免首帧什么都不显示。 */
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() => defaultEnabledPanels())
  const [serverIssues, setServerIssues] = useState<HostContractIssueView[]>([])
  const [bannerDismissed, setBannerDismissed] = useState(false)
  const [cloudTick, setCloudTick] = useState(0)

  useEffect(() => {
    if (!visible) return undefined
    let alive = true
    fetchConfig()
      .then(config => {
        if (!alive) return
        if (config.components !== undefined) setEnabled(config.components)
        if (Array.isArray(config.hostContractErrors)) setServerIssues(config.hostContractErrors)
      })
      .catch(() => { /* 拿不到配置就按全开，至少能用 */ })
    return () => { alive = false }
  }, [visible, cloudTick])

  const contractIssues = [...serverIssues]
  for (const issue of getClientHostContractIssues()) {
    const dup = contractIssues.some(item => (
      item.surface === issue.surface
      && item.capability === issue.capability
      && item.feature === issue.feature
      && item.expected === issue.expected
      && item.actual === issue.actual
    ))
    if (!dup) contractIssues.push(issue)
  }

  const anyMaterialPackOn = MATERIAL_SUB_COMPONENTS.some(key => enabled[key] !== false)
  const available = WORKBENCH_TABS.filter(item => {
    if (enabled[item.component] === false) return false
    if (item.component === 'panel.materials' && !anyMaterialPackOn) return false
    return true
  })
  const current = available.some(item => item.id === tab) ? tab : available[0]?.id

  return (
    <div className="cwb-root">
      {/*
        React 19 SSR 对 <style> 只接受单个字符串 children；且 MATERIALS_CSS 放在外壳层，
        确保从资产库灯箱点「存为素材」打开 PersonalEditor 弹层时样式始终生效。
      */}
      <style>{[WORKBENCH_CSS, TAGS_CSS, MATERIALS_CSS, CLOUD_CSS].join('\n')}</style>
      {contractIssues.length > 0 && !bannerDismissed ? (
        <aside className="cwb-contract-banner" role="alert">
          <div className="cwb-contract-head">
            <strong>{t('hostContractTitle')} ({contractIssues.length})</strong>
            <button type="button" className="cwf-ghost" onClick={() => setBannerDismissed(true)}>
              {t('hostContractDismiss')}
            </button>
          </div>
          <ul className="cwb-contract-list">
            {contractIssues.map((issue, idx) => (
              <li key={`${issue.surface}:${issue.capability}:${issue.feature}:${idx}`} className="cwb-contract-item">
                <code>[{issue.surface}] {issue.capability}.{issue.feature}</code>
                <span>{issue.expected} ≠ {issue.actual}</span>
              </li>
            ))}
          </ul>
          <div className="cwf-hint">{t('hostContractHint')}</div>
        </aside>
      ) : null}
      {available.length === 0 ? (
        <div className="cwf-empty">
          <div className="cwf-empty-title">{t('allPanelsOff')}</div>
          <div>{t('allPanelsOffHint')}</div>
        </div>
      ) : (
        <>
          {available.length > 1 ? (
            <nav className="cwb-tabs" role="tablist" aria-label="工作台">
              {available.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={current === item.id}
                  className={`cwb-tab${current === item.id ? ' on' : ''}`}
                  onClick={() => setTab(item.id)}
                >{t(item.label)}</button>
              ))}
            </nav>
          ) : null}
          <div className="cwb-body">
            {current === 'assets' ? (
              <Gallery t={t} visible={visible} {...(embedded === true ? { embedded } : {})} goToConversation={goToConversation} openSidebar={openSidebar} />
            ) : current === 'workflow' ? (
              <WorkflowAdmin t={t} visible={visible} goToConversation={goToConversation} onOpenCloud={() => setTab('cloud')} />
            ) : current === 'materials' ? (
              <MaterialsPanel t={t} visible={visible} goToConversation={goToConversation} />
            ) : current === 'tags' ? (
              <TagsPanel t={t} visible={visible} goToConversation={goToConversation} />
            ) : current === 'cloud' ? (
              <CloudPanel t={t} onModeChanged={() => setCloudTick(n => n + 1)} />
            ) : current === 'terminal' ? (
              <Terminal t={t} visible={visible} onOpenCloud={() => setTab('cloud')} />
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
