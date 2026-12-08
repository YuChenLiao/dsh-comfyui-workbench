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

import { ComfyClient, RunRegistry, runTool, waitForRun } from '../lib/index.js'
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

test('comfyui_run：取消后转后台 watcher、保留活跃状态、并发出通知', async () => {
  const { deps, file, dir } = makeDeps()
  const controller = new AbortController()
  const notices = []
  const exec = {
    signal: controller.signal,
    deliverNotice: text => notices.push(text),
  }

  const pending = runTool(deps).execute(
    { workflow: { path: file }, vars: { seed: 1 }, wait: 60_000 },
    exec,
  )
  await new Promise(resolve => setTimeout(resolve, 80))
  controller.abort()
  const result = await pending

  assert.equal(result.ok, true)
  assert.equal(result.pending, true)
  assert.equal(result.detached, true, '取消后必须标记为已转后台')

  const record = deps.runs.get('pid-abort')
  assert.ok(record !== undefined, '运行记录必须存在')
  assert.notEqual(record.state, 'unknown', '转后台后不能写成终态 unknown，否则卡片停表')
  assert.equal(record.state, 'queued', '应保留活跃状态，等 watcher 收敛')

  assert.ok(notices.length >= 1, '取消后要发一条"已转后台"的通知')
  assert.match(notices[0], /取消/)
  assert.match(notices[0], /后台/)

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
