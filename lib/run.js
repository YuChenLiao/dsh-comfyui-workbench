// packages/core/src/run/policy.ts
var TRANSIENT_LIMIT = 6;
var SWEEP_MIN_BUDGET_MS = 60 * 6e4;
var BG_WATCH_MAX_MS = 60 * 6e4;
function sweepBudgetOf(timeoutMs) {
  if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return SWEEP_MIN_BUDGET_MS;
  return Math.max(SWEEP_MIN_BUDGET_MS, Math.round(timeoutMs));
}
var TRANSIENT_FINAL_STATE = "unknown";
function codeOf(error) {
  if (error === null || typeof error !== "object") return "";
  const code = error.code;
  return typeof code === "string" ? code : "";
}
function isRetryable(error) {
  const code = codeOf(error);
  return code !== "execution_failed" && code !== "execution_interrupted" && code !== "cancelled" && code !== "auth_failed" && code !== "output_timeout";
}
function finalStateOf(error) {
  const code = codeOf(error);
  if (code === "execution_interrupted" || code === "cancelled") return "cancelled";
  if (code === "execution_failed" || code === "auth_failed" || code === "no_output" || code === "output_unreadable" || code === "output_timeout") return "failed";
  return TRANSIENT_FINAL_STATE;
}
function codeOrDefault(error, fallback = "wait_failed") {
  const code = codeOf(error);
  return code === "" ? fallback : code;
}
function isFatalRunError(error) {
  return !isRetryable(error);
}
function giveUpMessage(error, promptId, failures) {
  const code = codeOf(error);
  const detail = error instanceof Error ? error.message : String(error);
  if (code === "no_output") {
    return `\u5DE5\u4F5C\u6D41\u6267\u884C\u5B8C\u6210\u4E86\uFF0C\u4F46\u6CA1\u6709\u62FF\u5230\u4EFB\u4F55\u4EA7\u7269\u6587\u4EF6\uFF08promptId ${promptId}\uFF09\u3002\u4E24\u79CD\u6210\u56E0\uFF1A\u2460 \u540E\u7AEF\u6CA1\u6709\u56DE\u4F20\u4EFB\u4F55\u5E26 filename \u7684\u4EA7\u7269\u5F15\u7528\uFF08\u5E38\u89C1\u662F\u672B\u7AEF\u53EA\u8FDE\u4E86\u7EAF\u6587\u672C/\u7EAF\u6570\u636E\u8282\u70B9\uFF0C\u800C\u4E0D\u662F SaveImage / PreviewImage \u8FD9\u7C7B\u5199\u6587\u4EF6\u7684\u8282\u70B9\uFF1B\u81EA\u5B9A\u4E49\u8282\u70B9\u628A\u6587\u4EF6\u5199\u5230 ComfyUI \u76EE\u5F55\u5916\u4E5F\u4F1A\u8FD9\u6837\uFF09\uFF1B\u2461 \u539F\u672C\u8981\u5199\u6587\u4EF6\u7684\u90A3\u6761\u8F93\u51FA\u94FE\u53C2\u6570\u88AB\u5224\u4E3A\u975E\u6CD5\uFF08validate \u5931\u8D25\u53EA\u8BA9\u90A3\u6761\u94FE\u88AB\u5FFD\u7565\uFF09\uFF0C\u5269\u4E0B\u80FD\u8DD1\u5B8C\u7684\u94FE\u90FD\u4E0D\u5199\u6587\u4EF6\uFF0C\u6240\u4EE5\u6574\u4F53\u4ECD\u7B97"\u6210\u529F" \u2014\u2014 \u5728\u7EC8\u7AEF\u9762\u677F\u641C "Failed to validate prompt" \u5C31\u80FD\u786E\u8BA4\u662F\u54EA\u4E00\u79CD\uFF08\u5916\u90E8\u542F\u52A8\u7684 ComfyUI \u8BFB\u4E0D\u5230\u65E5\u5FD7\u65F6\uFF0C\u53BB\u5B83\u81EA\u5DF1\u7684\u63A7\u5236\u53F0\u641C\uFF09\u3002`;
  }
  if (code === "output_unreadable") {
    return `\u6267\u884C\u5B8C\u6210\u4E86\uFF0C\u4F46\u4EA7\u7269\u6587\u4EF6\u8BFB\u4E0D\u51FA\u6765\uFF08promptId ${promptId}\uFF09\uFF1A${detail}\u3002\u68C0\u67E5\u8F93\u51FA\u76EE\u5F55\u7684\u6743\u9650\u4E0E\u78C1\u76D8\u7A7A\u95F4\u3002`;
  }
  if (code === "output_timeout") {
    return `\u56FE\u5DF2\u7ECF\u751F\u6210\uFF0C\u4F46\u4EA7\u7269\u4E0B\u8F7D\u8D85\u65F6\uFF08promptId ${promptId}\uFF09\uFF1A${detail}\u3002\u53EF\u4EE5\u76F4\u63A5\u53BB ComfyUI \u7684 output \u76EE\u5F55\u53D6\u8FD9\u4E2A\u6587\u4EF6\uFF0C\u6216\u8C03\u5927\u914D\u7F6E\u91CC\u7684 viewTimeoutMs \u540E\u7528\u540C\u4E00\u4E2A promptId \u7EED\u67E5\u3002`;
  }
  if (code === "execution_interrupted" || code === "cancelled") {
    return `\u4EFB\u52A1\u5DF2\u88AB\u7528\u6237\u624B\u52A8\u4E2D\u65AD\uFF08promptId ${promptId}\uFF09\u3002\u8BF7\u4E0D\u8981\u81EA\u52A8\u91CD\u8BD5\uFF0C\u7B49\u5F85\u7528\u6237\u4E0B\u4E00\u6B65\u6307\u793A\u3002`;
  }
  if (code === "execution_failed") {
    return `\u5DE5\u4F5C\u6D41\u6267\u884C\u5931\u8D25\uFF08promptId ${promptId}\uFF09\uFF1A${detail}`;
  }
  if (code === "auth_failed") {
    return `ComfyUI \u8BA4\u8BC1\u5931\u8D25\uFF08promptId ${promptId}\uFF09\uFF1A${detail}\u3002\u68C0\u67E5 baseUrl \u4E0E\u51ED\u636E\u914D\u7F6E\u3002`;
  }
  return `\u8FDE\u7EED ${failures} \u6B21\u67E5\u4E0D\u5230 /history\uFF08promptId ${promptId}\uFF09\uFF1A${detail}
\u4EFB\u52A1\u53EF\u80FD\u8FD8\u5728 ComfyUI \u90A3\u8FB9\u8DD1\u3002\u7A0D\u540E\u7528 comfyui_run \u4F20\u8FD9\u4E2A promptId \u7EED\u67E5\u3002`;
}
function promptIdOf(error) {
  if (error === null || typeof error !== "object") return void 0;
  const id = error.promptId;
  return typeof id === "string" && id.trim() !== "" ? id.trim() : void 0;
}
function attachPromptId(error, promptId) {
  if (error !== null && typeof error === "object" && promptId.trim() !== "") {
    try {
      const bag = error;
      if (typeof bag.promptId !== "string" || bag.promptId.trim() === "") {
        bag.promptId = promptId.trim();
      }
    } catch {
    }
  }
  return error;
}
function submitNotesOf(error) {
  if (error === null || typeof error !== "object") return [];
  const notes = error.submitNotes;
  return Array.isArray(notes) ? notes.filter((n) => typeof n === "string") : [];
}
function attachSubmitNotes(error, notes) {
  if (error !== null && typeof error === "object" && notes.length > 0) {
    try {
      const bag = error;
      if (!Array.isArray(bag.submitNotes) || bag.submitNotes.length === 0) {
        bag.submitNotes = [...notes];
      }
    } catch {
    }
  }
  return error;
}
function settleRunError(registry, promptId, error, options) {
  const code = codeOf(error);
  if (code === "output_timeout" || code === "timeout") return "active";
  const finalState = finalStateOf(error);
  if (finalState === "unknown" && options?.keepActiveOnTransient === true) return "active";
  if (registry !== void 0 && promptId !== void 0 && promptId.trim() !== "") {
    const kind = error !== null && typeof error === "object" ? error.kind : void 0;
    const patch = {
      state: finalState,
      finishedAt: Date.now(),
      queuePosition: void 0,
      progress: void 0,
      error: {
        code: code === "" ? "wait_failed" : code,
        message: error instanceof Error ? error.message : String(error),
        ...typeof kind === "string" ? { kind } : {}
      }
    };
    if (registry.upsert !== void 0 && options?.workflowId !== void 0) {
      registry.upsert(promptId, options.workflowId, patch, {
        ...options.submittedAt === void 0 ? {} : { submittedAt: options.submittedAt },
        ...options.durationMs === void 0 ? {} : { durationMs: options.durationMs }
      });
    } else {
      registry.update(promptId, patch);
    }
  }
  return finalState;
}

// packages/core/src/run/artifacts.ts
import crypto4 from "node:crypto";
import fs12 from "node:fs";
import path10 from "node:path";

// packages/core/src/foundation/paths.ts
import fs from "node:fs";
import path from "node:path";
function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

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

// packages/core/src/media/constants.ts
var IMAGE_EXTS = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp"]);
var VIDEO_EXTS = /* @__PURE__ */ new Set([".mp4", ".webm", ".mov", ".mkv", ".avi"]);
var AUDIO_EXTS = /* @__PURE__ */ new Set([".mp3", ".wav", ".flac", ".ogg", ".m4a"]);
var MEDIA_EXTS = /* @__PURE__ */ new Set([...IMAGE_EXTS, ...VIDEO_EXTS, ...AUDIO_EXTS]);
var SIDECAR_MAX_BYTES = 8 * 1024 * 1024;
var PNG_META_READ_BYTES = 64 * 1024;
var MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4"
};
function mimeOfPath(filePath) {
  const dot = filePath.lastIndexOf(".");
  const ext = dot < 0 ? "" : filePath.slice(dot).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

// packages/core/src/media/png-text.ts
import fs2 from "node:fs";
import zlib from "node:zlib";
function readPngTextChunksFromBuffer(buffer) {
  const read = buffer.length;
  if (read < 24) return void 0;
  if (buffer[0] !== 137 || buffer.toString("ascii", 1, 4) !== "PNG") return void 0;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const chunks = [];
  let offset = 8;
  while (offset + 12 <= read) {
    const chunkLength = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    if (type === "IDAT" || type === "IEND") break;
    if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
      const data = buffer.subarray(offset + 8, Math.min(offset + 8 + chunkLength, read));
      const zero = data.indexOf(0);
      if (zero > 0) {
        const keyword = data.toString("latin1", 0, zero);
        let value;
        try {
          if (type === "tEXt") {
            value = data.toString("latin1", zero + 1);
          } else if (type === "zTXt") {
            value = zlib.inflateSync(data.subarray(zero + 2)).toString("utf8");
          } else {
            const rest = data.subarray(zero + 3);
            const languageEnd = rest.indexOf(0);
            const translatedEnd = rest.indexOf(0, languageEnd + 1);
            value = rest.subarray(translatedEnd + 1).toString("utf8");
          }
        } catch {
          value = void 0;
        }
        if (value !== void 0) chunks.push({ keyword, value });
      }
    }
    offset += 12 + chunkLength;
  }
  return { chunks, width, height };
}
function readPngTextChunks(imagePath, size) {
  if (size < 16) return void 0;
  const length = Math.min(size, PNG_META_READ_BYTES);
  let fd;
  try {
    fd = fs2.openSync(imagePath, "r");
    const buffer = Buffer.alloc(length);
    const read = fs2.readSync(fd, buffer, 0, length, 0);
    return readPngTextChunksFromBuffer(buffer.subarray(0, read));
  } catch {
    return void 0;
  } finally {
    if (fd !== void 0) fs2.closeSync(fd);
  }
}

