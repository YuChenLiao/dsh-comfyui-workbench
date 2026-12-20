import fs from 'node:fs'
import path from 'node:path'

import { getSharedSkillReadGate, hasPreset, normalizedPresets, reconcileHistoricalVars } from '../../workflow/index.js'
import { resolveOutputDir } from '../../foundation/paths.js'
import { applyOverrides, BG_WATCH_MAX_MS, codeOrDefault, finalStateOf, hasWatcher, overrideNotes, recallRun, recordArtifacts, resumeRun, stopWatcher, submitWorkflow, sweepRun, waitForRun, watchRun } from '../../run/index.js'
import type { PendingRun, RunOutcome } from '../../run/index.js'
import { buildSurface, readEntry } from '../../workflow/index.js'
import { detectFormat, formatHint } from '../../workflow/detect.js'
import type { ApiWorkflow, WorkflowIOSurface } from '../../workflow/types.js'
import { asRecord, asString, resolveWait, waitSchema } from '../types.js'
import type { ToolDeps, ToolSpec } from '../types.js'
import { attachDriverBackground, pollViaDriver, shouldUseDriverRuns, submitViaDriver } from './driver-bg.js'

/**
 * 图片产物只以文件路径交付。
 *
 * 宿主把工具结果的每个块都当结构化内容重建模型请求：`{ type: 'image' }` 必须携带
 * 附件引用（attachment），裸 base64 的 MCP 风格图片块会让请求装配读到 undefined
 * 的 attachment 而抛错，并被 LLM 适配器包装成不可恢复的 TRANSPORT 失败。该失败会
 * 永久留在会话历史里，之后每次请求都失败。因此这里不再产出图片块。
 */

/** 已解析并备好 IO 面的工作流。 */
interface LoadedWorkflow {
  workflowId: string
  workflow: ApiWorkflow
  surface: WorkflowIOSurface
  /** 模板的预设表（ 的 ）。 */
  presets: Record<string, Record<string, unknown>>
  /** 来自工作流目录的已入库模板（临时 path 不走 Skill 门禁）。 */
  fromLibrary: boolean
  skillHash?: string
  skillAck?: string
  skillSummary?: string
  skillHighlights?: string
}

/** 从 workflow 参数里取模板：优先 { id }，其次 { path }。 */
function loadWorkflow(deps: ToolDeps, args: Record<string, unknown>): LoadedWorkflow {
  const spec = asRecord(args.workflow)
  const id = asString(spec.id).trim()
  if (id !== '') {
    const entry = deps.driver !== undefined ? deps.driver.workflows.get(id) : readEntry(deps.workflowsDir, id)
    if (entry === undefined) throw new Error(`没有这个工作流：${id}。先用 comfyui_workflow 看有哪些。`)
    // 停用的工作流不该被执行：管理员关掉它通常是有原因的（吃显存、只在特定机器上能跑）。
    if (!entry.surface.enabled) {
      throw new Error(`工作流 ${id} 已被停用，不能执行。需要的话在工作流管理面板里重新启用。`)
    }
    return {
      workflowId: id,
      workflow: entry.workflow,
      surface: entry.surface,
      presets: normalizedPresets(entry.meta?.presets),
      fromLibrary: true,
      ...(entry.skill === undefined ? {} : {
        skillHash: entry.skill.hash,
        skillAck: entry.skill.ack,
        skillSummary: entry.skill.summary,
        skillHighlights: entry.skill.highlights,
      }),
    }
  }

  const filePath = asString(spec.path).trim()
  if (filePath === '') throw new Error('需要 workflow：{"id":"…"} 或 {"path":"…"}。')

  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    throw new Error(`读不了工作流文件：${error instanceof Error ? error.message : String(error)}`)
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('工作流文件不是 JSON 对象。')
  // 描述里承诺了"path 必须是 API 格式"，这里就得真的验 —— 否则模型传 UI 格式时
  // 拿到的是 ComfyUI 层那句晦涩报错，而不是下面这句能照做的指引。
  const format = detectFormat(raw)
  if (format !== 'api') throw new Error(formatHint(format))
  const workflow = raw as ApiWorkflow
  const workflowId = path.basename(filePath, path.extname(filePath))
  // 单文件模式：临时算一份 IO 面，保证变量校验与模板走同一套规则。
  return { workflowId, workflow, surface: buildSurface({ workflowId, workflow }), presets: {}, fromLibrary: false }
}

