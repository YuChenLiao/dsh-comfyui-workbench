/**
 * 组件隔离自检。
 *
 * 拆分的目的不是"文件分开放"，而是：关掉一个组件只少了它那份能力，
 * 且某个组件构建失败时其他组件照常上线。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { listenSafe } from './helpers.mjs'


import { registerTools } from '../lib/index.js'

// 主目录隔离：否则会扫到本机真实的产物与索引
const isoHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cwf-comp-'))
process.env.USERPROFILE = isoHome
process.env.HOME = isoHome
const { applyAll, markTestContext } = await import('../lib/index.js')

/** 最小假宿主：只提供 webServer 与 tools。 */
async function boot(config) {
  const routes = []
  const tools = []
  const skills = []
  const ctx = markTestContext({
    effect: factory => { factory() },
    get: name => {
      if (name === 'webServer') return { register: route => { routes.push(route); return () => {} } }
      if (name === 'tools') return { register: spec => { tools.push(spec); return () => {} } }
      if (name === 'skills') return { register: skill => { skills.push(skill); return () => {} } }
      return undefined
    },
    logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  })
  applyAll(ctx, config)

  const route = routes.find(item => item.path === '/comfyui-workbench/api')
  const server = http.createServer(route.handler)
  const port = await listenSafe(server)
  const origin = `http://127.0.0.1:${port}`
  return {
    origin,
    tools: tools.map(spec => spec.name),
    skills,
    get: async pathname => {
      const res = await fetch(origin + pathname)
      return { status: res.status, body: await res.json().catch(() => null) }
    },
    close: () => new Promise(resolve => server.close(resolve)),
  }
}

function dirs() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cwf-comp-run-'))
  const out = path.join(base, 'out')
  const wf = path.join(base, 'wf')
  const up = path.join(base, 'up')
  for (const dir of [out, wf, up]) fs.mkdirSync(dir, { recursive: true })
  return { base, out, wf, up, index: path.join(base, 'assets.jsonl') }
}

const baseConfig = d => ({
  roots: [d.out],
  outputDir: d.out,
  workflowsDir: d.wf,
  uploadsDir: d.up,
  indexFile: d.index,
  autoStart: false,
  autoDetect: false,
})

test('默认全开：两组路由与十四个工具都在', async () => {
  const d = dirs()
  const app = await boot(baseConfig(d))
  try {
    assert.equal((await app.get('/comfyui-workbench/api/items')).status, 200)
    assert.equal((await app.get('/comfyui-workbench/api/workflows')).status, 200)
    assert.equal((await app.get('/comfyui-workbench/api/materials/packs')).status, 200)
    // 八个 comfyui_*（含 compose / node_search / run_batch / workflow）
    // + pose / costume / character / material 四个素材工具 + 两个 danbooru_*
    assert.equal(app.tools.length, 14)
  } finally {
    await app.close()
  }
})

test('关掉云端面板：/cloud/profiles 404，panel.cloud 关闭且工作流仍可用', async () => {
  const d = dirs()
  const app = await boot({ ...baseConfig(d), disabledComponents: ['panel.cloud'] })
  try {
    assert.equal((await app.get('/comfyui-workbench/api/cloud/profiles')).status, 404)
    assert.equal((await app.get('/comfyui-workbench/api/workflows')).status, 200)
    const config = await app.get('/comfyui-workbench/api/config')
    assert.equal(config.body.config.components['panel.cloud'], false)
  } finally {
    await app.close()
  }
})

test('关掉相册：/items 404，工作流仍可用', async () => {
  const d = dirs()
  const app = await boot({ ...baseConfig(d), disabledComponents: ['panel.gallery'] })
  try {
    assert.equal((await app.get('/comfyui-workbench/api/items')).status, 404, '相册路由应消失')
    assert.equal((await app.get('/comfyui-workbench/api/workflows')).status, 200, '工作流不该被牵连')
    const config = await app.get('/comfyui-workbench/api/config')
    assert.equal(config.body.config.components['panel.gallery'], false)
    assert.equal(config.body.config.components['panel.workflow'], true)
  } finally {
    await app.close()
  }
})