// packages/core/src/run/pending-store.ts
var pending = getProcessSlot("run-pending-context", () => /* @__PURE__ */ new Map());
function rememberRun(promptId, context) {
  pending.set(promptId, context);
  if (pending.size > 50) {
    const oldest = [...pending.entries()].sort((a, b) => a[1].submittedAt - b[1].submittedAt)[0];
    if (oldest !== void 0) pending.delete(oldest[0]);
  }
}
function recallRun(promptId) {
  return pending.get(promptId);
}
function forgetRun(promptId) {
  pending.delete(promptId);
}
var interrupted = getProcessSlot("run-interrupted", () => /* @__PURE__ */ new Map());
function markInterrupted(promptId) {
  if (promptId === "") return;
  interrupted.set(promptId, Date.now());
  if (interrupted.size > 200) {
    const oldest = [...interrupted.entries()].sort((a, b) => a[1] - b[1])[0];
    if (oldest !== void 0) interrupted.delete(oldest[0]);
  }
}
function isInterrupted(promptId) {
  return interrupted.has(promptId);
}
function clearInterrupted(promptId) {
  if (promptId === void 0) interrupted.clear();
  else interrupted.delete(promptId);
}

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
function nodeMissing(missing) {
  return new RunError(
    "node_missing",
    `\u5DE5\u4F5C\u6D41\u9700\u8981\u8FD9\u4E9B\u8282\u70B9\uFF0C\u4F46 ComfyUI \u91CC\u6CA1\u6709\uFF1A${missing.join("\u3001")}`,
    "\u5148\u5B89\u88C5\u5BF9\u5E94\u7684\u81EA\u5B9A\u4E49\u8282\u70B9\u5305\uFF0C\u6216\u6362\u6210\u53EA\u542B\u5185\u7F6E\u8282\u70B9\u7684\u5DE5\u4F5C\u6D41\u3002",
    { missing }
  );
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

// packages/core/src/comfy/supervisor.ts
import { spawn } from "node:child_process";
import fs3 from "node:fs";
import net from "node:net";
import path2 from "node:path";

// packages/core/src/comfy/doctor.ts
import fs4 from "node:fs";
import path3 from "node:path";

// packages/core/src/comfy/discover.ts
import fs5 from "node:fs";
import path4 from "node:path";

// packages/core/src/comfy/upload.ts
import fs6 from "node:fs";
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
    bytes = fs6.readFileSync(value);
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

// packages/core/src/comfy/catalog.ts
import fs7 from "node:fs";
import "node:path";

// packages/core/src/workflow/surface.ts
import crypto2 from "node:crypto";

// packages/core/src/workflow/variables.ts
var VariableError = class extends Error {
  code;
  detail;
  constructor(code, message, detail = {}) {
    super(message);
    this.name = "VariableError";
    this.code = code;
    this.detail = detail;
  }
};
function substitute(value, bag) {
  if (typeof value === "string") {
    const exact = /^\{\{(\w+)\}\}$/.exec(value);
    if (exact !== null) {
      const name = exact[1];
      if (name !== void 0 && name in bag) return bag[name];
      return value;
    }
    return value.replace(/\{\{(\w+)\}\}/g, (match, name) => name in bag ? String(bag[name]) : match);
  }
  if (Array.isArray(value)) return value.map((item) => substitute(item, bag));
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const [key, inner] of Object.entries(value)) out[key] = substitute(inner, bag);
    return out;
  }
  return value;
}
function bindTargetsOf(bind) {
  if (bind === void 0) return [];
  return Array.isArray(bind) ? [...bind] : [bind];
}
function matchesBind(bind, target) {
  if (bind === void 0) return false;
  return Array.isArray(bind) ? bind.includes(target) : bind === target;
}
function setByBind(workflow, bind, value) {
  let wrote = false;
  for (const target of bindTargetsOf(bind)) {
    const parts = target.split(".");
    if (parts.length !== 3 || parts[1] !== "inputs") continue;
    const nodeId = parts[0];
    const key = parts[2];
    if (nodeId === void 0 || key === void 0) continue;
    const node = workflow[nodeId];
    if (node === void 0 || node.inputs === null || typeof node.inputs !== "object") continue;
    node.inputs[key] = value;
    wrote = true;
  }
  return wrote;
}
function coerce(slot, value) {
  if (slot.type === "number") {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
    throw new VariableError("variable_type", `\u53C2\u6570 ${slot.name} \u9700\u8981\u6570\u5B57\uFF0C\u6536\u5230 ${JSON.stringify(value)}\u3002`, { slot: slot.name });
  }
  if (slot.type === "boolean") {
    if (typeof value === "boolean") return value;
    throw new VariableError("variable_type", `\u53C2\u6570 ${slot.name} \u9700\u8981 true / false\uFF0C\u6536\u5230 ${JSON.stringify(value)}\u3002`, { slot: slot.name });
  }
  if (slot.type === "enum") {
    const text = String(value);
    if (slot.options !== void 0 && slot.options.length > 0 && !slot.options.includes(text)) {
      throw new VariableError("variable_type", `\u53C2\u6570 ${slot.name} \u53EA\u63A5\u53D7\uFF1A${slot.options.join(" / ")}\u3002`, { slot: slot.name });
    }
    return text;
  }
  if (slot.type === "image" || slot.type === "mask") {
    if (typeof value !== "string" || value.trim() === "") {
      throw new VariableError("variable_type", `\u53C2\u6570 ${slot.name} \u9700\u8981\u56FE\u7247\u8DEF\u5F84\u3002`, { slot: slot.name });
    }
    return value;
  }
  if (slot.type === "audio") {
    if (typeof value !== "string" || value.trim() === "") {
      throw new VariableError("variable_type", `\u53C2\u6570 ${slot.name} \u9700\u8981\u97F3\u9891\u8DEF\u5F84\u6216\u6587\u4EF6\u540D\u3002`, { slot: slot.name });
    }
    return value;
  }
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new VariableError("variable_type", `\u53C2\u6570 ${slot.name} \u9700\u8981\u5B57\u7B26\u4E32\uFF0C\u6536\u5230 ${JSON.stringify(value)}\u3002`, { slot: slot.name });
}
function applyVariables(workflow, slots, vars) {
  const copy = structuredClone(workflow);
  const effective = {};
  const known = new Set(slots.map((slot) => slot.name));
  const unknown = Object.keys(vars).filter((key) => !known.has(key));
  if (unknown.length > 0) {
    throw new VariableError("variable_unknown", `\u5DE5\u4F5C\u6D41\u6CA1\u6709\u8FD9\u4E9B\u53C2\u6570\uFF1A${unknown.join("\u3001")}\u3002`, { unknown });
  }
  const missing = [];
  for (const slot of slots) {
    const provided = vars[slot.name];
    const value = provided === void 0 ? slot.default : provided;
    if (value === void 0 || value === "") {
      if (slot.required) missing.push(slot.name);
      continue;
    }
    const coerced = coerce(slot, value);
    effective[slot.name] = coerced;
    if (slot.bind !== void 0) setByBind(copy, slot.bind, coerced);
  }
  if (missing.length > 0) {
    throw new VariableError("variable_unbound", `\u7F3A\u5C11\u5FC5\u586B\u53C2\u6570\uFF1A${missing.join("\u3001")}\u3002`, { missing });
  }
  return { workflow: substitute(copy, effective), effective };
}

// packages/core/src/workflow/skill.ts
import crypto3 from "node:crypto";
import fs8 from "node:fs";
import path7 from "node:path";
var SKILL_MAX_BYTES = 16 * 1024;
var SKILL_SOFT_WARN_BYTES = 4 * 1024;

// packages/core/src/workflow/bundle.ts
import fs10 from "node:fs";

// packages/core/src/foundation/zip.ts
import zlib2 from "node:zlib";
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
import fs9 from "node:fs";
import path8 from "node:path";

// packages/core/src/workflow/bundle.ts
var WORKFLOW_BUNDLE_MAX_BYTES = 16 * 1024 * 1024;

// packages/core/src/comfy/log-tail.ts
import fs11 from "node:fs";
import path9 from "node:path";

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

