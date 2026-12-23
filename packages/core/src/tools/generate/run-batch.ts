/**
 * `comfyui_run_batch`：一次提交多个任务。
 *
 * 为什么值得单独做一个工具：ComfyUI 自己有队列，连着 POST 几次比"调一次工具、
 * 等模型返回、再调一次"快得多 —— 后者每一轮都要把工具的 schema 与结果重新塞进
 * 上下文。批量提交在**一次工具调用里**把所有 promptId 拿回来。
 *
 * 两条设计约束：
 * - **默认按 `runWait`（内置 async）**：批量场景更不该阻塞。提交完立刻返回，出图各自推回对话。
 * - **部分失败不整体失败**：一条参数名写错不该让另外九条也发不出去。逐条报结果。
 */
import path from 'node:path'

import { submitWorkflow, waitForRun } from '../../run/runner.js'
import { recordArtifacts, sweepRun } from '../../run/index.js'
import { applyOverrides, overrideNotes } from '../../run/overrides.js'
import { BatchCollector } from '../../run/batch-notify.js'
import { BG_WATCH_MAX_MS, codeOf, finalStateOf, promptIdOf, settleRunError } from '../../run/policy.js'
import type { NotifyMode } from '../../foundation/config.js'
import { asRecord, asString, resolveWait, waitSchema } from '../types.js'
import type { ToolDeps } from '../types.js'
import type { ToolSpec } from '../types.js'
import { resolveOutputDir } from '../../foundation/paths.js'
import { watchRun } from '../../run/notify.js'
import { getSharedSkillReadGate } from '../../workflow/index.js'
import type { IOSlot } from '../../workflow/types.js'
import { attachDriverBackground, shouldUseDriverRuns, submitViaDriver } from './driver-bg.js'

/** 一次最多提交几个。 */
const MAX_RUNS = 20

/** 批量同步等待的总预算上限（60 分钟）。超过就标 pending 交给后台收图。 */
const BATCH_WAIT_BUDGET_MS = BG_WATCH_MAX_MS

/**
 * 把 `grid` 展开成一组 vars。
 *
 * `{ cfg: [5, 7], sampler_name: ['euler', 'dpmpp_2m'] }` → 4 组。
 * **上限在展开过程中就拦住**：先算乘积再判断的话，一个手滑的 20×20×20
 * 会在内存里先造出 8000 条才报错。
 *
 * @returns 展开后的 vars 列表；超限或形状不对时返回一句人话。
 */
function expandGrid(grid: Record<string, unknown>, limit: number): Record<string, unknown>[] | string {
  const keys = Object.keys(grid)
  if (keys.length === 0) return 'grid 里没有任何维度。'
  for (const key of keys) {
    if (Array.isArray(grid[key]) === false) return `grid.${key} 必须是数组。`
  }
  let combos: Array<Record<string, unknown>> = [{}]
  for (const key of keys) {
    const values = grid[key] as unknown[]
    if (values.length === 0) return `grid.${key} 是空数组 —— 展开出来是零条。`
    const next: Array<Record<string, unknown>> = []
    for (const combo of combos) {
      for (const value of values) {
        next.push({ ...combo, [key]: value })
        if (next.length > limit) return `grid 展开后超过 ${limit} 条（${keys.join(' × ')}），请分批。`
      }
    }
    combos = next
  }
  return combos
}

/** 一条提交请求。 */
interface RunItem {
  /** 工作流 id 或路径；不填则用外层 workflow。 */
  workflow?: { id?: string; path?: string; skillAck?: string }
  vars?: Record<string, unknown>
  outputPath?: string
}

/** 逐条结果。 */
interface RunResultItem {
  index: number
  ok: boolean
  promptId?: string
  workflowId?: string
  error?: string
  code?: string
  reason?: string
  skillHash?: string
  recommendedInspect?: { workflowId: string; section: 'skill' }
  /** wait=true 且到时仍未出图。已挂后台通知，不会丢。 */
  pending?: boolean
  /** wait=true 且已出图时的产物路径。 */
  artifacts?: string[]
  /** 实际生效的变量值（含 vars 铺底 + grid/单条覆盖 + 模板默认），便于对账。 */
  effectiveVars?: Record<string, unknown>
  /** 覆盖提示与预检提示。 */
  notes?: string[]
  /** pending 且没有会话通道时的提示。 */
  hint?: string
}

