/**
 * Task 5.5：@cwb/core 裸 Node 独立运行回归验证（零 DSH / Cordis / React 运行时）。
 *
 * 验证 `@cwb/core` 不经过 `lib/**` 与任何 DSH 宿主适配层，在纯 Node 环境直接：
 * 1. `resolveDataDir()` 解析随仓 `data/` 资产目录；
 * 2. 独立实例化 `ComfyClient` + `ComfySupervisor` + `RunRegistry` + `TerminalBuffer` + `MaterialRegistry` + `createLocalDriver`；
 * 3. `createCoreTools(driver, ...)` 注册全部 11 条核心工具并保持纯 JSON Schema 声明；
 * 4. 完整执行 `comfyui_workflow(inspect)`、`comfyui_material(schema/search)`、`runDoctor` 与 `comfyui_run`（连接 Mock ComfyUI 服务完成出图落盘与 sidecar 生成）。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, test } from 'node:test'
import { listenSafe } from './helpers.mjs'

const isoHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-core-standalone-'))
process.env.USERPROFILE = isoHome
process.env.HOME = isoHome

const {
  ComfyClient,
  ComfySupervisor,
  RunRegistry,
  TerminalBuffer,
  createAtlasPack,
  createLocalDriver,
  createMaterialRegistry,
  createCoreTools,
  createStandaloneRuntime,
  resolveDataDir,
  resolveSettings,
} = await import('@cwb/core')

const { bundledAtlasPackPath, createPersonalMaterialsStore } = await import('@cwb/core/materials')

const cleanupServers = []
after(async () => {
  for (const s of cleanupServers) {
    await new Promise(resolve => s.close(() => resolve()))
  }
  fs.rmSync(isoHome, { recursive: true, force: true })
})

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de'
  + '0000000c49444154789c63f8cf00000003010100641a82a40000000049454e44ae426082',
  'hex',
)

const SAMPLE_WORKFLOW = {
  '1': {
    class_type: 'CheckpointLoaderSimple',
    inputs: { ckpt_name: 'demo.safetensors' },
  },
  '2': {
    class_type: 'CLIPTextEncode',
    inputs: { text: '1girl, solo, sunset', clip: ['1', 1] },
  },
  '3': {
    class_type: 'CLIPTextEncode',
    inputs: { text: 'bad quality', clip: ['1', 1] },
  },
  '4': {
    class_type: 'KSampler',
    inputs: {
      seed: 42,
      steps: 20,
      cfg: 7,
      sampler_name: 'euler',
      scheduler: 'normal',
      denoise: 1,
      model: ['1', 0],
      positive: ['2', 0],
      negative: ['3', 0],
      latent_image: ['5', 0],
    },
  },
  '5': {
    class_type: 'EmptyLatentImage',
    inputs: { width: 512, height: 512, batch_size: 1 },
  },
  '6': {
    class_type: 'SaveImage',
    inputs: { filename_prefix: 'standalone_test', images: ['4', 0] },
  },
}

const MOCK_OBJECT_INFO = {
  CheckpointLoaderSimple: {
    input: { required: { ckpt_name: [['demo.safetensors'], {}] } },
    output: ['MODEL', 'CLIP', 'VAE'],
    output_name: ['MODEL', 'CLIP', 'VAE'],
  },
  CLIPTextEncode: {
    input: { required: { text: ['STRING', { multiline: true }], clip: ['CLIP'] } },
    output: ['CONDITIONING'],
    output_name: ['CONDITIONING'],
  },
  KSampler: {
    input: {
      required: {
        seed: ['INT', { default: 0 }],
        steps: ['INT', { default: 20 }],
        cfg: ['FLOAT', { default: 7 }],
        sampler_name: [['euler'], {}],
        scheduler: [['normal'], {}],
        denoise: ['FLOAT', { default: 1 }],
        model: ['MODEL'],
        positive: ['CONDITIONING'],
        negative: ['CONDITIONING'],
        latent_image: ['LATENT'],
      },
    },
    output: ['LATENT'],
    output_name: ['LATENT'],
  },
  EmptyLatentImage: {
    input: { required: { width: ['INT', {}], height: ['INT', {}], batch_size: ['INT', {}] } },
    output: ['LATENT'],
    output_name: ['LATENT'],
  },
  SaveImage: {
    input: { required: { filename_prefix: ['STRING', {}], images: ['IMAGE'] } },
    output: [],
    output_name: [],
  },
}

async function startMockComfy() {
  let promptCounter = 0
  const prompts = new Map()
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method === 'GET' && url.pathname === '/system_stats') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        system: { os: process.platform, comfyui_version: '0.3.0-mock', python_version: '3.12.0' },
        devices: [{ name: 'Mock GPU', type: 'cuda', vram_total: 8_000_000_000, vram_free: 7_500_000_000 }],
      }))
      return
    }
    if (req.method === 'GET' && url.pathname === '/object_info') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(MOCK_OBJECT_INFO))
      return
    }
    if (req.method === 'GET' && url.pathname === '/queue') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ queue_running: [], queue_pending: [] }))
      return
    }
    if (req.method === 'POST' && url.pathname === '/prompt') {
      const chunks = []
      req.on('data', chunk => chunks.push(chunk))
      req.on('end', () => {
        promptCounter += 1
        const promptId = `standalone-prompt-${promptCounter}`
        prompts.set(promptId, JSON.parse(Buffer.concat(chunks).toString('utf8')))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ prompt_id: promptId, number: promptCounter }))
      })
      return
    }
    if (req.method === 'GET' && url.pathname.startsWith('/history/')) {
      const promptId = decodeURIComponent(url.pathname.slice('/history/'.length))
      if (!prompts.has(promptId)) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('{}')
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        [promptId]: {
          status: { status_str: 'success', completed: true, messages: [] },
          outputs: {
            '6': {
              images: [{ filename: 'mock_00001_.png', subfolder: '', type: 'output' }],
            },
          },
        },
      }))
      return
    }
    if (req.method === 'GET' && url.pathname === '/view') {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(TINY_PNG)
      return
    }
    res.writeHead(404)
    res.end('not found')
  })
  const port = await listenSafe(server, '127.0.0.1')
  cleanupServers.push(server)
  return `http://127.0.0.1:${port}`
}

describe('@cwb/core standalone', () => {
  test('裸 Node 下 resolveDataDir、createLocalDriver、createCoreTools、runDoctor 与出图闭环全部跑通', async () => {
    const dataDir = resolveDataDir()
    assert.ok(fs.existsSync(path.join(dataDir, 'atlas', 'pack.json')), `resolveDataDir 应定位仓库 data/：${dataDir}`)
    assert.ok(fs.existsSync(path.join(dataDir, 'poses', 'catalog.json')), `resolveDataDir 应含随仓 poses 目录：${dataDir}`)

    const baseUrl = await startMockComfy()
    const workRoot = fs.mkdtempSync(path.join(isoHome, 'workspace-'))
    const workflowsDir = path.join(workRoot, 'workflows')
    const outputDir = path.join(workRoot, 'output')
    const runtimeDataDir = path.join(workRoot, 'runtime-data')
    const uploadsDir = path.join(runtimeDataDir, 'uploads')
    fs.mkdirSync(workflowsDir, { recursive: true })
    fs.mkdirSync(outputDir, { recursive: true })
    fs.mkdirSync(uploadsDir, { recursive: true })

    const settings = resolveSettings({
      comfyUrl: baseUrl,
      outputDir,
      extraOutputDirs: [],
      runWait: 'sync',
      runWaitMaxMs: 5_000,
    })

    const terminal = new TerminalBuffer()
    const client = new ComfyClient({ baseUrl, settings })
    const supervisor = new ComfySupervisor(settings, terminal, () => {})
    const runs = new RunRegistry(path.join(runtimeDataDir, 'runs.json'))
    const materialRegistry = createMaterialRegistry()

    const atlasPack = createAtlasPack({
      dataDir: runtimeDataDir,
      origin: 'https://example.invalid',
      bundledFile: bundledAtlasPackPath(),
    })
    const personalStore = createPersonalMaterialsStore({ dir: path.join(runtimeDataDir, 'personal') })
    materialRegistry.register(atlasPack)
    materialRegistry.register(personalStore)

    const driver = createLocalDriver({
      settings,
      client,
      supervisor,
      terminal,
      runs,
      workflowsDir,
      outputDir,
      uploadsDir,
      materialRegistry,
      resolveHostDirs: () => ({ workspaces: [workRoot], cwd: workRoot }),
      assertWritable: dir => {
        assert.ok(path.resolve(dir).startsWith(path.resolve(workRoot)), `拒绝写入非沙盒目录: ${dir}`)
      },
      resolveOutputDirFor: () => outputDir,
    })

    const imported = await driver.workflows.importValue(SAMPLE_WORKFLOW, {
      name: 'txt2img-standalone',
      overwrite: true,
    })
    driver.workflows.updateMeta(imported.workflowId, {
      name: 'Standalone Txt2Img',
      description: 'Standalone bare-node verification workflow',
    })

    assert.deepEqual(driver.capabilities, {
      graphEdit: true,
      localService: true,
      wsPreview: true,
      workflowBundle: true,
      objectInfo: true,
    })

    const tools = createCoreTools(driver, {
      client,
      workflowsDir,
      outputDir,
      dataDir: runtimeDataDir,
      materialRegistry,
      runWait: () => 'sync',
      runWaitMaxMs: 5_000,
    })

    assert.equal(tools.length, 12, '不含可选旧库依赖时应返回 12 条核心工具（含 comfyui_doctor）')
    for (const tool of tools) {
      assert.equal(typeof tool.name, 'string')
      assert.equal(typeof tool.execute, 'function')
      assert.ok(tool.parameters && typeof tool.parameters === 'object')
      assert.equal('output' in tool, false, `${tool.name} 不应包含 DSH 专属 output.render`)
    }

    const byName = new Map(tools.map(t => [t.name, t]))

    // 1. comfyui_workflow inspect
    const inspectRes = await byName.get('comfyui_workflow').execute({
      workflowId: 'txt2img-standalone',
    })
    assert.equal(inspectRes.ok, true)
    assert.equal(inspectRes.workflowId, 'txt2img-standalone')
    assert.ok(Array.isArray(inspectRes.inputs) && inspectRes.inputs.some(slot => slot.name === 'prompt'), 'IO 反推应识别出 prompt 槽位')

    // 2. comfyui_material schema + search
    const schemaRes = await byName.get('comfyui_material').execute({ action: 'schema' })
    assert.equal(schemaRes.ok, true)
    assert.equal(schemaRes.schema, 'cwb-material-pack/v1')
    assert.ok(schemaRes.packs.some(p => p.id === 'atlas' && p.count > 0), 'atlas 素材库应已加载')

    const searchRes = await byName.get('comfyui_material').execute({
      action: 'search',
      pack: 'atlas',
      query: '长发',
      limit: 5,
    })
    assert.equal(searchRes.ok, true)
    assert.ok(searchRes.items.length > 0, '应在裸 Node 中检索到中文素材词条')

    // 3. driver.nodes.doctor 连接 Mock ComfyUI
    const doctorReport = await driver.nodes.doctor()
    assert.equal(doctorReport.ok, true)
    assert.ok(doctorReport.items.some(item => item.id === 'service' && item.level === 'ok'), 'doctor 应确认服务在线')
    assert.ok(doctorReport.items.some(item => item.id === 'models' && item.level === 'ok'), 'doctor 应确认模型齐备')

    // 4. comfyui_run 同步跑完 Mock ComfyUI 并落盘 PNG + sidecar（验证宿主无关 ToolExecContext 回调）
    let delivered = []
    const runRes = await byName.get('comfyui_run').execute({
      workflow: { id: 'txt2img-standalone' },
      inputs: { prompt: '1girl, blue sky, solo' },
      wait: true,
    }, {
      sessionDir: workRoot,
      onDeliverables: files => { delivered = [...files] },
    })

    assert.equal(runRes.ok, true, `comfyui_run 应成功，实际：${JSON.stringify(runRes)}`)
    assert.ok(Array.isArray(runRes.artifacts) && runRes.artifacts.length === 1, '应落盘 1 张生成图')
    const outFile = runRes.artifacts[0].path
    assert.ok(fs.existsSync(outFile), `输出文件应真实存在：${outFile}`)
    assert.ok(fs.existsSync(`${outFile}.json`), `sidecar 应随图落盘：${outFile}.json`)
    assert.equal(delivered.length, 1, 'onDeliverables 应收到 1 条交付物路径')
    assert.equal(delivered[0].path, outFile)

    // 静态断言：packages/core/src/tools/ 彻底去 DSH 化（不含 ToolBlock / output.render / ToolRunCard）
    const toolsDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'packages', 'core', 'src', 'tools')
    const walkTs = (dir) => {
      const files = []
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) files.push(...walkTs(full))
        else if (entry.name.endsWith('.ts')) files.push(full)
      }
      return files
    }
    for (const file of walkTs(toolsDir)) {
      const text = fs.readFileSync(file, 'utf8')
      assert.doesNotMatch(text, /\bToolBlock\b|\boutput\.render\b|\bToolRunCard\b/, `${file} 不应再出现 DSH 专属工具概念`)
    }
  })

  test('createStandaloneRuntime 零宿主一步装配全套 15 工具并跑通 comfyui_doctor + dispose', async () => {
    const baseUrl = await startMockComfy()
    const pluginDir = fs.mkdtempSync(path.join(isoHome, 'standalone-rt-'))
    const wfDir = path.join(pluginDir, 'workflows')
    const outDir = path.join(pluginDir, 'output')
    const runtime = createStandaloneRuntime({
      pluginDir,
      dataDir: resolveDataDir(),
      roots: [outDir],
      overrides: {
        mode: 'local',
        baseUrl,
        workflowsDir: wfDir,
        outputDir: outDir,
        autoStart: false,
        autoDetect: false,
      },
      env: {},
    })

    try {
      assert.equal(runtime.tools.length, 15, `应一次装配全套 15 个工具，实际 ${runtime.tools.length}: ${runtime.tools.map(t => t.name).join(', ')}`)
      const byName = new Map(runtime.tools.map(t => [t.name, t]))

      const docCheck = await byName.get('comfyui_doctor').execute({ action: 'check', refresh: true })
      assert.equal(docCheck.ok, true)
      assert.equal(docCheck.mode, 'local')
      assert.equal(docCheck.capabilities.localService, true)

      const docDiscover = await byName.get('comfyui_doctor').execute({ action: 'discover' })
      assert.equal(docDiscover.ok, true)
      assert.ok(Array.isArray(docDiscover.probedEndpoints))

      const docBootstrap = await byName.get('comfyui_doctor').execute({ action: 'bootstrap', kinds: ['txt2img'] })
      assert.equal(docBootstrap.ok, true)
      assert.ok(Array.isArray(docBootstrap.created))

      const matRes = await byName.get('comfyui_material').execute({ action: 'search', query: '长发', limit: 3 })
      assert.equal(matRes.ok, true)
      assert.ok(matRes.items.length > 0)
    } finally {
      runtime.dispose()
      fs.rmSync(pluginDir, { recursive: true, force: true })
    }
  })

  test('createStandaloneRuntime 支持 toggles 优先级（overrides > 磁盘 settings.json）与自定义 personalMaterialStore 注入', async () => {
    const baseUrl = await startMockComfy()
    const pluginDir = fs.mkdtempSync(path.join(isoHome, 'standalone-ext-'))
    const wfDir = path.join(pluginDir, 'workflows')
    const outDir = path.join(pluginDir, 'output')
    // 预置一个残留的 settings.json（runWait=async），验证显式 overrides.runWait='sync' 不被其静默覆盖
    fs.writeFileSync(path.join(pluginDir, 'settings.json'), JSON.stringify({ runWait: 'async', progressStream: false }), 'utf8')

    // 构造内存版自定义 personalMaterialStore（模拟 PostgreSQL/SQLite 宿主）
    const customEntries = []
    const customStore = {
      id: 'personal',
      name: 'Custom DB Personal',
      version: '1.0.0',
      kind: 'personal',
      writable: true,
      roles: ['character', 'prompt', 'other'],
      stats: () => ({ id: 'personal', name: 'Custom DB Personal', kind: 'personal', writable: true, count: customEntries.length, collections: 0 }),
      search: q => {
        const needle = (q?.query ?? '').toLowerCase()
        const hits = customEntries.filter(e => needle === '' || e.name.toLowerCase().includes(needle))
        return { total: hits.length, items: hits }
      },
      getEntry: id => customEntries.find(e => e.id === id),
      listCollections: () => [],
      fetchImage: async () => undefined,
      materialize: async () => undefined,
      createEntry: input => {
        const created = {
          id: `db-${customEntries.length + 1}`,
          ref: `personal:db-${customEntries.length + 1}`,
          packId: 'personal',
          packName: 'Custom DB Personal',
          name: input.name,
          role: input.role ?? 'other',
          taxonomy: input.taxonomy ?? [],
          tags: input.tags ?? [],
          prompt: input.prompt,
          media: [],
          updatedAt: new Date().toISOString(),
        }
        customEntries.push(created)
        return created
      },
      updateEntry: () => { throw new Error('not used') },
      deleteEntry: () => false,
      saveCollection: input => ({ id: 'c1', name: input.name, refs: input.refs ?? [], updatedAt: new Date().toISOString() }),
      removeCollection: () => false,
      exportZip: () => Buffer.alloc(0),
      importZip: async () => ({ added: 0, updated: 0, skipped: 0, collections: 0, warnings: [] }),
    }

    const runtime = createStandaloneRuntime({
      pluginDir,
      dataDir: resolveDataDir(),
      roots: [outDir],
      personalMaterialStore: customStore,
      overrides: {
        mode: 'local',
        baseUrl,
        workflowsDir: wfDir,
        outputDir: outDir,
        autoStart: false,
        autoDetect: false,
        runWait: 'sync',
      },
      env: {},
    })

    try {
      // 1. 验证显式 overrides.runWait='sync' 胜过残留 settings.json 的 runWait='async'
      await runtime.driver.workflows.importValue(SAMPLE_WORKFLOW, { name: 'wf-override-sync', overwrite: true })
      const byName = new Map(runtime.tools.map(t => [t.name, t]))
      const runRes = await byName.get('comfyui_run').execute({ workflow: { id: 'wf-override-sync' } })
      assert.equal(runRes.ok, true, JSON.stringify(runRes))
      assert.equal('pending' in runRes, false, '显式 overrides.runWait=sync 不应被磁盘残留 settings.json 覆盖成 async')
      assert.ok(Array.isArray(runRes.artifacts) && runRes.artifacts.length === 1)

      // 2. 验证 personalMaterialStore 注入：写工具 comfyui_material 与 materialRegistry 读共用同一自定义 store，不落本地 JSON
      const created = await byName.get('comfyui_material').execute({
        action: 'create',
        name: 'DB 赛博猫娘',
        role: 'character',
        prompt: 'cyberpunk catgirl',
      })
      assert.equal(created.ok, true, JSON.stringify(created))
      assert.equal(customEntries.length, 1, 'comfyui_material 写入应直接命中注入的 personalMaterialStore')
      const found = runtime.materialRegistry.search({ pack: 'personal', query: '赛博猫娘' })
      assert.equal(found.total, 1, 'materialRegistry 检索应与写入共享同一 store')
      assert.equal(fs.existsSync(path.join(pluginDir, 'personal-materials', 'entries.json')), false, '注入自定义 store 时不应在磁盘建立默认本地 JSON 库')
    } finally {
      runtime.dispose()
      fs.rmSync(pluginDir, { recursive: true, force: true })
    }
  })
})
