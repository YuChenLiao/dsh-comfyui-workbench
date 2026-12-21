/**
 * 组装并校验用于 npm 发布的 `dsh-plugin-comfyui-workbench` 包目录（DSH 开箱即用单包）。
 *
 * 特点：
 *   - 完全内联 `@cwb/core`，保持 `dependencies: {}`（零外部运行时依赖）；
 *   - `lib/client.js` 的 `__ModuleLoader__.load` id 设为 `dsh-plugin-comfyui-workbench`；
 *   - `cordis.patch.yml` 的 entry `name` 重写为 `dsh-plugin-comfyui-workbench` 及子路径；
 *   - 随包带上 `data/` 与 `samples/`，确保 DSH 安装后开箱即用。
 *
 * 用法：
 *   node scripts/prepare-dsh-npm.mjs [--out <dir>] [--version <semver>] [--expect-version <semver>] [--pack] [--verify-install]
 */
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  assertPublishExportsAndSpecifiers,
  cleanStageDir,
  packStagedPackage,
  parseStageArgs,
  resolvePackageVersion,
  runNpm,
} from './npm-stage-utils.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CORE_SRC = path.join(ROOT, 'packages', 'core', 'src')
const DSH_ROOT = path.join(ROOT, 'packages', 'dsh')
const DSH_SRC = path.join(DSH_ROOT, 'src')
const DATA_DIR = path.join(ROOT, 'data')
const SAMPLES_DIR = path.join(ROOT, 'samples')

const PKG_NAME = 'dsh-plugin-comfyui-workbench'

const ENTRY_NAMES = [
  'gallery',
  'workflow',
  'tags',
  'poses',
  'costumes',
  'characters',
  'materials',
  'generate',
  'edit',
  'danbooru',
  'cloud',
  'terminal',
]

function resolveCoreImport(specifier) {
  if (specifier === '@cwb/core') return path.join(CORE_SRC, 'index.ts')
  if (!specifier.startsWith('@cwb/core/')) return null
  const subpath = specifier.slice('@cwb/core/'.length)
  const directTs = path.join(CORE_SRC, `${subpath}.ts`)
  if (fs.existsSync(directTs)) return directTs
  const indexTs = path.join(CORE_SRC, subpath, 'index.ts')
  if (fs.existsSync(indexTs)) return indexTs
  throw new Error(`[prepare-dsh-npm] 无法解析 @cwb/core 子路径: ${specifier}`)
}

/** 将 @cwb/core 全量内联，保持发布包零外部运行时依赖。 */
const coreInlinePlugin = {
  name: 'cwb-core-inline',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^@cwb\/core(?:\/.+)?$/ }, args => ({
      path: resolveCoreImport(args.path),
    }))
  },
}

const args = parseStageArgs(process.argv.slice(2), path.join(ROOT, 'dist-npm', PKG_NAME))

