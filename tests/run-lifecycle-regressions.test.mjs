import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

import { ComfyClient } from '@cwb/core/comfy'
import { createRunningHubTaskManager } from '@cwb/core/driver'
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
import { attachDriverBackground, rerunTool, runBatchTool, runTool } from '@cwb/core/tools'
import { attachPromptId, attachSubmitNotes, settleRunError } from '@cwb/core/run'
import { readEntry } from '@cwb/core/workflow'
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

  it('B: 单次运行输出多图（含不同子目录同名图）经主 sidecar 清单可追溯、二次收集零重复下载且第二张可直接重跑', async () => {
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

describe('二轮审查回归：多写入者不串台、收图惰性读 sidecar、rerun 精确定位、超时收口去重', () => {
  const dirs = []
  const servers = []

  after(async () => {
    for (const s of servers) await new Promise(r => s.close(r))
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true })
  })

  const mkTmp = prefix => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
    dirs.push(dir)
    return dir
  }

  it('A: /queue 在途时仅 markInterrupted（不手写 cancelled），watcher 也绝不写回 running', async () => {
    const tmp = mkTmp('cwb-r2-a-')
    const runs = new RunRegistry(tmp)
    let releaseQueue
    const queueGate = new Promise(resolve => { releaseQueue = resolve })
    let queueHit = false
    const server = http.createServer(async (req, res) => {
      if (req.url === '/queue') {
        queueHit = true
        await queueGate
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ queue_running: [[0, 'pid-r2-a']], queue_pending: [] }))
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

    const writes = []
    let interruptedAt = Infinity
    const spy = {
      submit: (...a) => runs.submit(...a),
      update: (id, patch) => {
        writes.push({ at: Date.now(), patch })
        runs.update(id, patch)
      },
      get: id => runs.get(id),
      list: f => runs.list(f),
      activeCount: () => runs.activeCount(),
      flush: () => runs.flush(),
    }
    const notices = []
    runs.submit('pid-r2-a', 'wf')
    watchRun({
      client: new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` }),
      deliverNotice: text => notices.push(text),
      promptId: 'pid-r2-a',
      outputDir: tmp,
      intervalMs: 20,
      notifyMode: 'all',
      registry: spy,
    })

    const t0 = Date.now()
    while (!queueHit && Date.now() - t0 < 2_000) await new Promise(r => setTimeout(r, 5))
    assert.equal(queueHit, true, '应已进入挂起的 /queue')
    interruptedAt = Date.now()
    markInterrupted('pid-r2-a')
    releaseQueue()
    await new Promise(r => setTimeout(r, 120))

    const lateRunning = writes.filter(w => w.at >= interruptedAt && (w.patch.state === 'running' || w.patch.state === 'queued'))
    assert.deepEqual(lateRunning, [], '中断后迟到的 /queue 不得再写 running / queued')
    assert.equal(runs.get('pid-r2-a')?.state, 'cancelled')
    assert.equal(notices.length, 0)
    assert.equal(hasWatcher('pid-r2-a'), false)
    clearInterrupted('pid-r2-a')
  })

  it('C: 外来活跃记录不回灌内存、不被当成本实例活跃任务；盘上 done 不被别的实例的 cancelled 覆盖', () => {
    const tmp = mkTmp('cwb-r2-c-')
    const A = new RunRegistry(tmp)
    const B = new RunRegistry(tmp)
    A.submit('a1', 'wf')
    A.update('a1', { state: 'running' })
    A.flush()
    B.submit('b1', 'wf')
    B.flush()
    assert.equal(B.get('a1'), undefined, 'B 不应把 A 的活跃记录读进内存')
    assert.equal(B.activeCount(), 1, 'B 只算自己的 b1')
    assert.deepEqual(B.list({ limit: 200 }).map(r => r.promptId), ['b1'])

    // 盘上两条都在
    const onDisk = new RunRegistry(tmp)
    assert.ok(onDisk.get('a1') && onDisk.get('b1'))

    // C 启动时读到 a1（stale unknown），A 随后完成 a1；C 对 a1 迟到写 cancelled 不能盖掉盘上 done
    const C = new RunRegistry(tmp)
    assert.equal(C.get('a1')?.state, 'unknown')
    assert.equal(C.activeCount(), 0)
    A.update('a1', { state: 'done', finishedAt: Date.now() })
    A.flush()
    C.update('a1', { state: 'cancelled', finishedAt: Date.now() })
    C.flush()
    assert.equal(new RunRegistry(tmp).get('a1')?.state, 'done', '产物已落盘的 done 是最强事实')
    assert.equal(new RunRegistry(tmp).get('b1') !== undefined, true)

    // 序号跟上盘上最大值：新提交不与别的实例撞号
    const seqs = JSON.parse(fs.readFileSync(path.join(tmp, 'runs.json'), 'utf8')).map(r => r.seq)
    B.submit('b2', 'wf')
    assert.ok(B.get('b2').seq > Math.max(...seqs), `b2.seq=${B.get('b2').seq} 应大于盘上最大 ${Math.max(...seqs)}`)
  })

  it('C: rename 失败时清掉临时文件并保留 dirty，下次 flush 仍能写成功', () => {
    const tmp = mkTmp('cwb-r2-tmp-')
    const target = path.join(tmp, 'runs.json')
    fs.mkdirSync(target) // runs.json 被占成目录：rename 必然失败
    const reg = new RunRegistry(tmp)
    reg.submit('x1', 'wf')
    reg.flush()
    assert.deepEqual(fs.readdirSync(tmp).filter(n => n.endsWith('.tmp')), [], '失败后不得残留 .tmp')
    fs.rmSync(target, { recursive: true, force: true })
    reg.flush()
    assert.ok(fs.existsSync(target), 'dirty 应保留，第二次 flush 成功落盘')
    assert.equal(new RunRegistry(tmp).get('x1')?.promptId, 'x1')
  })

  it('cancelled 不被迟到的 failed 覆盖，但允许 cancelled → done', () => {
    const runs = new RunRegistry()
    runs.submit('c1', 'wf')
    runs.update('c1', { state: 'cancelled' })
    runs.update('c1', { state: 'failed', error: { code: 'execution_failed', message: 'late' } })
    assert.equal(runs.get('c1')?.state, 'cancelled')
    runs.update('c1', { state: 'done' })
    assert.equal(runs.get('c1')?.state, 'done')
  })

  it('首次收图（目录里没有同名文件）不读任何既有 sidecar', async () => {
    const out = mkTmp('cwb-r2-lazy-')
    for (let i = 0; i < 30; i += 1) {
      fs.writeFileSync(path.join(out, `old_${i}.png`), TINY_PNG)
      fs.writeFileSync(path.join(out, `old_${i}.png.json`), JSON.stringify({ comfy: { promptId: `old-${i}` }, artifacts: [] }))
    }
    fs.writeFileSync(path.join(out, 'runs.json'), '[]')
    const server = http.createServer((req, res) => {
      if (req.url?.startsWith('/view')) {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(TINY_PNG)
        return
      }
      res.writeHead(404).end()
    })
    const port = await listenSafe(server)
    servers.push(server)

    const jsonReads = []
    const original = fs.readFileSync
    fs.readFileSync = function patched(file, ...rest) {
      if (typeof file === 'string' && file.toLowerCase().endsWith('.json') && path.dirname(file) === out) jsonReads.push(file)
      return original.call(this, file, ...rest)
    }
    try {
      const outcome = await collectArtifacts(new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` }), 'pid-lazy', {
        status: { status_str: 'success', completed: true },
        outputs: { '9': { images: [{ filename: 'fresh.png', subfolder: '', type: 'output' }, { filename: 'fresh2.png', subfolder: '', type: 'output' }] } },
      }, { workflowId: 'wf', workflowHash: 'h', outputDir: out, effective: {}, writeMetadata: true, submittedAt: Date.now() })
      assert.equal(outcome.artifacts.length, 2)
    } finally {
      fs.readFileSync = original
    }
    assert.deepEqual(jsonReads, [], `首次收图不应读既有 sidecar，实际读了 ${jsonReads.length} 个`)
  })

  it('rerun 副图定位：完整路径一致的清单优先于按文件名兜底', async () => {
    const tmp = mkTmp('cwb-r2-rerun-')
    const out = path.join(tmp, 'out')
    const wfDir = path.join(tmp, 'wf')
    fs.mkdirSync(out)
    fs.mkdirSync(wfDir)
    const target = path.join(out, 'b.png')
    fs.writeFileSync(target, TINY_PNG)
    // 字母序靠前的旧清单：只按文件名能对上（路径指向别处）
    fs.writeFileSync(path.join(out, 'a_old.png'), TINY_PNG)
    fs.writeFileSync(path.join(out, 'a_old.png.json'), JSON.stringify({
      workflowId: 'old_wf', vars: {}, artifacts: [{ path: path.join(tmp, 'elsewhere', 'b.png') }],
    }))
    // 字母序靠后的新清单：完整路径一致
    fs.writeFileSync(path.join(out, 'z_new.png'), TINY_PNG)
    fs.writeFileSync(path.join(out, 'z_new.png.json'), JSON.stringify({
      workflowId: 'new_wf', vars: {}, artifacts: [{ path: target }],
    }))
    const rerun = rerunTool({
      client: new ComfyClient({ baseUrl: 'http://127.0.0.1:9' }),
      workflowsDir: wfDir,
      outputDir: out,
      timeoutMs: 1_000,
      pollIntervalMs: 25,
      runWait: () => 'sync',
      workflowSkillGate: () => 'off',
      runs: new RunRegistry(),
      overrides: new Map(),
      assertWritable: () => {},
      getMaterialRegistry: () => createMaterialRegistry(),
    })
    const res = await rerun.execute({ from: target, count: 1, wait: true })
    const text = JSON.stringify(res)
    assert.equal(res.ok, false)
    assert.ok(text.includes('new_wf'), `应按完整路径命中 z_new 的清单：${text}`)
    assert.equal(text.includes('old_wf'), false, `不应命中按文件名兜底的旧清单：${text}`)
  })

  it('后台超时分支：记录已被别的路径收敛为 done 时不再收敛 unknown、不重复通知', async () => {
    const tmp = mkTmp('cwb-r2-bg-')
    const runs = new RunRegistry(tmp)
    runs.submit('bg-done-1', 'wf')
    const notices = []
    let releasePoll
    const pollGate = new Promise(r => { releasePoll = r })
    attachDriverBackground({
      driver: {
        mode: 'cloud',
        capabilities: { graphEdit: false, localService: false, wsPreview: false, workflowBundle: false, objectInfo: false },
        runs: {
          list: () => runs.list(),
          get: id => runs.get(id),
          activeCount: () => runs.activeCount(),
          preview: () => undefined,
          submit: async () => ({ ok: true, pending: true, promptId: 'bg-done-1', waitedMs: 0, hint: '' }),
          poll: async promptId => {
            await pollGate
            return { ok: true, pending: true, reason: 'timeout', promptId, waitedMs: 10, hint: 'timeout' }
          },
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
      promptId: 'bg-done-1',
      outputDir: tmp,
      workflowId: 'wf',
      workflowHash: 'h',
      notifyMode: 'all',
      deliverNotice: text => notices.push(text),
    })

    // 前台续查先把它收掉了
    runs.update('bg-done-1', { state: 'done', finishedAt: Date.now() })
    releasePoll()
    await new Promise(r => setTimeout(r, 60))
    assert.equal(runs.get('bg-done-1')?.state, 'done')
    assert.equal(runs.get('bg-done-1')?.error, undefined)
    assert.equal(notices.length, 0, '已收敛的任务不得再发「仍在跑」通知')
  })

  it('RunningHub 缓存：后台超时收敛为 unknown 且超过 TTL 未触碰的「名义活跃」条目会被释放', async () => {
    const tmp = mkTmp('cwb-r2-rh-')
    const runs = new RunRegistry(tmp)
    const manager = createRunningHubTaskManager({
      runs,
      defaultOutputDir: tmp,
      defaultTimeoutMs: 5_000,
      defaultPollMs: 25,
      viewTimeoutMs: 5_000,
      apiKey: 'k',
      maxEntries: 50,
      terminalTtlMs: 40,
      postJson: async () => ({ code: 0, data: 'RUNNING' }),
      downloadOutputs: async taskId => ({ ok: true, promptId: taskId, workflowId: 'wf', artifacts: [], durationMs: 0, effective: {}, notes: [] }),
    })
    const ctx = { outputDir: tmp, workflowId: 'wf', workflowHash: 'h', effective: {}, submittedAt: Date.now() }
    runs.submit('rh-stuck', 'wf')
    manager.register('rh-stuck', ctx)
    runs.submit('rh-live', 'wf')
    manager.register('rh-live', ctx)
    // rh-stuck 被后台 60 分钟超时收敛为 unknown；rh-live 仍在跑
    runs.update('rh-stuck', { state: 'unknown', error: { code: 'wait_timeout', message: 't' } })
    await new Promise(r => setTimeout(r, 60))
    runs.submit('rh-new', 'wf')
    manager.register('rh-new', ctx) // register 触发 prune
    assert.equal(manager.cacheSize(), 2, '只应剩 rh-live 与 rh-new，超时的 rh-stuck 应被释放')
  })

  it('attachDriverBackground 透传 progressStream 开关给 driver.runs.poll', async () => {
    const tmp = mkTmp('cwb-r2-bg-stream-')
    const runs = new RunRegistry(tmp)
    const seen = []
    for (const [id, enabled] of [['bg-ps-on', true], ['bg-ps-off', false]]) {
      runs.submit(id, 'wf')
      attachDriverBackground({
        driver: {
          mode: 'cloud',
          capabilities: { graphEdit: true, localService: false, wsPreview: true, workflowBundle: true, objectInfo: true },
          runs: {
            list: () => runs.list(),
            get: pid => runs.get(pid),
            activeCount: () => runs.activeCount(),
            preview: () => undefined,
            submit: async () => ({ ok: true, pending: true, promptId: id, waitedMs: 0, hint: '' }),
            poll: async (pid, opts) => {
              seen.push({ pid, progressStream: opts?.progressStream })
              return { ok: true, promptId: pid, workflowId: 'wf', artifacts: [], durationMs: 5, effective: {}, notes: [] }
            },
            recordSubmit: (pid, wf) => runs.submit(pid, wf),
            recordUpdate: (pid, p) => runs.update(pid, p),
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
        progressStream: () => enabled,
        runs: {
          submit: (pid, wf, b, c) => runs.submit(pid, wf, b, c),
          update: (pid, p) => runs.update(pid, p),
          get: pid => runs.get(pid),
          list: f => runs.list(f),
          activeCount: () => runs.activeCount(),
          flush: () => runs.flush(),
        },
        overrides: new Map(),
        assertWritable: () => {},
        getSettings: () => resolveSettings({}, {}),
      }, {
        promptId: id,
        outputDir: tmp,
        workflowId: 'wf',
        workflowHash: 'h',
        notifyMode: 'off',
      })
    }
    await new Promise(r => setTimeout(r, 60))
    assert.deepEqual(seen, [
      { pid: 'bg-ps-on', progressStream: true },
      { pid: 'bg-ps-off', progressStream: false },
    ])
  })

  it('comfyui_run_batch 走 driver 分支：提交后等待抛错必须清理一次性 override，且默认异步返回保留 effectiveVars / notes / 默认提示词警告', async () => {
    const tmp = mkTmp('cwb-r2-batch-driver-')
    const wfPath = path.join(tmp, 'demo.json')
    fs.writeFileSync(wfPath, JSON.stringify({
      1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'demo.safetensors' } },
      2: { class_type: 'CLIPTextEncode', inputs: { text: 'default template prompt', clip: ['1', 1] } },
      3: { class_type: 'CLIPTextEncode', inputs: { text: 'bad', clip: ['1', 1] } },
      4: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
      5: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0] } },
      6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
      7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
    }))
    const runs = new RunRegistry(tmp)
    const seenPatches = []
    let failFirst = true
    const overrides = new Map([['demo', [{ nodeId: '5', field: 'cfg', value: 9.5 }]]])
    const deps = {
      driver: {
        mode: 'local',
        capabilities: { graphEdit: true, localService: true, wsPreview: true, workflowBundle: true, objectInfo: true },
        workflows: { get: id => readEntry(tmp, id) },
        runs: {
          list: () => runs.list(),
          get: pid => runs.get(pid),
          activeCount: () => runs.activeCount(),
          preview: () => undefined,
          submit: async input => {
            seenPatches.push(input.patches?.length ?? 0)
            if (failFirst) {
              failFirst = false
              runs.submit('batch-fail-1', input.workflowId, input.batchId)
              const err = Object.assign(new Error('OOM during execution'), { code: 'execution_failed' })
              attachPromptId(err, 'batch-fail-1')
              throw err
            }
            const pid = `batch-ok-${seenPatches.length}`
            runs.submit(pid, input.workflowId, input.batchId)
            input.onSubmitted?.(pid)
            return {
              ok: true,
              pending: true,
              promptId: pid,
              waitedMs: 0,
              hint: '',
              effective: { ...input.vars, prompt: 'default template prompt', width: 512, height: 512 },
              notes: ['node_errors: mock warning'],
            }
          },
          poll: async pid => ({ ok: true, promptId: pid, workflowId: 'demo', artifacts: [], durationMs: 5, effective: {}, notes: [] }),
          recordSubmit: (pid, wf, b, c) => runs.submit(pid, wf, b, c),
          recordUpdate: (pid, p) => runs.update(pid, p),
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
        submit: (pid, wf, b, c) => runs.submit(pid, wf, b, c),
        update: (pid, p) => runs.update(pid, p),
        get: pid => runs.get(pid),
        list: f => runs.list(f),
        activeCount: () => runs.activeCount(),
        flush: () => runs.flush(),
      },
      index: { add: () => {}, list: () => [], remove: () => {}, dropItems: () => {} },
      overrides,
      assertWritable: () => {},
      getSettings: () => resolveSettings({}, {}),
    }

    // 1. wait: true 第 1 条提交后执行失败，一次性 override 必须被清掉，第 2 条不得再带旧 patch
    const batchTool = runBatchTool(deps)
    const waitRes = await batchTool.execute({
      workflow: { id: 'demo' },
      runs: [{ vars: { steps: 10 } }, { vars: { steps: 12 } }],
      wait: true,
    })
    assert.equal(overrides.size, 0, '提交后等待阶段抛错也必须清除一次性 override')
    assert.deepEqual(seenPatches, [1, 0], '第 2 条不应再继承第 1 条已消耗的一次性 override')
    assert.equal(waitRes.results[0].ok, false)
    assert.equal(waitRes.results[1].ok, true)

    // 2. 默认异步：保留 effectiveVars（含槽位默认值）、outcome.notes 与默认 prompt 警告
    const asyncRes = await batchTool.execute({
      workflow: { id: 'demo' },
      runs: [{ vars: { steps: 8 } }],
    })
    assert.equal(asyncRes.ok, true)
    assert.equal(asyncRes.results[0].effectiveVars.width, 512)
    assert.equal(asyncRes.results[0].effectiveVars.prompt, 'default template prompt')
    assert.ok(asyncRes.results[0].notes.includes('node_errors: mock warning'), '应保留提交阶段 notes')
    assert.ok(
      asyncRes.results[0].notes.some(n => n.includes('未显式传入 prompt')),
      `未传 prompt 时应输出默认提示词警告，实际：${JSON.stringify(asyncRes.results[0].notes)}`,
    )
    stopWatcher('batch-ok-2')
    stopWatcher('batch-ok-3')
  })

  it('driver 瞬时等待错误降级 pending 时保留提交阶段 notes，且 unknown 终态写 finishedAt 冻结耗时', async () => {
    const tmp = mkTmp('cwb-r2-transient-notes-')
    const wfPath = path.join(tmp, 'demo.json')
    fs.writeFileSync(wfPath, JSON.stringify({
      1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'demo.safetensors' } },
      2: { class_type: 'CLIPTextEncode', inputs: { text: 'cat', clip: ['1', 1] } },
      3: { class_type: 'SaveImage', inputs: { images: ['2', 0], filename_prefix: 'x' } },
    }))
    const runs = new RunRegistry(tmp)
    const tool = runTool({
      driver: {
        mode: 'local',
        capabilities: { graphEdit: true, localService: true, wsPreview: true, workflowBundle: true, objectInfo: true },
        workflows: { get: id => readEntry(tmp, id) },
        runs: {
          list: () => runs.list(),
          get: pid => runs.get(pid),
          activeCount: () => runs.activeCount(),
          preview: () => undefined,
          submit: async input => {
            runs.submit('tr-1', input.workflowId)
            const err = Object.assign(new Error('502 Bad Gateway'), { code: 'comfy_unreachable' })
            attachPromptId(err, 'tr-1')
            attachSubmitNotes(err, ['node_errors: soft warn'])
            settleRunError(runs, 'tr-1', err)
            throw err
          },
          poll: async pid => ({ ok: true, promptId: pid, workflowId: 'demo', artifacts: [], durationMs: 5, effective: {}, notes: [] }),
          recordSubmit: (pid, wf, b, c) => runs.submit(pid, wf, b, c),
          recordUpdate: (pid, p) => runs.update(pid, p),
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
        submit: (pid, wf, b, c) => runs.submit(pid, wf, b, c),
        update: (pid, p) => runs.update(pid, p),
        get: pid => runs.get(pid),
        list: f => runs.list(f),
        activeCount: () => runs.activeCount(),
        flush: () => runs.flush(),
      },
      index: { add: () => {}, list: () => [], remove: () => {}, dropItems: () => {} },
      overrides: new Map(),
      assertWritable: () => {},
      getSettings: () => resolveSettings({}, {}),
    })
    const res = await tool.execute({ workflow: { id: 'demo' }, wait: true })
    assert.equal(res.ok, true)
    assert.equal(res.pending, true)
    assert.equal(res.promptId, 'tr-1')
    assert.ok(res.notes.includes('node_errors: soft warn'), '瞬时降级 pending 必须保留提交阶段 notes')
    const rec = runs.get('tr-1')
    assert.equal(rec?.state, 'unknown')
    assert.equal(typeof rec?.finishedAt, 'number', 'unknown 终态应写 finishedAt 冻结耗时')
  })
})
