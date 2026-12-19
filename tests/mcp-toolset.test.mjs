/**
 * MCP --toolset 分档自检（full / core / lite 与 CWB_MCP_TOOLSET 环境变量）。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createStandaloneRuntime, WORKBENCH_LITE_SKILL_BODY } from '@cwb/core'
import { parseCliArgs } from '../packages/mcp/dist/cli.js'
import { createWorkbenchMcpServer } from '../packages/mcp/dist/server.js'

const cleanup = []
after(() => {
  for (const fn of cleanup.reverse()) fn()
})

test('parseCliArgs 支持 --toolset 与 CWB_MCP_TOOLSET，默认 full', () => {
  assert.equal(parseCliArgs([], {}).toolset, 'full')
  assert.equal(parseCliArgs([], { CWB_MCP_TOOLSET: 'core' }).toolset, 'core')
  assert.equal(parseCliArgs(['--toolset', 'lite'], { CWB_MCP_TOOLSET: 'core' }).toolset, 'lite')
  assert.throws(() => parseCliArgs(['--toolset', 'invalid'], {}), /不支持的 toolset/)
})

test('createWorkbenchMcpServer：full=15 / core=8 / lite=5 工具，lite 使用精简 instructions 且保留完整资源', async () => {
  const pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-mcp-ts-'))
  cleanup.push(() => fs.rmSync(pluginDir, { recursive: true, force: true }))
  const runtime = createStandaloneRuntime({
    pluginDir,
    overrides: { mode: 'local', autoStart: false, autoDetect: false },
    env: {},
  })
  cleanup.push(() => runtime.dispose())

  for (const [toolset, expectedCount] of [['full', 15], ['core', 8], ['lite', 5]]) {
    const server = createWorkbenchMcpServer(runtime, { toolset })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '1.0.0' })
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
    try {
      const { tools } = await client.listTools()
      assert.equal(tools.length, expectedCount, `toolset=${toolset} 期望 ${expectedCount} 个工具，实际 ${tools.length}`)
      const wbRes = await client.readResource({ uri: 'cwb://skill/workbench' })
      assert.ok(wbRes.contents[0].text.length > WORKBENCH_LITE_SKILL_BODY.length, 'cwb://skill/workbench 资源应始终保留完整指南')
      if (toolset === 'lite') {
        assert.equal(client.getInstructions(), WORKBENCH_LITE_SKILL_BODY)
      }
    } finally {
      await client.close()
      await server.close()
    }
  }
})
