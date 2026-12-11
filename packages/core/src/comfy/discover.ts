/**
 * 本机 ComfyUI 只读自动发现（零进程启停副作用）。
 *
 * 解决新手“不知道本机开在 8188 还是 Desktop 8000 / 也不知道装没装、装在哪”的冷启动卡点：
 * - 并行探测常见端口（`:8188` 标准端 / `:8000` ComfyUI Desktop + 当前配置地址），校验 `/system_stats`；
 * - 按 OS 只读扫描常见安装目录（含 `main.py` 与 `models` 目录），给出明确候选结论。
 */
import fs from 'node:fs'
import path from 'node:path'

import { homeDir } from '../foundation/paths.js'
import { gpuSummary } from './doctor.js'
import { detectInstallation, isComfySystemStats } from './supervisor.js'

export interface ProbedEndpoint {
  baseUrl: string
  label: string
  reachable: boolean
  gpuSummary?: string
}

export interface DiscoverResult {
  probedEndpoints: ProbedEndpoint[]
  recommendedBaseUrl?: string
  installDir?: string
  installCandidates: string[]
}

const DEFAULT_PROBES: ReadonlyArray<{ baseUrl: string; label: string }> = [
  { baseUrl: 'http://127.0.0.1:8188', label: '标准端口 (:8188)' },
  { baseUrl: 'http://127.0.0.1:8000', label: 'ComfyUI Desktop (:8000)' },
]

async function fetchStatsDefault(url: string, timeoutMs = 1_500): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${url}/system_stats`, { signal: controller.signal })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function osCandidateDirs(platform = process.platform): string[] {
  const home = homeDir()
  const out: string[] = []
  if (platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local')
    out.push(
      path.join(localApp, 'Programs', 'ComfyUI', 'resources', 'ComfyUI'),
      path.join(home, 'Documents', 'ComfyUI'),
      'D:\\ComfyUI',
      'C:\\ComfyUI',
    )
  } else if (platform === 'darwin') {
    out.push(
      '/Applications/ComfyUI.app/Contents/Resources/ComfyUI',
      path.join(home, 'Documents', 'ComfyUI'),
      path.join(home, 'ComfyUI'),
    )
  } else {
    out.push(
      path.join(home, 'ComfyUI'),
      '/opt/ComfyUI',
    )
  }
  return out
}

function isComfyInstallDir(dir: string): boolean {
  try {
    return fs.existsSync(path.join(dir, 'main.py')) && fs.existsSync(path.join(dir, 'models'))
  } catch {
    return false
  }
}

/** 只读探测本机运行中的 ComfyUI 端口与安装目录（严禁擅自启停进程）。 */
export async function discoverComfyInstances(options: {
  currentBaseUrl?: string
  probes?: ReadonlyArray<{ baseUrl: string; label: string }>
  fetchStats?: (url: string) => Promise<unknown>
  detectDir?: () => string | undefined
  extraCandidates?: readonly string[]
} = {}): Promise<DiscoverResult> {
  const probeList: Array<{ baseUrl: string; label: string }> = [...(options.probes ?? DEFAULT_PROBES)]
  const cur = options.currentBaseUrl?.replace(/\/+$/, '').trim()
  if (cur !== undefined && cur !== '' && !probeList.some(item => item.baseUrl === cur)) {
    probeList.unshift({ baseUrl: cur, label: `当前配置 (${cur})` })
  }

  const fetchStats = options.fetchStats ?? fetchStatsDefault
  const probedEndpoints = await Promise.all(probeList.map(async item => {
    const raw = await fetchStats(item.baseUrl).catch(() => null)
    const reachable = isComfySystemStats(raw)
    const gpu = reachable ? gpuSummary(raw) : undefined
    return {
      baseUrl: item.baseUrl,
      label: item.label,
      reachable,
      ...(gpu === undefined ? {} : { gpuSummary: `${gpu.name} · ${gpu.vramGb} GB` }),
    }
  }))

  const detected = (options.detectDir ?? detectInstallation)()
  const candidatesSet = new Set<string>()
  if (detected !== undefined) candidatesSet.add(detected)
  for (const dir of [...(options.extraCandidates ?? []), ...osCandidateDirs()]) {
    if (isComfyInstallDir(dir)) candidatesSet.add(dir)
  }
  const installCandidates = [...candidatesSet]
  const recommendedBaseUrl = probedEndpoints.find(item => item.reachable)?.baseUrl

  return {
    probedEndpoints,
    ...(recommendedBaseUrl === undefined ? {} : { recommendedBaseUrl }),
    ...(installCandidates[0] === undefined ? {} : { installDir: installCandidates[0] }),
    installCandidates,
  }
}
