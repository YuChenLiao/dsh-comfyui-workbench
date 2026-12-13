import { useEffect, useState } from 'react'

import {
  activateCloudProfile,
  deleteCloudProfileApi,
  fetchCloudProfiles,
  testCloudProfile,
} from '../../../client/api.js'
import type {
  ActiveCloudSummary,
  CloudProfileView,
  CloudProviderId,
  CloudTestResult,
  DriverCapabilitiesView,
} from '../../../client/api.js'
import type { Translate } from '../../../client/i18n.js'
import { CLOUD_PRESETS, CloudProfileModal } from './CloudProfileModal.js'

export interface CloudPanelProps {
  t: Translate
  onModeChanged?: (state: {
    mode: string
    capabilities: DriverCapabilitiesView
    activeCloud: ActiveCloudSummary | null
  }) => void
}

const DEFAULT_CAPS: DriverCapabilitiesView = {
  graphEdit: true,
  localService: true,
  wsPreview: true,
  workflowBundle: true,
  objectInfo: true,
}

export function CloudPanel({ t, onModeChanged }: CloudPanelProps): React.ReactElement {
  const [loading, setLoading] = useState(true)
  const [profiles, setProfiles] = useState<CloudProfileView[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [mode, setMode] = useState('local')
  const [caps, setCaps] = useState<DriverCapabilitiesView>(DEFAULT_CAPS)
  const [activeCloud, setActiveCloud] = useState<ActiveCloudSummary | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [testMap, setTestMap] = useState<Record<string, CloudTestResult>>({})
  const [modalState, setModalState] = useState<{
    open: boolean
    profile: CloudProfileView | null
    preset?: CloudProviderId
    duplicate?: boolean
  }>({ open: false, profile: null })

  const reload = async (): Promise<{
    mode: string
    capabilities: DriverCapabilitiesView
    activeCloud: ActiveCloudSummary | null
  } | null> => {
    try {
      const state = await fetchCloudProfiles()
      setProfiles(state.profiles)
      setActiveId(state.activeProfileId)
      setMode(state.mode)
      setCaps(state.capabilities)
      setActiveCloud(state.activeCloud)
      return { mode: state.mode, capabilities: state.capabilities, activeCloud: state.activeCloud }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return null
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const applyActiveSwitch = async (profileId: string | null, profileName?: string): Promise<void> => {
    setError(null)
    setNotice(null)
    setBusyId(profileId ?? '__local__')
    try {
      const next = await activateCloudProfile(profileId)
      setActiveId(next.activeProfileId)
      setMode(next.mode)
      setCaps(next.capabilities)
      setActiveCloud(next.activeCloud)
      setNotice(
        next.mode === 'local'
          ? t('cloudSwitchedLocal')
          : t('cloudSwitchedProfile').replace('{name}', profileName ?? next.activeCloud?.name ?? (profileId ?? 'Cloud')),
      )
      onModeChanged?.({ mode: next.mode, capabilities: next.capabilities, activeCloud: next.activeCloud })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  const runTest = async (profileId: string): Promise<void> => {
    setError(null)
    setBusyId(`test:${profileId}`)
    try {
      const res = await testCloudProfile({ profileId })
      setTestMap(prev => ({ ...prev, [profileId]: res }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  const confirmDelete = async (id: string): Promise<void> => {
    setError(null)
    setBusyId(`del:${id}`)
    try {
      const res = await deleteCloudProfileApi(id)
      setConfirmDeleteId(null)
      setActiveId(res.activeProfileId)
      setMode(res.mode)
      setCaps(res.capabilities)
      setActiveCloud(res.activeCloud)
      setNotice(t('cloudDeletedNotice'))
      onModeChanged?.({ mode: res.mode, capabilities: res.capabilities, activeCloud: res.activeCloud })
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  const authLabel = (item: CloudProfileView): string => {
    if (item.authMode === 'env' && item.apiKeyEnv !== undefined) {
      return (item.hasApiKey ? t('cloudAuthEnvReady') : t('cloudAuthEnvMissing')).replace('{env}', item.apiKeyEnv)
    }
    if (item.authMode === 'inline') {
      return t('cloudAuthInline').replace('{masked}', item.apiKeyMasked ?? '****')
    }
    return t('cloudAuthNone')
  }

  const providerLabel = (p: CloudProviderId): string => (
    p === 'comfy-cloud'
      ? t('cloudProviderComfyCloud')
      : p === 'runninghub'
        ? t('cloudProviderRunninghub')
        : t('cloudProviderCustom')
  )

  const isCloudMode = mode === 'cloud'

  return (
    <div className='cwc-root'>
      <div className='cwc-head'>
        <div>
          <div className='cwc-title'>{t('cloudPanelTitle')}</div>
          <div className='cwc-sub'>{t('cloudPanelSub')}</div>
        </div>
        <div className='cwc-head-actions'>
          <button
            type='button'
            className='cwc-btn cwc-btn-primary'
            onClick={() => setModalState({ open: true, profile: null, preset: 'comfy-cloud' })}
          >
            + {t('cloudNewProfile')}
          </button>
        </div>
      </div>

      <div className={`cwc-banner${isCloudMode ? ' cloud' : ''}`}>
        <div className='cwc-banner-top'>
          <div className='cwc-banner-title'>
            {isCloudMode
              ? t('cloudModeCloudBanner').replace('{name}', activeCloud?.name ?? activeId ?? 'Cloud')
              : t('cloudModeLocalBanner')}
          </div>
          {isCloudMode && (
            <button
              type='button'
              className='cwc-btn cwc-btn-primary'
              disabled={busyId !== null}
              onClick={() => void applyActiveSwitch(null)}
            >
              {t('cloudBackToLocal')}
            </button>
          )}
        </div>
        <div className='cwc-caps'>
          <span className={`cwc-cap${caps.graphEdit ? ' on' : ''}`}>{caps.graphEdit ? '✓ ' : '✗ '}{t('cloudCapGraphEdit')}</span>
          <span className={`cwc-cap${caps.localService ? ' on' : ''}`}>{caps.localService ? '✓ ' : '✗ '}{t('cloudCapLocalService')}</span>
          <span className={`cwc-cap${caps.wsPreview ? ' on' : ''}`}>{caps.wsPreview ? '✓ ' : '✗ '}{t('cloudCapWsPreview')}</span>
          <span className={`cwc-cap${caps.workflowBundle ? ' on' : ''}`}>{caps.workflowBundle ? '✓ ' : '✗ '}{t('cloudCapWorkflowBundle')}</span>
        </div>
      </div>

      {notice !== null && <div className='cwc-notice'>{notice}</div>}
      {error !== null && <div className='cwc-error'>{error}</div>}

      {!loading && profiles.length === 0 ? (
        <div className='cwc-empty'>
          <div className='cwc-empty-title'>{t('cloudNoProfilesTitle')}</div>
          <div className='cwc-empty-hint'>{t('cloudNoProfilesHint')}</div>
          <div className='cwc-presets'>
            {(['comfy-cloud', 'runninghub', 'custom-comfy'] as const).map(pid => (
              <button
                key={pid}
                type='button'
                className='cwc-preset'
                onClick={() => setModalState({ open: true, profile: null, preset: pid })}
              >
                <strong>{providerLabel(pid)}</strong>
                <span className='cwc-preset-sub'>{CLOUD_PRESETS[pid].endpoint}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className='cwc-list'>
          {profiles.map(item => {
            const isActive = item.id === activeId
            const tested = testMap[item.id]
            return (
              <div key={item.id} className={`cwc-card${isActive ? ' active' : ''}`}>
                <div className='cwc-card-head'>
                  <div className='cwc-card-name' title={item.name}>{item.name}</div>
                  <div className='cwc-badges'>
                    <span className='cwc-badge'>{providerLabel(item.provider)}</span>
                    {isActive && <span className='cwc-badge on'>{t('cloudActiveBadge')}</span>}
                  </div>
                </div>
                <div className='cwc-meta'>
                  <span>{item.endpoint}</span>
                  <span>{authLabel(item)}</span>
                </div>
                {tested !== undefined && (
                  <div className={`cwc-test-line${tested.ok ? ' ok' : ' bad'}`}>
                    {tested.ok ? '✓ ' : '✗ '}
                    {tested.detail} ({tested.latencyMs}ms)
                  </div>
                )}
                {confirmDeleteId === item.id ? (
                  <div className='cwc-confirm'>
                    <span>{t('cloudDeleteConfirm').replace('{name}', item.name)}</span>
                    <div className='cwc-badges'>
                      <button
                        type='button'
                        className='cwc-btn cwc-btn-danger'
                        disabled={busyId !== null}
                        onClick={() => void confirmDelete(item.id)}
                      >
                        {t('cloudDeleteBtn')}
                      </button>
                      <button type='button' className='cwc-btn' onClick={() => setConfirmDeleteId(null)}>
                        {t('importCancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className='cwc-card-actions'>
                    {!isActive && (
                      <button
                        type='button'
                        className='cwc-btn cwc-btn-primary'
                        disabled={busyId !== null}
                        onClick={() => void applyActiveSwitch(item.id, item.name)}
                      >
                        {t('cloudUseProfile')}
                      </button>
                    )}
                    <button
                      type='button'
                      className='cwc-btn'
                      disabled={busyId !== null}
                      onClick={() => void runTest(item.id)}
                    >
                      {busyId === `test:${item.id}` ? t('cloudTesting') : t('cloudTestBtn')}
                    </button>
                    <button
                      type='button'
                      className='cwc-btn'
                      onClick={() => setModalState({ open: true, profile: item })}
                    >
                      {t('cloudEditBtn')}
                    </button>
                    <button
                      type='button'
                      className='cwc-btn'
                      onClick={() => setModalState({ open: true, profile: item, duplicate: true })}
                    >
                      {t('cloudCopyBtn')}
                    </button>
                    <button
                      type='button'
                      className='cwc-btn cwc-btn-danger'
                      onClick={() => setConfirmDeleteId(item.id)}
                    >
                      {t('cloudDeleteBtn')}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {modalState.open && (
        <CloudProfileModal
          t={t}
          profile={modalState.profile}
          {...(modalState.preset === undefined ? {} : { presetProvider: modalState.preset })}
          {...(modalState.duplicate === true ? { isDuplicate: true } : {})}
          onClose={() => setModalState({ open: false, profile: null })}
          onSaved={(saved, activated) => {
            setModalState({ open: false, profile: null })
            setNotice((activated ? t('cloudSwitchedProfile') : t('cloudSavedNotice')).replace('{name}', saved.name))
            void reload().then(state => {
              if (state !== null && (activated || saved.id === activeId)) {
                onModeChanged?.(state)
              }
            })
          }}
        />
      )}
    </div>
  )
}
