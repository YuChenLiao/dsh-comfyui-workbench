/**
 * 客户端静态渲染自检：在没有浏览器的前提下，用 react-dom/server 把
 * Gallery / Card / Lightbox 渲一遍，确认组件树能构建、props 契约对得上、
 * 关键结构（工具栏、网格、悬浮按钮、灯箱）确实出现在输出里。
 *
 * 不覆盖：真实交互（剪贴板、粘贴注入）、网络加载、样式在浏览器里的最终观感。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/**
 * 解析 React 和 react-dom。
 *
 * **优先用项目自己的**（`devDependencies` 里声明的 react / react-dom）。宿主不再提供：
 * 它的 React 是编译进前端 bundle 的，asar 里没有可 require 的包，而
 * `~/.dsh/profiles/desktop/node_modules` 在升级后也只剩 `react-icons` —— 依赖宿主解析
 * 会让这条测试在某次宿主升级后突然跑不了（发生过）。
 *
 * 回落到宿主 profile 只为兼容旧环境；两边都没有时给一句能照做的报错，而不是
 * `Cannot find module`。
 */
function resolveReactRuntime() {
  const candidates = [path.join(here, '..', 'package.json'), path.join(os.homedir(), '.dsh', 'profiles', 'desktop', 'package.json')]
  const tried = []
  for (const pkgPath of candidates) {
    if (!fs.existsSync(pkgPath)) { tried.push(`${pkgPath}（不存在）`); continue }
    const req = createRequire(pkgPath)
    let entry = ''
    try {
      entry = req.resolve('react-dom/server')
    } catch {
      tried.push(`${path.dirname(pkgPath)}（没装 react-dom）`)
      continue
    }
    // react 与 react-dom 必须同源：多个 React 副本会让 react-dom 认不出 element（$$typeof 不同）
    let dir = path.dirname(entry)
    while (!fs.existsSync(path.join(dir, 'package.json'))) {
      const parent = path.dirname(dir)
      if (parent === dir) break
      dir = parent
    }
    return createRequire(path.join(dir, 'package.json'))
  }
  throw new Error(
    '找不到 react-dom/server。在本仓库执行 `npm i -D react react-dom` 即可（宿主不再提供可 require 的 React）。'
    + `已试过：${tried.join('；')}`,
  )
}

const sameRequire = resolveReactRuntime()
const React = sameRequire('react')
const { renderToStaticMarkup } = sameRequire('react-dom/server')

let captured = null
globalThis.window = {
  __ModuleLoader__: {
    load(spec) {
      captured = spec
    },
  },
}

await import('../lib/client.js?cache-bust=' + Date.now())
assert.ok(captured, 'client.js 应当向 ModuleLoader 注册 factory')
assert.equal(captured.id, 'dsh-comfyui-workbench')

const mod = captured.factory(sameRequire)
assert.equal(mod.name, 'dsh-comfyui-workbench')
assert.deepEqual(mod.inject, ['slots'])
assert.equal(typeof mod.apply, 'function')
assert.ok(mod.__test, '应当导出 __test 便于自检')

const { Gallery, Card, Lightbox, MaskEditor, isEditableEventTarget, TrashModal, ConfirmRemove, ConfirmBulkRemove, metaLine, planPage, WorkflowRow, OnboardingStrip, CloudPanel, CloudProfileModal, CLOUD_CSS, ToolRunCard, ComposerStatusDot, parseToolResult, artifactPathsOf, trackedPromptIdsOf, isVideoPath, statusLabel, dotKind } = mod.__test
const t = key => key

// ── Card：缩略图 + 四个悬浮动作 ──
const item = {
  path: 'D:\\dsh\\gallery-samples\\comfyui-20261021-162731-7eo6.png',
  name: 'comfyui-20261021-162731-7eo6.png',
  width: 640,
  height: 640,
  seed: 4058497695,
  checkpoint: 'waiNSFWIllustrious_v140.safetensors',
  prompt: 'a cozy lighthouse keeper room at dusk',
  hasMeta: true,
}

