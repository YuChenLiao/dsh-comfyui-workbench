import fs from 'node:fs'
import path from 'node:path'

/** 用户主目录（Windows 与 POSIX 各取其一）。 */
export function homeDir(): string {
  return process.env.USERPROFILE ?? process.env.HOME ?? ''
}

/**
 * 本插件的数据目录（`~/.dsh-comfyui-workbench`）。
 *
 * 只放"插件自己产生的东西"：工作流模板、变量声明、运行记录、索引库。
 * 产物文件不在这里 —— 它们留在用户的输出目录，插件只记指针。
 */
export function pluginDataDir(): string {
  return path.join(homeDir(), '.dsh-comfyui-workbench')
}

/** 工作流模板目录。 */
export function workflowsDir(): string {
  return path.join(pluginDataDir(), 'workflows')
}

/** 运行记录目录。 */
export function runsDir(): string {
  return path.join(pluginDataDir(), 'runs')
}

/**
 * 规范化路径：绝对、去尾分隔符、尽量解析 realpath。
 *
 * 目标路径还不存在时，向上回溯到最近存在的祖先目录做 `realpathSync.native` 再拼回尾段 ——
 * 这样在 Windows 8.3 短路径（如 `RUNNER~1` → `runneradmin`）、NTFS junction 或 macOS
 * `/var` → `/private/var` 下，对尚未创建的文件/子目录做授权校验与回收站恢复也不会失配。
 */
export function canonical(target: string): string {
  const abs = path.resolve(target)
  try {
    return fs.realpathSync.native(abs)
  } catch {
    const tail: string[] = []
    let cur = abs
    for (let depth = 0; depth < 64; depth += 1) {
      const parent = path.dirname(cur)
      if (parent === cur) return abs
      tail.push(path.basename(cur))
      cur = parent
      try {
        const realAncestor = fs.realpathSync.native(cur)
        tail.reverse()
        return path.join(realAncestor, ...tail)
      } catch {
        // 继续向上找最近存在的祖先目录
      }
    }
    return abs
  }
}

/** 确保目录存在（并发安全：mkdir recursive 本身幂等）。 */
export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

/**
 * 路径比较用的折叠。
 *
 * Windows 文件系统大小写不敏感，POSIX 敏感 —— 一律 toLowerCase 会让
 * `/data/App` 与 `/data/app` 被当成同一个目录。授权校验、根去重、缩略图缓存
 * 都必须用同一套规则，否则会出现"校验放行、实际操作的是另一个文件"。
 *
 * @param value - 原始路径。
 */
export function foldPathCase(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

/** 常见输出文件扩展名：用于拦截把文件路径误传给仅接受目录的 outputPath。 */
const OUTPUT_FILE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.avif', '.svg',
  '.mp4', '.webm', '.mov', '.mkv', '.avi',
  '.wav', '.mp3', '.flac',
  '.json', '.txt',
])

/** 检查路径最后一段是否疑似文件路径（且盘上并非已有同名目录）。 */
function assertDirectoryPath(resolved: string, raw: string): void {
  const ext = path.extname(path.basename(resolved)).toLowerCase()
  if (ext === '' || !OUTPUT_FILE_EXTENSIONS.has(ext)) return
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) return
  } catch {
    // stat 失败仍按疑似文件路径拒绝，避免误建带扩展名的目录
  }
  const suggested = path.dirname(raw.replace(/\\/g, '/'))
  const hintDir = suggested === '.' || suggested === '' ? 'comfyui-output' : suggested
  const error = new Error(
    `outputPath 只接受目录路径，不接受文件名（收到「${raw}」）。请改传目录路径，例如「${hintDir}」（文件名由工作流自动生成）。`,
  ) as Error & { code?: string }
  error.code = 'invalid_output_path'
  throw error
}

/**
 * 解析本次运行的输出目录。
 *
 * - 未传（空串 / undefined）→ 回退 `fallbackDir`（会话默认目录或全局默认）；
 * - 绝对路径 → 规范化返回；
 * - 相对路径 → 强制按会话项目根（`sessionDir`）解析；无会话根时直接抛错拒绝，
 *   杜绝落到 DSH profile `cwd` 产生双份资产；
 * - 疑似文件路径（以 `.png` / `.jpg` / `.mp4` 等扩展名结尾且非已有目录）→ 直接抛错拒绝，
 *   防止新建一层以文件名命名的目录。
 */
