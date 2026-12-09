/**
 * 统一素材中心的 HTTP 路由（`/materials/*`）。
 *
 * 只读面（全部素材包通用）：
 * - `GET  /materials/packs`        已注册素材包列表与分类统计
 * - `GET  /materials/search`       单包或跨库检索（`pack` / `q` / `role` / `category` / `subcategory` / `safe` / `limit` / `offset`）
 * - `GET  /materials/entry`        单条完整详情（`ref=pack:id`）
 * - `GET  /materials/collections`  角色组合卡检索（`pack` / `q` / `limit` / `offset`）
 * - `GET  /materials/image`        统一取图代理或本地直读（`ref` / `slot` / `size`）
 * - `POST /materials/fetch`        落盘到 uploads 返回绝对路径（支持服务端裁切或前端 Canvas 裁好的 PNG dataUrl）
 *
 * 个人素材库写面（仅当 `personal` 启用）：
 * - `POST   /materials/personal/entries`      新建条目（支持多图 dataUrl 或相册 `fromAssetPath` 安全复制）
 * - `PUT    /materials/personal/entry`        编辑条目与增删图片槽位
 * - `DELETE /materials/personal/entry`        删除条目及关联图片
 * - `POST   /materials/personal/collections`  新建/更新个人组合卡
 * - `DELETE /materials/personal/collections`  删除个人组合卡
 * - `GET    /materials/personal/export`       导出标准 ZIP 素材包
 * - `POST   /materials/personal/import`       导入标准 ZIP / JSON 素材包
 */
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'

import { get, post, route } from '../../../http/route-def.js'
import type { RouteDef } from '../../../http/route-def.js'
import { sendJson } from '../../../http/respond.js'
import type { DriverPersonalMaterialsOps, WorkbenchDriver } from '@cwb/core/driver'
import { mediaTypeOf } from '@cwb/core/materials'
import { isMaterialRole, parseRef } from '@cwb/core/materials'
import type { MaterialRegistry, MaterialRole } from '@cwb/core/materials'
import type { PersonalImageInput, PersonalMaterialsStore } from '@cwb/core/materials'

export interface MaterialsRoutesDeps {
  driver?: WorkbenchDriver | undefined
  registry: MaterialRegistry
  personal?: PersonalMaterialsStore | undefined
  uploadsDir: () => string
}

export interface MaterialsRoutes {
  exact: Record<string, RouteDef>
}

const MAX_JSON_BODY = 24 * 1024 * 1024
const MAX_IMPORT_BODY = 64 * 1024 * 1024
const MAX_CROP_PNG_BYTES = 12 * 1024 * 1024

async function readBodyBuffer(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    bytes += buf.byteLength
    if (bytes > maxBytes) throw new Error('请求体过大')
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}

async function readJson(req: IncomingMessage, maxBytes = MAX_JSON_BODY): Promise<Record<string, unknown>> {
  const raw = (await readBodyBuffer(req, maxBytes)).toString('utf8')
  if (raw.trim() === '') return {}
  const parsed: unknown = JSON.parse(raw)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('请求体要是 JSON 对象')
  }
  return parsed as Record<string, unknown>
}

function decodeImageDataUrl(raw: string): Buffer {
  const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw.trim())
  if (match === null) throw new Error('图片数据必须是合法的 PNG/JPEG/WebP base64 dataUrl')
  const buf = Buffer.from(match[1]!.replace(/\s+/g, ''), 'base64')
  if (mediaTypeOf(buf) === undefined) throw new Error('图片字节头校验失败')
  return buf
}

function parseImageInputs(raw: unknown): PersonalImageInput[] {
  if (!Array.isArray(raw)) return []
  const out: PersonalImageInput[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.dataUrl !== 'string' || rec.dataUrl.trim() === '') continue
    const buffer = decodeImageDataUrl(rec.dataUrl)
    out.push({
      slot: typeof rec.slot === 'string' && rec.slot.trim() !== '' ? rec.slot.trim() : `img_${out.length + 1}`,
      label: typeof rec.label === 'string' && rec.label.trim() !== '' ? rec.label.trim() : '图片',
      buffer,
    })
  }
  return out
}

function strArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.filter((item): item is string => typeof item === 'string')
}

export function createMaterialsRoutes(deps: MaterialsRoutesDeps): MaterialsRoutes {
  const { driver, registry, personal, uploadsDir } = deps
  const materials = driver?.materials

  const requirePersonal = (res: ServerResponse): DriverPersonalMaterialsOps | PersonalMaterialsStore | undefined => {
    const store = materials?.personal() ?? personal
    if (store === undefined) {
      sendJson(res, 404, { ok: false, error: 'personal-disabled', message: '个人素材库未启用。' })
      return undefined
    }
    return store
  }

  return {
    exact: {
      '/materials/packs': get((_url, res, req) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 GET。' })
          return
        }
        try {
          sendJson(res, 200, { ok: true, packs: materials !== undefined ? materials.listPacks() : registry.listPacks() })
        } catch (error) {
          sendJson(res, 500, { ok: false, error: 'packs-failed', message: error instanceof Error ? error.message : String(error) })
        }
      }),

      '/materials/search': get((url, res, req) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 GET。' })
          return
        }
        const p = url.searchParams
        const roleRaw = (p.get('role') ?? '').trim()
        if (roleRaw !== '' && !isMaterialRole(roleRaw)) {
          sendJson(res, 400, { ok: false, error: 'bad-role', message: `无效的角色筛选：${roleRaw}` })
          return
        }
        try {
          const opts = {
            pack: (p.get('pack') ?? 'all').trim() || 'all',
            query: p.get('q') ?? '',
            role: roleRaw === '' ? ('' as const) : (roleRaw as MaterialRole),
            category: p.get('category') ?? '',
            subcategory: p.get('subcategory') ?? '',
            onlySafe: p.get('safe') === '1' || p.get('safe') === 'true',
            limit: Number(p.get('limit') ?? '') || undefined,
            offset: Number(p.get('offset') ?? '') || undefined,
          }
          const result = materials !== undefined ? materials.search(opts) : registry.search(opts)
          sendJson(res, 200, { ok: true, ...result })
        } catch (error) {
          sendJson(res, 500, { ok: false, error: 'search-failed', message: error instanceof Error ? error.message : String(error) })
        }
      }),

      '/materials/entry': get((url, res, req) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 GET。' })
          return
        }
        const ref = (url.searchParams.get('ref') ?? '').trim()
        const entry = materials !== undefined ? materials.getEntry(ref) : registry.getEntry(ref)
        if (entry === undefined) {
          sendJson(res, 404, { ok: false, error: 'not-found', message: `找不到素材：${ref}` })
          return
        }
        sendJson(res, 200, { ok: true, entry })
      }),

      '/materials/collections': get((url, res, req) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 GET。' })
          return
        }
        const p = url.searchParams
        try {
          const opts = {
            pack: (p.get('pack') ?? 'all').trim() || 'all',
            query: p.get('q') ?? '',
            limit: Number(p.get('limit') ?? '') || undefined,
            offset: Number(p.get('offset') ?? '') || undefined,
          }
          const out = materials !== undefined ? materials.listCollections(opts) : registry.listCollections(opts)
          sendJson(res, 200, { ok: true, ...out })
        } catch (error) {
          sendJson(res, 500, { ok: false, error: 'collections-failed', message: error instanceof Error ? error.message : String(error) })
        }
      }),

      '/materials/image': get(async (url, res, req) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 GET。' })
          return
        }
        const p = url.searchParams
        const packId = (p.get('pack') ?? '').trim()
        const file = (p.get('file') ?? '').trim()
        if (packId !== '' || file !== '') {
          if (packId === '' || file === '') {
            sendJson(res, 400, { ok: false, error: 'bad-path', message: '缺少 pack 或 file 参数。' })
            return
          }
          if (file.includes('..') || file.includes('\\') || file.startsWith('/')) {
            sendJson(res, 400, { ok: false, error: 'bad-path', message: '无效的图片路径。' })
            return
          }
          const provider = registry.getPack(packId)
          if (provider === undefined || provider.fetchFile === undefined) {
            sendJson(res, 404, { ok: false, error: 'not-found', message: `不支持按路径取图的素材包：${packId}` })
            return
          }
          try {
            const image = await provider.fetchFile(file)
            res.writeHead(200, {
              'Content-Type': image.mediaType,
              'Cache-Control': image.from === 'local' ? 'no-cache' : 'public, max-age=86400',
              'Content-Length': String(image.buffer.length),
            })
            res.end(image.buffer)
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error)
            const status = msg.includes('路径无效') ? 400 : 502
            sendJson(res, status, { ok: false, error: status === 400 ? 'bad-path' : 'image-failed', message: msg })
          }
          return
        }

        const ref = (p.get('ref') ?? '').trim()
        const slot = (p.get('slot') ?? '').trim()
        const size = p.get('size') === 'full' ? 'full' : 'thumb'
        const exists = materials !== undefined ? materials.getEntry(ref) : registry.getEntry(ref)
        if (exists === undefined) {
          sendJson(res, 404, { ok: false, error: 'not-found', message: `找不到素材：${ref}` })
          return
        }
        try {
          const image = materials !== undefined
            ? await materials.fetchImage(ref, slot, size)
            : await registry.fetchImage(ref, slot, size)
          res.writeHead(200, {
            'Content-Type': image.mediaType,
            'Cache-Control': image.from === 'local' ? 'no-cache' : 'public, max-age=86400',
            'Content-Length': String(image.buffer.length),
          })
          res.end(image.buffer)
        } catch (error) {
          sendJson(res, 502, { ok: false, error: 'image-failed', message: error instanceof Error ? error.message : String(error) })
        }
      }),

      '/materials/fetch': post(async (_url, res, req) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 POST。' })
          return
        }
        let body: Record<string, unknown>
        try {
          body = await readJson(req)
        } catch (error) {
          sendJson(res, 400, { ok: false, error: 'bad-body', message: error instanceof Error ? error.message : String(error) })
          return
        }
        const ref = typeof body.ref === 'string' ? body.ref.trim() : ''
        const slot = typeof body.slot === 'string' ? body.slot.trim() : ''
        const size = body.size === 'thumb' ? 'thumb' : 'full'
        const entry = materials !== undefined ? materials.getEntry(ref) : registry.getEntry(ref)
        if (entry === undefined) {
          sendJson(res, 404, { ok: false, error: 'not-found', message: `找不到素材：${ref}` })
          return
        }

        // 前端 Canvas 裁好的单格 PNG 直落盘（用于拼图板素材，100% 零依赖产出干净单格）
        if (typeof body.croppedDataUrl === 'string' && body.croppedDataUrl.trim() !== '') {
          try {
            const buf = decodeImageDataUrl(body.croppedDataUrl)
            if (buf.length > MAX_CROP_PNG_BYTES) throw new Error('裁切图片过大')
            const mediaType = mediaTypeOf(buf)
            if (mediaType === undefined) throw new Error('无效的图片数据')
            const parsed = parseRef(ref)!
            const safeSlot = (slot || 'main').replace(/[^a-zA-Z0-9_-]/g, '_')
            const ext = mediaType === 'image/png' ? 'png' : mediaType === 'image/webp' ? 'webp' : 'jpg'
            const outDir = path.join(uploadsDir(), parsed.packId)
            fs.mkdirSync(outDir, { recursive: true })
            const target = path.join(outDir, `${parsed.id}_${safeSlot}.${ext}`)
            const tmp = `${target}.${process.pid}.tmp`
            fs.writeFileSync(tmp, buf)
            fs.renameSync(tmp, target)
            sendJson(res, 200, {
              ok: true,
              file: target,
              mediaType,
              cropped: true,
              entry: { ref: entry.ref, name: entry.name, role: entry.role, prompt: entry.prompt },
            })
            return
          } catch (error) {
            sendJson(res, 400, { ok: false, error: 'bad-crop', message: error instanceof Error ? error.message : String(error) })
            return
          }
        }

        try {
          const out = materials !== undefined
            ? await materials.materialize(ref, slot, size, uploadsDir())
            : await registry.materialize(ref, slot, size, uploadsDir())
          sendJson(res, 200, {
            ok: true,
            file: out.file,
            mediaType: out.mediaType,
            ...(out.cropped === undefined ? {} : { cropped: out.cropped }),
            ...(out.crop === undefined ? {} : { crop: out.crop }),
            ...(out.note === undefined ? {} : { note: out.note }),
            entry: { ref: out.entry.ref, name: out.entry.name, role: out.entry.role, prompt: out.entry.prompt },
          })
        } catch (error) {
          sendJson(res, 502, { ok: false, error: 'fetch-failed', message: error instanceof Error ? error.message : String(error) })
        }
      }),

      // ── 个人素材库写接口 ──
      '/materials/personal/entries': post(async (_url, res, req) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 POST。' })
          return
        }
        const store = requirePersonal(res)
        if (store === undefined) return
        try {
          const body = await readJson(req)
          const roleRaw = typeof body.role === 'string' ? body.role.trim() : 'other'
          if (!isMaterialRole(roleRaw)) {
            sendJson(res, 400, { ok: false, error: 'bad-role', message: `无效的素材角色：${roleRaw}` })
            return
          }
          const created = store.createEntry({
            ...(typeof body.id === 'string' ? { id: body.id } : {}),
            role: roleRaw,
            name: typeof body.name === 'string' ? body.name : '',
            ...(typeof body.en === 'string' ? { en: body.en } : {}),
            ...(typeof body.subtitle === 'string' ? { subtitle: body.subtitle } : {}),
            ...(typeof body.description === 'string' ? { description: body.description } : {}),
            ...(strArray(body.taxonomy) === undefined ? {} : { taxonomy: strArray(body.taxonomy)! }),
            ...(strArray(body.tags) === undefined ? {} : { tags: strArray(body.tags)! }),
            ...(typeof body.prompt === 'string' ? { prompt: body.prompt } : {}),
            ...(typeof body.negativePrompt === 'string' ? { negativePrompt: body.negativePrompt } : {}),
            ...(typeof body.adult === 'boolean' ? { adult: body.adult } : {}),
            ...(typeof body.fromAssetPath === 'string' ? { fromAssetPath: body.fromAssetPath } : {}),
            ...(typeof body.fromAssetSlot === 'string' ? { fromAssetSlot: body.fromAssetSlot } : {}),
            ...(typeof body.fromAssetLabel === 'string' ? { fromAssetLabel: body.fromAssetLabel } : {}),
            images: parseImageInputs(body.images),
          })
          sendJson(res, 200, { ok: true, entry: created })
        } catch (error) {
          sendJson(res, 400, { ok: false, error: 'create-failed', message: error instanceof Error ? error.message : String(error) })
        }
      }),

      '/materials/personal/entry': route(['PUT', 'POST', 'DELETE'], async (url, res, req) => {
        const store = requirePersonal(res)
        if (store === undefined) return
        if (req.method === 'DELETE') {
          const id = (url.searchParams.get('id') ?? '').trim()
          if (id === '') {
            sendJson(res, 400, { ok: false, error: 'missing-id', message: '缺少 id 参数。' })
            return
          }
          const deleted = store.deleteEntry(id)
          if (!deleted) {
            sendJson(res, 404, { ok: false, error: 'not-found', message: `找不到素材：${id}` })
            return
          }
          sendJson(res, 200, { ok: true, deleted: id })
          return
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          try {
            const body = await readJson(req)
            const id = (typeof body.id === 'string' ? body.id : (url.searchParams.get('id') ?? '')).trim()
            if (id === '') {
              sendJson(res, 400, { ok: false, error: 'missing-id', message: '缺少 id。' })
              return
            }
            const roleRaw = typeof body.role === 'string' ? body.role.trim() : undefined
            if (roleRaw !== undefined && !isMaterialRole(roleRaw)) {
              sendJson(res, 400, { ok: false, error: 'bad-role', message: `无效的角色：${roleRaw}` })
              return
            }
            const updated = store.updateEntry(id, {
              ...(roleRaw === undefined ? {} : { role: roleRaw }),
              ...(typeof body.name === 'string' ? { name: body.name } : {}),
              ...(typeof body.en === 'string' ? { en: body.en } : {}),
              ...(typeof body.subtitle === 'string' ? { subtitle: body.subtitle } : {}),
              ...(typeof body.description === 'string' ? { description: body.description } : {}),
              ...(strArray(body.taxonomy) === undefined ? {} : { taxonomy: strArray(body.taxonomy)! }),
              ...(strArray(body.tags) === undefined ? {} : { tags: strArray(body.tags)! }),
              ...(typeof body.prompt === 'string' ? { prompt: body.prompt } : {}),
              ...(typeof body.negativePrompt === 'string' ? { negativePrompt: body.negativePrompt } : {}),
              ...(typeof body.adult === 'boolean' ? { adult: body.adult } : {}),
              ...(body.putImages === undefined ? {} : { putImages: parseImageInputs(body.putImages) }),
              ...(strArray(body.removeSlots) === undefined ? {} : { removeSlots: strArray(body.removeSlots)! }),
            })
            sendJson(res, 200, { ok: true, entry: updated })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: 'update-failed', message: error instanceof Error ? error.message : String(error) })
          }
          return
        }
        sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 PUT / POST / DELETE。' })
      }),

      '/materials/personal/collections': route(['POST', 'DELETE'], async (url, res, req) => {
        const store = requirePersonal(res)
        if (store === undefined) return
        if (req.method === 'DELETE') {
          const id = (url.searchParams.get('id') ?? '').trim()
          if (id === '' || !store.deleteCollection(id)) {
            sendJson(res, 404, { ok: false, error: 'not-found', message: `找不到组合卡：${id}` })
            return
          }
          sendJson(res, 200, { ok: true, deleted: id })
          return
        }
        if (req.method === 'POST') {
          try {
            const body = await readJson(req)
            const col = store.upsertCollection({
              ...(typeof body.id === 'string' ? { id: body.id } : {}),
              name: typeof body.name === 'string' ? body.name : '',
              ...(typeof body.description === 'string' ? { description: body.description } : {}),
              ...(typeof body.palette === 'string' ? { palette: body.palette } : {}),
              refs: strArray(body.refs) ?? [],
              ...(typeof body.prompt === 'string' ? { prompt: body.prompt } : {}),
            })
            sendJson(res, 200, { ok: true, collection: col })
          } catch (error) {
            sendJson(res, 400, { ok: false, error: 'collection-failed', message: error instanceof Error ? error.message : String(error) })
          }
          return
        }
        sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 POST / DELETE。' })
      }),

      '/materials/personal/export': get((_url, res, req) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 GET。' })
          return
        }
        const store = requirePersonal(res)
        if (store === undefined) return
        try {
          const zip = store.exportZip()
          const date = new Date().toISOString().slice(0, 10).replace(/-/g, '')
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="personal-materials-${date}.zip"`,
            'Content-Length': String(zip.length),
          })
          res.end(zip)
        } catch (error) {
          sendJson(res, 500, { ok: false, error: 'export-failed', message: error instanceof Error ? error.message : String(error) })
        }
      }),

      '/materials/personal/import': post(async (url, res, req) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '只接受 POST。' })
          return
        }
        const store = requirePersonal(res)
        if (store === undefined) return
        const mode = url.searchParams.get('mode') === 'rename' ? 'rename' : 'merge'
        try {
          const body = await readBodyBuffer(req, MAX_IMPORT_BODY)
          if (body.length === 0) throw new Error('导入文件为空')
          const result = store.importBundle(body, mode)
          sendJson(res, 200, { ok: true, ...result })
        } catch (error) {
          sendJson(res, 400, { ok: false, error: 'import-failed', message: error instanceof Error ? error.message : String(error) })
        }
      }),
    },
  }
}
