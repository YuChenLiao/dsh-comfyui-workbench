/**
 * `RunningHubDriver`：节点覆写型托管云驱动（RunningHub OpenAPI）。
 *
 * 与标准 ComfyUI `/prompt` + `/object_info` 协议不同，RunningHub 通过 `webappId` / `workflowId`
 * 与 `nodeInfoList: [{ nodeId, fieldName, fieldValue }]` 提交任务。本驱动复用工作流模板的
 * `IOSlot.bind`（含 `string[]` 一对多联动）直接生成 `nodeInfoList`，并支持图片槽位预上传、
 * 任务轮询、`AbortSignal` 云端取消、产物安全下载与标准 sidecar 落盘。
 */
import fs from 'node:fs'
import path from 'node:path'

import type { DoctorReport } from '../comfy/doctor.js'
import { RunError } from '../comfy/errors.js'
import { fetchViewWithSafeRedirects } from '../comfy/http-cloud.js'
import type { ServiceStatus } from '../comfy/supervisor.js'
import { saveExternalArtifacts } from '../run/artifacts.js'
import type { PendingRun, RunOutcome } from '../run/runner.js'
import { readEntry } from '../workflow/store.js'
import type { IOSlot } from '../workflow/types.js'
import { bindTargetsOf, VariableError } from '../workflow/variables.js'
import type { CloudDriverDeps } from './cloud-comfy.js'
import { createRunningHubTaskManager } from './runninghub-tasks.js'
import type { RunningHubTaskContext } from './runninghub-tasks.js'
import { createAssetsOps, createMaterialsOps, createWorkflowOps, readWorkflowCount } from './shared-ops.js'
import type { LocalDriverDelegates } from './shared-ops.js'
import type { DriverRunSubmitInput, WorkbenchDriver } from './types.js'

export interface RunningHubNodeInfo {
  nodeId: string
  fieldName: string
  fieldValue: string | number | boolean
}

function coerceSlotValue(slot: IOSlot, value: unknown): string | number | boolean {
  if (slot.type === 'number') {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
    throw new VariableError('variable_type', `参数 ${slot.name} 需要数字，收到 ${JSON.stringify(value)}。`, { slot: slot.name })
  }
  if (slot.type === 'boolean') {
    if (typeof value === 'boolean') return value
    throw new VariableError('variable_type', `参数 ${slot.name} 需要 true / false，收到 ${JSON.stringify(value)}。`, { slot: slot.name })
  }
  if (slot.type === 'enum') {
    const text = String(value)
    if (slot.options !== undefined && slot.options.length > 0 && !slot.options.includes(text)) {
      throw new VariableError('variable_type', `参数 ${slot.name} 只接受：${slot.options.join(' / ')}。`, { slot: slot.name })
    }
    return text
  }
  if (slot.type === 'image' || slot.type === 'mask' || slot.type === 'audio') {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new VariableError('variable_type', `参数 ${slot.name} 需要${slot.type === 'audio' ? '音频' : '图片'}路径或文件名。`, { slot: slot.name })
    }
    return value
  }
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  throw new VariableError('variable_type', `参数 ${slot.name} 需要字符串，收到 ${JSON.stringify(value)}。`, { slot: slot.name })
}

/**
 * 将 `IOSlot[]` + `vars` 通过 `IOSlot.bind`（支持一对多 `string[]`）映射为 RunningHub `nodeInfoList`。
 */