const cardHtml = renderToStaticMarkup(React.createElement(Card, { item, t, onOpen() {}, onAction() {} }))
assert.match(cardHtml, /class="cfa-card"/)
assert.match(cardHtml, /src="comfyui-workbench\/api\/file\?path=D%3A%5Cdsh%5Cgallery-samples%5Ccomfyui-20261021-162731-7eo6\.png/)
for (const key of ['copyImage', 'copyPrompt', 'exportWorkflow', 'addToChat', 'useAsInput', 'remove']) {
  assert.match(cardHtml, new RegExp(`aria-label="${key}"`), `悬浮按钮缺少 ${key}`)
}
assert.match(cardHtml, /640×640/)
assert.match(cardHtml, /seed 4058497695/)
assert.doesNotMatch(cardHtml, /class="cfa-dup"/, '没有副本时不该出现角标')

// 视频 / 音频：渲染成各自的元素，不能是 <img>
const videoHtml = renderToStaticMarkup(React.createElement(Card, {
  item: { ...item, name: 'clip.mp4', path: 'D:\\dsh\\clip.mp4', kind: 'video' },
  t,
  onOpen() {},
  onAction() {},
}))
assert.match(videoHtml, /<video/, '视频卡片要用 <video>')
assert.doesNotMatch(videoHtml, /<img/, '视频卡片不该再用 <img>')
// 图片语义的动作对视频点了只会报错（createImageBitmap / 图片附件都不收 mp4）
assert.doesNotMatch(videoHtml, /aria-label="copyImage"/, '视频卡片不该有「复制图片」')
assert.doesNotMatch(videoHtml, /aria-label="addToChat"/, '视频卡片不该有「送进对话」')
assert.doesNotMatch(videoHtml, /aria-label="useAsInput"/, '视频卡片不该有「作为输入出图」')
assert.match(videoHtml, /aria-label="copyPrompt"/, '有 sidecar 时复制提示词仍然可用')
assert.match(videoHtml, /aria-label="remove"/, '删除永远可用')
// 图片卡片不受影响
assert.match(cardHtml, /aria-label="copyImage"/, '图片卡片仍要有「复制图片」')

const audioHtml = renderToStaticMarkup(React.createElement(Card, {
  item: { ...item, name: 'voice.mp3', path: 'D:\\dsh\\voice.mp3', kind: 'audio' },
  t,
  onOpen() {},
  onAction() {},
}))
assert.match(audioHtml, /cfa-thumb-audio/, '音频卡片用占位块')

// 副本角标
const dupCardHtml = renderToStaticMarkup(React.createElement(Card, {
  item: { ...item, duplicateCount: 3, duplicates: ['x.png', 'y.png'] },
  t,
  onOpen() {},
  onAction() {},
}))
assert.match(dupCardHtml, /class="cfa-dup"/)
assert.match(dupCardHtml, /×3/)

// ── metaLine：缺字段时不崩 ──
assert.equal(metaLine({ name: 'x.png' }), 'x.png')
assert.equal(metaLine({ name: 'x.png', width: 1, height: 2, seed: 3 }), '1×2 · seed 3')

// ── Lightbox：提示词与参数都在 ──
const lightboxHtml = renderToStaticMarkup(React.createElement(Lightbox, {
  item: { ...item, negativePrompt: 'blurry', steps: 14, cfgScale: 6, samplerName: 'euler', scheduler: 'normal', mode: 'text2img', createdAt: '2026-10-21T16:27:31.000Z' },
  t,
  onClose() {},
  onAction() {},
}))
assert.match(lightboxHtml, /class="cfa-lb"/)
assert.match(lightboxHtml, /a cozy lighthouse keeper room at dusk/)
assert.match(lightboxHtml, /blurry/)
assert.match(lightboxHtml, /negativePrompt/)
assert.match(lightboxHtml, /class="cfa-lb-zoom"/, '灯箱要带缩放条')
assert.match(lightboxHtml, /class="cfa-lb-zvalue"/)
assert.match(lightboxHtml, /transform:translate\(0px, 0px\) scale\(1\)/, '默认是适应窗口')
assert.doesNotMatch(lightboxHtml, /cfa-lb-nav/, '只有一张时不显示前后箭头')
assert.doesNotMatch(lightboxHtml, /cfa-lb-count/, '只有一张时不显示计数')

// 多张时：箭头 + 计数 + 当前序号
const multiHtml = renderToStaticMarkup(React.createElement(Lightbox, {
  item,
  index: 2,
  count: 9,
  t,
  onClose() {},
  onAction() {},
  onPrev() {},
  onNext() {},
}))
assert.match(multiHtml, /class="cfa-lb-nav prev"/)
assert.match(multiHtml, /class="cfa-lb-nav next"/)
assert.match(multiHtml, />3 \/ 9</)
assert.match(multiHtml, /aria-label="prevImage"/)
assert.match(multiHtml, /aria-label="nextImage"/)

// ── 删除确认层 ──
const confirmHtml = renderToStaticMarkup(React.createElement(ConfirmRemove, {
  item,
  t,
  busy: false,
  onCancel() {},
  onConfirm() {},
}))
assert.match(confirmHtml, /class="cfa-modal"/)
assert.match(confirmHtml, /class="cfa-modal-title"/)
assert.match(confirmHtml, /removeBody/)
assert.match(confirmHtml, /class="cfa-btn-solid-danger"/)
assert.match(confirmHtml, /comfyui-20261021-162731-7eo6\.png/)
assert.doesNotMatch(confirmHtml, /duplicateHint/, '没有副本时不该提副本')

const dupConfirmHtml = renderToStaticMarkup(React.createElement(ConfirmRemove, {
  item: { ...item, duplicateCount: 3, duplicates: ['x.png', 'y.png'] },
  t,
  busy: false,
  onCancel() {},
  onConfirm() {},
}))
assert.match(dupConfirmHtml, /duplicateHint/, '有副本时要说明会一并删除')
assert.match(dupConfirmHtml, /removeConfirm/, '确认按钮要在')
assert.doesNotMatch(dupConfirmHtml, /type="checkbox"/, '删除是彻底删除，不提供「只删一份」的选项')

// ── 批量选择：选择态卡片与批量确认层 ──
const pickHtml = renderToStaticMarkup(React.createElement(Card, {
  item,
  t,
  selecting: true,
  selected: true,
  onToggle() {},
  onOpen() {},
  onAction() {},
}))
assert.match(pickHtml, /cfa-card cfa-selectable selected/)
assert.match(pickHtml, /class="cfa-pick on"/)
assert.doesNotMatch(pickHtml, /class="cfa-actions"/, '选择模式下不该出现悬浮操作条')

const bulkHtml = renderToStaticMarkup(React.createElement(ConfirmBulkRemove, {
  count: 7,
  t,
  busy: false,
  onCancel() {},
  onConfirm() {},
}))
assert.match(bulkHtml, /class="cfa-modal"/)
assert.match(bulkHtml, /bulkRemoveTitle/)
assert.match(bulkHtml, /bulkRemoveBody/)
assert.match(bulkHtml, /class="cfa-btn-solid-danger"/)
assert.doesNotMatch(confirmHtml, /disabled/, '未提交时按钮不该禁用')

// ── Gallery：首屏结构（loading 骨架 + 工具栏） ──
const galleryHtml = renderToStaticMarkup(React.createElement(Gallery, {
  t,
  goToConversation() {},
  openSidebar: () => false,
  visible: true,
}))
assert.match(galleryHtml, /class="cfa-root"/)
assert.match(galleryHtml, /class="cfa-bar"/)
assert.match(galleryHtml, /class="cfa-hint"/, '首屏应当显示扫描提示')
assert.match(galleryHtml, /placeholder="search"/)
assert.doesNotMatch(galleryHtml, /class="cfa-notice"/, '首屏不该有提示条')

// ── 分页决策：底部抖动的根因就在这里 ──
const page = (from, count) => Array.from({ length: count }, (_, i) => ({ path: `p${from + i}.png` }))

// 刚好够到 total → 停
const exact = planPage(page(0, 60), page(60, 44), 60, 104)
assert.equal(exact.items.length, 104)
assert.equal(exact.more, false, '刚好拉完必须停手')

// 还有更多 → 继续
const more = planPage(page(0, 60), page(60, 60), 60, 200)
assert.equal(more.items.length, 120)
assert.equal(more.more, true)

// 空批次（offset 越界）→ 停
const empty = planPage(page(0, 104), [], 104, 104)
assert.equal(empty.items.length, 104)
assert.equal(empty.more, false, '空批次必须停手')

// 整批重复（列表变动导致 offset 分页错位）→ 停，且不产生重复项
const repeated = planPage(page(0, 60), page(0, 60), 60, 200)
assert.equal(repeated.items.length, 60, '重复条目不该被追加')
assert.equal(repeated.more, false, '没有新条目就必须停手')

// 部分重复 → 追加去重后的部分，继续
const partial = planPage([...page(0, 50), ...page(50, 10)], page(50, 60), 60, 200)
assert.equal(partial.items.length, 110)
assert.equal(partial.more, true)

// ── 触底自动加载的判定（两个面板共用）──
const { shouldLoadMore, pickComposerEditor, isVisibleElement } = mod.__test
assert.equal(typeof shouldLoadMore, 'function', '应当导出 shouldLoadMore')

// ── 会话输入框的挑选：只认「真的能收粘贴」的那个 ──
// 守的是「衣装库点加入对话没反应」那个 bug：宿主在会话 settling 期用
// `visibility:hidden` 藏输入框（矩形仍在），旧逻辑只看元素存不存在 → 以为找到了 →
// 不切页签 → 往隐藏元素派发 paste，宿主照收、用户什么都看不到。
const fakeEditor = ({ visible: shown, scoped = false, lexical = false }) => ({
  isConnected: true,
  getClientRects: () => (shown ? [{ width: 10, height: 10 }] : []),
  closest: () => (scoped ? {} : null),
  hasAttribute: name => lexical && name === 'data-lexical-editor',
})
const visibleOf = element => element.getClientRects().length > 0
assert.equal(typeof pickComposerEditor, 'function', '应当导出 pickComposerEditor')
assert.equal(
  pickComposerEditor([fakeEditor({ visible: false, scoped: true })], visibleOf),
  null,
  '不可见的输入框必须被排除（这正是那个 bug 的起因）',
)
{
  // 引用相等，不是"返回了个非 null 就算过"——隐藏的 scoped 曾经照样满足那种弱断言
  const hiddenScoped = fakeEditor({ visible: false, scoped: true })
  const plain = fakeEditor({ visible: true })
  assert.equal(
    pickComposerEditor([hiddenScoped, plain], visibleOf),
    plain,
    '隐藏的 scoped 不能盖过可见的普通编辑器',
  )
}
{
  const plain = fakeEditor({ visible: true })
  const lexical = fakeEditor({ visible: true, lexical: true })
  const scoped = fakeEditor({ visible: true, scoped: true })
  assert.equal(pickComposerEditor([plain, lexical, scoped], visibleOf), scoped, '优先级：data-input-scroll 内最高')
  assert.equal(pickComposerEditor([plain, lexical], visibleOf), lexical, '其次 lexical 标记')
  assert.equal(pickComposerEditor([plain], visibleOf), plain, '最后任意可见的')
}
assert.equal(pickComposerEditor([], visibleOf), null, '一个都没有时返回 null，调用方据此切页签再等')

// ── 真实判据（生产用的那个，不是测试自己塞的 isVisible 回调）──
// 前面几条都注入了可见性判断，所以判据本身的洞它们抓不到。这里直接喂假元素。
{
  const mk = (options = {}) => ({
    isConnected: options.connected ?? true,
    closest: () => (options.settling === true ? {} : null),
    ownerDocument: {
      defaultView: {
        getComputedStyle: () => ({
          display: options.display ?? 'block',
          visibility: options.visibility ?? 'visible',
        }),
      },
    },
    getBoundingClientRect: () => ({ width: options.width ?? 600, height: options.height ?? 48 }),
  })
  assert.equal(isVisibleElement(mk()), true, '正常可见的编辑器')
  assert.equal(
    isVisibleElement(mk({ visibility: 'hidden' })),
    false,
    'visibility:hidden 必须算不可见 —— 宿主正是用它藏 settling 期的输入框，而矩形仍然存在',
  )
  assert.equal(isVisibleElement(mk({ settling: true })), false, '宿主标记 settling 时不算可见')
  assert.equal(isVisibleElement(mk({ display: 'none' })), false, 'display:none')
  assert.equal(isVisibleElement(mk({ width: 0, height: 0 })), false, '零尺寸容器')
  assert.equal(isVisibleElement(mk({ connected: false })), false, '脱离文档')
}


const scrollBase = { scrollHeight: 4000, scrollTop: 0, clientHeight: 800, shown: 50, total: 99372, loading: false, now: 1000, busyAt: 0 }
// 顶部：还差得远，不加载
assert.equal(shouldLoadMore(scrollBase), false, '刚打开时不该预取下一页')
// 距底 300px（< 320 余量）：加载
assert.equal(shouldLoadMore({ ...scrollBase, scrollTop: 4000 - 800 - 300 }), true, '快到底时该自动加载')
// 距底 400px：还不加载
assert.equal(shouldLoadMore({ ...scrollBase, scrollTop: 4000 - 800 - 400 }), false, '离底还远就别提前拉')
// 正在加载：不重复触发
assert.equal(shouldLoadMore({ ...scrollBase, scrollTop: 3500, loading: true }), false, '加载中不该再触发')
// 已经全部显示：不加载
assert.equal(shouldLoadMore({ ...scrollBase, scrollTop: 3500, shown: 99372 }), false, '到底了不该再请求')
// 一条都没有（首屏还没回来 / 筛选为空）：不预取
assert.equal(shouldLoadMore({ ...scrollBase, scrollTop: 3500, shown: 0, total: 0 }), false, '空列表不该预取')
// 节流窗口内：不重复触发
assert.equal(shouldLoadMore({ ...scrollBase, scrollTop: 3500, now: 1050, busyAt: 1000 }), false, '100ms 内不该重复触发')
assert.equal(shouldLoadMore({ ...scrollBase, scrollTop: 3500, now: 1200, busyAt: 1000 }), true, '过了节流窗口该允许')

// ── 补满一屏的判定（必须有停手条件，否则失败请求会让 effect 空转）──
const { shouldAutoFill } = mod.__test
assert.equal(typeof shouldAutoFill, 'function', '应当导出 shouldAutoFill')
const fillBase = { scrollHeight: 300, clientHeight: 800, shown: 50, total: 99372, loading: false, lastFilledShown: -1 }
// 内容比可视高度还矮 → 该补
assert.equal(shouldAutoFill(fillBase), true, '不足一屏时该补一页')
// 已经比一屏高 → 不补（用户自己会滚）
assert.equal(shouldAutoFill({ ...fillBase, scrollHeight: 2000 }), false, '够一屏就不该补')
// 加载中 → 不补
assert.equal(shouldAutoFill({ ...fillBase, loading: true }), false, '加载中不该补')
// 页签隐藏（clientHeight 为 0）→ 不补。better-sidebar 的非活动页签是 display:none 保留挂载
assert.equal(shouldAutoFill({ ...fillBase, scrollHeight: 0, clientHeight: 0 }), false, '隐藏时不该补页')
// 上一次补页没拿到新数据（shown 没变）→ 停手。这条挡住"失败后无间隔重试"
assert.equal(shouldAutoFill({ ...fillBase, lastFilledShown: 50 }), false, '补页没进展必须停手')
// 全部显示完 → 不补
assert.equal(shouldAutoFill({ ...fillBase, shown: 99372 }), false, '到底了不该补')
// 空列表 → 不补
assert.equal(shouldAutoFill({ ...fillBase, shown: 0, total: 0 }), false, '空列表不该补')
// 刚换条件：`change()` 清了列表但 `total` 还是旧值 —— 只有 `shown === 0` 这道闸挡得住
assert.equal(shouldAutoFill({ ...fillBase, shown: 0, total: 99372 }), false, '列表空但 total 还在时不该补')
// slack 边界：正好等于可视高度 + 余量仍算"不足一屏"，超出一个像素才算够
assert.equal(shouldAutoFill({ ...fillBase, scrollHeight: 804, clientHeight: 800 }), true, '等于可视高度加余量时仍该补')
assert.equal(shouldAutoFill({ ...fillBase, scrollHeight: 805, clientHeight: 800 }), false, '超过余量一个像素就不该补')

// ── 工作台外壳：两个页签 + 工作流面板空态 ──
const { Workbench, WorkflowAdmin } = mod.__test
assert.ok(Workbench !== undefined, '应当导出 Workbench')
assert.ok(WorkflowAdmin !== undefined, '应当导出 WorkflowAdmin（工作流管理面板）')

const shell = renderToStaticMarkup(React.createElement(Workbench, {
  t,
  visible: true,
  goToConversation() {},
  openSidebar: () => true,
}))
assert.match(shell, /role="tablist"/, '应当有页签条')
// 测试里的 t 是 identity，所以断言的是文案键而不是中文（文案本身在 i18n-data 里）
assert.match(shell, />tabAssets</, '应当有资产库页签')
assert.match(shell, />tabWorkflowAdmin</, '应当有工作流管理页签')
assert.match(shell, />tabMaterials</, '应当有统一素材库页签')
assert.match(shell, />tabTags</, '应当有标签库页签')
assert.match(shell, />tabTerminal</, '应当有终端页签')
assert.doesNotMatch(shell, />tabPoses</, '姿势已收口进统一素材库，不再占独立顶层页签')
assert.doesNotMatch(shell, />tabCostumes</, '衣装已收口进统一素材库，不再占独立顶层页签')
assert.doesNotMatch(shell, />tabCharacters</, '角色已收口进统一素材库，不再占独立顶层页签')
assert.match(shell, /class="cfa-root"/, '默认停在资产库')

// 内联样式必须真的注入了 —— **每一个** `<style>` 都要非空。
// 守的是一个只在 SSR 里现形的洞：React 19 的 SSR 对 `<style>` 的 children 只接受单个字符串，
// **长度 ≥2 的数组被整段静默丢弃**（写成 `<style>{A}{B}{C}{D}</style>` → 空的 `<style></style>`；
// Fragment 包起来是 `[object Object]`）。跟"可提升资源"无关：不带 href 的照样中招。
// 浏览器端不受影响，所以肉眼与手测都发现不了。
// 正则放宽到 `<style[^>]*>`：宿主将来若往 style 上加 nonce / data- 属性，不该误报。
const styleBlocks = [...shell.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(match => match[1])
assert.ok(styleBlocks.length > 0, '外壳应当至少渲染出一个内联 <style>')
for (const [index, css] of styleBlocks.entries()) {
  assert.ok(
    css.trim() !== '',
    `第 ${index + 1} 个内联 <style> 是空的 —— 多半又把多个 CSS 字符串当成了多个 child`,
  )
}
// 第一个 <style> 就是外壳那份（它紧跟在 `<div class="cwb-root">` 之后）
const shellStyle = styleBlocks[0]
for (const [label, marker] of [
  ['外壳', '.cwb-root'],
  ['标签库', '.ctg-root'],
  ['统一素材库', '.cma-root'],
  ['素材弹层', '.cma-modal'],
]) {
  assert.ok(shellStyle.includes(marker), `外壳注入的样式里缺 ${label}的 ${marker}`)
}

// 标签面板：SSR 不跑 useEffect，首帧应当是"正在建索引"而不是空列表
const { TagsPanel, TAGS_CSS } = mod.__test
assert.ok(TagsPanel !== undefined, '应当导出 TagsPanel（标签库面板）')
assert.match(TAGS_CSS, /\.ctg-root/, 'TAGS_CSS 该有根类')
const tags = renderToStaticMarkup(React.createElement(TagsPanel, { t, visible: true }))
assert.match(tags, /ctg-root/, '该渲染出面板根节点')
assert.match(tags, /tagsLoading|tagsSub/, '首帧要说明状态，不能空白')
assert.match(tags, /ctg-chip/, '该有大类筛选按钮')
assert.match(tags, /tagsEmpty/, '没有数据时给提示而不是一片空白')
assert.match(tags, /class="ctg-sync"/, '该有「更新标签」按钮（断言类名，别被 title 里的文案键满足）')

// 统一素材库面板与卡片/详情/个人编辑器：SSR 首帧完整
const { MaterialsPanel, MaterialCard, MaterialDetail, PersonalEditor, cropAspectOf, cropViewportStyle, MATERIALS_CSS } = mod.__test
assert.ok(MaterialsPanel !== undefined, '应当导出 MaterialsPanel（统一素材库面板）')
assert.match(MATERIALS_CSS, /\.cma-root/, 'MATERIALS_CSS 该有根类')
const materialsHtml = renderToStaticMarkup(React.createElement(MaterialsPanel, { t, visible: true, goToConversation() {} }))
assert.match(materialsHtml, /cma-root/, '该渲染出素材库根节点')
assert.match(materialsHtml, /cma-bar/, '该有吸顶筛选条')
assert.match(materialsHtml, /materialsOnlySafe/, '该有「只看常规」开关')
assert.match(materialsHtml, /materialsAllPacks/, '该有「全部」跨库入口')

// 拼图板图鉴卡（crop 等比裁切视口）+ 纯提示词卡（0 图）+ 个人编辑器 + 灯箱存为素材按钮
const cropStyle = cropViewportStyle('/img/sheet.webp', { kind: 'rect', x: 768, y: 0, w: 768, h: 501, sheetW: 1536, sheetH: 1024 })
assert.match(cropStyle.backgroundSize, /200\.000%/)
assert.match(cropStyle.backgroundPosition, /100\.000% 0\.000%/)
assert.equal(cropStyle.width, '100%', '横幅单格应贴满宽、高度自适应，禁止硬拉成正方形')
assert.equal(cropStyle.height, 'auto')
assert.equal(cropStyle.aspectRatio, '1.533')

const portraitCropStyle = cropViewportStyle('/img/sheet.webp', { kind: 'rect', x: 0, y: 0, w: 512, h: 736, sheetW: 1024, sheetH: 1472 })
assert.equal(portraitCropStyle.height, '100%', '竖幅单格应贴满高、宽度自适应，禁止硬拉成正方形')
assert.equal(portraitCropStyle.width, 'auto')
assert.equal(portraitCropStyle.aspectRatio, '0.696')
assert.equal(cropAspectOf({ kind: 'grid', col: 0, row: 0, cols: 2, rows: 2 }, 0.7), 0.7)

const atlasCardHtml = renderToStaticMarkup(React.createElement(MaterialCard, {
  item: {
    id: 'XG002',
    packId: 'atlas',
    packName: '外观图鉴',
    ref: 'atlas:XG002',
    role: 'style',
    name: '欧漫清线画风',
    en: 'Franco-Belgian clear line comics',
    taxonomy: ['画风与视觉表现', '各地漫画与动画表现'],
    tags: ['欧漫', '清线'],
    prompt: 'Franco-Belgian clear line comics',
    media: [{ slot: 'main', label: '近景', thumb: 'images/sheet.webp', full: 'images/sheet.webp', crop: { kind: 'grid', col: 1, row: 0, cols: 2, rows: 2 } }],
  },
  t,
  busy: '',
  showPackBadge: true,
  onOpen() {},
  onCopyPrompt() {},
  onSendPrompt() {},
  onAddToChat() {},
  onMaterialize() {},
  onCollect() {},
}))
assert.match(atlasCardHtml, /cma-crop-box/, '拼图板素材应渲染 crop 裁切视口')
assert.match(atlasCardHtml, /pack=atlas&amp;file=images%2Fsheet\.webp/, '图鉴拼图板应按文件路径寻址以共享浏览器缓存')
assert.match(atlasCardHtml, /materialsCollect/, '外部素材卡片应有收藏到个人库按钮')
assert.match(atlasCardHtml, /materialsSendPrompt/, '带提示词的素材卡应有「发提示词」按钮')

const promptOnlyCardHtml = renderToStaticMarkup(React.createElement(MaterialCard, {
  item: {
    id: 'p_1',
    packId: 'personal',
    packName: '我的素材',
    ref: 'personal:p_1',
    role: 'prompt',
    name: '赛博霓虹配方',
    taxonomy: ['画风'],
    tags: ['cyberpunk'],
    prompt: 'cyberpunk neon lighting, rain reflections',
    media: [],
  },
  t,
  busy: '',
  onOpen() {},
  onCopyPrompt() {},
  onAddToChat() {},
  onMaterialize() {},
  onCollect() {},
  onEdit() {},
  onDelete() {},
}))
assert.match(promptOnlyCardHtml, /cma-prompt-card/, '0 图素材应渲染纯提示词卡')
assert.match(promptOnlyCardHtml, /materialsEdit/, '个人素材卡应有编辑按钮')

const editorHtml = renderToStaticMarkup(React.createElement(PersonalEditor, {
  t,
  initial: { name: 'OC Alice', role: 'character', fromAssetPath: '/tmp/a.png' },
  onClose() {},
  onSaved() {},
}))
assert.match(editorHtml, /cma-modal/, '个人素材编辑器应使用 cma-modal 弹层')
assert.match(editorHtml, /materialsCopyFromGallery/, '从相册进入时应提示将复制原图入库')
assert.match(lightboxHtml, /saveAsMaterial/, '灯箱图片动作栏应有「存为素材」按钮')

const detailHtml = renderToStaticMarkup(React.createElement(MaterialDetail, {
  item: {
    id: 'XG001',
    packId: 'atlas',
    packName: '外观图鉴',
    ref: 'atlas:XG001',
    role: 'style',
    name: '美式英雄漫画画风',
    en: 'American superhero comic',
    description: '粗细变化明显的墨线',
    taxonomy: ['画风与视觉表现', '各地漫画与动画表现'],
    tags: ['美漫'],
    prompt: 'American superhero comic',
    media: [
      { slot: 'main', label: '近景', thumb: 'images/a.webp', full: 'images/a.webp', crop: { kind: 'grid', col: 0, row: 0, cols: 2, rows: 2 } },
      { slot: 'fullbody', label: '全身示意', thumb: 'images/b.webp', full: 'images/b.webp', crop: { kind: 'grid', col: 0, row: 0, cols: 2, rows: 2 } },
    ],
    extra: { designTip: '媒介、造型和氛围可以交叉组合' },
  },
  t,
  busy: '',
  onClose() {},
  onCopyPrompt() {},
  onSendPrompt() {},
  onAddToChat() {},
  onMaterialize() {},
  onCollect() {},
  onCollectAll() {},
}))
assert.match(detailHtml, /cma-detail-crop-wrap/, '详情裁切容器应按真实宽高比居中')
assert.match(detailHtml, /materialsViewSheet/, '图鉴详情应支持切换查看整张参考板')
assert.match(detailHtml, /materialsDesignTip/, '图鉴详情应展示设计要点')
assert.match(detailHtml, /materialsCollectAll/, '多槽位外部素材详情应支持收藏全部槽位')

const materialsPanelSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-materials/client/MaterialsPanel.tsx'), 'utf8')
const collectionGridSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-materials/client/CollectionGrid.tsx'), 'utf8')
const deleteConfirmSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-materials/client/DeleteConfirmModal.tsx'), 'utf8')
assert.doesNotMatch(materialsPanelSource, /window\.confirm/, '素材库删除应使用内置确认弹层，不用原生 window.confirm')
assert.match(collectionGridSource, /cma-ref-btn/, '组合卡成员引用应可点击预览')
assert.match(deleteConfirmSource, /cma-confirm-card/, '素材库应包含内置删除确认弹层')

// 空列表：给出导入指引而不是一片空白
const panel = renderToStaticMarkup(React.createElement(WorkflowAdmin, {
  t,
  visible: true,
  goToConversation() {},
}))
// SSR 不跑 useEffect，首帧停在"加载中"——这正是修掉"把加载中显示成空"的证明
assert.match(panel, /loadingWorkflows/, '首帧应当显示加载中而不是空态')

// ── 工作流卡：紧凑态与展开详情 ──
// 分组视图本身在 lib/client.js 里靠 useEffect 拉数据，SSR 首帧是"加载中"，
// 所以这里直接渲单张卡 —— 至少钉住"紧凑态不刷大输入框、展开才露出编辑区与槽位"。
const wfItem = {
  workflowId: 'text2img-basic',
  title: '文生图',
  description: '基础出图',
  model: 'sd_xl_base_1.0.safetensors',
  modelKind: 'checkpoint',
  otherModels: [],
  inputKinds: ['string', 'number'],
  inputCount: 4,
  basicCount: 2,
  outputs: [{ kind: 'image', count: 1 }],
  nodes: 12,
  workflowHash: 'abc',
  enabled: true,
  imageSlots: [],
  presets: ['night'],
}
const rowProps = {
  t,
  saving: false,
  audit: null,
  onToggleOpen() {},
  onEnabled: async () => {},
  onSave: async () => {},
  onRemovePreset: async () => {},
  onSendToChat: async () => {},
  onRemove: async () => {},
}

const rowCollapsed = renderToStaticMarkup(React.createElement(WorkflowRow, { ...rowProps, item: wfItem, open: false, detail: undefined }))
assert.match(rowCollapsed, /class="cwa-row cwa-card/, '卡片要有自己的类名')
assert.match(rowCollapsed, /cwa-switch/, '收起态也要有启用开关')
assert.doesNotMatch(rowCollapsed, /cwa-card-body/, '收起态不该渲染编辑区（一屏全是输入框就是老毛病）')
assert.match(rowCollapsed, /text2img-basic/, '副标要显示 workflowId')

const rowOpen = renderToStaticMarkup(React.createElement(WorkflowRow, {
  ...rowProps,
  item: wfItem,
  open: true,
  detail: {
    workflowId: 'text2img-basic',
    title: '文生图',
    description: '基础出图',
    workflowHash: 'abc',
    models: [{ name: 'sd_xl_base_1.0.safetensors', kind: 'checkpoint' }],
    inputs: [
      { name: 'prompt', label: '提示词', type: 'string', required: true, group: 'basic' },
      { name: 'steps', label: '步数', type: 'number', required: false, default: 20, group: 'advanced' },
    ],
    outputs: [{ nodeId: '7', key: 'images', kind: 'image', count: 1 }],
    meta: { nodeCount: 12, missingNodes: [], source: 'inferred' },
  },
}))
assert.match(rowOpen, /cwa-card-body/, '展开态要渲染编辑区')
assert.match(rowOpen, /prompt/, '槽位预览要列出 basic 参数')
assert.match(rowOpen, /slotsTitle/, '槽位区要有标题（t 是 identity，所以断言的是键）')
assert.match(rowOpen, /night/, '预设名要显示出来')
assert.match(rowOpen, /sendToChat/, '要有「送进对话」入口')

// ── Lightbox：截断提示词回源 /meta 补全文（issue #7）与可编辑焦点守卫 ──
const lightboxSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-gallery/client/Lightbox.tsx'), 'utf8')
assert.match(lightboxSource, /fetchMeta/, '灯箱在提示词被截断时应回源 /meta 取全文')
assert.match(lightboxSource, /promptClipped/, '灯箱应按服务端 promptClipped 标记判定，而不是猜末尾省略号')
assert.match(lightboxSource, /negativePromptClipped/, '灯箱应同步补拉被截断的负向提示词')
assert.match(lightboxSource, /if\s*\(\s*isEditableEventTarget\(event\.target\)\s*\)\s*return/, '灯箱全局缩放快捷键必须跳过可编辑输入框')
assert.match(lightboxSource, /shortcutsDisabled/, '灯箱必须支持在上层弹层打开时禁用快捷键')
assert.equal(isEditableEventTarget({ tagName: 'INPUT' }), true)
assert.equal(isEditableEventTarget({ tagName: 'textarea' }), true)
assert.equal(isEditableEventTarget({ tagName: 'SELECT' }), true)
assert.equal(isEditableEventTarget({ tagName: 'DIV', isContentEditable: true }), true)
assert.equal(isEditableEventTarget({ tagName: 'DIV', isContentEditable: false }), false)
assert.equal(isEditableEventTarget(null), false)

// ── 全客户端代码零 window.confirm，且旧面板增强项完整 ──
{
  const clientFiles = []
  const collectClient = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) collectClient(full)
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const rel = path.relative(path.join(here, '..'), full).split(path.sep).join('/')
        if (rel.startsWith('packages/dsh/src/client/') || rel.includes('/client/')) clientFiles.push({ rel, text: fs.readFileSync(full, 'utf8') })
      }
    }
  }
  collectClient(path.join(here, '..', 'packages/dsh/src'))
  const confirmCalls = clientFiles.filter(f => /\bwindow\.confirm\b/.test(f.text)).map(f => f.rel)
  assert.deepEqual(confirmCalls, [], `客户端代码应使用内联/内置确认态，禁止残留 window.confirm：${confirmCalls.join(', ')}`)
}

