import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { after, describe, it } from 'node:test'

import { createStandaloneRuntime } from '@cwb/core'
import { createWorkbenchDriver } from '@cwb/core/driver'
import {
  cloudProfilesPath,
  readCloudProfiles,
  resolveEffectiveCloudSettings,
  resolveSettings,
  setActiveCloudProfile,
  upsertCloudProfile,
} from '@cwb/core/foundation'
import { createMaterialRegistry } from '@cwb/core/materials'
import { RunRegistry } from '@cwb/core/run'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

import { listenSafe } from './helpers.mjs'

const isoHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-e2e-home-'))
process.env.USERPROFILE = isoHome
process.env.HOME = isoHome

const { applyAll, markTestContext, release } = await import('../lib/index.js')

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de'
  + '0000000c49444154789c63f8cf00000003010100641a82a40000000049454e44ae426082',
  'hex',
)

const SAMPLE_WF = {
  '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'demo.safetensors' } },
  '2': { class_type: 'CLIPTextEncode', inputs: { text: '1girl', clip: ['1', 1] } },
  '3': { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
  '4': {
    class_type: 'KSampler',
    inputs: {
      seed: 1,
      steps: 20,
      cfg: 7,
      sampler_name: 'euler',
      scheduler: 'normal',
      denoise: 1,
      model: ['1', 0],
      positive: ['2', 0],
      negative: ['2', 0],
      latent_image: ['3', 0],
    },
  },
  '5': { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: 'e2e' } },
}

function makeObjectInfo(ckptName) {
  return {
    CheckpointLoaderSimple: { input: { required: { ckpt_name: [[ckptName], {}] } }, output: ['MODEL', 'CLIP', 'VAE'] },
    CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }], clip: ['CLIP'] } }, output: ['CONDITIONING'] },
    EmptyLatentImage: { input: { required: { width: ['INT', {}], height: ['INT', {}], batch_size: ['INT', {}] } }, output: ['LATENT'] },
    KSampler: { input: { required: { seed: ['INT', {}], steps: ['INT', {}], cfg: ['FLOAT', {}], sampler_name: [['euler'], {}], scheduler: [['normal'], {}], denoise: ['FLOAT', {}] } }, output: ['LATENT'] },
    SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING', {}] } }, output_node: true },
  }
}

async function startComfyEndpoint(label, apiPrefix = '') {
  const hits = []
  let seq = 0
  const server = http.createServer((req, res) => {
    const rawUrl = req.url ?? '/'
    hits.push(`${req.method} ${rawUrl}`)
    const urlPath = rawUrl.split('?')[0]
    const sub = apiPrefix !== '' && urlPath.startsWith(apiPrefix)
      ? urlPath.slice(apiPrefix.length) || '/'
      : (apiPrefix === '' ? urlPath : '__miss__')
    if (sub === '/system_stats') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ system: { os: 'win32' }, devices: [{ name: label, vram_total: 8e9, vram_free: 7e9 }] }))
      return
    }
    if (sub === '/object_info') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(makeObjectInfo(`${label}.safetensors`)))
      return
    }
    if (sub === '/queue') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ queue_running: [], queue_pending: [] }))
      return
    }
    if (req.method === 'POST' && sub === '/prompt') {
      seq += 1
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ prompt_id: `${label}-p-${seq}`, node_errors: {} }))
      return
    }
    if (sub.startsWith('/history/')) {
      const pid = decodeURIComponent(sub.slice('/history/'.length))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        [pid]: {
          status: { status_str: 'success', completed: true },
          outputs: { '5': { images: [{ filename: `${label}.png`, subfolder: '', type: 'output' }] } },
        },
      }))
      return
    }
    if (sub === '/view') {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(TINY_PNG)
      return
    }
    res.writeHead(404).end()
  })
  const port = await listenSafe(server)
  return { server, url: `http://127.0.0.1:${port}`, hits }
}

async function startHttpServer(handler) {
  const server = http.createServer(handler)
  const port = await listenSafe(server)
  return { server, url: `http://127.0.0.1:${port}` }
}

async function bootDsh(config) {
  const prefixRoutes = []
  const tools = []
  const ctx = markTestContext({
    get(name) {
      if (name === 'webServer') {
        return {
          register(route) {
            prefixRoutes.push(route)
            return () => {}
          },
        }
      }
      if (name === 'tools') {
        return {
          register(spec) {
            tools.push(spec)
            return () => {}
          },
        }
      }
      return undefined
    },
    effect(run) {
      return run()
    },
  })
  const rt = applyAll(ctx, config)
  const registered = prefixRoutes[0]
  assert.ok(registered)
  const server = http.createServer((req, res) => { void registered.handler(req, res) })
  const port = await listenSafe(server)
  return {
    origin: `http://127.0.0.1:${port}`,
    rt,
    tools,
    close: async () => {
      release(ctx)
      await new Promise(r => server.close(r))
    },
  }
}

