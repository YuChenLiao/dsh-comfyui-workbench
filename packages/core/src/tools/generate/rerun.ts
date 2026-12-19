/**
 * `comfyui_rerun`：从产物重跑，或做变体。
 *
 * 出图之后最常见的下一步是"再来一张"或"这张构图好但细节差，调一点重跑"。
 * 而 sidecar 里已经躺着复现所需的全部材料：
 *
 * ```json
 * {
 *   "workflowId": "moss-image_图生图",
 *   "workflowHash": "b7eea758…",
 *   "vars": { "seed": 123, "prompt": "…", "width": 1312, "height": 1840 },
 * }
 * ```
 *
 * 原来只能手工抄这些参数回去调 `comfyui_run`。这个工具把它变成一步。
 */
import fs from 'node:fs'
import path from 'node:path'

import { submitWorkflow, waitForRun } from '../../run/runner.js'
import { asInt, asRecord, asString, resolveWait, waitSchema } from '../types.js'
import type { ToolDeps, ToolSpec } from '../types.js'
import { resolveOutputDir } from '../../foundation/paths.js'
import type { RunOutcome } from '../../run/index.js'
import { BatchCollector, BG_WATCH_MAX_MS, finalStateOf, promptIdOf, recordArtifacts, settleRunError, sweepRun, watchRun } from '../../run/index.js'
import { getSharedSkillReadGate, reconcileHistoricalVars } from '../../workflow/index.js'
import { attachDriverBackground, shouldUseDriverRuns, submitViaDriver } from './driver-bg.js'
import { loadWorkflowForBatch } from './run.js'

/** 一次最多出几张。 */
const MAX_COUNT = 20

/** sidecar 里跟复现有关的字段。 */
interface Sidecar {
  workflowId?: string
  workflowHash?: string
  vars?: Record<string, unknown>
  seed?: number
  width?: number
  height?: number
  prompt?: string
  negativePrompt?: string
}

/** 找 sidecar：给产物路径就找 `<path>.json`，给 json 就直接用。 */
function locateSidecar(input: string): { sidecarPath: string; imagePath?: string } {
  const resolved = path.resolve(input)
  if (resolved.toLowerCase().endsWith('.json')) {
    return { sidecarPath: resolved }
  }
  // 产物路径 → 同名 .json
  const guess = `${resolved}.json`
  if (fs.existsSync(guess)) return { sidecarPath: guess, imagePath: resolved }
  // 也接受"给的是产物目录里的图，但 sidecar 用了别的扩展名"
  const dir = path.dirname(resolved)
  const base = path.basename(resolved)
  if (fs.existsSync(dir)) {
    const entries = fs.readdirSync(dir)
    const candidates = entries
      .filter(name => name.startsWith(base) && name.toLowerCase().endsWith('.json'))
    // 排序取第一个：readdirSync 的顺序依文件系统而定，不排序会随机挑到别的 sidecar
    if (candidates.length > 0) return { sidecarPath: path.join(dir, candidates.sort()[0] as string), imagePath: resolved }
    // 单次运行产出多图时，第 2..N 张图没有同名 .json，通过主图 sidecar 的 artifacts 清单反查。
    // 两轮：先找「完整路径一致」的清单，全部找不到才按文件名兜底（目录搬过家时绝对路径会失效）——
    // 否则旧图删掉后又出了同名新图，按字母序可能先命中旧那次运行的清单，用错参数重跑。
    const present = new Set(entries)
    let byBasename: string | undefined
    for (const jsonName of entries.filter(n => n.toLowerCase().endsWith('.json')).sort()) {
      // 只看「某个现存文件的 sidecar」：跳过 runs.json、*.workflow.json 等
      if (!present.has(jsonName.slice(0, -'.json'.length))) continue
      const fullJson = path.join(dir, jsonName)
      try {
        const parsed = JSON.parse(fs.readFileSync(fullJson, 'utf8')) as { artifacts?: unknown } | null
        const items = Array.isArray(parsed?.artifacts) ? parsed.artifacts : []
        for (const item of items) {
          const itemPath = item !== null && typeof item === 'object' ? (item as { path?: unknown }).path : undefined
          if (typeof itemPath !== 'string' || itemPath === '') continue
          if (path.resolve(itemPath) === resolved) return { sidecarPath: fullJson, imagePath: resolved }
          if (byBasename === undefined && path.basename(itemPath) === base) byBasename = fullJson
        }
      } catch {
        continue
      }
    }
    if (byBasename !== undefined) return { sidecarPath: byBasename, imagePath: resolved }
  }
  return { sidecarPath: guess, imagePath: resolved }
}

