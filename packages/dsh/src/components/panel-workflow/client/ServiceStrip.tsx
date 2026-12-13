import { useEffect, useState } from 'react'

import { fetchServiceStats, freeMemory, interruptRun, startService, stopService } from '../../../client/api.js'
import type { ServiceStats } from '../../../client/api.js'
import type { Translate } from '../../../client/i18n.js'
import { Icon } from '../../../client/icons.js'

/** 服务状态 → 一句人话。`unknown` 表示连探测都没做过。 */
function serviceLabel(t: Translate, state: string | undefined): string {
  if (state === 'ready' || state === 'external') return t('serviceOnline')
  if (state === 'starting') return t('serviceStarting')
  if (state === 'failed') return t('serviceFailed')
  return t('serviceUnknown')
}

export interface ServiceStripProps {
  t: Translate
  visible: boolean
  settingsOpen: boolean
  auditBusy: boolean
  onToggleSettings: () => void
  onRunAudit: () => Promise<void>
  onRunDoctor: () => Promise<void>
  onNotice: (message: string) => void
  onError: (message: string) => void
  onServiceState?: (online: boolean) => void
  onOpenCloud?: () => void
}

/**
 * 工作流面板顶部控制条 + 可折叠活跃队列抽屉：
 * 独立承载 5 秒轮询、服务启停、中断、释放显存与排队展示。
 */