export function resolveOutputDir(
  rawOutputPath: unknown,
  sessionDir: string | undefined,
  fallbackDir: string,
): string {
  const raw = typeof rawOutputPath === 'string' ? rawOutputPath.trim() : ''
  if (raw === '') return fallbackDir
  if (path.isAbsolute(raw)) {
    const resolved = path.resolve(raw)
    assertDirectoryPath(resolved, raw)
    return resolved
  }
  const base = typeof sessionDir === 'string' ? sessionDir.trim() : ''
  if (base === '') {
    const error = new Error(
      `相对输出路径「${raw}」必须基于当前会话项目根目录解析，但当前没有可用的会话项目根（sessionDir）。请改传绝对路径，或在打开项目工作区的对话中使用。`,
    ) as Error & { code?: string }
    error.code = 'invalid_output_path'
    throw error
  }
  const resolved = path.resolve(base, raw)
  assertDirectoryPath(resolved, raw)
  return resolved
}

function globToRegexBody(pattern: string): string {
  return pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\0DOUBLE\0')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\0DOUBLE\0/g, '.*')
}

function normalizeSlash(value: string): string {
  const unified = foldPathCase(value).replace(/\\/g, '/')
  return unified.length > 1 ? unified.replace(/\/+$/, '') : unified
}

/**
 * 判断某个绝对路径是否命中排除规则（`excludeRoots`）。
 *
 * 支持：
 * - 路径前缀匹配（如 `C:/Users/lyc/.dsh/profiles/desktop`、`D:/QQ`）
 * - glob 通配符（如 `**\/QQ/**`、`*\/Tencent Files\/*`）
 * - 纯目录名（无分隔符，如 `QQ`，按路径段精确匹配）
 */
export function isExcludedPath(targetPath: string, patterns: readonly string[] | undefined): boolean {
  if (patterns === undefined || patterns.length === 0) return false
  const normTarget = normalizeSlash(path.resolve(targetPath))
  const normCanon = normalizeSlash(canonical(targetPath))
  const candidates = normCanon === normTarget ? [normTarget] : [normTarget, normCanon]

  for (const raw of patterns) {
    const trimmed = raw.trim()
    if (trimmed === '') continue
    const slash = trimmed.replace(/\\/g, '/').replace(/\/+$/, '')
    const folded = foldPathCase(slash)

    if (/[*?]/.test(folded)) {
      let expr: RegExp
      if (folded.startsWith('**/') && folded.endsWith('/**') && folded.length > 6) {
        const mid = folded.slice(3, -3)
        expr = new RegExp(`(?:^|/)${globToRegexBody(mid)}(?:/|$)`)
      } else if (folded.endsWith('/**') && folded.length > 3) {
        const head = folded.slice(0, -3)
        expr = new RegExp(`^${globToRegexBody(head)}(?:/.*)?$`)
      } else if (folded.startsWith('**/') && folded.length > 3) {
        const tail = folded.slice(3)
        expr = new RegExp(`(?:^|/)${globToRegexBody(tail)}(?:/.*)?$`)
      } else if (!folded.includes('/')) {
        const segRe = new RegExp(`^${globToRegexBody(folded)}$`)
        if (candidates.some(item => item.split('/').filter(Boolean).some(seg => segRe.test(seg)))) return true
        continue
      } else {
        expr = new RegExp(`^${globToRegexBody(folded)}(?:/.*)?$`)
      }
      if (candidates.some(item => expr.test(item))) return true
      continue
    }

    if (!trimmed.includes('/') && !trimmed.includes('\\') && !trimmed.includes(':') && trimmed !== '.' && trimmed !== '..') {
      const seg = foldPathCase(trimmed)
      if (candidates.some(item => item.split('/').filter(Boolean).includes(seg))) return true
      continue
    }

    const patTargets = new Set<string>([
      normalizeSlash(path.resolve(trimmed)),
      normalizeSlash(canonical(trimmed)),
    ])
    for (const pat of patTargets) {
      if (candidates.some(item => item === pat || item.startsWith(`${pat}/`))) return true
    }
  }
  return false
}