describe('v0.11.0 跨适配层回归矩阵（DSH / Core / Cloud / RunningHub / MCP）', () => {
  const cleanups = []

  after(async () => {
    for (const fn of cleanups.reverse()) await fn()
    fs.rmSync(isoHome, { recursive: true, force: true })
  })

  it('DSH 原生云双端点路由、档案编辑保留密钥、事务回滚与启动降级恢复', async () => {
    const localSrv = await startComfyEndpoint('localA', '')
    const cloudSrv = await startComfyEndpoint('cloudB', '/api')
    cleanups.push(() => new Promise(r => localSrv.server.close(r)))
    cleanups.push(() => new Promise(r => cloudSrv.server.close(r)))

    const tmp = fs.mkdtempSync(path.join(isoHome, 'dsh-dual-'))
    const wfDir = path.join(tmp, 'workflows')
    const outDir = path.join(tmp, 'outputs')
    const uploadsDir = path.join(tmp, 'uploads')
    fs.mkdirSync(wfDir, { recursive: true })
    fs.mkdirSync(outDir, { recursive: true })
    fs.mkdirSync(uploadsDir, { recursive: true })
    fs.writeFileSync(path.join(wfDir, 'demo.json'), JSON.stringify(SAMPLE_WF))

    const cloudFile = cloudProfilesPath(path.join(isoHome, '.dsh-comfyui-workbench'))
    if (fs.existsSync(cloudFile)) fs.unlinkSync(cloudFile)

    const app = await bootDsh({
      mode: 'local',
      baseUrl: localSrv.url,
      autoStart: false,
      autoDetect: false,
      workflowsDir: wfDir,
      outputDir: outDir,
      uploadsDir,
      roots: [outDir],
      runWait: 'sync',
      workflowSkillGate: 'off',
    })

    try {
      const base = `${app.origin}/comfyui-workbench/api`

      // 1. 保存并激活无效云端档案（comfy-cloud 缺 apiKey）→ 400 且磁盘与运行态不被污染
      const badSave = await fetch(`${base}/cloud/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'bad-cloud',
          name: '缺密钥官服',
          provider: 'comfy-cloud',
          endpoint: cloudSrv.url,
          apiPrefix: '/api',
          apiKey: '',
          activate: true,
        }),
      })
      assert.equal(badSave.status, 400)
      assert.equal(app.rt.driver.mode, 'local')
      assert.equal(readCloudProfiles(cloudFile).activeProfileId, null)
      assert.equal(readCloudProfiles(cloudFile).profiles.length, 0)

      // 2. 创建并激活合法 Comfy Cloud 档案指向 cloudSrv
      const createRes = await (await fetch(`${base}/cloud/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'cloud-b',
          name: '云端 B',
          provider: 'comfy-cloud',
          endpoint: cloudSrv.url,
          apiPrefix: '/api',
          apiKey: 'secret-b-1234',
          activate: true,
        }),
      })).json()
      assert.equal(createRes.ok, true)
      assert.equal(createRes.mode, 'cloud')

      // 3. 模拟 Modal 内联编辑（改名 + apiKeyEnv: '' + 不传 apiKey）→ 200 且保留原密钥
      const editInline = await (await fetch(`${base}/cloud/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'cloud-b',
          name: '云端 B 改名',
          provider: 'comfy-cloud',
          endpoint: cloudSrv.url,
          apiPrefix: '/api',
          apiKeyEnv: '',
        }),
      })).json()
      assert.equal(editInline.ok, true)
      assert.equal(editInline.profile.hasApiKey, true)
      assert.equal(editInline.profile.authMode, 'inline')

      // 4. 清空本机与云端计数后发起审计、面板 /run、comfyui_workflow(inspect)、comfyui_node_search、comfyui_run
      localSrv.hits.length = 0
      cloudSrv.hits.length = 0

      const auditRes = await (await fetch(`${base}/workflows/audit?refresh=1`)).json()
      assert.equal(auditRes.ok, true)

      const runTool = app.tools.find(t => t.name === 'comfyui_run')
      const wfTool = app.tools.find(t => t.name === 'comfyui_workflow')
      const searchTool = app.tools.find(t => t.name === 'comfyui_node_search')

      const inspectRes = await wfTool.execute({ workflowId: 'demo', refresh: true })
      assert.equal(inspectRes.ok, true)

      const searchRes = await searchTool.execute({ query: 'KSampler' })
      assert.equal(searchRes.ok, true)

      const toolRun = await runTool.execute({ workflow: { id: 'demo' }, vars: { prompt: 'cloud' }, wait: true })
      assert.equal(toolRun.ok, true)
      assert.ok(String(toolRun.promptId).startsWith('cloudB-p-'))

      const panelRun = await (await fetch(`${base}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId: 'demo', vars: { prompt: 'panel' } }),
      })).json()
      assert.equal(panelRun.ok, true)
      assert.ok(String(panelRun.promptId).startsWith('cloudB-p-'))

      await new Promise(r => setTimeout(r, 150))
      assert.equal(localSrv.hits.length, 0, `云端模式下本机 A 必须收到 0 次业务请求，实际：${localSrv.hits.join(', ')}`)
      assert.ok(cloudSrv.hits.some(h => h.includes('/api/prompt')))
      assert.ok(cloudSrv.hits.some(h => h.includes('/api/object_info')))

      // 5. 切回本机后请求回到 localSrv
      await fetch(`${base}/cloud/active`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: null }),
      })
      localSrv.hits.length = 0
      cloudSrv.hits.length = 0
      const localRun = await runTool.execute({ workflow: { id: 'demo' }, vars: { prompt: 'local' }, wait: true })
      assert.equal(localRun.ok, true)
      assert.ok(String(localRun.promptId).startsWith('localA-p-'))
      assert.equal(cloudSrv.hits.length, 0)
      assert.ok(localSrv.hits.some(h => h.includes('/prompt')))

      // 6. 先保存一个缺 key 的草稿，再调 /cloud/active 试图激活它 → 返回 400 且不改写磁盘与运行态
      const draftSave = await fetch(`${base}/cloud/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'broken-draft',
          name: '坏草稿',
          provider: 'comfy-cloud',
          endpoint: cloudSrv.url,
          apiKey: '',
          activate: false,
        }),
      })
      assert.equal(draftSave.status, 200)
      const actBad = await fetch(`${base}/cloud/active`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: 'broken-draft' }),
      })
      assert.equal(actBad.status, 400)
      assert.equal(app.rt.driver.mode, 'local')
      const actMissing = await fetch(`${base}/cloud/active`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: 'non-existent' }),
      })
      assert.equal(actMissing.status, 404)
    } finally {
      await app.close()
    }

    // 7. 磁盘已是坏的激活档案 → 重启 bootDsh 不崩溃，自动降级本机且 /cloud/profiles 可正常打开修复
    setActiveCloudProfile('broken-draft', cloudFile)
    const recoveredApp = await bootDsh({
      mode: 'local',
      baseUrl: localSrv.url,
      autoStart: false,
      autoDetect: false,
      workflowsDir: wfDir,
      outputDir: outDir,
      uploadsDir,
      roots: [outDir],
    })
    try {
      assert.equal(recoveredApp.rt.driver.mode, 'local')
      const listRes = await fetch(`${recoveredApp.origin}/comfyui-workbench/api/cloud/profiles`)
      assert.equal(listRes.status, 200)
    } finally {
      await recoveredApp.close()
      if (fs.existsSync(cloudFile)) fs.unlinkSync(cloudFile)
    }
  })

  it('热切换并发：Alpha 提交返回前切到 Beta，Alpha 后台轮询与中断精准走 Alpha 且 Beta 零请求', async () => {
    const alphaHits = []
    const betaHits = []
    let releaseSubmit
    const submitGate = new Promise(resolve => { releaseSubmit = resolve })

    const alphaSrv = await startHttpServer(async (req, res) => {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      alphaHits.push(`${req.url}:${body.taskId ?? ''}`)
      if (req.url === '/task/openapi/ai-app/run') {
        await submitGate
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: { taskId: 'alpha-task-1' } }))
        return
      }
      if (req.url === '/task/openapi/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: 'RUNNING' }))
        return
      }
      if (req.url === '/task/openapi/cancel') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0 }))
        return
      }
      res.writeHead(404).end()
    })
    const betaSrv = await startHttpServer(async (req, res) => {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      betaHits.push(`${req.url}:${body.taskId ?? ''}`)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ code: 0, data: 'RUNNING' }))
    })
    cleanups.push(() => new Promise(r => alphaSrv.server.close(r)))
    cleanups.push(() => new Promise(r => betaSrv.server.close(r)))

    const tmp = fs.mkdtempSync(path.join(isoHome, 'dsh-hotswap-'))
    const wfDir = path.join(tmp, 'workflows')
    const outDir = path.join(tmp, 'outputs')
    const uploadsDir = path.join(tmp, 'uploads')
    fs.mkdirSync(wfDir, { recursive: true })
    fs.mkdirSync(outDir, { recursive: true })
    fs.mkdirSync(uploadsDir, { recursive: true })
    fs.writeFileSync(path.join(wfDir, 'rh_wf.json'), JSON.stringify({
      '2': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}' } },
      '5': { class_type: 'SaveImage', inputs: { images: ['2', 0] } },
    }))
    fs.writeFileSync(path.join(wfDir, 'rh_wf.meta.json'), JSON.stringify({ cloud: { provider: 'runninghub', webappId: 'app-a' } }))
    fs.writeFileSync(path.join(wfDir, 'rh_wf.schema.json'), JSON.stringify({
      vars: [{ name: 'prompt', bind: '2.inputs.text', type: 'string', required: true }],
    }))

    const cloudFile = cloudProfilesPath(path.join(isoHome, '.dsh-comfyui-workbench'))
    if (fs.existsSync(cloudFile)) fs.unlinkSync(cloudFile)

    const app = await bootDsh({
      mode: 'local',
      autoStart: false,
      autoDetect: false,
      workflowsDir: wfDir,
      outputDir: outDir,
      uploadsDir,
      roots: [outDir],
      workflowSkillGate: 'off',
    })

    try {
      const base = `${app.origin}/comfyui-workbench/api`
      await fetch(`${base}/cloud/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'alpha',
          name: 'Alpha',
          provider: 'runninghub',
          endpoint: alphaSrv.url,
          apiKey: 'key-a',
          runninghub: { defaultAppId: 'app-a', pollIntervalMs: 500 },
          activate: true,
        }),
      })
      await fetch(`${base}/cloud/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'beta',
          name: 'Beta',
          provider: 'runninghub',
          endpoint: betaSrv.url,
          apiKey: 'key-b',
          runninghub: { defaultAppId: 'app-b', pollIntervalMs: 500 },
          activate: false,
        }),
      })

      // 发起 /run 到 Alpha，但卡在提交响应前切到 Beta
      const runPromise = fetch(`${base}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId: 'rh_wf', vars: { prompt: 'hi' } }),
      })
      await new Promise(r => setTimeout(r, 40))

      const swapRes = await (await fetch(`${base}/cloud/active`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: 'beta' }),
      })).json()
      assert.equal(swapRes.activeProfileId, 'beta')

      releaseSubmit()
      const runJson = await (await runPromise).json()
      assert.equal(runJson.ok, true, JSON.stringify(runJson))
      assert.equal(runJson.promptId, 'alpha-task-1')

      await new Promise(r => setTimeout(r, 120))
      assert.ok(alphaHits.some(h => h === '/task/openapi/status:alpha-task-1'))
      assert.equal(betaHits.some(h => h.includes('alpha-task-1')), false, 'Beta 绝不能收到 Alpha 任务的 poll 请求')

      // 精准取消 alpha-task-1 也应准确打到 Alpha
      const intJson = await (await fetch(`${base}/interrupt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId: 'alpha-task-1' }),
      })).json()
      assert.equal(intJson.ok, true)
      assert.ok(alphaHits.some(h => h === '/task/openapi/cancel:alpha-task-1'))
      assert.equal(betaHits.some(h => h.includes('alpha-task-1')), false)
    } finally {
      await app.close()
      if (fs.existsSync(cloudFile)) fs.unlinkSync(cloudFile)
    }
  })

  it('本机 ↔ 云端双向热切：comfyui_run 统一走 driver.runs，续查/中断/isPerTaskPrompt 按 taskDrivers 精准路由', async () => {
    const localHits = []
    const rhHits = []
    let localPromptSeq = 0
    const localSrv = await startHttpServer(async (req, res) => {
      const urlPath = (req.url ?? '/').split('?')[0]
      localHits.push(`${req.method} ${urlPath}`)
      if (urlPath === '/system_stats') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ system: { os: 'win32' }, devices: [{ name: 'local-gpu', vram_total: 8e9, vram_free: 7e9 }] }))
        return
      }
      if (urlPath === '/object_info') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(makeObjectInfo('demo.safetensors')))
        return
      }
      if (urlPath === '/queue') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ queue_running: [[0, `local-hot-${Math.max(1, localPromptSeq)}`]], queue_pending: [] }))
        return
      }
      if (req.method === 'POST' && urlPath === '/prompt') {
        localPromptSeq += 1
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ prompt_id: `local-hot-${localPromptSeq}`, node_errors: {} }))
        return
      }
      if (urlPath.startsWith('/history/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({}))
        return
      }
      if (req.method === 'POST' && urlPath === '/interrupt') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({}))
        return
      }
      res.writeHead(404).end()
    })
    const rhSrv = await startHttpServer(async (req, res) => {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      rhHits.push(`${req.url}:${body.taskId ?? ''}`)
      if (req.url === '/task/openapi/ai-app/run') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: { taskId: 'rh-hot-1' } }))
        return
      }
      if (req.url === '/task/openapi/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: 'RUNNING' }))
        return
      }
      if (req.url === '/task/openapi/cancel') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0 }))
        return
      }
      res.writeHead(404).end()
    })
    cleanups.push(() => new Promise(r => localSrv.server.close(r)))
    cleanups.push(() => new Promise(r => rhSrv.server.close(r)))

    const tmp = fs.mkdtempSync(path.join(isoHome, 'dsh-local-cloud-swap-'))
    const wfDir = path.join(tmp, 'workflows')
    const outDir = path.join(tmp, 'outputs')
    const uploadsDir = path.join(tmp, 'uploads')
    fs.mkdirSync(wfDir, { recursive: true })
    fs.mkdirSync(outDir, { recursive: true })
    fs.mkdirSync(uploadsDir, { recursive: true })
    fs.writeFileSync(path.join(wfDir, 'swap_wf.json'), JSON.stringify(SAMPLE_WF))
    fs.writeFileSync(path.join(wfDir, 'swap_wf.meta.json'), JSON.stringify({ cloud: { provider: 'runninghub', webappId: 'app-swap' } }))
    fs.writeFileSync(path.join(wfDir, 'swap_wf.schema.json'), JSON.stringify({
      vars: [{ name: 'prompt', bind: '2.inputs.text', type: 'string', required: false, default: '1girl' }],
    }))

    const cloudFile = cloudProfilesPath(path.join(isoHome, '.dsh-comfyui-workbench'))
    if (fs.existsSync(cloudFile)) fs.unlinkSync(cloudFile)

    const app = await bootDsh({
      mode: 'local',
      baseUrl: localSrv.url,
      autoStart: false,
      autoDetect: false,
      workflowsDir: wfDir,
      outputDir: outDir,
      uploadsDir,
      roots: [outDir],
      workflowSkillGate: 'off',
      runWait: 'async',
    })

    const parseToolResult = res => (typeof res === 'string' ? JSON.parse(res) : res)

    try {
      const base = `${app.origin}/comfyui-workbench/api`
      const runTool = app.tools.find(t => t.name === 'comfyui_run')
      assert.ok(runTool, '应注册 comfyui_run 工具')

      // 1. 本机模式下通过 comfyui_run 提交 → 立刻热切到 RunningHub 云端
      const localSubmit = parseToolResult(await runTool.execute({ workflow: { id: 'swap_wf' }, wait: false }))
      assert.equal(localSubmit.ok, true, JSON.stringify(localSubmit))
      assert.equal(localSubmit.promptId, 'local-hot-1')

      const toCloud = await (await fetch(`${base}/cloud/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'rh-swap',
          name: 'RH Swap',
          provider: 'runninghub',
          endpoint: rhSrv.url,
          apiKey: 'rh-swap-key',
          runninghub: { defaultAppId: 'app-swap', pollIntervalMs: 500 },
          activate: true,
        }),
      })).json()
      assert.equal(toCloud.ok, true)
      assert.equal(toCloud.mode, 'cloud')

      // 切到云端后，local-hot-1 的识别、续查与中断必须仍精准走本机驱动，绝不误打 RunningHub
      assert.equal(app.rt.isPerTaskPrompt('local-hot-1'), false, 'local-hot-1 切到 RunningHub 后仍应识别为非逐任务本机驱动')
      const localHitsBefore = localHits.length
      const localResume = parseToolResult(await runTool.execute({ promptId: 'local-hot-1', wait: false }))
      assert.equal(localResume.ok, true, JSON.stringify(localResume))
      assert.ok(localHits.slice(localHitsBefore).some(h => h === 'GET /history/local-hot-1'), '切云后本机任务续查应仍走本机 /history')
      assert.equal(rhHits.some(h => h.includes('local-hot-1')), false, 'RunningHub 绝不能收到 local-hot-1 的查询')

      const intLocal = await (await fetch(`${base}/interrupt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId: 'local-hot-1' }),
      })).json()
      assert.equal(intLocal.ok, true)
      assert.ok(localHits.includes('POST /interrupt'), '切云后中断本机任务必须打到本机 /interrupt')
      assert.equal(rhHits.some(h => h.includes('local-hot-1')), false)

      // 2. 云端模式下通过 comfyui_run 提交 → 立刻热切回本机模式
      const rhSubmit = parseToolResult(await runTool.execute({ workflow: { id: 'swap_wf' }, wait: false }))
      assert.equal(rhSubmit.ok, true, JSON.stringify(rhSubmit))
      assert.equal(rhSubmit.promptId, 'rh-hot-1')

      const backLocal = await (await fetch(`${base}/cloud/active`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: null }),
      })).json()
      assert.equal(backLocal.ok, true)
      assert.equal(backLocal.mode, 'local')

      // 切回本机后，rh-hot-1 的识别、续查与中断必须仍精准走 RunningHub，绝不误打本机 /history
      assert.equal(app.rt.isPerTaskPrompt('rh-hot-1'), true, 'rh-hot-1 切回本机后仍应识别为逐任务云端驱动')
      const rhResume = parseToolResult(await runTool.execute({ promptId: 'rh-hot-1', wait: false }))
      assert.equal(rhResume.ok, true, JSON.stringify(rhResume))
      assert.ok(rhHits.some(h => h === '/task/openapi/status:rh-hot-1'), '切回本机后云端任务续查应仍走 RunningHub status')
      assert.equal(localHits.some(h => h.includes('rh-hot-1')), false, '本机 ComfyUI 绝不能收到 rh-hot-1 的查询')

      const intRh = await (await fetch(`${base}/interrupt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId: 'rh-hot-1' }),
      })).json()
      assert.equal(intRh.ok, true)
      assert.ok(rhHits.some(h => h === '/task/openapi/cancel:rh-hot-1'), '切回本机后取消云端任务应仍走 RunningHub cancel')

      // 3. 同步等待期热切：本机 wait:true 阻塞等待期间热切到 RunningHub，全新 promptId（local-hot-2）必须在拿到瞬间已登记 taskDrivers
      const syncPromptReady = new Promise(resolve => {
        const check = () => {
          if (localHits.some(h => h === 'GET /history/local-hot-2')) {
            resolve()
            return
          }
          setTimeout(check, 20)
        }
        check()
      })
      const localIntBefore = localHits.filter(h => h === 'POST /interrupt').length
      const rhHitsBeforeSync = rhHits.length
      const syncRunPromise = runTool.execute({ workflow: { id: 'swap_wf' }, wait: 5_000 })
      // 等待本机 /prompt 返回 local-hot-2 并进入 waitForRun 轮询
      await Promise.race([syncPromptReady, new Promise(r => setTimeout(r, 800))])
      assert.ok(localHits.includes('GET /history/local-hot-2'), '同步等待应已拿到全新 local-hot-2 并进入轮询')
      const toCloudDuringWait = await (await fetch(`${base}/cloud/active`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: 'rh-swap' }),
      })).json()
      assert.equal(toCloudDuringWait.ok, true)
      assert.equal(toCloudDuringWait.mode, 'cloud')

      // 仍在同步等待中：isPerTaskPrompt 与 /interrupt 必须命中本机驱动，绝不误打 RunningHub
      assert.equal(app.rt.isPerTaskPrompt('local-hot-2'), false, '同步等待期热切到 RunningHub 时，本机新任务仍应归属本机驱动')
      const intSync = await (await fetch(`${base}/interrupt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId: 'local-hot-2' }),
      })).json()
      assert.equal(intSync.ok, true)
      assert.ok(
        localHits.filter(h => h === 'POST /interrupt').length > localIntBefore,
        '同步等待期热切后中断本机任务必须命中本机 /interrupt',
      )
      assert.equal(rhHits.slice(rhHitsBeforeSync).length, 0, '同步等待期中断本机任务绝不能打到 RunningHub')
      const syncResult = parseToolResult(await syncRunPromise)
      assert.equal(syncResult.ok, false)
      assert.equal(syncResult.cancelled, true)
    } finally {
      await app.close()
      if (fs.existsSync(cloudFile)) fs.unlinkSync(cloudFile)
    }
  })

  it('配置优先级（模板 + CWB_MODE/7 个 CWB_CLOUD_*）、新建唯一 ID 与 base=cloud 切回本机', () => {
    const tmp = fs.mkdtempSync(path.join(isoHome, 'cfg-e2e-'))
    const filePath = path.join(tmp, 'cloud-profiles.json')

    // 1. cordis.patch.yml 模板带 mode=local 与空 cloud.*，环境变量 CWB_MODE + 7 个 CWB_CLOUD_* 必须生效
    const templateInput = {
      mode: 'local',
      cloud: {
        provider: 'none',
        endpoint: '',
        apiKey: '',
        apiPrefix: '',
        authHeader: '',
        authScheme: '',
        wsTokenParam: '',
      },
    }
    const envCfg = resolveSettings(templateInput, {
      CWB_MODE: 'cloud',
      CWB_CLOUD_PROVIDER: 'custom-comfy',
      CWB_CLOUD_ENDPOINT: 'https://gpu.example.com/',
      CWB_CLOUD_API_KEY: 'sk-env-9999',
      CWB_CLOUD_API_PREFIX: 'proxy/',
      CWB_CLOUD_AUTH_HEADER: 'X-Custom-Auth',
      CWB_CLOUD_AUTH_SCHEME: 'Token',
      CWB_CLOUD_WS_TOKEN_PARAM: 'access_token',
    })
    assert.equal(envCfg.mode, 'cloud')
    assert.equal(envCfg.cloud.provider, 'custom-comfy')
    assert.equal(envCfg.cloud.endpoint, 'https://gpu.example.com')
    assert.equal(envCfg.cloud.apiKey, 'sk-env-9999')
    assert.equal(envCfg.cloud.apiPrefix, '/proxy')
    assert.equal(envCfg.cloud.authHeader, 'X-Custom-Auth')
    assert.equal(envCfg.cloud.authScheme, 'Token')
    assert.equal(envCfg.cloud.wsTokenParam, 'access_token')

    // 2. 不传 id 连续新建同名与同 slug 中文名，绝不覆盖
    const a1 = upsertCloudProfile({ name: 'Comfy Cloud', provider: 'comfy-cloud', endpoint: 'https://a.example.com', apiKey: 'k1' }, filePath)
    const a2 = upsertCloudProfile({ name: 'Comfy Cloud', provider: 'comfy-cloud', endpoint: 'https://b.example.com', apiKey: 'k2' }, filePath)
    const c1 = upsertCloudProfile({ name: 'GPU 上海', provider: 'custom-comfy', endpoint: 'https://sh.example.com' }, filePath)
    const c2 = upsertCloudProfile({ name: 'GPU 北京', provider: 'custom-comfy', endpoint: 'https://bj.example.com' }, filePath)
    const store = readCloudProfiles(filePath)
    assert.equal(store.profiles.length, 4)
    assert.equal(new Set([a1.profile.id, a2.profile.id, c1.profile.id, c2.profile.id]).size, 4)

    // 3. baseSettings.mode === 'cloud'：未切回本机前保持 cloud；切回本机（null）后真落 local
    const initialEff = resolveEffectiveCloudSettings(envCfg, {}, { filePath })
    assert.equal(initialEff.settings.mode, 'cloud')

    setActiveCloudProfile(null, filePath)
    const switchedLocal = resolveEffectiveCloudSettings(envCfg, {}, { filePath })
    assert.equal(switchedLocal.settings.mode, 'local')

    const forcedNull = resolveEffectiveCloudSettings(envCfg, {}, { filePath, profileId: null })
    assert.equal(forcedNull.settings.mode, 'local')
  })

  it('原生协议云（CloudComfy）execution_failed 立即收敛 failed；output_timeout 保持活跃', async () => {
    let failHistory = true
    const srv = await startHttpServer((req, res) => {
      if (req.url === '/object_info') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(makeObjectInfo('demo.safetensors')))
        return
      }
      if (req.url === '/queue') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ queue_running: [], queue_pending: [] }))
        return
      }
      if (req.method === 'POST' && req.url === '/prompt') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ prompt_id: failHistory ? 'cc-fail' : 'cc-timeout', node_errors: {} }))
        return
      }
      if (req.url?.startsWith('/history/')) {
        const pid = decodeURIComponent(req.url.slice('/history/'.length))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        if (pid === 'cc-fail') {
          res.end(JSON.stringify({
            'cc-fail': { status: { status_str: 'error', messages: [['execution_error', { exception_message: 'OOM' }]] } },
          }))
        } else {
          res.end(JSON.stringify({
            'cc-timeout': { status: { status_str: 'success', completed: true }, outputs: { '5': { images: [{ filename: 'slow.png', subfolder: '', type: 'output' }] } } },
          }))
        }
        return
      }
      if (req.url?.startsWith('/view')) {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'image/png' })
          res.end(TINY_PNG)
        }, 250)
        return
      }
      res.writeHead(404).end()
    })
    cleanups.push(() => new Promise(r => srv.server.close(r)))

    const tmp = fs.mkdtempSync(path.join(isoHome, 'cc-settle-'))
    const runs = new RunRegistry(tmp)
    const settings = resolveSettings({
      mode: 'cloud',
      outputDir: tmp,
      workflowsDir: tmp,
      uploadsDir: tmp,
      cloud: { provider: 'custom-comfy', endpoint: srv.url, apiKey: 'k' },
    }, {})
    const driver = createWorkbenchDriver({
      settings,
      runs,
      workflowsDir: tmp,
      outputDir: tmp,
      uploadsDir: tmp,
      materialRegistry: createMaterialRegistry(),
      assertWritable: () => {},
    })

    await assert.rejects(
      () => driver.runs.submit({
        workflowId: 'w',
        workflow: SAMPLE_WF,
        slots: [],
        vars: {},
        outputDir: tmp,
        workflowHash: 'h',
        timeoutMs: 2_000,
        pollIntervalMs: 25,
      }),
      err => err.code === 'execution_failed' && err.promptId === 'cc-fail',
    )
    assert.equal(runs.activeCount(), 0)
    assert.equal(runs.get('cc-fail')?.state, 'failed')

    failHistory = false
    const pendingRes = await driver.runs.submit({
      workflowId: 'w',
      workflow: SAMPLE_WF,
      slots: [],
      vars: {},
      outputDir: tmp,
      workflowHash: 'h',
      timeoutMs: 30,
      pollIntervalMs: 10,
    })
    assert.equal(pendingRes.pending, true)
    assert.equal(pendingRes.reason, 'output_timeout')
    assert.equal(runs.activeCount(), 1, 'output_timeout 绝不可误标 failed')
  })

  it('MCP danbooru_sync 写用户目录 + lookup 命中 + 默认 outputs 目录进入 DSH 相册', async () => {
    const mockHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-mcp-e2e-'))
    cleanups.push(() => fs.rmSync(mockHome, { recursive: true, force: true }))
    const pluginDir = path.join(mockHome, '.dsh-comfyui-workbench')
    const wfDir = path.join(pluginDir, 'workflows')
    fs.mkdirSync(wfDir, { recursive: true })
    fs.writeFileSync(path.join(wfDir, 'mcp_wf.json'), JSON.stringify(SAMPLE_WF))

    const comfy = await startComfyEndpoint('mcpOut', '')
    cleanups.push(() => new Promise(r => comfy.server.close(r)))

    const danbooruSrv = await startHttpServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      if (req.url?.includes('/tags.json') && req.url.includes('page=1')) {
        res.end(JSON.stringify([{ name: 'hachimi_special_artist', category: 1, post_count: 9999 }]))
      } else {
        res.end('[]')
      }
    })
    cleanups.push(() => new Promise(r => danbooruSrv.server.close(r)))

    // 1. 不传 outputDir，验证 createStandaloneRuntime 默认落入 <pluginDir>/outputs
    const rt = createStandaloneRuntime({
      pluginDir,
      overrides: {
        mode: 'local',
        baseUrl: comfy.url,
        workflowsDir: wfDir,
        autoStart: false,
        autoDetect: false,
        runWait: 'sync',
        workflowSkillGate: 'off',
      },
      env: { HOME: mockHome, USERPROFILE: mockHome },
    })
    try {
      assert.equal(rt.outputDir, path.join(pluginDir, 'outputs'))
      const runTool = rt.tools.find(t => t.name === 'comfyui_run')
      const out = await runTool.execute({ workflow: { id: 'mcp_wf' }, vars: {}, wait: true })
      assert.equal(out.ok, true)
      assert.ok(out.artifacts[0].path.startsWith(path.join(pluginDir, 'outputs')))

      // 同时在旧版单数 output/ 目录放一张历史图，验证 DSH 相册两者皆可见
      const legacyDir = path.join(pluginDir, 'output')
      fs.mkdirSync(legacyDir, { recursive: true })
      fs.writeFileSync(path.join(legacyDir, 'legacy.png'), TINY_PNG)
    } finally {
      rt.dispose()
    }

    // 2. 用临时 DSH 宿主（同 HOME、cwd 在其他空目录）启动并查 /items，两张图均应可见
    const savedHome = process.env.HOME
    const savedProfile = process.env.USERPROFILE
    process.env.HOME = mockHome
    process.env.USERPROFILE = mockHome
    const dshApp = await bootDsh({
      mode: 'local',
      autoStart: false,
      autoDetect: false,
      workflowsDir: wfDir,
    })
    try {
      const itemsRes = await (await fetch(`${dshApp.origin}/comfyui-workbench/api/items?all=1`)).json()
      assert.equal(itemsRes.ok, true)
      const names = itemsRes.items.map(i => path.basename(i.path))
      assert.ok(names.some(n => n.includes('mcpOut')), `DSH 相册应扫到 MCP 默认 outputs 产图，实际：${names.join(', ')}`)
      assert.ok(names.includes('legacy.png'), 'DSH 相册应向后兼容旧 output/ 目录')
    } finally {
      await dshApp.close()
      process.env.HOME = savedHome
      process.env.USERPROFILE = savedProfile
    }

    // 3. 通过 MCP stdio 实际执行 danbooru_sync（注入 mock fetch preload）→ 写用户目录 + danbooru_lookup 命中
    const preloadPath = path.join(mockHome, 'mock-danbooru.mjs')
    fs.writeFileSync(preloadPath, `
const origFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const s = String(url);
  if (s.includes('danbooru.donmai.us')) {
    return origFetch('${danbooruSrv.url}' + new URL(s).pathname + new URL(s).search, init);
  }
  return origFetch(url, init);
};
`)
    const cfgPath = path.join(pluginDir, 'config.json')
    fs.writeFileSync(cfgPath, JSON.stringify({ mode: 'local', baseUrl: comfy.url, autoStart: false, autoDetect: false }))

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', pathToFileURL(preloadPath).href, path.resolve('packages/mcp/dist/cli.js'), '--config', cfgPath],
      env: { ...process.env, HOME: mockHome, USERPROFILE: mockHome },
      stderr: 'pipe',
    })
    const client = new Client({ name: 'mcp-sync-e2e', version: '1.0.0' })
    await client.connect(transport)
    try {
      const syncRes = await client.callTool({
        name: 'danbooru_sync',
        arguments: { kind: 'artist', minPostCount: 100, maxTags: 10 },
      })
      const syncJson = JSON.parse(syncRes.content[0].text)
      assert.equal(syncJson.ok, true, `MCP danbooru_sync 应成功写入用户目录，实际：${JSON.stringify(syncJson)}`)
      assert.equal(syncJson.synced.artist.total, 1, JSON.stringify(syncJson))
      assert.ok(fs.existsSync(path.join(pluginDir, 'danbooru', 'artists.jsonl')))

      const lookupRes = await client.callTool({
        name: 'danbooru_lookup',
        arguments: { queries: ['hachimi_special_artist'] },
      })
      const lookupJson = JSON.parse(lookupRes.content[0].text)
      assert.equal(lookupJson.ok, true, JSON.stringify(lookupJson))
      assert.equal(lookupJson.results[0].found, true)
      assert.equal(lookupJson.results[0].tags.includes('hachimi_special_artist'), true)
    } finally {
      await client.close().catch(() => {})
    }
  })
})
