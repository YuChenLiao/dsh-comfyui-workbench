/**
 * Phase 4 跨驱动通用契约测试套（Task 4.1 & Task 4.2）：
 *
 * 1. 验证 `resolveSettings` 的 `mode` / `remote` 配置归一化与 `createWorkbenchDriver` 模式路由；
 * 2. 提取可复用的跨驱动通用契约测试套 `runWorkbenchDriverContractSuite`，针对同一组契约用例验证：
 *    - 独立构建的 `createLocalDriver(...)`
 *    - 经 `applyAll(ctx, config)` 全量装配后挂载了 5 面板与 14 工具委托的 `rt.driver`
 *    - HTTP 控制面（`/workflows/*`, `/doctor`, `/free`, `/interrupt`, `/materials/*`, `/terminal`, `/items`, `/trash*`）收敛一致性。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, test } from 'node:test'
import { listenSafe } from './helpers.mjs'

const isoHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-driver-home-'))
process.env.USERPROFILE = isoHome
process.env.HOME = isoHome

const {
  applyAll,
  ComfyClient,
  ComfySupervisor,
  createLocalDriver,
  createMaterialRegistry,
  createPersonalMaterialsStore,
  createWorkbenchDriver,
  markTestContext,
  release,
  resolveSettings,
  RunRegistry,
  TerminalBuffer,
} = await import('../lib/index.js')

const cleanupDirs = [isoHome]
const cleanupServers = []
after(async () => {
  for (const s of cleanupServers) {
    await new Promise(resolve => s.close(() => resolve()))
  }
  for (const dir of cleanupDirs) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// 1x1 合法 PNG（Magic bytes + IHDR + IDAT + IEND），用于产物拉取与个人库创建契约校验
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
    inputs: { text: '1girl, smile', clip: ['1', 1] },
  },
  '3': {
    class_type: 'KSampler',
    inputs: {
      model: ['1', 0],
      positive: ['2', 0],
      negative: ['2', 0],
      latent_image: ['4', 0],
      seed: 42,
      steps: 20,
      cfg: 7,
      sampler_name: 'euler',
      scheduler: 'normal',
      denoise: 1,
    },
  },
  '4': {
    class_type: 'EmptyLatentImage',
    inputs: { width: 512, height: 512, batch_size: 1 },
  },
  '5': {
    class_type: 'SaveImage',
    inputs: { images: ['3', 0], filename_prefix: 'driver_test' },
  },
}

const FAKE_OBJECT_INFO = {
  CheckpointLoaderSimple: {
    input: { required: { ckpt_name: [['demo.safetensors', 'alt.safetensors'], {}] } },
    output: ['MODEL', 'CLIP', 'VAE'],
    display_name: 'Load Checkpoint',
  },
  CLIPTextEncode: {
    input: { required: { text: ['STRING', { multiline: true }], clip: ['CLIP'] } },
    output: ['CONDITIONING'],
  },
  KSampler: {
    input: {
      required: {
        seed: ['INT', { default: 0, min: 0, max: 999999, step: 1 }],
        steps: ['INT', { default: 20, min: 1, max: 100, step: 1 }],
        cfg: ['FLOAT', { default: 7, min: 1, max: 20, step: 0.5 }],
        sampler_name: [['euler', 'dpmpp_2m'], {}],
        scheduler: [['normal', 'karras'], {}],
        denoise: ['FLOAT', { default: 1, min: 0, max: 1, step: 0.05 }],
      },
    },
    output: ['LATENT'],
  },
  EmptyLatentImage: {
    input: {
      required: {
        width: ['INT', { default: 512, min: 64, max: 2048, step: 64 }],
        height: ['INT', { default: 512, min: 64, max: 2048, step: 64 }],
      },
    },
    output: ['LATENT'],
  },
  SaveImage: {
    input: { required: { images: ['IMAGE'], filename_prefix: ['STRING', { default: 'ComfyUI' }] } },
    output_node: true,
  },
}

async function startFakeComfyServer() {
  let interruptCalled = 0
  let freeCalled = 0
  const history = {}
  let promptSeq = 0

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const json = (status, data) => {
      const body = JSON.stringify(data)
      res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) })
      res.end(body)
    }

    if (req.method === 'GET' && url.pathname === '/system_stats') {
      json(200, {
        system: { os: 'win32', comfyui_version: '0.3.0' },
        devices: [{ name: 'Mock GPU', vram_total: 16e9, vram_free: 12e9 }],
      })
      return
    }
    if (req.method === 'GET' && url.pathname === '/object_info') {
      json(200, FAKE_OBJECT_INFO)
      return
    }
    if (req.method === 'GET' && url.pathname === '/queue') {
      json(200, { queue_running: [], queue_pending: [] })
      return
    }
    if (req.method === 'POST' && url.pathname === '/prompt') {
      promptSeq += 1
      const pid = `pid-${promptSeq}`
      history[pid] = {
        prompt: [promptSeq, pid, {}],
        status: { completed: true, status_str: 'success' },
        outputs: {
          '5': {
            images: [{ filename: `out_${promptSeq}.png`, subfolder: '', type: 'output' }],
          },
        },
      }
      json(200, { prompt_id: pid, number: promptSeq, node_errors: {} })
      return
    }
    if (req.method === 'GET' && url.pathname.startsWith('/history/')) {
      const pid = decodeURIComponent(url.pathname.slice('/history/'.length))
      const entry = history[pid]
      json(200, entry ? { [pid]: entry } : {})
      return
    }
    if (req.method === 'GET' && url.pathname === '/view') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': TINY_PNG.length })
      res.end(TINY_PNG)
      return
    }
    if (req.method === 'POST' && url.pathname === '/interrupt') {
      interruptCalled += 1
      json(200, { ok: true })
      return
    }
    if (req.method === 'POST' && url.pathname === '/free') {
      freeCalled += 1
      json(200, { ok: true })
      return
    }
    res.writeHead(404).end()
  })

  const port = await listenSafe(server)
  cleanupServers.push(server)
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    stats: () => ({ interruptCalled, freeCalled }),
  }
}

function makeTempDirs(prefix) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  cleanupDirs.push(base)
  const workflowsDir = path.join(base, 'workflows')
  const outputDir = path.join(base, 'output')
  const uploadsDir = path.join(base, 'uploads')
  const personalDir = path.join(base, 'personal')
  for (const dir of [workflowsDir, outputDir, uploadsDir, personalDir]) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return { base, workflowsDir, outputDir, uploadsDir, personalDir }
}

/**
 * 通用跨驱动契约测试套：任何实现 `WorkbenchDriver` 的驱动（LocalDriver / 未来的 RemoteDriver）
 * 都应通过全部 5 组领域方法断言。
 */
