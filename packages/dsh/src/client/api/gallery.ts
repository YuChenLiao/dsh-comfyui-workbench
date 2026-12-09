import { API, apiJson, apiPost } from './http.js'

/** 回收站：列出可恢复的条目。 */
export interface TrashEntry {
  dir: string
  path: string
  original: string
  name: string
  bytes: number
  trashedAt: string
}

/** 把一张图（Blob）落到 uploads，返回本机绝对路径。蒙版画笔走这条。 */
export async function uploadImage(
  blob: Blob,
  filename: string,
): Promise<{ path: string; bytes: number; name: string; width?: number; height?: number }> {
  const body = await apiPost('/upload', blob, {
    params: { filename },
    headers: { 'Content-Type': blob.type === '' ? 'image/png' : blob.type },
    errorLabel: '上传失败',
  })
  return {
    path: String(body.path ?? ''),
    bytes: Number(body.bytes) || 0,
    name: String(body.name ?? filename),
    ...(typeof body.width === 'number' ? { width: body.width } : {}),
    ...(typeof body.height === 'number' ? { height: body.height } : {}),
  }
}

/** 读一张图的完整 sidecar（`vars` 里的参数只有这里有）。 */
export async function fetchMeta(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const data = await apiJson('/meta', { path })
    const meta = data.meta
    return meta !== null && typeof meta === 'object' && Array.isArray(meta) === false
      ? (meta as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

/** 列出回收站条目。 */
export async function fetchTrash(): Promise<{ entries: TrashEntry[] }> {
  const data = await apiJson('/trash')
  const list = Array.isArray(data.entries) ? data.entries : []
  return {
    entries: list.flatMap(item => {
      if (item === null || typeof item !== 'object') return []
      const row = item as Record<string, unknown>
      if (typeof row.dir !== 'string' || typeof row.original !== 'string') return []
      return [{
        dir: row.dir,
        path: String(row.path ?? ''),
        original: row.original,
        name: String(row.name ?? ''),
        bytes: Number(row.bytes) || 0,
        trashedAt: String(row.trashedAt ?? ''),
      }]
    }),
  }
}

/** 从回收站恢复一份（`dir` 来自 `fetchTrash`）。 */
export async function restoreTrash(dir: string): Promise<string> {
  const body = await apiPost('/trash/restore', { dir }, { errorLabel: '恢复失败' })
  return String(body.restored ?? '')
}

/** 清空回收站。 */
export async function emptyTrash(): Promise<number> {
  const body = await apiPost('/trash/empty', undefined, { errorLabel: '清空失败' })
  return Number(body.removed) || 0
}

/** 文件字节地址。`thumb` 为真时走缩略图。 */
export function fileUrl(path: string, thumb?: boolean): string {
  return `${API}/file?path=${encodeURIComponent(path)}${thumb === true ? '&thumb=1' : ''}`
}

/** 取一张图的字节。 */
export async function fetchBlob(path: string): Promise<Blob> {
  const res = await fetch(fileUrl(path))
  if (!res.ok) throw new Error(`读取图片失败：HTTP ${res.status}`)
  return await res.blob()
}

/** 触发浏览器下载。 */
export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
