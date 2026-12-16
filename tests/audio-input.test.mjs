import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

import { ComfyClient } from '@cwb/core/comfy'
import { createRunningHubDriver } from '@cwb/core/driver'
import { resolveSettings } from '@cwb/core/foundation'
import { createMaterialRegistry } from '@cwb/core/materials'
import { RunRegistry, submitWorkflow } from '@cwb/core/run'
import { workflowEditTool, workflowTool } from '@cwb/core/tools'
import { buildSurface, enrichSurfaceWithObjectInfo, writeMeta, writeWorkflow } from '@cwb/core/workflow'

function startServer(handler) {
  return new Promise(resolve => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, url: `http://127.0.0.1:${addr.port}` })
    })
  })
}

const AUDIO_VIDEO_WORKFLOW = {
  '1': { class_type: 'LoadImage', inputs: { image: 'portrait.png' } },
  '2': { class_type: 'LoadAudio', inputs: { audio: 'voice.wav' } },
  '3': {
    class_type: 'LipSyncSampler',
    inputs: {
      image: ['1', 0],
      audio: ['2', 0],
      audio_scale: 1.2,
      fps: 25,
      seed: 42,
    },
  },
  '4': { class_type: 'VHS_VideoCombine', inputs: { images: ['3', 0], audio: ['2', 0], filename_prefix: 'lipsync' } },
}