// packages/core/src/run/artifacts.ts
var collecting = getProcessSlot("run-collecting-inflight", () => /* @__PURE__ */ new Map());
function outputKindOf(classType) {
  return /^(preview|image\s*comparer)/i.test(classType) ? "preview" : "save";
}
function isSavingNode(classType) {
  if (/^preview\s*bridge$/i.test(classType)) return false;
  return /^(save|preview|image\s*comparer)/i.test(classType);
}
function intermediateSaves(workflow) {
  const out = /* @__PURE__ */ new Set();
  if (workflow === void 0) return out;
  const consumers = /* @__PURE__ */ new Map();
  for (const [id, node] of Object.entries(workflow)) {
    for (const value of Object.values(node.inputs ?? {})) {
      if (!Array.isArray(value) || typeof value[0] !== "string") continue;
      const list = consumers.get(value[0]) ?? [];
      list.push(id);
      consumers.set(value[0], list);
    }
  }
  for (const [id, node] of Object.entries(workflow)) {
    if (!isSavingNode(String(node.class_type ?? ""))) continue;
    const images = node.inputs?.images;
    if (!Array.isArray(images) || typeof images[0] !== "string") continue;
    const source = images[0];
    const downstream = (consumers.get(source) ?? []).filter((other) => {
      const otherType = String(workflow[other]?.class_type ?? "");
      return !isSavingNode(otherType);
    });
    if (downstream.length > 0) out.add(id);
  }
  return out;
}
function normalizeFileRef(raw) {
  let filename = typeof raw.filename === "string" ? raw.filename.trim() : "";
  let subfolder = typeof raw.subfolder === "string" ? raw.subfolder.trim() : "";
  const type = typeof raw.type === "string" && raw.type !== "" ? raw.type : "output";
  if (filename === "") {
    const fallback = typeof raw.fullpath === "string" ? raw.fullpath.trim() : typeof raw.path === "string" ? raw.path.trim() : typeof raw.file === "string" ? raw.file.trim() : "";
    if (fallback === "") return void 0;
    filename = fallback;
  }
  const isAbsPath = path10.isAbsolute(filename) || filename.startsWith("/") || /^[A-Za-z]:[\\/]/.test(filename) || filename.startsWith("\\\\");
  if (subfolder === "" && /[\\/]/.test(filename) && !isAbsPath) {
    const normalized = filename.replace(/\\/g, "/");
    const lastSlash = normalized.lastIndexOf("/");
    if (lastSlash > 0 && lastSlash < normalized.length - 1) {
      subfolder = normalized.slice(0, lastSlash);
      filename = normalized.slice(lastSlash + 1);
    }
  }
  return { filename, subfolder, type };
}
function collectRefsFromBag(value, nodeId, kind, found, depth = 0) {
  if (depth > 4 || value === null || value === void 0) return;
  if (Array.isArray(value)) {
    for (const item of value) collectRefsFromBag(item, nodeId, kind, found, depth + 1);
    return;
  }
  if (typeof value !== "object") return;
  const bag = value;
  const direct = normalizeFileRef(bag);
  if (direct !== void 0) {
    found.push({ ...direct, nodeId, kind });
    return;
  }
  for (const nested of Object.values(bag)) {
    if (nested !== null && typeof nested === "object") {
      collectRefsFromBag(nested, nodeId, kind, found, depth + 1);
    }
  }
}
function fileRefsOf(outputs, workflow) {
  const found = [];
  if (outputs === void 0) return found;
  const intermediate = intermediateSaves(workflow);
  for (const [nodeId, bag] of Object.entries(outputs)) {
    const classType = String(workflow?.[nodeId]?.class_type ?? "");
    const kind = intermediate.has(nodeId) ? "intermediate" : outputKindOf(classType);
    if (bag === null || typeof bag !== "object") continue;
    for (const value of Object.values(bag)) {
      collectRefsFromBag(value, nodeId, kind, found);
    }
  }
  return found;
}
function pickArtifacts(all) {
  const durable = all.filter((ref) => ref.kind === "save" && ref.type !== "temp");
  const durableWithTemp = all.filter((ref) => ref.kind === "save");
  const intermediateOnly = all.filter((ref) => ref.kind === "intermediate" && ref.type !== "temp");
  const refs = durable.length > 0 ? durable : durableWithTemp.length > 0 ? durableWithTemp : intermediateOnly.length > 0 ? intermediateOnly : [...all];
  const chosen = new Set(refs);
  const dropped = all.filter((ref) => ref.kind === "intermediate" && !chosen.has(ref));
  const skippedPreview = all.length - refs.length - dropped.length;
  return { refs, dropped, skippedPreview };
}
function digestOf(bytes) {
  return crypto4.createHash("sha256").update(bytes).digest("hex").slice(0, 12);
}
function targetFor(outputDir, filename) {
  const safe = path10.basename(filename);
  const first = path10.join(outputDir, safe);
  if (!fs12.existsSync(first)) return first;
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[-:T.]/g, "").slice(0, 17);
  return path10.join(outputDir, `${stamp}-${safe}`);
}
function loadOutputSidecars(outputDir, dirNames) {
  const out = [];
  const present = new Set(dirNames);
  for (const name of dirNames) {
    if (!name.toLowerCase().endsWith(".json")) continue;
    if (!present.has(name.slice(0, -".json".length))) continue;
    const file = path10.join(outputDir, name);
    try {
      const parsed = JSON.parse(fs12.readFileSync(file, "utf8"));
      if (parsed === null || typeof parsed !== "object") continue;
      const bag = parsed;
      const rawArtifacts = Array.isArray(bag.artifacts) ? bag.artifacts : [];
      const artifacts = [];
      for (const item of rawArtifacts) {
        if (item === null || typeof item !== "object") continue;
        const rec = item;
        if (typeof rec.path !== "string" || rec.path === "") continue;
        const src = rec.source !== null && typeof rec.source === "object" ? rec.source : void 0;
        artifacts.push({ path: rec.path, ...src === void 0 ? {} : { source: src } });
      }
      out.push({ file, promptId: bag.comfy?.promptId, artifacts });
    } catch {
      continue;
    }
  }
  return out;
}
function readExistingArtifact(target) {
  try {
    const bytes = fs12.readFileSync(target);
    const artifact = { path: target, digest: digestOf(bytes), mime: mimeOfPath(target), bytes: bytes.length };
    if (path10.extname(target).toLowerCase() === ".png") {
      const parsed = readPngTextChunks(target, bytes.length);
      if (parsed !== void 0 && parsed.width > 0 && parsed.height > 0) {
        artifact.width = parsed.width;
        artifact.height = parsed.height;
      }
    }
    return artifact;
  } catch {
    return void 0;
  }
}
function sourceMatches(recorded, ref) {
  if (ref === void 0 || recorded === void 0) return true;
  if (recorded.filename !== ref.filename || recorded.subfolder !== ref.subfolder || recorded.type !== ref.type) {
    return false;
  }
  if (typeof recorded.nodeId === "string" && recorded.nodeId !== ref.nodeId) return false;
  return true;
}
function collectedBefore(outputDir, filename, promptId, ref, cachedDirNames, getSidecars) {
  const safe = path10.basename(filename);
  let names;
  if (cachedDirNames !== void 0) {
    names = cachedDirNames;
  } else {
    try {
      names = fs12.readdirSync(outputDir);
    } catch {
      return void 0;
    }
  }
  const candidateNames = names.filter((name) => name === safe || name.endsWith(`-${safe}`));
  if (candidateNames.length === 0) return void 0;
  const candidates = candidateNames.map((name) => path10.join(outputDir, name));
  const orphanNames = /* @__PURE__ */ new Set();
  for (const target of candidates) {
    let meta;
    try {
      meta = JSON.parse(fs12.readFileSync(`${target}.json`, "utf8"));
    } catch {
      orphanNames.add(path10.basename(target));
      continue;
    }
    if (meta === null || typeof meta !== "object") continue;
    const bag = meta;
    if (bag.comfy?.promptId !== promptId) continue;
    if (!sourceMatches(bag.source, ref)) continue;
    const artifact = readExistingArtifact(target);
    if (artifact !== void 0) return artifact;
  }
  if (orphanNames.size === 0) return void 0;
  const sidecars = getSidecars?.() ?? loadOutputSidecars(outputDir, names);
  for (const sc of sidecars) {
    if (sc.promptId !== promptId) continue;
    for (const entry of sc.artifacts) {
      if (!sourceMatches(entry.source, ref)) continue;
      const base = path10.basename(entry.path);
      if (!orphanNames.has(base)) continue;
      const artifact = readExistingArtifact(path10.join(outputDir, base));
      if (artifact !== void 0) return artifact;
    }
  }
  return void 0;
}
function writePrimarySidecar(options) {
  const { artifacts, fresh, promptId, workflowId, workflowHash, effective, tags, durationMs, sourceUrl, sourceByPath, notes } = options;
  const primary = artifacts[0];
  if (primary === void 0) return void 0;
  const metadataPath = `${primary.path}.json`;
  const summaryArtifacts = artifacts.map((item) => {
    const src = sourceByPath?.get(item.path);
    return {
      path: item.path,
      digest: item.digest,
      bytes: item.bytes,
      ...src === void 0 ? {} : { source: src }
    };
  });
  if (!fresh.has(primary.path)) {
    if (fresh.size > 0 && fs12.existsSync(metadataPath)) {
      try {
        const existing = JSON.parse(fs12.readFileSync(metadataPath, "utf8"));
        if (existing !== null && typeof existing === "object") {
          const prev = Array.isArray(existing.artifacts) ? existing.artifacts : [];
          const seen = new Set(prev.map((a) => String(a?.path ?? "")));
          const additions = summaryArtifacts.filter((a) => !seen.has(a.path));
          if (additions.length > 0) {
            existing.artifacts = [...prev, ...additions];
            fs12.writeFileSync(metadataPath, `${JSON.stringify(existing, null, 2)}
`, "utf8");
          }
        }
      } catch {
      }
    }
    return void 0;
  }
  const prompt = typeof effective.prompt === "string" ? effective.prompt : typeof effective.text === "string" ? effective.text : void 0;
  const negativePrompt = typeof effective.negative_prompt === "string" ? effective.negative_prompt : void 0;
  const seed = typeof effective.seed === "number" ? effective.seed : typeof effective.noise_seed === "number" ? effective.noise_seed : void 0;
  const primarySource = sourceByPath?.get(primary.path);
  const meta = {
    plugin: "dsh-comfyui-workbench",
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    workflowId,
    workflowHash,
    ...tags === void 0 || tags.length === 0 ? {} : { tags },
    vars: effective,
    prompt,
    negativePrompt,
    seed,
    width: primary.width,
    height: primary.height,
    durationMs,
    artifacts: summaryArtifacts,
    comfy: { url: sourceUrl, promptId },
    ...primarySource === void 0 ? {} : { source: primarySource }
  };
  try {
    fs12.writeFileSync(metadataPath, `${JSON.stringify(meta, null, 2)}
`, "utf8");
    return metadataPath;
  } catch (error) {
    notes.push(`\u8B66\u544A\uFF1A\u4EA7\u7269\u5DF2\u843D\u76D8\u5230 ${primary.path}\uFF0C\u4F46\u5199\u5165 sidecar\uFF08${metadataPath}\uFF09\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`);
    return void 0;
  }
}
function waitWithinConstraints(inflight, promptId, budgetMs, signal) {
  if (signal?.aborted === true) return Promise.reject(new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002"));
  if (budgetMs !== void 0 && budgetMs <= 0) {
    return Promise.reject(outputTimeout(promptId, 0, new Error("\u672C\u6B21\u7B49\u5F85\u9884\u7B97\u5185\u672A\u5B8C\u6210\u4E0B\u8F7D")));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      if (timer !== void 0) clearTimeout(timer);
      reject(new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002"));
    };
    if (signal !== void 0) signal.addEventListener("abort", onAbort, { once: true });
    if (budgetMs !== void 0) {
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (signal !== void 0) signal.removeEventListener("abort", onAbort);
        reject(outputTimeout(promptId, budgetMs, new Error("\u672C\u6B21\u7B49\u5F85\u9884\u7B97\u5185\u672A\u5B8C\u6210\u4E0B\u8F7D")));
      }, budgetMs);
      timer.unref?.();
    }
    inflight.then(
      (outcome) => {
        if (settled) return;
        settled = true;
        if (timer !== void 0) clearTimeout(timer);
        if (signal !== void 0) signal.removeEventListener("abort", onAbort);
        resolve(outcome);
      },
      (error) => {
        if (settled) return;
        settled = true;
        if (timer !== void 0) clearTimeout(timer);
        if (signal !== void 0) signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}
function saveExternalArtifacts(options) {
  ensureDir(options.outputDir);
  const artifacts = [];
  const fresh = /* @__PURE__ */ new Set();
  const notes = [...options.notes ?? []];
  for (const file of options.files) {
    if (file.bytes.length === 0) continue;
    const target = targetFor(options.outputDir, file.filename);
    fs12.writeFileSync(target, file.bytes);
    fresh.add(target);
    const artifact = {
      path: target,
      digest: digestOf(file.bytes),
      mime: mimeOfPath(target),
      bytes: file.bytes.length
    };
    if (path10.extname(target).toLowerCase() === ".png") {
      const parsed = readPngTextChunks(target, file.bytes.length);
      if (parsed !== void 0 && parsed.width > 0 && parsed.height > 0) {
        artifact.width = parsed.width;
        artifact.height = parsed.height;
      }
    }
    artifacts.push(artifact);
  }
  if (artifacts.length === 0) throw noOutput();
  const durationMs = Math.max(0, Date.now() - options.submittedAt);
  const metadataPath = options.writeMetadata !== false ? writePrimarySidecar({
    artifacts,
    fresh,
    promptId: options.promptId,
    workflowId: options.workflowId,
    workflowHash: options.workflowHash,
    effective: options.effective,
    ...options.tags === void 0 ? {} : { tags: options.tags },
    durationMs,
    sourceUrl: options.sourceUrl,
    notes
  }) : void 0;
  return {
    ok: true,
    promptId: options.promptId,
    workflowId: options.workflowId,
    artifacts,
    durationMs,
    effective: options.effective,
    notes,
    ...metadataPath === void 0 ? {} : { metadataPath }
  };
}
function reuseDoneOutcome(record, effective = {}) {
  if (record === void 0 || !Array.isArray(record.artifacts) || record.artifacts.length === 0) {
    return void 0;
  }
  if (!record.artifacts.every((a) => fs12.existsSync(a.path))) return void 0;
  return {
    ok: true,
    promptId: record.promptId,
    workflowId: record.workflowId,
    durationMs: Math.max(0, (record.finishedAt ?? record.submittedAt) - record.submittedAt),
    artifacts: record.artifacts.map((a) => ({
      path: a.path,
      bytes: a.bytes,
      mime: mimeOfPath(a.path),
      digest: "",
      ...a.width === void 0 ? {} : { width: a.width },
      ...a.height === void 0 ? {} : { height: a.height }
    })),
    effective,
    notes: []
  };
}
async function collectArtifacts(client, promptId, entry, context, options = {}) {
  const bounded = options.budgetMs !== void 0 || options.signal !== void 0;
  const inflight = collecting.get(promptId);
  if (inflight !== void 0) {
    return bounded ? waitWithinConstraints(inflight, promptId, options.budgetMs, options.signal) : inflight;
  }
  if (bounded) {
    return await collectArtifactsOnce(client, promptId, entry, context, options);
  }
  const task = collectArtifactsOnce(client, promptId, entry, context, options);
  collecting.set(promptId, task);
  try {
    return await task;
  } finally {
    if (collecting.get(promptId) === task) collecting.delete(promptId);
  }
}
async function collectArtifactsOnce(client, promptId, entry, context, options = {}) {
  const all = fileRefsOf(entry.outputs, context.workflow);
  const { refs, dropped: droppedIntermediate, skippedPreview } = pickArtifacts(all);
  const notes = [];
  if (droppedIntermediate.length > 0) {
    const names = droppedIntermediate.slice(0, 3).map((ref) => ref.filename).join("\u3001");
    notes.push(
      `\u8DF3\u8FC7\u4E86 ${droppedIntermediate.length} \u5F20\u4E2D\u95F4\u4EA7\u7269\uFF08${names}${droppedIntermediate.length > 3 ? "\u2026" : ""}\uFF09\uFF1A\u5B83\u4EEC\u7684\u6765\u6E90\u8FD8\u88AB\u522B\u7684\u8282\u70B9\u7EE7\u7EED\u8BA1\u7B97\uFF0C\u6309"\u5B58\u7684\u662F\u6D41\u7A0B\u4E2D\u95F4\u7ED3\u679C"\u5904\u7406\u3002\u82E5\u90A3\u5F20\u5176\u5B9E\u662F\u4F60\u8981\u7684\uFF08\u4F8B\u5982\u4E24\u6BB5\u5F0F\u653E\u5927/\u7CBE\u4FEE\u7684\u524D\u4E00\u6BB5\uFF09\uFF0C\u53BB ComfyUI \u81EA\u5DF1\u7684\u8F93\u51FA\u76EE\u5F55\u53D6\uFF0C\u6216\u628A\u90A3\u4E2A\u76EE\u5F55\u52A0\u8FDB assetRoots\u3002`
    );
  }
  if (refs.length === 0) throw noOutput();
  ensureDir(context.outputDir);
  let dirNames = [];
  try {
    dirNames = fs12.readdirSync(context.outputDir);
  } catch {
    dirNames = [];
  }
  let cachedSidecars;
  const getSidecars = () => {
    cachedSidecars ??= loadOutputSidecars(context.outputDir, dirNames);
    return cachedSidecars;
  };
  const artifacts = [];
  const unreadable = [];
  const fresh = /* @__PURE__ */ new Set();
  const sourceByPath = /* @__PURE__ */ new Map();
  const budgetDeadline = options.budgetMs === void 0 ? void 0 : Date.now() + Math.max(0, options.budgetMs);
  let budgetExhausted = false;
  let lastTimeoutError;
  const isCancelled = () => options.signal?.aborted === true;
  for (const ref of refs) {
    if (isCancelled()) throw new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002");
    const reused = collectedBefore(context.outputDir, ref.filename, promptId, ref, dirNames, getSidecars);
    if (reused !== void 0) {
      artifacts.push(reused);
      continue;
    }
    const remaining = budgetDeadline === void 0 ? void 0 : budgetDeadline - Date.now();
    if (remaining !== void 0 && remaining <= 0) {
      budgetExhausted = true;
      unreadable.push(`${ref.filename}\uFF08\u7B49\u5F85\u9884\u7B97\u5DF2\u7528\u5B8C\uFF0C\u672A\u4E0B\u8F7D\uFF09`);
      continue;
    }
    let bytes;
    try {
      const viewOpts = {};
      if (remaining !== void 0) viewOpts.timeoutMs = remaining;
      if (options.signal !== void 0) viewOpts.signal = options.signal;
      bytes = await client.view(
        { filename: ref.filename, subfolder: ref.subfolder, type: ref.type },
        Object.keys(viewOpts).length === 0 ? {} : viewOpts
      );
    } catch (error) {
      if (isCancelled() || codeOf(error) === "cancelled") throw error;
      if (codeOf(error) === "output_timeout") {
        lastTimeoutError = error;
        if (budgetDeadline !== void 0) budgetExhausted = true;
      }
      unreadable.push(`${ref.filename}\uFF08${error instanceof Error ? error.message : String(error)}\uFF09`);
      continue;
    }
    const target = targetFor(context.outputDir, ref.filename);
    fs12.writeFileSync(target, bytes);
    dirNames.push(path10.basename(target));
    fresh.add(target);
    sourceByPath.set(target, {
      nodeId: ref.nodeId,
      subfolder: ref.subfolder,
      type: ref.type,
      filename: ref.filename
    });
    const artifact = { path: target, digest: digestOf(bytes), mime: mimeOfPath(target), bytes: bytes.length };
    if (path10.extname(target).toLowerCase() === ".png") {
      const parsed = readPngTextChunks(target, bytes.length);
      if (parsed !== void 0 && parsed.width > 0 && parsed.height > 0) {
        artifact.width = parsed.width;
        artifact.height = parsed.height;
      }
    }
    artifacts.push(artifact);
  }
  if (artifacts.length === 0) {
    if (budgetExhausted) {
      if (lastTimeoutError !== void 0) throw lastTimeoutError;
      throw outputTimeout(
        refs[0]?.filename ?? "",
        options.budgetMs ?? 0,
        new Error(`\u672C\u6B21\u7B49\u5F85\u9884\u7B97\u5185\u672A\u5B8C\u6210\u4E0B\u8F7D\uFF1A${unreadable.join("\uFF1B")}`)
      );
    }
    if (lastTimeoutError !== void 0) throw lastTimeoutError;
    throw outputUnreadable(
      refs[0]?.filename ?? "",
      new Error(
        `\u5168\u90E8 ${refs.length} \u4E2A /history \u8F93\u51FA\u90FD\u65E0\u6CD5\u901A\u8FC7 /view \u62C9\u56DE\u76EE\u6807\u76EE\u5F55 ${context.outputDir}\uFF1A${unreadable.join("\uFF1B")}\u3002\u82E5\u5DE5\u4F5C\u6D41\u4F7F\u7528\u4E86\u81EA\u5B9A\u4E49\u8DEF\u5F84\u6216\u81EA\u5B9A\u4E49\u8F93\u51FA\u8282\u70B9\u5C06\u6587\u4EF6\u5199\u5230\u4E86 ComfyUI output \u76EE\u5F55\u4E4B\u5916\uFF0C\u8BF7\u68C0\u67E5\u5B9E\u9645\u843D\u76D8\u8DEF\u5F84\u6216\u6539\u7528\u6807\u51C6 SaveImage\u3002`
      )
    );
  }
  const durationMs = Date.now() - context.submittedAt;
  const metadataPath = context.writeMetadata ? writePrimarySidecar({
    artifacts,
    fresh,
    promptId,
    workflowId: context.workflowId,
    workflowHash: context.workflowHash,
    effective: context.effective,
    ...context.tags === void 0 ? {} : { tags: context.tags },
    durationMs,
    sourceUrl: client.baseUrl,
    sourceByPath,
    notes
  }) : void 0;
  forgetRun(promptId);
  return {
    ok: true,
    promptId,
    workflowId: context.workflowId,
    artifacts,
    durationMs,
    effective: context.effective,
    notes: [
      ...skippedPreview > 0 ? [`\u5DF2\u8DF3\u8FC7 ${skippedPreview} \u5F20\u9884\u89C8\u56FE\uFF1A\u5B83\u4EEC\u6765\u81EA PreviewImage \u4E4B\u7C7B\u7684\u8282\u70B9\uFF0C\u662F ComfyUI \u7684\u4E34\u65F6\u8F93\u51FA\uFF0C\u4E0D\u662F\u4EA7\u7269\u3002`] : [],
      ...notes,
      ...unreadable.length > 0 ? [`\u8B66\u544A\uFF1A\u6709 ${unreadable.length} \u4E2A /history \u4EA7\u7269\u901A\u8FC7 /view \u53D6\u4E0D\u56DE\uFF08\u5DF2\u8DF3\u8FC7\uFF09\uFF1A${unreadable.join("\uFF1B")}\u3002\u82E5\u5DE5\u4F5C\u6D41\u4F7F\u7528\u4E86\u81EA\u5B9A\u4E49\u8DEF\u5F84\u6216\u81EA\u5B9A\u4E49\u8F93\u51FA\u8282\u70B9\u5199\u5230 ComfyUI output \u76EE\u5F55\u4E4B\u5916\uFF0C\u8BF7\u68C0\u67E5\u5B9E\u9645\u843D\u76D8\u76EE\u5F55\u3002`] : []
    ],
    ...metadataPath === void 0 ? {} : { metadataPath }
  };
}

// packages/core/src/run/runner.ts
function requiredNodes(workflow) {
  const set = /* @__PURE__ */ new Set();
  for (const node of Object.values(workflow)) {
    if (node !== null && typeof node === "object" && typeof node.class_type === "string" && node.class_type !== "") {
      set.add(node.class_type);
    }
  }
  return [...set];
}
function sleepUnlessAborted(ms, signal) {
  if (signal?.aborted === true) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", finish, { once: true });
  });
}
function extractRejectedModelValues(error) {
  const bag = error !== null && typeof error === "object" ? error : null;
  if (bag?.code !== "submit_rejected") return [];
  const detail = bag.detail;
  if (detail === null || typeof detail !== "object") return [];
  const nodeErrors = detail.node_errors;
  if (nodeErrors === null || typeof nodeErrors !== "object") return [];
  const out = [];
  for (const nodeBag of Object.values(nodeErrors)) {
    if (nodeBag === null || typeof nodeBag !== "object") continue;
    const errors = nodeBag.errors;
    if (!Array.isArray(errors)) continue;
    for (const item of errors) {
      if (item === null || typeof item !== "object") continue;
      const row = item;
      const text = `${String(row.type ?? "")} ${String(row.message ?? "")} ${String(row.details ?? "")}`;
      if (!/value_not_in_list|not in list/i.test(text)) continue;
      const extra = row.extra_info !== null && typeof row.extra_info === "object" ? row.extra_info : void 0;
      const field = typeof extra?.input_name === "string" ? extra.input_name : "";
      const value = typeof extra?.received_value === "string" ? extra.received_value : "";
      if (value === "") continue;
      if (/(ckpt|checkpoint|unet|diffusion|gguf|model|lora|vae).*name$/i.test(field) || /\.(safetensors|ckpt|pt|pth|gguf|bin)$/i.test(value)) {
        out.push({ field, value });
      }
    }
  }
  return out;
}
async function syncWaitQueue(client, promptId, registry) {
  if (registry === void 0 || typeof client.queue !== "function") return;
  const canUpdate = () => {
    if (isInterrupted(promptId)) return false;
    const state = registry.get(promptId)?.state;
    return state === void 0 || state === "queued" || state === "running";
  };
  if (!canUpdate()) return;
  try {
    const queue = await client.queue();
    if (!canUpdate()) return;
    const runningAt = queue.running.indexOf(promptId);
    const pendingAt = queue.pending.indexOf(promptId);
    if (runningAt >= 0) {
      registry.update(promptId, {
        state: "running",
        startedAt: registry.get(promptId)?.startedAt ?? Date.now(),
        queuePosition: 0
      });
    } else if (pendingAt >= 0) {
      registry.update(promptId, { state: "queued", queuePosition: pendingAt + 1 });
    }
  } catch {
  }
}
async function submitWorkflow(options) {
  const { client, slots, vars } = options;
  const notes = [];
  let applied;
  try {
    applied = applyVariables(options.workflow, slots, vars);
  } catch (error) {
    if (error instanceof VariableError) {
      throw new RunError(error.code, error.message, "\u68C0\u67E5\u53C2\u6570\u540D\u4E0E\u7C7B\u578B\uFF1B\u4E0D\u8BA4\u8BC6\u7684\u53C2\u6570\u4E0D\u4F1A\u88AB\u9759\u9ED8\u5FFD\u7565\u3002", error.detail);
    }
    throw asRunError(error, "workflow_invalid");
  }
  options.onStage?.("preflight");
  let info = await client.objectInfo();
  let known = new Set(Object.keys(info));
  if (known.size > 0) {
    let missing = requiredNodes(applied.workflow).filter((name) => !known.has(name));
    if (missing.length > 0 && client.lastInfoWasCached === true) {
      info = await client.objectInfo(true);
      known = new Set(Object.keys(info));
      if (known.size > 0) {
        missing = requiredNodes(applied.workflow).filter((name) => !known.has(name));
      }
    }
    if (missing.length > 0) throw nodeMissing(missing);
  } else {
    notes.push("/object_info \u4E3A\u7A7A\uFF0C\u8DF3\u8FC7\u8282\u70B9\u9884\u68C0\uFF08\u53EF\u80FD\u662F\u521A\u542F\u52A8\u7684 ComfyUI\uFF09\u3002");
  }
  const mediaSlots = slots.filter((slot) => slot.type === "image" || slot.type === "mask" || slot.type === "audio").map((slot) => slot.name);
  if (mediaSlots.length > 0) {
    const moved = await materializeImages(client, applied.effective, mediaSlots);
    notes.push(...moved.notes);
    if (moved.notes.length > 0) {
      applied = applyVariables(options.workflow, slots, { ...moved.vars });
    }
  }
  let submitted;
  try {
    submitted = await client.queuePrompt(applied.workflow);
  } catch (error) {
    const rejectedModels = extractRejectedModelValues(error);
    if (rejectedModels.length > 0) {
      let freshAvailable;
      try {
        const freshInfo = await client.objectInfo(true);
        freshAvailable = availableModels(freshInfo);
      } catch {
        freshAvailable = void 0;
      }
      if (freshAvailable !== void 0 && rejectedModels.every((item) => freshAvailable.has(item.value))) {
        submitted = await client.queuePrompt(applied.workflow);
      } else {
        if (freshAvailable !== void 0 && error !== null && typeof error === "object") {
          const bag = error;
          const sample = [...freshAvailable].slice(0, 5);
          const extraHint = sample.length > 0 ? `\u5DF2\u81EA\u52A8\u5237\u65B0 /object_info\uFF1B\u5F53\u524D\u53EF\u7528\u6A21\u578B\u793A\u4F8B\uFF1A${sample.join("\u3001")}\u3002\u53EF\u7528 comfyui_workflow { models: true, refresh: true } \u67E5\u770B\u5B8C\u6574\u5217\u8868\u3002` : "\u5DF2\u81EA\u52A8\u5237\u65B0 /object_info\uFF1B\u8BF7\u786E\u8BA4\u6A21\u578B\u6587\u4EF6\u5DF2\u653E\u8FDB ComfyUI \u5BF9\u5E94\u76EE\u5F55\u3002";
          const baseHint = typeof bag.hint === "string" ? bag.hint : "";
          const msg = error instanceof Error ? error.message : String(bag.message ?? error);
          throw new RunError("submit_rejected", msg, `${baseHint} ${extraHint}`.trim(), bag.detail);
        }
        throw error;
      }
    } else {
      throw error;
    }
  }
  const promptId = submitted.promptId;
  notes.push(...submitted.warnings);
  options.onStage?.("queued");
  rememberRun(promptId, {
    workflowId: options.workflowId,
    workflowHash: options.workflowHash,
    outputDir: options.outputDir,
    effective: applied.effective,
    writeMetadata: options.writeMetadata !== false,
    submittedAt: Date.now(),
    ...options.tags === void 0 ? {} : { tags: options.tags },
    workflow: options.workflow
  });
  return { promptId, effective: applied.effective, notes };
}
async function checkRun(client, promptId, options) {
  if (isInterrupted(promptId)) {
    throw executionInterrupted(promptId);
  }
  const entry = options?.signal === void 0 ? await client.history(promptId) : await client.history(promptId, { signal: options.signal });
  if (entry === void 0) {
    if (isInterrupted(promptId)) throw executionInterrupted(promptId);
    return { done: false };
  }
  if (isInterrupted(promptId) || isInterruptedHistory(entry)) {
    throw executionInterrupted(promptId, entry);
  }
  if (entry.status?.status_str === "error") {
    const effective = recallRun(promptId)?.effective;
    const width = typeof effective?.width === "number" ? effective.width : void 0;
    const height = typeof effective?.height === "number" ? effective.height : void 0;
    throw executionFailed(
      entry,
      promptId,
      width === void 0 || height === void 0 ? void 0 : { width, height }
    );
  }
  const hasOutputs = entry.outputs !== void 0 && Object.keys(entry.outputs).length > 0;
  return { done: entry.status?.completed === true || hasOutputs, entry };
}
async function waitForRun(client, promptId, options) {
  const startedAt = Date.now();
  options.onStage?.("waiting");
  const deadline = startedAt + options.timeoutMs;
  const cancelled = () => options.signal?.aborted === true;
  const abortedPending = () => ({
    ok: true,
    pending: true,
    aborted: true,
    reason: "aborted",
    promptId,
    waitedMs: Date.now() - startedAt,
    hint: "\u8FD9\u6B21\u8C03\u7528\u5DF2\u88AB\u53D6\u6D88\uFF0CComfyUI \u4FA7\u7684\u4EFB\u52A1\u4ECD\u5728\u540E\u53F0\u8FD0\u884C\u3002\u63D2\u4EF6\u5DF2\u8F6C\u5165\u540E\u53F0\u81EA\u52A8\u6536\u56FE\uFF0C\u8BF7\u4E0D\u8981\u91CD\u590D\u8C03\u7528 comfyui_run \u63D0\u4EA4\u65B0\u4EFB\u52A1\uFF1B\u5982\u9700\u67E5\u770B\u7ED3\u679C\u53EF\u8C03\u7528 comfyui_runs \u6216\u4F20\u6B64 promptId \u7EED\u67E5\u3002"
  });
  if (cancelled()) return abortedPending();
  let stopProgress = () => {
  };
  if (options.progressStream === true && (options.registry !== void 0 || options.onProgress !== void 0) && typeof client.baseUrl === "string" && client.baseUrl !== "") {
    const wsInfo = typeof client.wsConnectInfo === "function" ? client.wsConnectInfo() : void 0;
    stopProgress = watchProgress(client.baseUrl, promptId, (tick) => {
      try {
        const current = options.registry?.get(promptId);
        if (isInterrupted(promptId)) return;
        if (current !== void 0 && current.state !== "queued" && current.state !== "running") return;
        const patch = {
          progress: {
            value: tick.value,
            max: tick.max,
            ...tick.node === void 0 ? {} : { node: tick.node }
          }
        };
        if (current?.state === "queued") {
          patch.state = "running";
          patch.startedAt = current.startedAt ?? Date.now();
          patch.queuePosition = 0;
        }
        options.registry?.update(promptId, patch);
      } catch {
      }
      try {
        options.onProgress?.(tick);
      } catch {
      }
    }, {
      ...typeof client.clientId === "string" && client.clientId.length > 0 ? { clientId: client.clientId } : {},
      ...wsInfo === void 0 ? {} : {
        apiPrefix: wsInfo.apiPrefix,
        wsTokenParam: wsInfo.wsTokenParam,
        wsToken: wsInfo.wsToken
      },
      onPreview: (frame) => {
        try {
          options.registry?.setPreview?.(promptId, frame.mime, frame.bytes);
        } catch {
        }
      },
      ...options.logger === void 0 ? {} : { logger: options.logger }
    });
  }
  try {
    let transientFailures = 0;
    let collectFailures = 0;
    for (; ; ) {
      if (cancelled()) return abortedPending();
      await syncWaitQueue(client, promptId, options.registry);
      if (cancelled()) return abortedPending();
      let state;
      try {
        state = await checkRun(client, promptId, options.signal === void 0 ? void 0 : { signal: options.signal });
        transientFailures = 0;
      } catch (error) {
        if (cancelled()) return abortedPending();
        if (isFatalRunError(error)) throw error;
        transientFailures += 1;
        if (transientFailures >= TRANSIENT_LIMIT) throw error;
        if (Date.now() > deadline) {
          return {
            ok: true,
            pending: true,
            reason: "timeout",
            promptId,
            waitedMs: Date.now() - startedAt,
            hint: `\u8FDE\u7EED ${transientFailures} \u6B21\u67E5\u8BE2\u5931\u8D25\uFF08${error instanceof Error ? error.message : String(error)}\uFF09\u3002\u4EFB\u52A1\u53EF\u80FD\u8FD8\u5728\u8DD1\uFF0C\u7528 comfyui_run \u4F20\u8FD9\u4E2A promptId \u7EED\u67E5\u3002`
          };
        }
        await sleepUnlessAborted(options.pollIntervalMs, options.signal);
        continue;
      }
      if (state.done && state.entry !== void 0) {
        options.onStage?.("fetching");
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          return {
            ok: true,
            pending: true,
            reason: "output_timeout",
            promptId,
            waitedMs: Date.now() - startedAt,
            hint: "\u56FE\u5DF2\u7ECF\u751F\u6210\uFF0C\u4F46\u8FD9\u6B21\u8C03\u7528\u7684\u7B49\u5F85\u9884\u7B97\u7528\u5B8C\u4E86\uFF0C\u4EA7\u7269\u8FD8\u6CA1\u4E0B\u8F7D\u3002\u7528\u540C\u4E00\u4E2A\u5DE5\u5177\u4F20 promptId \u7EED\u67E5\u5373\u53EF\u53D6\u56DE\u3002"
          };
        }
        const context = recallRun(promptId) ?? {
          workflowId: options.fallback.workflowId ?? "unknown",
          workflowHash: options.fallback.workflowHash ?? "",
          outputDir: options.fallback.outputDir,
          effective: options.fallback.effective ?? {},
          writeMetadata: true,
          submittedAt: startedAt,
          ...options.fallback.tags === void 0 ? {} : { tags: options.fallback.tags }
        };
        try {
          return await collectArtifacts(client, promptId, state.entry, context, {
            budgetMs: remaining,
            ...options.signal === void 0 ? {} : { signal: options.signal }
          });
        } catch (error) {
          if (cancelled()) return abortedPending();
          if (codeOf(error) === "output_timeout") {
            return {
              ok: true,
              pending: true,
              reason: "output_timeout",
              promptId,
              waitedMs: Date.now() - startedAt,
              hint: "\u56FE\u5DF2\u7ECF\u751F\u6210\uFF0C\u4F46\u7B49\u5F85\u9884\u7B97\u5185\u6CA1\u4E0B\u8F7D\u5B8C\u3002\u7528\u540C\u4E00\u4E2A\u5DE5\u5177\u4F20 promptId \u7EED\u67E5\u5373\u53EF\u53D6\u56DE\uFF1B\u4E5F\u53EF\u4EE5\u76F4\u63A5\u53BB ComfyUI \u7684 output \u76EE\u5F55\u62FF\u3002"
            };
          }
          if (!isRetryable(error)) throw error;
          collectFailures += 1;
          if (collectFailures >= TRANSIENT_LIMIT) throw error;
          await sleepUnlessAborted(options.pollIntervalMs, options.signal);
          continue;
        }
      }
      if (Date.now() > deadline) {
        return {
          ok: true,
          pending: true,
          reason: "timeout",
          promptId,
          waitedMs: Date.now() - startedAt,
          hint: "\u8FD8\u5728\u51FA\u56FE\uFF0C\u4EFB\u52A1\u5DF2\u5728\u540E\u53F0\u6B63\u5E38\u8FD0\u884C\uFF0C\u8BF7\u4E0D\u8981\u91CD\u590D\u63D0\u4EA4\u65B0\u4EFB\u52A1\u3002\u7A0D\u540E\u53EF\u7528 comfyui_runs \u67E5\u770B\u72B6\u6001\u6216\u4F20 promptId \u7EED\u67E5\u3002"
        };
      }
      await sleepUnlessAborted(options.pollIntervalMs, options.signal);
    }
  } finally {
    try {
      stopProgress();
    } catch {
    }
  }
}
async function runWorkflow(options) {
  const submitted = await submitWorkflow(options);
  const outcome = await waitForRun(options.client, submitted.promptId, {
    timeoutMs: options.timeoutMs,
    pollIntervalMs: options.pollIntervalMs,
    fallback: {
      outputDir: options.outputDir,
      workflowId: options.workflowId,
      workflowHash: options.workflowHash,
      effective: submitted.effective,
      ...options.tags === void 0 ? {} : { tags: options.tags }
    },
    ...options.onStage === void 0 ? {} : { onStage: (stage) => options.onStage?.(stage) }
  });
  if ("pending" in outcome) {
    return submitted.notes.length === 0 ? outcome : { ...outcome, notes: submitted.notes };
  }
  return { ...outcome, notes: [...submitted.notes, ...outcome.notes] };
}
async function resumeRun(client, promptId, fallback) {
  const context = recallRun(promptId) ?? {
    workflowId: "unknown",
    workflowHash: "",
    outputDir: fallback.outputDir,
    effective: {},
    writeMetadata: true,
    submittedAt: Date.now()
  };
  const state = await checkRun(client, promptId);
  if (!state.done || state.entry === void 0) {
    return {
      ok: true,
      pending: true,
      promptId,
      waitedMs: 0,
      hint: "\u8FD8\u5728\u51FA\u56FE\u3002\u7B49\u4E00\u4F1A\u513F\u518D\u67E5\u4E00\u6B21\uFF1BComfyUI \u4FA7\u4E0D\u4F1A\u56E0\u4E3A\u8C03\u7528\u7ED3\u675F\u800C\u4E2D\u65AD\u3002"
    };
  }
  return await collectArtifacts(client, promptId, state.entry, context);
}

