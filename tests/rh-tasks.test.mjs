import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

import { AssetIndex } from '@cwb/core/assets'
import { createRunningHubTaskManager, createWorkbenchDriver } from '@cwb/core/driver'
import { resolveSettings } from '@cwb/core/foundation'
import { createMaterialRegistry } from '@cwb/core/materials'
import { RunRegistry, stopWatcher } from '@cwb/core/run'
import { createCoreTools } from '@cwb/core/tools'

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de'
  + '0000000c49444154789c63f8cf00000003010100641a82a40000000049454e44ae426082',
  'hex',
)

function startServer(handler) {
  return new Promise(resolve => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, url: `http://127.0.0.1:${addr.port}` })
    })
  })
}

const SAMPLE_WF = {
  '2': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}' } },
  '5': { class_type: 'SaveImage', inputs: { images: ['2', 0] } },
}

async function setupDriverAndTools(rhUrl, extra = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-rh-tasks-'))
  const workflowsDir = path.join(tmp, 'workflows')
  const outputDir = path.join(tmp, 'outputs')
  const uploadsDir = path.join(tmp, 'uploads')
  fs.mkdirSync(workflowsDir, { recursive: true })
  fs.mkdirSync(outputDir, { recursive: true })
  fs.mkdirSync(uploadsDir, { recursive: true })

  const settings = resolveSettings({
    mode: 'cloud',
    roots: [outputDir],
    outputDir,
    workflowsDir,
    uploadsDir,
    runWait: extra.runWait ?? 'sync',
    cloud: {
      provider: 'runninghub',
      endpoint: rhUrl,
      apiKey: 'rh-test-key',
      runninghub: {
        defaultAppId: extra.defaultAppId ?? 'default-app-id',
        pollIntervalMs: 500,
      },
    },
  }, {})

  const runs = new RunRegistry(outputDir)
  const index = new AssetIndex(path.join(tmp, 'assets.jsonl'))
  const driver = createWorkbenchDriver({
    settings,
    runs,
    workflowsDir,
    outputDir,
    uploadsDir,
    materialRegistry: createMaterialRegistry(),
    assertWritable: dir => {
      if (!path.resolve(dir).startsWith(path.resolve(outputDir))) throw new Error(`forbidden: ${dir}`)
    },
  })

  const tools = createCoreTools(driver, {
    workflowsDir,
    outputDir,
    pollIntervalMs: 25,
    runWait: () => extra.runWait ?? 'sync',
    runWaitMaxMs: 30_000,
    notifyMode: () => extra.notifyMode ?? 'done-only',
    workflowSkillGate: () => 'off',
    index,
    runs: {
      submit: (id, wfId, batchId, callId) => driver.runs.recordSubmit(id, wfId, batchId, callId),
      update: (id, patch) => driver.runs.recordUpdate(id, patch),
      get: id => driver.runs.get(id),
      list: filter => driver.runs.list(filter),
      activeCount: () => driver.runs.activeCount(),
      flush: () => {},
    },
  })

  const byName = Object.fromEntries(tools.map(t => [t.name, t]))
  return { tmp, workflowsDir, outputDir, runs, index, driver, byName }
}

async function importRhWorkflow(driver, name, cloudMeta) {
  const imp = await driver.workflows.importValue(SAMPLE_WF, { name, fetchObjectInfo: false })
  driver.workflows.updateMeta(imp.workflowId, { cloud: { provider: 'runninghub', ...cloudMeta } })
  const entry = driver.workflows.get(imp.workflowId)
  driver.workflows.updateSchema(imp.workflowId, {
    vars: [{ name: 'prompt', bind: '2.inputs.text', type: 'string', required: true }],
  }, entry.surface.workflowHash)
  return { workflowId: imp.workflowId, workflowHash: entry.surface.workflowHash }
}

