import { useEffect, useRef, useState } from 'react'

import { fetchMeta, fileUrl } from '../../../client/api.js'
import { Icon } from '../../../client/icons.js'
import { isImeComposing } from '../../../client/ime.js'
import type { Translate } from '../../../client/i18n.js'
import type { ActionKind, GalleryItem } from '../../../client/types.js'

/** 缩放范围：0.2×–8×，避免缩到看不见或放大到丢失精度。 */
function clampZoom(value: number): number {
  return Math.min(8, Math.max(0.2, value))
}

/** 键盘焦点正在可编辑元素内时，不拦截全局快捷键以免吃掉用户输入。 */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') return false
  const el = target as { tagName?: unknown; isContentEditable?: unknown; getAttribute?: unknown }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : ''
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (el.isContentEditable === true) return true
  if (typeof el.getAttribute === 'function') {
    const ce = (el as { getAttribute: (name: string) => string | null }).getAttribute('contenteditable')
    if (ce !== null && ce !== 'false') return true
  }
  return false
}

function Kv({ k, v }: { k: string; v: string | number }): React.ReactElement {
  return (
    <>
      <dt>{k}</dt>
      <dd title={String(v)}>{String(v)}</dd>
    </>
  )
}

export interface LightboxProps {
  item: GalleryItem
  index: number
  count: number
  t: Translate
  /** 上层有弹层（如存为素材/删除确认）时禁用灯箱全局缩放快捷键。 */
  shortcutsDisabled?: boolean
  onClose: () => void
  onAction: (kind: ActionKind, item: GalleryItem) => void
  onPrev: () => void
  onNext: () => void
}

