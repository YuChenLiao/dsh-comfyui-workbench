/**
 * 素材库契约工具暴露、模型侧受控写动作、包/目录导入与外挂自定义 Pack 自检（Task 2.2）。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

const isoHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-mat-tools-home-'))
process.env.USERPROFILE = isoHome
process.env.HOME = isoHome

const {
  applyAll,
  buildMaterialZip,
  createLocalMaterialPack,
  createMaterialRegistry,
  createPersonalMaterialsStore,
  markTestContext,
  materialTool,
  scanCustomMaterialPackDirs,
} = await import('../lib/index.js')

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

const cleanup = [isoHome]
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

function setupHarness() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-mat-tools-'))
  cleanup.push(base)
  const personalDir = path.join(base, 'personal')
  const authDir = path.join(base, 'authorized')
  const secretDir = path.join(base, 'secret')
  const uploadsDir = path.join(base, 'uploads')
  for (const d of [personalDir, authDir, secretDir, uploadsDir]) fs.mkdirSync(d, { recursive: true })

  const canRead = target => path.resolve(target).startsWith(path.resolve(authDir))
  const personal = createPersonalMaterialsStore({ dir: personalDir, canReadAsset: canRead })
  const registry = createMaterialRegistry()
  registry.register(personal)

  const tool = materialTool({
    registry,
    uploadsDir: () => uploadsDir,
    personal,
    canReadFile: canRead,
    customPackDirs: () => [],
  })
  return { base, personalDir, authDir, secretDir, uploadsDir, personal, registry, tool }
}

test('comfyui_material action=schema 返回 cwb-material-pack/v1 契约与最小可导入样例', async () => {
  const h = setupHarness()
  const schemaRes = await h.tool.execute({ action: 'schema' })
  assert.equal(schemaRes.ok, true)
  assert.equal(schemaRes.mode, 'schema')
  assert.equal(schemaRes.schema, 'cwb-material-pack/v1')
  assert.ok(Array.isArray(schemaRes.roles) && schemaRes.roles.includes('character'))
  assert.equal(schemaRes.constraints.maxImageBytes, 16 * 1024 * 1024)
  assert.ok(schemaRes.minimalExample && Array.isArray(schemaRes.minimalExample.entries))
  assert.ok(typeof schemaRes.securityNotice === 'string' && schemaRes.securityNotice.length > 0)

  // 用返回的 minimalExample（去掉需落盘的 media）可直接通过 import_bundle 验证
  const example = structuredClone(schemaRes.minimalExample)
  example.entries[0].media = []
  const imported = await h.tool.execute({ action: 'import_bundle', packData: example })
  assert.equal(imported.ok, true)
  assert.equal(imported.added, 1)
})

test('comfyui_material create（单条/批量）、fromAssetPath、filePath 与安全越界拦截', async () => {
  const h = setupHarness()
  const okPng = path.join(h.authDir, 'ok.png')
  const badPng = path.join(h.secretDir, 'secret.png')
  const fakeImg = path.join(h.authDir, 'not-img.png')
  fs.writeFileSync(okPng, TINY_PNG)
  fs.writeFileSync(badPng, TINY_PNG)
  fs.writeFileSync(fakeImg, Buffer.from('not-an-image-at-all-0123456789abcdef'))

  // 1. 授权目录内图片支持 fromAssetPath 与多槽位 filePath 创建
  const created = await h.tool.execute({
    action: 'create',
    id: 'oc_luna',
    role: 'character',
    name: '露娜',
    taxonomy: ['原创OC', '主线'],
    tags: ['silver hair', 'moon'],
    prompt: 'luna_oc, silver hair',
    fromAssetPath: okPng,
    fromAssetSlot: 'portrait',
    images: [{ slot: 'turnaround', label: '三视图', filePath: okPng }],
  })
  assert.equal(created.ok, true)
  assert.equal(created.entry.ref, 'personal:oc_luna')
  assert.equal(created.entry.media.length, 2)

  // 2. 批量创建
  const batch = await h.tool.execute({
    action: 'create',
    entries: [
      { id: 'st_watercolor', role: 'style', name: '透明水彩', prompt: 'watercolor wash' },
      { id: 'bg_rain', role: 'scene', name: '雨夜街道', prompt: 'rainy neon street' },
    ],
  })
  assert.equal(batch.ok, true)
  assert.equal(batch.created.length, 2)

  // 3. 越权 filePath / fromAssetPath / 伪造图片字节 / 非法 id 一律拦截
  const errSecret = await h.tool.execute({
    action: 'create',
    role: 'character',
    name: '越权测试',
    images: [{ slot: 'main', label: '图', filePath: badPng }],
  })
  assert.equal(errSecret.ok, false)
  assert.match(errSecret.error, /授权目录/)

  const errMagic = await h.tool.execute({
    action: 'create',
    role: 'other',
    name: '伪造头',
    images: [{ slot: 'main', label: '图', filePath: fakeImg }],
  })
  assert.equal(errMagic.ok, false)
  assert.match(errMagic.error, /PNG \/ JPEG \/ WebP/)

  const errTraversal = await h.tool.execute({
    action: 'create',
    id: '../escape',
    role: 'other',
    name: '穿越',
  })
  assert.equal(errTraversal.ok, false)
  assert.match(errTraversal.error, /无效的 id/)

  // 4. 更新（支持 personal:<id>、删槽位、追加 dataUrl 图）与组合卡写入
  const tinyDataUrl = `data:image/png;base64,${TINY_PNG.toString('base64')}`
  const updated = await h.tool.execute({
    action: 'update',
    ref: 'personal:oc_luna',
    name: '露娜·V2',
    removeSlots: ['portrait'],
    putImages: [{ slot: 'outfit', label: '常服', dataUrl: tinyDataUrl }],
  })
  assert.equal(updated.ok, true)
  assert.equal(updated.entry.name, '露娜·V2')
  assert.deepEqual(updated.entry.media.map(m => m.slot).sort(), ['outfit', 'turnaround'])

  // 拒绝修改非 personal 只读库
  const roErr = await h.tool.execute({ action: 'update', ref: 'atlas:XG002', name: 'x' })
  assert.equal(roErr.ok, false)
  assert.match(roErr.error, /只读/)

  const col = await h.tool.execute({
    action: 'upsert_collection',
    id: 'col_luna',
    name: '露娜套装',
    refs: ['personal:oc_luna', 'personal:st_watercolor'],
    prompt: 'luna_oc, watercolor wash',
  })
  assert.equal(col.ok, true)
  assert.equal(col.collection.id, 'col_luna')
})

test('comfyui_material import_bundle 支持 ZIP / 目录包导入、安全门禁与来源提示', async () => {
  const h = setupHarness()
  const packDir = path.join(h.authDir, 'ext-pack')
  fs.mkdirSync(path.join(packDir, 'images', 'e1'), { recursive: true })
  fs.writeFileSync(path.join(packDir, 'images', 'e1', 'main.png'), TINY_PNG)
  fs.writeFileSync(path.join(packDir, 'pack.json'), JSON.stringify({
    schema: 'cwb-material-pack/v1',
    id: 'ext-pack',
    name: '外部导入测试包',
    version: '1',
    kind: 'local',
    defaultRole: 'style',
    entries: [{
      id: 'e1',
      role: 'style',
      name: '厚涂光影',
      taxonomy: ['画风'],
      tags: ['impasto'],
      prompt: 'impasto lighting',
      media: [{ slot: 'main', label: '示例', thumb: 'images/e1/main.png', full: 'images/e1/main.png' }],
    }],
  }, null, 2))

  // 目录导入
  const dirImp = await h.tool.execute({ action: 'import_bundle', bundlePath: packDir, mode: 'merge' })
  assert.equal(dirImp.ok, true)
  assert.equal(dirImp.added, 1)
  assert.ok(typeof dirImp.sourceNotice === 'string' && dirImp.sourceNotice.length > 0)

  // Fetch 导入条目应带上外部数据来源安全提示
  const fetched = await h.tool.execute({ ref: 'personal:e1' })
  assert.equal(fetched.ok, true)
  assert.ok(fs.existsSync(fetched.file))
  assert.ok(typeof fetched.sourceNotice === 'string')

  // ZIP 导入 rename 模式
  const zipPath = path.join(h.authDir, 'bundle.zip')
  fs.writeFileSync(zipPath, buildMaterialZip([
    {
      name: 'pack.json',
      data: Buffer.from(JSON.stringify({
        schema: 'cwb-material-pack/v1',
        id: 'ext-zip',
        name: 'ZIP包',
        version: '1',
        kind: 'local',
        defaultRole: 'prompt',
        entries: [{ id: 'e1', role: 'prompt', name: '厚涂副本', taxonomy: ['画风'], tags: [], prompt: 'copy', media: [] }],
      })),
    },
  ]))
  const zipImp = await h.tool.execute({ action: 'import_bundle', bundlePath: zipPath, mode: 'rename' })
  assert.equal(zipImp.ok, true)
  assert.equal(zipImp.renamed, 1)

  // 未授权目录的导入路径必须拒绝
  const unauthPath = path.join(h.secretDir, 'evil-pack.zip')
  fs.writeFileSync(unauthPath, TINY_PNG)
  const blocked = await h.tool.execute({ action: 'import_bundle', bundlePath: unauthPath })
  assert.equal(blocked.ok, false)
  assert.match(blocked.error, /授权目录/)
})

test('外挂自定义本地 Pack 目录（customMaterialPackDirs）：扫描、挂载只读、搜索、落盘与安全校验', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-custom-pack-'))
  cleanup.push(base)
  const packRoot = path.join(base, 'packs-hub')
  const packA = path.join(packRoot, 'pack-a')
  const outDir = path.join(base, 'out')
  const wfDir = path.join(base, 'wf')
  const upDir = path.join(base, 'up')
  const personalDir = path.join(base, 'personal')
  for (const d of [path.join(packA, 'images', 'char1'), outDir, wfDir, upDir, personalDir]) {
    fs.mkdirSync(d, { recursive: true })
  }
  fs.writeFileSync(path.join(packA, 'images', 'char1', 'main.png'), TINY_PNG)
  fs.writeFileSync(path.join(packA, 'pack.json'), JSON.stringify({
    schema: 'cwb-material-pack/v1',
    id: 'studio-pack',
    name: '工作室自定义包',
    version: '1',
    kind: 'local',
    writable: true, // 外挂目录运行时必须强制降级为只读
    defaultRole: 'character',
    entries: [{
      id: 'char1',
      role: 'character',
      name: '红发剑士',
      taxonomy: ['剑与魔法'],
      tags: ['red hair', 'sword'],
      prompt: '1girl, red hair, knight armor',
      media: [{ slot: 'main', label: '立绘', thumb: 'images/char1/main.png', full: 'images/char1/main.png' }],
    }],
  }, null, 2))

  assert.deepEqual(scanCustomMaterialPackDirs([packRoot]), [packA])
  const localPack = createLocalMaterialPack({ dir: packA })
  assert.equal(localPack.manifest().writable, false, '外挂自定义包必须标记为只读')

  // 通过 applyAll 自动从 customMaterialPackDirs 挂载并注册到 comfyui_material
  const tools = []
  const routes = []
  const ctx = markTestContext({
    effect: fn => fn(),
    get: name => {
      if (name === 'webServer') return { register: r => { routes.push(r); return () => {} } }
      if (name === 'tools') return { register: s => { tools.push(s); return () => {} } }
      return undefined
    },
  })
  const rt = applyAll(ctx, {
    roots: [outDir],
    outputDir: outDir,
    workflowsDir: wfDir,
    uploadsDir: upDir,
    personalMaterialsDir: personalDir,
    customMaterialPackDirs: [packRoot],
    indexFile: path.join(base, 'assets.jsonl'),
    disabledComponents: ['panel.poses', 'panel.costumes', 'panel.characters', 'panel.atlas'],
    autoStart: false,
    autoDetect: false,
  })

  const packManifest = rt.materialRegistry.listPacks().find(p => p.id === 'studio-pack')
  assert.ok(packManifest, 'customMaterialPackDirs 中的包应自动挂载')
  assert.equal(packManifest.writable, false)

  const matTool = tools.find(t => t.name === 'comfyui_material')
  assert.ok(matTool)
  const searchRes = await matTool.execute({ pack: 'studio-pack', query: '剑士' })
  assert.equal(searchRes.ok, true)
  assert.equal(searchRes.items[0].ref, 'studio-pack:char1')

  const fetchRes = await matTool.execute({ ref: 'studio-pack:char1' })
  assert.equal(fetchRes.ok, true)
  assert.ok(fs.existsSync(fetchRes.file))
  assert.ok(typeof fetchRes.sourceNotice === 'string', '外挂包条目应带数据来源安全提示')
})
