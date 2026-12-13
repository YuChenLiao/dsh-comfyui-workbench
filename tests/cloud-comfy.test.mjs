import assert from 'node:assert/strict'
import http from 'node:http'
import { after, describe, it } from 'node:test'

import { ComfyClient, watchProgress } from '@cwb/core/comfy'
import { redactSettingsForView, resolveSettings } from '@cwb/core/foundation'

function startServer(handler) {
  return new Promise(resolve => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: addr.port, url: `http://127.0.0.1:${addr.port}` })
    })
  })
}

describe('B0: Settings.cloud & ComfyClient 云端原生协议增强', () => {
  const servers = []

  after(async () => {
    await Promise.all(servers.map(s => new Promise(res => s.close(res))))
  })

  it('resolveSettings 支持 cloud.*、环境变量覆盖、HTTPS 校验与脱敏视图', () => {
    const fromEnv = resolveSettings({}, {
      CWB_MODE: 'cloud',
      CWB_CLOUD_PROVIDER: 'comfy-cloud',
      CWB_CLOUD_ENDPOINT: 'https://cloud.comfy.org/',
      CWB_CLOUD_API_KEY: 'sk-test-12345678',
      CWB_CLOUD_API_PREFIX: 'api/',
    })
    assert.equal(fromEnv.mode, 'cloud')
    assert.equal(fromEnv.cloud.provider, 'comfy-cloud')
    assert.equal(fromEnv.cloud.endpoint, 'https://cloud.comfy.org')
    assert.equal(fromEnv.cloud.apiKey, 'sk-test-12345678')
    assert.equal(fromEnv.cloud.apiPrefix, '/api')

    const rejectedHttp = resolveSettings({
      mode: 'cloud',
      cloud: { provider: 'custom-comfy', endpoint: 'http://evil.example.com:8188' },
    }, {})
    assert.equal(rejectedHttp.cloud.endpoint, '')

    const allowedLoopback = resolveSettings({
      mode: 'cloud',
      cloud: { provider: 'custom-comfy', endpoint: 'http://127.0.0.1:8188/' },
    }, {})
    assert.equal(allowedLoopback.cloud.endpoint, 'http://127.0.0.1:8188')

    const redacted = redactSettingsForView({
      ...fromEnv,
      headers: { Authorization: 'Bearer super-secret' },
    })
    const serialized = JSON.stringify(redacted)
    assert.equal(serialized.includes('sk-test-12345678'), false)
    assert.equal(serialized.includes('super-secret'), false)
    assert.equal(redacted.cloud.hasApiKey, true)
    assert.equal(redacted.cloud.apiKeyMasked, '****5678')
    assert.equal(redacted.headers.Authorization, '[redacted]')
  })

  it('/view 跨 origin 302 剥离鉴权头；同 origin 302 保留鉴权头', async () => {
    const cdnSeenHeaders = []
    const cdn = await startServer((req, res) => {
      cdnSeenHeaders.push(req.headers)
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(Buffer.from('png-from-cdn'))
    })
    servers.push(cdn.server)

    const apiSeenHeaders = []
    const api = await startServer((req, res) => {
      apiSeenHeaders.push({ url: req.url, headers: req.headers })
      if (req.url?.startsWith('/api/view') && req.url.includes('filename=cross.png')) {
        res.writeHead(302, { Location: `${cdn.url}/signed/output.png?sig=ok` })
        res.end()
        return
      }
      if (req.url?.startsWith('/api/view') && req.url.includes('filename=same.png')) {
        res.writeHead(302, { Location: '/api/blob/same.png' })
        res.end()
        return
      }
      if (req.url === '/api/blob/same.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(Buffer.from('png-same-origin'))
        return
      }
      res.writeHead(404)
      res.end()
    })
    servers.push(api.server)

    const client = new ComfyClient({
      baseUrl: api.url,
      apiPrefix: '/api',
      headers: {
        'X-API-Key': 'cloud-secret-key',
        Authorization: 'Bearer cloud-bearer',
        'X-Custom-Token': 'custom-secret',
        'X-Trace-Id': 'trace-1',
      },
      authHeaders: ['X-Custom-Token'],
    })

    const crossBuf = await client.view({ filename: 'cross.png' })
    assert.equal(crossBuf.toString(), 'png-from-cdn')
    assert.equal(cdnSeenHeaders.length, 1)
    assert.equal(cdnSeenHeaders[0]['x-api-key'], undefined)
    assert.equal(cdnSeenHeaders[0].authorization, undefined)
    assert.equal(cdnSeenHeaders[0]['x-custom-token'], undefined)
    assert.equal(cdnSeenHeaders[0]['x-trace-id'], 'trace-1')

    const sameBuf = await client.view({ filename: 'same.png' })
    assert.equal(sameBuf.toString(), 'png-same-origin')
    const blobReq = apiSeenHeaders.find(item => item.url === '/api/blob/same.png')
    assert.ok(blobReq)
    assert.equal(blobReq.headers['x-api-key'], 'cloud-secret-key')
    assert.equal(blobReq.headers.authorization, 'Bearer cloud-bearer')
    assert.equal(blobReq.headers['x-custom-token'], 'custom-secret')
  })

  it('history() 在云端模式下支持 /history_v2 与 /api/jobs 兜底；本地模式零额外请求', async () => {
    const requestedUrls = []
    const srv = await startServer((req, res) => {
      requestedUrls.push(req.url)
      if (req.url === '/api/history_v2/job-v2') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          status: { status_str: 'success', completed: true },
          outputs: { '9': { images: [{ filename: 'v2.png', subfolder: '', type: 'output' }] } },
        }))
        return
      }
      if (req.url === '/api/jobs/job-cloud') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          id: 'job-cloud',
          status: 'completed',
          outputs: { '9': { images: [{ filename: 'job.png', subfolder: '', type: 'output' }] } },
        }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    servers.push(srv.server)

    const cloudClient = new ComfyClient({
      baseUrl: srv.url,
      apiPrefix: '/api',
      cloudCompat: true,
    })
    const v2 = await cloudClient.history('job-v2')
    assert.equal(v2?.status?.completed, true)
    assert.equal(v2?.outputs?.['9']?.images?.[0]?.filename, 'v2.png')

    const job = await cloudClient.history('job-cloud')
    assert.equal(job?.status?.completed, true)
    assert.equal(job?.outputs?.['9']?.images?.[0]?.filename, 'job.png')
    assert.equal(requestedUrls.some(u => u?.includes('/api/api/jobs')), false)

    requestedUrls.length = 0
    const localClient = new ComfyClient({ baseUrl: srv.url })
    const localMissing = await localClient.history('missing-local')
    assert.equal(localMissing, undefined)
    assert.deepEqual(requestedUrls, ['/history/missing-local'])
  })

  it('wsConnectInfo() 与 watchProgress 拼接 apiPrefix/token 且日志脱敏', async () => {
    const client = new ComfyClient({
      baseUrl: 'https://cloud.comfy.org',
      apiPrefix: '/api',
      wsTokenParam: 'token',
      wsToken: 'ws-secret-999',
    })
    const ws = client.wsConnectInfo()
    assert.ok(ws.url.startsWith('wss://cloud.comfy.org/api/ws?clientId='))
    assert.ok(ws.url.includes('token=ws-secret-999'))
    assert.ok(ws.maskedUrl.includes('token=***'))
    assert.equal(ws.maskedUrl.includes('ws-secret-999'), false)

    const logs = []
    const stop = watchProgress('http://127.0.0.1:1', 'p-token-test', () => {}, {
      apiPrefix: '/api',
      wsTokenParam: 'token',
      wsToken: 'ws-secret-999',
      connectTimeoutMs: 50,
      logger: { info: msg => logs.push(msg), warn: msg => logs.push(msg) },
    })
    await new Promise(resolve => setTimeout(resolve, 120))
    stop()
    for (const line of logs) {
      assert.equal(line.includes('ws-secret-999'), false, `WS 日志泄漏明文 token: ${line}`)
    }
  })
})
