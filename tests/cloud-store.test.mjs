import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

import {
  deleteCloudProfile,
  readCloudProfiles,
  resolveEffectiveCloudSettings,
  resolveSettings,
  setActiveCloudProfile,
  toPublicCloudProfile,
  upsertCloudProfile,
} from '@cwb/core/foundation'

describe('B4/B2: cloud-store 多档案存储、脱敏与自动回切', () => {
  const dirs = []

  after(() => {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true })
  })

  it('原子读写、HTTPS 校验、删除当前活跃档案自动回切 null、密钥永不外泄', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-cloud-store-'))
    dirs.push(tmp)
    const filePath = path.join(tmp, 'cloud-profiles.json')

    assert.throws(() => upsertCloudProfile({
      name: 'bad',
      provider: 'custom-comfy',
      endpoint: 'http://insecure.example.com',
    }, filePath), /https:\/\//)

    const { profile: p1 } = upsertCloudProfile({
      id: 'comfy-official',
      name: 'Comfy Cloud 官服',
      provider: 'comfy-cloud',
      endpoint: 'https://cloud.comfy.org/',
      apiKey: 'sk-comfy-secret-9876',
      apiPrefix: '/api',
      authHeader: 'X-API-Key',
      wsTokenParam: 'token',
    }, filePath)

    const { profile: p2 } = upsertCloudProfile({
      id: 'rh-prod',
      name: 'RunningHub 主力',
      provider: 'runninghub',
      endpoint: 'https://www.runninghub.cn',
      apiKeyEnv: 'RH_API_KEY',
      runninghub: { defaultAppId: 'app-1', pollIntervalMs: 1500 },
    }, filePath)

    // 编辑态 apiKey === undefined 时保留原密钥
    upsertCloudProfile({
      id: p1.id,
      name: 'Comfy Cloud 官服 v2',
      provider: 'comfy-cloud',
      endpoint: 'https://cloud.comfy.org',
    }, filePath)

    setActiveCloudProfile(p1.id, filePath)
    const store = readCloudProfiles(filePath)
    assert.equal(store.activeProfileId, p1.id)
    assert.equal(store.profiles.length, 2)
    assert.equal(store.profiles.find(p => p.id === p1.id)?.apiKey, 'sk-comfy-secret-9876')

    // 脱敏视图验证
    const pub1 = toPublicCloudProfile(store.profiles.find(p => p.id === p1.id))
    assert.equal('apiKey' in pub1, false)
    assert.equal(pub1.authMode, 'inline')
    assert.equal(pub1.hasApiKey, true)
    assert.equal(pub1.apiKeyMasked, '****9876')
    assert.equal(JSON.stringify(pub1).includes('sk-comfy-secret-9876'), false)

    const pub2Missing = toPublicCloudProfile(p2, {})
    assert.equal(pub2Missing.authMode, 'env')
    assert.equal(pub2Missing.hasApiKey, false)
    const pub2Ready = toPublicCloudProfile(p2, { RH_API_KEY: 'rh-env-token-4321' })
    assert.equal(pub2Ready.hasApiKey, true)
    assert.equal(pub2Ready.apiKeyMasked, '****4321')
    assert.equal(JSON.stringify(pub2Ready).includes('rh-env-token-4321'), false)

    // resolveEffectiveCloudSettings 自动启用激活档案
    const base = resolveSettings({}, {})
    const eff = resolveEffectiveCloudSettings(base, {}, { filePath })
    assert.equal(eff.settings.mode, 'cloud')
    assert.equal(eff.settings.cloud.provider, 'comfy-cloud')
    assert.equal(eff.settings.cloud.apiKey, 'sk-comfy-secret-9876')

    // 删除当前活跃档案自动回切 null
    const delRes = deleteCloudProfile(p1.id, filePath)
    assert.equal(delRes.deleted, true)
    assert.equal(delRes.resetToLocal, true)
    assert.equal(readCloudProfiles(filePath).activeProfileId, null)

    const effAfter = resolveEffectiveCloudSettings(base, {}, { filePath })
    assert.equal(effAfter.settings.mode, 'local')
  })
})
