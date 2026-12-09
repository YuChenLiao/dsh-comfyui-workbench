import { useState } from 'react'

import { setProgressStream, setRunWait } from '../../../client/api.js'
import type { TogglesView } from '../../../client/api.js'
import type { Translate } from '../../../client/i18n.js'

export interface SettingsDrawerProps {
  t: Translate
  toggles: TogglesView | null
  components: Record<string, boolean> | null
  onTogglesChange: (next: TogglesView) => void
  onNotice: (message: string) => void
  onError: (message: string) => void
}

/**
 * 运行设置抽屉：收口 `progressStream` 与 `runWait` 两个热切换开关。
 * 写的是插件数据目录的 `settings.json`，下一次提交就生效，不需要重启宿主。
 */
export function SettingsDrawer({
  t,
  toggles,
  components,
  onTogglesChange,
  onNotice,
  onError,
}: SettingsDrawerProps): React.ReactElement {
  const [toggleSaving, setToggleSaving] = useState<'progress' | 'runWait' | null>(null)

  const toggleProgress = async (next: boolean): Promise<void> => {
    setToggleSaving('progress')
    try {
      const updated = await setProgressStream(next)
      onTogglesChange(updated)
      onNotice(t('adminSaved'))
      onError('')
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setToggleSaving(null)
    }
  }

  const toggleRunWait = async (next: 'async' | 'sync'): Promise<void> => {
    setToggleSaving('runWait')
    try {
      const updated = await setRunWait(next)
      onTogglesChange(updated)
      onNotice(t('adminSaved'))
      onError('')
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setToggleSaving(null)
    }
  }

  return (
    <article className="cwa-panel cwa-settings">
      {toggles === null ? <div className="cwa-list-empty">{t('togglesUnavailable')}</div> : (
        <>
          <div className="cwa-setting-row">
            <label className="cwa-switch" title={t('progressToggleHint').replace('{value}', 'n').replace('{max}', 'N')}>
              <input
                type="checkbox"
                checked={toggles.progressStream}
                disabled={toggleSaving !== null}
                onChange={event => { void toggleProgress(event.target.checked) }}
              />
              <span className="cwa-track" aria-hidden="true"><span className="cwa-knob" /></span>
            </label>
            <div className="cwa-meta">
              <div className="cwa-name">{t('progressToggle')}</div>
              <div className="cwa-facts">
                <span>{t('progressToggleHint').replace('{value}', 'n').replace('{max}', 'N')}</span>
                {toggles.progressStreamSource === 'config' ? <span className="cwa-badge">{t('progressToggleFromConfig')}</span> : null}
              </div>
            </div>
          </div>
          {/* 组件 tool.sync-wait 关掉时，工具那边连 wait 参数都没有，这个开关也不该出现。 */}
          {components?.['tool.sync-wait'] === false ? null : (
            <div className="cwa-setting-row">
              <label className="cwa-switch" title={t('runWaitHint')}>
                <input
                  type="checkbox"
                  checked={toggles.runWait === 'sync'}
                  disabled={toggleSaving !== null}
                  onChange={event => { void toggleRunWait(event.target.checked ? 'sync' : 'async') }}
                />
                <span className="cwa-track" aria-hidden="true"><span className="cwa-knob" /></span>
              </label>
              <div className="cwa-meta">
                <div className="cwa-name">{t('runWaitToggle')}</div>
                <div className="cwa-facts">
                  <span>{t('runWaitHint')}</span>
                  {toggles.runWaitSource === 'config' ? <span className="cwa-badge">{t('progressToggleFromConfig')}</span> : null}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </article>
  )
}
