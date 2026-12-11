import { discoverComfyInstances } from '@cwb/core/comfy'
import type { ComfySupervisor } from '@cwb/core/comfy'
import { sendJson } from '../../../http/respond.js'

/**
 * `GET /comfyui-workbench/api/service`：服务状态。
 *
 * 暴露 state / managed / pid / installDir / detail，用于排障：
 * 用户看到的"连不上"到底是没装、没拉起、还是拉起来但没就绪。
 *
 * @param supervisor - 服务托管实例。
 */
export function handleServiceStatus(
  supervisor: ComfySupervisor,
  _url: URL,
  res: import('node:http').ServerResponse,
): void {
  sendJson(res, 200, { ok: true, service: supervisor.status() })
}

/**
 * `POST /comfyui-workbench/api/service/start`：非阻塞触发拉起 ComfyUI。
 *
 * 与终端的 `?action=start` 同一效果，但挂在 `panel.workflow` 侧，
 * 避免关掉终端面板后工作流控制条与输入框状态点找不到启动入口。
 */
export function handleServiceStart(
  supervisor: ComfySupervisor,
  _url: URL,
  res: import('node:http').ServerResponse,
): void {
  void supervisor.ensureReady().catch(() => { /* 启动失败原因由 supervisor.status().detail 反映 */ })
  sendJson(res, 200, {
    ok: true,
    started: true,
    service: supervisor.status(),
  })
}

/**
 * `POST /comfyui-workbench/api/service/stop`：停掉自己拉起的进程。
 *
 * 外部实例不会被停 —— 这是托管的基本边界，接口也不给它开后门。
 */
export function handleServiceStop(
  supervisor: ComfySupervisor,
  _url: URL,
  res: import('node:http').ServerResponse,
): void {
  const stopped = supervisor.stop()
  sendJson(res, 200, {
    ok: true,
    stopped,
    service: supervisor.status(),
    ...(stopped ? {} : { message: '没有本插件拉起的进程，未停止任何东西。' }),
  })
}

/** `POST /comfyui-workbench/api/service/discover`：只读探测本机 ComfyUI 端口与安装位置。 */
export async function handleServiceDiscover(
  supervisor: ComfySupervisor,
  _url: URL,
  res: import('node:http').ServerResponse,
): Promise<void> {
  const found = await discoverComfyInstances({ currentBaseUrl: supervisor.status().baseUrl })
  sendJson(res, 200, { ok: true, ...found })
}
