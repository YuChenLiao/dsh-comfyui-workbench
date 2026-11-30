/**
 * 浏览器端拼图板（Sprite Sheet）单格裁切工具（100% 零依赖）。
 *
 * 用于图鉴条目点「塞进对话」「落盘给工作流」「收藏到个人库」时，
 * 直接把浏览器已加载的拼图板按 `MaterialCrop` 裁成干净单格 PNG，彻底避开服务端无原生裁剪器的问题。
 */
import type { MaterialCrop } from '../../../shared/materials/types.js'

/** 计算裁切单格的自然宽高比（用于防止非正方形格子被硬拉成 1:1）。 */
export function cropAspectOf(crop: MaterialCrop, fallbackAspect?: number): number {
  if (crop.kind === 'rect') {
    return Math.max(1, crop.w) / Math.max(1, crop.h)
  }
  return typeof fallbackAspect === 'number' && Number.isFinite(fallbackAspect) && fallbackAspect > 0
    ? fallbackAspect
    : 1
}

export interface CropViewportStyle {
  backgroundImage: string
  backgroundSize: string
  backgroundPosition: string
  backgroundRepeat: string
  aspectRatio: string
  width: string
  height: string
  maxWidth: string
  maxHeight: string
}

/** 纯函数：计算 CSS 等比内接容器与背景定位样式，供卡片零 Canvas 开销高帧率裁切展示。 */
export function cropViewportStyle(
  imageUrl: string,
  crop: MaterialCrop,
  fallbackAspect?: number,
): CropViewportStyle {
  const aspect = cropAspectOf(crop, fallbackAspect)
  const roundedAspect = Math.round(aspect * 1000) / 1000
  const boxSizing = aspect >= 1
    ? { width: '100%', height: 'auto', maxWidth: '100%', maxHeight: '100%', aspectRatio: String(roundedAspect) }
    : { width: 'auto', height: '100%', maxWidth: '100%', maxHeight: '100%', aspectRatio: String(roundedAspect) }

  if (crop.kind === 'rect') {
    const sw = Math.max(1, crop.sheetW)
    const sh = Math.max(1, crop.sheetH)
    const w = Math.max(1, crop.w)
    const h = Math.max(1, crop.h)
    const sizeX = (sw / w) * 100
    const sizeY = (sh / h) * 100
    const posX = sw > w ? (crop.x / (sw - w)) * 100 : 0
    const posY = sh > h ? (crop.y / (sh - h)) * 100 : 0
    return {
      ...boxSizing,
      backgroundImage: `url("${imageUrl}")`,
      backgroundSize: `${sizeX.toFixed(3)}% ${sizeY.toFixed(3)}%`,
      backgroundPosition: `${posX.toFixed(3)}% ${posY.toFixed(3)}%`,
      backgroundRepeat: 'no-repeat',
    }
  }
  const cols = Math.max(1, crop.cols)
  const rows = Math.max(1, crop.rows)
  const posX = cols > 1 ? (crop.col / (cols - 1)) * 100 : 0
  const posY = rows > 1 ? (crop.row / (rows - 1)) * 100 : 0
  return {
    ...boxSizing,
    backgroundImage: `url("${imageUrl}")`,
    backgroundSize: `${cols * 100}% ${rows * 100}%`,
    backgroundPosition: `${posX.toFixed(3)}% ${posY.toFixed(3)}%`,
    backgroundRepeat: 'no-repeat',
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('拼图板加载失败'))
    img.src = url
  })
}

function pixelRectOf(crop: MaterialCrop, actualW: number, actualH: number): { x: number; y: number; w: number; h: number } {
  if (crop.kind === 'rect') {
    const sx = crop.sheetW > 0 ? actualW / crop.sheetW : 1
    const sy = crop.sheetH > 0 ? actualH / crop.sheetH : 1
    const x = Math.min(actualW - 1, Math.max(0, Math.round(crop.x * sx)))
    const y = Math.min(actualH - 1, Math.max(0, Math.round(crop.y * sy)))
    const w = Math.min(actualW - x, Math.max(1, Math.round(crop.w * sx)))
    const h = Math.min(actualH - y, Math.max(1, Math.round(crop.h * sy)))
    return { x, y, w, h }
  }
  const cols = Math.max(1, crop.cols)
  const rows = Math.max(1, crop.rows)
  const cw = actualW / cols
  const ch = actualH / rows
  const x = Math.min(actualW - 1, Math.max(0, Math.round(crop.col * cw)))
  const y = Math.min(actualH - 1, Math.max(0, Math.round(crop.row * ch)))
  const w = Math.min(actualW - x, Math.max(1, Math.round(cw)))
  const h = Math.min(actualH - y, Math.max(1, Math.round(ch)))
  return { x, y, w, h }
}

/** 从已代理的同源图板 URL 裁出单格 PNG（同时返回 Blob 与 dataUrl）。 */
export async function cropImageUrlToPng(
  imageUrl: string,
  crop: MaterialCrop,
): Promise<{ blob: Blob; dataUrl: string }> {
  const img = await loadImage(imageUrl)
  const sw = img.naturalWidth || img.width
  const sh = img.naturalHeight || img.height
  if (sw <= 0 || sh <= 0) throw new Error('拼图板尺寸无效')

  const rect = pixelRectOf(crop, sw, sh)
  const canvas = document.createElement('canvas')
  canvas.width = rect.w
  canvas.height = rect.h
  const ctx = canvas.getContext('2d')
  if (ctx === null) throw new Error('浏览器不支持 Canvas 2D')
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h)

  const dataUrl = canvas.toDataURL('image/png')
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => {
      if (b !== null) resolve(b)
      else reject(new Error('PNG 导出失败'))
    }, 'image/png')
  })
  return { blob, dataUrl }
}

/** 将任意同源图片 URL 转成 dataUrl（外部库单图一键收藏到个人库用）。 */
export async function fetchUrlAsDataUrl(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`图片读取失败：HTTP ${res.status}`)
  const blob = await res.blob()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('读取图片失败'))
    }
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}
