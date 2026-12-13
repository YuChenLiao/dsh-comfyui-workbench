import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

import { AssetIndex } from '@cwb/core/assets'
import { buildNodeInfoList, createWorkbenchDriver } from '@cwb/core/driver'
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

describe('B1: RunningHub CloudDriver & driver.runs 解耦', () => {
  const servers = []
  const dirs = []

  after(async () => {
    await Promise.all(servers.map(s => new Promise(res => s.close(res))))
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
  })

  it('buildNodeInfoList 支持单值 bind 与 string[] 一对多联动映射', () => {
    const slots = [
      { name: 'prompt', bind: '6.inputs.text', label: 'Prompt', type: 'string', required: true, group: 'basic' },
      { name: 'size', bind: ['5.inputs.width', '6.inputs.width'], label: 'Width', type: 'number', required: false, default: 1024, group: 'basic' },
    ]
    const out = buildNodeInfoList(slots, { prompt: '1girl, sakura' })
    assert.deepEqual(out.nodeInfoList, [
      { nodeId: '6', fieldName: 'text', fieldValue: '1girl, sakura' },
      { nodeId: '5', fieldName: 'width', fieldValue: 1024 },
      { nodeId: '6', fieldName: 'width', fieldValue: 1024 },
    ])
    assert.throws(() => buildNodeInfoList(slots, { prompt: 'hi', typo: 1 }), err => err.code === 'variable_unknown')
    assert.throws(() => buildNodeInfoList(slots, {}), err => err.code === 'variable_unbound')
  })

  it('RunningHub 上传图片槽位、提交轮询、下载落盘+sidecar、取消、run/batch/rerun 无裸 client 跑通', async () => {
    const cdnSeenAuth = []
    const cdn = await startServer((req, res) => {
      cdnSeenAuth.push({ auth: req.headers.authorization, key: req.headers['x-api-key'] })
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(TINY_PNG)
    })
    servers.push(cdn.server)

    const submittedPayloads = []
    const canceledTasks = []
    const statusPolls = new Map()
    let seq = 0

    const rhApi = await startServer(async (req, res) => {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const rawBody = Buffer.concat(chunks)

      if (req.url === '/task/openapi/upload') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, msg: 'success', data: { fileName: 'rh_uploaded_ref.png', fileType: 'image' } }))
        return
      }

      const body = rawBody.length > 0 ? JSON.parse(rawBody.toString('utf8')) : {}
      if (req.url === '/task/openapi/ai-app/run' || req.url === '/task/openapi/create') {
        seq += 1
        const taskId = `rh-task-${seq}`
        submittedPayloads.push({ path: req.url, body, taskId })
        statusPolls.set(taskId, 0)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, msg: 'success', data: { taskId } }))
        return
      }
      if (req.url === '/task/openapi/status') {
        const count = (statusPolls.get(body.taskId) ?? 0) + 1
        statusPolls.set(body.taskId, count)
        const state = body.taskId === 'rh-task-5'
          ? 'RUNNING'
          : (count >= 2 ? 'SUCCESS' : 'RUNNING')
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, msg: 'success', data: state }))
        return
      }
      if (req.url === '/task/openapi/outputs') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          code: 0,
          msg: 'success',
          data: [{ fileUrl: `${cdn.url}/files/${body.taskId}.png`, fileType: 'png' }],
        }))
        return
      }
      if (req.url === '/task/openapi/cancel') {
        canceledTasks.push(body.taskId)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, msg: 'success' }))
        return
      }
      res.writeHead(404).end()
    })
    servers.push(rhApi.server)

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-rh-'))
    dirs.push(tmp)
    const workflowsDir = path.join(tmp, 'workflows')
    const outputDir = path.join(tmp, 'output')
    const uploadsDir = path.join(tmp, 'uploads')
    fs.mkdirSync(workflowsDir, { recursive: true })
    fs.mkdirSync(outputDir, { recursive: true })
    fs.mkdirSync(uploadsDir, { recursive: true })

    const refImage = path.join(uploadsDir, 'ref.png')
    fs.writeFileSync(refImage, TINY_PNG)

    const settings = resolveSettings({
      mode: 'cloud',
      roots: [outputDir],
      outputDir,
      workflowsDir,
      uploadsDir,
      runWait: 'sync',
      cloud: {
        provider: 'runninghub',
        endpoint: rhApi.url,
        apiKey: 'rh-secret-key',
        runninghub: { defaultAppId: 'app-999', pollIntervalMs: 500 },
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

    assert.equal(driver.mode, 'cloud')
    assert.deepEqual(driver.capabilities, {
      graphEdit: false,
      localService: false,
      wsPreview: false,
      workflowBundle: false,
      objectInfo: false,
    })

    // 导入模板并声明 schema + cloud 绑定
    const wf = {
      '1': { class_type: 'LoadImage', inputs: { image: '{{ref_image}}' } },
      '2': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}' } },
      '3': { class_type: 'KSampler', inputs: { seed: '{{seed}}', steps: 20 } },
      '5': { class_type: 'SaveImage', inputs: { images: ['3', 0] } },
    }
    const imp = await driver.workflows.importValue(wf, { name: 'rh_demo', fetchObjectInfo: false })
    driver.workflows.updateMeta(imp.workflowId, {
      cloud: { provider: 'runninghub', webappId: 'webapp-123' },
    })
    const entry = driver.workflows.get(imp.workflowId)
    driver.workflows.updateSchema(imp.workflowId, {
      vars: [
        { name: 'ref_image', bind: '1.inputs.image', type: 'image', required: false },
        { name: 'prompt', bind: '2.inputs.text', type: 'string', required: true },
        { name: 'seed', bind: '3.inputs.seed', type: 'number', required: false, default: 42 },
      ],
    }, entry.surface.workflowHash)

    // 使用无 client 的 createCoreTools 验证 run / run_batch / rerun
    const tools = createCoreTools(driver, {
      workflowsDir,
      outputDir,
      pollIntervalMs: 30,
      runWait: () => 'sync',
      runWaitMaxMs: 30_000,
      workflowSkillGate: () => 'off',
      index,
      runs: {
        submit: (id, wfId, batchId) => driver.runs.recordSubmit(id, wfId, batchId),
        update: (id, patch) => driver.runs.recordUpdate(id, patch),
        get: id => driver.runs.get(id),
        list: filter => driver.runs.list(filter),
        activeCount: () => driver.runs.activeCount(),
        flush: () => {},
      },
    })
    const byName = Object.fromEntries(tools.map(t => [t.name, t]))
    assert.ok(byName.comfyui_run)
    assert.ok(byName.comfyui_run_batch)
    assert.ok(byName.comfyui_rerun)

    // 1. comfyui_run (含图片上传 + 下载落盘 + sidecar)
    const runRes = await byName.comfyui_run.execute({
      workflow: { id: imp.workflowId },
      vars: { prompt: 'cyberpunk city', ref_image: refImage, seed: 7 },
      wait: true,
      tags: ['cloud-rh'],
    })
    assert.equal(runRes.ok, true)
    assert.equal(runRes.artifacts.length, 1)
    const outImg = runRes.artifacts[0].path
    assert.ok(fs.existsSync(outImg))
    assert.ok(fs.existsSync(`${outImg}.json`))
    const sidecar = JSON.parse(fs.readFileSync(`${outImg}.json`, 'utf8'))
    assert.equal(sidecar.workflowId, imp.workflowId)
    assert.deepEqual(sidecar.tags, ['cloud-rh'])
    assert.equal(submittedPayloads[0].path, '/task/openapi/ai-app/run')
    assert.equal(submittedPayloads[0].body.webappId, 'webapp-123')
    assert.ok(submittedPayloads[0].body.nodeInfoList.some(n => n.nodeId === '1' && n.fieldValue === 'rh_uploaded_ref.png'))
    assert.equal(cdnSeenAuth[0].auth, undefined)
    assert.equal(cdnSeenAuth[0].key, undefined)

    // 2. comfyui_run_batch (grid 展开 2 条，无裸 client 跑通)
    const batchRes = await byName.comfyui_run_batch.execute({
      workflow: { id: imp.workflowId },
      vars: { prompt: 'batch item' },
      grid: { seed: [11, 22] },
      wait: true,
    })
    assert.equal(batchRes.ok, true)
    assert.equal(batchRes.submitted, 2)
    assert.equal(batchRes.results.length, 2)
    assert.ok(batchRes.results.every(r => r.ok && Array.isArray(r.artifacts) && r.artifacts.length === 1))

    // 3. comfyui_rerun (从 sidecar 重跑变体)
    const rerunRes = await byName.comfyui_rerun.execute({
      from: outImg,
      count: 1,
      seed: 100,
      wait: true,
    })
    assert.equal(rerunRes.ok, true)
    assert.equal(rerunRes.count, 1)

    // 4. AbortSignal 仅停止本次等待并返回 pending，不自动触发远端取消；显式 cancel() 才远端取消并标终态
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 80)
    const abortRes = await byName.comfyui_run.execute({
      workflow: { id: imp.workflowId },
      vars: { prompt: 'to be cancelled' },
      wait: true,
    }, { signal: controller.signal })
    assert.equal(abortRes.ok, true)
    assert.equal(abortRes.pending, true)
    assert.ok(typeof abortRes.promptId === 'string' && abortRes.promptId.startsWith('rh-task-'))
    assert.equal(canceledTasks.length, 0, 'AbortSignal 停止等待绝不能自动发远端取消')
    const activeAfterAbort = driver.runs.get(abortRes.promptId)
    assert.ok(activeAfterAbort?.state === 'queued' || activeAfterAbort?.state === 'running', 'AbortSignal 后任务应保持活跃')

    // 停掉由 AbortSignal 挂上的后台 watcher，再验证显式 cancel()
    stopWatcher(abortRes.promptId)
    const cancelledOk = await driver.runs.cancel(abortRes.promptId)
    assert.equal(cancelledOk, true)
    assert.deepEqual(canceledTasks, [abortRes.promptId])
    const cancelledRec = driver.runs.get(abortRes.promptId)
    assert.equal(cancelledRec?.state, 'cancelled')

    // 5. Doctor 正常通过
    const doc = await driver.nodes.doctor()
    assert.equal(doc.ok, true)
  })
})
