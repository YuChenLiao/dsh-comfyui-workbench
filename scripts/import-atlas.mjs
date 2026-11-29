#!/usr/bin/env node
/**
 * 离线格式转换脚本：把 GladosAI/female-appearance-atlas 转为标准 `cwb-material-pack/v1`。
 *
 * 用法：
 *   node scripts/import-atlas.mjs          # 从 GitHub 拉取上游完整版并写入 data/atlas/pack.json + NOTICE.md
 *   node scripts/import-atlas.mjs --check  # 离线校验已生成的 data/atlas/pack.json 与 NOTICE.md
 *
 * 版权边界：
 * - 上游代码为 MIT，图鉴文字、翻译、描述、提示词与 AI 配图采用 CC BY-NC 4.0（仅非商业使用），
 *   六张大都会博物馆照片为 CC0。
 * - 仓库只带紧凑元数据与裁切坐标，一张图都不随包分发；图由服务端运行时按需代理 GitHub Pages WebP。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const OUT_DIR = path.join(ROOT, 'data', 'atlas')
const PACK_FILE = path.join(OUT_DIR, 'pack.json')
const NOTICE_FILE = path.join(OUT_DIR, 'NOTICE.md')

const UPSTREAM_REPO = 'GladosAI/female-appearance-atlas'
const PAGES_ORIGIN = 'https://gladosai.github.io/female-appearance-atlas'

/** 与 `src/components/panel-materials/server/atlas-pack.ts` 必须逐字一致（受 tests/arch.mjs 守卫）。 */
const SAFE_PATH = /^images\/[A-Za-z0-9._-]+\.webp$/

/**
 * 贴身 / 泳装 / 情趣 / 湿身类别白名单（与衣装库「只看常规」防社死口径对齐）。
 *
 * 注意：**绝不能直接拿上游的 `adult_only` 当成人向/NSFW 标记**！
 * 上游 `adult_only: true`（2164 条）表示的是「仅限成年角色、禁止未成年年龄语境」（连西装、
 * 耳机、正常体态动作、85 岁高龄日常穿搭都标了它），不是内容露骨/敏感标记。
 */
const MATURE_CATEGORIES = new Set([
  'intimate_costumes', // 情趣主题装扮 (64)
  'swimwear', // 泳装与海滩服装 (38)
  'underwear', // 内衣与贴身内搭 (32)
  'runway_lingerie', // 维密风格秀场装扮 (16)
  'towel_wraps', // 浴巾裹身 (16)
  'wet_outfits', // 湿水衣物与内搭 (16)
])

/** 将 9 大领域 + 类别映射到统一 MaterialRole。 */
function roleOf(domain, category) {
  if (domain === 'art_styles') return 'style'
  if (domain === 'everyday' || domain === 'role_costumes') return 'costume'
  if (domain === 'body_design') {
    if (/pose|action|motion|gesture|prop|hold/i.test(category)) return 'pose'
    return 'detail'
  }
  if (category.includes('scene')) return 'scene'
  return 'detail'
}

/** 将上游 visual 转为统一 MaterialMedia（.png → .webp）。 */
function toMedia(visual, slot, label) {
  if (!visual || typeof visual.image !== 'string') return undefined
  const webp = visual.image.replace(/\.png$/i, '.webp')
  assert.ok(SAFE_PATH.test(webp), `不合规的图鉴图片路径：${webp}（原始：${visual.image}）`)

  let crop
  if (visual.crop && typeof visual.crop === 'object') {
    const c = visual.crop
    crop = {
      kind: 'rect',
      x: Math.round(Number(c.x) || 0),
      y: Math.round(Number(c.y) || 0),
      w: Math.max(1, Math.round(Number(c.width) || 1)),
      h: Math.max(1, Math.round(Number(c.height) || 1)),
      sheetW: Math.max(1, Math.round(Number(c.sheet_width) || 1)),
      sheetH: Math.max(1, Math.round(Number(c.sheet_height) || 1)),
    }
  } else {
    crop = {
      kind: 'grid',
      col: Math.max(0, Math.round(Number(visual.column) || 0)),
      row: Math.max(0, Math.round(Number(visual.row) || 0)),
      cols: Math.max(1, Math.round(Number(visual.columns) || 1)),
      rows: Math.max(1, Math.round(Number(visual.rows) || 1)),
    }
  }

  const aspect = typeof visual.aspect === 'number' && Number.isFinite(visual.aspect) && visual.aspect > 0
    ? Math.round(visual.aspect * 1000) / 1000
    : undefined

  return {
    slot,
    label,
    thumb: webp,
    full: webp,
    ...(aspect === undefined ? {} : { aspect }),
    crop,
  }
}

