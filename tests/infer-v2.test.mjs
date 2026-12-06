/**
 * 工作流 IO 反推引擎 v2 自检（Tasks 3.1 & 3.2）：
 * - 输出反向可达性裁剪（跳过僵尸节点）+ UI 噪声键（control_after_generate / upload）过滤
 * - CFGGuider / BasicGuider / FluxGuidance / ConditioningZeroOut / 视频节点 & 深层空默认文本回溯
 * - 1:N bind 数组联动与全链路 matchesBind（applyVariables / applyOverrides / workflowInspect / workflowEdit）
 * - 下游消费角色反推（ControlNet/Pose/Inpaint/IPAdapter/Redux/VAEEncode/Upscale）提升 compose 配槽
 * - enrichSurfaceWithObjectInfo 纯同步渐进增强（COMBO/min/max/step/tooltip/output_node）
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import {
  applyVariables,
  buildSurface,
  enrichSurfaceWithObjectInfo,
  inferSurface,
  matchesBind,
} from '../lib/workflow.js'
import {
  applyOverrides,
  planSlots,
  workflowEditTool,
} from '../lib/index.js'

const cleanup = []
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

test('Task 3.1：裁剪未连向输出的僵尸节点，并过滤 control_after_generate / upload 噪声键', () => {
  const wf = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'main.safetensors' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: 'hero', clip: ['1', 1] } },
    3: { class_type: 'KSampler', inputs: { seed: 42, control_after_generate: 'randomize', steps: 20, model: ['1', 0], positive: ['2', 0], negative: ['2', 0], latent_image: ['4', 0] } },
    4: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
    5: { class_type: 'LoadImage', inputs: { image: 'in.png', upload: 'image' } },
    6: { class_type: 'SaveImage', inputs: { filename_prefix: 'out', images: ['3', 0] } },
    // 僵尸分支：完全没连向 SaveImage
    98: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'zombie.safetensors' } },
    99: { class_type: 'CLIPTextEncode', inputs: { text: 'orphan_should_not_appear', clip: ['98', 1] } },
  }
  // 让 LoadImage 也连入 KSampler 避免它本身被当僵尸
  wf['3'].inputs.latent_image = ['5', 0]

  const inferred = inferSurface(wf)
  const names = inferred.slots.map(s => s.name)
  assert.ok(!names.includes('text_99'), '僵尸文本节点不该进入 inputs')
  assert.ok(!names.includes('control_after_generate'), 'control_after_generate 应被过滤')
  assert.ok(!names.includes('upload'), 'upload 应被过滤')
  assert.ok(inferred.models.every(m => m.name !== 'zombie.safetensors'), '僵尸模型节点不应进入 models')
  assert.ok(inferred.notes.some(n => n.includes('孤立节点')))
})

test('Task 3.1：支持 Flux BasicGuider/FluxGuidance、ConditioningZeroOut、深层链路、防环与空默认串', () => {
  const wf = {
    1: { class_type: 'UNETLoader', inputs: { unet_name: 'flux1-dev.safetensors' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 0] } }, // 空默认串！
    3: { class_type: 'ConditioningCombine', inputs: { conditioning_1: ['2', 0] } },
    4: { class_type: 'ConditioningSetTimestepRange', inputs: { conditioning: ['3', 0] } },
    5: { class_type: 'ConditioningSetArea', inputs: { conditioning: ['4', 0] } },
    6: { class_type: 'ConditioningSetMask', inputs: { conditioning: ['5', 0] } },
    7: { class_type: 'FluxGuidance', inputs: { guidance: 3.5, conditioning: ['6', 0] } },
    8: { class_type: 'BasicGuider', inputs: { model: ['1', 0], conditioning: ['7', 0] } },
    9: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['7', 0] } },
    10: { class_type: 'SamplerCustomAdvanced', inputs: { guider: ['8', 0], positive: ['7', 0], negative: ['9', 0], noise_seed: 1 } },
    11: { class_type: 'SaveImage', inputs: { filename_prefix: 'flux', images: ['10', 0] } },
  }
  const surface = buildSurface({ workflowId: 'flux-deep', workflow: wf })
  const prompt = surface.inputs.find(s => s.name === 'prompt')
  assert.ok(prompt, '深层空默认值正向提示词必须识别为 prompt')
  assert.equal(prompt.bind, '2.inputs.text')
  assert.equal(prompt.group, 'basic')
  assert.ok(surface.inputs.some(s => s.name === 'guidance'), 'FluxGuidance.guidance 应保留')

  // 防环：自引用/互引用节点不会死循环
  const cyclic = {
    1: { class_type: 'ConditioningCombine', inputs: { conditioning_1: ['2', 0] } },
    2: { class_type: 'ConditioningCombine', inputs: { conditioning_1: ['1', 0] } },
    3: { class_type: 'BasicGuider', inputs: { conditioning: ['1', 0] } },
    4: { class_type: 'SaveImage', inputs: { images: ['3', 0] } },
  }
  assert.doesNotThrow(() => inferSurface(cyclic))
})

test('Task 3.1：视频工作流保留 length / fps / shift / guidance 高频优先级并识别 VHS_VideoCombine 输出', () => {
  const fillerInputs = {}
  for (let i = 1; i <= 30; i += 1) fillerInputs[`extra_knob_${i}`] = i
  const wf = {
    1: { class_type: 'WanVideoSampler', inputs: { seed: 1, steps: 30, shift: 5.0, guidance: 6.0, ...fillerInputs } },
    2: { class_type: 'EmptyHunyuanLatentVideo', inputs: { width: 832, height: 480, length: 49, fps: 16, batch_size: 1 } },
    3: { class_type: 'VHS_VideoCombine', inputs: { frame_rate: 16, images: ['1', 0] } },
  }
  wf['1'].inputs.latent_image = ['2', 0]

  const inferred = inferSurface(wf)
  const names = inferred.slots.map(s => s.name)
  for (const key of ['seed', 'steps', 'shift', 'guidance', 'width', 'height', 'length', 'fps', 'frame_rate']) {
    assert.ok(names.includes(key), `视频高频旋钮 ${key} 在超 24 参数截断后必须保留`)
  }
  assert.equal(inferred.outputs[0]?.kind, 'video')
})

test('Task 3.2：一对多 bind 数组联动（双路宽高、同值 seed、SDXL text_g/text_l）与全链路 matchesBind', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-multibind-'))
  cleanup.push(dir)
  const wf = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sdxl.safetensors' } },
    2: { class_type: 'CLIPTextEncodeSDXL', inputs: { text_g: 'a girl', text_l: 'a girl', width: 1024, height: 1024, clip: ['1', 1] } },
    3: { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    4: { class_type: 'KSampler', inputs: { seed: 99, steps: 20, model: ['1', 0], positive: ['2', 0], negative: ['2', 0], latent_image: ['3', 0] } },
    5: { class_type: 'SaveImage', inputs: { filename_prefix: 'x', images: ['4', 0] } },
  }
  const surface = buildSurface({ workflowId: 'sdxl-dual', workflow: wf })
  const promptSlot = surface.inputs.find(s => s.name === 'prompt')
  const widthSlot = surface.inputs.find(s => s.name === 'width')
  assert.deepEqual(promptSlot?.bind, ['2.inputs.text_g', '2.inputs.text_l'])
  assert.deepEqual(widthSlot?.bind, ['2.inputs.width', '3.inputs.width'])
  assert.equal(matchesBind(widthSlot?.bind, '3.inputs.width'), true)

  // applyVariables 同步更新所有绑定点
  const applied = applyVariables(wf, surface.inputs, { prompt: 'cyber girl', width: 1216 })
  assert.equal(applied.workflow['2'].inputs.text_g, 'cyber girl')
  assert.equal(applied.workflow['2'].inputs.text_l, 'cyber girl')
  assert.equal(applied.workflow['2'].inputs.width, 1216)
  assert.equal(applied.workflow['3'].inputs.width, 1216)

  // applyOverrides 识别数组里第二个节点路径
  const over = applyOverrides(structuredClone(wf), surface, {}, [{ nodeId: '3', input: 'width', value: 896 }])
  assert.equal(over.viaVars, 1)
  assert.equal(over.vars.width, 896)

  // workflow_edit 也应拦截被数组 bind 控制的第二个节点路径
  fs.writeFileSync(path.join(dir, 'sdxl-dual.json'), JSON.stringify(wf))
  const editTool = workflowEditTool({ workflowsDir: dir, overrides: new Map() })
  return editTool.execute({
    workflowId: 'sdxl-dual',
    patches: [{ nodeId: '3', input: 'width', value: 768 }],
  }).then(res => {
    assert.equal(res.ok, false)
    assert.equal(res.code, 'param_bound')
  })
})

test('Task 3.2：下游消费角色反推写入 label/hint 并提升 planSlots 配槽准确率（不改稳定 name）', () => {
  const wf = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sdxl.safetensors' } },
    10: { class_type: 'LoadImage', inputs: { image: '' } },
    11: { class_type: 'LoadImage', inputs: { image: '' } },
    12: { class_type: 'LoadImage', _meta: { title: '作者自定义名称' }, inputs: { image: '' } },
    20: { class_type: 'OpenposePreprocessor', inputs: { image: ['10', 0] } },
    21: { class_type: 'ControlNetApply', inputs: { image: ['20', 0] } },
    22: { class_type: 'VAEEncodeForInpaint', inputs: { pixels: ['11', 0] } },
    23: { class_type: 'IPAdapterApply', inputs: { image: ['12', 0] } },
    30: { class_type: 'KSampler', inputs: { seed: 1, model: ['1', 0], positive: ['21', 0], negative: ['23', 0], latent_image: ['22', 0] } },
    40: { class_type: 'SaveImage', inputs: { images: ['30', 0] } },
  }
  const surface = buildSurface({ workflowId: 'multi-img', workflow: wf })
  const imgSlots = surface.inputs.filter(s => s.type === 'image')
  assert.equal(imgSlots[0]?.name, 'image', '稳定 slot.name 不随意改动')
  assert.match(imgSlots[0]?.label ?? '', /姿势/)
  assert.match(imgSlots[1]?.label ?? '', /重绘/)
  assert.equal(imgSlots[2]?.label, '作者自定义名称', '作者显式标题必须保留')
  assert.match(imgSlots[2]?.hint ?? '', /IP-Adapter/)

  const plan = planSlots(imgSlots, ['base', 'pose'])
  assert.equal(plan.assumptions.length, 0, '经下游消费角色标注后不再靠盲猜顺序')
  assert.equal(plan.assignments.find(a => a.role === 'pose')?.slot, 'image')
  assert.equal(plan.assignments.find(a => a.role === 'base')?.slot, 'image_11')
})

test('Task 3.2：enrichSurfaceWithObjectInfo 纯同步补齐枚举、数值约束、tooltip 与 output_node（含超长截断）', () => {
  const bigSamplers = Array.from({ length: 120 }, (_, i) => `sampler_${i}`)
  const wf = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sdxl.safetensors' } },
    2: { class_type: 'LoadImage', inputs: { image: 'a.png' } },
    3: { class_type: 'KSampler', inputs: { seed: 1, steps: 20, cfg: 7, sampler_name: 'sampler_99', model: ['1', 0], positive: ['4', 0], negative: ['4', 0], latent_image: ['2', 0] } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: 'hi', clip: ['1', 1] } },
    5: { class_type: 'CustomSink', inputs: { images: ['3', 0] } },
  }
  const base = buildSurface({ workflowId: 'enrich-test', workflow: wf })
  const snapshotBefore = structuredClone(base)

  const objectInfo = {
    CheckpointLoaderSimple: { input: { required: {} } },
    LoadImage: { input: { required: { image: [['a.png', 'b.png'], { tooltip: '输入图像' }] } } },
    KSampler: {
      input: {
        required: {
          steps: ['INT', { min: 1, max: 100, step: 1, tooltip: '采样步数' }],
          cfg: ['FLOAT', { min: 1.0, max: 30.0, step: 0.5 }],
          sampler_name: [bigSamplers, { tooltip: '采样算法' }],
        },
      },
    },
    CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }] } } },
    CustomSink: { input: { required: {} }, output_node: true },
  }

  const enriched = enrichSurfaceWithObjectInfo(base, objectInfo, wf)
  assert.deepEqual(base, snapshotBefore, '不得原地修改入参 surface')

  const sampler = enriched.inputs.find(s => s.name === 'sampler_name')
  assert.equal(sampler?.type, 'enum')
  assert.equal(sampler?.options?.length, 80, '超长列表截断到 80')
  assert.ok(sampler?.options?.includes('sampler_99'), '截断时仍须保留当前默认值')
  assert.match(sampler?.hint ?? '', /已截断/)

  const steps = enriched.inputs.find(s => s.name === 'steps')
  assert.equal(steps?.min, 1)
  assert.equal(steps?.max, 100)
  assert.equal(steps?.step, 1)
  assert.equal(steps?.hint, '采样步数')

  const img = enriched.inputs.find(s => s.name === 'image')
  assert.equal(img?.type, 'image', 'LoadImage.image 不得被 COMBO 降级为 enum')
  assert.equal(img?.hint, '输入图像')

  assert.equal(enriched.outputs[0]?.outputNode, true)
})
