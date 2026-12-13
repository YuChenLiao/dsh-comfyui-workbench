import { useCallback, useEffect, useRef, useState } from 'react'

import { API } from '../../../client/api/http.js'
import { copyTextToClipboard } from '../../../client/clipboard.js'
import type { Translate } from '../../../client/i18n.js'
import { terminalActions } from './buttons.js'
import TERMINAL_CSS from './styles.css'

/** 一条终端输出（与后端 TerminalLine 对应）。 */
interface Line {
  seq: number
  stream: 'out' | 'err'
  text: string
  at: number
}

/** 托管状态（后端 ServiceStatus 的子集）。 */
interface Status {
  state: string
  managed: boolean
  detail?: string
  baseUrl: string
  pid?: number
}

interface Payload {
  ok: boolean
  lines: Line[]
  cursor: number
  dropped: number
  truncated: boolean
  /** 缓冲实例代号：变了就说明被重建，旧 cursor 不再可信。 */
  epoch: string
  /** 受管实例队列里还有没有活（外部实例恒为 false）。 */
  busy?: boolean
  capabilities?: { localService?: boolean }
  status: Status
}

/** 轮询间隔。日志不是秒级敏感的，1 秒够用且不吵。 */
const POLL_MS = 1000

/** 屏幕上最多留多少行（再多就用 CSS 滚动，不删 DOM 会更卡）。 */
const MAX_RENDER = 2000

export interface TerminalProps {
  t: Translate
  visible: boolean
  onOpenCloud?: () => void
}

/**
 * ComfyUI 终端面板。
 *
 * 只读地跟着进程输出走。三件必须做对的事：
 * 一是**自动滚底**，但用户往上翻时不能把他拽回来；二是**增量拉取**（带 cursor），
 * 不重复下载整屏；三是**说清为什么没输出** —— 外部启动的实例，stdout 在别人的终端里。
 */
