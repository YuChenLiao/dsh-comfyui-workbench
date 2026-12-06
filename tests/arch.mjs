/**
 * Monorepo 架构自检：包隔离、模块分层、零依赖约束与 Workspace 硬门禁。
 *
 * 目录划分：
 *   packages/core/src/                     @cwb/core 零宿主依赖核心包（foundation / workflow / comfy / run / materials / assets / authz / driver / tools / media / search / gallery）
 *   packages/dsh/src/components/panel-*    DSH 用户面板（server + client）
 *   packages/dsh/src/entries/              12 条 Cordis 入口
 *   packages/dsh/src/host/ & http/         DSH 宿主防腐层与 HTTP 路由器
 *   packages/dsh/src/client/               UI 外壳与宿主槽位适配层
 *
 * 强制约束：
 *   1. `@cwb/core` 零 DSH / Cordis / React 依赖，仅允许 node:*；
 *   2. `@cwb/core` 内部按严格有向无环图单向依赖；
 *   3. DSH 组件 server 侧不得依赖任何 client；
 *   4. DSH client 公共模块不得依赖具体组件（仅 SHELL_ASSEMBLY 允许装配）；
 *   5. 根发布壳与 `@cwb/core` 保持空 `dependencies`，防止外部包或 workspace:* 泄漏。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')

/** `@cwb/core` 内部允许依赖的下层（与 eslint.config.mjs 保持严格一致）。 */
const CORE_ALLOWED = {
  'core/foundation': [],
  'core/search': [],
  'core/media': [],
  'core/gallery': [],
  'core/authz': ['core/foundation'],
  'core/workflow': ['core/foundation'],
  'core/materials': ['core/foundation', 'core/search'],
  'core/assets': ['core/foundation', 'core/authz', 'core/media'],
  'core/comfy': ['core/foundation', 'core/workflow'],
  'core/run': ['core/foundation', 'core/comfy', 'core/workflow', 'core/media', 'core/assets'],
  'core/driver': ['core/foundation', 'core/comfy', 'core/workflow', 'core/run', 'core/materials', 'core/authz'],
  'core/tools': ['core/foundation', 'core/comfy', 'core/workflow', 'core/materials', 'core/driver', 'core/run', 'core/assets', 'core/search'],
}

/** 外壳里允许组装组件的文件（其余必须与组件无关）。 */
const SHELL_ASSEMBLY = new Set([
  'packages/dsh/src/client/index.tsx',
  'packages/dsh/src/client/components/Workbench.tsx',
])

const ALLOWED_DSH_EXTERNAL = new Set([
  'react',
  'react-dom',
  'react/jsx-runtime',
])

function sources(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) sources(full, out)
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

/** 剥掉注释：注释里写 import('sharp') 不该被当成真实依赖。 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function importsOf(source) {
  const targets = []
  const patterns = [
    /\bimport\s+[^'"]*?from\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bexport\s+[^'"]*?from\s+['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) targets.push(match[1])
  }
  return targets
}

/** 源码路径 → 所属单元。 */
function unitOf(rel) {
  const parts = rel.split('/')
  if (parts[0] !== 'packages' || parts[2] !== 'src') return null
  if (parts[1] === 'core') {
    return parts.length === 4 ? 'core/root' : `core/${parts[3]}`
  }
  if (parts[1] === 'dsh') {
    if (parts[3] === 'components') {
      return parts[5] === 'server' || parts[5] === 'client'
        ? `dsh/components/${parts[4]}/${parts[5]}`
        : `dsh/components/${parts[4]}`
    }
    if (parts[3] === 'host') return 'dsh/host'
    if (parts[3] === 'client') return 'dsh/client'
    if (parts[3] === 'http') return 'dsh/http'
    return 'dsh/root'
  }
  return null
}

const coreFiles = sources(path.join(root, 'packages', 'core', 'src'))
const dshFiles = sources(path.join(root, 'packages', 'dsh', 'src'))
const files = [...coreFiles, ...dshFiles]
const violations = []

