/**
 * 宿主取消（`ABORTED`）与工具输出契约。
 *
 * 真机现象：`comfyui_run` 同步等待被用户/宿主取消后，DSH 把结果改写成
 * `Error: tool call aborted`（`dsh-tools` 的 `toolAbortedResult`），而插件：
 *   1. 不读 `exec.signal`，仍空转到 waitMs；
 *   2. 取消后不转后台，产物不落盘、不进索引、不通知；
 *   3. `output.render` 返回中文摘要而非 JSON，卡片拿不到 `promptId`，
 *      于是永远停在"已完成"，进度条与预览帧全部失效。
 *
 * 这组用例把三条都钉住。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { ComfyClient, RunRegistry, rerunTool, runBatchTool, runTool, waitForRun } from '../lib/index.js'
import { stopAllWatchers } from '../lib/run.js'

const WF = {
  1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'x.safetensors' } },
  2: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, model: ['1', 0], positive: ['3', 0], negative: ['4', 0], latent_image: ['5', 0] } },
  3: { class_type: 'CLIPTextEncode', inputs: { text: 'a', clip: ['1', 1] } },
  4: { class_type: 'CLIPTextEncode', inputs: { text: 'b', clip: ['1', 1] } },
  5: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
  6: { class_type: 'VAEDecode', inputs: { samples: ['2', 0], vae: ['1', 2] } },
  7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
}

after(() => {
  stopAllWatchers()
})

/** 一个"永远还在跑"的 ComfyUI：history 恒为空。 */
function makeDeps() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runabort-'))
  const file = path.join(dir, 'wf.json')
  fs.writeFileSync(file, JSON.stringify(WF))
  let polls = 0
  return {
    polls: () => polls,
    file,
    dir,
    deps: {
      client: {
        baseUrl: 'http://127.0.0.1:8188',
        async objectInfo() {
          const info = {}
          for (const node of Object.values(WF)) info[node.class_type] = { input: {}, output: [], output_node: false }
          return info
        },
        async queuePrompt() { return { promptId: 'pid-abort', warnings: [] } },
        async queue() { return { running: [], pending: [] } },
        async history() { polls += 1; return {} },
        async view() { return Buffer.alloc(0) },
      },
      workflowsDir: dir,
      outputDir: dir,
      timeoutMs: 30_000,
      pollIntervalMs: 20,
      overrides: new Map(),
      runs: new RunRegistry(dir),
      index: { add: () => {}, list: () => [], remove: () => {}, dropItems: () => {} },
      assertWritable: () => {},
    },
  }
}

