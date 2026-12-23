/**
 * 类名自检：组件里用到的每一个 cwb-/cwf-/cfa- 类，样式表里必须有定义。
 *
 * 这条检查是一次次真事故换来的：
 *   - 重写版式时漏掉 ImagePicker 的 10 个类 → 上传区变成裸文字
 *   - 把外壳容器改名却留下旧类名 → 相册高度链断了、滚动条消失
 * 两次都是"组件引用了样式表里不存在的类"，肉眼看不出来，只能靠机器盯。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')
const dshSrcDir = path.join(root, 'packages', 'dsh', 'src')
const clientDir = path.join(dshSrcDir, 'client')
// 组件拆分后 UI 分散在 packages/dsh/src/components/*/client，扫描要覆盖整个 packages/dsh/src
const srcDir = dshSrcDir

/** 收集一个目录下所有源码。 */
function sources(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...sources(full))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

/** 样式表文件（它们定义类名）。 */
// 每个组件一个独立 .css（构建时按文本导入），外加工作台外壳那份。
// **新增面板时必须在这里补一行**，否则它用的类名会被判成"没定义"。
const STYLE_FILES = [
  path.join(dshSrcDir, 'components', 'panel-gallery', 'client', 'styles.css'),
  path.join(dshSrcDir, 'components', 'panel-tags', 'client', 'styles.css'),
  path.join(dshSrcDir, 'components', 'panel-materials', 'client', 'styles.css'),
  path.join(dshSrcDir, 'components', 'panel-terminal', 'client', 'styles.css'),
  path.join(clientDir, 'styles.css'),
  // 对话流里的出图卡片（`tool.call.toolview`）与输入框状态点，样式与组件同目录
  path.join(clientDir, 'components', 'ToolRunCard.css'),
  path.join(clientDir, 'components', 'ComposerStatusDot.css'),
]

/**
 * 类名前缀表。**新增面板必须在这里补自己的前缀**，否则它的类名既不进 defined
 * 也不进 used —— 检查看起来全绿，实际那个面板完全没被校验（终端面板漏了整整一轮，
 * 直到样式迁移时才被发现：加了它的 .css 却没加 `cwt`，校验是空转的）。
 */
const PREFIXES = 'cwb|cwf|cfa|cwa|ctg|cma|cwt|ctv|cst|cmf|csf|csm|cpm'

/** 样式表里定义过的类名。 */
const defined = new Set()
for (const file of STYLE_FILES) {
  const text = fs.readFileSync(file, 'utf8')
  for (const match of text.matchAll(new RegExp(`\\.((?:${PREFIXES})-[a-z0-9-]+)`, 'g'))) defined.add(match[1])
}

/** 组件源码里引用过的类名（只扫客户端 UI 文件，避免把服务端 schema 标识如 `cwb-material-pack/v1` 误判成 CSS 类名）。 */
const used = new Map()
for (const file of sources(srcDir)) {
  const rel = path.relative(root, file).split(path.sep).join('/')
  if (!rel.startsWith('packages/dsh/src/client/') && !rel.includes('/client/')) continue
  const text = fs.readFileSync(file, 'utf8')
  for (const match of text.matchAll(new RegExp(`\\b((?:${PREFIXES})-[a-z0-9-]+)`, 'g'))) {
    const name = match[1]
    // `cwf-field-${type}` 这种动态拼接只会命中前缀，跳过
    if (name.endsWith('-')) continue
    if (!used.has(name)) used.set(name, new Set())
    used.get(name).add(path.relative(root, file))
  }
}

const missing = [...used.entries()]
  .filter(([name]) => !defined.has(name))
  .map(([name, files]) => `${name}（${[...files].join(', ')}）`)

assert.deepEqual(missing, [], `这些类名在样式表里没有定义：\n  ${missing.join('\n  ')}`)

const unused = [...defined].filter(name => !used.has(name))
console.log(`classes: 全部通过（${used.size} 个类名都有定义${unused.length === 0 ? '' : `；${unused.length} 个已定义但没用到`}）`)

/**
 * 弹层层级：**必须在灯箱之上**。
 *
 * 这条是被真事故换来的：`MaskEditor` 与 `SendToWorkflow` 最初用 `z-index:60`，
 * 而灯箱是 2600 —— 两个弹层的唯一入口都在灯箱里，于是点开按钮界面毫无反应，
 * 整条"涂蒙版 → 局部重绘"和"送入工作流"完全进不去。上面的类名检查查不出这种错，
 * 因为类名确实都有定义。
 */
