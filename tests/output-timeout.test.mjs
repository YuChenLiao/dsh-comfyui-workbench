/**
 * P2：取产物超时的语义与预算约束。
 *
 * 原来 `view()` 的超时会被 `request()` 统一包成 `comfy_unreachable`，
 * 于是"下载慢"被说成"服务连不上"，排查方向从一开始就错；而且
 * `collectArtifacts` 不受 `wait` 的 deadline 约束，一次慢下载能把整个等待拖穿。
 *
 * 这组用例钉住三件事：
 *   1. 超时 → `output_timeout`，不是 `comfy_unreachable`；
 *   2. `collectArtifacts` 的预算耗尽 → `output_timeout`，且不浪费一整次下载；
 *   3. `output_timeout` 不可重试、终态是 `failed`；`waitForRun` 把它转成 pending。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { ComfyClient, RunRegistry, runTool } from '../lib/index.js'
import { collectArtifacts, finalStateOf, isRetryable, stopAllWatchers, waitForRun } from '../lib/run.js'

after(() => {
  stopAllWatchers()
})

const WF = {
  7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
}

const ENTRY = {
  status: { completed: true, status_str: 'success' },
  outputs: { '7': { images: [{ filename: 'big.png', subfolder: '', type: 'output' }] } },
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'outtimeout-'))
}

function contextOf(dir) {
  return {
    workflowId: 'wf',
    workflowHash: 'hash',
    outputDir: dir,
    effective: {},
    writeMetadata: false,
    submittedAt: Date.now(),
    workflow: WF,
  }
}

test('view() 超时抛 output_timeout，而不是 comfy_unreachable', async () => {
  const server = http.createServer((_req, res) => {
    // 故意拖过客户端 50ms 的上限
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(Buffer.from([1, 2, 3]))
    }, 400)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` })

  try {
    await assert.rejects(
      () => client.view({ filename: 'big.png', subfolder: '', type: 'output' }, { timeoutMs: 50 }),
      error => {
        assert.equal(error.code, 'output_timeout', `应归为 output_timeout，实际 ${error.code}`)
        assert.match(error.message, /big\.png/)
        assert.doesNotMatch(error.message, /连不上/)
        return true
      },
    )
  } finally {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
})

test('collectArtifacts：预算用完时直接判超时，不浪费一次下载', async () => {
  const dir = tmpDir()
  let viewCalls = 0
  const client = {
    baseUrl: 'http://127.0.0.1:8188',
    async view() {
      viewCalls += 1
      return Buffer.from([1])
    },
  }

  try {
    await assert.rejects(
      // 预算 0：剩余时间在开始前就已经用完
      () => collectArtifacts(client, 'p1', ENTRY, contextOf(dir), { budgetMs: 0 }),
      error => {
        assert.equal(error.code, 'output_timeout')
        return true
      },
    )
    assert.equal(viewCalls, 0, '预算用完就不该发起下载')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('output_timeout 不可重试，终态是 failed', () => {
  const error = { code: 'output_timeout', message: '取产物超时' }
  assert.equal(isRetryable(error), false, '超时重试只会把同样的等待翻倍')
  assert.equal(finalStateOf(error), 'failed', '图已生成但没取回是确定结论')
})

test('waitForRun：下载超时返回 pending，而不是把整次运行判失败', async () => {
  const dir = tmpDir()
  const client = {
    baseUrl: 'http://127.0.0.1:8188',
    async history() { return ENTRY },
    async view() {
      const error = new Error('取产物超时：big.png（等了 0 秒）')
      error.code = 'output_timeout'
      throw error
    },
  }

  try {
    const outcome = await waitForRun(client, 'p1', {
      timeoutMs: 5_000,
      pollIntervalMs: 20,
      fallback: { outputDir: dir },
    })
    assert.equal(outcome.pending, true, '应转成 pending，让调用方续查')
    assert.equal(outcome.reason, 'output_timeout')
    assert.match(outcome.hint, /续查|output 目录/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('view() 响应头 200 但 body 读取中途超时，同样归为 output_timeout', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/png' })
    res.write(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    // 故意不调用 res.end()，让 body 读取卡到 timeout
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` })

  try {
    await assert.rejects(
      () => client.view({ filename: 'half.png', subfolder: '', type: 'output' }, { timeoutMs: 60 }),
      error => {
        assert.equal(error.code, 'output_timeout', `body 超时也应归为 output_timeout，实际 ${error.code}`)
        assert.match(error.message, /half\.png/)
        return true
      },
    )
  } finally {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
})

test('view() 传入大于 viewTimeoutMs 的 timeoutMs 时，只收窄不放大', async () => {
  const server = http.createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(Buffer.from([1, 2, 3]))
    }, 300)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  // viewTimeoutMs 设成 60ms；就算外部传 1_000_000ms，也必须按 60ms 超时
  const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}`, viewTimeoutMs: 60 })

  try {
    const started = Date.now()
    await assert.rejects(
      () => client.view({ filename: 'clamped.png', subfolder: '', type: 'output' }, { timeoutMs: 1_000_000 }),
      error => {
        assert.equal(error.code, 'output_timeout')
        return true
      },
    )
    const elapsed = Date.now() - started
    assert.ok(elapsed < 250, `应按 viewTimeoutMs(60ms) 超时，而不是被放大，实际 ${elapsed}ms`)
  } finally {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
})

test('collectArtifacts 无 budgetMs 时保留真实 viewTimeoutMs 文案（不误报 0 秒）', async () => {
  const dir = tmpDir()
  const client = {
    baseUrl: 'http://127.0.0.1:8188',
    async view() {
      const error = new Error('取产物超时：big.png（等了 120 秒）')
      error.code = 'output_timeout'
      throw error
    },
  }

  try {
    await assert.rejects(
      () => collectArtifacts(client, 'p-nobudget', ENTRY, contextOf(dir)),
      error => {
        assert.equal(error.code, 'output_timeout')
        assert.match(error.message, /120 秒/, `应保留真实等待时长，实际：${error.message}`)
        assert.doesNotMatch(error.message, /等了 0 秒/)
        return true
      },
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('collectArtifacts 单飞隔离：短预算失败不污染并发的无界收集', async () => {
  const dir = tmpDir()
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const client = {
    baseUrl: 'http://127.0.0.1:8188',
    async view(_ref, opts = {}) {
      if (opts.timeoutMs !== undefined && opts.timeoutMs < 100) {
        await new Promise(resolve => setTimeout(resolve, 60))
        const error = new Error('取产物超时：big.png（等了 0 秒）')
        error.code = 'output_timeout'
        throw error
      }
      await new Promise(resolve => setTimeout(resolve, 80))
      return pngBytes
    },
  }

  try {
    const bounded = collectArtifacts(client, 'p-iso', ENTRY, contextOf(dir), { budgetMs: 30 })
    const unbounded = collectArtifacts(client, 'p-iso', ENTRY, contextOf(dir))
    await assert.rejects(() => bounded, error => error.code === 'output_timeout')
    const ok = await unbounded
    assert.equal(ok.artifacts.length, 1, '无界收集不应被并发的 30ms 短预算连坐判死')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('comfyui_run 因下载预算耗尽转 pending 时，保留活跃态并交后台继续取回', async () => {
  const dir = tmpDir()
  const wfFile = path.join(dir, 'wf.json')
  fs.writeFileSync(wfFile, JSON.stringify({
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'x.safetensors' } },
    2: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, model: ['1', 0], positive: ['3', 0], negative: ['4', 0], latent_image: ['5', 0] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: 'a', clip: ['1', 1] } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: 'b', clip: ['1', 1] } },
    5: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
    6: { class_type: 'VAEDecode', inputs: { samples: ['2', 0], vae: ['1', 2] } },
    7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
  }))
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let firstView = true
  const notices = []
  const deps = {
    client: {
      baseUrl: 'http://127.0.0.1:8188',
      async objectInfo() {
        return {
          CheckpointLoaderSimple: { input: {}, output: [], output_node: false },
          KSampler: { input: {}, output: [], output_node: false },
          CLIPTextEncode: { input: {}, output: [], output_node: false },
          EmptyLatentImage: { input: {}, output: [], output_node: false },
          VAEDecode: { input: {}, output: [], output_node: false },
          SaveImage: { input: {}, output: [], output_node: false },
        }
      },
      async queuePrompt() { return { promptId: 'pid-dl-bg', warnings: [] } },
      async queue() { return { running: [], pending: [] } },
      async history() { return ENTRY },
      async view() {
        if (firstView) {
          firstView = false
          const error = new Error('取产物超时：big.png（等了 1 秒）')
          error.code = 'output_timeout'
          throw error
        }
        return pngBytes
      },
    },
    workflowsDir: dir,
    outputDir: dir,
    timeoutMs: 30_000,
    pollIntervalMs: 20,
    notifyMode: () => 'all',
    overrides: new Map(),
    runs: new RunRegistry(dir),
    index: { add: () => {}, list: () => [], remove: () => {}, dropItems: () => {} },
    assertWritable: () => {},
  }

  try {
    const result = await runTool(deps).execute(
      { workflow: { path: wfFile }, vars: { seed: 1 }, wait: 1_000 },
      { deliverNotice: text => notices.push(text) },
    )
    assert.equal(result.ok, true)
    assert.equal(result.pending, true)
    assert.equal(result.detached, true)
    assert.match(result.message, /图已经生成.*继续取回/)
    assert.doesNotMatch(result.message, /仍未出图/)
    assert.notEqual(deps.runs.get('pid-dl-bg')?.state, 'unknown', '已转后台继续下载，不应写 unknown')

    const deadline = Date.now() + 3_000
    while (Date.now() < deadline && deps.runs.get('pid-dl-bg')?.state !== 'done') {
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    assert.equal(deps.runs.get('pid-dl-bg')?.state, 'done', '后台 watcher 应取回产物并收敛为 done')
    assert.ok(notices.length >= 1, '后台取回完成后应通知对话')
  } finally {
    stopAllWatchers()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
