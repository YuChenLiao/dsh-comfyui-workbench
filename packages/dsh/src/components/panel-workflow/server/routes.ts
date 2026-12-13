import fs from 'node:fs'
import path from 'node:path'
import type { ServerResponse } from 'node:http'

import type { Settings } from '@cwb/core/foundation'
import type { HostContractIssue } from '@cwb/core/foundation'
import type { WorkbenchDriver } from '@cwb/core/driver'
import type { Toggles } from '@cwb/core/foundation'
import type { LoggerLike } from '@cwb/core/foundation'
import type { ComfyClient, ComfySupervisor } from '@cwb/core/comfy'
import { availableModels, bootstrapWorkflows, diffusionModelsOf, enumOf, runDoctor } from '@cwb/core/comfy'
import { auditWorkflows } from '@cwb/core/comfy'
import { get, post, postOrDelete, route } from '../../../http/route-def.js'
import type { RouteDef, RouteHandler } from '../../../http/route-def.js'
import { readJsonBody, sendJson } from '../../../http/respond.js'
import { removeWorkflow } from '@cwb/core/workflow'
import { markInterrupted, stopWatcher } from '@cwb/core/run'
import { createRerunHandler, createRunHandler } from './run-api.js'
import type { ArtifactIndexSink } from './run-api.js'
import { handleServiceDiscover, handleServiceStart, handleServiceStatus, handleServiceStop } from './service-api.js'
import { exportBundleIdFromPath, handleWorkflowBundleExport, handleWorkflowBundleImport } from './bundle-api.js'
import { handleWorkflowDetail, handleWorkflowImport, handleWorkflowList, handleWorkflowUpdate, workflowIdFromPath } from './workflows-api.js'


/** 路由处理器签名（与相册那份一致，但各自持有，避免组件间互相 import）。 */
type Route = RouteHandler

/**
 * `/system_stats` 里与"显存还够不够"有关的那部分。
 *
 * ComfyUI 的返回带一堆 `torch_vram_total` 之类的字段，面板只显示利用率，
 * 所以在这里裁成三个数 —— 把整包透传只会让前端再解析一遍。
 */
function summarizeGpu(raw: unknown): Array<{ name: string; vramTotal: number; vramFree: number; vramUsedPct: number }> {
  const devices = raw !== null && typeof raw === 'object' ? (raw as { devices?: unknown }).devices : undefined
  if (Array.isArray(devices) === false) return []
  const out: Array<{ name: string; vramTotal: number; vramFree: number; vramUsedPct: number }> = []
  for (const device of devices) {
    if (device === null || typeof device !== 'object') continue
    const bag = device as Record<string, unknown>
    const total = Number(bag.vram_total)
    const free = Number(bag.vram_free)
    if (Number.isFinite(total) === false || total <= 0) continue
    // 缺 `vram_free` 时不能当成 0 —— 那会显示"已用 100%"，看起来像显存爆了。
    // 这种设备直接不产出（前端会显示"显存未知"）。
    if (Number.isFinite(free) === false) continue
    const safeFree = Math.max(0, Math.min(free, total))
    out.push({
      name: String(bag.name ?? 'GPU'),
      vramTotal: total,
      vramFree: safeFree,
      vramUsedPct: Math.round(((total - safeFree) / total) * 100),
    })
  }
  return out
}