export function ServiceStrip({
  t,
  visible,
  settingsOpen,
  auditBusy,
  onToggleSettings,
  onRunAudit,
  onRunDoctor,
  onNotice,
  onError,
  onServiceState,
  onOpenCloud,
}: ServiceStripProps): React.ReactElement {
  /** 控制条：显存与活跃任务。`null` = 首帧还没取到。 */
  const [strip, setStrip] = useState<ServiceStats | null>(null)
  const [stripBusy, setStripBusy] = useState<'' | 'start' | 'interrupt' | 'free' | 'stop'>('')
  /** 「活跃任务」抽屉是否展开。 */
  const [queueOpen, setQueueOpen] = useState(false)

  useEffect(() => {
    if (!visible) return undefined
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    let inflight = false
    const schedule = (): void => {
      if (!alive) return
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(pull, 5_000)
    }
    /**
     * 控制条轮询：**上一次回来之后才排下一次**，后台标签页切走时暂停、切回时立即补拉。
     */
    const pull = (): void => {
      if (!alive || inflight) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        schedule()
        return
      }
      inflight = true
      void fetchServiceStats()
        .then(value => {
          if (!alive) return
          setStrip(value)
          const st = (value.service as { state?: string } | undefined)?.state
          onServiceState?.(st === 'ready' || st === 'external')
        })
        .catch(() => { if (alive) setStrip(previous => previous) })
        .finally(() => {
          inflight = false
          schedule()
        })
    }
    const onVisibility = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') pull()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    pull()
    return () => {
      alive = false
      if (timer !== null) clearTimeout(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [visible])

  /**
   * 动作之后立刻取一次状态：不然要等最多 5 秒才看到变化
   * （刚点完"停止服务"，控制条还显示在跑；刚中断完，活跃数没变）。
   */
  const refreshStrip = (): void => {
    void fetchServiceStats().then(value => setStrip(value)).catch(() => { /* 拿不到就维持旧值 */ })
  }

  /** 控制条的动作。都不该打断列表，所以错误只落到 `error` 行。 */
  const stripAction = async (kind: 'start' | 'interrupt' | 'free' | 'stop'): Promise<void> => {
    setStripBusy(kind)
    try {
      if (kind === 'start') {
        await startService()
        onNotice(t('serviceStarting'))
      } else if (kind === 'interrupt') {
        await interruptRun()
        onNotice(t('interrupted'))
      } else if (kind === 'free') {
        await freeMemory()
        onNotice(t('freed'))
      } else {
        const result = await stopService()
        onNotice(result.stopped ? t('stopped') : (result.message ?? t('stoppedNothing')))
      }
      onError('')
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setStripBusy('')
      refreshStrip()
    }
  }

  const busy = stripBusy !== '' || auditBusy
  const active = strip?.active ?? []
  const serviceState = strip === null
    ? undefined
    : (strip.service !== null && typeof strip.service === 'object'
      ? String((strip.service as { state?: unknown }).state ?? '')
      : '')
  const serviceManaged = strip !== null && strip.service !== null && typeof strip.service === 'object'
    && (strip.service as { managed?: unknown }).managed === true
  const isCloudMode = strip?.mode === 'cloud'
  const localServiceCap = strip?.capabilities?.localService ?? !isCloudMode
  const cloudName = strip?.activeCloud?.name ?? 'Cloud'

  return (
    <>
      <article className="cwa-strip cwa-strip-line">
        <button
          type="button"
          className="cwa-service"
          title={serviceManaged ? t('serviceManagedHint') : t('serviceHint')}
          onClick={() => setQueueOpen(open => !open)}
        >
          <span className={`cwa-dot state-${serviceState ?? 'unknown'}`} aria-hidden="true" />
          <span className="cwa-service-text">
            {isCloudMode ? `☁️ ${cloudName}` : serviceLabel(t, serviceState)}
          </span>
        </button>
        <div className="cwa-strip-facts">
          {strip === null || strip.gpu.length === 0
            ? (isCloudMode ? null : <span>{t('gpuUnknown')}</span>)
            : strip.gpu.map((gpu, index) => (
              <span key={`${gpu.name}-${index}`}>{gpu.name} · {t('vramUsed').replace('{pct}', String(gpu.vramUsedPct))}</span>
            ))}
          <button
            type="button"
            className={`cwa-badge cwa-queue-btn${active.length > 0 ? ' on' : ''}`}
            onClick={() => setQueueOpen(open => !open)}
            title={t('activeQueueHint')}
          >
            {t('activeRuns').replace('{n}', String(active.length))}
          </button>
        </div>
        <div className="cwa-actions">
          {localServiceCap && (serviceState === 'unknown' || serviceState === 'failed') ? (
            <button type="button" className="cwf-ghost cwa-start-btn" disabled={busy} onClick={() => { void stripAction('start') }}>
              {t('startService')}
            </button>
          ) : null}
          {!localServiceCap && onOpenCloud !== undefined ? (
            <button type="button" className="cwf-ghost" onClick={onOpenCloud}>
              {t('cloudManageBtn')}
            </button>
          ) : null}
          <button
            type="button"
            className={`cwf-ghost${settingsOpen ? ' on' : ''}`}
            onClick={onToggleSettings}
            title={t('runSettings')}
          >
            <Icon name="dock" size={14} />
            <span>{t('runSettings')}</span>
          </button>
          <button type="button" className="cwf-ghost" disabled={busy} onClick={() => { void stripAction('interrupt') }}>
            {t('interrupt')}
          </button>
          {localServiceCap ? (
            <button type="button" className="cwf-ghost" disabled={busy} onClick={() => { void stripAction('free') }}>
              {t('freeMemory')}
            </button>
          ) : null}
          <button type="button" className="cwf-ghost" disabled={busy} onClick={() => { void onRunAudit() }}>
            {t('auditTemplates')}
          </button>
          <button type="button" className="cwf-ghost" onClick={() => { void onRunDoctor() }}>
            {t('doctorRun')}
          </button>
          {/* 停止服务是唯一不可逆的一个，放到最后并和别的隔开 */}
          {localServiceCap ? (
            <button type="button" className="cwf-ghost cfa-danger" disabled={busy} onClick={() => { void stripAction('stop') }}>
              {t('stopService')}
            </button>
          ) : null}
        </div>
      </article>

      {queueOpen ? (
        <article className="cwa-panel cwa-queue">
          {active.length === 0
            ? <div className="cwa-list-empty">{t('queueEmpty')}</div>
            : (
              <ul className="cwa-queue-list">
                {active.map((row, index) => (
                  <li key={row.promptId ?? `run-${index}`} className="cwa-queue-row">
                    <span className="cwa-queue-wf">{row.workflowId ?? t('queueUnknownWorkflow')}</span>
                    <span className="cwa-badge">{row.state === 'running' ? t('queueRunning') : t('queueQueued')}</span>
                    {row.state === 'queued' && typeof row.queuePosition === 'number' ? <span className="cwa-fact">#{row.queuePosition}</span> : null}
                    {row.progress !== undefined && row.progress.max > 0
                      ? <span className="cwa-fact">{Math.round((row.progress.value / row.progress.max) * 100)}%</span>
                      : null}
                  </li>
                ))}
              </ul>
            )}
        </article>
      ) : null}
    </>
  )
}