/** 静默后台收尾：只更新注册表、落盘登记索引并尝试登记交付物，绝不唤醒对话。 */
function sweepFallback(
  deps: ToolDeps,
  promptId: string,
  workflowId: string,
  outputDir: string,
  context: {
    workflowHash: string
    tags?: string[]
    onDeliverables?: (files: ReadonlyArray<{ path: string; description?: string }>) => void
  },
): void {
  sweepRun({
    client: deps.client!,
    promptId,
    workflowId,
    outputDir,
    intervalMs: deps.pollIntervalMs,
    maxWaitMs: BG_WATCH_MAX_MS,
    registry: deps.runs,
    progressStream: deps.progressStream?.() === true,
    // 这条路径是"静默后台 / 没有 agent 可通知"时的兜底，产物仍要进索引 ——
    // 否则用户会发现"图出来了，但相册里按标签搜不到"。
    onCollected: outcome => {
      recordArtifacts(outcome, {
        index: deps.index,
        workflowId,
        workflowHash: context.workflowHash,
        ...(context.tags === undefined ? {} : { tags: context.tags }),
        ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
      })
      context.onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))
    },
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  })
}

/** 批量提交复用同一套加载与校验规则（导出给 `run-batch` 用）。 */
export function loadWorkflowForBatch(
  deps: ToolDeps,
  args: Record<string, unknown>,
): LoadedWorkflow {
  return loadWorkflow(deps, args)
}

/**
 * `comfyui_run`：跑一次工作流。
 *
 * 产物只以路径 + 原始像素尺寸的文本交付：宿主的工具结果不能承载二进制图片，
 * 而尺寸必须写清楚 —— 只给压缩图会让模型以为原图就那么大，下一轮按错的尺寸设参数，
 * 产物必然糊。
 *
 * @param deps - 依赖。
 */