export function runWorkbenchDriverContractSuite(suiteName, createHarness) {
  describe(`WorkbenchDriver Contract Suite: ${suiteName}`, () => {
    test('workflows: importValue / list / get / inspect / updateMeta / updateSchema / updateWorkflow / audit / bootstrap / remove', async () => {
      const harness = await createHarness()
      try {
        const { driver } = harness
        const imported = await driver.workflows.importValue(SAMPLE_WORKFLOW, { name: 'contract_wf', fetchObjectInfo: false })
        assert.equal(imported.workflowId, 'contract_wf')
        assert.equal(imported.overwritten, false)
        assert.equal(imported.convertedFromUi, false)

        const listRes = await driver.workflows.list({ refresh: true })
        assert.ok(listRes.entries.some(e => e.id === 'contract_wf'))
        assert.ok(listRes.available?.has('demo.safetensors'))

        const entry = driver.workflows.get('contract_wf')
        assert.ok(entry !== undefined)
        const inspected = await driver.workflows.inspect('contract_wf', { refresh: true })
        assert.ok(inspected !== undefined)
        assert.deepEqual(inspected.missingNodes, [])
        assert.deepEqual(inspected.missingModels, [])
        assert.ok(inspected.surface.inputs.some(slot => slot.type === 'number'))

        const nextMeta = driver.workflows.updateMeta('contract_wf', { title: '契约测试模板', description: '用于验证 driver' }, { updatedBy: 'agent' })
        assert.equal(nextMeta.title, '契约测试模板')

        assert.throws(() => {
          driver.workflows.updateSchema('contract_wf', { title: 'x' }, 'bad_hash')
        }, /hash_mismatch/)
        const schemaOut = driver.workflows.updateSchema('contract_wf', {
          title: 'Schema Title',
          vars: [{ name: 'seed', bind: '3.inputs.seed', label: '种子' }],
        }, inspected.surface.workflowHash)
        assert.equal(schemaOut.schema.title, 'Schema Title')

        const modified = structuredClone(SAMPLE_WORKFLOW)
        modified['3'].inputs.steps = 25
        const wfUpdated = driver.workflows.updateWorkflow('contract_wf', modified, inspected.surface.workflowHash)
        assert.ok(wfUpdated.workflowHash.length > 8)

        const audit = await driver.workflows.audit({ refresh: true })
        assert.equal(audit.ok, true)
        assert.ok(audit.total >= 1)

        const boot = await driver.workflows.bootstrap({ kinds: ['txt2img'] })
        assert.ok(Array.isArray(boot.created) && Array.isArray(boot.skipped))

        assert.equal(driver.workflows.remove('contract_wf'), true)
        assert.equal(driver.workflows.get('contract_wf'), undefined)
      } finally {
        await harness.dispose()
      }
    })

    test('runs: submit / list / get / activeCount / assertWritable / resolveOutputDir / interrupt / free', async () => {
      const harness = await createHarness()
      try {
        const { driver, outputDir, server } = harness
        const imported = await driver.workflows.importValue(SAMPLE_WORKFLOW, { name: 'run_wf', fetchObjectInfo: false })
        const entry = driver.workflows.get(imported.workflowId)
        assert.ok(entry !== undefined)

        assert.equal(driver.runs.resolveOutputDir(undefined), outputDir)
        assert.doesNotThrow(() => driver.runs.assertWritable(outputDir))
        assert.throws(() => driver.runs.assertWritable(path.join(os.tmpdir(), 'outside-root-forbidden')))

        const outcome = await driver.runs.submit({
          workflowId: imported.workflowId,
          workflow: entry.workflow,
          slots: entry.surface.inputs,
          vars: { prompt: 'driver contract run' },
          outputDir,
          workflowHash: entry.surface.workflowHash,
          timeoutMs: 10_000,
          pollIntervalMs: 25,
        })
        assert.equal('pending' in outcome, false)
        assert.ok('artifacts' in outcome && outcome.artifacts.length === 1)
        assert.ok(fs.existsSync(outcome.artifacts[0].path))

        const rec = driver.runs.get(outcome.promptId)
        assert.ok(rec !== undefined && rec.state === 'done')
        assert.ok(driver.runs.list({ limit: 5 }).some(r => r.promptId === outcome.promptId))
        assert.equal(typeof driver.runs.activeCount(), 'number')

        assert.equal(await driver.runs.interrupt(), true)
        await driver.runs.free()
        assert.equal(server.stats().interruptCalled, 1)
        assert.equal(server.stats().freeCalled, 1)
      } finally {
        await harness.dispose()
      }
    })

    test('assets: roots / isAuthorizedPath / listItems / getMeta / deleteAsset / listTrash / restoreTrash / emptyTrash', async () => {
      const harness = await createHarness()
      try {
        const { driver, outputDir } = harness
        const roots = driver.assets.roots()
        assert.ok(roots.length >= 1)
        const imgPath = path.join(outputDir, 'sample.png')
        fs.writeFileSync(imgPath, TINY_PNG)
        fs.writeFileSync(`${imgPath}.json`, JSON.stringify({ workflowId: 'w1', comfy: { promptId: 'p1' }, generated: true }))

        assert.equal(driver.assets.isAuthorizedPath(imgPath), true)
        assert.equal(driver.assets.isAuthorizedPath(path.join(os.tmpdir(), 'unauthorized.png')), false)

        const listed = driver.assets.listItems({ all: true })
        assert.equal(listed.ok, true)
        const meta = driver.assets.getMeta(imgPath)
        assert.ok(meta !== undefined)

        const delRes = driver.assets.deleteAsset(imgPath, true)
        assert.ok(delRes.trashed)
        const trashList = driver.assets.listTrash()
        assert.equal(trashList.ok, true)
        assert.ok(Array.isArray(trashList.entries) && trashList.entries.length === 1)

        const restored = driver.assets.restoreTrash(delRes.trashed)
        assert.equal(restored.ok, true)
        assert.ok(fs.existsSync(restored.restored))

        const rebuilt = driver.assets.rebuildIndex()
        assert.equal(rebuilt.ok, true)
        const emptied = driver.assets.emptyTrash()
        assert.equal(typeof emptied.removed, 'number')
      } finally {
        await harness.dispose()
      }
    })

    test('materials: schema / listPacks / personal CRUD & collections / search & fetch', async () => {
      const harness = await createHarness()
      try {
        const { driver } = harness
        const schema = driver.materials.schema()
        assert.equal(schema.schema, 'cwb-material-pack/v1')
        assert.ok(Array.isArray(driver.materials.listPacks()))

        const personal = driver.materials.personal()
        assert.ok(personal !== undefined)
        const created = personal.createEntry({
          id: 'driver_oc',
          role: 'character',
          name: '驱动测试角色',
          prompt: 'silver hair, blue eyes',
          tags: ['oc', 'driver'],
          images: [{ slot: 'main', label: '主图', buffer: TINY_PNG }],
        })
        assert.equal(created.ref, 'personal:driver_oc')

        const found = driver.materials.search({ pack: 'personal', query: '驱动测试' })
        assert.ok(found.items.some(item => item.ref === 'personal:driver_oc'))
        const entry = driver.materials.getEntry('personal:driver_oc')
        assert.ok(entry !== undefined)

        const col = personal.upsertCollection({ name: '测试组合', refs: ['personal:driver_oc'] })
        assert.ok(driver.materials.listCollections({ pack: 'personal' }).items.some(c => c.id === col.id))

        const mat = await driver.materials.materialize('personal:driver_oc', 'main', 'full')
        assert.ok(fs.existsSync(mat.file))
        const img = await driver.materials.fetchImage('personal:driver_oc', 'main', 'full')
        assert.equal(img.mediaType, 'image/png')

        assert.equal(personal.deleteCollection(col.id), true)
        assert.equal(personal.deleteEntry('driver_oc'), true)
      } finally {
        await harness.dispose()
      }
    })

    test('nodes: baseUrl / status / objectInfo / systemStats / queue / doctor / terminal', async () => {
      const harness = await createHarness()
      try {
        const { driver, server } = harness
        assert.equal(driver.nodes.baseUrl(), server.baseUrl)
        const status = driver.nodes.status()
        assert.equal(status.baseUrl, server.baseUrl)

        const info = await driver.nodes.objectInfo(true)
        assert.ok('KSampler' in info)
        const stats = await driver.nodes.systemStats({ skipEnsure: true })
        assert.ok(stats !== null && typeof stats === 'object')
        const q = await driver.nodes.queue()
        assert.ok(Array.isArray(q.running) && Array.isArray(q.pending))

        const doc = await driver.nodes.doctor({ refresh: true })
        assert.equal(doc.ok, true)

        const slice0 = driver.nodes.terminalSince(0)
        assert.ok(Array.isArray(slice0.lines))
        driver.nodes.clearTerminal()
      } finally {
        await harness.dispose()
      }
    })
  })
}

