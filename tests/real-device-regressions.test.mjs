/**
 * 2026-12-08 真机测试报告回归套件：
 *
 * - P0-1：`comfyui_run_batch` 的 `grid` 模式合并顶层 `vars`（grid 优先）、回显 `effectiveVars` 与汇总摘要、
 *   未传 `prompt` 时显式警告，以及 `runs` 合并顶层 `vars` 与空数组边界。
 * - P0-2：`comfyui_run` 的 `wait` 超时自动转后台 watcher/sweep 接管（不写终态 `unknown`），
 *   `comfyui_run({ promptId, wait })` 续查真正遵守 `wait` 时长并在完成时登记资产与交付物。
 * - P1-3：`comfyui_run_batch` 的 `tags` 在同步与异步、grid 与 runs 路径均写入 sidecar 与资产索引。
 * - P2-4：`outputPath` 强制目录语义，拒绝疑似文件路径（如 `.png` / `.jpg`）防止误建同名目录。
 * - 进度提示全链路：`waitForRun` 同步等待期间同步 `/ws` 进度与潜空间预览帧写入 `RunRegistry`，
 *   `/run-status?callId=` 实时返回本轮工具调用的运行快照，以及 `ToolRunCard` 批量总数预估。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { after, test } from 'node:test'

import {
  ComfyClient,
  RunRegistry,
  createWorkflowRoutes,
  rerunTool,
  resolveOutputPath,
  runBatchTool,
  runTool,
  waitForRun,
} from '../lib/index.js'
import { stopAllWatchers } from '../lib/run.js'
import { listenSafe } from './helpers.mjs'

const require = createRequire(import.meta.url)

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

const WF = {
  1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'moss.safetensors' } },
  2: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, cfg: 7, model: ['1', 0], positive: ['3', 0], negative: ['4', 0], latent_image: ['5', 0] } },
  3: { class_type: 'CLIPTextEncode', inputs: { text: 'This is a high-quality digital illustration placeholder', clip: ['1', 1] } },
  4: { class_type: 'CLIPTextEncode', inputs: { text: 'lowres', clip: ['1', 1] } },
  5: { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
  6: { class_type: 'VAEDecode', inputs: { samples: ['2', 0], vae: ['1', 2] } },
  7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 't2i' } },
}

const cleanupDirs = []
after(() => {
  stopAllWatchers()
  for (const dir of cleanupDirs) fs.rmSync(dir, { recursive: true, force: true })
})

function tmpDir(prefix = 'cwb-reg-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  cleanupDirs.push(dir)
  return dir
}

function makeDeps(options = {}) {
  const dir = tmpDir('cwb-reg-')
  fs.writeFileSync(path.join(dir, 'moss.json'), JSON.stringify(WF))
  const submitted = []
  const indexed = []
  let seq = 0
  const runs = new RunRegistry(dir)
  const deps = {
    client: {
      baseUrl: 'http://127.0.0.1:8188',
      clientId: '11111111-2222-4333-8444-555555555555',
      async objectInfo() {
        const info = {}
        for (const node of Object.values(WF)) info[node.class_type] = { input: {}, output: [], output_node: false }
        return info
      },
      async queuePrompt(workflow) {
        seq += 1
        const promptId = `reg-pid-${seq}`
        submitted.push({ promptId, workflow })
        return { promptId, warnings: [] }
      },
      async queue() {
        return options.queue ? options.queue() : { running: [], pending: [] }
      },
      async history(promptId) {
        if (options.history) return options.history(promptId)
        return {
          status: { status_str: 'success', completed: true },
          outputs: { 7: { images: [{ filename: `${promptId}.png`, subfolder: '', type: 'output' }] } },
        }
      },
      async view() {
        return PNG
      },
    },
    workflowsDir: dir,
    outputDir: dir,
    timeoutMs: 30_000,
    pollIntervalMs: 25,
    overrides: new Map(),
    runs,
    index: { add: item => indexed.push(item), list: () => indexed, remove: () => {}, dropItems: () => {} },
    assertWritable: () => {},
    progressStream: () => options.progressStream === true,
  }
  return { deps, dir, submitted, indexed, runs }
}

async function waitFor(predicate, { timeoutMs = 4_000, intervalMs = 25 } = {}) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true
    await new Promise(resolve => setTimeout(resolve, intervalMs))
  }
  return false
}

test('P0-1 + P1-3：grid 模式合并顶层 vars（grid 覆盖同名键）、写入 tags 至 sidecar 与索引并回显 effectiveVars', async () => {
  const { deps, submitted, indexed } = makeDeps()
  deps.notifyMode = () => 'all'
  const notices = []
  const tool = runBatchTool(deps)

  // schema 必须显式暴露顶层 vars / tags / outputPath，且不强制要求 runs
  assert.ok('vars' in tool.parameters.properties)
  assert.ok('tags' in tool.parameters.properties)
  assert.ok('outputPath' in tool.parameters.properties)
  assert.deepEqual(tool.parameters.required, [])

  const result = await tool.execute({
    workflow: { id: 'moss' },
    grid: { seed: [101, 202], steps: [8, 12], width: [768] },
    // vars.width 与 grid.width 同时给出：grid 应覆盖 vars；其余 prompt / height / cfg 保留
    vars: { prompt: '秋日银杏大道红围巾少女', width: 512, height: 768, cfg: 1.5 },
    wait: 10_000,
    tags: ['test-batch', 'grid'],
  }, {
    deliverNotice: text => notices.push(text),
  })

  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(submitted.length, 4)
  assert.deepEqual(result.tags, ['test-batch', 'grid'])

  for (const item of submitted) {
    assert.equal(item.workflow['3'].inputs.text, '秋日银杏大道红围巾少女', '顶层 vars.prompt 必须传进每条 grid')
    assert.equal(item.workflow['5'].inputs.width, 768, 'grid.width 必须优先于 vars.width')
    assert.equal(item.workflow['5'].inputs.height, 768, '顶层 vars.height 不能丢失')
    assert.equal(item.workflow['2'].inputs.cfg, 1.5, '顶层 vars.cfg 不能丢失')
  }

  // 每条返回回显 effectiveVars，且 sidecar + 索引都必须有 tags
  assert.equal(result.results.length, 4)
  for (const row of result.results) {
    assert.equal(row.ok, true)
    assert.equal(row.effectiveVars?.prompt, '秋日银杏大道红围巾少女')
    assert.equal(row.effectiveVars?.width, 768)
    assert.equal(row.effectiveVars?.height, 768)
    assert.equal(row.artifacts?.length, 1)
    const sidecar = JSON.parse(fs.readFileSync(`${row.artifacts[0]}.json`, 'utf8'))
    assert.deepEqual(sidecar.tags, ['test-batch', 'grid'], 'batch 产物 sidecar 必须写入 tags')
    assert.equal(sidecar.prompt, '秋日银杏大道红围巾少女')
  }

  assert.equal(indexed.length, 4)
  for (const entry of indexed) {
    assert.deepEqual(entry.tags, ['test-batch', 'grid'], 'batch 资产索引必须写入 tags')
  }

  // 批量汇总通知包含生效参数摘要
  await waitFor(() => notices.length > 0)
  assert.match(notices[0], /seed=101/)
  assert.match(notices[0], /秋日银杏大道红围巾少女/)
})

test('P0-1 + P1-3：runs 异步路径同样写 tags 进 sidecar/索引，缺 prompt 条目给出显式告警', async () => {
  const { deps, indexed } = makeDeps()
  const tool = runBatchTool(deps)
  const result = await tool.execute({
    workflow: { id: 'moss' },
    vars: { width: 640, height: 640 },
    runs: [
      { vars: { seed: 1, prompt: '显式提示词' } },
      { vars: { seed: 2 } }, // 缺 prompt：回落模板默认并给出显式警告
    ],
    wait: false,
    tags: ['async-batch'],
  })

  assert.equal(result.ok, true)
  assert.equal(result.results[0].effectiveVars?.prompt, '显式提示词')
  assert.equal(result.results[0].effectiveVars?.width, 640)
  assert.equal(result.results[1].effectiveVars?.width, 640)
  assert.ok(
    (result.results[1].notes ?? []).some(note => /未显式传入/.test(note) && /模板默认提示词/.test(note)),
    `缺 prompt 时必须显式警告，实际：${JSON.stringify(result.results[1].notes)}`,
  )
  assert.ok(
    !(result.results[0].notes ?? []).some(note => /未显式传入/.test(note)),
    '显式传了 prompt 不该触发默认提示词告警',
  )

  // 等异步 sweep 收完图：sidecar 与索引都必须带 tags
  await waitFor(() => deps.runs.list({ limit: 10 }).every(r => r.state === 'done'))
  for (const rec of deps.runs.list({ limit: 10 })) {
    const file = rec.artifacts?.[0]?.path
    assert.ok(file !== undefined)
    const sidecar = JSON.parse(fs.readFileSync(`${file}.json`, 'utf8'))
    assert.deepEqual(sidecar.tags, ['async-batch'], '异步 batch 同样必须把 tags 写入 sidecar')
  }
  assert.equal(indexed.length, 2)
  assert.ok(indexed.every(item => JSON.stringify(item.tags) === JSON.stringify(['async-batch'])))
  stopAllWatchers()
})

test('P0-2：wait 超时后后台 watcher 自动接管取图登记；续查 comfyui_run({ promptId, wait }) 真正阻塞等待', async () => {
  let ready = false
  const notices = []
  const deliverables = []
  const { deps, indexed } = makeDeps({
    history: promptId => {
      if (!ready) return undefined
      return {
        status: { status_str: 'success', completed: true },
        outputs: { 7: { images: [{ filename: `${promptId}.png`, subfolder: '', type: 'output' }] } },
      }
    },
  })
  deps.notifyMode = () => 'all'

  const tool = runTool(deps)
  // 1) 短 wait 超时：返回 pending + detached，记录保留活跃态，后台 watcher 接管
  const first = await tool.execute({
    workflow: { id: 'moss' },
    vars: { prompt: '雪山湖泊', seed: 77 },
    wait: 1_000,
    tags: ['slow-run'],
  }, {
    deliverNotice: text => notices.push(text),
    onDeliverables: files => deliverables.push(...files),
  })
  assert.equal(first.ok, true)
  assert.equal(first.pending, true)
  assert.equal(first.detached, true)
  const pid = first.promptId
  assert.notEqual(deps.runs.get(pid)?.state, 'unknown', '超时转后台后不能提前写成终态 unknown')

  // 2) 在尚未完成前立即带 wait: 1_000 续查：必须真正等满约 1 秒，而不是 waitedMs: 0 立刻返回
  const resumeStart = Date.now()
  const stillPending = await tool.execute({ promptId: pid, wait: 1_000 })
  const resumeElapsed = Date.now() - resumeStart
  assert.equal(stillPending.ok, true)
  assert.equal(stillPending.pending, true)
  assert.ok(resumeElapsed >= 900, `续查必须遵守 wait，实际仅等 ${resumeElapsed}ms`)
  assert.ok((stillPending.waitedMs ?? 0) >= 900, `续查 waitedMs 不能为 0，实际 ${stillPending.waitedMs}`)
  assert.notEqual(deps.runs.get(pid)?.state, 'unknown', '续查 pending 不能把活跃记录改成 unknown')

  // 3) ComfyUI 完成出图：后台 watcher 自动取回落盘、写 sidecar（带 tags）、登记索引与交付物、发通知
  ready = true
  await waitFor(() => deps.runs.get(pid)?.state === 'done')
  const doneRec = deps.runs.get(pid)
  assert.equal(doneRec?.state, 'done')
  assert.equal(doneRec?.artifacts?.length, 1)
  const outPath = doneRec.artifacts[0].path
  assert.ok(fs.existsSync(outPath), '后台 watcher 必须把产物拉回落盘')
  const sidecar = JSON.parse(fs.readFileSync(`${outPath}.json`, 'utf8'))
  assert.deepEqual(sidecar.tags, ['slow-run'])
  assert.equal(indexed.length, 1)
  assert.equal(deliverables.length, 1)
  await waitFor(() => notices.length > 0)
  assert.match(notices[0], /出图完成/)

  // 4) 另起一个任务：模拟 250ms 后出图，带 wait: 3000 续查应直接在续查返回中拿到产物
  let secondReady = false
  const { deps: deps2, indexed: indexed2 } = makeDeps({
    history: promptId => {
      if (!secondReady) return undefined
      return {
        status: { status_str: 'success', completed: true },
        outputs: { 7: { images: [{ filename: `${promptId}.png`, subfolder: '', type: 'output' }] } },
      }
    },
  })
  const tool2 = runTool(deps2)
  const submitted2 = await tool2.execute({ workflow: { id: 'moss' }, vars: { prompt: '海边日落' }, wait: false })
  stopAllWatchers() // 模拟重启后无 watcher，由续查亲自等到完成
  setTimeout(() => { secondReady = true }, 250)
  const deliverables2 = []
  const resumed2 = await tool2.execute(
    { promptId: submitted2.promptId, wait: 3_000 },
    { onDeliverables: files => deliverables2.push(...files) },
  )
  assert.equal(resumed2.ok, true)
  assert.equal(resumed2.pending, undefined, '续查窗口内出图后应直接返回产物，不该再 pending')
  assert.equal(resumed2.artifacts?.length, 1)
  assert.equal(indexed2.length, 1)
  assert.equal(deliverables2.length, 1)
  stopAllWatchers()
})

test('P2-4：outputPath 仅接受目录路径，传疑似文件路径（如 .png）直接拒绝且不新建目录', async () => {
  const sessionDir = tmpDir('cwb-sess-')
  const fallbackDir = tmpDir('cwb-fb-')

  assert.throws(
    () => resolveOutputPath('comfyui-test-out/s3_aigirls.png', sessionDir, fallbackDir),
    err => err.code === 'invalid_output_path' && /目录/.test(err.message),
  )
  assert.throws(
    () => resolveOutputPath(path.join(sessionDir, 'photo.jpg'), sessionDir, fallbackDir),
    err => err.code === 'invalid_output_path',
  )
  // 正常目录放行
  assert.equal(
    resolveOutputPath('comfyui-test-out/sub', sessionDir, fallbackDir),
    path.join(sessionDir, 'comfyui-test-out', 'sub'),
  )

  const { deps, submitted } = makeDeps()
  const withSession = { ...deps, resolveSessionDirFor: () => sessionDir }

  const r = await runTool(withSession).execute({
    workflow: { id: 'moss' },
    vars: { prompt: 'test' },
    outputPath: 'comfyui-test-out/s3_aigirls.png',
    wait: false,
  })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'invalid_output_path')

  const b = await runBatchTool(withSession).execute({
    workflow: { id: 'moss' },
    runs: [{ vars: { prompt: 'test' } }],
    outputPath: 'comfyui-test-out/batch.webp',
    wait: false,
  })
  assert.equal(b.ok, false)
  assert.equal(b.results[0].code, 'invalid_output_path')

  const sidecarPath = path.join(deps.workflowsDir, 'src.png.json')
  fs.writeFileSync(sidecarPath, JSON.stringify({ workflowId: 'moss', vars: { prompt: 'test', seed: 1 } }))
  const rr = await rerunTool(withSession).execute({
    from: sidecarPath,
    outputPath: 'comfyui-test-out/rerun.png',
    wait: false,
  })
  assert.equal(rr.ok, false)
  assert.equal(rr.code, 'invalid_output_path')

  assert.equal(submitted.length, 0, '非法 outputPath 拦截前不能向 ComfyUI 提交任务')
  assert.equal(fs.existsSync(path.join(sessionDir, 'comfyui-test-out', 's3_aigirls.png')), false, '不能新建以 .png 结尾的目录')
})

test('进度提示全链路：waitForRun 同步等待写入 WS 进度与预览帧，/run-status?callId= 可实时查到，ToolRunCard 正确预估批量数', async () => {
  const instances = []
  class FakeWS {
    constructor(url) {
      this.url = url
      this.listeners = new Map()
      this.binaryType = 'blob'
      this.closed = false
      instances.push(this)
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) ?? []
      list.push(fn)
      this.listeners.set(type, list)
    }
    close() {
      this.closed = true
      for (const fn of this.listeners.get('close') ?? []) fn({})
    }
    emit(type, event) {
      for (const fn of this.listeners.get(type) ?? []) fn(event)
    }
  }

  const prevWS = globalThis.WebSocket
  globalThis.WebSocket = FakeWS
  try {
    let finish = false
    const { deps, runs } = makeDeps({
      progressStream: true,
      queue: () => ({ running: ['reg-pid-1'], pending: [] }),
      history: promptId => (finish
        ? { status: { status_str: 'success', completed: true }, outputs: { 7: { images: [{ filename: `${promptId}.png`, subfolder: '', type: 'output' }] } } }
        : undefined),
    })

    // 挂起 /run-status HTTP 路由验证 ?callId=...
    const routes = createWorkflowRoutes({
      client: deps.client,
      supervisor: { status: () => ({ state: 'external', managed: false, baseUrl: deps.client.baseUrl }) },
      workflowDir: deps.workflowsDir,
      settings: { outputDir: deps.outputDir, timeoutMs: 30_000, pollIntervalMs: 25, progressStream: true },
      assertWritable: () => {},
      defaultOutputDir: deps.outputDir,
      runs,
      getExporter: () => undefined,
    })
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const def = routes.exact[url.pathname]
      if (def) void def.handle(url, res, req)
      else { res.writeHead(404); res.end() }
    })
    const port = await listenSafe(server)

    try {
      const progressEvents = []
      const runPromise = runTool(deps).execute(
        { workflow: { id: 'moss' }, vars: { prompt: '星空' }, wait: 10_000 },
        { callId: 'call-sync-123', onProgress: tick => progressEvents.push(tick) },
      )

      await waitFor(() => instances.length === 1)
      assert.equal(instances.length, 1, '同步 wait 期间也必须建立 WS 订阅')

      // 推送采样进度与潜空间预览帧
      instances[0].emit('message', {
        data: JSON.stringify({ type: 'progress', data: { value: 4, max: 8, prompt_id: 'reg-pid-1', node: '2' } }),
      })
      const previewBuf = new Uint8Array(11)
      const view = new DataView(previewBuf.buffer)
      view.setUint32(0, 1, false)
      view.setUint32(4, 2, false)
      previewBuf.set([0x89, 0x50, 0x4e], 8)
      instances[0].emit('message', { data: previewBuf.buffer })

      // 此时工具尚未返回（仍在同步等待中），前端按 callId 查 /run-status 必须立刻拿到实时进度与 previewSeq
      const statusRes = await fetch(`http://127.0.0.1:${port}/run-status?callId=call-sync-123`)
      assert.equal(statusRes.status, 200)
      const statusJson = await statusRes.json()
      assert.equal(statusJson.ok, true)
      assert.equal(statusJson.runs.length, 1)
      assert.equal(statusJson.runs[0].promptId, 'reg-pid-1')
      assert.equal(statusJson.runs[0].state, 'running')
      assert.deepEqual(statusJson.runs[0].progress, { value: 4, max: 8, node: '2' })
      assert.ok(typeof statusJson.runs[0].previewSeq === 'number', '同步等待期间必须透出 previewSeq')
      assert.equal(progressEvents.length, 1)
      assert.deepEqual(progressEvents[0], { value: 4, max: 8, node: '2' })

      finish = true
      const done = await runPromise
      assert.equal(done.ok, true)
      assert.equal(instances[0].closed, true, '同步等待结束后必须关闭 WS 订阅')
      assert.equal(runs.get('reg-pid-1')?.progress, undefined, 'done 终态必须清除 progress')
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  } finally {
    globalThis.WebSocket = prevWS
  }

  // 验证客户端 ToolRunCard 的 expectedCountFromArgs
  let captured = null
  const prevWindow = globalThis.window
  globalThis.window = { __ModuleLoader__: { load: spec => { captured = spec } } }
  try {
    await import('../lib/client.js?reg-card=' + Date.now())
  } finally {
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
  }
  const mod = captured.factory(require)
  const { expectedCountFromArgs } = mod.__test
  assert.equal(expectedCountFromArgs(JSON.stringify({ grid: { seed: [1, 2], steps: [8, 12] } })), 4)
  assert.equal(expectedCountFromArgs(JSON.stringify({ runs: [{}, {}, {}] })), 3)
  assert.equal(expectedCountFromArgs(JSON.stringify({ count: 5 })), 5)
  assert.equal(expectedCountFromArgs('{not json'), 0)
})
