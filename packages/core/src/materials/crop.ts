/**
 * 拼图板（Sprite Sheet）服务端单格裁切器（零外部依赖）。
 *
 * 裁切探测优先级：
 * 1. 可选动态 `import('sharp')`（宿主或用户环境装了就直接用，速度最快）；
 * 2. 本机 Python + Pillow（ComfyUI 安装环境自带 venv / python_embeded 几乎 100% 含 Pillow）；
 * 3. 都不可用 → 诚实返回 `{ ok: false, reason: 'no-cropper' }`，由上层明确标注并降级，
 *    绝不静默把 16 格拼图板伪装成单图喂给工作流。
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { mediaTypeOf } from './image-cache.js'
import type { MaterialCrop } from './types.js'

export interface PixelRect {
  x: number
  y: number
  w: number
  h: number
}

export type CropOutcome =
  | { ok: true; buffer: Buffer; mediaType: 'image/png'; via: 'sharp' | 'python' }
  | { ok: false; reason: 'no-cropper' | 'crop-failed'; message: string }

/**
 * 把 `MaterialCrop`（精确像素 `rect` 或等分 `grid`）换算成整张图上的合法像素矩形。
 *
 * 当 WebP 预览板尺寸与 `sheetW/sheetH` 不同（等比缩放）时，自动按比例映射并夹紧到边界。
 */
export function resolveCropRect(crop: MaterialCrop, actualWidth: number, actualHeight: number): PixelRect {
  const sw = Math.max(1, Math.round(actualWidth))
  const sh = Math.max(1, Math.round(actualHeight))

  let rawX: number
  let rawY: number
  let rawW: number
  let rawH: number

  if (crop.kind === 'rect') {
    const scaleX = crop.sheetW > 0 ? sw / crop.sheetW : 1
    const scaleY = crop.sheetH > 0 ? sh / crop.sheetH : 1
    rawX = crop.x * scaleX
    rawY = crop.y * scaleY
    rawW = crop.w * scaleX
    rawH = crop.h * scaleY
  } else {
    const cols = Math.max(1, crop.cols)
    const rows = Math.max(1, crop.rows)
    const cellW = sw / cols
    const cellH = sh / rows
    rawX = crop.col * cellW
    rawY = crop.row * cellH
    rawW = cellW
    rawH = cellH
  }

  const x = Math.min(sw - 1, Math.max(0, Math.round(rawX)))
  const y = Math.min(sh - 1, Math.max(0, Math.round(rawY)))
  const w = Math.min(sw - x, Math.max(1, Math.round(rawW)))
  const h = Math.min(sh - y, Math.max(1, Math.round(rawH)))
  return { x, y, w, h }
}

interface SharpLike {
  (input: Buffer): {
    metadata: () => Promise<{ width?: number; height?: number }>
    extract: (region: { left: number; top: number; width: number; height: number }) => {
      png: () => { toBuffer: () => Promise<Buffer> }
    }
  }
}

async function trySharpCrop(sheetBuffer: Buffer, crop: MaterialCrop): Promise<CropOutcome | undefined> {
  let sharpFn: SharpLike | undefined
  try {
    const spec = 'sharp'
    const mod = (await import(spec)) as { default?: SharpLike }
    sharpFn = mod.default
  } catch {
    return undefined
  }
  if (typeof sharpFn !== 'function') return undefined

  try {
    const meta = await sharpFn(sheetBuffer).metadata()
    if (typeof meta.width !== 'number' || typeof meta.height !== 'number' || meta.width <= 0 || meta.height <= 0) {
      return { ok: false, reason: 'crop-failed', message: '无法读取拼图板尺寸' }
    }
    const rect = resolveCropRect(crop, meta.width, meta.height)
    const out = await sharpFn(sheetBuffer)
      .extract({ left: rect.x, top: rect.y, width: rect.w, height: rect.h })
      .png()
      .toBuffer()
    return { ok: true, buffer: out, mediaType: 'image/png', via: 'sharp' }
  } catch (error) {
    return { ok: false, reason: 'crop-failed', message: error instanceof Error ? error.message : String(error) }
  }
}

