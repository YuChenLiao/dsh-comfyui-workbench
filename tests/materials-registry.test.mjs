/**
 * 统一素材注册表与老三库（姿势 / 衣装写实+二次元 / 角色）Adapter 自检。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  bundledCatalogPath,
  bundledCharacterCatalogPath,
  bundledCostumePath,
  charactersPackAdapter,
  costumesPackAdapter,
  createCharactersIndex,
  createCostumesIndex,
  createImageCache,
  createMaterialRegistry,
  createPosesIndex,
  parseRef,
  posesPackAdapter,
} from '../lib/index.js'

const LIB_URL = new URL('../lib/index.js', import.meta.url).href
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function fakeImages(dir, pathPattern, cacheSubdirs) {
  return createImageCache({
    cacheDir: dir,
    origin: 'https://example.test',
    pathPattern,
    cacheSubdirs,
    fetchImpl: async () => new Response(TINY_PNG, { status: 200 }),
  })
}

test('parseRef 拒绝非法 packId 与路径穿越，正常解析 packId:id', () => {
  assert.deepEqual(parseRef('atlas:XG002'), { packId: 'atlas', id: 'XG002' })
  assert.deepEqual(parseRef('costumes-anime:SPR-0001'), { packId: 'costumes-anime', id: 'SPR-0001' })
  assert.equal(parseRef('nocolon'), undefined)
  assert.equal(parseRef(':empty'), undefined)
  assert.equal(parseRef('atlas:../etc'), undefined)
  assert.equal(parseRef('BAD_UPPER:1'), undefined)
})

test('老三库 Adapter 挂入同一 MaterialRegistry：顺序稳定、同号隔离、跨库检索与反注册', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-reg-'))
  const registry = createMaterialRegistry()

  const posesIdx = createPosesIndex(tmp, bundledCatalogPath(LIB_URL))
  const realIdx = createCostumesIndex(tmp, bundledCostumePath(LIB_URL, 'real'), 'real')
  const animeIdx = createCostumesIndex(tmp, bundledCostumePath(LIB_URL, 'anime'), 'anime')
  const charIdx = createCharactersIndex(tmp, bundledCharacterCatalogPath(LIB_URL))

  const posesImg = fakeImages(path.join(tmp, 'c1'), /^(thumbs|img)\/[A-Za-z0-9_]+\.(jpg|png)$/, ['thumbs', 'img'])
  const realImg = fakeImages(path.join(tmp, 'c2'), /^(thumbs|img)\/costume\/[A-Za-z0-9_-]+\.webp$/, ['thumbs/costume', 'img/costume'])
  const animeImg = fakeImages(path.join(tmp, 'c3'), /^(thumbs|img)\/[A-Z]+-\d+\.webp$|^png\/[A-Z]+-\d+\.png$/, ['thumbs', 'img', 'png'])
  const charImg = fakeImages(path.join(tmp, 'c4'), /^(设定图|docs)\/.+$/u, ['设定图', 'docs'])

  // 故意乱序注册，验证 listPacks 仍按预设优先级排序
  const disposeChar = registry.register(charactersPackAdapter(charIdx, charImg))
  const disposePoses = registry.register(posesPackAdapter(posesIdx, posesImg))
  const disposeAnime = registry.register(costumesPackAdapter('anime', animeIdx, animeImg))
  const disposeReal = registry.register(costumesPackAdapter('real', realIdx, realImg))

  const packs = registry.listPacks()
  assert.deepEqual(packs.map(p => p.id), ['costumes-real', 'costumes-anime', 'poses', 'characters'])
  assert.equal(packs.find(p => p.id === 'costumes-real').count, 1407)
  assert.equal(packs.find(p => p.id === 'costumes-anime').count, 1320)
  assert.equal(packs.find(p => p.id === 'poses').count, 288)
  assert.ok(packs.find(p => p.id === 'characters').count >= 15)

  // 同号 SPR-0001 在两个衣装库里各自独立、落盘到不同子目录
  const realItem = registry.getEntry('costumes-real:SPR-0001')
  const animeItem = registry.getEntry('costumes-anime:SPR-0001')
  assert.ok(realItem !== undefined && animeItem !== undefined)
  assert.equal(realItem.ref, 'costumes-real:SPR-0001')
  assert.equal(animeItem.ref, 'costumes-anime:SPR-0001')

  const uploads = path.join(tmp, 'uploads')
  const mReal = await registry.materialize('costumes-real:SPR-0001', 'default', 'thumb', uploads)
  const mAnime = await registry.materialize('costumes-anime:SPR-0001', 'default', 'thumb', uploads)
  assert.notEqual(mReal.file, mAnime.file, '写实与二次元同号服装落盘路径必须分开')
  assert.ok(fs.existsSync(mReal.file) && fs.existsSync(mAnime.file))

  // 跨库搜索带 countsByPack，且支持按 role 过滤
  const cross = registry.search({ pack: 'all', query: 'SPR-0001', limit: 10 })
  assert.equal(cross.total, 2)
  assert.equal(cross.countsByPack['costumes-real'], 1)
  assert.equal(cross.countsByPack['costumes-anime'], 1)

  const onlyChar = registry.search({ pack: 'all', role: 'character', limit: 5 })
  assert.ok(onlyChar.total >= 15)
  assert.ok(onlyChar.items.every(it => it.packId === 'characters'))

  // 反注册 disposer 生效
  disposePoses()
  assert.equal(registry.getPack('poses'), undefined)
  assert.equal(registry.listPacks().some(p => p.id === 'poses'), false)
  disposeChar()
  disposeReal()
  disposeAnime()
})
