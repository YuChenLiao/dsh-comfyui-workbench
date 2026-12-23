/**
 * 判断键盘事件是否处于中文/日文等输入法（IME）组合态。
 *
 * 兼容原生 `KeyboardEvent` 与 React `SyntheticEvent`（读取 `nativeEvent`），
 * 同时检查 `keyCode === 229` 以覆盖部分浏览器在组合确认瞬间 `isComposing` 提前翻假的情况。
 */
export interface KeyboardEventLike {
  isComposing?: boolean
  keyCode?: number
  nativeEvent?: {
    isComposing?: boolean
    keyCode?: number
  }
}

export function isImeComposing(event: KeyboardEventLike): boolean {
  if (event.isComposing === true || event.keyCode === 229) return true
  const native = event.nativeEvent
  if (native !== undefined && (native.isComposing === true || native.keyCode === 229)) return true
  return false
}
