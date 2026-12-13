/**
 * 交付物登记（`deliverables/presented`）。
 *
 * 这条链路错了不会报错，只会"对话里那张卡片底下什么都没有"——最难发现的一类。
 * 所以把三条硬约束逐条钉住（照抄宿主 `tool-present` 的实现）：
 * 1. 必须 `openTurnStartSeq !== null`（回合已关闭时写入的交付物没人渲染）；
 * 2. `turn` 用 `turnBoundary.lastTurn`，不是自己数；
 * 3. 宿主没有 `sessionProjections` 时整体缺席，且**绝不抛错**。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { createDeliverablesPresenter, isHostContractError } = await import('../lib/index.js')

/** 造一个最小 session：记录 append 调用。 */
function fakeSession() {
  const calls = []
  return {
    calls,
    session: { append: (type, payload) => calls.push({ type, payload }) },
  }
}

/** 造一个最小 ctx：`get('sessionProjections')` 返回给定服务。 */
function fakeCtx(projections) {
  return { get: name => (name === 'sessionProjections' ? projections : undefined) }
}

test('createDeliverablesPresenter：未安装时静默缺席；接口契约破坏时隔离降级并上报 HostContractError', () => {
  const absentErrors = []
  assert.equal(createDeliverablesPresenter(fakeCtx(undefined), err => absentErrors.push(err)), undefined)
  assert.equal(absentErrors.length, 0, '可选服务未安装不得上报 HostContractError')

  const brokenErrors = []
  assert.equal(createDeliverablesPresenter(fakeCtx({}), err => brokenErrors.push(err)), undefined, '没有 stateOf 要隔离降级')
  assert.equal(brokenErrors.length, 1)
  assert.equal(isHostContractError(brokenErrors[0]), true)
  assert.equal(brokenErrors[0].capability, 'sessionProjections')
  assert.equal(brokenErrors[0].feature, 'stateOf')

  const getErrors = []
  assert.equal(
    createDeliverablesPresenter({ get: () => { throw new Error('service gone') } }, err => getErrors.push(err)),
    undefined,
    '探测失败要降级成缺席而不是抛错',
  )
  assert.equal(getErrors.length, 2, 'agents 与 sessionProjections 均探测失败时应各自隔离上报')
  assert.equal(getErrors[0].capability, 'agents')
  assert.equal(getErrors[0].feature, 'get')
  assert.equal(getErrors[1].capability, 'sessionProjections')
  assert.equal(getErrors[1].feature, 'get')
})

test('createDeliverablesPresenter：有 open turn 时按宿主形状写入', () => {
  const { calls, session } = fakeSession()
  const presenter = createDeliverablesPresenter(fakeCtx({
    stateOf: () => ({ lastTurn: 7, openTurnStartSeq: 42 }),
  }))
  assert.ok(presenter)

  presenter({ session }, [{ path: 'D:/out/a.png' }, { path: 'D:/out/b.mp4', description: '视频' }], 'call-1')

  assert.equal(calls.length, 1)
  assert.equal(calls[0].type, 'deliverables/presented')
  assert.deepEqual(calls[0].payload, {
    turn: 7,
    callId: 'call-1',
    files: [{ path: 'D:/out/a.png' }, { path: 'D:/out/b.mp4', description: '视频' }],
  })
})

test('createDeliverablesPresenter：回合已关闭（openTurnStartSeq=null）时不写', () => {
  const { calls, session } = fakeSession()
  const presenter = createDeliverablesPresenter(fakeCtx({
    stateOf: () => ({ lastTurn: 7, openTurnStartSeq: null }),
  }))
  presenter({ session }, [{ path: 'D:/out/a.png' }], 'call-1')
  assert.equal(calls.length, 0, '关掉的回合里写交付物只会污染 durable log')
})

test('createDeliverablesPresenter：没有 agent / session / append 时静默跳过', () => {
  const presenter = createDeliverablesPresenter(fakeCtx({
    stateOf: () => ({ lastTurn: 1, openTurnStartSeq: 2 }),
  }))
  assert.doesNotThrow(() => presenter(undefined, [{ path: 'a' }]))
  assert.doesNotThrow(() => presenter({}, [{ path: 'a' }]))
  assert.doesNotThrow(() => presenter({ session: {} }, [{ path: 'a' }]))
  assert.doesNotThrow(() => presenter({ session: { append: () => { throw new Error('boom') } } }, [{ path: 'a' }]))
})

test('createDeliverablesPresenter：空产物列表或缺失非空 callId 时不写无效事件', () => {
  const { calls, session } = fakeSession()
  const presenter = createDeliverablesPresenter(fakeCtx({
    stateOf: () => ({ lastTurn: 3, openTurnStartSeq: 9 }),
  }))

  presenter({ session }, [], 'call-empty')
  assert.equal(calls.length, 0, '没有产物就没必要写一条空交付物')

  presenter({ session }, [{ path: 'D:/out/a.png' }])
  presenter({ session }, [{ path: 'D:/out/a.png' }], '')
  assert.equal(calls.length, 0, 'DSH 0.3.0 isPresentedData 强要求非空 callId，缺省时不应写废事件')
})

test('createDeliverablesPresenter：DSH 0.3.0-alpha.1 优先使用 agents.turnBoundaryOf 且不触发 deprecated sessionProjections', () => {
  const { calls, session } = fakeSession()
  let legacyCalls = 0
  const ctx = {
    get(name) {
      if (name === 'agents') {
        return {
          turnBoundaryOf: s => {
            assert.equal(s, session)
            return { lastTurn: 12, openTurnStartSeq: 88 }
          },
        }
      }
      if (name === 'sessionProjections') {
        return {
          stateOf: () => {
            legacyCalls += 1
            return { lastTurn: 1, openTurnStartSeq: 1 }
          },
        }
      }
      return undefined
    },
  }

  const presenter = createDeliverablesPresenter(ctx)
  assert.ok(presenter)
  presenter({ session }, [{ path: 'D:/out/v030.png' }], 'call-030')

  assert.equal(legacyCalls, 0, 'agents 可用时不应再调用已废弃的 sessionProjections.stateOf')
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].payload, {
    turn: 12,
    callId: 'call-030',
    files: [{ path: 'D:/out/v030.png' }],
  })
})

test('createDeliverablesPresenter：agents 接口破坏时上报 HostContractError 并安全回退或降级', () => {
  const brokenAgentsErrors = []
  assert.equal(
    createDeliverablesPresenter(
      { get: name => (name === 'agents' ? {} : undefined) },
      err => brokenAgentsErrors.push(err),
    ),
    undefined,
  )
  assert.equal(brokenAgentsErrors.length, 1)
  assert.equal(brokenAgentsErrors[0].capability, 'agents')
  assert.equal(brokenAgentsErrors[0].feature, 'turnBoundaryOf')

  // agents 损坏但仍存在 legacy sessionProjections 时不崩溃，可回退到 0.2.x 通道
  const { calls, session } = fakeSession()
  const fallbackErrors = []
  const presenter = createDeliverablesPresenter({
    get: name => (name === 'agents'
      ? { bad: true }
      : name === 'sessionProjections'
        ? { stateOf: () => ({ lastTurn: 5, openTurnStartSeq: 20 }) }
        : undefined),
  }, err => fallbackErrors.push(err))
  assert.ok(presenter)
  presenter({ session }, [{ path: 'D:/out/fallback.png' }], 'call-fallback')
  assert.equal(fallbackErrors.length, 1)
  assert.equal(fallbackErrors[0].capability, 'agents')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].payload.turn, 5)
  assert.equal(calls[0].payload.callId, 'call-fallback')
})
