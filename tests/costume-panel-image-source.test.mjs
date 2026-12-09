/**
 * 统一素材库面板与旧衣装 API 的关键防回归守卫：
 *
 * 1. 旧 `costumeImageUrl` / `fetchCostumeFile` 仍带 `source`（兼容外部调用与老接口）；
 * 2. 新统一面板取图与落盘一律走完整 `ref`（`${packId}:${id}`），`costumes-real:SPR-0001`
 *    与 `costumes-anime:SPR-0001` 从根上无法串库；
 * 3. `.cma-bar` 筛选区吸顶且负偏移与 `.cma-root` 的 padding 严格对得上，防止卡片从边缘透出。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('旧衣装 API 与新统一素材 API 都必须显式带库标识，杜绝同号串库', () => {
  const apiBarrel = fs.readFileSync(path.join(ROOT, 'packages/dsh/src/client/api.ts'), 'utf8')
  assert.match(apiBarrel, /export \* from '\.\/api\/materials\.js'/, 'api.ts 必须 re-export api/materials.js')
  const api = fs.readFileSync(path.join(ROOT, 'packages/dsh/src/client/api/materials.ts'), 'utf8')

  assert.match(api, /export function costumeImageUrl\([^)]*source\?: CostumeSource\)/, 'costumeImageUrl 必须接 source')
  assert.match(api, /source === 'anime' \? '&source=anime' : ''/, '要把 source 拼进 URL')
  assert.match(api, /export async function fetchCostumeFile\([^)]*source\?: CostumeSource\)/, 'fetchCostumeFile 必须接 source')
  assert.match(api, /source === 'anime' \? \{ id, size, source: 'anime' \} : \{ id, size \}/, '落盘请求要带 source')

  assert.match(api, /export function materialImageUrl\(ref: string/, 'materialImageUrl 必须按完整 ref 寻址')
  assert.match(api, /new URLSearchParams\(\{ ref, size \}\)/, 'materialImageUrl 必须把 ref 写入查询串')
  assert.match(api, /export function materialMediaUrl\(/, 'materialMediaUrl 应为拼图板按图板路径寻址并回退 materialImageUrl')
  assert.match(api, /return materialImageUrl\(item\.ref, media\.slot, size\)/, '非拼图板素材必须仍走 ref 寻址')

  const panel = fs.readFileSync(path.join(ROOT, 'packages/dsh/src/components/panel-materials/client/MaterialsPanel.tsx'), 'utf8')
  const card = fs.readFileSync(path.join(ROOT, 'packages/dsh/src/components/panel-materials/client/MaterialCard.tsx'), 'utf8')
  const detail = fs.readFileSync(path.join(ROOT, 'packages/dsh/src/components/panel-materials/client/MaterialDetail.tsx'), 'utf8')
  assert.match(panel, /materialMediaUrl\(item,/, 'MaterialsPanel 取图必须传完整 item 含 packId/ref')
  assert.match(card, /materialMediaUrl\(item,/, 'MaterialCard 取图必须传完整 item 含 packId/ref')
  assert.match(detail, /materialMediaUrl\(item,/, 'MaterialDetail 取图必须传完整 item 含 packId/ref')
  assert.match(panel, /ref: item\.ref,/, 'MaterialsPanel 落盘必须传 item.ref')
})

test('统一素材库筛选区吸顶：sticky + 抵消 .cma-root 的 padding + 实色背景', () => {
  const css = fs.readFileSync(path.join(ROOT, 'packages/dsh/src/components/panel-materials/client/styles.css'), 'utf8')
  const rootRule = /\.cma-root\{([^}]*)\}/.exec(css)
  assert.ok(rootRule !== null, '找不到 .cma-root 规则')
  const padding = /padding:(\d+)px (\d+)px/.exec(rootRule[1])
  assert.ok(padding !== null, '.cma-root 的 padding 形式变了？')
  const [, vertical, horizontal] = padding

  const barRule = /\.cma-bar\{([^}]*)\}/.exec(css)
  assert.ok(barRule !== null, '找不到 .cma-bar 规则')
  const body = barRule[1]
  assert.match(body, /position:sticky/, '筛选区要吸顶')
  assert.ok(body.includes(`top:-${vertical}px`), `.cma-root padding-top=${vertical}px，吸顶必须写 top:-${vertical}px`)
  assert.ok(body.includes(`margin:0 -${horizontal}px`), `.cma-root 左右 padding=${horizontal}px，吸顶必须抵消`)
  assert.match(body, /background:var\(--w-bg\)/, '背景必须实色，否则卡片会透出来')
})