export function runTool(deps: ToolDeps): ToolSpec {
  return {
    name: 'comfyui_run',
    description:
      '执行一个 ComfyUI 工作流（兼容本机 ComfyUI 与云端驱动 Comfy Cloud / 反代镜像 / RunningHub），或传 `promptId` 续查已提交但未完成的任务。'
      + '**本机模式下服务没在跑会自动拉起**（默认最多等 3 分钟），不用先手动启动，也**不要**去 kill 或重启它；云端模式直连远端并自动下载产物落盘。'
      + '参数用 `vars` 传（可用 `preset` 铺底，首次使用含 Skill 模板可传 `workflow.skillAck` 过门禁；键名用 `comfyui_workflow` 查）。'
      + '**改参数一律用 vars，不要为了改参数去复制或改写工作流 JSON** —— 只有要改结构（增删节点、换连线）时才碰文件。'
      + '默认按配置 `runWait`（内置 async）提交后立刻返回 `promptId`，后台静默收图落盘并更新卡片（可用 `comfyui_runs` 查状态，提醒策略由 `notifyMode` 控制）；返回值包含产物路径与原始像素尺寸，需要看图时按路径读取原图。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: [],
      properties: {
        promptId: {
          type: 'string',
          description: '续查一次已提交但还没出完的运行（上一次返回里给的 promptId）。传了它就不用再给 workflow。',
        },
        workflow: {
          type: 'object',
          description:
            '工作流标识。**优先用 {"id":"sdxl"}** —— 指向工作流目录里的模板，配合 vars 改参数，这是常规路径。'
            + '{"path":"D:/某处/workflow.json"} 只用于目录之外的临时文件，且必须是 **API 格式**；'
            + 'UI 格式（带 nodes + links 的界面工程文件）不能直接提交，要先在 ComfyUI 里「Export (API)」。',
          properties: {
            id: { type: 'string' },
            path: { type: 'string' },
            skillAck: {
              type: 'string',
              description: '可选：comfyui_workflow inspect 返回的 skillAck 凭证（证明当前上下文已读 Skill，抵抗服务重启与上下文压缩）。',
            },
          },
        },
        vars: {
          type: 'object',
          description: '变量绑定。键必须是该工作流的输入名；不认识的键会报错而不是被忽略。',
          additionalProperties: true,
        },
        preset: {
          type: 'string',
          description: '套用一个预设（模板 `.meta.json` 里配好的一组默认 vars）。预设先铺底，'
            + '同时传的 `vars` 覆盖它。用 `comfyui_workflow` 看有哪些预设。',
        },
        outputPath: { type: 'string', description: '产物落盘目录（仅接受目录路径，不要带文件名如 .png）；不传用配置的 outputDir' },
        ...waitSchema(
          '要不要同步等到出图。不传时按配置 `runWait`（内置默认 async：提交后立刻返回 promptId，'
          + '由后台自动收图落盘并更新卡片；是否主动提醒对话由 `notifyMode` 控制，默认 off）。'
          + '高清图/视频常耗时 5~15 分钟，建议走默认 async，不要传短 wait（如 120000）去硬撞宿主工具超时；'
          + '`false` 强制不等；`true` 等到产物落盘或超时；也可以直接给毫秒数表示上限。'),
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: '产物标签，登记进资产索引便于之后筛选。同步与异步都会登记（异步路径由后台在收产物时写入），标签同时落进 sidecar，重建索引也不会丢。',
        },

      },
    },
    outputSchema: { type: 'object', additionalProperties: true },
    async execute(args, exec) {
      const sessionDir = exec?.sessionDir ?? deps.resolveSessionDirFor?.(undefined)
      const onDeliverables = exec?.onDeliverables
      const notifyMode = deps.notifyMode?.() ?? 'off'
      const effectiveDeliverNotice = notifyMode === 'off' ? undefined : exec?.deliverNotice

      // 续查：上一次调用超时返回 pending 后，用 promptId 回来问结果。
      const resumeId = asString(args.promptId).trim()
      if (resumeId !== '') {
        let resumeOutputDir: string
        try {
          // 续查也要用会话级目录，否则用户手动带 promptId 回来问结果时，产物会落到
          // 启动期那个（多工作区下不相关的）目录里。
          const fallbackDir = exec?.outputDir ?? (sessionDir !== undefined && deps.driver !== undefined
            ? deps.driver.runs.resolveOutputDir(sessionDir)
            : (deps.resolveOutputDirFor?.(sessionDir) ?? deps.outputDir))
          resumeOutputDir = resolveOutputDir(
            asString(args.outputPath),
            sessionDir,
            fallbackDir,
          )
        } catch (error) {
          return { ok: false, code: 'invalid_output_path', message: error instanceof Error ? error.message : String(error) }
        }
        try {
          if (deps.driver !== undefined) deps.driver.runs.assertWritable(resumeOutputDir, sessionDir)
          else deps.assertWritable(resumeOutputDir, sessionDir)
        } catch (error) {
          return { ok: false, code: 'forbidden_output', message: error instanceof Error ? error.message : String(error) }
        }

        const { shouldWait: resumeShouldWait, waitMs: resumeWaitMs } = resolveWait(deps, args.wait)
        const knownBefore = recallRun(resumeId)
        const recordBefore = deps.runs.get(resumeId)
        const resumeWorkflowId = knownBefore?.workflowId ?? recordBefore?.workflowId ?? 'unknown'
        const resumeWorkflowHash = knownBefore?.workflowHash ?? ''
        const resumeTags = knownBefore?.tags

        try {
          if (shouldUseDriverRuns(deps)) {
            const outcome = await pollViaDriver(deps, resumeId, {
              outputDir: resumeOutputDir,
              workflowId: resumeWorkflowId,
              workflowHash: resumeWorkflowHash,
              shouldWait: resumeShouldWait,
              waitMs: resumeWaitMs,
              ...(resumeTags === undefined ? {} : { tags: resumeTags }),
              exec,
            })
            if ('pending' in outcome) {
              const canNotify = effectiveDeliverNotice !== undefined
              if (!hasWatcher(resumeId)) {
                attachDriverBackground(deps, {
                  promptId: resumeId,
                  outputDir: resumeOutputDir,
                  workflowId: resumeWorkflowId,
                  workflowHash: resumeWorkflowHash,
                  ...(resumeTags === undefined ? {} : { tags: resumeTags }),
                  notifyMode,
                  deliverNotice: effectiveDeliverNotice,
                  onDeliverables,
                })
              }
              return {
                ...formatOutcome(outcome, deps),
                detached: true,
                hint: canNotify
                  ? '任务已在后台正常运行，请不要重复调用 comfyui_run 并直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。出图完成后会在新回合提醒一次；也可在新回合用 comfyui_runs 查看或传 promptId 续查。'
                  : '任务已在后台正常运行，请不要重复调用 comfyui_run 并直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。后台会自动收图落盘并更新卡片；新回合可用 comfyui_runs 查看或传 promptId 续查。',
              }
            }
            stopWatcher(resumeId)
            onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))
            return formatOutcome(outcome, deps)
          }

          // 续查同样遵守 wait 参数：传了 wait: 120000 / true（或全局 sync）时阻塞等到出图或超时，
          // 而不是无视 wait 立刻返回 waitedMs: 0。
          const outcome = resumeShouldWait
            ? await waitForRun(deps.client!, resumeId, {
              timeoutMs: resumeWaitMs,
              pollIntervalMs: deps.pollIntervalMs,
              fallback: {
                outputDir: resumeOutputDir,
                workflowId: resumeWorkflowId,
                workflowHash: resumeWorkflowHash,
                ...(knownBefore?.effective === undefined ? {} : { effective: knownBefore.effective }),
                ...(resumeTags === undefined ? {} : { tags: resumeTags }),
              },
              signal: exec?.signal,
              registry: deps.runs,
              progressStream: deps.progressStream?.() === true,
              onProgress: exec?.onProgress,
              logger: deps.logger,
            })
            : await resumeRun(deps.client!, resumeId, { outputDir: resumeOutputDir })

          if ('pending' in outcome) {
            // 续查确认任务仍在跑：绝不把活跃记录覆写成终态 unknown；
            // 若后台还没有 watcher 在盯（例如进程重启过或历史记录），顺手挂上后台接管继续收图。
            const canNotify = effectiveDeliverNotice !== undefined
            deps.runs.upsert(
              resumeId,
              resumeWorkflowId,
              { state: recordBefore?.state === 'unknown' ? 'running' : 'queued', ...(recordBefore === undefined && exec?.callId !== undefined ? { callId: exec.callId } : {}) },
              knownBefore === undefined ? undefined : { submittedAt: knownBefore.submittedAt },
            )
            if (!hasWatcher(resumeId)) {
              if (effectiveDeliverNotice === undefined) {
                sweepFallback(deps, resumeId, resumeWorkflowId, resumeOutputDir, {
                  workflowHash: resumeWorkflowHash,
                  ...(resumeTags === undefined || resumeTags.length === 0 ? {} : { tags: resumeTags }),
                  ...(onDeliverables === undefined ? {} : { onDeliverables }),
                })
              } else {
                watchRun({
                  client: deps.client!,
                  deliverNotice: effectiveDeliverNotice,
                  promptId: resumeId,
                  outputDir: resumeOutputDir,
                  intervalMs: deps.pollIntervalMs,
                  maxWaitMs: BG_WATCH_MAX_MS,
                  notifyMode,
                  registry: deps.runs,
                  progressStream: deps.progressStream?.() === true,
                  onCollected: collected => {
                    recordArtifacts(collected, {
                      index: deps.index,
                      workflowId: collected.workflowId !== '' ? collected.workflowId : resumeWorkflowId,
                      workflowHash: resumeWorkflowHash,
                      ...(resumeTags === undefined || resumeTags.length === 0 ? {} : { tags: resumeTags }),
                      ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
                    })
                    onDeliverables?.(collected.artifacts.map(artifact => ({ path: artifact.path })))
                  },
                  ...(deps.logger === undefined ? {} : { logger: deps.logger }),
                })
              }
            }
            const formatted = formatOutcome(outcome, deps)
            return {
              ...formatted,
              detached: true,
              hint: canNotify
                ? '任务已在后台正常运行，请不要重复调用 comfyui_run 启动新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。出图完成后会自动收进相册并在新回合提醒一次；也可在新回合传此 promptId 续查。'
                : '任务已在后台正常运行，请不要重复调用 comfyui_run 启动新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。后台会自动收图落盘并更新卡片（当前未开启主动对话提醒）；新回合可用 comfyui_runs 查看状态或传此 promptId 续查。',
            }
          }

          // 续查已经拿到成图：立刻停掉后台 watcher，防止几秒后重复推送一条完成通知。
          stopWatcher(resumeId)
          deps.runs.upsert(resumeId, resumeWorkflowId, {
            state: 'done',
            finishedAt: Date.now(),
            queuePosition: undefined,
            progress: undefined,
            artifacts: outcome.artifacts.map(artifact => ({
              path: artifact.path,
              bytes: artifact.bytes,
              ...(artifact.width === undefined ? {} : { width: artifact.width }),
              ...(artifact.height === undefined ? {} : { height: artifact.height }),
            })),
          }, {
            ...(knownBefore === undefined ? {} : { submittedAt: knownBefore.submittedAt }),
            durationMs: outcome.durationMs,
          })
          // 续查拿到了产物：索引与交付物都要补齐。
          // 与还活着的 watcher 撞车时由 `recordArtifacts` 的去重挡住（同一 promptId+path）。
          const known = recallRun(resumeId) ?? knownBefore
          recordArtifacts(outcome, {
            index: deps.index,
            workflowId: outcome.workflowId,
            workflowHash: known?.workflowHash ?? resumeWorkflowHash,
            ...(known?.tags === undefined ? {} : { tags: known.tags }),
            ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
          })
          onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))
          return formatOutcome(outcome, deps)
        } catch (error) {
          // 续查失败同样按二维判据收敛：中断写 cancelled、确定失败写 failed、网络类写 unknown
          const code = codeOrDefault(error, 'wait_failed')
          const finalState = finalStateOf(error)
          if (finalState !== 'unknown') {
            stopWatcher(resumeId, { cancelled: finalState === 'cancelled' })
          }
          deps.runs.upsert(resumeId, resumeWorkflowId, {
            state: finalState,
            finishedAt: finalState === 'unknown' ? undefined : Date.now(),
            queuePosition: undefined,
            progress: undefined,
            error: { code, message: error instanceof Error ? error.message : String(error) },
          }, knownBefore === undefined ? undefined : { submittedAt: knownBefore.submittedAt })
          return failureOf(error)
        }
      }

      const loaded = loadWorkflow(deps, args)
      if (loaded.fromLibrary) {
        const ack = asString(asRecord(args.workflow).skillAck)
        const gateCheck = (deps.skillGate ?? getSharedSkillReadGate()).check({
          mode: deps.workflowSkillGate?.() ?? 'with-skill',
          sessionId: exec?.sessionId,
          contextEpoch: exec?.contextEpoch,
          workflowId: loaded.workflowId,
          currentHash: loaded.skillHash,
          ...(ack === '' ? {} : { ack }),
          ...(loaded.skillAck === undefined ? {} : { expectedAck: loaded.skillAck }),
        })
        if (!gateCheck.allowed) {
          return {
            ok: false,
            code: gateCheck.code,
            reason: gateCheck.reason,
            workflowId: gateCheck.workflowId,
            ...(gateCheck.skillHash === undefined ? {} : { skillHash: gateCheck.skillHash }),
            recommendedInspect: { workflowId: gateCheck.workflowId, section: 'skill' },
            message: gateCheck.message,
          }
        }
      }

      const fallbackDir = exec?.outputDir ?? (sessionDir !== undefined && deps.driver !== undefined
        ? deps.driver.runs.resolveOutputDir(sessionDir)
        : (deps.resolveOutputDirFor?.(sessionDir) ?? deps.outputDir))
      let outputDir: string
      try {
        outputDir = resolveOutputDir(
          asString(args.outputPath),
          sessionDir,
          fallbackDir,
        )
      } catch (error) {
        return { ok: false, code: 'invalid_output_path', message: error instanceof Error ? error.message : String(error) }
      }
      // `wait` 一参两用：布尔表示等不等，数字表示"等，但最多这么久"。规则见 parseWait。
      const { shouldWait, waitMs } = resolveWait(deps, args.wait)

      // `RunOptions.timeoutMs` 是必填字段，但 submitWorkflow 内部并不读它 ——
      // 单次 HTTP 由 ComfyClient 的 requestTimeoutMs 管，等服务就绪由 readyTimeoutMs 管。
      // 这里照传配置值只是为了满足类型，不再是"提交超时"。
      const submitTimeoutMs = deps.timeoutMs

      // 一次性覆盖：来自 comfyui_workflow_edit（persist=false）。用完即清。
      //
      // 必须走 applyOverrides 而不是直接改 workflow —— applyVariables 会按 slot.default
      // 重写每个槽位绑定的路径，直改的值会被冲掉（无 default 的必填槽位更会直接抛
      // variable_unbound）。详见 shared/run/overrides.ts 的说明。
      // 先校验目录权限，再应用覆盖。反过来的话，本次被拒时覆盖已经被消耗掉了 ——
      // 用户改完权限重跑，参数会静默回到模板值，而他以为自己改过。
      try {
        if (deps.driver !== undefined) deps.driver.runs.assertWritable(outputDir, sessionDir)
        else deps.assertWritable(outputDir, sessionDir)
      } catch (error) {
        return { ok: false, code: 'forbidden_output', message: error instanceof Error ? error.message : String(error) }
      }

      const pending = deps.overrides.get(loaded.workflowId)
      // 预设：先套一组默认 vars，显式传入的 vars 覆盖它。
      // 名字拼错时把可用预设列出来 —— 静默忽略会让人以为预设没生效。
      const presetName = asString(args.preset).trim()
      const explicitVars = asRecord(args.vars)
      let mergedVars = explicitVars
      if (presetName !== '') {
        // hasOwn： /  会踩原型链，静默当空预设提交
        const preset = hasPreset(loaded.presets, presetName) ? loaded.presets[presetName] : undefined
        if (preset === undefined) {
          const names = Object.keys(loaded.presets)
          return {
            ok: false,
            code: 'preset_unknown',
            // 用 `message` 而不是 `error`：这个文件的 render 只读 message / hint，
            // 用 error 的话模型只会看到一句「执行失败。」，可用预设列表根本到不了
            message: names.length === 0
              ? `工作流 ${loaded.workflowId} 没有配置任何预设。`
              : `没有叫「${presetName}」的预设。可用：${names.join(' / ')}。`,
          }
        }
        const reconciled = reconcileHistoricalVars(loaded.surface.inputs, preset)
        mergedVars = { ...reconciled.vars, ...explicitVars }
      }
      const applied = applyOverrides(
        loaded.workflow as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>,
        loaded.surface,
        mergedVars,
        pending,
      )
      const preNotes: string[] = [...overrideNotes(applied)]
      // 标签在提交前就要定下来：异步路径的登记发生在后台 watcher 里，那时这里已经返回了。
      // 只留字符串，非字符串项直接丢掉（宿主传来的数组可能是任意类型）。
      const tags = Array.isArray(args.tags) ? args.tags.filter((tag): tag is string => typeof tag === 'string') : []

      try {
        // 当工具仅通过 driver 构造或驱动不支持 /object_info（如 RunningHub 云端）时直接走 driver.runs.submit
        if (shouldUseDriverRuns(deps)) {
          const outcome = await submitViaDriver(deps, {
            workflowId: loaded.workflowId,
            workflow: loaded.workflow,
            slots: loaded.surface.inputs,
            vars: applied.vars,
            outputDir,
            workflowHash: loaded.surface.workflowHash,
            ...(pending !== undefined && pending.length > 0 ? { patches: pending } : {}),
            shouldWait,
            waitMs,
            ...(tags.length === 0 ? {} : { tags }),
            exec,
          })
          if (pending !== undefined && pending.length > 0) deps.overrides.delete(loaded.workflowId)
          if ('pending' in outcome) {
            attachDriverBackground(deps, {
              promptId: outcome.promptId,
              outputDir,
              workflowId: loaded.workflowId,
              workflowHash: loaded.surface.workflowHash,
              ...(tags.length === 0 ? {} : { tags }),
              notifyMode,
              deliverNotice: effectiveDeliverNotice,
              onDeliverables,
            })
          } else {
            onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))
          }
          const formatted = formatOutcome(outcome, deps)
          const notes = Array.isArray(formatted.notes)
            ? [...preNotes, ...(formatted.notes as string[])]
            : preNotes
          return { ...formatted, workflowId: loaded.workflowId, notes }
        }
        const submitted = await submitWorkflow({
          timeoutMs: submitTimeoutMs,
          client: deps.client!,
          workflow: loaded.workflow,
          slots: loaded.surface.inputs,
          vars: applied.vars,
          outputDir,

          pollIntervalMs: deps.pollIntervalMs,
          workflowId: loaded.workflowId,
          workflowHash: loaded.surface.workflowHash,
          // 提交时就交给上下文：后台 watcher 收产物时靠它把标签带回来
          ...(tags.length === 0 ? {} : { tags }),
        })

        // 登记到运行表（带上 callId，供同步等待期的对话卡片按 callId 实时轮询进度与预览）。
        deps.runs.submit(submitted.promptId, loaded.workflowId, undefined, exec?.callId)

        // 提交成功之后才消耗覆盖：参数名写错（variable_unknown）、缺节点、ComfyUI 拒收
        // 这些都不该让覆盖消失 —— 用户改完重跑，还得用它。
        if (pending !== undefined && pending.length > 0) deps.overrides.delete(loaded.workflowId)

        const attachBackground = (deliverNotice: ((text: string) => void) | undefined): void => {
          if (deliverNotice === undefined) {
            sweepFallback(deps, submitted.promptId, loaded.workflowId, outputDir, {
              workflowHash: loaded.surface.workflowHash,
              ...(tags.length === 0 ? {} : { tags }),
              ...(onDeliverables === undefined ? {} : { onDeliverables }),
            })
            return
          }
          watchRun({
            client: deps.client!,
            deliverNotice,
            promptId: submitted.promptId,
            outputDir,
            intervalMs: deps.pollIntervalMs,
            maxWaitMs: BG_WATCH_MAX_MS,
            notifyMode,
            registry: deps.runs,
            progressStream: deps.progressStream?.() === true,
            // 异步 / 转后台路径的产物从这里进索引，与同步分支共用同一份登记逻辑。
            onCollected: collected => {
              recordArtifacts(collected, {
                index: deps.index,
                workflowId: loaded.workflowId,
                workflowHash: loaded.surface.workflowHash,
                ...(tags.length === 0 ? {} : { tags }),
                ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
              })
              // `exec` 仍在闭包里，callId 能对上对话里那张卡片。
              onDeliverables?.(collected.artifacts.map(artifact => ({ path: artifact.path })))
            },
            ...(deps.logger === undefined ? {} : { logger: deps.logger }),
          })
        }

        // 默认异步：提交完就把控制权交回对话。出图要几分钟，
        // 让工具调用一直挂着会让用户以为连接断了。
        if (!shouldWait) {
          const canNotify = effectiveDeliverNotice !== undefined
          attachBackground(effectiveDeliverNotice)
          return {
            ok: true,
            pending: true,
            promptId: submitted.promptId,
            waitedMs: 0,
            message: `已提交（promptId ${submitted.promptId}），ComfyUI 正在后台出图。`,
            hint: canNotify
              ? '任务已提交并在后台正常运行，请不要重复调用 comfyui_run 启动新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。出图完成后会在新回合提醒一次（含产物路径）；也可在新回合用 comfyui_runs 查看进度或传 promptId 续查。'
              : '任务已提交并在后台正常运行，请不要重复调用 comfyui_run 启动新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。后台会自动收图落盘、登记相册并更新对话卡片（当前未开启主动对话提醒）；新回合可用 comfyui_runs 查看或用 comfyui_run 传 promptId 续查。',
            notes: [...preNotes, ...submitted.notes],
          }
        }

        let outcome: Awaited<ReturnType<typeof waitForRun>>
        try {
          outcome = await waitForRun(deps.client!, submitted.promptId, {
            timeoutMs: waitMs,
            pollIntervalMs: deps.pollIntervalMs,
            fallback: {
              outputDir,
              workflowId: loaded.workflowId,
              workflowHash: loaded.surface.workflowHash,
              effective: submitted.effective,
              ...(tags.length === 0 ? {} : { tags }),
            },
            // 宿主取消（用户点停止、轮次被打断）时别再空转：立刻返回 pending 并转后台。
            // 不传的话，取消后工具会一直等到 waitMs 才返回，而宿主早已把结果改写成
            // `ABORTED` 丢掉 —— 图出来了也没人收。
            signal: exec?.signal,
            registry: deps.runs,
            progressStream: deps.progressStream?.() === true,
            onProgress: exec?.onProgress,
            logger: deps.logger,
          })
        } catch (error) {
          // 可重试的（5xx / 网络）不该让这次运行变成"失败"，更不该把记录留在 queued：
          // ComfyUI 重启窗口里很常见，任务可能还在跑。标 unknown 并给出续查方式。
          // 判据要用 finalStateOf：`cancelled` 表示用户手动中断，`failed` 表示确定失败。
          const code = codeOrDefault(error, 'wait_failed')
          const finalState = finalStateOf(error)
          const definite = finalState === 'failed' || finalState === 'cancelled'
          const kind = (error as { kind?: unknown }).kind
          deps.runs.update(submitted.promptId, {
            state: finalState,
            finishedAt: Date.now(),
            queuePosition: undefined,
            progress: undefined,
            error: {
              code,
              message: error instanceof Error ? error.message : String(error),
              ...(typeof kind === 'string' ? { kind } : {}),
            },
          })
          if (!definite) {
            return {
              ok: true,
              pending: true,
              promptId: submitted.promptId,
              message: `提交成功，但查询状态时出错（${code}）：${error instanceof Error ? error.message : String(error)}`,
              hint: '任务可能还在 ComfyUI 那边跑，请不要重复提交新任务。稍后用 comfyui_run 传这个 promptId 续查。',
              notes: [...preNotes, ...submitted.notes],
            }
          }
          throw error
        }

        if ('pending' in outcome) {
          /**
           * 取消 ≠ 超时。
           *
           * 宿主取消后已经把这次调用改写成 `ABORTED`（`dsh-tools` 的
           * `toolAbortedResult`），不会再等结果；但 ComfyUI 侧任务仍在执行。
           * 这里必须接住后台继续收图，但**绝不在转后台瞬间立刻发 followup 唤醒对话**
           * （否则模型收到 ABORTED + 提醒极易误判重跑，造成重复出图与多次打断）。
           *
           * 注意**不能**写成 `state: 'unknown'` —— 那是终态，前端状态卡片会停表。
           */
          if (outcome.aborted === true) {
            attachBackground(effectiveDeliverNotice)
            return {
              ok: true,
              pending: true,
              detached: true,
              promptId: submitted.promptId,
              waitedMs: outcome.waitedMs,
              message: '这次调用被取消，但任务仍在 ComfyUI 侧执行，已静默转入后台收图。',
              hint: '任务已在后台正常运行，请不要重复调用 comfyui_run 启动新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。出图后会自动收进相册并更新卡片；新回合可用 comfyui_run 传 promptId 续查。',
              notes: [...preNotes, ...submitted.notes],
            }
          }
          if (outcome.reason === 'output_timeout') {
            // 图已经生成，只是同步等待预算内没下载完：保留活跃态并交后台继续下载，
            // 不能写成 `state: 'unknown'` + "仍未出图"。
            attachBackground(effectiveDeliverNotice)
            return {
              ...formatOutcome(outcome, deps),
              detached: true,
              message: `图已经生成，等了 ${Math.round(outcome.waitedMs / 1000)} 秒未完成下载，已转入后台继续取回。`,
              hint: '图已生成并正在后台取回，请不要重复提交新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询等待）；新回合可用 comfyui_run 传 promptId 续查。',
              ...((preNotes.length + submitted.notes.length) > 0 ? { notes: [...preNotes, ...submitted.notes] } : {}),
            }
          }
          // 同步 wait 超时：ComfyUI 侧仍在继续跑。必须交给后台 watcher/sweep 接管收图、
          // 落盘、写 sidecar、登记索引并收敛终态；严禁在这里提前写成终态 unknown（否则卡片
          // 立刻停表，图出完也滞留在 ComfyUI output 目录拿不回来）。
          const canNotify = effectiveDeliverNotice !== undefined
          attachBackground(effectiveDeliverNotice)
          const formatted = formatOutcome(outcome, deps)
          return {
            ...formatted,
            detached: true,
            hint: canNotify
              ? '同步等待预算已到，任务已在后台正常运行，请不要重复提交新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。出图后会自动收进相册并在新回合提醒一次；也可在新回合用 comfyui_run 传 promptId 续查。'
              : '同步等待预算已到，任务已在后台正常运行，请不要重复提交新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。后台会自动收图落盘并更新卡片（当前未开启主动对话提醒）；新回合可用 comfyui_runs 查看状态或传 promptId 续查。',
            ...((preNotes.length + submitted.notes.length) > 0 ? { notes: [...preNotes, ...submitted.notes] } : {}),
          }
        }

        // 登记索引：索引是派生（真源是 sidecar），登记失败不该让本次运行算失败。
        // 与异步路径共用 `recordArtifacts` —— 两边各写一份的话，`tags` / `workflowHash`
        // / `promptId` 迟早漂，而漂移只表现为"某些图按工作流筛不出来"，没有报错。
        recordArtifacts(outcome, {
          index: deps.index,
          workflowId: loaded.workflowId,
          workflowHash: loaded.surface.workflowHash,
          ...(tags.length === 0 ? {} : { tags }),
          ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
        })

        // 登记本轮交付物：与内置 `present` 写同一个 durable event
        // （`deliverables/presented`），对话里才会走同一套交付物渲染。
        // 仅在真的等到产物（同步成功）时登记；异步路径由 watcher 收图，那里没有 callId。
        onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))

        // wait 成功：这条必须收敛成终态，否则记录永远停在 queued。
        // watcher 只在"异步 + 有 agent"时才挂，wait 路径完全绕过它。
        deps.runs.update(submitted.promptId, {
          state: 'done',
          finishedAt: Date.now(),
          queuePosition: undefined,
          progress: undefined,
          artifacts: outcome.artifacts.map(artifact => ({
            path: artifact.path,
            bytes: artifact.bytes,
            ...(artifact.width === undefined ? {} : { width: artifact.width }),
            ...(artifact.height === undefined ? {} : { height: artifact.height }),
          })),
        })

        // `outcome.notes` 是产物收集阶段的备注；提交时那条 `node_errors` 警告在
        // `submitted.notes` 里 —— 不合并就会在**最主路径**（wait 同步出图）上丢掉。
        const notes = [...preNotes, ...submitted.notes, ...outcome.notes]


        return {
          ok: true,
          workflowId: outcome.workflowId !== '' ? outcome.workflowId : loaded.workflowId,
          promptId: outcome.promptId,
          durationMs: outcome.durationMs,
          artifacts: outcome.artifacts,
          effectiveVars: outcome.effective,
          notes,
        }
      } catch (error) {
        return failureOf(error)
      }
    },
  }
}

