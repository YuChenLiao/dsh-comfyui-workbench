import type { IncomingMessage, ServerResponse } from 'node:http'

import { availableModels, missingModels, suggestModels } from '@cwb/core/comfy'
import type { ObjectInfo } from '@cwb/core/comfy'
import {
  commitWorkflowBundle,
  exportWorkflowBundle,
  isSafeWorkflowId,
  parseWorkflowBundle,
  previewWorkflowBundle,
  WORKFLOW_BUNDLE_MAX_BYTES,
  WorkflowBundleFormatError,
  WorkflowBundleTooLargeError,
  WorkflowExistsError,
} from '@cwb/core/workflow'
import { readRawBody, sendJson } from '../../../http/respond.js'

const BASE64_BODY_LIMIT = Math.ceil((WORKFLOW_BUNDLE_MAX_BYTES * 4) / 3) + 64 * 1024

/** 从 `/workflows/{id}/export-bundle` 提取安全工作流 id。 */
export function exportBundleIdFromPath(sub: string): string | undefined {
  const prefix = '/workflows/'
  const suffix = '/export-bundle'
  if (!sub.startsWith(prefix) || !sub.endsWith(suffix)) return undefined
  const raw = sub.slice(prefix.length, sub.length - suffix.length)
  if (raw === '' || raw.includes('/')) return undefined
  let id: string
  try {
    id = decodeURIComponent(raw)
  } catch {
    return undefined
  }
  return isSafeWorkflowId(id) ? id : undefined
}

/** `GET /workflows/{id}/export-bundle`：导出脱敏后的 `.cwb.zip`。 */
export function handleWorkflowBundleExport(dir: string, id: string, res: ServerResponse): void {
  try {
    const exported = exportWorkflowBundle(dir, id)
    const fallbackName = `${id.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')}.cwb.zip`
    const encodedName = encodeURIComponent(exported.filename)
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': exported.buffer.length,
      'Content-Disposition': `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
      'X-Cwb-Redacted-Count': String(exported.redactedCount),
      'Cache-Control': 'no-store',
    })
    res.end(exported.buffer)
  } catch (error) {
    if (error instanceof WorkflowBundleTooLargeError) {
      sendJson(res, 413, { ok: false, error: 'bundle-too-large', message: error.message })
      return
    }
    const message = error instanceof Error ? error.message : String(error)
    sendJson(res, 404, { ok: false, error: 'no-workflow', message })
  }
}

function parseModelMapHeader(raw: string | string[] | undefined): Record<string, string> | undefined {
  const text = Array.isArray(raw) ? raw[0] : raw
  if (typeof text !== 'string' || text.trim() === '') return undefined
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(text))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v
    }
    return out
  } catch {
    return undefined
  }
}

/** `POST /workflows/import-bundle`：预检（`?preview=1`）或带 `modelMap` 落地 `.cwb.zip`。 */
export async function handleWorkflowBundleImport(
  deps: { dir: string; objectInfo: () => Promise<Record<string, unknown>> },
  url: URL,
  res: ServerResponse,
  req: IncomingMessage,
): Promise<void> {
  const ct = String(req.headers['content-type'] ?? '').toLowerCase()
  const isJson = ct.includes('application/json')

  let buffer: Buffer
  let preview = url.searchParams.get('preview') === '1' || url.searchParams.get('preview') === 'true'
  let workflowId = url.searchParams.get('workflowId')?.trim() || undefined
  let overwrite = url.searchParams.get('overwrite') === '1' || url.searchParams.get('overwrite') === 'true'
  let modelMap = parseModelMapHeader(req.headers['x-workflow-model-map'])

  try {
    if (isJson) {
      const raw = await readRawBody(req, BASE64_BODY_LIMIT)
      const parsedJson: unknown = raw.length === 0 ? {} : JSON.parse(raw.toString('utf8'))
      const bag = parsedJson !== null && typeof parsedJson === 'object' && !Array.isArray(parsedJson)
        ? (parsedJson as Record<string, unknown>)
        : {}
      const b64 = typeof bag.dataBase64 === 'string'
        ? bag.dataBase64
        : (typeof bag.bundleBase64 === 'string' ? bag.bundleBase64 : '')
      if (b64 === '') {
        sendJson(res, 400, { ok: false, error: 'missing-bundle', message: '缺少分享包数据（dataBase64）。' })
        return
      }
      buffer = Buffer.from(b64, 'base64')
      if (bag.preview === true) preview = true
      if (typeof bag.workflowId === 'string' && bag.workflowId.trim() !== '') workflowId = bag.workflowId.trim()
      if (bag.overwrite === true) overwrite = true
      if (bag.modelMap !== null && typeof bag.modelMap === 'object' && !Array.isArray(bag.modelMap)) {
        modelMap = {}
        for (const [k, v] of Object.entries(bag.modelMap as Record<string, unknown>)) {
          if (typeof v === 'string') modelMap[k] = v
        }
      }
    } else {
      buffer = await readRawBody(req, WORKFLOW_BUNDLE_MAX_BYTES)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const status = /超过/.test(message) ? 413 : 400
    sendJson(res, status, { ok: false, error: status === 413 ? 'bundle-too-large' : 'bad-body', message })
    return
  }

  let parsed
  try {
    parsed = parseWorkflowBundle(buffer)
  } catch (error) {
    if (error instanceof WorkflowBundleTooLargeError) {
      sendJson(res, 413, { ok: false, error: 'bundle-too-large', message: error.message })
      return
    }
    sendJson(res, 400, {
      ok: false,
      error: 'invalid-bundle',
      message: error instanceof Error ? error.message : String(error),
    })
    return
  }

  if (preview) {
    let info: ObjectInfo | undefined
    try {
      info = (await deps.objectInfo()) as ObjectInfo
    } catch {
      info = undefined
    }
    const knownNodes = info === undefined ? null : new Set(Object.keys(info))
    const available = info === undefined ? null : availableModels(info)
    const report = previewWorkflowBundle(parsed, {
      knownNodes,
      availableModels: available,
      missingModels,
      suggestModels,
    })
    sendJson(res, 200, { ok: true, preview: true, ...report })
    return
  }

  try {
    const result = commitWorkflowBundle(deps.dir, parsed, {
      ...(workflowId === undefined ? {} : { workflowId }),
      overwrite,
      ...(modelMap === undefined ? {} : { modelMap }),
    })
    sendJson(res, 200, {
      ok: true,
      workflowId: result.id,
      replaced: result.replaced,
      replacedModels: result.replacedModels,
      redactedCount: parsed.manifest.redactedCount,
      surface: result.entry.surface,
    })
  } catch (error) {
    if (error instanceof WorkflowExistsError) {
      sendJson(res, 409, {
        ok: false,
        error: 'already-exists',
        workflowId: error.id,
        message: error.message,
      })
      return
    }
    if (error instanceof WorkflowBundleFormatError) {
      sendJson(res, 400, { ok: false, error: error.code, message: error.message })
      return
    }
    sendJson(res, 400, {
      ok: false,
      error: 'import-bundle-failed',
      message: error instanceof Error ? error.message : String(error),
    })
  }
}
