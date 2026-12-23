import { useEffect, useState } from 'react'

import { saveCloudProfile, testCloudProfile } from '../../../client/api.js'
import type { CloudProfileDraft, CloudProfileView, CloudProviderId, CloudTestResult } from '../../../client/api.js'
import { isImeComposing } from '../../../client/ime.js'
import type { Translate } from '../../../client/i18n.js'

type AuthInputMode = 'env' | 'inline' | 'none'

interface ProviderPreset {
  name: string
  endpoint: string
  apiPrefix: string
  authHeader: string
  authScheme: string
  wsTokenParam: string
  apiKeyEnv: string
}

export const CLOUD_PRESETS: Record<CloudProviderId, ProviderPreset> = {
  'comfy-cloud': {
    name: 'Comfy Cloud',
    endpoint: 'https://cloud.comfy.org',
    apiPrefix: '/api',
    authHeader: 'X-API-Key',
    authScheme: '',
    wsTokenParam: 'token',
    apiKeyEnv: 'COMFY_CLOUD_API_KEY',
  },
  runninghub: {
    name: 'RunningHub',
    endpoint: 'https://www.runninghub.cn',
    apiPrefix: '',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    wsTokenParam: '',
    apiKeyEnv: 'RUNNINGHUB_API_KEY',
  },
  'custom-comfy': {
    name: 'Custom Cloud GPU',
    endpoint: 'https://',
    apiPrefix: '',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    wsTokenParam: 'token',
    apiKeyEnv: 'CWB_CLOUD_API_KEY',
  },
}

export interface CloudProfileModalProps {
  t: Translate
  profile: CloudProfileView | null
  presetProvider?: CloudProviderId
  isDuplicate?: boolean
  onClose: () => void
  onSaved: (profile: CloudProfileView, activated: boolean) => void
}