const trashHtml = renderToStaticMarkup(React.createElement(TrashModal, { t, onClose() {}, onChanged() {} }))
assert.match(trashHtml, /csm-root/, '回收站应渲染弹窗容器')
const trashSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-gallery/client/TrashModal.tsx'), 'utf8')
assert.match(trashSource, /csm-thumb/, '回收站列表应展示缩略图')

const tagsPanelSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-tags/client/TagsPanel.tsx'), 'utf8')
assert.match(tagsPanelSource, /tagsSendPrompt/, '标签行应提供发进对话按钮')
assert.match(tagsPanelSource, /fetchTagSync/, '打开标签面板应同步检查后台更新状态')

const { Terminal } = mod.__test
const termHtml = renderToStaticMarkup(React.createElement(Terminal, { t, visible: true }))
assert.match(termHtml, /termCopy/, '终端工具栏应提供复制日志按钮')
const termSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-terminal/client/Terminal.tsx'), 'utf8')
assert.doesNotMatch(termSource, /setLines\(\[\]\)\s*void pull\(\)/, '终端禁止在 inflight 锁未释放前递归调用 pull()')

// ── ToolRunCard：对话流里的出图卡片 ──
// 纯函数先钉住：结果文本不是 JSON 时不能抛，产物路径两种形状都要认
assert.equal(parseToolResult('not json'), undefined)
assert.equal(parseToolResult(''), undefined)
assert.deepEqual(artifactPathsOf({ artifacts: ['a.png', { path: 'b.mp4' }] }), ['a.png', 'b.mp4'])
assert.deepEqual(artifactPathsOf(undefined), [])
assert.equal(isVideoPath('clip.MP4'), true)
assert.equal(isVideoPath('shot.png'), false)