for (const file of files) {
  const rel = path.relative(root, file).split(path.sep).join('/')
  const from = unitOf(rel)
  if (from === null) continue
  const inCore = from.startsWith('core/')
  const source = stripComments(fs.readFileSync(file, 'utf8'))

  for (const target of importsOf(source)) {
    if (target.startsWith('node:')) continue
    if (!target.startsWith('.')) {
      if (!inCore && (target === '@cwb/core' || target.startsWith('@cwb/core/'))) continue
      if (!inCore && ALLOWED_DSH_EXTERNAL.has(target)) continue
      violations.push(
        inCore
          ? `${rel}（@cwb/core）禁止引入外部包或工作区包：${target}（仅允许 node:*）`
          : `${rel} 引入了外部包：${target}（运行时必须零依赖）`,
      )
      continue
    }

    const resolved = path.resolve(path.dirname(file), target)
    const to = unitOf(path.relative(root, resolved).split(path.sep).join('/'))
    if (to === null || to === from) continue

    // 1. @cwb/core 禁止反向依赖 @cwb/dsh
    if (inCore && to.startsWith('dsh/')) {
      violations.push(`${rel}：核心包 ${from} 不允许依赖宿主层 ${to}`)
      continue
    }

    // 2. @cwb/core 内部单向 DAG
    if (inCore && from !== 'core/root' && to.startsWith('core/')) {
      const allowed = CORE_ALLOWED[from] ?? []
      if (!allowed.includes(to)) violations.push(`${rel}：${from} 不允许依赖 ${to}`)
      continue
    }

    // 3. server 不得依赖 client
    if (from.includes('/server') && (to.includes('/client') || to === 'dsh/client')) {
      violations.push(`${rel}：后端（${from}）不允许依赖界面（${to}）`)
      continue
    }

    // 4. 外壳公共模块不得依赖具体组件（含 client/host/**）
    if (from === 'dsh/client' && to.startsWith('dsh/components/') && !SHELL_ASSEMBLY.has(rel)) {
      violations.push(`${rel}：外壳模块不该依赖 ${to}（只有装配层可以）`)
    }
  }
}

assert.deepEqual(violations, [], `组件边界被打破：\n  ${violations.join('\n  ')}`)