// packages/core/src/run/watcher-pool.ts
var NOTICE_HEADER = "[\u63D2\u4EF6\u72B6\u6001\u56DE\u4F20\uFF0C\u975E\u7528\u6237\u65B0\u6307\u4EE4] \u4EE5\u4E0B\u4E3A\u540E\u53F0\u51FA\u56FE\u72B6\u6001\u56DE\u62A5\uFF0C\u8BF7\u4EC5\u5411\u7528\u6237\u6C47\u62A5\u7ED3\u679C\uFF0C\u9664\u975E\u7528\u6237\u5148\u524D\u660E\u786E\u8981\u6C42\u540E\u7EED\u6B65\u9AA4\uFF0C\u5426\u5219\u4E0D\u8981\u64C5\u81EA\u91CD\u65B0\u63D0\u4EA4\u51FA\u56FE\u3002";
function formatNoticeEnvelope(body) {
  return `${NOTICE_HEADER}

${body}`;
}
function notifyCollected(callback, outcome) {
  if (callback === void 0) return;
  try {
    callback(outcome);
  } catch {
  }
}
var watchers = getProcessSlot("run-watchers", () => /* @__PURE__ */ new Map());
var progressStops = getProcessSlot("run-progress-stops", () => /* @__PURE__ */ new Set());
function hasWatcher(promptId) {
  return watchers.has(promptId);
}
function registerBackgroundWatcher(promptId, hooks) {
  const dummyTimer = setTimeout(() => {
  }, 0);
  clearTimeout(dummyTimer);
  const entry = {
    timer: dummyTimer,
    startedAt: Date.now(),
    stop: () => {
      if (watchers.get(promptId) === entry) watchers.delete(promptId);
      hooks.stop();
    },
    ...hooks.cancel === void 0 ? {} : {
      cancel: () => {
        if (watchers.get(promptId) === entry) watchers.delete(promptId);
        hooks.cancel?.();
      }
    }
  };
  watchers.set(promptId, entry);
  return () => {
    if (watchers.get(promptId) === entry) watchers.delete(promptId);
  };
}
function stopWatcher(promptId, options) {
  const current = watchers.get(promptId);
  if (current === void 0) return false;
  if (options?.cancelled === true && current.cancel !== void 0) {
    current.cancel();
  } else {
    current.stop();
  }
  return true;
}
function stopAllWatchers() {
  for (const watcher of [...watchers.values()]) watcher.stop();
  watchers.clear();
  for (const stopProgress of progressStops) {
    try {
      stopProgress();
    } catch {
    }
  }
  progressStops.clear();
}
async function syncQueueState(client, promptId, registry, options) {
  if (registry === void 0) return;
  const canUpdate = () => {
    if (isInterrupted(promptId)) return false;
    if (options?.isStillValid?.() === false) return false;
    const state = registry.get(promptId)?.state;
    return state === void 0 || state === "queued" || state === "running";
  };
  if (!canUpdate()) return;
  try {
    const queue = await client.queue();
    if (!canUpdate()) return;
    const runningAt = queue.running.indexOf(promptId);
    const pendingAt = queue.pending.indexOf(promptId);
    if (runningAt >= 0) {
      registry.update(promptId, {
        state: "running",
        startedAt: registry.get(promptId)?.startedAt ?? Date.now(),
        queuePosition: 0
      });
    } else if (pendingAt >= 0) {
      registry.update(promptId, { state: "queued", queuePosition: pendingAt + 1 });
    }
  } catch {
  }
}
function attachProgress(options) {
  if (!options.enabled) return () => {
  };
  const wsInfo = typeof options.client.wsConnectInfo === "function" ? options.client.wsConnectInfo() : void 0;
  const unsubscribe = watchProgress(options.client.baseUrl, options.promptId, (tick) => {
    try {
      const current = options.registry?.get(options.promptId);
      if (isInterrupted(options.promptId)) return;
      if (current !== void 0 && current.state !== "queued" && current.state !== "running") return;
      const patch = {
        progress: {
          value: tick.value,
          max: tick.max,
          ...tick.node === void 0 ? {} : { node: tick.node }
        }
      };
      if (current?.state === "queued") {
        patch.state = "running";
        patch.startedAt = current.startedAt ?? Date.now();
        patch.queuePosition = 0;
      }
      options.registry?.update(options.promptId, patch);
    } catch {
    }
  }, {
    clientId: options.client.clientId,
    ...wsInfo === void 0 ? {} : {
      apiPrefix: wsInfo.apiPrefix,
      wsTokenParam: wsInfo.wsTokenParam,
      wsToken: wsInfo.wsToken
    },
    onPreview: (frame) => {
      try {
        options.registry?.setPreview?.(options.promptId, frame.mime, frame.bytes);
      } catch {
      }
    },
    ...options.logger === void 0 ? {} : { logger: options.logger }
  });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    progressStops.delete(stop);
    try {
      unsubscribe();
    } catch {
    }
  };
  progressStops.add(stop);
  return stop;
}