if (!fs.existsSync(DATA_DIR)) {
  throw new Error(`缺少仓库根目录 data/: ${DATA_DIR}`)
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const dshPkg = JSON.parse(fs.readFileSync(path.join(DSH_ROOT, 'package.json'), 'utf8'))
const version = resolvePackageVersion(dshPkg.version, args)

cleanStageDir(args.out)
fs.mkdirSync(path.join(args.out, 'lib', 'entries'), { recursive: true })

const jobs = [
  {
    entryPoints: [path.join(DSH_SRC, 'index.ts')],
    outfile: path.join(args.out, 'lib', 'index.js'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['node:*', 'sharp'],
    plugins: [coreInlinePlugin],
    loader: { '.md': 'text' },
    sourcemap: false,
    logLevel: 'silent',
  },
  ...ENTRY_NAMES.map(entry => ({
    entryPoints: [path.join(DSH_SRC, 'entries', `${entry}.ts`)],
    outfile: path.join(args.out, 'lib', 'entries', `${entry}.js`),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['node:*', 'sharp'],
    plugins: [coreInlinePlugin],
    loader: { '.md': 'text' },
    sourcemap: false,
    logLevel: 'silent',
  })),
  {
    entryPoints: [path.join(DSH_SRC, 'client', 'index.tsx')],
    outfile: path.join(args.out, 'lib', 'client.js'),
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'chrome120',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
    plugins: [coreInlinePlugin],
    banner: {
      js: `window.__ModuleLoader__.load({ id: "${PKG_NAME}", factory: (require) => { var module = { exports: {} }; var exports = module.exports;`,
    },
    footer: { js: 'return module.exports; } });' },
    loader: { '.css': 'text', '.md': 'text' },
    sourcemap: false,
    logLevel: 'silent',
  },
]

for (const job of jobs) await build(job)

fs.cpSync(DATA_DIR, path.join(args.out, 'data'), { recursive: true })
if (fs.existsSync(SAMPLES_DIR)) {
  fs.cpSync(SAMPLES_DIR, path.join(args.out, 'samples'), { recursive: true })
}

const rawPatch = fs.readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8')
const rewrittenPatch = rawPatch.replace(/^(\s*name:\s*)dsh-comfyui-workbench(\/[^\r\n]*)?$/gm, `$1${PKG_NAME}$2`)
fs.writeFileSync(path.join(args.out, 'cordis.patch.yml'), rewrittenPatch, 'utf8')
fs.copyFileSync(path.join(ROOT, 'icon.svg'), path.join(args.out, 'icon.svg'))
fs.copyFileSync(path.join(DSH_ROOT, 'README.md'), path.join(args.out, 'README.md'))
fs.copyFileSync(path.join(ROOT, 'CHANGELOG.md'), path.join(args.out, 'CHANGELOG.md'))
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(args.out, 'LICENSE'))

const exportsMap = {
  '.': './lib/index.js',
  './client': './lib/client.js',
  './icon': './icon.svg',
  './package.json': './package.json',
}
for (const entry of ENTRY_NAMES) {
  exportsMap[`./${entry}`] = `./lib/entries/${entry}.js`
}

const publishPkg = {
  name: PKG_NAME,
  version,
  description: 'ComfyUI workbench plugin for DSH: drive local ComfyUI workflows from AI chat with live latent previews, asset gallery, and built-in material packs.',
  type: 'module',
  main: 'lib/index.js',
  exports: exportsMap,
  files: [
    'data',
    'lib',
    'samples',
    'cordis.patch.yml',
    'icon.svg',
    'README.md',
    'CHANGELOG.md',
    'LICENSE',
  ],
  engines: rootPkg.engines ?? { node: '>=20' },
  ...(rootPkg.dsh === undefined ? {} : { dsh: rootPkg.dsh }),
  ...(rootPkg.meta === undefined ? {} : { meta: rootPkg.meta }),
  icon: './icon.svg',
  keywords: [
    ...(rootPkg.keywords ?? ['dsh', 'dsh-plugin', 'deepseek-harness', 'comfyui', 'workbench']),
    'comfyui-workbench',
    'ai-art',
    'image-generation',
  ],
  repository: rootPkg.repository ?? { type: 'git', url: 'git+https://github.com/YuChenLiao/dsh-comfyui-workbench.git' },
  homepage: rootPkg.homepage ?? 'https://github.com/YuChenLiao/dsh-comfyui-workbench#readme',
  bugs: rootPkg.bugs ?? { url: 'https://github.com/YuChenLiao/dsh-comfyui-workbench/issues' },
  license: rootPkg.license ?? 'SEE LICENSE IN LICENSE',
  dependencies: {},
  publishConfig: {
    access: 'public',
  },
}

fs.writeFileSync(path.join(args.out, 'package.json'), `${JSON.stringify(publishPkg, null, 2)}\n`, 'utf8')

assertPublishExportsAndSpecifiers(args.out, publishPkg, [
  'sharp',
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime',
])
assert.match(fs.readFileSync(path.join(args.out, 'lib', 'client.js'), 'utf8'), new RegExp(`id:\\s*"${PKG_NAME}"`))
assert.match(fs.readFileSync(path.join(args.out, 'cordis.patch.yml'), 'utf8'), new RegExp(`^\\s*name:\\s*${PKG_NAME}$`, 'm'))
assert.ok(fs.existsSync(path.join(args.out, 'data', 'atlas', 'pack.json')), '随包 data/atlas/pack.json 缺失')

// npmjs 页面不含仓库 docs/ 目录，防止 README 里残留相对路径图片导致线上裂图
const readmeText = fs.readFileSync(path.join(args.out, 'README.md'), 'utf8')
for (const match of readmeText.matchAll(/!\[[^\]]*\]\(([^)]+)\)|<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
  const imgUrl = (match[1] ?? match[2] ?? '').trim()
  assert.match(imgUrl, /^https?:\/\//, `packages/dsh/README.md 禁止使用相对路径图片（npm 页面会裂图）: ${imgUrl}`)
}

console.log(`[prepare-dsh-npm] staged ${publishPkg.name}@${publishPkg.version} -> ${args.out}`)

if (args.pack || args.verifyInstall) {
  const tarballPath = packStagedPackage(args.out)

  if (args.verifyInstall) {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-dsh-npm-verify-'))
    const prevHome = process.env.HOME
    const prevProfile = process.env.USERPROFILE
    try {
      const isoHome = path.join(tmpRoot, 'home')
      const consumerDir = path.join(tmpRoot, 'consumer')
      fs.mkdirSync(isoHome, { recursive: true })
      fs.mkdirSync(consumerDir, { recursive: true })
      process.env.HOME = isoHome
      process.env.USERPROFILE = isoHome

      fs.writeFileSync(path.join(consumerDir, 'package.json'), JSON.stringify({
        name: 'verify-dsh-plugin-consumer',
        private: true,
        type: 'module',
      }, null, 2))
      runNpm(['install', '--no-audit', '--no-fund', tarballPath], consumerDir)

      const pkgRoot = path.join(consumerDir, 'node_modules', PKG_NAME)
      const pluginMod = await import(pathToFileURL(path.join(pkgRoot, 'lib', 'index.js')).href)
      const galleryMod = await import(pathToFileURL(path.join(pkgRoot, 'lib', 'entries', 'gallery.js')).href)
      assert.equal(typeof pluginMod.applyAll, 'function')
      assert.equal(typeof pluginMod.apply, 'function')
      assert.equal(typeof galleryMod.apply, 'function')
      assert.ok(Array.isArray(pluginMod.inject) && pluginMod.inject.includes('workspaceRegistry'))

      const atlasFile = pluginMod.bundledAtlasPackPath()
      assert.equal(
        fs.realpathSync(atlasFile),
        fs.realpathSync(path.join(pkgRoot, 'data', 'atlas', 'pack.json')),
        `插件应自动定位自身的 data/atlas/pack.json，实际：${atlasFile}`,
      )

      let registeredRoute = null
      const fakeCtx = pluginMod.markTestContext({
        get(service) {
          if (service === 'webServer') {
            return {
              register(route) {
                registeredRoute = route
                return () => {}
              },
            }
          }
          if (service === 'workingDirectory') return { defaultDirectory: consumerDir }
          return undefined
        },
        effect(cb) {
          cb()
          return () => {}
        },
      })
      pluginMod.applyAll(fakeCtx, {
        roots: [],
        outputDir: path.join(tmpRoot, 'out'),
        uploadsDir: path.join(tmpRoot, 'uploads'),
        workflowsDir: path.join(tmpRoot, 'workflows'),
      })
      assert.ok(registeredRoute && registeredRoute.path === '/comfyui-workbench/api', 'applyAll 应成功挂载 HTTP 路由')
      console.log(`[prepare-dsh-npm] verified standalone zero-dep npm install & applyAll (${pkgRoot})`)
    } finally {
      if (prevHome === undefined) delete process.env.HOME
      else process.env.HOME = prevHome
      if (prevProfile === undefined) delete process.env.USERPROFILE
      else process.env.USERPROFILE = prevProfile
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  }
}