/** 构造紧凑参数摘要（用于批量汇总通知回显）。 */
function summarizeEffectiveVars(effective: Record<string, unknown>): string {
  const parts: string[] = []
  const seed = effective.seed ?? effective.noise_seed
  if (typeof seed === 'number' || typeof seed === 'string') parts.push(`seed=${seed}`)
  if (typeof effective.steps === 'number' || typeof effective.steps === 'string') parts.push(`steps=${effective.steps}`)
  if (typeof effective.width === 'number' && typeof effective.height === 'number') parts.push(`${effective.width}×${effective.height}`)
  const rawPrompt = typeof effective.prompt === 'string'
    ? effective.prompt
    : (typeof effective.text === 'string' ? effective.text : '')
  const trimmed = rawPrompt.trim().replace(/\s+/g, ' ')
  if (trimmed !== '') {
    const preview = trimmed.length > 32 ? `${trimmed.slice(0, 32)}…` : trimmed
    parts.push(`prompt="${preview}"`)
  }
  return parts.join(', ')
}

/** 若工作流声明了 prompt/text 槽位且有非空模板默认，但调用方未传，给出显式告警防静默跑偏。 */
function defaultPromptWarning(
  slots: readonly IOSlot[],
  providedVars: Record<string, unknown>,
  effectiveVars: Record<string, unknown>,
): string | undefined {
  const slot = slots.find(item => item.name === 'prompt')
    ?? slots.find(item => item.name === 'text' && item.type === 'string')
  if (slot === undefined) return undefined
  if (providedVars[slot.name] !== undefined) return undefined
  const eff = effectiveVars[slot.name]
  if (typeof eff !== 'string' || eff.trim() === '') return undefined
  const clean = eff.trim().replace(/\s+/g, ' ')
  const preview = clean.length > 48 ? `${clean.slice(0, 48)}…` : clean
  return `未显式传入 ${slot.name}，已沿用模板默认提示词（“${preview}”）；若非预期请检查 vars 参数。`
}

/** 从外层和内层合成工作流标识。 */
function mergeWorkflow(outer: unknown, inner: unknown): unknown {
  if (inner === undefined || inner === null) return outer
  const outRec = asRecord(outer)
  const inRec = asRecord(inner)
  if (
    typeof inRec.id === 'string'
    && inRec.id === outRec.id
    && inRec.skillAck === undefined
    && typeof outRec.skillAck === 'string'
  ) {
    return { ...inRec, skillAck: outRec.skillAck }
  }
  return inner
}

/**
 * 造工具。
 *
 * @param deps - 与单次提交相同的一套依赖。
 */
