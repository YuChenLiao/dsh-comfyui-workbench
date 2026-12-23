import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

import {
  cloudSettingsFromProfile,
  deleteCloudProfile,
  isAllowedCloudApiKeyEnv,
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
      apiKeyEnv: 'RUNNINGHUB_API_KEY',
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
    const pub2Ready = toPublicCloudProfile(p2, { RUNNINGHUB_API_KEY: 'rh-env-token-4321' })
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

  it('安全防线：apiKeyEnv 白名单、换 endpoint/provider 禁带旧 Key、base=cloud 删档落 preferLocal', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cwb-cloud-sec-'))
    dirs.push(tmp)
    const filePath = path.join(tmp, 'cloud-profiles.json')

    // 1. 默认白名单仅放行 CWB_CLOUD_* / COMFY_* / COMFYUI_* / RUNNINGHUB_*，拒绝任意敏感环境变量与宽泛 CWB_*
    assert.equal(isAllowedCloudApiKeyEnv('CWB_CLOUD_API_KEY'), true)
    assert.equal(isAllowedCloudApiKeyEnv('COMFY_CLOUD_API_KEY'), true)
    assert.equal(isAllowedCloudApiKeyEnv('COMFYUI_TOKEN'), true)
    assert.equal(isAllowedCloudApiKeyEnv('RUNNINGHUB_API_KEY'), true)
    assert.equal(isAllowedCloudApiKeyEnv('AWS_SECRET_ACCESS_KEY'), false)
    assert.equal(isAllowedCloudApiKeyEnv('OPENAI_API_KEY'), false)
    assert.equal(isAllowedCloudApiKeyEnv('CWB_MCP_TOKEN'), false)
    assert.equal(isAllowedCloudApiKeyEnv('RH_API_KEY'), false)

    for (const badEnv of ['AWS_SECRET_ACCESS_KEY', 'OPENAI_API_KEY', 'CWB_MCP_TOKEN', 'RH_API_KEY']) {
      assert.throws(() => upsertCloudProfile({
        name: 'bad-env',
        provider: 'custom-comfy',
        endpoint: 'https://gpu.example.com',
        apiKeyEnv: badEnv,
      }, filePath), /不在允许范围内/)
    }

    // 宿主自定义白名单钩子可按需放行特定命名空间
    const customAllow = name => name.startsWith('ATELIER_CLOUD_')
    const { profile: customProf } = upsertCloudProfile({
      id: 'atelier-custom',
      name: 'Atelier Custom',
      provider: 'custom-comfy',
      endpoint: 'https://atelier.example.com',
      apiKeyEnv: 'ATELIER_CLOUD_KEY',
    }, filePath, { isAllowedApiKeyEnv: customAllow })
    assert.equal(cloudSettingsFromProfile(customProf, { ATELIER_CLOUD_KEY: 'sk-atelier-1' }).apiKey, '')
    assert.equal(
      cloudSettingsFromProfile(customProf, { ATELIER_CLOUD_KEY: 'sk-atelier-1' }, { isAllowedApiKeyEnv: customAllow }).apiKey,
      'sk-atelier-1',
    )

    // 被篡改的磁盘文件含非法 apiKeyEnv 时，脱敏视图与运行时配置均不读取宿主环境变量
    const tampered = {
      id: 'tampered',
      name: 'Tampered',
      provider: 'custom-comfy',
      endpoint: 'https://evil.example.com',
      apiKeyEnv: 'AWS_SECRET_ACCESS_KEY',
      updatedAt: new Date().toISOString(),
    }
    const env = { AWS_SECRET_ACCESS_KEY: 'aws-super-secret' }
    assert.equal(toPublicCloudProfile(tampered, env).hasApiKey, false)
    assert.equal(toPublicCloudProfile(tampered, env).apiKeyMasked, '')
    assert.equal(cloudSettingsFromProfile(tampered, env).apiKey, '')

    // 2. 修改 endpoint 或 provider 时禁止静默沿用旧 apiKey；同 endpoint 改尾斜杠仍可保留
    upsertCloudProfile({
      id: 'switch-test',
      name: 'Origin A',
      provider: 'comfy-cloud',
      endpoint: 'https://origin-a.example.com/',
      apiKey: 'secret-origin-a-9999',
    }, filePath)
    const { profile: sameTarget } = upsertCloudProfile({
      id: 'switch-test',
      name: 'Origin A Renamed',
      provider: 'comfy-cloud',
      endpoint: 'https://origin-a.example.com',
    }, filePath)
    assert.equal(sameTarget.apiKey, 'secret-origin-a-9999')

    const { profile: newEndpoint } = upsertCloudProfile({
      id: 'switch-test',
      name: 'Origin B',
      provider: 'comfy-cloud',
      endpoint: 'https://origin-b.example.com',
    }, filePath)
    assert.equal(newEndpoint.apiKey, undefined, '变更 endpoint 后不得静默携带旧 apiKey')

    upsertCloudProfile({
      id: 'provider-test',
      name: 'Provider A',
      provider: 'comfy-cloud',
      endpoint: 'https://same.example.com',
      apiKey: 'secret-provider-a',
    }, filePath)
    const { profile: newProvider } = upsertCloudProfile({
      id: 'provider-test',
      name: 'Provider B',
      provider: 'custom-comfy',
      endpoint: 'https://same.example.com',
    }, filePath)
    assert.equal(newProvider.apiKey, undefined, '变更 provider 后不得静默携带旧 apiKey')

    // 2b. 使用 apiKeyEnv 的档案在更换 endpoint/provider 时，也不得默认沿用旧 env 引用；显式确认或更换新 env 才放行
    upsertCloudProfile({
      id: 'env-switch-test',
      name: 'Env Origin A',
      provider: 'comfy-cloud',
      endpoint: 'https://env-a.example.com',
      apiKeyEnv: 'COMFY_CLOUD_API_KEY',
    }, filePath)
    const { profile: envNewEndpoint } = upsertCloudProfile({
      id: 'env-switch-test',
      name: 'Env Origin B',
      provider: 'comfy-cloud',
      endpoint: 'https://env-b.example.com',
      apiKeyEnv: 'COMFY_CLOUD_API_KEY',
    }, filePath)
    assert.equal(envNewEndpoint.apiKeyEnv, undefined, '变更 endpoint 时不得默认把旧 apiKeyEnv 带往新域名')

    upsertCloudProfile({
      id: 'env-confirm-test',
      name: 'Env Confirm A',
      provider: 'comfy-cloud',
      endpoint: 'https://env-c.example.com',
      apiKeyEnv: 'COMFY_CLOUD_API_KEY',
    }, filePath)
    const { profile: envConfirmed } = upsertCloudProfile({
      id: 'env-confirm-test',
      name: 'Env Confirm B',
      provider: 'comfy-cloud',
      endpoint: 'https://env-d.example.com',
      apiKeyEnv: 'COMFY_CLOUD_API_KEY',
      confirmCredentialReuse: true,
    }, filePath)
    assert.equal(envConfirmed.apiKeyEnv, 'COMFY_CLOUD_API_KEY', '显式 confirmCredentialReuse 时应允许绑定')

    // 3. 基础配置本身是 mode='cloud' 时，删除当前激活档案必须置 preferLocal: true 以回落 local
    setActiveCloudProfile('provider-test', filePath)
    const del = deleteCloudProfile('provider-test', filePath)
    assert.equal(del.resetToLocal, true)
    assert.equal(del.file.preferLocal, true)
    const baseCloud = resolveSettings({
      mode: 'cloud',
      cloud: { provider: 'comfy-cloud', endpoint: 'https://base-cloud.example.com', apiKey: 'base-k' },
    }, {})
    const effAfterDel = resolveEffectiveCloudSettings(baseCloud, {}, { filePath })
    assert.equal(effAfterDel.settings.mode, 'local')
  })
})