// preparing：只有工具名与阶段，不显示产物区
const preparingHtml = renderToStaticMarkup(React.createElement(ToolRunCard, {
  callId: 'call-abc12345',
  toolName: 'comfyui_run',
  phase: 'preparing',
  text: '',
  isError: false,
  argsRaw: '{"workflow":"sdxl"}',
}))
assert.match(preparingHtml, /class="ctv-card"/)
assert.match(preparingHtml, /comfyui_run/)
assert.match(preparingHtml, /准备中/)
// 注意：整份 CSS 会内联进 <style>，所以只能断言"没有产物容器元素"，不能断言类名文本不出现
assert.doesNotMatch(preparingHtml, /<div class="ctv-shots"/, '还没结果时不该有产物区')

// result + artifacts：直接渲染缩略图，视频用 <video>
const doneHtml = renderToStaticMarkup(React.createElement(ToolRunCard, {
  callId: 'call-done0001',
  toolName: 'comfyui_run',
  phase: 'result',
  text: JSON.stringify({ ok: true, artifacts: ['D:/out/a.png', 'D:/out/b.mp4'] }),
  isError: false,
  argsRaw: '',
}))
assert.match(doneHtml, /class="ctv-shots"/)
assert.match(doneHtml, /<img[^>]+class="ctv-media"/, '图片产物要渲染成 <img>')
assert.match(doneHtml, /<video[^>]+class="ctv-media"/, '视频产物要渲染成 <video>')
assert.match(doneHtml, /已完成/)