export function runBatchTool(deps: ToolDeps): ToolSpec {
  return {
    name: 'comfyui_run_batch',
    description:
      '一次提交多个 ComfyUI 任务（同一工作流用顶层 `vars` 铺底 + `grid` 笛卡尔展开，或 `runs` 逐条覆盖；按工作流分组连跑减少换模）。'
      + '本机模式下服务没在跑会自动拉起，不用先手动启动，也不要 kill / 重启 ComfyUI 进程。'
      + '返回每条的 promptId 或错误；**部分失败不影响其它条目**。'
      + '默认按配置 `runWait`（内置 async）：提交完立刻返回，后台静默收图落盘并更新卡片（可用 `comfyui_runs` 按 `batchId` 查进度，提醒策略由 `notifyMode` 控制）。'
      + `一次最多 ${MAX_RUNS} 条。`
      + '注意：一次性参数覆盖（comfyui_workflow_edit persist=false）用完即清，'
      + '所以通常只有**第一条**会带上它（若第一条提交失败，会顺延给下一条）；'
      + '想让每条都变，请直接写进 vars 或落盘模板。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: [],
      properties: {
        workflow: {
          type: 'object',
          description:
            '共用工作流，**优先用 {"id":"sdxl"}** —— 配合各条的 vars 改参数。'
            + '{"path":"…"} 只用于目录之外的临时文件且必须是 API 格式（UI 格式要先在 ComfyUI 里「Export (API)」）。'
            + '各条可各自覆盖。',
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
          description: '共用基础变量（铺底）：配合 grid 或 runs 使用，grid 展开点或每条 runs[i].vars 会覆盖同名键。',
          additionalProperties: true,
        },
        outputPath: {
          type: 'string',
          description: '共用产物落盘目录（仅接受目录路径，不要带文件名如 .png）；单条 runs[i].outputPath 可覆盖，不填用会话默认目录。',
        },
        runs: {
          type: 'array',
          description: `提交清单，每条含 vars（可选 workflow / outputPath），最多 ${MAX_RUNS} 条。与 grid 二选一。`,
          items: {
            type: 'object',
            properties: {
              workflow: {
                type: 'object',
                description: '这一条单独指定的工作流，覆盖外层。',
                properties: {
                  id: { type: 'string' },
                  path: { type: 'string' },
                  skillAck: {
                    type: 'string',
                    description: '可选：comfyui_workflow inspect 返回的 skillAck 凭证。',
                  },
                },
              },
              vars: { type: 'object', description: '变量绑定，键必须是该工作流声明过的输入名；会覆盖顶层 vars 的同名键。', additionalProperties: true },
              outputPath: { type: 'string', description: '这一条的产物目录（仅接受目录路径，不要带文件名）；不填用顶层 outputPath 或会话目录。' },
            },
          },
        },
        grid: {
          type: 'object',
          description: '参数网格：`{ "cfg": [5, 7], "sampler_name": ["euler", "dpmpp_2m"] }` 会笛卡尔展开成 4 条'
            + `（外层 workflow 与顶层 vars 共用铺底，网格点覆盖同名键，最多 ${MAX_RUNS} 组）。与 runs 二选一 —— 两者都给时以 runs 为准。`,
          additionalProperties: true,
        },
        ...waitSchema(
          '是否同步等全部出图。不传时按配置 `runWait`（内置 async，即全部异步）。'
          + '批量同步等待很容易撞超时，一般不要开。'),
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: '产物标签，合并写入本批每条产物的 sidecar 与资产索引（同步与异步路径都会写入）。',
        },
      },
    },
    outputSchema: { type: 'object', additionalProperties: true },
    async execute(args, exec) {
      // `grid`：外层 workflow 一套，按给出的维度做笛卡尔展开。
      // 与 `runs` 二选一 —— 两者同时给时以 `runs` 为准（调用方显然是想精确控制每一条）。
      const grid = args.grid !== null && typeof args.grid === 'object' && Array.isArray(args.grid) === false
        ? (args.grid as Record<string, unknown>)
        : undefined
      let raw = Array.isArray(args.runs) ? args.runs : []
      if (raw.length === 0 && grid !== undefined) {
        const expanded = expandGrid(grid, MAX_RUNS)
        if (typeof expanded === 'string') return { ok: false, error: expanded }
        raw = expanded.map(vars => ({ vars }))
      }
      if (raw.length === 0) return { ok: false, error: 'runs 不能为空（或者给 grid 让插件展开）。' }
      if (raw.length > MAX_RUNS) {
        return { ok: false, error: `一次最多提交 ${MAX_RUNS} 条，收到 ${raw.length} 条。请分批。` }
      }

      const sharedVars = asRecord(args.vars)
      const sharedOutputPath = asString(args.outputPath).trim()
      const tags = Array.isArray(args.tags) ? args.tags.filter((tag): tag is string => typeof tag === 'string') : []

      const resolvedSessionDir = exec?.sessionDir ?? deps.resolveSessionDirFor?.(undefined)
      const sessionDir = exec?.outputDir ?? (resolvedSessionDir !== undefined && deps.driver !== undefined
        ? deps.driver.runs.resolveOutputDir(resolvedSessionDir)
        : (deps.resolveOutputDirFor?.(resolvedSessionDir) ?? deps.outputDir))
      // 与 comfyui_run / rerun 共用同一份解析，并且**用它决定同步与否** ——
      // 上一版只解析不消费，`wait: 3000` 会立刻返回，参数等于摆设。
      const parsedWait = resolveWait(deps, args.wait)
      const shouldWait = parsedWait.shouldWait
      const timeoutMs = parsedWait.waitMs
      const notifyMode = deps.notifyMode?.() ?? 'off'
      const deliverNotice = notifyMode === 'off' ? undefined : exec?.deliverNotice
      const canNotify = deliverNotice !== undefined
      const onFlushed = exec?.onDeliverables

      const batchId = `batch-${Date.now().toString(36)}`
      const items: RunResultItem[] = []

      // 一批只投递一条汇总：逐条 followup 会把"一件事"拆成十次打断。
      // notifyMode === 'off' 时走 sweepOne，完全静默收图不唤醒对话。
      const collector = canNotify
        ? new BatchCollector({
          total: raw.length,
          deliver: deliverNotice,
          maxWaitMs: BG_WATCH_MAX_MS,
          notifyMode,
          // 交付物在批次级写一次：逐条登记会在对话里冒出 N 条重复交付物。
          onFlushed,
          ...(deps.logger === undefined ? {} : { logger: deps.logger }),
        })
        : undefined
      const submittedIds: string[] = []
      // 串行等待要有个总预算：不设的话 20 条 × timeoutMs 最坏能挂几个小时。
      // 预算按"条数 × 单条上限"取，但封顶 60 分钟（对齐 watchRun 的 maxWaitMs）。
      const startedAt = Date.now()
      const totalBudgetMs = Math.min(timeoutMs * raw.length, BATCH_WAIT_BUDGET_MS)

      // 按工作流分组后再提交。
      //
      // ComfyUI 的权重按"上次用的那份"常驻显存：同工作流连续跑只换 seed 不会重载，
      // 但 `SDXL → Flux → SDXL` 这样来回切，每次都要重载几十秒。所以把同工作流的
      // 条目排在一起，组间按首次出现排，组内保持调用方给的顺序。
      //
      // 分组键用**声明**（`{id}` / `{path}`）而不是真实 workflowId —— 后者要预读一遍
      // 文件才能拿到，而同一份声明必然指向同一个工作流，够用了。
      const sequence = planOrder(raw, args.workflow)
      let aborted = false

      // 串行提交：ComfyUI 的队列本身是串行执行的，并发 POST 只是把请求压进队列，
      // 但会让"哪一条对应哪个 promptId"更难对账（尤其有失败时）。
      for (const index of sequence) {
        if (exec?.signal?.aborted === true) {
          aborted = true
          break
        }
        // 记这一条当前的 promptId：catch 里要靠它收敛终态。
        // 不能从 error 上取 —— RunError 只有 code/message。
        let activePromptId: string | undefined
        const entry = raw[index]
        const item = (entry ?? {}) as RunItem
        try {
          const itemOutputPath = asString(item.outputPath).trim()
          const outputDir = resolveOutputDir(
            itemOutputPath !== '' ? itemOutputPath : sharedOutputPath,
            resolvedSessionDir,
            sessionDir,
          )
          try {
            if (deps.driver !== undefined) deps.driver.runs.assertWritable(outputDir, resolvedSessionDir)
            else deps.assertWritable(outputDir, resolvedSessionDir)
          } catch (error) {
            // 与单次工具报同一个 code，别让调用方按 code 分支时对不上
            const denied = new Error(error instanceof Error ? error.message : String(error)) as Error & { code?: string }
            denied.code = 'forbidden_output'
            throw denied
          }

          const workflowArg = mergeWorkflow(args.workflow, item.workflow)
          const loaded = await loadForBatch(deps, workflowArg)
          if (loaded.fromLibrary) {
            const ack = asString(asRecord(workflowArg).skillAck)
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
              const err = new Error(gateCheck.message) as Error & {
                code?: string
                reason?: string
                workflowId?: string
                skillHash?: string
              }
              err.code = gateCheck.code
              err.reason = gateCheck.reason
              err.workflowId = gateCheck.workflowId
              if (gateCheck.skillHash !== undefined) err.skillHash = gateCheck.skillHash
              throw err
            }
          }

          // 顶层 vars 铺底，grid 点或单条 runs[i].vars 覆盖同名键。
          const mergedItemVars: Record<string, unknown> = { ...sharedVars, ...asRecord(item.vars) }

          // 一次性参数覆盖（来自 comfyui_workflow_edit persist=false）必须被应用并清掉 ——
          // 否则批量跑的是旧参数，而覆盖还留在 map 里等下一次。
          //
          // 与单次工具走同一个 applyOverrides，别在这里再复刻一份 —— 两份逻辑迟早漂移。
          const pending = deps.overrides.get(loaded.workflowId)
          const applied = applyOverrides(
            loaded.workflow as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>,
            loaded.surface,
            mergedItemVars,
            pending,
          )
          const batchVars = applied.vars
          const batchNotes = overrideNotes(applied)

          if (shouldUseDriverRuns(deps)) {
            const remaining = Math.max(1_000, totalBudgetMs - (Date.now() - startedAt))
            const clearOverride = (): void => {
              if (pending !== undefined && pending.length > 0) deps.overrides.delete(loaded.workflowId)
            }
            let outcome: Awaited<ReturnType<typeof submitViaDriver>>
            try {
              outcome = await submitViaDriver(deps, {
                workflowId: loaded.workflowId,
                workflow: loaded.workflow,
                slots: loaded.surface.inputs,
                vars: batchVars,
                outputDir,
                workflowHash: loaded.surface.workflowHash,
                ...(pending !== undefined && pending.length > 0 ? { patches: pending } : {}),
                shouldWait,
                waitMs: Math.min(timeoutMs, remaining),
                ...(tags.length === 0 ? {} : { tags }),
                batchId,
                exec,
                onSubmitted: promptId => {
                  activePromptId = promptId
                  clearOverride()
                },
              })
            } catch (error) {
              if (promptIdOf(error) !== undefined) clearOverride()
              throw error
            }
            activePromptId = outcome.promptId
            clearOverride()
            submittedIds.push(outcome.promptId)
            const effectiveVars = outcome.effective ?? batchVars
            const promptWarn = defaultPromptWarning(loaded.surface.inputs, batchVars, effectiveVars)
            if (promptWarn !== undefined) batchNotes.push(promptWarn)
            const outcomeNotes = Array.isArray(outcome.notes) ? outcome.notes : []
            const allNotes = [...outcomeNotes, ...batchNotes]
            const summary = summarizeEffectiveVars(effectiveVars)
            if ('pending' in outcome) {
              items.push({
                index,
                ok: true,
                promptId: outcome.promptId,
                workflowId: loaded.workflowId,
                ...(shouldWait ? { pending: true } : {}),
                effectiveVars,
                ...(allNotes.length === 0 ? {} : { notes: allNotes }),
                ...(shouldWait && !canNotify
                  ? { hint: '这条还没出图，且没有会话通道推送结果 —— 已转入后台收图，稍后也可用 comfyui_run 传 promptId 查。' }
                  : {}),
              })
              attachDriverBackground(deps, {
                promptId: outcome.promptId,
                outputDir,
                workflowId: loaded.workflowId,
                workflowHash: loaded.surface.workflowHash,
                ...(tags.length === 0 ? {} : { tags }),
                notifyMode,
                deliverNotice,
                onDeliverables: onFlushed,
                collector,
                index,
                summary,
              })
              if (outcome.aborted === true) {
                aborted = true
                break
              }
            } else {
              collector?.settle({
                promptId: outcome.promptId,
                index,
                ok: true,
                text: `工作流 ${loaded.workflowId} 出图完成。`,
                ...(summary === '' ? {} : { summary }),
                artifacts: outcome.artifacts.map(a => a.path),
                artifactDetails: outcome.artifacts.map(a => ({
                  path: a.path,
                  ...(a.width === undefined ? {} : { width: a.width }),
                  ...(a.height === undefined ? {} : { height: a.height }),
                  ...(a.bytes === undefined ? {} : { bytes: a.bytes }),
                })),
              })
              items.push({
                index,
                ok: true,
                promptId: outcome.promptId,
                workflowId: loaded.workflowId,
                artifacts: outcome.artifacts.map(a => a.path),
                effectiveVars,
                ...(allNotes.length === 0 ? {} : { notes: allNotes }),
              })
            }
            continue
          }

          const submitted = await submitWorkflow({
            client: deps.client!,
            workflow: loaded.workflow,
            slots: loaded.surface.inputs,
            vars: batchVars,
            outputDir,
            timeoutMs,
            pollIntervalMs: deps.pollIntervalMs,
            workflowId: loaded.workflowId,
            workflowHash: loaded.surface.workflowHash,
            ...(tags.length === 0 ? {} : { tags }),
          })

          const promptWarn = defaultPromptWarning(loaded.surface.inputs, batchVars, submitted.effective)
          if (promptWarn !== undefined) batchNotes.push(promptWarn)

          // 登记到运行表，带上批次 id 与 callId —— 面板能聚批展示，对话卡片可在同步期按 callId 轮询进度。
          activePromptId = submitted.promptId
          deps.runs.submit(submitted.promptId, loaded.workflowId, batchId, exec?.callId)

          // 提交成功才消耗覆盖：参数写错 / 缺节点这类失败不该把用户刚改的值吃掉。
          if (pending !== undefined && pending.length > 0) deps.overrides.delete(loaded.workflowId)

          submittedIds.push(submitted.promptId)
          // 后台收产物时（watch/sweep）索引登记要用它；同步分支登记也用同一份
          const identity: RecordIdentity = {
            workflowId: loaded.workflowId,
            workflowHash: loaded.surface.workflowHash,
            ...(tags.length === 0 ? {} : { tags }),
          }
          const summary = summarizeEffectiveVars(submitted.effective)
          const allNotes = [...submitted.notes, ...batchNotes]

          if (!shouldWait) {
            items.push({
              index,
              ok: true,
              promptId: submitted.promptId,
              workflowId: loaded.workflowId,
              effectiveVars: submitted.effective,
              ...(allNotes.length === 0 ? {} : { notes: allNotes }),
            })
            // 有会话且允许通知就挂 watcher；否则静默收图并收敛注册表
            if (canNotify) watchOne(deps, deliverNotice, notifyMode, submitted.promptId, outputDir, identity, collector, index, summary)
            else sweepOne(deps, submitted.promptId, outputDir, identity, onFlushed)
          } else {
            // 同步等待。每条各自等到产物或超时；超时的条目改用后台通知兜底 ——
            // 不能"等不到就什么都不管"，那和默认异步比反而是退步。
            const remaining = Math.max(1_000, totalBudgetMs - (Date.now() - startedAt))
            const outcome = await waitForRun(deps.client!, submitted.promptId, {
              timeoutMs: Math.min(timeoutMs, remaining),
              pollIntervalMs: deps.pollIntervalMs,
              fallback: {
                outputDir,
                workflowId: loaded.workflowId,
                workflowHash: loaded.surface.workflowHash,
                effective: submitted.effective,
                ...(tags.length === 0 ? {} : { tags }),
              },
              // 取消时立刻收手：本批剩余项会被 `remaining` 预算自然收敛，
              // 已提交的那几条由下方 pending 分支转后台 watcher 继续收。
              signal: exec?.signal,
              registry: deps.runs,
              progressStream: deps.progressStream?.() === true,
              onProgress: exec?.onProgress,
              logger: deps.logger,
            })

            if ('pending' in outcome) {
              items.push({
                index,
                ok: true,
                promptId: submitted.promptId,
                workflowId: loaded.workflowId,
                pending: true,
                effectiveVars: submitted.effective,
                ...(allNotes.length === 0 ? {} : { notes: allNotes }),
                ...(canNotify ? {} : { hint: '这条还没出图，且没有会话通道推送结果 —— 已转入后台收图，稍后也可用 comfyui_run 传 promptId 查。' }),
              })
              // 无论是普通超时、取消还是下载超时，紧接着都会由后台 watchOne / sweepOne 接管收图：
              // 绝不能在这里提前写成终态 unknown，否则卡片停表、进度预览断掉。
              if (canNotify) watchOne(deps, deliverNotice, notifyMode, submitted.promptId, outputDir, identity, collector, index, summary)
              else sweepOne(deps, submitted.promptId, outputDir, identity, onFlushed)
              if (outcome.aborted === true) {
                aborted = true
                break
              }
            } else {
              // 与单次运行一样登记资产索引：索引是派生，失败不该让本次算失败。
              recordArtifacts(outcome, {
                index: deps.index,
                workflowId: identity.workflowId,
                workflowHash: identity.workflowHash,
                ...(tags.length === 0 ? {} : { tags }),
                ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
              })
              // wait 成功也要收敛终态（watcher 在 wait 路径上不挂）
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
              // 同步等到的这条也要喂给收集器 —— 否则全成功的批次永远差 N 条，
              // 一路等到 30 分钟超时才投递。
              collector?.settle({
                promptId: submitted.promptId,
                index,
                ok: true,
                text: `工作流 ${loaded.workflowId} 出图完成。`,
                ...(summary === '' ? {} : { summary }),
                artifacts: outcome.artifacts.map(artifact => artifact.path),
                artifactDetails: outcome.artifacts.map(artifact => ({
                  path: artifact.path,
                  ...(artifact.width === undefined ? {} : { width: artifact.width }),
                  ...(artifact.height === undefined ? {} : { height: artifact.height }),
                  ...(artifact.bytes === undefined ? {} : { bytes: artifact.bytes }),
                })),
              })
              items.push({
                index,
                ok: true,
                promptId: submitted.promptId,
                workflowId: loaded.workflowId,
                artifacts: outcome.artifacts.map(artifact => artifact.path),
                effectiveVars: submitted.effective,
                ...(allNotes.length === 0 ? {} : { notes: allNotes }),
              })
            }
          }
        } catch (error) {
          // 单条失败不中断：把错误记在这一条上，继续下一条
          const code = codeOf(error) === '' ? 'run_failed' : codeOf(error)
          const message = error instanceof Error ? error.message : String(error)
          const bag = error as { workflowId?: unknown; skillHash?: unknown; reason?: unknown } | null
          items.push({
            index,
            ok: false,
            code,
            ...(typeof bag?.reason === 'string' ? { reason: bag.reason } : {}),
            ...(typeof bag?.workflowId === 'string' ? { workflowId: bag.workflowId } : {}),
            ...(typeof bag?.skillHash === 'string' ? { skillHash: bag.skillHash } : {}),
            ...(code === 'workflow_skill_unread' && typeof bag?.workflowId === 'string'
              ? { recommendedInspect: { workflowId: bag.workflowId, section: 'skill' } }
              : {}),
            error: message,
          })
          const failedPromptId = activePromptId ?? promptIdOf(error)
          const finalState = finalStateOf(error)
          collector?.settle({
            promptId: failedPromptId ?? `failed-${index}`,
            index,
            ok: false,
            ...(finalState === 'cancelled' ? { cancelled: true } : {}),
            text: message,
          })

          // 批次路径同样要收敛终态：用户中断记 cancelled、确定失败记 failed、网络类记 unknown。
          if (failedPromptId !== undefined) {
            settleRunError(deps.runs, failedPromptId, error)
          }
        }
      }

      if (aborted) {
        if (collector !== undefined) {
          if (items.length === 0) collector.dispose()
          else if (items.length < raw.length) collector.shrinkTotal(items.length)
        }
      }

      // 提交顺序被分组重排过，但 results 必须按调用方给的原始下标返回 ——
      // 否则调用方对不上"第 3 条失败了"到底指哪一条。
      items.sort((a, b) => a.index - b.index)

      const okCount = items.filter(item => item.ok).length
      return {
        ok: okCount > 0,
        submitted: okCount,
        failed: items.length - okCount,
        ...(aborted ? { aborted: true } : {}),
        promptIds: submittedIds,
        results: items,
        ...(tags.length > 0 ? { tags } : {}),
        hint: canNotify
          ? '本批任务已提交并在后台正常运行，请不要重复调用 comfyui_run_batch 提交新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。全部完成后会在新回合汇总提醒一次。'
          : '本批任务已提交并在后台正常运行，请不要重复调用 comfyui_run_batch 提交新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。后台会自动收图落盘并更新对话卡片（当前未开启主动对话提醒）；新回合可用 comfyui_runs 查看进度或用 comfyui_run 传 promptId 续查。',
      }
    },
  }
}