/** 根据 ComfyUI 安装目录与系统 PATH 列出候选 Python 可执行文件。 */
export function candidatePythons(comfyInstallDir?: string): string[] {
  const list: string[] = []
  if (comfyInstallDir !== undefined && comfyInstallDir !== '') {
    const parent = path.dirname(comfyInstallDir)
    const probes = [
      path.join(comfyInstallDir, 'venv', 'Scripts', 'python.exe'),
      path.join(comfyInstallDir, '.venv', 'Scripts', 'python.exe'),
      path.join(comfyInstallDir, 'venv', 'bin', 'python'),
      path.join(comfyInstallDir, '.venv', 'bin', 'python'),
      path.join(parent, 'python_embeded', 'python.exe'),
      path.join(comfyInstallDir, 'python_embeded', 'python.exe'),
    ]
    for (const candidate of probes) {
      if (fs.existsSync(candidate)) list.push(candidate)
    }
  }
  list.push(process.platform === 'win32' ? 'python' : 'python3')
  if (process.platform !== 'win32') list.push('python')
  return [...new Set(list)]
}

const PY_CROP_SCRIPT = [
  'import sys, json',
  'from PIL import Image',
  'src, dst, spec_raw = sys.argv[1], sys.argv[2], sys.argv[3]',
  'spec = json.loads(spec_raw)',
  'im = Image.open(src)',
  'sw, sh = im.size',
  'if spec["kind"] == "rect":',
  '  sx = sw / spec["sheetW"] if spec["sheetW"] > 0 else 1.0',
  '  sy = sh / spec["sheetH"] if spec["sheetH"] > 0 else 1.0',
  '  rx, ry, rw, rh = spec["x"] * sx, spec["y"] * sy, spec["w"] * sx, spec["h"] * sy',
  'else:',
  '  cols = max(1, spec["cols"]); rows = max(1, spec["rows"])',
  '  cw, ch = sw / cols, sh / rows',
  '  rx, ry, rw, rh = spec["col"] * cw, spec["row"] * ch, cw, ch',
  'x = min(sw - 1, max(0, round(rx)))',
  'y = min(sh - 1, max(0, round(ry)))',
  'w = min(sw - x, max(1, round(rw)))',
  'h = min(sh - y, max(1, round(rh)))',
  'im.crop((x, y, x + w, y + h)).convert("RGBA").save(dst, "PNG")',
].join('\n')

function execFileAsync(cmd: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, error => {
      if (error !== null) reject(error)
      else resolve()
    })
  })
}

/** 缓存探测到的可用 Python+Pillow 路径（避免每次裁图都重扫候选列表）。 */
const pythonProbeCache = new Map<string, string | null>()

async function detectPythonWithPillow(comfyInstallDir?: string): Promise<string | null> {
  const key = comfyInstallDir ?? ''
  if (pythonProbeCache.has(key)) return pythonProbeCache.get(key) ?? null
  for (const bin of candidatePythons(comfyInstallDir)) {
    try {
      await execFileAsync(bin, ['-c', 'import PIL.Image'], 5_000)
      pythonProbeCache.set(key, bin)
      return bin
    } catch {
      // 下一个候选
    }
  }
  pythonProbeCache.set(key, null)
  return null
}

/** 重置探测缓存（测试用）。 */
export function resetCropperCache(): void {
  pythonProbeCache.clear()
}

export interface CropSheetOptions {
  /** 可选：ComfyUI 安装目录，优先探测其自带 venv / python_embeded。 */
  comfyInstallDir?: string
  /** 禁用真实探测（测试降级路径用）。 */
  disableNative?: boolean
}

/** 将拼图板按 `crop` 裁为单格 PNG。 */
export async function cropSheetToPng(
  sheetBuffer: Buffer,
  crop: MaterialCrop,
  options: CropSheetOptions = {},
): Promise<CropOutcome> {
  if (options.disableNative === true) {
    return { ok: false, reason: 'no-cropper', message: '裁剪器已禁用' }
  }

  const sharpResult = await trySharpCrop(sheetBuffer, crop)
  if (sharpResult !== undefined) return sharpResult

  const py = await detectPythonWithPillow(options.comfyInstallDir)
  if (py === null) {
    return { ok: false, reason: 'no-cropper', message: '本机未检测到 sharp 或 Python Pillow' }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-crop-'))
  const srcFile = path.join(tmpDir, 'sheet.img')
  const dstFile = path.join(tmpDir, 'out.png')
  try {
    fs.writeFileSync(srcFile, sheetBuffer)
    await execFileAsync(py, ['-c', PY_CROP_SCRIPT, srcFile, dstFile, JSON.stringify(crop)], 10_000)
    const out = fs.readFileSync(dstFile)
    if (mediaTypeOf(out) !== 'image/png') {
      return { ok: false, reason: 'crop-failed', message: '裁切输出不是合法 PNG' }
    }
    return { ok: true, buffer: out, mediaType: 'image/png', via: 'python' }
  } catch (error) {
    return { ok: false, reason: 'crop-failed', message: error instanceof Error ? error.message : String(error) }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}