test('comfyui_run 的 output.render 必须是 JSON —— 卡片靠它拿 promptId', () => {
  const { deps, file, dir } = makeDeps()
  const tool = runTool(deps)
  const blocks = tool.output.render({}, { ok: true, pending: true, promptId: 'pid-9', waitedMs: 10, message: 'm', hint: 'h' })
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].type, 'text')
  const parsed = JSON.parse(blocks[0].text)
  assert.equal(parsed.promptId, 'pid-9', 'render 必须是可解析的 JSON，且带 promptId')
  assert.equal(parsed.pending, true)
  // 完成态同样要结构化：卡片要从 artifacts 里取路径
  const done = JSON.parse(tool.output.render({}, {
    ok: true,
    promptId: 'pid-9',
    workflowId: 'wf',
    durationMs: 100,
    artifacts: [{ path: '/tmp/a.png', mime: 'image/png', bytes: 1 }],
  })[0].text)
  assert.equal(done.artifacts.length, 1)
  assert.equal(done.artifacts[0].path, '/tmp/a.png')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('waitForRun：signal 取消后立即返回 pending + aborted，不再轮询', async () => {
  const { deps, dir } = makeDeps()
  const controller = new AbortController()
  const started = Date.now()
  const run = waitForRun(deps.client, 'pid-abort', {
    timeoutMs: 60_000,
    pollIntervalMs: 20,
    fallback: { outputDir: dir },
    signal: controller.signal,
  })
  // 先让它至少轮询一轮，再取消
  await new Promise(resolve => setTimeout(resolve, 60))
  controller.abort()
  const outcome = await run
  const elapsed = Date.now() - started

  assert.equal(outcome.pending, true)
  assert.equal(outcome.aborted, true, '取消必须是 aborted，而不是等满 timeoutMs')
  assert.ok(elapsed < 2_000, `取消后应立即返回，实际 ${elapsed}ms（timeoutMs 是 60s）`)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('comfyui_run：取消后转后台 watcher、保留活跃状态、并发出通知且最终收图落盘', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runabort-bg-'))
  const file = path.join(dir, 'wf.json')
  fs.writeFileSync(file, JSON.stringify(WF))
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let completed = false
  const added = []
  const deliverables = []
  const deps = {
    client: {
      baseUrl: 'http://127.0.0.1:8188',
      async objectInfo() {
        const info = {}
        for (const node of Object.values(WF)) info[node.class_type] = { input: {}, output: [], output_node: false }
        return info
      },
      async queuePrompt() { return { promptId: 'pid-abort', warnings: [] } },
      async queue() { return { running: [], pending: [] } },
      async history() {
        if (!completed) return undefined
        return {
          status: { status_str: 'success', completed: true },
          outputs: { '7': { images: [{ filename: 'done.png', subfolder: '', type: 'output' }] } },
        }
      },
      async view() { return pngBytes },
    },
    workflowsDir: dir,
    outputDir: dir,
    timeoutMs: 30_000,
    pollIntervalMs: 20,
    notifyMode: () => 'done-only',
    overrides: new Map(),
    runs: new RunRegistry(dir),
    index: { add: item => added.push(item), list: () => [], remove: () => {}, dropItems: () => {} },
    assertWritable: () => {},
  }

  const controller = new AbortController()
  const notices = []
  const exec = {
    signal: controller.signal,
    deliverNotice: text => notices.push(text),
    onDeliverables: files => deliverables.push(...files),
  }

  const pending = runTool(deps).execute(
    { workflow: { path: file }, vars: { seed: 1 }, wait: 60_000 },
    exec,
  )
  await new Promise(resolve => setTimeout(resolve, 60))
  controller.abort()
  const result = await pending

  assert.equal(result.ok, true)
  assert.equal(result.pending, true)
  assert.equal(result.detached, true, '取消后必须标记为已转后台')

  const recordBefore = deps.runs.get('pid-abort')
  assert.ok(recordBefore !== undefined, '运行记录必须存在')
  assert.notEqual(recordBefore.state, 'unknown', '转后台后不能写成终态 unknown，否则卡片停表')
  assert.equal(recordBefore.state, 'queued', '应保留活跃状态，等 watcher 收敛')
  assert.equal(notices.length, 0, '转后台瞬间绝不能发 followup 唤醒对话（防止 ABORTED + 提醒引发重复执行）')

  // 随后 ComfyUI 跑完：后台 watcher 必须真把图落盘、登记索引、登记交付物并收敛到 done
  completed = true
  const deadline = Date.now() + 3_000
  while (Date.now() < deadline && deps.runs.get('pid-abort')?.state !== 'done') {
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  const recordAfter = deps.runs.get('pid-abort')
  assert.equal(recordAfter?.state, 'done', '后台收图后状态必须收敛到 done')
  assert.equal(recordAfter?.artifacts?.length, 1)
  assert.ok(fs.existsSync(recordAfter.artifacts[0].path), '产物必须真实落盘')
  assert.equal(added.length, 1, '产物必须写入资产索引')
  assert.equal(deliverables.length, 1, '产物必须登记交付物')
  assert.equal(notices.length, 1, 'done-only 模式下仅在真正出图完成后提醒一次')

  stopAllWatchers()
  fs.rmSync(dir, { recursive: true, force: true })
})

test('waitForRun：HTTP 请求挂起期间收到 signal.abort 也立即退出', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runabort-http-'))
  let viewRequested = false
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith('/history/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        p1: {
          status: { completed: true, status_str: 'success' },
          outputs: { '7': { images: [{ filename: 'slow.png', subfolder: '', type: 'output' }] } },
        },
      }))
      return
    }
    if (url.pathname === '/view') {
      viewRequested = true
      // 故意挂起响应不返回，等外部 signal 打断
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}`, viewTimeoutMs: 60_000 })
  const controller = new AbortController()

  try {
    const started = Date.now()
    const running = waitForRun(client, 'p1', {
      timeoutMs: 60_000,
      pollIntervalMs: 20,
      fallback: { outputDir: dir },
      signal: controller.signal,
    })
    while (!viewRequested) await new Promise(resolve => setTimeout(resolve, 10))
    controller.abort()
    const outcome = await running
    const elapsed = Date.now() - started
    assert.equal(outcome.pending, true)
    assert.equal(outcome.aborted, true)
    assert.ok(elapsed < 2_000, `挂起下载期间取消也应立即退出，实际 ${elapsed}ms`)
  } finally {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('run_batch：第 1 条等待期间被取消后不提交剩余项、保持活跃态并完成汇总', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runabort-batch-'))
  const file = path.join(dir, 'wf.json')
  fs.writeFileSync(file, JSON.stringify(WF))
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let submits = 0
  let completed = false
  const notices = []
  const deps = {
    client: {
      baseUrl: 'http://127.0.0.1:8188',
      async objectInfo() {
        const info = {}
        for (const node of Object.values(WF)) info[node.class_type] = { input: {}, output: [], output_node: false }
        return info
      },
      async queuePrompt() {
        submits += 1
        return { promptId: `batch-pid-${submits}`, warnings: [] }
      },
      async queue() { return { running: [], pending: [] } },
      async history() {
        if (!completed) return undefined
        return {
          status: { status_str: 'success', completed: true },
          outputs: { '7': { images: [{ filename: 'b.png', subfolder: '', type: 'output' }] } },
        }
      },
      async view() { return pngBytes },
    },
    workflowsDir: dir,
    outputDir: dir,
    timeoutMs: 30_000,
    pollIntervalMs: 20,
    notifyMode: () => 'done-only',
    overrides: new Map(),
    runs: new RunRegistry(dir),
    index: { add: () => {}, list: () => [], remove: () => {}, dropItems: () => {} },
    assertWritable: () => {},
  }

  const controller = new AbortController()
  const running = runBatchTool(deps).execute(
    {
      workflow: { path: file },
      runs: [{ vars: { seed: 1 } }, { vars: { seed: 2 } }, { vars: { seed: 3 } }],
      wait: 60_000,
    },
    { signal: controller.signal, deliverNotice: text => notices.push(text) },
  )
  await new Promise(resolve => setTimeout(resolve, 60))
  controller.abort()
  const result = await running

  assert.equal(submits, 1, '第 1 条取消后绝不能继续提交第 2/3 条')
  assert.equal(result.aborted, true)
  assert.equal(result.promptIds.length, 1)
  assert.notEqual(deps.runs.get('batch-pid-1')?.state, 'unknown', '转后台条目不能写成 unknown')
  assert.equal(notices.length, 0, '转后台瞬间绝不额外发 followup 唤醒对话')

  // 第 1 条随后完成：BatchCollector 应因 shrinkTotal(1) 立即投递汇总，而不是空等 60 分钟
  completed = true
  const deadline = Date.now() + 3_000
  while (Date.now() < deadline && deps.runs.get('batch-pid-1')?.state !== 'done') {
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  assert.equal(deps.runs.get('batch-pid-1')?.state, 'done')
  const summaryDeadline = Date.now() + 1_000
  while (Date.now() < summaryDeadline && !notices.some(text => /全部结束/.test(text))) {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.ok(notices.some(text => /本批 1 条全部结束/.test(text)), `缩减总数后应立即汇总，实际：${JSON.stringify(notices)}`)

  stopAllWatchers()
  fs.rmSync(dir, { recursive: true, force: true })
})

test('rerun：多张同步重跑中途被取消时停止后续提交并保留活跃态', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runabort-rerun-'))
  const wfFile = path.join(dir, 'wf.json')
  fs.writeFileSync(wfFile, JSON.stringify(WF))
  const imgFile = path.join(dir, 'source.png')
  fs.writeFileSync(imgFile, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  fs.writeFileSync(`${imgFile}.json`, JSON.stringify({ workflowId: 'wf', vars: { seed: 100 } }))

  let submits = 0
  const notices = []
  const deps = {
    client: {
      baseUrl: 'http://127.0.0.1:8188',
      async objectInfo() {
        const info = {}
        for (const node of Object.values(WF)) info[node.class_type] = { input: {}, output: [], output_node: false }
        return info
      },
      async queuePrompt() {
        submits += 1
        return { promptId: `rerun-pid-${submits}`, warnings: [] }
      },
      async queue() { return { running: [], pending: [] } },
      async history() { return undefined },
      async view() { return Buffer.alloc(0) },
    },
    workflowsDir: dir,
    outputDir: dir,
    timeoutMs: 30_000,
    pollIntervalMs: 20,
    overrides: new Map(),
    runs: new RunRegistry(dir),
    index: { add: () => {}, list: () => [], remove: () => {}, dropItems: () => {} },
    assertWritable: () => {},
  }

  const controller = new AbortController()
  const running = rerunTool(deps).execute(
    { from: imgFile, count: 3, wait: 60_000 },
    { signal: controller.signal, deliverNotice: text => notices.push(text) },
  )
  await new Promise(resolve => setTimeout(resolve, 60))
  controller.abort()
  const result = await running

  assert.equal(submits, 1, '第 1 条取消后绝不能继续提交后续变体')
  assert.equal(result.ok, true)
  assert.equal(result.promptIds.length, 1)
  assert.notEqual(deps.runs.get('rerun-pid-1')?.state, 'unknown', '转后台条目不能写成 unknown')
  assert.equal(notices.length, 0, '取消转后台时绝不立即发 followup 唤醒对话')

  stopAllWatchers()
  fs.rmSync(dir, { recursive: true, force: true })
})

test('history()/view() 不再每次请求前探活（skipEnsure）', async () => {
  let statsHits = 0
  let historyHits = 0
  let viewHits = 0

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/system_stats') {
      statsHits += 1
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ system: { os: 'win32', comfyui_version: 'test' }, devices: [] }))
      return
    }
    if (url.pathname.startsWith('/history/')) {
      historyHits += 1
      res.writeHead(404)
      res.end('{}')
      return
    }
    if (url.pathname === '/view') {
      viewHits += 1
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  let ensureCalls = 0

  const client = new ComfyClient({
    baseUrl: `http://127.0.0.1:${port}`,
    ensure: async () => { ensureCalls += 1; return true },
  })

  try {
    await client.history('p1')
    await client.view({ filename: 'a.png', subfolder: '', type: 'output' })
    assert.equal(historyHits, 1)
    assert.equal(viewHits, 1)
    assert.equal(ensureCalls, 0, 'history/view 不该触发 ensure（那是每 1 秒一次的轮询）')
    assert.equal(statsHits, 0, '更不该因此去探活 /system_stats')
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})