export function buildNodeInfoList(
  slots: readonly IOSlot[],
  vars: Record<string, unknown>,
): { nodeInfoList: RunningHubNodeInfo[]; effective: Record<string, unknown> } {
  const known = new Set(slots.map(slot => slot.name))
  const unknown = Object.keys(vars).filter(key => !known.has(key))
  if (unknown.length > 0) {
    throw new VariableError('variable_unknown', `工作流没有这些参数：${unknown.join('、')}。`, { unknown })
  }

  const missing: string[] = []
  const effective: Record<string, unknown> = {}
  const nodeInfoList: RunningHubNodeInfo[] = []

  for (const slot of slots) {
    const provided = vars[slot.name]
    const rawValue = provided === undefined ? slot.default : provided
    if (rawValue === undefined || rawValue === '') {
      if (slot.required) missing.push(slot.name)
      continue
    }
    const coerced = coerceSlotValue(slot, rawValue)
    effective[slot.name] = coerced
    for (const target of bindTargetsOf(slot.bind)) {
      const parts = target.split('.')
      if (parts.length !== 3 || parts[1] !== 'inputs') continue
      const nodeId = parts[0]
      const fieldName = parts[2]
      if (nodeId === undefined || fieldName === undefined || nodeId === '' || fieldName === '') continue
      nodeInfoList.push({ nodeId, fieldName, fieldValue: coerced })
    }
  }

  if (missing.length > 0) {
    throw new VariableError('variable_unbound', `缺少必填参数：${missing.join('、')}。`, { missing })
  }
  return { nodeInfoList, effective }
}