function buildNotice({ version, commit, entryCount, categoryCount, collectionCount, sheetCount }) {
  return `# 女性之美 / Female Appearance Atlas（元数据声明）

- **上游项目**：https://github.com/${UPSTREAM_REPO}
- **在线图鉴**：${PAGES_ORIGIN}/
- **锁定版本**：内容版 \`v${version}\`（commit \`${commit}\`）
- **转换规模**：${entryCount} 个配图词条 / ${categoryCount} 个类别 / ${collectionCount} 套系统角色组合卡 / ${sheetCount} 张 WebP 拼图板

## 许可与使用边界

- 上游程序代码采用 **MIT**；
- 上游项目有权授权的**图鉴词条名称、中文简介、设计要点、分类编排、组合卡与 AI 配图**采用 **CC BY-NC 4.0（署名—非商业性使用 4.0 国际）**，仅限非商业使用，使用时需合理署名并保留许可链接（见上游 \`CONTENT-LICENSE\` 与 \`LICENSE-SCOPE.md\`）；
- 六张大都会博物馆馆藏照片保留 **Met Open Access / CC0-1.0** 第三方例外状态（见上游 \`THIRD_PARTY_NOTICES.md\`）。

## 本仓库分发方式

- **本仓库只包含精简转换后的元数据与裁切坐标（\`pack.json\`），不包含任何一张图片文件**；
- 面板浏览与取图时由服务端代理按需从 \`${PAGES_ORIGIN}\` 拉取 WebP 图板并缓存于本机插件数据目录；
- 署名参考：「女性之美 / 女性角色外观图鉴及对应贡献者」（https://github.com/${UPSTREAM_REPO}，CC BY-NC 4.0）。
`
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'dsh-comfyui-workbench-importer', Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} 拉取失败：${url}`)
  return res.json()
}

async function runImport() {
  const repo = await fetchJson(`https://api.github.com/repos/${UPSTREAM_REPO}`)
  const branch = repo.default_branch || 'main'
  const ref = await fetchJson(`https://api.github.com/repos/${UPSTREAM_REPO}/commits/${branch}`)
  const commit = ref.sha
  assert.match(commit, /^[0-9a-f]{40}$/, `无效 commit SHA：${commit}`)

  const rawBase = `https://raw.githubusercontent.com/${UPSTREAM_REPO}/${commit}`
  console.log(`[atlas] 拉取 ${UPSTREAM_REPO} @ ${commit.slice(0, 12)} …`)

  const [catalog, nav, combinations] = await Promise.all([
    fetchJson(`${rawBase}/data/catalog.json`),
    fetchJson(`${rawBase}/data/navigation.json`),
    fetchJson(`${rawBase}/data/combinations.json`),
  ])

  // 建立 category -> { domain, domainName, categoryName } 映射
  const catMeta = new Map()
  const catLabels = nav.category_labels || {}
  for (const group of nav.groups || []) {
    for (const catId of group.categories || []) {
      catMeta.set(catId, {
        domain: group.id,
        domainName: group.name,
        categoryName: catLabels[catId] || catId,
      })
    }
  }
  for (const cat of catalog.categories || []) {
    if (!catMeta.has(cat.id)) {
      catMeta.set(cat.id, { domain: 'other', domainName: '其它', categoryName: cat.name || cat.id })
    } else if (cat.name) {
      catMeta.get(cat.id).categoryName = cat.name
    }
  }

  const seenIds = new Set()
  const sheets = new Set()
  const entries = []

  for (const raw of catalog.entries || []) {
    assert.ok(typeof raw.id === 'string' && raw.id !== '', '词条缺少 id')
    assert.ok(!seenIds.has(raw.id), `重复词条 id：${raw.id}`)
    seenIds.add(raw.id)

    const meta = catMeta.get(raw.category) || {
      domain: 'other',
      domainName: '其它',
      categoryName: raw.category_name || raw.category || '未分类',
    }
    const categoryName = raw.category_name || meta.categoryName

    const media = []
    const main = toMedia(raw.visual, 'main', raw.fullbody_visual ? '近景' : '主图')
    if (main) {
      media.push(main)
      sheets.add(main.full)
    }
    const wearing = toMedia(raw.wearing_visual, 'wearing', '上身效果')
    if (wearing) {
      media.push(wearing)
      sheets.add(wearing.full)
    }
    const fullbody = toMedia(raw.fullbody_visual, 'fullbody', '全身示意')
    if (fullbody) {
      media.push(fullbody)
      sheets.add(fullbody.full)
    }

    const tags = [...new Set([
      ...(Array.isArray(raw.aliases) ? raw.aliases : []),
      ...(Array.isArray(raw.styles) ? raw.styles : []),
    ].filter(s => typeof s === 'string' && s.trim() !== '').map(s => s.trim()))]

    const extra = {}
    if (typeof raw.design_tip === 'string' && raw.design_tip.trim() !== '') extra.designTip = raw.design_tip.trim()
    if (meta.domain !== 'other') extra.domain = meta.domain
    if (typeof raw.category === 'string' && raw.category !== '') extra.category = raw.category
    if (Array.isArray(raw.styles) && raw.styles.length > 0) extra.styles = raw.styles

    entries.push({
      id: raw.id,
      role: roleOf(meta.domain, raw.category || ''),
      name: String(raw.name || '').trim(),
      ...(typeof raw.en === 'string' && raw.en.trim() !== '' ? { en: raw.en.trim() } : {}),
      ...(typeof raw.dimension === 'string' && raw.dimension.trim() !== '' && raw.dimension.trim() !== categoryName
        ? { subtitle: raw.dimension.trim() }
        : {}),
      ...(typeof raw.description === 'string' && raw.description.trim() !== ''
        ? { description: raw.description.trim() }
        : {}),
      taxonomy: [meta.domainName, categoryName],
      tags,
      ...(typeof raw.en === 'string' && raw.en.trim() !== '' ? { prompt: raw.en.trim() } : {}),
      ...(MATURE_CATEGORIES.has(raw.category || '') ? { adult: true } : {}),
      media,
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
    })
  }

  // 转换 246 套系统角色组合卡
  const combSource = Array.isArray(combinations) ? combinations : (combinations.combinations || catalog.combinations || [])
  const collections = []
  let combSeq = 0
  for (const col of combSource) {
    if (!col || !Array.isArray(col.entry_ids) || col.entry_ids.length === 0) continue
    const validRefs = col.entry_ids.filter(id => seenIds.has(id)).map(id => `atlas:${id}`)
    if (validRefs.length === 0) continue
    combSeq += 1
    const enTerms = col.entry_ids
      .map(id => entries.find(e => e.id === id)?.en)
      .filter(Boolean)
    collections.push({
      id: typeof col.id === 'string' && col.id.trim() !== '' ? col.id.trim() : `comb_${String(combSeq).padStart(3, '0')}`,
      name: String(col.name || `角色搭配 #${combSeq}`).trim(),
      ...(typeof col.description === 'string' && col.description.trim() !== '' ? { description: col.description.trim() } : {}),
      ...(typeof col.palette === 'string' && col.palette.trim() !== '' ? { palette: col.palette.trim() } : {}),
      refs: validRefs,
      ...(enTerms.length > 0 ? { prompt: enTerms.join(', ') } : {}),
    })
  }

  const version = String(catalog.meta?.version || '80.0')
  const pack = {
    schema: 'cwb-material-pack/v1',
    id: 'atlas',
    name: '外观图鉴',
    version,
    kind: 'remote',
    writable: false,
    defaultRole: 'detail',
    origin: PAGES_ORIGIN,
    commit,
    license: 'CC BY-NC 4.0（代码 MIT；6 张 Met 照片 CC0）',
    attribution: '女性之美 / 女性角色外观图鉴及对应贡献者（GladosAI/female-appearance-atlas，CC BY-NC 4.0）',
    source: `https://github.com/${UPSTREAM_REPO}`,
    entries,
    collections,
  }

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const json = JSON.stringify(pack)
  fs.writeFileSync(PACK_FILE, json, 'utf8')
  fs.writeFileSync(NOTICE_FILE, buildNotice({
    version,
    commit,
    entryCount: entries.length,
    categoryCount: (catalog.categories || []).length,
    collectionCount: collections.length,
    sheetCount: sheets.size,
  }), 'utf8')

  console.log(`[atlas] 完成：${entries.length} 词条 / ${collections.length} 组合卡 / ${sheets.size} 图板，pack.json ${(json.length / 1024 / 1024).toFixed(2)} MB`)
  runCheck()
}