/** 工作流组件对外提供的路由。 */
export interface WorkflowRouteDeps {
  /** 统一工作台驱动（装配层注入；测试直调时可省）。 */
  driver?: WorkbenchDriver | undefined
  client: ComfyClient
  supervisor: ComfySupervisor
  workflowDir: string
  settings: Settings
  getSettings?: () => Settings
  isPerTaskPrompt?: (promptId: string) => boolean
  assertWritable: (dir: string) => void
  defaultOutputDir: string
  /** 当前项目根目录（用于 UI /run 解析相对 outputPath，缺失时拒绝相对路径）。 */
  sessionDir?: () => string | undefined
  /**
   * 运行注册表。
   *
   * `/run` 是"提交即返回 pending"，必须有人在后台收产物与收敛状态 ——
   * 这个字段没接线时 `deps.runs` 恒 undefined，`submit()` 不会被调用，
   * registry 里根本没有这条记录，面板与 `comfyui_runs` 永远看不见。
   */
  runs: {
    submit: (promptId: string, workflowId: string, batchId?: string, callId?: string) => void
    update: (promptId: string, patch: object) => void
    /**
     * 查一条记录。
     *
     * 返回类型要给全（不只 `state`）：`/run-status` 要把 error / artifacts /
     * 排队位次一起回给面板，否则前端只能显示"出图中"这三个字。
     * 这里写结构类型而不是 import `RunRecord` —— `shared/run` 的出口没有它，
     * 而 `RunRegistry.get` 的返回结构与此兼容。
     */
    get: (promptId: string) => {
      state: string
      workflowId: string
      submittedAt: number
      startedAt?: number
      finishedAt?: number
      queuePosition?: number
      progress?: { value: number; max: number; node?: string }
      error?: { code: string; message: string }
      artifacts?: Array<{ path: string; bytes: number; width?: number; height?: number }>
    } | undefined
    /**
     * 列最近的运行。控制条只取前几条；`/run-status?callId=` 按工具调用 id 取本轮提交的所有任务。
     *
     * 返回类型放宽成 `unknown[]`：这里只负责把注册表原样透给面板，
     * 字段形状由 `RunRegistry` 与 `comfyui_runs` 那份契约决定（不在本组件重抄一遍）。
     */
    list: (filter?: { state?: string; batchId?: string; callId?: string; limit?: number }) => unknown[]
    /**
     * 取某条运行的最新一帧潜空间预览。
     *
     * 可选：`runs` 只在内存里缓存最新一帧，裁剪过的注册表实现可能没有它 ——
     * 缺了就是 `/run-preview` 永远回 `found:false`，不影响其它接口。
     */
    preview?: (promptId: string) => { mime: string; bytes: Uint8Array; seq?: number } | undefined
  }
  /** 后台 sweep 与进度订阅的日志（不给的话降级与连续失败都留不下痕）。 */
  logger?: LoggerLike | undefined
  /**
   * 资产索引的登记面。
   *
   * `/run` 与 `/rerun` 都是"提交即返回"，产物由后台 `sweepRun` 收 —— 那条路上
   * 只有这个注入点能把产物写进索引。不给的话图还在、相册也扫得到，但按工作流 /
   * 标签筛不出来。
   */
  index?: ArtifactIndexSink | undefined
  /** 面板开关（覆盖配置默认值 'progressStream'）。 */
  toggles?: { read: () => Toggles } | undefined
  /** 批量导出的处理器（相册组件提供）；关掉相册时返回 undefined。 */
  getExporter: () => Route | undefined
  /** 宿主契约异常清单（供 GET /doctor 透出）。 */
  hostContractErrors?: () => readonly HostContractIssue[]
}