export function Terminal({ t, visible, onOpenCloud }: TerminalProps): React.ReactElement {
  const [lines, setLines] = useState<Line[]>([])
  const [status, setStatus] = useState<Status | undefined>(undefined)
  const [localService, setLocalService] = useState(true)
  const [dropped, setDropped] = useState(0)
  const [following, setFollowing] = useState(true)
  const [filter, setFilter] = useState('')
  const [paused, setPaused] = useState(false)
  /** 受管实例是否正在出图（决定关机要不要二次确认）。 */
  const [busy, setBusy] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  const [actionBusy, setActionBusy] = useState<'' | 'start' | 'stop' | 'clear'>('')
  const [actionNote, setActionNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const cursor = useRef(0)
  /** 记住当前缓冲的代号；变了说明插件热重载过。 */
  const epochRef = useRef('')
  /** 有没有请求还在路上。 */
  const inflight = useRef(false)
  const mountedRef = useRef(true)
  const boxRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (actionNote === null) return undefined
    const timer = setTimeout(() => setActionNote(null), 2500)
    return () => clearTimeout(timer)
  }, [actionNote])

  const pull = useCallback(async (): Promise<void> => {
    // 上一轮还没回来就再发一次，会拿到同一段增量并重复 append（React key 也会重复）。
    if (inflight.current) return
    inflight.current = true
    let repull = false
    try {
      const res = await fetch(`${API}/terminal?since=${cursor.current}`, {
        headers: { Accept: 'application/json' },
      })
      if (!res.ok) return
      const data = (await res.json()) as Payload
      if (!data.ok) return
      setStatus(prev => (prev !== undefined && prev.state === data.status.state
        && prev.managed === data.status.managed
        && prev.pid === data.status.pid
        && prev.detail === data.status.detail
        ? prev
        : data.status))
      setBusy(data.busy === true)
      if (data.capabilities?.localService !== undefined) {
        setLocalService(data.capabilities.localService !== false)
      } else if (data.status.detail?.startsWith('cloud:') === true) {
        setLocalService(false)
      } else {
        setLocalService(true)
      }
      setDropped(data.dropped)
      if (epochRef.current === '') {
        // 首次挂载直接认领当前 epoch，正常消费本次返回的 lines 与 cursor，不再丢弃重拉。
        epochRef.current = data.epoch
      } else if (data.epoch !== epochRef.current) {
        // 运行中缓冲被重建（插件热重载）：丢掉旧屏、重置游标，等 finally 解锁后再重拉。
        epochRef.current = data.epoch
        cursor.current = 0
        setLines([])
        repull = true
        return
      }
      if (data.lines.length > 0) {
        cursor.current = data.cursor
        setLines(prev => {
          const merged = [...prev, ...data.lines]
          return merged.length > MAX_RENDER ? merged.slice(-MAX_RENDER) : merged
        })
      } else {
        cursor.current = data.cursor
      }
    } catch {
      // 拉取失败不打断界面：下一轮继续试
    } finally {
      inflight.current = false
      if (repull && mountedRef.current) void pull()
    }
  }, [])

  useEffect(() => {
    if (!visible || paused) return undefined
    const tick = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void pull()
    }
    tick()
    const timer = setInterval(tick, POLL_MS)
    const onVisibility = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') tick()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [visible, paused, pull])

  // 跟着底部走：只在用户没有往上翻时才自动滚
  useEffect(() => {
    if (!following) return
    const box = boxRef.current
    if (box !== null) box.scrollTop = box.scrollHeight
  }, [lines, following])

  const onScroll = (): void => {
    const box = boxRef.current
    if (box === null) return
    // 距底部 24px 内算"在看最新"
    setFollowing(box.scrollHeight - box.scrollTop - box.clientHeight < 24)
  }

  const clear = async (): Promise<void> => {
    if (actionBusy !== '') return
    setActionBusy('clear')
    try {
      const res = await fetch(`${API}/terminal`, { method: 'POST' })
      // 必须看状态码：接口被拦（405/404）时不改本地状态，否则界面清空了、
      // 下一轮 since=0 又把整屏拉回来，看起来像灵异现象。
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: unknown } | null
        setActionNote({ kind: 'err', text: typeof body?.message === 'string' ? body.message : `HTTP ${res.status}` })
        return
      }
      setLines([])
      cursor.current = 0
      setDropped(0)
    } catch (error) {
      setActionNote({ kind: 'err', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setActionBusy('')
    }
  }

  const start = async (): Promise<void> => {
    if (actionBusy !== '') return
    setActionBusy('start')
    setConfirmStop(false)
    try {
      const res = await fetch(`${API}/terminal?action=start`, { method: 'POST' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: unknown } | null
        setActionNote({ kind: 'err', text: typeof body?.message === 'string' ? body.message : `HTTP ${res.status}` })
      }
    } catch (error) {
      setActionNote({ kind: 'err', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setActionBusy('')
      void pull()
    }
  }

  const execStop = async (): Promise<void> => {
    if (actionBusy !== '') return
    setConfirmStop(false)
    setActionBusy('stop')
    try {
      const res = await fetch(`${API}/terminal?action=stop`, { method: 'POST' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: unknown } | null
        setActionNote({ kind: 'err', text: typeof body?.message === 'string' ? body.message : `HTTP ${res.status}` })
      }
    } catch (error) {
      setActionNote({ kind: 'err', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setActionBusy('')
      void pull()
    }
  }

  const stop = (): void => {
    const actions = terminalActions({ hasStatus: status !== undefined, state, managed, busy })
    // 正在出图时先用内联确认条说清楚会丢什么，避免阻断浏览器的原生弹窗。
    if (actions.confirmBeforeStop && !confirmStop) {
      setConfirmStop(true)
      return
    }
    void execStop()
  }

  const shown = filter.trim() === ''
    ? lines
    : lines.filter(line => line.text.toLowerCase().includes(filter.trim().toLowerCase()))

  const copyLogs = async (): Promise<void> => {
    if (shown.length === 0) return
    try {
      await copyTextToClipboard(shown.map(line => line.text).join('\n'))
      setActionNote({ kind: 'ok', text: t('termCopied') })
    } catch (error) {
      setActionNote({ kind: 'err', text: error instanceof Error ? error.message : String(error) })
    }
  }

  const managed = status?.managed === true
  const state = status?.state ?? 'unknown'
  const cloudName = status?.detail?.startsWith('cloud:') === true ? status.detail.slice('cloud:'.length) : 'Cloud'
  const isCloud = !localService
  // 不能只按 managed 二分：未启动时 managed 也是 false，会被说成「外部实例」——
  // 而根本没人在跑，用户会去找一个不存在的实例。
  const hint = isCloud
    ? ''
    : status === undefined
    ? t('termConnecting')
    : state === 'external'
      // 有内容才说"这里显示的是日志文件"；空面板还这么说就是在空口承诺。
      ? (lines.length > 0 ? t('termNotManaged') : t('termNoLog'))
      : state === 'failed'
        ? (status.detail ?? t('termFailed'))
        : state === 'starting'
          ? t('termStarting')
          : state === 'unknown'
            ? (lines.length > 0 ? t('termLogOnly') : t('termNotStarted'))
          : lines.length === 0
            ? t('termEmpty')
            : ''
  // 按钮组合交给纯函数：外部实例不能出现可点的关机，未启动时 managed 也是 false。
  const actions = isCloud
    ? { canStart: false, canStop: false, canceling: false, stopDisabled: false, confirmBeforeStop: false }
    : terminalActions({ hasStatus: status !== undefined, state, managed, busy })

  return (
    <div className="cwt-root">
      <style>{TERMINAL_CSS}</style>
      <div className="cwt-bar">
        <span className={`cwt-state cwt-state-${state === 'external' ? 'external' : state}`}>
          {state === 'external' ? t('termExternal') : state}
        </span>
        {status?.pid !== undefined ? <span className="cwt-meta">pid {status.pid}</span> : null}
        <input
          className="cwt-filter"
          value={filter}
          placeholder={t('termFilter')}
          onChange={event => setFilter(event.target.value)}
        />
        <button type="button" className={`cwt-btn${paused ? ' on' : ''}`} onClick={() => setPaused(value => !value)}>
          {paused ? t('termResume') : t('termPause')}
        </button>
        <button type="button" className={`cwt-btn${following ? ' on' : ''}`} onClick={() => setFollowing(true)}>
          {t('termFollow')}
        </button>
        {actions.canStart ? (
          <button
            type="button"
            className="cwt-btn cwt-btn-primary"
            disabled={actionBusy !== ''}
            onClick={() => { void start() }}
          >{t('termStart')}</button>
        ) : null}
        {actions.canStop ? (
          <button
            type="button"
            className="cwt-btn cwt-btn-warn"
            disabled={actionBusy !== ''}
            onClick={stop}
          >{actions.canceling ? t('termCancelStart') : t('termStop')}</button>
        ) : null}
        {actions.stopDisabled ? (
          // 外面包一层 span：disabled 按钮在 Chrome 上不触发 hover，title 写了也看不到。
          <span className="cwt-tip" title={t('termStopExternal')}>
            <button type="button" className="cwt-btn" disabled>{t('termStop')}</button>
          </span>
        ) : null}
        <button type="button" className="cwt-btn" disabled={shown.length === 0} onClick={() => { void copyLogs() }}>
          {t('termCopy')}
        </button>
        <button type="button" className="cwt-btn" disabled={actionBusy !== ''} onClick={() => { void clear() }}>
          {t('termClear')}
        </button>
      </div>

      {confirmStop && actions.canStop ? (
        <div className="cwt-confirm">
          <span className="cwt-confirm-text">{t('termStopBusy')}</span>
          <button type="button" className="cwt-btn" disabled={actionBusy !== ''} onClick={() => setConfirmStop(false)}>
            {t('cancel')}
          </button>
          <button type="button" className="cwt-btn cwt-btn-warn" disabled={actionBusy !== ''} onClick={() => { void execStop() }}>
            {t('termStopConfirm')}
          </button>
        </div>
      ) : null}
      {actionNote !== null ? (
        <div className={`cwt-action-note${actionNote.kind === 'err' ? ' err' : ''}`}>{actionNote.text}</div>
      ) : null}
      {dropped > 0 ? <div className="cwt-note">{t('termDropped').replace('{n}', String(dropped))}</div> : null}
      {isCloud ? (
        <div className="cwt-hint">
          <span>{t('cloudTerminalNotice').replace('{name}', cloudName)}</span>
          {onOpenCloud !== undefined ? (
            <>
              {' '}
              <button type="button" className="cwt-btn" onClick={onOpenCloud}>{t('cloudManageBtn')}</button>
            </>
          ) : null}
        </div>
      ) : null}
      {hint !== '' ? <div className="cwt-hint">{hint}</div> : null}

      <div className="cwt-box" ref={boxRef} onScroll={onScroll}>
        {shown.map(line => (
          <div key={line.seq} className={`cwt-line${line.stream === 'err' ? ' err' : ''}`}>
            <span className="cwt-text">{line.text}</span>
          </div>
        ))}
        {shown.length === 0 && lines.length > 0 ? <div className="cwt-hint">{t('termNoMatch')}</div> : null}
      </div>
    </div>
  )
}
