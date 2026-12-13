import type { ComfyClient } from '../comfy/index.js'
import type { NotifyMode } from '../foundation/config.js'
import type { LoggerLike } from '../foundation/logger.js'
import { BG_WATCH_MAX_MS, codeOf, finalStateOf, giveUpMessage, isFatalRunError, TRANSIENT_LIMIT } from './policy.js'
import { checkRun, collectArtifacts, isInterrupted, recallRun } from './runner.js'
import {
  attachProgress,
  formatNoticeEnvelope,
  hasWatcher,
  NOTICE_HEADER,
  notifyCollected,
  registerBackgroundWatcher,
  stopAllWatchers,
  stopWatcher,
  syncQueueState,
  watchers,
} from './watcher-pool.js'
import type { CollectedCallback, QueueRegistry } from './watcher-pool.js'

export { formatNoticeEnvelope, hasWatcher, NOTICE_HEADER, registerBackgroundWatcher, stopAllWatchers, stopWatcher }
export type { CollectedCallback }

/**
 * 后台盯着一次运行，完成时把结果作为插件通知塞回发起它的会话。
 *
 * 这是"对话能不能自己收到结果"的答案：不等用户再问，也不消耗子代理额度 ——
 * 用的是宿主给 Agent 的 `followup`，与子代理回传同一条通道。
 *
 * @param options - 客户端、目标会话、运行 id、产物目录与节奏。
 * @returns 停止函数（插件卸载或调用方取消时用）。
 */
