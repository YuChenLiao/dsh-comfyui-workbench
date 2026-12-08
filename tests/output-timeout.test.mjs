/**
 * P2：取产物超时的语义与预算约束。
 *
 * 原来 `view()` 的超时会被 `request()` 统一包成 `comfy_unreachable`，
 * 于是"下载慢"被说成"服务连不上"，排查方向从一开始就错；而且
 * `collectArtifacts` 不受 `wait` 的 deadline 约束，一次慢下载能把整个等待拖穿。
 *
 * 这组用例钉住三件事：
 *   1. 超时 → `output_timeout`，不是 `comfy_unreachable`；
 *   2. `collectArtifacts` 的预算耗尽 → `output_timeout`，且不浪费一整次下载；
 *   3. `output_timeout` 不可重试、终态是 `failed`；`waitForRun` 把它转成 pending。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { ComfyClient } from '../lib/index.js'
import { collectArtifacts, finalStateOf, isRetryable, waitForRun } from '../lib/run.js'

const WF = {
  7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
}

const ENTRY = {
  status: { completed: true, status_str: 'success' },
  outputs: { '7': { images: [{ filename: 'big.png', subfolder: '', type: 'output' }] } },
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'outtimeout-'))
}

function contextOf(dir) {
  return {
    workflowId: 'wf',
    workflowHash: 'hash',
    outputDir: dir,
    effective: {},
    writeMetadata: false,
    submittedAt: Date.now(),
    workflow: WF,
  }
}

test('view() 超时抛 output_timeout，而不是 comfy_unreachable', async () => {
  const server = http.createServer((_req, res) => {
    // 故意拖过客户端 50ms 的上限
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(Buffer.from([1, 2, 3]))
    }, 400)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const client = new ComfyClient({ baseUrl: `http://127.0.0.1:${port}` })

  try {
    await assert.rejects(
      () => client.view({ filename: 'big.png', subfolder: '', type: 'output' }, { timeoutMs: 50 }),
      error => {
        assert.equal(error.code, 'output_timeout', `应归为 output_timeout，实际 ${error.code}`)
        assert.match(error.message, /big\.png/)
        assert.doesNotMatch(error.message, /连不上/)
        return true
      },
    )
  } finally {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
})

test('collectArtifacts：预算用完时直接判超时，不浪费一次下载', async () => {
  const dir = tmpDir()
  let viewCalls = 0
  const client = {
    baseUrl: 'http://127.0.0.1:8188',
    async view() {
      viewCalls += 1
      return Buffer.from([1])
    },
  }

  try {
    await assert.rejects(
      // 预算 0：剩余时间在开始前就已经用完
      () => collectArtifacts(client, 'p1', ENTRY, contextOf(dir), { budgetMs: 0 }),
      error => {
        assert.equal(error.code, 'output_timeout')
        return true
      },
    )
    assert.equal(viewCalls, 0, '预算用完就不该发起下载')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('output_timeout 不可重试，终态是 failed', () => {
  const error = { code: 'output_timeout', message: '取产物超时' }
  assert.equal(isRetryable(error), false, '超时重试只会把同样的等待翻倍')
  assert.equal(finalStateOf(error), 'failed', '图已生成但没取回是确定结论')
})

test('waitForRun：下载超时返回 pending，而不是把整次运行判失败', async () => {
  const dir = tmpDir()
  const client = {
    baseUrl: 'http://127.0.0.1:8188',
    async history() { return ENTRY },
    async view() {
      const error = new Error('取产物超时：big.png（等了 0 秒）')
      error.code = 'output_timeout'
      throw error
    },
  }

  try {
    const outcome = await waitForRun(client, 'p1', {
      timeoutMs: 5_000,
      pollIntervalMs: 20,
      fallback: { outputDir: dir },
    })
    assert.equal(outcome.pending, true, '应转成 pending，让调用方续查')
    assert.match(outcome.hint, /续查|output 目录/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
