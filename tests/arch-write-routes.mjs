/**
 * 结构性检查：**写操作必须走真实入口（动态自省版）**。
 *
 * 相比旧版正则扫描 `router.ts` 三张集中白名单，现在 HTTP 方法已内聚到每条 `RouteDef`，
 * 本脚本直接运行 `applyAll()` 装配真实路由表并经 `mergedRoutes(ctx)` 动态自省：
 * 凡 `methods` 含 `POST` / `PUT` / `PATCH` / `DELETE` 的精确路由或前缀路由，
 * 在 `tests/api.test.mjs` 中都必须存在走真实入口（`applyAll()` + `fetch`）的覆盖用例。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { applyAll, isWriteRoute, markTestContext, mergedRoutes, release } from '../lib/index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-write-routes-'))
const disposers = []

function makeInspectCtx() {
  const ctx = {
    get: () => undefined,
    effect: (fn) => {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return () => {}
    },
    logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
  }
  return markTestContext(ctx)
}

let writePaths = []
try {
  const ctx = makeInspectCtx()
  applyAll(ctx, {
    outputDir: path.join(tmp, 'out'),
    workflowsDir: path.join(tmp, 'wf'),
    uploadsDir: path.join(tmp, 'up'),
    personalMaterialsDir: path.join(tmp, 'personal'),
    indexFile: path.join(tmp, 'assets.jsonl'),
    autoStart: false,
    autoDetect: false,
  })
  const { exact, prefix } = mergedRoutes(ctx)

  const found = new Set()
  for (const [routePath, def] of Object.entries(exact)) {
    assert.ok(Array.isArray(def?.methods) && typeof def?.handle === 'function', `路由 ${routePath} 必须使用自描述 RouteDef`)
    if (isWriteRoute(def.methods)) found.add(routePath)
  }
  for (const item of prefix ?? []) {
    assert.ok(Array.isArray(item?.methods) && typeof item?.handle === 'function', `前缀路由 ${item?.base} 必须使用自描述 RouteDef`)
    if (isWriteRoute(item.methods)) found.add(item.base)
  }
  writePaths = [...found].sort()

  for (const dispose of disposers.reverse()) {
    try { dispose() } catch { /* ignore */ }
  }
  release(ctx)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

assert.ok(
  writePaths.length >= 20,
  `动态自省抓到的写接口数量异常偏少（实际 ${writePaths.length} 条）—— 路由装配可能失效`,
)

// 确认 router.ts 已彻底删除集中式方法白名单反模式
const routerText = fs.readFileSync(path.join(root, 'packages', 'dsh', 'src', 'http', 'router.ts'), 'utf8')
for (const legacy of ['WRITABLE', 'POST_ONLY', 'selfManaged']) {
  assert.equal(
    new RegExp(`\\bconst\\s+${legacy}\\b`).test(routerText),
    false,
    `router.ts 不应再保留集中式方法表 ${legacy}，方法白名单必须内聚在 RouteDef`,
  )
}

// 真实入口测试：`applyAll()` 起真 server + fetch 打过去，才叫覆盖分派层。
const apiTests = fs.readFileSync(path.join(root, 'tests', 'api.test.mjs'), 'utf8')
assert.match(apiTests, /applyAll\(/, 'api.test.mjs 必须走 applyAll 装配，而不是手工拼 handler')

const KNOWN_UNTESTED = new Set([])

function isCoveredInApiTests(routePath) {
  return apiTests.includes(`api${routePath}`) || apiTests.includes(`\${base}${routePath}`)
}

const missing = writePaths.filter(item => !isCoveredInApiTests(item) && !KNOWN_UNTESTED.has(item))
assert.deepEqual(
  missing,
  [],
  `这些写接口在 tests/api.test.mjs 里没有走真实入口（applyAll() + fetch）的用例：${missing.join(' / ')}`,
)

console.log(`arch: 动态自省写接口真实入口覆盖 ${writePaths.length} 条（全部有测试，集中式方法表已清零）`)