test('关掉云端面板：/cloud/profiles 404，panel.cloud 关闭且工作流仍可用', async () => {
  const d = dirs()
  const app = await boot({ ...baseConfig(d), disabledComponents: ['panel.cloud'] })
  try {
    assert.equal((await app.get('/comfyui-workbench/api/cloud/profiles')).status, 404)
    assert.equal((await app.get('/comfyui-workbench/api/workflows')).status, 200)
    const config = await app.get('/comfyui-workbench/api/config')
    assert.equal(config.body.config.components['panel.cloud'], false)
  } finally {
    await app.close()
  }
})

test('关掉工作流面板：/workflows 与 /run 404，相册仍可用', async () => {
  const d = dirs()
  const app = await boot({ ...baseConfig(d), disabledComponents: ['panel.workflow'] })
  try {
    assert.equal((await app.get('/comfyui-workbench/api/workflows')).status, 404)
    // 关掉工作流面板后 /run 整条路由消失（404），而不是"存在但方法不对"（405）
    assert.equal((await app.get('/comfyui-workbench/api/run')).status, 404)
    assert.equal((await app.get('/comfyui-workbench/api/items')).status, 200)
  } finally {
    await app.close()
  }
})

test('关掉云端面板：/cloud/profiles 404，panel.cloud 关闭且工作流仍可用', async () => {
  const d = dirs()
  const app = await boot({ ...baseConfig(d), disabledComponents: ['panel.cloud'] })
  try {
    assert.equal((await app.get('/comfyui-workbench/api/cloud/profiles')).status, 404)
    assert.equal((await app.get('/comfyui-workbench/api/workflows')).status, 200)
    const config = await app.get('/comfyui-workbench/api/config')
    assert.equal(config.body.config.components['panel.cloud'], false)
  } finally {
    await app.close()
  }
})

test('关掉工作流编辑：那个工具不注册，生图工具照常', async () => {
  const d = dirs()
  const app = await boot({ ...baseConfig(d), disabledComponents: ['tool.workflow-edit'] })
  try {
    assert.ok(app.tools.includes('comfyui_run'), '生图工具应在线')
    assert.ok(!app.tools.includes('comfyui_workflow_edit'), '编辑工具应被关掉')
  } finally {
    await app.close()
  }
})

test('关掉云端面板：/cloud/profiles 404，panel.cloud 关闭且工作流仍可用', async () => {
  const d = dirs()
  const app = await boot({ ...baseConfig(d), disabledComponents: ['panel.cloud'] })
  try {
    assert.equal((await app.get('/comfyui-workbench/api/cloud/profiles')).status, 404)
    assert.equal((await app.get('/comfyui-workbench/api/workflows')).status, 200)
    const config = await app.get('/comfyui-workbench/api/config')
    assert.equal(config.body.config.components['panel.cloud'], false)
  } finally {
    await app.close()
  }
})

test('某个工具构建抛错，其余工具照常注册', () => {
  const registered = []
  const warnings = []
  const report = registerTools(
    [
      { name: 'good-a', component: 'tool.generate', title: '', build: () => ({ name: 'a', description: '', parameters: {}, output: { type: 'text' }, execute: async () => ({}) }) },
      { name: 'bad', component: 'tool.generate', title: '', build: () => { throw new Error('schema 构造失败') } },
      { name: 'good-b', component: 'tool.generate', title: '', build: () => ({ name: 'b', description: '', parameters: {}, output: { type: 'text' }, execute: async () => ({}) }) },
    ],
    {},
    { register: spec => registered.push(spec.name), warn: message => warnings.push(message) },
  )

  assert.deepEqual(registered, ['a', 'b'], '坏的那个不该拖累其他')
  assert.equal(report.failed.length, 1)
  assert.match(report.failed[0].message, /schema/)
  assert.match(warnings[0], /其余工具不受影响/)
})

