/**
 * RunRegistry.subscribe 的公开事件契约。
 *
 * 宿主用事件镜像自己的运行列表，因此快照必须不可反向污染内部记录，删除/预览
 * 生命周期不能漏事件，重复写入相同字段也不能制造假更新。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { RunRegistry } from '../lib/run.js'

test('六类事件：submit / update / preview / preview_dropped / evict / clear', () => {
  const runs = new RunRegistry()
  const events = []
  runs.subscribe(event => events.push(event))

  runs.submit('p', 'wf')
  runs.update('p', { state: 'running', progress: { value: 1, max: 10 } })
  runs.setPreview('p', 'image/png', new Uint8Array([1, 2, 3]))
  runs.dropPreview('p')
  runs.update('p', { state: 'done', finishedAt: 123 })
  runs.clear()

  assert.deepEqual(events.map(event => event.kind), [
    'submit', 'update', 'preview', 'preview_dropped', 'update', 'clear',
  ])
  assert.equal(events[0].record.state, 'queued')
  assert.deepEqual(events[1].record.progress, { value: 1, max: 10 })
  assert.equal(events[2].preview.seq, 1)
  assert.equal(events[4].record.state, 'done')
})

test('终态与 unknown 自动清预览时发 preview_dropped；没有帧时不发', () => {
  const runs = new RunRegistry()
  const events = []
  runs.subscribe(event => events.push(event))

  runs.submit('done', 'wf')
  runs.setPreview('done', 'image/jpeg', new Uint8Array([9]))
  runs.update('done', { state: 'done', finishedAt: 1 })
  assert.deepEqual(events.slice(-2).map(event => event.kind), ['update', 'preview_dropped'])
  const before = events.length
  runs.dropPreview('done')
  assert.equal(events.length, before, '已经清掉时不得重复发 preview_dropped')

  runs.submit('lost', 'wf')
  runs.setPreview('lost', 'image/jpeg', new Uint8Array([8]))
  const mark = events.length
  runs.update('lost', { state: 'unknown', finishedAt: 2 })
  assert.deepEqual(events.slice(mark).map(event => event.kind), ['update', 'preview_dropped'])

  runs.submit('none', 'wf')
  const noPreviewMark = events.length
  runs.update('none', { state: 'done', finishedAt: 3 })
  assert.deepEqual(events.slice(noPreviewMark).map(event => event.kind), ['update'])
})

test('终态 / unknown 的迟到预览帧被忽略，不缓存也不发 preview', () => {
  const runs = new RunRegistry()
  const events = []
  runs.subscribe(event => events.push(event))
  runs.submit('done', 'wf')
  runs.update('done', { state: 'done', finishedAt: 1 })
  runs.submit('lost', 'wf')
  runs.update('lost', { state: 'unknown', finishedAt: 2 })
  const mark = events.length

  runs.setPreview('done', 'image/png', new Uint8Array([1]))
  runs.setPreview('lost', 'image/png', new Uint8Array([2]))
  assert.equal(runs.preview('done'), undefined)
  assert.equal(runs.preview('lost'), undefined)
  assert.equal(events.length, mark, '迟到的终态 / unknown 预览不得发 preview 事件')
})

test('回调收到的记录与预览字节都是快照，不能篡改内部状态', () => {
  const runs = new RunRegistry()
  let deliveredPreview
  runs.subscribe(event => {
    if (event.kind === 'update') {
      event.record.state = 'failed'
      event.record.progress.value = 999
      event.record.artifacts.push({ path: '/mutated.png', bytes: 1 })
    }
    if (event.kind === 'preview') deliveredPreview = event
  })

  runs.submit('p', 'wf')
  runs.update('p', {
    state: 'running',
    progress: { value: 3, max: 10 },
    artifacts: [{ path: '/real.png', bytes: 2 }],
  })
  runs.setPreview('p', 'image/png', new Uint8Array([4, 5]))
  deliveredPreview.preview.bytes[0] = 99

  const record = runs.get('p')
  assert.equal(record?.state, 'running')
  assert.equal(record?.progress?.value, 3)
  assert.deepEqual(record?.artifacts, [{ path: '/real.png', bytes: 2 }])
  assert.deepEqual([...runs.preview('p').bytes], [4, 5])
})

test('字段级去重与状态表拦截：内容相同的重复写入不触发 update', () => {
  const runs = new RunRegistry()
  runs.submit('p', 'wf')
  const events = []
  runs.subscribe(event => events.push(event))

  runs.update('p', { progress: { value: 2, max: 10 }, progressAgain: undefined })
  runs.update('p', { progress: { value: 2, max: 10 } })
  runs.update('p', { state: 'queued' })
  assert.equal(events.length, 1, '只有第一次确实改变了进度')

  runs.update('p', { state: 'done', finishedAt: 100 })
  runs.update('p', { state: 'failed', finishedAt: 200 })
  runs.update('p', { progress: { value: 3, max: 10 } })
  assert.equal(events.length, 2, '终态被拦截和迟到心跳都不得发 update')
  assert.equal(events[1].record.state, 'done')
})

test('listener 抛错不影响其他 listener 与落盘；退订幂等', () => {
  const runs = new RunRegistry()
  let calls = 0
  const offThrow = runs.subscribe(() => { calls += 1; throw new Error('listener boom') })
  const seen = []
  runs.subscribe(event => seen.push(event.kind))
  runs.submit('p', 'wf')
  assert.equal(calls, 1)
  assert.deepEqual(seen, ['submit'])
  assert.equal(runs.get('p')?.state, 'queued')
  offThrow()
  offThrow()
  runs.update('p', { state: 'done' })
  assert.equal(calls, 1, '退订后不再收到，重复退订不报错')
  assert.deepEqual(seen, ['submit', 'update'])
})

test('派发使用 listener 快照：回调内退订/新增只影响下一次；重入按自然同步顺序', () => {
  const runs = new RunRegistry()
  const seen = []
  let offLate
  let reentered = false
  let offFirst
  offFirst = runs.subscribe(event => {
    seen.push(`first:${event.kind}:${event.promptId}`)
    if (event.kind === 'submit' && event.promptId === 'outer' && !reentered) {
      reentered = true
      offLate()
      runs.subscribe(e => seen.push(`added:${e.kind}:${e.promptId}`))
      runs.update('outer', { state: 'running' })
    }
  })
  offLate = runs.subscribe(event => seen.push(`late:${event.kind}:${event.promptId}`))

  runs.submit('outer', 'wf')
  assert.deepEqual(seen, [
    'first:submit:outer',
    'first:update:outer',
    'added:update:outer',
    'late:submit:outer',
  ])
  offFirst()
  runs.update('outer', { state: 'done' })
  assert.equal(seen.at(-1), 'added:update:outer')
})

test('trim 发 evict；upsert 新建先 submit 再 update，满 200 拒填不发事件', () => {
  const runs = new RunRegistry()
  for (let i = 0; i < 200; i += 1) runs.submit(`p${i}`, 'wf')
  const events = []
  runs.subscribe(event => events.push(event))

  runs.upsert('backfill', 'wf', { state: 'done', finishedAt: 500 })
  assert.equal(events.length, 0, '200 条全活跃时历史终态拒绝回填且不发事件')
  runs.submit('p200', 'wf')
  assert.deepEqual(events.map(event => (event.kind === 'evict' ? `${event.kind}:${event.promptId}` : `${event.kind}:${event.promptId}`)), [
    'evict:p0', 'submit:p200',
  ])

  const local = new RunRegistry()
  const created = []
  local.subscribe(event => created.push(event))
  local.upsert('u', 'wf', { state: 'done', finishedAt: 1000, progress: undefined })
  assert.deepEqual(created.map(event => event.kind), ['submit', 'update'])
  assert.deepEqual(created.map(event => event.record?.state), ['queued', 'done'])
})
