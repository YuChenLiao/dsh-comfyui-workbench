/**
 * 将 `packages/mcp` 组装为可独立发布的 npm 包 `comfyui-workbench-mcp`：
 * - 编译期把 `@cwb/core` 全量内联进 `dist/{server,cli}.js`
 * - 保留 `@modelcontextprotocol/sdk` 为外部运行时依赖，写入发布包 `dependencies`
 * - 随包附带根仓库 `data/`、`samples/`、`manifests/`、`SKILL.md`、`README.md`、`CHANGELOG.md`、`LICENSE`
 * - 支持 `--pack` 打包 `.tgz` 与 `--verify-install` 在隔离临时目录真实安装、跑 `--version` 与 stdio 握手
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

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
const MCP_ROOT = path.join(ROOT, 'packages', 'mcp')
const MCP_SRC = path.join(MCP_ROOT, 'src')
const DATA_DIR = path.join(ROOT, 'data')
const SAMPLES_DIR = path.join(ROOT, 'samples')
const MANIFESTS_DIR = path.join(MCP_ROOT, 'manifests')

const PKG_NAME = 'comfyui-workbench-mcp'

function resolveCoreImport(specifier) {
  if (specifier === '@cwb/core') return path.join(CORE_SRC, 'index.ts')
  if (!specifier.startsWith('@cwb/core/')) return null
  const subpath = specifier.slice('@cwb/core/'.length)
  const directTs = path.join(CORE_SRC, `${subpath}.ts`)
  if (fs.existsSync(directTs)) return directTs
  const indexTs = path.join(CORE_SRC, subpath, 'index.ts')
  if (fs.existsSync(indexTs)) return indexTs
  throw new Error(`[prepare-mcp-npm] 无法解析 @cwb/core 子路径: ${specifier}`)
}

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
const mcpPkg = JSON.parse(fs.readFileSync(path.join(MCP_ROOT, 'package.json'), 'utf8'))
const version = resolvePackageVersion(mcpPkg.version, args)
const sdkRange = mcpPkg.dependencies?.['@modelcontextprotocol/sdk'] ?? rootPkg.devDependencies?.['@modelcontextprotocol/sdk']
assert.ok(sdkRange, '缺少 @modelcontextprotocol/sdk 依赖版本声明')
assert.ok(
  typeof mcpPkg.mcpName === 'string' && /^io\.github\.[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(mcpPkg.mcpName),
  'packages/mcp/package.json 缺少合法的 mcpName（官方 MCP Registry 归属校验用）',
)

cleanStageDir(args.out)
fs.mkdirSync(path.join(args.out, 'dist'), { recursive: true })

await build({
  entryPoints: [path.join(MCP_SRC, 'server.ts'), path.join(MCP_SRC, 'cli.ts')],
  outdir: path.join(args.out, 'dist'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['node:*', 'sharp', '@modelcontextprotocol/sdk', '@modelcontextprotocol/sdk/*'],
  plugins: [coreInlinePlugin],
  loader: { '.md': 'text' },
  sourcemap: false,
  logLevel: 'silent',
})

fs.cpSync(DATA_DIR, path.join(args.out, 'data'), { recursive: true })
if (fs.existsSync(SAMPLES_DIR)) {
  fs.cpSync(SAMPLES_DIR, path.join(args.out, 'samples'), { recursive: true })
}
if (fs.existsSync(MANIFESTS_DIR)) {
  fs.cpSync(MANIFESTS_DIR, path.join(args.out, 'manifests'), { recursive: true })
}

fs.copyFileSync(path.join(MCP_ROOT, 'SKILL.md'), path.join(args.out, 'SKILL.md'))
fs.copyFileSync(path.join(MCP_ROOT, 'README.md'), path.join(args.out, 'README.md'))
fs.copyFileSync(path.join(ROOT, 'CHANGELOG.md'), path.join(args.out, 'CHANGELOG.md'))
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(args.out, 'LICENSE'))

const publishPkg = {
  name: PKG_NAME,
  version,
  mcpName: mcpPkg.mcpName,
  description: 'Model Context Protocol (MCP) server for ComfyUI workbench: drive local ComfyUI or hosted cloud GPUs (Comfy Cloud / RunningHub / reverse proxies) from any MCP host.',
  type: 'module',
  bin: {
    [PKG_NAME]: './dist/cli.js',
  },
  exports: {
    '.': './dist/server.js',
    './package.json': './package.json',
  },
  files: [
    'dist',
    'data',
    'samples',
    'manifests',
    'SKILL.md',
    'README.md',
    'CHANGELOG.md',
    'LICENSE',
  ],
  engines: {
    node: '>=20',
  },
  keywords: [
    'mcp',
    'model-context-protocol',
    'comfyui',
    'comfyui-workbench',
    'comfy-cloud',
    'runninghub',
    'ai-art',
    'cursor',
    'codex',
  ],
  repository: rootPkg.repository ?? { type: 'git', url: 'git+https://github.com/YuChenLiao/dsh-comfyui-workbench.git' },
  homepage: rootPkg.homepage ?? 'https://github.com/YuChenLiao/dsh-comfyui-workbench#readme',
  bugs: rootPkg.bugs ?? { url: 'https://github.com/YuChenLiao/dsh-comfyui-workbench/issues' },
  license: rootPkg.license ?? 'SEE LICENSE IN LICENSE',
  dependencies: {
    '@modelcontextprotocol/sdk': sdkRange,
  },
  publishConfig: {
    access: 'public',
  },
}

fs.writeFileSync(path.join(args.out, 'package.json'), `${JSON.stringify(publishPkg, null, 2)}\n`, 'utf8')

assertPublishExportsAndSpecifiers(args.out, publishPkg, [
  'sharp',
  /^@modelcontextprotocol\/sdk(?:\/.+)?$/,
])
assert.ok(fs.existsSync(path.join(args.out, 'data', 'atlas', 'pack.json')), '随包 data/atlas/pack.json 缺失')
assert.ok(fs.existsSync(path.join(args.out, 'SKILL.md')), '随包 SKILL.md 缺失')

console.log(`[prepare-mcp-npm] staged ${publishPkg.name}@${publishPkg.version} -> ${args.out}`)

if (args.pack || args.verifyInstall) {
  const tarballPath = packStagedPackage(args.out)

  if (args.verifyInstall) {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-mcp-npm-verify-'))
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
        name: 'verify-cwb-mcp-consumer',
        private: true,
        type: 'module',
      }, null, 2))
      runNpm(['install', '--no-audit', '--no-fund', tarballPath], consumerDir)

      const pkgRoot = path.join(consumerDir, 'node_modules', PKG_NAME)
      const cliPath = path.join(pkgRoot, 'dist', 'cli.js')
      const verOut = execFileSync(process.execPath, [cliPath, '--version'], {
        cwd: consumerDir,
        encoding: 'utf8',
      }).trim()
      assert.equal(verOut, version, `--version 应返回 ${version}，实际 ${verOut}`)

      // 验证随包 bin 与 stdio MCP 握手
      const clientPkgUrl = pathToFileURL(path.join(consumerDir, 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client', 'index.js')).href
      const stdioPkgUrl = pathToFileURL(path.join(consumerDir, 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client', 'stdio.js')).href
      const { Client } = await import(clientPkgUrl)
      const { StdioClientTransport } = await import(stdioPkgUrl)

      const client = new Client({ name: 'npm-verify-client', version: '1.0.0' })
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [cliPath, '--transport', 'stdio'],
        env: { ...process.env, HOME: isoHome, USERPROFILE: isoHome },
      })
      try {
        await client.connect(transport)
        const list = await client.listTools()
        const names = list.tools.map(t => t.name)
        assert.ok(names.includes('comfyui_doctor'), '安装包应暴露 comfyui_doctor')
        assert.ok(names.includes('comfyui_run'), '安装包应暴露 comfyui_run')
        assert.equal(names.length, 15, `安装包应暴露 15 个工具，实际 ${names.length}`)
      } finally {
        await transport.close()
      }

      console.log(`[prepare-mcp-npm] verified npm install, --version (${verOut}), and stdio MCP handshake (${pkgRoot})`)
    } finally {
      if (prevHome === undefined) delete process.env.HOME
      else process.env.HOME = prevHome
      if (prevProfile === undefined) delete process.env.USERPROFILE
      else process.env.USERPROFILE = prevProfile
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  }
}