// result + pending：显示"出图中"；没拿到后端 previewSeq 前不盲挂 <img>，避免首帧 404/JSON 锁死预览
const pendingHtml = renderToStaticMarkup(React.createElement(ToolRunCard, {
  callId: 'call-pend0001',
  toolName: 'comfyui_run',
  phase: 'result',
  text: JSON.stringify({ ok: true, pending: true, promptId: 'p-123' }),
  isError: false,
  argsRaw: '',
}))
assert.match(pendingHtml, /出图中/)
assert.doesNotMatch(pendingHtml, /<img[^>]+class="ctv-preview"/, '没有 previewSeq 前不该盲挂预览图')

// trackedPromptIdsOf：覆盖单图、批量异步、重跑异步、批量同步完成与部分超时
assert.deepEqual(trackedPromptIdsOf({ ok: true, pending: true, promptId: 'p1' }), ['p1'])
assert.deepEqual(trackedPromptIdsOf({ ok: true, promptId: 'p1', artifacts: ['a.png'] }), [])
assert.deepEqual(
  trackedPromptIdsOf({
    ok: true,
    submitted: 3,
    failed: 0,
    promptIds: ['b1', 'b2', 'b3'],
    results: [
      { index: 0, ok: true, promptId: 'b1' },
      { index: 1, ok: true, promptId: 'b2' },
      { index: 2, ok: true, promptId: 'b3' },
    ],
  }),
  ['b1', 'b2', 'b3'],
  'comfyui_run_batch 异步结果必须识别为待跟踪任务',
)
assert.deepEqual(
  trackedPromptIdsOf({ ok: true, count: 2, promptIds: ['r1', 'r2'], seeds: [1, 2] }),
  ['r1', 'r2'],
  'comfyui_rerun 异步结果必须识别为待跟踪任务',
)
assert.deepEqual(
  trackedPromptIdsOf({
    ok: true,
    results: [
      { index: 0, ok: true, promptId: 'b1', artifacts: ['D:/out/1.png'] },
      { index: 1, ok: true, promptId: 'b2', pending: true },
    ],
  }),
  ['b2'],
  '同步批量部分超时只跟踪未完成项',
)

