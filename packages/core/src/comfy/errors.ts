/**
 * 执行相关的错误分类。
 *
 * 为什么专门定义：DSH 会把抛出的 `message` 直接给模型看，模型据此决定下一步。
 * 所以每条错误都要有「分类 + 一句人话 + 可执行的下一步」。
 */
import { adviceFor, classifyFailure } from './failure-kind.js'
import type { FailureKind } from './failure-kind.js'

export type RunErrorCode =
  | 'comfy_unreachable'
  | 'auth_failed'
  | 'workflow_invalid'
  | 'variable_unbound'
  | 'variable_type'
  | 'variable_unknown'
  | 'node_missing'
  | 'submit_rejected'
  | 'execution_failed'
  | 'execution_interrupted'
  | 'no_output'
  | 'output_unreadable'
  | 'output_timeout'
  | 'timeout'
  | 'cancelled'

/** 带分类与提示的执行错误。 */
export class RunError extends Error {
  readonly code: RunErrorCode
  readonly hint: string | undefined
  readonly detail: unknown
  /**
   * 执行失败的细分类型（只有 `execution_failed` 会带）。
   *
   * 单独一个字段而不改 `code`：调用方可能按 `code` 分支，
   * 而 `kind` 是用来区分"该降分辨率"还是"该去装模型"的。
   */
  kind?: FailureKind

  constructor(code: RunErrorCode, message: string, hint?: string, detail?: unknown) {
    super(message)
    this.name = 'RunError'
    this.code = code
    this.hint = hint
    this.detail = detail
  }

  /** 给模型看的完整文案：结论 + 下一步。 */
  render(): string {
    return this.hint === undefined ? this.message : `${this.message}\n下一步：${this.hint}`
  }
}

/** 非 RunError 的异常包成 RunError，避免模型看到裸 TypeError。 */
export function asRunError(error: unknown, fallback: RunErrorCode = 'execution_failed'): RunError {
  if (error instanceof RunError) return error
  const message = error instanceof Error ? error.message : String(error)
  return new RunError(fallback, message)
}

export function comfyUnreachable(baseUrl: string, cause?: unknown): RunError {
  const detail = cause instanceof Error ? `（${cause.message}）` : ''
  return new RunError(
    'comfy_unreachable',
    `连不上 ComfyUI：${baseUrl}${detail}`,
    '确认 ComfyUI 在跑；地址在设置里（baseUrl），也可以先用 GET /system_stats 手工验证。',
  )
}

export function authFailed(baseUrl: string, status: number): RunError {
  return new RunError(
    'auth_failed',
    `ComfyUI 拒绝了请求：HTTP ${status}（${baseUrl}）`,
    '服务前面可能有反向代理或鉴权。把需要的请求头填到配置的 headers 里。',
  )
}

export function nodeMissing(missing: string[]): RunError {
  return new RunError(
    'node_missing',
    `工作流需要这些节点，但 ComfyUI 里没有：${missing.join('、')}`,
    '先安装对应的自定义节点包，或换成只含内置节点的工作流。',
    { missing },
  )
}

/**
 * `POST /prompt` 被拒（400）。
 *
 * 按 ComfyUI 的 `error.type` 分化，别一律说"检查被点名的节点参数"：
 * `prompt_no_outputs` 的 body 里 `node_errors` 是**空对象**（execution.py:1187-1194
 * 的 error 不带节点信息，server.py:1238 原样回传），一句"看被点名的节点"点不到任何东西。
 */
export function submitRejected(body: unknown): RunError {
  const bag = body !== null && typeof body === 'object'
    ? (body as { node_errors?: unknown; error?: { type?: unknown } })
    : {}
  const type = typeof bag.error?.type === 'string' ? bag.error.type : ''
  const first = formatNodeErrors(bag.node_errors)
  const hint = type === 'prompt_no_outputs'
    ? '这份工作流没有输出节点（ComfyUI 的 prompt_no_outputs），跑完不会产生任何产物。接一个 SaveImage / PreviewImage 之类的输出节点再提交。'
    : type === 'prompt_outputs_failed_validation'
      ? '所有输出链的参数都被判为非法。按被点名的节点逐个改，或先用 comfyui_workflow 对一遍槽位。'
      : '检查被点名的节点参数（类型、取值范围），或先用 inspect 看该节点的输入。'
  return new RunError(
    'submit_rejected',
    `ComfyUI 拒绝了这次提交${first === '' ? '' : `：${first}`}`,
    hint,
    body,
  )
}