// packages/core/src/run/notify.ts
function watchRun(options) {
  const { client, promptId, outputDir } = options;
  const intervalMs = Math.max(50, options.intervalMs ?? 5e3);
  const maxWaitMs = options.maxWaitMs ?? BG_WATCH_MAX_MS;
  const notifyMode = options.notifyMode ?? "all";
  const startedAt = Date.now();
  let stopProgress = () => {
  };
  const stop = () => {
    stopProgress();
    const current = watchers.get(promptId);
    if (current !== void 0) {
      clearInterval(current.timer);
      watchers.delete(promptId);
    }
  };
  stop();
  stopProgress = attachProgress({
    enabled: options.progressStream === true,
    client,
    promptId,
    registry: options.registry,
    logger: options.logger
  });
  const emit = (payload) => {
    if (options.onSettled !== void 0) {
      try {
        options.onSettled(payload);
      } catch (error) {
        try {
          options.logger?.warn?.(`[notify] \u7ED3\u679C\u4EA4\u4ED8\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`);
        } catch {
        }
      }
      return;
    }
    if (payload.cancelled === true) return;
    if (notifyMode === "off") return;
    if (notifyMode === "done-only" && !payload.ok) return;
    if (options.deliverNotice !== void 0) {
      try {
        options.deliverNotice(formatNoticeEnvelope(payload.text));
      } catch (error) {
        try {
          options.logger?.warn?.(`[notify] \u901A\u77E5\u672A\u9001\u8FBE\uFF1A${error instanceof Error ? error.message : String(error)}`);
        } catch {
        }
      }
    }
  };
  let inflight = false;
  let settled = false;
  let transientFailures = 0;
  const settleCancelled = (message = "\u4EFB\u52A1\u5DF2\u88AB\u7528\u6237\u624B\u52A8\u4E2D\u65AD\u3002") => {
    if (settled) return;
    settled = true;
    stop();
    if (options.registry?.get(promptId)?.state !== "cancelled") {
      options.registry?.update(promptId, {
        state: "cancelled",
        finishedAt: Date.now(),
        queuePosition: void 0,
        progress: void 0,
        error: { code: "execution_interrupted", message }
      });
    }
    if (options.onSettled !== void 0) {
      emit({ ok: false, cancelled: true, text: message });
    }
  };
  const timer = setInterval(() => {
    void (async () => {
      if (settled || inflight) return;
      const existingState = options.registry?.get(promptId)?.state;
      if (isInterrupted(promptId) || existingState === "cancelled") {
        settleCancelled();
        return;
      }
      if (existingState === "done") {
        settled = true;
        stop();
        return;
      }
      inflight = true;
      try {
        await syncQueueState(client, promptId, options.registry, {
          isStillValid: () => !settled && !isInterrupted(promptId)
        });
        if (settled || isInterrupted(promptId)) {
          if (!settled && isInterrupted(promptId)) settleCancelled();
          return;
        }
        const state = await checkRun(client, promptId);
        if (!state.done || state.entry === void 0) {
          transientFailures = 0;
          if (Date.now() - startedAt > maxWaitMs) {
            stop();
            settled = true;
            options.registry?.update(promptId, {
              state: "unknown",
              finishedAt: Date.now(),
              queuePosition: void 0,
              progress: void 0,
              error: {
                code: "wait_timeout",
                message: maxWaitMs >= 6e4 ? `\u7B49\u4E86 ${Math.round(maxWaitMs / 6e4)} \u5206\u949F\u4ECD\u672A\u51FA\u56FE\u3002` : `\u7B49\u4E86 ${Math.round(maxWaitMs / 1e3)} \u79D2\u4ECD\u672A\u51FA\u56FE\u3002`
              }
            });
            emit({
              ok: false,
              text: `\u5DE5\u4F5C\u6D41\u4ECD\u5728\u8DD1\uFF08promptId ${promptId}\uFF09\uFF0C\u5DF2\u7ECF\u7B49\u4E86 ${Math.round((Date.now() - startedAt) / 6e4)} \u5206\u949F\uFF0C\u5148\u4E0D\u76EF\u4E86\u3002
\u8BF7\u4E0D\u8981\u81EA\u52A8\u91CD\u65B0\u63D0\u4EA4\uFF1B\u9700\u8981\u7ED3\u679C\u65F6\u7528 comfyui_run \u4F20\u8FD9\u4E2A promptId \u7EED\u67E5\u3002`
            });
          }
          return;
        }
        const context = recallRun(promptId) ?? {
          workflowId: "unknown",
          workflowHash: "",
          outputDir,
          effective: {},
          writeMetadata: true,
          submittedAt: startedAt
        };
        const outcome = await collectArtifacts(client, promptId, state.entry, context);
        const stateBeforeEmit = options.registry?.get(promptId)?.state;
        if (settled || isInterrupted(promptId) || stateBeforeEmit === "cancelled") {
          settleCancelled();
          return;
        }
        if (stateBeforeEmit === "done") {
          settled = true;
          stop();
          return;
        }
        stop();
        notifyCollected(options.onCollected, outcome);
        const lines = [`\u5DE5\u4F5C\u6D41 ${context.workflowId} \u51FA\u56FE\u5B8C\u6210\uFF0C\u7528\u65F6 ${Math.round(outcome.durationMs / 1e3)} \u79D2\u3002`, ""];
        for (const artifact of outcome.artifacts) {
          const size = artifact.width !== void 0 && artifact.height !== void 0 ? ` \xB7 ${artifact.width}\xD7${artifact.height}` : "";
          lines.push(`- ${artifact.path}${size} \xB7 ${Math.round(artifact.bytes / 1024)} KB`);
        }
        if (outcome.notes.length > 0) {
          lines.push("", ...outcome.notes);
          for (const note of outcome.notes) {
            if (note.includes("\u53D6\u4E0D\u56DE") || note.includes("sidecar")) {
              try {
                options.logger?.warn?.(`[notify] ${promptId} ${note}`);
              } catch {
              }
            }
          }
        }
        settled = true;
        options.registry?.update(promptId, {
          state: "done",
          finishedAt: Date.now(),
          queuePosition: void 0,
          progress: void 0,
          artifacts: outcome.artifacts.map((artifact) => ({
            path: artifact.path,
            bytes: artifact.bytes,
            ...artifact.width === void 0 ? {} : { width: artifact.width },
            ...artifact.height === void 0 ? {} : { height: artifact.height }
          }))
        });
        emit({
          ok: true,
          text: lines.join("\n"),
          artifacts: outcome.artifacts.map((artifact) => artifact.path),
          // 明细也带上：默认异步路径的汇总原来只有纯路径，而 wait 路径有宽高体积 ——
          // 同一批产物在两条路径上展示不一致。
          artifactDetails: outcome.artifacts.map((artifact) => ({
            path: artifact.path,
            ...artifact.width === void 0 ? {} : { width: artifact.width },
            ...artifact.height === void 0 ? {} : { height: artifact.height },
            ...artifact.bytes === void 0 ? {} : { bytes: artifact.bytes }
          }))
        });
      } catch (error) {
        if (settled) return;
        const message = error instanceof Error ? error.message : String(error);
        if (finalStateOf(error) === "cancelled" || isInterrupted(promptId)) {
          settleCancelled(message);
          return;
        }
        const code = codeOf(error) === "" ? "wait_failed" : codeOf(error);
        if (!isFatalRunError(error)) {
          transientFailures += 1;
          if (transientFailures < TRANSIENT_LIMIT) {
            try {
              options.logger?.warn?.(`[notify] ${promptId} \u7B2C ${transientFailures} \u6B21\u67E5\u8BE2\u5931\u8D25\uFF0C\u7EE7\u7EED\u7B49\uFF1A${message}`);
            } catch {
            }
            return;
          }
          stop();
          settled = true;
          options.registry?.update(promptId, {
            state: finalStateOf(error),
            // finishedAt 必须写：runs.ts 的 elapsedMs 用 (finishedAt ?? now)，
            // 缺了它一条 failed 记录的"耗时"会一直涨。
            finishedAt: Date.now(),
            queuePosition: void 0,
            progress: void 0,
            // error 也要落：面板与 comfyui_runs 读的是记录，不是会话通知。
            // 只发通知不写记录 = 留一条无法排查的 unknown。
            error: {
              code: codeOf(error) === "" ? "wait_failed" : codeOf(error),
              message,
              ...typeof error.kind === "string" ? { kind: error.kind } : {}
            }
          });
          emit({ ok: false, text: giveUpMessage(error, promptId, TRANSIENT_LIMIT) });
          return;
        }
        transientFailures = 0;
        stop();
        const kind = typeof error.kind === "string" ? error.kind : void 0;
        options.registry?.update(promptId, {
          state: "failed",
          finishedAt: Date.now(),
          queuePosition: void 0,
          progress: void 0,
          error: { code, message, ...kind === void 0 ? {} : { kind } }
        });
        try {
          options.logger?.warn?.(`[notify] ${promptId} \u7B49\u5F85\u5931\u8D25\uFF1A${message}`);
        } catch {
        }
        settled = true;
        emit({ ok: false, text: `\u5DE5\u4F5C\u6D41\u6267\u884C\u5931\u8D25\uFF08promptId ${promptId}\uFF09\uFF1A${message}` });
      } finally {
        inflight = false;
      }
    })();
  }, intervalMs);
  timer.unref?.();
  watchers.set(promptId, { timer, startedAt, stop, cancel: () => settleCancelled() });
  return stop;
}
function sweepRun(options) {
  const { client, promptId, outputDir, workflowId } = options;
  const intervalMs = Math.max(50, options.intervalMs ?? 1e3);
  const maxWaitMs = options.maxWaitMs ?? BG_WATCH_MAX_MS;
  const startedAt = Date.now();
  let transientFailures = 0;
  let stopProgress = () => {
  };
  const stop = () => {
    stopProgress();
    const current = watchers.get(promptId);
    if (current !== void 0) {
      clearInterval(current.timer);
      watchers.delete(promptId);
    }
  };
  stop();
  stopProgress = attachProgress({
    enabled: options.progressStream === true,
    client,
    promptId,
    registry: options.registry,
    logger: options.logger
  });
  let inflight = false;
  let settled = false;
  const finish = (patch) => {
    settled = true;
    stop();
    options.registry?.update(promptId, { ...patch, progress: void 0 });
  };
  const timer = setInterval(() => {
    void (async () => {
      if (settled || inflight) return;
      if (options.registry !== void 0 && options.registry.get(promptId) === void 0) {
        settled = true;
        stop();
        return;
      }
      const existingState = options.registry?.get(promptId)?.state;
      if (isInterrupted(promptId) || existingState === "cancelled") {
        if (existingState !== "cancelled") {
          finish({
            state: "cancelled",
            finishedAt: Date.now(),
            queuePosition: void 0,
            error: { code: "execution_interrupted", message: "\u4EFB\u52A1\u5DF2\u88AB\u7528\u6237\u624B\u52A8\u4E2D\u65AD\u3002" }
          });
        } else {
          settled = true;
          stop();
        }
        return;
      }
      if (existingState === "done") {
        settled = true;
        stop();
        return;
      }
      inflight = true;
      try {
        await syncQueueState(client, promptId, options.registry, {
          isStillValid: () => !settled && !isInterrupted(promptId)
        });
        if (settled || isInterrupted(promptId)) {
          if (!settled && isInterrupted(promptId)) {
            finish({
              state: "cancelled",
              finishedAt: Date.now(),
              queuePosition: void 0,
              error: { code: "execution_interrupted", message: "\u4EFB\u52A1\u5DF2\u88AB\u7528\u6237\u624B\u52A8\u4E2D\u65AD\u3002" }
            });
          }
          return;
        }
        const state = await checkRun(client, promptId);
        if (state.done && state.entry !== void 0) {
          const context = recallRun(promptId) ?? {
            workflowId,
            workflowHash: "",
            outputDir,
            effective: {},
            writeMetadata: true,
            submittedAt: startedAt
          };
          const outcome = await collectArtifacts(client, promptId, state.entry, context);
          for (const note of outcome.notes) {
            if (note.includes("\u53D6\u4E0D\u56DE") || note.includes("sidecar")) {
              try {
                options.logger?.warn?.(`[sweep] ${promptId} ${note}`);
              } catch {
              }
            }
          }
          if (settled) return;
          notifyCollected(options.onCollected, outcome);
          finish({
            state: "done",
            finishedAt: Date.now(),
            queuePosition: void 0,
            artifacts: outcome.artifacts.map((artifact) => ({
              path: artifact.path,
              bytes: artifact.bytes,
              ...artifact.width === void 0 ? {} : { width: artifact.width },
              ...artifact.height === void 0 ? {} : { height: artifact.height }
            }))
          });
          return;
        }
        transientFailures = 0;
        if (Date.now() - startedAt > maxWaitMs) {
          finish({
            state: "unknown",
            finishedAt: Date.now(),
            queuePosition: void 0,
            error: {
              code: "wait_timeout",
              message: maxWaitMs >= 6e4 ? `\u7B49\u4E86 ${Math.round(maxWaitMs / 6e4)} \u5206\u949F\u4ECD\u672A\u51FA\u56FE\u3002` : `\u7B49\u4E86 ${Math.round(maxWaitMs / 1e3)} \u79D2\u4ECD\u672A\u51FA\u56FE\u3002`
            }
          });
        }
      } catch (error) {
        const code = codeOf(error) === "" ? "wait_failed" : codeOf(error);
        const finalState = isInterrupted(promptId) ? "cancelled" : finalStateOf(error);
        if (finalState === "cancelled") {
          finish({
            state: "cancelled",
            finishedAt: Date.now(),
            queuePosition: void 0,
            error: {
              code: code === "wait_failed" ? "execution_interrupted" : code,
              message: error instanceof Error ? error.message : String(error)
            }
          });
          return;
        }
        if (isFatalRunError(error)) {
          finish({
            state: "failed",
            finishedAt: Date.now(),
            queuePosition: void 0,
            error: {
              code,
              message: error instanceof Error ? error.message : String(error),
              ...typeof error.kind === "string" ? { kind: error.kind } : {}
            }
          });
          return;
        }
        transientFailures += 1;
        if (transientFailures >= TRANSIENT_LIMIT) {
          finish({
            state: finalStateOf(error),
            finishedAt: Date.now(),
            queuePosition: void 0,
            error: {
              code,
              message: error instanceof Error ? error.message : String(error),
              ...typeof error.kind === "string" ? { kind: error.kind } : {}
            }
          });
        } else {
          try {
            const detail = error instanceof Error ? error.message : String(error);
            options.logger?.warn?.(`[sweep] ${promptId} \u7B2C ${transientFailures} \u6B21\u67E5\u8BE2\u5931\u8D25\uFF0C\u7EE7\u7EED\u7B49\uFF1A${detail}`);
          } catch {
          }
        }
      } finally {
        inflight = false;
      }
    })();
  }, intervalMs);
  timer.unref?.();
  watchers.set(promptId, { timer, startedAt, stop });
  return stop;
}

