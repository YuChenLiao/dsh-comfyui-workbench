/**
 * 外观图鉴（female-appearance-atlas 完整版）+ 裁切数学 + `comfyui_material` 自检。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  ATLAS_PATH,
  bundledAtlasPackPath,
  createAtlasPack,
  createMaterialRegistry,
  materialTool,
  resolveCropRect,
} from '../lib/index.js'

const LIB_URL = new URL('../lib/index.js', import.meta.url).href
const TINY_WEBP = Buffer.from(
  'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
  'base64',
)

test('resolveCropRect 精确换算 rect（含缩放）与 grid 等分，并防越界', () => {
  // 等尺寸 rect
  assert.deepEqual(
    resolveCropRect({ kind: 'rect', x: 768, y: 0, w: 768, h: 501, sheetW: 1536, sheetH: 1024 }, 1536, 1024),
    { x: 768, y: 0, w: 768, h: 501 },
  )
  // 预览图等比缩放 50%
  assert.deepEqual(
    resolveCropRect({ kind: 'rect', x: 768, y: 500, w: 768, h: 524, sheetW: 1536, sheetH: 1024 }, 768, 512),
    { x: 384, y: 250, w: 384, h: 262 },
  )
  // 2x2 grid 右下格
  assert.deepEqual(
    resolveCropRect({ kind: 'grid', col: 1, row: 1, cols: 2, rows: 2 }, 1000, 800),
    { x: 500, y: 400, w: 500, h: 400 },
  )
})

test('随包 data/atlas/pack.json 完整版：7539 词条、9 领域、简介与 246 组合卡全量可读且无损补全', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-atlas-'))
  let fetchedRel = ''
  const pack = createAtlasPack({
    dataDir: tmp,
    origin: 'https://gladosai.github.io/female-appearance-atlas',
    bundledFile: bundledAtlasPackPath(LIB_URL),
    fetchImpl: async url => {
      fetchedRel = String(url)
      return new Response(TINY_WEBP, { status: 200 })
    },
    cropOptions: { disableNative: true },
  })
  const m = pack.manifest()
  assert.equal(m.id, 'atlas')
  assert.equal(m.count, 7539)
  assert.equal(m.collectionCount, 246)
  assert.equal(m.facets.length, 9, '应当有 9 大领域')
  // 只有明确的贴身/泳装/情趣/湿身 6 个类别标 adult（182 条）；绝不能把上游的 age_context/adult_only 误标成成人向
  assert.equal(m.adultCount, 182)
  assert.equal(m.safeCount, 7539 - 182)

  // 回归断言：正常体态动作与日常穿搭（上游带 adult_only=true 声明成年人年龄）绝不能被标为成人向
  const normalSuit = pack.get('DG001')
  assert.ok(normalSuit !== undefined)
  assert.notEqual(normalSuit.adult, true, '女扮男装西装不应标为成人向')
  const normalBodyPoses = pack.search({ category: '身体与动作', subcategory: '体态与动作', limit: 100 })
  assert.ok(normalBodyPoses.total > 0)
  assert.equal(normalBodyPoses.items.some(it => it.adult === true), false, '正常体态与动作不应被标为成人向')
  const intimate = pack.get('IN001')
  assert.equal(intimate?.adult, true, '情趣主题装扮应保留成人向标记供「只看常规」过滤')

  // 检索 art_comics（用户贴的分区）与无损补全检查
  const hit = pack.get('XG002')
  assert.ok(hit !== undefined)
  assert.equal(hit.name, '欧漫清线画风')
  assert.equal(hit.role, 'style')
  assert.equal(hit.prompt, hit.en, 'pack-index 应无损补全被瘦身省略的 prompt')
  assert.equal(hit.media[0].thumb, hit.media[0].full, 'pack-index 应无损补全被瘦身省略的 thumb')
  assert.ok(hit.description && hit.description.length > 5, '完整版必须包含中文简介')
  assert.ok(hit.extra?.designTip, '完整版必须包含设计要点')
  assert.equal(hit.media.length, 2, 'XG002 应带近景与全身两个槽位')
  assert.ok(ATLAS_PATH.test(hit.media[0].full))

  // fetchFile 放行合法拼图板路径，拒绝路径穿越与非 webp
  const okImg = await pack.fetchFile(hit.media[0].full)
  assert.equal(okImg.mediaType, 'image/webp')
  assert.match(fetchedRel, new RegExp(hit.media[0].full.replace('.', '\\.')))
  await assert.rejects(() => pack.fetchFile('../secret.webp'), /路径无效/)
  await assert.rejects(() => pack.fetchFile('images/evil.png'), /路径无效/)

  // onlySafe 收窄生效
  const all = pack.search({ limit: 1 })
  const safe = pack.search({ onlySafe: true, limit: 1 })
  assert.ok(safe.total < all.total)

  // 246 组合卡可检索
  const cols = pack.collections('魔女')
  assert.ok(cols.length >= 1)
  assert.ok(cols[0].refs.every(r => r.startsWith('atlas:')))
})

test('无本地裁剪器时 materialize 诚实降级（cropped: false + 提示），comfyui_material 完整闭环', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-atlas-fb-'))
  const pack = createAtlasPack({
    dataDir: tmp,
    origin: 'https://gladosai.github.io/female-appearance-atlas',
    bundledFile: bundledAtlasPackPath(LIB_URL),
    fetchImpl: async () => new Response(TINY_WEBP, { status: 200 }),
    cropOptions: { disableNative: true },
  })
  const registry = createMaterialRegistry()
  registry.register(pack)

  const uploads = path.join(tmp, 'uploads')
  const tool = materialTool({ registry, uploadsDir: () => uploads })

  // 搜索
  const searchRes = await tool.execute({ pack: 'atlas', query: '欧漫 清线' })
  assert.equal(searchRes.ok, true)
  assert.ok(searchRes.items.some(it => it.ref === 'atlas:XG002'))

  // 组合卡模式
  const colRes = await tool.execute({ pack: 'atlas', collections: true, query: '魔女' })
  assert.equal(colRes.ok, true)
  assert.equal(colRes.mode, 'collections')
  assert.ok(colRes.collections.length >= 1)

  // 取用降级：必须显式标 cropped: false 并给 note，不能静默冒充单图
  const fetchRes = await tool.execute({ ref: 'atlas:XG002', slot: 'main' })
  assert.equal(fetchRes.ok, true)
  assert.equal(fetchRes.cropped, false)
  assert.ok(typeof fetchRes.note === 'string' && fetchRes.note.includes('拼图板'))
  assert.equal(fetchRes.material.en, 'Franco-Belgian clear line comics')
  assert.ok(fs.existsSync(fetchRes.file))
})