/**
 * 使用说明以 embedded skill 的形式注册给模型。
 *
 * 起因：实际使用中模型经常绕过 `vars`，改为复制/改写工作流 JSON 再走 `workflow.path`。
 * 工具描述补了"别改文件"，但四层分工、标准路径、三种误用这些**取舍**放不进参数说明 ——
 * 那部分靠这个 skill。
 */
test('使用说明注册成 skill：名字、描述、正文都在', async () => {
  const app = await boot({ roots: [dirs().out] })
  try {
    const skill = app.skills.find(item => item.name === 'comfyui-workbench')
    assert.ok(skill !== undefined, '应当注册 comfyui-workbench 这个 skill')
    // `source` 是宿主的加载前置条件：缺了它，目录里看得见、模型一点开就抛
    // `loaded skill "…" source must be a string` —— 比不注册更糟。注册时宿主不校验，
    // 所以只能在这里钉住。
    assert.equal(typeof skill.source, 'string', '缺 source 会让加载阶段抛错')
    assert.ok(skill.source.length > 0)
    // 描述决定模型什么时候加载它，必须覆盖三类触发场景
    assert.match(skill.description, /出图/)
    assert.match(skill.description, /素材/)
    assert.match(skill.description, /排查/)
    assert.ok(skill.description.length > 60, '描述太短，模型判断不出何时该加载')

    // 正文里的**数字**必须与实现一致 —— 这类断言以前没有，把「六块」写成「十八块」
    // 也照样全绿。数字是模型的行为依据，写错比写漏更贵。
    const content = skill.content
    const panels = (await import('../lib/index.js')).componentStateOf
    for (const [needle, label] of [
      [/六个顶层面板/, '顶层面板数（与 Workbench 的 6 个 TABS 对齐）'],
      [/十四个工具/, '工具数'],
      [/7539/, '外观图鉴词条数'],
      [/246/, '外观图鉴组合卡数'],
      [/comfyui_material/, '统一素材工具名'],
      [/20 个 AI 娘设定板/, '角色库条目数'],
      [/99372/, '标签条数'],
      [/288 组/, '姿势组数'],
      [/1407 套/, '衣装套数'],
      [/115 秒/, '出图中位耗时'],
      [/336 秒/, '出图最长耗时'],
    ]) {
      assert.match(content, needle, `正文缺 ${label}，或者把数字写错了`)
    }
    assert.equal(typeof panels, 'function')

    // 关键判断：四层分工、标准路径、三种误用、以及「改参数存回模板」的正规路径
    for (const [needle, label] of [
      [/模板/, '要讲模板这一层'],
      [/vars/, '要讲变量这一层'],
      [/sidecar/, '要讲产物与复现凭据'],
      [/UI 格式/, '要点名 UI 格式不能直接跑'],
      [/为了改参数去改写工作流 JSON/, '最常见的误用要写明'],
      [/comfyui_workflow_edit/, '要把「存回模板」的正规路径指出来，否则模型只会去改文件'],
    ]) {
      assert.match(content, needle, `正文缺段：${label}`)
    }
  } finally {
    await app.close()
  }
})

test('关掉云端面板：/cloud/profiles 404，panel.cloud 关闭且工作流仍可用', async () => {
  const d = dirs()
  const app = await boot({ ...baseConfig(d), disabledComponents: ['panel.cloud'] })
  try {
    assert.equal((await app.get('/comfyui-workbench/api/cloud/profiles')).status, 404)
    assert.equal((await app.get('/comfyui-workbench/api/workflows')).status, 200)
    const config = await app.get('/comfyui-workbench/api/config')
    assert.equal(config.body.config.components['panel.cloud'], false)
  } finally {
    await app.close()
  }
})

