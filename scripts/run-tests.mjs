import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const testDir = path.join(root, 'tests')
const files = fs.readdirSync(testDir)
  .filter(name => name.endsWith('.test.mjs'))
  .sort()
  .map(name => path.join('tests', name))

if (files.length === 0) {
  console.error('run-tests: 未在 tests/ 下找到任何 *.test.mjs 文件')
  process.exit(1)
}

const extraArgs = process.argv.slice(2)
const res = spawnSync(process.execPath, ['--test', ...extraArgs, ...files], {
  cwd: root,
  stdio: 'inherit',
})
process.exit(res.status ?? 1)