// comfyui_run_batch 异步提交：绝不能直接显示"已完成"
const batchPendingHtml = renderToStaticMarkup(React.createElement(ToolRunCard, {
  callId: 'call-batch01',
  toolName: 'comfyui_run_batch',
  phase: 'result',
  text: JSON.stringify({
    ok: true,
    submitted: 3,
    failed: 0,
    promptIds: ['b1', 'b2', 'b3'],
    results: [
      { index: 0, ok: true, promptId: 'b1' },
      { index: 1, ok: true, promptId: 'b2' },
      { index: 2, ok: true, promptId: 'b3' },
    ],
  }),
  isError: false,
  argsRaw: '',
}))
assert.match(batchPendingHtml, /出图中 0\/3/)
assert.doesNotMatch(batchPendingHtml, /已完成/, '批量异步提交瞬间绝不能显示已完成')

// comfyui_rerun 异步提交：同样不能直接显示"已完成"
const rerunPendingHtml = renderToStaticMarkup(React.createElement(ToolRunCard, {
  callId: 'call-rerun01',
  toolName: 'comfyui_rerun',
  phase: 'result',
  text: JSON.stringify({ ok: true, count: 2, promptIds: ['r1', 'r2'], seeds: [1, 2] }),
  isError: false,
  argsRaw: '',
}))
assert.match(rerunPendingHtml, /出图中 0\/2/)
assert.doesNotMatch(rerunPendingHtml, /已完成/, '重跑异步提交瞬间绝不能显示已完成')