/** 读并校验 sidecar。 */
function readSidecar(sidecarPath: string): Sidecar {
  if (!fs.existsSync(sidecarPath)) {
    throw new Error(`找不到 sidecar：${sidecarPath}。这个工具要从产物旁的 <文件>.json 读取运行参数，请给产物路径或 sidecar 路径本身。`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'))
  } catch (error) {
    throw new Error(`sidecar 不是合法 JSON：${error instanceof Error ? error.message : String(error)}`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('sidecar 内容不是一个对象。')
  }
  return parsed as Sidecar
}

/**
 * 造工具。
 *
 * @param deps - 与 `comfyui_run` 同一套依赖。
 */
export function rerunTool(deps: ToolDeps): ToolSpec {
  return {
    name: 'comfyui_rerun',
    description:
      '用某个产物当时的参数再跑一次（或做几张变体）。参数从产物旁的 sidecar 读取（单次多图产物的第 2..N 张副图也可直接传 `from`，自动反查主图 sidecar），'
      + '不必手工抄 seed / prompt；对工作流 Skill 门禁显式豁免（未读时改 `vars` 会附带轻量提示）。'
      + '本机模式下服务没在跑会自动拉起，不用手动启动，也不要 kill / 重启 ComfyUI 进程。'
      + '只覆盖你想改的：给 `vars` 或 `seed` 即可，其余沿用原值；'
      + `count > 1 时按 seed 生成变体（上限 ${MAX_COUNT}）。`,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['from'],
      properties: {
        from: { type: 'string', description: '产物路径（自动找 <路径>.json）或直接给 sidecar 路径。' },
        vars: { type: 'object', description: '只覆盖想改的参数；键必须是该工作流声明过的输入名。', additionalProperties: true },
        seed: {
          type: ['integer', 'string'],
          description: "换 seed。给数字则用它（count>1 时依次 +1）；给 'random' 则每张独立随机；不给则沿用原值递增。",
        },
        count: { type: 'integer', description: `出几张，默认 1，上限 ${MAX_COUNT}。` },
        outputPath: { type: 'string', description: '产物落盘目录（仅接受目录路径，不要带文件名如 .png）；不传用会话目录。' },
        ...waitSchema(
          '是否同步等出图：不传时按配置 `runWait`（内置默认 async，由后台收图并更新卡片；提醒策略由 `notifyMode` 控制，默认 off）；'
          + 'false 强制不等；true 等到产物落盘；也可以直接给毫秒数表示等多久。'
          + '长图建议走默认 async，避免短 wait 撞宿主超时。'),
        tags: { type: 'array', items: { type: 'string' }, description: '给产物打的标签，进资产索引。' },
      },
    },
    outputSchema: { type: 'object', additionalProperties: true },
    async execute(args, exec) {
      const from = asString(args.from).trim()
      if (from === '') return { ok: false, code: 'bad_input', error: 'from 不能为空：给产物路径或 sidecar 路径。' }

      const { sidecarPath } = locateSidecar(from)
      let sidecar: Sidecar
      try {
        sidecar = readSidecar(sidecarPath)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        // 区分"文件不存在"与"存在但内容坏了" —— 前者让用户换路径，后者让他查文件
        const code = message.includes('不是合法 JSON') || message.includes('不是一个对象')
          ? 'sidecar_invalid'
          : 'sidecar_missing'
        return { ok: false, code, error: message }
      }

      const workflowId = asString(sidecar.workflowId).trim()
      if (workflowId === '') {
        return { ok: false, code: 'sidecar_invalid', error: `sidecar 里没有 workflowId：${sidecarPath}` }
      }

      // 工作流可能已经被删或改名 —— 给出相近的候选，别让人去翻列表
      let loaded
      try {
        // loadWorkflowForBatch 内部取 args.workflow，所以要把 id 包一层
        loaded = await loadWorkflowForBatch(deps, { workflow: { id: workflowId } })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          ok: false,
          code: 'workflow_missing',
          error: message,
          // 只承诺真能做到的：`from` 只是定位 sidecar，仍按 sidecar 里的 workflowId 找模板，
          // 模板改了名它照样找不到 —— 别在这儿许诺一条走不通的路。
          hint: '用 comfyui_workflow 看现有工作流（模板可能改过名，或不在这个目录）。不要去改 sidecar —— 它是这张图的复现凭据，改了会失去追溯。',
        }
      }

      // 工作流被改过：vars 可能仍兼容（改了内部参数不影响表面），所以提示但不阻止
      const stale = typeof sidecar.workflowHash === 'string'
        && sidecar.workflowHash !== ''
        && sidecar.workflowHash !== loaded.surface.workflowHash

      const rawBaseVars: Record<string, unknown> = { ...(sidecar.vars ?? {}) }
      const reconciledBase = reconcileHistoricalVars(loaded.surface.inputs, rawBaseVars)
      const baseVars = reconciledBase.vars
      const overrides = asRecord(args.vars)
      const merged: Record<string, unknown> = { ...baseVars, ...overrides }

      // seed 槽位名要**从 IO 面里找**，不能写死 `seed`：本仓库自己的 infer 就把
      // `noise_seed` 当一等命名（KSampler 的某些变体、impact pack 都这么叫）。
      // 硬写 `vars.seed` 的话，`applyVariables` 会因"工作流没有这个参数"直接抛
      // variable_unknown —— 整条 rerun 死，而不是降级。
      const seedSlot = loaded.surface.inputs.find(slot => /^(noise_)?seed$/i.test(slot.name))?.name
      const seedArg = args.seed
      const originalSeed = seedSlot !== undefined && typeof merged[seedSlot] === 'number'
        ? (merged[seedSlot] as number)
        : seedSlot === undefined && typeof merged.seed === 'number'
          ? (merged.seed as number)
          : typeof sidecar.seed === 'number' ? sidecar.seed : undefined
      // 允许 seed 以字符串传（模型常把数字包成字符串）
      const seedNumber = typeof seedArg === 'number' && Number.isFinite(seedArg)
        ? seedArg
        : typeof seedArg === 'string' && seedArg.trim() !== '' && Number.isFinite(Number(seedArg))
          ? Number(seedArg)
          : undefined

      let seedPlan: Array<number | undefined>
      if (seedArg === 'random' || String(seedArg).trim().toLowerCase() === 'random') {
        seedPlan = []
      } else if (seedNumber !== undefined) {
        seedPlan = [seedNumber]
      } else {
        seedPlan = originalSeed === undefined ? [undefined] : [originalSeed]
      }

      const sessionDir = exec?.sessionDir ?? deps.resolveSessionDirFor?.(undefined)
      const count = asInt(args.count, 1, 1, MAX_COUNT)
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
        if (deps.driver !== undefined) deps.driver.runs.assertWritable(outputDir, sessionDir)
        else deps.assertWritable(outputDir, sessionDir)
      } catch (error) {
        const code = (error as { code?: unknown }).code === 'invalid_output_path' ? 'invalid_output_path' : 'forbidden_output'
        return { ok: false, code, message: error instanceof Error ? error.message : String(error) }
      }

      const notifyMode = deps.notifyMode?.() ?? 'off'
      const deliverNotice = notifyMode === 'off' ? undefined : exec?.deliverNotice
      const canNotify = deliverNotice !== undefined
      const onDeliverables = exec?.onDeliverables
      const tags = Array.isArray(args.tags) ? args.tags.filter((tag): tag is string => typeof tag === 'string') : []

      // 多张重跑走批次聚合器：count > 1 时最多汇总提醒一次，不再每张各自唤醒对话一轮。
      const collector = canNotify && count > 1
        ? new BatchCollector({
          total: count,
          deliver: deliverNotice,
          maxWaitMs: BG_WATCH_MAX_MS,
          notifyMode,
          onFlushed: onDeliverables,
          ...(deps.logger === undefined ? {} : { logger: deps.logger }),
        })
        : undefined

      /**
       * 异步路径（watch / sweep）的登记回调。
       *
       * 这里原来什么都没有：超时续盯与不等待这两条路都把产物收在后台，索引里不留行，
       * 于是 `tags` 只在"真的等到出图"时才有去处。回调与同步分支共用 `recordArtifacts`。
       */
      const onCollected = (outcome: RunOutcome): void => {
        recordArtifacts(outcome, {
          index: deps.index,
          workflowId: loaded.workflowId,
          workflowHash: loaded.surface.workflowHash,
          ...(tags.length === 0 ? {} : { tags }),
          ...(deps.logger === undefined ? {} : { warn: message => deps.logger?.warn?.(message) }),
        })
        // 使用 BatchCollector 时由 onFlushed 批次级登记一次；单张或静默后台时逐条登记。
        if (collector === undefined) {
          onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))
        }
      }

      const attachBackground = (promptId: string, index: number, seedVal: number | undefined): void => {
        if (!canNotify) {
          sweepRun({
            client: deps.client!,
            promptId,
            workflowId: loaded.workflowId,
            outputDir,
            intervalMs: deps.pollIntervalMs,
            maxWaitMs: BG_WATCH_MAX_MS,
            registry: deps.runs,
            progressStream: deps.progressStream?.() === true,
            onCollected,
            ...(deps.logger === undefined ? {} : { logger: deps.logger }),
          })
          return
        }
        const summary = seedVal === undefined ? '' : `seed=${seedVal}`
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
          onCollected,
          ...(collector === undefined
            ? {}
            : {
              onSettled: run => collector.settle({
                promptId,
                index,
                ok: run.ok,
                ...(run.cancelled === true ? { cancelled: true } : {}),
                text: run.text,
                ...(summary === '' ? {} : { summary }),
                ...(run.artifacts === undefined ? {} : { artifacts: run.artifacts }),
                ...(run.artifactDetails === undefined ? {} : { artifactDetails: run.artifactDetails }),
              }),
            }),
          ...(deps.logger === undefined ? {} : { logger: deps.logger }),
        })
      }

      // 与 comfyui_run 共用同一份解析（规则见 parseWait）。
      const parsed = resolveWait(deps, args.wait)
      const wait = parsed.shouldWait
      const waitMs = parsed.waitMs
      // 总预算：20 条各自吃满 waitMs 最坏是 20×。与 run_batch 一样给 60 分钟上限。
      const waitStartedAt = Date.now()
      const waitBudgetMs = Math.min(waitMs * count, BG_WATCH_MAX_MS)
      const submitted: Array<{ promptId: string; seed?: number; artifacts?: string[]; pending?: boolean }> = []
      const failures: Array<{ index: number; error: string; code?: string }> = []
      let aborted = false

      for (let index = 0; index < count; index += 1) {
        if (exec?.signal?.aborted === true) {
          aborted = true
          break
        }
        // 记这一条当前的 promptId：catch 里要靠它写终态。
        // 不能从 error 上取 —— RunError 只有 code/message，promptId 只被拼进 message 字符串。
        let activePromptId: string | undefined
        const vars: Record<string, unknown> = { ...merged }
        // seed：random 每张独立；给了具体值就依次 +1；否则沿用原值递增。
        // 原值也没有时（sidecar 没记 seed），出多张必须各自随机 —— 否则三张一模一样，
        // "做变体"就没意义了。
        const wantsRandom = seedArg === 'random' || String(seedArg).trim().toLowerCase() === 'random'
        // seedSlot 为 undefined 表示这个工作流根本没有 seed 槽位 —— 那就别注入，
        // 否则 applyVariables 会因为多出不认识的键而整条失败。
        if (seedSlot !== undefined) {
          vars[seedSlot] = wantsRandom || seedPlan[0] === undefined
            ? Math.floor(Math.random() * 0x7fffffff)
            : (seedPlan[0] as number) + index
        }

        try {
          if (shouldUseDriverRuns(deps)) {
            const remaining = Math.max(1_000, waitBudgetMs - (Date.now() - waitStartedAt))
            const outcome = await submitViaDriver(deps, {
              workflowId: loaded.workflowId,
              workflow: loaded.workflow,
              slots: loaded.surface.inputs,
              vars,
              outputDir,
              workflowHash: loaded.surface.workflowHash,
              shouldWait: wait,
              waitMs: Math.min(waitMs, remaining),
              ...(tags.length === 0 ? {} : { tags }),
              exec,
            })
            activePromptId = outcome.promptId
            const seedVal = seedSlot !== undefined && typeof vars[seedSlot] === 'number' ? (vars[seedSlot] as number) : undefined
            if ('pending' in outcome) {
              submitted.push({
                promptId: outcome.promptId,
                pending: true,
                ...(seedVal === undefined ? {} : { seed: seedVal }),
              })
              attachDriverBackground(deps, {
                promptId: outcome.promptId,
                outputDir,
                workflowId: loaded.workflowId,
                workflowHash: loaded.surface.workflowHash,
                ...(tags.length === 0 ? {} : { tags }),
                notifyMode,
                deliverNotice,
                onDeliverables,
                collector,
                index,
                summary: seedVal === undefined ? '' : `seed=${seedVal}`,
              })
              if (outcome.aborted === true) {
                aborted = true
                break
              }
            } else {
              if (collector === undefined) {
                onDeliverables?.(outcome.artifacts.map(artifact => ({ path: artifact.path })))
              }
              collector?.settle({
                promptId: outcome.promptId,
                index,
                ok: true,
                text: `工作流 ${loaded.workflowId} 出图完成。`,
                ...(seedVal === undefined ? {} : { summary: `seed=${seedVal}` }),
                artifacts: outcome.artifacts.map(artifact => artifact.path),
                artifactDetails: outcome.artifacts.map(artifact => ({
                  path: artifact.path,
                  ...(artifact.width === undefined ? {} : { width: artifact.width }),
                  ...(artifact.height === undefined ? {} : { height: artifact.height }),
                  ...(artifact.bytes === undefined ? {} : { bytes: artifact.bytes }),
                })),
              })
              submitted.push({
                promptId: outcome.promptId,
                artifacts: outcome.artifacts.map(artifact => artifact.path),
                ...(seedVal === undefined ? {} : { seed: seedVal }),
              })
            }
            continue
          }

          const result = await submitWorkflow({
            client: deps.client!,
            workflow: loaded.workflow,
            slots: loaded.surface.inputs,
            vars,
            outputDir,
            timeoutMs: deps.timeoutMs,
            pollIntervalMs: deps.pollIntervalMs,
            workflowId: loaded.workflowId,
            workflowHash: loaded.surface.workflowHash,
            ...(tags.length === 0 ? {} : { tags }),
          })
          activePromptId = result.promptId
          deps.runs.submit(result.promptId, loaded.workflowId, undefined, exec?.callId)

          if (wait) {
            // 同步等：与管理工具的 done 收敛一致，并在拿到产物时登记索引（tags 才有去处）
            const remaining = Math.max(1_000, waitBudgetMs - (Date.now() - waitStartedAt))
            const outcome = await waitForRun(deps.client!, result.promptId, {
              timeoutMs: Math.min(waitMs, remaining),
              pollIntervalMs: deps.pollIntervalMs,
              fallback: {
                outputDir,
                workflowId: loaded.workflowId,
                workflowHash: loaded.surface.workflowHash,
                effective: result.effective,
                ...(tags.length === 0 ? {} : { tags }),
              },
              // 取消时立刻收手；pending 分支已经把这条转给后台 watcher。
              signal: exec?.signal,
              registry: deps.runs,
              progressStream: deps.progressStream?.() === true,
              onProgress: exec?.onProgress,
              logger: deps.logger,
            })
            if ('pending' in outcome) {
              // 紧接着会由后台 watchRun / sweepRun 接管：保留活跃态供卡片继续显示进度与预览，
              // 绝不在这里提前写成终态 unknown。
              const seedVal = seedSlot !== undefined && typeof vars[seedSlot] === 'number' ? (vars[seedSlot] as number) : undefined
              submitted.push({
                promptId: result.promptId,
                pending: true,
                ...(seedVal === undefined ? {} : { seed: seedVal }),
              })
              attachBackground(result.promptId, index, seedVal)
              if (outcome.aborted === true) {
                aborted = true
                break
              }
            } else {
              deps.runs.update(result.promptId, {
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
              // 与 comfyui_run 共用同一份登记逻辑：标签随提交时的上下文回来
              onCollected(outcome)
              const seedVal = seedSlot !== undefined && typeof vars[seedSlot] === 'number' ? (vars[seedSlot] as number) : undefined
              collector?.settle({
                promptId: result.promptId,
                index,
                ok: true,
                text: `工作流 ${loaded.workflowId} 出图完成。`,
                ...(seedVal === undefined ? {} : { summary: `seed=${seedVal}` }),
                artifacts: outcome.artifacts.map(artifact => artifact.path),
                artifactDetails: outcome.artifacts.map(artifact => ({
                  path: artifact.path,
                  ...(artifact.width === undefined ? {} : { width: artifact.width }),
                  ...(artifact.height === undefined ? {} : { height: artifact.height }),
                  ...(artifact.bytes === undefined ? {} : { bytes: artifact.bytes }),
                })),
              })
              submitted.push({
                promptId: result.promptId,
                artifacts: outcome.artifacts.map(artifact => artifact.path),
                ...(seedVal === undefined ? {} : { seed: seedVal }),
              })
            }
            continue
          }

          const seedVal = seedSlot !== undefined && typeof vars[seedSlot] === 'number' ? (vars[seedSlot] as number) : undefined
          submitted.push({
            promptId: result.promptId,
            ...(seedVal === undefined ? {} : { seed: seedVal }),
          })
          attachBackground(result.promptId, index, seedVal)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          const code = typeof (error as { code?: unknown }).code === 'string'
            ? (error as { code: string }).code
            : 'rerun_failed'
          const failedPromptId = activePromptId ?? promptIdOf(error)
          const finalState = finalStateOf(error)
          failures.push({ index, error: message, code })
          collector?.settle({
            promptId: failedPromptId ?? `failed-${index}`,
            index,
            ok: false,
            ...(finalState === 'cancelled' ? { cancelled: true } : {}),
            text: message,
          })
          // 提交阶段就失败的话没有 promptId；wait 阶段失败/中断的要记对应终态。
          if (failedPromptId !== undefined) {
            settleRunError(deps.runs, failedPromptId, error)
          }
        }
      }

      if (aborted && collector !== undefined) {
        const totalSettledOrSubmitted = submitted.length + failures.length
        if (totalSettledOrSubmitted === 0) collector.dispose()
        else if (totalSettledOrSubmitted < count) collector.shrinkTotal(totalSettledOrSubmitted)
      }

      if (submitted.length === 0) {
        if (aborted && failures.length === 0) {
          return {
            ok: false,
            code: 'cancelled',
            cancelled: true,
            error: '调用已取消。',
            failures,
          }
        }
        // 全部失败时保留原始错误码（execution_failed / execution_interrupted 之类），不要一律盖成 rerun_failed
        const primary = failures.find(item => item.code !== undefined)?.code
        const isCancelled = primary === 'execution_interrupted' || primary === 'cancelled'
        return {
          ok: false,
          code: primary ?? 'rerun_failed',
          ...(isCancelled ? { cancelled: true, hint: '用户主动中断了这次出图，请不要自动重试，等待用户下一步指示。' } : {}),
          error: failures.map(item => item.error).join('；'),
          failures,
        }
      }

      // 显式传了 seed 但这个工作流根本没有 seed 槽位：得说清，否则模型以为改了参数
      const seedIgnored = seedArg !== undefined && seedSlot === undefined
      const changedVars = Object.keys(overrides).length > 0
      const skillText = loaded.skillHighlights || loaded.skillSummary
      const unreadWithVars = changedVars
        && loaded.fromLibrary
        && loaded.skillHash !== undefined
        && skillText !== undefined
        && skillText !== ''
        && !(deps.skillGate ?? getSharedSkillReadGate()).hasRead({
          sessionId: exec?.sessionId,
          contextEpoch: exec?.contextEpoch,
          workflowId: loaded.workflowId,
          currentHash: loaded.skillHash,
        })

      const hasPending = !wait || submitted.some(item => item.pending === true)
      const bgHint = hasPending
        ? (canNotify
          ? '任务已提交并在后台正常运行，请不要重复调用 comfyui_rerun 提交新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。完成后会在新回合提醒一次。'
          : '任务已提交并在后台正常运行，请不要重复调用 comfyui_rerun 提交新任务，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）。后台会自动收图落盘并更新对话卡片（当前未开启主动对话提醒）；新回合可用 comfyui_runs 查看状态或传 promptId 续查。')
        : undefined

      return {
        ok: true,
        workflowId: loaded.workflowId,
        ...(seedIgnored ? { note: '没有识别到 seed / noise_seed 槽位，seed 参数已忽略（若该工作流的种子槽位用了别的名字，请用 vars 直接传）。' } : {}),
        ...(unreadWithVars
          ? {
            skillHint: `该模板附有专属经验（${skillText}）；如需查看完整约束，可调 comfyui_workflow({ workflowId: "${loaded.workflowId}", section: "skill" })。`,
          }
          : {}),
        count: submitted.length,
        promptIds: submitted.map(item => item.promptId),
        // 工作流没有 seed 槽位时 item.seed 是 undefined：数组里的 undefined 会让宿主的
        // 无损 JSON 校验整次拒掉（与 #2 同一条路径）。没有就干脆不放这个元素。
        seeds: submitted.flatMap(item => (item.seed === undefined ? [] : [item.seed])),
        ...(wait ? { results: submitted } : {}),
        ...(stale ? {
          staleWorkflow: true,
          hint: '这份 sidecar 记录的工作流版本与当前不同（workflowHash 不一致）。参数名仍兼容的话可以继续；不确定就先用 comfyui_workflow 对一下槽位。',
        } : (bgHint === undefined ? {} : { hint: bgHint })),
        ...(failures.length > 0 ? { failures } : {}),
        ...(tags.length > 0 ? { tags } : {}),
      }
    },
  }
}
