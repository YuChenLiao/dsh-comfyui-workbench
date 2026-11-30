/**
 * 个人素材库（personal-store）与零依赖 ZIP 读写自检。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { test } from 'node:test'

import {
  buildMaterialZip,
  createPersonalMaterialsStore,
  readMaterialZip,
} from '../lib/index.js'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

/** 构造一个带 Deflate（method=8）的最小合法 ZIP，验证用户手工压的 ZIP 也能导入。 */
function buildDeflateZip(name, data) {
  const compressed = zlib.deflateRawSync(data)
  const nameBuf = Buffer.from(name, 'utf8')
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0x0800, 6)
  local.writeUInt16LE(8, 8) // Deflate
  local.writeUInt32LE(0, 14) // crc=0 跳过检查或算真实 crc
  local.writeUInt32LE(compressed.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)

  const offset = 0
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(0x0800, 8)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(0, 16)
  central.writeUInt32LE(compressed.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  central.writeUInt32LE(offset, 42)

  const cdOffset = local.length + nameBuf.length + compressed.length
  const cdSize = central.length + nameBuf.length
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(cdSize, 12)
  end.writeUInt32LE(cdOffset, 16)
  return Buffer.concat([local, nameBuf, compressed, central, nameBuf, end])
}

test('个人素材库 CRUD：纯提示词卡、多槽位 OC 设定卡、编辑与删图清理', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-personal-'))
  const store = createPersonalMaterialsStore({ dir })

  // 1. 纯提示词卡（0 图）
  const promptCard = store.createEntry({
    role: 'prompt',
    name: '赛博夜景配方',
    taxonomy: ['画风配方'],
    tags: ['cyberpunk', 'neon'],
    prompt: 'cyberpunk neon rain, cinematic lighting',
    negativePrompt: 'blurry, lowres',
  })
  assert.equal(promptCard.packId, 'personal')
  assert.equal(promptCard.media.length, 0)

  // 2. 多槽位 OC 设定卡
  const oc = store.createEntry({
    id: 'oc_alice',
    role: 'character',
    name: '爱丽丝',
    taxonomy: ['原创OC', '主线角色'],
    tags: ['金发', '蓝瞳'],
    prompt: 'alice_oc, blonde hair, blue eyes',
    images: [
      { slot: 'turnaround', label: '三视图', buffer: TINY_PNG },
      { slot: 'expression', label: '表情差分', buffer: TINY_PNG },
    ],
  })
  assert.equal(oc.ref, 'personal:oc_alice')
  assert.equal(oc.media.length, 2)

  const fetched = await store.fetchImage('oc_alice', 'turnaround', 'full')
  assert.equal(fetched.mediaType, 'image/png')
  assert.equal(fetched.from, 'local')

  const uploads = path.join(dir, 'uploads')
  const mat = await store.materialize('oc_alice', 'expression', 'full', uploads)
  assert.ok(fs.existsSync(mat.file))
  assert.match(mat.file, /oc_alice_expression\.png$/)

  // 3. 更新：删一个槽位 + 改名
  const updated = store.updateEntry('oc_alice', {
    name: '爱丽丝·改',
    removeSlots: ['expression'],
  })
  assert.equal(updated.name, '爱丽丝·改')
  assert.equal(updated.media.length, 1)
  assert.equal(fs.existsSync(path.join(dir, 'images', 'oc_alice', 'expression.png')), false)

  // 4. 删除条目：连带图片目录一并清理不留孤儿
  assert.equal(store.deleteEntry('oc_alice'), true)
  assert.equal(store.get('oc_alice'), undefined)
  assert.equal(fs.existsSync(path.join(dir, 'images', 'oc_alice')), false)
})

