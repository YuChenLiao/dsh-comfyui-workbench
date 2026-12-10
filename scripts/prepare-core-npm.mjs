/**
 * 组装并校验用于 npm 发布的 `agent-comfyui-workbench-core` 包目录。
 *
 * 仓库内工作区包名保持 `@cwb/core`（`private: true`）以维持 DSH 与架构门禁零破坏；
 * 本脚本把 `packages/core/dist/`（含 JS 与 `.d.ts`）、根 `data/`、`packages/core/README.md`
 * 与根 `LICENSE` 组装进独立暂存目录，并生成去掉 `private`、包名为 `agent-comfyui-workbench-core`
 * 的 `package.json` 供 `npm pack` / `npm publish` 使用。
 *
 * 用法：
 *   node scripts/prepare-core-npm.mjs [--out <dir>] [--version <semver>] [--expect-version <semver>] [--pack] [--verify-install]
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  assertPublishExportsAndSpecifiers,
  packStagedPackage,
  parseStageArgs,
  resolvePackageVersion,
  runNpm,
} from './npm-stage-utils.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CORE_ROOT = path.join(ROOT, 'packages', 'core')
const CORE_DIST = path.join(CORE_ROOT, 'dist')
const DATA_DIR = path.join(ROOT, 'data')

const args = parseStageArgs(process.argv.slice(2), path.join(ROOT, 'dist-npm', 'agent-comfyui-workbench-core'))

if (!fs.existsSync(path.join(CORE_DIST, 'index.js')) || !fs.existsSync(path.join(CORE_DIST, 'index.d.ts'))) {
  throw new Error('缺少 packages/core/dist 构建产物（含 .js 与 .d.ts），请先执行 npm run build')
}
if (!fs.existsSync(DATA_DIR)) {
  throw new Error(`缺少仓库根目录 data/: ${DATA_DIR}`)
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const corePkg = JSON.parse(fs.readFileSync(path.join(CORE_ROOT, 'package.json'), 'utf8'))
const version = resolvePackageVersion(corePkg.version, args)

fs.rmSync(args.out, { recursive: true, force: true })
fs.mkdirSync(args.out, { recursive: true })

fs.cpSync(CORE_DIST, path.join(args.out, 'dist'), { recursive: true })
fs.cpSync(DATA_DIR, path.join(args.out, 'data'), { recursive: true })
fs.copyFileSync(path.join(CORE_ROOT, 'README.md'), path.join(args.out, 'README.md'))
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(args.out, 'LICENSE'))

const publishPkg = {
  name: 'agent-comfyui-workbench-core',
  version,
  description: 'Framework-agnostic pure-Node ComfyUI workbench engine: workflow IO inference v2, runner state machine, driver abstraction, JSON-schema tools, and bundled material packs.',
  type: 'module',
  main: corePkg.main ?? './dist/index.js',
  types: corePkg.types ?? './dist/index.d.ts',
  exports: {
    ...corePkg.exports,
    './package.json': './package.json',
  },
  files: ['dist', 'data', 'README.md', 'LICENSE'],
  engines: rootPkg.engines ?? { node: '>=20' },
  keywords: [
    'comfyui',
    'workflow',
    'ai-agent',
    'workbench',
    'danbooru',
    'sdk',
  ],
  repository: {
    ...(rootPkg.repository ?? { type: 'git', url: 'git+https://github.com/YuChenLiao/dsh-comfyui-workbench.git' }),
    directory: 'packages/core',
  },
  homepage: rootPkg.homepage ?? 'https://github.com/YuChenLiao/dsh-comfyui-workbench#readme',
  bugs: rootPkg.bugs ?? { url: 'https://github.com/YuChenLiao/dsh-comfyui-workbench/issues' },
  license: rootPkg.license ?? 'MIT',
  dependencies: {},
  publishConfig: {
    access: 'public',
  },
}

fs.writeFileSync(path.join(args.out, 'package.json'), `${JSON.stringify(publishPkg, null, 2)}\n`, 'utf8')

assertPublishExportsAndSpecifiers(args.out, publishPkg, ['sharp'])
assert.ok(fs.existsSync(path.join(args.out, 'data', 'atlas', 'pack.json')), '随包 data/atlas/pack.json 缺失')
assert.ok(fs.existsSync(path.join(args.out, 'data', 'poses', 'catalog.json')), '随包 data/poses/catalog.json 缺失')

console.log(`[prepare-core-npm] staged ${publishPkg.name}@${publishPkg.version} -> ${args.out}`)

if (args.pack || args.verifyInstall) {
  const tarballPath = packStagedPackage(args.out)

  if (args.verifyInstall) {
    const tmpConsumer = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-core-npm-verify-'))
    try {
      fs.writeFileSync(path.join(tmpConsumer, 'package.json'), JSON.stringify({
        name: 'verify-core-consumer',
        private: true,
        type: 'module',
      }, null, 2))
      runNpm(['install', '--no-audit', '--no-fund', tarballPath], tmpConsumer)

      const pkgRoot = path.join(tmpConsumer, 'node_modules', 'agent-comfyui-workbench-core')
      const entryUrl = pathToFileURL(path.join(pkgRoot, 'dist', 'index.js')).href
      const materialsUrl = pathToFileURL(path.join(pkgRoot, 'dist', 'materials', 'index.js')).href
      const coreMod = await import(entryUrl)
      const materialsMod = await import(materialsUrl)

      const resolvedData = coreMod.resolveDataDir()
      assert.equal(
        fs.realpathSync(resolvedData),
        fs.realpathSync(path.join(pkgRoot, 'data')),
        `安装的 npm 包应自动解析自身的 data/，实际：${resolvedData}`,
      )
      assert.ok(fs.existsSync(materialsMod.bundledAtlasPackPath()), 'bundledAtlasPackPath 应命中包内 data/atlas/pack.json')
      assert.equal(typeof coreMod.createCoreTools, 'function')
      assert.equal(typeof coreMod.createLocalDriver, 'function')
      console.log(`[prepare-core-npm] verified clean npm tarball install & ESM import (${resolvedData})`)
    } finally {
      fs.rmSync(tmpConsumer, { recursive: true, force: true })
    }
  }
}
