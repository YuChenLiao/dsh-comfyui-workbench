import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const {
  createHostToolRegistrar,
  deliverSessionNotice,
  HostContractError,
  isHostContractError,
  markTestContext,
  mountHostRoutes,
  NOTICE_SOURCE_KIND,
  noticeMessage,
  onHostDispose,
  registerHostTool,
  registerHostTools,
  resolveHostRoot,
  HOST_ROOT_SYMBOL,
} = await import('../lib/index.js')

const require = createRequire(import.meta.url)

async function loadClientModule() {
  let captured = null
  const prevWindow = globalThis.window
  globalThis.window = {
    __ModuleLoader__: {
      load(spec) {
        captured = spec
      },
    },
  }
  try {
    await import('../lib/client.js?host-adapter-test=' + Date.now())
  } finally {
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
  }
  assert.ok(captured, 'client.js 应当向 ModuleLoader 注册 factory')
  return captured.factory(require)
}

test('服务端适配层：tools 未安装时安全降级；接口契约破坏时 Fail-Fast 抛 HostContractError', () => {
  const warnings = []
  const okMissing = registerHostTool(
    { get: () => undefined },
    { name: 'demo_tool' },
    { warn: msg => warnings.push(msg), missingMessage: 'missing tools' },
  )
  assert.equal(okMissing, false)
  assert.deepEqual(warnings, ['missing tools'])

  assert.equal(createHostToolRegistrar({ get: () => undefined }), undefined)

  // 服务存在但 register 缺失（接口破坏性变更）→ 必选能力 Fail-Fast 抛 HostContractError
  const reported = []
  assert.throws(
    () => registerHostTools(
      { get: () => ({}) },
      [{ name: 'a' }, { name: 'b' }],
      { onContractError: err => reported.push(err) },
    ),
    err => isHostContractError(err) && err.capability === 'tools' && err.feature === 'register',
  )
  assert.equal(reported.length, 1)
  assert.equal(reported[0] instanceof HostContractError, true)
})

test('服务端适配层：tools.register 成功时追踪 disposer，抛错时兜底或透传', () => {
  let disposed = 0
  const effects = []
  const registered = []
  const ctx = {
    get: name => (name === 'tools'
      ? {
        register: spec => {
          if (spec.name === 'boom') throw new Error('bad spec')
          registered.push(spec.name)
          return () => { disposed += 1 }
        },
      }
      : undefined),
    effect: (run, label) => {
      const cleanup = run()
      effects.push({ label, cleanup })
    },
  }

  const warnings = []
  const hooks = []
  const count = registerHostTools(
    ctx,
    [{ name: 'good' }, { name: 'boom' }],
    {
      label: 'test',
      warn: msg => warnings.push(msg),
      onRegistered: spec => hooks.push(spec.name),
    },
  )
  assert.equal(count, 1)
  assert.deepEqual(registered, ['good'])
  assert.deepEqual(hooks, ['good'])
  assert.equal(effects.length, 1)
  assert.equal(effects[0].label, 'test: tool good')
  assert.match(warnings[0], /boom.*bad spec/)

  effects[0].cleanup()
  assert.equal(disposed, 1)

  const registrar = createHostToolRegistrar(ctx, { label: 'gen' })
  assert.equal(typeof registrar, 'function')
  assert.throws(() => registrar({ name: 'boom' }), /bad spec/)
})

test('服务端适配层：显式测试上下文缺失 effect 时兼容运行；生产缺 effect 抛 HostContractError', () => {
  assert.throws(
    () => onHostDispose({}, 'no-effect', () => {}),
    err => isHostContractError(err) && err.capability === 'cordis.ctx' && err.feature === 'effect',
  )
  assert.throws(
    () => mountHostRoutes({}, 'direct', () => () => {}),
    err => isHostContractError(err) && err.capability === 'cordis.ctx' && err.feature === 'effect',
  )

  const testCtx = markTestContext({})
  assert.doesNotThrow(() => onHostDispose(testCtx, 'no-effect', () => {}))

  let mounted = 0
  let unmounted = 0
  const unmountDirect = mountHostRoutes(testCtx, 'direct', () => {
    mounted += 1
    return () => { unmounted += 1 }
  })
  assert.equal(mounted, 1)
  unmountDirect()
  assert.equal(unmounted, 1)

  let effectCleanup = null
  mountHostRoutes(
    {
      effect: run => {
        effectCleanup = run()
      },
    },
    'with-effect',
    () => {
      mounted += 1
      return () => { unmounted += 1 }
    },
  )
  assert.equal(mounted, 2)
  assert.equal(typeof effectCleanup, 'function')
  effectCleanup()
  assert.equal(unmounted, 2)
})

