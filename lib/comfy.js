// packages/core/src/comfy/client.ts
import crypto from "node:crypto";

// packages/core/src/foundation/config.ts
function normalizeApiPrefix(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, "");
  return trimmed === "" ? "" : `/${trimmed}`;
}

// packages/core/src/comfy/failure-kind.ts
var MODEL_EXT = /\.(safetensors|ckpt|pt|pth|bin|gguf|onnx)\b/i;
var RULES = [
  {
    kind: "oom",
    test: ({ text }) => (
      // 英文各种写法：CUDA 的 out of memory、PyTorch 的 "OOM when allocating tensor"、
      // 系统的 "Cannot allocate memory"（Errno 12）
      /out of memory|cuda oom|allocation on device|not enough memory|outofmemoryerror|memory allocation|cannot allocate memory|oom when allocating|errno 12/i.test(text) || /显存不足|显存不够|内存不足|内存不够|分配失败/.test(text)
    )
  },
  {
    kind: "missing_node",
    test: ({ text }) => /cannot execute because node|node type not found|class_type.*not found|does not exist.*node|missing node/i.test(text) || /the following node types were not found/i.test(text) || /node ['"`].+['"`] not found/i.test(text) || /节点.*(不存在|未安装|找不到)/.test(text)
  },
  {
    kind: "missing_model",
    // 只有"文件不存在" + 模型扩展名才算缺模型。
    // "Value not in list" 不归这里 —— 那个值可能只是拼写错了，候选里本来就有正确的，
    // 交给下面 bad_param 并点名"你写的是 X，候选里是 Y"。
    test: ({ text }) => /(no such file|not found|does not exist|cannot find|unable to locate)/i.test(text) && MODEL_EXT.test(text)
  },
  {
    kind: "bad_input",
    test: ({ text }) => /cannot identify image file|invalid image|image must be|failed to open image|unsupported image/i.test(text)
  },
  {
    kind: "bad_param",
    // 判据里的 `value not in list` 在实际链路上很少走到，别把它当成"参数写错"的万能解释：
    // 这个串由 `execution.py:1085` 的 `validate_inputs` 产生，而本分类器只吃
    // `execution_error`（来自 `/history` 的 `status.messages`）。validate 阶段的值非法
    // **不会**写成 execution_error —— ComfyUI 只拒掉那条输出链，其余链照跑，整体仍是
    // `status_str: 'success'`。那条路径的出口是 `no_output`，不是这里。
    test: ({ text }) => /value not in list|out of range|must be (a |an )?(int|float|bool|number|string)|expected .* got|invalid (value|argument|parameter)/i.test(text) || /参数.*(不合法|越界|不在|无效)/.test(text)
  }
];
function classifyFailure(ctx) {
  for (const rule of RULES) {
    if (rule.test(ctx)) return rule.kind;
  }
  return "unknown";
}
function modelNameIn(text) {
  const rejected = text.match(/value not in list[\s\S]{0,80}?['"`]([^'"`]+)['"`]/i);
  if (rejected?.[1] !== void 0 && /\.(safetensors|ckpt|pt|pth|bin|gguf|onnx)x?$/i.test(rejected[1])) {
    return rejected[1];
  }
  const match = text.match(/[\w./\\-]+\.(safetensors|ckpt|pt|pth|bin|gguf|onnx)\b/i);
  return match?.[0]?.trim();
}
function rejectedValueAndOptions(text) {
  const match = text.match(/value not in list[\s\S]{0,80}?['"`]([^'"`]+)['"`][\s\S]{0,40}?\[([^\]]*)\]/i);
  if (match === null) return void 0;
  const value = match[1]?.trim();
  if (value === void 0 || value === "") return void 0;
  const options = (match[2] ?? "").split(",").map((item) => item.trim().replace(/^['"`]|['"`]$/g, "")).filter((item) => item !== "");
  return { value, options };
}
function dimensionsIn(text) {
  const match = text.match(/(\d{3,5})\s*[x×]\s*(\d{3,5})/i);
  if (match === null) return void 0;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return Number.isFinite(width) && Number.isFinite(height) ? { width, height } : void 0;
}
function suggestSmaller(width, height) {
  const longEdge = Math.max(width, height);
  const scale = longEdge <= 1024 ? 0.5 : 1024 / longEdge;
  const snap = (value) => Math.max(256, Math.round(value * scale / 64) * 64);
  return { width: snap(width), height: snap(height) };
}
function similarity(a, b) {
  if (a === b) return 1;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  if (short === "") return 0;
  if (long.startsWith(short)) return short.length / long.length;
  let hit = 0;
  const pool = long.split("");
  for (const char of short) {
    const index = pool.indexOf(char);
    if (index >= 0) {
      hit += 1;
      pool.splice(index, 1);
    }
  }
  return hit / long.length;
}
function adviceFor(kind, ctx, options = {}) {
  const where = [ctx.nodeId === void 0 ? "" : `\u8282\u70B9 ${ctx.nodeId}`, ctx.nodeType ?? ""].filter((part) => part !== "").join(" ");
  switch (kind) {
    case "oom": {
      const size = dimensionsIn(ctx.text) ?? (options.width !== void 0 && options.height !== void 0 ? { width: options.width, height: options.height } : void 0);
      const smaller = size === void 0 ? void 0 : suggestSmaller(size.width, size.height);
      const base = size === void 0 ? "\u663E\u5B58\u4E0D\u591F\u3002\u628A\u957F\u8FB9\u964D\u5230 1024 \u4EE5\u5185\u518D\u8BD5" : `\u663E\u5B58\u4E0D\u591F\uFF08\u5F53\u524D ${size.width}\xD7${size.height}\uFF09\u3002\u964D\u5230 ${smaller?.width ?? 1024}\xD7${smaller?.height ?? 1024} \u518D\u8BD5`;
      return `${base}\uFF1B\u4E5F\u53EF\u4EE5\u5173\u6389\u5360\u663E\u5B58\u7684\u7A0B\u5E8F\uFF0C\u6216\u7ED9 ComfyUI \u52A0 --lowvram \u542F\u52A8\u53C2\u6570\u3002`;
    }
    case "missing_model": {
      const name = modelNameIn(ctx.text);
      const target = name === void 0 ? "\u7F3A\u7684\u90A3\u4E2A\u6A21\u578B\u6587\u4EF6" : `${name}`;
      return `\u627E\u4E0D\u5230${target}\u3002\u7528 comfyui_node_search \u7684 hasModel \u4F20\u6587\u4EF6\u540D\u7247\u6BB5\uFF0C\u80FD\u67E5\u51FA\u672C\u673A\u54EA\u4E9B\u8282\u70B9\u7684\u53EF\u9009\u503C\u91CC\u771F\u6709\u5B83\uFF1B\u786E\u5B9E\u6CA1\u6709\u5C31\u53BB ComfyUI \u7684 models \u76EE\u5F55\u8865\u4E0A\uFF08\u6216\u5728 ComfyUI-Manager \u91CC\u88C5\uFF09\u3002`;
    }
    case "missing_node":
      return `${where === "" ? "\u67D0\u4E2A\u8282\u70B9" : where} \u5728\u672C\u673A\u4E0D\u5B58\u5728\uFF1A\u591A\u534A\u662F\u6269\u5C55\u5305\u6CA1\u88C5\u3002\u7528 comfyui_node_search \u4F20\u5B83\u7684\u7C7B\u540D\u67E5\u5C5E\u4E8E\u54EA\u4E2A\u5305\uFF0C\u518D\u5728 ComfyUI-Manager \u91CC\u88C5\uFF1B\u88C5\u5B8C\u8981\u91CD\u542F ComfyUI\u3002`;
    case "bad_input":
      return `\u8F93\u5165\u56FE\u6709\u95EE\u9898\uFF08${where === "" ? "\u67D0\u4E2A\u56FE\u7247\u8F93\u5165" : where}\uFF09\u3002\u56FE\u7247\u7C7B\u8282\u70B9\u53EA\u8BA4 ComfyUI input/ \u76EE\u5F55\u91CC\u7684\u6587\u4EF6\u540D\uFF0C\u672C\u5730\u7EDD\u5BF9\u8DEF\u5F84\u4F1A\u88AB\u5224\u65E0\u6548\uFF08comfyui_run \u4F1A\u81EA\u52A8\u642C\u8FD0\uFF09\uFF1B\u82E5\u4ECD\u5931\u8D25\uFF0C\u786E\u8BA4\u90A3\u4E2A\u6587\u4EF6\u771F\u7684\u662F\u56FE\u7247\u3001\u6CA1\u88AB\u622A\u65AD\u3001\u4E5F\u6CA1\u88AB\u5220\u6389\u3002`;
    case "bad_param": {
      const rejected = rejectedValueAndOptions(ctx.text);
      if (rejected !== void 0) {
        const near = rejected.options.map((option) => ({ option, score: similarity(rejected.value, option) })).filter((item) => item.score > 0.6).sort((a, b) => b.score - a.score).slice(0, 3).map((item) => item.option);
        const nearHint = near.length > 0 ? `\uFF1B\u5019\u9009\u91CC\u6700\u63A5\u8FD1\u7684\u662F ${near.map((item) => `'${item}'`).join("\u3001")}` : "";
        return `${where === "" ? "\u67D0\u4E2A\u53C2\u6570" : where}\u7684\u53D6\u503C '${rejected.value}' \u4E0D\u5728\u5019\u9009\u5217\u8868\u91CC${nearHint}\u3002\u6539 vars \u91CC\u8FD9\u4E2A\u952E\u518D\u8BD5\uFF08\u5171 ${rejected.options.length} \u4E2A\u5019\u9009\uFF0C\u53EF\u7528 comfyui_workflow \u770B\u5168\uFF09\u3002`;
      }
      return `${where === "" ? "\u67D0\u4E2A\u53C2\u6570" : where}\u7684\u53D6\u503C\u4E0D\u5408\u6CD5\uFF08\u4E0D\u5728\u5019\u9009\u5217\u8868\u6216\u8D85\u51FA\u8303\u56F4\uFF09\u3002\u7528 comfyui_workflow \u52A0\u8BE5\u8282\u70B9\u7684 nodeId \u770B\u5B83\u7684\u53EF\u9009\u503C\u4E0E\u8303\u56F4\uFF0C\u518D\u6539 vars \u91CD\u8BD5\u3002`;
    }
    default:
      return "\u901A\u5E38\u662F\u6A21\u578B/\u8282\u70B9\u53C2\u6570\u4E0D\u5339\u914D\u3002\u5148\u7528 comfyui_workflow \u770B\u7F3A\u4E0D\u7F3A\u8282\u70B9\u4E0E\u6A21\u578B\uFF0C\u518D\u964D\u5206\u8FA8\u7387\u6216\u6362\u5E95\u6A21\u91CD\u8BD5\u3002";
  }
}

// packages/core/src/comfy/errors.ts
var RunError = class extends Error {
  code;
  hint;
  detail;
  /**
   * 执行失败的细分类型（只有 `execution_failed` 会带）。
   *
   * 单独一个字段而不改 `code`：调用方可能按 `code` 分支，
   * 而 `kind` 是用来区分"该降分辨率"还是"该去装模型"的。
   */
  kind;
  constructor(code, message, hint, detail) {
    super(message);
    this.name = "RunError";
    this.code = code;
    this.hint = hint;
    this.detail = detail;
  }
  /** 给模型看的完整文案：结论 + 下一步。 */
  render() {
    return this.hint === void 0 ? this.message : `${this.message}
\u4E0B\u4E00\u6B65\uFF1A${this.hint}`;
  }
};
function asRunError(error, fallback = "execution_failed") {
  if (error instanceof RunError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new RunError(fallback, message);
}
function comfyUnreachable(baseUrl, cause) {
  const detail = cause instanceof Error ? `\uFF08${cause.message}\uFF09` : "";
  return new RunError(
    "comfy_unreachable",
    `\u8FDE\u4E0D\u4E0A ComfyUI\uFF1A${baseUrl}${detail}`,
    "\u786E\u8BA4 ComfyUI \u5728\u8DD1\uFF1B\u5730\u5740\u5728\u8BBE\u7F6E\u91CC\uFF08baseUrl\uFF09\uFF0C\u4E5F\u53EF\u4EE5\u5148\u7528 GET /system_stats \u624B\u5DE5\u9A8C\u8BC1\u3002"
  );
}
function authFailed(baseUrl, status) {
  return new RunError(
    "auth_failed",
    `ComfyUI \u62D2\u7EDD\u4E86\u8BF7\u6C42\uFF1AHTTP ${status}\uFF08${baseUrl}\uFF09`,
    "\u670D\u52A1\u524D\u9762\u53EF\u80FD\u6709\u53CD\u5411\u4EE3\u7406\u6216\u9274\u6743\u3002\u628A\u9700\u8981\u7684\u8BF7\u6C42\u5934\u586B\u5230\u914D\u7F6E\u7684 headers \u91CC\u3002"
  );
}
function nodeMissing(missing) {
  return new RunError(
    "node_missing",
    `\u5DE5\u4F5C\u6D41\u9700\u8981\u8FD9\u4E9B\u8282\u70B9\uFF0C\u4F46 ComfyUI \u91CC\u6CA1\u6709\uFF1A${missing.join("\u3001")}`,
    "\u5148\u5B89\u88C5\u5BF9\u5E94\u7684\u81EA\u5B9A\u4E49\u8282\u70B9\u5305\uFF0C\u6216\u6362\u6210\u53EA\u542B\u5185\u7F6E\u8282\u70B9\u7684\u5DE5\u4F5C\u6D41\u3002",
    { missing }
  );
}
function submitRejected(body) {
  const bag = body !== null && typeof body === "object" ? body : {};
  const type = typeof bag.error?.type === "string" ? bag.error.type : "";
  const first = formatNodeErrors(bag.node_errors);
  const hint = type === "prompt_no_outputs" ? "\u8FD9\u4EFD\u5DE5\u4F5C\u6D41\u6CA1\u6709\u8F93\u51FA\u8282\u70B9\uFF08ComfyUI \u7684 prompt_no_outputs\uFF09\uFF0C\u8DD1\u5B8C\u4E0D\u4F1A\u4EA7\u751F\u4EFB\u4F55\u4EA7\u7269\u3002\u63A5\u4E00\u4E2A SaveImage / PreviewImage \u4E4B\u7C7B\u7684\u8F93\u51FA\u8282\u70B9\u518D\u63D0\u4EA4\u3002" : type === "prompt_outputs_failed_validation" ? "\u6240\u6709\u8F93\u51FA\u94FE\u7684\u53C2\u6570\u90FD\u88AB\u5224\u4E3A\u975E\u6CD5\u3002\u6309\u88AB\u70B9\u540D\u7684\u8282\u70B9\u9010\u4E2A\u6539\uFF0C\u6216\u5148\u7528 comfyui_workflow \u5BF9\u4E00\u904D\u69FD\u4F4D\u3002" : "\u68C0\u67E5\u88AB\u70B9\u540D\u7684\u8282\u70B9\u53C2\u6570\uFF08\u7C7B\u578B\u3001\u53D6\u503C\u8303\u56F4\uFF09\uFF0C\u6216\u5148\u7528 inspect \u770B\u8BE5\u8282\u70B9\u7684\u8F93\u5165\u3002";
  return new RunError(
    "submit_rejected",
    `ComfyUI \u62D2\u7EDD\u4E86\u8FD9\u6B21\u63D0\u4EA4${first === "" ? "" : `\uFF1A${first}`}`,
    hint,
    body
  );
}
var MAX_WARNINGS = 3;
function renderReceived(value) {
  if (value === void 0) return "";
  if (value === null) return "\uFF0C\u6536\u5230 null";
  if (typeof value === "string") return value === "" ? "\uFF0C\u6536\u5230\u7A7A\u5B57\u7B26\u4E32" : `\uFF0C\u6536\u5230 ${value.length > 80 ? `${value.slice(0, 80)}\u2026` : value}`;
  if (typeof value === "number" || typeof value === "boolean") return `\uFF0C\u6536\u5230 ${String(value)}`;
  try {
    const text = JSON.stringify(value);
    return `\uFF0C\u6536\u5230 ${text.length > 80 ? `${text.slice(0, 80)}\u2026` : text}`;
  } catch {
    return "\uFF0C\u6536\u5230\u4E00\u4E2A\u65E0\u6CD5\u5E8F\u5217\u5316\u7684\u503C";
  }
}
function describeNodeErrors(nodeErrors) {
  if (nodeErrors === null || typeof nodeErrors !== "object" || Array.isArray(nodeErrors)) return [];
  const details = [];
  for (const [nodeId, value] of Object.entries(nodeErrors)) {
    const bag = value !== null && typeof value === "object" ? value : {};
    const errors = bag.errors;
    if (!Array.isArray(errors) || errors.length === 0) continue;
    const classType = typeof bag.class_type === "string" ? bag.class_type : "";
    for (const item of errors) {
      const error = item !== null && typeof item === "object" ? item : {};
      const message = typeof error.message === "string" ? error.message : "";
      const text = typeof error.details === "string" ? error.details : "";
      const extra = error.extra_info !== null && typeof error.extra_info === "object" ? error.extra_info : {};
      const input = typeof extra.input_name === "string" ? `\u53C2\u6570 ${extra.input_name}` : "";
      const receivedType = typeof extra.received_type === "string" ? `\u7C7B\u578B ${extra.received_type}` : "";
      const head = [classType, input, receivedType].filter((part) => part !== "").join("\uFF0C");
      const body = [message, text].filter((part) => part !== "").join("\uFF0C");
      details.push(
        `\u8282\u70B9 ${nodeId}${head === "" ? "" : `\uFF08${head}\uFF09`}\uFF1A${body === "" ? "\u53C2\u6570\u88AB\u5224\u975E\u6CD5" : body}${renderReceived(extra.received_value)}\u3002\u8FD9\u6761\u8F93\u51FA\u94FE\u4E0D\u4F1A\u4EA7\u51FA\u6587\u4EF6\u3002`
      );
    }
  }
  if (details.length === 0) return [];
  if (details.length === 1) return details;
  const shown = details.slice(0, MAX_WARNINGS);
  const rest = details.length - shown.length;
  return [
    `\u63D0\u4EA4\u5DF2\u88AB\u63A5\u53D7\uFF0C\u5176\u4F59\u8F93\u51FA\u94FE\u7167\u5E38\u6267\u884C\uFF1B\u4EE5\u4E0B ${details.length} \u5904\u53C2\u6570\u88AB\u5224\u975E\u6CD5\uFF1A`,
    ...shown,
    ...rest > 0 ? [`\u53E6\u6709 ${rest} \u6761\u540C\u7C7B\u8B66\u544A\u5DF2\u7701\u7565\u3002`] : []
  ];
}
function formatNodeErrors(nodeErrors) {
  if (nodeErrors === null || typeof nodeErrors !== "object") return "";
  const parts = [];
  for (const [nodeId, value] of Object.entries(nodeErrors)) {
    const errors = value !== null && typeof value === "object" ? value.errors : void 0;
    if (!Array.isArray(errors) || errors.length === 0) continue;
    const first = errors[0];
    const message = typeof first.message === "string" ? first.message : "";
    const details = typeof first.details === "string" ? ` ${first.details}` : "";
    parts.push(`\u8282\u70B9 ${nodeId}${message === "" ? "" : `\uFF1A${message}${details}`}`);
  }
  return parts.join("\uFF1B");
}
function isInterruptedHistory(entry) {
  if (entry === null || typeof entry !== "object") return false;
  const status = entry.status;
  if (status === null || typeof status !== "object") return false;
  const messages = status.messages;
  if (!Array.isArray(messages)) return false;
  for (const message of messages) {
    if (Array.isArray(message) && message.length > 0 && message[0] === "execution_interrupted") {
      return true;
    }
  }
  return false;
}
function executionInterrupted(promptId, entry) {
  return new RunError(
    "execution_interrupted",
    `\u4EFB\u52A1\u5DF2\u88AB\u7528\u6237\u624B\u52A8\u4E2D\u65AD\uFF08prompt ${promptId}\uFF09\u3002`,
    "\u7528\u6237\u4E3B\u52A8\u4E2D\u65AD\u4E86\u8FD9\u6B21\u51FA\u56FE\uFF0C\u8BF7\u4E0D\u8981\u81EA\u52A8\u91CD\u8BD5\uFF0C\u7B49\u5F85\u7528\u6237\u4E0B\u4E00\u6B65\u6307\u793A\u3002",
    entry
  );
}
function executionFailed(entry, promptId, size) {
  const failure = failureDetail(entry);
  const ctx = { text: failure.text, nodeId: failure.nodeId, nodeType: failure.nodeType };
  const kind = classifyFailure(ctx);
  const advice = adviceFor(kind, ctx, size ?? {});
  const error = new RunError(
    "execution_failed",
    `ComfyUI \u6267\u884C\u5931\u8D25\uFF08prompt ${promptId}\uFF09${failure.text === "" ? "" : `\uFF1A${failure.text}`}`,
    // 建议按类给，不再是同一句"通常是参数不匹配或显存不足"
    advice,
    entry
  );
  error.kind = kind;
  return error;
}
function failureDetail(entry) {
  if (entry === null || typeof entry !== "object") return { text: "" };
  const status = entry.status;
  const messages = status !== null && typeof status === "object" ? status.messages : void 0;
  if (!Array.isArray(messages)) return { text: "" };
  for (const message of messages) {
    if (!Array.isArray(message) || message.length < 2) continue;
    if (message[0] !== "execution_error") continue;
    const payload = message[1];
    if (payload !== null && typeof payload === "object") {
      const bag = payload;
      const text = typeof bag.exception_message === "string" ? bag.exception_message : "";
      const node = bag.node_id === void 0 ? "" : `\u8282\u70B9 ${String(bag.node_id)}`;
      const type = typeof bag.node_type === "string" ? bag.node_type : "";
      const head = [node, type].filter((part) => part !== "").join(" ");
      const detail = `${head}${head === "" ? "" : "\uFF1A"}${text}`;
      if (detail.trim() !== "") {
        return {
          text: detail.trim(),
          ...typeof bag.node_id === "string" || typeof bag.node_id === "number" ? { nodeId: String(bag.node_id) } : {},
          ...type === "" ? {} : { nodeType: type }
        };
      }
    }
  }
  return { text: "" };
}
function noOutput() {
  return new RunError(
    "no_output",
    "\u6267\u884C\u5B8C\u6210\u4E86\uFF0C\u4F46\u6CA1\u6709\u62FF\u5230\u4EFB\u4F55\u4EA7\u7269\u6587\u4EF6\u3002",
    '\u4E24\u79CD\u6210\u56E0\uFF1A\u2460 \u540E\u7AEF\u6CA1\u6709\u56DE\u4F20\u4EFB\u4F55\u5E26 filename \u7684\u4EA7\u7269\u5F15\u7528 \u2014\u2014 \u5E38\u89C1\u662F\u672B\u7AEF\u53EA\u8FDE\u4E86\u7EAF\u6587\u672C/\u7EAF\u6570\u636E\u8282\u70B9\uFF0C\u800C\u4E0D\u662F SaveImage / PreviewImage \u8FD9\u7C7B\u5199\u6587\u4EF6\u7684\u8282\u70B9\uFF08\u81EA\u5B9A\u4E49\u8282\u70B9\u628A\u6587\u4EF6\u5199\u5230 ComfyUI \u76EE\u5F55\u5916\u3001\u4E0D\u56DE\u4F20 filename \u4E5F\u4F1A\u8FD9\u6837\uFF09\uFF1B\u2461 \u539F\u672C\u8981\u5199\u6587\u4EF6\u7684\u90A3\u6761\u8F93\u51FA\u94FE\u53C2\u6570\u88AB\u5224\u4E3A\u975E\u6CD5\uFF08validate \u5931\u8D25\u53EA\u8BA9\u90A3\u6761\u94FE\u88AB\u5FFD\u7565\uFF09\uFF0C\u5269\u4E0B\u80FD\u8DD1\u5B8C\u7684\u94FE\u90FD\u4E0D\u5199\u6587\u4EF6\uFF0C\u6240\u4EE5\u6574\u4F53\u4ECD\u7B97"\u6210\u529F" \u2014\u2014 \u5728\u7EC8\u7AEF\u9762\u677F\u641C "Failed to validate prompt" \u53EF\u786E\u8BA4\u662F\u54EA\u4E00\u79CD\uFF08\u5916\u90E8\u542F\u52A8\u7684 ComfyUI \u8BFB\u4E0D\u5230\u65E5\u5FD7\u65F6\uFF0C\u53BB\u5B83\u81EA\u5DF1\u7684\u63A7\u5236\u53F0\u641C\uFF09\u3002'
  );
}
function outputUnreadable(filename, cause) {
  const detail = cause instanceof Error ? `\uFF08${cause.message}\uFF09` : "";
  return new RunError("output_unreadable", `\u53D6\u4E0D\u56DE\u4EA7\u7269\u5B57\u8282\uFF1A${filename}${detail}`, "\u91CD\u8BD5\u4E00\u6B21\uFF1B\u6301\u7EED\u5931\u8D25\u5C31\u7528 GET /view \u624B\u5DE5\u4E0B\u8F7D\u9A8C\u8BC1\u3002");
}
function outputTimeout(filename, timeoutMs, cause) {
  return new RunError(
    "output_timeout",
    `\u53D6\u4EA7\u7269\u8D85\u65F6\uFF1A${filename}\uFF08\u7B49\u4E86 ${Math.round(timeoutMs / 1e3)} \u79D2\uFF09`,
    "\u56FE\u5DF2\u7ECF\u751F\u6210\uFF0C\u53EA\u662F\u4E0B\u8F7D\u592A\u6162\u3002\u53EF\u4EE5\u76F4\u63A5\u53BB ComfyUI \u7684 output \u76EE\u5F55\u53D6\u8FD9\u4E2A\u6587\u4EF6\uFF0C\u6216\u628A\u914D\u7F6E\u91CC\u7684 viewTimeoutMs \u8C03\u5927\u540E\u91CD\u8BD5\u3002",
    cause
  );
}
function timedOut(waitedMs, promptId) {
  return new RunError(
    "timeout",
    `\u7B49\u4E86 ${Math.round(waitedMs / 1e3)} \u79D2\u4ECD\u672A\u5B8C\u6210\uFF08prompt ${promptId}\uFF09\u3002`,
    "\u4EFB\u52A1\u6CA1\u6709\u88AB\u53D6\u6D88\uFF0C\u53EF\u80FD\u8FD8\u5728 ComfyUI \u90A3\u8FB9\u8DD1 \u2014\u2014 \u7528\u540C\u4E00\u4E2A promptId \u7EED\u67E5\u3002\u4E5F\u53EF\u4EE5\u8C03\u5927\u7B49\u5F85\u4E0A\u9650\uFF0C\u6216\u964D\u4F4E\u5206\u8FA8\u7387/\u6B65\u6570\u3002"
  );
}

// packages/core/src/comfy/http-cloud.ts
var MAX_VIEW_REDIRECTS = 3;
var SENSITIVE_HEADERS = /* @__PURE__ */ new Set([
  "authorization",
  "x-api-key",
  "cookie",
  "proxy-authorization"
]);
function isAbortLike(error) {
  if (!(error instanceof Error)) return false;
  return error.name === "TimeoutError" || error.name === "AbortError";
}
function isSignalAborted(signal) {
  return signal?.aborted === true;
}
function stripAuthHeaders(headers, extraAuthHeaders = []) {
  const blocked = new Set(SENSITIVE_HEADERS);
  for (const name of extraAuthHeaders) {
    const lower = name.trim().toLowerCase();
    if (lower !== "") blocked.add(lower);
  }
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!blocked.has(key.toLowerCase())) out[key] = value;
  }
  return out;
}
function isPrivateOrLoopbackIpv4(a, b, c, d) {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}
function parseIpv6Groups(raw) {
  const withoutZone = raw.split("%")[0] ?? "";
  let input = withoutZone.toLowerCase();
  const lastColon = input.lastIndexOf(":");
  if (lastColon !== -1 && input.slice(lastColon + 1).includes(".")) {
    const v4Parts = input.slice(lastColon + 1).split(".").map((part) => Number(part));
    if (v4Parts.length !== 4 || v4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const hi = (v4Parts[0] << 8 | v4Parts[1]).toString(16);
    const lo = (v4Parts[2] << 8 | v4Parts[3]).toString(16);
    input = `${input.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = input.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] === "" ? [] : halves[0].split(":");
  const right = halves.length === 2 && halves[1] !== "" ? halves[1].split(":") : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && missing < 1) return null;
  const tokens = [...left, ...Array(missing).fill("0"), ...right];
  if (tokens.length !== 8) return null;
  const groups = [];
  for (const token of tokens) {
    if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
    groups.push(Number.parseInt(token, 16));
  }
  return groups;
}
function isPrivateOrLoopbackHost(hostname) {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (normalized === "") return true;
  if (normalized === "localhost" || normalized.endsWith(".localhost") || normalized.endsWith(".local") || normalized.endsWith(".internal")) {
    return true;
  }
  const v4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalized);
  if (v4Match !== null) {
    return isPrivateOrLoopbackIpv4(
      Number(v4Match[1]),
      Number(v4Match[2]),
      Number(v4Match[3]),
      Number(v4Match[4])
    );
  }
  if (normalized.includes(":")) {
    const groups = parseIpv6Groups(normalized);
    if (groups === null) return true;
    const allZeroPrefix5 = groups.slice(0, 5).every((g) => g === 0);
    const allZeroPrefix6 = allZeroPrefix5 && groups[5] === 0;
    if (allZeroPrefix6 && groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) return true;
    const isV4Mapped = allZeroPrefix5 && groups[5] === 65535;
    const isV4Compat = allZeroPrefix6 && (groups[6] !== 0 || groups[7] > 1);
    const isNat64 = groups[0] === 100 && groups[1] === 65435 && groups.slice(2, 6).every((g) => g === 0);
    if (isV4Mapped || isV4Compat || isNat64) {
      const g6 = groups[6];
      const g7 = groups[7];
      return isPrivateOrLoopbackIpv4(g6 >> 8 & 255, g6 & 255, g7 >> 8 & 255, g7 & 255);
    }
    const first = groups[0];
    if ((first & 65024) === 64512) return true;
    if ((first & 65472) === 65152) return true;
    if ((first & 65472) === 65216) return true;
    if ((first & 65280) === 65280) return true;
  }
  return false;
}
async function fetchViewWithSafeRedirects(options) {
  const { initialUrl, baseUrl, headers, extraAuthHeaders, ref, timeoutMs, signal: externalSignal } = options;
  const parsedInitial = new URL(initialUrl);
  const initialOrigin = parsedInitial.origin;
  let baselineHost = parsedInitial.hostname;
  try {
    baselineHost = new URL(baseUrl).hostname;
  } catch {
  }
  const originIsPublic = !isPrivateOrLoopbackHost(baselineHost);
  if (parsedInitial.protocol !== "https:" && parsedInitial.protocol !== "http:") {
    throw new RunError("output_unreadable", `\u4E0D\u5141\u8BB8\u7684\u4E0B\u8F7D\u534F\u8BAE\uFF1A${parsedInitial.protocol}`);
  }
  if (originIsPublic && isPrivateOrLoopbackHost(parsedInitial.hostname)) {
    throw new RunError("output_unreadable", `\u7981\u6B62\u4ECE\u516C\u7F51\u670D\u52A1\u4E0B\u8F7D\u672C\u673A\u6216\u5185\u7F51\u76EE\u6807\uFF08SSRF \u9632\u62A4\uFF09\uFF1A${parsedInitial.hostname}`);
  }
  const deadline = Date.now() + timeoutMs;
  let currentUrl = initialUrl;
  let stripped = false;
  for (let hop = 0; hop <= MAX_VIEW_REDIRECTS; hop += 1) {
    if (isSignalAborted(externalSignal)) throw new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002");
    const remaining = Math.max(1, deadline - Date.now());
    const timeoutSignal = AbortSignal.timeout(remaining);
    const signal = externalSignal === void 0 ? timeoutSignal : AbortSignal.any([timeoutSignal, externalSignal]);
    const requestHeaders = stripped ? stripAuthHeaders(headers, extraAuthHeaders) : { ...headers };
    let res;
    try {
      res = await fetch(currentUrl, {
        method: "GET",
        headers: requestHeaders,
        redirect: "manual",
        signal
      });
    } catch (error) {
      if (isSignalAborted(externalSignal)) throw new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002");
      throw isAbortLike(error) ? outputTimeout(ref.filename, timeoutMs, error) : comfyUnreachable(baseUrl, error);
    }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {
      });
      const location = res.headers.get("location");
      if (location === null || location.trim() === "") {
        throw new RunError("output_unreadable", `\u53D6\u4EA7\u7269\u91CD\u5B9A\u5411\u7F3A\u5C11 Location \u5934\uFF08HTTP ${res.status}\uFF0C${ref.filename}\uFF09`);
      }
      if (hop === MAX_VIEW_REDIRECTS) {
        throw new RunError("output_unreadable", `\u53D6\u4EA7\u7269\u91CD\u5B9A\u5411\u8D85\u8FC7 ${MAX_VIEW_REDIRECTS} \u6B21\uFF08${ref.filename}\uFF09`);
      }
      let nextUrl;
      try {
        nextUrl = new URL(location, currentUrl);
      } catch {
        throw new RunError("output_unreadable", `\u53D6\u4EA7\u7269\u91CD\u5B9A\u5411\u5730\u5740\u975E\u6CD5\uFF1A${location}`);
      }
      if (nextUrl.protocol !== "https:" && nextUrl.protocol !== "http:") {
        throw new RunError("output_unreadable", `\u4E0D\u5141\u8BB8\u7684\u91CD\u5B9A\u5411\u534F\u8BAE\uFF1A${nextUrl.protocol}`);
      }
      if (originIsPublic && isPrivateOrLoopbackHost(nextUrl.hostname)) {
        throw new RunError("output_unreadable", `\u7981\u6B62\u4ECE\u516C\u7F51\u5730\u5740\u8DF3\u8F6C\u81F3\u672C\u673A\u6216\u5185\u7F51\u76EE\u6807\uFF08SSRF \u9632\u62A4\uFF09\uFF1A${nextUrl.hostname}`);
      }
      if (nextUrl.origin !== initialOrigin) stripped = true;
      currentUrl = nextUrl.toString();
      continue;
    }
    return res;
  }
  throw new RunError("output_unreadable", `\u53D6\u4EA7\u7269\u91CD\u5B9A\u5411\u5931\u8D25\uFF08${ref.filename}\uFF09`);
}
function parseCloudHistoryPayload(parsed, promptId) {
  if (parsed === null || typeof parsed !== "object") return void 0;
  const bag = parsed;
  const keyed = bag[promptId];
  if (keyed !== null && typeof keyed === "object") {
    return keyed;
  }
  if (bag.outputs !== void 0 || bag.status !== void 0) {
    const rawStatus = bag.status;
    if (typeof rawStatus === "string") {
      const normalized = rawStatus.trim().toLowerCase();
      if (["pending", "queued", "running", "in_progress", "processing"].includes(normalized)) {
        return void 0;
      }
      if (["cancelled", "canceled", "interrupted"].includes(normalized)) {
        return {
          status: { status_str: "error", completed: false, messages: [["execution_interrupted", {}]] },
          outputs: {}
        };
      }
      if (["failed", "error"].includes(normalized)) {
        const message = typeof bag.error_message === "string" ? bag.error_message : typeof bag.error === "string" ? bag.error : "\u4E91\u7AEF\u6267\u884C\u5931\u8D25";
        return {
          status: {
            status_str: "error",
            completed: false,
            messages: [["execution_error", { exception_message: message }]]
          },
          outputs: bag.outputs !== null && typeof bag.outputs === "object" ? bag.outputs : {}
        };
      }
      if (["completed", "success", "succeeded", "done"].includes(normalized)) {
        return {
          status: { status_str: "success", completed: true },
          outputs: bag.outputs !== null && typeof bag.outputs === "object" ? bag.outputs : {}
        };
      }
    }
    return bag;
  }
  return void 0;
}

// packages/core/src/comfy/queue.ts
var RUNNING_KEYS = ["queue_running", "running"];
var PENDING_KEYS = ["queue_pending", "pending"];
function bagOf(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return void 0;
  return body;
}
function firstArray(bag, keys) {
  for (const key of keys) {
    const value = bag[key];
    if (Array.isArray(value)) return value;
  }
  return void 0;
}
function parseQueue(body) {
  const bag = bagOf(body);
  if (bag === void 0) return { running: [], pending: [] };
  const pick = (keys) => {
    const value = firstArray(bag, keys);
    if (value === void 0) return [];
    const out = [];
    for (const item of value) {
      if (Array.isArray(item) && typeof item[1] === "string") out.push(item[1]);
      else if (item !== null && typeof item === "object" && typeof item.prompt_id === "string") {
        out.push(item.prompt_id);
      }
    }
    return out;
  };
  return { running: pick(RUNNING_KEYS), pending: pick(PENDING_KEYS) };
}
function isQueueBusy(body) {
  const bag = bagOf(body);
  if (bag === void 0) return false;
  const running = firstArray(bag, RUNNING_KEYS);
  const pending = firstArray(bag, PENDING_KEYS);
  return (running?.length ?? 0) > 0 || (pending?.length ?? 0) > 0;
}

// packages/core/src/comfy/client.ts
var DEFAULT_REQUEST_TIMEOUT = 12e4;
var DEFAULT_OBJECT_INFO_TTL_MS = 3e4;
var DEFAULT_VIEW_TIMEOUT_MS = 12e4;
var ComfyClient = class {
  resolveBaseUrl;
  headers;
  apiPrefix;
  wsTokenParam;
  wsToken;
  authHeaders;
  cloudCompat;
  requestTimeoutMs;
  viewTimeoutMs;
  objectInfoTtlMs;
  ensure;
  /** `/queue` 的短缓存：同一 tick 里多条任务共用一次查询（按 baseUrl 隔离）。 */
  queueCache;
  /**
   * 正在飞的那次 `/queue` 请求。
   *
   * 只靠 `queueCache` 挡不住并发：缓存要等结果回来才写，20 个任务在冷启动那一瞬间
   * 看到的是同一个空缓存，于是同时发 20 个请求。共享 in-flight promise 才是真去重。
   */
  queueInflight;
  /** `/object_info` 短 TTL 缓存（按 baseUrl 隔离）。 */
  infoCache;
  infoInflight;
  /** 最近一次 `objectInfo()` 调用是否命中缓存（供上层遇未知模型/节点时自动刷新重检）。 */
  lastInfoWasCached = false;
  /**
   * 提交时带的 client_id（ComfyUI 用它区分来源），也是订阅 `/ws` 进度时必须复用的那个。
   *
   * 机制（对照本机 ComfyUI 源码核实）：
   * - `progress` 事件带 sid 发出（`main.py:475` 的 `send_sync("progress", progress, client_id)`）；
   * - 那个 `server.client_id` 在**开始执行**时由 `extra_data["client_id"]` 赋值
   *   （`execution.py:740`），所以是"本任务的提交方"，不是"最后提交的那个"；
   * - 自己另造一个随机 id 去订阅，握手会成功、`status` 能收到，但永远收不到
   *   `progress`（真机实测：20 步跑完，相关事件 0 条）。
   *
   * 注意 `server.py:341-345`：同 sid 再连会 `self.sockets.pop(sid, None)`（旧连接
   * 被摘出字典、不会被 close），所以**同一个 client_id 只能有一条活着的订阅**——
   * 并发两条运行同时开进度时，先建的那条会静默收不到。
   */
  clientId = crypto.randomUUID();
  constructor(options) {
    const raw = options.baseUrl;
    this.resolveBaseUrl = typeof raw === "function" ? raw : () => raw;
    this.headers = options.headers ?? {};
    this.apiPrefix = normalizeApiPrefix(options.apiPrefix);
    this.wsTokenParam = typeof options.wsTokenParam === "string" ? options.wsTokenParam.trim() : "";
    this.wsToken = typeof options.wsToken === "string" ? options.wsToken.trim() : "";
    this.authHeaders = Array.isArray(options.authHeaders) ? options.authHeaders.filter(Boolean) : [];
    this.cloudCompat = options.cloudCompat === true;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT;
    this.viewTimeoutMs = options.viewTimeoutMs ?? DEFAULT_VIEW_TIMEOUT_MS;
    this.objectInfoTtlMs = Math.max(0, options.objectInfoTtlMs ?? DEFAULT_OBJECT_INFO_TTL_MS);
    this.ensure = options.ensure;
  }
  /** 当前活跃的 ComfyUI 根地址（换端口后实时跟随 supervisor 状态）。 */
  get baseUrl() {
    return this.resolveBaseUrl().replace(/\/+$/, "");
  }
  /** 拼接含可选 `apiPrefix` 的完整 HTTP URL。 */
  urlOf(endpointPath) {
    const normalizedPath = endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`;
    return `${this.baseUrl}${this.apiPrefix}${normalizedPath}`;
  }
  /** 返回当前 WebSocket 连接信息与脱敏日志 URL。 */
  wsConnectInfo() {
    const wsBase = `${this.baseUrl}${this.apiPrefix}`.replace(/^http/i, "ws");
    const baseQuery = new URLSearchParams({ clientId: this.clientId });
    const cleanUrl = `${wsBase}/ws?${baseQuery.toString()}`;
    if (this.wsTokenParam !== "" && this.wsToken !== "") {
      const fullQuery = new URLSearchParams({ clientId: this.clientId, [this.wsTokenParam]: this.wsToken });
      const maskedQuery = new URLSearchParams({ clientId: this.clientId, [this.wsTokenParam]: "***" });
      return {
        url: `${wsBase}/ws?${fullQuery.toString()}`,
        maskedUrl: `${wsBase}/ws?${maskedQuery.toString()}`,
        apiPrefix: this.apiPrefix,
        wsTokenParam: this.wsTokenParam,
        wsToken: this.wsToken
      };
    }
    return {
      url: cleanUrl,
      maskedUrl: cleanUrl,
      apiPrefix: this.apiPrefix,
      wsTokenParam: this.wsTokenParam,
      wsToken: ""
    };
  }
  /** 清空 `/object_info` 缓存。 */
  invalidateObjectInfo() {
    this.infoCache = void 0;
    this.lastInfoWasCached = false;
  }
  /**
   * 发一个请求；网络层失败默认归成 `comfy_unreachable`。
   *
   * @param wrapNetworkError - 覆盖默认的网络错误分类。取产物时用它把
   *   `AbortError` / `TimeoutError` 区分成 `output_timeout` —— 否则"下载慢"
   *   会被说成"服务连不上"，排查方向从一开始就是错的。
   */
  async request(path10, init = {}, timeoutMs = this.requestTimeoutMs, skipEnsure = false, wrapNetworkError, externalSignal) {
    if (isSignalAborted(externalSignal)) throw new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002");
    if (this.ensure !== void 0 && !skipEnsure) {
      const ready = await this.ensure();
      if (!ready) throw comfyUnreachable(this.baseUrl, new Error("\u670D\u52A1\u672A\u5C31\u7EEA\uFF0C\u81EA\u52A8\u62C9\u8D77\u4E5F\u5931\u8D25\u4E86"));
    }
    const url = this.urlOf(path10);
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = externalSignal === void 0 ? timeoutSignal : AbortSignal.any([timeoutSignal, externalSignal]);
    try {
      return await fetch(url, {
        ...init,
        headers: { ...this.headers, ...init.headers ?? {} },
        signal
      });
    } catch (error) {
      if (isSignalAborted(externalSignal)) throw new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002");
      throw wrapNetworkError === void 0 ? comfyUnreachable(this.baseUrl, error) : wrapNetworkError(error);
    }
  }
  /**
   * 存活探测：轻量、不缓存。
   *
   * **给 `skipEnsure` 是因为它会被面板每 5 秒轮询一次**：走 `ensure` 的话，
   * 服务没起时会顺手把它拉起来（"停止托管服务"五秒后又被撤销），
   * 而拉起失败没有失败记忆，每轮都重试 —— 面板开着就等于一个拉起循环。
   * 读接口的既有约定是"不触发拉起"（`/workflows` 列表也是这么做的）。
   */
  async systemStats(options = {}) {
    const res = await this.request(
      "/system_stats",
      { method: "GET" },
      options.timeoutMs ?? 1e4,
      options.skipEnsure === true
    );
    if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status);
    if (!res.ok) throw comfyUnreachable(this.baseUrl, new Error(`/system_stats \u8FD4\u56DE ${res.status}`));
    return await res.json();
  }
  /**
   * 节点清单。
   *
   * @param refresh - 强制重新拉（用户显式刷新时用）。
   */
  async objectInfo(refresh = false, options) {
    const currentBaseUrl = this.baseUrl;
    const now = Date.now();
    if (!refresh && this.objectInfoTtlMs > 0 && this.infoCache !== void 0 && this.infoCache.baseUrl === currentBaseUrl && now - this.infoCache.at < this.objectInfoTtlMs) {
      this.lastInfoWasCached = true;
      return this.infoCache.value;
    }
    if (!refresh && this.infoInflight !== void 0 && this.infoInflight.baseUrl === currentBaseUrl) {
      const value = await this.infoInflight.promise;
      this.lastInfoWasCached = false;
      return value;
    }
    const fetchTask = (async () => {
      const res = await this.request("/object_info", { method: "GET" }, options?.timeoutMs, options?.skipEnsure === true);
      if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status);
      if (!res.ok) throw comfyUnreachable(this.baseUrl, new Error(`/object_info \u8FD4\u56DE ${res.status}`));
      const parsed = await res.json();
      const info = parsed !== null && typeof parsed === "object" ? parsed : {};
      const activeUrl = this.baseUrl;
      this.infoCache = { at: Date.now(), baseUrl: activeUrl, value: info };
      this.lastInfoWasCached = false;
      return info;
    })();
    const inflightRecord = { baseUrl: currentBaseUrl, promise: fetchTask };
    if (!refresh) this.infoInflight = inflightRecord;
    try {
      return await fetchTask;
    } finally {
      if (this.infoInflight === inflightRecord) this.infoInflight = void 0;
    }
  }
  /**
   * 查队列：哪些在跑、哪些在排。
   *
   * ComfyUI 的 `/queue` 响应是 `{ queue_running: [...], queue_pending: [...] }`，
   * 每项形如 `[number, prompt_id, {...}, extra, outputs]`。这个结构的字段在
   * 0.3 前后调整过（曾经叫 `queue_running` / 也出现过 `running`），所以按
   * "取到就用、取不到当空"写，不假定某一种精确形状 —— 与 `/object_info` 的处理一致。
   *
   * @returns 运行中与排队中的 promptId（顺序即队列顺序）。
   */
  async queue() {
    const now = Date.now();
    const currentBaseUrl = this.baseUrl;
    if (this.queueCache !== void 0 && this.queueCache.baseUrl === currentBaseUrl && now - this.queueCache.at < 1e3) return this.queueCache.value;
    if (this.queueInflight !== void 0) return this.queueInflight;
    const inflight = this.fetchQueue().then((value) => {
      this.queueCache = { at: Date.now(), baseUrl: this.baseUrl, value };
      this.queueInflight = void 0;
      return value;
    }).catch((error) => {
      this.queueInflight = void 0;
      throw error;
    });
    this.queueInflight = inflight;
    return inflight;
  }
  /** 真正去拉一次队列。 */
  async fetchQueue() {
    let body;
    try {
      const res = await this.request("/queue", { method: "GET" }, this.requestTimeoutMs, true);
      if (!res.ok) return { running: [], pending: [] };
      body = await res.json();
    } catch {
      return { running: [], pending: [] };
    }
    if (body === null || typeof body !== "object") return { running: [], pending: [] };
    return parseQueue(body);
  }
  /**
   * 提交一份工作流，返回 prompt_id 与**提交时就能看到的警告**。
   *
   * `POST /prompt` 的 **200** 响应里可能带 `node_errors`：ComfyUI 接受了这次提交
   * （有 `prompt_id`、会执行），但某些输出链的参数被判非法，那部分不会产出文件。
   * 早期版本把整个 `node_errors` 扔了，于是只能等十几秒后从"没有产物"倒推原因 ——
   * 现在当场就能说出「节点 6 的 sampler_name 不在候选里」。
   */
  async queuePrompt(workflow) {
    const res = await this.request("/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: this.clientId })
    });
    if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status);
    if (res.status === 400) {
      let body = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      throw submitRejected(body);
    }
    if (!res.ok) {
      throw new RunError("submit_rejected", `\u63D0\u4EA4\u5931\u8D25\uFF1AHTTP ${res.status}`, "\u68C0\u67E5 ComfyUI \u65E5\u5FD7\u91CC\u7684\u62D2\u7EDD\u539F\u56E0\u3002");
    }
    const parsed = await res.json();
    const bag = parsed !== null && typeof parsed === "object" ? parsed : {};
    const promptId = bag.prompt_id;
    if (typeof promptId !== "string" || promptId === "") {
      throw new RunError("submit_rejected", "ComfyUI \u6CA1\u6709\u8FD4\u56DE prompt_id\u3002", "\u786E\u8BA4 ComfyUI \u7248\u672C\u652F\u6301 POST /prompt\u3002");
    }
    const warnings = describeNodeErrors(bag.node_errors);
    return { promptId, warnings };
  }
  /** 查一次 history：没完成时返回 undefined。 */
  async history(promptId, options) {
    const encodedId = encodeURIComponent(promptId);
    const primaryPath = `/history/${encodedId}`;
    const res = await this.request(
      primaryPath,
      { method: "GET" },
      3e4,
      true,
      void 0,
      options?.signal
    );
    if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status);
    if (res.ok) {
      const parsed = await res.json();
      return this.cloudCompat ? parseCloudHistoryPayload(parsed, promptId) : (() => {
        if (parsed === null || typeof parsed !== "object") return void 0;
        const entry = parsed[promptId];
        return entry !== null && typeof entry === "object" ? entry : void 0;
      })();
    }
    if (res.status === 404 && !this.cloudCompat) return void 0;
    if (this.cloudCompat && (res.status === 404 || res.status === 405)) {
      const jobsPath = this.apiPrefix === "/api" ? `/jobs/${encodedId}` : `/api/jobs/${encodedId}`;
      for (const fallbackPath of [`/history_v2/${encodedId}`, jobsPath]) {
        const fbRes = await this.request(fallbackPath, { method: "GET" }, 3e4, true, void 0, options?.signal);
        if (fbRes.status === 401 || fbRes.status === 403) throw authFailed(this.baseUrl, fbRes.status);
        if (fbRes.status === 404 || fbRes.status === 405) continue;
        if (!fbRes.ok) {
          throw new RunError(
            "comfy_unreachable",
            `ComfyUI \u67E5\u8BE2\u5931\u8D25\uFF1A${fallbackPath} \u8FD4\u56DE ${fbRes.status}`,
            "\u4E91\u7AEF\u670D\u52A1\u53EF\u80FD\u6B63\u5728\u91CD\u542F\u6216\u540E\u7AEF\u5F02\u5E38\u3002\u7A0D\u540E\u91CD\u8BD5\u3002"
          );
        }
        const entry = parseCloudHistoryPayload(await fbRes.json(), promptId);
        if (entry !== void 0) return entry;
      }
      return void 0;
    }
    throw new RunError(
      "comfy_unreachable",
      `ComfyUI \u67E5\u8BE2\u5931\u8D25\uFF1A/history \u8FD4\u56DE ${res.status}`,
      "\u670D\u52A1\u53EF\u80FD\u6B63\u5728\u91CD\u542F\u6216\u540E\u7AEF\u5F02\u5E38\u3002\u7A0D\u540E\u91CD\u8BD5\uFF1B\u6301\u7EED\u5931\u8D25\u8BF7\u770B ComfyUI \u63A7\u5236\u53F0\u65E5\u5FD7\u3002"
    );
  }
  /**
   * 取产物字节。
   *
   * @param options.timeoutMs - 单次下载上限，默认取 `viewTimeoutMs`（120 秒）。
   *   同步等待路径传入剩余等待预算时，只收窄不放大（`Math.min(this.viewTimeoutMs, timeoutMs)`）。
   * @param options.signal - 可选外部取消信号，打断正在等待响应头或读取 body 的下载。
   */
  async view(ref, options = {}) {
    const timeoutMs = options.timeoutMs === void 0 ? this.viewTimeoutMs : Math.min(this.viewTimeoutMs, Math.max(1, options.timeoutMs));
    const params = new URLSearchParams({
      filename: ref.filename,
      subfolder: ref.subfolder ?? "",
      type: ref.type ?? "output"
    });
    const res = await fetchViewWithSafeRedirects({
      initialUrl: this.urlOf(`/view?${params.toString()}`),
      baseUrl: this.baseUrl,
      headers: this.headers,
      extraAuthHeaders: this.authHeaders,
      ref,
      timeoutMs,
      signal: options.signal
    });
    if (!res.ok) {
      throw new RunError("output_unreadable", `\u53D6\u4EA7\u7269\u5931\u8D25\uFF1AHTTP ${res.status}\uFF08${ref.filename}\uFF09`, "\u91CD\u8BD5\u4E00\u6B21\uFF1B\u6301\u7EED\u5931\u8D25\u5C31\u7528 GET /view \u624B\u5DE5\u4E0B\u8F7D\u9A8C\u8BC1\u3002");
    }
    let array;
    try {
      array = await res.arrayBuffer();
    } catch (error) {
      if (isSignalAborted(options.signal)) throw new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002");
      if (isAbortLike(error)) throw outputTimeout(ref.filename, timeoutMs, error);
      throw outputUnreadable(ref.filename, error);
    }
    if (array.byteLength === 0) throw new RunError("output_unreadable", `\u4EA7\u7269\u662F\u7A7A\u7684\uFF1A${ref.filename}`);
    return Buffer.from(array);
  }
  /**
   * 上传图片到 ComfyUI 的 input 目录。
   *
   * 不手动设 Content-Type：multipart 的 boundary 必须由 fetch 自己生成。
   *
   * @param form - 已装好 `image` 字段的表单。
   */
  async uploadImage(form) {
    const res = await this.request("/upload/image", { method: "POST", body: form }, 12e4);
    if (res.status === 401 || res.status === 403) throw authFailed(this.baseUrl, res.status);
    if (!res.ok) {
      throw new RunError("output_unreadable", `\u56FE\u7247\u4E0A\u4F20\u5230 ComfyUI \u5931\u8D25\uFF1AHTTP ${res.status}`, "\u786E\u8BA4 ComfyUI \u7248\u672C\u652F\u6301 POST /upload/image\u3002");
    }
    const parsed = await res.json();
    const bag = parsed !== null && typeof parsed === "object" ? parsed : null;
    const name = typeof bag?.name === "string" ? bag.name : "";
    if (name === "") throw new RunError("output_unreadable", "ComfyUI \u6CA1\u6709\u8FD4\u56DE\u6587\u4EF6\u540D\u3002", "\u68C0\u67E5 /upload/image \u7684\u8FD4\u56DE\u683C\u5F0F\u3002");
    return { name, subfolder: typeof bag?.subfolder === "string" ? bag.subfolder : "" };
  }
  /**
   * 让 ComfyUI 释放显存与模型缓存。
   *
   * 对应界面上的"释放内存"：出完图后主动腾出显存，避免占着不放。
   */
  async free() {
    const res = await this.request("/free", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unload_models: true, free_memory: true })
    }, 2e4);
    if (!res.ok) {
      throw new RunError("comfy_unreachable", `\u91CA\u653E\u5185\u5B58\u5931\u8D25\uFF1AHTTP ${res.status}`, "\u786E\u8BA4 ComfyUI \u5728\u7EBF\u4E14\u7248\u672C\u652F\u6301 POST /free\u3002");
    }
  }
  /**
   * 取消执行（超时收尾必发，否则队列被一条已放弃的任务堵住）。
   *
   * 返回是否真的发出去了：原来的 `catch {}` 让所有失败都看起像成功，
   * 面板上"已中断"永远显示，服务离线和真中断分辨不出来。
   * 收尾路径不看返回值（取消失败不该掩盖"超时"这个原始结论），面板按钮看。
   */
  async interrupt() {
    try {
      const res = await this.request("/interrupt", { method: "POST" }, 1e4);
      return res.ok;
    } catch {
      return false;
    }
  }
};

