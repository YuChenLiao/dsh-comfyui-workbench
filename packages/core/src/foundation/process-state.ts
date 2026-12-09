/**
 * 进程级跨 bundle 共享槽位（基于 `Symbol.for`）。
 *
 * 本插件为适配 DSH 宿主独立开关与热重载语义，每条 `lib/entries/*.js` 与 `lib/index.js`
 * 均独立打包内联 `@cwb/core`。普通模块级 `Map` / `Set` 在各 bundle 间互不可见，曾导致
 * 面板与工具各自持有独立的 `pending` / `collecting` / `watchers` 状态表。
 *
 * 凡需要跨 entry 共享的进程级内存状态（如进行中的运行上下文、产物收集单飞表、后台 watcher、
 * WebSocket 共享连接池），统一经由此模块按 `Symbol.for` 存取，避免各模块自行发明绕法。
 */

const PREFIX = 'dsh-comfyui-workbench:slot:'

/**
 * 读取或惰性初始化一个跨 bundle 共享的进程级槽位。
 *
 * @param name - 槽位唯一名（自动加命名空间前缀）。
 * @param init - 首次访问时的初始化工厂。
 */
export function getProcessSlot<T>(name: string, init: () => T): T {
  const key = Symbol.for(`${PREFIX}${name}`)
  const bag = globalThis as Record<PropertyKey, unknown>
  let value = bag[key] as T | undefined
  if (value === undefined) {
    value = init()
    bag[key] = value
  }
  return value
}