test('会话通知适配层：noticeMessage 信封结构与 deliverSessionNotice 异常吞吐', () => {
  assert.equal(NOTICE_SOURCE_KIND, 'plugin:dsh-comfyui-workbench')
  const msg = noticeMessage('出图完成', 'msg-1')
  assert.deepEqual(msg, {
    id: 'msg-1',
    role: 'user',
    content: [{ type: 'text', text: '出图完成' }],
    source: { kind: 'plugin:dsh-comfyui-workbench' },
  })

  const sent = []
  deliverSessionNotice({ followup: m => sent.push(m) }, 'hello', { id: 'msg-2' })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, 'msg-2')
  assert.equal(sent[0].source.kind, NOTICE_SOURCE_KIND)

  const warnings = []
  assert.doesNotThrow(() => {
    deliverSessionNotice(
      { followup: () => { throw new Error('session closed') } },
      'ignored',
      { logger: { info: () => {}, warn: m => warnings.push(m), error: () => {} }, tag: 'batch' },
    )
  })
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /\[batch\] 通知未送达：session closed/)

  // logger.warn 自己抛错也不能逃逸
  assert.doesNotThrow(() => {
    deliverSessionNotice(
      { followup: () => { throw new Error('followup fail') } },
      'ignored',
      { logger: { info: () => {}, warn: () => { throw new Error('logger fail') }, error: () => {} } },
    )
  })
})

test('客户端适配层：slots 缺失、betterSidebar 缺席与扩展槽位安全降级', async () => {
  const mod = await loadClientModule()
  const {
    mountWorkbenchEntries,
    mountToolView,
    mountComposerStatus,
    mountInputDock,
    navigateToConversation,
    navigateToWorkbench,
    hostLocale,
  } = mod.__test

  // slots 缺失时不抛错，openSidebar 返回 false
  const noSlots = mountWorkbenchEntries(
    { get: () => undefined, inject: () => {} },
    {
      title: () => 'T',
      description: () => 'D',
      renderTabIcon: () => null,
      renderPanelIcon: () => null,
      renderTab: () => null,
      renderMain: () => null,
    },
  )
  assert.equal(noSlots.openSidebar(), false)
  assert.equal(mountToolView({ get: () => undefined }, 'comfyui_run', null), false)
  assert.equal(mountComposerStatus({ get: () => undefined }, 'id', null), false)
  assert.equal(mountInputDock({ get: () => undefined }, 'id', null), false)

  // betterSidebar 缺席时仍正常注册 sidebar.panellist 与 main
  const registeredSlots = []
  const withSlotsOnly = mountWorkbenchEntries(
    {
      get: name => (name === 'slots'
        ? {
          inject: (slotName, fn) => {
            registeredSlots.push(slotName)
            fn()
          },
          register: (opts, _comp) => {
            registeredSlots.push(`reg:${opts.name}`)
            return () => {}
          },
        }
        : undefined),
      inject: () => {
        // betterSidebar 未安装，不触发回调
      },
    },
    {
      title: () => 'T',
      description: () => 'D',
      renderTabIcon: () => null,
      renderPanelIcon: () => null,
      renderTab: () => null,
      renderMain: () => null,
    },
  )
  assert.equal(withSlotsOnly.openSidebar(), false)
  assert.deepEqual(registeredSlots, ['sidebar.panellist', 'reg:sidebar.panellist', 'main', 'reg:main'])

  // betterSidebar 存在且无 scope.effect 时降级直接注册并支持 openSidebar
  const opened = []
  let disposedTab = 0
  const withSidebar = mountWorkbenchEntries(
    {
      get: () => undefined,
      inject: (_names, run) => {
        run({
          betterSidebar: {
            registerTab: () => () => { disposedTab += 1 },
            openTab: seed => opened.push(seed.type),
          },
        })
      },
    },
    {
      title: () => 'T',
      description: () => 'D',
      renderTabIcon: () => null,
      renderPanelIcon: () => null,
      renderTab: () => null,
      renderMain: () => null,
    },
  )
  assert.equal(withSidebar.openSidebar(), true)
  assert.deepEqual(opened, ['comfyui-workbench:workbench'])
  assert.equal(disposedTab, 0)

  // runtime 辅助：layout / locale 缺失时安全兜底；layout 可用时切去工作台主面板
  assert.doesNotThrow(() => navigateToConversation({ get: () => undefined }))
  assert.doesNotThrow(() => navigateToConversation({ get: () => { throw new Error('no layout') } }))
  assert.equal(navigateToWorkbench({ get: () => undefined }), false)
  assert.equal(navigateToWorkbench({ get: () => { throw new Error('no layout') } }), false)
  const selectedPanels = []
  assert.equal(
    navigateToWorkbench({
      get: name => (name === 'layout' ? { selectPanel: id => selectedPanels.push(id) } : undefined),
    }),
    true,
  )
  assert.deepEqual(selectedPanels, ['comfyui-workbench'])
  assert.equal(hostLocale({ get: () => undefined }), 'zh')
  assert.equal(hostLocale({ get: () => ({ getSnapshot: () => ({ active: 'en-US' }) }) }), 'en-US')
})

