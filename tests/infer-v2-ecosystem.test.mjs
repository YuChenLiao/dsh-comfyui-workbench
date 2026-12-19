/**
 * IO 反推引擎 v2.1 生态补强与历史兼容垫片自检：
 * - ComfyUI 原生 definitions.subgraphs 展开
 * - UI 格式转换活跃链路断链拒写（防残损模板入库）及 allowBrokenLinks 逃生阀
 * - 磁盘历史断链模板在 inferSurface 中跳过僵尸裁剪以保留上游底模与提示词
 * - ImpactWildcardEncode（wildcard_text 优先于 populated_text）、DualCFGGuider、ToBasicPipe 提示词回溯
 * - Loader 环境键与 UI 伪下拉控件过滤，同时保留 .schema.json 显式声明优先权
 * - reconcileHistoricalVars 对历史 sidecar / preset 的迁移与剥离
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import {
  buildSurface,
  convertUiToApi,
  importWorkflowValue,
  inferSurface,
  reconcileHistoricalVars,
  WorkflowFormatError,
} from '../lib/workflow.js'

const cleanup = []
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

const BASE_OBJECT_INFO = {
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [['x.safetensors'], {}] } } },
  CLIPTextEncode: { input: { required: { text: ['STRING', {}], clip: ['CLIP', {}] } } },
  EmptyLatentImage: { input: { required: { width: ['INT', {}], height: ['INT', {}], batch_size: ['INT', {}] } } },
  KSampler: {
    input: {
      required: {
        model: ['MODEL', {}],
        seed: ['INT', {}],
        steps: ['INT', {}],
        cfg: ['FLOAT', {}],
        sampler_name: [['euler'], {}],
        scheduler: [['normal'], {}],
        positive: ['CONDITIONING', {}],
        negative: ['CONDITIONING', {}],
        latent_image: ['LATENT', {}],
        denoise: ['FLOAT', {}],
      },
    },
  },
  VAEDecode: { input: { required: { samples: ['LATENT', {}], vae: ['VAE', {}] } } },
  SaveImage: { input: { required: { images: ['IMAGE', {}], filename_prefix: ['STRING', {}] } } },
}

test('convertUiToApi：展开 ComfyUI 原生 definitions.subgraphs 并接通边界连线', () => {
  const ui = {
    version: 0.4,
    definitions: {
      subgraphs: [
        {
          id: 'sub-encode-uuid',
          inputNode: { id: -10 },
          outputNode: { id: -20 },
          nodes: [
            {
              id: 2,
              type: 'CLIPTextEncode',
              widgets_values: ['from subgraph'],
              inputs: [{ name: 'clip', type: 'CLIP', link: 101 }],
              outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [102] }],
            },
          ],
          links: [
            { id: 101, origin_id: -10, origin_slot: 0, target_id: 2, target_slot: 0, type: 'CLIP' },
            { id: 102, origin_id: 2, origin_slot: 0, target_id: -20, target_slot: 0, type: 'CONDITIONING' },
          ],
        },
      ],
    },
    nodes: [
      {
        id: 1,
        type: 'CheckpointLoaderSimple',
        widgets_values: ['x.safetensors'],
        inputs: [],
        outputs: [
          { name: 'MODEL', type: 'MODEL', links: [] },
          { name: 'CLIP', type: 'CLIP', links: [1] },
        ],
      },
      {
        id: 10,
        type: 'sub-encode-uuid',
        inputs: [{ name: 'clip', type: 'CLIP', link: 1 }],
        outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [2] }],
      },
      {
        id: 20,
        type: 'SaveImage',
        widgets_values: ['out'],
        inputs: [{ name: 'images', type: 'IMAGE', link: 2 }],
        outputs: [],
      },
    ],
    links: [
      [1, 1, 1, 10, 0, 'CLIP'],
      [2, 10, 0, 20, 0, 'IMAGE'],
    ],
  }

  const converted = convertUiToApi(ui, BASE_OBJECT_INFO)
  assert.ok(converted.workflow['10:2'], '子图内部节点应被命名空间展开为 10:2')
  assert.equal(converted.workflow['10:2'].class_type, 'CLIPTextEncode')
  assert.deepEqual(converted.workflow['10:2'].inputs.clip, ['1', 1], '子图输入连线应直连外层节点 1')
  assert.deepEqual(converted.workflow['20'].inputs.images, ['10:2', 0], '子图输出连线应接续外层节点 20')
  assert.equal(converted.danglingLinks, undefined)
})

test('importWorkflowValue：活跃输出链路存在断链时默认拒绝写入残损模板', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-dangling-'))
  cleanup.push(dir)

  const brokenUi = {
    version: 0.4,
    nodes: [
      { id: 1, type: 'MissingCustomGenerator', inputs: [], outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [1] }] },
      { id: 2, type: 'SaveImage', widgets_values: ['out'], inputs: [{ name: 'images', type: 'IMAGE', link: 1 }], outputs: [] },
    ],
    links: [[1, 1, 0, 2, 0, 'IMAGE']],
  }

  assert.throws(
    () => importWorkflowValue(dir, brokenUi, 'broken-demo', { objectInfo: BASE_OBJECT_INFO }),
    (err) => err instanceof WorkflowFormatError && /MissingCustomGenerator/.test(err.message),
  )
  assert.deepEqual(fs.readdirSync(dir), [], '拒绝后不应落盘任何残损文件')

  // 显式传 allowBrokenLinks: true 仍可导入排障
  const forced = importWorkflowValue(dir, brokenUi, 'broken-demo', { objectInfo: BASE_OBJECT_INFO, allowBrokenLinks: true })
  assert.equal(forced.id, 'broken-demo')
})

test('inferSurface：历史断链模板放弃僵尸节点裁剪以保留上游底模与提示词', () => {
  const wf = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'main.safetensors' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: 'hero', clip: ['1', 1] } },
    // 缺少节点 6，SaveImage 悬空
    7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
  }
  const inferred = inferSurface(wf)
  assert.ok(inferred.models.some(m => m.name === 'main.safetensors'), '断链时不应误裁上游底模')
  assert.ok(inferred.slots.some(s => s.bind === '2.inputs.text'), '断链时不应误裁上游文本节点')
  assert.ok(inferred.notes.some(n => n.includes('跳过孤立节点裁剪')))
})

test('inferSurface：支持 ImpactWildcardEncode / DualCFGGuider / ToBasicPipe 与 Loader 环境键过滤', () => {
  const wf = {
    1: { class_type: 'UNETLoader', inputs: { unet_name: 'flux.safetensors', weight_dtype: 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: 't5.safetensors', type: 'flux', device: 'default' } },
    3: {
      class_type: 'ImpactWildcardEncode',
      inputs: {
        wildcard_text: 'a cat',
        populated_text: 'a cat expanded',
        'Select to add LoRA': 'Select the LoRA',
        'Select to add Wildcard': 'Select Wildcard',
        clip: ['2', 0],
      },
    },
    4: { class_type: 'CLIPTextEncode', inputs: { text: 'bad', clip: ['2', 0] } },
    5: { class_type: 'ToBasicPipe', inputs: { model: ['1', 0], positive: ['3', 0], negative: ['4', 0] } },
    6: { class_type: 'DualCFGGuider', inputs: { cond1: ['3', 0], cond2: ['3', 0], negative: ['4', 0] } },
    7: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, basic_pipe: ['5', 0], guider: ['6', 0] } },
    8: { class_type: 'SaveImage', inputs: { images: ['7', 0] } },
  }

  const surface = buildSurface({ workflowId: 'eco', workflow: wf })
  const names = surface.inputs.map(s => s.name)
  assert.ok(names.includes('prompt'), 'wildcard_text 应识别为 prompt')
  assert.equal(surface.inputs.find(s => s.name === 'prompt')?.bind, '3.inputs.wildcard_text')
  assert.ok(!names.includes('populated_text'), '存在 wildcard_text 时应跳过镜像字段 populated_text')
  assert.ok(names.includes('negative_prompt'))
  for (const hidden of ['weight_dtype', 'type', 'device', 'Select to add LoRA', 'Select to add Wildcard']) {
    assert.ok(!names.includes(hidden), `${hidden} 应被过滤`)
  }

  // .schema.json 显式声明优先权：显式写回 weight_dtype 时应保留
  const withSchema = buildSurface({
    workflowId: 'eco',
    workflow: wf,
    schema: { vars: [{ name: 'weight_dtype', bind: '1.inputs.weight_dtype', type: 'string', label: '精度' }] },
  })
  assert.ok(withSchema.inputs.some(s => s.name === 'weight_dtype'), 'schema 显式声明应覆盖过滤规则')
})

test('reconcileHistoricalVars：自动迁移唯一 bind 匹配的旧键并剥离已过滤旧键', () => {
  const slots = [
    { name: 'prompt', bind: '3.inputs.wildcard_text', label: '提示词', type: 'string', required: false, group: 'basic' },
    { name: 'steps', bind: '7.inputs.steps', label: '步数', type: 'number', required: false, group: 'advanced' },
  ]
  const res = reconcileHistoricalVars(slots, {
    wildcard_text: 'old prompt',
    steps: 25,
    weight_dtype: 'default',
  })
  assert.deepEqual(res.vars, { prompt: 'old prompt', steps: 25 })
  assert.deepEqual(res.migrated, ['wildcard_text→prompt'])
  assert.deepEqual(res.dropped, ['weight_dtype'])
})