// packages/core/src/comfy/supervisor.ts
import { spawn } from "node:child_process";
import fs2 from "node:fs";
import net from "node:net";
import path2 from "node:path";

// packages/core/src/foundation/paths.ts
import fs from "node:fs";
import path from "node:path";
function homeDir() {
  return process.env.USERPROFILE ?? process.env.HOME ?? "";
}

// packages/core/src/comfy/supervisor.ts
function isComfySystemStats(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return false;
  const bag = body;
  const hasSystem = bag.system !== null && typeof bag.system === "object" && !Array.isArray(bag.system);
  const hasDevices = Array.isArray(bag.devices);
  return hasSystem || hasDevices;
}
async function probe(baseUrl, timeoutMs = 3e3, signal) {
  if (signal?.aborted === true) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(`${baseUrl}/system_stats`, { signal: controller.signal });
    if (!res.ok) return false;
    const body = await res.json();
    return isComfySystemStats(body);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
function rewritePortArgs(argv, port) {
  const out = [...argv];
  const portStr = String(port);
  let replaced = false;
  for (let i = 0; i < out.length; i += 1) {
    const token = out[i];
    if (token === "--port") {
      if (i + 1 < out.length) {
        out[i + 1] = portStr;
        i += 1;
      } else {
        out.push(portStr);
      }
      replaced = true;
      continue;
    }
    if (token.startsWith("--port=")) {
      out[i] = `--port=${portStr}`;
      replaced = true;
    }
  }
  if (!replaced) out.push("--port", portStr);
  return out;
}
function parseLoopbackUrl(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    return void 0;
  }
  const rawHost = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (rawHost !== "127.0.0.1" && rawHost !== "localhost" && rawHost !== "::1") return void 0;
  const port = url.port !== "" ? Number.parseInt(url.port, 10) : 8188;
  if (!Number.isFinite(port) || port <= 0 || port > 65535) return void 0;
  return {
    hostname: rawHost,
    bindHost: rawHost === "::1" ? "::1" : "127.0.0.1",
    port
  };
}
function canBindAddress(port, host) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once("error", (error) => {
      if (error.code === "EADDRINUSE" || error.code === "EACCES") resolve(false);
      else resolve(true);
    });
    srv.once("listening", () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, host);
  });
}
async function isPortFree(port, hostname) {
  if (hostname === "::1") return await canBindAddress(port, "::1");
  if (hostname === "127.0.0.1") return await canBindAddress(port, "127.0.0.1");
  const v4 = await canBindAddress(port, "127.0.0.1");
  if (!v4) return false;
  return await canBindAddress(port, "::1");
}
async function pickAvailablePort(preferredPort, hostname, bindHost) {
  if (await isPortFree(preferredPort, hostname)) {
    return { port: preferredPort, switched: false };
  }
  const upper = Math.min(65535, preferredPort + 20);
  for (let p = preferredPort + 1; p <= upper; p += 1) {
    if (await isPortFree(p, hostname)) {
      return { port: p, switched: true };
    }
  }
  const ephemeral = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once("error", () => resolve(void 0));
    srv.listen(0, bindHost, () => {
      const addr = srv.address();
      const p = addr !== null && typeof addr === "object" ? addr.port : 0;
      srv.close(() => resolve(p > 0 ? p : void 0));
    });
  });
  return ephemeral === void 0 ? void 0 : { port: ephemeral, switched: true };
}
function withPortUrl(baseUrl, port) {
  const u = new URL(baseUrl);
  u.port = String(port);
  return u.toString().replace(/\/+$/, "");
}
function sleepAbortable(ms, signal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
async function queueBusy(baseUrl, timeoutMs = 2e3) {
  try {
    const res = await fetch(`${baseUrl}/queue`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return false;
    return isQueueBusy(await res.json());
  } catch {
    return false;
  }
}
function shouldReclaim(input) {
  if (input.idleShutdownMs <= 0) return false;
  if (input.idledMs < input.idleShutdownMs) return false;
  return !input.busy;
}
function portOf(baseUrl) {
  try {
    const url = new URL(baseUrl);
    return url.port !== "" ? url.port : "8188";
  } catch {
    return "8188";
  }
}
function looksLikeComfy(dir) {
  try {
    if (!fs2.statSync(path2.join(dir, "main.py")).isFile()) return false;
    return fs2.statSync(path2.join(dir, "models")).isDirectory();
  } catch {
    return false;
  }
}
function detectInstallation(extraRoots = []) {
  const candidates = [];
  for (const key of ["COMFYUI_HOME", "COMFYUI_PATH", "COMFYUI_DIR"]) {
    const value = process.env[key];
    if (typeof value === "string" && value.trim() !== "") candidates.push(value.trim());
  }
  for (const root of extraRoots) candidates.push(root);
  const home = homeDir();
  if (home !== "") {
    candidates.push(path2.join(home, "ComfyUI"));
    candidates.push(path2.join(home, "comfyui"));
    candidates.push(path2.join(home, ".dsh-comfyui-workbench", "ComfyUI"));
  }
  const localAppData = process.env.LOCALAPPDATA;
  if (typeof localAppData === "string" && localAppData !== "") {
    candidates.push(path2.join(localAppData, "ComfyUI"));
    candidates.push(path2.join(localAppData, "Programs", "ComfyUI"));
  }
  for (const drive of ["C:", "D:", "E:", "F:"]) {
    candidates.push(path2.join(`${drive}${path2.sep}`, "ComfyUI"));
    candidates.push(path2.join(`${drive}${path2.sep}`, "comfyui"));
    candidates.push(path2.join(`${drive}${path2.sep}`, "ComfyUI_windows_portable", "ComfyUI"));
    candidates.push(...desktopCandidates(`${drive}${path2.sep}`));
  }
  const seen = /* @__PURE__ */ new Set();
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (looksLikeComfy(candidate)) return candidate;
  }
  return void 0;
}
function desktopCandidates(root) {
  const installs = path2.join(root, "Comfy-Desktop", "ComfyUI-Installs");
  let names;
  try {
    names = fs2.readdirSync(installs);
  } catch {
    return [];
  }
  return names.map((name) => path2.join(installs, name, "ComfyUI"));
}
function interpreterOf(dir) {
  const parent = path2.dirname(dir);
  const candidates = [
    path2.join(dir, "venv", "Scripts", "python.exe"),
    path2.join(dir, "venv", "bin", "python"),
    path2.join(dir, "python_embeded", "python.exe"),
    path2.join(dir, ".venv", "Scripts", "python.exe"),
    // Desktop 版：解释器在 ComfyUI 的上一级（ComfyUI-Installs/<实例>/standalone-env）
    path2.join(parent, "standalone-env", "python.exe"),
    path2.join(parent, "standalone-env", "bin", "python")
  ];
  for (const candidate of candidates) {
    try {
      if (fs2.statSync(candidate).isFile()) return candidate;
    } catch {
    }
  }
  return process.platform === "win32" ? "python" : "python3";
}
var ComfySupervisor = class {
  options;
  activeBaseUrl;
  state = "unknown";
  child = null;
  installDir;
  detail = "";
  lastUsedAt = 0;
  starting = null;
  /** 当前 `start()` 轮询的取消信号：`stop()` 触发它立刻唤醒 sleep/中断 probe。 */
  startAbort = null;
  /** 外部实例复查的单飞锁：多个面板同时轮询时只发一次探测。 */
  rechecking = null;
  idleTimer = null;
  constructor(options) {
    this.options = options;
    this.activeBaseUrl = options.baseUrl.replace(/\/+$/, "");
  }
  get preferredBaseUrl() {
    return this.options.baseUrl.replace(/\/+$/, "");
  }
  /** 当前状态快照。 */
  /**
   * 探测到的安装目录（日志文件在它下面的 `user/` 里）。
   *
   * **不能只靠 `start()` 里那次赋值**：外部实例（Desktop 自己起的）根本不会走到
   * `start()`，那时 `installDir` 永远是 undefined，日志就永远读不到 —— 而"想知道
   * 启动进度"恰恰多半发生在外部实例上。所以这里补一次惰性探测。
   */
  installDirOf() {
    if (this.installDir === void 0 && !this.detectTried) {
      this.detectTried = true;
      if (this.options.autoDetect) {
        try {
          this.installDir = (this.options.detect ?? detectInstallation)();
        } catch {
        }
      }
    }
    return this.installDir;
  }
  /** 是否已经尝试过安装探测（负缓存：没装也不能每 2 秒重扫一次盘）。 */
  detectTried = false;
  status() {
    return {
      state: this.state,
      baseUrl: this.activeBaseUrl,
      managed: this.child !== null,
      ...this.child?.pid === void 0 ? {} : { pid: this.child.pid },
      ...this.installDir === void 0 ? {} : { installDir: this.installDir },
      ...this.detail === "" ? {} : { detail: this.detail }
    };
  }
  /**
   * 确保服务可用：外部在跑就直接用；没跑就拉起；拉不起来返回 false。
   *
   * @returns 是否可用。
   */
  async ensureReady() {
    this.lastUsedAt = Date.now();
    if (this.child === null && this.state !== "starting") {
      this.activeBaseUrl = this.preferredBaseUrl;
    }
    if (await probe(this.activeBaseUrl)) {
      if (this.state !== "starting" && this.state !== "ready") {
        const next = this.child === null ? "external" : "ready";
        if (next !== this.state) {
          this.state = next;
          this.detail = next === "external" ? "\u590D\u7528\u5DF2\u5728\u8FD0\u884C\u7684\u5916\u90E8\u5B9E\u4F8B\u3002" : "";
        }
      }
      return true;
    }
    if (this.starting !== null) return await this.starting;
    if (!this.options.autoDetect && this.options.startCommand === void 0) {
      this.state = "failed";
      this.detail = `\u8FDE\u4E0D\u4E0A ${this.activeBaseUrl}\uFF0C\u4E14\u672A\u5F00\u542F\u81EA\u52A8\u63A2\u6D4B\u3002`;
      return false;
    }
    const abort = new AbortController();
    this.startAbort = abort;
    const run = this.start(abort.signal);
    this.starting = run;
    try {
      return await run;
    } finally {
      if (this.starting === run) this.starting = null;
      if (this.startAbort === abort) this.startAbort = null;
    }
  }
  /**
   * 复查"外部实例"是否还在。
   *
   * `external` 是 `ensureReady()` 探测到"别人已经在跑"时的状态，但没有任何事件能
   * 告诉插件那个实例被关掉了 —— 不复查的话，面板会永久停在"外部实例"，启动按钮
   * 也永远不出现，只能重启 Harness 才能恢复。
   *
   * 超时取 **2 秒**（比 `ensureReady` 的 3 秒短）：它挂在一次 GET 上，不能把面板
   * 拖住；本机回环的 `/system_stats` 远低于这个量级，只有防火墙 DROP 或进程卡死
   * 才会走到超时。
   *
   * @param timeoutMs - 探测超时。
   * @returns `'alive'`（仍在运行）| `'gone'`（已退出并切回 `unknown`）| `'not-external'`（当前不是外部实例）。
   */
  async recheckExternal(timeoutMs = 2e3) {
    if (this.rechecking !== null) return await this.rechecking;
    this.rechecking = this.runRecheck(timeoutMs);
    try {
      return await this.rechecking;
    } finally {
      this.rechecking = null;
    }
  }
  async runRecheck(timeoutMs) {
    if (this.state !== "external" || this.child !== null) return "not-external";
    const alive = await probe(this.activeBaseUrl, timeoutMs);
    if (alive) return "alive";
    if (this.state === "external" && this.child === null) {
      this.state = "unknown";
      this.detail = "\u5916\u90E8\u5B9E\u4F8B\u5DF2\u4E0D\u5728\u8FD0\u884C\u3002";
      return "gone";
    }
    return "not-external";
  }
  /** 拉起进程并等待就绪。 */
  async start(signal) {
    if (!this.options.autoStart && this.options.startCommand === void 0) {
      this.state = "failed";
      this.activeBaseUrl = this.preferredBaseUrl;
      this.detail = `\u8FDE\u4E0D\u4E0A ${this.preferredBaseUrl}\uFF0C\u4E14 autoStart \u5DF2\u5173\u95ED\u3002`;
      return false;
    }
    this.state = "starting";
    this.activeBaseUrl = this.preferredBaseUrl;
    const install = this.options.startCommand === void 0 ? detectInstallation() : void 0;
    if (this.options.startCommand === void 0 && install === void 0) {
      this.state = "failed";
      this.detail = "\u6CA1\u6709\u63A2\u6D4B\u5230 ComfyUI \u5B89\u88C5\uFF08\u9700\u8981\u542B main.py \u4E0E models \u76EE\u5F55\uFF09\u3002";
      return false;
    }
    if (install !== void 0) this.installDir = install;
    let targetUrl = this.preferredBaseUrl;
    let targetPort = Number.parseInt(portOf(targetUrl), 10);
    let switchedFrom;
    const loopback = parseLoopbackUrl(this.preferredBaseUrl);
    if (loopback !== void 0) {
      const picked = await pickAvailablePort(loopback.port, loopback.hostname, loopback.bindHost);
      if (signal.aborted) {
        this.activeBaseUrl = this.preferredBaseUrl;
        return false;
      }
      if (picked === void 0) {
        this.state = "failed";
        this.activeBaseUrl = this.preferredBaseUrl;
        this.detail = `\u76EE\u6807\u7AEF\u53E3 ${loopback.port} \u88AB\u5176\u4ED6\u7A0B\u5E8F\u5360\u7528\uFF0C\u4E14\u672A\u80FD\u627E\u5230\u53EF\u7528\u7A7A\u95F2\u7AEF\u53E3\u3002`;
        return false;
      }
      if (picked.switched) {
        switchedFrom = loopback.port;
        targetPort = picked.port;
        targetUrl = withPortUrl(this.preferredBaseUrl, targetPort);
      }
    }
    this.activeBaseUrl = targetUrl;
    const argv = this.options.startCommand !== void 0 ? switchedFrom === void 0 ? [...this.options.startCommand] : rewritePortArgs(this.options.startCommand, targetPort) : [interpreterOf(install), "main.py", "--port", String(targetPort)];
    const cwd = install ?? void 0;
    let spawned;
    try {
      const child = spawn(argv[0], argv.slice(1), {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
        detached: false,
        windowsHide: true,
        env: {
          ...process.env,
          // 不指定的话 Windows 上 Python 按控制台代码页输出（GBK），
          // 面板里就是满屏乱码。统一成 UTF-8，解码侧才稳定。
          PYTHONIOENCODING: "utf-8",
          PYTHONUNBUFFERED: "1"
        }
      });
      this.pipeOutput(child);
      child.on("exit", () => {
        if (this.child === child) {
          this.child = null;
          this.activeBaseUrl = this.preferredBaseUrl;
          this.clearIdleTimer();
          if (this.state === "ready") this.state = "unknown";
          if (this.state === "unknown") this.detail = "\u672C\u63D2\u4EF6\u62C9\u8D77\u7684\u8FDB\u7A0B\u5DF2\u9000\u51FA\u3002";
        }
      });
      spawned = child;
      this.child = child;
      this.detail = switchedFrom === void 0 ? `\u5DF2\u62C9\u8D77\uFF1A${argv.join(" ")}` : `\u539F\u7AEF\u53E3 ${switchedFrom} \u88AB\u5176\u4ED6\u8FDB\u7A0B\u5360\u7528\uFF0C\u5DF2\u81EA\u52A8\u6362\u7AEF\u53E3\u81F3 ${targetUrl} \u62C9\u8D77\u5E76\u7EB3\u7BA1\uFF1A${argv.join(" ")}`;
      this.options.logger?.info?.(`[comfy] \u62C9\u8D77\u670D\u52A1\uFF1A${argv.join(" ")}\uFF08url=${targetUrl}\uFF0Ccwd=${cwd ?? "\u9ED8\u8BA4"}\uFF09`);
    } catch (error) {
      this.state = "failed";
      this.activeBaseUrl = this.preferredBaseUrl;
      this.detail = `\u62C9\u8D77\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`;
      return false;
    }
    const abortIfGone = () => {
      if (signal.aborted) return true;
      if (this.child === spawned) return false;
      if (this.state === "starting" && this.child === null) {
        this.state = "failed";
        this.activeBaseUrl = this.preferredBaseUrl;
        this.detail = "\u8FDB\u7A0B\u5DF2\u9000\u51FA\uFF08\u53EF\u80FD\u7F3A\u5C11\u4F9D\u8D56\u6216\u7AEF\u53E3\u88AB\u5360\u7528\uFF09\u3002";
      }
      return true;
    };
    const deadline = Date.now() + this.options.readyTimeoutMs;
    while (Date.now() < deadline) {
      if (abortIfGone()) return false;
      const ready = await probe(targetUrl, 2e3, signal);
      if (abortIfGone()) return false;
      if (ready) {
        this.state = "ready";
        this.armIdleTimer();
        return true;
      }
      await sleepAbortable(1e3, signal);
    }
    if (abortIfGone()) return false;
    this.state = "failed";
    this.activeBaseUrl = this.preferredBaseUrl;
    this.detail = `\u7B49\u5F85 ${Math.round(this.options.readyTimeoutMs / 1e3)} \u79D2\u4ECD\u672A\u5C31\u7EEA\uFF08${targetUrl}\uFF09\u3002`;
    return false;
  }
  /**
   * 把子进程的 stdout/stderr 接到 options.onOutput。
   *
   * 用 TextDecoder 而不是 `setEncoding('utf8')`：进程退出时可能把多字节字符截断在
   * 半个字符上，`decode(..., { stream: true })` 能跨块拼接，最后再 flush 一次。
   */
  pipeOutput(child) {
    const sink = this.options.onOutput;
    const attach = (stream, readable) => {
      if (readable === null) return;
      const decoder = new TextDecoder("utf-8", { fatal: false });
      readable.on("data", (chunk) => {
        const text = typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
        if (text !== "") sink?.(stream, text);
      });
      readable.on("end", () => {
        const rest = decoder.decode();
        if (rest !== "") sink?.(stream, rest);
      });
      readable.on("error", () => {
      });
    };
    attach("out", child.stdout);
    attach("err", child.stderr);
  }
  /** 启动空闲回收定时器（只针对自己拉起的进程）。 */
  armIdleTimer() {
    if (this.options.idleShutdownMs <= 0 || this.idleTimer !== null) return;
    this.idleTimer = setInterval(() => {
      void this.reclaimIdle();
    }, Math.min(6e4, Math.max(5e3, Math.floor(this.options.idleShutdownMs / 4))));
    this.idleTimer.unref?.();
  }
  /**
  * 到点看一眼，真空闲才回收。
   *
   * 判"空闲"不能只看 `lastUsedAt`：异步提交之后模型不再发任何调用，正在跑图的实例
   * 会被当成空闲。所以先问队列，有活就把计时往后推。
   *
   * **`await` 之后必须复查**：探测要花最多 2 秒，这期间别的工具可能已经调了
   * `ensureReady` 刷新 `lastUsedAt`，旧进程也可能退出、`ensureReady` 又拉起了一个新的。
   * 不复查就会杀掉"刚被用过"或"刚拉起来"的实例 —— 与用户抱怨的症状一模一样。
   */
  async reclaimIdle() {
    const child = this.child;
    if (child === null) {
      this.clearIdleTimer();
      return;
    }
    const idled = Date.now() - this.lastUsedAt;
    if (!shouldReclaim({ idledMs: idled, idleShutdownMs: this.options.idleShutdownMs, busy: false })) return;
    const busy = await queueBusy(this.activeBaseUrl);
    if (busy) {
      this.lastUsedAt = Date.now();
      return;
    }
    if (this.child !== child) return;
    if (!shouldReclaim({
      idledMs: Date.now() - this.lastUsedAt,
      idleShutdownMs: this.options.idleShutdownMs,
      busy: false
    })) return;
    this.stop();
  }
  clearIdleTimer() {
    if (this.idleTimer !== null) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
  }
  /** 停掉自己拉起的进程。外部实例永不触碰。 */
  stop() {
    this.clearIdleTimer();
    const activeAbort = this.startAbort;
    this.startAbort = null;
    this.starting = null;
    activeAbort?.abort();
    this.activeBaseUrl = this.preferredBaseUrl;
    const child = this.child;
    if (child === null) {
      this.detail = "\u6CA1\u6709\u672C\u63D2\u4EF6\u62C9\u8D77\u7684\u8FDB\u7A0B\uFF0C\u672A\u505C\u6B62\u4EFB\u4F55\u4E1C\u897F\u3002";
      return false;
    }
    try {
      child.kill();
    } catch {
    }
    this.child = null;
    this.state = "unknown";
    this.detail = "\u5DF2\u505C\u6B62\u672C\u63D2\u4EF6\u62C9\u8D77\u7684\u8FDB\u7A0B\u3002";
    return true;
  }
  /** 释放定时器（插件卸载时调用）。 */
  dispose() {
    this.clearIdleTimer();
  }
};

// packages/core/src/comfy/doctor.ts
import fs3 from "node:fs";
import path3 from "node:path";
function enumOf(objectInfo, className, input) {
  if (objectInfo === null || typeof objectInfo !== "object") return [];
  const node = objectInfo[className];
  if (node === null || typeof node !== "object") return [];
  const inputs = node.input;
  if (inputs === null || typeof inputs !== "object") return [];
  const bag = inputs;
  for (const group of ["required", "optional"]) {
    const section = bag[group];
    if (section === null || typeof section !== "object") continue;
    const spec = section[input];
    if (!Array.isArray(spec)) continue;
    const first = spec[0];
    if (!Array.isArray(first)) continue;
    return first.filter((item) => typeof item === "string");
  }
  return [];
}
function diffusionModelsOf(objectInfo) {
  if (objectInfo === null || typeof objectInfo !== "object") return [];
  const found = /* @__PURE__ */ new Set();
  for (const name of enumOf(objectInfo, "UNETLoader", "unet_name")) found.add(name);
  for (const name of enumOf(objectInfo, "DiffusionModelLoader", "model_name")) found.add(name);
  for (const name of enumOf(objectInfo, "DiffusionModelLoader", "unet_name")) found.add(name);
  for (const [className, rawNode] of Object.entries(objectInfo)) {
    if (!/(unet|diffusion)/i.test(className)) continue;
    if (rawNode === null || typeof rawNode !== "object") continue;
    const inputs = rawNode.input;
    if (inputs === null || typeof inputs !== "object") continue;
    const bag = inputs;
    for (const group of ["required", "optional"]) {
      const section = bag[group];
      if (section === null || typeof section !== "object") continue;
      for (const [field, spec] of Object.entries(section)) {
        if (!/(unet|diffusion|model|gguf).*name$/i.test(field)) continue;
        if (/^(config_name|weight_dtype)$/i.test(field)) continue;
        if (!Array.isArray(spec) || !Array.isArray(spec[0])) continue;
        for (const item of spec[0]) {
          if (typeof item === "string" && item.trim() !== "") found.add(item);
        }
      }
    }
  }
  return [...found];
}
function gpuSummary(raw) {
  if (raw === null || typeof raw !== "object") return void 0;
  const devices = raw.devices;
  if (!Array.isArray(devices) || devices.length === 0) return void 0;
  const first = devices[0];
  if (first === null || typeof first !== "object") return void 0;
  const device = first;
  const name = typeof device.name === "string" ? device.name : "GPU";
  const total = typeof device.vram_total === "number" ? device.vram_total : 0;
  return { name, vramGb: Math.round(total / 1024 ** 3 * 10) / 10 };
}
async function runDoctor(deps) {
  const items = [];
  const baseUrl = typeof deps.baseUrl === "function" ? deps.baseUrl() : deps.baseUrl;
  let raw = null;
  let serviceOk = false;
  try {
    raw = await deps.systemStats();
    serviceOk = true;
  } catch {
    serviceOk = false;
  }
  items.push(serviceOk ? { id: "service", title: "ComfyUI \u670D\u52A1", level: "ok", detail: `\u5DF2\u8FDE\u4E0A ${baseUrl}` } : {
    id: "service",
    title: "ComfyUI \u670D\u52A1",
    level: "fail",
    detail: `\u8FDE\u4E0D\u4E0A ${baseUrl}`,
    fix: "\u786E\u8BA4 ComfyUI \u5DF2\u542F\u52A8\uFF08\u6216\u5DE5\u4F5C\u53F0\u914D\u7F6E\u91CC autoStart / startCommand \u6B63\u786E\uFF09\uFF0C\u518D\u70B9\u300C\u542F\u52A8 ComfyUI\u300D\u6216\u81EA\u52A8\u63A2\u6D4B\u672C\u673A\u7AEF\u53E3\u3002",
    action: { kind: "discover", label: "\u81EA\u52A8\u63A2\u6D4B\u670D\u52A1" }
  });
  let objectInfo = null;
  try {
    objectInfo = await deps.objectInfo();
  } catch {
    objectInfo = null;
  }
  const checkpoints = enumOf(objectInfo, "CheckpointLoaderSimple", "ckpt_name");
  const diffusionModels = diffusionModelsOf(objectInfo);
  const modelDetail = checkpoints.length > 0 && diffusionModels.length > 0 ? `\u68C0\u6D4B\u5230 ${checkpoints.length} \u4E2A checkpoint\u3001${diffusionModels.length} \u4E2A diffusion_models` : checkpoints.length > 0 ? `\u68C0\u6D4B\u5230 ${checkpoints.length} \u4E2A checkpoint` : `\u68C0\u6D4B\u5230 ${diffusionModels.length} \u4E2A diffusion_models\uFF08UNET/Diffusion\uFF09`;
  items.push(checkpoints.length > 0 || diffusionModels.length > 0 ? { id: "models", title: "\u53EF\u7528\u6A21\u578B", level: "ok", detail: modelDetail } : {
    id: "models",
    title: "\u53EF\u7528\u6A21\u578B",
    level: objectInfo === null ? "warn" : "fail",
    detail: objectInfo === null ? "\u62FF\u4E0D\u5230\u8282\u70B9\u5B9A\u4E49\uFF0C\u65E0\u6CD5\u786E\u8BA4\u6A21\u578B" : "\u4E00\u4E2A\u53EF\u7528\u5E95\u6A21\uFF08checkpoint / diffusion_models\uFF09\u90FD\u6CA1\u68C0\u6D4B\u5230",
    fix: "\u628A .safetensors / .ckpt / .gguf \u653E\u8FDB ComfyUI \u7684 models/checkpoints \u6216 models/diffusion_models\uFF0C\u7136\u540E\u91CD\u8DD1\u81EA\u68C0\u3002"
  });
  let count = 0;
  try {
    count = deps.workflowCount();
  } catch {
    count = 0;
  }
  items.push(count > 0 ? { id: "workflows", title: "\u5DE5\u4F5C\u6D41\u6A21\u677F", level: "ok", detail: `\u5DF2\u542F\u7528 ${count} \u4E2A` } : {
    id: "workflows",
    title: "\u5DE5\u4F5C\u6D41\u6A21\u677F",
    level: "warn",
    detail: "\u5DE5\u4F5C\u6D41\u5E93\u662F\u7A7A\u7684",
    fix: "\u7528\u300C\u4E00\u952E\u751F\u6210\u57FA\u7840\u6A21\u677F\u300D\u6309\u672C\u673A\u6A21\u578B\u751F\u6210\u57FA\u7840\u5DE5\u4F5C\u6D41\uFF0C\u6216\u4ECE ComfyUI \u5BFC\u51FA\u4E00\u4EFD\u5BFC\u5165\u3002",
    action: { kind: "bootstrap", label: "\u4E00\u952E\u751F\u6210\u57FA\u7840\u6A21\u677F" }
  });
  let writable = true;
  try {
    deps.assertWritable(deps.outputDir);
  } catch {
    writable = false;
  }
  items.push(writable ? { id: "output", title: "\u4EA7\u7269\u76EE\u5F55", level: "ok", detail: deps.outputDir } : {
    id: "output",
    title: "\u4EA7\u7269\u76EE\u5F55",
    level: "fail",
    detail: `${deps.outputDir} \u4E0D\u53EF\u5199`,
    fix: "\u6539\u914D\u7F6E\u91CC\u7684 outputDir\uFF0C\u6216\u7ED9\u5B83\u5199\u6743\u9650\u3002",
    action: { kind: "open-settings", label: "\u67E5\u770B\u914D\u7F6E" }
  });
  const gpu = gpuSummary(raw);
  items.push(gpu === void 0 ? { id: "gpu", title: "\u663E\u5B58", level: "warn", detail: "\u8BFB\u4E0D\u5230\u663E\u5361\u4FE1\u606F\uFF08\u4E0D\u5F71\u54CD\u51FA\u56FE\uFF09" } : {
    id: "gpu",
    title: "\u663E\u5B58",
    level: gpu.vramGb >= 6 ? "ok" : "warn",
    detail: `${gpu.name} \xB7 ${gpu.vramGb} GB`,
    ...gpu.vramGb >= 6 ? {} : { fix: "\u663E\u5B58\u504F\u5C0F\uFF0CSDXL \u53EF\u80FD OOM\uFF1B\u53EF\u4EE5\u6539\u7528 SD1.5 \u6216\u66F4\u5C0F\u7684\u5206\u8FA8\u7387\u3002" }
  });
  const hostErrors = typeof deps.hostContractErrors === "function" ? deps.hostContractErrors() : deps.hostContractErrors ?? [];
  if (hostErrors.length > 0) {
    const hasFatal = hostErrors.some((issue) => issue.severity === "fatal");
    const summary = hostErrors.map((issue) => `${issue.capability}.${issue.feature}\uFF08\u671F\u671B ${issue.expected}\uFF0C\u5B9E\u9645 ${issue.actual}\uFF09`).join("\uFF1B");
    items.push({
      id: "host",
      title: "\u5BBF\u4E3B\u63A5\u53E3\u5951\u7EA6",
      level: hasFatal ? "fail" : "warn",
      detail: `\u68C0\u6D4B\u5230 ${hostErrors.length} \u9879\u5BBF\u4E3B\u5951\u7EA6\u5F02\u5E38\uFF1A${summary}`,
      fix: "\u5BBF\u4E3B\u6216\u53EF\u9009\u6269\u5C55\u63A5\u53E3\u4E0E\u5DE5\u4F5C\u53F0\u9884\u671F\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u6838\u5BF9\u5BBF\u4E3B\u7248\u672C\u6216\u66F4\u65B0\u63D2\u4EF6\u3002",
      action: { kind: "copy-report", label: "\u590D\u5236\u5951\u7EA6\u62A5\u544A" }
    });
  }
  return {
    ok: items.every((item) => item.level !== "fail"),
    items,
    ...hostErrors.length > 0 ? { hostContractErrors: [...hostErrors] } : {}
  };
}
function txt2imgWorkflow(checkpoint) {
  return {
    4: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint } },
    6: { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
    7: { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
    5: { class_type: "EmptyLatentImage", inputs: { width: 832, height: 1216, batch_size: 1 } },
    3: {
      class_type: "KSampler",
      inputs: {
        seed: 0,
        steps: 20,
        cfg: 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 1,
        model: ["4", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["5", 0]
      }
    },
    8: { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    9: { class_type: "SaveImage", inputs: { filename_prefix: "ComfyUI", images: ["8", 0] } }
  };
}
function img2imgWorkflow(checkpoint) {
  return {
    4: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint } },
    6: { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
    7: { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
    10: { class_type: "LoadImage", inputs: { image: "" } },
    11: { class_type: "VAEEncode", inputs: { pixels: ["10", 0], vae: ["4", 2] } },
    3: {
      class_type: "KSampler",
      inputs: {
        seed: 0,
        steps: 20,
        cfg: 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 0.6,
        model: ["4", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["11", 0]
      }
    },
    8: { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    9: { class_type: "SaveImage", inputs: { filename_prefix: "ComfyUI", images: ["8", 0] } }
  };
}
function inpaintWorkflow(checkpoint) {
  return {
    ...img2imgWorkflow(checkpoint),
    // 局部重绘 = 图生图 + 噪声蒙版；denoise 要够高，否则蒙版区几乎不变
    12: { class_type: "LoadImageMask", inputs: { image: "", channel: "alpha" } },
    13: { class_type: "SetLatentNoiseMask", inputs: { samples: ["11", 0], mask: ["12", 0] } },
    3: {
      class_type: "KSampler",
      inputs: {
        seed: 0,
        steps: 20,
        cfg: 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 0.85,
        model: ["4", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["13", 0]
      }
    }
  };
}
function unetTxt2imgWorkflow(unet, clip, vae) {
  return {
    1: { class_type: "UNETLoader", inputs: { unet_name: unet, weight_dtype: "default" } },
    2: { class_type: "CLIPLoader", inputs: { clip_name: clip, type: "stable_diffusion" } },
    3: { class_type: "VAELoader", inputs: { vae_name: vae } },
    4: { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["2", 0] } },
    5: { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["2", 0] } },
    6: { class_type: "EmptyLatentImage", inputs: { width: 1024, height: 1024, batch_size: 1 } },
    7: {
      class_type: "KSampler",
      inputs: {
        seed: 0,
        steps: 20,
        cfg: 3.5,
        sampler_name: "euler",
        scheduler: "simple",
        denoise: 1,
        model: ["1", 0],
        positive: ["4", 0],
        negative: ["5", 0],
        latent_image: ["6", 0]
      }
    },
    8: { class_type: "VAEDecode", inputs: { samples: ["7", 0], vae: ["3", 0] } },
    9: { class_type: "SaveImage", inputs: { filename_prefix: "ComfyUI", images: ["8", 0] } }
  };
}
var TEMPLATES = [
  {
    kind: "txt2img",
    id: "quick-txt2img",
    title: "\u5FEB\u901F\u6587\u751F\u56FE",
    description: "\u6700\u5C0F\u53EF\u7528\u6587\u751F\u56FE\uFF1A\u586B vars.prompt \u5C31\u80FD\u8DD1\u3002",
    skill: "## \u4F7F\u7528\u8BF4\u660E\n- \u901A\u8FC7 `vars.prompt` \u4F20\u5165\u82F1\u6587\u63CF\u8FF0\u8BCD\u6216 tag\uFF0C`vars.negative_prompt` \u53EF\u586B\u53CD\u5411\u8BCD\u3002\n- \u9ED8\u8BA4 832\xD71216\u300120 \u6B65\u3001CFG 7\u3002\n",
    build: txt2imgWorkflow
  },
  {
    kind: "img2img",
    id: "quick-img2img",
    title: "\u5FEB\u901F\u56FE\u751F\u56FE",
    description: "\u5E26\u4E00\u5F20\u53C2\u8003\u56FE\u91CD\u7ED8\uFF08denoise 0.6\uFF09\u3002vars.image \u8981\u586B ComfyUI \u91CC\u7684\u8F93\u5165\u56FE\u540D\u3002",
    skill: "## \u4F7F\u7528\u8BF4\u660E\n- `vars.image` \u4F20\u53C2\u8003\u56FE\uFF08\u5EFA\u8BAE\u76F4\u63A5\u4F20\u56FE\u7247\u6587\u4EF6\u540D\u6216 uploads \u8DEF\u5F84\uFF09\uFF0C`denoise` \u9ED8\u8BA4 `0.6`\u3002\n",
    build: img2imgWorkflow
  },
  {
    kind: "inpaint",
    id: "quick-inpaint",
    title: "\u5FEB\u901F\u5C40\u90E8\u91CD\u7ED8",
    description: "\u56FE + \u8499\u7248\u91CD\u7ED8\uFF08denoise 0.85\uFF09\u3002vars.image / vars.mask \u90FD\u8981\u586B\u3002",
    skill: "## \u4F7F\u7528\u8BF4\u660E\n- \u9700\u540C\u65F6\u63D0\u4F9B `vars.image` \u539F\u56FE\u4E0E `vars.mask` \u9ED1\u767D\u906E\u7F69\uFF08\u767D\u8272\u533A\u57DF\u91CD\u7ED8\uFF09\uFF0C\u9ED8\u8BA4 `denoise` \u4E3A `0.85`\u3002\n",
    build: inpaintWorkflow
  }
];
function writeTemplateSet(dir, id, workflow, meta, skillText) {
  const file = path3.join(dir, `${id}.json`);
  if (fs3.existsSync(file)) return "skipped";
  try {
    fs3.writeFileSync(file, `${JSON.stringify(workflow, null, 2)}
`, "utf8");
    fs3.writeFileSync(
      path3.join(dir, `${id}.meta.json`),
      `${JSON.stringify({ title: meta.title, description: meta.description, enabled: true }, null, 2)}
`,
      "utf8"
    );
    const skillFile = path3.join(dir, `${id}.skill.md`);
    if (!fs3.existsSync(skillFile) && skillText.trim() !== "") {
      fs3.writeFileSync(skillFile, skillText, "utf8");
    }
    return "created";
  } catch {
    return "failed";
  }
}
function bootstrapWorkflows(options) {
  const checkpoint = options.checkpoints[0];
  const unet = options.diffusionModels?.[0];
  if ((checkpoint === void 0 || checkpoint === "") && (unet === void 0 || unet === "")) {
    return { created: [], skipped: [], blocked: "\u6CA1\u6709\u53EF\u7528\u7684 checkpoint \u6216 diffusion_models\uFF0C\u8BF7\u5148\u653E\u4E00\u4E2A\u5E95\u6A21\u8FDB ComfyUI\u3002" };
  }
  try {
    fs3.mkdirSync(options.dir, { recursive: true });
  } catch {
    return { created: [], skipped: [], blocked: `\u5DE5\u4F5C\u6D41\u76EE\u5F55\u4E0D\u53EF\u5199\uFF1A${options.dir}` };
  }
  const wanted = typeof options.kinds === "undefined" ? void 0 : new Set(options.kinds);
  const created = [];
  const skipped = [];
  if (checkpoint !== void 0 && checkpoint !== "") {
    for (const template of TEMPLATES) {
      if (wanted !== void 0 && !wanted.has(template.kind)) continue;
      const outcome = writeTemplateSet(
        options.dir,
        template.id,
        template.build(checkpoint),
        { title: template.title, description: template.description },
        template.skill
      );
      if (outcome === "created") created.push(template.id);
      else if (outcome === "skipped") skipped.push(template.id);
    }
    return { created, skipped };
  }
  const clip = options.clips?.[0];
  const vae = options.vaes?.[0];
  if (clip === void 0 || clip === "" || vae === void 0 || vae === "") {
    const missingParts = [
      ...clip === void 0 || clip === "" ? ["CLIP\uFF08models/clip\uFF09"] : [],
      ...vae === void 0 || vae === "" ? ["VAE\uFF08models/vae\uFF09"] : []
    ];
    return {
      created: [],
      skipped: [],
      blocked: `\u68C0\u6D4B\u5230 UNET/Diffusion \u6A21\u578B\u300C${unet}\u300D\uFF0C\u4F46\u7F3A\u5C11\u914D\u5957\u7684 ${missingParts.join("\u3001")}\uFF0C\u65E0\u6CD5\u751F\u6210\u72EC\u7ACB UNET \u6587\u751F\u56FE\u6A21\u677F\u3002`
    };
  }
  if (wanted === void 0 || wanted.has("txt2img")) {
    const outcome = writeTemplateSet(
      options.dir,
      "quick-unet-txt2img",
      unetTxt2imgWorkflow(unet, clip, vae),
      {
        title: "\u5FEB\u901F UNET \u6587\u751F\u56FE",
        description: `\u57FA\u4E8E ${unet} \u7684\u72EC\u7ACB UNET/Diffusion \u6587\u751F\u56FE\uFF1A\u586B vars.prompt \u5C31\u80FD\u8DD1\u3002`
      },
      `## \u4F7F\u7528\u8BF4\u660E
- \u5F53\u524D\u5E95\u6A21\uFF1A\`${unet}\`\uFF08CLIP: \`${clip}\`\uFF0CVAE: \`${vae}\`\uFF09\u3002
- \u9ED8\u8BA4 1024\xD71024\u300120 \u6B65\u3001CFG 3.5\uFF08euler / simple\uFF09\u3002
`
    );
    if (outcome === "created") created.push("quick-unet-txt2img");
    else if (outcome === "skipped") skipped.push("quick-unet-txt2img");
  }
  return { created, skipped };
}

// packages/core/src/comfy/discover.ts
import fs4 from "node:fs";
import path4 from "node:path";
var DEFAULT_PROBES = [
  { baseUrl: "http://127.0.0.1:8188", label: "\u6807\u51C6\u7AEF\u53E3 (:8188)" },
  { baseUrl: "http://127.0.0.1:8000", label: "ComfyUI Desktop (:8000)" }
];
async function fetchStatsDefault(url, timeoutMs = 1500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${url}/system_stats`, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function osCandidateDirs(platform = process.platform) {
  const home = homeDir();
  const out = [];
  if (platform === "win32") {
    const localApp = process.env.LOCALAPPDATA ?? path4.join(home, "AppData", "Local");
    out.push(
      path4.join(localApp, "Programs", "ComfyUI", "resources", "ComfyUI"),
      path4.join(home, "Documents", "ComfyUI"),
      "D:\\ComfyUI",
      "C:\\ComfyUI"
    );
  } else if (platform === "darwin") {
    out.push(
      "/Applications/ComfyUI.app/Contents/Resources/ComfyUI",
      path4.join(home, "Documents", "ComfyUI"),
      path4.join(home, "ComfyUI")
    );
  } else {
    out.push(
      path4.join(home, "ComfyUI"),
      "/opt/ComfyUI"
    );
  }
  return out;
}
function isComfyInstallDir(dir) {
  try {
    return fs4.existsSync(path4.join(dir, "main.py")) && fs4.existsSync(path4.join(dir, "models"));
  } catch {
    return false;
  }
}
async function discoverComfyInstances(options = {}) {
  const probeList = [...options.probes ?? DEFAULT_PROBES];
  const cur = options.currentBaseUrl?.replace(/\/+$/, "").trim();
  if (cur !== void 0 && cur !== "" && !probeList.some((item) => item.baseUrl === cur)) {
    probeList.unshift({ baseUrl: cur, label: `\u5F53\u524D\u914D\u7F6E (${cur})` });
  }
  const fetchStats = options.fetchStats ?? fetchStatsDefault;
  const probedEndpoints = await Promise.all(probeList.map(async (item) => {
    const raw = await fetchStats(item.baseUrl).catch(() => null);
    const reachable = isComfySystemStats(raw);
    const gpu = reachable ? gpuSummary(raw) : void 0;
    return {
      baseUrl: item.baseUrl,
      label: item.label,
      reachable,
      ...gpu === void 0 ? {} : { gpuSummary: `${gpu.name} \xB7 ${gpu.vramGb} GB` }
    };
  }));
  const detected = (options.detectDir ?? detectInstallation)();
  const candidatesSet = /* @__PURE__ */ new Set();
  if (detected !== void 0) candidatesSet.add(detected);
  for (const dir of [...options.extraCandidates ?? [], ...osCandidateDirs()]) {
    if (isComfyInstallDir(dir)) candidatesSet.add(dir);
  }
  const installCandidates = [...candidatesSet];
  const recommendedBaseUrl = probedEndpoints.find((item) => item.reachable)?.baseUrl;
  return {
    probedEndpoints,
    ...recommendedBaseUrl === void 0 ? {} : { recommendedBaseUrl },
    ...installCandidates[0] === void 0 ? {} : { installDir: installCandidates[0] },
    installCandidates
  };
}

// packages/core/src/comfy/upload.ts
import fs5 from "node:fs";
import path5 from "node:path";
var UPLOAD_MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".avif": "image/avif",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".opus": "audio/opus"
};
function uploadMimeOf(filePath) {
  return UPLOAD_MIME_BY_EXT[path5.extname(filePath).toLowerCase()] ?? "application/octet-stream";
}
async function ensureComfyImage(client, value) {
  const looksLocal = /[\\/]/.test(value) || path5.isAbsolute(value);
  if (!looksLocal) return value;
  let bytes;
  try {
    bytes = fs5.readFileSync(value);
  } catch (error) {
    throw new RunError(
      "variable_type",
      `\u8BFB\u4E0D\u5230\u8FD9\u4E2A\u8F93\u5165\u6587\u4EF6\uFF1A${value}`,
      "\u786E\u8BA4\u6587\u4EF6\u8FD8\u5728\uFF1B\u4E0A\u4F20\u5668\u7ED9\u7684\u8DEF\u5F84\u4F1A\u843D\u5728\u63D2\u4EF6\u7684 uploads \u76EE\u5F55\u91CC\u3002",
      error
    );
  }
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(bytes)], { type: uploadMimeOf(value) }), path5.basename(value));
  form.append("overwrite", "true");
  const res = await client.uploadImage(form);
  const subfolder = res.subfolder === "" ? "" : `${res.subfolder}/`;
  return `${subfolder}${res.name}`;
}
async function materializeImages(client, vars, imageSlots) {
  const next = { ...vars };
  const notes = [];
  for (const name of imageSlots) {
    const value = next[name];
    if (typeof value !== "string" || value === "") continue;
    const before = value;
    const after = await ensureComfyImage(client, value);
    if (after !== before) {
      next[name] = after;
      notes.push(`${name}\uFF1A\u672C\u5730\u6587\u4EF6\u5DF2\u9001\u8FDB ComfyUI \u7684 input\uFF0C\u63D0\u4EA4\u65F6\u7528\u6587\u4EF6\u540D ${after}\u3002`);
    }
  }
  return { vars: next, notes };
}

// packages/core/src/comfy/models.ts
var MODEL_FIELD = /(ckpt|checkpoint|unet|diffusion|gguf|model|lora|vae).*name$/i;
var CONFIG_FIELD = /^(config_name|weight_dtype|upscale_method)$/i;
var TEMPLATE_PLACEHOLDER = /\{\{[^{}]+\}\}/;
function availableModels(info) {
  const names = /* @__PURE__ */ new Set();
  for (const node of Object.values(info)) {
    const bags = [node.input?.required, node.input?.optional];
    for (const bag of bags) {
      if (bag === void 0 || bag === null) continue;
      for (const [field, decl] of Object.entries(bag)) {
        if (CONFIG_FIELD.test(field) || !MODEL_FIELD.test(field)) continue;
        if (!Array.isArray(decl) || !Array.isArray(decl[0])) continue;
        for (const candidate of decl[0]) {
          if (typeof candidate === "string" && candidate !== "") names.add(candidate);
        }
      }
    }
  }
  return names;
}
function missingModels(models, available) {
  const missing = [];
  for (const model of models) {
    if (model.name === "" || TEMPLATE_PLACEHOLDER.test(model.name)) continue;
    if (available.has(model.name)) continue;
    missing.push(model.name);
  }
  return missing;
}
function suggestModels(available, kind, limit = 3) {
  const all = [...available];
  if (kind === "checkpoint") {
    return all.filter((name) => /\.(safetensors|ckpt)$/i.test(name) && !/(lora|upscale|vae|realesrgan|control)/i.test(name)).slice(0, limit);
  }
  return all.slice(0, limit);
}

// packages/core/src/comfy/catalog.ts
import fs6 from "node:fs";
import "node:path";
var KIND_RULES = [
  ["lora", /lora/i],
  ["vae", /vae/i],
  ["controlnet", /control/i],
  ["upscaler", /upscal|realesrgan|esrgan|swinir/i],
  ["checkpoint", /ckpt|checkpoint|unet|diffusion_model/i]
];
var NOT_MODEL_FIELD = /^(sampler|scheduler|clip_skip|seed|steps|cfg)|(dtype|device|upscale_method|method|crop|config_name|precision|format|mode|strength|weight)$/i;
function looksLikeModelField(field) {
  if (NOT_MODEL_FIELD.test(field)) return false;
  return /(_name|_file|_path)\d*$/i.test(field);
}
function kindOf(nodeType, field) {
  if (looksLikeModelField(field) === false) return void 0;
  const combined = `${nodeType} ${field}`;
  for (const [kind, pattern] of KIND_RULES) {
    if (pattern.test(combined)) return kind;
  }
  return "other";
}
function readTriggers(file) {
  if (fs6.existsSync(file) === false) return { triggers: {} };
  let parsed;
  try {
    parsed = JSON.parse(fs6.readFileSync(file, "utf8"));
  } catch (error) {
    return {
      triggers: {},
      error: `\u89E6\u53D1\u8BCD\u6587\u4EF6\u4E0D\u662F\u5408\u6CD5 JSON\uFF1A${error instanceof Error ? error.message : String(error)}`
    };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { triggers: {}, error: '\u89E6\u53D1\u8BCD\u6587\u4EF6\u5E94\u8BE5\u662F\u4E00\u4E2A\u5BF9\u8C61\uFF1A{"\u6A21\u578B\u540D": "\u89E6\u53D1\u8BCD"}\u3002' };
  }
  const triggers = {};
  for (const [name, value] of Object.entries(parsed)) {
    const text = typeof value === "string" ? value : value !== null && typeof value === "object" && typeof value.triggers === "string" ? value.triggers : void 0;
    if (text !== void 0 && text.trim() !== "") triggers[name] = text.trim();
  }
  return { triggers };
}
function catalogModels(info, triggerFile) {
  const byKind = {
    checkpoint: /* @__PURE__ */ new Set(),
    lora: /* @__PURE__ */ new Set(),
    vae: /* @__PURE__ */ new Set(),
    controlnet: /* @__PURE__ */ new Set(),
    upscaler: /* @__PURE__ */ new Set(),
    other: /* @__PURE__ */ new Set()
  };
  for (const [nodeType, node] of Object.entries(info)) {
    for (const bag of [node.input?.required, node.input?.optional]) {
      if (bag === void 0 || bag === null) continue;
      for (const [field, decl] of Object.entries(bag)) {
        if (Array.isArray(decl) === false || Array.isArray(decl[0]) === false) continue;
        const kind = kindOf(nodeType, field);
        if (kind === void 0) continue;
        for (const candidate of decl[0]) {
          if (typeof candidate === "string" && candidate.trim() !== "") byKind[kind].add(candidate);
        }
      }
    }
  }
  const sorted = {
    checkpoint: [...byKind.checkpoint].sort(),
    lora: [...byKind.lora].sort(),
    vae: [...byKind.vae].sort(),
    controlnet: [...byKind.controlnet].sort(),
    upscaler: [...byKind.upscaler].sort(),
    other: [...byKind.other].sort()
  };
  const counts = {};
  for (const [kind, list] of Object.entries(sorted)) {
    if (list.length > 0) counts[kind] = list.length;
  }
  const { triggers, error } = readTriggers(triggerFile);
  return {
    byKind: sorted,
    counts,
    triggers,
    triggerFile,
    ...error === void 0 ? {} : { triggerError: error }
  };
}

// packages/core/src/workflow/detect.ts
function detectFormat(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return "invalid";
  const bag = value;
  if (Array.isArray(bag.nodes) && Array.isArray(bag.links)) return "ui";
  const entries = Object.entries(bag);
  if (entries.length === 0) return "invalid";
  let nodeLike = 0;
  for (const [, node] of entries) {
    if (node === null || typeof node !== "object") continue;
    const candidate = node;
    if (typeof candidate.class_type === "string" && candidate.inputs !== null && typeof candidate.inputs === "object") {
      nodeLike += 1;
    }
  }
  return nodeLike > 0 && nodeLike === entries.length ? "api" : "invalid";
}

// packages/core/src/workflow/infer.ts
var INTERNAL_INPUT = [
  /^(ckpt_name|unet_name|model_name|lora_name|vae_name|control_net_name|clip_name|style_model_name)$/i,
  /^(vae|clip|batch_size|filename_prefix|sampler_state|widgets_values|noise_seed_offset)$/i,
  /^(save_prefix|save_to_comfyui|output_dir|control_after_generate|upload)$/i,
  /^(Select to add (LoRA|Wildcard)|lora_syntax|wildcard_mode)$/i
];
var LOADER_ENV_INPUT = /^(weight_dtype|dtype|device|device_mode|load_device|offload_device|attention_mode|sage_attention)$/i;
function isInternalNodeInput(classType, key, node) {
  if (/(Loader|Provider|TorchCompile|PatchModel)/i.test(classType) && LOADER_ENV_INPUT.test(key)) {
    return true;
  }
  if (/CLIPLoader/i.test(classType) && /^type$/i.test(key)) {
    return true;
  }
  if (key.toLowerCase() === "populated_text" && typeof node.inputs.wildcard_text === "string") {
    return true;
  }
  return false;
}
var MAX_TRACE_DEPTH = 9;
var TEXT_INPUT_KEY = /^(text|prompt|text_g|text_l|positive|negative|caption|string|clip_l|t5xxl|wildcard_text|populated_text)$/i;
var NON_TEXT_BRANCH_KEY = /^(model|clip|vae|latent|latent_image|sigmas|noise|guider|samples|images|pixels|mask)$/i;
function isLink(value) {
  return Array.isArray(value) && value.length === 2 && typeof value[1] === "number" && (typeof value[0] === "string" || typeof value[0] === "number");
}
function nodesOf(workflow) {
  const out = [];
  for (const [id, node] of Object.entries(workflow)) {
    if (node === null || typeof node !== "object") continue;
    if (typeof node.class_type !== "string") continue;
    if (node.inputs === null || typeof node.inputs !== "object") continue;
    out.push([id, node]);
  }
  return out;
}
function titleOf(node) {
  const title = node._meta !== void 0 && node._meta !== null ? node._meta.title : void 0;
  if (typeof title === "string" && title.trim() !== "") return title;
  return typeof node.class_type === "string" ? node.class_type : "node";
}
function traceText(byId, link, depth = 0, visited = /* @__PURE__ */ new Set()) {
  if (depth > MAX_TRACE_DEPTH || !isLink(link)) return [];
  const nodeId = String(link[0]);
  if (visited.has(nodeId)) return [];
  visited.add(nodeId);
  const node = byId.get(nodeId);
  if (node === void 0) return [];
  const classType = typeof node.class_type === "string" ? node.class_type : "";
  if (/ConditioningZeroOut/i.test(classType)) return [];
  const direct = [];
  for (const [key, value] of Object.entries(node.inputs)) {
    if (typeof value === "string" && TEXT_INPUT_KEY.test(key)) {
      direct.push({ nodeId, key });
    }
  }
  if (direct.length > 0) {
    const hasWildcard = direct.some((item) => item.key.toLowerCase() === "wildcard_text");
    return hasWildcard ? direct.filter((item) => item.key.toLowerCase() !== "populated_text") : direct;
  }
  for (const [key, value] of Object.entries(node.inputs)) {
    if (!isLink(value) || NON_TEXT_BRANCH_KEY.test(key)) continue;
    const found = traceText(byId, value, depth + 1, visited);
    if (found.length > 0) return found;
  }
  return [];
}
function collectPromptBindings(nodes, byId) {
  const positive = /* @__PURE__ */ new Set();
  const negative = /* @__PURE__ */ new Set();
  const traceInto = (target, link, skip) => {
    if (link === void 0) return;
    for (const hit of traceText(byId, link)) {
      const bindKey = `${hit.nodeId}.inputs.${hit.key}`;
      if (skip === void 0 || !skip.has(bindKey)) target.add(bindKey);
    }
  };
  const tracePipeOrDirect = (link, kind) => {
    if (!isLink(link)) return;
    const srcNode = byId.get(String(link[0]));
    const srcClass = typeof srcNode?.class_type === "string" ? srcNode.class_type : "";
    if (/(ToBasicPipe|EditBasicPipe)/i.test(srcClass) && srcNode !== void 0) {
      if (kind === "positive") traceInto(positive, srcNode.inputs.positive);
      else traceInto(negative, srcNode.inputs.negative, positive);
      return;
    }
    if (kind === "positive") traceInto(positive, link);
    else traceInto(negative, link, positive);
  };
  for (const [, node] of nodes) {
    const classType = typeof node.class_type === "string" ? node.class_type : "";
    const isSamplerOrGuider = /(sampler|guider|fluxguidance)/i.test(classType);
    const isDetailer = /detailer/i.test(classType);
    const isBasicPipe = /(ToBasicPipe|EditBasicPipe)/i.test(classType);
    if (!isSamplerOrGuider && !isDetailer && !isBasicPipe) continue;
    if (/dualcfgguider/i.test(classType)) {
      traceInto(positive, node.inputs.cond1);
      traceInto(positive, node.inputs.cond2);
      traceInto(negative, node.inputs.negative, positive);
      continue;
    }
    const posLink = node.inputs.positive ?? (/(basicguider|fluxguidance)/i.test(classType) ? node.inputs.conditioning : void 0);
    if (posLink !== void 0) {
      tracePipeOrDirect(posLink, "positive");
    } else if (node.inputs.basic_pipe !== void 0) {
      tracePipeOrDirect(node.inputs.basic_pipe, "positive");
    }
    if (node.inputs.negative !== void 0) {
      tracePipeOrDirect(node.inputs.negative, "negative");
    } else if (node.inputs.basic_pipe !== void 0) {
      tracePipeOrDirect(node.inputs.basic_pipe, "negative");
    }
  }
  return { positive, negative };
}
function imageKindOf(key, value) {
  const nameHit = /(input_?image|image|mask|init_image|reference)/i.test(key);
  const pathHit = typeof value === "string" && /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(value);
  if (!nameHit && !pathHit) return void 0;
  return /mask/i.test(key) ? "mask" : "image";
}
function isAudioInput(key, value, classType = "") {
  if (typeof value !== "string") return false;
  if (/\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i.test(value.trim())) return true;
  if (/^(audio|audio_?file|audio_?path|input_?audio|ref_?audio|reference_?audio)$/i.test(key)) return true;
  if (/loadaudio/i.test(classType) && /^(file|path)$/i.test(key)) return true;
  return false;
}
function typeOf(key, value, classType = "") {
  if (isAudioInput(key, value, classType)) return "audio";
  const image = imageKindOf(key, value);
  if (image !== void 0) return image;
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return void 0;
}
var MODEL_RULES = [
  { pattern: /checkpoint/i, fields: ["ckpt_name"], kind: "checkpoint" },
  { pattern: /(unet|diffusion)/i, fields: ["unet_name", "model_name"], kind: "diffusion" },
  { pattern: /lora/i, fields: ["lora_name"], kind: "lora" },
  { pattern: /vae/i, fields: ["vae_name"], kind: "vae" },
  { pattern: /upscale/i, fields: ["model_name"], kind: "upscale" }
];
var MODEL_EXT2 = /\.(safetensors|ckpt|pt|pth|gguf|bin)$/i;
var TEMPLATE_PLACEHOLDER2 = /\{\{[^{}]+\}\}/;
function inferModels(nodes) {
  const found = [];
  for (const [id, node] of nodes) {
    const classType = typeof node.class_type === "string" ? node.class_type : "";
    const rule = MODEL_RULES.find((entry) => entry.pattern.test(classType));
    for (const key of rule?.fields ?? []) {
      const value = node.inputs[key];
      if (typeof value === "string" && value !== "" && !TEMPLATE_PLACEHOLDER2.test(value)) {
        found.push({ name: value, kind: rule?.kind ?? "other", nodeId: id });
        break;
      }
    }
    if (rule !== void 0) continue;
    for (const [key, value] of Object.entries(node.inputs)) {
      if (/(ckpt|checkpoint|unet|model|lora|vae).*name$/i.test(key) && typeof value === "string" && !TEMPLATE_PLACEHOLDER2.test(value) && MODEL_EXT2.test(value)) {
        found.push({ name: value, kind: "other", nodeId: id });
        break;
      }
    }
  }
  const primary = found.find((entry) => entry.kind === "checkpoint") ?? found.find((entry) => entry.kind === "diffusion") ?? found[0];
  if (primary !== void 0) primary.primary = true;
  const seen = /* @__PURE__ */ new Set();
  return found.filter((entry) => {
    const key = `${entry.kind}|${entry.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function referencedIds(nodes) {
  const used = /* @__PURE__ */ new Set();
  for (const [, node] of nodes) {
    for (const value of Object.values(node.inputs)) {
      if (isLink(value)) used.add(String(value[0]));
    }
  }
  return used;
}
function outputKindOf(classType) {
  if (/video|animated|gif|mp4|webm|h264/i.test(classType)) return "video";
  if (/audio|sound|wave|mp3|flac/i.test(classType)) return "audio";
  if (/image|png|jpeg|webp|preview|save/i.test(classType)) return "image";
  return "file";
}
function inferOutputs(nodes, notes) {
  const used = referencedIds(nodes);
  const terminals = nodes.filter(([id]) => !used.has(id));
  const outputs = [];
  for (const [id, node] of terminals) {
    const classType = typeof node.class_type === "string" ? node.class_type : "";
    if (/loader|encode|sampler|conditioning|lora|vae|clip/i.test(classType) && !/save|preview|combine|output/i.test(classType)) continue;
    outputs.push({ nodeId: id, key: "images", kind: outputKindOf(classType), count: "dynamic", label: titleOf(node) });
  }
  if (outputs.length === 0) {
    notes.push('\u6CA1\u6709\u8BC6\u522B\u51FA\u672B\u7AEF\u8F93\u51FA\u8282\u70B9\uFF08\u6309\u7C7B\u540D\u5224\u65AD\uFF09\uFF1A\u6A21\u677F\u53EF\u80FD\u7F3A\u5C11 SaveImage / PreviewImage \u8FD9\u7C7B\u8F93\u51FA\u8282\u70B9\u3002\u82E5\u786E\u5B9E\u4E00\u4E2A\u8F93\u51FA\u8282\u70B9\u90FD\u6CA1\u6709\uFF0C\u63D0\u4EA4\u65F6\u4F1A\u88AB ComfyUI \u4EE5 "Prompt has no outputs" \u62D2\u6389\uFF1B\u7528\u7684\u662F\u81EA\u5B9A\u4E49\u8F93\u51FA\u8282\u70B9\u7684\u8BDD\u53EF\u4EE5\u5FFD\u7565\u8FD9\u6761\u3002');
  }
  return outputs;
}
function activeNodesFromOutputs(nodes, byId, outputs, notes) {
  if (outputs.length === 0) return nodes;
  const visited = /* @__PURE__ */ new Set();
  const missingLinkTargets = /* @__PURE__ */ new Set();
  const queue = outputs.map((out) => out.nodeId);
  while (queue.length > 0) {
    const id = queue.shift();
    if (visited.has(id)) continue;
    const node = byId.get(id);
    if (node === void 0) continue;
    visited.add(id);
    for (const value of Object.values(node.inputs)) {
      if (isLink(value)) {
        const srcId = String(value[0]);
        if (!byId.has(srcId)) {
          missingLinkTargets.add(srcId);
          continue;
        }
        if (!visited.has(srcId)) queue.push(srcId);
      }
    }
  }
  if (missingLinkTargets.size > 0) {
    notes.push(`\u68C0\u6D4B\u5230\u65AD\u94FE\uFF08\u5F15\u7528\u4E86\u4E0D\u5B58\u5728\u7684\u8282\u70B9 ${[...missingLinkTargets].slice(0, 5).join("\u3001")}\uFF09\uFF0C\u5DF2\u8DF3\u8FC7\u5B64\u7ACB\u8282\u70B9\u88C1\u526A\u4EE5\u4FDD\u7559\u4E0A\u6E38\u53C2\u6570\u3002`);
    return nodes;
  }
  const active = nodes.filter(([id]) => visited.has(id));
  const dropped = nodes.length - active.length;
  if (dropped > 0) {
    notes.push(`\u5DF2\u5FFD\u7565 ${dropped} \u4E2A\u672A\u8FDE\u5411\u8F93\u51FA\u7684\u5B64\u7ACB\u8282\u70B9\uFF08\u50F5\u5C38\u8282\u70B9\uFF09\u3002`);
  }
  return active;
}
function hasCustomTitle(node) {
  const title = node._meta !== void 0 && node._meta !== null ? node._meta.title : void 0;
  if (typeof title !== "string") return false;
  const trimmed = title.trim();
  if (trimmed === "") return false;
  const classType = typeof node.class_type === "string" ? node.class_type.trim() : "";
  if (trimmed.toLowerCase() === classType.toLowerCase()) return false;
  if (/^(load\s*image(\s*mask)?|load\s*video)$/i.test(trimmed)) return false;
  return true;
}
function buildConsumersMap(nodes) {
  const map = /* @__PURE__ */ new Map();
  for (const [id, node] of nodes) {
    for (const [inputKey, value] of Object.entries(node.inputs)) {
      if (!isLink(value)) continue;
      const srcId = String(value[0]);
      const list = map.get(srcId);
      if (list === void 0) map.set(srcId, [{ id, node, inputKey }]);
      else list.push({ id, node, inputKey });
    }
  }
  return map;
}
function inferDownstreamRole(startNodeId, slotType, consumersOf) {
  if (slotType !== "image" && slotType !== "mask") return void 0;
  const visited = /* @__PURE__ */ new Set([startNodeId]);
  const queue = [];
  for (const edge of consumersOf.get(startNodeId) ?? []) {
    queue.push({ id: edge.id, depth: 1, viaInput: edge.inputKey, node: edge.node });
  }
  let foundVaeEncode = false;
  let foundUpscale = false;
  while (queue.length > 0) {
    const cur = queue.shift();
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    const node = cur.node;
    if (node === void 0) continue;
    const ct = typeof node.class_type === "string" ? node.class_type : "";
    if (slotType === "mask" || /SetLatentNoiseMask/i.test(ct) || /Inpaint/i.test(ct) && /mask/i.test(cur.viaInput)) {
      return { label: "\u91CD\u7ED8\u8499\u7248", hint: "\u4E0B\u6E38\u8282\u70B9\u4F7F\u7528\u8BE5\u8499\u7248\u6307\u5B9A\u5C40\u90E8\u91CD\u7ED8\u533A\u57DF\uFF08Inpaint\uFF09" };
    }
    if (/VAEEncodeForInpaint|InpaintModelConditioning/i.test(ct)) {
      return { label: "\u5E95\u56FE\uFF08\u91CD\u7ED8\u539F\u56FE\uFF09", hint: "\u4E0B\u6E38\u7528\u4E8E\u5C40\u90E8\u91CD\u7ED8\u539F\u56FE\uFF08Inpaint\uFF09" };
    }
    if (/Openpose|DWPreprocessor|DWPose|Pose/i.test(ct)) {
      return { label: "\u59FF\u52BF\u53C2\u8003\uFF08ControlNet\uFF09", hint: "\u4E0B\u6E38\u7ECF\u59FF\u6001\u9884\u5904\u7406\u5668\u9001\u5165 ControlNet" };
    }
    if (/ControlNet/i.test(ct)) {
      return { label: "\u63A7\u5236\u56FE\u53C2\u8003\uFF08ControlNet\uFF09", hint: "\u4E0B\u6E38\u7528\u4E8E ControlNet \u7ED3\u6784/\u7EBF\u7A3F\u63A7\u5236" };
    }
    if (/IPAdapter/i.test(ct)) {
      return { label: "\u753B\u98CE/\u53C2\u8003\u56FE\uFF08IP-Adapter\uFF09", hint: "\u4E0B\u6E38\u7528\u4E8E IP-Adapter \u98CE\u683C\u6216\u4E3B\u4F53\u53C2\u8003" };
    }
    if (/Redux|StyleModel/i.test(ct)) {
      return { label: "\u98CE\u683C\u53C2\u8003\uFF08Redux\uFF09", hint: "\u4E0B\u6E38\u7528\u4E8E StyleModel / Redux \u98CE\u683C\u8FC1\u79FB" };
    }
    if (/Upscale|ImageScale/i.test(ct)) foundUpscale = true;
    if (/VAEEncode/i.test(ct)) foundVaeEncode = true;
    if (cur.depth < 2) {
      for (const next of consumersOf.get(cur.id) ?? []) {
        if (!visited.has(next.id)) {
          queue.push({ id: next.id, depth: 2, viaInput: next.inputKey, node: next.node });
        }
      }
    }
  }
  if (foundVaeEncode) {
    return { label: "\u53C2\u8003\u5E95\u56FE\uFF08\u56FE\u751F\u56FE\uFF09", hint: "\u4E0B\u6E38\u7ECF VAEEncode \u7F16\u7801\u540E\u8FDB\u5165\u91C7\u6837\uFF08\u56FE\u751F\u56FE\u5E95\u56FE\uFF09" };
  }
  if (foundUpscale) {
    return { label: "\u5F85\u653E\u5927\u5E95\u56FE\uFF08Upscale\uFF09", hint: "\u4E0B\u6E38\u7528\u4E8E\u56FE\u50CF\u8D85\u5206 / \u653E\u5927" };
  }
  return void 0;
}
function appendBind(slot, nextBind) {
  if (slot.bind === void 0) {
    slot.bind = nextBind;
    return;
  }
  if (Array.isArray(slot.bind)) {
    if (!slot.bind.includes(nextBind)) slot.bind.push(nextBind);
    return;
  }
  if (slot.bind !== nextBind) slot.bind = [slot.bind, nextBind];
}
function inferSurface(workflow, extraInternal = []) {
  const allNodes = nodesOf(workflow);
  const notes = [];
  const allById = new Map(allNodes.map(([id, node]) => [id, node]));
  const outputs = inferOutputs(allNodes, notes);
  const nodes = activeNodesFromOutputs(allNodes, allById, outputs, notes);
  const byId = new Map(nodes.map(([id, node]) => [id, node]));
  const prompts = collectPromptBindings(nodes, byId);
  const consumersOf = buildConsumersMap(nodes);
  const slots = [];
  const taken = /* @__PURE__ */ new Map();
  for (const [id, node] of nodes) {
    const customTitle = hasCustomTitle(node);
    const classType = typeof node.class_type === "string" ? node.class_type : "";
    for (const [key, value] of Object.entries(node.inputs)) {
      if (isLink(value)) continue;
      if (INTERNAL_INPUT.some((pattern) => pattern.test(key))) continue;
      if (isInternalNodeInput(classType, key, node)) continue;
      if (extraInternal.includes(key)) continue;
      const type = typeOf(key, value, classType);
      if (type === void 0) continue;
      const bindPath = `${id}.inputs.${key}`;
      let name = key;
      if (prompts.positive.has(bindPath)) name = "prompt";
      else if (prompts.negative.has(bindPath)) name = "negative_prompt";
      const existing = taken.get(name);
      if (existing !== void 0) {
        if (existing.type === type && existing.default === value) {
          appendBind(existing, bindPath);
          continue;
        }
        const firstExistingBind = Array.isArray(existing.bind) ? existing.bind[0] : existing.bind;
        const sameNode = firstExistingBind?.startsWith(`${id}.inputs.`) === true;
        let renamed = sameNode ? `${name}_${key}` : `${name}_${id}`;
        if (taken.has(renamed)) renamed = `${name}_${id}_${key}`;
        notes.push(`\u53C2\u6570 ${name} \u5728\u8282\u70B9 ${id} \u4E0A\u53E6\u6709\u53D6\u503C\uFF0C\u5DF2\u91CD\u547D\u540D\u4E3A ${renamed}\u3002`);
        name = renamed;
      }
      const empty = value === "" || value === null || value === void 0;
      const required = empty && (type === "image" || type === "mask" || type === "audio");
      const downstream = inferDownstreamRole(id, type, consumersOf);
      const label = !customTitle && downstream !== void 0 ? downstream.label : titleOf(node);
      const slot = {
        name,
        bind: bindPath,
        label,
        type,
        required,
        group: classify({ name, type, required }),
        ...downstream === void 0 ? {} : { hint: downstream.hint },
        ...required ? {} : { default: value }
      };
      slots.push(slot);
      taken.set(name, slot);
    }
  }
  if (!slots.some((slot) => slot.group === "basic")) {
    const candidates = slots.filter((slot) => slot.type === "string" && /text|prompt|character|action|caption|description|wildcard/i.test(slot.name));
    for (const slot of candidates.slice(0, 2)) {
      slot.group = "basic";
      notes.push(`\u6CA1\u6709\u8BC6\u522B\u51FA\u6807\u51C6\u63D0\u793A\u8BCD\u53C2\u6570\uFF0C\u5DF2\u628A ${slot.name} \u63D0\u4E3A\u5E38\u7528\u53C2\u6570\u3002`);
    }
  }
  const basicCount = slots.filter((slot) => slot.group === "basic").length;
  if (basicCount > 3) {
    let kept = 0;
    for (const slot of slots) {
      if (slot.group !== "basic") continue;
      kept += 1;
      if (kept > 3) slot.group = "advanced";
    }
    notes.push(`\u57FA\u7840\u53C2\u6570\u8D85\u8FC7 3 \u4E2A\uFF0C\u5176\u4F59 ${basicCount - 3} \u4E2A\u5DF2\u6298\u8FDB"\u66F4\u591A\u53C2\u6570"\u3002`);
  }
  return {
    slots: limitSlots(slots, notes),
    models: inferModels(nodes),
    outputs,
    notes
  };
}
var MAX_EXPOSED_SLOTS = 24;
var PRIORITY = [
  /^(prompt|negative_prompt|text|text_g|text_l|clip_l|t5xxl|caption|character|action|wildcard)$/i,
  /^(seed|noise_seed|steps|cfg|denoise|strength|width|height|length|num_frames|fps|frame_rate|shift|guidance|batch_size)$/i,
  /^(sampler_name|scheduler|checkpoint|model|lora_name)$/i
];
function rankOf(slot) {
  if (slot.group === "basic") return 0;
  if (slot.type === "audio" || slot.type === "image" || slot.type === "mask") return 1;
  for (let index = 0; index < PRIORITY.length; index += 1) {
    if (PRIORITY[index].test(slot.name)) return index + 1;
  }
  return PRIORITY.length + 1;
}
function limitSlots(slots, notes) {
  if (slots.length <= MAX_EXPOSED_SLOTS) return slots;
  const kept = slots.map((slot, index) => ({ slot, index, rank: rankOf(slot) })).sort((a, b) => a.rank !== b.rank ? a.rank - b.rank : a.index - b.index).slice(0, MAX_EXPOSED_SLOTS).sort((a, b) => a.index - b.index).map((item) => item.slot);
  notes.push(`\u53C2\u6570\u592A\u591A\uFF08${slots.length} \u4E2A\uFF09\uFF0C\u53EA\u66B4\u9732\u4E86\u6700\u76F8\u5173\u7684 ${MAX_EXPOSED_SLOTS} \u4E2A\uFF1B\u5176\u4F59\u4ECD\u53EF\u7528 persist \u6539\u8282\u70B9\u3002`);
  return kept;
}
function classify(slot) {
  if (slot.required && (slot.type === "image" || slot.type === "mask" || slot.type === "audio")) return "basic";
  if (slot.type === "image" && /^(input_image|image|init_image|reference|image_path)$/i.test(slot.name)) return "basic";
  if (slot.type === "audio" && /^(audio|audio_?file|audio_?path|input_?audio)$/i.test(slot.name)) return "basic";
  if (slot.type === "string" && /^(prompt|negative_prompt|text)$/i.test(slot.name)) return "basic";
  return "advanced";
}

// packages/core/src/workflow/surface.ts
import crypto2 from "node:crypto";

// packages/core/src/workflow/variables.ts
function bindTargetsOf(bind) {
  if (bind === void 0) return [];
  return Array.isArray(bind) ? [...bind] : [bind];
}

// packages/core/src/workflow/surface.ts
function hashWorkflow(workflow) {
  return crypto2.createHash("sha256").update(JSON.stringify(workflow)).digest("hex");
}
function bindsOverlap(a, b) {
  const listA = bindTargetsOf(a);
  if (listA.length === 0) return false;
  const listB = bindTargetsOf(b);
  if (listB.length === 0) return false;
  return listA.some((target) => listB.includes(target));
}
function mergeSlot(base, override) {
  const merged = { ...base, ...override, name: override.name };
  if (override.bind === void 0 && base.bind !== void 0) merged.bind = base.bind;
  return merged;
}
function buildDeclaredSlot(declared) {
  return {
    name: declared.name,
    label: declared.label ?? declared.name,
    type: declared.type ?? "string",
    required: declared.required ?? false,
    group: declared.group ?? "advanced",
    ...declared.bind === void 0 ? {} : { bind: declared.bind },
    ...declared.default === void 0 ? {} : { default: declared.default },
    ...declared.options === void 0 ? {} : { options: declared.options },
    ...declared.min === void 0 ? {} : { min: declared.min },
    ...declared.max === void 0 ? {} : { max: declared.max },
    ...declared.step === void 0 ? {} : { step: declared.step },
    ...declared.hint === void 0 ? {} : { hint: declared.hint },
    ...declared.secret === void 0 ? {} : { secret: declared.secret }
  };
}
function mergeDeclaredVars(inferredSlots, schema) {
  const declared = schema?.vars ?? [];
  if (declared.length === 0) return [...inferredSlots];
  const matched = /* @__PURE__ */ new Set();
  const mergedSlots = inferredSlots.map((slot) => {
    let idx = declared.findIndex((entry, i) => !matched.has(i) && entry.name === slot.name);
    if (idx < 0 && slot.bind !== void 0) {
      idx = declared.findIndex((entry, i) => !matched.has(i) && bindsOverlap(entry.bind, slot.bind));
    }
    if (idx < 0) return slot;
    matched.add(idx);
    return mergeSlot(slot, declared[idx]);
  });
  for (let i = 0; i < declared.length; i += 1) {
    if (matched.has(i)) continue;
    mergedSlots.push(buildDeclaredSlot(declared[i]));
  }
  return mergedSlots;
}
function mergeModels(inferred, schema) {
  const declared = schema?.models;
  if (declared === void 0 || declared.length === 0) return inferred;
  const out = declared.map((entry) => ({
    name: entry.name,
    kind: entry.kind ?? "other",
    nodeId: entry.nodeId ?? "",
    ...entry.primary === void 0 ? {} : { primary: entry.primary }
  }));
  if (!out.some((entry) => entry.primary === true) && out.length > 0 && out[0] !== void 0) out[0].primary = true;
  return out;
}
function buildSurface(input) {
  const { workflowId, workflow, schema, meta } = input;
  const inferred = inferSurface(workflow, schema?.internalInputs ?? []);
  const declared = schema?.vars ?? [];
  const slots = mergeDeclaredVars(inferred.slots, schema);
  return {
    workflowId,
    title: meta?.title ?? schema?.title ?? workflowId,
    description: meta?.description ?? schema?.description ?? "",
    workflowHash: hashWorkflow(workflow),
    enabled: typeof meta?.enabled === "boolean" ? meta.enabled : true,
    models: mergeModels(inferred.models, schema),
    inputs: slots,
    outputs: inferred.outputs,
    meta: {
      nodeCount: Object.keys(workflow).length,
      missingNodes: [],
      source: declared.length > 0 ? "declared" : "inferred"
    }
  };
}

// packages/core/src/workflow/skill.ts
import crypto3 from "node:crypto";
import fs7 from "node:fs";
import path7 from "node:path";

// packages/core/src/foundation/process-state.ts
var PREFIX = "dsh-comfyui-workbench:slot:";
function getProcessSlot(name, init) {
  const key = Symbol.for(`${PREFIX}${name}`);
  const bag = globalThis;
  let value = bag[key];
  if (value === void 0) {
    value = init();
    bag[key] = value;
  }
  return value;
}

// packages/core/src/workflow/skill.ts
var SKILL_MAX_BYTES = 16 * 1024;
var SKILL_SOFT_WARN_BYTES = 4 * 1024;
function isSafeId(id) {
  if (id === "" || id === "." || id === ".." || id.startsWith(".")) return false;
  return /[/\\\u0000-\u001f]/.test(id) === false;
}
function skillPathOf(dir, id) {
  return path7.join(dir, `${id}.skill.md`);
}
function normalizeSkillContent(raw) {
  return raw.replace(/\r\n/g, "\n");
}
function skillHashOf(raw) {
  const normalized = normalizeSkillContent(raw);
  if (normalized.trim() === "") return "";
  return crypto3.createHash("sha256").update(normalized, "utf8").digest("hex").slice(0, 12);
}
function skillAckOf(workflowId, raw) {
  const normalized = normalizeSkillContent(raw);
  if (normalized.trim() === "") return "";
  return crypto3.createHash("sha256").update(`cwb-skill-ack:v1:${workflowId}
${normalized}`, "utf8").digest("hex").slice(0, 12);
}
function truncateCodePoints(text, maxChars) {
  const cps = [...text];
  return cps.length <= maxChars ? text : `${cps.slice(0, maxChars).join("")}\u2026`;
}
function parseFrontmatter(normalized) {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  if (match === null) return { body: normalized };
  const yamlBlock = match[1] ?? "";
  const body = normalized.slice(match[0].length);
  for (const line of yamlBlock.split("\n")) {
    const m = /^summary\s*:\s*(.+)$/.exec(line.trim());
    if (m === null) continue;
    const val = m[1].trim().replace(/^(['"])(.*)\1$/, "$2").trim();
    if (val !== "") return { summary: val, body };
  }
  return { body };
}
function extractSkillSummary(raw) {
  const normalized = normalizeSkillContent(raw);
  const fm = parseFrontmatter(normalized);
  if (fm.summary !== void 0) return truncateCodePoints(fm.summary, 80);
  for (const line of fm.body.split("\n")) {
    const cleaned = line.trim().replace(/^#{1,6}\s+/, "").replace(/^>\s*/, "").replace(/^[-*+]\s+/, "").trim();
    if (cleaned === "") continue;
    return truncateCodePoints(cleaned, 80);
  }
  return "";
}
function extractSkillHighlights(raw, maxChars = 160) {
  const normalized = normalizeSkillContent(raw);
  const fm = parseFrontmatter(normalized);
  if (fm.summary !== void 0) return truncateCodePoints(fm.summary, maxChars);
  const parts = [];
  let len = 0;
  for (const line of fm.body.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "" || /^#{1,6}\s+/.test(trimmed) || /^[-*_]{3,}$/.test(trimmed) || /^```/.test(trimmed)) {
      continue;
    }
    const cleaned = trimmed.replace(/^>\s*/, "").replace(/^[-*+]\s+/, "").replace(/^\d+\.\s+/, "").trim();
    if (cleaned === "") continue;
    parts.push(cleaned);
    len += [...cleaned].length;
    if (parts.length >= 3 || len >= maxChars) break;
  }
  if (parts.length === 0) return "";
  return truncateCodePoints(parts.join("\uFF1B"), maxChars);
}
function readWorkflowSkill(dir, id) {
  if (!isSafeId(id)) return void 0;
  let raw;
  try {
    raw = fs7.readFileSync(skillPathOf(dir, id), "utf8");
  } catch {
    return void 0;
  }
  const content = normalizeSkillContent(raw);
  if (content.trim() === "") return void 0;
  return {
    content,
    hash: skillHashOf(content),
    ack: skillAckOf(id, content),
    summary: extractSkillSummary(content),
    highlights: extractSkillHighlights(content),
    bytes: Buffer.byteLength(content, "utf8")
  };
}

// packages/core/src/workflow/bundle.ts
import fs9 from "node:fs";

// packages/core/src/foundation/zip.ts
import zlib from "node:zlib";
var CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 3988292384 ^ c >>> 1 : c >>> 1;
    table[n] = c;
  }
  return table;
})();
var DEFAULT_MAX_ENTRY_BYTES = 16 * 1024 * 1024;
var DEFAULT_MAX_TOTAL_BYTES = 128 * 1024 * 1024;

// packages/core/src/workflow/store.ts
import fs8 from "node:fs";
import path8 from "node:path";
function pathsOf(dir, id) {
  return {
    workflow: path8.join(dir, `${id}.json`),
    schema: path8.join(dir, `${id}.schema.json`),
    meta: path8.join(dir, `${id}.meta.json`),
    skill: skillPathOf(dir, id)
  };
}
function readJson(file) {
  try {
    const parsed = JSON.parse(fs8.readFileSync(file, "utf8"));
    return parsed !== null && typeof parsed === "object" ? parsed : void 0;
  } catch {
    return void 0;
  }
}
function listWorkflowIds(dir) {
  let names;
  try {
    names = fs8.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((name) => name.endsWith(".json") && !name.endsWith(".schema.json") && !name.endsWith(".meta.json")).map((name) => name.slice(0, -".json".length)).sort();
}
function readEntry(dir, id) {
  const files = pathsOf(dir, id);
  const workflow = readJson(files.workflow);
  if (workflow === void 0) return void 0;
  if (detectFormat(workflow) !== "api") return void 0;
  const schema = readJson(files.schema);
  const meta = readJson(files.meta);
  const skill = readWorkflowSkill(dir, id);
  return { id, workflow, schema, meta, skill, surface: buildSurface({ workflowId: id, workflow, schema, meta }) };
}
function listEntries(dir) {
  const entries = [];
  const broken = [];
  for (const id of listWorkflowIds(dir)) {
    const entry = readEntry(dir, id);
    if (entry === void 0) broken.push(id);
    else entries.push(entry);
  }
  return { entries, broken };
}

// packages/core/src/workflow/bundle.ts
var WORKFLOW_BUNDLE_MAX_BYTES = 16 * 1024 * 1024;

// packages/core/src/comfy/audit.ts
function evaluateAudit(entries, info) {
  const known = new Set(Object.keys(info));
  const available = availableModels(info);
  const dead = [];
  const degraded = [];
  let healthy = 0;
  const disabled = [];
  for (const entry of entries) {
    const surface = entry.surface;
    if (!surface.enabled) {
      disabled.push(surface.workflowId);
      continue;
    }
    const missingNodes = [...new Set(
      Object.values(entry.workflow).map((node) => String(node?.class_type ?? "")).filter((name) => name !== "" && !known.has(name))
    )];
    const absentModels = missingModels(surface.models, available);
    if (missingNodes.length > 0) {
      dead.push({ workflowId: surface.workflowId, title: surface.title, missingNodes, missingModels: absentModels });
      continue;
    }
    if (absentModels.length > 0) {
      const primary = surface.models.find((model) => model.primary === true) ?? surface.models[0];
      degraded.push({
        workflowId: surface.workflowId,
        title: surface.title,
        missingNodes: [],
        missingModels: absentModels,
        modelHint: `\u672C\u673A\u6CA1\u6709\uFF1A${absentModels.join("\u3001")}\u3002\u53EF\u7528\u7684\u66FF\u4EE3\uFF1A${suggestModels(available, primary?.kind ?? "checkpoint").join("\u3001") || "\uFF08\u4E00\u4E2A\u90FD\u6CA1\u6709\uFF09"}`
      });
      continue;
    }
    healthy += 1;
  }
  return { dead, degraded, healthy, disabled };
}
async function auditWorkflows(deps, options = {}) {
  const { entries, broken } = listEntries(deps.workflowsDir);
  const explicitRefresh = options.refresh === true;
  let info;
  try {
    info = await deps.client.objectInfo(explicitRefresh);
  } catch (error) {
    return {
      ok: false,
      mode: "audit",
      error: `\u67E5\u4E0D\u5230 ComfyUI \u7684\u8282\u70B9\u6E05\u5355\uFF0C\u65E0\u6CD5\u4F53\u68C0\uFF1A${error instanceof Error ? error.message : String(error)}`,
      hint: "\u670D\u52A1\u6CA1\u8D77\u6765\u6216\u8FDE\u4E0D\u4E0A\u3002\u63D2\u4EF6\u901A\u5E38\u4F1A\u81EA\u52A8\u62C9\u8D77\uFF0C\u7B49\u4E00\u4F1A\u513F\u518D\u8BD5\uFF1B\u4E5F\u53EF\u4EE5\u5148\u7528 comfyui_workflow \u770B\u6A21\u677F\u672C\u8EAB\u3002"
    };
  }
  if (Object.keys(info).length === 0) {
    return {
      ok: false,
      mode: "audit",
      error: "ComfyUI \u8FD4\u56DE\u7684\u8282\u70B9\u6E05\u5355\u662F\u7A7A\u7684\uFF0C\u65E0\u6CD5\u5224\u65AD\u54EA\u4E9B\u8282\u70B9\u8FD8\u5728\u3002",
      hint: "\u8FD9\u901A\u5E38\u8BF4\u660E\u670D\u52A1\u6B63\u5728\u542F\u52A8\u6216\u88C5\u7684\u73AF\u5883\u4E0D\u5B8C\u6574\uFF0C\u7A0D\u540E\u518D\u8BD5\u3002"
    };
  }
  if (entries.length === 0) {
    return {
      ok: false,
      mode: "audit",
      error: "\u5DE5\u4F5C\u6D41\u76EE\u5F55\u91CC\u6CA1\u6709\u53EF\u7528\u7684\u6A21\u677F\uFF0C\u6CA1\u6709\u4E1C\u897F\u53EF\u4EE5\u4F53\u68C0\u3002",
      ...broken.length > 0 ? { skippedFiles: broken } : {},
      hint: "\u5148\u5BFC\u5165\u4E00\u4EFD API \u683C\u5F0F\u5DE5\u4F5C\u6D41\uFF08ComfyUI \u91CC Export (API)\uFF09\uFF0C\u6216\u7528\u9762\u677F\u542F\u7528\u4E00\u4E2A\u3002"
    };
  }
  let report = evaluateAudit(entries, info);
  if (!explicitRefresh && deps.client.lastInfoWasCached !== false && (report.dead.length > 0 || report.degraded.length > 0)) {
    try {
      const fresh = await deps.client.objectInfo(true);
      if (Object.keys(fresh).length > 0) {
        report = evaluateAudit(entries, fresh);
      }
    } catch {
    }
  }
  const { dead, degraded, healthy, disabled } = report;
  const total = entries.length;
  return {
    ok: true,
    mode: "audit",
    total,
    healthy,
    // 排序只为输出稳定，否则每次跑出来的顺序都不一样，模型很难比较两份体检
    dead: dead.sort((a, b) => a.workflowId.localeCompare(b.workflowId)),
    degraded: degraded.sort((a, b) => a.workflowId.localeCompare(b.workflowId)),
    ...broken.length > 0 ? { skippedFiles: broken } : {},
    ...disabled.length > 0 ? { disabledCount: disabled.length, disabledHint: `\u53E6\u6709 ${disabled.length} \u5957\u88AB\u505C\u7528\uFF0C\u672A\u8BA1\u5165\uFF08\u5728\u9762\u677F\u91CC\u53EF\u91CD\u65B0\u542F\u7528\uFF09\u3002` } : {},
    verdict: dead.length === 0 && degraded.length === 0 ? `${total} \u5957\u5168\u90E8\u53EF\u7528\u3002` : `${total} \u5957\u91CC ${healthy} \u5957\u80FD\u7528\uFF1B${dead.length} \u5957\u7F3A\u8282\u70B9\uFF08\u5FC5\u7136\u8DD1\u4E0D\u8D77\u6765\uFF09\u3001${degraded.length} \u5957\u7F3A\u6A21\u578B\uFF08\u80FD\u63D0\u4EA4\u4F46\u4F1A\u8DD1\u504F\u6216\u62A5\u9519\uFF09\u3002`,
    hint: dead.length === 0 && degraded.length === 0 ? "" : "\u7F3A\u8282\u70B9\u7684\u6A21\u677F\uFF0C\u8981\u4E48\u5728 ComfyUI \u91CC\u88C5\u56DE\u90A3\u4E2A\u8282\u70B9\u5305\uFF0C\u8981\u4E48\u6362\u4E00\u5957\u6A21\u677F\uFF1B\u7F3A\u6A21\u578B\u7684\uFF0C\u6539\u7528\u8FD4\u56DE\u91CC\u5EFA\u8BAE\u7684\u66FF\u4EE3\u6A21\u578B\uFF0C\u6216\u5728\u9762\u677F\u91CC\u628A `models.primary` \u6307\u5411\u672C\u673A\u5DF2\u6709\u7684\u3002"
  };
}

// packages/core/src/comfy/log-tail.ts
import fs10 from "node:fs";
import path9 from "node:path";
var TAIL_LINES = 200;
function readTail(file, lines = TAIL_LINES) {
  let fd;
  try {
    fd = fs10.openSync(file, "r");
    const size = fs10.fstatSync(fd).size;
    if (size === 0) return "";
    const chunk = 64 * 1024;
    let pos = size;
    let found = 0;
    const pieces = [];
    while (pos > 0 && found <= lines) {
      const readSize = Math.min(chunk, pos);
      pos -= readSize;
      const buf = Buffer.alloc(readSize);
      fs10.readSync(fd, buf, 0, readSize, pos);
      pieces.unshift(buf);
      const probe2 = Buffer.concat(pieces).toString("utf8");
      found = (probe2.match(/\n/g) ?? []).length;
    }
    const out = Buffer.concat(pieces).toString("utf8");
    const all = out.split("\n");
    if (all.length > 0 && all[all.length - 1] === "") all.pop();
    return all.slice(-lines).join("\n");
  } catch {
    return "";
  } finally {
    if (fd !== void 0) {
      try {
        fs10.closeSync(fd);
      } catch {
      }
    }
  }
}
var LogTail = class {
  constructor(file) {
    this.file = file;
  }
  offset = 0;
  lastSize = -1;
  /** 上次看到的 inode。轮转后文件会被换成新的，只比大小会漏（新文件可能比旧 offset 大）。 */
  lastIno = -1;
  started = false;
  /** 当前跟踪的路径（诊断用）。 */
  get path() {
    return this.file;
  }
  /**
   * 读一次增量。
   *
   * 第一次调用给末尾若干行（让面板立刻有内容），之后只给新增部分。
   * 文件不存在时返回空串，不报错 —— 服务没起来时这是常态。
   *
   * @returns 新增文本；没有新增则空串。
   */
  poll() {
    let stat;
    try {
      stat = fs10.statSync(this.file);
    } catch {
      this.started = false;
      this.offset = 0;
      this.lastSize = -1;
      this.lastIno = -1;
      return "";
    }
    const rotated = this.started && (stat.size < this.lastSize || this.lastIno > 0 && stat.ino > 0 && stat.ino !== this.lastIno);
    if (rotated) {
      this.started = false;
      this.offset = 0;
    }
    this.lastSize = stat.size;
    if (stat.ino > 0) this.lastIno = stat.ino;
    if (!this.started) {
      this.started = true;
      this.offset = 0;
      const tail = readTail(this.file);
      this.offset = stat.size;
      return tail === "" ? "" : `${tail}
`;
    }
    if (stat.size <= this.offset) return "";
    let fd;
    try {
      fd = fs10.openSync(this.file, "r");
      const length = stat.size - this.offset;
      const buf = Buffer.alloc(length);
      fs10.readSync(fd, buf, 0, length, this.offset);
      this.offset = stat.size;
      return buf.toString("utf8");
    } catch {
      return "";
    } finally {
      if (fd !== void 0) {
        try {
          fs10.closeSync(fd);
        } catch {
        }
      }
    }
  }
  /** 探测 ComfyUI 安装目录下的日志文件路径；找不到返回 undefined。 */
  static locate(installDir) {
    if (installDir === void 0 || installDir === "") return void 0;
    const candidate = path9.join(installDir, "user", "comfyui.log");
    try {
      if (fs10.existsSync(candidate)) return candidate;
    } catch {
    }
    return void 0;
  }
};

// packages/core/src/comfy/node-index.ts
function typeOf2(spec) {
  if (Array.isArray(spec) && spec.length > 0) {
    const head = spec[0];
    if (typeof head === "string") return head;
    if (Array.isArray(head)) return "COMBO";
    return "unknown";
  }
  if (typeof spec === "string") return spec;
  return "unknown";
}
var OPTION_PREVIEW = 8;
var INPUT_PREVIEW = 40;
function optionPreviewOf(spec) {
  const all = optionsOf(spec);
  if (all === void 0) return void 0;
  return { shown: all.slice(0, OPTION_PREVIEW), total: all.length };
}
function optionsOf(spec) {
  if (!Array.isArray(spec) || spec.length === 0) return void 0;
  const head = spec[0];
  if (!Array.isArray(head)) return void 0;
  return head.filter((item) => typeof item === "string");
}
function packOf(module) {
  if (typeof module !== "string" || module === "") return "unknown";
  if (module === "nodes" || module.startsWith("comfy_extras.")) return "core";
  const parts = module.split(".");
  if (parts[0] === "custom_nodes") return parts[1] ?? module;
  if (parts[0] === "comfy_api_nodes") return "core";
  return parts[0] ?? module;
}
var NodeIndex = class {
  entries;
  constructor(objectInfo) {
    const entries = [];
    for (const [classType, value] of Object.entries(objectInfo)) {
      if (value === null || typeof value !== "object") continue;
      const raw = value;
      const description = typeof raw.description === "string" ? raw.description : "";
      const displayName = typeof raw.display_name === "string" && raw.display_name !== "" ? raw.display_name : classType;
      entries.push({
        classType,
        displayName,
        category: typeof raw.category === "string" ? raw.category : "",
        pack: packOf(raw.python_module),
        summary: description.replace(/\s+/g, " ").trim().slice(0, 160),
        outputNode: raw.output_node === true,
        classL: classType.toLowerCase(),
        displayL: displayName.toLowerCase(),
        categoryL: (typeof raw.category === "string" ? raw.category : "").toLowerCase(),
        summaryL: description.toLowerCase(),
        aliasesL: Array.isArray(raw.search_aliases) ? raw.search_aliases.filter((a) => typeof a === "string").map((a) => a.toLowerCase()) : [],
        outputs: Array.isArray(raw.output) ? raw.output.map((item) => String(item)) : [],
        raw
      });
    }
    this.entries = entries;
  }
  /** 节点总数。 */
  get size() {
    return this.entries.length;
  }
  /** 可用的分类（去重、排序），供模型先看一眼有哪些维度可筛。 */
  categories() {
    const set = /* @__PURE__ */ new Set();
    for (const entry of this.entries) {
      if (entry.category === "") continue;
      const top = entry.category.split("/")[0];
      if (top !== void 0 && top !== "") set.add(top);
    }
    return [...set].sort();
  }
  /**
   * 搜索。
   *
   * 排序四档：类名精确 > 类名前缀 > 显示名/别名命中 > 描述命中。同档按
   * 「终端节点优先、类名字典序」——终端节点通常是用户真正想找的产出环节。
   *
   * @param query - 查询条件。
   */
  search(query) {
    const hasCondition = query.query !== void 0 || query.category !== void 0 || query.produces !== void 0 || query.accepts !== void 0 || query.pack !== void 0 || query.hasModel !== void 0 || query.customOnly === true;
    if (!hasCondition) {
      return { total: 0, shown: 0, nodes: [] };
    }
    const needle = (query.query ?? "").trim().toLowerCase();
    const loose = needle.replace(/[\s_]+/g, "_");
    const compact = needle.replace(/[\s_]+/g, "");
    const categoryFilter = (query.category ?? "").trim().toLowerCase();
    const produceFilter = (query.produces ?? "").trim().toUpperCase();
    const acceptsFilter = (query.accepts ?? "").trim().toUpperCase();
    const packFilter = (query.pack ?? "").trim().toLowerCase();
    const modelFilter = (query.hasModel ?? "").trim().toLowerCase();
    const rankOf2 = (entry, how) => {
      if (how === "name") {
        if (entry.classL === needle || entry.classL === compact || entry.classL === loose) return 0;
        return 1;
      }
      if (how === "display" || how === "alias") return 2;
      return 3;
    };
    const hits = [];
    for (const entry of this.entries) {
      if (query.customOnly === true && entry.pack === "core") continue;
      if (categoryFilter !== "" && !(entry.categoryL === categoryFilter || entry.categoryL.startsWith(`${categoryFilter}/`))) continue;
      if (packFilter !== "" && entry.pack.toLowerCase() !== packFilter) continue;
      if (produceFilter !== "" && !entry.outputs.includes(produceFilter)) continue;
      if (acceptsFilter !== "") {
        const inputs = {
          ...entry.raw.input?.required ?? {},
          ...entry.raw.input?.optional ?? {}
        };
        const has = Object.values(inputs).some((spec) => typeOf2(spec).toUpperCase().split("|").includes(acceptsFilter));
        if (!has) continue;
      }
      if (modelFilter !== "") {
        const inputs = {
          ...entry.raw.input?.required ?? {},
          ...entry.raw.input?.optional ?? {}
        };
        const hit = Object.values(inputs).some(
          (spec) => (optionsOf(spec) ?? []).some((option) => option.toLowerCase().includes(modelFilter))
        );
        if (!hit) continue;
      }
      if (needle !== "") {
        let how;
        if (entry.classL === needle || entry.classL === compact || entry.classL === loose || entry.classL.startsWith(needle) || entry.classL.startsWith(compact) || entry.classL.startsWith(loose)) how = "name";
        else if (entry.displayL.includes(needle) || entry.displayL.includes(loose) || entry.displayL.replace(/[\s_]+/g, "").includes(compact)) how = "display";
        else if (entry.aliasesL.some((alias) => alias.includes(needle) || alias.includes(loose))) how = "alias";
        else if (entry.categoryL.includes(needle)) how = "type";
        else if (entry.summaryL.includes(needle)) how = "description";
        if (how === void 0) continue;
        hits.push({ entry, rank: rankOf2(entry, how), how });
      } else {
        hits.push({ entry, rank: 4, how: "type" });
      }
    }
    hits.sort((a, b) => a.rank - b.rank || Number(b.entry.outputNode) - Number(a.entry.outputNode) || a.entry.classType.localeCompare(b.entry.classType));
    const limit = Math.max(1, Math.min(30, Math.floor(query.limit ?? 8)));
    const page = hits.slice(0, limit);
    const nodes = page.map(({ entry, how }) => ({
      classType: entry.classType,
      displayName: entry.displayName,
      category: entry.category,
      pack: entry.pack,
      summary: entry.summary,
      matches: how,
      outputNode: entry.outputNode
    }));
    if (query.detail !== true) return { total: hits.length, shown: nodes.length, nodes };
    const details = {};
    for (const { entry } of page) {
      const describe = ([name, spec]) => {
        const options = optionPreviewOf(spec);
        return options === void 0 ? { name, type: typeOf2(spec) } : { name, type: typeOf2(spec), options: options.shown, optionCount: options.total };
      };
      const allRequired = Object.entries(entry.raw.input?.required ?? {});
      const allOptional = Object.entries(entry.raw.input?.optional ?? {});
      const inputCount = allRequired.length + allOptional.length;
      const requiredRaw = allRequired.slice(0, INPUT_PREVIEW);
      const optionalRaw = allOptional.slice(0, Math.max(0, INPUT_PREVIEW - requiredRaw.length));
      const required = requiredRaw.map(describe);
      const optional = optionalRaw.map(describe);
      const truncated = inputCount > required.length + optional.length;
      const outputs = entry.outputs.map((type, index) => {
        const named = Array.isArray(entry.raw.output_name) ? entry.raw.output_name[index] : void 0;
        return { name: typeof named === "string" ? named : type, type };
      });
      details[entry.classType] = {
        inputs: {
          required,
          optional,
          ...truncated ? { truncated: true, inputCount } : {}
        },
        outputs
      };
    }
    return { total: hits.length, shown: nodes.length, nodes, details };
  }
};

// packages/core/src/comfy/output-buffer.ts
var DEFAULT_CAPACITY = 2e3;
var ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007|\u001b[()][A-Z0-9]/g;
function stripAnsi(text) {
  return text.replace(ANSI, "");
}
function splitLines(raw) {
  const out = [];
  for (const piece of raw.split("\n")) {
    const clean = stripAnsi(piece);
    const body = clean.endsWith("\r") ? clean.slice(0, -1) : clean;
    const at = body.lastIndexOf("\r");
    out.push(at >= 0 ? body.slice(at + 1) : body);
  }
  return out;
}
var TerminalBuffer = class {
  capacity;
  buf = [];
  /** 写入位置（覆盖式）。 */
  head = 0;
  nextSeq = 1;
  droppedCount = 0;
  /** 本实例的唯一代号（热重载会换一个）。 */
  epoch = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  constructor(capacity = DEFAULT_CAPACITY) {
    this.capacity = Math.max(1, Math.floor(capacity));
  }
  /** 追加一段原始输出（自动切行、剥 ANSI、处理回车重写）。 */
  push(stream, raw) {
    const parts = splitLines(raw);
    for (let i = 0; i < parts.length; i += 1) {
      const text = parts[i];
      if (i === parts.length - 1 && text === "") continue;
      const line = { seq: this.nextSeq, stream, text, at: Date.now() };
      this.nextSeq += 1;
      if (this.buf.length < this.capacity) {
        this.buf.push(line);
      } else {
        this.buf[this.head] = line;
        this.head = (this.head + 1) % this.capacity;
        this.droppedCount += 1;
      }
    }
  }
  /** 按 cursor 取增量。cursor 为 0 表示要当前全部（受容量限制）。 */
  since(cursor) {
    const ordered = this.ordered();
    const lines = cursor <= 0 ? ordered : ordered.filter((line) => line.seq > cursor);
    const last = ordered.length === 0 ? this.nextSeq - 1 : ordered[ordered.length - 1].seq;
    return {
      lines,
      cursor: last,
      dropped: this.droppedCount,
      epoch: this.epoch
    };
  }
  /** 当前行数。 */
  size() {
    return this.buf.length;
  }
  /** 清空（cursor 不回退：前端拿着旧 cursor 来也不会看到重复内容）。 */
  clear() {
    this.droppedCount = 0;
    this.buf = [];
    this.head = 0;
  }
  /** 按写入顺序取出（环形数组被覆盖后 head 是最旧位置）。 */
  ordered() {
    if (this.buf.length < this.capacity) return [...this.buf];
    return [...this.buf.slice(this.head), ...this.buf.slice(0, this.head)];
  }
};

// packages/core/src/comfy/preview-frame.ts
var EVENT_PREVIEW_IMAGE = 1;
var IMAGE_TYPE_JPEG = 1;
var IMAGE_TYPE_PNG = 2;
var HEADER_BYTES = 8;
function parsePreviewFrame(data) {
  const bytes = toUint8(data);
  if (bytes.byteLength < HEADER_BYTES + 1) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, false) !== EVENT_PREVIEW_IMAGE) return null;
  const imageType = view.getUint32(4, false);
  const mime = imageType === IMAGE_TYPE_JPEG ? "image/jpeg" : imageType === IMAGE_TYPE_PNG ? "image/png" : null;
  if (mime === null) return null;
  return { mime, bytes: bytes.slice(HEADER_BYTES) };
}
function bytesOfMessage(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}
function toUint8(data) {
  return data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

// packages/core/src/comfy/progress.ts
function getHub() {
  return getProcessSlot("progress-ws-hub", () => /* @__PURE__ */ new Map());
}
function closeConnection(hub, key, conn) {
  if (conn.closed) return;
  conn.closed = true;
  clearTimeout(conn.timer);
  if (hub.get(key) === conn) hub.delete(key);
  try {
    conn.socket.close();
  } catch {
  }
}
function pickPreviewTarget(conn) {
  if (conn.activePromptId !== void 0) {
    const matched = conn.subscribers.get(conn.activePromptId);
    if (matched !== void 0 && matched.size > 0) return matched;
  }
  if (conn.subscribers.size === 1) {
    for (const set of conn.subscribers.values()) return set;
  }
  return void 0;
}
function watchProgress(baseUrl, promptId, onTick, options = {}) {
  const Ctor = globalThis.WebSocket;
  if (Ctor === void 0) {
    safeInfo(options.logger, `[progress] \u5F53\u524D\u8FD0\u884C\u65F6\u6CA1\u6709\u5168\u5C40 WebSocket\uFF0C\u8FDB\u5EA6\u8BA2\u9605\u4E0D\u751F\u6548`);
    return () => {
    };
  }
  const clientId = options.clientId ?? `comfyui-workbench-${Math.random().toString(36).slice(2)}`;
  const resolvedBaseUrl = (typeof baseUrl === "function" ? baseUrl() : baseUrl).replace(/\/+$/, "");
  const prefix = normalizeApiPrefix(options.apiPrefix);
  const wsBase = `${resolvedBaseUrl.replace(/^http/i, "ws")}${prefix}/ws`;
  const hubKey = `${wsBase}?clientId=${encodeURIComponent(clientId)}`;
  const tokenParam = typeof options.wsTokenParam === "string" ? options.wsTokenParam.trim() : "";
  const tokenValue = typeof options.wsToken === "string" ? options.wsToken.trim() : "";
  const connectUrl = tokenParam !== "" && tokenValue !== "" ? `${hubKey}&${encodeURIComponent(tokenParam)}=${encodeURIComponent(tokenValue)}` : hubKey;
  const maskedUrl = tokenParam !== "" && tokenValue !== "" ? `${hubKey}&${encodeURIComponent(tokenParam)}=***` : hubKey;
  const hub = getHub();
  const existing = hub.get(hubKey);
  let conn;
  if (existing !== void 0 && !existing.closed && existing.ctor === Ctor) {
    conn = existing;
  } else {
    let socket;
    try {
      socket = new Ctor(connectUrl);
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : String(error);
      safeInfo(options.logger, `[progress] \u5EFA\u4E0D\u4E86\u8FDE\u63A5\uFF1A${redactToken(rawMsg, tokenValue)}`);
      return () => {
      };
    }
    try {
      socket.binaryType = "arraybuffer";
    } catch {
    }
    const created = {
      ctor: Ctor,
      url: hubKey,
      socket,
      closed: false,
      activePromptId: void 0,
      subscribers: /* @__PURE__ */ new Map(),
      timer: setTimeout(() => {
        closeConnection(hub, hubKey, created);
      }, options.connectTimeoutMs ?? 3e3)
    };
    created.timer.unref?.();
    socket.addEventListener("message", (event) => {
      if (created.closed) return;
      const binary = bytesOfMessage(event.data);
      if (binary !== null) {
        const targets = pickPreviewTarget(created);
        if (targets === void 0) return;
        let hasPreviewListener = false;
        for (const sub of targets) {
          if (sub.onPreview !== void 0) {
            hasPreviewListener = true;
            break;
          }
        }
        if (!hasPreviewListener) return;
        const frame = parsePreviewFrame(binary);
        if (frame === null) return;
        for (const sub of targets) {
          if (sub.onPreview === void 0) continue;
          try {
            sub.onPreview(frame);
          } catch {
          }
        }
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(typeof event.data === "string" ? event.data : "");
      } catch {
        return;
      }
      if (parsed.type === "executing") {
        const id2 = typeof parsed.data?.prompt_id === "string" ? parsed.data.prompt_id : void 0;
        const node2 = parsed.data?.node;
        if (id2 !== void 0) {
          created.activePromptId = node2 === null ? void 0 : id2;
        }
        return;
      }
      if (parsed.type !== "progress") return;
      const id = typeof parsed.data?.prompt_id === "string" ? parsed.data.prompt_id : void 0;
      if (id === void 0) return;
      created.activePromptId = id;
      const subs = created.subscribers.get(id);
      if (subs === void 0 || subs.size === 0) return;
      const value = typeof parsed.data?.value === "number" ? parsed.data.value : void 0;
      const max = typeof parsed.data?.max === "number" ? parsed.data.max : void 0;
      const node = typeof parsed.data?.node === "string" && parsed.data.node !== "" ? parsed.data.node : void 0;
      if (value === void 0) return;
      const tick = { value, max: max ?? 0, ...node === void 0 ? {} : { node } };
      for (const sub of subs) {
        try {
          sub.onTick(tick);
        } catch {
        }
      }
    });
    socket.addEventListener("open", () => {
      clearTimeout(created.timer);
    });
    socket.addEventListener("error", () => {
      safeInfo(options.logger, `[progress] ${maskedUrl} \u8FDE\u63A5\u5931\u8D25\uFF0C\u672C\u6B21\u8FD0\u884C\u6CA1\u6709\u767E\u5206\u6BD4`);
      closeConnection(hub, hubKey, created);
    });
    socket.addEventListener("close", () => {
      created.closed = true;
      clearTimeout(created.timer);
      if (hub.get(hubKey) === created) hub.delete(hubKey);
    });
    hub.set(hubKey, created);
    conn = created;
  }
  const subscriber = {
    onTick,
    ...options.onPreview === void 0 ? {} : { onPreview: options.onPreview }
  };
  let bucket = conn.subscribers.get(promptId);
  if (bucket === void 0) {
    bucket = /* @__PURE__ */ new Set();
    conn.subscribers.set(promptId, bucket);
  }
  bucket.add(subscriber);
  let unsubscribed = false;
  return () => {
    if (unsubscribed) return;
    unsubscribed = true;
    const currentBucket = conn.subscribers.get(promptId);
    if (currentBucket !== void 0) {
      currentBucket.delete(subscriber);
      if (currentBucket.size === 0) {
        conn.subscribers.delete(promptId);
        if (conn.activePromptId === promptId) conn.activePromptId = void 0;
      }
    }
    if (conn.subscribers.size === 0) {
      closeConnection(hub, hubKey, conn);
    }
  };
}
function redactToken(text, token) {
  if (token === "") return text;
  const encoded = encodeURIComponent(token);
  let out = text.split(token).join("***");
  if (encoded !== token) out = out.split(encoded).join("***");
  return out;
}
function safeInfo(logger, message) {
  try {
    logger?.info?.(message);
  } catch {
  }
}
export {
  ComfyClient,
  ComfySupervisor,
  LogTail,
  NodeIndex,
  RunError,
  TerminalBuffer,
  adviceFor,
  asRunError,
  auditWorkflows,
  authFailed,
  availableModels,
  bootstrapWorkflows,
  bytesOfMessage,
  catalogModels,
  classifyFailure,
  comfyUnreachable,
  describeNodeErrors,
  detectInstallation,
  diffusionModelsOf,
  discoverComfyInstances,
  ensureComfyImage,
  enumOf,
  executionFailed,
  executionInterrupted,
  fetchViewWithSafeRedirects,
  gpuSummary,
  img2imgWorkflow,
  inpaintWorkflow,
  isComfySystemStats,
  isInterruptedHistory,
  isPrivateOrLoopbackHost,
  isQueueBusy,
  materializeImages,
  missingModels,
  modelNameIn,
  noOutput,
  nodeMissing,
  outputTimeout,
  outputUnreadable,
  parsePreviewFrame,
  parseQueue,
  queueBusy,
  readTail,
  readTriggers,
  rewritePortArgs,
  runDoctor,
  shouldReclaim,
  stripAnsi,
  stripAuthHeaders,
  submitRejected,
  suggestModels,
  timedOut,
  txt2imgWorkflow,
  unetTxt2imgWorkflow,
  watchProgress
};
