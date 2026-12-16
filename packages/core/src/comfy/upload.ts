import fs from 'node:fs'
import path from 'node:path'

import type { ComfyClient } from './client.js'
import { RunError } from './errors.js'

/** ComfyUI `/upload/image` 的返回。 */
export interface UploadedImage {
  /** 提交工作流时该填的文件名（含 subfolder 前缀）。 */
  name: string
  subfolder: string
}

const UPLOAD_MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
}

function uploadMimeOf(filePath: string): string {
  return UPLOAD_MIME_BY_EXT[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * 把本地输入文件（图片 / 蒙版 / 音频）送进 ComfyUI 的 input 目录，返回可提交的文件名。
 *
 * ComfyUI 的 `POST /upload/image` 直接把上传文件原样写入 `input/` 目录（`LoadImage` /
 * `LoadAudio` / `VHS_LoadAudioUpload` 均读 `input/`）；传本地绝对路径时需要先搬过去。
 *
 * 已经是"文件名"（不含路径分隔符）的值原样返回 —— 说明用户自己填了 ComfyUI 里的名字。
 *
 * @param client - ComfyUI 客户端。
 * @param value - 变量值（本地绝对路径或已存在的文件名）。
 */
export async function ensureComfyImage(client: ComfyClient, value: string): Promise<string> {
  const looksLocal = /[\\/]/.test(value) || path.isAbsolute(value)
  if (!looksLocal) return value

  let bytes: Buffer
  try {
    bytes = fs.readFileSync(value)
  } catch (error) {
    throw new RunError(
      'variable_type',
      `读不到这个输入文件：${value}`,
      '确认文件还在；上传器给的路径会落在插件的 uploads 目录里。',
      error,
    )
  }

  const form = new FormData()
  form.append('image', new Blob([new Uint8Array(bytes)], { type: uploadMimeOf(value) }), path.basename(value))
  form.append('overwrite', 'true')

  const res = await client.uploadImage(form)
  const subfolder = res.subfolder === '' ? '' : `${res.subfolder}/`
  return `${subfolder}${res.name}`
}

/**
 * 把 vars 里所有"输入媒体类"值（image / mask / audio）换成 ComfyUI 认的文件名。
 *
 * 只处理 image / mask / audio 类型的槽位：别的字符串变量哪怕长得像路径也不碰，
 * 免得把提示词里的斜杠当成文件路径。
 */
export async function materializeImages(
  client: ComfyClient,
  vars: Record<string, unknown>,
  imageSlots: readonly string[],
): Promise<{ vars: Record<string, unknown>; notes: string[] }> {
  const next = { ...vars }
  const notes: string[] = []
  for (const name of imageSlots) {
    const value = next[name]
    if (typeof value !== 'string' || value === '') continue
    const before = value
    const after = await ensureComfyImage(client, value)
    if (after !== before) {
      next[name] = after
      notes.push(`${name}：本地文件已送进 ComfyUI 的 input，提交时用文件名 ${after}。`)
    }
  }
  return { vars: next, notes }
}