export function createRunningHubDriver(deps: CloudDriverDeps): WorkbenchDriver {
  const {
    settings,
    runs,
    workflowsDir,
    outputDir,
    uploadsDir,
    materialRegistry,
    resolveHostDirs,
    assertWritable,
    resolveOutputDirFor,
    logger,
  } = deps
  const delegates: LocalDriverDelegates = deps.delegates ?? {}
  const endpoint = settings.cloud.endpoint
  const apiKey = settings.cloud.apiKey
  const defaultPollMs = settings.cloud.runninghub.pollIntervalMs

  const assetsOps = createAssetsOps({ settings, outputDir, resolveHostDirs, delegates })

  /** 把 fetch 层的中断 / 网络错误归一成带 code 的 RunError（AbortError 没有 code，会被误判成执行失败）。 */
  const guardFetch = async (label: string, signal: AbortSignal | undefined, call: () => Promise<Response>): Promise<Response> => {
    try {
      return await call()
    } catch (error) {
      if (signal?.aborted === true) throw new RunError('cancelled', '已取消。')
      throw new RunError(
        'comfy_unreachable',
        `RunningHub 请求失败（${label}）：${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  const postJson = async (apiPath: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> => {
    const timeoutSignal = AbortSignal.timeout(settings.timeoutMs)
    const combined = signal === undefined ? timeoutSignal : AbortSignal.any([timeoutSignal, signal])
    const res = await guardFetch(apiPath, signal, () => fetch(`${endpoint}${apiPath}`, {
      method: 'POST',
      headers: {
        ...settings.headers,
        'Content-Type': 'application/json',
        ...(apiKey !== '' ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(payload),
      signal: combined,
    }))
    if (res.status === 401 || res.status === 403) {
      throw new RunError('auth_failed', `RunningHub 鉴权失败（HTTP ${res.status}）`, '检查 RunningHub API Key 是否正确。')
    }
    if (!res.ok) {
      throw new RunError('comfy_unreachable', `RunningHub 接口 ${apiPath} 返回 HTTP ${res.status}`)
    }
    const parsed: unknown = await res.json()
    if (parsed === null || typeof parsed !== 'object') {
      throw new RunError('submit_rejected', `RunningHub ${apiPath} 返回格式无效`)
    }
    return parsed as Record<string, unknown>
  }

  const uploadLocalMedia = async (filePath: string, fileType: 'image' | 'audio' = 'image', signal?: AbortSignal): Promise<string> => {
    const resolved = path.resolve(filePath)
    const inUploads = resolved.startsWith(path.resolve(uploadsDir))
    if (!inUploads && !assetsOps.isAuthorizedPath(resolved)) {
      throw new RunError('submit_rejected', `禁止上传未授权路径文件到云端：${filePath}`)
    }
    const bytes = fs.readFileSync(resolved)
    const form = new FormData()
    form.append('apiKey', apiKey)
    form.append('fileType', fileType)
    form.append('file', new Blob([bytes]), path.basename(resolved))

    const timeoutSignal = AbortSignal.timeout(settings.timeoutMs)
    const combined = signal === undefined ? timeoutSignal : AbortSignal.any([timeoutSignal, signal])
    const res = await guardFetch('upload', signal, () => fetch(`${endpoint}/task/openapi/upload`, {
      method: 'POST',
      headers: { ...settings.headers },
      body: form,
      signal: combined,
    }))
    if (!res.ok) throw new RunError('output_unreadable', `RunningHub 上传文件失败：HTTP ${res.status}`)
    const body = (await res.json()) as { code?: unknown; msg?: unknown; data?: { fileName?: unknown } }
    const fileName = typeof body.data?.fileName === 'string' ? body.data.fileName : ''
    if (body.code !== 0 || fileName === '') {
      throw new RunError('submit_rejected', `RunningHub 上传文件失败：${String(body.msg ?? '未知错误')}`)
    }
    return fileName
  }

  const downloadOutputs = async (
    taskId: string,
    ctx: RunningHubTaskContext,
    deadline: number,
  ): Promise<RunOutcome> => {
    const outRes = await postJson('/task/openapi/outputs', { apiKey, taskId })
    if (outRes.code !== 0 || !Array.isArray(outRes.data)) {
      throw new RunError('output_unreadable', `RunningHub 获取产物失败：${String(outRes.msg ?? '未知错误')}`)
    }
    const files: Array<{ filename: string; bytes: Buffer }> = []
    const items = outRes.data.filter((item): item is { fileUrl?: unknown; fileType?: unknown } => item !== null && typeof item === 'object')
    let idx = 0
    for (const row of items) {
      const fileUrl = typeof row.fileUrl === 'string' ? row.fileUrl.trim() : ''
      if (fileUrl === '') continue
      idx += 1
      let filename = `${taskId}-${idx}.${typeof row.fileType === 'string' && row.fileType !== '' ? row.fileType : 'png'}`
      try {
        const base = path.basename(new URL(fileUrl).pathname)
        if (base !== '' && base.includes('.')) filename = base
      } catch { /* keep fallback */ }
      const remaining = Math.max(1_000, Math.min(settings.viewTimeoutMs, deadline - Date.now()))
      const res = await fetchViewWithSafeRedirects({
        initialUrl: fileUrl, baseUrl: endpoint, headers: {}, extraAuthHeaders: [], ref: { filename }, timeoutMs: remaining,
      })
      if (!res.ok) throw new RunError('output_unreadable', `下载 RunningHub 产物失败：HTTP ${res.status}（${fileUrl}）`)
      const bytes = Buffer.from(await res.arrayBuffer())
      if (bytes.length > 0) files.push({ filename, bytes })
    }

    return saveExternalArtifacts({
      promptId: taskId,
      workflowId: ctx.workflowId,
      workflowHash: ctx.workflowHash,
      outputDir: ctx.outputDir,
      effective: ctx.effective,
      submittedAt: ctx.submittedAt,
      sourceUrl: endpoint,
      ...(ctx.tags === undefined ? {} : { tags: ctx.tags }),
      files,
    })
  }

  const taskManager = createRunningHubTaskManager({
    runs,
    defaultOutputDir: outputDir,
    defaultTimeoutMs: settings.timeoutMs,
    defaultPollMs,
    viewTimeoutMs: settings.viewTimeoutMs,
    postJson,
    apiKey,
    downloadOutputs,
  })

  const cloudStatus = (): ServiceStatus => ({
    state: 'external',
    baseUrl: endpoint,
    managed: false,
    detail: 'cloud:runninghub',
  })

  return {
    mode: 'cloud',
    capabilities: {
      graphEdit: false,
      localService: false,
      wsPreview: false,
      workflowBundle: false,
      objectInfo: false,
    },

    workflows: createWorkflowOps({
      workflowsDir,
      getObjectInfo: async () => undefined,
      logger,
      allowObjectInfo: false,
    }),

    runs: {
      list: filter => runs.list(filter),
      get: promptId => runs.get(promptId),
      activeCount: () => runs.activeCount(),
      preview: promptId => runs.preview(promptId),
      submit: async (input: DriverRunSubmitInput): Promise<RunOutcome | PendingRun> => {
        const entry = readEntry(workflowsDir, input.workflowId)
        const templateWebappId = entry?.meta?.cloud?.webappId?.trim() ?? ''
        const templateWorkflowId = entry?.meta?.cloud?.workflowId?.trim() ?? ''
        const fallbackAppId = settings.cloud.runninghub.defaultAppId.trim()
        // 严格优先级：模板 webappId > 模板 workflowId > 档案 defaultAppId
        const useWebappId = templateWebappId !== ''
          ? templateWebappId
          : (templateWorkflowId === '' ? fallbackAppId : '')
        const useWorkflowId = useWebappId === '' ? templateWorkflowId : ''
        if (useWebappId === '' && useWorkflowId === '') {
          throw new RunError(
            'submit_rejected',
            `工作流 ${input.workflowId} 未配置 RunningHub 映射（cloud.webappId / cloud.workflowId）或全局 defaultAppId。`,
            '请在工作流 .meta.json 或云端配置中填写 RunningHub App ID / Workflow ID。',
          )
        }

        const resolvedVars: Record<string, unknown> = { ...input.vars }
        for (const slot of input.slots) {
          if (slot.type !== 'image' && slot.type !== 'mask' && slot.type !== 'audio') continue
          const val = resolvedVars[slot.name]
          if (typeof val === 'string' && val.trim() !== '' && fs.existsSync(val)) {
            resolvedVars[slot.name] = await uploadLocalMedia(val, slot.type === 'audio' ? 'audio' : 'image', input.signal)
          }
        }

        let built: { nodeInfoList: RunningHubNodeInfo[]; effective: Record<string, unknown> }
        try {
          built = buildNodeInfoList(input.slots, resolvedVars)
        } catch (error) {
          if (error instanceof VariableError) {
            throw new RunError(error.code, error.message, '检查变量名与类型。', error.detail)
          }
          throw error
        }

        const apiPath = useWebappId !== '' ? '/task/openapi/ai-app/run' : '/task/openapi/create'
        const payload = useWebappId !== ''
          ? { webappId: useWebappId, apiKey, nodeInfoList: built.nodeInfoList }
          : { workflowId: useWorkflowId, apiKey, nodeInfoList: built.nodeInfoList }
        const submitRes = await postJson(apiPath, payload, input.signal)
        const dataBag = submitRes.data !== null && typeof submitRes.data === 'object'
          ? (submitRes.data as { taskId?: unknown })
          : undefined
        const taskId = typeof dataBag?.taskId === 'string' ? dataBag.taskId.trim() : ''
        if (submitRes.code !== 0 || taskId === '') {
          throw new RunError('submit_rejected', `RunningHub 提交被拒：${String(submitRes.msg ?? '缺少 taskId')}`)
        }

        const submittedAt = Date.now()
        taskManager.register(taskId, {
          outputDir: input.outputDir,
          workflowId: input.workflowId,
          workflowHash: input.workflowHash,
          effective: built.effective,
          ...(input.tags === undefined ? {} : { tags: input.tags }),
          submittedAt,
        })
        runs.submit(taskId, input.workflowId, input.batchId, input.callId)
        input.onSubmitted?.(taskId)

        const timeoutMs = input.timeoutMs ?? settings.timeoutMs
        if (timeoutMs <= 0) {
          return {
            ok: true,
            pending: true,
            promptId: taskId,
            waitedMs: 0,
            effective: built.effective,
            hint: '任务已提交到 RunningHub 并在云端后台执行，请不要重复调用 comfyui_run，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）；新回合可用 comfyui_runs 查看进度或传 promptId 续查。',
          }
        }
        const outcome = await taskManager.poll(taskId, {
          outputDir: input.outputDir,
          workflowId: input.workflowId,
          workflowHash: input.workflowHash,
          timeoutMs,
          ...(input.pollIntervalMs === undefined ? {} : { pollIntervalMs: input.pollIntervalMs }),
          ...(input.tags === undefined ? {} : { tags: input.tags }),
          signal: input.signal,
        })
        return 'pending' in outcome && outcome.effective === undefined
          ? { ...outcome, effective: built.effective }
          : outcome
      },
      poll: taskManager.poll,
      cancel: taskManager.cancel,
      recordSubmit: (promptId, workflowId, batchId, callId) => runs.submit(promptId, workflowId, batchId, callId),
      recordUpdate: (promptId, patch) => runs.update(promptId, patch),
      recordUpsert: (promptId, workflowId, patch, options) => runs.upsert(promptId, workflowId, patch, options),
      interrupt: taskManager.interrupt,
      free: async () => {},
      assertWritable: (dir, sessionDir) => assertWritable(dir, sessionDir),
      resolveOutputDir: sessionDir => (resolveOutputDirFor ? resolveOutputDirFor(sessionDir) : outputDir),
    },

    assets: assetsOps,
    materials: createMaterialsOps({ materialRegistry, uploadsDir, delegates }),

    nodes: {
      baseUrl: () => endpoint,
      status: cloudStatus,
      start: async () => false,
      stop: () => false,
      recheckExternal: async () => {
        try {
          const res = await fetch(endpoint, { method: 'HEAD', signal: AbortSignal.timeout(3_000) })
          return res.status > 0 ? 'alive' : 'gone'
        } catch {
          return 'gone'
        }
      },
      objectInfo: async () => ({}),
      lastInfoWasCached: () => false,
      systemStats: async () => ({ provider: 'runninghub', endpoint }),
      queue: async () => ({
        running: runs.list({ state: 'running', limit: 20 }).map(r => r.promptId),
        pending: runs.list({ state: 'queued', limit: 20 }).map(r => r.promptId),
      }),
      doctor: async (options): Promise<DoctorReport> => {
        let writable = true
        try {
          assertWritable(outputDir)
        } catch {
          writable = false
        }
        const wfCount = readWorkflowCount(workflowsDir)
        const hostErrors = options?.hostContractErrors ?? delegates.hostContractErrors?.() ?? []
        const items: DoctorReport['items'] = [
          endpoint !== '' && apiKey !== ''
            ? { id: 'service', title: 'RunningHub 云端服务', level: 'ok', detail: `已配置 RunningHub（${endpoint}）` }
            : { id: 'service', title: 'RunningHub 云端服务', level: 'fail', detail: '缺少 endpoint 或 apiKey', fix: '请在云端配置面板或环境变量中补全 RunningHub Endpoint 与 API Key。' },
          wfCount > 0
            ? { id: 'workflows', title: '工作流模板', level: 'ok', detail: `已启用 ${wfCount} 个（节点覆写模式）` }
            : { id: 'workflows', title: '工作流模板', level: 'warn', detail: '工作流库是空的', fix: '导入工作流模板并在 .meta.json 绑定 cloud.webappId / cloud.workflowId。' },
          writable
            ? { id: 'output', title: '产物目录', level: 'ok', detail: outputDir }
            : { id: 'output', title: '产物目录', level: 'fail', detail: `${outputDir} 不可写`, fix: '改配置里的 outputDir，或给它写权限。' },
        ]
        if (hostErrors.length > 0) {
          items.push({
            id: 'host',
            title: '宿主接口契约',
            level: hostErrors.some(e => e.severity === 'fatal') ? 'fail' : 'warn',
            detail: `检测到 ${hostErrors.length} 项宿主契约异常`,
          })
        }
        return {
          ok: !items.some(item => item.level === 'fail'),
          items,
          ...(hostErrors.length > 0 ? { hostContractErrors: [...hostErrors] } : {}),
        }
      },
      terminalSince: () => ({ lines: [], cursor: 0, dropped: 0, epoch: 'cloud-runninghub' }),
      clearTerminal: () => {},
      discover: async () => ({ probedEndpoints: [], installCandidates: [] }),
    },
  }
}