/** 把完成/未完成两种结果统一成工具返回值。 */
function formatOutcome(
  outcome: RunOutcome | PendingRun,
  _deps: ToolDeps,
): Record<string, unknown> {
  if ('pending' in outcome) {
    const secs = Math.round(outcome.waitedMs / 1000)
    const message = outcome.reason === 'output_timeout'
      ? `图已经生成，等了 ${secs} 秒未完成下载。`
      : `已提交，等了 ${secs} 秒还在出图。`
    return {
      ok: true,
      pending: true,
      promptId: outcome.promptId,
      waitedMs: outcome.waitedMs,
      message,
      hint: outcome.hint,
    }
  }
  return {
    ok: true,
    promptId: outcome.promptId,
    workflowId: outcome.workflowId,
    durationMs: outcome.durationMs,
    artifacts: outcome.artifacts,
    effectiveVars: outcome.effective,
    notes: outcome.notes,
  }
}

/** 失败统一出口。 */
function failureOf(error: unknown): Record<string, unknown> {
  const bag = error !== null && typeof error === 'object' ? (error as { code?: unknown; hint?: unknown }) : null
  const code = typeof bag?.code === 'string' ? bag.code : 'execution_failed'
  const cancelled = code === 'execution_interrupted' || code === 'cancelled'
  return {
    ok: false,
    code,
    ...(cancelled ? { cancelled: true } : {}),
    message: error instanceof Error ? error.message : String(error),
    ...(typeof bag?.hint === 'string' ? { hint: bag.hint } : {}),
  }
}
