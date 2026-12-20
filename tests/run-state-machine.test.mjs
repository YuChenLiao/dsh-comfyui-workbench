/**
 * RunRegistry 的进程内状态机契约。
 *
 * 状态不能只看“有没有终态”来守：running 不能被迟到的排队快照拉回去，
 * unknown 允许凭新证据恢复，failed 仍允许凭新产物升级为 done。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { canTransitionRunState, RunRegistry } from '../lib/run.js'

const ALL_STATES = ['queued', 'running', 'done', 'failed', 'cancelled', 'unknown']
const ALLOWED = {
  queued: new Set(ALL_STATES),
  running: new Set(['running', 'done', 'failed', 'cancelled', 'unknown']),
  unknown: new Set(ALL_STATES),
  done: new Set(['done']),
  failed: new Set(['failed', 'done']),
  cancelled: new Set(['cancelled', 'done']),
}

test('6×6 状态转移表：明确允许、明确拒绝', () => {
  for (const from of ALL_STATES) {
    for (const to of ALL_STATES) {
      assert.equal(
        canTransitionRunState(from, to),
        ALLOWED[from].has(to),
        `${from} → ${to} 应${ALLOWED[from].has(to) ? '允许' : '拒绝'}`,
      )
    }
  }
})

test('被拒绝的状态转移不写入任何字段，也不清空已有进度', () => {
  const runs = new RunRegistry()
  runs.submit('p', 'wf')
  runs.update('p', { state: 'running', progress: { value: 3, max: 10 }, queuePosition: 0 })
  runs.update('p', { state: 'queued', queuePosition: 1 })
  const running = runs.get('p')
  assert.equal(running?.state, 'running')
  assert.equal(running?.queuePosition, 0)
  assert.deepEqual(running?.progress, { value: 3, max: 10 })

  runs.update('p', { state: 'done', finishedAt: 100 })
  runs.update('p', { state: 'failed', finishedAt: 200, error: { code: 'late', message: 'late' } })
  runs.update('p', { state: 'cancelled', finishedAt: 300 })
  const done = runs.get('p')
  assert.equal(done?.state, 'done')
  assert.equal(done?.finishedAt, 100)
  assert.equal(done?.error, undefined)
})

test('failed 与 cancelled 可以凭新证据升级为 done，但不能被降级', () => {
  const runs = new RunRegistry()
  runs.submit('f', 'wf')
  runs.update('f', { state: 'failed', error: { code: 'no_output', message: 'not yet' } })
  runs.update('f', { state: 'unknown' })
  runs.update('f', { state: 'running' })
  runs.update('f', { state: 'cancelled' })
  assert.equal(runs.get('f')?.state, 'failed')
  runs.update('f', { state: 'done', finishedAt: 123 })
  assert.equal(runs.get('f')?.state, 'done')

  runs.submit('c', 'wf')
  runs.update('c', { state: 'cancelled' })
  runs.update('c', { state: 'failed' })
  assert.equal(runs.get('c')?.state, 'cancelled')
  runs.update('c', { state: 'done' })
  assert.equal(runs.get('c')?.state, 'done')
})

test('无 state 的补丁可给 done 补产物，但迟到进度心跳仍被拦截', () => {
  const runs = new RunRegistry()
  runs.submit('p', 'wf')
  runs.update('p', { state: 'done', finishedAt: 100 })
  runs.update('p', { artifacts: [{ path: '/x.png', bytes: 10 }] })
  runs.update('p', { progress: { value: 9, max: 10 }, queuePosition: 0, startedAt: 1 })
  const record = runs.get('p')
  assert.equal(record?.state, 'done')
  assert.equal(record?.finishedAt, 100)
  assert.equal(record?.artifacts?.length, 1)
  assert.equal(record?.progress, undefined)
  assert.equal(record?.queuePosition, undefined)
  assert.equal(record?.startedAt, undefined)
})

test('unknown 恢复 running/queued 时清理旧观察字段，但保留本次新值', () => {
  const runs = new RunRegistry()
  runs.submit('r', 'wf')
  runs.update('r', { state: 'running', queuePosition: 0, progress: { value: 2, max: 10 } })
  runs.update('r', {
    state: 'unknown',
    finishedAt: 500,
    stale: true,
    error: { code: 'wait_timeout', message: 'lost' },
  })
  assert.equal(runs.get('r')?.state, 'unknown')
  runs.update('r', { state: 'running', progress: { value: 4, max: 10 } })
  const running = runs.get('r')
  assert.equal(running?.state, 'running')
  assert.equal(running?.finishedAt, undefined)
  assert.equal(running?.stale, undefined)
  assert.equal(running?.error, undefined)
  assert.equal(running?.queuePosition, undefined)
  assert.deepEqual(running?.progress, { value: 4, max: 10 })

  runs.update('r', { state: 'unknown', finishedAt: 600, error: { code: 'wait_timeout', message: 'lost again' } })
  runs.update('r', { state: 'queued', queuePosition: 2 })
  const queued = runs.get('r')
  assert.equal(queued?.state, 'queued')
  assert.equal(queued?.finishedAt, undefined)
  assert.equal(queued?.error, undefined)
  assert.equal(queued?.queuePosition, 2)
  assert.equal(queued?.progress, undefined)
})