// packages/core/src/run/record.ts
var registered = getProcessSlot("run-artifacts-registered", () => /* @__PURE__ */ new Set());
var REGISTERED_LIMIT = 500;
function firstTime(key) {
  if (registered.has(key)) return false;
  registered.add(key);
  if (registered.size > REGISTERED_LIMIT) {
    const oldest = registered.values().next().value;
    if (oldest !== void 0) registered.delete(oldest);
  }
  return true;
}
function recordArtifacts(outcome, options) {
  if (options.index === void 0) return;
  const createdAt = options.createdAt ?? (/* @__PURE__ */ new Date()).toISOString();
  const tags = options.tags ?? [];
  for (const artifact of outcome.artifacts) {
    if (!firstTime(`${outcome.promptId}
${artifact.path}`)) continue;
    try {
      options.index.add({
        digest: artifact.digest,
        path: artifact.path,
        bytes: artifact.bytes,
        mime: artifact.mime,
        ...artifact.width === void 0 ? {} : { width: artifact.width },
        ...artifact.height === void 0 ? {} : { height: artifact.height },
        workflowId: options.workflowId,
        workflowHash: options.workflowHash,
        promptId: outcome.promptId,
        createdAt,
        tags,
        status: "present"
      });
    } catch {
      try {
        options.warn?.("\u8D44\u4EA7\u7D22\u5F15\u767B\u8BB0\u5931\u8D25\uFF08\u4EA7\u7269\u5DF2\u843D\u76D8\uFF09");
      } catch {
      }
    }
  }
}