test('settings mode/remote 归一化与 createWorkbenchDriver 模式分派', () => {
  const localCfg = resolveSettings({}, {})
  assert.equal(localCfg.mode, 'local')
  assert.deepEqual(localCfg.remote, { endpoint: '', apiKey: '' })

  const remoteCfg = resolveSettings({
    mode: 'remote',
    remote: { endpoint: 'http://127.0.0.1:8090///', apiKey: 'token-123' },
  }, {})
  assert.equal(remoteCfg.mode, 'remote')
  assert.deepEqual(remoteCfg.remote, { endpoint: 'http://127.0.0.1:8090', apiKey: 'token-123' })

  const dirs = makeTempDirs('cwb-mode-')
  const terminal = new TerminalBuffer(100)
  const supervisor = new ComfySupervisor({
    baseUrl: 'http://127.0.0.1:8188',
    autoDetect: false,
    autoStart: false,
    onOutput: (s, t) => terminal.push(s, t),
  })
  const client = new ComfyClient({ baseUrl: () => supervisor.status().baseUrl })
  const runs = new RunRegistry(dirs.outputDir)
  assert.throws(() => createWorkbenchDriver({
    settings: remoteCfg,
    client,
    supervisor,
    terminal,
    runs,
    workflowsDir: dirs.workflowsDir,
    outputDir: dirs.outputDir,
    uploadsDir: dirs.uploadsDir,
    materialRegistry: createMaterialRegistry(),
    assertWritable: () => {},
  }), /RemoteDriver/)
  const badCloud = resolveSettings({ mode: 'cloud', cloud: { provider: 'comfy-cloud', endpoint: '' } }, {})
  assert.throws(() => createWorkbenchDriver({
    settings: badCloud,
    runs,
    workflowsDir: dirs.workflowsDir,
    outputDir: dirs.outputDir,
    uploadsDir: dirs.uploadsDir,
    materialRegistry: createMaterialRegistry(),
    assertWritable: () => {},
  }), /cloud\.endpoint/)
  supervisor.dispose()
})

