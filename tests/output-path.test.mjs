/**
 * Task 1.1：`outputPath` 相对路径强约束 + 路径/自定义输出节点回收闭环。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { listenSafe } from './helpers.mjs'

import { ComfyClient } from '../lib/comfy.js'
import {
  createRunHandler,
  fileRefsOf,
  rerunTool,
  resolveOutputPath,
  runBatchTool,
  runTool,
} from '../lib/index.js'
import { collectArtifacts } from '../lib/run.js'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

const cleanup = []
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

function tmpDir(prefix = 'cwb-outpath-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  cleanup.push(dir)
  return dir
}

function writeSampleWorkflow(dir, id = 'sample') {
  const wf = {
    3: {
      class_type: 'KSampler',
      inputs: { seed: 1, steps: 10, cfg: 7, model: ['4', 0], positive: ['6', 0], negative: ['6', 0], latent_image: ['5', 0] },
    },
    4: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'x.safetensors' } },
    5: { class_type: 'EmptyLatentImage', inputs: { width: 8, height: 8, batch_size: 1 } },
    6: { class_type: 'CLIPTextEncode', inputs: { text: 'a cat', clip: ['4', 1] } },
    9: { class_type: 'SaveImage', inputs: { filename_prefix: 'x', images: ['3', 0] } },
  }
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(wf))
  return wf
}

function mockRuns() {
  return {
    submit: () => {},
    update: () => {},
    get: () => undefined,
    list: () => [],
    activeCount: () => 0,
    flush: () => {},
  }
}

test('resolveOutputPath：空值回退 fallback，绝对路径放行，相对路径必须依赖 sessionDir', () => {
  const sessionDir = path.join(os.tmpdir(), 'proj-a')
  const fallbackDir = path.join(os.tmpdir(), 'fallback-out')

  assert.equal(resolveOutputPath(undefined, sessionDir, fallbackDir), fallbackDir)
  assert.equal(resolveOutputPath('   ', undefined, fallbackDir), fallbackDir)

  const abs = path.join(os.tmpdir(), 'explicit-abs')
  assert.equal(resolveOutputPath(abs, undefined, fallbackDir), path.resolve(abs))

  assert.equal(
    resolveOutputPath('outputs/poster', sessionDir, fallbackDir),
    path.resolve(sessionDir, 'outputs/poster'),
    '相对路径必须按 sessionDir 解析，不能按 process.cwd()',
  )

  assert.throws(
    () => resolveOutputPath('outputs/poster', undefined, fallbackDir),
    (err) => err.code === 'invalid_output_path' && /sessionDir/.test(err.message),
    '无会话根时相对路径必须直接抛错拒绝',
  )
})

test('runTool / runBatchTool / rerunTool：相对 outputPath 在无会话根时拒收，有会话根时落到 sessionDir 下', async () => {
  const wfDir = tmpDir('cwb-wf-')
  const sessionDir = tmpDir('cwb-sess-')
  const fallbackDir = tmpDir('cwb-fb-')
  writeSampleWorkflow(wfDir, 't')

  const seenDirs = []
  let promptCalls = 0
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (url.pathname === '/object_info') {
      return json(200, { KSampler: {}, CheckpointLoaderSimple: {}, EmptyLatentImage: {}, CLIPTextEncode: {}, SaveImage: {} })
    }
    if (url.pathname === '/prompt') {
      promptCalls += 1
      return json(200, { prompt_id: `p-${promptCalls}` })
    }
    if (url.pathname.startsWith('/history/')) {
      const pid = url.pathname.split('/').pop()
      return json(200, { [pid]: { status: { completed: true }, outputs: { 9: { images: [{ filename: 'ok.png', subfolder: '', type: 'output' }] } } } })
    }
    if (url.pathname === '/view') {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      return res.end(PNG)
    }
    return json(404, {})
  })
  const port = await listenSafe(server)

  try {
    const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` })
    const baseDeps = {
      client,
      workflowsDir: wfDir,
      outputDir: fallbackDir,
      resolveOutputDirFor: () => fallbackDir,
      timeoutMs: 5_000,
      pollIntervalMs: 10,
      overrides: new Map(),
      runs: mockRuns(),
      index: { add: () => {}, list: () => [], remove: () => {}, dropItems: () => {} },
      assertWritable: (dir) => { seenDirs.push(dir) },
    }

    // 1) 无 sessionDir 传相对路径 → 全部拒绝，且不能发任何 POST /prompt
    const runNoSession = runTool(baseDeps)
    const r1 = await runNoSession.execute({ workflow: { id: 't' }, outputPath: 'rel/out', wait: true })
    assert.equal(r1.ok, false)
    assert.equal(r1.code, 'invalid_output_path')

    const batchNoSession = runBatchTool(baseDeps)
    const b1 = await batchNoSession.execute({ workflow: { id: 't' }, runs: [{ vars: { prompt: 'hi' }, outputPath: 'rel/batch' }] })
    assert.equal(b1.ok, false)
    assert.equal(b1.results[0].code, 'invalid_output_path')

    const sidecarFile = path.join(wfDir, 'prev.png.json')
    fs.writeFileSync(sidecarFile, JSON.stringify({ workflowId: 't', vars: { prompt: 'cat', seed: 1 } }))
    const rerunNoSession = rerunTool(baseDeps)
    const rr1 = await rerunNoSession.execute({ from: sidecarFile, outputPath: 'rel/rerun' })
    assert.equal(rr1.ok, false)
    assert.equal(rr1.code, 'invalid_output_path')
    assert.equal(promptCalls, 0, '相对路径被拒前不能提交到 ComfyUI')

    // 2) 有 sessionDir 传相对路径 → 严格解析到 <sessionDir>/...
    const withSession = { ...baseDeps, resolveSessionDirFor: () => sessionDir }
    const runOk = await runTool(withSession).execute({ workflow: { id: 't' }, outputPath: 'rel/out', wait: true })
    assert.equal(runOk.ok, true)
    assert.equal(path.dirname(runOk.artifacts[0].path), path.join(sessionDir, 'rel', 'out'))

    const batchOk = await runBatchTool(withSession).execute({
      workflow: { id: 't' },
      runs: [{ vars: { prompt: 'hi' }, outputPath: 'rel/batch' }],
      wait: true,
    })
    assert.equal(batchOk.ok, true)
    assert.equal(path.dirname(batchOk.results[0].artifacts[0]), path.join(sessionDir, 'rel', 'batch'))

    const rerunOk = await rerunTool(withSession).execute({ from: sidecarFile, outputPath: 'rel/rerun', wait: true })
    assert.equal(rerunOk.ok, true)
    assert.equal(path.dirname(rerunOk.results[0].artifacts[0]), path.join(sessionDir, 'rel', 'rerun'))
    assert.ok(seenDirs.includes(path.join(sessionDir, 'rel', 'out')))
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('createRunHandler (/run)：无 sessionDir 时拒绝相对 outputPath 返回 400；有 sessionDir 时正确解析', async () => {
  const wfDir = tmpDir('cwb-http-wf-')
  const sessionDir = tmpDir('cwb-http-sess-')
  const fallbackDir = tmpDir('cwb-http-fb-')
  writeSampleWorkflow(wfDir, 't')

  const seenWritable = []
  const runServer = async (withSession) => {
    const handler = createRunHandler({
      client: {
        baseUrl: 'http://127.0.0.1:1',
        objectInfo: async () => ({ KSampler: {}, CheckpointLoaderSimple: {}, EmptyLatentImage: {}, CLIPTextEncode: {}, SaveImage: {} }),
        queuePrompt: async () => ({ promptId: 'http-p1', warnings: [] }),
      },
      workflowDir: wfDir,
      settings: { outputDir: null, timeoutMs: 5_000, pollIntervalMs: 50, progressStream: false },
      assertWritable: (dir) => { seenWritable.push(dir) },
      defaultOutputDir: fallbackDir,
      ...(withSession ? { sessionDir: () => sessionDir } : {}),
    })
    const srv = http.createServer((req, res) => { void handler(new URL(req.url ?? '/', 'http://127.0.0.1'), res, req) })
    const port = await listenSafe(srv)
    return { port, close: () => new Promise(resolve => srv.close(resolve)) }
  }

  const sNo = await runServer(false)
  try {
    const res = await fetch(`http://127.0.0.1:${sNo.port}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workflowId: 't', outputPath: 'rel/http' }),
    })
    assert.equal(res.status, 400)
    const body = await res.json()
    assert.equal(body.error, 'invalid-output-path')
  } finally {
    await sNo.close()
  }

  const sYes = await runServer(true)
  try {
    const res = await fetch(`http://127.0.0.1:${sYes.port}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workflowId: 't', outputPath: 'rel/http' }),
    })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.ok, true)
    assert.equal(seenWritable.at(-1), path.join(sessionDir, 'rel', 'http'))
  } finally {
    await sYes.close()
  }
})

test('路径/自定义输出节点回收：拆分子目录进 subfolder、嵌套 ui 输出落盘并补齐 sidecar、/view 失败显式告警', async () => {
  const wf = {
    1: { class_type: 'CustomPathSave', inputs: { images: ['2', 0], output_path: 'custom/dir' } },
  }

  // fileRefsOf 兼容嵌套 ui 与 filename 内含子目录
  const refs = fileRefsOf({
    1: { ui: { images: [{ filename: 'nested/sub/custom_01.png', subfolder: '', type: 'output' }] } },
    2: { paths: [{ fullpath: 'D:/external/unreachable.png', type: 'output' }] },
  }, wf)
  assert.equal(refs.length, 2)
  assert.deepEqual(refs[0], { filename: 'custom_01.png', subfolder: 'nested/sub', type: 'output', nodeId: '1', kind: 'save' })
  assert.equal(refs[1].filename, 'D:/external/unreachable.png')

  // 1) 部分可通过 /view 拉回、部分取不回 → 成功落盘 + 写 sidecar + 显式告警
  const seenView = []
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/view') {
      const filename = url.searchParams.get('filename')
      const subfolder = url.searchParams.get('subfolder')
      seenView.push({ filename, subfolder })
      if (filename === 'custom_01.png' && subfolder === 'nested/sub') {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        return res.end(PNG)
      }
      res.writeHead(404)
      return res.end('not found')
    }
    res.writeHead(404)
    res.end()
  })
  const port = await listenSafe(srv)
  try {
    const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` })
    const out = tmpDir('cwb-custom-out-')
    const outcome = await collectArtifacts(
      client,
      'p-custom',
      {
        status: { completed: true },
        outputs: {
          1: { ui: { images: [{ filename: 'nested/sub/custom_01.png', subfolder: '', type: 'output' }] } },
          2: { images: [{ filename: 'D:/external/unreachable.png', subfolder: '', type: 'output' }] },
        },
      },
      {
        workflowId: 'custom-wf',
        workflowHash: 'h-custom',
        outputDir: out,
        effective: { text: 'hello world', noise_seed: 99 },
        writeMetadata: true,
        submittedAt: Date.now() - 100,
        workflow: wf,
      },
    )

    assert.equal(seenView[0].filename, 'custom_01.png')
    assert.equal(seenView[0].subfolder, 'nested/sub')
    assert.equal(outcome.artifacts.length, 1)
    assert.ok(fs.existsSync(path.join(out, 'custom_01.png')))
    assert.ok(fs.existsSync(path.join(out, 'custom_01.png.json')), '必须补齐 sidecar')
    const meta = JSON.parse(fs.readFileSync(path.join(out, 'custom_01.png.json'), 'utf8'))
    assert.equal(meta.prompt, 'hello world')
    assert.equal(meta.seed, 99)
    assert.ok(outcome.notes.some(n => n.includes('取不回') && n.includes('unreachable.png')), '不可拉回时必须显式告警')

    // 2) 全部无法通过 /view 拉回 → 明确抛 output_unreadable 并提示自定义路径/输出节点原因
    const outAllFail = tmpDir('cwb-custom-fail-')
    await assert.rejects(
      collectArtifacts(
        client,
        'p-fail',
        {
          status: { completed: true },
          outputs: { 2: { images: [{ filename: 'D:/external/unreachable.png', subfolder: '', type: 'output' }] } },
        },
        {
          workflowId: 'custom-wf',
          workflowHash: 'h-custom',
          outputDir: outAllFail,
          effective: {},
          writeMetadata: true,
          submittedAt: Date.now(),
          workflow: wf,
        },
      ),
      err => err.code === 'output_unreadable' && /\/view/.test(err.message) && /自定义路径/.test(err.message),
    )
  } finally {
    await new Promise(resolve => srv.close(resolve))
  }
})
