import { useState } from 'react'

import { discoverService, startService } from '../../../client/api.js'
import type { DiscoverResult } from '../../../client/api.js'
import { sendTextToComposer } from '../../../client/conversation.js'
import type { Translate } from '../../../client/i18n.js'

export interface OnboardingStripProps {
  t: Translate
  serviceOnline: boolean
  workflowCount: number
  bootstrapNote: string
  goToConversation?: () => void
  onOpenCloud?: () => void
  onBootstrap: () => Promise<void>
  onOpenImport: () => void
  onNotice: (message: string) => void
  onError: (message: string) => void
}

/**
 * 新手冷启动 3 步引导卡片：
 * 仅在 ComfyUI 未连通或启用工作流数为 0 时显示，两项全部就绪后自动收起。
 */
export function OnboardingStrip({
  t,
  serviceOnline,
  workflowCount,
  bootstrapNote,
  goToConversation,
  onOpenCloud,
  onBootstrap,
  onOpenImport,
  onNotice,
  onError,
}: OnboardingStripProps): React.ReactElement | null {
  const [computeMode, setComputeMode] = useState<'local' | 'remote'>('local')
  const [discovering, setDiscovering] = useState(false)
  const [discoverResult, setDiscoverResult] = useState<DiscoverResult | null>(null)
  const [starting, setStarting] = useState(false)

  if (serviceOnline && workflowCount > 0) return null

  const runDiscover = async (): Promise<void> => {
    setDiscovering(true)
    try {
      const res = await discoverService()
      setDiscoverResult(res)
      if (res.recommendedBaseUrl !== undefined) {
        onNotice(t('onboardFoundEndpoint').replace('{url}', res.recommendedBaseUrl))
      } else if (res.installDir !== undefined) {
        onNotice(t('onboardFoundDir').replace('{dir}', res.installDir))
      } else {
        onNotice(t('onboardNotFound'))
      }
      onError('')
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setDiscovering(false)
    }
  }

  const triggerStart = async (): Promise<void> => {
    setStarting(true)
    try {
      await startService()
      onNotice(t('serviceStarting'))
      onError('')
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setStarting(false)
    }
  }

  const sendExample = async (promptKey: 'onboardExample1' | 'onboardExample2'): Promise<void> => {
    const ok = await sendTextToComposer(t(promptKey), { goToConversation: goToConversation ?? (() => {}) })
    if (ok) onNotice(t('sendToChatDone'))
    else onError(t('sendToChatFailed'))
  }

  return (
    <section className="cwa-panel cwa-onboard" aria-label={t('onboardTitle')}>
      <div className="cwa-onboard-head">
        <strong>{t('onboardTitle')}</strong>
        <div className="cwa-onboard-tabs">
          <button
            type="button"
            className={`cwa-chip${computeMode === 'local' ? ' on' : ''}`}
            onClick={() => setComputeMode('local')}
          >
            {t('onboardLocalMode')}
          </button>
          <button
            type="button"
            className={`cwa-chip${computeMode === 'remote' ? ' on' : ''}`}
            onClick={() => setComputeMode('remote')}
          >
            {t('onboardCloudReserved')}
          </button>
        </div>
      </div>

      {computeMode === 'remote' ? (
        <div className="cwa-onboard-steps">
          <div className="cwa-hint">{t('onboardCloudHint')}</div>
          {onOpenCloud !== undefined ? (
            <div>
              <button type="button" className="cwf-ghost cwa-start-btn" onClick={onOpenCloud}>
                {t('onboardCloudAction')}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="cwa-onboard-steps">
          <div className={`cwa-onboard-step${serviceOnline ? ' ok' : ''}`}>
            <span className="cwa-badge">{serviceOnline ? t('doctorLevelOk') : '1'}</span>
            <span className="cwa-onboard-label">{t('onboardStep1')}</span>
            {!serviceOnline ? (
              <div className="cwa-onboard-btns">
                <button type="button" className="cwf-ghost" disabled={discovering} onClick={() => { void runDiscover() }}>
                  {discovering ? t('onboardDiscovering') : t('onboardDiscoverBtn')}
                </button>
                <button type="button" className="cwf-ghost cwa-start-btn" disabled={starting} onClick={() => { void triggerStart() }}>
                  {t('startService')}
                </button>
              </div>
            ) : null}
          </div>

          {discoverResult !== null ? (
            <div className="cwa-hint cwa-onboard-probe">
              {discoverResult.probedEndpoints.map(ep => `${ep.label}: ${ep.reachable ? '✓' : '×'}`).join(' · ')}
              {discoverResult.installDir !== undefined ? ` · ${discoverResult.installDir}` : ''}
            </div>
          ) : null}

          <div className={`cwa-onboard-step${workflowCount > 0 ? ' ok' : ''}`}>
            <span className="cwa-badge">{workflowCount > 0 ? t('doctorLevelOk') : '2'}</span>
            <span className="cwa-onboard-label">{t('onboardStep2')}</span>
            <div className="cwa-onboard-btns">
              <button type="button" className="cwf-ghost" onClick={() => { void onBootstrap() }}>{t('bootstrap')}</button>
              <button type="button" className="cwf-ghost" onClick={onOpenImport}>{t('importWorkflow')}</button>
            </div>
            {bootstrapNote !== '' ? <span className="cwa-fact">{bootstrapNote}</span> : null}
          </div>

          <div className="cwa-onboard-step">
            <span className="cwa-badge">3</span>
            <span className="cwa-onboard-label">{t('onboardStep3')}</span>
            <div className="cwa-onboard-btns">
              <button type="button" className="cwa-chip" onClick={() => { void sendExample('onboardExample1') }}>
                {t('onboardExampleLabel1')}
              </button>
              <button type="button" className="cwa-chip" onClick={() => { void sendExample('onboardExample2') }}>
                {t('onboardExampleLabel2')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