/** 警告最多列几条（其余合并成一句，避免把 notes 淹掉）。 */
const MAX_WARNINGS = 3

/** 把收到的值渲染成短文本：任何类型都要能说，不能静默吞。 */
function renderReceived(value: unknown): string {
  if (value === undefined) return ''
  if (value === null) return '，收到 null'
  if (typeof value === 'string') return value === '' ? '，收到空字符串' : `，收到 ${value.length > 80 ? `${value.slice(0, 80)}…` : value}`
  if (typeof value === 'number' || typeof value === 'boolean') return `，收到 ${String(value)}`
  // 数组 / 对象：`received_value: [3,1]` 这类（`return_type_mismatch`）以前被整份丢掉
  try {
    const text = JSON.stringify(value)
    return `，收到 ${text.length > 80 ? `${text.slice(0, 80)}…` : text}`
  } catch {
    return '，收到一个无法序列化的值'
  }
}

/**
 * 把**被接受但部分输出链非法**的 `node_errors` 翻成给人看的警告。
 *
 * 来源是 `POST /prompt` 的 **200** 响应：ComfyUI 给了 `prompt_id`（会执行），
 * 但有些输出链的参数被判非法，那条链不会产出文件。这种"半成功"以前只能等
 * 十几秒后从"没有产物"倒推，现在提交当场就能说清是哪个节点、哪个参数。
 *
 * 跟 400 那条路（{@link submitRejected}）的措辞要能对上：那边是"整份被拒"，
 * 这边是"已进队、部分链不产出"，所以开头先点明这一点。
 *
 * @param nodeErrors - 200 响应里的 `node_errors`。
 * @returns 警告；没有就是空数组。
 */
export function describeNodeErrors(nodeErrors: unknown): string[] {
  if (nodeErrors === null || typeof nodeErrors !== 'object' || Array.isArray(nodeErrors)) return []
  const details: string[] = []
  for (const [nodeId, value] of Object.entries(nodeErrors as Record<string, unknown>)) {
    const bag = value !== null && typeof value === 'object'
      ? (value as { errors?: unknown; class_type?: unknown })
      : {}
    const errors = bag.errors
    if (!Array.isArray(errors) || errors.length === 0) continue
    const classType = typeof bag.class_type === 'string' ? bag.class_type : ''
    for (const item of errors) {
      const error = item !== null && typeof item === 'object'
        ? (item as { message?: unknown; details?: unknown; extra_info?: unknown })
        : {}
      const message = typeof error.message === 'string' ? error.message : ''
      const text = typeof error.details === 'string' ? error.details : ''
      const extra = error.extra_info !== null && typeof error.extra_info === 'object'
        ? (error.extra_info as { input_name?: unknown; received_value?: unknown; received_type?: unknown })
        : {}
      const input = typeof extra.input_name === 'string' ? `参数 ${extra.input_name}` : ''
      const receivedType = typeof extra.received_type === 'string' ? `类型 ${extra.received_type}` : ''
      const head = [classType, input, receivedType].filter(part => part !== '').join('，')
      const body = [message, text].filter(part => part !== '').join('，')
      details.push(
        `节点 ${nodeId}${head === '' ? '' : `（${head}）`}：${body === '' ? '参数被判非法' : body}${renderReceived(extra.received_value)}。这条输出链不会产出文件。`,
      )
    }
  }
  if (details.length === 0) return []
  if (details.length === 1) return details
  const shown = details.slice(0, MAX_WARNINGS)
  const rest = details.length - shown.length
  return [
    `提交已被接受，其余输出链照常执行；以下 ${details.length} 处参数被判非法：`,
    ...shown,
    ...(rest > 0 ? [`另有 ${rest} 条同类警告已省略。`] : []),
  ]
}

