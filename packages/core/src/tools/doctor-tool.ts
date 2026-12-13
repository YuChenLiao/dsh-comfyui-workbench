import { redactSettingsForView } from '../foundation/config.js'
import type { Settings } from '../foundation/config.js'
import type { WorkbenchDriver } from '../driver/types.js'
import { asString } from './types.js'
import type { ToolSpec } from './types.js'

const VALID_BOOTSTRAP_KINDS = ['txt2img', 'img2img', 'inpaint'] as const
type BootstrapKind = (typeof VALID_BOOTSTRAP_KINDS)[number]

/**
 * `comfyui_doctor`：无 UI 环境（MCP / CLI / 独立 Node）的开箱自检、本机服务发现与一键建基础模板工具。
 */
export function doctorTool(deps: {
  driver: WorkbenchDriver
  getSettings: () => Settings
}): ToolSpec {
  return {
    name: 'comfyui_doctor',
    description:
      '工作台环境自检与开箱初始化（无 UI 宿主专用）：'
      + 'action="check"（默认）诊断当前算力模式（local/cloud）、服务连通、可用模型、模板与输出目录（密钥脱敏）；'
      + 'action="discover" 扫描本机 ComfyUI 端口（8188/8000）与安装目录（仅 local 模式）；'
      + 'action="bootstrap" 按当前可用底模自动生成开箱工作流模板。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['check', 'discover', 'bootstrap'],
          description: '执行动作：check（环境自检，默认）| discover（扫描本机 ComfyUI）| bootstrap（生成基础工作流模板）。',
        },
        refresh: {
          type: 'boolean',
          description: 'check 时是否强制刷新远端 /object_info 缓存。',
        },
        kinds: {
          type: 'array',
          items: { type: 'string', enum: [...VALID_BOOTSTRAP_KINDS] },
          description: '仅 bootstrap 时有效：指定生成哪些模板（txt2img / img2img / inpaint）。',
        },
      },
    },
    outputSchema: { type: 'object', additionalProperties: true },
    async execute(args) {
      const actionRaw = asString(args.action).trim()
      const action = actionRaw === '' ? 'check' : actionRaw
      const settings = redactSettingsForView(deps.getSettings())
      const runtimeInfo = {
        mode: deps.driver.mode,
        provider: deps.driver.mode === 'cloud' ? settings.cloud.provider : deps.driver.mode,
        baseUrl: deps.driver.nodes.baseUrl(),
        capabilities: deps.driver.capabilities,
      }

      if (action === 'check') {
        const report = await deps.driver.nodes.doctor({ refresh: args.refresh === true })
        return {
          action: 'check',
          ...runtimeInfo,
          ...report,
          ok: report.ok,
        }
      }

      if (action === 'discover') {
        if (!deps.driver.capabilities.localService) {
          return {
            ok: true,
            action: 'discover',
            ...runtimeInfo,
            probedEndpoints: [],
            installCandidates: [],
            note: '当前处于云端/非本机服务模式，跳过本机端口与安装目录扫描。',
          }
        }
        const discovered = deps.driver.nodes.discover !== undefined
          ? await deps.driver.nodes.discover()
          : { probedEndpoints: [], installCandidates: [] }
        return {
          ok: true,
          action: 'discover',
          ...runtimeInfo,
          ...(discovered !== null && typeof discovered === 'object' ? discovered as Record<string, unknown> : {}),
        }
      }

      if (action === 'bootstrap') {
        const rawKinds = Array.isArray(args.kinds)
          ? args.kinds.filter((item): item is BootstrapKind =>
            typeof item === 'string' && (VALID_BOOTSTRAP_KINDS as readonly string[]).includes(item))
          : undefined
        const boot = await deps.driver.workflows.bootstrap(
          rawKinds !== undefined && rawKinds.length > 0 ? { kinds: rawKinds } : undefined,
        )
        return {
          ok: true,
          action: 'bootstrap',
          ...runtimeInfo,
          ...boot,
        }
      }

      return {
        ok: false,
        code: 'bad_action',
        message: `不支持的 action：${action}（仅支持 check / discover / bootstrap）。`,
      }
    },
  }
}
