/**
 * 组件：模型工具 · 生图。
 *
 * 提供 workflow_list / workflow_inspect / comfyui_run 三个工具。
 * 与面板无关 —— 关掉面板，模型照样能出图。
 */
import { createToolDepsFromDriver, registerTools, TOOL_GROUPS } from '@cwb/core/tools'
import type { ToolSpec } from '@cwb/core/tools'
import { createHostToolRegistrar, onHostDispose } from '../host/adapter.js'
import { createDeliverablesPresenter } from '../host/session.js'
import { wrapToolForDsh } from '../host/tool-wrap.js'
import type { HostContext } from '../host/types.js'
import { resolveSettings } from '@cwb/core/foundation'
import { effectiveProgressStream, effectiveRunWait, readToggles } from '@cwb/core/foundation'
import { acquire, release } from '../runtime.js'

/** 组件被配置关闭时的统一提示。 */
function warnDisabled(id: string): void {
  console.warn(`[comfyui-workbench] 组件 ${id} 已按配置关闭。`)
}

export const name = 'dsh-comfyui-workbench:generate'

/** 工具需要宿主 tools 服务。 */
export const inject = ['tools', 'workspaceRegistry']

export function apply(ctx: HostContext, config: unknown): void {
  // 先看配置：被关掉的组件不该白建一份运行时（acquire 会构造客户端与监督器）。
  if (new Set(resolveSettings(config, process.env).disabledComponents).has('tool.generate')) {
    warnDisabled('tool.generate')
    return
  }

  const rt = acquire(ctx, config)

  onHostDispose(ctx, 'generate: runtime', () => release(ctx))

  const registerHost = createHostToolRegistrar(ctx, {
    label: 'generate',
    track: dispose => rt.track(dispose),
    warn: rt.warn,
    onContractError: err => rt.recordHostContractError(err, 'fatal'),
  })
  if (registerHost === undefined) {
    rt.warn('[comfyui-workbench] 拿不到 tools 服务，生图工具未注册。')
    return
  }

  const presentDeliverables = createDeliverablesPresenter(ctx, err => rt.recordHostContractError(err, 'degraded'))
  const toolDeps = createToolDepsFromDriver(rt.driver, {
    client: rt.client,
    workflowsDir: rt.flowDir,
    outputDir: rt.outputDir,
    resolveOutputDirFor: rt.resolveOutputDirFor,
    resolveSessionDirFor: rt.resolveSessionDirFor,
    timeoutMs: rt.settings.timeoutMs,
    pollIntervalMs: rt.settings.pollIntervalMs,
    runWait: () => effectiveRunWait(rt.settings, readToggles()),
    runWaitMaxMs: rt.settings.runWaitMaxMs,
    // 与面板同源：工具侧也能吃到 /ws 进度与潜空间预览（默认关，开关改完下一次提交生效）。
    progressStream: () => effectiveProgressStream(rt.settings, readToggles()),
    // 宿主没这套投影时返回 undefined，工具侧用可选链调用；若契约破坏则隔离降级并记录到 hostContractErrors。
    presentDeliverables,
    // 组件 tool.sync-wait 关掉时，三个出图工具不再暴露 wait 参数。
    syncWait: !new Set(rt.settings.disabledComponents).has('tool.sync-wait'),
    workflowSkillGate: () => rt.settings.workflowSkillGate,
    runs: rt.runs,
    index: rt.index,
    assertWritable: rt.assertWritable,
    getMaterialRegistry: () => rt.materialRegistry,
    uploadsDir: () => rt.uploadsDir,
    logger: rt.logger,
  })
  const report = registerTools(TOOL_GROUPS, toolDeps, {
    enabled: TOOL_GROUPS.filter(group => group.component === 'tool.generate').map(group => group.name),
    register: spec => registerHost(wrapToolForDsh(spec as ToolSpec, {
      resolveSessionDirFor: rt.resolveSessionDirFor,
      resolveOutputDirFor: rt.resolveOutputDirFor,
      presentDeliverables,
      logger: rt.logger,
    })),
    warn: rt.warn,
  })

  rt.tools.registered.push(...report.registered)
  rt.tools.failed.push(...report.failed)
  rt.tools.skipped.push(...report.skipped)
  for (const failure of report.failed) rt.warn(`[comfyui-workbench] 工具 ${failure.name} 未注册：${failure.message}`)
  rt.info(`[comfyui-workbench] 生图工具已注册 ${report.registered.length} 个`)
}