/**
 * 按工作流声明分组，算出实际提交顺序。
 *
 * @param raw - 调用方给的条目。
 * @param shared - 外层共用的工作流声明。
 * @returns 原始下标的一个排列：同组相邻，组间按首次出现。
 */
export function planOrder(raw: readonly unknown[], shared: unknown): number[] {
  const buckets = new Map<string, number[]>()
  const order: string[] = []
  raw.forEach((entry, index) => {
    const item = (entry ?? {}) as RunItem
    const declared = mergeWorkflow(shared, item.workflow) as { id?: unknown; path?: unknown } | undefined
    const id = typeof declared?.id === 'string' ? declared.id.trim() : ''
    const file = typeof declared?.path === 'string' ? declared.path.trim() : ''
    const key = id !== '' ? `id:${id}` : file !== '' ? `path:${path.resolve(file)}` : 'default'
    let bucket = buckets.get(key)
    if (bucket === undefined) {
      bucket = []
      buckets.set(key, bucket)
      order.push(key)
    }
    bucket.push(index)
  })
  const sequence: number[] = []
  for (const key of order) sequence.push(...(buckets.get(key) as number[]))
  return sequence
}

/** 静默后台收尾：只更新注册表、落盘登记索引并尝试登记交付物，绝不唤醒对话。 */
function sweepOne(
  deps: ToolDeps,
  promptId: string,
  outputDir: string,
  identity: RecordIdentity,
  onDeliverables?: (files: ReadonlyArray<{ path: string; description?: string }>) => void,
): void {
  sweepRun({
    client: deps.client!,
    promptId,
    workflowId: identity.workflowId,
    outputDir,
    intervalMs: deps.pollIntervalMs,
    maxWaitMs: BG_WATCH_MAX_MS,
    registry: deps.runs,
    progressStream: deps.progressStream?.() === true,
    onCollected: outcome => {
      recordArtifacts(outcome, {
        index: deps.index,
        workflowId: identity.workflowId,
        workflowHash: identity.workflowHash,
        ...(identity.tags === undefined || identity.tags.length === 0 ? {} : { tags: identity.tags }),
        ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
      })
      onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))
    },
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  })
}