/** 把 `node_errors` 压成一句话。 */
function formatNodeErrors(nodeErrors: unknown): string {
  if (nodeErrors === null || typeof nodeErrors !== 'object') return ''
  const parts: string[] = []
  for (const [nodeId, value] of Object.entries(nodeErrors as Record<string, unknown>)) {
    const errors = value !== null && typeof value === 'object' ? (value as { errors?: unknown }).errors : undefined
    if (!Array.isArray(errors) || errors.length === 0) continue
    const first = errors[0] as { message?: unknown; details?: unknown }
    const message = typeof first.message === 'string' ? first.message : ''
    const details = typeof first.details === 'string' ? ` ${first.details}` : ''
    parts.push(`节点 ${nodeId}${message === '' ? '' : `：${message}${details}`}`)
  }
  return parts.join('；')
}

/**
 * 判断 ComfyUI `/history/{id}` 是否明确记录了用户手动中断（`execution_interrupted`）。
 *
 * ComfyUI 被中断时 `status.status_str` 仍然是 `'error'`，但 `messages` 里带的是
 * `['execution_interrupted', ...]` 而非 `['execution_error', ...]`。
 * 必须单独识别，否则会把用户主动中断误判成"执行失败"并触发模型反复重试。
 */
export function isInterruptedHistory(entry: unknown): boolean {
  if (entry === null || typeof entry !== 'object') return false
  const status = (entry as { status?: unknown }).status
  if (status === null || typeof status !== 'object') return false
  const messages = (status as { messages?: unknown }).messages
  if (!Array.isArray(messages)) return false
  for (const message of messages) {
    if (Array.isArray(message) && message.length > 0 && message[0] === 'execution_interrupted') {
      return true
    }
  }
  return false
}

/** 用户手动中断了正在执行的 ComfyUI 任务。 */
export function executionInterrupted(promptId: string, entry?: unknown): RunError {
  return new RunError(
    'execution_interrupted',
    `任务已被用户手动中断（prompt ${promptId}）。`,
    '用户主动中断了这次出图，请不要自动重试，等待用户下一步指示。',
    entry,
  )
}

export function executionFailed(
  entry: unknown,
  promptId: string,
  size?: { width?: number; height?: number },
): RunError {
  const failure = failureDetail(entry)
  const ctx = { text: failure.text, nodeId: failure.nodeId, nodeType: failure.nodeType }
  const kind = classifyFailure(ctx)
  const advice = adviceFor(kind, ctx, size ?? {})
  const error = new RunError(
    'execution_failed',
    `ComfyUI 执行失败（prompt ${promptId}）${failure.text === '' ? '' : `：${failure.text}`}`,
    // 建议按类给，不再是同一句"通常是参数不匹配或显存不足"
    advice,
    entry,
  )
  // 分类单独带出去：code 保持 execution_failed（调用方可能按 code 分支），
  // kind 让上层能区分该降分辨率还是该去装模型。
  error.kind = kind
  return error
}

/**
 * 从 history 的 status.messages 里挖出第一条 execution_error。
 *
 * 返回结构体而不只是字符串：分类需要 `nodeId` / `nodeType`，
 * 只拼成一句话就丢了。
 */
function failureDetail(entry: unknown): { text: string; nodeId?: string; nodeType?: string } {
  if (entry === null || typeof entry !== 'object') return { text: '' }
  const status = (entry as { status?: unknown }).status
  const messages = status !== null && typeof status === 'object' ? (status as { messages?: unknown }).messages : undefined
  if (!Array.isArray(messages)) return { text: '' }
  for (const message of messages) {
    if (!Array.isArray(message) || message.length < 2) continue
    if (message[0] !== 'execution_error') continue
    const payload = message[1]
    if (payload !== null && typeof payload === 'object') {
      const bag = payload as { exception_message?: unknown; node_id?: unknown; node_type?: unknown }
      const text = typeof bag.exception_message === 'string' ? bag.exception_message : ''
      const node = bag.node_id === undefined ? '' : `节点 ${String(bag.node_id)}`
      const type = typeof bag.node_type === 'string' ? bag.node_type : ''
      const head = [node, type].filter(part => part !== '').join(' ')
      const detail = `${head}${head === '' ? '' : '：'}${text}`
      if (detail.trim() !== '') {
        return {
          text: detail.trim(),
          ...(typeof bag.node_id === 'string' || typeof bag.node_id === 'number' ? { nodeId: String(bag.node_id) } : {}),
          ...(type === '' ? {} : { nodeType: type }),
        }
      }
    }
  }
  return { text: '' }
}

