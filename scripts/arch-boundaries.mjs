/**
 * Monorepo 架构边界单一事实来源（SSOT）。
 *
 * 由 `eslint.config.mjs`（IDE 与 pre-commit AST 门禁）与 `tests/arch.mjs`（全仓结构自检）
 * 共同导入，避免两处手抄导致分层规则漂移。
 */

/** `@cwb/core` 内部允许依赖的下层（严格有向无环图 DAG）。 */
export const CORE_ALLOWED = {
  'core/foundation': [],
  'core/search': [],
  'core/media': [],
  'core/gallery': [],
  'core/authz': ['core/foundation'],
  'core/workflow': ['core/foundation'],
  'core/materials': ['core/foundation', 'core/search'],
  'core/assets': ['core/foundation', 'core/authz', 'core/media'],
  'core/comfy': ['core/foundation', 'core/workflow'],
  'core/run': ['core/foundation', 'core/comfy', 'core/workflow', 'core/media', 'core/assets'],
  'core/driver': ['core/foundation', 'core/comfy', 'core/workflow', 'core/run', 'core/materials', 'core/authz'],
  'core/tools': ['core/foundation', 'core/comfy', 'core/workflow', 'core/materials', 'core/driver', 'core/run', 'core/assets', 'core/search'],
}

/** 外壳里唯一允许组装具体面板组件的文件。 */
export const SHELL_ASSEMBLY = new Set([
  'packages/dsh/src/client/index.tsx',
  'packages/dsh/src/client/components/Workbench.tsx',
])

/** `@cwb/dsh` 仅允许从宿主注入的 React 外部包（运行时零其他依赖）。 */
export const ALLOWED_DSH_EXTERNAL = new Set([
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime',
])

/** `comfyui-workbench-mcp` 仅允许依赖 `@modelcontextprotocol/sdk` 及其子路径。 */
export function isAllowedMcpExternal(target) {
  return target === '@modelcontextprotocol/sdk' || target.startsWith('@modelcontextprotocol/sdk/')
}

/** 源码相对路径 → 所属架构单元。 */
export function unitOf(rel) {
  const parts = rel.split('/')
  if (parts[0] !== 'packages' || parts[2] !== 'src') return null
  if (parts[1] === 'core') {
    return parts.length === 4 ? 'core/root' : `core/${parts[3]}`
  }
  if (parts[1] === 'mcp') {
    return parts.length === 4 ? 'mcp/root' : `mcp/${parts[3]}`
  }
  if (parts[1] === 'dsh') {
    if (parts[3] === 'components') {
      return parts[5] === 'server' || parts[5] === 'client'
        ? `dsh/components/${parts[4]}/${parts[5]}`
        : `dsh/components/${parts[4]}`
    }
    if (parts[3] === 'host') return 'dsh/host'
    if (parts[3] === 'client') return 'dsh/client'
    if (parts[3] === 'http') return 'dsh/http'
    return 'dsh/root'
  }
  return null
}