// 实例 1：独立 createLocalDriver + 委托注入
runWorkbenchDriverContractSuite('Standalone createLocalDriver', async () => {
  const server = await startFakeComfyServer()
  const dirs = makeTempDirs('cwb-drv-standalone-')
  const settings = resolveSettings({
    baseUrl: server.baseUrl,
    roots: [dirs.outputDir],
    outputDir: dirs.outputDir,
    workflowsDir: dirs.workflowsDir,
    uploadsDir: dirs.uploadsDir,
    personalMaterialsDir: dirs.personalDir,
    autoStart: false,
    autoDetect: false,
  }, {})
  const terminal = new TerminalBuffer(500)
  const supervisor = new ComfySupervisor({
    baseUrl: settings.baseUrl,
    autoDetect: false,
    autoStart: false,
    onOutput: (s, t) => terminal.push(s, t),
  })
  const client = new ComfyClient({ baseUrl: () => supervisor.status().baseUrl })
  const runs = new RunRegistry(dirs.outputDir)
  const registry = createMaterialRegistry()
  const personal = createPersonalMaterialsStore({
    dir: dirs.personalDir,
    canReadAsset: p => path.resolve(p).startsWith(path.resolve(dirs.outputDir)),
  })
  registry.register(personal)

  const files = new Map()
  const trash = new Map()
  const driver = createLocalDriver({
    settings,
    client,
    supervisor,
    terminal,
    runs,
    workflowsDir: dirs.workflowsDir,
    outputDir: dirs.outputDir,
    uploadsDir: dirs.uploadsDir,
    materialRegistry: registry,
    assertWritable: dir => {
      if (!path.resolve(dir).startsWith(path.resolve(dirs.outputDir))) {
        throw new Error(`禁止写入未授权目录：${dir}`)
      }
    },
    delegates: {
      personal,
      assets: {
        listItems: () => {
          const items = fs.readdirSync(dirs.outputDir)
            .filter(n => n.endsWith('.png'))
            .map(n => ({ path: path.join(dirs.outputDir, n), name: n }))
          return { ok: true, items, total: items.length, merged: true, offset: 0, limit: 60, truncated: false }
        },
        getMeta: (_roots, assetPath) => {
          if (!fs.existsSync(`${assetPath}.json`)) return undefined
          return JSON.parse(fs.readFileSync(`${assetPath}.json`, 'utf8'))
        },
        deleteAsset: (_roots, assetPath) => {
          const id = path.basename(assetPath)
          const buf = fs.readFileSync(assetPath)
          fs.unlinkSync(assetPath)
          files.set(id, assetPath)
          trash.set(id, buf)
          return { target: assetPath, removed: [assetPath], trashed: id }
        },
        deleteMany: () => ({ deleted: 0, errors: [] }),
        listTrash: () => ({ ok: true, total: trash.size, entries: [...trash.keys()].map(id => ({ dir: id })) }),
        restoreTrash: (_roots, id) => {
          const orig = files.get(id)
          const buf = trash.get(id)
          if (!orig || !buf) return { ok: false, error: 'missing', code: 'missing' }
          fs.writeFileSync(orig, buf)
          trash.delete(id)
          return { ok: true, restored: orig }
        },
        emptyTrash: () => {
          const count = trash.size
          trash.clear()
          return { removed: count, skipped: 0 }
        },
        rebuildIndex: () => ({ ok: true, rebuilt: 1, roots: 1 }),
      },
    },
  })

  return {
    driver,
    outputDir: dirs.outputDir,
    server,
    dispose: async () => {
      supervisor.dispose()
    },
  }
})