// 批量同步完成：产物在 results[].artifacts 里，要全部提取渲染
const batchDoneHtml = renderToStaticMarkup(React.createElement(ToolRunCard, {
  callId: 'call-batch02',
  toolName: 'comfyui_run_batch',
  phase: 'result',
  text: JSON.stringify({
    ok: true,
    submitted: 2,
    failed: 0,
    promptIds: ['b1', 'b2'],
    results: [
      { index: 0, ok: true, promptId: 'b1', artifacts: ['D:/out/1.png'] },
      { index: 1, ok: true, promptId: 'b2', artifacts: ['D:/out/2.png'] },
    ],
  }),
  isError: false,
  argsRaw: '',
}))
assert.match(batchDoneHtml, /已完成 2\/2/)
assert.match(batchDoneHtml, /1\.png/)
assert.match(batchDoneHtml, /2\.png/)

// 失败：错误文案要出现，不能只显示一个状态标签
const failHtml = renderToStaticMarkup(React.createElement(ToolRunCard, {
  callId: 'call-fail0001',
  toolName: 'comfyui_run',
  phase: 'result',
  text: JSON.stringify({ ok: false, error: 'ComfyUI 没启动' }),
  isError: true,
  errorCode: 'E_DOWN',
  argsRaw: '',
}))
assert.match(failHtml, /E_DOWN/)
assert.match(failHtml, /ComfyUI 没启动/)

console.log('render: 全部通过（Card / Lightbox / Gallery / 删除确认 / 批量选择 / 分页 / metaLine / Workbench / WorkflowAdmin / WorkflowRow / ToolRunCard / TagsPanel）')

// ── ComposerStatusDot：输入框旁的迷你状态点 ──
// 状态词与点色是纯函数，先钉住：这四个状态混起来最容易"看着像在线其实没连上"
assert.equal(statusLabel('ready', 0), '在线')
assert.equal(statusLabel('starting', 0), '启动中')
assert.equal(statusLabel('external', 0), '外部实例')
assert.equal(statusLabel('failed', 0), '离线')
assert.equal(statusLabel(undefined, 0), '未知')
assert.equal(statusLabel('ready', 2), '出图中 2', '有活跃任务时优先显示任务数')
assert.equal(dotKind('ready', 0), 'ok')
assert.equal(dotKind('ready', 1), 'busy')
assert.equal(dotKind('starting', 0), 'wait')
assert.equal(dotKind('external', 0), 'ext')
assert.equal(dotKind('failed', 0), 'bad')
assert.equal(dotKind(undefined, 0), 'idle')

