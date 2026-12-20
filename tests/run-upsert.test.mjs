/**
 * 缺失运行记录的续查回填。
 *
 * `update()` 在记录被裁剪或 runs.json 被清理后是空操作；本机与两种云驱动的
 * 续查最终都必须把真实结果重新落回同一个 RunRegistry，且不能伪造身份/时间。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createCloudComfyDriver, createRunningHubTaskManager } from '@cwb/core/driver'
import { resolveSettings } from '@cwb/core/foundation'
import { forgetRun, rememberRun, RunRegistry, stopAllWatchers } from '@cwb/core/run'
import { runTool } from '@cwb/core/tools'

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

const historySuccess = {
  status: { status_str: 'success', completed: true },
  outputs: { 7: { images: [{ filename: 'resumed.png', subfolder: '', type: 'output' }] } },
}
const historyFailed = {
  status: {
    status_str: 'error',
    messages: [['execution_error', { exception_message: 'resumed failure', node_id: '7', node_type: 'SaveImage' }]],
  },
}

test('upsert 只写白名单字段，保留身份并还原 submittedAt', () => {
  const runs = new RunRegistry()
  const forged = {
    promptId: 'forged-id',
    workflowId: 'forged-wf',
    seq: 9999,
    submittedAt: 1,
    state: 'done',
    finishedAt: 5_000,
    artifacts: [{ path: '/x.png', bytes: 12 }],
  }
  assert.equal(runs.upsert('real-id', 'real-wf', forged, { submittedAt: 4_000 }), true)
  assert.equal(runs.get('forged-id'), undefined)
  assert.equal(runs.get('real-id')?.workflowId, 'real-wf')
  assert.equal(runs.get('real-id')?.submittedAt, 4_000)
  assert.equal(runs.get('real-id')?.seq, 1)
  assert.equal(runs.get('real-id')?.state, 'done')
  assert.equal(runs.get('real-id')?.artifacts?.length, 1)

  runs.upsert('duration-id', 'wf', { state: 'done', finishedAt: 10_000 }, { durationMs: 2_500 })
  assert.equal(runs.get('duration-id')?.submittedAt, 7_500, '没有 PendingContext 时按完成时刻减真实耗时')

  runs.submit('existing', 'original-wf')
  const existingSeq = runs.get('existing')?.seq
  runs.update('existing', { state: 'failed', error: { code: 'no_output', message: 'later' } })
  assert.equal(runs.upsert('existing', 'ignored-wf', { state: 'done', finishedAt: 20_000 }), true)
  assert.equal(runs.get('existing')?.workflowId, 'original-wf', '已存在记录不得被 upsert 改身份')
  assert.equal(runs.get('existing')?.state, 'done', 'failed 可凭新产物升级')
  assert.equal(runs.get('existing')?.seq, existingSeq, 'upsert 已存在记录不分配新序号')
})

test('update 的运行时白名单同样拒绝伪造身份字段', () => {
  const runs = new RunRegistry()
  runs.submit('p', 'wf')
  runs.update('p', {
    promptId: 'other',
    workflowId: 'other-wf',
    seq: 888,
    submittedAt: 1,
    state: 'running',
    progress: { value: 1, max: 10 },
  })
  const record = runs.get('p')
  assert.equal(runs.get('other'), undefined)
  assert.equal(record?.promptId, 'p')
  assert.equal(record?.workflowId, 'wf')
  assert.equal(record?.seq, 1)
  assert.ok(typeof record?.submittedAt === 'number' && record.submittedAt > 1, 'submittedAt 不得被补丁覆写')
  assert.equal(record?.state, 'running')
  assert.deepEqual(record?.progress, { value: 1, max: 10 })
})

test('upsert 拒绝非法状态，且在建档/淘汰之前就无副作用返回', () => {
  const runs = new RunRegistry()
  runs.submit('existing', 'wf')
  assert.equal(runs.upsert('existing', 'wf', { state: 'bogus' }), false)
  assert.equal(runs.get('existing')?.state, 'queued')
  assert.equal(runs.upsert('bad-id', 'wf', { state: 'bogus' }), false)
  assert.equal(runs.get('bad-id'), undefined)

  const full = new RunRegistry()
  for (let i = 0; i < 200; i += 1) full.submit(`a${i}`, 'wf')
  assert.equal(full.upsert('bad-full', 'wf', { state: 'bogus' }), false)
  assert.equal(full.activeCount(), 200)
  assert.ok(full.get('a0') !== undefined, '非法状态不得先 trim 掉活跃记录')
})

test('满 200 条且全活跃：历史终态不挤掉活跃任务；新活跃记录沿用 trim 兜底', () => {
  const runs = new RunRegistry()
  for (let i = 0; i < 200; i += 1) runs.submit(`p${i}`, 'wf')
  assert.equal(runs.upsert('historical-done', 'wf', { state: 'done' }), false)
  assert.equal(runs.get('historical-done'), undefined)
  assert.equal(runs.activeCount(), 200)
  assert.ok(runs.get('p0') !== undefined, '历史回填失败时不能删除任何活跃任务')

  assert.equal(runs.upsert('new-active', 'wf', { state: 'running' }), true)
  assert.equal(runs.get('new-active')?.state, 'running')
  assert.equal(runs.activeCount(), 200)
  assert.equal(runs.get('p0'), undefined, '新活跃记录沿用现有 trim：淘汰最老活跃记录')
})

test('upsert 新建 queued-only 活跃记录也会安排落盘', () => {
  const dir = tmpDir('upsert-durable-')
  const runs = new RunRegistry(dir)
  try {
    assert.equal(runs.upsert('queued-only', 'wf', { state: 'queued' }), true)
    runs.flush()
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'runs.json'), 'utf8'))
    assert.equal(raw[0]?.promptId, 'queued-only')
    assert.equal(raw[0]?.state, 'queued')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function localDeps(dir, history) {
  const runs = new RunRegistry(dir)
  return {
    dir,
    runs,
    client: {
      baseUrl: 'http://127.0.0.1:8188',
      clientId: 'resume-local',
      history: async promptId => history(promptId),
      queue: async () => ({ running: [], pending: [] }),
      view: async () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    },
    workflowsDir: dir,
    outputDir: dir,
    timeoutMs: 5_000,
    pollIntervalMs: 20,
    overrides: new Map(),
    index: { add: () => {}, list: () => [], remove: () => [], dropItems: () => {} },
    assertWritable: () => {},
    notifyMode: () => 'off',
  }
}

test('本机 comfyui_run 续查缺失记录：done 回填并恢复原提交时刻', async () => {
  const dir = tmpDir('upsert-local-done-')
  const id = 'local-missing-done'
  const submittedAt = Date.now() - 5_000
  rememberRun(id, {
    workflowId: 'wf-local',
    workflowHash: 'hash-local',
    outputDir: dir,
    effective: {},
    writeMetadata: false,
    submittedAt,
  })
  const deps = localDeps(dir, () => historySuccess)
  try {
    const result = await runTool(deps).execute({ promptId: id, wait: false })
    assert.equal(result.ok, true)
    const record = deps.runs.get(id)
    assert.equal(record?.state, 'done')
    assert.equal(record?.workflowId, 'wf-local')
    assert.equal(record?.submittedAt, submittedAt)
    assert.equal(record?.artifacts?.length, 1)
  } finally {
    forgetRun(id)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('本机 comfyui_run 续查缺失记录：failed 也回填', async () => {
  const dir = tmpDir('upsert-local-failed-')
  const id = 'local-missing-failed'
  const deps = localDeps(dir, () => historyFailed)
  try {
    const result = await runTool(deps).execute({ promptId: id, wait: false })
    assert.equal(result.ok, false)
    assert.equal(deps.runs.get(id)?.state, 'failed')
    assert.equal(deps.runs.get(id)?.workflowId, 'unknown')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('本机 comfyui_run 续查缺失记录：pending 先补活跃记录', async () => {
  const dir = tmpDir('upsert-local-pending-')
  const id = 'local-missing-pending'
  const submittedAt = Date.now() - 3_000
  rememberRun(id, {
    workflowId: 'wf-local-pending',
    workflowHash: 'h',
    outputDir: dir,
    effective: {},
    writeMetadata: false,
    submittedAt,
  })
  const deps = localDeps(dir, () => ({}))
  try {
    const result = await runTool(deps).execute({ promptId: id, wait: false })
    assert.equal(result.pending, true)
    const record = deps.runs.get(id)
    assert.equal(record?.state, 'queued')
    assert.equal(record?.workflowId, 'wf-local-pending')
    assert.equal(record?.submittedAt, submittedAt)
  } finally {
    stopAllWatchers()
    forgetRun(id)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function cloudDriver(dir, runs, history) {
  const client = {
    baseUrl: 'http://127.0.0.1:8188',
    clientId: 'resume-cloud',
    history: async promptId => history(promptId),
    queue: async () => ({ running: [], pending: [] }),
    view: async () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  }
  return createCloudComfyDriver({
    settings: resolveSettings({}, {}),
    runs,
    workflowsDir: dir,
    outputDir: dir,
    uploadsDir: path.join(dir, 'uploads'),
    materialRegistry: {},
    client,
    assertWritable: () => {},
    resolveOutputDirFor: () => dir,
  })
}

test('标准协议云 poll 续查缺失记录：done / failed / pending 均回填', async () => {
  const dir = tmpDir('upsert-cloud-')
  const runs = new RunRegistry(dir)
  const driver = cloudDriver(dir, runs, id => {
    if (id === 'cloud-done') return historySuccess
    if (id === 'cloud-failed') return historyFailed
    return {}
  })
  try {
    const done = await driver.runs.poll('cloud-done', { timeoutMs: 0, outputDir: dir, workflowId: 'wf-cloud', workflowHash: 'h' })
    assert.equal('pending' in done, false)
    assert.equal(runs.get('cloud-done')?.state, 'done')
    assert.equal(runs.get('cloud-done')?.workflowId, 'wf-cloud')
    assert.equal(runs.get('cloud-done')?.artifacts?.length, 1)

    await assert.rejects(driver.runs.poll('cloud-failed', { timeoutMs: 0, outputDir: dir, workflowId: 'wf-cloud', workflowHash: 'h' }))
    assert.equal(runs.get('cloud-failed')?.state, 'failed')

    const pending = await driver.runs.poll('cloud-pending', { timeoutMs: 0, outputDir: dir, workflowId: 'wf-cloud', workflowHash: 'h' })
    assert.equal('pending' in pending, true)
    assert.equal(runs.get('cloud-pending')?.state, 'queued')
    assert.equal(runs.get('cloud-pending')?.workflowId, 'wf-cloud')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('标准协议云 poll 满 200 全活跃：缺失的历史终态不挤掉活跃任务', async () => {
  const dir = tmpDir('upsert-cloud-full-')
  const runs = new RunRegistry(dir)
  for (let i = 0; i < 200; i += 1) runs.submit(`cloud-active-${i}`, 'wf')
  const driver = cloudDriver(dir, runs, () => historySuccess)
  try {
    const outcome = await driver.runs.poll('cloud-historical-done', {
      timeoutMs: 0,
      outputDir: dir,
      workflowId: 'wf-cloud',
      workflowHash: 'h',
    })
    assert.equal('pending' in outcome, false)
    assert.equal(runs.get('cloud-historical-done'), undefined, '历史终态回填应被满载守卫拒绝')
    assert.equal(runs.activeCount(), 200)
    assert.ok(runs.get('cloud-active-0') !== undefined, '不能提前把缺失记录建成 queued 挤掉活跃任务')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('RunningHub poll 续查缺失记录：SUCCESS / FAILED / QUEUED 均回填', async () => {
  const dir = tmpDir('upsert-rh-')
  const runs = new RunRegistry(dir)
  let response = { code: 0, data: 'QUEUED' }
  const manager = createRunningHubTaskManager({
    runs,
    defaultOutputDir: dir,
    defaultTimeoutMs: 0,
    defaultPollMs: 25,
    viewTimeoutMs: 1_000,
    apiKey: 'test-key',
    postJson: async () => response,
    downloadOutputs: async (taskId, ctx) => ({
      ok: true,
      promptId: taskId,
      workflowId: ctx.workflowId,
      artifacts: [],
      durationMs: 123,
      effective: {},
      notes: [],
    }),
  })
  try {
    const submittedAt = Date.now() - 2_000
    manager.register('rh-done', {
      outputDir: dir,
      workflowId: 'wf-rh',
      workflowHash: 'h',
      effective: {},
      submittedAt,
    })
    response = { code: 0, data: 'SUCCESS' }
    await manager.poll('rh-done', { timeoutMs: 0, outputDir: dir })
    assert.equal(runs.get('rh-done')?.state, 'done')
    assert.equal(runs.get('rh-done')?.workflowId, 'wf-rh')
    assert.equal(runs.get('rh-done')?.submittedAt, submittedAt)

    response = { code: 0, data: 'QUEUED' }
    const pending = await manager.poll('rh-pending', { timeoutMs: 0, outputDir: dir, workflowId: 'wf-rh-queued' })
    assert.equal('pending' in pending, true)
    assert.equal(runs.get('rh-pending')?.state, 'queued')
    assert.equal(runs.get('rh-pending')?.workflowId, 'wf-rh-queued')

    response = { code: -1, msg: 'rejected by server' }
    await assert.rejects(manager.poll('rh-failed', { timeoutMs: 0, outputDir: dir, workflowId: 'wf-rh-failed' }))
    assert.equal(runs.get('rh-failed')?.state, 'failed')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('RunningHub poll 满 200 全活跃：缺失的历史终态不挤掉活跃任务', async () => {
  const dir = tmpDir('upsert-rh-full-')
  const runs = new RunRegistry(dir)
  for (let i = 0; i < 200; i += 1) runs.submit(`rh-active-${i}`, 'wf')
  const manager = createRunningHubTaskManager({
    runs,
    defaultOutputDir: dir,
    defaultTimeoutMs: 0,
    defaultPollMs: 25,
    viewTimeoutMs: 1_000,
    apiKey: 'test-key',
    postJson: async () => ({ code: 0, data: 'SUCCESS' }),
    downloadOutputs: async (taskId, ctx) => ({
      ok: true,
      promptId: taskId,
      workflowId: ctx.workflowId,
      artifacts: [],
      durationMs: 123,
      effective: {},
      notes: [],
    }),
  })
  try {
    const outcome = await manager.poll('rh-historical-done', {
      timeoutMs: 0,
      outputDir: dir,
      workflowId: 'wf-rh',
      workflowHash: 'h',
    })
    assert.equal('pending' in outcome, false)
    assert.equal(runs.get('rh-historical-done'), undefined)
    assert.equal(runs.activeCount(), 200)
    assert.ok(runs.get('rh-active-0') !== undefined, '不能把缺失记录提前建成 queued 挤掉活跃任务')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('RunningHub 缺失上下文时不用合成的现在时刻，durationMs 可还原 submittedAt', async () => {
  const dir = tmpDir('upsert-rh-duration-')
  const runs = new RunRegistry(dir)
  const manager = createRunningHubTaskManager({
    runs,
    defaultOutputDir: dir,
    defaultTimeoutMs: 0,
    defaultPollMs: 25,
    viewTimeoutMs: 1_000,
    apiKey: 'test-key',
    postJson: async () => ({ code: 0, data: 'SUCCESS' }),
    downloadOutputs: async (taskId, ctx) => ({
      ok: true,
      promptId: taskId,
      workflowId: ctx.workflowId,
      artifacts: [],
      durationMs: 2_500,
      effective: {},
      notes: [],
    }),
  })
  try {
    await manager.poll('rh-duration', { timeoutMs: 0, outputDir: dir, workflowId: 'wf-rh' })
    const record = runs.get('rh-duration')
    assert.equal(record?.state, 'done')
    assert.ok(record !== undefined)
    const elapsed = record.finishedAt - record.submittedAt
    assert.ok(elapsed >= 2_450 && elapsed <= 2_700, `submittedAt 应按 durationMs 还原，实际差值 ${elapsed}`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