/**
 * 执行完成但没有产物。
 *
 * 成因只有两种，都是「执行成功、但没有写出文件」。对照本机 ComfyUI 源码核实过
 * （`execution.py:1187-1194`、`:1232-1300`、`server.py:1234-1238`）：
 * ① 后端没回传任何带 `filename` 的产物引用（末端只连纯文本/纯数据节点最常见；
 *    自定义节点把文件写到 ComfyUI 目录外、不回传 filename 也落这里）；
 * ② 原本要写文件的那条输出链参数被 validate 拒掉，而剩下能跑完的链都不写文件。
 *
 * ② 不能简化成"某条链被 validate 拒了"：只有那条链被拒、别的链仍在写文件时，
 * 产物照样有，根本不会走到这里。全部链都被拒时 ComfyUI 直接回 400
 * `prompt_outputs_failed_validation`，走 `submit_rejected`，也到不了这里。
 *
 * 所以文案**不能**写"末端缺少 SaveImage / PreviewImage 节点"：一个 OUTPUT_NODE
 * 都没有的模板在提交阶段就被 `prompt_no_outputs` 拒了，同样到不了这里。
 *
 * 原来这里有个 `hintTerminal` 参数给两种措辞，但全仓唯一调用点是
 * `runner.ts` 硬编码的 `true` —— false 分支永远不会显示给任何人，已删。
 */
export function noOutput(): RunError {
  return new RunError(
    'no_output',
    '执行完成了，但没有拿到任何产物文件。',
    '两种成因：① 后端没有回传任何带 filename 的产物引用 —— 常见是末端只连了纯文本/纯数据节点，而不是 SaveImage / PreviewImage 这类写文件的节点（自定义节点把文件写到 ComfyUI 目录外、不回传 filename 也会这样）；② 原本要写文件的那条输出链参数被判为非法（validate 失败只让那条链被忽略），剩下能跑完的链都不写文件，所以整体仍算"成功" —— 在终端面板搜 "Failed to validate prompt" 可确认是哪一种（外部启动的 ComfyUI 读不到日志时，去它自己的控制台搜）。',
  )
}

export function outputUnreadable(filename: string, cause?: unknown): RunError {
  const detail = cause instanceof Error ? `（${cause.message}）` : ''
  return new RunError('output_unreadable', `取不回产物字节：${filename}${detail}`, '重试一次；持续失败就用 GET /view 手工下载验证。')
}

/**
 * 取产物超时。
 *
 * 与 `output_unreadable` 分开：那个是"拿不到"（404 / 空文件 / 路径不对），
 * 这个是"拿到了但太慢"。两者处置不同 —— 超时该调大 `viewTimeoutMs` 或直接去
 * ComfyUI 的 output 目录取，而不是去查路径。
 *
 * 也**不该重试**：单次已经等满了整个下载预算，再重试只是把同样的等待翻倍。
 */
export function outputTimeout(filename: string, timeoutMs: number, cause?: unknown): RunError {
  return new RunError(
    'output_timeout',
    `取产物超时：${filename}（等了 ${Math.round(timeoutMs / 1000)} 秒）`,
    '图已经生成，只是下载太慢。可以直接去 ComfyUI 的 output 目录取这个文件，'
      + '或把配置里的 viewTimeoutMs 调大后重试。',
    cause,
  )
}

/**
 * 等待超时。
 *
 * **不发 `POST /interrupt`**：出图实测中位 115 秒、最长 336 秒，超时只说明"我们不再等"，
 * 任务本身通常还在正常跑 —— 中断它等于把已经算了一半的图扔掉。全仓 `client.interrupt()`
 * 零调用，保留给未来的显式取消。
 *
 * @param waitedMs - 等了多久。
 * @param promptId - 运行 id。
 */
export function timedOut(waitedMs: number, promptId: string): RunError {
  return new RunError(
    'timeout',
    `等了 ${Math.round(waitedMs / 1000)} 秒仍未完成（prompt ${promptId}）。`,
    '任务没有被取消，可能还在 ComfyUI 那边跑 —— 用同一个 promptId 续查。也可以调大等待上限，或降低分辨率/步数。',
  )
}
