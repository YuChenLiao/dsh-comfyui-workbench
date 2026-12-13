/**
 * Monorepo 构建入口：编译 @cwb/core 与发布壳 DSH 单文件产物（lib/**）。
 *
 *   packages/core/src/**    → packages/core/dist/**     （独立内部包 @cwb/core，纯 Node ESM）
 *   packages/dsh/src/index  → lib/index.js              （DSH 宿主入口，内联 @cwb/core）
 *   packages/dsh/src/client → lib/client.js             （浏览器侧，__ModuleLoader__ 形态）
 *   packages/dsh/src/entries/*.ts → lib/entries/*.js    （12 条可独立开关的组件入口）
 *   packages/core/src/{workflow,assets/store,run,comfy} → lib/{workflow,store,run,comfy}.js
 *
 * 根包 dsh-comfyui-workbench 保持零运行时 dependencies，产物 lib/** 完全自包含，
 * 使老用户 `dsh plugin add` 与测试脚本按稳定路径加载零破坏。
 */
import { build, context } from 'esbuild'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CORE_ROOT = path.join(ROOT, 'packages', 'core')
const CORE_SRC = path.join(CORE_ROOT, 'src')
const DSH_SRC = path.join(ROOT, 'packages', 'dsh', 'src')
const MCP_ROOT = path.join(ROOT, 'packages', 'mcp')
const MCP_SRC = path.join(MCP_ROOT, 'src')
const watch = process.argv.includes('--watch')

const CORE_SUBPATHS = [
  'foundation',
  'workflow',
  'comfy',
  'run',
  'materials',
  'assets',
  'authz',
  'driver',
  'tools',
  'media',
  'search',
  'gallery',
]

function resolveCoreImport(specifier) {
  if (specifier === '@cwb/core') return path.join(CORE_SRC, 'index.ts')
  if (!specifier.startsWith('@cwb/core/')) return null
  const subpath = specifier.slice('@cwb/core/'.length)
  const directTs = path.join(CORE_SRC, `${subpath}.ts`)
  if (fs.existsSync(directTs)) return directTs
  const indexTs = path.join(CORE_SRC, subpath, 'index.ts')
  if (fs.existsSync(indexTs)) return indexTs
  throw new Error(`[build] 无法解析 @cwb/core 子路径: ${specifier}`)
}

/** 将 @cwb/core 与 @cwb/core/* 直接内联到 DSH 产物，不依赖 node_modules 预先链接。 */
const coreInlinePlugin = {
  name: 'cwb-core-inline',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^@cwb\/core(?:\/.+)?$/ }, args => ({
      path: resolveCoreImport(args.path),
    }))
  },
}