export function watchRun(options: {
  client: ComfyClient
  /** 单条结算时的纯文本通知投递回调（宿主层可绑定到会话 followup；与 `onSettled` 互斥）。 */
  deliverNotice?: ((text: string) => void) | undefined
  promptId: string
  outputDir: string
  /** 轮询间隔。 */
  intervalMs?: number
  /** 最长盯多久，超过就放弃（默认 60 分钟）。 */
  maxWaitMs?: number
  /**
   * 提醒策略（仅影响单条 `deliverNotice`；传了 `onSettled` 时由聚合器统一判断）：
   * - `off`：不发任何提醒
   * - `done-only`：仅 `ok: true` 提醒一次，失败/超时/中断均静默
   * - `all`（直调 `watchRun` 默认）：成功与真实失败提醒，手动中断仍静默
   */
  notifyMode?: NotifyMode
  logger?: LoggerLike | undefined
  /**
   * 结果交给谁。
   *
   * 默认直接 `followup` 到会话；批量提交时换成"交给批次收集器"，由它凑齐后
   * 投递一条汇总 —— 否则 10 张图就是 10 次 `followup`、10 轮打断。
   */
  onSettled?: (run: {
    ok: boolean
    cancelled?: boolean
    text: string
    artifacts?: string[]
    /** 结构化产物信息；有它汇总里才有宽高与体积。 */
    artifactDetails?: Array<{ path: string; width?: number; height?: number; bytes?: number }>
  }) => void
  /**
   * 运行注册表。给了就把状态写进去，供面板与 comfyui_runs 读。
   *
   * 只声明这里真正用到的两个方法 —— `shared/run` 与 `shared/tools` 互不允许依赖
   * （tests/arch.mjs 两个方向都查），所以不能 import 那边的类型。
   */
  registry?: QueueRegistry | undefined
  /**
   * 产物收完后调用一次，用来登记资产索引。
   *
   * 同步分支在 `comfyui_run` 里当场登记；异步分支没有"当场"——产物是几十分钟后
   * 由这个 watcher 收的，所以必须由它回调出去，否则索引里没有这一行。
   * 与 `registry` 同一种组装方式：`shared/run` 不认识 `AssetIndex` 的类型宿，
   * 只声明形状，装配层把 `recordArtifacts` 包进来。
   */
  onCollected?: CollectedCallback
  /**
   * 是否订阅 `/ws` 进度与潜空间预览（面板开关 > 配置 `progressStream`）。
   *
   * 开了之后记录里会多出 `progress`，并把最新一帧预览存进注册表的内存缓存
   * （`/run-preview` 直读）。与 `sweepRun` 的同名字段语义一致。
   */
  progressStream?: boolean
}): () => void {
  const { client, promptId, outputDir } = options
  // 与 sweepRun 对称：调用方传超小值时不该把 ComfyUI 打爆
  const intervalMs = Math.max(50, options.intervalMs ?? 5_000)
  const maxWaitMs = options.maxWaitMs ?? BG_WATCH_MAX_MS
  const notifyMode: NotifyMode = options.notifyMode ?? 'all'
  const startedAt = Date.now()

  let stopProgress: () => void = () => {}

  const stop = (): void => {
    stopProgress()
    const current = watchers.get(promptId)
    if (current !== undefined) {
      clearInterval(current.timer)
      watchers.delete(promptId)
    }
  }

  // 同一个运行只盯一次。先清场再订阅，避免把自己刚建的连接掐断。
  stop()
  stopProgress = attachProgress({
    enabled: options.progressStream === true,
    client,
    promptId,
    registry: options.registry,
    logger: options.logger,
  })

  type SettledPayload = NonNullable<Parameters<NonNullable<typeof options.onSettled>>[0]>
  const emit = (payload: SettledPayload): void => {
    if (options.onSettled !== undefined) {
      try {
        options.onSettled(payload)
      } catch (error) {
        // 收集器自己抛错不能把 watcher 带崩
        try {
          options.logger?.warn?.(`[notify] 结果交付失败：${error instanceof Error ? error.message : String(error)}`)
        } catch {
          // 算了
        }
      }
      return
    }
    // 用户手动中断、notifyMode=off，或 done-only 模式下的非成功终态：绝不唤醒对话
    if (payload.cancelled === true) return
    if (notifyMode === 'off') return
    if (notifyMode === 'done-only' && !payload.ok) return
    if (options.deliverNotice !== undefined) {
      try {
        options.deliverNotice(formatNoticeEnvelope(payload.text))
      } catch (error) {
        // 投递与日志双重兜底：避免回调或日志抛错变成 unhandledRejection
        try {
          options.logger?.warn?.(`[notify] 通知未送达：${error instanceof Error ? error.message : String(error)}`)
        } catch {
          // 算了
        }
      }
    }
  }

  let inflight = false
  let settled = false
  /** 连续的可重试失败次数。只有确定终态（execution_failed / execution_interrupted / auth_failed）才立即判死。 */
  let transientFailures = 0

  const settleCancelled = (message = '任务已被用户手动中断。'): void => {
    if (settled) return
    settled = true
    stop()
    if (options.registry?.get(promptId)?.state !== 'cancelled') {
      options.registry?.update(promptId, {
        state: 'cancelled',
        finishedAt: Date.now(),
        queuePosition: undefined,
        progress: undefined,
        error: { code: 'execution_interrupted', message },
      })
    }
    // 若挂在 BatchCollector 上，通知聚合器这条已中断（单条模式不会触发 deliverNotice）
    if (options.onSettled !== undefined) {
      emit({ ok: false, cancelled: true, text: message })
    }
  }

  const timer = setInterval(() => {
    void (async () => {
      if (settled || inflight) return
      const existingState = options.registry?.get(promptId)?.state
      if (isInterrupted(promptId) || existingState === 'cancelled') {
        settleCancelled()
        return
      }
      // 已被其他路径（例如 comfyui_run 续查）收敛成 done：直接静默停表，绝不再发重复通知
      if (existingState === 'done') {
        settled = true
        stop()
        return
      }
      inflight = true
      try {
        // 先问队列：这一步只写注册表，绝不进对话 —— 进度是秒级高频数据，
        // 对话是回合制，每写一次就要排一轮。验收标准 14～16 钉的就是这条。
        // 与 `sweepRun` 共用 `syncQueueState`（它失败只影响状态显示，不影响判完成）。
        await syncQueueState(client, promptId, options.registry, {
          isStillValid: () => !settled && !isInterrupted(promptId),
        })
        if (settled || isInterrupted(promptId)) {
          if (!settled && isInterrupted(promptId)) settleCancelled()
          return
        }

        const state = await checkRun(client, promptId)
        if (!state.done || state.entry === undefined) {
          // 查到了（只是还没跑完）说明链路是通的 → 把"连续失败"计数清零。
          // 不复位的话，500 与"成功未完成"交替会被记成 6 次连续失败，
          // 而文案写着"连续 6 次"—— 代码与文案对不上。
          transientFailures = 0
          if (Date.now() - startedAt > maxWaitMs) {
            stop()
            settled = true
            // 不标 failed：任务可能还在 ComfyUI 那边跑，只是我们不盯了。
            // 但 error / finishedAt / queuePosition 都要写 —— 否则面板上是一条
            // "队列第 0 位 + unknown"、且没有任何线索可排查的记录。
            options.registry?.update(promptId, {
              state: 'unknown',
              finishedAt: Date.now(),
              queuePosition: undefined,
              progress: undefined,
              error: {
                code: 'wait_timeout',
                message: maxWaitMs >= 60_000 ? `等了 ${Math.round(maxWaitMs / 60_000)} 分钟仍未出图。` : `等了 ${Math.round(maxWaitMs / 1000)} 秒仍未出图。`,
              },
            })
            emit({
              ok: false,
              text: `工作流仍在跑（promptId ${promptId}），已经等了 ${Math.round((Date.now() - startedAt) / 60000)} 分钟，先不盯了。\n请不要自动重新提交；需要结果时用 comfyui_run 传这个 promptId 续查。`,
            })
          }
          return
        }

        const context = recallRun(promptId) ?? {
          workflowId: 'unknown',
          workflowHash: '',
          outputDir,
          effective: {},
          writeMetadata: true,
          submittedAt: startedAt,
        }
        const outcome = await collectArtifacts(client, promptId, state.entry, context)
        // 二次检查：收集期间若已被中断或已被续查标成 done，绝不重复投递通知
        const stateBeforeEmit = options.registry?.get(promptId)?.state
        if (settled || isInterrupted(promptId) || stateBeforeEmit === 'cancelled') {
          settleCancelled()
          return
        }
        if (stateBeforeEmit === 'done') {
          settled = true
          stop()
          return
        }
        stop()
        // 产物已经在磁盘上了：先把索引登记补上，再拼通知文本。
        // 放在 `settled = true` 之前 —— 那之后才允许投递，但登记不该被投递失败牵连。
        notifyCollected(options.onCollected, outcome)

        // settled 只在真正投递之前置位：拼装若抛错，catch 还能走失败通知而不是静默。
        const lines = [`工作流 ${context.workflowId} 出图完成，用时 ${Math.round(outcome.durationMs / 1000)} 秒。`, '']
        for (const artifact of outcome.artifacts) {
          const size = artifact.width !== undefined && artifact.height !== undefined
            ? ` · ${artifact.width}×${artifact.height}`
            : ''
          lines.push(`- ${artifact.path}${size} · ${Math.round(artifact.bytes / 1024)} KB`)
        }
        if (outcome.notes.length > 0) {
          lines.push('', ...outcome.notes)
          for (const note of outcome.notes) {
            if (note.includes('取不回') || note.includes('sidecar')) {
              try {
                options.logger?.warn?.(`[notify] ${promptId} ${note}`)
              } catch {
                // 日志失败不影响通知投递
              }
            }
          }
        }
        settled = true
        options.registry?.update(promptId, {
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
        emit({
          ok: true,
          text: lines.join('\n'),
          artifacts: outcome.artifacts.map(artifact => artifact.path),
          // 明细也带上：默认异步路径的汇总原来只有纯路径，而 wait 路径有宽高体积 ——
          // 同一批产物在两条路径上展示不一致。
          artifactDetails: outcome.artifacts.map(artifact => ({
            path: artifact.path,
            ...(artifact.width === undefined ? {} : { width: artifact.width }),
            ...(artifact.height === undefined ? {} : { height: artifact.height }),
            ...(artifact.bytes === undefined ? {} : { bytes: artifact.bytes }),
          })),
        })
      } catch (error) {
        if (settled) return
        const message = error instanceof Error ? error.message : String(error)
        // 用户手动中断：立即收敛为 cancelled，绝不唤醒对话
        if (finalStateOf(error) === 'cancelled' || isInterrupted(promptId)) {
          settleCancelled(message)
          return
        }
        // 兜底不能是 execution_failed —— 无 code 的错误会记成"执行失败"而 state=unknown，
        // 按 code 分支的消费方会误判。用中性的 wait_failed。
        const code = codeOf(error) === '' ? 'wait_failed' : codeOf(error)

        // 可重试的错误别一次判死：ComfyUI 重启窗口里 /history 报 5xx 是常态，
        // 一次就判死会让用户拿到假失败结论，而且 collectArtifacts 从此不执行 ——
        // 图其实出了也不落盘，产物直接丢。
        if (!isFatalRunError(error)) {
          transientFailures += 1
          if (transientFailures < TRANSIENT_LIMIT) {
            try {
              options.logger?.warn?.(`[notify] ${promptId} 第 ${transientFailures} 次查询失败，继续等：${message}`)
            } catch {
              // 日志自己抛错不该打断轮询
            }
            return
          }
          // 到上限。状态与文案都按**错误类型**决定，不能一律说"查不到 /history" ——
          // `no_output` 明明是"查到了、也完成了、就是没有产物"，说成查不到是撒谎。
          stop()
          settled = true
          options.registry?.update(promptId, {
            state: finalStateOf(error),
            // finishedAt 必须写：runs.ts 的 elapsedMs 用 (finishedAt ?? now)，
            // 缺了它一条 failed 记录的"耗时"会一直涨。
            finishedAt: Date.now(),
            queuePosition: undefined,
            progress: undefined,
            // error 也要落：面板与 comfyui_runs 读的是记录，不是会话通知。
            // 只发通知不写记录 = 留一条无法排查的 unknown。
            error: {
              code: codeOf(error) === '' ? 'wait_failed' : codeOf(error),
              message,
              ...(typeof (error as { kind?: unknown }).kind === 'string' ? { kind: (error as { kind: string }).kind } : {}),
            },
          })
          emit({ ok: false, text: giveUpMessage(error, promptId, TRANSIENT_LIMIT) })
          return
        }

        // 确定终态：真的执行失败或认证失败
        transientFailures = 0
        stop()
        // kind 带上：面板与 comfyui_runs 据此能说"该降分辨率"还是"该去装模型"
        const kind = typeof (error as { kind?: unknown }).kind === 'string' ? (error as { kind: string }).kind : undefined
        options.registry?.update(promptId, {
          state: 'failed',
          finishedAt: Date.now(),
          queuePosition: undefined,
          progress: undefined,
          error: { code, message, ...(kind === undefined ? {} : { kind }) },
        })
        // 日志本身抛错不能挡住通知：logger 是外部注入的，它失败不该让用户收不到消息。
        try {
          options.logger?.warn?.(`[notify] ${promptId} 等待失败：${message}`)
        } catch {
          // 记不下就算了，下面照常投递
        }
        settled = true
        emit({ ok: false, text: `工作流执行失败（promptId ${promptId}）：${message}` })
      } finally {
        // 必须复位：否则下一 tick 会被 inflight 挡住，超时收尾那条就发不出去。
        inflight = false
      }
    })()
  }, intervalMs)

  timer.unref?.()
  watchers.set(promptId, { timer, startedAt, stop, cancel: () => settleCancelled() })
  return stop
}


/**
 * 只更新注册表、不投递消息的收尾。
 *
 * 用于没有会话通道的提交路径（`wait: true`、或无 agent 的异步）—— 那些路径
 * 不挂 watchRun，而 watcher 本来是唯一的终态来源。不补这一步，记录会永远停在
 * queued：`comfyui_runs` 对早就出完的图永久答"还在跑"，activeCount 虚高，
 * 僵尸记录还会挤占上限、把真正在跑的那条挤掉。
 *
 * **三条守卫**（与 watchRun 同源，缺了就会误标）：
 * - `inflight`：history 比轮询间隔慢时，同一 promptId 会被并发 tick 处理两次，
 *   序列可能变成 done → failed（图已落盘却记成失败）
 * - `settled`：一旦收敛成终态就不再动
 * - **瞬时错误不即判失败**：ComfyUI 重启/瞬断时首个 tick 抛 ECONNREFUSED 很常见，
 *   立刻记 failed 会把还在跑的任务判死。网络类错误要连续若干次才判；真正来自
 *   history 的 execution_failed 才是确定终态。
 *
 * timer 登记进 watchers，所以 stopAllWatchers()（插件卸载）能一起清掉 ——
 * 否则热重载后会残留最多 maxWaitMs 的轮询。
 *
 * @param options - 客户端、运行 id、产物目录与节奏。
 * @returns 停止函数。
 */
export function sweepRun(options: {
  client: ComfyClient
  promptId: string
  outputDir: string
  workflowId: string
  intervalMs?: number
  maxWaitMs?: number
  logger?: LoggerLike | undefined
  /**
   * 是否用 ComfyUI 的 WebSocket 读精确进度。
   *
   * 默认关（`Settings.progressStream` / `COMFYUI_PROGRESS_WS=1` 打开）。开了也只影响
   * 记录里有没有 `progress`，出图本身仍靠轮询 —— 连不上时静默降级。
   * 订阅会复用提交时的 `client_id`，否则收不到（见 `watchProgress` 的说明）。
   */
  progressStream?: boolean
  registry?: QueueRegistry | undefined
  /** 产物收完后登记资产索引（面板提交走这条路，它没有会话通道）。 */
  onCollected?: CollectedCallback
}): () => void {
  const { client, promptId, outputDir, workflowId } = options
  const intervalMs = Math.max(50, options.intervalMs ?? 1_000)
  const maxWaitMs = options.maxWaitMs ?? BG_WATCH_MAX_MS
  const startedAt = Date.now()
  /** 连续的网络类失败次数；达到阈值才判 failed。 */
  let transientFailures = 0

  /**
   * 进度订阅的取消函数。
   *
   * 先占位、**清场之后**才真正订阅 —— 下面的 `stop()` 会调它，
   * 如果先订阅再 stop，连接刚建好就被自己关掉（`closed` 一置，后续事件全被吞），
   * 表现为"功能 100% 不生效"而测试照样绿。
   */
  let stopProgress: () => void = () => {}

  const stop = (): void => {
    // 进度订阅也要断，否则连接会跟着 watcher 活到进程结束
    stopProgress()
    const current = watchers.get(promptId)
    if (current !== undefined) {
      clearInterval(current.timer)
      watchers.delete(promptId)
    }
  }
  // 清掉同 promptId 的旧 watcher（原有的清场动作）
  stop()

  // 清场之后才订阅：拿不到进度不影响出图，只是记录里没有百分比
  stopProgress = attachProgress({
    enabled: options.progressStream === true,
    client,
    promptId,
    registry: options.registry,
    logger: options.logger,
  })

  let inflight = false
  let settled = false

  const finish = (patch: object): void => {
    settled = true
    stop()
    // progress 要清：done 记录还带着 {value:3,max:10} 会让人以为还没跑完
    options.registry?.update(promptId, { ...patch, progress: undefined })
  }

  const timer = setInterval(() => {
    void (async () => {
      if (settled || inflight) return
      // 记录已经被裁掉（trim）就别再白轮询
      if (options.registry !== undefined && options.registry.get(promptId) === undefined) {
        settled = true
        stop()
        return
      }
      const existingState = options.registry?.get(promptId)?.state
      if (isInterrupted(promptId) || existingState === 'cancelled') {
        if (existingState !== 'cancelled') {
          finish({
            state: 'cancelled',
            finishedAt: Date.now(),
            queuePosition: undefined,
            error: { code: 'execution_interrupted', message: '任务已被用户手动中断。' },
          })
        } else {
          settled = true
          stop()
        }
        return
      }
      if (existingState === 'done') {
        settled = true
        stop()
        return
      }
      inflight = true
      try {
        // 与 watchRun 对称：面板提交走这条路、没有会话通道，没人查队列的话记录
        // 会一直停在 queued —— 面板上看不出"正在跑"，`queuePosition` 也一直是空。
        // 真机实测过：一次 11 秒的运行从头到尾只有 queued → done。
        await syncQueueState(client, promptId, options.registry, {
          isStillValid: () => !settled && !isInterrupted(promptId),
        })
        if (settled || isInterrupted(promptId)) {
          if (!settled && isInterrupted(promptId)) {
            finish({
              state: 'cancelled',
              finishedAt: Date.now(),
              queuePosition: undefined,
              error: { code: 'execution_interrupted', message: '任务已被用户手动中断。' },
            })
          }
          return
        }
        const state = await checkRun(client, promptId)
        if (state.done && state.entry !== undefined) {
          const context = recallRun(promptId) ?? {
            workflowId,
            workflowHash: '',
            outputDir,
            effective: {},
            writeMetadata: true,
            submittedAt: startedAt,
          }
          const outcome = await collectArtifacts(client, promptId, state.entry, context)
          for (const note of outcome.notes) {
            if (note.includes('取不回') || note.includes('sidecar')) {
              try {
                options.logger?.warn?.(`[sweep] ${promptId} ${note}`)
              } catch {
                // 日志失败不影响状态收敛
              }
            }
          }
          // 收敛前再确认一次：并发 tick 可能已经写过终态了
          if (settled) return
          // 登记放在收敛守卫之后：两个 tick 同时走到这里时，只有真的负责收敛的那个登记，
          // 否则 assets.jsonl 会对同一个路径追加两行。
          notifyCollected(options.onCollected, outcome)
          finish({
            state: 'done',
            finishedAt: Date.now(),
            queuePosition: undefined,
            artifacts: outcome.artifacts.map(artifact => ({
              path: artifact.path,
              bytes: artifact.bytes,
              ...(artifact.width === undefined ? {} : { width: artifact.width }),
              ...(artifact.height === undefined ? {} : { height: artifact.height }),
            })),
          })
          return
        }
        transientFailures = 0
        if (Date.now() - startedAt > maxWaitMs) {
          // 与 watch 的 maxWaitMs 分支对称：error / finishedAt 都要落，
          // 否则面板上是一条"unknown + 队列第 0 位"、没有任何线索的记录。
          finish({
            state: 'unknown',
            finishedAt: Date.now(),
            queuePosition: undefined,
            error: {
              code: 'wait_timeout',
              message: maxWaitMs >= 60_000 ? `等了 ${Math.round(maxWaitMs / 60_000)} 分钟仍未出图。` : `等了 ${Math.round(maxWaitMs / 1000)} 秒仍未出图。`,
            },
          })
        }
      } catch (error) {
        // 兜底不能是 execution_failed —— 无 code 的错误会记成"执行失败"而 state=unknown
        const code = codeOf(error) === '' ? 'wait_failed' : codeOf(error)
        const finalState = isInterrupted(promptId) ? 'cancelled' : finalStateOf(error)
        // 用户手动中断：立即记 cancelled，绝不记成 failed
        if (finalState === 'cancelled') {
          finish({
            state: 'cancelled',
            finishedAt: Date.now(),
            queuePosition: undefined,
            error: {
              code: code === 'wait_failed' ? 'execution_interrupted' : code,
              message: error instanceof Error ? error.message : String(error),
            },
          })
          return
        }
        // 确定终态（ComfyUI 明确告知失败，或认证失败）立即记
        if (isFatalRunError(error)) {
          finish({
            state: 'failed',
            finishedAt: Date.now(),
            queuePosition: undefined,
            error: {
              code,
              message: error instanceof Error ? error.message : String(error),
              ...(typeof (error as { kind?: unknown }).kind === 'string' ? { kind: (error as { kind: string }).kind } : {}),
            },
          })
          return
        }
        // 网络类错误：ComfyUI 重启/瞬断时很常见，连续若干次才放弃
        transientFailures += 1
        if (transientFailures >= TRANSIENT_LIMIT) {
          // 写 unknown 而不是 failed：我们只是查不到，没有证据说任务失败了。
          // sweep 没有会话通道，这条记录就是模型唯一能看到的东西 ——
          // 写成 failed 会让它重跑白等，而图可能已经在盘上了。
          finish({
            state: finalStateOf(error),
            finishedAt: Date.now(),
            queuePosition: undefined,
            error: {
              code,
              message: error instanceof Error ? error.message : String(error),
              ...(typeof (error as { kind?: unknown }).kind === 'string' ? { kind: (error as { kind: string }).kind } : {}),
            },
          })
        } else {
          // 日志自己抛错不能把轮询带崩：这里是 catch 分支里最后一句话，
          // 它一旦逃逸就是 unhandledRejection（Node 默认结束进程）。
          try {
            const detail = error instanceof Error ? error.message : String(error)
            options.logger?.warn?.(`[sweep] ${promptId} 第 ${transientFailures} 次查询失败，继续等：${detail}`)
          } catch {
            // 记不下就算了，下一 tick 继续
          }
        }
      } finally {
        inflight = false
      }
    })()
  }, intervalMs)

  timer.unref?.()
  // 与 watchRun 共用同一张表：stopAllWatchers() 才能一起清掉
  watchers.set(promptId, { timer, startedAt, stop })
  return stop
}
