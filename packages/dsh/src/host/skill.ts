/**
 * 把「这套工作台怎么用」注册成 DSH 的 embedded skill。
 *
 * 起因是实际使用中的观察：模型经常绕过 `vars`，改为复制/改写工作流 JSON、再用
 * `workflow.path` 跑。工具描述里已经写了"参数用 vars 传"，但**没写"改参数别碰文件"**，
 * 而 `path` 参数本身又像在暗示"你可以自己造一份"。契约层的缺口补过之后（见
 * `comfyui_run` 的描述与 `workflow` 参数的说明），这里补的是它表达不了的那部分：
 * 四层东西怎么分工、标准路径是什么、哪三种做法会把自己绕进去。
 *
 * 不是工具手册 —— 每个工具的参数在它们的 description 里，这里只讲**取舍与顺序**。
 * 正文放在 `workbench.skill.md`，构建时按文本内联（与样式表同一套 loader）。
 */
import { describeActual, HostContractError, WORKBENCH_SKILL_BODY as skillBody } from '@cwb/core/foundation'
import { NOTICE_SOURCE_KIND } from './session.js'
import type { HostContext } from './types.js'

/** 技能名（kebab-case，宿主按这个加载）。 */
export const WORKBENCH_SKILL_NAME = 'comfyui-workbench'

/**
 * 描述决定模型**什么时候**加载它 —— 写得比正文还重要。
 *
 * 要覆盖三类触发场景：驱动出图、用素材拼提示词、排查产物/复现问题。
 */
export const WORKBENCH_SKILL_DESCRIPTION =
  '这套 ComfyUI 工作台的使用说明：模板（含 .schema.json / .skill.md 必读门禁与 skillAck / .cwb.zip 整包） / 变量 / 产物 / 素材四层怎么分工、本地与托管云双层接入（Comfy Cloud / 反代镜像 / RunningHub 能力矩阵）、'
  + '跑图的标准路径（含 IO 反推 v2、section="skill" 按需读取、预设 preset、顶层 vars + grid 批量扫参、comfyui_runs 状态查询与 promptId 续查、多图副图 rerun 反查、实时进度与潜空间预览、notifyMode 静默收图、取消转后台与 output_timeout 续查、本机模型盘点与 LoRA 触发词、环境自检 Doctor 与开箱模板）、'
  + '以及三种常见误用（为改参数去改写工作流 JSON、把 UI 格式传给 workflow.path、改产物 sidecar）。'
  + '要驱动本地或云端 ComfyUI 出图、读写工作流 .schema.json 或 .skill.md、通过 comfyui_material 检索外观图鉴/组合卡或向个人素材库写入/导入素材包、用角色设定板/姿势/衣装素材或圈选标注/涂蒙版/空白草图做局部重绘、盘点模型、或排查环境/宿主契约/音视频/图片产物与复现问题时加载。'

/** 宿主 skill 注册面的最小形状（只用到 register）。 */
interface SkillRegistryLike {
  register?: (skill: { name: string; description: string; content: string; source: string }) => unknown
}

/**
 * 注册（幂等，宿主没挂 skill 服务时静默跳过）。
 *
 * 拿不到 `skills` 服务不算失败：插件的面板与工具都不依赖它，只是模型少了这份说明。
 * 重载时同名已被注册，宿主会记一条 warning 后忽略这次 —— 不抛错，所以这里不做额外处理。
 *
 * **`source` 必须给**。注册时宿主不校验它，但加载时 `validateDefinition` 要求它是字符串，
 * 缺了会在模型真正加载 skill 的那一刻抛 `loaded skill "…" source must be a string` ——
 * 现象是"目录里看得见、一点开就报错"，比没注册更糟。`runtime` 是宿主保留给
 * `ctx.skills.register` 的默认 provider 名，这里显式声明成自己的来源。
 *
 * @param ctx - 宿主上下文。
 */
export function mountWorkbenchSkill(
  ctx: HostContext,
  onContractError?: (error: HostContractError) => void,
): void {
  let raw: unknown
  try {
    raw = ctx.get?.('skills')
  } catch (error) {
    onContractError?.(new HostContractError({
      surface: 'server',
      capability: 'skills',
      feature: 'get',
      expected: 'SkillRegistry service | undefined',
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`,
    }))
    return
  }
  if (raw === undefined || raw === null) return
  const skills = raw as SkillRegistryLike
  if (typeof skills.register !== 'function') {
    onContractError?.(new HostContractError({
      surface: 'server',
      capability: 'skills',
      feature: 'register',
      expected: 'function',
      actual: describeActual(typeof raw === 'object' ? (raw as { register?: unknown }).register ?? raw : raw),
    }))
    return
  }
  try {
    skills.register({
      name: WORKBENCH_SKILL_NAME,
      description: WORKBENCH_SKILL_DESCRIPTION,
      content: skillBody,
      source: NOTICE_SOURCE_KIND,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!/already registered|duplicate/i.test(message)) {
      onContractError?.(new HostContractError({
        surface: 'server',
        capability: 'skills',
        feature: 'register()',
        expected: 'valid skill registration',
        actual: `threw: ${message}`,
      }))
    }
  }
}
