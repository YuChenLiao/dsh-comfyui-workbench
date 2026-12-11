/**
 * 单元 A2 自检（工作流整包分享 cwb-workflow-bundle/v1 / .cwb.zip）：
 * - 导出自动脱敏（secret 槽位 / 凭据键 / Windows 与 POSIX 绝对路径）并计 redactedCount
 * - 恶意 zip-slip 路径穿越与超 16 MB 拦截
 * - 预检缺失节点、缺失模型与同类替代建议
 * - 携带 modelMap 替身映射落地后，模板节点模型名精准替换且 meta / schema / skill.md 同步落盘
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import {
  buildSurface,
  commitWorkflowBundle,
  exportWorkflowBundle,
  hashWorkflow,
  parseWorkflowBundle,
  previewWorkflowBundle,
  readEntry,
  WORKFLOW_BUNDLE_FORMAT,
  WORKFLOW_BUNDLE_MAX_BYTES,
  WorkflowBundleFormatError,
  WorkflowBundleTooLargeError,
  WorkflowExistsError,
  writeMeta,
  writeSchema,
  writeWorkflow,
  writeWorkflowSkill,
} from '../lib/workflow.js'
import { buildZip } from '../packages/core/dist/foundation/index.js'

const cleanup = []
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

function sampleRichWorkflow() {
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'missing-sdxl.safetensors' } },
    2: { class_type: 'LoraLoader', inputs: { lora_name: 'missing-style.safetensors', strength_model: 0.8, strength_clip: 0.8, model: ['1', 0], clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: 'a girl', clip: ['2', 1] } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: 'bad', clip: ['2', 1] } },
    5: { class_type: 'LoadImage', inputs: { image: 'C:\\Users\\alice\\Pictures\\secret-face.png' } },
    6: { class_type: 'LoadImage', inputs: { image: '/Users/alice/ref/pose.png' } },
    7: { class_type: 'CustomCloudNode', inputs: { api_key: 'sk-super-secret', endpoint: 'https://example.com' } },
    8: { class_type: 'EmptyLatentImage', inputs: { width: 832, height: 1216, batch_size: 1 } },
    9: { class_type: 'KSampler', inputs: { seed: 42, steps: 20, cfg: 7, model: ['2', 0], positive: ['3', 0], negative: ['4', 0], latent_image: ['8', 0] } },
    10: { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'out' } },
  }
}

test('exportWorkflowBundle：自动脱敏 secret 与本机绝对路径并保留 schema / meta / skill.md', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-bundle-export-'))
  cleanup.push(dir)
  const wf = sampleRichWorkflow()
  writeWorkflow(dir, 'portrait', wf)
  writeSchema(dir, 'portrait', {
    workflowHash: hashWorkflow(wf),
    vars: [{ name: 'api_key', bind: '7.inputs.api_key', secret: true, default: 'sk-super-secret' }],
  })
  writeMeta(dir, 'portrait', {
    title: '人像精绘',
    description: '带 LoRA 与敏感键测试',
    tags: ['portrait'],
    enabled: true,
    updatedBy: 'user',
    presets: { 默认: { api_key: 'sk-preset', steps: 22 } },
  })
  writeWorkflowSkill(dir, 'portrait', '# 人像经验\n- 推荐 22 步')

  const exported = exportWorkflowBundle(dir, 'portrait')
  assert.equal(exported.filename, 'portrait.cwb.zip')
  assert.equal(exported.manifest.format, WORKFLOW_BUNDLE_FORMAT)
  assert.equal(exported.manifest.hasSchema, true)
  assert.equal(exported.manifest.hasMeta, true)
  assert.equal(exported.manifest.hasSkill, true)
  assert.ok(exported.redactedCount >= 5, `期望脱敏至少 5 处，实际 ${exported.redactedCount}`)

  const parsed = parseWorkflowBundle(exported.buffer)
  assert.equal(parsed.workflow['5'].inputs.image, '')
  assert.equal(parsed.workflow['6'].inputs.image, '')
  assert.equal(parsed.workflow['7'].inputs.api_key, '')
  assert.equal(parsed.workflow['1'].inputs.ckpt_name, 'missing-sdxl.safetensors', '模型相对路径应完整保留')
  assert.equal(parsed.schema?.vars?.[0]?.default, undefined)
  assert.equal(parsed.meta?.presets?.默认?.api_key, undefined)
  assert.equal(parsed.meta?.presets?.默认?.steps, 22)
  assert.equal(parsed.meta?.updatedBy, undefined)
  assert.ok(parsed.skill?.includes('推荐 22 步'))
})

test('parseWorkflowBundle：拦截 zip-slip 路径穿越与超 16 MB 体积限制', () => {
  const evil = buildZip([
    { name: '../escape.json', data: Buffer.from('{}') },
  ])
  assert.throws(() => parseWorkflowBundle(evil), WorkflowBundleFormatError)

  const huge = Buffer.alloc(WORKFLOW_BUNDLE_MAX_BYTES + 1024)
  assert.throws(() => parseWorkflowBundle(huge), WorkflowBundleTooLargeError)
})

test('previewWorkflowBundle & commitWorkflowBundle：缺失检测与 modelMap 替身映射精准落盘', () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-bundle-src-'))
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-bundle-dst-'))
  cleanup.push(dirA, dirB)

  const wf = sampleRichWorkflow()
  writeWorkflow(dirA, 'shared', wf)
  writeSchema(dirA, 'shared', {
    workflowHash: hashWorkflow(wf),
    models: [{ name: 'missing-sdxl.safetensors', kind: 'checkpoint', nodeId: '1', primary: true }],
  })
  writeMeta(dirA, 'shared', { title: '跨机分享模板', description: '原描述', enabled: true })
  writeWorkflowSkill(dirA, 'shared', '# 跨机经验\n- 支持替身映射')

  const exported = exportWorkflowBundle(dirA, 'shared')
  const parsed = parseWorkflowBundle(exported.buffer)

  const available = new Set(['local-sdxl.safetensors', 'local-lora.safetensors'])
  const knownNodes = new Set(['CheckpointLoaderSimple', 'LoraLoader', 'CLIPTextEncode', 'LoadImage', 'EmptyLatentImage', 'KSampler', 'SaveImage'])
  const preview = previewWorkflowBundle(parsed, {
    knownNodes,
    availableModels: available,
    missingModels: (models, avail) => models.filter(m => !avail.has(m.name)).map(m => m.name),
    suggestModels: (avail, kind) => (kind === 'lora' ? ['local-lora.safetensors'] : ['local-sdxl.safetensors']).filter(n => avail.has(n)),
  })

  assert.deepEqual(preview.missingNodes, ['CustomCloudNode'])
  assert.ok(preview.missingModels.includes('missing-sdxl.safetensors'))
  assert.deepEqual(preview.suggestModels['missing-sdxl.safetensors'], ['local-sdxl.safetensors'])

  const committed = commitWorkflowBundle(dirB, parsed, {
    workflowId: 'shared-local',
    modelMap: {
      'missing-sdxl.safetensors': 'local-sdxl.safetensors',
      'missing-style.safetensors': 'local-lora.safetensors',
    },
  })

  assert.equal(committed.id, 'shared-local')
  assert.equal(committed.replacedModels, 2)
  assert.equal(committed.entry.workflow['1'].inputs.ckpt_name, 'local-sdxl.safetensors')
  assert.equal(committed.entry.workflow['2'].inputs.lora_name, 'local-lora.safetensors')
  assert.equal(committed.entry.schema?.models?.[0]?.name, 'local-sdxl.safetensors')
  assert.equal(committed.entry.schema?.workflowHash, hashWorkflow(committed.entry.workflow))
  assert.equal(committed.entry.meta?.title, '跨机分享模板')
  assert.ok(committed.entry.skill?.content.includes('支持替身映射'))

  // 同名再次导入未指定 overwrite → 抛 WorkflowExistsError
  assert.throws(() => commitWorkflowBundle(dirB, parsed, { workflowId: 'shared-local' }), WorkflowExistsError)

  const readBack = readEntry(dirB, 'shared-local')
  assert.equal(readBack?.workflow['1'].inputs.ckpt_name, 'local-sdxl.safetensors')
  assert.equal(buildSurface({ workflowId: 'x', workflow: readBack.workflow }).models[0].name, 'local-sdxl.safetensors')
})
