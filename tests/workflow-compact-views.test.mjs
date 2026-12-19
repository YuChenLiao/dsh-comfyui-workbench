/**
 * 紧凑模型视图自检（Phase 2 & 3）：
 * - slot.default 超长字符串预览截断（240 / 120 字符）与 includeFullDefaults: true 还原
 * - section: "brief" 差分紧凑视图、常识旋钮去噪、长尾开关折叠至 moreInputs 与 SkillReadGate 解锁
 * - listWorkflows 增量字段 varsSummary / readyToRun、models.others 截断、compact 与 limit/offset 分页
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { workflowTool } from '../lib/index.js'
import { SkillReadGate, writeWorkflowSkill } from '../lib/workflow.js'

const DEFAULT_STRING_PREVIEW_LIMIT = 240
const BRIEF_DEFAULT_STRING_LIMIT = 120

const cleanup = []
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

function makeRichWorkflow() {
  const hugeText = '1girl, '.repeat(200) // ~1400 chars
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'main.safetensors' } },
    2: { class_type: 'LoraLoader', inputs: { lora_name: 'l1.safetensors', model: ['1', 0], clip: ['1', 1], strength_model: 0.7 } },
    3: { class_type: 'LoraLoader', inputs: { lora_name: 'l2.safetensors', model: ['2', 0], clip: ['2', 1], strength_model: 0.7 } },
    4: { class_type: 'LoraLoader', inputs: { lora_name: 'l3.safetensors', model: ['3', 0], clip: ['3', 1], strength_model: 0.7 } },
    5: { class_type: 'LoraLoader', inputs: { lora_name: 'l4.safetensors', model: ['4', 0], clip: ['4', 1], strength_model: 0.7 } },
    6: { class_type: 'LoraLoader', inputs: { lora_name: 'l5.safetensors', model: ['5', 0], clip: ['5', 1], strength_model: 0.7 } },
    7: { class_type: 'LoraLoader', inputs: { lora_name: 'l6.safetensors', model: ['6', 0], clip: ['6', 1], strength_model: 0.7 } },
    8: { class_type: 'CLIPTextEncode', inputs: { text: hugeText, clip: ['7', 1] } },
    9: { class_type: 'CLIPTextEncode', inputs: { text: 'bad quality', clip: ['7', 1] } },
    10: { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    11: {
      class_type: 'KSampler',
      inputs: {
        seed: 42,
        steps: 20,
        cfg: 7,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1,
        custom_tail_flag: true,
        model: ['7', 0],
        positive: ['8', 0],
        negative: ['9', 0],
        latent_image: ['10', 0],
      },
    },
    12: { class_type: 'SaveImage', inputs: { images: ['11', 0], filename_prefix: 'out' } },
  }
}

const MOCK_INFO = {
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [['main.safetensors'], {}] } } },
  LoraLoader: { input: { required: { lora_name: [['l1.safetensors', 'l2.safetensors', 'l3.safetensors', 'l4.safetensors', 'l5.safetensors', 'l6.safetensors'], {}] } } },
  KSampler: {
    input: {
      required: {
        steps: ['INT', { min: 1, max: 100, tooltip: 'Number of sampling steps' }],
        sampler_name: [['euler', 'euler_ancestral', 'dpmpp_2m', 'ddim'], { tooltip: 'Sampler algorithm' }],
        scheduler: [['normal', 'karras', 'simple'], { tooltip: 'Noise schedule' }],
      },
    },
  },
  CLIPTextEncode: { input: { required: { text: ['STRING', {}] } } },
  EmptyLatentImage: { input: { required: { width: ['INT', {}], height: ['INT', {}] } } },
  SaveImage: { input: { required: { images: ['IMAGE', {}] } }, output_node: true },
}

test('inspectWorkflow：截断超长 string default，includeFullDefaults 可还原全文', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-compact-'))
  cleanup.push(dir)
  fs.writeFileSync(path.join(dir, 'rich.json'), JSON.stringify(makeRichWorkflow()))
  const gate = new SkillReadGate()
  const tool = workflowTool({
    workflowsDir: dir,
    skillGate: gate,
    client: { baseUrl: 'http://x', async objectInfo() { return MOCK_INFO }, lastInfoWasCached: false },
  })

  // 常规 surface：超过 240 字符截断
  const surf = await tool.execute({ workflowId: 'rich', section: 'surface' }, { sessionId: 's1' })
  assert.equal(surf.ok, true)
  const pSlot = surf.inputs.find(s => s.name === 'prompt')
  assert.equal(pSlot.defaultTruncated, true)
  assert.ok(pSlot.defaultLength > 1000)
  assert.ok([...pSlot.default].length <= DEFAULT_STRING_PREVIEW_LIMIT + 1)
  assert.ok(typeof surf.defaultsHint === 'string')

  // includeFullDefaults: true 还原全文
  const full = await tool.execute({ workflowId: 'rich', section: 'surface', includeFullDefaults: true }, { sessionId: 's1' })
  const pFull = full.inputs.find(s => s.name === 'prompt')
  assert.equal(pFull.defaultTruncated, undefined)
  assert.equal(pFull.default.length, '1girl, '.repeat(200).length)
})

test('inspectWorkflow：section="brief" 差分紧凑视图、折叠长尾开关并解锁 Skill 门禁', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-brief-'))
  cleanup.push(dir)
  fs.writeFileSync(path.join(dir, 'rich.json'), JSON.stringify(makeRichWorkflow()))
  const { skillAck } = writeWorkflowSkill(dir, 'rich', '# 规范\n- 保持 euler\n')
  const gate = new SkillReadGate()
  const tool = workflowTool({
    workflowsDir: dir,
    skillGate: gate,
    client: { baseUrl: 'http://x', async objectInfo() { return MOCK_INFO }, lastInfoWasCached: false },
  })

  const brief = await tool.execute({ workflowId: 'rich', section: 'brief' }, { sessionId: 's2' })
  assert.equal(brief.ok, true)
  assert.equal(brief.section, 'brief')
  assert.equal(typeof brief.nodes, 'number', 'brief 不应返回 nodes 数组清单')
  assert.equal(brief.skillAck, skillAck)
  assert.equal(gate.hasRead({ sessionId: 's2', workflowId: 'rich', currentHash: brief.skillHash }), true, 'brief 应解锁 SkillReadGate')

  // prompt default 收紧至 120 字符预览
  const prompt = brief.inputs.find(s => s.name === 'prompt')
  assert.ok([...prompt.default].length <= BRIEF_DEFAULT_STRING_LIMIT + 1)
  assert.equal(prompt.defaultTruncated, true)

  // 常识旋钮省略冗余 label / hint / required:false / group:advanced 及 sampler 枚举数组
  const sampler = brief.inputs.find(s => s.name === 'sampler_name')
  assert.equal(sampler.label, undefined)
  assert.equal(sampler.hint, undefined)
  assert.equal(sampler.required, undefined)
  assert.equal(sampler.group, undefined)
  assert.equal(sampler.options, undefined)
  assert.equal(sampler.optionsCount, 4)

  // 长尾非高频开关折叠至 moreInputs
  assert.ok(Array.isArray(brief.moreInputs) && brief.moreInputs.includes('custom_tail_flag'))
  assert.ok(!brief.inputs.some(s => s.name === 'custom_tail_flag'))
})

test('listWorkflows：增量 varsSummary / readyToRun、others 截断、compact 与分页', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-list-opt-'))
  cleanup.push(dir)
  fs.writeFileSync(path.join(dir, 'a-rich.json'), JSON.stringify(makeRichWorkflow()))
  const small = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'main.safetensors' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: 'cat', clip: ['1', 1] } },
    3: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512 } },
    4: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, model: ['1', 0], positive: ['2', 0], negative: ['2', 0], latent_image: ['3', 0] } },
    5: { class_type: 'SaveImage', inputs: { images: ['4', 0] } },
  }
  fs.writeFileSync(path.join(dir, 'b-small.json'), JSON.stringify(small))
  fs.writeFileSync(path.join(dir, 'c-skill.json'), JSON.stringify(small))
  writeWorkflowSkill(dir, 'c-skill', '# 注意\n- 必填 prompt\n')

  const gate = new SkillReadGate()
  const tool = workflowTool({
    workflowsDir: dir,
    skillGate: gate,
    client: { baseUrl: 'http://x', async objectInfo() { return MOCK_INFO }, lastInfoWasCached: false },
  })

  // 全量列表（向后兼容保留 inputs 数组，同时附 varsSummary / readyToRun & others 截断）
  const fullList = await tool.execute({}, { sessionId: 's3' })
  assert.equal(fullList.count, 3)
  const itemA = fullList.workflows.find(w => w.workflowId === 'a-rich')
  const itemB = fullList.workflows.find(w => w.workflowId === 'b-small')
  const itemC = fullList.workflows.find(w => w.workflowId === 'c-skill')
  assert.ok(Array.isArray(itemB.inputs))
  assert.equal(itemB.readyToRun, true)
  assert.match(itemB.varsSummary, /width:number=512/)
  assert.equal(itemC.readyToRun, false, '含未读 Skill 的模板不应标 readyToRun')
  assert.equal(itemA.models.others.length, 5)
  assert.equal(itemA.models.othersTruncated, true)
  assert.equal(itemA.models.othersCount, 6)

  // compact + 分页
  const paged = await tool.execute({ compact: true, limit: 2, offset: 0 }, { sessionId: 's3' })
  assert.equal(paged.count, 2)
  assert.equal(paged.total, 3)
  assert.equal(paged.hasMore, true)
  assert.equal(paged.workflows[0].inputs, undefined, 'compact=true 应省略旧版 inputs 数组')
  assert.ok(typeof paged.workflows[0].varsSummary === 'string')
})
