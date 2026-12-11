/**
 * 宿主契约防护端到端自检（Task 2.1）：
 * 1. 可选服务未安装（skills / sessionProjections 缺席）：零告警；
 * 2. 可选服务存在但契约破坏：隔离捕获不阻塞启动，写入 `rt.hostContractErrors`，通过 `/config` 与 `GET /doctor` 透出；
 * 3. 核心服务契约破坏（webServer / tools / cordis effect）：Fail-Fast 抛 `HostContractError`；
 * 4. Web 客户端 `slots` 契约破坏 Fail-Fast，`betterSidebar` / `layout` 契约破坏隔离降级并渲染 Workbench 顶部告警条。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { listenSafe } from './helpers.mjs'

const isoHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-contract-'))
process.env.USERPROFILE = isoHome
process.env.HOME = isoHome

const { applyAll, isHostContractError, markTestContext } = await import('../lib/index.js')
const require = createRequire(import.meta.url)

const cleanup = [isoHome]
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

function tmpConfig() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-contract-cfg-'))
  cleanup.push(base)
  for (const sub of ['out', 'wf', 'up', 'personal']) {
    fs.mkdirSync(path.join(base, sub), { recursive: true })
  }
  return {
    roots: [path.join(base, 'out')],
    outputDir: path.join(base, 'out'),
    workflowsDir: path.join(base, 'wf'),
    uploadsDir: path.join(base, 'up'),
    personalMaterialsDir: path.join(base, 'personal'),
    indexFile: path.join(base, 'assets.jsonl'),
    autoStart: false,
    autoDetect: false,
  }
}

async function bootHttp(ctxOverrides = {}) {
  const routes = []
  const ctx = markTestContext({
    effect: fn => fn(),
    get: name => {
      if (Object.hasOwn(ctxOverrides, name)) return ctxOverrides[name]
      if (name === 'webServer') {
        return { register: r => { routes.push(r); return () => {} } }
      }
      if (name === 'tools') {
        return { register: () => () => {} }
      }
      return undefined
    },
  })
  const rt = applyAll(ctx, tmpConfig())
  const handler = routes[0]?.handler
  assert.ok(handler, '应当注册 HTTP 前缀处理器')
  const server = http.createServer((req, res) => { void handler(req, res) })
  const port = await listenSafe(server)
  return {
    origin: `http://127.0.0.1:${port}`,
    rt,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}

test('可选服务未安装时 hostContractErrors 为空，/config 与 /doctor 不报告契约错误', async () => {
  const app = await bootHttp()
  try {
    assert.deepEqual(app.rt.hostContractErrors, [])
    const cfgRes = await (await fetch(`${app.origin}/comfyui-workbench/api/config`)).json()
    assert.equal(cfgRes.ok, true)
    assert.equal('hostContractErrors' in cfgRes.config, false)

    const docRes = await (await fetch(`${app.origin}/comfyui-workbench/api/doctor`)).json()
    assert.equal(docRes.ok, true)
    assert.equal(docRes.report.items.some(item => item.id === 'host'), false)
  } finally {
    await app.close()
  }
})

test('可选服务（skills / sessionProjections / workingDirectory）契约破坏：隔离捕获并透出至 /config 与 /doctor', async () => {
  const app = await bootHttp({
    skills: { broken: true },
    sessionProjections: { nope: 1 },
    workingDirectory: { invalid: 123 },
  })
  try {
    const errors = app.rt.hostContractErrors
    assert.equal(errors.length, 3, `应捕获 3 项契约破坏，实际：${JSON.stringify(errors)}`)
    assert.ok(errors.some(e => e.capability === 'skills' && e.feature === 'register'))
    assert.ok(errors.some(e => e.capability === 'sessionProjections' && e.feature === 'stateOf'))
    assert.ok(errors.some(e => e.capability === 'workingDirectory' && e.feature === 'defaultDirectory'))

    const cfgRes = await (await fetch(`${app.origin}/comfyui-workbench/api/config`)).json()
    assert.equal(cfgRes.config.hostContractErrors.length, 3)

    const docRes = await (await fetch(`${app.origin}/comfyui-workbench/api/doctor`)).json()
    const hostItem = docRes.report.items.find(item => item.id === 'host')
    assert.ok(hostItem, 'GET /doctor 必须出现 host 诊断项')
    assert.equal(hostItem.level, 'warn')
    assert.match(hostItem.detail, /skills\.register/)
    assert.match(hostItem.detail, /sessionProjections\.stateOf/)
    assert.equal(docRes.hostContractErrors.length, 3)
  } finally {
    await app.close()
  }
})

test('必选核心服务（webServer / tools / effect）契约破坏时 Fail-Fast 抛 HostContractError', () => {
  // 1. webServer 存在但缺少 register
  assert.throws(
    () => applyAll(markTestContext({
      effect: fn => fn(),
      get: name => (name === 'webServer' ? {} : undefined),
    }), tmpConfig()),
    err => isHostContractError(err) && err.capability === 'webServer' && err.feature === 'register',
  )

  // 2. tools 存在但缺少 register
  assert.throws(
    () => applyAll(markTestContext({
      effect: fn => fn(),
      get: name => (name === 'tools' ? { register: 'bad' } : undefined),
    }), tmpConfig()),
    err => isHostContractError(err) && err.capability === 'tools' && err.feature === 'register',
  )

  // 3. 未标记测试上下文且缺乏 ctx.effect
  assert.throws(
    () => applyAll({ get: () => undefined, root: {} }, tmpConfig()),
    err => isHostContractError(err) && err.capability === 'cordis.ctx' && err.feature === 'effect',
  )
})

test('客户端适配层：slots 契约破坏抛错；betterSidebar / layout 破坏隔离并在 Workbench 顶栏展示告警', async () => {
  let captured = null
  const prevWindow = globalThis.window
  globalThis.window = { __ModuleLoader__: { load: spec => { captured = spec } } }
  try {
    await import('../lib/client.js?contract-test=' + Date.now())
  } finally {
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
  }
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const mod = captured.factory(require)
  const {
    mountWorkbenchEntries,
    navigateToWorkbench,
    getClientHostContractIssues,
    clearClientHostContractIssues,
    Workbench,
    isHostContractError: isClientContractError,
  } = mod.__test

  clearClientHostContractIssues()
  const noopHandlers = {
    title: () => 'T',
    description: () => 'D',
    renderTabIcon: () => null,
    renderPanelIcon: () => null,
    renderTab: () => null,
    renderMain: () => null,
  }

  // 1. 核心 slots 接口损坏 → Fail-Fast 抛 HostContractError
  assert.throws(
    () => mountWorkbenchEntries({ get: name => (name === 'slots' ? { broken: true } : undefined) }, noopHandlers),
    err => isClientContractError(err) && err.surface === 'client' && err.capability === 'slots',
  )

  // 2. 可选 betterSidebar 与 layout 接口损坏 → 隔离降级并记录告警
  clearClientHostContractIssues()
  mountWorkbenchEntries(
    {
      get: () => undefined,
      inject: (_names, cb) => cb({ betterSidebar: { broken: true } }),
    },
    noopHandlers,
  )
  assert.equal(navigateToWorkbench({ get: name => (name === 'layout' ? {} : undefined) }), false)

  const clientIssues = getClientHostContractIssues()
  assert.ok(clientIssues.some(i => i.capability === 'betterSidebar'))
  assert.ok(clientIssues.some(i => i.capability === 'layout' && i.feature === 'selectPanel'))

  // 3. Workbench 渲染顶部告警条
  const html = renderToStaticMarkup(React.createElement(Workbench, {
    t: k => k,
    visible: true,
    goToConversation: () => {},
    openSidebar: () => false,
  }))
  assert.match(html, /class="cwb-contract-banner"/)
  assert.match(html, /betterSidebar/)
  assert.match(html, /layout\.selectPanel/)

  // 4. DSH 0.3.0-alpha.1 sidebarRight / sidebarRightTabs 接口损坏 → 隔离降级并记录告警
  clearClientHostContractIssues()
  mountWorkbenchEntries(
    {
      get: () => undefined,
      inject: (names, cb) => {
        if (Array.isArray(names) && names.includes('sidebarRight')) {
          cb({ sidebarRight: { broken: true }, sidebarRightTabs: { register: () => () => {} } })
        }
      },
    },
    noopHandlers,
  )
  const rightIssues = getClientHostContractIssues()
  assert.ok(rightIssues.some(i => i.capability === 'sidebarRight' && i.feature === 'openTab'))
  const htmlRight = renderToStaticMarkup(React.createElement(Workbench, {
    t: k => k,
    visible: true,
    goToConversation: () => {},
    openSidebar: () => false,
  }))
  assert.match(htmlRight, /sidebarRight\.openTab/)

  clearClientHostContractIssues()
})
