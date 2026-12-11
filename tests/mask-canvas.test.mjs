/**
 * 单元 A3 纯函数自检（`mask-canvas.ts`）：
 * - 归一化 bbox 计算（含边界夹取与小数精度）
 * - 单调递增编号（删除某条后编号继续递增不冲突）
 * - 空画布拦截判定
 * - 圈选改图 / 空白草图回填对话文本格式（不自动发送）
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)

let captured = null
const prevWindow = globalThis.window
globalThis.window = {
  __ModuleLoader__: {
    load(spec) {
      captured = spec
    },
  },
}
try {
  await import('../lib/client.js?mask-canvas-test=' + Date.now())
} finally {
  if (prevWindow === undefined) delete globalThis.window
  else globalThis.window = prevWindow
}
assert.ok(captured, 'client.js 应当向 ModuleLoader 注册 factory')
const mod = captured.factory(require)

const {
  buildAnnotateComposerText,
  buildSketchComposerText,
  hasCanvasContent,
  nextAnnotationIndex,
  normalizeBBox,
  SKETCH_COLORS,
  SKETCH_DIMENSIONS,
} = mod.__test

test('normalizeBBox：正确计算归一化坐标并夹取越界点', () => {
  assert.deepEqual(
    normalizeBBox([{ x: 100, y: 200 }, { x: 500, y: 800 }], 1000, 1000),
    [0.1, 0.2, 0.5, 0.8],
  )
  // 反向拖拽与越界坐标都要正常排序与夹取
  assert.deepEqual(
    normalizeBBox([{ x: 900, y: -50 }, { x: 1200, y: 400 }], 1000, 1000),
    [0.9, 0, 1, 0.4],
  )
  assert.deepEqual(normalizeBBox([], 100, 100), [0, 0, 0, 0])
})

test('nextAnnotationIndex：删除旧编号后继续按最大号递增', () => {
  assert.equal(nextAnnotationIndex([]), 1)
  assert.equal(nextAnnotationIndex([{ index: 1 }, { index: 2 }]), 3)
  assert.equal(nextAnnotationIndex([{ index: 1 }, { index: 4 }]), 5)
})

test('hasCanvasContent：三模式空画布均应拦截，有笔画或圈选区域才放行', () => {
  assert.equal(hasCanvasContent({ mode: 'mask', painted: false, regionsCount: 0 }), false)
  assert.equal(hasCanvasContent({ mode: 'mask', painted: true, regionsCount: 0 }), true)
  assert.equal(hasCanvasContent({ mode: 'sketch', painted: false, regionsCount: 0 }), false)
  assert.equal(hasCanvasContent({ mode: 'sketch', painted: true, regionsCount: 0 }), true)
  assert.equal(hasCanvasContent({ mode: 'annotate', painted: false, regionsCount: 0 }), false)
  assert.equal(hasCanvasContent({ mode: 'annotate', painted: false, regionsCount: 1 }), true)
  assert.equal(hasCanvasContent({ mode: 'annotate', painted: true, regionsCount: 0 }), true)
})

test('buildAnnotateComposerText / buildSketchComposerText 与比例尺寸常数', () => {
  const text = buildAnnotateComposerText({
    basePath: 'D:/out/a.png',
    maskPath: 'D:/uploads/mask-a.png',
    regions: [
      { index: 1, bbox: [0.1, 0.2, 0.3, 0.4], note: '把右手改成比心手势' },
      { index: 2, bbox: [0.5, 0.1, 0.8, 0.3], note: '' },
    ],
    generalNote: '保持背景与光影不变',
  })
  assert.match(text, /原图路径: D:\/out\/a\.png/)
  assert.match(text, /二值蒙版: D:\/uploads\/mask-a\.png/)
  assert.match(text, /- #1 \[0\.1, 0\.2, 0\.3, 0\.4\]: 把右手改成比心手势/)
  assert.match(text, /- #2 \[0\.5, 0\.1, 0\.8, 0\.3\]/)
  assert.match(text, /修改要求: 保持背景与光影不变/)

  const sketchText = buildSketchComposerText('D:/uploads/sketch-1.png', '16:9', '夕阳海滩远景')
  assert.match(sketchText, /参考草图 \(16:9\): D:\/uploads\/sketch-1\.png/)
  assert.match(sketchText, /画面说明: 夕阳海滩远景/)
  assert.equal(SKETCH_COLORS.length, 4)
  assert.deepEqual(Object.keys(SKETCH_DIMENSIONS), ['1:1', '3:4', '4:3', '16:9'])
})
