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
  scoreMaterialMatch,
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

test('跨库搜索相关度排序：精确标题命中排在长简介命中前，同分多库轮换不被大库独占', () => {
  const makeEntry = (id, name, desc) => ({
    id,
    role: 'costume',
    name,
    description: desc,
    taxonomy: ['测试'],
    tags: [],
    media: [],
  })
  const atlasEntries = [
    makeEntry('A1', '长款外套', '适合搭配连衣裙的配件'),
    makeEntry('A2', '短款披肩', '适合搭配连衣裙的披肩'),
    makeEntry('A3', '日常连衣裙', '基础款式'),
  ]
  const costumeEntries = [
    makeEntry('C1', '连衣裙', '写实衣装'),
    makeEntry('C2', '夏季连衣裙', '轻薄款'),
  ]

  // 验证评分权重梯度
  assert.ok(scoreMaterialMatch(costumeEntries[0], ['连衣裙']) > scoreMaterialMatch(costumeEntries[1], ['连衣裙']))
  assert.ok(scoreMaterialMatch(costumeEntries[1], ['连衣裙']) > scoreMaterialMatch(atlasEntries[0], ['连衣裙']))

  const makeMockPack = (id, name, entries) => ({
    id,
    manifest: () => ({
      id,
      name,
      version: '1',
      kind: 'local',
      writable: false,
      defaultRole: 'costume',
      count: entries.length,
      adultCount: 0,
      safeCount: entries.length,
      collectionCount: 0,
      facets: [],
      roles: { costume: entries.length },
    }),
    search: ({ query = '', offset = 0, limit = 40 }) => {
      const q = query.trim().toLowerCase()
      const matched = q === ''
        ? entries
        : entries.filter(e => `${e.name} ${e.description ?? ''}`.toLowerCase().includes(q))
      return {
        total: matched.length,
        items: matched.slice(offset, offset + limit).map(e => ({ ...e, packId: id, packName: name, ref: `${id}:${e.id}` })),
      }
    },
    get: id2 => entries.find(e => e.id === id2),
    fetchImage: async () => { throw new Error('unused') },
    materialize: async () => { throw new Error('unused') },
  })

  const reg = createMaterialRegistry()
  reg.register(makeMockPack('atlas', '图鉴', atlasEntries))
  reg.register(makeMockPack('costumes-real', '衣装', costumeEntries))

  const res = reg.search({ pack: 'all', query: '连衣裙', limit: 5 })
  assert.equal(res.total, 5)
  assert.deepEqual(res.countsByPack, { atlas: 3, 'costumes-real': 2 })
  assert.equal(res.items[0].ref, 'costumes-real:C1', '精确命中标题的衣装库条目必须排在第一位')
  // 次档同为「标题包含」（+40）：A3 与 C2 轮换出现，排在仅长简介命中（+6）的 A1/A2 之前
  const refs = res.items.map(it => it.ref)
  assert.ok(refs.indexOf('costumes-real:C2') < refs.indexOf('atlas:A1'), '标题包含必须排在仅简介命中之前')
})