// 实例 3：CloudComfyDriver 通过统一契约测试套
runWorkbenchDriverContractSuite('CloudComfyDriver (comfy-cloud)', async () => {
  const server = await startFakeComfyServer()
  const dirs = makeTempDirs('cwb-drv-cloud-')
  const settings = resolveSettings({
    mode: 'cloud',
    roots: [dirs.outputDir],
    outputDir: dirs.outputDir,
    workflowsDir: dirs.workflowsDir,
    uploadsDir: dirs.uploadsDir,
    personalMaterialsDir: dirs.personalDir,
    cloud: {
      provider: 'comfy-cloud',
      endpoint: server.baseUrl,
      apiKey: 'test-cloud-key',
    },
  }, {})
  const runs = new RunRegistry(dirs.outputDir)
  const registry = createMaterialRegistry()
  const personal = createPersonalMaterialsStore({
    dir: dirs.personalDir,
    canReadAsset: p => path.resolve(p).startsWith(path.resolve(dirs.outputDir)),
  })
  registry.register(personal)

  const files = new Map()
  const trash = new Map()
  const driver = createWorkbenchDriver({
    settings,
    runs,
    workflowsDir: dirs.workflowsDir,
    outputDir: dirs.outputDir,
    uploadsDir: dirs.uploadsDir,
    materialRegistry: registry,
    assertWritable: dir => {
      if (!path.resolve(dir).startsWith(path.resolve(dirs.outputDir))) {
        throw new Error(`禁止写入未授权目录：${dir}`)
      }
    },
    delegates: {
      personal,
      assets: {
        listItems: () => {
          const items = fs.readdirSync(dirs.outputDir)
            .filter(n => n.endsWith('.png'))
            .map(n => ({ path: path.join(dirs.outputDir, n), name: n }))
          return { ok: true, items, total: items.length, merged: true, offset: 0, limit: 60, truncated: false }
        },
        getMeta: (_roots, assetPath) => {
          if (!fs.existsSync(`${assetPath}.json`)) return undefined
          return JSON.parse(fs.readFileSync(`${assetPath}.json`, 'utf8'))
        },
        deleteAsset: (_roots, assetPath) => {
          const id = path.basename(assetPath)
          const buf = fs.readFileSync(assetPath)
          fs.unlinkSync(assetPath)
          files.set(id, assetPath)
          trash.set(id, buf)
          return { target: assetPath, removed: [assetPath], trashed: id }
        },
        deleteMany: () => ({ deleted: 0, errors: [] }),
        listTrash: () => ({ ok: true, total: trash.size, entries: [...trash.keys()].map(id => ({ dir: id })) }),
        restoreTrash: (_roots, id) => {
          const orig = files.get(id)
          const buf = trash.get(id)
          if (!orig || !buf) return { ok: false, error: 'missing', code: 'missing' }
          fs.writeFileSync(orig, buf)
          trash.delete(id)
          return { ok: true, restored: orig }
        },
        emptyTrash: () => {
          const count = trash.size
          trash.clear()
          return { removed: count, skipped: 0 }
        },
        rebuildIndex: () => ({ ok: true, rebuilt: 1, roots: 1 }),
      },
    },
  })

  return {
    driver,
    outputDir: dirs.outputDir,
    server,
    dispose: async () => {},
  }
})