/** 图片详情：缩放、拖拽、左右翻页、元数据与动作。 */
export function Lightbox(props: LightboxProps): React.ReactElement {
  const { item, index, count, t, onClose, onAction, onPrev, onNext } = props
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  // 与卡片同一套降级：解不了的容器给一句人话 + 路径，而不是一个永远不播的控件条
  const [mediaBroken, setMediaBroken] = useState(false)
  /** 列表项提示词被截断时补拉 `/meta` 拿到的完整文本（按 path 对齐，防翻页竞态）。 */
  const [fullMeta, setFullMeta] = useState<{ path: string; prompt?: string; negativePrompt?: string } | null>(null)
  /** 老列表项没有 `kind`，按图片处理。 */
  const isImage = (item.kind ?? 'image') === 'image'
  const isAudio = item.kind === 'audio'
  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)

  // 换图即复位：否则上一张的缩放和位移会带到下一张。
  useEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    dragRef.current = null
    setDragging(false)
    setMediaBroken(false)
  }, [item.path])

  // 仅当列表摘要被截断时才补拉完整 /meta，常规未截断条目零额外请求。
  useEffect(() => {
    if (item.promptClipped !== true && item.negativePromptClipped !== true) {
      setFullMeta(null)
      return undefined
    }
    let alive = true
    setFullMeta(null)
    void fetchMeta(item.path)
      .then(meta => {
        if (!alive || meta === undefined) return
        const fullPrompt = typeof meta.prompt === 'string' && meta.prompt !== '' ? meta.prompt : undefined
        const fullNegative = typeof meta.negativePrompt === 'string' && meta.negativePrompt !== '' ? meta.negativePrompt : undefined
        if (fullPrompt === undefined && fullNegative === undefined) return
        setFullMeta({
          path: item.path,
          ...(fullPrompt === undefined ? {} : { prompt: fullPrompt }),
          ...(fullNegative === undefined ? {} : { negativePrompt: fullNegative }),
        })
      })
      .catch(() => { /* 回读失败时保留列表摘要 */ })
    return () => { alive = false }
  }, [item.path, item.promptClipped, item.negativePromptClipped])

  // React 的 onWheel 是 passive 的，preventDefault 无效，这里直接挂原生监听。
  useEffect(() => {
    const node = stageRef.current
    if (node === null) return undefined
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      setZoom(previous => clampZoom(previous * (event.deltaY < 0 ? 1.12 : 1 / 1.12)))
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [item.path])

  // 缩放快捷键只在灯箱打开且未被上层弹层/输入框抢占时生效。
  useEffect(() => {
    if (props.shortcutsDisabled === true) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (isImeComposing(event)) return
      if (isEditableEventTarget(event.target)) return
      if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        setZoom(previous => clampZoom(previous * 1.2))
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault()
        setZoom(previous => clampZoom(previous / 1.2))
      } else if (event.key === '0') {
        event.preventDefault()
        setZoom(1)
        setPan({ x: 0, y: 0 })
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [props.shortcutsDisabled])

  const resetZoom = (): void => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (zoom <= 1) return
    dragRef.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y }
    setDragging(true)
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      event.currentTarget.setPointerCapture(event.pointerId)
    }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (drag === null) return
    setPan({ x: drag.panX + (event.clientX - drag.x), y: drag.panY + (event.clientY - drag.y) })
  }

  const endDrag = (): void => {
    dragRef.current = null
    setDragging(false)
  }

  const matchedMeta = fullMeta !== null && fullMeta.path === item.path ? fullMeta : null
  const displayPrompt = matchedMeta?.prompt ?? item.prompt
  const displayNegative = matchedMeta?.negativePrompt ?? item.negativePrompt

  const act = (kind: ActionKind) => (event: React.MouseEvent): void => {
    event.stopPropagation()
    // 灯箱已经拉到全文时直接复用，避免点击「复制提示词」或「存为素材」再发一次 /meta
    if ((kind === 'copyPrompt' || kind === 'saveAsMaterial') && matchedMeta !== null) {
      onAction(kind, {
        ...item,
        ...(matchedMeta.prompt === undefined ? {} : { prompt: matchedMeta.prompt, promptClipped: false }),
        ...(matchedMeta.negativePrompt === undefined ? {} : { negativePrompt: matchedMeta.negativePrompt, negativePromptClipped: false }),
      })
      return
    }
    onAction(kind, item)
  }

  const rows: React.ReactNode[] = []
  if (item.width !== undefined && item.height !== undefined && item.width > 0 && item.height > 0) {
    rows.push(<Kv key="size" k={t('size')} v={`${item.width}×${item.height}`} />)
  }
  if (typeof item.seed === 'number') rows.push(<Kv key="seed" k={t('seed')} v={item.seed} />)
  if (typeof item.checkpoint === 'string' && item.checkpoint !== '') rows.push(<Kv key="model" k={t('model')} v={item.checkpoint} />)
  if (typeof item.samplerName === 'string' && item.samplerName !== '') {
    rows.push(<Kv key="sampler" k={t('sampler')} v={item.samplerName + (item.scheduler !== undefined && item.scheduler !== '' ? ` / ${item.scheduler}` : '')} />)
  }
  if (typeof item.steps === 'number' && item.steps > 0) rows.push(<Kv key="steps" k={t('steps')} v={item.steps} />)
  if (typeof item.cfgScale === 'number' && item.cfgScale > 0) rows.push(<Kv key="cfg" k={t('cfg')} v={item.cfgScale} />)
  if (typeof item.mode === 'string' && item.mode !== '') rows.push(<Kv key="mode" k={t('mode')} v={item.mode} />)
  if (typeof item.createdAt === 'string' && item.createdAt !== '') {
    rows.push(<Kv key="created" k={t('createdAt')} v={String(item.createdAt).replace('T', ' ').slice(0, 19)} />)
  }
  rows.push(<Kv key="path" k={t('filePath')} v={item.path} />)

  const dupCount = typeof item.duplicateCount === 'number' ? item.duplicateCount : 0

  return (
    <div className="cfa-lb" onClick={onClose}>
      <div
        className="cfa-lb-stage"
        ref={stageRef}
        onClick={event => event.stopPropagation()}
        onDoubleClick={() => (zoom > 1 ? resetZoom() : setZoom(2))}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={endDrag}
      >
        {item.kind === 'video' && mediaBroken === false ? (
          // 视频不做缩放/平移：自带的控件和捏合手势会打架。muted 必须有：
          // 相册是浏览场景，自动出声比"不上自动播放"更打扰。
          <video
            key={item.path}
            className="cfa-lb-img"
            src={fileUrl(item.path)}
            controls
            muted
            autoPlay
            loop
            playsInline
            onError={() => setMediaBroken(true)}
          />
        ) : item.kind === 'video' ? (
          <div className="cfa-lb-audio">
            <div className="cfa-lb-audio-name">{t('mediaUnsupported')}</div>
            <div className="cfa-lb-audio-path" title={item.path}>{item.path}</div>
          </div>
        ) : item.kind === 'audio' ? (
          <div className="cfa-lb-audio">
            <div className="cfa-lb-audio-name">{item.name}</div>
            <audio src={fileUrl(item.path)} controls autoPlay />
          </div>
        ) : (
          <img
            key={item.path}
            className={`cfa-lb-img${dragging ? ' dragging' : ''}`}
            src={fileUrl(item.path)}
            alt={item.name}
            draggable={false}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in',
              transition: dragging ? 'none' : 'transform .1s ease',
            }}
          />
        )}
        {count > 1 ? (
          <button type="button" className="cfa-lb-nav prev" title={t('prevImage')} aria-label={t('prevImage')} onClick={event => { event.stopPropagation(); onPrev() }}>
            <Icon name="chevronLeft" size={18} />
          </button>
        ) : null}
        {count > 1 ? (
          <button type="button" className="cfa-lb-nav next" title={t('nextImage')} aria-label={t('nextImage')} onClick={event => { event.stopPropagation(); onNext() }}>
            <Icon name="chevronRight" size={18} />
          </button>
        ) : null}
        {typeof index === 'number' && count > 0 ? <span className="cfa-lb-count">{`${index + 1} / ${count}`}</span> : null}
        {/* 缩放只对图片有意义：视频/音频不套 transform，控件留着只会让百分比空转 */}
        {isImage ? (
          <div className="cfa-lb-zoom" onClick={event => event.stopPropagation()}>
            <button type="button" className="cfa-lb-zbtn" title={t('zoomOut')} aria-label={t('zoomOut')} onClick={() => setZoom(previous => clampZoom(previous / 1.2))}>
              <Icon name="minus" size={14} />
            </button>
            <button type="button" className="cfa-lb-zvalue" title={t('zoomReset')} onClick={resetZoom}>{`${Math.round(zoom * 100)}%`}</button>
            <button type="button" className="cfa-lb-zbtn" title={t('zoomIn')} aria-label={t('zoomIn')} onClick={() => setZoom(previous => clampZoom(previous * 1.2))}>
              <Icon name="plus" size={14} />
            </button>
          </div>
        ) : null}
      </div>
      <aside className="cfa-lb-side" onClick={event => event.stopPropagation()}>
        <div className="cfa-lb-head">
          <strong title={item.name}>{item.name}</strong>
          <button type="button" className="cfa-btn" title={t('close')} aria-label={t('close')} onClick={onClose}><Icon name="close" size={15} /></button>
        </div>
        <div className="cfa-lb-actions">
          {/* 图片语义的动作按 kind 收掉：复制图片走 `createImageBitmap`、涂蒙版要像素、
              反推提示词要有画面、吃图工作流的槽位只收图片 —— 对 mp4 点了只会报错。 */}
          {isImage ? <button type="button" className="cfa-btn" onClick={act('copyImage')}><Icon name="copy" size={14} />{t('copyImage')}</button> : null}
          <button type="button" className="cfa-btn" onClick={act('copyPrompt')}><Icon name="text" size={14} />{t('copyPrompt')}</button>
          {isImage ? <button type="button" className="cfa-btn" onClick={act('annotate')} title={t('annotateHint')}><Icon name="chat" size={14} />{t('annotateBtn')}</button> : null}
          {isImage ? <button type="button" className="cfa-btn" onClick={act('mask')} title={t('maskHint')}><Icon name="image" size={14} />{t('maskEditor')}</button> : null}
          {(isImage || isAudio) ? <button type="button" className="cfa-btn" onClick={act('sendToWorkflow')} title={t('sendHint')}><Icon name="workflow" size={14} />{t('sendToWorkflow')}</button> : null}
          {isImage ? <button type="button" className="cfa-btn" onClick={act('saveAsMaterial')}><Icon name="album" size={14} />{t('saveAsMaterial')}</button> : null}
          <button type="button" className="cfa-btn" onClick={act('exportWorkflow')}><Icon name="download" size={14} />{t('exportWorkflow')}</button>
          {/* 只有 PNG 里才可能有工作流文本块：jpg/webp 上点一下会白下载整张再吃 400 */}
          {/\.png$/i.test(item.name)
            ? <button type="button" className="cfa-btn" onClick={act('saveAsWorkflow')} title={t('saveAsWorkflowHint')}><Icon name="workflow" size={14} />{t('saveAsWorkflow')}</button>
            : null}
          {isImage ? <button type="button" className="cfa-btn" onClick={act('addToChat')}><Icon name="chat" size={14} />{t('addToChat')}</button> : null}
          {isImage ? <button type="button" className="cfa-btn" onClick={act('describe')}><Icon name="text" size={14} />{t('describe')}</button> : null}
          <button type="button" className="cfa-btn cfa-danger" onClick={act('remove')}><Icon name="trash" size={14} />{t('remove')}</button>
        </div>
        <dl className="cfa-kv">{rows}</dl>
        {dupCount > 1 ? (
          <div>
            <div className="cfa-kv-k">{`${t('duplicates')} · ${dupCount}`}</div>
            <div className="cfa-prompt-box cfa-dup-list">
              {(item.duplicates ?? []).map(other => <div key={other}>{other}</div>)}
            </div>
          </div>
        ) : null}
        <div className="cfa-kv-k">{t('prompt')}</div>
        <p className="cfa-prompt-box">{displayPrompt !== undefined && displayPrompt !== '' ? displayPrompt : t('noPrompt')}</p>
        {displayNegative !== undefined && displayNegative !== '' ? <div className="cfa-kv-k">{t('negativePrompt')}</div> : null}
        {displayNegative !== undefined && displayNegative !== '' ? <p className="cfa-prompt-box">{displayNegative}</p> : null}
      </aside>
    </div>
  )
}
