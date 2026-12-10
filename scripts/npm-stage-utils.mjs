/**
 * 供 `scripts/prepare-core-npm.mjs` 与 `scripts/prepare-dsh-npm.mjs` 共用的组装与校验辅助函数。
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export function parseStageArgs(argv, defaultOut) {
  const args = {
    out: defaultOut,
    version: '',
    expectVersion: '',
    coreTgz: '',
    pack: false,
    verifyInstall: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--out') args.out = path.resolve(argv[++i] ?? '')
    else if (arg === '--version') args.version = (argv[++i] ?? '').trim()
    else if (arg === '--expect-version') args.expectVersion = (argv[++i] ?? '').trim()
    else if (arg === '--core-tgz') args.coreTgz = path.resolve(argv[++i] ?? '')
    else if (arg === '--pack') args.pack = true
    else if (arg === '--verify-install') args.verifyInstall = true
    else throw new Error(`未知参数: ${arg}`)
  }
  return args
}

export function resolvePackageVersion(pkgVersion, args) {
  const version = args.version || pkgVersion
  if (args.expectVersion && args.expectVersion !== version) {
    throw new Error(`版本不一致：期望 ${args.expectVersion}，实际 package.json 为 ${version}`)
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`非法版本号: ${version}`)
  }
  return version
}

export function runNpm(npmArgs, cwd) {
  const npmCli = process.env.npm_execpath && fs.existsSync(process.env.npm_execpath)
    ? process.env.npm_execpath
    : path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  if (fs.existsSync(npmCli)) {
    return execFileSync(process.execPath, [npmCli, ...npmArgs], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  }
  return execFileSync('npm', npmArgs, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

export function cleanStageDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
    return
  }
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    fs.mkdirSync(dir, { recursive: true })
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && (err.code === 'EPERM' || err.code === 'EBUSY')) {
      for (const entry of fs.readdirSync(dir)) {
        fs.rmSync(path.join(dir, entry), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
      }
      return
    }
    throw err
  }
}

export function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, out)
    else out.push(full)
  }
  return out
}

export function assertPublishExportsAndSpecifiers(stageDir, publishPkg, allowedExternals) {
  assert.equal(Object.hasOwn(publishPkg, 'private'), false, '发布 package.json 不得包含 private 字段')
  for (const [subpath, target] of Object.entries(publishPkg.exports)) {
    if (typeof target === 'string') {
      assert.ok(fs.existsSync(path.join(stageDir, target)), `exports["${subpath}"] 缺失目标文件: ${target}`)
      continue
    }
    assert.ok(fs.existsSync(path.join(stageDir, target.import)), `exports["${subpath}"].import 缺失: ${target.import}`)
    assert.ok(fs.existsSync(path.join(stageDir, target.types)), `exports["${subpath}"].types 缺失: ${target.types}`)
  }

  const importSpecifierRe = /(?:from\s+|import\s*\(|import\s+|require\s*\()\s*['"]([^'"]+)['"]/g
  for (const scanDir of ['dist', 'lib', 'types']) {
    const fullDir = path.join(stageDir, scanDir)
    if (!fs.existsSync(fullDir)) continue
    for (const file of walkFiles(fullDir)) {
      if (!/\.(js|d\.ts)$/.test(file)) continue
      const text = fs.readFileSync(file, 'utf8')
      const rel = path.relative(stageDir, file).replace(/\\/g, '/')
      for (const match of text.matchAll(importSpecifierRe)) {
        const spec = match[1]
        if (spec.startsWith('.') || spec.startsWith('node:')) continue
        if (allowedExternals.some(rule => (typeof rule === 'string' ? spec === rule : rule.test(spec)))) continue
        throw new Error(`${rel} 含未授权外部/工作区导入 "${spec}"`)
      }
    }
  }
}

export function packStagedPackage(stageDir) {
  const packOut = runNpm(['pack', '--json'], stageDir)
  const packed = JSON.parse(packOut)
  const tarballName = packed?.[0]?.filename
  assert.ok(tarballName, `npm pack 未返回 tarball 文件名: ${packOut}`)
  const tarballPath = path.join(stageDir, tarballName)
  console.log(`[npm-stage] packed ${tarballName} (${packed[0].size} bytes, ${packed[0].entryCount} files)`)
  return tarballPath
}
