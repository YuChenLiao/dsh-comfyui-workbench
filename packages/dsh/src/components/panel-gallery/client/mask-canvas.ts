/**
 * 画布几何计算、矢量标注重绘与双产物导出引擎（无 React 依赖）。
 *
 * 供 `MaskEditor` 三模式（圈选标注 `annotate` / 涂蒙版 `mask` / 空白草图 `sketch`）共用，
 * 纯数学函数可在 Node 单测直接验证。
 */

export type EditorMode = 'annotate' | 'mask' | 'sketch'
export type AnnotationTool = 'circle' | 'rect' | 'arrow' | 'brush' | 'eraser'
export type SketchAspect = '1:1' | '3:4' | '4:3' | '16:9'

export interface AnnotationPoint {
  x: number
  y: number
}

/** 归一化包围盒 `[xMin, yMin, xMax, yMax]`，范围 `0..1`，保留三位小数。 */
export type NormalizedBBox = [number, number, number, number]

export interface AnnotationRegion {
  id: number
  index: number
  kind: 'circle' | 'rect' | 'arrow'
  points: AnnotationPoint[]
  color: string
  lineWidth: number
  bbox: NormalizedBBox
  note: string
}

export interface DraftShape {
  kind: 'circle' | 'rect' | 'arrow'
  points: AnnotationPoint[]
  color: string
  lineWidth: number
}

export const SKETCH_DIMENSIONS: Record<SketchAspect, { width: number; height: number }> = {
  '1:1': { width: 1024, height: 1024 },
  '3:4': { width: 768, height: 1024 },
  '4:3': { width: 1024, height: 768 },
  '16:9': { width: 1280, height: 720 },
}

export const SKETCH_COLORS = ['#ef4444', '#2563eb', '#16a34a', '#111827'] as const

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** 将像素点集转换为归一化包围盒 `[xMin, yMin, xMax, yMax]`（夹在 `0..1`）。 */
export function normalizeBBox(
  points: readonly AnnotationPoint[],
  width: number,
  height: number,
  padPx = 0,
): NormalizedBBox {
  if (points.length === 0 || width <= 0 || height <= 0) return [0, 0, 0, 0]
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x
    if (pt.y < minY) minY = pt.y
    if (pt.x > maxX) maxX = pt.x
    if (pt.y > maxY) maxY = pt.y
  }
  const x1 = Math.max(0, Math.min(1, (minX - padPx) / width))
  const y1 = Math.max(0, Math.min(1, (minY - padPx) / height))
  const x2 = Math.max(0, Math.min(1, (maxX + padPx) / width))
  const y2 = Math.max(0, Math.min(1, (maxY + padPx) / height))
  return [round3(x1), round3(y1), round3(Math.max(x1, x2)), round3(Math.max(y1, y2))]
}

/** 单调递增的标注编号（删除局部条目后仍基于当前最大号 +1，避免编号冲突）。 */
export function nextAnnotationIndex(regions: ReadonlyArray<{ index: number }>): number {
  if (regions.length === 0) return 1
  let max = 0
  for (const item of regions) {
    if (item.index > max) max = item.index
  }
  return max + 1
}

/** 空画布拦截判定：避免导出全黑蒙版或全白空草图浪费上传目录。 */
export function hasCanvasContent(input: {
  mode: EditorMode
  painted: boolean
  regionsCount: number
}): boolean {
  if (input.mode === 'annotate') return input.painted || input.regionsCount > 0
  return input.painted
}

/** 将圈选改图的原图、二值蒙版、归一化 bbox 与编号批注拼装成填进对话输入框的草稿文本。 */
export function buildAnnotateComposerText(input: {
  basePath: string
  maskPath?: string
  regions: ReadonlyArray<{ index: number; bbox: NormalizedBBox; note: string }>
  generalNote?: string
}): string {
  const lines = [`原图路径: ${input.basePath}`]
  if (input.maskPath !== undefined && input.maskPath !== '') {
    lines.push(`二值蒙版: ${input.maskPath}`)
  }
  if (input.regions.length > 0) {
    lines.push('圈选标注区域 (bbox=[x1, y1, x2, y2]):')
    for (const region of input.regions) {
      const box = `[${region.bbox.join(', ')}]`
      const note = region.note.trim()
      lines.push(`- #${region.index} ${box}${note === '' ? '' : `: ${note}`}`)
    }
  }
  const extra = input.generalNote?.trim() ?? ''
  if (extra !== '') {
    lines.push(`修改要求: ${extra}`)
  }
  return lines.join('\n')
}

/** 将空白草图路径、比例与说明拼装成对话输入框草稿。 */
export function buildSketchComposerText(sketchPath: string, aspect: SketchAspect, note?: string): string {
  const lines = [`参考草图 (${aspect}): ${sketchPath}`]
  const extra = note?.trim() ?? ''
  if (extra !== '') lines.push(`画面说明: ${extra}`)
  return lines.join('\n')
}

function drawBadge(ctx: CanvasRenderingContext2D, index: number, x: number, y: number, color: string): void {
  const r = 14
  ctx.save()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 13px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(index), x, y + 0.5)
  ctx.restore()
}

