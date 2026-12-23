/**
 * 三模式画布编辑器：
 * - `annotate`：灯箱「圈选改图」（矢量圈选/方框/箭头 + 自动编号 + 双产物：原图标注预览 WebP + 二值蒙版 PNG）
 * - `mask`：传统涂蒙版模式（红笔涂抹 + 橡皮擦 + 导黑白 PNG）
 * - `sketch`：空白草图板（1:1 / 3:4 / 4:3 / 16:9 比例切换 + 四色画笔，导出白底草图进对话）
 */
import { useEffect, useRef, useState } from 'react'

import { Icon } from '../../../client/icons.js'
import { isImeComposing } from '../../../client/ime.js'
import type { Translate } from '../../../client/i18n.js'
import { isEditableEventTarget } from './Lightbox.js'
import {
  exportDualAnnotateArtifacts,
  exportSketchPng,
  hasCanvasContent,
  nextAnnotationIndex,
  normalizeBBox,
  renderAnnotationOverlay,
  SKETCH_COLORS,
  SKETCH_DIMENSIONS,
} from './mask-canvas.js'
import type {
  AnnotationPoint,
  AnnotationRegion,
  AnnotationTool,
  DraftShape,
  EditorMode,
  SketchAspect,
} from './mask-canvas.js'

export type { AnnotationRegion, EditorMode, SketchAspect } from './mask-canvas.js'

export interface MaskEditorProps {
  src?: string
  initialMode?: EditorMode
  t: Translate
  onCancel: () => void
  onDone?: (mask: Blob, width: number, height: number) => Promise<void>
  onAnnotateDone?: (result: {
    previewBlob: Blob
    maskBlob?: Blob
    width: number
    height: number
    regions: AnnotationRegion[]
    note: string
  }) => Promise<void>
  onSketchDone?: (result: {
    sketchBlob: Blob
    width: number
    height: number
    aspect: SketchAspect
    note: string
  }) => Promise<void>
}

const UNDO_BUDGET_BYTES = 96 * 1024 * 1024