// packages/core/src/run/batch-notify.ts
var BatchCollector = class {
  total;
  deliver;
  startedAt;
  maxWaitMs;
  notifyMode;
  logger;
  /** 凑齐（或超时）汇总时回调一次产物路径 —— 交给交付物登记，只在批次级写一次。 */
  onFlushed;
  settled = /* @__PURE__ */ new Map();
  delivered = false;
  timer;
  /**
   * @param options - 批大小、投递函数与超时。
   */
  constructor(options) {
    this.total = Math.max(1, options.total);
    this.deliver = options.deliver;
    this.startedAt = options.startedAt ?? Date.now();
    this.maxWaitMs = options.maxWaitMs ?? BG_WATCH_MAX_MS;
    this.notifyMode = options.notifyMode ?? "all";
    this.logger = options.logger;
    this.onFlushed = options.onFlushed;
    this.timer = setTimeout(() => {
      this.flush("timeout");
    }, this.maxWaitMs);
    this.timer.unref?.();
  }
  /** 还差几条。 */
  get pending() {
    return this.total - this.settled.size;
  }
  /** 已经收到几条。 */
  get received() {
    return this.settled.size;
  }
  /**
   * 批量调用中途被取消时缩减总数：只等已经提交的那几条，别为未提交的空等 30 分钟。
   * 传 0 或更小表示一条都没提交，直接销毁定时器。
   */
  shrinkTotal(actualTotal) {
    if (this.delivered) return;
    if (actualTotal <= 0) {
      this.dispose();
      return;
    }
    this.total = Math.max(1, actualTotal);
    if (this.settled.size >= this.total) this.flush("complete");
  }
  /**
   * 回报一条运行的结果。
   *
   * @param run - 结果。
   */
  settle(run) {
    if (this.delivered) return;
    if (this.settled.has(run.promptId)) return;
    this.settled.set(run.promptId, run);
    if (this.settled.size >= this.total) this.flush("complete");
  }
  /** 立即汇总（测试与超时用）。 */
  flush(reason) {
    if (this.delivered) return;
    this.delivered = true;
    if (this.timer !== void 0) {
      clearTimeout(this.timer);
      this.timer = void 0;
    }
    const all = [...this.settled.values()];
    const ok = all.filter((item) => item.ok);
    const cancelled = all.filter((item) => !item.ok && item.cancelled === true);
    const failed = all.filter((item) => !item.ok && item.cancelled !== true);
    const seconds = Math.round((Date.now() - this.startedAt) / 1e3);
    const duration = seconds >= 60 ? `${Math.floor(seconds / 60)} \u5206 ${seconds % 60} \u79D2` : `${seconds} \u79D2`;
    const artifacts = [];
    for (const item of ok) {
      for (const line of this.artifactsOf(item)) artifacts.push(line);
    }
    if (artifacts.length > 0) {
      try {
        this.onFlushed?.(artifacts.map((artifact) => ({ path: artifact.path })));
      } catch {
      }
    }
    if (this.notifyMode === "off") return;
    if (ok.length === 0 && failed.length === 0 && cancelled.length > 0) return;
    if (this.notifyMode === "done-only" && ok.length === 0) return;
    const cancelledPart = cancelled.length > 0 ? `\uFF0C${cancelled.length} \u5DF2\u4E2D\u65AD` : "";
    const lines = [];
    if (this.pending > 0) {
      lines.push(`\u672C\u6279 ${this.total} \u6761\u91CC\u5DF2\u7ED3\u675F ${all.length} \u6761\uFF08${ok.length} \u6210\u529F\uFF0C${failed.length} \u5931\u8D25${cancelledPart}\uFF09\uFF0C\u8FD8\u6709 ${this.pending} \u6761\u5728\u8DD1\u3002\u8BF7\u4E0D\u8981\u91CD\u590D\u63D0\u4EA4\uFF0C\u7A0D\u540E\u7528 comfyui_runs \u67E5\u3002`);
    } else {
      lines.push(`\u672C\u6279 ${this.total} \u6761\u5168\u90E8\u7ED3\u675F\uFF08${ok.length} \u6210\u529F\uFF0C${failed.length} \u5931\u8D25${cancelledPart}\uFF09\uFF0C\u7528\u65F6 ${duration}\u3002`);
    }
    if (artifacts.length > 0) {
      lines.push("");
      for (const artifact of artifacts) {
        const size = artifact.width !== void 0 && artifact.height !== void 0 ? ` \xB7 ${artifact.width}\xD7${artifact.height}` : "";
        const bytes = artifact.bytes === void 0 ? "" : ` \xB7 ${Math.round(artifact.bytes / 1024)} KB`;
        const summary = artifact.summary !== void 0 && artifact.summary !== "" ? ` \xB7 ${artifact.summary}` : "";
        lines.push(`- ${artifact.path}${size}${bytes}${summary}`);
      }
    }
    if (failed.length > 0) {
      lines.push("");
      for (const item of failed) {
        const label = item.index === void 0 ? item.promptId : `\u7B2C ${item.index + 1} \u6761`;
        lines.push(`\u5931\u8D25\uFF1A${label}\uFF08${item.text}\uFF09`);
      }
    }
    if (cancelled.length > 0) {
      lines.push("");
      for (const item of cancelled) {
        const label = item.index === void 0 ? item.promptId : `\u7B2C ${item.index + 1} \u6761`;
        lines.push(`\u5DF2\u4E2D\u65AD\uFF1A${label}\uFF08\u7531\u7528\u6237\u624B\u52A8\u4E2D\u65AD\uFF0C\u4E0D\u8981\u81EA\u52A8\u91CD\u8BD5\uFF09`);
      }
    }
    try {
      this.deliver(formatNoticeEnvelope(lines.join("\n")));
    } catch (error) {
      try {
        this.logger?.warn?.(`[batch] \u6C47\u603B\u901A\u77E5\u672A\u9001\u8FBE\uFF1A${error instanceof Error ? error.message : String(error)}`);
      } catch {
      }
    }
  }
  /** 从一条结果里取出产物行。`text` 里没有结构化信息时退回空数组。 */
  artifactsOf(run) {
    if (run.artifactDetails !== void 0 && run.artifactDetails.length > 0) {
      return run.summary === void 0 || run.summary === "" ? run.artifactDetails : run.artifactDetails.map((detail) => detail.summary === void 0 ? { ...detail, summary: run.summary } : detail);
    }
    if (run.artifacts === void 0) return [];
    return run.artifacts.map((path12) => run.summary === void 0 || run.summary === "" ? { path: path12 } : { path: path12, summary: run.summary });
  }
  /** 停掉超时定时器（插件卸载或调用方取消）。 */
  dispose() {
    if (this.timer !== void 0) {
      clearTimeout(this.timer);
      this.timer = void 0;
    }
  }
};

// packages/core/src/run/registry.ts
import fs13 from "node:fs";
import path11 from "node:path";
import { isDeepStrictEqual } from "node:util";

// packages/core/src/run/events.ts
function snapshotRunRecord(record) {
  return structuredClone(record);
}
function copyEvent(event) {
  if (event.kind === "preview") {
    return {
      ...event,
      record: snapshotRunRecord(event.record),
      preview: { ...event.preview, bytes: new Uint8Array(event.preview.bytes) }
    };
  }
  if (event.kind === "submit" || event.kind === "update") {
    return { ...event, record: snapshotRunRecord(event.record) };
  }
  return { ...event };
}
var RunEventHub = class {
  listeners = /* @__PURE__ */ new Set();
  get hasListeners() {
    return this.listeners.size > 0;
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  emit(event) {
    if (this.listeners.size === 0) return;
    const targets = [...this.listeners];
    for (const listener of targets) {
      try {
        listener(targets.length === 1 ? event : copyEvent(event));
      } catch {
      }
    }
  }
};

// packages/core/src/run/record-schema.ts
var RUN_STATES = ["queued", "running", "done", "failed", "cancelled", "unknown"];
var ALL_STATES = new Set(RUN_STATES);
var ALLOWED_RUN_TRANSITIONS = {
  queued: ALL_STATES,
  running: /* @__PURE__ */ new Set(["running", "done", "failed", "cancelled", "unknown"]),
  unknown: ALL_STATES,
  done: /* @__PURE__ */ new Set(["done"]),
  failed: /* @__PURE__ */ new Set(["failed", "done"]),
  cancelled: /* @__PURE__ */ new Set(["cancelled", "done"])
};
function canTransitionRunState(current, next) {
  return ALLOWED_RUN_TRANSITIONS[current]?.has(next) === true;
}
var RUN_RECORD_PATCH_FIELDS = [
  "state",
  "batchId",
  "callId",
  "startedAt",
  "finishedAt",
  "queuePosition",
  "progress",
  "artifacts",
  "error",
  "stale"
];
function pickRunRecordPatch(patch) {
  const source = patch;
  const clean = {};
  for (const field of RUN_RECORD_PATCH_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(source, field)) clean[field] = source[field];
  }
  if (clean.state === void 0) delete clean.state;
  return clean;
}

