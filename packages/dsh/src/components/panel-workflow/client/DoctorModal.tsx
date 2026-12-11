import type { DoctorActionKind, DoctorItem } from '../../../client/api.js'
import type { Translate } from '../../../client/i18n.js'

export interface DoctorState {
  busy: boolean
  items: DoctorItem[]
  ok: boolean
  error: string
}

export interface DoctorModalProps {
  t: Translate
  doctor: DoctorState
  showBootstrap: boolean
  onClose: () => void
  onBootstrap: () => Promise<void>
  onAction?: (kind: DoctorActionKind) => Promise<void> | void
}

/** 环境自检结果面板：把"点了没反应"的原因一次性列清，并提供动作化修复按钮。 */
export function DoctorModal({ t, doctor, showBootstrap, onClose, onBootstrap, onAction }: DoctorModalProps): React.ReactElement {
  return (
    <article className="cwa-panel cwa-doctor">
      <div className="cwa-doctor-head">
        <strong>{t('doctorTitle')}</strong>
        <button type="button" className="cwf-ghost" onClick={onClose}>{t('doctorClose')}</button>
      </div>
      {doctor.busy ? <div className="cwa-list-empty">{t('doctorRunning')}</div> : null}
      {doctor.error !== '' ? <div className="cwa-doctor-err">{t('doctorError').replace('{message}', doctor.error)}</div> : null}
      {!doctor.busy && doctor.error === '' ? (
        <ul className="cwa-doctor-list">
          {doctor.items.map(item => (
            <li key={item.id} className={`cwa-doctor-item lv-${item.level}`}>
              <span className="cwa-badge">
                {item.level === 'ok' ? t('doctorLevelOk') : item.level === 'warn' ? t('doctorLevelWarn') : t('doctorLevelFail')}
              </span>
              <span className="cwa-doctor-title">{item.title}</span>
              <span className="cwa-fact">{item.detail}</span>
              {item.fix !== undefined ? <span className="cwa-doctor-fix">{item.fix}</span> : null}
              {item.action !== undefined && onAction !== undefined ? (
                <button
                  type="button"
                  className="cwf-ghost cwa-doctor-action"
                  onClick={() => { void onAction(item.action!.kind) }}
                >
                  {item.action.label}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!doctor.busy && doctor.error === '' ? (
        <div className={`cwa-doctor-sum${doctor.ok ? '' : ' bad'}`}>
          {doctor.ok ? t('doctorPass') : t('doctorBlocked')}
        </div>
      ) : null}
      {showBootstrap ? (
        <button type="button" className="cwf-ghost" onClick={() => { void onBootstrap() }}>{t('bootstrap')}</button>
      ) : null}
    </article>
  )
}
