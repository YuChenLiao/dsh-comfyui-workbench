import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 解析随包只读 `data/` 根目录（供 `@cwb/core`、DSH 壳与未来 MCP 壳共用）。
 *
 * 优先级：`override` > 环境变量 `CWB_DATA_DIR` > 从模块位置向上回溯包含 `data/` 的工作区根。
 */
export function resolveDataDir(override?: string, fromUrl: string = import.meta.url): string {
  const trimmed = override?.trim() ?? ''
  if (trimmed !== '') return path.resolve(trimmed)

  const env = process.env.CWB_DATA_DIR?.trim() ?? ''
  if (env !== '') return path.resolve(env)

  let dir = path.dirname(fileURLToPath(fromUrl))
  for (let i = 0; i < 10; i += 1) {
    const candidate = path.join(dir, 'data')
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      return candidate
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }

  return path.resolve(path.dirname(fileURLToPath(fromUrl)), '..', '..', '..', '..', 'data')
}