// packages/core/src/run/registry.ts
var MAX_RECORDS = 200;
var MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
var FILE_NAME = "runs.json";
var TERMINAL_STATES = /* @__PURE__ */ new Set(["done", "failed", "cancelled"]);
function mergeRecordsForFlush(diskRecords, memRecords, dirtyIds) {
  const merged = /* @__PURE__ */ new Map();
  for (const diskRec of diskRecords) {
    merged.set(diskRec.promptId, diskRec);
  }
  for (const [id, memRec] of memRecords) {
    const diskRec = merged.get(id);
    if (diskRec === void 0) {
      merged.set(id, memRec);
      continue;
    }
    if (!dirtyIds.has(id)) {
      merged.set(id, diskRec);
      continue;
    }
    const diskTerminal = TERMINAL_STATES.has(diskRec.state);
    if (diskTerminal && !TERMINAL_STATES.has(memRec.state)) {
      merged.set(id, diskRec);
    } else if (diskRec.state === "done" && memRec.state !== "done") {
      merged.set(id, diskRec);
    } else {
      merged.set(id, memRec);
    }
  }
  return [...merged.values()].sort((a, b) => {
    const ta = Math.max(a.finishedAt ?? 0, a.startedAt ?? 0, a.submittedAt);
    const tb = Math.max(b.finishedAt ?? 0, b.startedAt ?? 0, b.submittedAt);
    return tb - ta || b.seq - a.seq;
  }).slice(0, MAX_RECORDS);
}
var RunRegistry = class {
  records = /* @__PURE__ */ new Map();
  /** 自上次落盘后本实例修改过的 promptId，供多写入者 flush 合并时判定归属。 */
  dirtyIds = /* @__PURE__ */ new Set();
  /** 下一个登记序号；从盘上读回时取最大值 +1，重启后仍单调。 */
  nextSeq = 1;
  /** 下一个预览帧序号（纯内存，每次写入新帧自增）。 */
  nextPreviewSeq = 1;
  /** 落盘路径；为空则只在内存里。 */
  filePath;
  writeTimer;
  dirty = false;
  /**
   * 最新一帧潜空间预览图。
   *
   * **只在内存、运行结束即清、绝不落盘**：一帧几十 KB，30 步的图会推几十帧，
   * 写盘纯属浪费；而且它是"此刻正在画什么"的瞬时信息，重启后毫无意义。
   */
  previews = /* @__PURE__ */ new Map();
  events = new RunEventHub();
  /**
   * @param outputDir - 会话产物目录（写 `<dir>/runs.json`）。不传则纯内存。
   */
  constructor(outputDir) {
    this.filePath = outputDir === void 0 ? void 0 : path11.join(outputDir, FILE_NAME);
    if (this.filePath !== void 0) this.load();
  }
  /** 从盘上读回历史。进程重启时还在跑的，标成 stale。 */
  load() {
    if (this.filePath === void 0) return;
    let parsed;
    try {
      if (!fs13.existsSync(this.filePath)) return;
      parsed = JSON.parse(fs13.readFileSync(this.filePath, "utf8"));
    } catch {
      return;
    }
    if (!Array.isArray(parsed)) return;
    for (const raw of parsed) {
      if (raw === null || typeof raw !== "object") continue;
      const record = raw;
      if (typeof record.promptId !== "string" || record.promptId === "") continue;
      if (record.state === "queued" || record.state === "running") {
        record.state = "unknown";
        record.stale = true;
      }
      this.records.set(record.promptId, record);
      if (typeof record.seq === "number" && record.seq >= this.nextSeq) this.nextSeq = record.seq + 1;
    }
  }
  /**
   * 内存裁剪。
   *
   * **先淘汰终态**（done / failed / unknown），只有全是 active 时才退回按 seq 淘汰 ——
   * 否则 200 条都在跑的时候，新提交一条会把最老的 running 删掉：面板上那条正在跑的
   * 任务凭空消失，之后的 update 也变成静默空操作。
   */
  trim() {
    if (this.records.size < MAX_RECORDS) return;
    const all = [...this.records.values()];
    const finished = all.filter((record) => record.state !== "queued" && record.state !== "running").sort((a, b) => a.seq - b.seq);
    const active = all.filter((record) => record.state === "queued" || record.state === "running").sort((a, b) => a.seq - b.seq);
    const need = this.records.size - MAX_RECORDS + 1;
    for (const record of [...finished, ...active].slice(0, Math.max(0, need))) {
      this.records.delete(record.promptId);
      this.previews.delete(record.promptId);
      if (this.events.hasListeners) this.events.emit({ kind: "evict", promptId: record.promptId, reason: "trim" });
    }
  }
  /** 攒一下再写：进度更新很频繁，每次落盘会拖慢轮询。 */
  scheduleFlush() {
    if (this.filePath === void 0) return;
    this.dirty = true;
    if (this.writeTimer !== void 0) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = void 0;
      this.flush();
    }, 1e3);
    this.writeTimer.unref?.();
  }
  /** 立即落盘（插件卸载时用）。合并同目录其他写入者已落盘的记录，且写入失败时保留 dirty 以便后续重试。 */
  flush() {
    if (this.filePath === void 0 || !this.dirty) return;
    let tmp;
    try {
      fs13.mkdirSync(path11.dirname(this.filePath), { recursive: true });
      let diskRecords = [];
      try {
        if (fs13.existsSync(this.filePath)) {
          const raw = JSON.parse(fs13.readFileSync(this.filePath, "utf8"));
          if (Array.isArray(raw)) {
            diskRecords = raw.filter((item) => item !== null && typeof item === "object" && typeof item.promptId === "string" && item.promptId !== "");
          }
        }
      } catch {
        diskRecords = [];
      }
      const all = mergeRecordsForFlush(diskRecords, this.records, this.dirtyIds);
      for (const rec of diskRecords) {
        if (typeof rec.seq === "number" && rec.seq >= this.nextSeq) this.nextSeq = rec.seq + 1;
      }
      tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs13.writeFileSync(tmp, `${JSON.stringify(all, null, 1)}
`, "utf8");
      fs13.renameSync(tmp, this.filePath);
      tmp = void 0;
      this.dirty = false;
      this.dirtyIds.clear();
    } catch {
      if (tmp !== void 0) {
        try {
          fs13.unlinkSync(tmp);
        } catch {
        }
      }
    }
  }
  /**
   * 登记一次提交。
   *
   * @param promptId - ComfyUI 给的 id。
   * @param workflowId - 工作流 id。
   * @param batchId - 批量提交时的批次标识。
   * @param callId - 工具调用 id（同步/异步卡片实时查询进度用）。
   */
  submit(promptId, workflowId, batchId, callId) {
    this.trim();
    const record = {
      promptId,
      workflowId,
      seq: this.nextSeq++,
      state: "queued",
      submittedAt: Date.now(),
      ...batchId === void 0 ? {} : { batchId },
      ...callId === void 0 || callId === "" ? {} : { callId }
    };
    this.records.set(promptId, record);
    this.dirtyIds.add(promptId);
    this.scheduleFlush();
    if (this.events.hasListeners) this.events.emit({ kind: "submit", promptId, record: snapshotRunRecord(record) });
  }
  /**
   * 更新状态。只合并传入的字段。
   *
   * 终态（done / failed / cancelled）不允许被迟到的队列快照或进度心跳改回活跃态；
   * cancelled 也不允许被迟到的 failed 覆盖。
   *
   * @param promptId - 运行 id。
   * @param patch - 要改的字段。
   */
  update(promptId, patch) {
    const current = this.records.get(promptId);
    if (current === void 0) return;
    const clean = pickRunRecordPatch(patch);
    const nextState = clean.state;
    if (nextState !== void 0 && (typeof nextState !== "string" || !RUN_STATES.includes(nextState) || !canTransitionRunState(current.state, nextState))) {
      return;
    }
    if (TERMINAL_STATES.has(current.state) && nextState === void 0) {
      const keys = Object.keys(clean);
      if (keys.length === 0 || keys.every((k) => k === "progress" || k === "queuePosition" || k === "startedAt")) return;
    }
    if (current.state === "unknown" && (nextState === "running" || nextState === "queued")) {
      delete current.error;
      delete current.finishedAt;
      delete current.stale;
      if (!Object.prototype.hasOwnProperty.call(clean, "queuePosition")) delete current.queuePosition;
      if (!Object.prototype.hasOwnProperty.call(clean, "progress")) delete current.progress;
    }
    const before = structuredClone(current);
    Object.assign(current, clean);
    if (isDeepStrictEqual(before, current)) return;
    this.dirtyIds.add(promptId);
    const state = current.state;
    const previewDropped = (state === "done" || state === "failed" || state === "cancelled" || state === "unknown") && this.previews.delete(promptId);
    this.scheduleFlush();
    if (this.events.hasListeners) {
      this.events.emit({ kind: "update", promptId, record: snapshotRunRecord(current) });
      if (previewDropped) this.events.emit({ kind: "preview_dropped", promptId });
    }
  }
  /**
   * 有则更新、无则补建。供续查在记录被 `MAX_RECORDS` 淘汰或 `runs.json` 被清后，
   * 把真实观测到的活跃/终态写回注册表；仍走同一套状态转移与字段白名单。
   *
   * 满 200 条且全部活跃时不回填历史终态，避免旧任务挤掉正在跑的任务。
   */
  upsert(promptId, workflowId, patch, options) {
    const clean = pickRunRecordPatch(patch);
    const nextState = clean.state;
    if (nextState !== void 0 && (typeof nextState !== "string" || !RUN_STATES.includes(nextState))) {
      return false;
    }
    if (this.records.has(promptId)) {
      this.update(promptId, patch);
      return true;
    }
    if (this.records.size >= MAX_RECORDS && this.activeCount() >= MAX_RECORDS && (nextState === "done" || nextState === "failed" || nextState === "cancelled" || nextState === "unknown")) {
      return false;
    }
    this.trim();
    const now = Date.now();
    const submittedAt = options?.submittedAt ?? (options?.durationMs === void 0 ? now : Math.max(0, (clean.finishedAt ?? now) - options.durationMs));
    this.records.set(promptId, {
      promptId,
      workflowId,
      seq: this.nextSeq++,
      state: "queued",
      submittedAt
    });
    this.dirtyIds.add(promptId);
    this.scheduleFlush();
    if (this.events.hasListeners) {
      this.events.emit({ kind: "submit", promptId, record: snapshotRunRecord(this.records.get(promptId)) });
    }
    if (Object.keys(clean).length > 0) this.update(promptId, clean);
    return true;
  }
  /**
   * 存一帧预览图（覆盖上一帧）。
   *
   * 只保留最新一帧：预览的用途是"现在画到什么样"，历史帧没有任何消费方。
   *
   * @param promptId - 运行 id。
   * @param mime - 图像 MIME。
   * @param bytes - 图像字节。
   */
  setPreview(promptId, mime, bytes) {
    const record = this.records.get(promptId);
    if (record === void 0) return;
    if (record.state !== "queued" && record.state !== "running") return;
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_PREVIEW_BYTES) return;
    const entry = { mime, bytes, at: Date.now(), seq: this.nextPreviewSeq++ };
    this.previews.set(promptId, entry);
    if (this.events.hasListeners) {
      this.events.emit({
        kind: "preview",
        promptId,
        record: snapshotRunRecord(record),
        preview: { mime, seq: entry.seq, bytes: new Uint8Array(bytes) }
      });
    }
  }
  /**
   * 取最新一帧预览图。
   *
   * @param promptId - 运行 id。
   */
  preview(promptId) {
    return this.previews.get(promptId);
  }
  /** 丢弃某条运行的预览帧（运行结束时）。 */
  dropPreview(promptId) {
    if (this.previews.delete(promptId) && this.events.hasListeners) {
      this.events.emit({ kind: "preview_dropped", promptId });
    }
  }
  /** 订阅同进程内的运行状态/预览变化；返回幂等退订函数。 */
  subscribe(listener) {
    return this.events.subscribe(listener);
  }
  /** 查询一条。 */
  get(promptId) {
    return this.records.get(promptId);
  }
  /**
   * 列出记录。
   *
   * @param filter - 按状态 / 批次 / 工具调用 id 筛；不传则全部。
   * @param limit - 最多几条，默认 20。
   */
  list(filter) {
    let all = [...this.records.values()];
    if (filter?.state !== void 0) all = all.filter((record) => record.state === filter.state);
    if (filter?.batchId !== void 0) all = all.filter((record) => record.batchId === filter.batchId);
    if (filter?.callId !== void 0) all = all.filter((record) => record.callId === filter.callId);
    all.sort((a, b) => b.seq - a.seq);
    return all.slice(0, Math.max(1, Math.min(200, filter?.limit ?? 20)));
  }
  /** 还有几条在跑/排队。 */
  activeCount() {
    let count = 0;
    for (const record of this.records.values()) {
      if (record.state === "queued" || record.state === "running") count += 1;
    }
    return count;
  }
  /** 清空（测试用）。 */
  clear() {
    this.records.clear();
    this.previews.clear();
    this.dirtyIds.clear();
    this.dirty = false;
    if (this.events.hasListeners) this.events.emit({ kind: "clear" });
  }
};

// packages/core/src/run/overrides.ts
function applyOverrides(workflow, surface, vars, patches) {
  const merged = { ...vars };
  if (patches === void 0 || patches.length === 0) {
    return { vars: merged, internal: 0, viaVars: 0 };
  }
  let internal = 0;
  let viaVars = 0;
  for (const patch of patches) {
    const slot = surface.inputs.find((candidate) => matchesBind(candidate.bind, `${patch.nodeId}.inputs.${patch.input}`));
    if (slot !== void 0) {
      merged[slot.name] = patch.value;
      viaVars += 1;
      continue;
    }
    const node = workflow[patch.nodeId];
    if (node !== void 0 && node.inputs !== null && typeof node.inputs === "object") {
      node.inputs[patch.input] = patch.value;
      internal += 1;
    }
  }
  return { vars: merged, internal, viaVars };
}
function overrideNotes(outcome) {
  if (outcome.viaVars === 0 && outcome.internal === 0) return [];
  const parts = [];
  if (outcome.viaVars > 0) parts.push(`${outcome.viaVars} \u5904\u53C2\u6570\u69FD\u4F4D`);
  if (outcome.internal > 0) parts.push(`${outcome.internal} \u5904\u5185\u90E8\u53C2\u6570`);
  return [`\u5DF2\u5E94\u7528 ${parts.join(" + ")}\u7684\u4E00\u6B21\u6027\u8986\u76D6\uFF08\u672A\u5199\u5165\u6A21\u677F\uFF09\u3002`];
}
export {
  BG_WATCH_MAX_MS,
  BatchCollector,
  NOTICE_HEADER,
  RunRegistry,
  SWEEP_MIN_BUDGET_MS,
  TRANSIENT_FINAL_STATE,
  TRANSIENT_LIMIT,
  applyOverrides,
  attachPromptId,
  attachSubmitNotes,
  canTransitionRunState,
  checkRun,
  clearInterrupted,
  codeOf,
  codeOrDefault,
  collectArtifacts,
  fileRefsOf,
  finalStateOf,
  forgetRun,
  formatNoticeEnvelope,
  giveUpMessage,
  hasWatcher,
  isFatalRunError,
  isInterrupted,
  isRetryable,
  markInterrupted,
  overrideNotes,
  pickArtifacts,
  promptIdOf,
  recallRun,
  recordArtifacts,
  registerBackgroundWatcher,
  rememberRun,
  resumeRun,
  reuseDoneOutcome,
  runWorkflow,
  saveExternalArtifacts,
  settleRunError,
  stopAllWatchers,
  stopWatcher,
  submitNotesOf,
  submitWorkflow,
  sweepBudgetOf,
  sweepRun,
  waitForRun,
  watchRun
};
