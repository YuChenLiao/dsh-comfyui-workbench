import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tseslint from 'typescript-eslint'
import { ALLOWED_DSH_EXTERNAL, CORE_ALLOWED, isAllowedMcpExternal, SHELL_ASSEMBLY, unitOf } from './scripts/arch-boundaries.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))

function normalize(filePath) {
  return path.relative(root, filePath).split(path.sep).join('/')
}

/** 本地轻量插件：把 Monorepo 模块分层、core 纯净度与零依赖门禁前移到 IDE 实时报错。 */
const workbenchPlugin = {
  rules: {
    'module-boundaries': {
      meta: {
        type: 'problem',
        docs: {
          description: '强制执行 @cwb/core 单向分层与纯净度、前后端隔离、外壳隔离与运行时零外部包依赖',
        },
        schema: [],
      },
      create(context) {
        const filename = context.filename
        if (!filename || filename === '<input>') return {}
        const rel = normalize(filename)
        const from = unitOf(rel)
        if (from === null) return {}

        function checkTarget(node, target) {
          if (typeof target !== 'string' || target.length === 0) return
          if (target.startsWith('node:')) return

          const inCore = from.startsWith('core/')
          const inMcp = from.startsWith('mcp/')
          if (!target.startsWith('.')) {
            if (!inCore && (target === '@cwb/core' || target.startsWith('@cwb/core/'))) return
            if (!inCore && !inMcp && ALLOWED_DSH_EXTERNAL.has(target)) return
            if (inMcp && isAllowedMcpExternal(target)) return
            context.report({
              node,
              message: inCore
                ? `@cwb/core 禁止引入外部包或工作区包 "${target}"（仅允许 node:* 内置模块）`
                : inMcp
                  ? `packages/mcp 仅允许依赖 @cwb/core 与 @modelcontextprotocol/sdk，禁止引入 "${target}"`
                  : `禁止引入外部包 "${target}"（运行时必须零外部依赖；核心能力请导入 @cwb/core，宿主能力请通过 dsh/host 或 client/host 声明）`,
            })
            return
          }

          const resolved = path.resolve(path.dirname(filename), target)
          const to = unitOf(normalize(resolved))
          if (to === null || to === from) return

          if (inCore && (to.startsWith('dsh/') || to.startsWith('mcp/'))) {
            context.report({
              node,
              message: `违反核心纯净度：${from} 不允许反向依赖适配层 ${to}`,
            })
            return
          }

          if (inMcp && to.startsWith('dsh/')) {
            context.report({
              node,
              message: `违反外壳隔离：${from}（MCP 壳）不允许依赖 DSH 适配层 ${to}`,
            })
            return
          }

          if (!inCore && !inMcp && to.startsWith('mcp/')) {
            context.report({
              node,
              message: `违反外壳隔离：${from}（DSH 壳）不允许依赖 MCP 适配层 ${to}`,
            })
            return
          }

          if (inCore && from !== 'core/root' && to.startsWith('core/')) {
            const allowed = CORE_ALLOWED[from] ?? []
            if (!allowed.includes(to)) {
              context.report({
                node,
                message: `违反 @cwb/core 单向分层：${from} 不允许依赖 ${to}`,
              })
            }
            return
          }

          if (from.includes('/server') && (to.includes('/client') || to === 'dsh/client')) {
            context.report({
              node,
              message: `违反前后端隔离：后端单元（${from}）不允许依赖前端单元（${to}）`,
            })
            return
          }

          if (from === 'dsh/client' && to.startsWith('dsh/components/') && !SHELL_ASSEMBLY.has(rel)) {
            context.report({
              node,
              message: `违反外壳隔离：公共外壳模块（含 client/host）不允许依赖具体组件 ${to}（仅 SHELL_ASSEMBLY 允许装配）`,
            })
          }
        }

        return {
          ImportDeclaration(node) {
            checkTarget(node.source, node.source.value)
          },
          ExportNamedDeclaration(node) {
            if (node.source) checkTarget(node.source, node.source.value)
          },
          ExportAllDeclaration(node) {
            if (node.source) checkTarget(node.source, node.source.value)
          },
          ImportExpression(node) {
            if (node.source?.type === 'Literal' && typeof node.source.value === 'string') {
              checkTarget(node.source, node.source.value)
            }
          },
        }
      },
    },
    'max-lines-hard': {
      meta: {
        type: 'problem',
        docs: {
          description: '强制单文件不超过 800 行硬性上限',
        },
        schema: [
          {
            type: 'object',
            properties: { max: { type: 'integer', minimum: 1 } },
            additionalProperties: false,
          },
        ],
      },
      create(context) {
        const max = context.options[0]?.max ?? 800
        return {
          Program(node) {
            const count = context.sourceCode.lines.length
            if (count > max) {
              context.report({
                node,
                loc: { line: max + 1, column: 0 },
                message: `文件共 ${count} 行，已超过硬性上限 ${max} 行，请按正交职责拆出深模块。`,
              })
            }
          },
        }
      },
    },
  },
}

