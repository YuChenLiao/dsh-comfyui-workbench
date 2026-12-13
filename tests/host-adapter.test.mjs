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
  wrapToolForDsh,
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
  assert.equal(hostLocale({ get: () => ({ getLocale: () => ({ active: 'en' }) }) }), 'en')
  assert.equal(hostLocale({ get: () => ({ getLocale: () => 'en-GB' }) }), 'en-GB')

  // DSH 0.3.0-alpha.1：navigateToConversation 根据 panelInfo 是否存在传 null 或 'conversation'
  const convPanels030 = []
  navigateToConversation({
    get: name => (name === 'layout' ? { panelInfo: {}, selectPanel: id => convPanels030.push(id) } : undefined),
  })
  assert.deepEqual(convPanels030, [null])
  const convPanels02x = []
  navigateToConversation({
    get: name => (name === 'layout' ? { selectPanel: id => convPanels02x.push(id) } : undefined),
  })
  assert.deepEqual(convPanels02x, ['conversation'])
})

test('客户端适配层：DSH 0.3.0-alpha.1 sidebarRight / sidebarRightTabs 与 mounted 状态处理', async () => {
  const mod = await loadClientModule()
  const {
    mountWorkbenchEntries,
    SIDEBAR_RIGHT_KIND,
    SIDEBAR_RIGHT_TAB_ID,
  } = mod.__test

  const registeredTabs = []
  const registeredSlots = []
  const openedKinds = []
  let mountedSnapshot = { activeKey: null }
  let renderedTabProps = null
  let disposedTabCount = 0
  let disposedSlotCount = 0
  const effects = []

  const hostSlots = {
    inject(slotName, fn) {
      registeredSlots.push(slotName)
      return fn()
    },
    register(opts, comp) {
      registeredSlots.push({ name: opts.name, key: opts.key ?? null, comp })
      return () => { disposedSlotCount += 1 }
    },
  }

  const res = mountWorkbenchEntries(
    {
      get: name => (name === 'slots' ? hostSlots : undefined),
      inject: (names, run) => {
        if (Array.isArray(names) && names.includes('sidebarRight')) {
          run({
            slots: hostSlots,
            sidebarRight: {
              mounted: { getSnapshot: () => mountedSnapshot },
              openTab: kind => openedKinds.push(kind),
            },
            sidebarRightTabs: {
              register: def => {
                registeredTabs.push(def)
                return () => { disposedTabCount += 1 }
              },
            },
            effect: fn => {
              const cleanup = fn()
              effects.push(cleanup)
              return cleanup
            },
          })
        }
      },
    },
    {
      title: () => 'ComfyUI 工作台',
      description: () => 'Desc',
      renderTabIcon: () => null,
      renderPanelIcon: () => null,
      renderTab: props => {
        renderedTabProps = props
        return null
      },
      renderMain: () => null,
    },
  )

  assert.equal(registeredTabs.length, 1)
  assert.equal(registeredTabs[0].id, SIDEBAR_RIGHT_TAB_ID)
  assert.equal(registeredTabs[0].kind, SIDEBAR_RIGHT_KIND)
  assert.equal(registeredTabs[0].multiple, false)
  assert.equal(registeredTabs[0].priority, 'extension')
  assert.ok(registeredSlots.includes('sidebar.right.pane.tab'))
  const tabSlotEntry = registeredSlots.find(s => typeof s === 'object' && s.name === 'sidebar.right.pane.tab')
  assert.ok(tabSlotEntry)
  assert.equal(tabSlotEntry.key, SIDEBAR_RIGHT_TAB_ID)
  tabSlotEntry.comp({ useTabInfo: () => ({ tab: { visible: true } }) })
  assert.deepEqual(renderedTabProps, { visible: true })

  // mounted 有值（会话激活）时，openSidebar 调用 sidebarRight.openTab(kind)
  assert.equal(res.openSidebar(), true)
  assert.deepEqual(openedKinds, [SIDEBAR_RIGHT_KIND])

  // mounted 为 undefined（处于全局主面板）时，不调 openTab 并返回 false
  mountedSnapshot = undefined
  assert.equal(res.openSidebar(), false)
  assert.deepEqual(openedKinds, [SIDEBAR_RIGHT_KIND])

  // cleanup 同时卸载 tab 与 keyed slot
  assert.equal(effects.length, 1)
  effects[0]()
  assert.equal(disposedTabCount, 1)
  assert.equal(disposedSlotCount, 1)
})