function runCheck() {
  assert.ok(fs.existsSync(PACK_FILE), `缺少 ${PACK_FILE}（先跑 npm run atlas:import）`)
  assert.ok(fs.existsSync(NOTICE_FILE), `缺少 ${NOTICE_FILE}`)
  const pack = JSON.parse(fs.readFileSync(PACK_FILE, 'utf8'))
  assert.equal(pack.schema, 'cwb-material-pack/v1')
  assert.equal(pack.id, 'atlas')
  assert.match(pack.commit, /^[0-9a-f]{40}$/)
  assert.ok(Array.isArray(pack.entries) && pack.entries.length >= 7000, `词条数异常：${pack.entries?.length}`)

  const ids = new Set()
  let withDesc = 0
  let withCrop = 0
  for (const e of pack.entries) {
    assert.ok(typeof e.id === 'string' && !ids.has(e.id), `重复或空 id：${e.id}`)
    ids.add(e.id)
    assert.ok(typeof e.name === 'string' && e.name.length > 0, `缺少名称：${e.id}`)
    assert.ok(Array.isArray(e.taxonomy) && e.taxonomy.length >= 2, `缺少两级分类：${e.id}`)
    if (typeof e.description === 'string' && e.description.length > 0) withDesc += 1
    assert.ok(Array.isArray(e.media) && e.media.length >= 1, `缺少媒体：${e.id}`)
    for (const m of e.media) {
      assert.ok(SAFE_PATH.test(m.thumb) && SAFE_PATH.test(m.full), `不合规路径：${e.id} -> ${m.full}`)
      assert.ok(m.crop && (m.crop.kind === 'rect' || m.crop.kind === 'grid'), `缺少合法裁切：${e.id}`)
      withCrop += 1
    }
  }
  assert.ok(withDesc >= 7000, `完整版应含中文简介（实际 ${withDesc}）`)
  assert.ok(Array.isArray(pack.collections) && pack.collections.length >= 200, `组合卡数量异常：${pack.collections?.length}`)
  for (const col of pack.collections) {
    for (const ref of col.refs) {
      assert.ok(ref.startsWith('atlas:') && ids.has(ref.slice(6)), `组合卡 ${col.id} 引用无效：${ref}`)
    }
  }
  const notice = fs.readFileSync(NOTICE_FILE, 'utf8')
  assert.match(notice, /CC BY-NC 4\.0/, 'NOTICE.md 必须标明 CC BY-NC 4.0')
  console.log(`[atlas:check] 通过：${pack.entries.length} 词条（含 ${withDesc} 简介 / ${withCrop} 裁切视图），${pack.collections.length} 组合卡`)
}

if (process.argv.includes('--check')) {
  runCheck()
} else {
  await runImport()
}
