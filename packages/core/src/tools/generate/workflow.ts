/**
 * `comfyui_workflow`：工作流这一个对象上的所有只读视角。
 *
 * **四档，靠参数决定，不靠不同的工具名**：
 *
 * | 给什么 | 得到什么 |
 * | --- | --- |
 * | `audit: true` | 全库体检：哪些模板缺节点（必然跑不起来）、哪些缺模型（会跑偏） |
 * | `workflowId` | 那套模板的输入输出面 + 节点清单 + 缺失预检 |
 * | `workflowId` + `nodeId` | 那一个节点的完整配置（含连线来源） |
 * | 都不给 | 列表（可 `q` 过滤、`inputs` 按输入类型筛、`includeDisabled` 含停用） |
 *
 * 为什么合成一个：这四档都是**同一个对象上的只读查询**，失败后的下一步也相同
 * （要么换 id、要么去启用/导入）。原来拆成 list / inspect 两个，模型得先判断
 * "我现在该调哪个"——那是个假选择。而体检本来会变成第三个工具，直接挂在这里不占位置。
 *
 * 实现分在三个文件里（list / inspect / audit），这个文件只做分派与 schema ——
 * 各自逻辑留在各自文件，方便单独测。
 *
 * **降档必须报错，不能静默**：只给 `nodeId` 不给 `workflowId` 时，如果照旧回列表，
 * 模型会以为自己看的是某个节点的配置。这类"参数给错但拿到 200"最费调试时间。
 */
import { asString } from '../types.js'
import type { ToolDeps, ToolSpec } from '../types.js'
import { auditWorkflows } from './workflow-audit.js'
import { inspectWorkflow } from './workflow-inspect.js'
import { listWorkflows } from './workflow-list.js'
import { listModels, modelKindsHint, wantsModels } from './workflow-models.js'

/**
 * `audit` 的真值判断。
 *
 * 宽容一点点：模型偶尔给 `'true'` 或 `1` 而不是布尔。严格 `=== true` 会让它静默降档成列表 ——
 * 那比报错更糟，因为它以为自己做了体检。
 */
function wantsAudit(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1'
}

/**
 * @param deps - 依赖（工作流目录 + ComfyUI 客户端）。
 */
export function workflowTool(deps: ToolDeps): ToolSpec {
  return {
    name: 'comfyui_workflow',
    description:
      '工作流的**一个入口，五档视角**：不给 `workflowId` 列清单（含 id、标题、作用备注、底模、输入种类、输出形状、可套的预设与 Skill 摘要）；'
      + '给 `workflowId` 看那套的 IO 反推 v2 槽位、专属 Skill（带 `skillAck` 解锁运行门禁）与节点清单（支持 `section: "skill" | "surface" | "nodes" | "all"` 按需局部读取与 `includeAllOptions` 展开全量枚举）；'
      + '再加 `nodeId` 看单个节点的完整配置；给 `audit: true` 体检全库（缺节点与缺模型）；'
      + '给 `models: true` 盘点可用模型（按 checkpoint / lora / vae / controlnet / upscaler 分类，带 LoRA 触发词备注；新放入模型可传 `refresh: true` 强刷缓存；节点覆写型云端如 RunningHub 无 `/object_info`）。'
      + '**本机模式下服务没在跑时会自动拉起**（最多 3 分钟），不要因为首次慢就手动去启动或 kill ComfyUI。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        workflowId: { type: 'string', description: '工作流 id。给了它就看这套模板的细节，不是列表。' },
        nodeId: { type: 'string', description: '只看这一个节点（**必须同时给 workflowId**）。' },
        section: {
          type: 'string',
          enum: ['all', 'surface', 'brief', 'skill', 'nodes'],
          description:
            '配合 workflowId 局部读取以节省上下文：'
            + '"brief" 紧凑差分视图（省略默认约束、常识旋钮枚举与长尾开关，并解锁门禁）；'
            + '"skill" 只读专属经验与 skillAck（重读或门禁复核首选）；'
            + '"surface" 读输入输出面与经验（省略 nodes 清单）；'
            + '"nodes" 只看节点清单；默认 "all"。',
        },
        includeAllOptions: {
          type: 'boolean',
          description: '槽位枚举（如模型列表）默认裁剪至前 25 项；传 true 返回全量 options。',
        },
        includeFullDefaults: {
          type: 'boolean',
          description: '超长字符串默认值（如提示词示例或内置词库）默认截断预览；传 true 返回全文。',
        },
        compact: {
          type: 'boolean',
          description: '列表时设为 true 可省略冗余 inputs 对象数组，仅保留紧凑 varsSummary 与 readyToRun。',
        },
        limit: {
          type: 'integer',
          description: '列表分页：最多返回多少条（不传则返回全量）。',
        },
        offset: {
          type: 'integer',
          description: '列表分页：跳过前多少条（默认 0）。',
        },
        audit: { type: 'boolean', description: '体检全库：扫所有模板，报告缺节点与缺模型的情况。**给了它就忽略 workflowId。**' },
        q: { type: 'string', description: '列表时按标题 / 备注 / 模型名过滤（不区分大小写）。' },
        inputs: {
          type: 'string',
          enum: ['image', 'mask', 'audio'],
          description: "列表时只看需要这类输入的工作流（找'能吃图的工作流'用 image，找'能吃音频的视频/对口型工作流'用 audio）。结果会标出对应槽名（imageSlots / audioSlots）。",
        },
        includeDisabled: { type: 'boolean', description: '列表时连被管理员停用的工作流一起列出（默认只看可用的）。' },
        models: {
          type: ['boolean', 'string'],
          description: '盘点本机模型：传 true 列全部（checkpoint / lora / vae / controlnet / upscaler），'
            + '或传类别名只看一类（如 "lora"）。LoRA 的触发词从插件数据目录的 loras.json 读。',
        },
        refresh: {
          type: 'boolean',
          description: '强制刷新 /object_info 节点与模型清单缓存（刚放入新 LoRA / 模型后可直接设 true）。',
        },
      },
    },
    outputSchema: { type: 'object', additionalProperties: true },
    async execute(args, exec) {
      // 体检优先：它和 workflowId 同时给时以体检为准（体检扫的是全库，workflowId 无意义）
      if (wantsAudit(args.audit)) {
        return deps.driver !== undefined
          ? (await deps.driver.workflows.audit({ refresh: args.refresh === true })) as unknown as Record<string, unknown>
          : auditWorkflows({ workflowsDir: deps.workflowsDir, client: deps.client! }, { refresh: args.refresh === true })
      }
      // 模型盘点同理：它问的不是哪套模板
      if (wantsModels(args.models)) return listModels(deps, args)
      // 给了 models 但值不认识：**必须报错**，不能静默降级成列工作流 ——
      // 模型会以为自己拿到了模型清单，然后在 vars 里瞎填
      if (args.models !== undefined && args.models !== null && args.models !== false) {
        return {
          ok: false,
          mode: 'models',
          message: `models 参数只接受 ${modelKindsHint()}，收到「${String(args.models)}」。`,
        }
      }

      const workflowId = asString(args.workflowId).trim()
      if (workflowId !== '') return inspectWorkflow(deps, args, exec)

      // 只给 nodeId 是走不通的组合：静默回列表会让模型以为自己看到了节点配置
      if (asString(args.nodeId).trim() !== '') {
        return {
          ok: false,
          mode: 'node',
          message: `nodeId 要配合 workflowId 一起给 —— 得先知道是哪套模板里的节点。`
            + '先不带参数调用一次拿到 workflowId，再加上 nodeId。',
        }
      }

      return listWorkflows(deps, args, exec)
    },
  }
}
