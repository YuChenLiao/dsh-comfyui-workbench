/** 资产库列表里的一条。字段来自宿主 /items，未列出的是 sidecar 里的可选字段。 */
export interface GalleryItem {
  path: string
  name: string
  dir?: string
  root?: string
  size?: number
  mtime?: number
  hasMeta?: boolean
  /** 媒体类别：卡片与灯箱据此渲染 img / video / audio（老的列表项没有这个字段，按图片处理）。 */
  kind?: 'image' | 'video' | 'audio'
  prompt?: string
  promptClipped?: boolean
  negativePrompt?: string
  negativePromptClipped?: boolean
  seed?: number
  width?: number
  height?: number
  steps?: number
  cfgScale?: number
  strength?: number
  samplerName?: string
  scheduler?: string
  checkpoint?: string
  /** sidecar 里那次运行用的工作流 id（检索能按它命中，灯箱也能直接显示来源）。 */
  workflowId?: string
  mode?: string
  createdAt?: string
  duplicateCount?: number
  duplicates?: string[]
  [key: string]: unknown
}

/** 一个授权根目录（宿主 /roots 返回）。 */
export interface RootEntry {
  path: string
  label: string
  kind?: string
  id?: string
}

/** 轻提示。 */
export interface Notice {
  kind: 'ok' | 'err'
  text: string
}

/** 卡片与灯箱上的动作。 */
export type ActionKind = 'copyImage' | 'copyPrompt' | 'exportWorkflow' | 'addToChat' | 'describe' | 'remove' | 'useAsInput' | 'saveAsWorkflow' | 'saveAsMaterial' | 'mask' | 'annotate' | 'sendToWorkflow'

/** 工作流列表项（GET /workflows 的 items）。 */
export interface WorkflowListItem {
  workflowId: string
  title: string
  description: string
  undescribed?: boolean
  model: string
  modelKind: string
  otherModels: string[]
  inputKinds: string[]
  inputCount: number
  basicCount: number
  /**
   * 吃图的工作流：这些槽名可以塞图片路径。
   *
   * 服务端一直在返回（`toPanelItem` 里按 `type === 'image'` 筛），只是类型没声明 ——
   * 于是"用这张图去出图"那类动作只能靠 inputKinds 猜。
   */
  imageSlots?: string[]
  /** 吃音频的工作流：这些槽名可以塞音频路径（自动上传至 ComfyUI input 目录）。 */
  audioSlots?: string[]
  outputs: Array<{ kind: string; count: number | string }>
  nodes: number
  workflowHash: string
  /** 是否对模型可用（面板可切换）。 */
  enabled?: boolean
  /** 可套用的预设名（模板 `.meta.json` 里的 `presets`）。 */
  presets: string[]
  /** 是否包含工作流专属 Skill（`<id>.skill.md`）。 */
  hasSkill?: boolean
  /** Skill 首行摘要。 */
  skillSummary?: string
  /** 本机没有的模型（拿不到 object_info 时不出现）。 */
  missingModels?: string[]
  modelHint?: string
  /** RunningHub 云端映射（webappId / workflowId）。 */
  cloud?: { provider: 'runninghub'; workflowId?: string; webappId?: string }
}

/** 一个输入槽位（GET /workflows/{id} 的 surface.inputs）。 */
export interface SurfaceSlot {
  name: string
  bind?: string
  label: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'image' | 'mask'
  required: boolean
  default?: string | number | boolean
  min?: number
  max?: number
  step?: number
  options?: string[]
  group: 'basic' | 'advanced'
  hint?: string
  secret?: boolean
}

/** 单份工作流的 IO 面。 */
export interface WorkflowSurface {
  workflowId: string
  title: string
  description: string
  workflowHash: string
  hasSkill?: boolean
  skill?: string
  skillHash?: string
  models: Array<{ name: string; kind: string; primary?: boolean }>
  inputs: SurfaceSlot[]
  outputs: Array<{ nodeId: string; key: string; kind: string; count: number | string; label?: string }>
  cloud?: { provider: 'runninghub'; workflowId?: string; webappId?: string }
  meta: { nodeCount: number; missingNodes: string[]; source: 'declared' | 'inferred' }
}

/** 直接运行的结果（direct 模式）。 */
export interface DirectRunResult {
  ok: boolean
  /** 已提交但还没出图。 */
  pending?: boolean
  promptId?: string
  durationMs?: number
  artifacts?: Array<{ path: string; digest: string; mime: string; bytes: number; width?: number; height?: number }>
  effectiveVars?: Record<string, unknown>
  notes?: string[]
  message?: string
  hint?: string
  code?: string
}

/** 每个请求要拿多少条。 */
export const PAGE = 60
