import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createStandaloneRuntime } from '@cwb/core'
import { startHttpMcpServer } from '../packages/mcp/dist/cli.js'

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de'
  + '0000000c49444154789c63f8cf00000003010100641a82a40000000049454e44ae426082',
  'hex',
)

const SAMPLE_WORKFLOW = {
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
  '5': { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: 'mcp' } },
}

const MOCK_OBJECT_INFO = {
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [['demo.safetensors'], {}] } }, output: ['MODEL', 'CLIP', 'VAE'] },
  CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }], clip: ['CLIP'] } }, output: ['CONDITIONING'] },
  EmptyLatentImage: { input: { required: { width: ['INT', {}], height: ['INT', {}], batch_size: ['INT', {}] } }, output: ['LATENT'] },
  KSampler: {
    input: {
      required: {
        seed: ['INT', {}],
        steps: ['INT', {}],
        cfg: ['FLOAT', {}],
        sampler_name: [['euler'], {}],
        scheduler: [['normal'], {}],
        denoise: ['FLOAT', {}],
      },
    },
    output: ['LATENT'],
  },
  SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING', {}] } }, output_node: true },
}

function startMockComfy() {
  return new Promise(resolve => {
    let seq = 0
    const server = http.createServer(async (req, res) => {
      if (req.url === '/system_stats') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ system: { os: 'win32' }, devices: [{ name: 'Mock', vram_total: 8e9 }] }))
        return
      }
      if (req.url === '/object_info') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(MOCK_OBJECT_INFO))
        return
      }
      if (req.url === '/queue') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ queue_running: [], queue_pending: [] }))
        return
      }
      if (req.method === 'POST' && req.url === '/prompt') {
        seq += 1
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ prompt_id: `mcp-p-${seq}`, node_errors: {} }))
        return
      }
      if (req.url?.startsWith('/history/')) {
        const pid = decodeURIComponent(req.url.slice('/history/'.length))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          [pid]: {
            status: { status_str: 'success', completed: true },
            outputs: { '5': { images: [{ filename: 'mcp_out.png', subfolder: '', type: 'output' }] } },
          },
        }))
        return
      }
      if (req.url?.startsWith('/view')) {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(TINY_PNG)
        return
      }
      res.writeHead(404).end()
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, url: `http://127.0.0.1:${addr.port}` })
    })
  })
}

it('MCP Registry 元数据：server.json 与 npm 包 mcpName/version 对齐', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const server = JSON.parse(fs.readFileSync(path.join(root, 'server.json'), 'utf8'))
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'packages', 'mcp', 'package.json'), 'utf8'))
  assert.equal(server.name, pkg.mcpName)
  assert.equal(server.version, pkg.version)
  assert.equal(server.packages?.[0]?.identifier, pkg.name)
  assert.equal(server.packages?.[0]?.registryType, 'npm')
  assert.equal(server.packages?.[0]?.version, pkg.version)
  assert.equal(server.packages?.[0]?.transport?.type, 'stdio')
  assert.ok(server.description.length <= 100, 'MCP Registry 的 description 上限为 100 字符')
})