/** @cwb/core 独立构建目标，供裸 Node / MCP / 其他外设壳按 workspace 包直接导入。 */
const coreJobs = [
  {
    entryPoints: [path.join(CORE_SRC, 'index.ts')],
    outfile: path.join(CORE_ROOT, 'dist', 'index.js'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['node:*', 'sharp'],
    loader: { '.md': 'text' },
    sourcemap: false,
    logLevel: 'info',
  },
  ...CORE_SUBPATHS.map(subpath => ({
    entryPoints: [path.join(CORE_SRC, subpath, 'index.ts')],
    outfile: path.join(CORE_ROOT, 'dist', subpath, 'index.js'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['node:*', 'sharp'],
    loader: { '.md': 'text' },
    sourcemap: false,
    logLevel: 'info',
  })),
  {
    entryPoints: [path.join(CORE_SRC, 'foundation', 'prefs.ts')],
    outfile: path.join(CORE_ROOT, 'dist', 'foundation', 'prefs.js'),
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    sourcemap: false,
    logLevel: 'info',
  },
  {
    entryPoints: [path.join(CORE_SRC, 'foundation', 'contract-error.ts')],
    outfile: path.join(CORE_ROOT, 'dist', 'foundation', 'contract-error.js'),
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    sourcemap: false,
    logLevel: 'info',
  },
]

/** 宿主侧：sharp 是可选动态 import（未安装时插件回退原图），必须 external。 */
const hostJob = {
  entryPoints: [path.join(DSH_SRC, 'index.ts')],
  outfile: path.join(ROOT, 'lib', 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['node:*', 'sharp'],
  plugins: [coreInlinePlugin],
  // skill 正文是独立的 `.md`，按文本内联（与客户端那边的 `.css` 同一套做法）
  loader: { '.md': 'text' },
  sourcemap: false,
  logLevel: 'info',
}

/** 客户端：React 由宿主注入（factory 的 require），必须 external。
 *  产物用 cjs 打底再由 banner/footer 包成 __ModuleLoader__ 的 factory ——
 *  这样文件里没有任何 import，既能在浏览器里跑，也能被 node 直接 import 做 SSR 自检。 */
const clientJob = {
  entryPoints: [path.join(DSH_SRC, 'client', 'index.tsx')],
  outfile: path.join(ROOT, 'lib', 'client.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'chrome120',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  plugins: [coreInlinePlugin],
  banner: {
    js: 'window.__ModuleLoader__.load({ id: "dsh-comfyui-workbench", factory: (require) => { var module = { exports: {} }; var exports = module.exports;',
  },
  footer: { js: 'return module.exports; } });' },
  loader: { '.css': 'text', '.md': 'text' },
  sourcemap: false,
  logLevel: 'info',
}

/**
 * 测试与调试用的域产物：ESM 单文件，便于 node 直接 import（不经过宿主入口）。
 *
 * 产物名与源码目录解耦：测试与外部脚本仍按 `lib/workflow.js` 这类稳定名字引用。
 */
const domainJob = (name, entryFile) => ({
  entryPoints: [path.join(CORE_SRC, entryFile)],
  outfile: path.join(ROOT, 'lib', `${name}.js`),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['node:*'],
  sourcemap: false,
  logLevel: 'info',
})

/** 每个组件各自一个入口：宿主按 entry 分别加载，才能单独开关。 */
const entryJob = name => ({
  entryPoints: [path.join(DSH_SRC, 'entries', `${name}.ts`)],
  // 独立目录：lib/<name>.js 已被 domain bundle 占用（workflow/store/run/comfy），别名会互相覆盖
  outfile: path.join(ROOT, 'lib', 'entries', `${name}.js`),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['node:*', 'sharp'],
  plugins: [coreInlinePlugin],
  loader: { '.md': 'text' },
  sourcemap: false,
  logLevel: 'info',
})

const jobs = [
  ...coreJobs,
  entryJob('gallery'),
  entryJob('workflow'),
  entryJob('tags'),
  entryJob('poses'),
  entryJob('costumes'),
  entryJob('characters'),
  entryJob('materials'),
  entryJob('generate'),
  entryJob('edit'),
  entryJob('danbooru'),
  entryJob('cloud'),
  entryJob('terminal'),
  hostJob,
  clientJob,
  domainJob('workflow', 'workflow/index.ts'),
  domainJob('store', 'assets/store/index.ts'),
  domainJob('run', 'run/index.ts'),
  domainJob('comfy', 'comfy/index.ts'),
  {
    entryPoints: [path.join(MCP_SRC, 'server.ts'), path.join(MCP_SRC, 'cli.ts')],
    outdir: path.join(MCP_ROOT, 'dist'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['node:*', '@modelcontextprotocol/sdk', '@modelcontextprotocol/sdk/*', 'sharp'],
    plugins: [coreInlinePlugin],
    loader: { '.md': 'text' },
    sourcemap: false,
    logLevel: 'info',
  },
]

/** 确保 `node_modules/@cwb/core` 链接到 `packages/core`，使裸 Node 测试可直接 import('@cwb/core')。 */
function ensureCoreWorkspaceLink() {
  const scopeDir = path.join(ROOT, 'node_modules', '@cwb')
  const linkPath = path.join(scopeDir, 'core')
  fs.mkdirSync(scopeDir, { recursive: true })
  try {
    const stat = fs.lstatSync(linkPath)
    if (stat.isSymbolicLink() && path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath)) === path.resolve(CORE_ROOT)) {
      return
    }
    fs.rmSync(linkPath, { recursive: true, force: true })
  } catch {
    // 链接尚不存在
  }
  const type = process.platform === 'win32' ? 'junction' : 'dir'
  fs.symlinkSync(CORE_ROOT, linkPath, type)
}

function walkJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkJsFiles(full, out)
    else if (entry.name.endsWith('.js')) out.push(full)
  }
  return out
}

/** 验证 DSH 产物 lib/** 已完全内联 @cwb/core，且无额外运行时依赖。 */
function verifyBuiltBundles() {
  const libDir = path.join(ROOT, 'lib')
  const allowedExternals = new Set(['sharp', 'react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'])
  const importRe = /(?:from\s+|import\s*\()\s*['"]([^'"]+)['"]/g
  for (const file of walkJsFiles(libDir)) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/')
    const text = fs.readFileSync(file, 'utf8')
    if (text.includes('@cwb/core')) {
      throw new Error(`[build] 产物残留未内联的 @cwb/core 引用: ${rel}`)
    }
    if (rel === 'lib/client.js') continue
    for (const match of text.matchAll(importRe)) {
      const spec = match[1]
      if (spec.startsWith('node:') || allowedExternals.has(spec)) continue
      throw new Error(`[build] ${rel} 含未预期的外部依赖导入 "${spec}"（DSH 发布壳必须保持零运行时依赖）`)
    }
  }
}

/** 生成 @cwb/core 的 `.d.ts` 类型声明到 `packages/core/dist/`，供外部 TS 二开消费。 */
function emitCoreDeclarations() {
  const tscBin = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync(
    process.execPath,
    [
      tscBin,
      '-p', path.join(CORE_ROOT, 'tsconfig.json'),
      '--noEmit', 'false',
      '--declaration',
      '--emitDeclarationOnly',
      '--outDir', path.join(CORE_ROOT, 'dist'),
      '--rootDir', CORE_SRC,
    ],
    { cwd: ROOT, stdio: 'inherit' },
  )
}

fs.mkdirSync(path.join(ROOT, 'lib'), { recursive: true })
fs.mkdirSync(path.join(CORE_ROOT, 'dist'), { recursive: true })
fs.mkdirSync(path.join(MCP_ROOT, 'dist'), { recursive: true })

if (watch) {
  ensureCoreWorkspaceLink()
  for (const job of jobs) {
    const ctx = await context(job)
    await ctx.watch()
    console.log(`[build] watching ${path.relative(ROOT, job.entryPoints[0])}`)
  }
} else {
  for (const job of jobs) await build(job)
  emitCoreDeclarations()
  ensureCoreWorkspaceLink()
  verifyBuiltBundles()
}