// ── Workspace 隔离与零依赖硬门禁 ──
{
  const CORE_FORBIDDEN_PATTERNS = [
    { label: 'packages/dsh / @cwb/dsh', re: /packages\/dsh|@cwb\/dsh/ },
    { label: 'react', re: /['"]react(?:\/jsx-runtime|-dom)?['"]/ },
    { label: 'cordis', re: /['"]cordis['"]/ },
    { label: 'ctx.get(', re: /\bctx\.get(?:\?\.)?\(/ },
    { label: 'ctx.effect(', re: /\bctx\.effect(?:\?\.)?\(/ },
    { label: 'slots.register(', re: /\bslots\.register\(/ },
    { label: 'betterSidebar', re: /\bbetterSidebar\b/ },
    { label: 'plugin:dsh-comfyui-workbench', re: /['"]plugin:dsh-comfyui-workbench['"]/ },
    { label: '.followup(', re: /\.followup\s*\(/ },
  ]
  const corePurityViolations = []
  for (const file of coreFiles) {
    const rel = path.relative(root, file).split(path.sep).join('/')
    const source = stripComments(fs.readFileSync(file, 'utf8'))
    for (const { label, re } of CORE_FORBIDDEN_PATTERNS) {
      if (re.test(source)) {
        corePurityViolations.push(`${rel} 出现禁止依赖/符号 ${label}（@cwb/core 必须保持纯 Node + 零宿主耦合）`)
      }
    }
  }
  assert.deepEqual(corePurityViolations, [], `@cwb/core 纯净度门禁失败：\n  ${corePurityViolations.join('\n  ')}`)

  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.deepEqual(rootPkg.dependencies ?? {}, {}, '根发布壳 package.json dependencies 必须为空（零运行时依赖）')

  const corePkg = JSON.parse(fs.readFileSync(path.join(root, 'packages', 'core', 'package.json'), 'utf8'))
  assert.equal(corePkg.private, true, 'packages/core/package.json 必须保持 private: true')
  assert.deepEqual(corePkg.dependencies ?? {}, {}, 'packages/core/package.json dependencies 必须为空')

  const dshPkg = JSON.parse(fs.readFileSync(path.join(root, 'packages', 'dsh', 'package.json'), 'utf8'))
  assert.equal(dshPkg.private, true, 'packages/dsh/package.json 必须保持 private: true')
}

// ── 宿主耦合边界：原始宿主 API 只允许出现在 DSH 适配层 ──
const HOST_COUPLED_PATTERNS = [
  { label: 'ctx.get(', re: /\bctx\.get(?:\?\.)?\(/ },
  { label: 'ctx.effect(', re: /\bctx\.effect(?:\?\.)?\(/ },
  { label: 'slots.register(', re: /\bslots\.register\(/ },
  { label: 'betterSidebar', re: /\bbetterSidebar\b/ },
  { label: 'plugin:dsh-comfyui-workbench', re: /['"]plugin:dsh-comfyui-workbench['"]/ },
]
const hostViolations = []
for (const file of dshFiles) {
  const rel = path.relative(root, file).split(path.sep).join('/')
  const inScopedArea = rel.startsWith('packages/dsh/src/components/')
    || rel.startsWith('packages/dsh/src/entries/')
    || (rel.startsWith('packages/dsh/src/client/') && !rel.startsWith('packages/dsh/src/client/host/'))
  if (!inScopedArea) continue

  const source = stripComments(fs.readFileSync(file, 'utf8'))
  for (const { label, re } of HOST_COUPLED_PATTERNS) {
    if (re.test(source)) {
      hostViolations.push(`${rel} 直接使用了宿主原始接口/常量 ${label}（应收口到 packages/dsh/src/host 或 client/host）`)
    }
  }
}
assert.deepEqual(hostViolations, [], `宿主耦合边界被打破：\n  ${hostViolations.join('\n  ')}`)

// ── patch 文件与 Settings 字段一致 ──
const configPath = path.join(root, 'packages', 'core', 'src', 'foundation', 'config.ts')
const configLines = fs.readFileSync(configPath, 'utf8').split(String.fromCharCode(10))
const settingsStart = configLines.findIndex(line => line.includes('export interface Settings'))
assert.ok(settingsStart >= 0, '找不到 Settings 接口')

const fields = []
for (const line of configLines.slice(settingsStart + 1)) {
  if (line.startsWith('}')) break
  const match = /^\s{2}([a-zA-Z][a-zA-Z0-9]*)\??:/.exec(line)
  if (match !== null) fields.push(match[1])
}

const patch = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8')
const missing = fields.filter(field => !new RegExp(`^\\s*${field}:`, 'm').test(patch))
assert.deepEqual(missing, [], `这些配置项没写进 cordis.patch.yml：${missing.join(', ')}`)

const units = new Set(files.map(file => unitOf(path.relative(root, file).split(path.sep).join('/'))))
const entryFiles = ['gallery', 'workflow', 'tags', 'poses', 'costumes', 'characters', 'materials', 'generate', 'edit', 'terminal']
for (const entry of entryFiles) {
  const mod = await import(pathToFileURL(path.join(root, 'lib', 'entries', `${entry}.js`)).href)
  assert.ok(Array.isArray(mod.inject) && mod.inject.includes('workspaceRegistry'), `entries/${entry}.js 的 inject 必须含 workspaceRegistry，实际：${JSON.stringify(mod.inject)}`)
}
const danbooruMod = await import(pathToFileURL(path.join(root, 'lib', 'entries', 'danbooru.js')).href)
assert.ok(Array.isArray(danbooruMod.inject) && danbooruMod.inject.includes('tools'), 'entries/danbooru.js 应当只依赖 tools')
assert.ok(!danbooruMod.inject.includes('workspaceRegistry'), 'danbooru 不建 runtime，不该被要求注入 workspaceRegistry')

const terminalMod = await import(pathToFileURL(path.join(root, 'lib', 'entries', 'terminal.js')).href)
assert.ok(Array.isArray(terminalMod.inject) && terminalMod.inject.includes('webServer'), 'entries/terminal.js 应当注入 webServer')

const coreMod = await import(pathToFileURL(path.join(root, 'lib', 'index.js')).href)
assert.ok(coreMod.inject.includes('workspaceRegistry'), '包根 entry 的 inject 必须含 workspaceRegistry')

// ── 页签与组件诊断表必须一一对应 ──
const workbenchText = fs.readFileSync(path.join(root, 'packages', 'dsh', 'src', 'client', 'components', 'Workbench.tsx'), 'utf8')
const tabComponents = [...workbenchText.matchAll(/component:\s*'([^']+)'/g)].map(match => match[1])
const runtimeText = fs.readFileSync(path.join(root, 'packages', 'dsh', 'src', 'runtime.ts'), 'utf8')
const stateStart = runtimeText.indexOf('export function componentStateOf')
assert.ok(stateStart >= 0, '找不到 componentStateOf')
const stateBody = runtimeText.slice(stateStart, runtimeText.indexOf('\n}', stateStart))
const stateKeys = [...stateBody.matchAll(/^\s*'([^']+)':/gm)].map(match => match[1])

const MATERIAL_SUB_PANELS = new Set(['panel.poses', 'panel.costumes', 'panel.characters', 'panel.atlas', 'panel.personal'])

assert.deepEqual(
  tabComponents.filter(item => !stateKeys.includes(item)),
  [],
  '这些页签在 Workbench 的 TABS 里，但 componentStateOf 没有对应的键 —— 关掉组件时页签不会消失',
)
assert.deepEqual(
  stateKeys.filter(item => item.startsWith('panel.') && !tabComponents.includes(item) && !MATERIAL_SUB_PANELS.has(item)),
  [],
  '这些 panel.* 在 componentStateOf 里，但既不在 TABS 里也不属于素材库子包 —— 要么页签被漏了，要么诊断表残留',
)

// ── 图路径白名单：生产与导入脚本必须逐字一致 ──
function regexLiteralOf(file, constName) {
  const text = fs.readFileSync(path.join(root, file), 'utf8')
  const at = text.indexOf(constName)
  if (at < 0) return ''
  const line = text.slice(at, text.indexOf(String.fromCharCode(10), at))
  const open = line.indexOf('/^')
  const close = line.lastIndexOf('/')
  return open < 0 || close <= open ? '' : line.slice(open, close + 1)
}

const WHITELIST_PAIRS = [
  ['姿势库', 'packages/core/src/materials/poses/images.ts', 'SAFE_PATH', 'scripts/import-poses.mjs'],
  ['服装库·写实', 'packages/dsh/src/entries/costumes.ts', 'COSTUME_PATH', 'scripts/import-costumes.mjs'],
  ['服装库·动画', 'packages/dsh/src/entries/costumes.ts', 'COSTUME_ANIME_PATH', 'scripts/import-costumes-anime.mjs'],
  ['外观图鉴', 'packages/core/src/materials/atlas-pack.ts', 'ATLAS_PATH', 'scripts/import-atlas.mjs'],
]
for (const [label, prodFile, prodName, scriptFile] of WHITELIST_PAIRS) {
  const prod = regexLiteralOf(prodFile, prodName)
  const script = regexLiteralOf(scriptFile, 'SAFE_PATH')
  assert.ok(prod !== '', `${label}：${prodFile} 里找不到 ${prodName}（白名单没了？）`)
  assert.ok(script !== '', `${label}：${scriptFile} 里找不到 SAFE_PATH`)
  assert.equal(
    script,
    prod,
    `${label}的图路径白名单两份不一致：生产 ${prod} / 导入脚本 ${script} —— 必须逐字相同`,
  )
}

// ── 两个画风库都必须真的挂到工具上 ──
{
  const text = fs.readFileSync(path.join(root, 'packages/dsh/src/entries/costumes.ts'), 'utf8')
  assert.match(text, /animeStore\(/, '服装 entry 必须建动画版 store')
  assert.match(text, /anime === undefined \? \{\} : \{ anime \}|\{ \.\.\.\(anime === undefined/, '动画版 store 必须传进工具 deps')
}

// ── 两个画风库的落盘目录必须分开 ──
{
  const text = fs.readFileSync(path.join(root, 'packages/dsh/src/entries/costumes.ts'), 'utf8')
  assert.match(text, /animeUploads[^\n]*path\.join\(uploadsDir\(\), 'anime'\)/, '动画版必须落到 uploads/anime 子目录')
}

// ── 样式必须写在 `.css` 里，不许写成 TS 字符串常量 ──
const cssInTs = files
  .filter(file => /\.tsx?$/.test(file))
  .filter(file => {
    const text = fs.readFileSync(file, 'utf8')
    return /\bconst\s+[A-Za-z_$][\w$]*(?:CSS|Css|css)\s*(?::[^=]+)?=\s*[`'[]/.test(text)
  })
  .map(file => path.relative(root, file).split(path.sep).join('/'))

assert.deepEqual(
  cssInTs,
  [],
  `这些文件把样式写成了 TS 字符串常量，应改成独立的 .css 文件（构建时按文本导入）：${cssInTs.join(' / ')}`,
)

// ── 隐私开关必须持久化 ──
const PERSISTED_SWITCHES = [
  ['packages/dsh/src/components/panel-gallery/client/Gallery.tsx', 'gallery.hideNsfw'],
  ['packages/dsh/src/components/panel-materials/client/MaterialsPanel.tsx', 'materials.onlySafe'],
]
for (const [rel, key] of PERSISTED_SWITCHES) {
  const text = fs.readFileSync(path.join(root, rel), 'utf8')
  const escaped = key.replace('.', '\\.')
  assert.match(text, new RegExp(`readPref\\('${escaped}'`), `${rel}：${key} 的初值必须从 readPref 读，否则切页签就重置`)
  assert.match(text, new RegExp(`writePref\\('${escaped}'`), `${rel}：${key} 变化时必须 writePref，否则读得到旧值`)
}

// ── package.json 不得引入会触发 git 源安装构建的生命周期钩子，且脚本必须兼容 Windows cmd ──
{
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const scripts = pkg.scripts ?? {}
  for (const forbidden of ['prepare', 'prepack', 'prepublish']) {
    assert.equal(
      Object.hasOwn(scripts, forbidden),
      false,
      `package.json scripts 不得定义 ${forbidden}（lib/ 已入仓，声明它会迫使 git 源安装跑 npm install 并可能在无 .git 临时目录失败）`,
    )
  }
  for (const [name, cmd] of Object.entries(scripts)) {
    assert.equal(
      /(?:\|\||;|&&)\s*true(?:\s|$)/.test(String(cmd)),
      false,
      `package.json scripts.${name} 包含 POSIX 专用的 true（Windows cmd.exe 下会报错）：${cmd}`,
    )
  }
}

console.log(`arch: 全部通过（${files.length} 个文件，${units.size} 个单元，core 纯净度与零依赖门禁通过，${entryFiles.length + 2} 条 entry 注入齐备，${tabComponents.length} 个页签与诊断表对齐，${WHITELIST_PAIRS.length} 组白名单与导入脚本一致，${PERSISTED_SWITCHES.length} 个隐私开关读写成对）`)