describe('B3: comfyui-workbench-mcp 协议端到端验证', () => {
  const cleanups = []

  after(async () => {
    for (const fn of cleanups.reverse()) await fn()
  })

  it('stdio 子进程握手、15 工具 JSON Schema、Resources、Skill 门禁拦截与放行', async () => {
    const comfy = await startMockComfy()
    cleanups.push(() => new Promise(res => comfy.server.close(res)))

    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-mcp-stdio-'))
    cleanups.push(() => fs.rmSync(tmpHome, { recursive: true, force: true }))

    const pluginDir = path.join(tmpHome, '.dsh-comfyui-workbench')
    const wfDir = path.join(pluginDir, 'workflows')
    const outDir = path.join(pluginDir, 'output')
    fs.mkdirSync(wfDir, { recursive: true })
    fs.mkdirSync(outDir, { recursive: true })

    fs.writeFileSync(path.join(wfDir, 'skill_demo.json'), JSON.stringify(SAMPLE_WORKFLOW))
    fs.writeFileSync(path.join(wfDir, 'skill_demo.skill.md'), '# 专属约束\n- 提示词务必包含 1girl\n')

    const configPath = path.join(pluginDir, 'config.json')
    fs.writeFileSync(configPath, JSON.stringify({
      mode: 'local',
      baseUrl: comfy.url,
      workflowsDir: wfDir,
      outputDir: outDir,
      roots: [outDir],
      runWait: 'sync',
      autoStart: false,
      autoDetect: false,
    }))

    const cliPath = path.resolve('packages/mcp/dist/cli.js')
    const stderrChunks = []
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliPath, '--config', configPath],
      env: {
        ...process.env,
        HOME: tmpHome,
        USERPROFILE: tmpHome,
      },
      stderr: 'pipe',
    })
    transport.stderr?.on('data', chunk => stderrChunks.push(chunk.toString('utf8')))

    const transportErrors = []
    const client = new Client({ name: 'test-mcp-client', version: '1.0.0' })
    client.onerror = err => transportErrors.push(err)

    await client.connect(transport)
    cleanups.push(() => client.close().catch(() => {}))

    assert.equal(transportErrors.length, 0, `stdio stdout 不应有协议外杂音: ${transportErrors.map(String).join('; ')}`)

    // 1. tools/list 含全部 15 个工具
    const { tools } = await client.listTools()
    assert.equal(tools.length, 15, `预期 15 个工具，实际 ${tools.length}: ${tools.map(t => t.name).join(', ')}`)
    for (const tool of tools) {
      assert.equal(tool.inputSchema?.type, 'object', `${tool.name} inputSchema 应合法`)
    }

    // 2. resources/list & resources/read
    const { resources } = await client.listResources()
    assert.ok(resources.some(r => r.uri === 'cwb://skill/workbench'))
    assert.ok(resources.some(r => r.uri === 'cwb://workflow/skill_demo/skill'))

    const wbSkill = await client.readResource({ uri: 'cwb://skill/workbench' })
    assert.ok(wbSkill.contents[0].text.includes('ComfyUI'))
    const wfSkill = await client.readResource({ uri: 'cwb://workflow/skill_demo/skill' })
    assert.ok(wfSkill.contents[0].text.includes('1girl'))

    // 3. comfyui_doctor
    const docRes = await client.callTool({ name: 'comfyui_doctor', arguments: { action: 'check' } })
    const docJson = JSON.parse(docRes.content[0].text)
    assert.equal(docJson.ok, true)
    assert.equal(docJson.mode, 'local')

    // 4. Skill 门禁：未读 Skill 直接 run 被拦截 → 读后放行
    const blockedRes = await client.callTool({
      name: 'comfyui_run',
      arguments: { workflow: { id: 'skill_demo' }, vars: { prompt: '1girl, garden' }, wait: true },
    })
    const blockedJson = JSON.parse(blockedRes.content[0].text)
    assert.equal(blockedJson.ok, false)
    assert.equal(blockedJson.code, 'workflow_skill_unread')

    const inspectRes = await client.callTool({
      name: 'comfyui_workflow',
      arguments: { workflowId: 'skill_demo', section: 'skill' },
    })
    const inspectJson = JSON.parse(inspectRes.content[0].text)
    assert.equal(inspectJson.ok, true)
    assert.ok(typeof inspectJson.skillAck === 'string' && inspectJson.skillAck.length > 0)

    const allowedRes = await client.callTool({
      name: 'comfyui_run',
      arguments: {
        workflow: { id: 'skill_demo', skillAck: inspectJson.skillAck },
        vars: { prompt: '1girl, garden' },
        wait: true,
      },
    })
    const allowedJson = JSON.parse(allowedRes.content[0].text)
    assert.equal(allowedJson.ok, true)
    assert.equal(allowedJson.artifacts.length, 1)
    assert.ok(fs.existsSync(allowedJson.artifacts[0].path))
  })

  it('Streamable HTTP 鉴权拦截（无 token 401、错 Origin 403、带 token 200）', async () => {
    const comfy = await startMockComfy()
    cleanups.push(() => new Promise(res => comfy.server.close(res)))

    const pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-mcp-http-'))
    cleanups.push(() => fs.rmSync(pluginDir, { recursive: true, force: true }))
    const outDir = path.join(pluginDir, 'output')

    const runtime = createStandaloneRuntime({
      pluginDir,
      roots: [outDir],
      overrides: {
        mode: 'local',
        baseUrl: comfy.url,
        outputDir: outDir,
        autoStart: false,
        autoDetect: false,
      },
      env: {},
    })
    cleanups.push(() => runtime.dispose())

    const srv = await startHttpMcpServer(runtime, {
      host: '127.0.0.1',
      port: 0,
      token: 'secret-mcp-token',
    })
    cleanups.push(() => srv.close())

    // 无 token -> 401
    const unauth = await fetch(srv.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    })
    assert.equal(unauth.status, 401)

    // 非法 Origin -> 403
    const badOrigin = await fetch(srv.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.com',
        Authorization: 'Bearer secret-mcp-token',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    })
    assert.equal(badOrigin.status, 403)

    // 带合法 Bearer token -> 200 并跑通 listTools + callTool
    const httpTransport = new StreamableHTTPClientTransport(new URL(srv.url), {
      requestInit: {
        headers: {
          Authorization: 'Bearer secret-mcp-token',
        },
      },
    })
    const httpClient = new Client({ name: 'test-http-client', version: '1.0.0' })
    await httpClient.connect(httpTransport)
    cleanups.push(() => httpClient.close().catch(() => {}))

    const { tools } = await httpClient.listTools()
    assert.equal(tools.length, 15)
    const docRes = await httpClient.callTool({ name: 'comfyui_doctor', arguments: { action: 'check' } })
    const docJson = JSON.parse(docRes.content[0].text)
    assert.equal(docJson.ok, true)
  })
})
