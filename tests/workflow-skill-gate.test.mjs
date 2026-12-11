/**
 * 单元 A1 自检：
 * - `<id>.skill.md` 原子读写、16 KB 限制、expectSkillHash 乐观锁、append 模式、摘要提取
 * - SkillReadGate 必读门禁：with-skill / always / off 三模式
 * - `comfyui_workflow` list 不回全文仅给 hasSkill + skillSummary；inspect 返回全文并放行
 * - `comfyui_workflow_edit` 更新 Skill 刷新当前会话已读，自动使其他会话旧 hash 失效
 * - `comfyui_run` / `comfyui_run_batch` 拦截未读与变更后重锁；`comfyui_rerun` 显式豁免
 * - 跨 bundle 通过 `getProcessSlot('cwb.skillReadGate')` 共享状态
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import {
  extractSkillHighlights,
  extractSkillSummary,
  getSharedSkillReadGate,
  pathsOf,
  readEntry,
  readWorkflowSkill,
  removeWorkflow,
  SKILL_MAX_BYTES,
  SKILL_SOFT_WARN_BYTES,
  SkillReadGate,
  writeWorkflow,
  writeWorkflowSkill,
} from '../lib/workflow.js'
import {
  composeTool,
  listWorkflows,
  rerunTool,
  runBatchTool,
  runTool,
  workflowEditTool,
  workflowTool,
} from '../packages/core/dist/tools/index.js'
import { getProcessSlot } from '../packages/core/dist/foundation/index.js'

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

function makeFakeClient() {
  let seq = 0
  return {
    baseUrl: 'http://127.0.0.1:8188',
    lastInfoWasCached: false,
    objectInfo: async () => ({
      CheckpointLoaderSimple: { input: {}, output: [], output_node: false },
      CLIPTextEncode: { input: {}, output: [], output_node: false },
      EmptyLatentImage: { input: {}, output: [], output_node: false },
      KSampler: { input: {}, output: [], output_node: false },
      SaveImage: { input: {}, output: [], output_node: true },
    }),
    queuePrompt: async () => {
      seq += 1
      return { promptId: `pid-${seq}`, warnings: [] }
    },
    queue: async () => ({ running: [], pending: [] }),
    history: async () => ({}),
    view: async () => new Uint8Array(),
    interrupt: async () => {},
  }
}

function makeDeps(dir, outDir, options = {}) {
  fs.mkdirSync(outDir, { recursive: true })
  const runsMap = new Map()
  return {
    client: makeFakeClient(),
    workflowsDir: dir,
    outputDir: outDir,
    assertWritable: () => {},
    timeoutMs: 30_000,
    pollIntervalMs: 50,
    runWait: () => 'async',
    overrides: new Map(),
    skillGate: options.skillGate ?? new SkillReadGate(),
    workflowSkillGate: () => options.mode ?? 'with-skill',
    runs: {
      submit: (promptId, workflowId, batchId, callId) => {
        runsMap.set(promptId, { promptId, workflowId, batchId, callId, state: 'queued', submittedAt: Date.now() })
      },
      update: (promptId, patch) => {
        const cur = runsMap.get(promptId)
        if (cur !== undefined) runsMap.set(promptId, { ...cur, ...patch })
      },
      get: promptId => runsMap.get(promptId),
      list: () => [...runsMap.values()],
      activeCount: () => 0,
      flush: () => {},
    },
  }
}

test('writeWorkflowSkill / readWorkflowSkill：原子写入、16 KB 拦截、expectSkillHash 乐观锁与 append 模式', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-skill-io-'))
  cleanup.push(dir)
  writeWorkflow(dir, 'demo', sampleWorkflow())

  const w1 = writeWorkflowSkill(dir, 'demo', '# 动漫插画通用规范\n- 建议开启 hires\n')
  assert.equal(w1.cleared, false)
  assert.equal(w1.skillHash.length, 12)
  assert.equal(extractSkillSummary('# 动漫插画通用规范\n- 建议开启 hires\n'), '动漫插画通用规范')

  const read1 = readWorkflowSkill(dir, 'demo')
  assert.equal(read1?.hash, w1.skillHash)
  assert.equal(readEntry(dir, 'demo')?.skill?.hash, w1.skillHash)

  // 替换已有非空 Skill 缺 expectSkillHash 或给错均拒绝
  assert.throws(() => writeWorkflowSkill(dir, 'demo', '新内容'), /expectSkillHash/)
  assert.throws(() => writeWorkflowSkill(dir, 'demo', '新内容', { expectSkillHash: 'deadbeef0000' }), /已被改动/)

  // append 模式直接追加并刷新哈希
  const w2 = writeWorkflowSkill(dir, 'demo', '## 新增避坑\n- 不要开太高 CFG', { mode: 'append' })
  assert.notEqual(w2.skillHash, w1.skillHash)
  assert.ok(readWorkflowSkill(dir, 'demo')?.content.includes('不要开太高 CFG'))

  // 超过 16 KB 被拒
  const oversized = 'a'.repeat(SKILL_MAX_BYTES + 10)
  assert.throws(() => writeWorkflowSkill(dir, 'demo', oversized, { expectSkillHash: w2.skillHash }), /16 KB/)

  // removeWorkflow 联动删除 .skill.md
  assert.equal(fs.existsSync(pathsOf(dir, 'demo').skill), true)
  assert.equal(removeWorkflow(dir, 'demo'), true)
  assert.equal(fs.existsSync(pathsOf(dir, 'demo').skill), false)
})

test('SkillReadGate 闭环：未读拦截 → inspect 放行 → edit 更新后他会话重锁 & 当前会话免重读', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-skill-gate-'))
  const outDir = path.join(dir, 'out')
  cleanup.push(dir)
  writeWorkflow(dir, 'anime', sampleWorkflow())
  const { skillHash: h1 } = writeWorkflowSkill(dir, 'anime', '# 出图经验\n- 提示词建议加 masterpiece')

  const gate = new SkillReadGate()
  const deps = makeDeps(dir, outDir, { skillGate: gate, mode: 'with-skill' })
  const wfTool = workflowTool(deps)
  const run = runTool(deps)
  const edit = workflowEditTool(deps)
  const batch = runBatchTool(deps)

  // 列表仅给 hasSkill + skillSummary，不透出全量 skill
  const listed = await listWorkflows(deps, {})
  const item = listed.workflows.find(row => row.workflowId === 'anime')
  assert.equal(item.hasSkill, true)
  assert.equal(item.skillSummary, '出图经验')
  assert.equal('skill' in item, false)

  // 会话 A 未 inspect 直接 run → 拦截
  const blockedRun = await run.execute({ workflow: { id: 'anime' }, vars: { prompt: 'girl' } }, { sessionId: 'sess-A' })
  assert.equal(blockedRun.ok, false)
  assert.equal(blockedRun.code, 'workflow_skill_unread')
  assert.equal(blockedRun.workflowId, 'anime')
  assert.equal(blockedRun.skillHash, h1)

  // 批量未 inspect 同样拦截并透出 workflow_skill_unread
  const blockedBatch = await batch.execute(
    { workflow: { id: 'anime' }, runs: [{ vars: { prompt: 'girl' } }] },
    { sessionId: 'sess-A' },
  )
  assert.equal(blockedBatch.ok, false)
  assert.equal(blockedBatch.results[0].code, 'workflow_skill_unread')
  assert.equal(blockedBatch.results[0].skillHash, h1)

  // 仅看 nodeId 不算已读完整 Skill
  await wfTool.execute({ workflowId: 'anime', nodeId: '5' }, { sessionId: 'sess-A' })
  const stillBlocked = await run.execute({ workflow: { id: 'anime' }, vars: { prompt: 'girl' } }, { sessionId: 'sess-A' })
  assert.equal(stillBlocked.code, 'workflow_skill_unread')

  // 会话 A inspect → 拿到全文并解锁
  const inspected = await wfTool.execute({ workflowId: 'anime' }, { sessionId: 'sess-A' })
  assert.equal(inspected.ok, true)
  assert.equal(inspected.hasSkill, true)
  assert.equal(inspected.skillHash, h1)
  assert.ok(String(inspected.skill).includes('masterpiece'))

  const okRunA = await run.execute({ workflow: { id: 'anime' }, vars: { prompt: 'girl' } }, { sessionId: 'sess-A' })
  assert.equal(okRunA.ok, true)

  // 会话 B 尚未 inspect → 依然拦截
  const blockedB = await run.execute({ workflow: { id: 'anime' }, vars: { prompt: 'girl' } }, { sessionId: 'sess-B' })
  assert.equal(blockedB.code, 'workflow_skill_unread')

  // 会话 B 先 inspect，再经由会话 A 调用 workflow_edit 覆盖更新 Skill
  await wfTool.execute({ workflowId: 'anime' }, { sessionId: 'sess-B' })
  const badEdit = await edit.execute({ workflowId: 'anime', skill: '覆盖但没带锁' }, { sessionId: 'sess-A' })
  assert.equal(badEdit.ok, false)
  assert.equal(badEdit.code, 'skill_hash_mismatch')

  const edited = await edit.execute(
    { workflowId: 'anime', skill: '# 新版经验\n- 改为 25 步', expectSkillHash: h1 },
    { sessionId: 'sess-A' },
  )
  assert.equal(edited.ok, true)
  assert.equal(edited.skillUpdated, true)
  assert.notEqual(edited.skillHash, h1)

  // 写入者（sess-A）已刷新哈希可直接跑；旧会话（sess-B）所持 h1 失效被重锁
  const okAfterEditA = await run.execute({ workflow: { id: 'anime' }, vars: { prompt: 'girl' } }, { sessionId: 'sess-A' })
  assert.equal(okAfterEditA.ok, true)

  const staleBlockedB = await run.execute({ workflow: { id: 'anime' }, vars: { prompt: 'girl' } }, { sessionId: 'sess-B' })
  assert.equal(staleBlockedB.ok, false)
  assert.equal(staleBlockedB.code, 'workflow_skill_unread')
  assert.equal(staleBlockedB.skillHash, edited.skillHash)

  // 会话 B 重新 inspect 后放行
  await wfTool.execute({ workflowId: 'anime' }, { sessionId: 'sess-B' })
  const okAfterReinspectB = await run.execute({ workflow: { id: 'anime' }, vars: { prompt: 'girl' } }, { sessionId: 'sess-B' })
  assert.equal(okAfterReinspectB.ok, true)
})

test('三种模式（with-skill / always / off）与 comfyui_rerun 显式豁免', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-skill-modes-'))
  const outDir = path.join(dir, 'out')
  cleanup.push(dir)
  writeWorkflow(dir, 'plain', sampleWorkflow())
  writeWorkflow(dir, 'guided', sampleWorkflow())
  writeWorkflowSkill(dir, 'guided', '# 指引\n- 注意分辨率')

  const sampleImg = path.join(outDir, 'sample.png')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(sampleImg, 'png')
  fs.writeFileSync(`${sampleImg}.json`, JSON.stringify({ workflowId: 'guided', vars: { prompt: 'old' } }))

  // always：无 .skill.md 的模板未 inspect 也要拦；rerun 豁免
  const gateAlways = new SkillReadGate()
  const depsAlways = makeDeps(dir, outDir, { skillGate: gateAlways, mode: 'always' })
  const blockedPlain = await runTool(depsAlways).execute({ workflow: { id: 'plain' }, vars: { prompt: 'hi' } }, { sessionId: 's1' })
  assert.equal(blockedPlain.ok, false)
  assert.equal(blockedPlain.code, 'workflow_skill_unread')

  const rerunOk = await rerunTool(depsAlways).execute({ from: sampleImg }, { sessionId: 's1' })
  assert.equal(rerunOk.ok, true)

  // off：有 .skill.md 也直接放行
  const gateOff = new SkillReadGate()
  const depsOff = makeDeps(dir, outDir, { skillGate: gateOff, mode: 'off' })
  const runOff = await runTool(depsOff).execute({ workflow: { id: 'guided' }, vars: { prompt: 'hi' } }, { sessionId: 's1' })
  assert.equal(runOff.ok, true)
})

test('默认 getSharedSkillReadGate 经 getProcessSlot 跨模块共享', () => {
  const g1 = getSharedSkillReadGate()
  const g2 = getProcessSlot('cwb.skillReadGate', () => new SkillReadGate())
  assert.equal(g1, g2)
})

test('上下文优化：highlights 提纯、section=skill 轻量读、options 裁剪与 4 KB 软提醒', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-skill-opt-'))
  const outDir = path.join(dir, 'out')
  cleanup.push(dir)
  const wf = sampleWorkflow()
  wf['5'].inputs.sampler_name = 'sampler-35'
  writeWorkflow(dir, 'opt', wf)

  const md = '# 标题很空洞\n- 必用 Euler a\n- CFG 严格保持 5~7\n'
  assert.equal(extractSkillSummary(md), '标题很空洞')
  assert.equal(extractSkillHighlights(md), '必用 Euler a；CFG 严格保持 5~7')
  const fm = '---\nsummary: Frontmatter 摘要\n---\n# 标题\n- 正文规则\n'
  assert.equal(extractSkillSummary(fm), 'Frontmatter 摘要')

  const { skillHash: h1, skillAck: ack1, overSoftLimit } = writeWorkflowSkill(dir, 'opt', md)
  assert.equal(overSoftLimit, false)
  assert.equal(ack1.length, 12)

  // list 仅透出 skillSummary + skillHighlights，不透出 skillAck 与全文
  const gate = new SkillReadGate()
  const manySamplers = Array.from({ length: 40 }, (_, i) => `sampler-${i}`)
  const deps = makeDeps(dir, outDir, { skillGate: gate, mode: 'with-skill' })
  deps.client = {
    ...makeFakeClient(),
    objectInfo: async () => ({
      CheckpointLoaderSimple: { input: {}, output: [], output_node: false },
      CLIPTextEncode: { input: {}, output: [], output_node: false },
      EmptyLatentImage: { input: {}, output: [], output_node: false },
      KSampler: { input: { required: { sampler_name: [manySamplers] } }, output: [], output_node: false },
      SaveImage: { input: {}, output: [], output_node: true },
    }),
  }

  const listed = await listWorkflows(deps, {})
  const item = listed.workflows.find(row => row.workflowId === 'opt')
  assert.equal(item.skillSummary, '标题很空洞')
  assert.equal(item.skillHighlights, '必用 Euler a；CFG 严格保持 5~7')
  assert.equal('skillAck' in item, false)

  // section='nodes' 只看节点清单，不误解锁门禁
  const wfTool = workflowTool(deps)
  const nodesOnly = await wfTool.execute({ workflowId: 'opt', section: 'nodes' }, { sessionId: 'sess-opt' })
  assert.equal(nodesOnly.ok, true)
  assert.equal('skill' in nodesOnly, false)
  assert.equal('inputs' in nodesOnly, false)
  assert.ok(Array.isArray(nodesOnly.nodes))
  const blockedAfterNodes = await runTool(deps).execute({ workflow: { id: 'opt' }, vars: { prompt: 'hi' } }, { sessionId: 'sess-opt' })
  assert.equal(blockedAfterNodes.code, 'workflow_skill_unread')
  assert.equal('skillAck' in blockedAfterNodes, false, '未读拦截绝不能泄露 skillAck')
  assert.deepEqual(blockedAfterNodes.recommendedInspect, { workflowId: 'opt', section: 'skill' })

  // section='skill' 超轻量读取：不回 inputs / nodes，但直接解锁并给 skillAck
  const skillOnly = await wfTool.execute({ workflowId: 'opt', section: 'skill' }, { sessionId: 'sess-opt' })
  assert.equal(skillOnly.ok, true)
  assert.equal(skillOnly.section, 'skill')
  assert.equal(skillOnly.skillHash, h1)
  assert.equal(skillOnly.skillAck, ack1)
  assert.ok(String(skillOnly.skill).includes('Euler a'))
  assert.equal('inputs' in skillOnly, false)
  assert.equal('nodes' in skillOnly, false)

  const okRun = await runTool(deps).execute({ workflow: { id: 'opt' }, vars: { prompt: 'hi' } }, { sessionId: 'sess-opt' })
  assert.equal(okRun.ok, true)

  // 默认 inspect 对 >25 项的 options 裁剪，传 includeAllOptions: true 返回全量
  const trimmedInspect = await wfTool.execute({ workflowId: 'opt', section: 'surface' }, { sessionId: 'sess-opt' })
  assert.equal(typeof trimmedInspect.nodes, 'number', 'section=surface 应省略 nodes 数组清单，只保留数量')
  assert.equal(Array.isArray(trimmedInspect.nodes), false, 'section=surface 不应返回 nodes 数组')
  const ckptSlotTrimmed = trimmedInspect.inputs.find(slot => slot.optionsTruncated === true)
  assert.ok(ckptSlotTrimmed !== undefined, '超过 25 项的枚举应被裁剪')
  assert.equal(ckptSlotTrimmed.options.length, 25)
  assert.equal(ckptSlotTrimmed.optionsCount, 40)
  assert.equal(ckptSlotTrimmed.options.includes('sampler-35'), true, '默认选中项必须保留在裁剪后的预览中')

  const fullInspect = await wfTool.execute({ workflowId: 'opt', includeAllOptions: true }, { sessionId: 'sess-opt' })
  const ckptSlotFull = fullInspect.inputs.find(slot => slot.optionsCount !== undefined || (Array.isArray(slot.options) && slot.options.length === 40))
  assert.equal(ckptSlotFull.options.length, 40)

  // 超过 4 KB 软阈值写入成功并给出精简提示
  const longText = `# 规范\n${'- 规则条目\n'.repeat(300)}`
  assert.ok(Buffer.byteLength(longText, 'utf8') > SKILL_SOFT_WARN_BYTES)
  const editRes = await workflowEditTool(deps).execute(
    { workflowId: 'opt', skill: longText, expectSkillHash: h1 },
    { sessionId: 'sess-opt' },
  )
  assert.equal(editRes.ok, true)
  assert.ok(editRes.skillBytes > SKILL_SOFT_WARN_BYTES)
  assert.match(editRes.skillWarning ?? '', /合并精简/)
  assert.ok(typeof editRes.skillAck === 'string' && editRes.skillAck !== ack1)
})

test('上下文生命周期保护：skillAck 抗重启自证、拒绝伪造/过期 ack、无 sessionId 不串门、contextEpoch 压缩失效', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-skill-life-'))
  const outDir = path.join(dir, 'out')
  cleanup.push(dir)
  writeWorkflow(dir, 'life', sampleWorkflow())
  const { skillHash: h1, skillAck: ack1 } = writeWorkflowSkill(dir, 'life', '# 生图守则\n- 保持原生分辨率')

  const gate1 = new SkillReadGate()
  const deps1 = makeDeps(dir, outDir, { skillGate: gate1, mode: 'with-skill' })

  // 1) 无 sessionId 时，不写入 __default__ 共享池；必须凭 skillAck 自证，防止跨会话穿透
  await workflowTool(deps1).execute({ workflowId: 'life', section: 'skill' })
  const anonBlocked = await runTool(deps1).execute({ workflow: { id: 'life' }, vars: { prompt: 'cat' } })
  assert.equal(anonBlocked.ok, false)
  assert.equal(anonBlocked.reason, 'missing_session_id')

  const anonAckOk = await runTool(deps1).execute({ workflow: { id: 'life', skillAck: ack1 }, vars: { prompt: 'cat' } })
  assert.equal(anonAckOk.ok, true)

  // 2) 模拟服务重启（全新 SkillReadGate 实例）：持有正确 skillAck 直接自证放行并自愈缓存
  const gateAfterRestart = new SkillReadGate()
  const deps2 = makeDeps(dir, outDir, { skillGate: gateAfterRestart, mode: 'with-skill' })
  const badAck = await runTool(deps2).execute(
    { workflow: { id: 'life', skillAck: h1 }, vars: { prompt: 'cat' } },
    { sessionId: 'sess-r' },
  )
  assert.equal(badAck.ok, false)
  assert.equal(badAck.reason, 'stale_ack', '拿报错里的 skillHash 冒充 skillAck 必须被拦截')

  const validAck = await runTool(deps2).execute(
    { workflow: { id: 'life', skillAck: ack1 }, vars: { prompt: 'cat' } },
    { sessionId: 'sess-r' },
  )
  assert.equal(validAck.ok, true)
  // 自愈后同会话后续无需再带 skillAck 也可放行
  const healed = await runTool(deps2).execute(
    { workflow: { id: 'life' }, vars: { prompt: 'cat' } },
    { sessionId: 'sess-r' },
  )
  assert.equal(healed.ok, true)

  // 3) 模拟宿主上下文压缩（contextEpoch 变化）：自动失效内存放行状态，提醒轻量重读
  await workflowTool(deps2).execute({ workflowId: 'life', section: 'skill' }, { sessionId: 'sess-c', contextEpoch: 1 })
  const preCompact = await runTool(deps2).execute(
    { workflow: { id: 'life' }, vars: { prompt: 'cat' } },
    { sessionId: 'sess-c', contextEpoch: 1 },
  )
  assert.equal(preCompact.ok, true)

  const compacted = await runTool(deps2).execute(
    { workflow: { id: 'life' }, vars: { prompt: 'cat' } },
    { sessionId: 'sess-c', contextEpoch: 2 },
  )
  assert.equal(compacted.ok, false)
  assert.equal(compacted.reason, 'context_compacted')

  // 若压缩摘要里保留了 skillAck，也可凭 skillAck 在新 epoch 下自证放行
  const compactedWithAck = await runBatchTool(deps2).execute(
    { workflow: { id: 'life', skillAck: ack1 }, runs: [{ vars: { prompt: 'cat' } }] },
    { sessionId: 'sess-c', contextEpoch: 2 },
  )
  assert.equal(compactedWithAck.ok, true)
})

test('跨工具协同：comfyui_compose 提醒未读 Skill，comfyui_rerun 改参且未读时附轻量 skillHint', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-skill-cross-'))
  const outDir = path.join(dir, 'out')
  cleanup.push(dir)
  writeWorkflow(dir, 'flow', sampleWorkflow())
  writeWorkflowSkill(dir, 'flow', '# 协同模板\n- 不要使用负向 embedding')

  const sampleImg = path.join(outDir, 'sample.png')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(sampleImg, 'png')
  fs.writeFileSync(`${sampleImg}.json`, JSON.stringify({ workflowId: 'flow', vars: { prompt: 'old' } }))

  const gate = new SkillReadGate()
  const deps = makeDeps(dir, outDir, { skillGate: gate, mode: 'with-skill' })

  const composedUnread = await composeTool(deps).execute(
    { workflowId: 'flow', prompt: 'a girl' },
    { sessionId: 'sess-x' },
  )
  assert.equal(composedUnread.ok, true)
  assert.equal(composedUnread.hasSkill, true)
  assert.equal(composedUnread.skillUnread, true)
  assert.equal(composedUnread.skillSummary, '协同模板')
  assert.equal(composedUnread.skillHighlights, '不要使用负向 embedding')
  assert.equal('skillAck' in composedUnread, false)
  assert.match(composedUnread.next, /section: "skill"/)

  // 未读状态下用 rerun 改 vars：不拦截，但给轻量 skillHint
  const rerunWithVars = await rerunTool(deps).execute(
    { from: sampleImg, vars: { prompt: 'new girl' } },
    { sessionId: 'sess-x' },
  )
  assert.equal(rerunWithVars.ok, true)
  assert.match(rerunWithVars.skillHint ?? '', /不要使用负向 embedding/)

  // 读过之后再调 compose 与 rerun：不再标记未读或冗余提示
  await workflowTool(deps).execute({ workflowId: 'flow', section: 'skill' }, { sessionId: 'sess-x' })
  const composedRead = await composeTool(deps).execute(
    { workflowId: 'flow', prompt: 'a girl' },
    { sessionId: 'sess-x' },
  )
  assert.equal('skillUnread' in composedRead, false)
  const rerunAfterRead = await rerunTool(deps).execute(
    { from: sampleImg, vars: { prompt: 'new girl' } },
    { sessionId: 'sess-x' },
  )
  assert.equal('skillHint' in rerunAfterRead, false)
})