test('根上下文取法：新 cordis（symbol）与旧 cordis（ctx.root）都能锚到同一个对象', () => {
  // 新版 cordis：根上下文挂在 ctx[Context.root]，读 ctx.root 直接抛错。
  const rootCtx = {}
  const newStyle = () => new Proxy({}, {
    get(_target, prop) {
      if (prop === HOST_ROOT_SYMBOL) return rootCtx
      if (prop === 'root') throw new Error('cannot get property "root" without inject')
      return undefined
    },
  })
  assert.equal(resolveHostRoot(newStyle()), rootCtx, '新 cordis 必须走 symbol')
  assert.equal(resolveHostRoot(newStyle()), rootCtx, '兄弟 entry 取到的是同一个根')

  // 旧版 cordis（如 4.0.2）：没有 root symbol，只有普通属性 root。
  const legacyRoot = {}
  const legacy = { root: legacyRoot }
  assert.equal(resolveHostRoot(legacy), legacyRoot, '旧 cordis 必须走 ctx.root')
  assert.equal(resolveHostRoot({ root: legacyRoot }), legacyRoot, '旧 cordis 兄弟也共享')

  // 显式测试上下文两者都没有：静默退回自身，不上报契约错误
  const bare = markTestContext({ name: 'bare' })
  const bareErrors = []
  assert.equal(resolveHostRoot(bare, undefined, err => bareErrors.push(err)), bare)
  assert.equal(bareErrors.length, 0)

  // 非测试上下文两者都失效：记录契约错误并发出警告
  const prodBroken = { name: 'broken' }
  const prodErrors = []
  const prodWarns = []
  assert.equal(resolveHostRoot(prodBroken, msg => prodWarns.push(msg), err => prodErrors.push(err)), prodBroken)
  assert.equal(prodErrors.length, 1)
  assert.equal(prodErrors[0].capability, 'cordis.ctx')
  assert.equal(prodErrors[0].feature, 'root')
  assert.equal(prodWarns.length, 1)

  // symbol 存在时优先于旧属性（迁移期宿主可能两者都有）。
  const both = { [HOST_ROOT_SYMBOL]: rootCtx, root: legacyRoot }
  assert.equal(resolveHostRoot(both), rootCtx)
})