describe('音频作为一等工作流输入（档位 A）', () => {
  const cleanups = []

  after(async () => {
    for (const fn of cleanups.reverse()) await fn()
  })

  it('IO 反推识别 audio 槽位、不误伤 audio_scale 数值旋钮，且 /object_info COMBO 不覆盖 audio 类型', () => {
    const surface = buildSurface({ workflowId: 'lipsync', workflow: AUDIO_VIDEO_WORKFLOW })
    const audioSlot = surface.inputs.find(s => s.name === 'audio')
    const scaleSlot = surface.inputs.find(s => s.name === 'audio_scale')
    assert.ok(audioSlot !== undefined, '应推断出 audio 输入槽')
    assert.equal(audioSlot.type, 'audio')
    assert.equal(audioSlot.group, 'basic')
    assert.equal(scaleSlot?.type, 'number', '数值参数 audio_scale 绝不能被误判为 audio')

    // /object_info 给 LoadAudio.inputs.audio 返回 COMBO 文件列表时，仍保持 type='audio' 以支持传路径自动上传
    const enriched = enrichSurfaceWithObjectInfo(surface, {
      LoadAudio: {
        input: { required: { audio: [['voice.wav', 'bgm.mp3'], { audio_upload: true }] } },
        output: ['AUDIO'],
      },
      LoadImage: { input: { required: { image: [['portrait.png'], { image_upload: true }] } }, output: ['IMAGE'] },
      LipSyncSampler: { input: { required: { audio_scale: ['FLOAT', {}], fps: ['INT', {}], seed: ['INT', {}] } }, output: ['IMAGE'] },
      VHS_VideoCombine: { input: { required: {} }, output_node: true },
    }, AUDIO_VIDEO_WORKFLOW)

    const enrichedAudio = enriched.inputs.find(s => s.name === 'audio')
    assert.equal(enrichedAudio?.type, 'audio')
  })

  it('submitWorkflow 自动将本地 .wav 路径经 POST /upload/image 上传进 ComfyUI input 并替换提交文件名', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-audio-'))
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }))
    const localWav = path.join(tmpDir, 'speech.wav')
    fs.writeFileSync(localWav, Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt '))

    let uploadedBody = ''
    let queuedPrompt = null
    const srv = await startServer(async (req, res) => {
      if (req.url === '/object_info') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          LoadImage: { input: { required: {} }, output: ['IMAGE'] },
          LoadAudio: { input: { required: {} }, output: ['AUDIO'] },
          LipSyncSampler: { input: { required: {} }, output: ['IMAGE'] },
          VHS_VideoCombine: { input: { required: {} }, output_node: true },
        }))
        return
      }
      if (req.method === 'POST' && req.url === '/upload/image') {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        uploadedBody = Buffer.concat(chunks).toString('latin1')
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ name: 'speech.wav', subfolder: '' }))
        return
      }
      if (req.method === 'POST' && req.url === '/prompt') {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        queuedPrompt = JSON.parse(Buffer.concat(chunks).toString('utf8')).prompt
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ prompt_id: 'audio-p-1', node_errors: {} }))
        return
      }
      res.writeHead(404).end()
    })
    cleanups.push(() => new Promise(resolve => srv.server.close(resolve)))

    const client = new ComfyClient({ baseUrl: srv.url })
    const surface = buildSurface({ workflowId: 'lipsync', workflow: AUDIO_VIDEO_WORKFLOW })
    const submitted = await submitWorkflow({
      client,
      workflow: AUDIO_VIDEO_WORKFLOW,
      slots: surface.inputs,
      vars: { audio: localWav },
      outputDir: tmpDir,
      timeoutMs: 10_000,
      pollIntervalMs: 100,
      workflowId: 'lipsync',
      workflowHash: surface.workflowHash,
    })

    assert.equal(submitted.promptId, 'audio-p-1')
    assert.match(uploadedBody, /filename="speech\.wav"/, '应以原文件名上传音频')
    assert.match(uploadedBody, /Content-Type:\s*audio\/wav/i, '应附带真实 audio/wav MIME')
    assert.equal(queuedPrompt['2'].inputs.audio, 'speech.wav', '提交给 ComfyUI 的节点字段应替换为 input 文件名')
  })

  it('comfyui_workflow({ inputs: "audio" }) 与 comfyui_workflow_edit({ schema }) 完整支持 audio 类型', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-audio-wf-'))
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }))
    writeWorkflow(tmpDir, 'lipsync', AUDIO_VIDEO_WORKFLOW)

    const wfTool = workflowTool({
      workflowsDir: tmpDir,
      outputDir: tmpDir,
      timeoutMs: 5_000,
      pollIntervalMs: 100,
      runs: new RunRegistry(),
      overrides: new Map(),
      assertWritable: () => {},
      client: { objectInfo: async () => { throw new Error('offline') }, lastInfoWasCached: false },
    })
    const listed = await wfTool.execute({ inputs: 'audio' })
    assert.equal(listed.ok, true)
    assert.equal(listed.count, 1)
    assert.deepEqual(listed.workflows[0].audioSlots, ['audio'])
    assert.equal(listed.workflows[0].needsAudio, true)

    const surface = buildSurface({ workflowId: 'lipsync', workflow: AUDIO_VIDEO_WORKFLOW })
    const edit = workflowEditTool({
      workflowsDir: tmpDir,
      outputDir: tmpDir,
      timeoutMs: 5_000,
      pollIntervalMs: 100,
      runs: new RunRegistry(),
      overrides: new Map(),
      assertWritable: () => {},
    })
    const edited = await edit.execute({
      workflowId: 'lipsync',
      expectHash: surface.workflowHash,
      schema: {
        vars: [{ name: 'audio', bind: '2.inputs.audio', type: 'audio', label: '驱动音频', required: true }],
      },
    })
    assert.equal(edited.ok, true)
    assert.equal(edited.schemaUpdated, true)
  })

  it('RunningHub 驱动上传 audio 槽位时自动传 fileType="audio" 并映射入 nodeInfoList', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-audio-rh-'))
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }))
    const wfDir = path.join(tmpDir, 'workflows')
    const uploadsDir = path.join(tmpDir, 'uploads')
    fs.mkdirSync(wfDir, { recursive: true })
    fs.mkdirSync(uploadsDir, { recursive: true })
    writeWorkflow(wfDir, 'rh_lipsync', AUDIO_VIDEO_WORKFLOW)
    writeMeta(wfDir, 'rh_lipsync', { cloud: { provider: 'runninghub', webappId: 'app-audio-1' } })

    const localAudio = path.join(uploadsDir, 'voice.mp3')
    fs.writeFileSync(localAudio, Buffer.from('ID3-mock-mp3'))

    let uploadFormText = ''
    let submitPayload = null
    const srv = await startServer(async (req, res) => {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = Buffer.concat(chunks)
      if (req.url === '/task/openapi/upload') {
        uploadFormText = body.toString('latin1')
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: { fileName: 'rh-uploaded-voice.mp3' } }))
        return
      }
      if (req.url === '/task/openapi/ai-app/run') {
        submitPayload = JSON.parse(body.toString('utf8'))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ code: 0, data: { taskId: 'rh-task-audio-1' } }))
        return
      }
      res.writeHead(404).end()
    })
    cleanups.push(() => new Promise(resolve => srv.server.close(resolve)))

    const settings = resolveSettings({
      mode: 'cloud',
      cloud: { provider: 'runninghub', endpoint: srv.url, apiKey: 'rh-key' },
    }, {})
    const driver = createRunningHubDriver({
      settings,
      runs: new RunRegistry(),
      workflowsDir: wfDir,
      outputDir: tmpDir,
      uploadsDir,
      materialRegistry: createMaterialRegistry(),
      assertWritable: () => {},
    })

    const surface = buildSurface({ workflowId: 'rh_lipsync', workflow: AUDIO_VIDEO_WORKFLOW })
    const res = await driver.runs.submit({
      workflowId: 'rh_lipsync',
      workflow: AUDIO_VIDEO_WORKFLOW,
      slots: surface.inputs,
      vars: { audio: localAudio },
      outputDir: tmpDir,
      workflowHash: surface.workflowHash,
      timeoutMs: 0,
    })
    assert.equal(res.ok, true)
    assert.equal(res.pending, true)
    assert.match(uploadFormText, /name="fileType"\r\n\r\naudio/, 'RunningHub 上传音频必须带 fileType=audio')
    const audioField = submitPayload.nodeInfoList.find(n => n.nodeId === '2' && n.fieldName === 'audio')
    assert.equal(audioField?.fieldValue, 'rh-uploaded-voice.mp3')
  })
})