test('wrapToolForDsh：兼容 0.3.0-alpha.1 surface.replaceGeneration 与无损 JSON 规整', async () => {
  const received = []
  const wrapped = wrapToolForDsh({
    name: 'test_tool',
    description: 'test',
    parameters: {
      type: 'object',
      properties: {
        a: { type: 'string' },
        dropped: undefined,
      },
    },
    outputSchema: {
      type: 'object',
      dropped: undefined,
    },
    execute: async (_args, exec) => {
      received.push(exec)
      return {
        ok: true,
        negZero: -0,
        badNum: Number.NaN,
        omitMe: undefined,
        nested: [1, undefined, -0, Infinity],
      }
    },
  })

  assert.equal('dropped' in wrapped.parameters.properties, false)
  assert.equal('dropped' in wrapped.output.schema, false)

  const out = await wrapped.execute({}, {
    agent: {
      session: {
        id: 'sess-030',
        surface: { replaceGeneration: 4 },
      },
    },
  })

  assert.equal(received.length, 1)
  assert.equal(received[0].sessionId, 'sess-030')
  assert.equal(received[0].contextEpoch, 'surface:4')
  assert.equal('omitMe' in out, false)
  assert.equal(Object.is(out.negZero, 0), true)
  assert.equal(out.badNum, null)
  assert.equal(out.nested[1], null)
  assert.equal(Object.is(out.nested[2], 0), true)
  assert.equal(out.nested[3], null)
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

test('DSH 0.3.0 PTC 兼容：全部 14 个工具的 parameters 与 output.schema 符合严格 JSON Schema 子集', async () => {
  const coreTools = await import('../packages/core/dist/tools/index.js')
  const VALID_TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])
  const ALLOWED_KEYWORDS = new Set([
    'type', 'oneOf', 'properties', 'required', 'additionalProperties',
    'items', 'enum', 'const', 'description', 'title', 'default', 'examples',
  ])
  const violations = []
  function checkSchema(node, label) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      violations.push(`${label}: must be object`)
      return
    }
    for (const key of Object.keys(node)) {
      if (!ALLOWED_KEYWORDS.has(key)) violations.push(`${label}.${key}: unsupported keyword`)
    }
    if ('type' in node && (typeof node.type !== 'string' || !VALID_TYPES.has(node.type))) {
      violations.push(`${label}.type=${JSON.stringify(node.type)}: must be a single valid type string`)
    }
    if ('additionalProperties' in node && typeof node.additionalProperties !== 'boolean') {
      violations.push(`${label}.additionalProperties: must be boolean`)
    }
    if ('required' in node && Array.isArray(node.required)) {
      const props = node.properties ?? {}
      for (const req of node.required) {
        if (!(req in props)) violations.push(`${label}.required[${req}]: missing from properties`)
      }
    }
    if (node.properties && typeof node.properties === 'object') {
      for (const [k, v] of Object.entries(node.properties)) checkSchema(v, `${label}.properties.${k}`)
    }
    if (node.items) checkSchema(node.items, `${label}.items`)
    if (Array.isArray(node.oneOf)) node.oneOf.forEach((v, i) => checkSchema(v, `${label}.oneOf[${i}]`))
  }

  const dummyDeps = {
    driver: { mode: 'local', workflows: {}, nodes: {}, runs: {}, assets: {}, materials: {} },
    client: {},
    workflowsDir: '/tmp',
    outputDir: '/tmp',
    timeoutMs: 1000,
    pollIntervalMs: 1000,
    runs: { list: () => [] },
    index: {},
    assertWritable: () => {},
    getMaterialRegistry: () => ({ list: () => [] }),
    uploadsDir: () => '/tmp',
  }
  const allSpecs = []
  for (const group of coreTools.TOOL_GROUPS) {
    const built = group.build(dummyDeps)
    allSpecs.push(...(Array.isArray(built) ? built : [built]))
  }
  allSpecs.push(
    coreTools.danbooruLookupTool({}),
    coreTools.danbooruSyncTool({ sync: () => {} }, coreTools.DEFAULT_SYNC),
    coreTools.poseTool({}),
    coreTools.costumeTool({}),
    coreTools.characterTool({}),
    coreTools.materialTool({ getRegistry: () => ({ list: () => [] }) }),
  )
  assert.equal(allSpecs.length, 14, '应校验全部 14 个工具')

  for (const rawSpec of allSpecs) {
    const wrapped = wrapToolForDsh(rawSpec)
    checkSchema(wrapped.parameters, `${wrapped.name}.parameters`)
    checkSchema(wrapped.output.schema, `${wrapped.name}.output.schema`)
  }
  assert.deepEqual(violations, [], `存在不符合 DSH 0.3.0 PTC JSON Schema 子集的声明：\n${violations.join('\n')}`)

  // 确认 @cwb/core 保持原始通用 JSON Schema（未被 DSH 约束侵入），而 wrapToolForDsh 无副作用翻译为 oneOf
  const rawRun = coreTools.runTool(dummyDeps)
  assert.deepEqual(rawRun.parameters.properties.wait.type, ['boolean', 'integer'], '@cwb/core 原生 schema 不应被改写')
  const wrappedRun = wrapToolForDsh(rawRun)
  assert.deepEqual(wrappedRun.parameters.properties.wait.oneOf, [{ type: 'boolean' }, { type: 'integer' }])
  assert.deepEqual(rawRun.parameters.properties.wait.type, ['boolean', 'integer'], 'wrapToolForDsh 不得原地修改入参对象')
})

test('DSH 0.2.x / 0.3.x 混合代际能力切换与 0.3.0 输入框识别', async () => {
  // 模拟混合环境：0.2.x 的旧 contextEpoch 与 0.3.x 的 surface.replaceGeneration 同时存在时优先 v03
  const epochs = []
  const wrapped = wrapToolForDsh({
    name: 'epoch_probe',
    description: 'probe',
    parameters: { type: 'object', properties: {} },
    execute: async (_args, exec) => {
      epochs.push(exec.contextEpoch)
      return { ok: true }
    },
  })
  await wrapped.execute({}, {
    agent: { session: { id: 's1', contextEpoch: 2, surface: { replaceGeneration: 9 } } },
  })
  await wrapped.execute({}, {
    agent: { session: { id: 's2', compactionSeq: 5 } },
  })
  assert.deepEqual(epochs, ['surface:9', 5])

  // 客户端：data-composer-input（0.3.0）优先于 data-input-scroll（0.2.x）
  const mod = await loadClientModule()
  const makeEl = attrs => ({
    hasAttribute: name => Boolean(attrs[name]),
    closest: sel => (sel === '[data-input-scroll]' && attrs.inScroll ? {} : null),
  })
  const legacy = makeEl({ inScroll: true })
  const modern = makeEl({ 'data-composer-input': true })
  assert.equal(mod.__test.pickComposerEditor([legacy, modern], () => true), modern)
  assert.equal(mod.__test.pickComposerEditor([legacy], () => true), legacy)
})