/** 异步路径登记需要的工作流身份：产物在后台才收到，工作流 id / hash / tags 得随参数走。 */
interface RecordIdentity {
  workflowId: string
  workflowHash: string
  tags?: string[]
}

/** 挂一条后台等待者，出图后推回对话。 */
function watchOne(
  deps: ToolDeps,
  deliverNotice: (text: string) => void,
  notifyMode: NotifyMode,
  promptId: string,
  outputDir: string,
  identity: RecordIdentity,
  collector?: BatchCollector,
  index?: number,
  summary?: string,
): void {
  watchRun({
    client: deps.client!,
    deliverNotice,
    promptId,
    outputDir,
    intervalMs: deps.pollIntervalMs,
    maxWaitMs: BG_WATCH_MAX_MS,
    notifyMode,
    registry: deps.runs,
    progressStream: deps.progressStream?.() === true,
    // 批次路径同样要进索引：否则批量出的图在相册里按工作流或标签筛不出来
    onCollected: outcome => recordArtifacts(outcome, {
      index: deps.index,
      workflowId: identity.workflowId,
      workflowHash: identity.workflowHash,
      ...(identity.tags === undefined || identity.tags.length === 0 ? {} : { tags: identity.tags }),
      ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
    }),
    // 交给批次收集器 -> 凑齐后一条汇总；没有收集器就退回逐条投递
    ...(collector === undefined
      ? {}
      : {
        onSettled: run => collector.settle({
          promptId,
          ...(index === undefined ? {} : { index }),
          ok: run.ok,
          ...(run.cancelled === true ? { cancelled: true } : {}),
          text: run.text,
          ...(summary === undefined || summary === '' ? {} : { summary }),
          ...(run.artifacts === undefined ? {} : { artifacts: run.artifacts }),
          ...(run.artifactDetails === undefined ? {} : { artifactDetails: run.artifactDetails }),
        }),
      }),
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  })
}

/** 从 run.ts 借工作流加载逻辑（同一套校验规则，不另写一份）。 */
async function loadForBatch(deps: ToolDeps, workflowArg: unknown) {
  const { loadWorkflowForBatch } = await import('./run.js')
  return loadWorkflowForBatch(deps, { workflow: workflowArg })
}