// 实例 2：通过 applyAll 全量装配真实 Runtime.driver（涵盖 5 面板与 14 工具挂接）
runWorkbenchDriverContractSuite('Runtime.driver via applyAll', async () => {
  const server = await startFakeComfyServer()
  const dirs = makeTempDirs('cwb-drv-runtime-')
  const disposers = []
  const root = {}
  const ctx = markTestContext({
    root,
    effect: fn => {
      const cleanup = fn()
      if (typeof cleanup === 'function') disposers.push(cleanup)
      return () => {}
    },
    get: name => {
      if (name === 'webServer') return { register: () => () => {} }
      if (name === 'tools') return { register: () => () => {} }
      return undefined
    },
  })
  const rt = applyAll(ctx, {
    baseUrl: server.baseUrl,
    roots: [dirs.outputDir],
    outputDir: dirs.outputDir,
    workflowsDir: dirs.workflowsDir,
    uploadsDir: dirs.uploadsDir,
    personalMaterialsDir: dirs.personalDir,
    indexFile: path.join(dirs.base, 'assets.jsonl'),
    autoStart: false,
    autoDetect: false,
  })
  return {
    driver: rt.driver,
    outputDir: dirs.outputDir,
    server,
    dispose: async () => {
      for (const fn of disposers.reverse()) {
        try {
          fn()
        } catch {
          // ignore dispose error in test cleanup
        }
      }
      release(ctx)
    },
  }
})