export function CloudProfileModal({
  t,
  profile,
  presetProvider,
  isDuplicate,
  onClose,
  onSaved,
}: CloudProfileModalProps): React.ReactElement {
  const initialProvider: CloudProviderId = profile?.provider ?? presetProvider ?? 'comfy-cloud'
  const preset = CLOUD_PRESETS[initialProvider]
  const isEdit = profile !== null && isDuplicate !== true

  const [provider, setProvider] = useState<CloudProviderId>(initialProvider)
  const [name, setName] = useState(() => (
    profile === null
      ? preset.name
      : isDuplicate === true ? `${profile.name} (Copy)` : profile.name
  ))
  const [endpoint, setEndpoint] = useState(() => profile?.endpoint ?? preset.endpoint)
  const [authMode, setAuthMode] = useState<AuthInputMode>(() => profile?.authMode ?? 'env')
  const [apiKeyEnv, setApiKeyEnv] = useState(() => profile?.apiKeyEnv ?? preset.apiKeyEnv)
  const [envTouched, setEnvTouched] = useState(false)
  const [apiKey, setApiKey] = useState('')
  const [apiPrefix, setApiPrefix] = useState(() => profile?.apiPrefix ?? preset.apiPrefix)
  const [authHeader, setAuthHeader] = useState(() => profile?.authHeader ?? preset.authHeader)
  const [authScheme, setAuthScheme] = useState(() => profile?.authScheme ?? preset.authScheme)
  const [wsTokenParam, setWsTokenParam] = useState(() => profile?.wsTokenParam ?? preset.wsTokenParam)
  const [rhAppId, setRhAppId] = useState(() => profile?.runninghub?.defaultAppId ?? '')
  const [rhPollMs, setRhPollMs] = useState(() => String(profile?.runninghub?.pollIntervalMs ?? 2000))
  const [showAdv, setShowAdv] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<CloudTestResult | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (isImeComposing(e)) return
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const switchProvider = (next: CloudProviderId): void => {
    setProvider(next)
    setTestResult(null)
    if (!isEdit) {
      const p = CLOUD_PRESETS[next]
      setName(p.name)
      setEndpoint(p.endpoint)
      setApiPrefix(p.apiPrefix)
      setAuthHeader(p.authHeader)
      setAuthScheme(p.authScheme)
      setWsTokenParam(p.wsTokenParam)
      setApiKeyEnv(p.apiKeyEnv)
    } else if (profile !== null && next !== profile.provider) {
      if (!envTouched && profile.apiKeyEnv !== undefined && apiKeyEnv.trim() === profile.apiKeyEnv) {
        setApiKeyEnv('')
      }
      setApiKey('')
    }
  }

  const updateEndpoint = (nextValue: string): void => {
    setEndpoint(nextValue)
    setTestResult(null)
    if (
      isEdit
      && profile !== null
      && !envTouched
      && profile.apiKeyEnv !== undefined
      && apiKeyEnv.trim() === profile.apiKeyEnv
      && nextValue.trim().replace(/\/+$/, '') !== profile.endpoint
    ) {
      setApiKeyEnv('')
    }
  }

  const buildDraft = (activate: boolean): CloudProfileDraft => {
    const poll = Number(rhPollMs)
    const draft: CloudProfileDraft = {
      ...(isEdit && profile !== null ? { id: profile.id } : {}),
      name: name.trim(),
      provider,
      endpoint: endpoint.trim(),
      apiPrefix: apiPrefix.trim(),
      authHeader: authHeader.trim(),
      authScheme: authScheme.trim(),
      wsTokenParam: wsTokenParam.trim(),
      activate,
    }
    if (authMode === 'env') {
      draft.apiKeyEnv = apiKeyEnv.trim()
      draft.apiKey = ''
      if (envTouched) draft.confirmCredentialReuse = true
    } else if (authMode === 'inline') {
      draft.apiKeyEnv = ''
      if (apiKey.trim() !== '') draft.apiKey = apiKey.trim()
      else if (!isEdit) draft.apiKey = ''
    } else {
      draft.apiKeyEnv = ''
      draft.apiKey = ''
    }
    if (provider === 'runninghub') {
      draft.runninghub = {
        ...(rhAppId.trim() !== '' ? { defaultAppId: rhAppId.trim() } : {}),
        ...(Number.isFinite(poll) && poll >= 500 ? { pollIntervalMs: Math.round(poll) } : {}),
      }
    }
    return draft
  }

  const runDraftTest = async (): Promise<void> => {
    setError(null)
    setTesting(true)
    setTestResult(null)
    try {
      const draft = buildDraft(false)
      if (isEdit && profile !== null && authMode === 'inline' && draft.apiKey === undefined) {
        const res = await testCloudProfile({ ...draft, id: profile.id })
        setTestResult(res)
      } else {
        const res = await testCloudProfile(draft)
        setTestResult(res)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setTesting(false)
    }
  }

  const submit = async (activate: boolean): Promise<void> => {
    setError(null)
    setSaving(true)
    try {
      const saved = await saveCloudProfile(buildDraft(activate))
      onSaved(saved.profile, activate)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className='cwc-modal-mask' role='dialog' aria-modal='true' onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className='cwc-modal'>
        <div className='cwc-modal-head'>
          <div className='cwc-modal-title'>{isEdit ? t('cloudModalEditTitle') : t('cloudModalNewTitle')}</div>
          <button type='button' className='cwc-btn' onClick={onClose}>{t('doctorClose')}</button>
        </div>

        <div className='cwc-field'>
          <span className='cwc-label'>{t('cloudProviderLabel')}</span>
          <div className='cwc-segs'>
            {(['comfy-cloud', 'runninghub', 'custom-comfy'] as const).map(item => (
              <button
                key={item}
                type='button'
                className={`cwc-seg${provider === item ? ' on' : ''}`}
                onClick={() => switchProvider(item)}
              >
                {item === 'comfy-cloud'
                  ? t('cloudProviderComfyCloud')
                  : item === 'runninghub'
                    ? t('cloudProviderRunninghub')
                    : t('cloudProviderCustom')}
              </button>
            ))}
          </div>
        </div>

        <div className='cwc-field'>
          <label className='cwc-label'>{t('cloudNameLabel')}</label>
          <input
            type='text'
            className='cwc-input'
            value={name}
            placeholder={t('cloudNamePh')}
            onChange={e => setName(e.target.value)}
          />
        </div>

        <div className='cwc-field'>
          <label className='cwc-label'>{t('cloudEndpointLabel')}</label>
          <input
            type='url'
            className='cwc-input'
            value={endpoint}
            onChange={e => updateEndpoint(e.target.value)}
          />
        </div>

        <div className='cwc-field'>
          <span className='cwc-label'>{t('cloudAuthModeLabel')}</span>
          <div className='cwc-segs'>
            {(['env', 'inline', 'none'] as const).map(mode => (
              <button
                key={mode}
                type='button'
                className={`cwc-seg${authMode === mode ? ' on' : ''}`}
                onClick={() => setAuthMode(mode)}
              >
                {mode === 'env'
                  ? t('cloudAuthModeEnv')
                  : mode === 'inline'
                    ? t('cloudAuthModeInline')
                    : t('cloudAuthModeNone')}
              </button>
            ))}
          </div>
        </div>

        {authMode === 'env' && (
          <div className='cwc-field'>
            <label className='cwc-label'>{t('cloudApiKeyEnvLabel')}</label>
            <input
              type='text'
              className='cwc-input'
              value={apiKeyEnv}
              onChange={e => {
                setEnvTouched(true)
                setApiKeyEnv(e.target.value)
              }}
            />
          </div>
        )}

        {authMode === 'inline' && (
          <div className='cwc-field'>
            <label className='cwc-label'>{t('cloudApiKeyLabel')}</label>
            <input
              type='password'
              className='cwc-input'
              value={apiKey}
              placeholder={isEdit ? t('cloudApiKeyEditPh') : 'sk-... / rh-...'}
              onChange={e => setApiKey(e.target.value)}
            />
          </div>
        )}

        <div>
          <button type='button' className='cwc-btn' onClick={() => setShowAdv(prev => !prev)}>
            {showAdv ? '▾ ' : '▸ '}{t('cloudAdvancedToggle')}
          </button>
        </div>

        {showAdv && (
          <div className='cwc-adv'>
            <div className='cwc-field'>
              <label className='cwc-label'>{t('cloudApiPrefixLabel')}</label>
              <input type='text' className='cwc-input' value={apiPrefix} onChange={e => setApiPrefix(e.target.value)} />
            </div>
            <div className='cwc-field'>
              <label className='cwc-label'>{t('cloudWsTokenParamLabel')}</label>
              <input type='text' className='cwc-input' value={wsTokenParam} onChange={e => setWsTokenParam(e.target.value)} />
            </div>
            <div className='cwc-field'>
              <label className='cwc-label'>{t('cloudAuthHeaderLabel')}</label>
              <input type='text' className='cwc-input' value={authHeader} onChange={e => setAuthHeader(e.target.value)} />
            </div>
            <div className='cwc-field'>
              <label className='cwc-label'>{t('cloudAuthSchemeLabel')}</label>
              <input type='text' className='cwc-input' value={authScheme} onChange={e => setAuthScheme(e.target.value)} />
            </div>
            {provider === 'runninghub' && (
              <>
                <div className='cwc-field'>
                  <label className='cwc-label'>{t('cloudRhAppIdLabel')}</label>
                  <input type='text' className='cwc-input' value={rhAppId} onChange={e => setRhAppId(e.target.value)} />
                </div>
                <div className='cwc-field'>
                  <label className='cwc-label'>{t('cloudRhPollLabel')}</label>
                  <input type='number' className='cwc-input' value={rhPollMs} onChange={e => setRhPollMs(e.target.value)} />
                </div>
              </>
            )}
          </div>
        )}

        {testResult !== null && (
          <div className={`cwc-test-line${testResult.ok ? ' ok' : ' bad'}`}>
            {testResult.ok ? '✓ ' : '✗ '}
            {testResult.detail} ({testResult.latencyMs}ms
            {typeof testResult.modelCount === 'number' ? ` · ${testResult.modelCount} nodes` : ''})
          </div>
        )}

        {error !== null && <div className='cwc-error'>{error}</div>}

        <div className='cwc-modal-foot'>
          <button type='button' className='cwc-btn' disabled={testing || saving} onClick={() => void runDraftTest()}>
            {testing ? t('cloudTesting') : t('cloudTestBtn')}
          </button>
          <div className='cwc-modal-foot-right'>
            <button type='button' className='cwc-btn' disabled={saving} onClick={() => void submit(false)}>
              {t('cloudSaveBtn')}
            </button>
            <button type='button' className='cwc-btn cwc-btn-primary' disabled={saving} onClick={() => void submit(true)}>
              {t('cloudSaveActivateBtn')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
