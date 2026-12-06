/** 通用结构化日志接口（宿主无关，供 `@cwb/core` 各模块使用）。 */
export interface LoggerLike {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
  error: (...args: unknown[]) => void
  debug?: (...args: unknown[]) => void
}