/** 工作流组件额外暴露的动态路径处理器（`/workflows` 与 `/workflows/:id`）。 */
export interface WorkflowRoutes {
  /** 精确路径（每条路由自带 HTTP 方法声明）。 */
  exact: Record<string, RouteDef>
  /** GET /workflows：列表（附缺模型标注）。 */
  list: (url: URL, res: ServerResponse) => Promise<void>
  /** GET /workflows/:id：单份详情。 */
  detail: (id: string, res: ServerResponse) => void
  /** POST /workflows/:id：改标题 / 备注 / 是否可用。 */
  update: (id: string, res: ServerResponse, req: import('node:http').IncomingMessage) => Promise<void>
  /** 从路径里认出 `/workflows/<id>`。 */
  detailIdOf: (sub: string) => string | undefined
  /** 统一处理 `/workflows/<id>`：GET 看详情，POST 改设置。 */
  byId: (url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => Promise<void>
}

/**
 * 工作流组件的 HTTP 面：执行、服务托管、配置、工作流浏览与导出。
 *
 * 关掉这个组件时，`/run`、`/workflows` 这些路径整体消失，相册不受影响。
 */
export function createWorkflowRoutes(deps: WorkflowRouteDeps): WorkflowRoutes {
  const { driver, client, supervisor, workflowDir, settings, getSettings, isPerTaskPrompt, assertWritable, defaultOutputDir, sessionDir, runs, logger, toggles, getExporter, hostContractErrors, index } = deps
  const currentSettings = (): Settings => getSettings?.() ?? settings

  const objectInfoFor = (refresh: boolean, options?: { timeoutMs?: number; skipEnsure?: boolean }) =>
    driver !== undefined
      ? driver.nodes.objectInfo(refresh, options)
      : client.objectInfo(refresh, options)


  return {
    exact: {
      // 导入必须注册在 exact 里：否则 `/workflows/import` 会被前缀路由当成 id=`import`
      // 的工作流去读详情，返回 no-workflow 而不是导入结果。
      '/workflows/import': post(async (_url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '导入只接受 POST。' })
          return
        }
        await handleWorkflowImport({
          dir: workflowDir,
          // UI 格式（界面工程文件）做图转换要用 `/object_info`。3 秒上限、不触发拉起 ——
          // 导入是交互动作，不该为此等 ComfyUI 冷启动；拿不到就退回"请用 Export (API)"。
          objectInfo: async () => {
            const info = await objectInfoFor(false, { timeoutMs: 3_000, skipEnsure: true })
            return info as Record<string, unknown>
          },
        }, res, req)
      }),
      // 工作流整包分享（.cwb.zip）：支持 ?preview=1 预检与 modelMap 落地。
      '/workflows/import-bundle': post(async (url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '整包导入只接受 POST。' })
          return
        }
        await handleWorkflowBundleImport({
          dir: workflowDir,
          objectInfo: async () => (await objectInfoFor(false, { timeoutMs: 3_000, skipEnsure: true })) as Record<string, unknown>,
        }, url, res, req)
      }),
      // 按本机模型一键生成基础模板。
      '/workflows/bootstrap': post(async (url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '生成模板只接受 POST。' })
          return
        }
        const kindsRaw = url.searchParams.get('kinds')
        const kinds = kindsRaw === null
          ? undefined
          : (kindsRaw.split(',').map(item => item.trim()).filter(Boolean) as Array<'txt2img' | 'img2img' | 'inpaint'>)
        if (driver !== undefined) {
          const result = await driver.workflows.bootstrap(kinds === undefined ? {} : { kinds })
          sendJson(res, 200, { ok: true, ...result })
          return
        }
        let objectInfo: unknown = null
        try {
          objectInfo = await client.objectInfo(false, { timeoutMs: 3_000, skipEnsure: true })
        } catch {
          objectInfo = null
        }
        const result = bootstrapWorkflows({
          dir: workflowDir,
          checkpoints: enumOf(objectInfo, 'CheckpointLoaderSimple', 'ckpt_name'),
          diffusionModels: diffusionModelsOf(objectInfo),
          clips: enumOf(objectInfo, 'CLIPLoader', 'clip_name'),
          vaes: enumOf(objectInfo, 'VAELoader', 'vae_name'),
          ...(kinds === undefined ? {} : { kinds }),
        })
        sendJson(res, 200, { ok: true, ...result })
      }),
      // 同一路径两种方法：GET 列出工作流，POST 批量导出（导出由相册组件提供）。
      '/workflows': route(['GET', 'POST'], async (url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => {
        if (req.method === 'GET' || req.method === 'HEAD') {
          // 缺模型标注限制 2 秒且不触发拉起：它不能拖慢列表。
          const refresh = url.searchParams.get('refresh') === '1'
          let available: Set<string> | null = null
          try {
            available = availableModels(await objectInfoFor(refresh, { timeoutMs: 2_000, skipEnsure: true }))
          } catch {
            available = null
          }
          await handleWorkflowList(workflowDir, url, res, available)
          return
        }
        if (req.method === 'POST') {
          const exporter = getExporter()
          if (exporter === undefined) {
            sendJson(res, 404, { ok: false, error: 'unknown-route', message: '批量导出需要相册组件。' })
            return
          }
          await exporter(url, res, req)
          return
        }
        sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '/workflows 只接受 GET（列表）或 POST（批量导出）。' })
      }),
      // 运行状态查询：支持单条 `?promptId=`、批量 `?promptIds=a,b,c` 与同步调用 `?callId=`。
      '/run-status': get((url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '这条只接受 GET。' })
          return
        }
        const snapshotOf = (id: string): Record<string, unknown> => {
          const record = runs.get(id)
          if (record === undefined) {
            // 重启后内存里的注册表就空了，但 runs.json 还在 —— 这不是错误，是"查不到"
            return { found: false, promptId: id }
          }
          const preview = runs.preview?.(id)
          return {
            found: true,
            promptId: id,
            state: record.state,
            workflowId: record.workflowId,
            submittedAt: record.submittedAt,
            ...(record.startedAt === undefined ? {} : { startedAt: record.startedAt }),
            ...(record.finishedAt === undefined ? {} : { finishedAt: record.finishedAt }),
            ...(record.queuePosition === undefined ? {} : { queuePosition: record.queuePosition }),
            ...(record.progress === undefined ? {} : { progress: record.progress }),
            ...(preview?.seq === undefined ? {} : { previewSeq: preview.seq }),
            ...(record.error === undefined ? {} : { error: record.error }),
            ...(record.artifacts === undefined ? {} : { artifacts: record.artifacts }),
          }
        }

        const callId = (url.searchParams.get('callId') ?? '').trim()
        if (callId !== '') {
          const matched = (runs.list({ callId, limit: 50 }) as Array<{ promptId?: unknown; seq?: unknown }>)
            .filter((item): item is { promptId: string; seq?: number } => typeof item?.promptId === 'string' && item.promptId !== '')
          matched.sort((a, b) => (typeof a.seq === 'number' ? a.seq : 0) - (typeof b.seq === 'number' ? b.seq : 0))
          sendJson(res, 200, { ok: true, runs: matched.map(item => snapshotOf(item.promptId)) })
          return
        }

        const promptIdsRaw = url.searchParams.get('promptIds')
        if (promptIdsRaw !== null) {
          const ids = [...new Set(promptIdsRaw.split(',').map(item => item.trim()).filter(Boolean))].slice(0, 50)
          if (ids.length === 0) {
            sendJson(res, 400, { ok: false, error: 'bad-request', message: '要给 promptId、promptIds 或 callId。' })
            return
          }
          sendJson(res, 200, { ok: true, runs: ids.map(snapshotOf) })
          return
        }

        const promptId = url.searchParams.get('promptId') ?? ''
        if (promptId === '') {
          sendJson(res, 400, { ok: false, error: 'bad-request', message: '要给 promptId、promptIds 或 callId。' })
          return
        }
        sendJson(res, 200, { ok: true, ...snapshotOf(promptId) })
      }),
      // 环境自检：把"点了没反应"的四种原因一次性列清。
      // 只读 + `skipEnsure`：它不该顺手把服务拉起来（那会掩盖"服务没起"这个结论）。
      '/doctor': get(async (url: URL, res: ServerResponse) => {
        const refresh = url.searchParams.get('refresh') !== '0'
        if (driver !== undefined) {
          const report = await driver.nodes.doctor({
            refresh,
            ...(hostContractErrors === undefined ? {} : { hostContractErrors: hostContractErrors() }),
          })
          sendJson(res, 200, {
            ok: true,
            report,
            ...(report.hostContractErrors !== undefined ? { hostContractErrors: report.hostContractErrors } : {}),
          })
          return
        }
        let objectInfo: unknown = null
        try {
          objectInfo = await client.objectInfo(refresh, { timeoutMs: 2_000, skipEnsure: true })
        } catch {
          objectInfo = null
        }
        let workflowCount = 0
        try {
          workflowCount = fs.readdirSync(workflowDir)
            .filter(name => name.endsWith('.json') && !name.endsWith('.meta.json') && !name.endsWith('.schema.json'))
            .length
        } catch {
          workflowCount = 0
        }
        const report = await runDoctor({
          baseUrl: () => supervisor.status().baseUrl,
          systemStats: () => client.systemStats({ timeoutMs: 2_000, skipEnsure: true }),
          objectInfo: async () => objectInfo,
          workflowCount: () => workflowCount,
          outputDir: defaultOutputDir,
          assertWritable: dir => assertWritable(dir),
          ...(hostContractErrors === undefined ? {} : { hostContractErrors }),
        })
        sendJson(res, 200, {
          ok: true,
          report,
          ...(report.hostContractErrors !== undefined ? { hostContractErrors: report.hostContractErrors } : {}),
        })
      }),
      // 潜空间预览帧：直接回图片字节，`<img src>` 可以直连。
      '/run-preview': get((url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '这条只接受 GET。' })
          return
        }
        const promptId = url.searchParams.get('promptId') ?? ''
        if (promptId === '') {
          sendJson(res, 400, { ok: false, error: 'bad-request', message: '要给 promptId。' })
          return
        }
        const frame = runs.preview?.(promptId)
        if (frame === undefined) {
          sendJson(res, 200, { ok: true, found: false, promptId })
          return
        }
        res.writeHead(200, {
          'Content-Type': frame.mime,
          'Content-Length': frame.bytes.byteLength,
          'Cache-Control': 'no-store',
        })
        res.end(Buffer.from(frame.bytes))
      }),
      '/run': post(createRunHandler({
        driver, client, workflowDir, settings, getSettings: currentSettings, assertWritable, defaultOutputDir, runs,
        ...(sessionDir === undefined ? {} : { sessionDir }),
        ...(logger === undefined ? {} : { logger }),
        ...(toggles === undefined ? {} : { toggles }),
        ...(index === undefined ? {} : { index }),
      })),
      // 以产物当时的参数重跑（可选把图当输入）：面板上"再用这张图跑一遍"
      '/rerun': post(createRerunHandler({
        driver, client, workflowDir, settings, getSettings: currentSettings, assertWritable, defaultOutputDir, runs,
        ...(logger === undefined ? {} : { logger }),
        ...(toggles === undefined ? {} : { toggles }),
        ...(index === undefined ? {} : { index }),
      })),
      '/free': post(async (_url: URL, res: ServerResponse) => {
        try {
          if (driver !== undefined) await driver.runs.free()
          else await client.free()
          sendJson(res, 200, { ok: true })
        } catch (error) {
          sendJson(res, 200, { ok: false, message: error instanceof Error ? error.message : String(error) })
        }
      }),
      '/service': get((_url: URL, res: ServerResponse) => {
        if (driver !== undefined) {
          sendJson(res, 200, {
            ok: true,
            mode: driver.mode,
            capabilities: driver.capabilities,
            service: driver.nodes.status(),
          })
          return
        }
        handleServiceStatus(supervisor, _url, res)
      }),
      '/service/start': post((_url: URL, res: ServerResponse) => {
        if (driver !== undefined && !driver.capabilities.localService) {
          sendJson(res, 200, {
            ok: false,
            error: 'cloud-mode',
            message: '当前处于云端模式，无需启动本机 ComfyUI。',
            service: driver.nodes.status(),
          })
          return
        }
        handleServiceStart(supervisor, _url, res)
      }),
      '/service/stop': postOrDelete((_url: URL, res: ServerResponse) => {
        if (driver !== undefined && !driver.capabilities.localService) {
          sendJson(res, 200, {
            ok: true,
            stopped: false,
            message: '当前处于云端模式，无本机 ComfyUI 进程可停止。',
            service: driver.nodes.status(),
          })
          return
        }
        handleServiceStop(supervisor, _url, res)
      }),
      '/service/discover': post(async (_url: URL, res: ServerResponse) => {
        if (driver?.nodes.discover !== undefined) {
          sendJson(res, 200, { ok: true, ...((await driver.nodes.discover()) as Record<string, unknown>) })
          return
        }
        await handleServiceDiscover(supervisor, _url, res)
      }),
      // 面板顶部控制条要的两样：显存（够不够）与活跃任务（卡住了没有）。
      '/service/stats': get(async (_url: URL, res: ServerResponse) => {
        let raw: unknown = null
        try {
          raw = driver !== undefined
            ? await driver.nodes.systemStats({ timeoutMs: 2_000, skipEnsure: true })
            : await client.systemStats({ timeoutMs: 2_000, skipEnsure: true })
        } catch {
          raw = null
        }
        const recent = (driver !== undefined ? driver.runs.list({ limit: 20 }) : runs.list({ limit: 20 })) as Array<{ state?: unknown }>
        const active = recent.filter(row => row.state === 'running' || row.state === 'queued').slice(0, 5)
        const status = driver !== undefined ? driver.nodes.status() : supervisor.status()
        if (status.state === 'external') {
          if (driver !== undefined) await driver.nodes.recheckExternal()
          else await supervisor.recheckExternal()
        }
        sendJson(res, 200, {
          ok: true,
          ...(driver !== undefined ? { mode: driver.mode, capabilities: driver.capabilities } : {}),
          service: driver !== undefined ? driver.nodes.status() : supervisor.status(),
          gpu: summarizeGpu(raw),
          active,
        })
      }),
      // 中断当前任务（支持可选 body { promptId } 精准取消）：仅在确认成功后标为 cancelled、停掉后台 watcher 并记入中断表。
      '/interrupt': post(async (_url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => {
        try {
          const body = (await readJsonBody(req).catch(() => ({}))) as { promptId?: unknown }
          const targetId = typeof body?.promptId === 'string' ? body.promptId.trim() : ''
          const cancelledPatch = {
            state: 'cancelled',
            finishedAt: Date.now(),
            queuePosition: undefined,
            progress: undefined,
            error: { code: 'execution_interrupted', message: '任务已被用户手动中断。' },
          }
          if (targetId !== '') {
            const ok = driver !== undefined
              ? (driver.runs.cancel !== undefined ? await driver.runs.cancel(targetId) : await driver.runs.interrupt())
              : await client.interrupt()
            if (ok) {
              markInterrupted(targetId)
              if (driver !== undefined) {
                if (driver.runs.get(targetId)?.state !== 'cancelled') driver.runs.recordUpdate(targetId, cancelledPatch)
              } else {
                runs.update(targetId, cancelledPatch)
              }
              stopWatcher(targetId, { cancelled: true })
            }
            sendJson(res, 200, ok
              ? { ok: true, promptId: targetId }
              : { ok: false, promptId: targetId, message: `中断任务 ${targetId} 失败：远端拒绝或任务已结束。` })
            return
          }

          const sent = driver !== undefined ? await driver.runs.interrupt() : await client.interrupt()
          if (sent) {
            if (driver === undefined) {
              const active = runs.list({ state: 'running', limit: 20 }) as Array<{ promptId?: unknown }>
              for (const row of active) {
                const pid = typeof row.promptId === 'string' ? row.promptId : ''
                if (pid === '') continue
                markInterrupted(pid)
                runs.update(pid, cancelledPatch)
                stopWatcher(pid, { cancelled: true })
              }
            } else {
              const active = driver.runs.list({ state: 'running', limit: 200 }) as Array<{ promptId?: unknown }>
              for (const row of active) {
                const pid = typeof row.promptId === 'string' ? row.promptId : ''
                if (pid === '') continue
                if (driver.capabilities.objectInfo && !(isPerTaskPrompt?.(pid) ?? false)) {
                  markInterrupted(pid)
                  driver.runs.recordUpdate(pid, cancelledPatch)
                  stopWatcher(pid, { cancelled: true })
                }
              }
              const cancelledRows = driver.runs.list({ state: 'cancelled', limit: 200 }) as Array<{ promptId?: unknown }>
              for (const row of cancelledRows) {
                const pid = typeof row.promptId === 'string' ? row.promptId : ''
                if (pid === '') continue
                markInterrupted(pid)
                stopWatcher(pid, { cancelled: true })
              }
            }
          }
          sendJson(res, 200, sent
            ? { ok: true }
            : { ok: false, message: '中断请求没发出去：ComfyUI 连不上或被拒绝。' })
        } catch (error) {
          sendJson(res, 200, { ok: false, message: error instanceof Error ? error.message : String(error) })
        }
      }),
      // 模板体检：与 `comfyui_workflow { audit: true }` 共用 shared/comfy/audit.ts。
      '/workflows/audit': get(async (url: URL, res: ServerResponse, req: import('node:http').IncomingMessage) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '体检只接受 GET。' })
          return
        }
        const refresh = url.searchParams.get('refresh') === '1'
        try {
          if (driver !== undefined) {
            sendJson(res, 200, await driver.workflows.audit({ refresh, timeoutMs: 5_000 }))
            return
          }
          sendJson(res, 200, await auditWorkflows({
            workflowsDir: workflowDir,
            client: {
              objectInfo: (force = false) => client.objectInfo(force || refresh, { timeoutMs: 5_000, skipEnsure: true }),
              lastInfoWasCached: client.lastInfoWasCached,
            },
          }, { refresh }))
        } catch (error) {
          sendJson(res, 200, { ok: false, error: error instanceof Error ? error.message : String(error) })
        }
      }),
    },
    list: async (url, res) => {
      // 拿不到 object_info（ComfyUI 离线）就不标缺失，避免把"离线"说成"缺模型"；
      // 同时限制 2 秒、不触发自动拉起 —— 缺模型标注不能拖慢列表。
      const refresh = url.searchParams.get('refresh') === '1'
      let available: Set<string> | null = null
      try {
        available = availableModels(await objectInfoFor(refresh, { timeoutMs: 2_000, skipEnsure: true }))
      } catch {
        available = null
      }
      await handleWorkflowList(workflowDir, url, res, available)
    },
    detail: (id, res) => handleWorkflowDetail(workflowDir, id, res),
    update: (id, res, req) => handleWorkflowUpdate(workflowDir, id, res, req),
    detailIdOf: workflowIdFromPath,
    byId: async (url, res, req) => {
      const sub = url.pathname.slice(url.pathname.indexOf('/workflows'))
      const exportId = exportBundleIdFromPath(sub)
      if (exportId !== undefined) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '导出分享包只接受 GET。' })
          return
        }
        handleWorkflowBundleExport(workflowDir, exportId, res)
        return
      }
      const id = workflowIdFromPath(sub)
      if (id === undefined) {
        sendJson(res, 404, { ok: false, error: 'unknown-route', message: '缺少工作流 id。' })
        return
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        handleWorkflowDetail(workflowDir, id, res)
        return
      }
      if (req.method === 'POST') {
        await handleWorkflowUpdate(workflowDir, id, res, req)
        return
      }
      // 删模板：连 `.schema.json` / `.meta.json` 一起走（`removeWorkflow` 的实现）。
      // 面板上有二次确认 —— 删掉的是模板本身，不是产物。
      if (req.method === 'DELETE') {
        const removed = driver !== undefined ? driver.workflows.remove(id) : removeWorkflow(workflowDir, id)
        // 复核主文件是否真的没了。`removeWorkflow` 的布尔看不出"删掉了几个"，
        // 而把权限失败（被占用 / 只读）当成"不存在"会让用户以为模板已经删了。
        if (fs.existsSync(path.join(workflowDir, `${id}.json`))) {
          sendJson(res, 500, {
            ok: false,
            error: 'delete-failed',
            message: `删不掉 ${id}.json：可能被占用或没有权限。`,
          })
          return
        }
        if (removed === false) {
          sendJson(res, 404, { ok: false, error: 'no-workflow', message: `没有这个工作流：${id}` })
          return
        }
        sendJson(res, 200, { ok: true, workflowId: id })
        return
      }
      sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '这个接口只接受 GET / POST / DELETE。' })
    },
  }
}
