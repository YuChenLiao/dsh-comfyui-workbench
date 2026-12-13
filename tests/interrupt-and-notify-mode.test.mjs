/**
 * 中断隔离、防误唤醒提醒策略（`notifyMode`）与 60 分钟后台盯守回归测试。
 *
 * 锁定两类严重线上事故不再复发：
 * 1. 面板点击「中断」或 ComfyUI 原生 Cancel → 不再把 `execution_interrupted` 当成
 *    `execution_failed` 往对话发提醒，彻底切断“中断 → 唤醒模型 → 自动重跑 → 再中断”死循环；
 * 2. 长耗时任务（5~15 分钟）与默认静默后台（`notifyMode: 'off'`）：
 *    - 默认 `off`：后台正常收图、写 sidecar、登记索引/交付物、更新状态表，但 0 次 followup；
 *    - `done-only`：仅出图成功提醒一次（带防误触抬头），失败/超时/网络抖动/中断全静默；
 *    - `comfyui_run({ promptId })` 续查拿到终态立刻停掉旧 watcher，不发重复提醒；
 *    - `comfyui_rerun` 多张变体走 `BatchCollector` 汇总为 1 条通知，不再发 N 条；
 *    - 后台盯守预算默认放宽至 60 分钟（`BG_WATCH_MAX_MS` / `SWEEP_MIN_BUDGET_MS`）。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import {
  BG_WATCH_MAX_MS,
  BatchCollector,
  NOTICE_HEADER,
  RunRegistry,
  SWEEP_MIN_BUDGET_MS,
  clearInterrupted,
  createWorkflowRoutes,
  finalStateOf,
  hasWatcher,
  isInterruptedHistory,
  isRetryable,
  markInterrupted,
  rerunTool,
  resolveSettings,
  runBatchTool,
  runTool,
  stopAllWatchers,
  watchRun,
} from '../lib/index.js'

const WF = {
  1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'x.safetensors' } },
  2: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, model: ['1', 0], positive: ['3', 0], negative: ['4', 0], latent_image: ['5', 0] } },
  3: { class_type: 'CLIPTextEncode', inputs: { text: 'a', clip: ['1', 1] } },
  4: { class_type: 'CLIPTextEncode', inputs: { text: 'b', clip: ['1', 1] } },
  5: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
  6: { class_type: 'VAEDecode', inputs: { samples: ['2', 0], vae: ['1', 2] } },
  7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function waitFor(predicate, timeoutMs = 4_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await sleep(25)
  }
  return false
}

function makeDeps(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwf-int-'))
  const file = path.join(dir, 'wf.json')
  fs.writeFileSync(file, JSON.stringify(WF))
  let seq = 0
  const added = []
  const runs = new RunRegistry(dir)
  return {
    dir,
    file,
    added,
    runs,
    deps: {
      client: {
        baseUrl: 'http://127.0.0.1:8188',
        async objectInfo() {
          const info = {}
          for (const node of Object.values(WF)) info[node.class_type] = { input: {}, output: [], output_node: false }
          return info
        },
        async queuePrompt() {
          seq += 1
          return { promptId: options.promptId ?? `pid-${seq}`, warnings: [] }
        },
        async queue() { return options.queue ? options.queue() : { running: [], pending: [] } },
        async history(promptId) { return options.history ? options.history(promptId) : undefined },
        async view() { return PNG },
        async interrupt() { return true },
      },
      workflowsDir: dir,
      outputDir: dir,
      timeoutMs: 30_000,
      pollIntervalMs: 25,
      ...(options.notifyMode === undefined ? {} : { notifyMode: options.notifyMode }),
      overrides: new Map(),
      runs,
      index: { add: item => added.push(item), list: () => [], remove: () => {}, dropItems: () => {} },
      assertWritable: () => {},
    },
  }
}

after(() => {
  stopAllWatchers()
  clearInterrupted()
})

test('默认配置：notifyMode 为 off，后台盯守预算放宽到 60 分钟', () => {
  const settings = resolveSettings({})
  assert.equal(settings.notifyMode, 'off')
  assert.equal(BG_WATCH_MAX_MS, 60 * 60_000)
  assert.equal(SWEEP_MIN_BUDGET_MS, 60 * 60_000)

  assert.equal(resolveSettings({ notifyMode: 'done-only' }).notifyMode, 'done-only')
  assert.equal(resolveSettings({ notifyMode: 'all' }).notifyMode, 'all')
  assert.equal(resolveSettings({ notifyMode: 'bogus' }).notifyMode, 'off')
  assert.equal(resolveSettings({}, { COMFYUI_NOTIFY_MODE: 'done-only' }).notifyMode, 'done-only')
})

test('execution_interrupted 独立识别：不可重试、终态为 cancelled 而非 failed', () => {
  const interruptedEntry = {
    status: {
      status_str: 'error',
      messages: [['execution_interrupted', { prompt_id: 'p1', node_id: '2', node_type: 'KSampler' }]],
    },
  }
  assert.equal(isInterruptedHistory(interruptedEntry), true)
  assert.equal(isInterruptedHistory({ status: { status_str: 'error', messages: [['execution_error', {}]] } }), false)

  const err = Object.assign(new Error('interrupted'), { code: 'execution_interrupted' })
  assert.equal(isRetryable(err), false)
  assert.equal(finalStateOf(err), 'cancelled')
})

test('面板 POST /interrupt：立刻标 cancelled、停掉 watcher 且绝不往对话发提醒', async () => {
  const { dir, runs, deps } = makeDeps({
    promptId: 'pid-panel-int',
    history: () => ({
      status: {
        status_str: 'error',
        messages: [['execution_interrupted', { prompt_id: 'pid-panel-int' }]],
      },
    }),
  })
  const notices = []
  runs.submit('pid-panel-int', 'wf')
  runs.update('pid-panel-int', { state: 'running', startedAt: Date.now(), queuePosition: 0 })

  // 即使开着 notifyMode: 'all'，面板点中断后也绝不能唤醒对话
  watchRun({
    client: deps.client,
    deliverNotice: text => notices.push(text),
    promptId: 'pid-panel-int',
    outputDir: dir,
    intervalMs: 40,
    notifyMode: 'all',
    registry: runs,
  })
  assert.equal(hasWatcher('pid-panel-int'), true)

  const routes = createWorkflowRoutes({
    client: deps.client,
    supervisor: { status: () => ({ state: 'external' }), recheckExternal: async () => ({}) },
    workflowDir: dir,
    settings: resolveSettings({}),
    assertWritable: () => {},
    defaultOutputDir: dir,
    runs,
  })
  let statusCode = 0
  let body = ''
  const fakeRes = {
    writeHead(code) { statusCode = code },
    end(chunk) { body = String(chunk ?? '') },
  }
  await routes.exact['/interrupt'].handle(new URL('http://x/interrupt'), fakeRes, { method: 'POST' })

  assert.equal(statusCode, 200)
  assert.equal(JSON.parse(body).ok, true)
  assert.equal(runs.get('pid-panel-int')?.state, 'cancelled', '中断后状态必须是 cancelled 而非 failed')
  assert.equal(hasWatcher('pid-panel-int'), false, '中断后必须立刻停掉后台 watcher')

  await sleep(160)
  assert.equal(notices.length, 0, '面板中断绝不能给对话发任何提醒')
  clearInterrupted('pid-panel-int')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('ComfyUI 原生界面中断：watchRun 即使在 all 模式下也收敛为 cancelled 且 0 次唤醒对话', async () => {
  const { dir, runs, deps } = makeDeps({
    history: () => ({
      status: {
        status_str: 'error',
        messages: [['execution_interrupted', { prompt_id: 'pid-native-int' }]],
      },
    }),
  })
  const notices = []
  runs.submit('pid-native-int', 'wf')

  const stop = watchRun({
    client: deps.client,
    deliverNotice: text => notices.push(text),
    promptId: 'pid-native-int',
    outputDir: dir,
    intervalMs: 25,
    notifyMode: 'all',
    registry: runs,
  })

  const settled = await waitFor(() => runs.get('pid-native-int')?.state === 'cancelled')
  stop()
  assert.equal(settled, true, `ComfyUI 原生中断应收敛为 cancelled，实际 ${runs.get('pid-native-int')?.state}`)
  assert.equal(notices.length, 0, '手动中断绝不能唤醒对话')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('同步 wait 期间被用户中断：返回 cancelled: true 并提示不要自动重试', async () => {
  const { dir, file, runs, deps } = makeDeps({
    promptId: 'pid-sync-int',
    history: () => ({
      status: {
        status_str: 'error',
        messages: [['execution_interrupted', { prompt_id: 'pid-sync-int' }]],
      },
    }),
  })
  const result = await runTool(deps).execute({ workflow: { path: file }, vars: { seed: 1 }, wait: 5_000 })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'execution_interrupted')
  assert.equal(result.cancelled, true)
  assert.match(String(result.hint ?? ''), /不要自动重试/)
  assert.equal(runs.get('pid-sync-int')?.state, 'cancelled')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('notifyMode 默认 off：后台静默收图、落盘、登记索引与交付物，0 次唤醒对话', async () => {
  const { dir, file, runs, added, deps } = makeDeps({
    promptId: 'pid-silent',
    history: () => ({
      status: { status_str: 'success', completed: true },
      outputs: { 7: { images: [{ filename: 'silent.png', subfolder: '', type: 'output' }] } },
    }),
  })
  const notices = []
  const deliverables = []

  const result = await runTool(deps).execute(
    { workflow: { path: file }, vars: { seed: 7 }, wait: false, tags: ['silent-tag'] },
    {
      deliverNotice: text => notices.push(text),
      onDeliverables: files => deliverables.push(...files),
    },
  )
  assert.equal(result.ok, true)
  assert.equal(result.pending, true)
  assert.match(String(result.hint ?? ''), /不要重复调用/)

  const done = await waitFor(() => runs.get('pid-silent')?.state === 'done')
  assert.equal(done, true, 'off 模式下后台仍必须正常收图并收敛 done')
  assert.equal(added.length, 1, 'off 模式下必须登记资产索引')
  assert.equal(deliverables.length, 1, 'off 模式下仍应登记交付物')
  await sleep(120)
  assert.equal(notices.length, 0, 'off 模式下绝不调用 deliverNotice / followup')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('notifyMode: done-only：成功提醒一次（含防误触抬头），失败与超时全静默', async () => {
  // 1) 成功：提醒一次且带 NOTICE_HEADER
  const okCtx = makeDeps({
    history: () => ({
      status: { status_str: 'success', completed: true },
      outputs: { 7: { images: [{ filename: 'ok.png', subfolder: '', type: 'output' }] } },
    }),
  })
  const okNotices = []
  okCtx.runs.submit('p-ok', 'wf')
  const stopOk = watchRun({
    client: okCtx.deps.client,
    deliverNotice: text => okNotices.push(text),
    promptId: 'p-ok',
    outputDir: okCtx.dir,
    intervalMs: 25,
    notifyMode: 'done-only',
    registry: okCtx.runs,
  })
  assert.equal(await waitFor(() => okCtx.runs.get('p-ok')?.state === 'done'), true)
  stopOk()
  assert.equal(okNotices.length, 1)
  assert.ok(okNotices[0].startsWith(NOTICE_HEADER), '通知必须带防误触抬头')
  fs.rmSync(okCtx.dir, { recursive: true, force: true })

  // 2) 真实执行失败：done-only 下不唤醒对话，只更新状态表为 failed
  const errCtx = makeDeps({
    history: () => ({
      status: { status_str: 'error', messages: [['execution_error', { exception_message: 'OOM' }]] },
    }),
  })
  const errNotices = []
  errCtx.runs.submit('p-err', 'wf')
  const stopErr = watchRun({
    client: errCtx.deps.client,
    deliverNotice: text => errNotices.push(text),
    promptId: 'p-err',
    outputDir: errCtx.dir,
    intervalMs: 25,
    notifyMode: 'done-only',
    registry: errCtx.runs,
  })
  assert.equal(await waitFor(() => errCtx.runs.get('p-err')?.state === 'failed'), true)
  stopErr()
  assert.equal(errNotices.length, 0, 'done-only 下失败绝不能唤醒对话')
  fs.rmSync(errCtx.dir, { recursive: true, force: true })

  // 3) 超时放弃：done-only 下静默不唤醒
  const toCtx = makeDeps({ history: () => undefined })
  const toNotices = []
  toCtx.runs.submit('p-to', 'wf')
  const stopTo = watchRun({
    client: toCtx.deps.client,
    deliverNotice: text => toNotices.push(text),
    promptId: 'p-to',
    outputDir: toCtx.dir,
    intervalMs: 25,
    maxWaitMs: 70,
    notifyMode: 'done-only',
    registry: toCtx.runs,
  })
  assert.equal(await waitFor(() => toCtx.runs.get('p-to')?.state === 'unknown'), true)
  stopTo()
  assert.equal(toNotices.length, 0, 'done-only 下超时放弃绝不能唤醒对话')
  fs.rmSync(toCtx.dir, { recursive: true, force: true })
})

test('comfyui_run 续查拿到成图后立刻停掉旧 watcher，不重复发通知', async () => {
  let done = false
  const { dir, file, runs, deps } = makeDeps({
    promptId: 'pid-resume-dedup',
    notifyMode: () => 'done-only',
    history: () => (done
      ? {
        status: { status_str: 'success', completed: true },
        outputs: { 7: { images: [{ filename: 'r.png', subfolder: '', type: 'output' }] } },
      }
      : undefined),
  })
  const notices = []
  const tool = runTool(deps)

  await tool.execute(
    { workflow: { path: file }, vars: { seed: 1 }, wait: false },
    { deliverNotice: text => notices.push(text) },
  )
  assert.equal(hasWatcher('pid-resume-dedup'), true)

  done = true
  const resumed = await tool.execute({ promptId: 'pid-resume-dedup', wait: false })
  assert.equal(resumed.ok, true)
  assert.equal(resumed.pending, undefined)
  assert.equal(hasWatcher('pid-resume-dedup'), false, '续查拿到结果后必须停掉旧 watcher')
  assert.equal(runs.get('pid-resume-dedup')?.state, 'done')

  await sleep(160)
  assert.equal(notices.length, 0, '已经由续查直接返回成图，旧 watcher 绝不能再发重复通知')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('comfyui_rerun 多张变体走 BatchCollector 汇总为 1 条通知（不再发 N 条）', async () => {
  const { dir, deps } = makeDeps({
    notifyMode: () => 'done-only',
    history: () => ({
      status: { status_str: 'success', completed: true },
      outputs: { 7: { images: [{ filename: 'v.png', subfolder: '', type: 'output' }] } },
    }),
  })
  const imgFile = path.join(dir, 'source.png')
  fs.writeFileSync(imgFile, PNG)
  fs.writeFileSync(`${imgFile}.json`, JSON.stringify({ workflowId: 'wf', vars: { seed: 100 } }))

  const notices = []
  const res = await rerunTool(deps).execute(
    { from: imgFile, count: 3, wait: false },
    { deliverNotice: text => notices.push(text) },
  )
  assert.equal(res.ok, true)
  assert.equal(res.promptIds.length, 3)

  assert.equal(await waitFor(() => notices.length > 0), true)
  await sleep(180)
  assert.equal(notices.length, 1, `3 张变体必须汇总为 1 条通知，实际 ${notices.length} 条`)
  assert.match(notices[0], /本批 3 条全部结束/)
  assert.match(notices[0], /3 成功/)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('BatchCollector：全批手动中断静默不发汇总；部分中断明确注明不要重试', () => {
  const silent = []
  const c1 = new BatchCollector({ total: 2, deliver: text => silent.push(text), notifyMode: 'all' })
  c1.settle({ promptId: 'a', ok: false, cancelled: true, text: '中断' })
  c1.settle({ promptId: 'b', ok: false, cancelled: true, text: '中断' })
  assert.equal(silent.length, 0, '整批都被手动中断时应静默释放，不唤醒对话')
  c1.dispose()

  const mixed = []
  const c2 = new BatchCollector({ total: 2, deliver: text => mixed.push(text), notifyMode: 'done-only' })
  c2.settle({ promptId: 'a', index: 0, ok: true, text: '完成', artifacts: ['/tmp/a.png'] })
  c2.settle({ promptId: 'b', index: 1, ok: false, cancelled: true, text: '中断' })
  assert.equal(mixed.length, 1)
  assert.match(mixed[0], /1 成功/)
  assert.match(mixed[0], /1 已中断/)
  assert.match(mixed[0], /不要自动重试/)
  c2.dispose()

  const failOnlyDoneOnly = []
  const c3 = new BatchCollector({ total: 1, deliver: text => failOnlyDoneOnly.push(text), notifyMode: 'done-only' })
  c3.settle({ promptId: 'x', ok: false, text: 'OOM' })
  assert.equal(failOnlyDoneOnly.length, 0, 'done-only 下全失败批次不唤醒对话')
  c3.dispose()

  // 顺手验 run_batch 默认 notifyMode=off 静默
  const offBatch = makeDeps({
    history: () => ({
      status: { status_str: 'success', completed: true },
      outputs: { 7: { images: [{ filename: 'o.png', subfolder: '', type: 'output' }] } },
    }),
  })
  const offNotices = []
  return runBatchTool(offBatch.deps).execute(
    { workflow: { path: offBatch.file }, runs: [{ vars: { seed: 1 } }], wait: false },
    { deliverNotice: text => offNotices.push(text) },
  ).then(async () => {
    assert.equal(await waitFor(() => offBatch.runs.list({ limit: 1 })[0]?.state === 'done'), true)
    await sleep(100)
    assert.equal(offNotices.length, 0, 'run_batch 默认 off 模式下 0 次唤醒对话')
    markInterrupted('temp-check')
    clearInterrupted('temp-check')
    fs.rmSync(offBatch.dir, { recursive: true, force: true })
  })
})