export function MaskEditor({
  src,
  initialMode,
  t,
  onCancel,
  onDone,
  onAnnotateDone,
  onSketchDone,
}: MaskEditorProps): React.ReactElement {
  const startMode: EditorMode = initialMode ?? (src !== undefined && src !== '' ? 'mask' : 'sketch')
  const viewRef = useRef<HTMLCanvasElement | null>(null)
  const maskRef = useRef<HTMLCanvasElement | null>(null)
  const overlayRef = useRef<HTMLCanvasElement | null>(null)
  const baseImgRef = useRef<HTMLImageElement | null>(null)
  const undoRef = useRef<Array<{ kind: 'bitmap'; data: ImageData } | { kind: 'region'; id: number }>>([])
  const dragRef = useRef<{ start: AnnotationPoint; last: AnnotationPoint; draft: DraftShape | null } | null>(null)

  const [mode, setMode] = useState<EditorMode>(startMode)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [toolState, setToolState] = useState<{
    tool: AnnotationTool
    brush: number
    color: string
    aspect: SketchAspect
    drawing: boolean
    saving: boolean
    error: string
  }>({
    tool: startMode === 'annotate' ? 'circle' : 'brush',
    brush: startMode === 'sketch' ? 8 : startMode === 'annotate' ? 6 : 48,
    color: '#ef4444',
    aspect: '3:4',
    drawing: false,
    saving: false,
    error: '',
  })
  const [paintState, setPaintState] = useState<{
    undoDepth: number
    painted: boolean
    note: string
    regions: AnnotationRegion[]
  }>({
    undoDepth: 0,
    painted: false,
    note: '',
    regions: [],
  })

  const activeBrushSize = mode === 'annotate' && (toolState.tool === 'brush' || toolState.tool === 'eraser')
    ? Math.max(12, toolState.brush * 4)
    : toolState.brush

  // 底图加载（annotate / mask 模式）或空白比例画布初始化（sketch 模式）
  useEffect(() => {
    if (mode === 'sketch') {
      const dims = SKETCH_DIMENSIONS[toolState.aspect]
      const view = viewRef.current
      const mask = maskRef.current
      const overlay = overlayRef.current
      if (view !== null && mask !== null && overlay !== null) {
        for (const c of [view, mask, overlay]) {
          c.width = dims.width
          c.height = dims.height
          c.getContext('2d')?.clearRect(0, 0, dims.width, dims.height)
        }
      }
      baseImgRef.current = null
      undoRef.current = []
      setPaintState({ undoDepth: 0, painted: false, note: '', regions: [] })
      setSize({ w: dims.width, h: dims.height })
      return undefined
    }

    if (src === undefined || src === '') {
      setToolState(prev => ({ ...prev, error: t('maskLoadFailed') }))
      return undefined
    }
    let alive = true
    const image = new Image()
    image.onload = () => {
      if (!alive) return
      const w = image.naturalWidth
      const h = image.naturalHeight
      if (w === 0 || h === 0) {
        setToolState(prev => ({ ...prev, error: t('maskLoadFailed') }))
        return
      }
      baseImgRef.current = image
      const view = viewRef.current
      const mask = maskRef.current
      const overlay = overlayRef.current
      if (view === null || mask === null || overlay === null) return
      for (const c of [view, mask, overlay]) {
        c.width = w
        c.height = h
        c.getContext('2d')?.clearRect(0, 0, w, h)
      }
      undoRef.current = []
      setPaintState({ undoDepth: 0, painted: false, note: '', regions: [] })
      setToolState(prev => ({ ...prev, error: '' }))
      setSize({ w, h })
    }
    image.onerror = () => { if (alive) setToolState(prev => ({ ...prev, error: t('maskLoadFailed') })) }
    image.src = src
    return () => { alive = false }
    // 仅在 src / mode / aspect 切换时初始化，避免语言引用抖动清空画布
  }, [src, mode, toolState.aspect])

  // 重绘矢量标注叠层
  useEffect(() => {
    const overlay = overlayRef.current
    if (overlay === null || size === null) return
    const ctx = overlay.getContext('2d')
    if (ctx === null) return
    renderAnnotationOverlay(ctx, paintState.regions, dragRef.current?.draft ?? null)
  }, [paintState.regions, size])

  const pointOf = (event: React.PointerEvent<HTMLCanvasElement>): AnnotationPoint => {
    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()
    const scaleX = rect.width === 0 ? 1 : canvas.width / rect.width
    const scaleY = rect.height === 0 ? 1 : canvas.height / rect.height
    return { x: (event.clientX - rect.left) * scaleX, y: (event.clientY - rect.top) * scaleY }
  }

  const paintBrush = (from: AnnotationPoint, to: AnnotationPoint): void => {
    const view = viewRef.current
    const mask = maskRef.current
    if (view === null || mask === null) return
    const vctx = view.getContext('2d')
    const mctx = mask.getContext('2d')
    if (vctx === null || mctx === null) return
    const isErasing = toolState.tool === 'eraser'
    const layers: Array<[CanvasRenderingContext2D, string]> = mode === 'sketch'
      ? [[vctx, toolState.color]]
      : [[mctx, '#ffffff'], [vctx, 'rgba(255,69,69,0.55)']]
    for (const [ctx, color] of layers) {
      ctx.save()
      ctx.globalCompositeOperation = isErasing ? 'destination-out' : 'source-over'
      ctx.lineWidth = activeBrushSize
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.moveTo(from.x, from.y)
      ctx.lineTo(to.x, to.y)
      ctx.stroke()
      ctx.restore()
    }
    if (!isErasing) setPaintState(prev => (prev.painted ? prev : { ...prev, painted: true }))
  }

  const pushBitmapUndo = (): void => {
    const target = mode === 'sketch' ? viewRef.current : maskRef.current
    const ctx = target?.getContext('2d') ?? null
    if (target === null || ctx === null) return
    const snapshot = ctx.getImageData(0, 0, target.width, target.height)
    if (snapshot.data.byteLength === 0) return
    const limit = Math.max(1, Math.min(8, Math.floor(UNDO_BUDGET_BYTES / snapshot.data.byteLength)))
    undoRef.current.push({ kind: 'bitmap', data: snapshot })
    const bitmapCount = undoRef.current.filter(entry => entry.kind === 'bitmap').length
    if (bitmapCount > limit) {
      const idx = undoRef.current.findIndex(entry => entry.kind === 'bitmap')
      if (idx >= 0) undoRef.current.splice(idx, 1)
    }
    setPaintState(prev => ({ ...prev, undoDepth: undoRef.current.length }))
  }

  const repaintMaskView = (): void => {
    const view = viewRef.current
    const mask = maskRef.current
    const vctx = view?.getContext('2d') ?? null
    if (view === null || mask === null || vctx === null) return
    vctx.clearRect(0, 0, view.width, view.height)
    vctx.drawImage(mask, 0, 0)
    vctx.save()
    vctx.globalCompositeOperation = 'source-in'
    vctx.fillStyle = 'rgba(255,69,69,0.55)'
    vctx.fillRect(0, 0, view.width, view.height)
    vctx.restore()
  }

  const undo = (): void => {
    const step = undoRef.current.pop()
    if (step === undefined) return
    if (step.kind === 'region') {
      setPaintState(prev => ({
        ...prev,
        undoDepth: undoRef.current.length,
        regions: prev.regions.filter(item => item.id !== step.id),
      }))
      return
    }
    const target = mode === 'sketch' ? viewRef.current : maskRef.current
    const ctx = target?.getContext('2d') ?? null
    if (target === null || ctx === null) return
    ctx.putImageData(step.data, 0, 0)
    if (mode !== 'sketch') repaintMaskView()
    setPaintState(prev => ({ ...prev, undoDepth: undoRef.current.length }))
  }

  const strokeStart = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (size === null) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const pt = pointOf(event)
    const isShape = mode === 'annotate' && (toolState.tool === 'circle' || toolState.tool === 'rect' || toolState.tool === 'arrow')
    if (isShape) {
      const draft: DraftShape = {
        kind: toolState.tool as 'circle' | 'rect' | 'arrow',
        points: [pt, pt],
        color: toolState.color,
        lineWidth: Math.max(3, toolState.brush),
      }
      dragRef.current = { start: pt, last: pt, draft }
      setToolState(prev => ({ ...prev, drawing: true }))
      return
    }
    pushBitmapUndo()
    dragRef.current = { start: pt, last: pt, draft: null }
    setToolState(prev => ({ ...prev, drawing: true }))
    paintBrush(pt, pt)
  }

  const strokeMove = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!toolState.drawing || dragRef.current === null) return
    if (event.buttons === 0) {
      strokeEnd()
      return
    }
    const pt = pointOf(event)
    if (dragRef.current.draft !== null) {
      dragRef.current.draft = { ...dragRef.current.draft, points: [dragRef.current.start, pt] }
      const octx = overlayRef.current?.getContext('2d')
      if (octx !== undefined && octx !== null) renderAnnotationOverlay(octx, paintState.regions, dragRef.current.draft)
      return
    }
    paintBrush(dragRef.current.last, pt)
    dragRef.current.last = pt
  }

  const strokeEnd = (): void => {
    const drag = dragRef.current
    dragRef.current = null
    setToolState(prev => ({ ...prev, drawing: false }))
    if (drag?.draft != null && size !== null) {
      const [p1, p2] = drag.draft.points
      if (p1 !== undefined && p2 !== undefined && Math.hypot(p2.x - p1.x, p2.y - p1.y) >= 8) {
        const id = Date.now() + Math.floor(Math.random() * 1000)
        setPaintState(prev => {
          const index = nextAnnotationIndex(prev.regions)
          const region: AnnotationRegion = {
            id,
            index,
            kind: drag.draft!.kind,
            points: [p1, p2],
            color: drag.draft!.color,
            lineWidth: drag.draft!.lineWidth,
            bbox: normalizeBBox([p1, p2], size.w, size.h),
            note: '',
          }
          undoRef.current.push({ kind: 'region', id })
          return { ...prev, undoDepth: undoRef.current.length, regions: [...prev.regions, region] }
        })
      } else {
        const octx = overlayRef.current?.getContext('2d')
        if (octx !== undefined && octx !== null) renderAnnotationOverlay(octx, paintState.regions, null)
      }
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (isImeComposing(event)) return
      if (isEditableEventTarget(event.target)) return
      if (event.key === 'Escape' && !toolState.saving) {
        event.preventDefault()
        onCancel()
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        undo()
        return
      }
      if (event.key === '[') {
        event.preventDefault()
        setToolState(prev => ({ ...prev, brush: Math.max(2, prev.brush - 4) }))
      } else if (event.key === ']') {
        event.preventDefault()
        setToolState(prev => ({ ...prev, brush: Math.min(200, prev.brush + 4) }))
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [toolState.saving, onCancel])

  const clearCanvas = (): void => {
    if (size === null) return
    pushBitmapUndo()
    for (const c of [viewRef.current, maskRef.current, overlayRef.current]) {
      c?.getContext('2d')?.clearRect(0, 0, size.w, size.h)
    }
    setPaintState(prev => ({ ...prev, painted: false, regions: [] }))
  }

  const apply = async (): Promise<void> => {
    if (size === null) return
    setToolState(prev => ({ ...prev, saving: true, error: '' }))
    try {
      if (mode === 'sketch') {
        const view = viewRef.current
        if (view === null || onSketchDone === undefined) return
        const sketchBlob = await exportSketchPng(view, size.w, size.h)
        await onSketchDone({ sketchBlob, width: size.w, height: size.h, aspect: toolState.aspect, note: paintState.note })
        return
      }
      if (mode === 'annotate' && onAnnotateDone !== undefined) {
        const baseImage = baseImgRef.current
        const view = viewRef.current
        const mask = maskRef.current
        if (baseImage === null || view === null || mask === null) return
        const { previewBlob, maskBlob } = await exportDualAnnotateArtifacts({
          baseImage,
          brushViewCanvas: view,
          binaryMaskCanvas: mask,
          regions: paintState.regions,
          width: size.w,
          height: size.h,
        })
        await onAnnotateDone({
          previewBlob,
          ...(maskBlob === undefined ? {} : { maskBlob }),
          width: size.w,
          height: size.h,
          regions: paintState.regions,
          note: paintState.note,
        })
        return
      }
      const mask = maskRef.current
      if (mask === null || onDone === undefined) return
      const out = document.createElement('canvas')
      out.width = mask.width
      out.height = mask.height
      const ctx = out.getContext('2d')
      if (ctx === null) throw new Error(t('maskSaveFailed'))
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, out.width, out.height)
      ctx.drawImage(mask, 0, 0)
      const blob = await new Promise<Blob | null>(resolve => out.toBlob(resolve, 'image/png'))
      if (blob === null) throw new Error(t('maskSaveFailed'))
      await onDone(blob, out.width, out.height)
    } catch (reason) {
      setToolState(prev => ({ ...prev, error: reason instanceof Error ? reason.message : String(reason) }))
    } finally {
      setToolState(prev => ({ ...prev, saving: false }))
    }
  }

  const canSubmit = !toolState.saving && size !== null && hasCanvasContent({
    mode,
    painted: paintState.painted,
    regionsCount: paintState.regions.length,
  })
  const hasImageSource = src !== undefined && src !== ''

  return (
    <div
      className="cmf-root"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'sketch' ? t('sketchTitle') : mode === 'annotate' ? t('annotateTitle') : t('maskEditorTitle')}
      onClick={event => { if (event.target === event.currentTarget && !toolState.saving) onCancel() }}
    >
      <div className="cmf-panel">
        <header className="cmf-head">
          <div className="cmf-mode-tabs">
            {hasImageSource ? (
              <>
                <button
                  type="button"
                  className={`cfa-chip${mode === 'annotate' ? ' on' : ''}`}
                  onClick={() => { setMode('annotate'); setToolState(prev => ({ ...prev, tool: 'circle', brush: 6 })) }}
                >
                  {t('annotateMode')}
                </button>
                <button
                  type="button"
                  className={`cfa-chip${mode === 'mask' ? ' on' : ''}`}
                  onClick={() => { setMode('mask'); setToolState(prev => ({ ...prev, tool: 'brush', brush: 48 })) }}
                >
                  {t('maskMode')}
                </button>
              </>
            ) : (
              <div className="cmf-title">{t('sketchTitle')}</div>
            )}
          </div>
          <button type="button" className="cfa-btn" onClick={onCancel} title={t('close')} aria-label={t('close')}>
            <Icon name="close" size={15} />
          </button>
        </header>

        <div className={`cmf-stage${mode === 'sketch' ? ' cmf-stage-sketch' : ''}`}>
          <div className="cmf-wrap">
            {hasImageSource && mode !== 'sketch'
              ? <img className="cmf-base" src={src} alt="" draggable={false} />
              : <div className="cmf-sketch-bg" style={size === null ? undefined : { aspectRatio: `${size.w} / ${size.h}` }} />}
            <canvas ref={viewRef} className="cmf-canvas cmf-layer-pass" />
            <canvas
              ref={overlayRef}
              className="cmf-canvas"
              onPointerDown={strokeStart}
              onPointerMove={strokeMove}
              onPointerUp={strokeEnd}
              onPointerCancel={strokeEnd}
              onLostPointerCapture={strokeEnd}
            />
          </div>
          <canvas ref={maskRef} className="cmf-hidden" />
          {size === null && toolState.error === '' ? <div className="cmf-loading">{t('loading')}</div> : null}
        </div>

        {toolState.error !== '' ? <div className="cwa-error">{toolState.error}</div> : null}

        <div className="cmf-tools">
          {mode === 'annotate' ? (
            <>
              {(['circle', 'rect', 'arrow', 'brush', 'eraser'] as const).map(kind => (
                <button
                  key={kind}
                  type="button"
                  className={`cfa-chip${toolState.tool === kind ? ' on' : ''}`}
                  onClick={() => setToolState(prev => ({ ...prev, tool: kind }))}
                >
                  {t(`tool_${kind}`)}
                </button>
              ))}
            </>
          ) : (
            <button
              type="button"
              className={`cfa-btn${toolState.tool === 'eraser' ? ' cfa-danger' : ''}`}
              onClick={() => setToolState(prev => ({ ...prev, tool: prev.tool === 'eraser' ? 'brush' : 'eraser' }))}
              title={t('maskEraserHint')}
            >
              {t('maskEraser')}
            </button>
          )}

          {mode === 'sketch' ? (
            <>
              {(['1:1', '3:4', '4:3', '16:9'] as const).map(ratio => (
                <button
                  key={ratio}
                  type="button"
                  className={`cfa-chip${toolState.aspect === ratio ? ' on' : ''}`}
                  onClick={() => setToolState(prev => ({ ...prev, aspect: ratio }))}
                >
                  {ratio}
                </button>
              ))}
              <div className="cmf-colors">
                {SKETCH_COLORS.map(hex => (
                  <button
                    key={hex}
                    type="button"
                    className={`cmf-swatch${toolState.color === hex && toolState.tool !== 'eraser' ? ' on' : ''}`}
                    style={{ background: hex }}
                    aria-label={hex}
                    onClick={() => setToolState(prev => ({ ...prev, color: hex, tool: 'brush' }))}
                  />
                ))}
              </div>
            </>
          ) : null}

          <label className="cmf-brush">
            <span>{t('maskBrush')}</span>
            <input
              type="range"
              min={mode === 'mask' ? 8 : 2}
              max={mode === 'mask' ? 200 : 48}
              step={mode === 'mask' ? 2 : 1}
              value={toolState.brush}
              onChange={event => setToolState(prev => ({ ...prev, brush: Number(event.target.value) }))}
            />
            <span className="cmf-brush-value">{toolState.brush}</span>
          </label>
          <button type="button" className="cfa-btn" disabled={paintState.undoDepth === 0} onClick={undo}>{t('maskUndo')}</button>
          <button type="button" className="cfa-btn" onClick={clearCanvas}>{t('maskClear')}</button>
        </div>

        {mode === 'annotate' && paintState.regions.length > 0 ? (
          <div className="cmf-regions">
            {paintState.regions.map(region => (
              <div key={region.id} className="cmf-region-row">
                <span className="cmf-region-idx">#{region.index}</span>
                <input
                  className="cmf-region-input"
                  type="text"
                  value={region.note}
                  placeholder={t('regionNotePh')}
                  onChange={event => {
                    const val = event.target.value
                    setPaintState(prev => ({
                      ...prev,
                      regions: prev.regions.map(item => (item.id === region.id ? { ...item, note: val } : item)),
                    }))
                  }}
                />
              </div>
            ))}
          </div>
        ) : null}

        {mode !== 'mask' ? (
          <input
            className="cmf-note-input"
            type="text"
            value={paintState.note}
            placeholder={mode === 'sketch' ? t('sketchNotePh') : t('annotateNotePh')}
            onChange={event => setPaintState(prev => ({ ...prev, note: event.target.value }))}
          />
        ) : null}

        <footer className="cmf-foot">
          <span className="cmf-hint">{mode === 'annotate' ? t('annotateHint') : mode === 'sketch' ? t('sketchHint') : t('maskHint')}</span>
          <div className="cmf-actions">
            <button type="button" className="cfa-btn" onClick={onCancel}>{t('importCancel')}</button>
            <button type="button" className="cfa-btn cfa-primary" disabled={!canSubmit} onClick={() => { void apply() }}>
              {toolState.saving ? t('maskSaving') : (mode === 'mask' ? t('maskApply') : t('sendToComposerBtn'))}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