const HOST_COUPLING_RULES = [
  {
    selector: 'CallExpression[callee.type="MemberExpression"][callee.object.name="ctx"][callee.property.name="get"]',
    message: '禁止直接调用 ctx.get()，应收口到 packages/dsh/src/host/adapter.ts 或 client/host/。',
  },
  {
    selector: 'CallExpression[callee.type="MemberExpression"][callee.object.name="ctx"][callee.property.name="effect"]',
    message: '禁止直接调用 ctx.effect()，请改用 packages/dsh/src/host/adapter.ts 的 onHostDispose / mountHostRoutes。',
  },
  {
    selector: 'CallExpression[callee.type="MemberExpression"][callee.object.name="slots"][callee.property.name=/^(register|inject)$/]',
    message: '禁止直接调用 slots.register() / slots.inject()，请改用 packages/dsh/src/client/host/slots.ts。',
  },
  {
    selector: 'Identifier[name="betterSidebar"]',
    message: '禁止直接引用 betterSidebar，请收口到 packages/dsh/src/client/host/slots.ts。',
  },
  {
    selector: 'Literal[value="betterSidebar"]',
    message: '禁止硬编码 "betterSidebar" 服务名，请收口到 packages/dsh/src/client/host/slots.ts。',
  },
  {
    selector: 'Literal[value="plugin:dsh-comfyui-workbench"]',
    message: '禁止硬编码 "plugin:dsh-comfyui-workbench"，请复用 packages/dsh/src/host/session.ts 的 NOTICE_SOURCE_KIND / deliverSessionNotice。',
  },
  {
    selector: 'TemplateElement[value.raw="plugin:dsh-comfyui-workbench"]',
    message: '禁止硬编码 "plugin:dsh-comfyui-workbench"，请复用 packages/dsh/src/host/session.ts 的 NOTICE_SOURCE_KIND / deliverSessionNotice。',
  },
  {
    selector: 'CallExpression[callee.type="MemberExpression"][callee.property.name="followup"]',
    message: '禁止直接调用 .followup() 投递会话通知，请改用 packages/dsh/src/host/session.ts 的 deliverSessionNotice。',
  },
]

export default [
  {
    ignores: ['lib/**', 'packages/*/dist/**', 'node_modules/**', 'docs/**', 'data/**', 'comfyui-output/**'],
  },
  // 1. 全量 packages/{core,dsh,mcp}/src 源码：模块依赖边界 + 零外部依赖
  {
    files: ['packages/core/src/**/*.{ts,tsx}', 'packages/dsh/src/**/*.{ts,tsx}', 'packages/mcp/src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      workbench: workbenchPlugin,
    },
    rules: {
      'workbench/module-boundaries': 'error',
      'workbench/max-lines-hard': ['error', { max: 800 }],
      'max-lines': ['warn', { max: 500, skipBlankLines: false, skipComments: false }],
    },
  },
  // 2. 宿主双向契约隔离：@cwb/core + @cwb/mcp + DSH 非适配层源码均禁止直调 DSH 原始宿主 API
  {
    files: [
      'packages/core/src/**/*.{ts,tsx}',
      'packages/mcp/src/**/*.{ts,tsx}',
      'packages/dsh/src/index.ts',
      'packages/dsh/src/entries/**/*.{ts,tsx}',
      'packages/dsh/src/components/**/*.{ts,tsx}',
      'packages/dsh/src/client/**/*.{ts,tsx}',
    ],
    ignores: ['packages/dsh/src/client/host/**'],
    rules: {
      'no-restricted-syntax': ['error', ...HOST_COUPLING_RULES],
    },
  },
]