describe('RunningHub 任务生命周期：映射优先级、去重、终态收敛、取消语义与 TTL 淘汰', () => {
  const servers = []
  const dirs = []

  after(async () => {
    await Promise.all(servers.map(s => new Promise(res => s.close(res))))
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  })

  it('模板映射三级优先级：template.webappId > template.workflowId > profile.defaultAppId', async () => {
    const submissions = []
    let seq = 0
    const rh = await startServer(async (req, res) => {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      if (req.url === '/task/openapi/ai-app/run' || req.url === '/task/openapi/create') {
        seq += 1
        submissions.push({ path: req.url, body })
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: { taskId: `map-${seq}` } }))
        return
      }
      if (req.url === '/task/openapi/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: 'QUEUED' }))
        return
      }
      res.writeHead(404).end()
    })
    servers.push(rh.server)

    const env = await setupDriverAndTools(rh.url, { defaultAppId: 'fallback-app', runWait: 'async' })
    dirs.push(env.tmp)

    const wfOnly = await importRhWorkflow(env.driver, 'wf_only', { workflowId: 'explicit-wf' })
    const both = await importRhWorkflow(env.driver, 'both_ids', { webappId: 'tpl-app', workflowId: 'explicit-wf' })
    const emptyIds = await importRhWorkflow(env.driver, 'fallback_only', {})

    await env.byName.comfyui_run.execute({ workflow: { id: wfOnly.workflowId }, vars: { prompt: 'a' }, wait: false })
    await env.byName.comfyui_run.execute({ workflow: { id: both.workflowId }, vars: { prompt: 'b' }, wait: false })
    await env.byName.comfyui_run.execute({ workflow: { id: emptyIds.workflowId }, vars: { prompt: 'c' }, wait: false })

    for (const s of ['map-1', 'map-2', 'map-3']) stopWatcher(s)

    assert.equal(submissions.length, 3)
    assert.equal(submissions[0].path, '/task/openapi/create')
    assert.equal(submissions[0].body.workflowId, 'explicit-wf')
    assert.equal(submissions[0].body.webappId, undefined)

    assert.equal(submissions[1].path, '/task/openapi/ai-app/run')
    assert.equal(submissions[1].body.webappId, 'tpl-app')
    assert.equal(submissions[1].body.workflowId, undefined)

    assert.equal(submissions[2].path, '/task/openapi/ai-app/run')
    assert.equal(submissions[2].body.webappId, 'fallback-app')
  })

  it('异步提交 + 后台盯守 + 并发续查 + 完成后续查：零重复下载/索引，保留 workflowHash 与单次通知', async () => {
    let outputsCalls = 0
    let ready = false
    const cdn = await startServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(TINY_PNG)
    })
    servers.push(cdn.server)

    const rh = await startServer(async (req, res) => {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      if (req.url === '/task/openapi/ai-app/run') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: { taskId: 'rh-dedup-1' } }))
        return
      }
      if (req.url === '/task/openapi/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: ready ? 'SUCCESS' : 'RUNNING' }))
        return
      }
      if (req.url === '/task/openapi/outputs') {
        outputsCalls += 1
        await new Promise(r => setTimeout(r, 40))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          code: 0,
          data: [{ fileUrl: `${cdn.url}/out/${body.taskId}.png`, fileType: 'png' }],
        }))
        return
      }
      res.writeHead(404).end()
    })
    servers.push(rh.server)

    const env = await setupDriverAndTools(rh.url, { runWait: 'async', notifyMode: 'done-only' })
    dirs.push(env.tmp)
    const wf = await importRhWorkflow(env.driver, 'dedup_wf', { webappId: 'app-dedup' })
    const notices = []

    const subRes = await env.byName.comfyui_run.execute(
      { workflow: { id: wf.workflowId }, vars: { prompt: 'sakura' }, wait: false },
      { deliverNotice: text => notices.push(text) },
    )
    assert.equal(subRes.ok, true)
    assert.equal(subRes.pending, true)
    assert.equal(subRes.promptId, 'rh-dedup-1')

    ready = true
    const [r1, r2] = await Promise.all([
      env.byName.comfyui_run.execute({ promptId: 'rh-dedup-1', wait: true }),
      env.byName.comfyui_run.execute({ promptId: 'rh-dedup-1', wait: true }),
    ])
    assert.equal(r1.ok, true)
    assert.equal(r2.ok, true)

    await new Promise(r => setTimeout(r, 120))
    const r3 = await env.byName.comfyui_run.execute({ promptId: 'rh-dedup-1', wait: false })
    assert.equal(r3.ok, true)
    assert.equal(r3.pending, undefined)

    assert.equal(outputsCalls, 1, '并发续查 + 后台 + 完成后续查只能请求 1 次 /outputs')
    const pngs = fs.readdirSync(env.outputDir).filter(f => f.endsWith('.png'))
    assert.equal(pngs.length, 1, '磁盘只允许生成 1 份产物文件')
    const indexLines = fs.readFileSync(path.join(env.tmp, 'assets.jsonl'), 'utf8').trim().split('\n').filter(Boolean)
    assert.equal(indexLines.length, 1, 'AssetIndex JSONL 只允许登记 1 条记录')
    const sidecar = JSON.parse(fs.readFileSync(path.join(env.outputDir, `${pngs[0]}.json`), 'utf8'))
    assert.equal(sidecar.workflowHash, wf.workflowHash, '续查绝不可覆盖提交时的 workflowHash')
    assert.equal(sidecar.vars.prompt, 'sakura', 'sidecar 必须保留原 effective vars')
    assert.ok(notices.length <= 1, `后台完成通知最多发送 1 次，实际 ${notices.length}`)
  })

  it('no_output / status error / 下载 500 均立即收敛为 failed（activeCount=0）', async () => {
    let mode = 'no_output'
    let seq = 0
    const cdn = await startServer((_req, res) => {
      res.writeHead(500).end('cdn error')
    })
    servers.push(cdn.server)

    const rh = await startServer(async (req, res) => {
      const chunks = []
      for await (const c of req) chunks.push(c)
      if (req.url === '/task/openapi/ai-app/run') {
        seq += 1
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: { taskId: `fail-${seq}` } }))
        return
      }
      if (req.url === '/task/openapi/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        if (mode === 'status_err') {
          res.end(JSON.stringify({ code: 500, msg: 'bad status' }))
        } else {
          res.end(JSON.stringify({ code: 0, data: 'SUCCESS' }))
        }
        return
      }
      if (req.url === '/task/openapi/outputs') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        if (mode === 'no_output') {
          res.end(JSON.stringify({ code: 0, data: [] }))
        } else {
          res.end(JSON.stringify({ code: 0, data: [{ fileUrl: `${cdn.url}/x.png`, fileType: 'png' }] }))
        }
        return
      }
      res.writeHead(404).end()
    })
    servers.push(rh.server)

    const env = await setupDriverAndTools(rh.url, { runWait: 'sync' })
    dirs.push(env.tmp)
    const wf = await importRhWorkflow(env.driver, 'fail_wf', { webappId: 'app-fail' })

    // 1. no_output：单次 + 批量两条
    mode = 'no_output'
    const singleFail = await env.byName.comfyui_run.execute({ workflow: { id: wf.workflowId }, vars: { prompt: 'x' }, wait: true })
    assert.equal(singleFail.ok, false)
    assert.equal(singleFail.code, 'no_output')
    assert.equal(env.runs.activeCount(), 0)
    assert.equal(env.runs.get('fail-1')?.state, 'failed')

    const batchFail = await env.byName.comfyui_run_batch.execute({
      workflow: { id: wf.workflowId },
      runs: [{ vars: { prompt: 'b1' } }, { vars: { prompt: 'b2' } }],
      wait: true,
    })
    assert.equal(batchFail.results.every(r => r.ok === false), true)
    assert.equal(env.runs.activeCount(), 0)

    // 2. status code !== 0
    mode = 'status_err'
    const statusFail = await env.byName.comfyui_run.execute({ workflow: { id: wf.workflowId }, vars: { prompt: 'y' }, wait: true })
    assert.equal(statusFail.ok, false)
    assert.equal(env.runs.activeCount(), 0)

    // 3. 下载 HTTP 500 + rerun
    mode = 'download_err'
    const dlFail = await env.byName.comfyui_run.execute({ workflow: { id: wf.workflowId }, vars: { prompt: 'z' }, wait: true })
    assert.equal(dlFail.ok, false)
    assert.equal(dlFail.code, 'output_unreadable')
    assert.equal(env.runs.activeCount(), 0)

    const fakeImg = path.join(env.outputDir, 'seed.png')
    fs.writeFileSync(fakeImg, TINY_PNG)
    fs.writeFileSync(`${fakeImg}.json`, JSON.stringify({ workflowId: wf.workflowId, vars: { prompt: 'r' } }))
    const rerunFail = await env.byName.comfyui_rerun.execute({ from: fakeImg, count: 1, wait: true })
    assert.equal(rerunFail.ok, false)
    assert.equal(env.runs.activeCount(), 0)
  })

  it('取消失败不伪造 cancelled；interrupt() 遍历全部活跃任务不截断 5 条', async () => {
    const cancelCalls = []
    let seq = 0
    const succeedSet = new Set(['c-1', 'c-2', 'c-3'])
    const rh = await startServer(async (req, res) => {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      if (req.url === '/task/openapi/ai-app/run') {
        seq += 1
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: { taskId: `c-${seq}` } }))
        return
      }
      if (req.url === '/task/openapi/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: 'RUNNING' }))
        return
      }
      if (req.url === '/task/openapi/cancel') {
        cancelCalls.push(body.taskId)
        const ok = succeedSet.has(body.taskId)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: ok ? 0 : 500, msg: ok ? 'ok' : 'cannot cancel' }))
        return
      }
      res.writeHead(404).end()
    })
    servers.push(rh.server)

    const env = await setupDriverAndTools(rh.url, { runWait: 'async' })
    dirs.push(env.tmp)
    const wf = await importRhWorkflow(env.driver, 'cancel_wf', { webappId: 'app-cancel' })

    // 提交 6 条（c-1..c-6）
    for (let i = 0; i < 6; i += 1) {
      await env.driver.runs.submit({
        workflowId: wf.workflowId,
        workflow: SAMPLE_WF,
        slots: [{ name: 'prompt', bind: '2.inputs.text', label: 'Prompt', type: 'string', required: true, group: 'basic' }],
        vars: { prompt: `p${i}` },
        outputDir: env.outputDir,
        workflowHash: wf.workflowHash,
        timeoutMs: 0,
      })
    }
    assert.equal(env.runs.activeCount(), 6)

    // 单条取消失败（c-4）必须返回 false 且保持原活跃状态
    const failSingle = await env.driver.runs.cancel('c-4')
    assert.equal(failSingle, false)
    assert.equal(env.runs.get('c-4')?.state, 'queued')

    // interrupt() 覆盖全部 6 条，前 3 条成功变 cancelled，后 3 条保持活跃
    cancelCalls.length = 0
    const anyInterrupted = await env.driver.runs.interrupt()
    assert.equal(anyInterrupted, true)
    assert.equal(cancelCalls.length, 6, '6 个活跃任务必须全部收到取消请求（不能截断 limit: 5）')
    for (const id of ['c-1', 'c-2', 'c-3']) assert.equal(env.runs.get(id)?.state, 'cancelled')
    for (const id of ['c-4', 'c-5', 'c-6']) assert.equal(env.runs.get(id)?.state, 'queued')
    assert.equal(env.runs.activeCount(), 3)
  })

  it('runninghub-tasks 缓存容量上限与终态 TTL 自动淘汰，且不淘汰活跃任务', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-rh-ttl-'))
    dirs.push(tmp)
    const runs = new RunRegistry(tmp)
    const manager = createRunningHubTaskManager({
      runs,
      defaultOutputDir: tmp,
      defaultTimeoutMs: 5_000,
      defaultPollMs: 25,
      viewTimeoutMs: 5_000,
      apiKey: 'k',
      maxEntries: 3,
      terminalTtlMs: 40,
      postJson: async apiPath => {
        if (apiPath === '/task/openapi/cancel') return { code: 0 }
        return { code: 0, data: 'RUNNING' }
      },
      downloadOutputs: async taskId => ({
        ok: true,
        promptId: taskId,
        workflowId: 'wf',
        artifacts: [],
        durationMs: 1,
        effective: {},
        notes: [],
      }),
    })

    for (let i = 1; i <= 4; i += 1) {
      const id = `t-${i}`
      runs.submit(id, 'wf')
      manager.register(id, {
        outputDir: tmp,
        workflowId: 'wf',
        workflowHash: 'h',
        effective: {},
        submittedAt: Date.now(),
      })
      if (i <= 3) await manager.cancel(id)
    }
    // 注册 4 条且前 3 条已终态、t-4 仍活跃：上限 3 条应淘汰最旧终态，保留活跃 t-4
    assert.ok(manager.cacheSize() <= 3, `缓存应受 maxEntries=3 约束，实际 ${manager.cacheSize()}`)

    await new Promise(r => setTimeout(r, 60))
    // 触发一次新注册清理过期终态，活跃 t-4 仍留在缓存，终态全部过期释放
    runs.submit('t-5', 'wf')
    manager.register('t-5', {
      outputDir: tmp,
      workflowId: 'wf',
      workflowHash: 'h',
      effective: {},
      submittedAt: Date.now(),
    })
    assert.equal(manager.cacheSize(), 2, '终态 TTL 到期后应只剩 2 个活跃条目（t-4 与 t-5）')
  })
})