const dotHtml = renderToStaticMarkup(React.createElement(ComposerStatusDot, { sessionId: 'sess-1' }))
assert.match(dotHtml, /class="cst-root"/)
assert.match(dotHtml, /class="cst-point"/)
assert.match(dotHtml, /class="cst-label"/)
assert.doesNotMatch(dotHtml, /class="cst-menu"/, '默认收起，点开才出菜单')
const dotSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/client/components/ComposerStatusDot.tsx'), 'utf8')
assert.doesNotMatch(dotSource, /href="\/comfyui-workbench"/, '打开工作台不能跳不存在的独立路由，必须走宿主面板导航')
assert.match(dotSource, /onOpenWorkbench/, '打开工作台应通过回调接入宿主导航')

// ── WorkflowAdmin：环境自检入口与空态一键生成 ──
// 空库是最常见的冷启动状态：空态里必须有"一键生成基础模板"这条出路，
// 否则用户只能自己去 ComfyUI 导出，等于没解决"点了没反应"。
const adminHtml = renderToStaticMarkup(React.createElement(WorkflowAdmin, {
  t,
  visible: true,
  goToConversation() {},
}))
// SSR 首帧停在"加载中"，所以这里只能断言外壳还在、自检弹窗默认关闭；
// 入口按钮本身靠下面的源码断言守（渲染态需要真实数据）
assert.match(adminHtml, /loadingWorkflows/, '首帧仍应是加载中')
assert.doesNotMatch(adminHtml, /class="cwa-doctor"/, '自检弹窗默认关闭')
const adminSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-workflow/client/WorkflowAdmin.tsx'), 'utf8')
const stripSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-workflow/client/ServiceStrip.tsx'), 'utf8')
assert.match(adminSource, /<ServiceStrip\b/, '工作流面板应挂载 ServiceStrip 状态条')
assert.match(adminSource, /<OnboardingStrip\b/, '工作流面板应挂载 OnboardingStrip 冷启动引导卡片')
const doctorSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-workflow/client/DoctorModal.tsx'), 'utf8')
assert.match(doctorSource, /cwa-doctor-action/, 'DoctorModal 应渲染可点击修复动作按钮')
assert.match(stripSource, /doctorRun/, '状态条要有环境自检入口')
assert.match(adminSource, /runBootstrap/, '空态要有一键生成模板入口')
assert.match(adminSource, /bootstrapWorkflowTemplates/, '生成动作要真的调接口')
assert.match(stripSource, /startService/, '工作流状态条离线时应能直接拉起 ComfyUI')
const importSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-workflow/client/ImportModal.tsx'), 'utf8')
assert.match(importSource, /cwa-confirm-bar/, '工作流同名覆盖导入应使用内联确认条')
assert.match(mod.__test.WORKBENCH_CSS, /\.cwf-ghost\{[^}]*display:inline-flex[^}]*align-items:center/, '.cwf-ghost 必须使用 inline-flex 居中对齐，防止内部 block 图标与文字换行')

// ── MaskEditor 三模式（annotate / mask / sketch）与入口按钮 ──
assert.match(lightboxHtml, /annotateBtn/, '灯箱动作栏应有圈选改图按钮')
const toolbarSource = fs.readFileSync(path.join(here, '..', 'packages/dsh/src/components/panel-gallery/client/Toolbar.tsx'), 'utf8')
assert.match(toolbarSource, /sketchBtn/, '相册顶栏应有画草图入口')
for (const initialMode of ['annotate', 'mask', 'sketch']) {
  const meHtml = renderToStaticMarkup(React.createElement(MaskEditor, {
    ...(initialMode === 'sketch' ? {} : { src: '/file?path=test.png' }),
    initialMode,
    t,
    onCancel() {},
  }))
  assert.match(meHtml, /class="cmf-root"/, `MaskEditor(${initialMode}) 应正常渲染`)
  if (initialMode === 'sketch') {
    assert.match(meHtml, /cmf-sketch-bg/, '草图模式应渲染空白背景')
    assert.match(meHtml, /cmf-swatch/, '草图模式应渲染四色画笔切换')
  }
}

// ── B4 CloudPanel / CloudProfileModal / OnboardingStrip Hooks 顺序 SSR ──
assert.match(CLOUD_CSS, /\.cwc-root\{/, 'CloudPanel 样式应内联进 client bundle')
const cloudHtml = renderToStaticMarkup(React.createElement(CloudPanel, { t }))
assert.match(cloudHtml, /class="cwc-root"/)
assert.match(cloudHtml, /cloudPanelTitle/)
assert.match(cloudHtml, /cloudModeLocalBanner/)

const cloudModalHtml = renderToStaticMarkup(React.createElement(CloudProfileModal, {
  t,
  profile: null,
  presetProvider: 'runninghub',
  onClose() {},
  onSaved() {},
}))
assert.match(cloudModalHtml, /class="cwc-modal"/)
assert.match(cloudModalHtml, /cloudModalNewTitle/)

// OnboardingStrip：切换 serviceOnline=false 与 true 均不能出现 Hooks 顺序异常
const onboardOpenHtml = renderToStaticMarkup(React.createElement(OnboardingStrip, {
  t,
  serviceOnline: false,
  workflowCount: 0,
  bootstrapNote: '',
  onOpenCloud() {},
  onBootstrap: async () => {},
  onOpenImport() {},
  onNotice() {},
  onError() {},
}))
assert.match(onboardOpenHtml, /onboardTitle/)
const onboardClosedHtml = renderToStaticMarkup(React.createElement(OnboardingStrip, {
  t,
  serviceOnline: true,
  workflowCount: 1,
  bootstrapNote: '',
  onOpenCloud() {},
  onBootstrap: async () => {},
  onOpenImport() {},
  onNotice() {},
  onError() {},
}))
assert.equal(onboardClosedHtml, '', '就绪后应返回空标记且无 Hooks 错误')

// WorkflowRow 在 workflowBundleCap=false + runninghubMode=true 时正确降级并渲染云端映射区
const rhRowHtml = renderToStaticMarkup(React.createElement(WorkflowRow, {
  item: {
    workflowId: 'rh-demo',
    title: 'RH Demo',
    description: 'test',
    model: 'cloud',
    modelKind: 'cloud',
    otherModels: [],
    inputKinds: ['string'],
    inputCount: 1,
    basicCount: 1,
    outputs: [{ kind: 'image', count: 1 }],
    nodes: 3,
    workflowHash: 'hash1',
    presets: [],
    cloud: { provider: 'runninghub', webappId: '123456' },
  },
  t,
  saving: false,
  audit: null,
  open: true,
  detail: undefined,
  workflowBundleCap: false,
  runninghubMode: true,
  onToggleOpen() {},
  onEnabled: async () => {},
  onSave: async () => {},
  onRemovePreset: async () => {},
  onSendToChat: async () => {},
  onRemove: async () => {},
}))
assert.match(rhRowHtml, /cloudWorkflowRhTitle/)
assert.match(rhRowHtml, /cloudBundleDisabledTip/)