function drawArrow(ctx: CanvasRenderingContext2D, from: AnnotationPoint, to: AnnotationPoint, lineWidth: number): void {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const headLen = Math.max(12, lineWidth * 3.5)
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(to.x, to.y)
  ctx.moveTo(to.x, to.y)
  ctx.lineTo(to.x - headLen * Math.cos(angle - Math.PI / 6), to.y - headLen * Math.sin(angle - Math.PI / 6))
  ctx.moveTo(to.x, to.y)
  ctx.lineTo(to.x - headLen * Math.cos(angle + Math.PI / 6), to.y - headLen * Math.sin(angle + Math.PI / 6))
  ctx.stroke()
}

function drawOneShape(ctx: CanvasRenderingContext2D, shape: DraftShape, badgeIndex?: number): void {
  const start = shape.points[0]
  const end = shape.points[shape.points.length - 1]
  if (start === undefined || end === undefined) return
  ctx.save()
  ctx.strokeStyle = shape.color
  ctx.lineWidth = shape.lineWidth
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const x = Math.min(start.x, end.x)
  const y = Math.min(start.y, end.y)
  const w = Math.abs(end.x - start.x)
  const h = Math.abs(end.y - start.y)

  if (shape.kind === 'rect') {
    ctx.strokeRect(x, y, w, h)
  } else if (shape.kind === 'circle') {
    ctx.beginPath()
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(2, w / 2), Math.max(2, h / 2), 0, 0, Math.PI * 2)
    ctx.stroke()
  } else {
    drawArrow(ctx, start, end, shape.lineWidth)
  }
  ctx.restore()

  if (badgeIndex !== undefined) {
    const bx = shape.kind === 'arrow' ? start.x : Math.max(16, x)
    const by = shape.kind === 'arrow' ? start.y : Math.max(16, y)
    drawBadge(ctx, badgeIndex, bx, by, shape.color)
  }
}

/** 重绘标注层 Canvas（矢量圈选/方框/箭头 + 编号圆点）。 */
export function renderAnnotationOverlay(
  ctx: CanvasRenderingContext2D,
  regions: readonly AnnotationRegion[],
  draft?: DraftShape | null,
): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  for (const region of regions) {
    drawOneShape(ctx, region, region.index)
  }
  if (draft !== undefined && draft !== null) {
    drawOneShape(ctx, draft)
  }
}

/** 将矢量圈选/方框合并成二值蒙版白色实心区域（箭头仅用于视觉提示，不入遮罩）。 */
export function paintShapesToBinaryMask(ctx: CanvasRenderingContext2D, regions: readonly AnnotationRegion[]): void {
  ctx.save()
  ctx.fillStyle = '#ffffff'
  for (const region of regions) {
    if (region.kind === 'arrow') continue
    const start = region.points[0]
    const end = region.points[region.points.length - 1]
    if (start === undefined || end === undefined) continue
    const x = Math.min(start.x, end.x)
    const y = Math.min(start.y, end.y)
    const w = Math.abs(end.x - start.x)
    const h = Math.abs(end.y - start.y)
    if (region.kind === 'rect') {
      ctx.fillRect(x, y, w, h)
    } else if (region.kind === 'circle') {
      ctx.beginPath()
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(2, w / 2), Math.max(2, h / 2), 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise(resolve => {
    canvas.toBlob(resolve, type, quality)
  })
}

/** 双产物导出：1) 原图+笔迹+矢量标注合成 WebP/JPEG；2) 纯黑白二值蒙版 PNG。 */
export async function exportDualAnnotateArtifacts(input: {
  baseImage: HTMLImageElement
  brushViewCanvas: HTMLCanvasElement
  binaryMaskCanvas: HTMLCanvasElement
  regions: readonly AnnotationRegion[]
  width: number
  height: number
}): Promise<{ previewBlob: Blob; maskBlob?: Blob }> {
  const previewCanvas = document.createElement('canvas')
  previewCanvas.width = input.width
  previewCanvas.height = input.height
  const pctx = previewCanvas.getContext('2d')
  if (pctx === null) throw new Error('无法创建标注预览画布')
  pctx.drawImage(input.baseImage, 0, 0, input.width, input.height)
  pctx.drawImage(input.brushViewCanvas, 0, 0)
  for (const region of input.regions) drawOneShape(pctx, region, region.index)

  const previewBlob = (await canvasToBlob(previewCanvas, 'image/webp', 0.92))
    ?? (await canvasToBlob(previewCanvas, 'image/jpeg', 0.92))
  if (previewBlob === null) throw new Error('导出标注预览图失败')

  const maskOut = document.createElement('canvas')
  maskOut.width = input.width
  maskOut.height = input.height
  const mctx = maskOut.getContext('2d')
  if (mctx === null) throw new Error('无法创建二值蒙版画布')
  mctx.fillStyle = '#000000'
  mctx.fillRect(0, 0, input.width, input.height)
  mctx.drawImage(input.binaryMaskCanvas, 0, 0)
  paintShapesToBinaryMask(mctx, input.regions)

  const maskBlob = (await canvasToBlob(maskOut, 'image/png')) ?? undefined
  return maskBlob === undefined ? { previewBlob } : { previewBlob, maskBlob }
}

/** 导出空白草图为白底 PNG。 */
export async function exportSketchPng(viewCanvas: HTMLCanvasElement, width: number, height: number): Promise<Blob> {
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const ctx = out.getContext('2d')
  if (ctx === null) throw new Error('无法创建草图导出画布')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(viewCanvas, 0, 0)
  const blob = await canvasToBlob(out, 'image/png')
  if (blob === null) throw new Error('导出草图 PNG 失败')
  return blob
}