const galleryStyles = path.join(dshSrcDir, 'components', 'panel-gallery', 'client', 'styles.css')
const galleryCss = fs.readFileSync(galleryStyles, 'utf8')
const materialsCss = fs.readFileSync(path.join(dshSrcDir, 'components', 'panel-materials', 'client', 'styles.css'), 'utf8')
const zIndexOf = (css, selector) => {
  const match = new RegExp(`${selector.replace('.', '\\.')}[^{]*\\{[^}]*z-index:\\s*(\\d+)`).exec(css)
  return match === null ? NaN : Number(match[1])
}
const lightboxZ = zIndexOf(galleryCss, '.cfa-lb')
assert.ok(Number.isFinite(lightboxZ), '找不到 .cfa-lb 的 z-index —— 这条检查本身需要跟着改')
for (const selector of ['.cmf-root', '.csf-root', '.csm-root', '.cpm-root']) {
  const z = zIndexOf(galleryCss, selector)
  assert.ok(
    Number.isFinite(z) && z > lightboxZ,
    `${selector} 的 z-index（${z}）必须高于灯箱 ${lightboxZ}：入口在灯箱里，盖住就等于功能不可用`,
  )
}
const materialsModalZ = zIndexOf(materialsCss, '.cma-modal')
assert.ok(
  Number.isFinite(materialsModalZ) && materialsModalZ > lightboxZ,
  `.cma-modal 的 z-index（${materialsModalZ}）必须高于灯箱 ${lightboxZ}：灯箱「存为素材」弹层不能被盖住`,
)
console.log(`层级: 弹层 ${zIndexOf(galleryCss, '.cmf-root')} / ${zIndexOf(galleryCss, '.csf-root')} / ${materialsModalZ} > 灯箱 ${lightboxZ}`)

/**
 * 滚动区里的组不能被 flex 压扁。
 *
 * `.cwa-list` 是工作流面板唯一的滚动区（`flex:1;min-height:0;overflow:auto`），而它的
 * 子项默认 `flex-shrink:1` —— 内容一高，flex 先把组压扁，组上的 `overflow:hidden`
 * 再把压掉的部分裁掉：展开的卡片看起来"被截断"，而且因为没有溢出到滚动区，
 * 连滚动条都不出现。这条断言就是为这个真事故设的。
 */
const workbenchCss = fs.readFileSync(path.join(clientDir, 'styles.css'), 'utf8')
const workbenchGroupRule = /\.cwa-group\{([^}]*)\}/.exec(workbenchCss)
assert.ok(workbenchGroupRule !== null, '找不到 .cwa-group 规则')
assert.match(workbenchGroupRule[1], /flex-shrink:0/, '.cwa-group 必须 flex-shrink:0，否则展开的卡片会被压扁截断且不出滚动条')
console.log('滚动: .cwa-group 不参与 flex 压缩')

/**
 * 宿主主题 token 自检：DSH 真实主题变量前缀是 `--dsw-*`（不是 `--dsh-surface`/`--dsh-border`）。
 * 写成不存在的 `--dsh-surface` 会退回深色 fallback，在浅色主题下出现黑底黑字。
 */
for (const file of STYLE_FILES) {
  const text = fs.readFileSync(file, 'utf8')
  const bad = [...text.matchAll(/var\(--dsh-(surface|border|bg|text)\b/g)].map(match => match[0])
  assert.deepEqual(bad, [], `${path.relative(root, file)} 使用了不存在的宿主变量：${bad.join(', ')}（应改用 --dsw-*）`)
}
console.log('主题: 未发现无效的 --dsh-* 颜色变量')

/**
 * 按钮权重与深/浅色对比度守卫：
 * - `.cwb-root button` 权重为 (0,1,1)，会压过各面板单类名按钮（如 `.cma-btn-primary`、`.cfa-lb-nav`）
 *   的显式 `color:#fff`，导致浅色主题下蓝底黑字、灯箱黑底黑箭头；必须用 `:where(...)` 零权重复位。
 * - 蓝底主按钮/选中胶囊不得写 `color:var(--w-bg)`（深色模式下会变成蓝底黑字），应显式 `color:#fff`。
 */
assert.doesNotMatch(
  workbenchCss,
  /(^|[},;\n])\s*\.cwb-root\s+button\b/,
  'packages/dsh/src/client/styles.css 不得使用高权重 `.cwb-root button` 覆盖子面板按钮颜色，请使用 :where(.cwb-root) :where(button,...)',
)
for (const [label, file, selector] of [
  ['云端主按钮', path.join(dshSrcDir, 'components', 'panel-cloud', 'client', 'styles.css'), '.cwc-btn-primary'],
  ['云端选中分段', path.join(dshSrcDir, 'components', 'panel-cloud', 'client', 'styles.css'), '.cwc-seg.on'],
  ['标签选中胶囊', path.join(dshSrcDir, 'components', 'panel-tags', 'client', 'styles.css'), '.ctg-chip.on'],
]) {
  const css = fs.readFileSync(file, 'utf8')
  const rule = new RegExp(`${selector.replace(/\./g, '\\.')}\\{([^}]*)\\}`).exec(css)
  assert.ok(rule !== null, `找不到 ${selector} 规则`)
  assert.match(rule[1], /color:#fff\b/, `${label}（${selector}）在蓝底上必须使用 color:#fff 以兼顾深/浅色主题`)
}
console.log('对比度: 零权重控件复位与蓝底白字规则均已通过')
