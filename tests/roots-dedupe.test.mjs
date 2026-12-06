/**
 * Task 1.2：资产多根治理（excludeRoots / autoRoots + 规范路径与内容 SHA-256 去重）。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import {
  clearRootsCache,
  clearScanCache,
  collectImages,
  dedupeItems,
  isExcludedPath,
  queryItems,
  rootsOf,
} from '../lib/index.js'

const PNG_A = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const PNG_B = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

const cleanup = []
after(() => {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true })
})

function tmpDir(prefix = 'cwb-roots-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  cleanup.push(dir)
  return dir
}

test('isExcludedPath：支持路径前缀、glob 通配与纯目录名', () => {
  const base = path.resolve('/tmp/fake-home')
  assert.equal(isExcludedPath(path.join(base, '.dsh', 'profiles', 'desktop'), ['**/.dsh/profiles/**']), true)
  assert.equal(isExcludedPath(path.join(base, 'Documents', 'QQ', 'Recv'), ['**/QQ/**']), true)
  assert.equal(isExcludedPath(path.join(base, 'Documents', 'QQ'), ['QQ']), true)
  assert.equal(isExcludedPath(path.join(base, 'Documents', 'QQ_backup'), ['QQ']), false, '纯目录名不能误伤子串')
  assert.equal(isExcludedPath(path.join(base, 'ws', 'sub'), [path.join(base, 'ws')]), true)
  assert.equal(isExcludedPath(path.join(base, 'ws-other'), [path.join(base, 'ws')]), false)
})

test('rootsOf：autoRoots 开关与 excludeRoots 精准排除自动根', () => {
  clearRootsCache()
  const base = tmpDir('cwb-autoroots-')
  const wsDefault = path.join(base, 'ws-default')
  const wsReg = path.join(base, 'ws-qq')
  const wsKeep = path.join(base, 'ws-keep')
  const custom = path.join(base, 'custom')
  const uploads = path.join(base, 'uploads')
  for (const d of [wsDefault, wsReg, wsKeep, custom, uploads]) fs.mkdirSync(d, { recursive: true })

  const ctx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: wsDefault }
      if (name === 'workspaceRegistry') return { list: () => [{ path: wsReg }, { path: wsKeep }] }
      return undefined
    },
  }

  // 1) 关掉 workspaces 与 cwd 自动根 → 只剩 custom 与 upload/output
  const noAuto = rootsOf(ctx, {
    roots: [custom],
    uploadsDir: uploads,
    autoRoots: { cwd: false, workspaces: false, comfyOutput: false },
  })
  const noAutoPaths = noAuto.map(r => r.path)
  assert.ok(noAutoPaths.includes(fs.realpathSync.native(custom)))
  assert.equal(noAutoPaths.includes(fs.realpathSync.native(wsDefault)), false)
  assert.equal(noAutoPaths.includes(fs.realpathSync.native(wsKeep)), false)
  assert.equal(noAutoPaths.includes(fs.realpathSync.native(process.cwd())), false)

  // 2) 开启 workspaces 但 excludeRoots 排除 ws-qq 与 process.cwd()
  const excluded = rootsOf(ctx, {
    roots: [custom],
    uploadsDir: uploads,
    excludeRoots: [wsReg, process.cwd()],
    autoRoots: { cwd: true, workspaces: true, comfyOutput: false },
  })
  const excludedPaths = excluded.map(r => r.path)
  assert.equal(excludedPaths.includes(fs.realpathSync.native(wsReg)), false, 'ws-qq 必须被 excludeRoots 排除')
  assert.equal(excludedPaths.includes(fs.realpathSync.native(process.cwd())), false, 'cwd 必须被排除')
  assert.ok(excludedPaths.includes(fs.realpathSync.native(wsDefault)))
  assert.ok(excludedPaths.includes(fs.realpathSync.native(wsKeep)))
})

test('collectImages：跳过匹配 excludeRoots 的子目录（如工作区内的 QQ 目录）', () => {
  const root = tmpDir('cwb-scan-excl-')
  const goodDir = path.join(root, 'outputs')
  const qqDir = path.join(root, 'QQ')
  fs.mkdirSync(goodDir, { recursive: true })
  fs.mkdirSync(qqDir, { recursive: true })
  fs.writeFileSync(path.join(goodDir, 'gen.png'), PNG_A)
  fs.writeFileSync(path.join(qqDir, 'chat.png'), PNG_B)

  const scanned = collectImages(root, {
    maxDepth: 3,
    maxItems: 50,
    includeHidden: false,
    excludeDirs: [],
    excludeRoots: ['**/QQ/**'],
  })
  assert.deepEqual(scanned.files.map(f => f.name), ['gen.png'])
})

test('queryItems：多根通过 junction/符号链接重叠时按规范路径去重', () => {
  clearScanCache()
  const base = tmpDir('cwb-canon-dedupe-')
  const realDir = path.join(base, 'real-out')
  const linkDir = path.join(base, 'link-out')
  fs.mkdirSync(realDir, { recursive: true })
  fs.writeFileSync(path.join(realDir, 'img.png'), PNG_A)
  fs.writeFileSync(path.join(realDir, 'img.png.json'), JSON.stringify({ workflowId: 'w1', seed: 1, prompt: 'cat' }))

  try {
    fs.symlinkSync(realDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir')
  } catch {
    return
  }

  const page = queryItems(
    [
      { path: realDir, label: 'real', kind: 'output' },
      { path: linkDir, label: 'link', kind: 'custom' },
    ],
    { maxDepth: 2, maxItems: 50, includeHidden: false, cacheMs: 0, excludeDirs: [] },
    { root: 'all', q: '', all: true, refresh: true, dedupe: false, offset: 0, limit: 50 },
  )
  assert.equal(page.total, 1, '同一真实文件经 junction 与原根扫到时必须按规范路径合并为 1 条')
})

test('dedupeItems / queryItems：可选内容 SHA-256 去重保留主条目并记录重复数，不同内容不误合', () => {
  clearScanCache()
  const base = tmpDir('cwb-sha-dedupe-')
  const dirA = path.join(base, 'a')
  const dirB = path.join(base, 'b')
  fs.mkdirSync(dirA, { recursive: true })
  fs.mkdirSync(dirB, { recursive: true })

  // 两份不同路径但字节完全一致的裸图（无 sidecar / seed / prompt）
  const pA = path.join(dirA, 'copy1.png')
  const pB = path.join(dirB, 'copy2-longer-name.png')
  // 与 PNG_A 同大小但内容不同（PNG_A 与 PNG_B 都是 67 字节 1x1 PNG！）
  const pC = path.join(dirB, 'different-same-size.png')
  fs.writeFileSync(pA, PNG_A)
  fs.writeFileSync(pB, PNG_A)
  fs.writeFileSync(pC, PNG_B)
  // 给 pA 写 sidecar，使它作为主条目胜出
  fs.writeFileSync(`${pA}.json`, JSON.stringify({ workflowId: 'w1', prompt: 'only a', seed: 11 }))

  const settings = { maxDepth: 2, maxItems: 50, includeHidden: false, cacheMs: 0, excludeDirs: [] }
  const roots = [
    { path: dirA, label: 'dirA', kind: 'output' },
    { path: dirB, label: 'dirB', kind: 'custom' },
  ]

  // 不开 contentDedupe 时：3 条全在（pB 没元数据，looseKey 抓不到）
  const off = queryItems(roots, settings, { root: 'all', q: '', all: true, refresh: true, dedupe: true, contentDedupe: false, offset: 0, limit: 50 })
  assert.equal(off.total, 3)

  // 开启 contentDedupe 时：pA 与 pB 字节相同被合并，保留带 sidecar 的 pA 并记录 duplicateCount=2；pC 同大小不同字节不误合
  const on = queryItems(roots, settings, { root: 'all', q: '', all: true, refresh: true, dedupe: true, contentDedupe: true, offset: 0, limit: 50 })
  assert.equal(on.total, 2)
  const mergedA = on.items.find(item => item.path === pA)
  assert.ok(mergedA !== undefined, '带 sidecar 的主条目必须保留')
  assert.equal(mergedA.duplicateCount, 2)
  assert.deepEqual(mergedA.duplicates, [pB])
  assert.ok(on.items.some(item => item.path === pC), '同大小但 SHA-256 不同的图不能被误合')

  // 直接测 dedupeItems 阶段二组合已有 duplicateCount 的累计
  const stage2 = dedupeItems([
    { path: pA, name: 'copy1.png', dir: dirA, size: PNG_A.length, mtime: 2, root: 'a', hasMeta: true, metaSource: 'sidecar', seed: 1, prompt: 'x', promptId: 'id1' },
    { path: path.join(dirA, 'copy1-dup.png'), name: 'copy1-dup.png', dir: dirA, size: PNG_A.length, mtime: 1, root: 'a', hasMeta: true, metaSource: 'embedded', seed: 1, prompt: 'x', promptId: 'id1' },
    { path: pB, name: 'copy2.png', dir: dirB, size: PNG_A.length, mtime: 3, root: 'b', hasMeta: false },
  ], { contentDedupe: true })
  assert.equal(stage2.length, 1)
  assert.equal(stage2[0].duplicateCount, 3)
})