test('相册存为素材：强制授权根校验，通过后复制一份脱离原文件生命周期', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-copy-'))
  const authDir = path.join(tmp, 'gallery')
  const secretDir = path.join(tmp, 'secret')
  fs.mkdirSync(authDir, { recursive: true })
  fs.mkdirSync(secretDir, { recursive: true })
  const okImg = path.join(authDir, 'gen.png')
  const badImg = path.join(secretDir, 'private.png')
  fs.writeFileSync(okImg, TINY_PNG)
  fs.writeFileSync(badImg, TINY_PNG)

  const store = createPersonalMaterialsStore({
    dir: path.join(tmp, 'personal'),
    canReadAsset: file => path.resolve(file).startsWith(path.resolve(authDir)),
  })

  // 未授权路径必须被拒
  assert.throws(
    () => store.createEntry({ role: 'character', name: '偷读', fromAssetPath: badImg }),
    /不在授权目录范围内/,
  )

  // 已授权路径：复制一份到个人库，删掉原相册图后个人库依然可读
  const created = store.createEntry({
    role: 'character',
    name: '相册收藏',
    prompt: 'masterpiece, 1girl',
    fromAssetPath: okImg,
  })
  fs.unlinkSync(okImg)
  assert.equal(fs.existsSync(okImg), false)
  assert.ok(fs.existsSync(path.join(tmp, 'personal', created.media[0].full)), '复制进个人库的图不应受删相册影响')
})

test('安全负测：非法图片字节、路径穿越 slot/id、路径穿越 ZIP 全拦截', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-sec-'))
  const store = createPersonalMaterialsStore({ dir })

  assert.throws(
    () => store.createEntry({
      role: 'other',
      name: '假图',
      images: [{ slot: 'main', label: '主图', buffer: Buffer.from('not-an-image-at-all-12345678901234567890') }],
    }),
    /PNG \/ JPEG \/ WebP/,
  )

  assert.throws(
    () => store.createEntry({ id: '../escape', role: 'other', name: '越界' }),
    /无效的 id/,
  )

  const evilZip = buildMaterialZip([{ name: '../evil.txt', data: Buffer.from('boom') }])
  assert.throws(() => readMaterialZip(evilZip), /路径穿越/)
})

test('标准包 ZIP 导出与再导入闭环（含 Store 与 Deflate）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-zip-'))
  const src = createPersonalMaterialsStore({ dir: path.join(tmp, 'src') })
  const e1 = src.createEntry({
    id: 'my_style',
    role: 'style',
    name: '水彩厚涂',
    prompt: 'watercolor impasto',
    images: [{ slot: 'main', label: '示例', buffer: TINY_PNG }],
  })
  src.upsertCollection({ id: 'col_1', name: '常用套装', refs: [e1.ref], prompt: 'watercolor impasto' })

  // Store ZIP 导出 → 空库导入
  const zipBuf = src.exportZip()
  const dst = createPersonalMaterialsStore({ dir: path.join(tmp, 'dst') })
  const r1 = dst.importBundle(zipBuf, 'merge')
  assert.equal(r1.added, 1)
  assert.equal(r1.collectionsAdded, 1)
  assert.equal(dst.get('my_style')?.name, '水彩厚涂')
  assert.ok(fs.existsSync(path.join(tmp, 'dst', 'images', 'my_style', 'main.png')))

  // 重复导入：merge 跳过，rename 改名追加
  const r2 = dst.importBundle(zipBuf, 'merge')
  assert.equal(r2.added, 0)
  assert.equal(r2.skipped, 1)

  const r3 = dst.importBundle(zipBuf, 'rename')
  assert.equal(r3.added, 1)
  assert.equal(r3.renamed, 1)
  assert.equal(dst.manifest().count, 2)

  // Deflate ZIP 解压兼容
  const deflateZip = buildDeflateZip('pack.json', Buffer.from(JSON.stringify({
    schema: 'cwb-material-pack/v1',
    id: 'ext',
    name: '外部包',
    version: '1',
    kind: 'local',
    defaultRole: 'prompt',
    entries: [{ id: 'd1', role: 'prompt', name: 'Deflate条目', taxonomy: ['测试'], tags: [], prompt: 'test', media: [] }],
  })))
  const r4 = dst.importBundle(deflateZip, 'merge')
  assert.equal(r4.added, 1)
  assert.equal(dst.get('d1')?.name, 'Deflate条目')
})
