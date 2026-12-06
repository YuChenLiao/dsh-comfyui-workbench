/**
 * Task 3.3 自检：
 * - comfyui_workflow_edit 受控写入 <id>.schema.json（绑定 workflowHash、校验 bind 与 expectHash）
 * - surface.ts 合并人工声明支持“先按 name、找不到按 bind 兜底”，不产生重复槽位且保护既有 presets & rerun
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import {
  buildSurface,
  hashWorkflow,
  pathsOf,
  readEntry,
  writeMeta,
  writeSchema,
  writeWorkflow,
} from '../lib/workflow.js'
import {
  inspectWorkflow,
  rerunTool,
  runTool,
  workflowEditTool,
} from '../lib/index.js'

const cleanup = []
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

function sampleWorkflow() {
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sdxl.safetensors' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: 'a cat', clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: 'bad', clip: ['1', 1] } },
    4: { class_type: 'EmptyLatentImage', inputs: { width: 832, height: 1216, batch_size: 1 } },
    5: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, cfg: 7, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0] } },
    6: { class_type: 'SaveImage', inputs: { filename_prefix: 't', images: ['5', 0] } },
  }
}

test('comfyui_workflow_edit 受控写入 <id>.schema.json 并绑定 workflowHash（支持校验 bind 与防漂移）', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-schema-edit-'))
  cleanup.push(dir)
  const wf = sampleWorkflow()
  writeWorkflow(dir, 'demo', wf)

  const tool = workflowEditTool({ workflowsDir: dir, overrides: new Map() })
  const currentHash = hashWorkflow(wf)

  // 1. 缺 expectHash / hash 不匹配直接拒绝
  const noHash = await tool.execute({ workflowId: 'demo', schema: { title: 'x' } })
  assert.equal(noHash.ok, false)

  const badHash = await tool.execute({ workflowId: 'demo', expectHash: 'wrong', schema: { title: 'x' } })
  assert.equal(badHash.ok, false)
  assert.equal(badHash.code, 'hash_mismatch')

  // 2. 非法 bind（连线或不存在节点）被拒，不落盘脏文件
  const linkBind = await tool.execute({
    workflowId: 'demo',
    expectHash: currentHash,
    schema: { vars: [{ name: 'bad', bind: '5.inputs.positive' }] },
  })
  assert.equal(linkBind.ok, false)
  assert.equal(linkBind.code, 'invalid_schema')
  assert.equal(fs.existsSync(pathsOf(dir, 'demo').schema), false)

  // 3. 合法 schema 写入成功并绑定当前 workflowHash
  const okRes = await tool.execute({
    workflowId: 'demo',
    expectHash: currentHash,
    schema: {
      title: '精选人像',
      description: '受控 schema 测试',
      vars: [
        { name: 'prompt', label: '画面主角描述', group: 'basic', hint: '建议英文词组' },
        { name: 'steps', min: 10, max: 40, step: 2 },
      ],
    },
  })
  assert.equal(okRes.ok, true)
  assert.equal(okRes.schemaUpdated, true)
  assert.equal(okRes.workflowHash, currentHash)

  const savedSchema = JSON.parse(fs.readFileSync(pathsOf(dir, 'demo').schema, 'utf8'))
  assert.equal(savedSchema.workflowHash, currentHash)
  assert.equal(savedSchema.title, '精选人像')

  const inspected = readEntry(dir, 'demo')
  assert.equal(inspected?.surface.meta.source, 'declared')
  assert.equal(inspected?.surface.inputs.find(s => s.name === 'prompt')?.hint, '建议英文词组')

  // 4. 模板被外部修改后，inspectWorkflow 给出 schemaStale: true 提示
  const drifted = sampleWorkflow()
  drifted['5'].inputs.cfg = 9
  writeWorkflow(dir, 'demo', drifted)
  const inspectRes = await inspectWorkflow({
    workflowsDir: dir,
    client: { objectInfo: async () => ({}) },
  }, { workflowId: 'demo' })
  assert.equal(inspectRes.schemaStale, true)
})

test('schema.vars 先按 name、找不到按 bind 兜底合并，保护既有 presets 与 rerun（无重复槽位）', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-schema-compat-'))
  cleanup.push(dir)
  const wf = sampleWorkflow()
  writeWorkflow(dir, 'legacy', wf)
  // 老 schema 给 node 2 的 text 起过自定义变量名 custom_pos，并通过 bind 锚定，且老 preset 使用了该变量名
  writeSchema(dir, 'legacy', {
    vars: [
      { name: 'custom_pos', bind: '2.inputs.text', label: '老模板正向词', group: 'basic' },
    ],
  })
  writeMeta(dir, 'legacy', {
    enabled: true,
    presets: {
      夜景: { custom_pos: 'night city neon', steps: 25 },
    },
  })

  const entry = readEntry(dir, 'legacy')
  assert.ok(entry)
  const promptSlots = entry.surface.inputs.filter(s => s.bind === '2.inputs.text')
  assert.equal(promptSlots.length, 1, '按 bind 兜底匹配后不能再多出一条重复槽位')
  assert.equal(promptSlots[0].name, 'custom_pos', '老 schema 自定义变量名必须保留，保障 preset 与历史 rerun')
  assert.equal(promptSlots[0].label, '老模板正向词')

  // 验证携带 preset 运行确实能把 custom_pos 应用进 node 2
  const outDir = path.join(dir, 'out')
  fs.mkdirSync(outDir, { recursive: true })
  let submittedWorkflow = null
  const rTool = runTool({
    workflowsDir: dir,
    outputDir: outDir,
    timeoutMs: 5000,
    pollIntervalMs: 10,
    runWait: () => 'async',
    assertWritable: () => {},
    client: {
      baseUrl: 'http://127.0.0.1:8188',
      objectInfo: async () => ({
        CheckpointLoaderSimple: { input: {}, output: [], output_node: false },
        CLIPTextEncode: { input: {}, output: [], output_node: false },
        EmptyLatentImage: { input: {}, output: [], output_node: false },
        KSampler: { input: {}, output: [], output_node: false },
        SaveImage: { input: {}, output: [], output_node: true },
      }),
      queuePrompt: async payload => {
        submittedWorkflow = payload
        return { promptId: 'p-legacy', warnings: [] }
      },
      queue: async () => ({ running: [], pending: [] }),
      history: async () => ({}),
    },
    runs: { submit: () => {}, update: () => {}, get: () => undefined, list: () => [] },
    overrides: new Map(),
  })

  const runRes = await rTool.execute({ workflow: { id: 'legacy' }, preset: '夜景', outputPath: outDir })
  assert.equal(runRes.ok, true, JSON.stringify(runRes))
  assert.equal(submittedWorkflow['2'].inputs.text, 'night city neon', '老 preset 变量名必须正常写入工作流')
  assert.equal(submittedWorkflow['5'].inputs.steps, 25)
  assert.equal(typeof rerunTool, 'function')

  // buildSurface 离线无 schema 时也不受影响
  const clean = buildSurface({ workflowId: 'clean', workflow: wf })
  assert.equal(clean.inputs.find(s => s.bind === '2.inputs.text')?.name, 'prompt')
})
