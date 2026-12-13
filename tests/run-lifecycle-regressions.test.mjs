import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

import { ComfyClient } from '@cwb/core/comfy'
import { createMaterialRegistry } from '@cwb/core/materials'
import {
  clearInterrupted,
  collectArtifacts,
  hasWatcher,
  markInterrupted,
  RunRegistry,
  stopWatcher,
  watchRun,
} from '@cwb/core/run'
import { attachDriverBackground, rerunTool } from '@cwb/core/tools'
import { resolveSettings } from '@cwb/core/foundation'

import { listenSafe } from './helpers.mjs'

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de'
  + '0000000c49444154789c63f8cf00000003010100641a82a40000000049454e44ae426082',
  'hex',
)

describe('基线审查 A/B/C 与后台超时收口回归验证', () => {
  const dirs = []
  const servers = []

  after(async () => {
    for (const s of servers) await new Promise(r => s.close(r))
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true })
  })

  it('A: 取消后迟到的 /queue 响应绝不可把 cancelled/done/failed 回退成 running', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-reg-a-'))
    dirs.push(tmp)
    const runs = new RunRegistry(tmp)

    // 1. RunRegistry.update 直接拒绝终态回退
    for (const terminal of ['cancelled', 'done', 'failed']) {
      const id = `term-${terminal}`
      runs.submit(id, 'wf')
      runs.update(id, { state: terminal, finishedAt: Date.now() })
      runs.update(id, { state: 'running', queuePosition: 0 })
      runs.update(id, { state: 'queued', queuePosition: 1 })
      runs.update(id, { progress: { value: 5, max: 10 } })
      assert.equal(runs.get(id)?.state, terminal, `${terminal} 绝不允许被覆盖回退`)
      assert.equal(runs.get(id)?.progress, undefined)
    }

    // 2. watchRun 在途 /queue 挂起期间被取消，迟到响应返回后状态保持 cancelled 且不发通知
    let releaseQueue
    const queueGate = new Promise(resolve => { releaseQueue = resolve })
    const server = http.createServer(async (req, res) => {
      if (req.url === '/queue') {
        await queueGate
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ queue_running: [[0, 'pid-late-q']], queue_pending: [] }))
        return
      }
      if (req.url?.startsWith('/history/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('{}')
        return
      }
      res.writeHead(404).end()
    })
    const port = await listenSafe(server)
    servers.push(server)

    const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` })
    const notices = []
    runs.submit('pid-late-q', 'wf')
    watchRun({
      client,
      deliverNotice: text => notices.push(text),
      promptId: 'pid-late-q',
      outputDir: tmp,
      intervalMs: 25,
      notifyMode: 'all',
      registry: runs,
    })

    // 等一次 tick 进入挂起的 /queue，然后模拟面板中断
    await new Promise(r => setTimeout(r, 40))
    markInterrupted('pid-late-q')
    runs.update('pid-late-q', {
      state: 'cancelled',
      finishedAt: Date.now(),
      error: { code: 'execution_interrupted', message: '用户中断' },
    })
    stopWatcher('pid-late-q', { cancelled: true })
    assert.equal(hasWatcher('pid-late-q'), false)

    // 放行迟到的 /queue 响应
    releaseQueue()
    await new Promise(r => setTimeout(r, 80))

    assert.equal(runs.get('pid-late-q')?.state, 'cancelled', '迟到 /queue 响应绝不可把 cancelled 改回 running')
    assert.equal(runs.activeCount(), 0)
    assert.equal(notices.length, 0)
    clearInterrupted('pid-late-q')
  })

  it('B: 单次运行输出多图（含不同子目录同名图）均获独立 sidecar、二次收集零重复下载且第二张可直接重跑', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-reg-b-'))
    dirs.push(tmp)
    const wfDir = path.join(tmp, 'workflows')
    const outDir = path.join(tmp, 'outputs')
    fs.mkdirSync(wfDir, { recursive: true })
    fs.mkdirSync(outDir, { recursive: true })

    const wf = {
      '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'demo.safetensors' } },
      '2': { class_type: 'CLIPTextEncode', inputs: { text: '1girl', clip: ['1', 1] } },
      '3': {
        class_type: 'KSampler',
        inputs: { seed: 42, steps: 20, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['2', 0] },
      },
      '5': { class_type: 'SaveImage', inputs: { images: ['3', 0], filename_prefix: 'multi' } },
    }
    fs.writeFileSync(path.join(wfDir, 'multi_wf.json'), JSON.stringify(wf))

    let viewCalls = 0
    let promptCalls = 0
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/view') {
        viewCalls += 1
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(TINY_PNG)
        return
      }
      if (url.pathname === '/object_info') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({}))
        return
      }
      if (req.method === 'POST' && url.pathname === '/prompt') {
        promptCalls += 1
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ prompt_id: `rerun-p-${promptCalls}`, node_errors: {} }))
        return
      }
      if (url.pathname.startsWith('/history/')) {
        const pid = decodeURIComponent(url.pathname.slice('/history/'.length))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          [pid]: {
            status: { status_str: 'success', completed: true },
            outputs: { '5': { images: [{ filename: 'rerun_out.png', subfolder: '', type: 'output' }] } },
          },
        }))
        return
      }
      if (url.pathname === '/queue') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ queue_running: [], queue_pending: [] }))
        return
      }
      res.writeHead(404).end()
    })
    const port = await listenSafe(server)
    servers.push(server)

    const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` })
    const entry = {
      status: { status_str: 'success', completed: true },
      outputs: {
        '5': {
          images: [
            { filename: 'a.png', subfolder: '', type: 'output' },
            { filename: 'b.png', subfolder: '', type: 'output' },
          ],
        },
        '6': {
          images: [
            { filename: 'same.png', subfolder: 'sub_a', type: 'output' },
            { filename: 'same.png', subfolder: 'sub_b', type: 'output' },
          ],
        },
      },
    }
    const ctx = {
      workflowId: 'multi_wf',
      workflowHash: 'hash-multi',
      outputDir: outDir,
      effective: { prompt: '1girl', seed: 42 },
      writeMetadata: true,
      submittedAt: Date.now(),
    }

    const first = await collectArtifacts(client, 'pid-multi-1', entry, ctx)
    assert.equal(first.artifacts.length, 4)
    assert.equal(viewCalls, 4)
    for (const art of first.artifacts) {
      assert.ok(fs.existsSync(art.path), `产物应存在: ${art.path}`)
    }
    assert.ok(fs.existsSync(`${first.artifacts[0].path}.json`), '主产物应写 sidecar')

    // 第二次顺序收集同一 promptId：必须全部命中盘上 sidecar，0 次 /view 请求、0 份副本文件
    const second = await collectArtifacts(client, 'pid-multi-1', entry, ctx)
    assert.equal(second.artifacts.length, 4)
    assert.equal(viewCalls, 4, '第二次收集同一 promptId 不得再次下载任何文件')
    const pngCount = fs.readdirSync(outDir).filter(f => f.endsWith('.png')).length
    assert.equal(pngCount, 4, '磁盘产物文件总数必须保持 4 份')

    // 直接拿第 2 张图 b.png 调用 comfyui_rerun 必须成功读取参数并提交重跑
    const secondImg = first.artifacts[1].path
    assert.equal(path.basename(secondImg), 'b.png')
    const rerun = rerunTool({
      client,
      workflowsDir: wfDir,
      outputDir: outDir,
      timeoutMs: 5_000,
      pollIntervalMs: 25,
      runWait: () => 'sync',
      workflowSkillGate: () => 'off',
      runs: new RunRegistry(outDir),
      overrides: new Map(),
      assertWritable: () => {},
      getMaterialRegistry: () => createMaterialRegistry(),
    })
    const rerunRes = await rerun.execute({ from: secondImg, count: 1, wait: true })
    assert.equal(rerunRes.ok, true, `第二张图应可直接重跑，实际：${JSON.stringify(rerunRes)}`)
  })

  it('C: 同目录多个 RunRegistry 依次 flush 不互相抹除历史且保留终态', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-reg-c-'))
    dirs.push(tmp)

    const regA = new RunRegistry(tmp)
    const regB = new RunRegistry(tmp)

    regA.submit('run-A', 'wf-a')
    regA.update('run-A', { state: 'done', finishedAt: Date.now() })
    regA.flush()

    regB.submit('run-B', 'wf-b')
    regB.flush()

    const regC = new RunRegistry(tmp)
    const recA = regC.get('run-A')
    const recB = regC.get('run-B')
    assert.ok(recA !== undefined, 'regB.flush() 不应抹掉 regA 提交的 run-A')
    assert.equal(recA.state, 'done', 'run-A 终态应完整保留')
    assert.ok(recB !== undefined, 'run-B 应完整保留')
    assert.equal(recB.state, 'unknown', '重开注册表后原未完成任务应按既有语义标为 unknown/stale')

    // 即使 regB 先打开时曾读到旧的 queued 状态，regB 后续 flush 新任务也不能把盘上已 done 的 run-A 覆盖回退
    const regD = new RunRegistry(tmp)
    regC.submit('run-C', 'wf-c')
    regC.flush()
    regD.submit('run-D', 'wf-d')
    regD.flush()

    const regFinal = new RunRegistry(tmp)
    assert.equal(regFinal.get('run-A')?.state, 'done')
    assert.ok(regFinal.get('run-C'))
    assert.ok(regFinal.get('run-D'))
  })

  it('后台驱动轮询返回 pending（预算耗尽）时收敛为 unknown + wait_timeout，不永久滞留 queued', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-reg-bgto-'))
    dirs.push(tmp)
    const runs = new RunRegistry(tmp)
    runs.submit('bg-timeout-1', 'wf-bg')

    const notices = []
    attachDriverBackground({
      driver: {
        mode: 'cloud',
        capabilities: { graphEdit: false, localService: false, wsPreview: false, workflowBundle: false, objectInfo: false },
        runs: {
          list: () => runs.list(),
          get: id => runs.get(id),
          activeCount: () => runs.activeCount(),
          preview: () => undefined,
          submit: async () => ({ ok: true, pending: true, promptId: 'bg-timeout-1', waitedMs: 0, hint: '' }),
          poll: async promptId => ({ ok: true, pending: true, reason: 'timeout', promptId, waitedMs: 10, hint: 'timeout' }),
          recordSubmit: (id, wf) => runs.submit(id, wf),
          recordUpdate: (id, p) => runs.update(id, p),
          interrupt: async () => false,
          free: async () => {},
          assertWritable: () => {},
          resolveOutputDir: () => tmp,
        },
      },
      workflowsDir: tmp,
      outputDir: tmp,
      timeoutMs: 5_000,
      pollIntervalMs: 25,
      runs: {
        submit: (id, wf, b, c) => runs.submit(id, wf, b, c),
        update: (id, p) => runs.update(id, p),
        get: id => runs.get(id),
        list: f => runs.list(f),
        activeCount: () => runs.activeCount(),
        flush: () => runs.flush(),
      },
      overrides: new Map(),
      assertWritable: () => {},
      getSettings: () => resolveSettings({}, {}),
    }, {
      promptId: 'bg-timeout-1',
      outputDir: tmp,
      workflowId: 'wf-bg',
      workflowHash: 'h',
      notifyMode: 'all',
      deliverNotice: text => notices.push(text),
    })

    await new Promise(r => setTimeout(r, 80))
    const rec = runs.get('bg-timeout-1')
    assert.equal(rec?.state, 'unknown')
    assert.equal(rec?.error?.code, 'wait_timeout')
    assert.equal(runs.activeCount(), 0)
    assert.equal(notices.length, 1)
  })
})
