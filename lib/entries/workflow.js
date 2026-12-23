var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};

// packages/dsh/src/entries/workflow.ts
import fs45 from "node:fs";
import os3 from "node:os";
import path48 from "node:path";

// packages/dsh/src/components/panel-workflow/server/routes.ts
import fs18 from "node:fs";
import path16 from "node:path";

// packages/core/src/comfy/client.ts
import crypto from "node:crypto";

// packages/core/src/foundation/config.ts
var DEFAULT_CACHE_MS = 3e4;
var DEFAULT_BASE_URL = "http://127.0.0.1:8188";
var DEFAULT_POSES_ORIGIN = "https://ai-pose-gallery.anhao.app";
var DEFAULT_ATLAS_ORIGIN = "https://gladosai.github.io/female-appearance-atlas";
var ENV_KEYS = [
  ["COMFYUI_URL", "baseUrl"],
  ["COMFYUI_BASE_URL", "baseUrl"],
  ["COMFYUI_TIMEOUT_MS", "timeoutMs"],
  ["COMFYUI_RUN_WAIT", "runWait"],
  ["COMFYUI_NOTIFY_MODE", "notifyMode"],
  ["CWB_MODE", "mode"]
];
function normalizeCloudEndpoint(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (trimmed === "") return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return trimmed;
    if (parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "[::1]" || parsed.hostname === "::1")) {
      return trimmed;
    }
    return "";
  } catch {
    return "";
  }
}
function normalizeApiPrefix(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, "");
  return trimmed === "" ? "" : `/${trimmed}`;
}
function fromEnv(env) {
  const out = {};
  for (const [envKey, configKey] of ENV_KEYS) {
    const value = env[envKey];
    if (typeof value === "string" && value.trim() !== "") out[configKey] = value;
  }
  return out;
}
function resolveSettings(input, env = process.env) {
  const envSettings = fromEnv(env);
  const raw = input !== null && typeof input === "object" ? input : {};
  const pick = (key) => raw[key] !== void 0 ? raw[key] : envSettings[key];
  const envProgressRaw = String(env.COMFYUI_PROGRESS_WS ?? "").trim().toLowerCase();
  const envProgress = ["0", "false", "no", "off"].includes(envProgressRaw) ? false : ["1", "true", "yes", "on"].includes(envProgressRaw) ? true : void 0;
  const int = (value, fallback, min, max) => {
    const n = typeof value === "number" ? Math.round(value) : Number.parseInt(String(value ?? ""), 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  const str = (value, fallback) => typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
  const oneOf = (value, allowed, fallback) => typeof value === "string" && allowed.includes(value) ? value : fallback;
  const listOf = (value) => Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim() !== "") : [];
  const recordOf = (value) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "string") out[key] = item;
    }
    return out;
  };
  const rawAuto = raw.autoRoots !== null && typeof raw.autoRoots === "object" && !Array.isArray(raw.autoRoots) ? raw.autoRoots : {};
  const rawRemote = raw.remote !== null && typeof raw.remote === "object" && !Array.isArray(raw.remote) ? raw.remote : {};
  const rawCloud = raw.cloud !== null && typeof raw.cloud === "object" && !Array.isArray(raw.cloud) ? raw.cloud : {};
  const rawRunningHub = rawCloud.runninghub !== null && typeof rawCloud.runninghub === "object" && !Array.isArray(rawCloud.runninghub) ? rawCloud.runninghub : {};
  const pickCloud = (key, envKey) => {
    const envValue = env[envKey];
    if (typeof envValue === "string" && envValue.trim() !== "") return envValue;
    return rawCloud[key];
  };
  const cloudStr = (key, envKey) => {
    const value = pickCloud(key, envKey);
    return typeof value === "string" ? value.trim() : "";
  };
  const rawEnvMode = typeof env.CWB_MODE === "string" ? env.CWB_MODE.trim() : "";
  const validEnvMode = rawEnvMode === "local" || rawEnvMode === "remote" || rawEnvMode === "cloud" ? rawEnvMode : void 0;
  const outputDir = raw.outputDir;
  return {
    roots: listOf(raw.roots),
    maxDepth: int(raw.maxDepth, 3, 0, 8),
    maxItems: int(raw.maxItems, 4e3, 50, 2e4),
    cacheMs: int(raw.cacheMs, DEFAULT_CACHE_MS, 0, 6e4),
    excludeDirs: listOf(raw.excludeDirs),
    excludeRoots: listOf(raw.excludeRoots),
    autoRoots: {
      cwd: rawAuto.cwd !== false,
      workspaces: rawAuto.workspaces !== false,
      comfyOutput: rawAuto.comfyOutput !== false
    },
    includeHidden: raw.includeHidden === true,
    baseUrl: str(pick("baseUrl"), DEFAULT_BASE_URL).replace(/\/+$/, ""),
    headers: recordOf(raw.headers),
    outputDir: typeof outputDir === "string" && outputDir.trim() !== "" ? outputDir.trim() : null,
    workflowsDir: typeof raw.workflowsDir === "string" && raw.workflowsDir.trim() !== "" ? raw.workflowsDir.trim() : null,
    uploadsDir: typeof raw.uploadsDir === "string" && raw.uploadsDir.trim() !== "" ? raw.uploadsDir.trim() : null,
    indexFile: typeof raw.indexFile === "string" && raw.indexFile.trim() !== "" ? raw.indexFile.trim() : null,
    disabledComponents: Array.isArray(raw.disabledComponents) ? raw.disabledComponents.filter((item) => typeof item === "string" && item.trim() !== "").map((item) => item.trim()) : [],
    assetRoots: listOf(raw.assetRoots),
    strictVars: raw.strictVars !== false,
    workflowSkillGate: oneOf(raw.workflowSkillGate, ["with-skill", "always", "off"], "with-skill"),
    runMode: oneOf(raw.runMode, ["conversation", "direct"], "conversation"),
    returnImages: oneOf(raw.returnImages, ["first", "all", "none"], "first"),
    autoDetect: raw.autoDetect !== false,
    autoStart: raw.autoStart !== false,
    startCommand: listOf(raw.startCommand),
    readyTimeoutMs: int(raw.readyTimeoutMs, 18e4, 5e3, 9e5),
    // 默认**不回收**：`/queue` 只能看到 prompt 队列，看不到模型下载/安装。用户拉一个大模型
    // 超过 5 分钟、期间没有工具调用，实例就会被判成"空闲"杀掉 —— 那正是"下到一半被打断、
    // 卡在下载状态"的经典事故。想省显存自己设成 300000；开着时回收前会先问 `/queue`。
    idleShutdownMs: int(raw.idleShutdownMs, 0, 0, 36e5),
    timeoutMs: int(pick("timeoutMs"), 12e4, 1e3, 36e5),
    viewTimeoutMs: int(raw.viewTimeoutMs, 12e4, 1e4, 6e5),
    // 默认异步：出图要几分钟，让工具调用一直挂着会让用户以为连接断了。
    // 想每次都同步拿产物（顺带登记资产索引）就设成 sync。
    runWait: oneOf(pick("runWait"), ["async", "sync"], "async"),
    // 默认关闭后台主动唤醒：后台仍自动收图、写 sidecar、登记相册索引并刷新卡片，
    // 避免长图/批量/中断场景下意外唤醒模型导致重复出图。
    notifyMode: oneOf(pick("notifyMode"), ["off", "done-only", "all"], "off"),
    runWaitMaxMs: int(raw.runWaitMaxMs, 18e5, 1e3, 18e5),
    pollIntervalMs: int(raw.pollIntervalMs, 1e3, 100, 1e4),
    indexMode: oneOf(raw.indexMode, ["auto", "off"], "auto"),
    betterSidebarTab: oneOf(raw.betterSidebarTab, ["auto", "on", "off"], "auto"),
    progressStream: typeof raw.progressStream === "boolean" ? raw.progressStream : envProgress ?? true,
    posesOrigin: (() => {
      const value = str(raw.posesOrigin, DEFAULT_POSES_ORIGIN).replace(/\/+$/, "");
      return /^https:\/\//.test(value) ? value : DEFAULT_POSES_ORIGIN;
    })(),
    atlasOrigin: (() => {
      const value = str(raw.atlasOrigin, DEFAULT_ATLAS_ORIGIN).replace(/\/+$/, "");
      return /^https:\/\//.test(value) ? value : DEFAULT_ATLAS_ORIGIN;
    })(),
    personalMaterialsDir: typeof raw.personalMaterialsDir === "string" && raw.personalMaterialsDir.trim() !== "" ? raw.personalMaterialsDir.trim() : null,
    customMaterialPackDirs: listOf(raw.customMaterialPackDirs),
    mode: validEnvMode ?? oneOf(raw.mode, ["local", "remote", "cloud"], "local"),
    remote: {
      endpoint: str(rawRemote.endpoint, "").replace(/\/+$/, ""),
      apiKey: typeof rawRemote.apiKey === "string" ? rawRemote.apiKey.trim() : ""
    },
    cloud: {
      provider: oneOf(
        (() => {
          const val = pickCloud("provider", "CWB_CLOUD_PROVIDER");
          return typeof val === "string" ? val.trim() : val;
        })(),
        ["none", "comfy-cloud", "runninghub", "custom-comfy"],
        "none"
      ),
      endpoint: normalizeCloudEndpoint(pickCloud("endpoint", "CWB_CLOUD_ENDPOINT")),
      apiKey: cloudStr("apiKey", "CWB_CLOUD_API_KEY"),
      apiPrefix: normalizeApiPrefix(pickCloud("apiPrefix", "CWB_CLOUD_API_PREFIX")),
      authHeader: cloudStr("authHeader", "CWB_CLOUD_AUTH_HEADER"),
      authScheme: cloudStr("authScheme", "CWB_CLOUD_AUTH_SCHEME"),
      wsTokenParam: cloudStr("wsTokenParam", "CWB_CLOUD_WS_TOKEN_PARAM"),
      runninghub: {
        defaultAppId: typeof rawRunningHub.defaultAppId === "string" ? rawRunningHub.defaultAppId.trim() : "",
        pollIntervalMs: int(rawRunningHub.pollIntervalMs, 2e3, 500, 3e4)
      }
    }
  };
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
      const name2 = modelNameIn(ctx.text);
      const target = name2 === void 0 ? "\u7F3A\u7684\u90A3\u4E2A\u6A21\u578B\u6587\u4EF6" : `${name2}`;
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
  for (const name2 of extraAuthHeaders) {
    const lower = name2.trim().toLowerCase();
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
  const pending2 = firstArray(bag, PENDING_KEYS);
  return (running?.length ?? 0) > 0 || (pending2?.length ?? 0) > 0;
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
  async request(path49, init = {}, timeoutMs = this.requestTimeoutMs, skipEnsure = false, wrapNetworkError, externalSignal) {
    if (isSignalAborted(externalSignal)) throw new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002");
    if (this.ensure !== void 0 && !skipEnsure) {
      const ready = await this.ensure();
      if (!ready) throw comfyUnreachable(this.baseUrl, new Error("\u670D\u52A1\u672A\u5C31\u7EEA\uFF0C\u81EA\u52A8\u62C9\u8D77\u4E5F\u5931\u8D25\u4E86"));
    }
    const url = this.urlOf(path49);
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
    const name2 = typeof bag?.name === "string" ? bag.name : "";
    if (name2 === "") throw new RunError("output_unreadable", "ComfyUI \u6CA1\u6709\u8FD4\u56DE\u6587\u4EF6\u540D\u3002", "\u68C0\u67E5 /upload/image \u7684\u8FD4\u56DE\u683C\u5F0F\u3002");
    return { name: name2, subfolder: typeof bag?.subfolder === "string" ? bag.subfolder : "" };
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
function pluginDataDir() {
  return path.join(homeDir(), ".dsh-comfyui-workbench");
}
function workflowsDir() {
  return path.join(pluginDataDir(), "workflows");
}
function canonical(target) {
  const abs = path.resolve(target);
  try {
    return fs.realpathSync.native(abs);
  } catch {
    const tail = [];
    let cur = abs;
    for (let depth = 0; depth < 64; depth += 1) {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      tail.push(path.basename(cur));
      cur = parent;
      try {
        const realAncestor = fs.realpathSync.native(cur);
        tail.reverse();
        return path.join(realAncestor, ...tail);
      } catch {
      }
    }
    return abs;
  }
}
function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}
function foldPathCase(value) {
  return process.platform === "win32" ? value.toLowerCase() : value;
}
var OUTPUT_FILE_EXTENSIONS = /* @__PURE__ */ new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".bmp",
  ".tif",
  ".tiff",
  ".avif",
  ".svg",
  ".mp4",
  ".webm",
  ".mov",
  ".mkv",
  ".avi",
  ".wav",
  ".mp3",
  ".flac",
  ".json",
  ".txt"
]);
function assertDirectoryPath(resolved, raw) {
  const ext = path.extname(path.basename(resolved)).toLowerCase();
  if (ext === "" || !OUTPUT_FILE_EXTENSIONS.has(ext)) return;
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) return;
  } catch {
  }
  const suggested = path.dirname(raw.replace(/\\/g, "/"));
  const hintDir = suggested === "." || suggested === "" ? "comfyui-output" : suggested;
  const error = new Error(
    `outputPath \u53EA\u63A5\u53D7\u76EE\u5F55\u8DEF\u5F84\uFF0C\u4E0D\u63A5\u53D7\u6587\u4EF6\u540D\uFF08\u6536\u5230\u300C${raw}\u300D\uFF09\u3002\u8BF7\u6539\u4F20\u76EE\u5F55\u8DEF\u5F84\uFF0C\u4F8B\u5982\u300C${hintDir}\u300D\uFF08\u6587\u4EF6\u540D\u7531\u5DE5\u4F5C\u6D41\u81EA\u52A8\u751F\u6210\uFF09\u3002`
  );
  error.code = "invalid_output_path";
  throw error;
}
function resolveOutputDir(rawOutputPath, sessionDir, fallbackDir) {
  const raw = typeof rawOutputPath === "string" ? rawOutputPath.trim() : "";
  if (raw === "") return fallbackDir;
  if (path.isAbsolute(raw)) {
    const resolved2 = path.resolve(raw);
    assertDirectoryPath(resolved2, raw);
    return resolved2;
  }
  const base = typeof sessionDir === "string" ? sessionDir.trim() : "";
  if (base === "") {
    const error = new Error(
      `\u76F8\u5BF9\u8F93\u51FA\u8DEF\u5F84\u300C${raw}\u300D\u5FC5\u987B\u57FA\u4E8E\u5F53\u524D\u4F1A\u8BDD\u9879\u76EE\u6839\u76EE\u5F55\u89E3\u6790\uFF0C\u4F46\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u7684\u4F1A\u8BDD\u9879\u76EE\u6839\uFF08sessionDir\uFF09\u3002\u8BF7\u6539\u4F20\u7EDD\u5BF9\u8DEF\u5F84\uFF0C\u6216\u5728\u6253\u5F00\u9879\u76EE\u5DE5\u4F5C\u533A\u7684\u5BF9\u8BDD\u4E2D\u4F7F\u7528\u3002`
    );
    error.code = "invalid_output_path";
    throw error;
  }
  const resolved = path.resolve(base, raw);
  assertDirectoryPath(resolved, raw);
  return resolved;
}
function globToRegexBody(pattern) {
  return pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0DOUBLE\0").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\0DOUBLE\0/g, ".*");
}
function normalizeSlash(value) {
  const unified = foldPathCase(value).replace(/\\/g, "/");
  return unified.length > 1 ? unified.replace(/\/+$/, "") : unified;
}
function isExcludedPath(targetPath, patterns) {
  if (patterns === void 0 || patterns.length === 0) return false;
  const normTarget = normalizeSlash(path.resolve(targetPath));
  const normCanon = normalizeSlash(canonical(targetPath));
  const candidates = normCanon === normTarget ? [normTarget] : [normTarget, normCanon];
  for (const raw of patterns) {
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    const slash = trimmed.replace(/\\/g, "/").replace(/\/+$/, "");
    const folded = foldPathCase(slash);
    if (/[*?]/.test(folded)) {
      let expr;
      if (folded.startsWith("**/") && folded.endsWith("/**") && folded.length > 6) {
        const mid = folded.slice(3, -3);
        expr = new RegExp(`(?:^|/)${globToRegexBody(mid)}(?:/|$)`);
      } else if (folded.endsWith("/**") && folded.length > 3) {
        const head = folded.slice(0, -3);
        expr = new RegExp(`^${globToRegexBody(head)}(?:/.*)?$`);
      } else if (folded.startsWith("**/") && folded.length > 3) {
        const tail = folded.slice(3);
        expr = new RegExp(`(?:^|/)${globToRegexBody(tail)}(?:/.*)?$`);
      } else if (!folded.includes("/")) {
        const segRe = new RegExp(`^${globToRegexBody(folded)}$`);
        if (candidates.some((item) => item.split("/").filter(Boolean).some((seg) => segRe.test(seg)))) return true;
        continue;
      } else {
        expr = new RegExp(`^${globToRegexBody(folded)}(?:/.*)?$`);
      }
      if (candidates.some((item) => expr.test(item))) return true;
      continue;
    }
    if (!trimmed.includes("/") && !trimmed.includes("\\") && !trimmed.includes(":") && trimmed !== "." && trimmed !== "..") {
      const seg = foldPathCase(trimmed);
      if (candidates.some((item) => item.split("/").filter(Boolean).includes(seg))) return true;
      continue;
    }
    const patTargets = /* @__PURE__ */ new Set([
      normalizeSlash(path.resolve(trimmed)),
      normalizeSlash(canonical(trimmed))
    ]);
    for (const pat of patTargets) {
      if (candidates.some((item) => item === pat || item.startsWith(`${pat}/`))) return true;
    }
  }
  return false;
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
  return names.map((name2) => path2.join(installs, name2, "ComfyUI"));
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
  for (const name2 of enumOf(objectInfo, "UNETLoader", "unet_name")) found.add(name2);
  for (const name2 of enumOf(objectInfo, "DiffusionModelLoader", "model_name")) found.add(name2);
  for (const name2 of enumOf(objectInfo, "DiffusionModelLoader", "unet_name")) found.add(name2);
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
  const name2 = typeof device.name === "string" ? device.name : "GPU";
  const total = typeof device.vram_total === "number" ? device.vram_total : 0;
  return { name: name2, vramGb: Math.round(total / 1024 ** 3 * 10) / 10 };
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
  for (const name2 of imageSlots) {
    const value = next[name2];
    if (typeof value !== "string" || value === "") continue;
    const before = value;
    const after = await ensureComfyImage(client, value);
    if (after !== before) {
      next[name2] = after;
      notes.push(`${name2}\uFF1A\u672C\u5730\u6587\u4EF6\u5DF2\u9001\u8FDB ComfyUI \u7684 input\uFF0C\u63D0\u4EA4\u65F6\u7528\u6587\u4EF6\u540D ${after}\u3002`);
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
    return all.filter((name2) => /\.(safetensors|ckpt)$/i.test(name2) && !/(lora|upscale|vae|realesrgan|control)/i.test(name2)).slice(0, limit);
  }
  return all.slice(0, limit);
}

// packages/core/src/comfy/catalog.ts
import fs6 from "node:fs";
import "node:path";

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
function formatHint(format) {
  if (format === "ui") {
    return "\u8FD9\u662F ComfyUI \u754C\u9762\u7684\u5DE5\u7A0B\u6587\u4EF6\uFF08UI \u683C\u5F0F\uFF09\uFF0C\u4E0D\u80FD\u76F4\u63A5\u63D0\u4EA4\u3002\u8BF7\u5728 ComfyUI \u91CC\u7528\u300CExport (API)\u300D\u91CD\u65B0\u5BFC\u51FA\u540E\u518D\u5BFC\u5165\u3002";
  }
  return '\u8FD9\u4E0D\u662F\u53EF\u8BC6\u522B\u7684 API \u683C\u5F0F\u5DE5\u4F5C\u6D41\uFF1A\u9700\u8981\u5F62\u5982 {"3": {"class_type": "KSampler", "inputs": {...}}} \u7684 JSON\u3002';
}

// packages/core/src/workflow/from-ui.ts
var UI_ONLY = /* @__PURE__ */ new Set(["Note", "MarkdownNote", "Reroute", "PrimitiveNode", "PreviewAny"]);
var CONTROL_VALUES = /* @__PURE__ */ new Set(["fixed", "randomize", "increment", "decrement"]);
function isWidget(decl) {
  if (!Array.isArray(decl) || decl.length === 0) return false;
  const type = decl[0];
  if (Array.isArray(type)) return true;
  if (typeof type !== "string") return false;
  return ["INT", "FLOAT", "STRING", "BOOLEAN", "COMBO"].includes(type);
}
function comboOptionsOf(decl) {
  if (!Array.isArray(decl) || decl.length === 0) return void 0;
  return Array.isArray(decl[0]) ? decl[0] : void 0;
}
function widgetSpecsOf(spec) {
  const out = /* @__PURE__ */ new Map();
  for (const bag of [spec.required, spec.optional]) {
    if (bag === void 0 || bag === null) continue;
    for (const [name2, decl] of Object.entries(bag)) {
      if (isWidget(decl)) out.set(name2, decl);
    }
  }
  return out;
}
function linkMapOf(links) {
  const map = /* @__PURE__ */ new Map();
  if (!Array.isArray(links)) return map;
  for (const link of links) {
    if (!Array.isArray(link) || link.length < 5) continue;
    const [id, originId, originSlot] = link;
    if (typeof id !== "number" || typeof originSlot !== "number") continue;
    map.set(id, { nodeId: String(originId), slot: originSlot });
  }
  return map;
}
function resolveOrigin(linkId, byId, links, depth = 0) {
  if (depth > 8) return void 0;
  const origin = links.get(linkId);
  if (origin === void 0) return void 0;
  const node = byId.get(origin.nodeId);
  if (node === void 0) return void 0;
  const type = typeof node.type === "string" ? node.type : "";
  if (type === "Reroute") {
    const inner = node.inputs?.find((input) => typeof input.link === "number");
    return typeof inner?.link === "number" ? resolveOrigin(inner.link, byId, links, depth + 1) : void 0;
  }
  if (node.mode === 4) {
    const forwarded = bypassSourceOf(node, origin.slot);
    return forwarded === void 0 ? void 0 : resolveOrigin(forwarded, byId, links, depth + 1);
  }
  if (type === "PrimitiveNode") {
    const values = Array.isArray(node.widgets_values) ? node.widgets_values : [];
    return { kind: "value", value: values[0] };
  }
  return { kind: "link", nodeId: origin.nodeId, slot: origin.slot };
}
function bypassSourceOf(node, outputSlot) {
  const outputs = node.outputs;
  if (!Array.isArray(outputs)) return void 0;
  const slot = outputs[outputSlot];
  const wanted = typeof slot?.type === "string" ? slot.type : "";
  if (wanted === "") return void 0;
  for (const input of node.inputs ?? []) {
    if (input === null || typeof input !== "object") continue;
    const type = typeof input.type === "string" ? input.type : "";
    if (type !== wanted) continue;
    if (typeof input.link === "number") return input.link;
  }
  return void 0;
}
function widgetValuesOf(node, names) {
  const raw = node.widgets_values;
  const out = {};
  if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
    for (const name2 of names) {
      if (name2 in raw) out[name2] = raw[name2];
    }
    return out;
  }
  const list = Array.isArray(raw) ? raw : [];
  let cursor = 0;
  for (const name2 of names) {
    if (cursor >= list.length) break;
    out[name2] = list[cursor];
    cursor += 1;
    const next = list[cursor];
    if (typeof next === "string" && CONTROL_VALUES.has(next) && /seed/i.test(name2)) cursor += 1;
  }
  return out;
}
var MAX_SUBGRAPH_DEPTH = 4;
function normalizeLinks(rawLinks) {
  if (!Array.isArray(rawLinks)) return [];
  const out = [];
  for (const link of rawLinks) {
    if (Array.isArray(link) && link.length >= 5) {
      const [id, originId, originSlot, targetId, targetSlot, type] = link;
      if (typeof id !== "number" || typeof originSlot !== "number" || typeof targetSlot !== "number") continue;
      out.push([id, String(originId), originSlot, String(targetId), targetSlot, typeof type === "string" ? type : "*"]);
      continue;
    }
    if (link !== null && typeof link === "object") {
      const rec = link;
      if (typeof rec.id !== "number" || typeof rec.origin_slot !== "number" || typeof rec.target_slot !== "number") continue;
      out.push([rec.id, String(rec.origin_id), rec.origin_slot, String(rec.target_id), rec.target_slot, typeof rec.type === "string" ? rec.type : "*"]);
    }
  }
  return out;
}
function flattenSubgraphs(ui, notes) {
  const rawNodes = Array.isArray(ui.nodes) ? ui.nodes : [];
  const rawLinks = normalizeLinks(ui.links);
  const defsRaw = ui.definitions?.subgraphs;
  if (!Array.isArray(defsRaw) || defsRaw.length === 0) {
    return { nodes: rawNodes, links: rawLinks };
  }
  const defs = /* @__PURE__ */ new Map();
  for (const item of defsRaw) {
    if (item !== null && typeof item === "object" && typeof item.id === "string") {
      defs.set(String(item.id), item);
    }
  }
  if (defs.size === 0) return { nodes: rawNodes, links: rawLinks };
  let nextLinkId = rawLinks.reduce((max, l) => Math.max(max, l[0]), 0) + 1;
  const allocLink = () => {
    const id = nextLinkId;
    nextLinkId += 1;
    return id;
  };
  let expandedCount = 0;
  const expandGraph = (nodes, links, depth) => {
    const linkById = new Map(links.map((l) => [l[0], l]));
    const outNodes = [];
    const outLinks = new Map(links.map((l) => [l[0], l]));
    for (const node of nodes) {
      if (node === null || typeof node !== "object" || Array.isArray(node)) {
        outNodes.push(node);
        continue;
      }
      const nodeType = typeof node.type === "string" ? node.type : "";
      const subDef = nodeType !== "" ? defs.get(nodeType) : void 0;
      if (subDef === void 0 || depth >= MAX_SUBGRAPH_DEPTH) {
        if (subDef !== void 0 && depth >= MAX_SUBGRAPH_DEPTH) {
          notes.push(`\u5B50\u56FE\u8282\u70B9 ${node.id}\uFF08${nodeType}\uFF09\u8D85\u8FC7\u6700\u5927\u5C55\u5F00\u6DF1\u5EA6 ${MAX_SUBGRAPH_DEPTH}\uFF0C\u5DF2\u4FDD\u7559\u539F\u72B6\u3002`);
        }
        outNodes.push(node);
        continue;
      }
      expandedCount += 1;
      const outerId = String(node.id);
      const rawInnerNodes = Array.isArray(subDef.nodes) ? subDef.nodes : [];
      const rawInnerLinks = normalizeLinks(subDef.links);
      const inputNodeId = subDef.inputNode?.id !== void 0 ? String(subDef.inputNode.id) : "-10";
      const outputNodeId = subDef.outputNode?.id !== void 0 ? String(subDef.outputNode.id) : "-20";
      const proxyOverrides = /* @__PURE__ */ new Map();
      const props = node.properties !== null && typeof node.properties === "object" ? node.properties : void 0;
      if (Array.isArray(props?.proxyWidgets) && Array.isArray(node.widgets_values)) {
        props.proxyWidgets.forEach((entry, idx) => {
          if (!Array.isArray(entry) || entry.length < 2) return;
          const targetInnerId = String(entry[0]);
          const widgetName = String(entry[1]);
          const val = node.widgets_values[idx];
          if (val === void 0) return;
          let bag = proxyOverrides.get(targetInnerId);
          if (bag === void 0) {
            bag = /* @__PURE__ */ new Map();
            proxyOverrides.set(targetInnerId, bag);
          }
          bag.set(widgetName, val);
        });
      }
      const clonedInnerNodes = [];
      const innerLinkMap = /* @__PURE__ */ new Map();
      const newInnerLinks = [];
      for (const l of rawInnerLinks) {
        const nid = allocLink();
        innerLinkMap.set(l[0], nid);
        newInnerLinks.push([nid, l[1], l[2], l[3], l[4], l[5]]);
      }
      const clonedByInnerId = /* @__PURE__ */ new Map();
      for (const inner of rawInnerNodes) {
        if (inner === null || typeof inner !== "object" || Array.isArray(inner)) continue;
        const innerId = String(inner.id);
        const namespacedId = `${outerId}:${innerId}`;
        const cloned = {
          ...inner,
          id: namespacedId,
          inputs: Array.isArray(inner.inputs) ? inner.inputs.map((inp) => inp !== null && typeof inp === "object" ? { ...inp } : inp) : [],
          outputs: Array.isArray(inner.outputs) ? inner.outputs.map((out) => out !== null && typeof out === "object" ? { ...out } : out) : []
        };
        const ov = proxyOverrides.get(innerId);
        if (ov !== void 0) {
          if (cloned.widgets_values !== null && typeof cloned.widgets_values === "object" && !Array.isArray(cloned.widgets_values)) {
            cloned.widgets_values = { ...cloned.widgets_values, ...Object.fromEntries(ov) };
          }
        }
        clonedByInnerId.set(innerId, cloned);
        clonedInnerNodes.push(cloned);
      }
      const innerGlobalLinks = [];
      for (const [newId, origId, origSlot, tgtId, tgtSlot, type] of newInnerLinks) {
        if (origId === inputNodeId || tgtId === outputNodeId) continue;
        innerGlobalLinks.push([newId, `${outerId}:${origId}`, origSlot, `${outerId}:${tgtId}`, tgtSlot, type]);
      }
      for (const [innerId, cloned] of clonedByInnerId) {
        for (const inp of cloned.inputs ?? []) {
          if (inp !== null && typeof inp === "object" && typeof inp.link === "number") {
            const mapped = innerLinkMap.get(inp.link);
            inp.link = mapped ?? null;
          }
        }
        for (const out of cloned.outputs ?? []) {
          if (out !== null && typeof out === "object" && Array.isArray(out.links)) {
            out.links = out.links.map((lid) => typeof lid === "number" ? innerLinkMap.get(lid) : void 0).filter((lid) => typeof lid === "number");
          }
        }
      }
      const outerInputs = Array.isArray(node.inputs) ? node.inputs : [];
      for (let slotIdx = 0; slotIdx < outerInputs.length; slotIdx += 1) {
        const outerInp = outerInputs[slotIdx];
        if (outerInp === null || typeof outerInp !== "object" || typeof outerInp.link !== "number") continue;
        const outerLink = linkById.get(outerInp.link);
        if (outerLink === void 0) continue;
        outLinks.delete(outerLink[0]);
        for (const [, origId, origSlot, tgtId, tgtSlot, type] of newInnerLinks) {
          if (origId !== inputNodeId || origSlot !== slotIdx) continue;
          const targetNode = clonedByInnerId.get(tgtId);
          if (targetNode === void 0) continue;
          const bridgedId = allocLink();
          const targetInput = targetNode.inputs?.[tgtSlot];
          if (targetInput !== void 0 && targetInput !== null && typeof targetInput === "object") {
            targetInput.link = bridgedId;
          }
          innerGlobalLinks.push([bridgedId, outerLink[1], outerLink[2], `${outerId}:${tgtId}`, tgtSlot, type]);
        }
      }
      const outerOutputs = Array.isArray(node.outputs) ? node.outputs : [];
      for (let slotIdx = 0; slotIdx < outerOutputs.length; slotIdx += 1) {
        const outerOut = outerOutputs[slotIdx];
        if (outerOut === null || typeof outerOut !== "object" || !Array.isArray(outerOut.links)) continue;
        const innerSrc = newInnerLinks.find(([, origId, , tgtId, tgtSlot]) => tgtId === outputNodeId && tgtSlot === slotIdx && origId !== inputNodeId);
        if (innerSrc === void 0) continue;
        for (const rawOuterLinkId of outerOut.links) {
          if (typeof rawOuterLinkId !== "number") continue;
          const outerLink = linkById.get(rawOuterLinkId);
          if (outerLink === void 0) continue;
          outLinks.set(rawOuterLinkId, [rawOuterLinkId, `${outerId}:${innerSrc[1]}`, innerSrc[2], outerLink[3], outerLink[4], outerLink[5]]);
        }
      }
      const expanded = expandGraph(clonedInnerNodes, innerGlobalLinks, depth + 1);
      outNodes.push(...expanded.nodes);
      for (const l of expanded.links) outLinks.set(l[0], l);
    }
    return { nodes: outNodes, links: [...outLinks.values()] };
  };
  const flattened = expandGraph(rawNodes, rawLinks, 0);
  if (expandedCount > 0) {
    notes.push(`\u5DF2\u5C55\u5F00 ${expandedCount} \u4E2A ComfyUI \u539F\u751F\u5B50\u56FE\u8282\u70B9\uFF08Subgraph\uFF09\u3002`);
  }
  return flattened;
}
function convertUiToApi(ui, objectInfo) {
  const notes = [];
  const flattened = flattenSubgraphs(ui, notes);
  const nodes = flattened.nodes;
  const links = linkMapOf(flattened.links);
  const byId = /* @__PURE__ */ new Map();
  let malformed = 0;
  for (const node of nodes) {
    if (node === null || typeof node !== "object" || Array.isArray(node)) {
      malformed += 1;
      continue;
    }
    byId.set(String(node.id), node);
  }
  const workflow = {};
  const skippedTypesSet = /* @__PURE__ */ new Set();
  let skipped = 0;
  let muted = 0;
  let placeholders = 0;
  let bypassed = 0;
  for (const node of nodes) {
    if (node === null || typeof node !== "object" || Array.isArray(node)) continue;
    const type = typeof node.type === "string" ? node.type : "";
    if (type === "") continue;
    if (UI_ONLY.has(type)) continue;
    if (node.mode === 2 || node.mode === 4) {
      if (node.mode === 2) muted += 1;
      else bypassed += 1;
      continue;
    }
    const spec = objectInfo[type];
    if (spec === void 0) {
      notes.push(`\u8282\u70B9 ${node.id}\uFF08${type}\uFF09\u4E0D\u5728 /object_info \u91CC\uFF0C\u5DF2\u8DF3\u8FC7\uFF08\u53EF\u80FD\u7F3A\u81EA\u5B9A\u4E49\u8282\u70B9\uFF09\u3002`);
      skippedTypesSet.add(type);
      skipped += 1;
      continue;
    }
    const inputs = {};
    const specInput = spec.input ?? {};
    for (const input of node.inputs ?? []) {
      if (input === null || typeof input !== "object") continue;
      const name2 = typeof input.name === "string" ? input.name : "";
      const linkId = input.link;
      if (name2 === "" || typeof linkId !== "number") continue;
      const resolved = resolveOrigin(linkId, byId, links);
      if (resolved === void 0) continue;
      inputs[name2] = resolved.kind === "link" ? [resolved.nodeId, resolved.slot] : resolved.value;
    }
    const specs = widgetSpecsOf(specInput);
    for (const [name2, value] of Object.entries(widgetValuesOf(node, [...specs.keys()]))) {
      if (name2 in inputs) continue;
      const options = comboOptionsOf(specs.get(name2));
      if (options !== void 0 && typeof value === "string" && value !== "" && !options.includes(value)) {
        const fallback = options[0];
        placeholders += 1;
        if (fallback !== void 0) inputs[name2] = fallback;
        continue;
      }
      inputs[name2] = value;
    }
    workflow[String(node.id)] = {
      class_type: type,
      inputs,
      ...typeof node.title === "string" && node.title !== "" ? { _meta: { title: node.title } } : {}
    };
  }
  const danglingLinks = [];
  for (const [nodeId, node] of Object.entries(workflow)) {
    for (const [input, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value) && value.length === 2 && typeof value[1] === "number") {
        const targetNodeId = String(value[0]);
        if (!(targetNodeId in workflow)) {
          danglingLinks.push({ nodeId, input, targetNodeId });
        }
      }
    }
  }
  if (skipped > 0) notes.push(`${skipped} \u4E2A\u8282\u70B9\u7684\u5B9A\u4E49\u7F3A\u5931\uFF0C\u8F6C\u6362\u7ED3\u679C\u53EF\u80FD\u65E0\u6CD5\u76F4\u63A5\u8FD0\u884C\u3002`);
  if (danglingLinks.length > 0) notes.push(`\u68C0\u6D4B\u5230 ${danglingLinks.length} \u6761\u60AC\u7A7A\u8FDE\u7EBF\uFF08\u4E0A\u6E38\u8282\u70B9\u7F3A\u5931\uFF09\uFF0C\u53EF\u80FD\u5BFC\u81F4\u5DE5\u4F5C\u6D41\u65E0\u6CD5\u8FD0\u884C\u3002`);
  if (malformed > 0) notes.push(`${malformed} \u4E2A\u8282\u70B9\u6761\u76EE\u7684\u7ED3\u6784\u4E0D\u5408\u6CD5\uFF08\u4E0D\u662F\u5BF9\u8C61\uFF09\uFF0C\u5DF2\u8DF3\u8FC7\u3002`);
  if (muted > 0) notes.push(`${muted} \u4E2A\u8282\u70B9\u5728 UI \u91CC\u88AB\u9759\u97F3\uFF08\u4E0D\u6267\u884C\uFF09\uFF0C\u5DF2\u8DF3\u8FC7\u3002`);
  if (bypassed > 0) notes.push(`${bypassed} \u4E2A\u8282\u70B9\u5728 UI \u91CC\u88AB\u65C1\u8DEF\uFF0C\u5DF2\u6309\u76F4\u901A\u63A5\u7EED\u4E0B\u6E38\u3002`);
  if (placeholders > 0) notes.push(`${placeholders} \u4E2A\u4E0B\u62C9\u6846\u7684\u5F53\u524D\u503C\u662F\u754C\u9762\u63D0\u793A\u8BED\uFF08\u4E0D\u662F\u6709\u6548\u9009\u9879\uFF09\uFF0C\u5DF2\u6309\u8282\u70B9\u9ED8\u8BA4\u5904\u7406\u3002`);
  if (Object.keys(workflow).length === 0) notes.push("\u8F6C\u6362\u540E\u6CA1\u6709\u4EFB\u4F55\u8282\u70B9\u53EF\u63D0\u4EA4\u3002");
  return {
    workflow,
    notes,
    ...skippedTypesSet.size > 0 ? { skippedTypes: [...skippedTypesSet] } : {},
    ...danglingLinks.length > 0 ? { danglingLinks } : {}
  };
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
      let name2 = key;
      if (prompts.positive.has(bindPath)) name2 = "prompt";
      else if (prompts.negative.has(bindPath)) name2 = "negative_prompt";
      const existing = taken.get(name2);
      if (existing !== void 0) {
        if (existing.type === type && existing.default === value) {
          appendBind(existing, bindPath);
          continue;
        }
        const firstExistingBind = Array.isArray(existing.bind) ? existing.bind[0] : existing.bind;
        const sameNode = firstExistingBind?.startsWith(`${id}.inputs.`) === true;
        let renamed = sameNode ? `${name2}_${key}` : `${name2}_${id}`;
        if (taken.has(renamed)) renamed = `${name2}_${id}_${key}`;
        notes.push(`\u53C2\u6570 ${name2} \u5728\u8282\u70B9 ${id} \u4E0A\u53E6\u6709\u53D6\u503C\uFF0C\u5DF2\u91CD\u547D\u540D\u4E3A ${renamed}\u3002`);
        name2 = renamed;
      }
      const empty = value === "" || value === null || value === void 0;
      const required = empty && (type === "image" || type === "mask" || type === "audio");
      const downstream = inferDownstreamRole(id, type, consumersOf);
      const label = !customTitle && downstream !== void 0 ? downstream.label : titleOf(node);
      const slot = {
        name: name2,
        bind: bindPath,
        label,
        type,
        required,
        group: classify({ name: name2, type, required }),
        ...downstream === void 0 ? {} : { hint: downstream.hint },
        ...required ? {} : { default: value }
      };
      slots.push(slot);
      taken.set(name2, slot);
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
      const name2 = exact[1];
      if (name2 !== void 0 && name2 in bag) return bag[name2];
      return value;
    }
    return value.replace(/\{\{(\w+)\}\}/g, (match, name2) => name2 in bag ? String(bag[name2]) : match);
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

// packages/core/src/workflow/surface.ts
var MAX_ENUM_OPTIONS = 80;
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
function inputSpecFrom(objectInfo, classType, key) {
  const nodeDef = objectInfo[classType];
  if (nodeDef === null || typeof nodeDef !== "object") return void 0;
  const input = nodeDef.input;
  if (input === null || typeof input !== "object") return void 0;
  const bag = input;
  for (const group of ["required", "optional"]) {
    const section = bag[group];
    if (section === null || typeof section !== "object") continue;
    if (key in section) return section[key];
  }
  return void 0;
}
function fallbackSpecByInputName(objectInfo, key) {
  const hits = [];
  for (const classType of Object.keys(objectInfo)) {
    const spec = inputSpecFrom(objectInfo, classType, key);
    if (spec !== void 0) hits.push(spec);
    if (hits.length > 1) return hits[0];
  }
  return hits[0];
}
function enrichSlot(slot, spec) {
  if (!Array.isArray(spec) || spec.length === 0) return slot;
  const next = { ...slot };
  const first = spec[0];
  const meta = spec[1] !== null && typeof spec[1] === "object" && !Array.isArray(spec[1]) ? spec[1] : void 0;
  if (next.hint === void 0 && typeof meta?.tooltip === "string" && meta.tooltip.trim() !== "") {
    next.hint = meta.tooltip.trim();
  }
  const rawOptions = Array.isArray(first) ? first.filter((item) => typeof item === "string") : first === "COMBO" && Array.isArray(meta?.options) ? meta.options.filter((item) => typeof item === "string") : void 0;
  if (rawOptions !== void 0 && rawOptions.length > 0 && next.type !== "image" && next.type !== "mask" && next.type !== "audio") {
    next.type = "enum";
    if (next.options === void 0) {
      if (rawOptions.length > MAX_ENUM_OPTIONS) {
        const sliced = rawOptions.slice(0, MAX_ENUM_OPTIONS);
        if (typeof next.default === "string" && rawOptions.includes(next.default) && !sliced.includes(next.default)) {
          sliced[sliced.length - 1] = next.default;
        }
        next.options = sliced;
        const note = `\u53EF\u9009\u9879\u5171 ${rawOptions.length} \u9879\uFF08\u5DF2\u622A\u65AD\u5C55\u793A\u524D ${MAX_ENUM_OPTIONS} \u9879\uFF09`;
        next.hint = next.hint === void 0 ? note : `${next.hint}\uFF08${note}\uFF09`;
      } else {
        next.options = rawOptions;
      }
    }
  }
  if (next.type === "number" && meta !== void 0) {
    if (next.min === void 0 && typeof meta.min === "number" && Number.isFinite(meta.min)) next.min = meta.min;
    if (next.max === void 0 && typeof meta.max === "number" && Number.isFinite(meta.max)) next.max = meta.max;
    if (next.step === void 0 && typeof meta.step === "number" && Number.isFinite(meta.step) && meta.step > 0) {
      next.step = meta.step;
    }
  }
  return next;
}
function enrichSurfaceWithObjectInfo(surface, objectInfo, workflow) {
  if (objectInfo === null || typeof objectInfo !== "object" || Array.isArray(objectInfo)) return surface;
  const info = objectInfo;
  const knownClasses = new Set(Object.keys(info));
  if (knownClasses.size === 0) return surface;
  const inputs = surface.inputs.map((slot) => {
    const targets = bindTargetsOf(slot.bind);
    let spec;
    if (workflow !== void 0 && targets.length > 0) {
      for (const target of targets) {
        const parts = target.split(".");
        if (parts.length !== 3 || parts[1] !== "inputs") continue;
        const node = workflow[parts[0]];
        const classType = typeof node?.class_type === "string" ? node.class_type : "";
        if (classType === "") continue;
        spec = inputSpecFrom(info, classType, parts[2]);
        if (spec !== void 0) break;
      }
    } else if (targets.length > 0) {
      const key = targets[0].split(".")[2] ?? slot.name;
      spec = fallbackSpecByInputName(info, key);
    }
    return spec === void 0 ? slot : enrichSlot(slot, spec);
  });
  const outputs = surface.outputs.map((out) => {
    const ct = typeof workflow?.[out.nodeId]?.class_type === "string" ? String(workflow[out.nodeId].class_type) : "";
    const def = ct !== "" ? info[ct] : void 0;
    if (def !== null && typeof def === "object" && def.output_node === true) {
      return { ...out, outputNode: true };
    }
    return out;
  });
  let missingNodes = surface.meta.missingNodes;
  if (workflow !== void 0) {
    const seenOutputs = new Set(outputs.map((o) => o.nodeId));
    const missingSet = /* @__PURE__ */ new Set();
    for (const [id, node] of Object.entries(workflow)) {
      if (node === null || typeof node !== "object" || typeof node.class_type !== "string") continue;
      const ct = node.class_type;
      if (!knownClasses.has(ct)) {
        missingSet.add(ct);
        continue;
      }
      const def = info[ct];
      if (!seenOutputs.has(id) && def !== null && typeof def === "object" && def.output_node === true) {
        const title = typeof node._meta?.title === "string" && node._meta.title.trim() !== "" ? node._meta.title : ct;
        outputs.push({ nodeId: id, key: "images", kind: "image", count: "dynamic", label: title, outputNode: true });
        seenOutputs.add(id);
      }
    }
    missingNodes = [...missingSet];
  }
  return {
    ...surface,
    inputs,
    outputs,
    meta: {
      ...surface.meta,
      missingNodes
    }
  };
}

// packages/core/src/workflow/skill.ts
import crypto3 from "node:crypto";
import fs7 from "node:fs";
import path7 from "node:path";

// packages/core/src/foundation/process-state.ts
var PREFIX = "dsh-comfyui-workbench:slot:";
function getProcessSlot(name2, init) {
  const key = Symbol.for(`${PREFIX}${name2}`);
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
var WorkflowSkillHashError = class extends Error {
  code = "skill_hash_mismatch";
  currentSkillHash;
  constructor(message, currentSkillHash) {
    super(message);
    this.name = "WorkflowSkillHashError";
    this.currentSkillHash = currentSkillHash;
  }
};
var WorkflowSkillTooLargeError = class extends Error {
  code = "skill_too_large";
  bytes;
  constructor(bytes) {
    super(`\u5DE5\u4F5C\u6D41 Skill \u4E0D\u80FD\u8D85\u8FC7 ${SKILL_MAX_BYTES} \u5B57\u8282\uFF0816 KB\uFF09\uFF0C\u5F53\u524D ${bytes} \u5B57\u8282\u3002\u8BF7\u7CBE\u7B80\u7ECF\u9A8C\u6761\u76EE\u3002`);
    this.name = "WorkflowSkillTooLargeError";
    this.bytes = bytes;
  }
};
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
function writeWorkflowSkill(dir, id, rawContent, options = {}) {
  if (!isSafeId(id)) {
    throw new Error(`\u975E\u6CD5\u5DE5\u4F5C\u6D41 id\uFF1A${id}`);
  }
  const mode = options.mode ?? "replace";
  const existing = readWorkflowSkill(dir, id);
  const incoming = normalizeSkillContent(rawContent);
  let nextContent;
  if (mode === "append") {
    if (options.expectSkillHash !== void 0 && existing !== void 0 && options.expectSkillHash.trim() !== existing.hash) {
      throw new WorkflowSkillHashError(
        `\u5DE5\u4F5C\u6D41 ${id} \u7684 Skill \u5DF2\u88AB\u66F4\u65B0\uFF08\u5F53\u524D ${existing.hash}\uFF0C\u4F60\u4F20\u7684\u662F ${options.expectSkillHash.trim()}\uFF09\u3002\u8BF7\u5148 inspect \u518D\u8FFD\u52A0\u3002`,
        existing.hash
      );
    }
    if (incoming.trim() === "") {
      return existing === void 0 ? { skillHash: "", skillAck: "", summary: "", highlights: "", bytes: 0, overSoftLimit: false, cleared: false } : {
        skillHash: existing.hash,
        skillAck: existing.ack,
        summary: existing.summary,
        highlights: existing.highlights,
        bytes: existing.bytes,
        overSoftLimit: existing.bytes > SKILL_SOFT_WARN_BYTES,
        cleared: false
      };
    }
    nextContent = existing === void 0 ? incoming : `${existing.content.trimEnd()}

${incoming.trimStart()}`;
  } else {
    const requireExpect = options.requireExpectHashWhenReplacing !== false;
    if (existing !== void 0 && requireExpect) {
      const expected = options.expectSkillHash?.trim() ?? "";
      if (expected === "") {
        throw new WorkflowSkillHashError(
          `\u8986\u76D6\u5DF2\u6709\u5DE5\u4F5C\u6D41 Skill \u5FC5\u987B\u4F20 expectSkillHash\uFF08\u5148\u7528 comfyui_workflow inspect \u83B7\u53D6 skillHash\u300C${existing.hash}\u300D\uFF09\uFF0C\u6216\u4F7F\u7528 skillMode: "append"\u3002`,
          existing.hash
        );
      }
      if (expected !== existing.hash) {
        throw new WorkflowSkillHashError(
          `\u5DE5\u4F5C\u6D41 ${id} \u7684 Skill \u5DF2\u88AB\u6539\u52A8\uFF08\u5F53\u524D ${existing.hash}\uFF0C\u4F60\u8BFB\u5230\u7684\u662F ${expected}\uFF09\u3002\u8BF7\u91CD\u65B0 inspect \u540E\u518D\u8986\u76D6\u3002`,
          existing.hash
        );
      }
    }
    nextContent = incoming;
  }
  const file = skillPathOf(dir, id);
  if (nextContent.trim() === "") {
    try {
      fs7.unlinkSync(file);
    } catch {
    }
    return { skillHash: "", skillAck: "", summary: "", highlights: "", bytes: 0, overSoftLimit: false, cleared: true };
  }
  const finalContent = nextContent.endsWith("\n") ? nextContent : `${nextContent}
`;
  const bytes = Buffer.byteLength(finalContent, "utf8");
  if (bytes > SKILL_MAX_BYTES) {
    throw new WorkflowSkillTooLargeError(bytes);
  }
  ensureDir(dir);
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  fs7.writeFileSync(tmp, finalContent, "utf8");
  fs7.renameSync(tmp, file);
  return {
    skillHash: skillHashOf(finalContent),
    skillAck: skillAckOf(id, finalContent),
    summary: extractSkillSummary(finalContent),
    highlights: extractSkillHighlights(finalContent),
    bytes,
    overSoftLimit: bytes > SKILL_SOFT_WARN_BYTES,
    cleared: false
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
var DEFAULT_MAX_ENTRIES = 2e3;
var DEFAULT_MAX_ENTRY_BYTES = 16 * 1024 * 1024;
var DEFAULT_MAX_TOTAL_BYTES = 128 * 1024 * 1024;
function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = crc >>> 8 ^ (CRC_TABLE[(crc ^ (buffer[i] ?? 0)) & 255] ?? 0);
  }
  return (crc ^ -1) >>> 0;
}
function sanitizeZipPath(raw) {
  if (raw.includes("\0")) throw new Error(`ZIP \u5305\u542B\u975E\u6CD5\u8DEF\u5F84\uFF1A${raw}`);
  if (raw.startsWith("/") || raw.startsWith("\\")) {
    throw new Error(`ZIP \u4E0D\u5141\u8BB8\u7EDD\u5BF9\u8DEF\u5F84\uFF1A${raw}`);
  }
  const normalized = raw.replace(/\\/g, "/");
  if (normalized === "" || normalized.endsWith("/")) return "";
  if (/^[A-Za-z]:/.test(normalized)) {
    throw new Error(`ZIP \u5305\u542B\u975E\u6CD5\u9A71\u52A8\u5668\u8DEF\u5F84\uFF1A${raw}`);
  }
  const parts = normalized.split("/");
  for (const part of parts) {
    if (part === "" || part === "." || part === "..") {
      throw new Error(`ZIP \u5305\u542B\u5371\u9669\u8DEF\u5F84\u7A7F\u8D8A\uFF1A${raw}`);
    }
  }
  return parts.join("/");
}
function buildZip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name2 = Buffer.from(entry.name, "utf8");
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(67324752, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(2048, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name2.length, 26);
    locals.push(local, name2, entry.data);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(33639248, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(2048, 8);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(entry.data.length, 20);
    header.writeUInt32LE(entry.data.length, 24);
    header.writeUInt16LE(name2.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(header, name2);
    offset += local.length + name2.length + entry.data.length;
  }
  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(101010256, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuffer, end]);
}
function readZip(buffer, limits = {}) {
  const maxEntries = limits.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxEntryBytes = limits.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  if (buffer.length < 22) throw new Error("ZIP \u6587\u4EF6\u4E0D\u5B8C\u6574");
  const minOffset = Math.max(0, buffer.length - 22 - 65535);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 101010256) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("\u4E0D\u662F\u6709\u6548\u7684 ZIP \u6587\u4EF6\uFF08\u627E\u4E0D\u5230\u76EE\u5F55\u5C3E\uFF09");
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  if (totalEntries > maxEntries) throw new Error(`ZIP \u6587\u4EF6\u8FC7\u591A\uFF08${totalEntries} > ${maxEntries}\uFF09`);
  const cdSize = buffer.readUInt32LE(eocd + 12);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  if (cdOffset + cdSize > buffer.length) throw new Error("ZIP \u4E2D\u592E\u76EE\u5F55\u8D8A\u754C");
  const out = [];
  let pos = cdOffset;
  let totalUncompressed = 0;
  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 33639248) {
      throw new Error("ZIP \u4E2D\u592E\u76EE\u5F55\u635F\u574F");
    }
    const method = buffer.readUInt16LE(pos + 10);
    const expectedCrc = buffer.readUInt32LE(pos + 16);
    const compSize = buffer.readUInt32LE(pos + 20);
    const uncompSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const rawName = buffer.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    if (rawName.endsWith("/")) continue;
    const safeName = sanitizeZipPath(rawName);
    if (safeName === "") continue;
    if (uncompSize > maxEntryBytes) throw new Error(`ZIP \u5355\u6587\u4EF6\u8FC7\u5927\uFF1A${safeName}`);
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 67324752) {
      throw new Error(`ZIP \u672C\u5730\u6587\u4EF6\u5934\u635F\u574F\uFF1A${safeName}`);
    }
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > buffer.length) throw new Error(`ZIP \u6587\u4EF6\u6570\u636E\u622A\u65AD\uFF1A${safeName}`);
    const compressed = buffer.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) {
      data = Buffer.from(compressed);
    } else if (method === 8) {
      data = zlib.inflateRawSync(compressed, { maxOutputLength: maxEntryBytes });
    } else {
      throw new Error(`\u4E0D\u652F\u6301\u7684 ZIP \u538B\u7F29\u65B9\u5F0F\uFF08method=${method}\uFF09\uFF1A${safeName}`);
    }
    if (data.length > maxEntryBytes) throw new Error(`ZIP \u89E3\u538B\u540E\u5355\u6587\u4EF6\u8FC7\u5927\uFF1A${safeName}`);
    totalUncompressed += data.length;
    if (totalUncompressed > maxTotalBytes) throw new Error("ZIP \u89E3\u538B\u603B\u5927\u5C0F\u8D85\u8FC7\u5B89\u5168\u4E0A\u9650");
    if (expectedCrc !== 0 && crc32(data) !== expectedCrc) {
      throw new Error(`ZIP \u6587\u4EF6\u6821\u9A8C\u5931\u8D25\uFF08CRC \u4E0D\u4E00\u81F4\uFF09\uFF1A${safeName}`);
    }
    out.push({ name: safeName, data });
  }
  return out;
}

// packages/core/src/workflow/store.ts
import fs8 from "node:fs";
import path8 from "node:path";
var WorkflowFormatError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowFormatError";
  }
};
function sanitizeId(name2) {
  const base = path8.basename(name2, path8.extname(name2));
  const cleaned = base.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return cleaned === "" ? "workflow" : [...cleaned].slice(0, 64).join("").replace(/-+$/g, "");
}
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
  return names.filter((name2) => name2.endsWith(".json") && !name2.endsWith(".schema.json") && !name2.endsWith(".meta.json")).map((name2) => name2.slice(0, -".json".length)).sort();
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
function writeWorkflow(dir, id, workflow) {
  ensureDir(dir);
  fs8.writeFileSync(pathsOf(dir, id).workflow, `${JSON.stringify(workflow, null, 2)}
`, "utf8");
}
function writeSchema(dir, id, schema) {
  ensureDir(dir);
  fs8.writeFileSync(pathsOf(dir, id).schema, `${JSON.stringify(schema, null, 2)}
`, "utf8");
}
function writeMeta(dir, id, meta) {
  ensureDir(dir);
  const merged = {
    ...meta,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  fs8.writeFileSync(pathsOf(dir, id).meta, `${JSON.stringify(merged, null, 2)}
`, "utf8");
}
var WorkflowExistsError = class extends Error {
  id;
  constructor(id) {
    super(`\u5DF2\u5B58\u5728\u540C\u540D\u5DE5\u4F5C\u6D41\uFF1A${id}\u3002\u8986\u76D6\u4F1A\u66FF\u6362\u6A21\u677F\uFF08\u4FDD\u7559\u5907\u6CE8\u4E0E schema\uFF09\uFF0C\u9700\u8981\u663E\u5F0F\u786E\u8BA4\u3002`);
    this.name = "WorkflowExistsError";
    this.id = id;
  }
};
function normalizedPresets(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [name2, value] of Object.entries(raw)) {
    if (value !== null && typeof value === "object" && Array.isArray(value) === false) {
      out[name2] = value;
    }
  }
  return out;
}
function importWorkflowValue(dir, raw, nameHint, options = {}) {
  let value = raw;
  let conversionNotes = [];
  const format = detectFormat(raw);
  if (format === "ui") {
    if (options.objectInfo === void 0) throw new WorkflowFormatError(formatHint(format));
    let conversion;
    try {
      conversion = convertUiToApi(raw, options.objectInfo);
    } catch (error) {
      throw new WorkflowFormatError(
        `UI \u683C\u5F0F\u8F6C\u6362\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}\u3002\u8BF7\u5728 ComfyUI \u91CC\u7528\u300CExport (API)\u300D\u5BFC\u51FA\u540E\u518D\u5BFC\u5165\u3002`
      );
    }
    value = conversion.workflow;
    conversionNotes = conversion.notes;
    if (detectFormat(value) !== "api") {
      throw new WorkflowFormatError("UI \u683C\u5F0F\u8F6C\u6362\u540E\u4ECD\u4E0D\u662F\u5408\u6CD5\u7684 API \u5DE5\u4F5C\u6D41\uFF0C\u53EF\u80FD\u662F\u8282\u70B9\u5B9A\u4E49\u7F3A\u5931\u3002\u8BF7\u5728 ComfyUI \u91CC\u7528\u300CExport (API)\u300D\u5BFC\u51FA\u540E\u518D\u5BFC\u5165\u3002");
    }
    if (options.allowBrokenLinks !== true && conversion.danglingLinks !== void 0 && conversion.danglingLinks.length > 0) {
      const apiWf = value;
      const referenced = /* @__PURE__ */ new Set();
      for (const node of Object.values(apiWf)) {
        for (const v of Object.values(node.inputs)) {
          if (Array.isArray(v) && v.length === 2 && typeof v[1] === "number") referenced.add(String(v[0]));
        }
      }
      const queue = Object.keys(apiWf).filter((id2) => !referenced.has(id2));
      const reachable = /* @__PURE__ */ new Set();
      while (queue.length > 0) {
        const cur = queue.shift();
        if (reachable.has(cur)) continue;
        const node = apiWf[cur];
        if (node === void 0) continue;
        reachable.add(cur);
        for (const v of Object.values(node.inputs)) {
          if (Array.isArray(v) && v.length === 2 && typeof v[1] === "number") {
            const srcId = String(v[0]);
            if (srcId in apiWf && !reachable.has(srcId)) queue.push(srcId);
          }
        }
      }
      const activeDangling = conversion.danglingLinks.filter((link) => reachable.has(link.nodeId));
      if (activeDangling.length > 0) {
        const missingHint = conversion.skippedTypes !== void 0 && conversion.skippedTypes.length > 0 ? `\u7F3A\u5931\u8282\u70B9\u7C7B\u578B\uFF1A${conversion.skippedTypes.join("\u3001")}\u3002` : `\u60AC\u7A7A\u8FDE\u7EBF\u6D89\u53CA\u8282\u70B9\uFF1A${activeDangling.slice(0, 5).map((l) => `${l.nodeId}.${l.input}\u2192${l.targetNodeId}`).join("\u3001")}\u3002`;
        throw new WorkflowFormatError(
          `UI \u683C\u5F0F\u8F6C\u6362\u540E\u5B58\u5728 ${activeDangling.length} \u6761\u65AD\u94FE\uFF08\u8F93\u51FA\u53EF\u8FBE\u94FE\u8DEF\u4E0D\u5B8C\u6574\uFF09\uFF0C\u5DF2\u62D2\u7EDD\u5199\u5165\u6B8B\u635F\u6A21\u677F\u3002${missingHint}\u8BF7\u5148\u5B89\u88C5\u7F3A\u5931\u7684\u81EA\u5B9A\u4E49\u8282\u70B9\uFF0C\u6216\u5728 ComfyUI \u91CC\u4F7F\u7528\u300CExport (API)\u300D\u5BFC\u51FA\u540E\u518D\u5BFC\u5165\u3002`
        );
      }
    }
  } else if (format !== "api") {
    throw new WorkflowFormatError(formatHint(format));
  }
  const id = sanitizeId(nameHint);
  const target = pathsOf(dir, id).workflow;
  const replaced = fs8.existsSync(target);
  if (replaced && options.overwrite !== true) throw new WorkflowExistsError(id);
  if (replaced) {
    try {
      fs8.copyFileSync(target, `${target}.bak`);
    } catch {
    }
  }
  writeWorkflow(dir, id, value);
  const entry = readEntry(dir, id);
  if (entry === void 0) throw new WorkflowFormatError("\u5BFC\u5165\u540E\u8BFB\u4E0D\u56DE\u8FD9\u4EFD\u5DE5\u4F5C\u6D41\uFF0C\u8BF7\u68C0\u67E5\u6587\u4EF6\u6743\u9650\u3002");
  return { id, surface: entry.surface, replaced, conversionNotes };
}
function isSafeWorkflowId(id) {
  if (id === "" || id === "." || id === ".." || id.startsWith(".")) return false;
  return /[/\\\u0000-\u001f]/.test(id) === false;
}
function removeWorkflow(dir, id) {
  if (isSafeWorkflowId(id) === false) return false;
  const files = pathsOf(dir, id);
  let removed = false;
  for (const file of [files.workflow, files.schema, files.meta, files.skill]) {
    try {
      fs8.unlinkSync(file);
      removed = true;
    } catch {
    }
  }
  return removed;
}

// packages/core/src/workflow/bundle.ts
var WORKFLOW_BUNDLE_FORMAT = "cwb-workflow-bundle/v1";
var WORKFLOW_BUNDLE_MAX_BYTES = 16 * 1024 * 1024;
var SECRET_KEY = /(api_?key|token|secret|passw(or)?d|credential|auth)/i;
var WINDOWS_ABS = /^[A-Za-z]:[\\/]/;
var UNC_ABS = /^\\\\[^\\/]+[\\/]/;
var POSIX_ABS = /^\/(?:Users|home|tmp|var|opt|etc|mnt|media|Volumes|root|srv)\//;
var WorkflowBundleTooLargeError = class extends Error {
  code = "bundle_too_large";
  constructor(message = "\u5DE5\u4F5C\u6D41\u5206\u4EAB\u5305\u4E0D\u80FD\u8D85\u8FC7 16 MB\u3002") {
    super(message);
    this.name = "WorkflowBundleTooLargeError";
  }
};
var WorkflowBundleFormatError = class extends Error {
  code = "invalid_bundle";
  constructor(message) {
    super(message);
    this.name = "WorkflowBundleFormatError";
  }
};
function isAbsoluteLocalPath(value) {
  const trimmed = value.trim();
  if (trimmed === "") return false;
  return WINDOWS_ABS.test(trimmed) || UNC_ABS.test(trimmed) || POSIX_ABS.test(trimmed);
}
function isSecretInput(key, surface, bindOf) {
  if (SECRET_KEY.test(key)) return true;
  return surface.inputs.some((slot) => slot.secret === true && matchesBind(slot.bind, bindOf));
}
function redactBundleContents(entry) {
  let redactedCount = 0;
  const workflow = structuredClone(entry.workflow);
  const secretSlotNames = new Set(entry.surface.inputs.filter((slot) => slot.secret === true).map((slot) => slot.name));
  for (const [nodeId, node] of Object.entries(workflow)) {
    if (node === null || typeof node !== "object" || node.inputs === void 0) continue;
    for (const [key, value] of Object.entries(node.inputs)) {
      const bindOf = `${nodeId}.inputs.${key}`;
      const secret = isSecretInput(key, entry.surface, bindOf);
      if (secret) {
        if (value !== "" && value !== void 0 && value !== null) {
          node.inputs[key] = typeof value === "number" ? 0 : typeof value === "boolean" ? false : "";
          redactedCount += 1;
        }
        continue;
      }
      if (typeof value === "string" && isAbsoluteLocalPath(value)) {
        node.inputs[key] = "";
        redactedCount += 1;
      }
    }
  }
  let schema;
  if (entry.schema !== void 0) {
    schema = structuredClone(entry.schema);
    if (Array.isArray(schema.vars)) {
      for (const item of schema.vars) {
        if (item.secret === true && item.default !== void 0 && item.default !== "") {
          delete item.default;
          redactedCount += 1;
        } else if (typeof item.default === "string" && isAbsoluteLocalPath(item.default)) {
          delete item.default;
          redactedCount += 1;
        }
      }
    }
    schema.workflowHash = hashWorkflow(workflow);
  }
  let meta;
  if (entry.meta !== void 0) {
    meta = structuredClone(entry.meta);
    delete meta.updatedBy;
    if (meta.presets !== void 0) {
      for (const preset of Object.values(meta.presets)) {
        if (preset === null || typeof preset !== "object") continue;
        for (const [key, val] of Object.entries(preset)) {
          if (secretSlotNames.has(key) || SECRET_KEY.test(key) || typeof val === "string" && isAbsoluteLocalPath(val)) {
            delete preset[key];
            redactedCount += 1;
          }
        }
      }
    }
  }
  return {
    workflow,
    ...schema === void 0 ? {} : { schema },
    ...meta === void 0 ? {} : { meta },
    redactedCount
  };
}
function collectRequiredNodes(workflow) {
  const nodes = /* @__PURE__ */ new Set();
  for (const node of Object.values(workflow)) {
    if (node !== null && typeof node === "object" && typeof node.class_type === "string" && node.class_type !== "") {
      nodes.add(node.class_type);
    }
  }
  return [...nodes].sort();
}
function toRequirements(entry) {
  const schemaModels = entry.schema?.models ?? [];
  return entry.surface.models.map((model) => {
    const extra = schemaModels.find((item) => item.name === model.name);
    return {
      name: model.name,
      kind: model.kind,
      nodeId: model.nodeId,
      ...model.primary === true ? { primary: true } : {},
      ...typeof extra?.sha256 === "string" ? { sha256: extra.sha256 } : {},
      ...typeof extra?.sourceUrl === "string" ? { sourceUrl: extra.sourceUrl } : {},
      ...typeof extra?.managerPackage === "string" ? { managerPackage: extra.managerPackage } : {}
    };
  });
}
function exportWorkflowBundle(dir, workflowId) {
  const entry = readEntry(dir, workflowId);
  if (entry === void 0) throw new Error(`\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${workflowId}`);
  const skill = entry.skill ?? readWorkflowSkill(dir, workflowId);
  const { workflow, schema, meta, redactedCount } = redactBundleContents(entry);
  const manifest = {
    format: WORKFLOW_BUNDLE_FORMAT,
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
    workflowId: entry.id,
    title: entry.surface.title,
    description: entry.surface.description,
    requiredNodes: collectRequiredNodes(workflow),
    requiredModels: toRequirements(entry),
    hasSchema: schema !== void 0,
    hasMeta: meta !== void 0,
    hasSkill: skill !== void 0,
    redactedCount
  };
  const zipEntries = [
    { name: "manifest.json", data: Buffer.from(`${JSON.stringify(manifest, null, 2)}
`, "utf8") },
    { name: "workflow.json", data: Buffer.from(`${JSON.stringify(workflow, null, 2)}
`, "utf8") },
    ...schema === void 0 ? [] : [{ name: "schema.json", data: Buffer.from(`${JSON.stringify(schema, null, 2)}
`, "utf8") }],
    ...meta === void 0 ? [] : [{ name: "meta.json", data: Buffer.from(`${JSON.stringify(meta, null, 2)}
`, "utf8") }],
    ...skill === void 0 ? [] : [{ name: "skill.md", data: Buffer.from(skill.content, "utf8") }]
  ];
  const buffer = buildZip(zipEntries);
  if (buffer.length > WORKFLOW_BUNDLE_MAX_BYTES) {
    throw new WorkflowBundleTooLargeError();
  }
  return {
    buffer,
    filename: `${entry.id}.cwb.zip`,
    manifest,
    redactedCount
  };
}
function parseJsonEntry(buffer, label) {
  let parsed;
  try {
    parsed = JSON.parse(buffer.toString("utf8"));
  } catch (error) {
    throw new WorkflowBundleFormatError(`${label} \u4E0D\u662F\u5408\u6CD5 JSON\uFF1A${error instanceof Error ? error.message : String(error)}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new WorkflowBundleFormatError(`${label} \u5FC5\u987B\u662F JSON \u5BF9\u8C61\u3002`);
  }
  return parsed;
}
function parseWorkflowBundle(buffer) {
  if (buffer.length === 0) throw new WorkflowBundleFormatError("\u5206\u4EAB\u5305\u5185\u5BB9\u4E3A\u7A7A\u3002");
  if (buffer.length > WORKFLOW_BUNDLE_MAX_BYTES) throw new WorkflowBundleTooLargeError();
  let rawEntries;
  try {
    rawEntries = readZip(buffer, {
      maxEntries: 32,
      maxEntryBytes: WORKFLOW_BUNDLE_MAX_BYTES,
      maxTotalBytes: WORKFLOW_BUNDLE_MAX_BYTES
    });
  } catch (error) {
    throw new WorkflowBundleFormatError(error instanceof Error ? error.message : String(error));
  }
  const byName = new Map(rawEntries.map((item) => [item.name, item.data]));
  const manifestBuf = byName.get("manifest.json");
  if (manifestBuf === void 0) throw new WorkflowBundleFormatError("\u5206\u4EAB\u5305\u7F3A\u5C11 manifest.json\u3002");
  const manifest = parseJsonEntry(manifestBuf, "manifest.json");
  if (manifest.format !== WORKFLOW_BUNDLE_FORMAT) {
    throw new WorkflowBundleFormatError(`\u4E0D\u652F\u6301\u7684\u5206\u4EAB\u5305\u7248\u672C\uFF1A${String(manifest.format ?? "")}\uFF08\u671F\u671B ${WORKFLOW_BUNDLE_FORMAT}\uFF09`);
  }
  const wfBuf = byName.get("workflow.json");
  if (wfBuf === void 0) throw new WorkflowBundleFormatError("\u5206\u4EAB\u5305\u7F3A\u5C11 workflow.json\u3002");
  const workflow = parseJsonEntry(wfBuf, "workflow.json");
  if (detectFormat(workflow) !== "api") {
    throw new WorkflowBundleFormatError("workflow.json \u4E0D\u662F\u5408\u6CD5\u7684 ComfyUI API \u683C\u5F0F\u5DE5\u4F5C\u6D41\u3002");
  }
  const schemaBuf = byName.get("schema.json");
  const metaBuf = byName.get("meta.json");
  const skillBuf = byName.get("skill.md");
  const schema = schemaBuf === void 0 ? void 0 : parseJsonEntry(schemaBuf, "schema.json");
  const meta = metaBuf === void 0 ? void 0 : parseJsonEntry(metaBuf, "meta.json");
  const skill = skillBuf === void 0 ? void 0 : skillBuf.toString("utf8");
  return {
    manifest,
    workflow,
    ...schema === void 0 ? {} : { schema },
    ...meta === void 0 ? {} : { meta },
    ...skill === void 0 || skill.trim() === "" ? {} : { skill }
  };
}
function applyModelMap(workflow, modelMap, schema) {
  const nextWorkflow = structuredClone(workflow);
  const cleanMap = /* @__PURE__ */ new Map();
  for (const [from, to] of Object.entries(modelMap)) {
    if (from.trim() !== "" && typeof to === "string" && to.trim() !== "") {
      cleanMap.set(from, to.trim());
    }
  }
  if (cleanMap.size === 0) {
    return { workflow: nextWorkflow, ...schema === void 0 ? {} : { schema: structuredClone(schema) }, replacedCount: 0 };
  }
  let replacedCount = 0;
  for (const node of Object.values(nextWorkflow)) {
    if (node === null || typeof node !== "object" || node.inputs === void 0) continue;
    for (const [key, value] of Object.entries(node.inputs)) {
      if (typeof value === "string" && cleanMap.has(value)) {
        node.inputs[key] = cleanMap.get(value);
        replacedCount += 1;
      }
    }
  }
  let nextSchema = schema === void 0 ? void 0 : structuredClone(schema);
  if (nextSchema?.models !== void 0) {
    for (const item of nextSchema.models) {
      if (cleanMap.has(item.name)) {
        item.name = cleanMap.get(item.name);
      }
    }
  }
  if (nextSchema !== void 0 && replacedCount > 0) {
    nextSchema.workflowHash = hashWorkflow(nextWorkflow);
  }
  return {
    workflow: nextWorkflow,
    ...nextSchema === void 0 ? {} : { schema: nextSchema },
    replacedCount
  };
}
function previewWorkflowBundle(parsed, context = {}) {
  const suggestedId = sanitizeId(parsed.manifest.workflowId || "workflow");
  const surface = buildSurface({
    workflowId: suggestedId,
    workflow: parsed.workflow,
    schema: parsed.schema,
    meta: parsed.meta
  });
  const knownNodes = context.knownNodes;
  const missingNodes = knownNodes === void 0 || knownNodes === null || knownNodes.size === 0 ? [] : collectRequiredNodes(parsed.workflow).filter((name2) => !knownNodes.has(name2));
  const available = context.availableModels;
  let missing = [];
  const suggestMap = {};
  if (available !== void 0 && available !== null) {
    missing = context.missingModels !== void 0 ? context.missingModels(surface.models, available) : surface.models.filter((m) => !available.has(m.name)).map((m) => m.name);
    for (const modelName of missing) {
      const ref = surface.models.find((m) => m.name === modelName);
      suggestMap[modelName] = context.suggestModels !== void 0 ? context.suggestModels(available, ref?.kind ?? "checkpoint") : [...available].slice(0, 8);
    }
  }
  return {
    suggestedId,
    title: parsed.manifest.title || surface.title,
    description: parsed.manifest.description || surface.description,
    manifest: parsed.manifest,
    surface,
    missingNodes,
    missingModels: missing,
    suggestModels: suggestMap,
    availableModels: available === void 0 || available === null ? [] : [...available].sort()
  };
}
function commitWorkflowBundle(dir, parsed, options = {}) {
  const rawName = options.workflowId?.trim() || parsed.manifest.workflowId || "workflow";
  const id = sanitizeId(rawName);
  if (!isSafeWorkflowId(id)) {
    throw new WorkflowBundleFormatError(`\u975E\u6CD5\u5DE5\u4F5C\u6D41 id\uFF1A${id}`);
  }
  const files = pathsOf(dir, id);
  const replaced = fs9.existsSync(files.workflow);
  if (replaced && options.overwrite !== true) {
    throw new WorkflowExistsError(id);
  }
  const mapped = applyModelMap(parsed.workflow, options.modelMap ?? {}, parsed.schema);
  if (replaced) {
    try {
      fs9.copyFileSync(files.workflow, `${files.workflow}.bak`);
    } catch {
    }
  }
  writeWorkflow(dir, id, mapped.workflow);
  if (mapped.schema !== void 0) {
    writeSchema(dir, id, mapped.schema);
  }
  if (parsed.meta !== void 0) {
    writeMeta(dir, id, { ...parsed.meta, updatedBy: "user" });
  }
  if (parsed.skill !== void 0 && parsed.skill.trim() !== "") {
    writeWorkflowSkill(dir, id, parsed.skill, { mode: "replace", requireExpectHashWhenReplacing: false });
  }
  const entry = readEntry(dir, id);
  if (entry === void 0) {
    throw new WorkflowBundleFormatError("\u5BFC\u5165\u6574\u5305\u540E\u65E0\u6CD5\u8BFB\u56DE\u5DE5\u4F5C\u6D41\uFF0C\u8BF7\u68C0\u67E5\u78C1\u76D8\u6743\u9650\u3002");
  }
  return {
    id,
    replaced,
    replacedModels: mapped.replacedCount,
    entry
  };
}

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
      Object.values(entry.workflow).map((node) => String(node?.class_type ?? "")).filter((name2) => name2 !== "" && !known.has(name2))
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

// packages/dsh/src/http/route-def.ts
function get(handle) {
  return { methods: ["GET", "HEAD"], handle };
}
function post(handle) {
  return { methods: ["POST"], handle };
}
function postOrDelete(handle) {
  return { methods: ["POST", "DELETE"], handle };
}
function route(methods, handle) {
  const normalized = methods.includes("GET") && !methods.includes("HEAD") ? ["GET", "HEAD", ...methods.filter((m) => m !== "GET")] : methods;
  return { methods: normalized, handle };
}
function isMethodAllowed(methods, method) {
  const upper = (method ?? "GET").toUpperCase();
  if (methods.includes(upper)) return true;
  if (upper === "HEAD" && methods.includes("GET")) return true;
  return false;
}

// packages/dsh/src/http/respond.ts
function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });
  res.end(body);
}
async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 512 * 1024) throw new Error("\u8BF7\u6C42\u4F53\u8D85\u8FC7 512KB");
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
}
async function readRawBody(req, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw new Error(`\u8BF7\u6C42\u4F53\u8D85\u8FC7 ${Math.round(limit / 1024)}KB`);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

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
function isFatalRunError(error) {
  return !isRetryable(error);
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
import fs11 from "node:fs";
import zlib2 from "node:zlib";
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
            value = zlib2.inflateSync(data.subarray(zero + 2)).toString("utf8");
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
    fd = fs11.openSync(imagePath, "r");
    const buffer = Buffer.alloc(length);
    const read = fs11.readSync(fd, buffer, 0, length, 0);
    return readPngTextChunksFromBuffer(buffer.subarray(0, read));
  } catch {
    return void 0;
  } finally {
    if (fd !== void 0) fs11.closeSync(fd);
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

// packages/core/src/run/artifacts.ts
var collecting = getProcessSlot("run-collecting-inflight", () => /* @__PURE__ */ new Map());
function outputKindOf2(classType) {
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
    const kind = intermediate.has(nodeId) ? "intermediate" : outputKindOf2(classType);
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
  for (const name2 of dirNames) {
    if (!name2.toLowerCase().endsWith(".json")) continue;
    if (!present.has(name2.slice(0, -".json".length))) continue;
    const file = path10.join(outputDir, name2);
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
  const candidateNames = names.filter((name2) => name2 === safe || name2.endsWith(`-${safe}`));
  if (candidateNames.length === 0) return void 0;
  const candidates = candidateNames.map((name2) => path10.join(outputDir, name2));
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
    let missing = requiredNodes(applied.workflow).filter((name2) => !known.has(name2));
    if (missing.length > 0 && client.lastInfoWasCached === true) {
      info = await client.objectInfo(true);
      known = new Set(Object.keys(info));
      if (known.size > 0) {
        missing = requiredNodes(applied.workflow).filter((name2) => !known.has(name2));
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
function notifyCollected(callback, outcome) {
  if (callback === void 0) return;
  try {
    callback(outcome);
  } catch {
  }
}
var watchers = getProcessSlot("run-watchers", () => /* @__PURE__ */ new Map());
var progressStops = getProcessSlot("run-progress-stops", () => /* @__PURE__ */ new Set());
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

// packages/dsh/src/components/panel-workflow/server/run-api.ts
import fs17 from "node:fs";

// packages/core/src/foundation/cloud-store.ts
import crypto5 from "node:crypto";
import fs14 from "node:fs";
import path12 from "node:path";
var DEFAULT_CLOUD_API_KEY_ENV_RE = /^(?:CWB_CLOUD_|COMFY_|COMFYUI_|RUNNINGHUB_)[A-Z0-9_]+$/;
function isAllowedCloudApiKeyEnv(envName) {
  return DEFAULT_CLOUD_API_KEY_ENV_RE.test(envName.trim());
}
function cloudProfilesPath(baseDir = pluginDataDir()) {
  return path12.join(baseDir, "cloud-profiles.json");
}
function readCloudProfiles(filePath = cloudProfilesPath()) {
  try {
    if (!fs14.existsSync(filePath)) return { version: 1, activeProfileId: null, profiles: [] };
    const raw = JSON.parse(fs14.readFileSync(filePath, "utf8"));
    if (raw === null || typeof raw !== "object") return { version: 1, activeProfileId: null, profiles: [] };
    const profiles = Array.isArray(raw.profiles) ? raw.profiles.filter((item) => item !== null && typeof item === "object" && typeof item.id === "string" && typeof item.name === "string") : [];
    const activeId = typeof raw.activeProfileId === "string" && profiles.some((p) => p.id === raw.activeProfileId) ? raw.activeProfileId : null;
    return {
      version: 1,
      activeProfileId: activeId,
      ...raw.preferLocal === true ? { preferLocal: true } : {},
      profiles
    };
  } catch {
    return { version: 1, activeProfileId: null, profiles: [] };
  }
}
function cloudSettingsFromProfile(profile, env = process.env, options) {
  const envName = typeof profile.apiKeyEnv === "string" ? profile.apiKeyEnv.trim() : "";
  const envAllowed = envName !== "" && (options?.isAllowedApiKeyEnv ?? isAllowedCloudApiKeyEnv)(envName);
  const resolvedKey = envName !== "" ? envAllowed ? (env[envName] ?? "").trim() : "" : (profile.apiKey ?? "").trim();
  return {
    provider: profile.provider,
    endpoint: profile.endpoint,
    apiKey: resolvedKey,
    apiPrefix: normalizeApiPrefix(profile.apiPrefix),
    authHeader: profile.authHeader ?? "",
    authScheme: profile.authScheme ?? "",
    wsTokenParam: profile.wsTokenParam ?? "",
    runninghub: {
      defaultAppId: profile.runninghub?.defaultAppId ?? "",
      pollIntervalMs: profile.runninghub?.pollIntervalMs ?? 2e3
    }
  };
}
function resolveEffectiveCloudSettings(baseSettings, env = process.env, options = {}) {
  const store = options.store ?? readCloudProfiles(options.filePath);
  if (options.forceMode === "remote" || options.forceMode === void 0 && baseSettings.mode === "remote") {
    return { settings: baseSettings, activeProfile: null };
  }
  if (options.forceMode === "local" || options.profileId === null || options.profileId === void 0 && store.activeProfileId === null && store.preferLocal === true) {
    return { settings: { ...baseSettings, mode: "local" }, activeProfile: null };
  }
  const targetId = options.profileId !== void 0 ? options.profileId : store.activeProfileId;
  if (targetId !== null && targetId !== "") {
    const profile = store.profiles.find((p) => p.id === targetId);
    if (profile !== void 0) {
      return {
        settings: {
          ...baseSettings,
          mode: "cloud",
          cloud: cloudSettingsFromProfile(
            profile,
            env,
            options.isAllowedApiKeyEnv === void 0 ? void 0 : { isAllowedApiKeyEnv: options.isAllowedApiKeyEnv }
          )
        },
        activeProfile: profile
      };
    }
    if (options.profileId !== void 0 && options.profileId !== null) {
      throw new Error(`\u627E\u4E0D\u5230\u6307\u5B9A\u7684\u4E91\u7AEF\u6863\u6848\uFF1A${options.profileId}`);
    }
  }
  return { settings: baseSettings, activeProfile: null };
}

// packages/core/src/foundation/contract-error.ts
var HOST_TEST_CONTEXT = Symbol.for("cwb.host.testContext");
function isTestContext(ctx) {
  if (ctx === null || typeof ctx !== "object") return false;
  try {
    const bag = ctx;
    return bag[HOST_TEST_CONTEXT] === true || bag.__cwbTest === true;
  } catch {
    return false;
  }
}
function describeActual(value) {
  if (value === null) return "null";
  if (value === void 0) return "undefined";
  if (Array.isArray(value)) return `array(len=${value.length})`;
  if (typeof value === "object") {
    try {
      const keys = Object.keys(value).slice(0, 6);
      return keys.length === 0 ? "object(empty)" : `object(${keys.join(",")})`;
    } catch {
      return "object";
    }
  }
  return typeof value;
}
var HostContractError = class extends Error {
  surface;
  capability;
  feature;
  expected;
  actual;
  constructor(details, message) {
    super(
      message ?? `[host-contract:${details.surface}] ${details.capability}.${details.feature} \u5951\u7EA6\u4E0D\u5339\u914D\uFF1A\u671F\u671B ${details.expected}\uFF0C\u5B9E\u9645 ${details.actual}`
    );
    this.name = "HostContractError";
    this.surface = details.surface;
    this.capability = details.capability;
    this.feature = details.feature;
    this.expected = details.expected;
    this.actual = details.actual;
  }
  toIssue(severity = "degraded") {
    return {
      surface: this.surface,
      capability: this.capability,
      feature: this.feature,
      expected: this.expected,
      actual: this.actual,
      timestamp: Date.now(),
      severity,
      message: this.message
    };
  }
};
function hostContractKey(details) {
  return `${details.surface}:${details.capability}:${details.feature}:${details.expected}:${details.actual}`;
}
function createHostContractCollector(limit = 50) {
  const byKey = /* @__PURE__ */ new Map();
  return {
    list: () => [...byKey.values()],
    record: (error, severity = "degraded") => {
      const key = hostContractKey(error);
      const prev = byKey.get(key);
      const nextSeverity = prev?.severity === "fatal" || severity === "fatal" ? "fatal" : "degraded";
      const issue = error.toIssue(nextSeverity);
      if (!byKey.has(key) && byKey.size >= limit) {
        const firstKey = byKey.keys().next().value;
        if (firstKey !== void 0) byKey.delete(firstKey);
      }
      byKey.set(key, issue);
      return issue;
    },
    clear: () => {
      byKey.clear();
    }
  };
}

// packages/core/src/foundation/data-dir.ts
import fs15 from "node:fs";
import path13 from "node:path";
import { fileURLToPath } from "node:url";

// packages/core/src/foundation/toggles.ts
import fs16 from "node:fs";
import path14 from "node:path";
var FILE_NAME2 = "settings.json";
function togglesPath() {
  return path14.join(pluginDataDir(), FILE_NAME2);
}
function readRaw(filePath = togglesPath()) {
  try {
    const parsed = JSON.parse(fs16.readFileSync(filePath, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return { ...parsed };
  } catch {
    return {};
  }
}
function normalize(raw) {
  const out = {};
  if (typeof raw.progressStream === "boolean") out.progressStream = raw.progressStream;
  if (raw.runWait === "async" || raw.runWait === "sync") out.runWait = raw.runWait;
  if (raw.notifyMode === "off" || raw.notifyMode === "done-only" || raw.notifyMode === "all") out.notifyMode = raw.notifyMode;
  return out;
}
function readToggles(filePath = togglesPath()) {
  return normalize(readRaw(filePath));
}
function effectiveProgressStream(settings, toggles) {
  return toggles.progressStream ?? settings.progressStream;
}

// packages/core/src/foundation/index.ts
var WORKBENCH_LITE_SKILL_BODY = [
  "# ComfyUI Workbench (Lite)",
  "",
  '- \u5148\u7528 `comfyui_doctor { action: "check" }` \u786E\u8BA4\u8FDE\u901A\u6027\u4E0E `mode`\uFF08local/cloud\uFF09\u3002',
  "- \u7528 `comfyui_workflow { compact: true }` \u5217\u6A21\u677F\uFF1B\u82E5 `readyToRun: true` \u4E14 `varsSummary` \u5DF2\u591F\u7528\uFF0C**\u76F4\u63A5 `comfyui_run`\uFF0C\u65E0\u9700\u5148 `inspect`**\u3002",
  '- \u82E5 `hasSkill: true` \u6216\u62A5 `workflow_skill_unread`\uFF0C\u8C03\u7528 `comfyui_workflow { workflowId, section: "brief" }`\uFF08\u6216\u4EC5\u8865\u8BFB\u7ECF\u9A8C\u65F6\u4F20 `section: "skill"`\uFF09\uFF0C\u5E76\u5C06\u8FD4\u56DE\u7684 `skillAck` \u4F20\u7ED9 `comfyui_run.workflow.skillAck`\u3002',
  "- \u6539\u53C2\u6570\u4E00\u5F8B\u8D70 `vars`\uFF1B\u590D\u73B0/\u5FAE\u8C03\u65E7\u56FE\u7528 `comfyui_rerun { from, vars?, seed? }`\u3002",
  "- \u9ED8\u8BA4\u5F02\u6B65\u63D0\u4EA4\uFF08`runWait: async`\uFF09\uFF1A\u8FD4\u56DE `pending`/`detached` \u540E**\u7981\u6B62\u91CD\u590D\u63D0\u4EA4\u6216\u8C03\u7528 `wait_agent`/`sleep` \u6B7B\u7B49**\uFF0C\u76F4\u63A5\u7ED3\u675F\u56DE\u5408\uFF1B\u65B0\u56DE\u5408\u7528 `comfyui_runs` \u6216 `comfyui_run { promptId }` \u67E5\u7ED3\u679C\u3002",
  "- \u5B8C\u6574\u64CD\u4F5C\u624B\u518C\u4E0E\u8FDB\u9636\u53C2\u6570\u89C1 MCP \u8D44\u6E90 `cwb://skill/workbench`\u3002"
].join("\n");

// packages/dsh/src/components/panel-workflow/server/run-api.ts
function useDriverRuns(driver) {
  return driver !== void 0 && (driver.mode !== "local" || !driver.capabilities.objectInfo);
}
async function submitAndTrack(deps, options) {
  const activeSettings = deps.getSettings?.() ?? deps.settings;
  const progressStream = effectiveProgressStream(activeSettings, deps.toggles?.read() ?? {});
  if (useDriverRuns(deps.driver)) {
    const driver = deps.driver;
    const runsApi = driver.runs;
    const budgetMs = sweepBudgetOf(options.timeoutMs);
    const submitted2 = await runsApi.submit({
      workflowId: options.workflowId,
      workflow: options.workflow,
      slots: [...options.slots],
      vars: options.vars,
      outputDir: options.outputDir,
      workflowHash: options.workflowHash,
      timeoutMs: 0,
      pollIntervalMs: activeSettings.pollIntervalMs,
      progressStream
    });
    if ("pending" in submitted2 && runsApi.poll !== void 0) {
      const index2 = deps.index;
      void runsApi.poll(submitted2.promptId, {
        outputDir: options.outputDir,
        workflowId: options.workflowId,
        workflowHash: options.workflowHash,
        timeoutMs: budgetMs,
        pollIntervalMs: activeSettings.pollIntervalMs,
        progressStream
      }).then((outcome) => {
        if ("pending" in outcome) {
          deps.runs?.update(submitted2.promptId, {
            state: "unknown",
            finishedAt: Date.now(),
            queuePosition: void 0,
            progress: void 0,
            error: {
              code: "wait_timeout",
              message: `\u7B49\u4E86 ${Math.round(budgetMs / 6e4)} \u5206\u949F\u4ECD\u672A\u51FA\u56FE\u3002`
            }
          });
          return;
        }
        if (index2 !== void 0) {
          recordArtifacts(outcome, {
            index: index2,
            workflowId: outcome.workflowId !== "" ? outcome.workflowId : options.workflowId,
            workflowHash: options.workflowHash,
            ...deps.logger === void 0 ? {} : { warn: (message) => deps.logger?.warn?.(message) }
          });
        }
      }).catch((error) => {
        settleRunError(deps.runs, submitted2.promptId, error);
        deps.logger?.warn?.(`[comfyui-workbench] \u4E91\u7AEF\u540E\u53F0\u76EF\u5B88\u5931\u8D25 (${submitted2.promptId}): ${error instanceof Error ? error.message : String(error)}`);
      });
    } else if (!("pending" in submitted2) && deps.index !== void 0) {
      recordArtifacts(submitted2, {
        index: deps.index,
        workflowId: options.workflowId,
        workflowHash: options.workflowHash,
        ...deps.logger === void 0 ? {} : { warn: (message) => deps.logger?.warn?.(message) }
      });
    }
    const baseNotes = "notes" in submitted2 && Array.isArray(submitted2.notes) ? submitted2.notes : [];
    const effective = !("pending" in submitted2) ? submitted2.effective : recallRun(submitted2.promptId)?.effective ?? options.vars;
    return {
      promptId: submitted2.promptId,
      effective,
      notes: [
        ...baseNotes,
        `\u540E\u53F0\u76EF\u5B88 ${Math.round(budgetMs / 6e4)} \u5206\u949F${budgetMs > options.timeoutMs ? "\uFF08timeoutMs \u53EA\u653E\u5BBD\u4E0D\u6536\u7D27\uFF09" : ""}`
      ]
    };
  }
  const submitted = await submitWorkflow({
    client: deps.client,
    workflow: options.workflow,
    slots: options.slots,
    vars: options.vars,
    outputDir: options.outputDir,
    timeoutMs: options.timeoutMs,
    pollIntervalMs: activeSettings.pollIntervalMs,
    workflowId: options.workflowId,
    workflowHash: options.workflowHash
  });
  try {
    deps.runs?.submit(submitted.promptId, options.workflowId);
  } catch {
  }
  const index = deps.index;
  const onCollected = index === void 0 ? void 0 : (outcome) => {
    recordArtifacts(outcome, {
      index,
      workflowId: options.workflowId,
      workflowHash: options.workflowHash,
      ...deps.logger === void 0 ? {} : { warn: (message) => deps.logger?.warn?.(message) }
    });
  };
  const sweepOptions = {
    client: deps.client,
    promptId: submitted.promptId,
    workflowId: options.workflowId,
    outputDir: options.outputDir,
    intervalMs: activeSettings.pollIntervalMs,
    // 调用方的 `timeoutMs` 只放宽盯守时长，不收紧 —— 见 `sweepBudgetOf` 的说明。
    maxWaitMs: sweepBudgetOf(options.timeoutMs),
    // 进度默认关；面板开关覆盖配置默认值（改完下一次提交就生效）。
    progressStream: effectiveProgressStream(activeSettings, deps.toggles?.read() ?? {}),
    // 不传 logger 的话，订阅降级（Node 20 无全局 WebSocket）与连续失败都零日志 ——
    // 用户设了 `COMFYUI_PROGRESS_WS=1` 却永远 0 事件时无从发现。
    ...deps.logger === void 0 ? {} : { logger: deps.logger },
    ...deps.runs === void 0 ? {} : { registry: deps.runs },
    // 面板提交的产物是后台收的，索引登记只能在这里补。
    ...onCollected === void 0 ? {} : { onCollected }
  };
  try {
    sweepRun(sweepOptions);
  } catch {
  }
  const effectiveBudgetMs = sweepOptions.maxWaitMs ?? 0;
  return {
    promptId: submitted.promptId,
    effective: submitted.effective,
    // 把**实际生效**的盯守预算回给调用方：不然 `timeoutMs` 传 60000 与传 1800000
    // 行为完全一样，调用方无从知道自己的意愿被抬高了。
    notes: [
      ...submitted.notes,
      `\u540E\u53F0\u76EF\u5B88 ${Math.round(effectiveBudgetMs / 6e4)} \u5206\u949F${effectiveBudgetMs > options.timeoutMs ? "\uFF08timeoutMs \u53EA\u653E\u5BBD\u4E0D\u6536\u7D27\uFF09" : ""}`
    ]
  };
}
function createRunHandler(deps) {
  return async (_url, res, req) => {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, { ok: false, error: "bad-body", message: error instanceof Error ? error.message : String(error) });
      return;
    }
    const activeSettings = deps.getSettings?.() ?? deps.settings;
    const resolveRequestedOutput = () => resolveOutputDir(
      typeof body.outputPath === "string" ? body.outputPath : void 0,
      deps.sessionDir?.(),
      activeSettings.outputDir ?? deps.defaultOutputDir
    );
    const resumeId = typeof body.promptId === "string" ? body.promptId.trim() : "";
    if (resumeId !== "") {
      let resumeDir;
      try {
        resumeDir = resolveRequestedOutput();
      } catch (error) {
        sendJson(res, 400, { ok: false, error: "invalid-output-path", message: error instanceof Error ? error.message : String(error) });
        return;
      }
      try {
        deps.assertWritable(resumeDir);
      } catch (error) {
        sendJson(res, 400, { ok: false, error: "forbidden-output", message: error instanceof Error ? error.message : String(error) });
        return;
      }
      try {
        const outcome = useDriverRuns(deps.driver) && deps.driver.runs.poll !== void 0 ? await deps.driver.runs.poll(resumeId, { outputDir: resumeDir, timeoutMs: 0 }) : await resumeRun(deps.client, resumeId, { outputDir: resumeDir });
        if ("pending" in outcome) {
          sendJson(res, 200, { ok: true, pending: true, promptId: resumeId });
          return;
        }
        if (deps.index !== void 0) {
          const known = recallRun(resumeId);
          recordArtifacts(outcome, {
            index: deps.index,
            workflowId: outcome.workflowId,
            workflowHash: known?.workflowHash ?? "",
            ...known?.tags === void 0 ? {} : { tags: known.tags },
            ...deps.logger === void 0 ? {} : { warn: (message) => deps.logger?.warn?.(message) }
          });
        }
        sendJson(res, 200, {
          ok: true,
          promptId: outcome.promptId,
          durationMs: outcome.durationMs,
          artifacts: outcome.artifacts,
          effectiveVars: outcome.effective
        });
      } catch (error) {
        settleRunError(deps.runs, resumeId, error, { keepActiveOnTransient: true });
        const bag = error !== null && typeof error === "object" ? error : null;
        sendJson(res, 200, {
          ok: false,
          code: typeof bag?.code === "string" ? bag.code : "execution_failed",
          message: error instanceof Error ? error.message : String(error),
          ...typeof bag?.hint === "string" ? { hint: bag.hint } : {}
        });
      }
      return;
    }
    const workflowId = typeof body.workflowId === "string" ? body.workflowId.trim() : "";
    if (workflowId === "") {
      sendJson(res, 400, { ok: false, error: "bad-body", message: "\u9700\u8981 workflowId\u3002" });
      return;
    }
    const entry = readEntry(deps.workflowDir, workflowId);
    if (entry === void 0) {
      sendJson(res, 404, { ok: false, error: "no-workflow", message: `\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${workflowId}` });
      return;
    }
    const vars = body.vars !== null && typeof body.vars === "object" && !Array.isArray(body.vars) ? body.vars : {};
    let outputPath;
    try {
      outputPath = resolveRequestedOutput();
    } catch (error) {
      sendJson(res, 400, {
        ok: false,
        error: "invalid-output-path",
        message: error instanceof Error ? error.message : String(error)
      });
      return;
    }
    const timeoutMs = typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs) ? Math.min(36e5, Math.max(1e3, Math.round(body.timeoutMs))) : activeSettings.timeoutMs;
    try {
      deps.assertWritable(outputPath);
    } catch (error) {
      sendJson(res, 400, {
        ok: false,
        error: "forbidden-output",
        message: error instanceof Error ? error.message : String(error)
      });
      return;
    }
    try {
      const submitted = await submitAndTrack(deps, {
        workflow: entry.workflow,
        slots: entry.surface.inputs,
        vars,
        outputDir: outputPath,
        timeoutMs,
        workflowId,
        workflowHash: entry.surface.workflowHash
      });
      sendJson(res, 200, {
        ok: true,
        pending: true,
        promptId: submitted.promptId,
        effectiveVars: submitted.effective,
        notes: submitted.notes
      });
    } catch (error) {
      const bag = error !== null && typeof error === "object" ? error : null;
      sendJson(res, 200, {
        ok: false,
        code: typeof bag?.code === "string" ? bag.code : "execution_failed",
        message: error instanceof Error ? error.message : String(error),
        ...typeof bag?.hint === "string" ? { hint: bag.hint } : {}
      });
    }
  };
}
function createRerunHandler(deps) {
  return async (_url, res, req) => {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: "bad-body", message: "\u8BFB\u4E0D\u4E86\u8BF7\u6C42\u4F53\u3002" });
      return;
    }
    const imagePath = typeof body.path === "string" ? body.path.trim() : "";
    if (imagePath === "") {
      sendJson(res, 400, { ok: false, error: "bad-body", message: "\u9700\u8981 path\u3002" });
      return;
    }
    const sidecarPath = `${imagePath}.json`;
    let sidecar;
    try {
      sidecar = JSON.parse(fs17.readFileSync(sidecarPath, "utf8"));
    } catch {
      sendJson(res, 200, {
        ok: false,
        error: "no-sidecar",
        message: `\u8FD9\u5F20\u56FE\u6CA1\u6709 sidecar\uFF08${sidecarPath}\uFF09\uFF0C\u8BFB\u4E0D\u5230\u5F53\u65F6\u7684\u53C2\u6570\u3002\u7528\u9762\u677F\u7684\u5DE5\u4F5C\u6D41\u9875\u624B\u52A8\u8DD1\u3002`
      });
      return;
    }
    const workflowId = typeof sidecar.workflowId === "string" ? sidecar.workflowId : "";
    const vars = sidecar.vars !== null && typeof sidecar.vars === "object" && !Array.isArray(sidecar.vars) ? { ...sidecar.vars } : void 0;
    if (workflowId === "" || vars === void 0) {
      sendJson(res, 200, {
        ok: false,
        error: "bad-sidecar",
        message: "sidecar \u91CC\u6CA1\u6709 workflowId \u6216 vars\uFF0C\u65E0\u6CD5\u6309\u539F\u53C2\u6570\u91CD\u8DD1\u3002"
      });
      return;
    }
    const entry = readEntry(deps.workflowDir, workflowId);
    if (entry === void 0) {
      sendJson(res, 200, {
        ok: false,
        error: "no-workflow",
        message: `\u8FD9\u5F20\u56FE\u6765\u81EA\u5DE5\u4F5C\u6D41 ${workflowId}\uFF0C\u4F46\u5B83\u5DF2\u7ECF\u4E0D\u5728\u672C\u673A\u4E86\u3002`
      });
      return;
    }
    let usedSeed;
    if (body.asInput === true) {
      const slot = entry.surface.inputs.find((input) => input.type === "image");
      if (slot === void 0) {
        sendJson(res, 200, {
          ok: false,
          error: "no-image-slot",
          message: `\u5DE5\u4F5C\u6D41 ${workflowId} \u4E0D\u5403\u56FE\u7247\u8F93\u5165\uFF0C\u6CA1\u6CD5\u628A\u5B83\u5F53\u8F93\u5165\u56FE\u3002\u7528\u666E\u901A\u91CD\u8DD1\uFF08asInput \u4E0D\u4F20\uFF09\u53EF\u4EE5\u7167\u539F\u53C2\u6570\u518D\u8DD1\u4E00\u904D\u3002`
        });
        return;
      }
      vars[slot.name] = imagePath;
      const seedSlot = entry.surface.inputs.find((input) => /^(noise_)?seed$/i.test(input.name))?.name;
      if (seedSlot !== void 0) {
        const raw = body.seed;
        const explicit = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw)) ? Math.round(Number(raw)) : void 0;
        const next = explicit ?? Math.floor(Math.random() * 2147483647);
        vars[seedSlot] = next;
        usedSeed = next;
      }
    }
    const activeSettings = deps.getSettings?.() ?? deps.settings;
    const outputPath = activeSettings.outputDir ?? deps.defaultOutputDir;
    const timeoutMs = typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs) ? Math.min(36e5, Math.max(1e3, Math.round(body.timeoutMs))) : activeSettings.timeoutMs;
    try {
      deps.assertWritable(outputPath);
    } catch (error) {
      sendJson(res, 400, {
        ok: false,
        error: "forbidden-output",
        message: error instanceof Error ? error.message : String(error)
      });
      return;
    }
    try {
      const submitted = await submitAndTrack(deps, {
        workflow: entry.workflow,
        slots: entry.surface.inputs,
        vars,
        outputDir: outputPath,
        timeoutMs,
        workflowId,
        workflowHash: entry.surface.workflowHash
      });
      sendJson(res, 200, {
        ok: true,
        pending: true,
        promptId: submitted.promptId,
        workflowId,
        // asInput 时换了新 seed，得把它回给调用方 —— 否则用户既不知道这次用的是哪个 seed，
        // 也没法拿它去复现
        ...usedSeed === void 0 ? {} : { seed: usedSeed },
        effectiveVars: submitted.effective,
        notes: submitted.notes
      });
    } catch (error) {
      const bag = error !== null && typeof error === "object" ? error : null;
      sendJson(res, 200, {
        ok: false,
        code: typeof bag?.code === "string" ? bag.code : "execution_failed",
        message: error instanceof Error ? error.message : String(error)
      });
    }
  };
}

// packages/dsh/src/components/panel-workflow/server/service-api.ts
function handleServiceStatus(supervisor, _url, res) {
  sendJson(res, 200, { ok: true, service: supervisor.status() });
}
function handleServiceStart(supervisor, _url, res) {
  void supervisor.ensureReady().catch(() => {
  });
  sendJson(res, 200, {
    ok: true,
    started: true,
    service: supervisor.status()
  });
}
function handleServiceStop(supervisor, _url, res) {
  const stopped = supervisor.stop();
  sendJson(res, 200, {
    ok: true,
    stopped,
    service: supervisor.status(),
    ...stopped ? {} : { message: "\u6CA1\u6709\u672C\u63D2\u4EF6\u62C9\u8D77\u7684\u8FDB\u7A0B\uFF0C\u672A\u505C\u6B62\u4EFB\u4F55\u4E1C\u897F\u3002" }
  });
}
async function handleServiceDiscover(supervisor, _url, res) {
  const found = await discoverComfyInstances({ currentBaseUrl: supervisor.status().baseUrl });
  sendJson(res, 200, { ok: true, ...found });
}

// packages/dsh/src/components/panel-workflow/server/bundle-api.ts
var BASE64_BODY_LIMIT = Math.ceil(WORKFLOW_BUNDLE_MAX_BYTES * 4 / 3) + 64 * 1024;
function exportBundleIdFromPath(sub) {
  const prefix = "/workflows/";
  const suffix = "/export-bundle";
  if (!sub.startsWith(prefix) || !sub.endsWith(suffix)) return void 0;
  const raw = sub.slice(prefix.length, sub.length - suffix.length);
  if (raw === "" || raw.includes("/")) return void 0;
  let id;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return void 0;
  }
  return isSafeWorkflowId(id) ? id : void 0;
}
function handleWorkflowBundleExport(dir, id, res) {
  try {
    const exported = exportWorkflowBundle(dir, id);
    const fallbackName = `${id.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_")}.cwb.zip`;
    const encodedName = encodeURIComponent(exported.filename);
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Length": exported.buffer.length,
      "Content-Disposition": `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
      "X-Cwb-Redacted-Count": String(exported.redactedCount),
      "Cache-Control": "no-store"
    });
    res.end(exported.buffer);
  } catch (error) {
    if (error instanceof WorkflowBundleTooLargeError) {
      sendJson(res, 413, { ok: false, error: "bundle-too-large", message: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, 404, { ok: false, error: "no-workflow", message });
  }
}
function parseModelMapHeader(raw) {
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (typeof text !== "string" || text.trim() === "") return void 0;
  try {
    const parsed = JSON.parse(decodeURIComponent(text));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return void 0;
    const out = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  } catch {
    return void 0;
  }
}
async function handleWorkflowBundleImport(deps, url, res, req) {
  const ct = String(req.headers["content-type"] ?? "").toLowerCase();
  const isJson = ct.includes("application/json");
  let buffer;
  let preview = url.searchParams.get("preview") === "1" || url.searchParams.get("preview") === "true";
  let workflowId = url.searchParams.get("workflowId")?.trim() || void 0;
  let overwrite = url.searchParams.get("overwrite") === "1" || url.searchParams.get("overwrite") === "true";
  let modelMap = parseModelMapHeader(req.headers["x-workflow-model-map"]);
  try {
    if (isJson) {
      const raw = await readRawBody(req, BASE64_BODY_LIMIT);
      const parsedJson = raw.length === 0 ? {} : JSON.parse(raw.toString("utf8"));
      const bag = parsedJson !== null && typeof parsedJson === "object" && !Array.isArray(parsedJson) ? parsedJson : {};
      const b64 = typeof bag.dataBase64 === "string" ? bag.dataBase64 : typeof bag.bundleBase64 === "string" ? bag.bundleBase64 : "";
      if (b64 === "") {
        sendJson(res, 400, { ok: false, error: "missing-bundle", message: "\u7F3A\u5C11\u5206\u4EAB\u5305\u6570\u636E\uFF08dataBase64\uFF09\u3002" });
        return;
      }
      buffer = Buffer.from(b64, "base64");
      if (bag.preview === true) preview = true;
      if (typeof bag.workflowId === "string" && bag.workflowId.trim() !== "") workflowId = bag.workflowId.trim();
      if (bag.overwrite === true) overwrite = true;
      if (bag.modelMap !== null && typeof bag.modelMap === "object" && !Array.isArray(bag.modelMap)) {
        modelMap = {};
        for (const [k, v] of Object.entries(bag.modelMap)) {
          if (typeof v === "string") modelMap[k] = v;
        }
      }
    } else {
      buffer = await readRawBody(req, WORKFLOW_BUNDLE_MAX_BYTES);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = /超过/.test(message) ? 413 : 400;
    sendJson(res, status, { ok: false, error: status === 413 ? "bundle-too-large" : "bad-body", message });
    return;
  }
  let parsed;
  try {
    parsed = parseWorkflowBundle(buffer);
  } catch (error) {
    if (error instanceof WorkflowBundleTooLargeError) {
      sendJson(res, 413, { ok: false, error: "bundle-too-large", message: error.message });
      return;
    }
    sendJson(res, 400, {
      ok: false,
      error: "invalid-bundle",
      message: error instanceof Error ? error.message : String(error)
    });
    return;
  }
  if (preview) {
    let info;
    try {
      info = await deps.objectInfo();
    } catch {
      info = void 0;
    }
    const knownNodes = info === void 0 ? null : new Set(Object.keys(info));
    const available = info === void 0 ? null : availableModels(info);
    const report = previewWorkflowBundle(parsed, {
      knownNodes,
      availableModels: available,
      missingModels,
      suggestModels
    });
    sendJson(res, 200, { ok: true, preview: true, ...report });
    return;
  }
  try {
    const result = commitWorkflowBundle(deps.dir, parsed, {
      ...workflowId === void 0 ? {} : { workflowId },
      overwrite,
      ...modelMap === void 0 ? {} : { modelMap }
    });
    sendJson(res, 200, {
      ok: true,
      workflowId: result.id,
      replaced: result.replaced,
      replacedModels: result.replacedModels,
      redactedCount: parsed.manifest.redactedCount,
      surface: result.entry.surface
    });
  } catch (error) {
    if (error instanceof WorkflowExistsError) {
      sendJson(res, 409, {
        ok: false,
        error: "already-exists",
        workflowId: error.id,
        message: error.message
      });
      return;
    }
    if (error instanceof WorkflowBundleFormatError) {
      sendJson(res, 400, { ok: false, error: error.code, message: error.message });
      return;
    }
    sendJson(res, 400, {
      ok: false,
      error: "import-bundle-failed",
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

// packages/core/src/media/mime.ts
import path15 from "node:path";

// packages/dsh/src/components/panel-workflow/server/workflows-api.ts
var PNG_BODY_LIMIT = 64 * 1024 * 1024;
function toPanelItem(surface, available, meta, skill) {
  const primary = surface.models.find((model) => model.primary === true) ?? surface.models[0];
  const presets = Object.keys(normalizedPresets(meta?.presets));
  const hasSkill = skill !== void 0;
  const skillSummary = typeof skill?.summary === "string" ? skill.summary : "";
  return {
    workflowId: surface.workflowId,
    title: surface.title,
    description: surface.description,
    undescribed: surface.description === "",
    hasSkill,
    ...skillSummary === "" ? {} : { skillSummary },
    model: primary?.name ?? "",
    modelKind: primary?.kind ?? "",
    otherModels: surface.models.filter((model) => model !== primary).map((model) => model.name),
    inputKinds: [...new Set(surface.inputs.map((slot) => slot.type))],
    inputCount: surface.inputs.length,
    // 面板的"拿这张图去出图"要靠它知道往哪个键里传图。
    // 注意：工具侧那份 toListItem **不产出** imageSlots，它只在 `inputs=image`
    // 的过滤分支里临时挂上去；面板走的是这里，必须自带 —— 漏了就让面板永远列不出候选。
    imageSlots: surface.inputs.filter((slot) => slot.type === "image").map((slot) => slot.name),
    audioSlots: surface.inputs.filter((slot) => slot.type === "audio").map((slot) => slot.name),
    basicCount: surface.inputs.filter((slot) => slot.group === "basic").length,
    outputs: surface.outputs.map((slot) => ({ kind: slot.kind, count: slot.count })),
    nodes: surface.meta.nodeCount,
    workflowHash: surface.workflowHash,
    enabled: surface.enabled,
    presets,
    ...meta?.cloud === void 0 ? {} : { cloud: meta.cloud },
    ...available === null ? {} : (() => {
      const missing = missingModels(surface.models, available);
      if (missing.length === 0) return {};
      const primary2 = surface.models.find((model) => model.primary === true) ?? surface.models[0];
      return {
        missingModels: missing,
        modelHint: `\u672C\u673A\u6CA1\u6709\uFF1A${missing.join("\u3001")}\u3002\u53EF\u7528\u7684\u66FF\u4EE3\uFF1A${suggestModels(available, primary2?.kind ?? "checkpoint").join("\u3001") || "\uFF08\u4E00\u4E2A\u90FD\u6CA1\u6709\uFF09"}`
      };
    })()
  };
}
async function handleWorkflowList(dir, url, res, available) {
  const { entries, broken } = listEntries(dir);
  const wantInput = (url.searchParams.get("inputs") ?? "").trim().toLowerCase();
  const filtered = wantInput === "" ? entries : entries.filter((entry) => entry.surface.inputs.some((slot) => slot.type.toLowerCase() === wantInput));
  sendJson(res, 200, {
    ok: true,
    count: filtered.length,
    workflows: filtered.map((entry) => toPanelItem(entry.surface, available, entry.meta, entry.skill)),
    ...broken.length > 0 ? { broken } : {},
    ...wantInput !== "" && filtered.length === 0 ? { hint: `\u672C\u673A\u6CA1\u6709\u9700\u8981 ${wantInput} \u8F93\u5165\u7684\u5DE5\u4F5C\u6D41\u3002` } : {}
  });
}
function handleWorkflowDetail(dir, id, res) {
  const entry = readEntry(dir, id);
  if (entry === void 0) {
    sendJson(res, 404, { ok: false, error: "no-workflow", message: `\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${id}` });
    return;
  }
  const presets = Object.keys(normalizedPresets(entry.meta?.presets));
  sendJson(res, 200, {
    ok: true,
    surface: entry.surface,
    presets,
    ...entry.meta?.cloud === void 0 ? {} : { cloud: entry.meta.cloud },
    hasSkill: entry.skill !== void 0,
    skill: entry.skill?.content ?? "",
    skillHash: entry.skill?.hash ?? ""
  });
}
function workflowIdFromPath(sub) {
  const prefix = "/workflows/";
  if (!sub.startsWith(prefix)) return void 0;
  const rest = sub.slice(prefix.length);
  if (rest === "") return void 0;
  let id;
  try {
    id = decodeURIComponent(rest);
  } catch {
    return void 0;
  }
  return isSafeWorkflowId(id) ? id : void 0;
}
async function handleWorkflowUpdate(dir, id, res, req) {
  const entry = readEntry(dir, id);
  if (entry === void 0) {
    sendJson(res, 404, { ok: false, error: "not-found", message: `\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${id}` });
    return;
  }
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { ok: false, error: "bad-body", message: error instanceof Error ? error.message : String(error) });
    return;
  }
  const bag = body !== null && typeof body === "object" ? body : {};
  const removePreset = typeof bag.removePreset === "string" ? bag.removePreset.trim() : "";
  let presetsAfterDelete;
  if (removePreset !== "") {
    presetsAfterDelete = normalizedPresets(entry.meta?.presets);
    if (Object.hasOwn(presetsAfterDelete, removePreset) === false) {
      sendJson(res, 404, { ok: false, error: "no-preset", message: `\u6CA1\u6709\u8FD9\u4E2A\u9884\u8BBE\uFF1A${removePreset}` });
      return;
    }
    delete presetsAfterDelete[removePreset];
  }
  if (typeof bag.skill === "string") {
    const expectSkillHash = typeof bag.expectSkillHash === "string" && bag.expectSkillHash.trim() !== "" ? bag.expectSkillHash.trim() : void 0;
    try {
      writeWorkflowSkill(dir, id, bag.skill, {
        mode: "replace",
        ...expectSkillHash === void 0 ? { requireExpectHashWhenReplacing: false } : { expectSkillHash }
      });
    } catch (error) {
      if (error instanceof WorkflowSkillHashError) {
        sendJson(res, 409, { ok: false, error: error.code, currentSkillHash: error.currentSkillHash, message: error.message });
        return;
      }
      if (error instanceof WorkflowSkillTooLargeError) {
        sendJson(res, 413, { ok: false, error: error.code, bytes: error.bytes, message: error.message });
        return;
      }
      sendJson(res, 400, { ok: false, error: "skill-write-failed", message: error instanceof Error ? error.message : String(error) });
      return;
    }
  }
  let cloudPatch;
  if (bag.cloud === null) {
    cloudPatch = { unset: true };
  } else if (bag.cloud !== void 0 && bag.cloud !== null && typeof bag.cloud === "object" && !Array.isArray(bag.cloud)) {
    const c = bag.cloud;
    const rhWorkflowId = typeof c.workflowId === "string" ? c.workflowId.trim() : "";
    const rhWebappId = typeof c.webappId === "string" ? c.webappId.trim() : "";
    if (rhWorkflowId === "" && rhWebappId === "") {
      cloudPatch = { unset: true };
    } else {
      cloudPatch = {
        value: {
          provider: "runninghub",
          ...rhWorkflowId !== "" ? { workflowId: rhWorkflowId } : {},
          ...rhWebappId !== "" ? { webappId: rhWebappId } : {}
        }
      };
    }
  }
  const hasMetaPatch = typeof bag.title === "string" || typeof bag.description === "string" || typeof bag.enabled === "boolean" || presetsAfterDelete !== void 0 || cloudPatch !== void 0;
  if (hasMetaPatch) {
    const baseMeta = { ...entry.meta ?? {} };
    if (cloudPatch !== void 0) {
      if ("unset" in cloudPatch) delete baseMeta.cloud;
      else baseMeta.cloud = cloudPatch.value;
    }
    const next = {
      ...baseMeta,
      ...typeof bag.title === "string" ? { title: bag.title.trim() } : {},
      ...typeof bag.description === "string" ? { description: bag.description.trim() } : {},
      ...typeof bag.enabled === "boolean" ? { enabled: bag.enabled } : {},
      ...presetsAfterDelete === void 0 ? {} : { presets: presetsAfterDelete },
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      updatedBy: "user"
    };
    writeMeta(dir, id, next);
  }
  const updated = readEntry(dir, id);
  sendJson(res, 200, {
    ok: true,
    workflowId: id,
    enabled: updated?.surface.enabled ?? true,
    title: updated?.surface.title ?? "",
    description: updated?.surface.description ?? "",
    ...updated?.meta?.cloud === void 0 ? {} : { cloud: updated.meta.cloud },
    hasSkill: updated?.skill !== void 0,
    skill: updated?.skill?.content ?? "",
    skillHash: updated?.skill?.hash ?? "",
    ...updated?.skill?.summary === void 0 || updated.skill.summary === "" ? {} : { skillSummary: updated.skill.summary },
    // **无条件**给数组（空就是 `[]`）：前端用对象展开合并，缺键的话删掉最后一个预设后
    // 旧数组会原样留在 state 里，卡片继续显示已经删掉的名字。
    presets: Object.keys(normalizedPresets(updated?.meta?.presets))
  });
}
function sendImportError(res, error) {
  if (error instanceof WorkflowExistsError) {
    sendJson(res, 409, {
      ok: false,
      error: "already-exists",
      workflowId: error.id,
      message: error.message
    });
    return;
  }
  if (error instanceof WorkflowFormatError) {
    sendJson(res, 400, { ok: false, error: "bad-workflow", message: error.message });
    return;
  }
  sendJson(res, 500, {
    ok: false,
    error: "import-failed",
    message: error instanceof Error ? error.message : String(error)
  });
}
async function safeObjectInfo(deps) {
  if (deps.objectInfo === void 0) return void 0;
  try {
    const info = await deps.objectInfo();
    return info !== null && typeof info === "object" && Array.isArray(info) === false ? info : void 0;
  } catch {
    return void 0;
  }
}
async function importFromPng(deps, res, req) {
  const declared = Number(req.headers["content-length"] ?? "");
  const limitMb = Math.round(PNG_BODY_LIMIT / 1024 / 1024);
  if (Number.isFinite(declared) && declared > PNG_BODY_LIMIT) {
    sendJson(res, 413, { ok: false, error: "too-large", message: `\u56FE\u7247\u8D85\u8FC7 ${limitMb}MB\uFF0C\u65E0\u6CD5\u5BFC\u5165\u3002` });
    return;
  }
  let buffer;
  try {
    buffer = await readRawBody(req, PNG_BODY_LIMIT);
  } catch (error) {
    sendJson(res, 413, {
      ok: false,
      error: "too-large",
      message: `\u56FE\u7247\u8D85\u8FC7 ${limitMb}MB\uFF0C\u65E0\u6CD5\u5BFC\u5165\uFF08${error instanceof Error ? error.message : String(error)}\uFF09\u3002`
    });
    return;
  }
  const png = readPngTextChunksFromBuffer(buffer);
  if (png === void 0) {
    sendJson(res, 400, { ok: false, error: "not-png", message: "\u8FD9\u4E0D\u662F PNG \u56FE\u7247\u3002" });
    return;
  }
  const apiChunk = png.chunks.find((chunk) => chunk.keyword === "prompt");
  const uiChunk = png.chunks.find((chunk) => chunk.keyword === "workflow");
  if (apiChunk === void 0 && uiChunk === void 0) {
    sendJson(res, 400, {
      ok: false,
      error: "no-workflow-in-png",
      message: "\u8FD9\u5F20 PNG \u91CC\u6CA1\u6709\u5DE5\u4F5C\u6D41\u3002\u53EA\u6709 ComfyUI \u4FDD\u5B58\u7684\u56FE\u624D\u5E26 prompt / workflow \u6587\u672C\u5757\uFF08\u666E\u901A\u622A\u56FE\u6216\u522B\u7684\u8F6F\u4EF6\u5B58\u7684\u56FE\u6CA1\u6709\uFF09\u3002"
    });
    return;
  }
  const candidates = [];
  if (apiChunk !== void 0) {
    try {
      const parsed = JSON.parse(apiChunk.value);
      if (detectFormat(parsed) === "api") candidates.push({ source: "png-api", value: parsed });
    } catch {
    }
  }
  if (uiChunk !== void 0) {
    try {
      candidates.push({ source: "png-ui", value: JSON.parse(uiChunk.value) });
    } catch {
    }
  }
  if (candidates.length === 0) {
    sendJson(res, 400, {
      ok: false,
      error: "bad-workflow",
      message: "PNG \u91CC\u7684\u5DE5\u4F5C\u6D41\u6587\u672C\u5757\u4E0D\u662F\u5408\u6CD5\u7684 API \u5DE5\u4F5C\u6D41\uFF08\u4E5F\u4E0D\u662F\u53EF\u89E3\u6790\u7684 JSON\uFF09\u3002"
    });
    return;
  }
  const headerName = req.headers["x-workflow-name"];
  let fileName = typeof headerName === "string" ? headerName.trim() : "";
  if (fileName !== "") {
    try {
      fileName = decodeURIComponent(fileName);
    } catch {
    }
  }
  const nameHint = fileName !== "" ? fileName : `png-${Date.now().toString(36)}`;
  let lastError;
  for (const candidate of candidates) {
    const objectInfo = candidate.source === "png-ui" ? await safeObjectInfo(deps) : void 0;
    try {
      const result = importWorkflowValue(deps.dir, candidate.value, nameHint, { objectInfo });
      sendJson(res, 200, {
        ok: true,
        workflowId: result.id,
        replaced: result.replaced,
        // 从哪条文本块来的：`png-api` 是执行过的图（不含静音/旁路节点），
        // `png-ui` 是完整工程（会走转换，可能有 notes）
        source: candidate.source,
        ...result.conversionNotes.length === 0 ? {} : { conversionNotes: result.conversionNotes },
        surface: result.surface
      });
      return;
    } catch (error) {
      if (error instanceof WorkflowExistsError) {
        sendImportError(res, error);
        return;
      }
      lastError = error;
    }
  }
  sendImportError(res, lastError);
}
async function handleWorkflowImport(deps, res, req) {
  const contentType = String(req.headers["content-type"] ?? "");
  if (contentType.includes("image/png")) {
    await importFromPng(deps, res, req);
    return;
  }
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { ok: false, error: "bad-body", message: error instanceof Error ? error.message : String(error) });
    return;
  }
  const workflow = body.workflow;
  if (workflow === null || workflow === void 0) {
    sendJson(res, 400, {
      ok: false,
      error: "bad-body",
      message: "\u9700\u8981 workflow\uFF1A\u628A\u5DE5\u4F5C\u6D41\u7684 JSON \u5BF9\u8C61\u653E\u5728\u8FD9\u4E2A\u5B57\u6BB5\u91CC\uFF08API \u683C\u5F0F\uFF0C\u6216\u80FD\u8F6C\u6362\u7684 UI \u683C\u5F0F\uFF09\u3002\u4E5F\u53EF\u4EE5\u76F4\u63A5\u4E0A\u4F20 ComfyUI \u4FDD\u5B58\u7684 PNG\u3002"
    });
    return;
  }
  const nameHint = typeof body.name === "string" && body.name.trim() !== "" ? body.name.trim() : `workflow-${Date.now().toString(36)}`;
  const objectInfo = detectFormat(workflow) === "ui" ? await safeObjectInfo(deps) : void 0;
  try {
    const result = importWorkflowValue(deps.dir, workflow, nameHint, {
      overwrite: body.overwrite === true,
      ...objectInfo === void 0 ? {} : { objectInfo }
    });
    sendJson(res, 200, {
      ok: true,
      workflowId: result.id,
      // 覆盖过就说明模板被换了（备注与 schema 保留），调用方需要知道这点
      replaced: result.replaced,
      ...result.conversionNotes.length === 0 ? {} : { conversionNotes: result.conversionNotes },
      surface: result.surface
    });
  } catch (error) {
    sendImportError(res, error);
  }
}

// packages/dsh/src/components/panel-workflow/server/routes.ts
function summarizeGpu(raw) {
  const devices = raw !== null && typeof raw === "object" ? raw.devices : void 0;
  if (Array.isArray(devices) === false) return [];
  const out = [];
  for (const device of devices) {
    if (device === null || typeof device !== "object") continue;
    const bag = device;
    const total = Number(bag.vram_total);
    const free = Number(bag.vram_free);
    if (Number.isFinite(total) === false || total <= 0) continue;
    if (Number.isFinite(free) === false) continue;
    const safeFree = Math.max(0, Math.min(free, total));
    out.push({
      name: String(bag.name ?? "GPU"),
      vramTotal: total,
      vramFree: safeFree,
      vramUsedPct: Math.round((total - safeFree) / total * 100)
    });
  }
  return out;
}
function createWorkflowRoutes(deps) {
  const { driver, client, supervisor, workflowDir, settings, getSettings, isPerTaskPrompt, assertWritable, defaultOutputDir, sessionDir, runs, logger, toggles, getExporter, hostContractErrors, index } = deps;
  const currentSettings = () => getSettings?.() ?? settings;
  const objectInfoFor = (refresh, options) => driver !== void 0 ? driver.nodes.objectInfo(refresh, options) : client.objectInfo(refresh, options);
  return {
    exact: {
      // 导入必须注册在 exact 里：否则 `/workflows/import` 会被前缀路由当成 id=`import`
      // 的工作流去读详情，返回 no-workflow 而不是导入结果。
      "/workflows/import": post(async (_url, res, req) => {
        if (req.method !== "POST") {
          sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "\u5BFC\u5165\u53EA\u63A5\u53D7 POST\u3002" });
          return;
        }
        await handleWorkflowImport({
          dir: workflowDir,
          // UI 格式（界面工程文件）做图转换要用 `/object_info`。3 秒上限、不触发拉起 ——
          // 导入是交互动作，不该为此等 ComfyUI 冷启动；拿不到就退回"请用 Export (API)"。
          objectInfo: async () => {
            const info = await objectInfoFor(false, { timeoutMs: 3e3, skipEnsure: true });
            return info;
          }
        }, res, req);
      }),
      // 工作流整包分享（.cwb.zip）：支持 ?preview=1 预检与 modelMap 落地。
      "/workflows/import-bundle": post(async (url, res, req) => {
        if (req.method !== "POST") {
          sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "\u6574\u5305\u5BFC\u5165\u53EA\u63A5\u53D7 POST\u3002" });
          return;
        }
        await handleWorkflowBundleImport({
          dir: workflowDir,
          objectInfo: async () => await objectInfoFor(false, { timeoutMs: 3e3, skipEnsure: true })
        }, url, res, req);
      }),
      // 按本机模型一键生成基础模板。
      "/workflows/bootstrap": post(async (url, res, req) => {
        if (req.method !== "POST") {
          sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "\u751F\u6210\u6A21\u677F\u53EA\u63A5\u53D7 POST\u3002" });
          return;
        }
        const kindsRaw = url.searchParams.get("kinds");
        const kinds = kindsRaw === null ? void 0 : kindsRaw.split(",").map((item) => item.trim()).filter(Boolean);
        if (driver !== void 0) {
          const result2 = await driver.workflows.bootstrap(kinds === void 0 ? {} : { kinds });
          sendJson(res, 200, { ok: true, ...result2 });
          return;
        }
        let objectInfo = null;
        try {
          objectInfo = await client.objectInfo(false, { timeoutMs: 3e3, skipEnsure: true });
        } catch {
          objectInfo = null;
        }
        const result = bootstrapWorkflows({
          dir: workflowDir,
          checkpoints: enumOf(objectInfo, "CheckpointLoaderSimple", "ckpt_name"),
          diffusionModels: diffusionModelsOf(objectInfo),
          clips: enumOf(objectInfo, "CLIPLoader", "clip_name"),
          vaes: enumOf(objectInfo, "VAELoader", "vae_name"),
          ...kinds === void 0 ? {} : { kinds }
        });
        sendJson(res, 200, { ok: true, ...result });
      }),
      // 同一路径两种方法：GET 列出工作流，POST 批量导出（导出由相册组件提供）。
      "/workflows": route(["GET", "POST"], async (url, res, req) => {
        if (req.method === "GET" || req.method === "HEAD") {
          const refresh = url.searchParams.get("refresh") === "1";
          let available = null;
          try {
            available = availableModels(await objectInfoFor(refresh, { timeoutMs: 2e3, skipEnsure: true }));
          } catch {
            available = null;
          }
          await handleWorkflowList(workflowDir, url, res, available);
          return;
        }
        if (req.method === "POST") {
          const exporter = getExporter();
          if (exporter === void 0) {
            sendJson(res, 404, { ok: false, error: "unknown-route", message: "\u6279\u91CF\u5BFC\u51FA\u9700\u8981\u76F8\u518C\u7EC4\u4EF6\u3002" });
            return;
          }
          await exporter(url, res, req);
          return;
        }
        sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "/workflows \u53EA\u63A5\u53D7 GET\uFF08\u5217\u8868\uFF09\u6216 POST\uFF08\u6279\u91CF\u5BFC\u51FA\uFF09\u3002" });
      }),
      // 运行状态查询：支持单条 `?promptId=`、批量 `?promptIds=a,b,c` 与同步调用 `?callId=`。
      "/run-status": get((url, res, req) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "\u8FD9\u6761\u53EA\u63A5\u53D7 GET\u3002" });
          return;
        }
        const snapshotOf = (id) => {
          const record = runs.get(id);
          if (record === void 0) {
            return { found: false, promptId: id };
          }
          const preview = runs.preview?.(id);
          return {
            found: true,
            promptId: id,
            state: record.state,
            workflowId: record.workflowId,
            submittedAt: record.submittedAt,
            ...record.startedAt === void 0 ? {} : { startedAt: record.startedAt },
            ...record.finishedAt === void 0 ? {} : { finishedAt: record.finishedAt },
            ...record.queuePosition === void 0 ? {} : { queuePosition: record.queuePosition },
            ...record.progress === void 0 ? {} : { progress: record.progress },
            ...preview?.seq === void 0 ? {} : { previewSeq: preview.seq },
            ...record.error === void 0 ? {} : { error: record.error },
            ...record.artifacts === void 0 ? {} : { artifacts: record.artifacts }
          };
        };
        const callId = (url.searchParams.get("callId") ?? "").trim();
        if (callId !== "") {
          const matched = runs.list({ callId, limit: 50 }).filter((item) => typeof item?.promptId === "string" && item.promptId !== "");
          matched.sort((a, b) => (typeof a.seq === "number" ? a.seq : 0) - (typeof b.seq === "number" ? b.seq : 0));
          sendJson(res, 200, { ok: true, runs: matched.map((item) => snapshotOf(item.promptId)) });
          return;
        }
        const promptIdsRaw = url.searchParams.get("promptIds");
        if (promptIdsRaw !== null) {
          const ids = [...new Set(promptIdsRaw.split(",").map((item) => item.trim()).filter(Boolean))].slice(0, 50);
          if (ids.length === 0) {
            sendJson(res, 400, { ok: false, error: "bad-request", message: "\u8981\u7ED9 promptId\u3001promptIds \u6216 callId\u3002" });
            return;
          }
          sendJson(res, 200, { ok: true, runs: ids.map(snapshotOf) });
          return;
        }
        const promptId = url.searchParams.get("promptId") ?? "";
        if (promptId === "") {
          sendJson(res, 400, { ok: false, error: "bad-request", message: "\u8981\u7ED9 promptId\u3001promptIds \u6216 callId\u3002" });
          return;
        }
        sendJson(res, 200, { ok: true, ...snapshotOf(promptId) });
      }),
      // 环境自检：把"点了没反应"的四种原因一次性列清。
      // 只读 + `skipEnsure`：它不该顺手把服务拉起来（那会掩盖"服务没起"这个结论）。
      "/doctor": get(async (url, res) => {
        const refresh = url.searchParams.get("refresh") !== "0";
        if (driver !== void 0) {
          const report2 = await driver.nodes.doctor({
            refresh,
            ...hostContractErrors === void 0 ? {} : { hostContractErrors: hostContractErrors() }
          });
          sendJson(res, 200, {
            ok: true,
            report: report2,
            ...report2.hostContractErrors !== void 0 ? { hostContractErrors: report2.hostContractErrors } : {}
          });
          return;
        }
        let objectInfo = null;
        try {
          objectInfo = await client.objectInfo(refresh, { timeoutMs: 2e3, skipEnsure: true });
        } catch {
          objectInfo = null;
        }
        let workflowCount = 0;
        try {
          workflowCount = fs18.readdirSync(workflowDir).filter((name2) => name2.endsWith(".json") && !name2.endsWith(".meta.json") && !name2.endsWith(".schema.json")).length;
        } catch {
          workflowCount = 0;
        }
        const report = await runDoctor({
          baseUrl: () => supervisor.status().baseUrl,
          systemStats: () => client.systemStats({ timeoutMs: 2e3, skipEnsure: true }),
          objectInfo: async () => objectInfo,
          workflowCount: () => workflowCount,
          outputDir: defaultOutputDir,
          assertWritable: (dir) => assertWritable(dir),
          ...hostContractErrors === void 0 ? {} : { hostContractErrors }
        });
        sendJson(res, 200, {
          ok: true,
          report,
          ...report.hostContractErrors !== void 0 ? { hostContractErrors: report.hostContractErrors } : {}
        });
      }),
      // 潜空间预览帧：直接回图片字节，`<img src>` 可以直连。
      "/run-preview": get((url, res, req) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "\u8FD9\u6761\u53EA\u63A5\u53D7 GET\u3002" });
          return;
        }
        const promptId = url.searchParams.get("promptId") ?? "";
        if (promptId === "") {
          sendJson(res, 400, { ok: false, error: "bad-request", message: "\u8981\u7ED9 promptId\u3002" });
          return;
        }
        const frame = runs.preview?.(promptId);
        if (frame === void 0) {
          sendJson(res, 200, { ok: true, found: false, promptId });
          return;
        }
        res.writeHead(200, {
          "Content-Type": frame.mime,
          "Content-Length": frame.bytes.byteLength,
          "Cache-Control": "no-store"
        });
        res.end(Buffer.from(frame.bytes));
      }),
      "/run": post(createRunHandler({
        driver,
        client,
        workflowDir,
        settings,
        getSettings: currentSettings,
        assertWritable,
        defaultOutputDir,
        runs,
        ...sessionDir === void 0 ? {} : { sessionDir },
        ...logger === void 0 ? {} : { logger },
        ...toggles === void 0 ? {} : { toggles },
        ...index === void 0 ? {} : { index }
      })),
      // 以产物当时的参数重跑（可选把图当输入）：面板上"再用这张图跑一遍"
      "/rerun": post(createRerunHandler({
        driver,
        client,
        workflowDir,
        settings,
        getSettings: currentSettings,
        assertWritable,
        defaultOutputDir,
        runs,
        ...logger === void 0 ? {} : { logger },
        ...toggles === void 0 ? {} : { toggles },
        ...index === void 0 ? {} : { index }
      })),
      "/free": post(async (_url, res) => {
        try {
          if (driver !== void 0) await driver.runs.free();
          else await client.free();
          sendJson(res, 200, { ok: true });
        } catch (error) {
          sendJson(res, 200, { ok: false, message: error instanceof Error ? error.message : String(error) });
        }
      }),
      "/service": get((_url, res) => {
        if (driver !== void 0) {
          sendJson(res, 200, {
            ok: true,
            mode: driver.mode,
            capabilities: driver.capabilities,
            service: driver.nodes.status()
          });
          return;
        }
        handleServiceStatus(supervisor, _url, res);
      }),
      "/service/start": post((_url, res) => {
        if (driver !== void 0 && !driver.capabilities.localService) {
          sendJson(res, 200, {
            ok: false,
            error: "cloud-mode",
            message: "\u5F53\u524D\u5904\u4E8E\u4E91\u7AEF\u6A21\u5F0F\uFF0C\u65E0\u9700\u542F\u52A8\u672C\u673A ComfyUI\u3002",
            service: driver.nodes.status()
          });
          return;
        }
        handleServiceStart(supervisor, _url, res);
      }),
      "/service/stop": postOrDelete((_url, res) => {
        if (driver !== void 0 && !driver.capabilities.localService) {
          sendJson(res, 200, {
            ok: true,
            stopped: false,
            message: "\u5F53\u524D\u5904\u4E8E\u4E91\u7AEF\u6A21\u5F0F\uFF0C\u65E0\u672C\u673A ComfyUI \u8FDB\u7A0B\u53EF\u505C\u6B62\u3002",
            service: driver.nodes.status()
          });
          return;
        }
        handleServiceStop(supervisor, _url, res);
      }),
      "/service/discover": post(async (_url, res) => {
        if (driver?.nodes.discover !== void 0) {
          sendJson(res, 200, { ok: true, ...await driver.nodes.discover() });
          return;
        }
        await handleServiceDiscover(supervisor, _url, res);
      }),
      // 面板顶部控制条要的两样：显存（够不够）与活跃任务（卡住了没有）。
      "/service/stats": get(async (_url, res) => {
        let raw = null;
        try {
          raw = driver !== void 0 ? await driver.nodes.systemStats({ timeoutMs: 2e3, skipEnsure: true }) : await client.systemStats({ timeoutMs: 2e3, skipEnsure: true });
        } catch {
          raw = null;
        }
        const recent = driver !== void 0 ? driver.runs.list({ limit: 20 }) : runs.list({ limit: 20 });
        const active = recent.filter((row) => row.state === "running" || row.state === "queued").slice(0, 5);
        const status = driver !== void 0 ? driver.nodes.status() : supervisor.status();
        if (status.state === "external") {
          if (driver !== void 0) await driver.nodes.recheckExternal();
          else await supervisor.recheckExternal();
        }
        sendJson(res, 200, {
          ok: true,
          ...driver !== void 0 ? { mode: driver.mode, capabilities: driver.capabilities } : {},
          service: driver !== void 0 ? driver.nodes.status() : supervisor.status(),
          gpu: summarizeGpu(raw),
          active
        });
      }),
      // 中断当前任务（支持可选 body { promptId } 精准取消）：仅在确认成功后标为 cancelled、停掉后台 watcher 并记入中断表。
      "/interrupt": post(async (_url, res, req) => {
        try {
          const body = await readJsonBody(req).catch(() => ({}));
          const targetId = typeof body?.promptId === "string" ? body.promptId.trim() : "";
          const cancelledPatch = {
            state: "cancelled",
            finishedAt: Date.now(),
            queuePosition: void 0,
            progress: void 0,
            error: { code: "execution_interrupted", message: "\u4EFB\u52A1\u5DF2\u88AB\u7528\u6237\u624B\u52A8\u4E2D\u65AD\u3002" }
          };
          if (targetId !== "") {
            const ok = driver !== void 0 ? driver.runs.cancel !== void 0 ? await driver.runs.cancel(targetId) : await driver.runs.interrupt() : await client.interrupt();
            if (ok) {
              markInterrupted(targetId);
              if (driver !== void 0) {
                if (driver.runs.get(targetId)?.state !== "cancelled") driver.runs.recordUpdate(targetId, cancelledPatch);
              } else {
                runs.update(targetId, cancelledPatch);
              }
              stopWatcher(targetId, { cancelled: true });
            }
            sendJson(res, 200, ok ? { ok: true, promptId: targetId } : { ok: false, promptId: targetId, message: `\u4E2D\u65AD\u4EFB\u52A1 ${targetId} \u5931\u8D25\uFF1A\u8FDC\u7AEF\u62D2\u7EDD\u6216\u4EFB\u52A1\u5DF2\u7ED3\u675F\u3002` });
            return;
          }
          const sent = driver !== void 0 ? await driver.runs.interrupt() : await client.interrupt();
          if (sent) {
            if (driver === void 0) {
              const active = runs.list({ state: "running", limit: 20 });
              for (const row of active) {
                const pid = typeof row.promptId === "string" ? row.promptId : "";
                if (pid === "") continue;
                markInterrupted(pid);
                runs.update(pid, cancelledPatch);
                stopWatcher(pid, { cancelled: true });
              }
            } else {
              const active = driver.runs.list({ state: "running", limit: 200 });
              for (const row of active) {
                const pid = typeof row.promptId === "string" ? row.promptId : "";
                if (pid === "") continue;
                if (driver.capabilities.objectInfo && !(isPerTaskPrompt?.(pid) ?? false)) {
                  markInterrupted(pid);
                  driver.runs.recordUpdate(pid, cancelledPatch);
                  stopWatcher(pid, { cancelled: true });
                }
              }
              const cancelledRows = driver.runs.list({ state: "cancelled", limit: 200 });
              for (const row of cancelledRows) {
                const pid = typeof row.promptId === "string" ? row.promptId : "";
                if (pid === "") continue;
                markInterrupted(pid);
                stopWatcher(pid, { cancelled: true });
              }
            }
          }
          sendJson(res, 200, sent ? { ok: true } : { ok: false, message: "\u4E2D\u65AD\u8BF7\u6C42\u6CA1\u53D1\u51FA\u53BB\uFF1AComfyUI \u8FDE\u4E0D\u4E0A\u6216\u88AB\u62D2\u7EDD\u3002" });
        } catch (error) {
          sendJson(res, 200, { ok: false, message: error instanceof Error ? error.message : String(error) });
        }
      }),
      // 模板体检：与 `comfyui_workflow { audit: true }` 共用 shared/comfy/audit.ts。
      "/workflows/audit": get(async (url, res, req) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "\u4F53\u68C0\u53EA\u63A5\u53D7 GET\u3002" });
          return;
        }
        const refresh = url.searchParams.get("refresh") === "1";
        try {
          if (driver !== void 0) {
            sendJson(res, 200, await driver.workflows.audit({ refresh, timeoutMs: 5e3 }));
            return;
          }
          sendJson(res, 200, await auditWorkflows({
            workflowsDir: workflowDir,
            client: {
              objectInfo: (force = false) => client.objectInfo(force || refresh, { timeoutMs: 5e3, skipEnsure: true }),
              lastInfoWasCached: client.lastInfoWasCached
            }
          }, { refresh }));
        } catch (error) {
          sendJson(res, 200, { ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      })
    },
    list: async (url, res) => {
      const refresh = url.searchParams.get("refresh") === "1";
      let available = null;
      try {
        available = availableModels(await objectInfoFor(refresh, { timeoutMs: 2e3, skipEnsure: true }));
      } catch {
        available = null;
      }
      await handleWorkflowList(workflowDir, url, res, available);
    },
    detail: (id, res) => handleWorkflowDetail(workflowDir, id, res),
    update: (id, res, req) => handleWorkflowUpdate(workflowDir, id, res, req),
    detailIdOf: workflowIdFromPath,
    byId: async (url, res, req) => {
      const sub = url.pathname.slice(url.pathname.indexOf("/workflows"));
      const exportId = exportBundleIdFromPath(sub);
      if (exportId !== void 0) {
        if (req.method !== "GET" && req.method !== "HEAD") {
          sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "\u5BFC\u51FA\u5206\u4EAB\u5305\u53EA\u63A5\u53D7 GET\u3002" });
          return;
        }
        handleWorkflowBundleExport(workflowDir, exportId, res);
        return;
      }
      const id = workflowIdFromPath(sub);
      if (id === void 0) {
        sendJson(res, 404, { ok: false, error: "unknown-route", message: "\u7F3A\u5C11\u5DE5\u4F5C\u6D41 id\u3002" });
        return;
      }
      if (req.method === "GET" || req.method === "HEAD") {
        handleWorkflowDetail(workflowDir, id, res);
        return;
      }
      if (req.method === "POST") {
        await handleWorkflowUpdate(workflowDir, id, res, req);
        return;
      }
      if (req.method === "DELETE") {
        const removed = driver !== void 0 ? driver.workflows.remove(id) : removeWorkflow(workflowDir, id);
        if (fs18.existsSync(path16.join(workflowDir, `${id}.json`))) {
          sendJson(res, 500, {
            ok: false,
            error: "delete-failed",
            message: `\u5220\u4E0D\u6389 ${id}.json\uFF1A\u53EF\u80FD\u88AB\u5360\u7528\u6216\u6CA1\u6709\u6743\u9650\u3002`
          });
          return;
        }
        if (removed === false) {
          sendJson(res, 404, { ok: false, error: "no-workflow", message: `\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${id}` });
          return;
        }
        sendJson(res, 200, { ok: true, workflowId: id });
        return;
      }
      sendJson(res, 405, { ok: false, error: "method-not-allowed", message: "\u8FD9\u4E2A\u63A5\u53E3\u53EA\u63A5\u53D7 GET / POST / DELETE\u3002" });
    }
  };
}

// packages/dsh/src/host/compat/v02.ts
function tryResolveHostRootV02(ctx) {
  const candidate = ctx;
  try {
    const viaProperty = candidate.root;
    if (viaProperty !== void 0 && viaProperty !== null) return { value: viaProperty };
    return {};
  } catch (error) {
    return { error };
  }
}

// packages/dsh/src/host/compat/v03.ts
var HOST_ROOT_SYMBOL = Symbol.for("cordis.root");
function tryResolveHostRootV03(ctx) {
  const candidate = ctx;
  try {
    const viaSymbol = candidate[HOST_ROOT_SYMBOL];
    if (viaSymbol !== void 0 && viaSymbol !== null) return { value: viaSymbol };
    return {};
  } catch (error) {
    return { error };
  }
}

// packages/dsh/src/host/session.ts
import crypto6 from "node:crypto";

// packages/dsh/src/host/adapter.ts
function onHostDispose(ctx, label, cleanup) {
  if (typeof ctx.effect === "function") {
    ctx.effect(() => cleanup, label);
    return;
  }
  if (isTestContext(ctx)) return;
  throw new HostContractError({
    surface: "server",
    capability: "cordis.ctx",
    feature: "effect",
    expected: "function",
    actual: describeActual(ctx.effect)
  });
}
function mountHostRoutes(ctx, label, mountFn) {
  if (typeof ctx.effect === "function") {
    let mounted = false;
    ctx.effect(() => {
      mounted = true;
      return mountFn();
    }, label);
    if (mounted) return () => {
    };
    return mountFn();
  }
  if (isTestContext(ctx)) return mountFn();
  throw new HostContractError({
    surface: "server",
    capability: "cordis.ctx",
    feature: "effect",
    expected: "function",
    actual: describeActual(ctx.effect)
  });
}
var rootFallbackWarned = false;
function resolveHostRoot(ctx, warn, onContractError) {
  const v03 = tryResolveHostRootV03(ctx);
  if (v03.value !== void 0) return v03.value;
  const v02 = tryResolveHostRootV02(ctx);
  if (v02.value !== void 0) return v02.value;
  if (isTestContext(ctx)) return ctx;
  const candidate = ctx;
  const actualParts = [
    v03.error !== void 0 ? `symbol threw: ${v03.error instanceof Error ? v03.error.message : String(v03.error)}` : "symbol missing",
    v02.error !== void 0 ? `root threw: ${v02.error instanceof Error ? v02.error.message : String(v02.error)}` : `root=${describeActual(candidate.root)}`
  ];
  onContractError?.(new HostContractError({
    surface: "server",
    capability: "cordis.ctx",
    feature: "root",
    expected: 'Symbol.for("cordis.root") | ctx.root object',
    actual: actualParts.join("; ")
  }));
  if (!rootFallbackWarned) {
    rootFallbackWarned = true;
    const message = "[comfyui-workbench] \u53D6\u4E0D\u5230 cordis \u6839\u4E0A\u4E0B\u6587\uFF08symbol \u4E0E ctx.root \u90FD\u4E0D\u53EF\u7528\uFF09\uFF0C\u5171\u4EAB\u8FD0\u884C\u65F6\u5C06\u9000\u56DE\u5404 entry \u81EA\u8EAB\uFF1A\u8DE8\u7EC4\u4EF6\u8DEF\u7531\u4E0E\u5DE5\u5177\u53EF\u80FD\u4E92\u76F8\u770B\u4E0D\u89C1\u3002";
    if (warn !== void 0) warn(message);
    else console.warn(message);
  }
  return ctx;
}
function resolveLogger(ctx, scope) {
  const direct = ctx.logger;
  if (typeof direct === "function") {
    try {
      const scoped = direct(scope);
      if (scoped !== null && typeof scoped === "object") return scoped;
    } catch {
    }
  }
  if (direct !== null && typeof direct === "object") return direct;
  const viaGet = ctx.get?.("logger");
  if (viaGet !== null && typeof viaGet === "object") return viaGet;
  return void 0;
}

// packages/dsh/src/runtime.ts
import path47 from "node:path";

// packages/core/src/authz/authorize.ts
import path18 from "node:path";

// packages/core/src/authz/legacy-paths.ts
import fs19 from "node:fs";
import path17 from "node:path";
function comfyImageOutputDir() {
  const file = path17.join(homeDir(), ".dsh-comfyui-image", "config.json");
  try {
    const parsed = JSON.parse(fs19.readFileSync(file, "utf8"));
    const dir = parsed !== null && typeof parsed === "object" ? parsed.outputDir : void 0;
    return typeof dir === "string" && dir.trim() !== "" ? dir : void 0;
  } catch {
    return void 0;
  }
}

// packages/core/src/authz/authorize.ts
function isAuthorized(target, roots) {
  if (typeof target !== "string" || target.trim() === "") return false;
  if (target.includes("\0")) return false;
  const abs = foldPathCase(canonical(target));
  return roots.some((root) => {
    const base = foldPathCase(canonical(root.path));
    return abs === base || abs.startsWith(base.endsWith(path18.sep) ? base : base + path18.sep);
  });
}

// packages/core/src/authz/roots.ts
import fs20 from "node:fs";
import path19 from "node:path";
var rootsCache = { at: 0, key: "", value: [] };
function rootsOf(settings, hostDirs) {
  const assetRoots = settings.assetRoots ?? [];
  const excludeRoots = settings.excludeRoots ?? [];
  const auto = {
    cwd: settings.autoRoots?.cwd !== false,
    workspaces: settings.autoRoots?.workspaces !== false,
    comfyOutput: settings.autoRoots?.comfyOutput !== false
  };
  const cacheKey = JSON.stringify([
    settings.roots,
    settings.outputDir ?? "",
    settings.resolvedOutputDir ?? "",
    settings.uploadsDir ?? "",
    assetRoots,
    excludeRoots,
    auto,
    hostDirs?.defaultDir ?? "",
    hostDirs?.workspaces ?? []
  ]);
  const now = Date.now();
  if (rootsCache.key === cacheKey && now - rootsCache.at < 2e3) return rootsCache.value;
  const candidates = [];
  for (const item of settings.roots) candidates.push({ path: item, kind: "custom" });
  if (auto.workspaces && hostDirs !== void 0) {
    if (typeof hostDirs.defaultDir === "string" && hostDirs.defaultDir !== "") {
      candidates.push({ path: hostDirs.defaultDir, kind: "workspace" });
    }
    for (const p of hostDirs.workspaces ?? []) {
      if (typeof p === "string" && p !== "") candidates.push({ path: p, kind: "workspace" });
    }
  }
  if (auto.comfyOutput) {
    const outputDir = comfyImageOutputDir();
    if (outputDir !== void 0) candidates.push({ path: outputDir, kind: "output" });
  }
  if (auto.cwd) {
    candidates.push({ path: process.cwd(), kind: "cwd" });
  }
  candidates.push({
    path: settings.uploadsDir ?? path19.join(pluginDataDir(), "uploads"),
    kind: "upload"
  });
  if (typeof settings.resolvedOutputDir === "string" && settings.resolvedOutputDir !== "") {
    candidates.push({ path: settings.resolvedOutputDir, kind: "output" });
  }
  candidates.push({ path: path19.join(pluginDataDir(), "outputs"), kind: "output" });
  candidates.push({ path: path19.join(pluginDataDir(), "output"), kind: "output" });
  if (typeof settings.outputDir === "string" && settings.outputDir !== "") {
    candidates.push({ path: settings.outputDir, kind: "output" });
  }
  for (const extra of assetRoots) candidates.push({ path: extra, kind: "custom" });
  const seen = /* @__PURE__ */ new Set();
  const roots = [];
  for (const candidate of candidates) {
    const abs = canonical(candidate.path);
    if (isExcludedPath(abs, excludeRoots)) continue;
    const key = foldPathCase(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    let exists = false;
    try {
      exists = fs20.statSync(abs).isDirectory();
    } catch {
      exists = false;
    }
    if (!exists) continue;
    roots.push({ path: abs, label: path19.basename(abs) || abs, kind: candidate.kind });
  }
  rootsCache = { at: now, key: cacheKey, value: roots };
  return roots;
}

// packages/core/src/materials/types.ts
var MATERIAL_ROLES = [
  "character",
  "pose",
  "costume",
  "style",
  "detail",
  "scene",
  "prompt",
  "other"
];
var VALID_PACK_ID = /^[a-z0-9][a-z0-9_-]{0,48}$/;
function formatRef(packId, id) {
  return `${packId}:${id}`;
}
function parseRef(ref) {
  const trimmed = ref.trim();
  const idx = trimmed.indexOf(":");
  if (idx <= 0 || idx === trimmed.length - 1) return void 0;
  const packId = trimmed.slice(0, idx);
  const id = trimmed.slice(idx + 1);
  if (!VALID_PACK_ID.test(packId)) return void 0;
  if (id === "" || id.includes("..") || id.includes("/") || id.includes("\\")) return void 0;
  return { packId, id };
}

// packages/core/src/materials/image-cache.ts
import fs21 from "node:fs";
import path20 from "node:path";
var DISK_LIMIT_BYTES = 256 * 1024 * 1024;

// packages/core/src/materials/pack-index.ts
import fs22 from "node:fs";
import path21 from "node:path";

// packages/core/src/materials/registry.ts
var MATERIAL_PACK_SCHEMA_VERSION = "cwb-material-pack/v1";
function materialPackV1Schema() {
  return {
    schema: MATERIAL_PACK_SCHEMA_VERSION,
    roles: [...MATERIAL_ROLES],
    constraints: {
      packId: "^[a-z0-9][a-z0-9_-]{0,48}$",
      entryId: "^[a-zA-Z0-9_-]{1,64}$",
      slot: "^[a-zA-Z0-9_-]{1,40}$",
      maxImageBytes: 16 * 1024 * 1024,
      imageFormats: ["image/png", "image/jpeg", "image/webp"],
      zipLayout: ["pack.json", "images/<entryId>/<slot>.<png|jpg|webp>"]
    },
    entryFields: {
      required: ["role", "name"],
      optional: ["id", "en", "subtitle", "description", "taxonomy", "tags", "prompt", "negativePrompt", "adult", "media"],
      mediaItem: {
        slot: "string (e.g. main | turnaround | outfit | expression)",
        label: "string",
        thumb: "relative path (images/<entryId>/<slot>.png)",
        full: "relative path (images/<entryId>/<slot>.png)",
        crop: 'rect({ kind:"rect", x, y, w, h, sheetW, sheetH }) | grid({ kind:"grid", col, row, cols, rows })'
      }
    },
    collectionFields: {
      required: ["name", "refs"],
      optional: ["id", "description", "palette", "prompt"]
    },
    minimalExample: {
      schema: MATERIAL_PACK_SCHEMA_VERSION,
      id: "my-custom-pack",
      name: "\u793A\u4F8B\u81EA\u5B9A\u4E49\u5305",
      version: "1",
      kind: "local",
      defaultRole: "character",
      entries: [
        {
          id: "oc_example",
          role: "character",
          name: "\u793A\u4F8B\u89D2\u8272",
          taxonomy: ["\u539F\u521BOC", "\u89D2\u8272\u8BBE\u5B9A"],
          tags: ["short hair", "school uniform"],
          prompt: "1girl, short silver hair, amber eyes, blazer",
          media: [
            { slot: "turnaround", label: "\u4E09\u89C6\u56FE", thumb: "images/oc_example/turnaround.png", full: "images/oc_example/turnaround.png" }
          ]
        }
      ],
      collections: [
        {
          id: "col_example",
          name: "\u793A\u4F8B\u5957\u88C5",
          refs: ["personal:oc_example"],
          prompt: "1girl, short silver hair, school uniform"
        }
      ]
    }
  };
}
var DEFAULT_LIMIT = 40;
var MAX_LIMIT = 100;
var PACK_ORDER = ["personal", "atlas", "costumes-real", "costumes-anime", "poses", "characters"];
function packRank(id) {
  const idx = PACK_ORDER.indexOf(id);
  return idx >= 0 ? idx : PACK_ORDER.length;
}
function scoreMaterialMatch(entry, terms) {
  if (terms.length === 0) return 0;
  const idLower = entry.id.toLowerCase();
  const nameLower = entry.name.toLowerCase();
  const enLower = (entry.en ?? "").toLowerCase();
  const midLower = [...entry.taxonomy, ...entry.tags, entry.prompt ?? ""].join(" ").toLowerCase();
  const tailLower = `${entry.subtitle ?? ""} ${entry.description ?? ""}`.toLowerCase();
  let score = 0;
  const full = terms.join(" ");
  if (terms.length > 1 && (idLower === full || nameLower === full || enLower === full)) {
    score += 100;
  }
  for (const term of terms) {
    if (term === "") continue;
    if (idLower === term || nameLower === term || enLower === term) {
      score += 100;
    } else if (nameLower.includes(term) || enLower.includes(term)) {
      score += 40;
    } else if (midLower.includes(term)) {
      score += 18;
    } else if (tailLower.includes(term)) {
      score += 6;
    }
  }
  return score;
}
function fetchPackWindow(provider, rest, target) {
  const first = provider.search({ ...rest, offset: 0, limit: Math.min(MAX_LIMIT, Math.max(1, target)) });
  if (first.total === 0) return { total: 0, items: [] };
  const items = [...first.items];
  while (items.length < target && items.length < first.total) {
    const more = provider.search({
      ...rest,
      offset: items.length,
      limit: Math.min(MAX_LIMIT, target - items.length)
    });
    if (more.items.length === 0) break;
    items.push(...more.items);
  }
  return { total: first.total, items };
}
function createMaterialRegistry() {
  const packs = /* @__PURE__ */ new Map();
  const orderedProviders = () => [...packs.values()].sort((a, b) => packRank(a.id) - packRank(b.id) || a.id.localeCompare(b.id));
  const getEntry = (ref) => {
    const parsed = parseRef(ref);
    if (parsed === void 0) return void 0;
    const provider = packs.get(parsed.packId);
    if (provider === void 0) return void 0;
    const entry = provider.get(parsed.id);
    if (entry === void 0) return void 0;
    const manifest = provider.manifest();
    return {
      ...entry,
      packId: manifest.id,
      packName: manifest.name,
      ref: formatRef(manifest.id, entry.id)
    };
  };
  return {
    register: (provider) => {
      packs.set(provider.id, provider);
      return () => {
        if (packs.get(provider.id) === provider) packs.delete(provider.id);
      };
    },
    listPacks: () => orderedProviders().map((provider) => provider.manifest()),
    getPack: (packId) => packs.get(packId),
    search: (options) => {
      const packId = (options.pack ?? "").trim();
      const limit = Math.min(Math.max(Number(options.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT);
      const offset = Math.max(Number(options.offset ?? 0) || 0, 0);
      if (packId !== "" && packId !== "all") {
        const provider = packs.get(packId);
        if (provider === void 0) return { items: [], total: 0 };
        const { pack: _ignored2, ...rest2 } = options;
        return provider.search({ ...rest2, limit, offset });
      }
      const countsByPack = {};
      let total = 0;
      const { pack: _ignored, ...rest } = options;
      const needUpTo = offset + limit;
      const terms = (options.query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (terms.length > 0) {
        const ranked = [];
        const providers = orderedProviders();
        for (let pIdx = 0; pIdx < providers.length; pIdx += 1) {
          const provider = providers[pIdx];
          const win = fetchPackWindow(provider, rest, needUpTo);
          if (win.total === 0) continue;
          countsByPack[provider.id] = win.total;
          total += win.total;
          const scoreCounts = /* @__PURE__ */ new Map();
          for (const hit of win.items) {
            const score = scoreMaterialMatch(hit, terms);
            const seen = scoreCounts.get(score) ?? 0;
            scoreCounts.set(score, seen + 1);
            ranked.push({ hit, score, sameScoreIdx: seen, pRank: pIdx });
          }
        }
        ranked.sort((a, b) => b.score - a.score || a.sameScoreIdx - b.sameScoreIdx || a.pRank - b.pRank);
        return {
          items: ranked.slice(offset, offset + limit).map((r) => r.hit),
          total,
          countsByPack
        };
      }
      const allHits = [];
      for (const provider of orderedProviders()) {
        const remainingNeed = Math.max(0, needUpTo - allHits.length);
        const res = provider.search({
          ...rest,
          offset: 0,
          limit: remainingNeed > 0 ? Math.min(MAX_LIMIT, remainingNeed) : 1
        });
        if (res.total > 0) {
          countsByPack[provider.id] = res.total;
          total += res.total;
          if (remainingNeed > 0) {
            allHits.push(...res.items);
            let fetched = res.items.length;
            while (allHits.length < needUpTo && fetched < res.total) {
              const more = provider.search({
                ...rest,
                offset: fetched,
                limit: Math.min(MAX_LIMIT, needUpTo - allHits.length)
              });
              if (more.items.length === 0) break;
              allHits.push(...more.items);
              fetched += more.items.length;
            }
          }
        }
      }
      return {
        items: allHits.slice(offset, offset + limit),
        total,
        countsByPack
      };
    },
    getEntry,
    listCollections: (options = {}) => {
      const packId = (options.pack ?? "").trim();
      const query = options.query ?? "";
      const limit = Math.min(Math.max(Number(options.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT);
      const offset = Math.max(Number(options.offset ?? 0) || 0, 0);
      const targets = packId !== "" && packId !== "all" ? packs.has(packId) ? [packs.get(packId)] : [] : orderedProviders();
      const all = [];
      for (const provider of targets) {
        if (provider.collections === void 0) continue;
        const manifest = provider.manifest();
        for (const col of provider.collections(query)) {
          all.push({
            ...col,
            packId: manifest.id,
            packName: manifest.name,
            ref: formatRef(manifest.id, col.id)
          });
        }
      }
      return {
        total: all.length,
        items: all.slice(offset, offset + limit)
      };
    },
    fetchImage: async (ref, slot, size) => {
      const parsed = parseRef(ref);
      if (parsed === void 0) throw new Error(`\u65E0\u6548\u7684\u7D20\u6750\u5F15\u7528\uFF1A${ref}`);
      const provider = packs.get(parsed.packId);
      if (provider === void 0) throw new Error(`\u7D20\u6750\u5E93\u672A\u542F\u7528\u6216\u4E0D\u5B58\u5728\uFF1A${parsed.packId}`);
      return provider.fetchImage(parsed.id, slot, size);
    },
    materialize: async (ref, slot, size, uploadsDir) => {
      const parsed = parseRef(ref);
      if (parsed === void 0) throw new Error(`\u65E0\u6548\u7684\u7D20\u6750\u5F15\u7528\uFF1A${ref}`);
      const provider = packs.get(parsed.packId);
      if (provider === void 0) throw new Error(`\u7D20\u6750\u5E93\u672A\u542F\u7528\u6216\u4E0D\u5B58\u5728\uFF1A${parsed.packId}`);
      const entry = getEntry(ref);
      if (entry === void 0) throw new Error(`\u627E\u4E0D\u5230\u7D20\u6750\uFF1A${ref}`);
      const out = await provider.materialize(parsed.id, slot, size, uploadsDir);
      return { ...out, entry };
    }
  };
}

// packages/core/src/materials/pack-index.ts
var LOCAL_MAX_IMAGE_BYTES = 16 * 1024 * 1024;

// packages/core/src/materials/crop.ts
import { execFile } from "node:child_process";
import fs23 from "node:fs";
import os from "node:os";
import path22 from "node:path";
var PY_CROP_SCRIPT = [
  "import sys, json",
  "from PIL import Image",
  "src, dst, spec_raw = sys.argv[1], sys.argv[2], sys.argv[3]",
  "spec = json.loads(spec_raw)",
  "im = Image.open(src)",
  "sw, sh = im.size",
  'if spec["kind"] == "rect":',
  '  sx = sw / spec["sheetW"] if spec["sheetW"] > 0 else 1.0',
  '  sy = sh / spec["sheetH"] if spec["sheetH"] > 0 else 1.0',
  '  rx, ry, rw, rh = spec["x"] * sx, spec["y"] * sy, spec["w"] * sx, spec["h"] * sy',
  "else:",
  '  cols = max(1, spec["cols"]); rows = max(1, spec["rows"])',
  "  cw, ch = sw / cols, sh / rows",
  '  rx, ry, rw, rh = spec["col"] * cw, spec["row"] * ch, cw, ch',
  "x = min(sw - 1, max(0, round(rx)))",
  "y = min(sh - 1, max(0, round(ry)))",
  "w = min(sw - x, max(1, round(rw)))",
  "h = min(sh - y, max(1, round(rh)))",
  'im.crop((x, y, x + w, y + h)).convert("RGBA").save(dst, "PNG")'
].join("\n");

// packages/core/src/materials/atlas-pack.ts
import fs24 from "node:fs";
import path23 from "node:path";

// packages/core/src/materials/personal-store.ts
import crypto7 from "node:crypto";
import fs25 from "node:fs";
import path24 from "node:path";
var MAX_IMAGE_BYTES = 16 * 1024 * 1024;

// packages/core/src/materials/poses/catalog.ts
import fs26 from "node:fs";
import path25 from "node:path";

// packages/core/src/materials/poses/adapter.ts
import path26 from "node:path";

// packages/core/src/materials/costumes/catalog.ts
import fs27 from "node:fs";
import path27 from "node:path";

// packages/core/src/materials/costumes/adapter.ts
import path28 from "node:path";

// packages/core/src/materials/characters/catalog.ts
import fs28 from "node:fs";
import path29 from "node:path";

// packages/core/src/materials/characters/adapter.ts
import path30 from "node:path";

// packages/core/src/materials/tags/api.ts
import fs31 from "node:fs";

// packages/core/src/materials/danbooru/groups.ts
import fs30 from "node:fs";
import path32 from "node:path";

// packages/core/src/materials/danbooru/store.ts
import fs29 from "node:fs";
import path31 from "node:path";

// packages/core/src/materials/danbooru/upstream.ts
import path33 from "node:path";

// packages/core/src/materials/danbooru/api.ts
var MIRRORS = ["https://danbooru.donmai.us", "https://safebooru.donmai.us"];
var mirrors = [...MIRRORS];

// packages/core/src/materials/danbooru/sync.ts
import fs32 from "node:fs";

// packages/dsh/src/host/workspace.ts
import fs33 from "node:fs";
import path34 from "node:path";
function looksInternal(dir) {
  const norm = dir.replace(/\\/g, "/").toLowerCase();
  return !fs33.existsSync(dir) || norm.includes("/.dsh/profiles/") || norm.includes("/.dsh/plugins/") || norm.includes("/node_modules/") || norm.endsWith("/.dsh");
}
function cwdCandidate() {
  const cwd = process.cwd();
  if (cwd === "" || looksInternal(cwd)) return void 0;
  return cwd;
}
function probeWorkspace(ctx, onContractError) {
  const cwd = process.cwd();
  const probe2 = {
    env: typeof process.env.DSH_WORKSPACE === "string" && process.env.DSH_WORKSPACE.trim() !== "" ? process.env.DSH_WORKSPACE : null,
    cwd,
    cwdInternal: looksInternal(cwd),
    workingDirectory: null,
    serviceCount: 0,
    serviceKeys: []
  };
  for (const name2 of ["workspaceRegistry", "workspace", "workspaces", "workspaceStore"]) {
    try {
      if (typeof ctx.get?.(name2) !== "undefined") probe2.serviceKeys.push(name2);
    } catch {
    }
  }
  const explicit = process.env.DSH_WORKSPACE;
  if (typeof explicit === "string" && explicit.trim() !== "") {
    try {
      const wd = ctx.get?.("workingDirectory");
      if (typeof wd?.defaultDirectory === "string") probe2.workingDirectory = wd.defaultDirectory;
    } catch {
    }
    return { guess: { dir: path34.resolve(explicit.trim()), source: "env" }, probe: probe2 };
  }
  try {
    const wdRaw = ctx.get?.("workingDirectory");
    if (wdRaw !== void 0 && wdRaw !== null) {
      if (typeof wdRaw !== "object") {
        onContractError?.(new HostContractError({
          surface: "server",
          capability: "workingDirectory",
          feature: "service",
          expected: "object({ defaultDirectory?: string, get?: fn })",
          actual: describeActual(wdRaw)
        }));
      } else {
        const wd = wdRaw;
        const dir = wd.defaultDirectory;
        if (dir !== void 0 && dir !== null && typeof dir !== "string") {
          onContractError?.(new HostContractError({
            surface: "server",
            capability: "workingDirectory",
            feature: "defaultDirectory",
            expected: "string | undefined",
            actual: describeActual(dir)
          }));
        } else if (dir === void 0 && typeof wd.get !== "function") {
          onContractError?.(new HostContractError({
            surface: "server",
            capability: "workingDirectory",
            feature: "defaultDirectory",
            expected: "defaultDirectory property or get()",
            actual: describeActual(wdRaw)
          }));
        }
        if (typeof dir === "string" && dir !== "") probe2.workingDirectory = dir;
        if (typeof dir === "string" && dir !== "" && !looksInternal(dir)) {
          return { guess: { dir: path34.resolve(dir), source: "workingDirectory" }, probe: probe2 };
        }
      }
    }
  } catch (error) {
    onContractError?.(new HostContractError({
      surface: "server",
      capability: "workingDirectory",
      feature: "get",
      expected: "workingDirectory service | undefined",
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`
    }));
  }
  let paths = [];
  try {
    const service = ctx.get?.("workspaceRegistry");
    if (service !== void 0 && service !== null) {
      if (typeof service.list !== "function") {
        onContractError?.(new HostContractError({
          surface: "server",
          capability: "workspaceRegistry",
          feature: "list",
          expected: "function",
          actual: describeActual(typeof service === "object" ? service.list ?? service : service)
        }));
      } else {
        const raw = service.list();
        if (!Array.isArray(raw)) {
          onContractError?.(new HostContractError({
            surface: "server",
            capability: "workspaceRegistry",
            feature: "list()",
            expected: "Array<{ path: string }>",
            actual: describeActual(raw)
          }));
        } else {
          paths = raw.map((item) => item !== null && typeof item === "object" ? item.path : void 0).filter((item) => typeof item === "string" && item !== "");
        }
      }
    }
  } catch (error) {
    onContractError?.(new HostContractError({
      surface: "server",
      capability: "workspaceRegistry",
      feature: "list",
      expected: "workspaceRegistry service | undefined",
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`
    }));
    paths = [];
  }
  probe2.serviceCount = paths.length;
  if (paths.length > 0) {
    const norm = (value) => foldPathCase(value.replace(/\\/g, "/").replace(/\/+$/, ""));
    const cwdNorm = norm(cwd);
    const related = paths.map((item) => ({ item, target: norm(item) })).filter(({ target }) => cwdNorm === target || cwdNorm.startsWith(`${target}/`)).sort((a, b) => b.target.length - a.target.length)[0]?.item;
    return { guess: { dir: related ?? paths[0], source: "service" }, probe: probe2 };
  }
  const candidate = cwdCandidate();
  const guess = candidate === void 0 ? void 0 : { dir: candidate, source: "cwd" };
  return { guess, probe: probe2 };
}
function sessionWorkspaceDir(ctx, agent, onContractError) {
  if (agent === null || typeof agent !== "object") return void 0;
  const holder = agent;
  const session = holder.session ?? holder.sessionId ?? holder.id;
  if (session === void 0 || session === null) return void 0;
  let service;
  try {
    service = ctx.get?.("workingDirectory");
  } catch (error) {
    onContractError?.(new HostContractError({
      surface: "server",
      capability: "workingDirectory",
      feature: "get",
      expected: "workingDirectory service | undefined",
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`
    }));
    return void 0;
  }
  if (service === null || service === void 0) return void 0;
  if (typeof service !== "object") {
    onContractError?.(new HostContractError({
      surface: "server",
      capability: "workingDirectory",
      feature: "service",
      expected: "object({ get: fn })",
      actual: describeActual(service)
    }));
    return void 0;
  }
  const getter = service.get;
  if (typeof getter !== "function") {
    onContractError?.(new HostContractError({
      surface: "server",
      capability: "workingDirectory",
      feature: "get()",
      expected: "function",
      actual: describeActual(getter)
    }));
    return void 0;
  }
  let result;
  try {
    result = getter.call(service, session);
  } catch {
    return void 0;
  }
  if (typeof result === "string") {
    return result !== "" && !looksInternal(result) ? path34.resolve(result) : void 0;
  }
  if (result !== null && typeof result === "object") {
    const candidate = result.path ?? result.directory;
    if (typeof candidate === "string" && candidate !== "" && !looksInternal(candidate)) return path34.resolve(candidate);
  }
  return void 0;
}
function resolveOutputDir2(configured, guess, dataDir) {
  if (configured !== null) return { dir: configured, source: "config" };
  if (guess !== void 0) {
    return { dir: path34.join(guess.dir, "comfyui-output"), source: guess.source };
  }
  return { dir: path34.join(dataDir, "outputs"), source: "data" };
}
function collectHostRootDirs(ctx, onContractError) {
  let defaultDir;
  try {
    const wd = ctx.get?.("workingDirectory");
    if (wd !== void 0 && wd !== null) {
      const dir = wd.defaultDirectory;
      if (typeof dir === "string" && dir !== "") defaultDir = dir;
      else if (dir !== void 0 && dir !== null) {
        onContractError?.(new HostContractError({
          surface: "server",
          capability: "workingDirectory",
          feature: "defaultDirectory",
          expected: "string | undefined",
          actual: describeActual(dir)
        }));
      }
    }
  } catch {
  }
  const workspaces = [];
  try {
    const registry = ctx.get?.("workspaceRegistry");
    if (registry !== void 0 && registry !== null) {
      if (typeof registry.list !== "function") {
        onContractError?.(new HostContractError({
          surface: "server",
          capability: "workspaceRegistry",
          feature: "list",
          expected: "function",
          actual: describeActual(typeof registry === "object" ? registry.list ?? registry : registry)
        }));
      } else {
        const list = registry.list();
        if (Array.isArray(list)) {
          for (const workspace of list) {
            const p = workspace !== null && typeof workspace === "object" ? workspace.path : void 0;
            if (typeof p === "string" && p !== "") workspaces.push(p);
          }
        }
      }
    }
  } catch {
  }
  return {
    ...defaultDir === void 0 ? {} : { defaultDir },
    ...workspaces.length === 0 ? {} : { workspaces }
  };
}

// packages/core/src/driver/shared-ops.ts
import fs34 from "node:fs";
import path35 from "node:path";
function mergeAuthorizedRoots(settings, outputDir, resolveHostDirs, extraRoots) {
  const base = rootsOf({ ...settings, resolvedOutputDir: outputDir }, resolveHostDirs?.());
  if (extraRoots === void 0 || extraRoots.length === 0) return base;
  const seen = new Set(base.map((r) => foldPathCase(r.path)));
  const merged = [...base];
  for (const dir of extraRoots) {
    if (dir === "" || isExcludedPath(dir, settings.excludeRoots)) continue;
    const key = foldPathCase(dir);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ path: dir, label: "session-output", kind: "workspace" });
  }
  return merged;
}
function readWorkflowCount(workflowsDir2) {
  try {
    return fs34.readdirSync(workflowsDir2).filter((name2) => name2.endsWith(".json") && !name2.endsWith(".meta.json") && !name2.endsWith(".schema.json")).length;
  } catch {
    return 0;
  }
}
function createWorkflowOps(options) {
  const { workflowsDir: workflowsDir2, getObjectInfo, lastInfoWasCached, logger } = options;
  const allowObjectInfo = options.allowObjectInfo !== false;
  return {
    list: async (opts) => {
      const listed = listEntries(workflowsDir2);
      if (!allowObjectInfo) return { ...listed, available: null };
      let available = null;
      try {
        const info = await getObjectInfo(opts?.refresh === true, {
          timeoutMs: opts?.timeoutMs ?? 2e3,
          skipEnsure: true
        });
        if (info !== void 0) available = availableModels(info);
      } catch {
        available = null;
      }
      return { ...listed, available };
    },
    get: (workflowId) => readEntry(workflowsDir2, workflowId),
    inspect: async (workflowId, opts) => {
      const entry = readEntry(workflowsDir2, workflowId);
      if (entry === void 0) return void 0;
      let surface = entry.surface;
      let missingNodes = [];
      let absentModels = [];
      let suggested = [];
      if (allowObjectInfo) {
        try {
          const explicitRefresh = opts?.refresh === true;
          const checkWith = (info2) => {
            const known = new Set(Object.keys(info2));
            if (known.size === 0) return;
            surface = enrichSurfaceWithObjectInfo(entry.surface, info2, entry.workflow);
            missingNodes = [
              ...new Set(
                Object.values(entry.workflow).map((node) => String(node.class_type ?? "")).filter((name2) => name2 !== "" && !known.has(name2))
              )
            ];
            const available = availableModels(info2);
            absentModels = missingModels(surface.models, available);
            if (absentModels.length > 0) {
              const primary = surface.models.find((m) => m.primary === true) ?? surface.models[0];
              suggested = suggestModels(available, primary?.kind ?? "checkpoint");
            } else {
              suggested = [];
            }
          };
          const info = await getObjectInfo(explicitRefresh);
          if (info !== void 0) checkWith(info);
          if (!explicitRefresh && lastInfoWasCached?.() === true && (missingNodes.length > 0 || absentModels.length > 0)) {
            const fresh = await getObjectInfo(true);
            if (fresh !== void 0) checkWith(fresh);
          }
        } catch (error) {
          logger?.warn?.(`[driver.workflows.inspect] \u9884\u68C0\u8DF3\u8FC7\uFF1A${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const schemaStale = entry.schema?.workflowHash !== void 0 && entry.schema.workflowHash !== surface.workflowHash;
      return {
        entry,
        surface,
        missingNodes,
        missingModels: absentModels,
        suggestModels: suggested,
        schemaStale
      };
    },
    importValue: async (value, opts = {}) => {
      const format = detectFormat(value);
      let info;
      if (allowObjectInfo && opts.fetchObjectInfo !== false) {
        try {
          info = await getObjectInfo(false, { timeoutMs: 3e3, skipEnsure: true });
        } catch {
          info = void 0;
        }
      }
      const result = importWorkflowValue(workflowsDir2, value, opts.name ?? "workflow", {
        ...opts.overwrite === void 0 ? {} : { overwrite: opts.overwrite },
        ...info === void 0 ? {} : { objectInfo: info }
      });
      return {
        workflowId: result.id,
        overwritten: result.replaced,
        convertedFromUi: format === "ui"
      };
    },
    updateMeta: (workflowId, patch, opts) => {
      const entry = readEntry(workflowsDir2, workflowId);
      if (entry === void 0) throw new Error(`\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${workflowId}`);
      const next = {
        ...entry.meta ?? {},
        ...patch,
        ...opts?.updatedBy === void 0 ? {} : { updatedBy: opts.updatedBy }
      };
      writeMeta(workflowsDir2, workflowId, next);
      return next;
    },
    updateSchema: (workflowId, schema, expectHash) => {
      const entry = readEntry(workflowsDir2, workflowId);
      if (entry === void 0) throw new Error(`\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${workflowId}`);
      if (expectHash !== entry.surface.workflowHash) {
        throw new Error(`hash_mismatch: \u671F\u671B ${entry.surface.workflowHash}\uFF0C\u6536\u5230 ${expectHash}`);
      }
      const nextSchema = { ...entry.schema ?? {}, ...schema, workflowHash: entry.surface.workflowHash };
      writeSchema(workflowsDir2, workflowId, nextSchema);
      return { schema: nextSchema, workflowHash: entry.surface.workflowHash };
    },
    updateWorkflow: (workflowId, workflow, expectHash) => {
      const entry = readEntry(workflowsDir2, workflowId);
      if (entry === void 0) throw new Error(`\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${workflowId}`);
      if (expectHash !== entry.surface.workflowHash) {
        throw new Error(`hash_mismatch: \u671F\u671B ${entry.surface.workflowHash}\uFF0C\u6536\u5230 ${expectHash}`);
      }
      writeWorkflow(workflowsDir2, workflowId, workflow);
      return { workflowHash: hashWorkflow(workflow) };
    },
    updateSkill: (workflowId, skill, opts) => {
      const entry = readEntry(workflowsDir2, workflowId);
      if (entry === void 0) throw new Error(`\u6CA1\u6709\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF1A${workflowId}`);
      const written = writeWorkflowSkill(workflowsDir2, workflowId, skill, opts);
      return {
        skillHash: written.skillHash,
        skillAck: written.skillAck,
        bytes: written.bytes,
        overSoftLimit: written.overSoftLimit
      };
    },
    exportBundle: (workflowId) => exportWorkflowBundle(workflowsDir2, workflowId),
    importBundle: async (buffer, opts = {}) => {
      const parsed = parseWorkflowBundle(buffer);
      if (opts.preview === true) {
        let info;
        if (allowObjectInfo) {
          try {
            info = await getObjectInfo(false, { timeoutMs: 3e3, skipEnsure: true });
          } catch {
            info = void 0;
          }
        }
        const knownNodes = info === void 0 ? null : new Set(Object.keys(info));
        const available = info === void 0 ? null : availableModels(info);
        return previewWorkflowBundle(parsed, { knownNodes, availableModels: available, missingModels, suggestModels });
      }
      return commitWorkflowBundle(workflowsDir2, parsed, {
        ...typeof opts.workflowId === "string" ? { workflowId: opts.workflowId } : {},
        ...opts.overwrite === true ? { overwrite: true } : {},
        ...opts.modelMap !== null && typeof opts.modelMap === "object" && !Array.isArray(opts.modelMap) ? { modelMap: opts.modelMap } : {}
      });
    },
    remove: (workflowId) => removeWorkflow(workflowsDir2, workflowId),
    audit: async (opts) => {
      if (!allowObjectInfo) {
        const listed = listEntries(workflowsDir2);
        const enabled = listed.entries.filter((e) => e.surface.enabled);
        return {
          ok: true,
          mode: "cloud-node-override",
          total: enabled.length,
          healthy: enabled.length,
          disabledCount: listed.entries.length - enabled.length,
          dead: [],
          degraded: [],
          skippedFiles: listed.broken,
          note: "\u5F53\u524D\u4E91\u7AEF\u9A71\u52A8\u4E0D\u652F\u6301 /object_info \u8282\u70B9\u9884\u68C0\uFF1B\u4EC5\u6838\u9A8C\u672C\u5730\u6A21\u677F\u683C\u5F0F\u4E0E\u4E91\u7AEF\u53D8\u91CF\u69FD\u4F4D\u3002"
        };
      }
      const refresh = opts?.refresh === true;
      const timeoutMs = opts?.timeoutMs ?? 5e3;
      return await auditWorkflows({
        workflowsDir: workflowsDir2,
        client: {
          objectInfo: async (force = false) => await getObjectInfo(force || refresh, { timeoutMs, skipEnsure: true }) ?? {},
          get lastInfoWasCached() {
            return lastInfoWasCached?.() ?? false;
          }
        }
      }, { refresh });
    },
    bootstrap: async (opts) => {
      let info = null;
      if (allowObjectInfo) {
        try {
          info = await getObjectInfo(false, { timeoutMs: 3e3, skipEnsure: true }) ?? null;
        } catch {
          info = null;
        }
      }
      return bootstrapWorkflows({
        dir: workflowsDir2,
        checkpoints: enumOf(info, "CheckpointLoaderSimple", "ckpt_name"),
        diffusionModels: diffusionModelsOf(info),
        clips: enumOf(info, "CLIPLoader", "clip_name"),
        vaes: enumOf(info, "VAELoader", "vae_name"),
        ...opts?.kinds === void 0 ? {} : { kinds: opts.kinds }
      });
    }
  };
}
function createAssetsOps(options) {
  const { settings, outputDir, resolveHostDirs, delegates } = options;
  const effectiveRoots = (extraRoots) => {
    const combined = [
      ...delegates.extraRoots?.() ?? [],
      ...extraRoots ?? []
    ];
    return mergeAuthorizedRoots(settings, outputDir, resolveHostDirs, combined);
  };
  return {
    roots: (extraRoots) => effectiveRoots(extraRoots),
    isAuthorizedPath: (filePath, extraRoots) => {
      const roots = effectiveRoots(extraRoots);
      if (roots.length === 0) return false;
      return isAuthorized(path35.resolve(filePath), roots);
    },
    listItems: (query, extraRoots) => {
      const roots = effectiveRoots(extraRoots);
      if (delegates.assets === void 0) {
        return { ok: true, items: [], total: 0, merged: true, offset: 0, limit: 60, truncated: false, roots };
      }
      return delegates.assets.listItems(roots, query);
    },
    getMeta: (assetPath, extraRoots) => delegates.assets?.getMeta(effectiveRoots(extraRoots), assetPath),
    deleteAsset: (assetPath, trash = true, extraRoots) => {
      if (delegates.assets === void 0) throw new Error("\u76F8\u518C\u7EC4\u4EF6\uFF08panel.gallery\uFF09\u672A\u542F\u7528");
      return delegates.assets.deleteAsset(effectiveRoots(extraRoots), assetPath, trash);
    },
    deleteMany: (assetPaths, trash = true, extraRoots) => {
      if (delegates.assets === void 0) throw new Error("\u76F8\u518C\u7EC4\u4EF6\uFF08panel.gallery\uFF09\u672A\u542F\u7528");
      return delegates.assets.deleteMany(effectiveRoots(extraRoots), assetPaths, trash);
    },
    listTrash: (extraRoots) => {
      if (delegates.assets === void 0) return { ok: true, items: [] };
      return delegates.assets.listTrash(effectiveRoots(extraRoots));
    },
    restoreTrash: (id, extraRoots) => {
      if (delegates.assets === void 0) throw new Error("\u76F8\u518C\u7EC4\u4EF6\uFF08panel.gallery\uFF09\u672A\u542F\u7528");
      return delegates.assets.restoreTrash(effectiveRoots(extraRoots), id);
    },
    emptyTrash: (extraRoots) => {
      if (delegates.assets === void 0) throw new Error("\u76F8\u518C\u7EC4\u4EF6\uFF08panel.gallery\uFF09\u672A\u542F\u7528");
      return delegates.assets.emptyTrash(effectiveRoots(extraRoots));
    },
    rebuildIndex: (extraRoots) => {
      if (delegates.assets === void 0) throw new Error("\u76F8\u518C\u7EC4\u4EF6\uFF08panel.gallery\uFF09\u672A\u542F\u7528");
      return delegates.assets.rebuildIndex(effectiveRoots(extraRoots));
    }
  };
}
function createMaterialsOps(options) {
  const { materialRegistry, uploadsDir, delegates } = options;
  return {
    listPacks: () => materialRegistry.listPacks(),
    search: (opts) => materialRegistry.search(opts),
    getEntry: (ref) => materialRegistry.getEntry(ref),
    listCollections: (opts) => materialRegistry.listCollections(opts),
    fetchImage: (ref, slot, size) => materialRegistry.fetchImage(ref, slot, size),
    materialize: (ref, slot, size, targetUploadsDir) => materialRegistry.materialize(ref, slot, size, targetUploadsDir ?? uploadsDir),
    schema: () => materialPackV1Schema(),
    uploadsDir: () => uploadsDir,
    personal: () => delegates.personal,
    searchTags: (query) => delegates.tags?.search(query),
    tagStats: () => delegates.tags?.stats()
  };
}
function createComfyClientRunsOps(options) {
  const { client, settings, runs, outputDir, assertWritable, resolveOutputDirFor, logger } = options;
  return {
    list: (filter) => runs.list(filter),
    get: (promptId) => runs.get(promptId),
    activeCount: () => runs.activeCount(),
    preview: (promptId) => runs.preview(promptId),
    submit: async (input) => {
      const working = structuredClone(input.workflow);
      const applied = input.patches !== void 0 && input.patches.length > 0 ? applyOverrides(
        working,
        {
          ...buildSurface({ workflowId: input.workflowId, workflow: working }),
          ...input.slots.length > 0 ? { inputs: [...input.slots] } : {}
        },
        input.vars,
        [...input.patches]
      ) : { vars: input.vars, internal: 0, viaVars: 0 };
      const timeoutMs = input.timeoutMs ?? settings.timeoutMs;
      const pollIntervalMs = input.pollIntervalMs ?? settings.pollIntervalMs;
      const submitted = await submitWorkflow({
        client,
        workflow: working,
        slots: input.slots,
        vars: applied.vars,
        outputDir: input.outputDir,
        timeoutMs,
        pollIntervalMs,
        workflowId: input.workflowId,
        workflowHash: input.workflowHash,
        ...input.tags === void 0 ? {} : { tags: input.tags }
      });
      runs.submit(submitted.promptId, input.workflowId, input.batchId, input.callId);
      input.onSubmitted?.(submitted.promptId);
      if (timeoutMs <= 0) {
        return {
          ok: true,
          pending: true,
          promptId: submitted.promptId,
          waitedMs: 0,
          hint: "\u4EFB\u52A1\u5DF2\u63D0\u4EA4\u5E76\u5728\u540E\u53F0\u6267\u884C\uFF0C\u8BF7\u4E0D\u8981\u91CD\u590D\u8C03\u7528 comfyui_run\uFF0C\u8BF7\u76F4\u63A5\u7ED3\u675F\u672C\u56DE\u5408\uFF08\u4E0D\u8981\u8C03\u7528 wait_agent / sleep \u6216\u5FAA\u73AF\u8F6E\u8BE2\u6302\u8D77\u5F53\u524D\u56DE\u5408\uFF09\uFF1B\u65B0\u56DE\u5408\u53EF\u7528 comfyui_runs \u67E5\u770B\u8FDB\u5EA6\u6216\u4F20 promptId \u7EED\u67E5\u3002",
          effective: submitted.effective,
          ...submitted.notes.length === 0 ? {} : { notes: submitted.notes }
        };
      }
      let outcome;
      try {
        outcome = await waitForRun(client, submitted.promptId, {
          timeoutMs,
          pollIntervalMs,
          fallback: {
            outputDir: input.outputDir,
            workflowId: input.workflowId,
            workflowHash: input.workflowHash,
            effective: submitted.effective,
            ...input.tags === void 0 ? {} : { tags: input.tags }
          },
          signal: input.signal,
          registry: runs,
          progressStream: input.progressStream === true,
          onProgress: input.onProgress,
          logger
        });
      } catch (error) {
        attachPromptId(error, submitted.promptId);
        attachSubmitNotes(error, submitted.notes);
        settleRunError(runs, submitted.promptId, error);
        throw error;
      }
      if ("pending" in outcome) {
        const mergedNotes = [...submitted.notes, ...outcome.notes ?? []];
        return {
          ...outcome,
          effective: submitted.effective,
          ...mergedNotes.length === 0 ? {} : { notes: mergedNotes }
        };
      }
      runs.update(submitted.promptId, {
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
      return { ...outcome, notes: [...submitted.notes, ...outcome.notes] };
    },
    poll: async (promptId, opts) => {
      const targetOutputDir = opts?.outputDir ?? outputDir;
      const known = recallRun(promptId);
      const record = runs.get(promptId);
      const workflowId = opts?.workflowId ?? known?.workflowId ?? record?.workflowId ?? "unknown";
      const workflowHash = opts?.workflowHash ?? known?.workflowHash ?? "";
      const timeoutMs = opts?.timeoutMs ?? settings.timeoutMs;
      const submittedAt = known?.submittedAt ?? record?.submittedAt;
      let outcome;
      try {
        outcome = timeoutMs <= 0 ? await resumeRun(client, promptId, { outputDir: targetOutputDir }) : await waitForRun(client, promptId, {
          timeoutMs,
          pollIntervalMs: opts?.pollIntervalMs ?? settings.pollIntervalMs,
          fallback: {
            outputDir: targetOutputDir,
            workflowId,
            workflowHash,
            ...known?.effective === void 0 ? {} : { effective: known.effective },
            ...opts?.tags ?? known?.tags ? { tags: opts?.tags ?? known?.tags } : {}
          },
          signal: opts?.signal,
          registry: runs,
          progressStream: opts?.progressStream === true,
          onProgress: opts?.onProgress,
          logger
        });
      } catch (error) {
        attachPromptId(error, promptId);
        const settled = settleRunError(runs, promptId, error, {
          keepActiveOnTransient: timeoutMs <= 0,
          workflowId,
          ...submittedAt === void 0 ? {} : { submittedAt }
        });
        if (settled === "active" && runs.get(promptId) === void 0) {
          runs.upsert(promptId, workflowId, { state: "queued" }, submittedAt === void 0 ? void 0 : { submittedAt });
        }
        throw error;
      }
      if ("pending" in outcome) {
        runs.upsert(promptId, workflowId, { state: "queued" }, submittedAt === void 0 ? void 0 : { submittedAt });
      } else {
        runs.upsert(promptId, workflowId, {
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
        }, {
          ...submittedAt === void 0 ? {} : { submittedAt },
          durationMs: outcome.durationMs
        });
      }
      return outcome;
    },
    cancel: () => client.interrupt(),
    recordSubmit: (promptId, workflowId, batchId, callId) => runs.submit(promptId, workflowId, batchId, callId),
    recordUpdate: (promptId, patch) => runs.update(promptId, patch),
    recordUpsert: (promptId, workflowId, patch, options2) => runs.upsert(
      promptId,
      workflowId,
      patch,
      options2
    ),
    interrupt: () => client.interrupt(),
    free: () => client.free(),
    assertWritable: (dir, sessionDir) => assertWritable(dir, sessionDir),
    resolveOutputDir: (sessionDir) => resolveOutputDirFor ? resolveOutputDirFor(sessionDir) : outputDir
  };
}

// packages/core/src/driver/cloud-comfy.ts
function buildCloudHeaders(settings) {
  const headers = { ...settings.headers };
  const authHeaders = [];
  const { apiKey, provider, authHeader, authScheme } = settings.cloud;
  if (apiKey !== "") {
    const headerName = authHeader !== "" ? authHeader : provider === "comfy-cloud" ? "X-API-Key" : "Authorization";
    const scheme = authScheme !== "" ? authScheme : headerName.toLowerCase() === "authorization" ? "Bearer" : "";
    headers[headerName] = scheme !== "" ? `${scheme} ${apiKey}` : apiKey;
    authHeaders.push(headerName);
  }
  return { headers, authHeaders };
}
function createCloudComfyClient(settings) {
  const { headers, authHeaders } = buildCloudHeaders(settings);
  return new ComfyClient({
    baseUrl: settings.cloud.endpoint,
    headers,
    apiPrefix: settings.cloud.apiPrefix,
    wsTokenParam: settings.cloud.wsTokenParam,
    wsToken: settings.cloud.apiKey,
    authHeaders,
    cloudCompat: true,
    requestTimeoutMs: settings.timeoutMs,
    viewTimeoutMs: settings.viewTimeoutMs
  });
}
function createCloudComfyDriver(deps) {
  const {
    settings,
    runs,
    workflowsDir: workflowsDir2,
    outputDir,
    uploadsDir,
    materialRegistry,
    resolveHostDirs,
    assertWritable,
    resolveOutputDirFor,
    logger
  } = deps;
  const delegates = deps.delegates ?? {};
  const endpoint = settings.cloud.endpoint;
  const client = deps.client ?? createCloudComfyClient(settings);
  const cloudStatus = () => ({
    state: "external",
    baseUrl: endpoint,
    managed: false,
    detail: `cloud:${settings.cloud.provider}`
  });
  return {
    mode: "cloud",
    capabilities: {
      graphEdit: true,
      localService: false,
      wsPreview: true,
      workflowBundle: true,
      objectInfo: true
    },
    workflows: createWorkflowOps({
      workflowsDir: workflowsDir2,
      getObjectInfo: (refresh = false, opts) => client.objectInfo(refresh, opts),
      lastInfoWasCached: () => client.lastInfoWasCached,
      logger,
      allowObjectInfo: true
    }),
    runs: createComfyClientRunsOps({
      client,
      settings,
      runs,
      outputDir,
      assertWritable,
      resolveOutputDirFor,
      logger
    }),
    assets: createAssetsOps({ settings, outputDir, resolveHostDirs, delegates }),
    materials: createMaterialsOps({ materialRegistry, uploadsDir, delegates }),
    nodes: {
      baseUrl: () => endpoint,
      status: cloudStatus,
      start: async () => false,
      stop: () => false,
      recheckExternal: async () => {
        try {
          const stats = await client.systemStats({ timeoutMs: 3e3, skipEnsure: true });
          return isComfySystemStats(stats) || stats !== null && typeof stats === "object" ? "alive" : "gone";
        } catch {
          return "gone";
        }
      },
      objectInfo: (refresh = false, options) => client.objectInfo(refresh, options),
      lastInfoWasCached: () => client.lastInfoWasCached,
      systemStats: (options) => client.systemStats(options),
      queue: () => client.queue(),
      doctor: async (options) => {
        const refresh = options?.refresh ?? true;
        let info = null;
        try {
          info = await client.objectInfo(refresh, { timeoutMs: 3e3, skipEnsure: true });
        } catch {
          info = null;
        }
        const hostContractErrors = options?.hostContractErrors ?? delegates.hostContractErrors?.();
        return await runDoctor({
          baseUrl: () => endpoint,
          systemStats: () => client.systemStats({ timeoutMs: 3e3, skipEnsure: true }),
          objectInfo: async () => info,
          workflowCount: () => readWorkflowCount(workflowsDir2),
          outputDir,
          assertWritable: (dir) => assertWritable(dir),
          ...hostContractErrors === void 0 ? {} : { hostContractErrors }
        });
      },
      terminalSince: () => ({ lines: [], cursor: 0, dropped: 0, epoch: "cloud" }),
      clearTerminal: () => {
      },
      discover: async () => ({ probedEndpoints: [], installCandidates: [] })
    }
  };
}

// packages/core/src/driver/cloud-runninghub.ts
import fs35 from "node:fs";
import path36 from "node:path";

// packages/core/src/driver/runninghub-tasks.ts
var DEFAULT_MAX_ENTRIES2 = 200;
var DEFAULT_TERMINAL_TTL_MS = 30 * 6e4;
var ABORTED_SENTINEL = Symbol("rh-aborted-wait");
function nonEmpty(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed === "" ? void 0 : trimmed;
}
function pickWorkflowId(existingId, optId, recordId) {
  const e = nonEmpty(existingId);
  if (e !== void 0 && e !== "unknown") return e;
  const o = nonEmpty(optId);
  if (o !== void 0 && o !== "unknown") return o;
  return nonEmpty(recordId) ?? e ?? o ?? "unknown";
}
function sleepUnlessAborted2(ms, signal) {
  if (signal?.aborted === true) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}
async function raceWithAbort(promise, signal) {
  if (signal === void 0) return await promise;
  if (signal.aborted) {
    promise.catch(() => {
    });
    return ABORTED_SENTINEL;
  }
  return await new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      promise.catch(() => {
      });
      resolve(ABORTED_SENTINEL);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}
function createRunningHubTaskManager(options) {
  const {
    runs,
    defaultOutputDir,
    defaultTimeoutMs,
    defaultPollMs,
    viewTimeoutMs,
    postJson,
    apiKey,
    downloadOutputs
  } = options;
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES2);
  const terminalTtlMs = Math.max(1, options.terminalTtlMs ?? DEFAULT_TERMINAL_TTL_MS);
  const tasks = /* @__PURE__ */ new Map();
  const isAbandoned = (taskId, entry, now) => {
    if (entry.status !== "active" || entry.inFlightCollect !== void 0) return false;
    if (now - entry.lastTouchedAt < terminalTtlMs) return false;
    const state = runs.get(taskId)?.state;
    return state !== "queued" && state !== "running";
  };
  const prune = () => {
    const now = Date.now();
    for (const [id, entry] of tasks) {
      const expiredTerminal = entry.status !== "active" && entry.inFlightCollect === void 0 && entry.terminalAt !== void 0 && now - entry.terminalAt >= terminalTtlMs;
      if (expiredTerminal || isAbandoned(id, entry, now)) {
        tasks.delete(id);
      }
    }
    if (tasks.size <= maxEntries) return;
    const candidates = [];
    for (const item of tasks.entries()) {
      if (item[1].status !== "active" && item[1].inFlightCollect === void 0) {
        candidates.push(item);
      }
    }
    candidates.sort((a, b) => (a[1].terminalAt ?? a[1].lastTouchedAt) - (b[1].terminalAt ?? b[1].lastTouchedAt));
    for (const [id] of candidates) {
      if (tasks.size <= maxEntries) break;
      tasks.delete(id);
    }
  };
  const ensureEntry = (taskId, ctx) => {
    const existing = tasks.get(taskId);
    if (existing !== void 0) {
      existing.ctx = ctx;
      existing.lastTouchedAt = Date.now();
      return existing;
    }
    const created = {
      ctx,
      status: "active",
      lastTouchedAt: Date.now()
    };
    tasks.set(taskId, created);
    prune();
    return created;
  };
  const register = (taskId, ctx) => {
    tasks.set(taskId, {
      ctx,
      status: "active",
      lastTouchedAt: Date.now()
    });
    prune();
  };
  const markTerminal = (taskId, state) => {
    const entry = tasks.get(taskId);
    if (entry === void 0) return;
    entry.status = state;
    entry.terminalAt = Date.now();
    entry.lastTouchedAt = entry.terminalAt;
    prune();
  };
  const collectOnce = (taskId, ctx, deadline, knownSubmittedAt) => {
    const entry = ensureEntry(taskId, ctx);
    if (entry.completedOutcome !== void 0) {
      return Promise.resolve(entry.completedOutcome);
    }
    if (entry.inFlightCollect !== void 0) {
      return entry.inFlightCollect;
    }
    const pending2 = (async () => {
      try {
        const outcome = await downloadOutputs(taskId, entry.ctx, deadline);
        entry.completedOutcome = outcome;
        entry.status = "done";
        entry.terminalAt = Date.now();
        entry.lastTouchedAt = entry.terminalAt;
        runs.upsert(taskId, entry.ctx.workflowId, {
          state: "done",
          finishedAt: entry.terminalAt,
          queuePosition: void 0,
          progress: void 0,
          artifacts: outcome.artifacts.map((artifact) => ({
            path: artifact.path,
            bytes: artifact.bytes,
            ...artifact.width === void 0 ? {} : { width: artifact.width },
            ...artifact.height === void 0 ? {} : { height: artifact.height }
          }))
        }, {
          ...knownSubmittedAt === void 0 ? {} : { submittedAt: knownSubmittedAt },
          durationMs: outcome.durationMs
        });
        return outcome;
      } catch (error) {
        attachPromptId(error, taskId);
        const settled = settleRunError(runs, taskId, error, {
          workflowId: entry.ctx.workflowId,
          ...knownSubmittedAt === void 0 ? {} : { submittedAt: knownSubmittedAt }
        });
        if (settled === "failed" || settled === "cancelled") {
          markTerminal(taskId, settled);
        }
        throw error;
      } finally {
        entry.inFlightCollect = void 0;
        prune();
      }
    })();
    entry.inFlightCollect = pending2;
    return pending2;
  };
  const tryReuseDoneRecord = (taskId, existing) => {
    if (existing?.completedOutcome !== void 0) return existing.completedOutcome;
    const record = runs.get(taskId);
    if (record?.state !== "done") return void 0;
    const outcome = reuseDoneOutcome(record, existing?.ctx.effective ?? {});
    if (outcome === void 0) return void 0;
    if (existing !== void 0) {
      existing.completedOutcome = outcome;
      existing.status = "done";
      existing.terminalAt = existing.terminalAt ?? record.finishedAt ?? Date.now();
    }
    return outcome;
  };
  const poll = async (taskId, opts) => {
    prune();
    const existing = tasks.get(taskId);
    const cachedOutcome = tryReuseDoneRecord(taskId, existing);
    if (cachedOutcome !== void 0) return cachedOutcome;
    const record = runs.get(taskId);
    const knownSubmittedAt = existing?.ctx.submittedAt ?? record?.submittedAt;
    const submittedAtOption = knownSubmittedAt === void 0 ? void 0 : { submittedAt: knownSubmittedAt };
    const ctx = {
      outputDir: nonEmpty(existing?.ctx.outputDir) ?? nonEmpty(opts?.outputDir) ?? defaultOutputDir,
      workflowId: pickWorkflowId(existing?.ctx.workflowId, opts?.workflowId, record?.workflowId),
      workflowHash: nonEmpty(existing?.ctx.workflowHash) ?? nonEmpty(opts?.workflowHash) ?? "",
      effective: existing?.ctx.effective ?? {},
      ...existing?.ctx.tags !== void 0 ? { tags: existing.ctx.tags } : opts?.tags !== void 0 && opts.tags.length > 0 ? { tags: opts.tags } : {},
      submittedAt: knownSubmittedAt ?? Date.now()
    };
    const timeoutMs = opts?.timeoutMs ?? defaultTimeoutMs;
    const pollMs = Math.max(25, opts?.pollIntervalMs ?? defaultPollMs);
    const startedAt = Date.now();
    const deadline = startedAt + timeoutMs;
    const isAborted = () => opts?.signal?.aborted === true;
    const abortedPending = () => {
      runs.upsert(taskId, ctx.workflowId, { state: "queued" }, submittedAtOption);
      return {
        ok: true,
        pending: true,
        aborted: true,
        reason: "aborted",
        promptId: taskId,
        waitedMs: Date.now() - startedAt,
        hint: "\u8FD9\u6B21\u8C03\u7528\u5DF2\u505C\u6B62\u7B49\u5F85\uFF0CRunningHub \u4E91\u7AEF\u4EFB\u52A1\u4ECD\u5728\u540E\u53F0\u6267\u884C\u3002\u63D2\u4EF6\u4F1A\u7531\u540E\u53F0\u7EE7\u7EED\u6536\u56FE\uFF0C\u8BF7\u52FF\u91CD\u590D\u63D0\u4EA4\uFF1B\u7A0D\u540E\u53EF\u7528\u6B64 promptId \u7EED\u67E5\u3002"
      };
    };
    if (isAborted()) return abortedPending();
    if (existing?.inFlightCollect !== void 0) {
      const result = await raceWithAbort(existing.inFlightCollect, opts?.signal);
      return result === ABORTED_SENTINEL ? abortedPending() : result;
    }
    try {
      for (; ; ) {
        if (isAborted()) return abortedPending();
        let statusRes;
        try {
          statusRes = await postJson("/task/openapi/status", { apiKey, taskId }, opts?.signal);
        } catch (error) {
          if (isAborted()) return abortedPending();
          throw error;
        }
        if (statusRes.code !== 0) {
          throw new RunError("execution_failed", `RunningHub \u67E5\u8BE2\u72B6\u6001\u5931\u8D25\uFF1A${String(statusRes.msg ?? statusRes.code)}`);
        }
        const state = typeof statusRes.data === "string" ? statusRes.data.trim().toUpperCase() : "";
        if (state === "SUCCESS") {
          const collectPromise = collectOnce(taskId, ctx, Math.max(deadline, Date.now() + viewTimeoutMs), knownSubmittedAt);
          const result = await raceWithAbort(collectPromise, opts?.signal);
          return result === ABORTED_SENTINEL ? abortedPending() : result;
        }
        if (state === "FAILED") {
          const msg = typeof statusRes.msg === "string" && statusRes.msg !== "" ? statusRes.msg : "RunningHub \u4EFB\u52A1\u6267\u884C\u5931\u8D25";
          throw new RunError("execution_failed", msg);
        }
        runs.upsert(taskId, ctx.workflowId, { state: state === "QUEUED" ? "queued" : "running" }, submittedAtOption);
        if (timeoutMs <= 0 || Date.now() > deadline) {
          return {
            ok: true,
            pending: true,
            reason: "timeout",
            promptId: taskId,
            waitedMs: Date.now() - startedAt,
            hint: "RunningHub \u4E91\u7AEF\u4ECD\u5728\u6267\u884C\u4E2D\uFF0C\u53EF\u7528 comfyui_run \u4F20\u6B64 promptId \u7EED\u67E5\u3002"
          };
        }
        await sleepUnlessAborted2(pollMs, opts?.signal);
        if (isAborted()) return abortedPending();
      }
    } catch (error) {
      if (isAborted()) return abortedPending();
      attachPromptId(error, taskId);
      const settled = settleRunError(runs, taskId, error, {
        keepActiveOnTransient: timeoutMs <= 0,
        workflowId: ctx.workflowId,
        ...knownSubmittedAt === void 0 ? {} : { submittedAt: knownSubmittedAt }
      });
      if (settled === "active" && runs.get(taskId) === void 0) {
        runs.upsert(taskId, ctx.workflowId, { state: "queued" }, submittedAtOption);
      }
      if (settled === "failed" || settled === "cancelled") {
        markTerminal(taskId, settled);
      }
      throw error;
    }
  };
  const cancel = async (taskId) => {
    try {
      const body = await postJson("/task/openapi/cancel", { apiKey, taskId });
      if (body.code !== 0) return false;
      markTerminal(taskId, "cancelled");
      runs.update(taskId, {
        state: "cancelled",
        finishedAt: Date.now(),
        queuePosition: void 0,
        progress: void 0,
        error: { code: "execution_interrupted", message: "\u4EFB\u52A1\u5DF2\u88AB\u7528\u6237\u624B\u52A8\u4E2D\u65AD\u3002" }
      });
      return true;
    } catch {
      return false;
    }
  };
  const interrupt = async () => {
    const active = runs.list({ limit: 200 }).filter((r) => r.state === "queued" || r.state === "running");
    if (active.length === 0) return false;
    const results = await Promise.all(active.map((r) => cancel(r.promptId)));
    return results.some(Boolean);
  };
  return {
    register,
    poll,
    cancel,
    interrupt,
    cacheSize: () => tasks.size
  };
}

// packages/core/src/driver/cloud-runninghub.ts
function coerceSlotValue(slot, value) {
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
  if (slot.type === "image" || slot.type === "mask" || slot.type === "audio") {
    if (typeof value !== "string" || value.trim() === "") {
      throw new VariableError("variable_type", `\u53C2\u6570 ${slot.name} \u9700\u8981${slot.type === "audio" ? "\u97F3\u9891" : "\u56FE\u7247"}\u8DEF\u5F84\u6216\u6587\u4EF6\u540D\u3002`, { slot: slot.name });
    }
    return value;
  }
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new VariableError("variable_type", `\u53C2\u6570 ${slot.name} \u9700\u8981\u5B57\u7B26\u4E32\uFF0C\u6536\u5230 ${JSON.stringify(value)}\u3002`, { slot: slot.name });
}
function buildNodeInfoList(slots, vars) {
  const known = new Set(slots.map((slot) => slot.name));
  const unknown = Object.keys(vars).filter((key) => !known.has(key));
  if (unknown.length > 0) {
    throw new VariableError("variable_unknown", `\u5DE5\u4F5C\u6D41\u6CA1\u6709\u8FD9\u4E9B\u53C2\u6570\uFF1A${unknown.join("\u3001")}\u3002`, { unknown });
  }
  const missing = [];
  const effective = {};
  const nodeInfoList = [];
  for (const slot of slots) {
    const provided = vars[slot.name];
    const rawValue = provided === void 0 ? slot.default : provided;
    if (rawValue === void 0 || rawValue === "") {
      if (slot.required) missing.push(slot.name);
      continue;
    }
    const coerced = coerceSlotValue(slot, rawValue);
    effective[slot.name] = coerced;
    for (const target of bindTargetsOf(slot.bind)) {
      const parts = target.split(".");
      if (parts.length !== 3 || parts[1] !== "inputs") continue;
      const nodeId = parts[0];
      const fieldName = parts[2];
      if (nodeId === void 0 || fieldName === void 0 || nodeId === "" || fieldName === "") continue;
      nodeInfoList.push({ nodeId, fieldName, fieldValue: coerced });
    }
  }
  if (missing.length > 0) {
    throw new VariableError("variable_unbound", `\u7F3A\u5C11\u5FC5\u586B\u53C2\u6570\uFF1A${missing.join("\u3001")}\u3002`, { missing });
  }
  return { nodeInfoList, effective };
}
function createRunningHubDriver(deps) {
  const {
    settings,
    runs,
    workflowsDir: workflowsDir2,
    outputDir,
    uploadsDir,
    materialRegistry,
    resolveHostDirs,
    assertWritable,
    resolveOutputDirFor,
    logger
  } = deps;
  const delegates = deps.delegates ?? {};
  const endpoint = settings.cloud.endpoint;
  const apiKey = settings.cloud.apiKey;
  const defaultPollMs = settings.cloud.runninghub.pollIntervalMs;
  const assetsOps = createAssetsOps({ settings, outputDir, resolveHostDirs, delegates });
  const guardFetch = async (label, signal, call) => {
    try {
      return await call();
    } catch (error) {
      if (signal?.aborted === true) throw new RunError("cancelled", "\u5DF2\u53D6\u6D88\u3002");
      throw new RunError(
        "comfy_unreachable",
        `RunningHub \u8BF7\u6C42\u5931\u8D25\uFF08${label}\uFF09\uFF1A${error instanceof Error ? error.message : String(error)}`
      );
    }
  };
  const postJson = async (apiPath, payload, signal) => {
    const timeoutSignal = AbortSignal.timeout(settings.timeoutMs);
    const combined = signal === void 0 ? timeoutSignal : AbortSignal.any([timeoutSignal, signal]);
    const res = await guardFetch(apiPath, signal, () => fetch(`${endpoint}${apiPath}`, {
      method: "POST",
      headers: {
        ...settings.headers,
        "Content-Type": "application/json",
        ...apiKey !== "" ? { Authorization: `Bearer ${apiKey}` } : {}
      },
      body: JSON.stringify(payload),
      signal: combined
    }));
    if (res.status === 401 || res.status === 403) {
      throw new RunError("auth_failed", `RunningHub \u9274\u6743\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`, "\u68C0\u67E5 RunningHub API Key \u662F\u5426\u6B63\u786E\u3002");
    }
    if (!res.ok) {
      throw new RunError("comfy_unreachable", `RunningHub \u63A5\u53E3 ${apiPath} \u8FD4\u56DE HTTP ${res.status}`);
    }
    const parsed = await res.json();
    if (parsed === null || typeof parsed !== "object") {
      throw new RunError("submit_rejected", `RunningHub ${apiPath} \u8FD4\u56DE\u683C\u5F0F\u65E0\u6548`);
    }
    return parsed;
  };
  const uploadLocalMedia = async (filePath, fileType = "image", signal) => {
    const resolved = path36.resolve(filePath);
    const inUploads = resolved.startsWith(path36.resolve(uploadsDir));
    if (!inUploads && !assetsOps.isAuthorizedPath(resolved)) {
      throw new RunError("submit_rejected", `\u7981\u6B62\u4E0A\u4F20\u672A\u6388\u6743\u8DEF\u5F84\u6587\u4EF6\u5230\u4E91\u7AEF\uFF1A${filePath}`);
    }
    const bytes = fs35.readFileSync(resolved);
    const form = new FormData();
    form.append("apiKey", apiKey);
    form.append("fileType", fileType);
    form.append("file", new Blob([bytes]), path36.basename(resolved));
    const timeoutSignal = AbortSignal.timeout(settings.timeoutMs);
    const combined = signal === void 0 ? timeoutSignal : AbortSignal.any([timeoutSignal, signal]);
    const res = await guardFetch("upload", signal, () => fetch(`${endpoint}/task/openapi/upload`, {
      method: "POST",
      headers: { ...settings.headers },
      body: form,
      signal: combined
    }));
    if (!res.ok) throw new RunError("output_unreadable", `RunningHub \u4E0A\u4F20\u6587\u4EF6\u5931\u8D25\uFF1AHTTP ${res.status}`);
    const body = await res.json();
    const fileName = typeof body.data?.fileName === "string" ? body.data.fileName : "";
    if (body.code !== 0 || fileName === "") {
      throw new RunError("submit_rejected", `RunningHub \u4E0A\u4F20\u6587\u4EF6\u5931\u8D25\uFF1A${String(body.msg ?? "\u672A\u77E5\u9519\u8BEF")}`);
    }
    return fileName;
  };
  const downloadOutputs = async (taskId, ctx, deadline) => {
    const outRes = await postJson("/task/openapi/outputs", { apiKey, taskId });
    if (outRes.code !== 0 || !Array.isArray(outRes.data)) {
      throw new RunError("output_unreadable", `RunningHub \u83B7\u53D6\u4EA7\u7269\u5931\u8D25\uFF1A${String(outRes.msg ?? "\u672A\u77E5\u9519\u8BEF")}`);
    }
    const files = [];
    const items = outRes.data.filter((item) => item !== null && typeof item === "object");
    let idx = 0;
    for (const row of items) {
      const fileUrl = typeof row.fileUrl === "string" ? row.fileUrl.trim() : "";
      if (fileUrl === "") continue;
      idx += 1;
      let filename = `${taskId}-${idx}.${typeof row.fileType === "string" && row.fileType !== "" ? row.fileType : "png"}`;
      try {
        const base = path36.basename(new URL(fileUrl).pathname);
        if (base !== "" && base.includes(".")) filename = base;
      } catch {
      }
      const remaining = Math.max(1e3, Math.min(settings.viewTimeoutMs, deadline - Date.now()));
      const res = await fetchViewWithSafeRedirects({
        initialUrl: fileUrl,
        baseUrl: endpoint,
        headers: {},
        extraAuthHeaders: [],
        ref: { filename },
        timeoutMs: remaining
      });
      if (!res.ok) throw new RunError("output_unreadable", `\u4E0B\u8F7D RunningHub \u4EA7\u7269\u5931\u8D25\uFF1AHTTP ${res.status}\uFF08${fileUrl}\uFF09`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > 0) files.push({ filename, bytes });
    }
    return saveExternalArtifacts({
      promptId: taskId,
      workflowId: ctx.workflowId,
      workflowHash: ctx.workflowHash,
      outputDir: ctx.outputDir,
      effective: ctx.effective,
      submittedAt: ctx.submittedAt,
      sourceUrl: endpoint,
      ...ctx.tags === void 0 ? {} : { tags: ctx.tags },
      files
    });
  };
  const taskManager = createRunningHubTaskManager({
    runs,
    defaultOutputDir: outputDir,
    defaultTimeoutMs: settings.timeoutMs,
    defaultPollMs,
    viewTimeoutMs: settings.viewTimeoutMs,
    postJson,
    apiKey,
    downloadOutputs
  });
  const cloudStatus = () => ({
    state: "external",
    baseUrl: endpoint,
    managed: false,
    detail: "cloud:runninghub"
  });
  return {
    mode: "cloud",
    capabilities: {
      graphEdit: false,
      localService: false,
      wsPreview: false,
      workflowBundle: false,
      objectInfo: false
    },
    workflows: createWorkflowOps({
      workflowsDir: workflowsDir2,
      getObjectInfo: async () => void 0,
      logger,
      allowObjectInfo: false
    }),
    runs: {
      list: (filter) => runs.list(filter),
      get: (promptId) => runs.get(promptId),
      activeCount: () => runs.activeCount(),
      preview: (promptId) => runs.preview(promptId),
      submit: async (input) => {
        const entry = readEntry(workflowsDir2, input.workflowId);
        const templateWebappId = entry?.meta?.cloud?.webappId?.trim() ?? "";
        const templateWorkflowId = entry?.meta?.cloud?.workflowId?.trim() ?? "";
        const fallbackAppId = settings.cloud.runninghub.defaultAppId.trim();
        const useWebappId = templateWebappId !== "" ? templateWebappId : templateWorkflowId === "" ? fallbackAppId : "";
        const useWorkflowId = useWebappId === "" ? templateWorkflowId : "";
        if (useWebappId === "" && useWorkflowId === "") {
          throw new RunError(
            "submit_rejected",
            `\u5DE5\u4F5C\u6D41 ${input.workflowId} \u672A\u914D\u7F6E RunningHub \u6620\u5C04\uFF08cloud.webappId / cloud.workflowId\uFF09\u6216\u5168\u5C40 defaultAppId\u3002`,
            "\u8BF7\u5728\u5DE5\u4F5C\u6D41 .meta.json \u6216\u4E91\u7AEF\u914D\u7F6E\u4E2D\u586B\u5199 RunningHub App ID / Workflow ID\u3002"
          );
        }
        const resolvedVars = { ...input.vars };
        for (const slot of input.slots) {
          if (slot.type !== "image" && slot.type !== "mask" && slot.type !== "audio") continue;
          const val = resolvedVars[slot.name];
          if (typeof val === "string" && val.trim() !== "" && fs35.existsSync(val)) {
            resolvedVars[slot.name] = await uploadLocalMedia(val, slot.type === "audio" ? "audio" : "image", input.signal);
          }
        }
        let built;
        try {
          built = buildNodeInfoList(input.slots, resolvedVars);
        } catch (error) {
          if (error instanceof VariableError) {
            throw new RunError(error.code, error.message, "\u68C0\u67E5\u53D8\u91CF\u540D\u4E0E\u7C7B\u578B\u3002", error.detail);
          }
          throw error;
        }
        const apiPath = useWebappId !== "" ? "/task/openapi/ai-app/run" : "/task/openapi/create";
        const payload = useWebappId !== "" ? { webappId: useWebappId, apiKey, nodeInfoList: built.nodeInfoList } : { workflowId: useWorkflowId, apiKey, nodeInfoList: built.nodeInfoList };
        const submitRes = await postJson(apiPath, payload, input.signal);
        const dataBag = submitRes.data !== null && typeof submitRes.data === "object" ? submitRes.data : void 0;
        const taskId = typeof dataBag?.taskId === "string" ? dataBag.taskId.trim() : "";
        if (submitRes.code !== 0 || taskId === "") {
          throw new RunError("submit_rejected", `RunningHub \u63D0\u4EA4\u88AB\u62D2\uFF1A${String(submitRes.msg ?? "\u7F3A\u5C11 taskId")}`);
        }
        const submittedAt = Date.now();
        taskManager.register(taskId, {
          outputDir: input.outputDir,
          workflowId: input.workflowId,
          workflowHash: input.workflowHash,
          effective: built.effective,
          ...input.tags === void 0 ? {} : { tags: input.tags },
          submittedAt
        });
        runs.submit(taskId, input.workflowId, input.batchId, input.callId);
        input.onSubmitted?.(taskId);
        const timeoutMs = input.timeoutMs ?? settings.timeoutMs;
        if (timeoutMs <= 0) {
          return {
            ok: true,
            pending: true,
            promptId: taskId,
            waitedMs: 0,
            effective: built.effective,
            hint: "\u4EFB\u52A1\u5DF2\u63D0\u4EA4\u5230 RunningHub \u5E76\u5728\u4E91\u7AEF\u540E\u53F0\u6267\u884C\uFF0C\u8BF7\u4E0D\u8981\u91CD\u590D\u8C03\u7528 comfyui_run\uFF0C\u8BF7\u76F4\u63A5\u7ED3\u675F\u672C\u56DE\u5408\uFF08\u4E0D\u8981\u8C03\u7528 wait_agent / sleep \u6216\u5FAA\u73AF\u8F6E\u8BE2\u6302\u8D77\u5F53\u524D\u56DE\u5408\uFF09\uFF1B\u65B0\u56DE\u5408\u53EF\u7528 comfyui_runs \u67E5\u770B\u8FDB\u5EA6\u6216\u4F20 promptId \u7EED\u67E5\u3002"
          };
        }
        const outcome = await taskManager.poll(taskId, {
          outputDir: input.outputDir,
          workflowId: input.workflowId,
          workflowHash: input.workflowHash,
          timeoutMs,
          ...input.pollIntervalMs === void 0 ? {} : { pollIntervalMs: input.pollIntervalMs },
          ...input.tags === void 0 ? {} : { tags: input.tags },
          signal: input.signal
        });
        return "pending" in outcome && outcome.effective === void 0 ? { ...outcome, effective: built.effective } : outcome;
      },
      poll: taskManager.poll,
      cancel: taskManager.cancel,
      recordSubmit: (promptId, workflowId, batchId, callId) => runs.submit(promptId, workflowId, batchId, callId),
      recordUpdate: (promptId, patch) => runs.update(promptId, patch),
      recordUpsert: (promptId, workflowId, patch, options) => runs.upsert(promptId, workflowId, patch, options),
      interrupt: taskManager.interrupt,
      free: async () => {
      },
      assertWritable: (dir, sessionDir) => assertWritable(dir, sessionDir),
      resolveOutputDir: (sessionDir) => resolveOutputDirFor ? resolveOutputDirFor(sessionDir) : outputDir
    },
    assets: assetsOps,
    materials: createMaterialsOps({ materialRegistry, uploadsDir, delegates }),
    nodes: {
      baseUrl: () => endpoint,
      status: cloudStatus,
      start: async () => false,
      stop: () => false,
      recheckExternal: async () => {
        try {
          const res = await fetch(endpoint, { method: "HEAD", signal: AbortSignal.timeout(3e3) });
          return res.status > 0 ? "alive" : "gone";
        } catch {
          return "gone";
        }
      },
      objectInfo: async () => ({}),
      lastInfoWasCached: () => false,
      systemStats: async () => ({ provider: "runninghub", endpoint }),
      queue: async () => ({
        running: runs.list({ state: "running", limit: 20 }).map((r) => r.promptId),
        pending: runs.list({ state: "queued", limit: 20 }).map((r) => r.promptId)
      }),
      doctor: async (options) => {
        let writable = true;
        try {
          assertWritable(outputDir);
        } catch {
          writable = false;
        }
        const wfCount = readWorkflowCount(workflowsDir2);
        const hostErrors = options?.hostContractErrors ?? delegates.hostContractErrors?.() ?? [];
        const items = [
          endpoint !== "" && apiKey !== "" ? { id: "service", title: "RunningHub \u4E91\u7AEF\u670D\u52A1", level: "ok", detail: `\u5DF2\u914D\u7F6E RunningHub\uFF08${endpoint}\uFF09` } : { id: "service", title: "RunningHub \u4E91\u7AEF\u670D\u52A1", level: "fail", detail: "\u7F3A\u5C11 endpoint \u6216 apiKey", fix: "\u8BF7\u5728\u4E91\u7AEF\u914D\u7F6E\u9762\u677F\u6216\u73AF\u5883\u53D8\u91CF\u4E2D\u8865\u5168 RunningHub Endpoint \u4E0E API Key\u3002" },
          wfCount > 0 ? { id: "workflows", title: "\u5DE5\u4F5C\u6D41\u6A21\u677F", level: "ok", detail: `\u5DF2\u542F\u7528 ${wfCount} \u4E2A\uFF08\u8282\u70B9\u8986\u5199\u6A21\u5F0F\uFF09` } : { id: "workflows", title: "\u5DE5\u4F5C\u6D41\u6A21\u677F", level: "warn", detail: "\u5DE5\u4F5C\u6D41\u5E93\u662F\u7A7A\u7684", fix: "\u5BFC\u5165\u5DE5\u4F5C\u6D41\u6A21\u677F\u5E76\u5728 .meta.json \u7ED1\u5B9A cloud.webappId / cloud.workflowId\u3002" },
          writable ? { id: "output", title: "\u4EA7\u7269\u76EE\u5F55", level: "ok", detail: outputDir } : { id: "output", title: "\u4EA7\u7269\u76EE\u5F55", level: "fail", detail: `${outputDir} \u4E0D\u53EF\u5199`, fix: "\u6539\u914D\u7F6E\u91CC\u7684 outputDir\uFF0C\u6216\u7ED9\u5B83\u5199\u6743\u9650\u3002" }
        ];
        if (hostErrors.length > 0) {
          items.push({
            id: "host",
            title: "\u5BBF\u4E3B\u63A5\u53E3\u5951\u7EA6",
            level: hostErrors.some((e) => e.severity === "fatal") ? "fail" : "warn",
            detail: `\u68C0\u6D4B\u5230 ${hostErrors.length} \u9879\u5BBF\u4E3B\u5951\u7EA6\u5F02\u5E38`
          });
        }
        return {
          ok: !items.some((item) => item.level === "fail"),
          items,
          ...hostErrors.length > 0 ? { hostContractErrors: [...hostErrors] } : {}
        };
      },
      terminalSince: () => ({ lines: [], cursor: 0, dropped: 0, epoch: "cloud-runninghub" }),
      clearTerminal: () => {
      },
      discover: async () => ({ probedEndpoints: [], installCandidates: [] })
    }
  };
}

// packages/core/src/driver/local-driver.ts
function createLocalDriver(deps) {
  const {
    settings,
    client,
    supervisor,
    terminal,
    runs,
    workflowsDir: workflowsDir2,
    outputDir,
    uploadsDir,
    materialRegistry,
    resolveHostDirs,
    assertWritable,
    resolveOutputDirFor,
    logger
  } = deps;
  const delegates = deps.delegates ?? {};
  return {
    mode: "local",
    capabilities: {
      graphEdit: true,
      localService: true,
      wsPreview: true,
      workflowBundle: true,
      objectInfo: true
    },
    workflows: createWorkflowOps({
      workflowsDir: workflowsDir2,
      getObjectInfo: (refresh = false, opts) => client.objectInfo(refresh, opts),
      lastInfoWasCached: () => client.lastInfoWasCached,
      logger,
      allowObjectInfo: true
    }),
    runs: createComfyClientRunsOps({
      client,
      settings,
      runs,
      outputDir,
      assertWritable,
      resolveOutputDirFor,
      logger
    }),
    assets: createAssetsOps({ settings, outputDir, resolveHostDirs, delegates }),
    materials: createMaterialsOps({ materialRegistry, uploadsDir, delegates }),
    nodes: {
      baseUrl: () => supervisor.status().baseUrl,
      status: () => supervisor.status(),
      start: () => supervisor.ensureReady(),
      stop: () => supervisor.stop(),
      recheckExternal: () => supervisor.recheckExternal(),
      objectInfo: (refresh = false, options) => client.objectInfo(refresh, options),
      lastInfoWasCached: () => client.lastInfoWasCached,
      systemStats: (options) => client.systemStats(options),
      queue: () => client.queue(),
      doctor: async (options) => {
        const refresh = options?.refresh ?? true;
        let info = null;
        try {
          info = await client.objectInfo(refresh, { timeoutMs: 2e3, skipEnsure: true });
        } catch {
          info = null;
        }
        const hostContractErrors = options?.hostContractErrors ?? delegates.hostContractErrors?.();
        return await runDoctor({
          baseUrl: () => supervisor.status().baseUrl,
          systemStats: () => client.systemStats({ timeoutMs: 2e3, skipEnsure: true }),
          objectInfo: async () => info,
          workflowCount: () => readWorkflowCount(workflowsDir2),
          outputDir,
          assertWritable: (dir) => assertWritable(dir),
          ...hostContractErrors === void 0 ? {} : { hostContractErrors }
        });
      },
      terminalSince: (since) => terminal.since(since),
      clearTerminal: () => terminal.clear(),
      discover: () => discoverComfyInstances({ currentBaseUrl: supervisor.status().baseUrl })
    }
  };
}

// packages/core/src/driver/index.ts
function createWorkbenchDriver(deps) {
  if (deps.settings.mode === "remote") {
    const endpoint = deps.settings.remote.endpoint;
    if (endpoint === "") {
      throw new Error('mode="remote" \u5FC5\u987B\u914D\u7F6E remote.endpoint\uFF08\u4F8B\u5982 http://127.0.0.1:8090\uFF09\u3002');
    }
    throw new Error(`RemoteDriver \u5C1A\u672A\u63A5\u901A\uFF08endpoint=${endpoint}\uFF09\uFF1B\u5F53\u524D\u7248\u672C\u4EC5 local / cloud \u6A21\u5F0F\u53EF\u76F4\u63A5\u8FD0\u884C\uFF0C\u5C06\u5728 comfyui-workbench-server M2 \u9636\u6BB5\u6FC0\u6D3B remote\u3002`);
  }
  if (deps.settings.mode === "cloud") {
    const { provider, endpoint, apiKey } = deps.settings.cloud;
    if (provider === "none") {
      throw new Error('mode="cloud" \u5FC5\u987B\u914D\u7F6E cloud.provider\uFF08comfy-cloud / runninghub / custom-comfy\uFF09\u3002');
    }
    if (endpoint === "") {
      throw new Error(`mode="cloud"\uFF08provider=${provider}\uFF09\u5FC5\u987B\u914D\u7F6E\u5408\u6CD5\u7684 https:// cloud.endpoint\u3002`);
    }
    if ((provider === "comfy-cloud" || provider === "runninghub") && apiKey === "") {
      throw new Error(`mode="cloud"\uFF08provider=${provider}\uFF09\u5FC5\u987B\u914D\u7F6E cloud.apiKey\u3002`);
    }
    const cloudDeps = {
      settings: deps.settings,
      runs: deps.runs,
      workflowsDir: deps.workflowsDir,
      outputDir: deps.outputDir,
      uploadsDir: deps.uploadsDir,
      materialRegistry: deps.materialRegistry,
      ...deps.cloudClient === void 0 ? {} : { client: deps.cloudClient },
      ...deps.resolveHostDirs === void 0 ? {} : { resolveHostDirs: deps.resolveHostDirs },
      assertWritable: deps.assertWritable,
      ...deps.resolveOutputDirFor === void 0 ? {} : { resolveOutputDirFor: deps.resolveOutputDirFor },
      ...deps.logger === void 0 ? {} : { logger: deps.logger },
      ...deps.delegates === void 0 ? {} : { delegates: deps.delegates }
    };
    if (provider === "runninghub") return createRunningHubDriver(cloudDeps);
    return createCloudComfyDriver(cloudDeps);
  }
  if (deps.client === void 0 || deps.supervisor === void 0 || deps.terminal === void 0) {
    throw new Error('mode="local" \u9700\u8981 client\u3001supervisor \u4E0E terminal \u4F9D\u8D56\u3002');
  }
  return createLocalDriver({
    ...deps,
    client: deps.client,
    supervisor: deps.supervisor,
    terminal: deps.terminal
  });
}

// packages/core/src/assets/assets/dedupe.ts
import crypto8 from "node:crypto";
import fs36 from "node:fs";

// packages/core/src/assets/scan/collect.ts
import fs38 from "node:fs";
import path38 from "node:path";

// packages/core/src/assets/scan/embedded.ts
import fs37 from "node:fs";
import path37 from "node:path";

// packages/core/src/assets/scan/sidecar.ts
import fs39 from "node:fs";
import "node:path";

// packages/core/src/assets/scan/list-item.ts
import path40 from "node:path";

// packages/core/src/assets/scan/mime.ts
import path41 from "node:path";

// packages/core/src/assets/assets/service.ts
import fs42 from "node:fs";
import path44 from "node:path";

// packages/core/src/assets/assets/thumbs.ts
import crypto9 from "node:crypto";
import fs40 from "node:fs";
import { createRequire } from "node:module";
import os2 from "node:os";
import path42 from "node:path";
import { pathToFileURL } from "node:url";

// packages/core/src/assets/assets/trash.ts
import fs41 from "node:fs";
import path43 from "node:path";

// packages/core/src/assets/store/index-file.ts
import fs43 from "node:fs";
import path45 from "node:path";
function indexPath() {
  return path45.join(pluginDataDir(), "assets.jsonl");
}
var AssetIndex = class {
  file;
  rows = /* @__PURE__ */ new Map();
  loadedAt = 0;
  dirty = false;
  /** 自上次压实以来的追加次数。 */
  appends = 0;
  /** 索引变更监听（跨 bundle 共享同一个 AssetIndex 实例时，用来通知相册清扫描缓存）。 */
  listeners = /* @__PURE__ */ new Set();
  constructor(file = indexPath()) {
    this.file = file;
  }
  /**
   * 订阅索引写入（`add` / `remove` / `rewrite`）。
   *
   * 为什么放这里而不是直接调 `clearScanCache()`：工具 entry 与相册 entry 是独立 bundle，
   * `scanCache` 是相册 bundle 内的模块级 Map，工具侧直接清的是自己那份空 Map；
   * 而 `rt.index` 挂在共享运行时上，全插件共用同一个实例。
   */
  onMutate(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  notify() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
      }
    }
  }
  /** 从磁盘加载（带 2 秒缓存）。 */
  ensureLoaded() {
    const now = Date.now();
    if (now - this.loadedAt < 2e3 && !this.dirty) return;
    this.rows.clear();
    let text = "";
    try {
      text = fs43.readFileSync(this.file, "utf8");
    } catch {
      this.loadedAt = now;
      return;
    }
    for (const line of text.split("\n")) {
      if (line.trim() === "") continue;
      try {
        const record = JSON.parse(line);
        if (typeof record.path === "string") this.rows.set(record.path, record);
      } catch {
      }
    }
    this.loadedAt = now;
    this.dirty = false;
  }
  /** 追加一条（同路径覆盖内存里的旧值，文件里以后再写为准）。 */
  add(record) {
    this.ensureLoaded();
    this.rows.set(record.path, record);
    ensureDir(path45.dirname(this.file));
    fs43.appendFileSync(this.file, `${JSON.stringify(record)}
`, "utf8");
    this.dirty = true;
    this.loadedAt = Date.now();
    this.notify();
  }
  /** 批量登记。 */
  addMany(records) {
    for (const record of records) this.add(record);
  }
  /** 移除一个路径的索引行。 */
  remove(target) {
    this.ensureLoaded();
    if (!this.rows.has(target)) return;
    this.rows.delete(target);
    this.rewrite();
  }
  /** 当前全部记录。 */
  all() {
    this.ensureLoaded();
    return [...this.rows.values()];
  }
  /**
   * 检索。
   *
   * 排序固定 `createdAt` 倒序；游标是上一页最后一条的 createdAt（文件会变，offset 会跳项）。
   */
  search(query) {
    this.ensureLoaded();
    const q = (query.q ?? "").trim().toLowerCase();
    const tags = query.tag ?? [];
    let items = [...this.rows.values()].filter((record) => {
      if (query.status !== void 0 && record.status !== query.status) return false;
      if (query.workflow !== void 0 && record.workflowId !== query.workflow) return false;
      if (query.kind !== void 0) {
        const media = /^(image|video|audio)\//;
        if (query.kind === "file") {
          if (media.test(record.mime)) return false;
        } else if (!record.mime.startsWith(`${query.kind}/`)) {
          return false;
        }
      }
      if (tags.length > 0 && !tags.every((tag) => record.tags.includes(tag))) return false;
      if (query.since !== void 0 && record.createdAt < query.since) return false;
      if (query.until !== void 0 && record.createdAt > query.until) return false;
      if (q !== "") {
        const haystack = `${record.path} ${record.workflowId} ${record.tags.join(" ")}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    items.sort((a, b) => a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);
    if (query.cursor !== void 0) items = items.filter((record) => record.createdAt < query.cursor);
    const limit = Math.min(200, Math.max(1, query.limit ?? 60));
    const page = items.slice(0, limit);
    const last = page[page.length - 1];
    return { items: page, next: items.length > limit && last !== void 0 ? last.createdAt : void 0 };
  }
  /** 用给定记录整体重写索引（压实 / 重建都走它）。 */
  rewrite(records) {
    const list = records ?? [...this.rows.values()];
    ensureDir(path45.dirname(this.file));
    const body = list.map((record) => JSON.stringify(record)).join("\n");
    fs43.writeFileSync(this.file, body === "" ? "" : `${body}
`, "utf8");
    this.rows = new Map(list.map((record) => [record.path, record]));
    this.loadedAt = Date.now();
    this.dirty = false;
    this.notify();
  }
  /** 现有行数（用于是否需要压实的判断）。 */
  get size() {
    this.ensureLoaded();
    return this.rows.size;
  }
};

// packages/core/src/assets/store/rebuild.ts
import fs44 from "node:fs";
import path46 from "node:path";

// packages/dsh/src/components-manifest.ts
var WORKBENCH_TABS = [
  { id: "assets", component: "panel.gallery", label: "tabAssets" },
  { id: "workflow", component: "panel.workflow", label: "tabWorkflowAdmin" },
  { id: "materials", component: "panel.materials", label: "tabMaterials" },
  { id: "tags", component: "panel.tags", label: "tabTags" },
  { id: "cloud", component: "panel.cloud", label: "tabCloud" },
  { id: "terminal", component: "panel.terminal", label: "tabTerminal" }
];
var MATERIAL_SUB_COMPONENTS = [
  "panel.personal",
  "panel.atlas",
  "panel.costumes",
  "panel.poses",
  "panel.characters"
];
var TOOL_COMPONENTS = [
  "tool.generate",
  "tool.workflow-edit",
  "tool.danbooru"
];
var PANEL_COMPONENTS = [
  ...WORKBENCH_TABS.map((tab) => tab.component),
  ...MATERIAL_SUB_COMPONENTS
];
var ALL_COMPONENT_IDS = [
  ...PANEL_COMPONENTS,
  ...TOOL_COMPONENTS
];

// packages/dsh/src/http/router.ts
var router_exports = {};
__export(router_exports, {
  PREFIX: () => PREFIX2,
  createDispatch: () => createDispatch
});
var PREFIX2 = "/comfyui-workbench/api";
function createDispatch(getRoutes) {
  return async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const sub = url.pathname.slice(PREFIX2.length) || "/";
      if (sub === "/") {
        sendJson(res, 200, { ok: true, plugin: "dsh-comfyui-workbench" });
        return;
      }
      const { exact, prefix } = getRoutes();
      let matched = exact[sub];
      if (matched === void 0 && prefix !== void 0) {
        const hit = [...prefix].sort((a, b) => b.base.length - a.base.length).find((item) => sub.startsWith(item.base));
        if (hit !== void 0) matched = hit;
      }
      if (matched === void 0) {
        sendJson(res, 404, { ok: false, error: "unknown-route", message: `\u6CA1\u6709\u8FD9\u4E2A\u63A5\u53E3\uFF1A${sub}` });
        return;
      }
      if (!isMethodAllowed(matched.methods, req.method)) {
        const display = matched.methods.filter((m) => m !== "HEAD");
        res.setHeader("Allow", matched.methods.join(", "));
        sendJson(res, 405, {
          ok: false,
          error: "method-not-allowed",
          message: display.length === 1 && display[0] === "GET" ? "\u8FD9\u4E2A\u63A5\u53E3\u662F\u53EA\u8BFB\u7684\u3002" : `\u8FD9\u4E2A\u63A5\u53E3\u53EA\u63A5\u53D7 ${display.join(" / ")}\u3002`
        });
        return;
      }
      await matched.handle(url, res, req);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: "internal", message });
      else res.destroy();
    }
  };
}

// packages/dsh/src/runtime.ts
var SHARED_PROP = "__dshComfyuiWorkbench";
function sharedOf(ctx) {
  const earlyErrors = [];
  const anchor = resolveHostRoot(ctx, void 0, (err) => earlyErrors.push(err));
  let slot = anchor[SHARED_PROP];
  if (slot === void 0) {
    slot = {
      current: void 0,
      refs: 0,
      tables: /* @__PURE__ */ new Map(),
      httpMounted: false,
      contractCollector: createHostContractCollector()
    };
    anchor[SHARED_PROP] = slot;
  }
  for (const err of earlyErrors) slot.contractCollector.record(err, "degraded");
  return slot;
}
function mountRoutes(ctx, componentId, table) {
  const tables = sharedOf(ctx).tables;
  tables.set(componentId, table);
  return () => {
    tables.delete(componentId);
  };
}
function mergedRoutes(ctx) {
  const exact = {};
  const prefix = [];
  for (const table of sharedOf(ctx).tables.values()) {
    Object.assign(exact, table.exact);
    if (table.prefix !== void 0) prefix.push(...table.prefix);
  }
  return { exact, prefix };
}
function ensureHttp(ctx, rt) {
  const shared = sharedOf(ctx);
  if (shared.httpMounted) return;
  const server = ctx.get?.("webServer");
  if (server === void 0 || server === null) {
    rt.warn("[comfyui-workbench] \u62FF\u4E0D\u5230 webServer \u670D\u52A1\uFF0C\u9762\u677F\u63A5\u53E3\u672A\u6CE8\u518C\u3002");
    return;
  }
  if (typeof server.register !== "function") {
    const err = new HostContractError({
      surface: "server",
      capability: "webServer",
      feature: "register",
      expected: "function",
      actual: describeActual(typeof server === "object" ? server.register ?? server : server)
    });
    rt.recordHostContractError(err, "fatal");
    throw err;
  }
  const { createDispatch: createDispatch2, PREFIX: PREFIX3 } = router_exports;
  try {
    const dispose = server.register({ kind: "prefix", path: PREFIX3, handler: createDispatch2(() => mergedRoutes(ctx)) });
    shared.httpMounted = true;
    if (typeof dispose === "function" && typeof ctx.effect === "function") {
      ctx.effect(() => () => {
        shared.httpMounted = false;
        dispose();
      }, "comfyui-workbench: http prefix");
    }
    rt.info(`[comfyui-workbench] API \u5C31\u7EEA\uFF1A${PREFIX3}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes("duplicate prefix route")) throw error;
    rt.info("[comfyui-workbench] HTTP \u524D\u7F00\u5DF2\u5B58\u5728\uFF08\u91CD\u8F7D\uFF09\uFF0C\u6CBF\u7528\u73B0\u6709\u5B9E\u4F8B");
  }
}
function acquire(ctx, config) {
  const shared = sharedOf(ctx);
  shared.refs += 1;
  shared.currentCaller = ctx;
  if (shared.current !== void 0) return shared.current;
  shared.httpMounted = false;
  shared.current = create(ctx, config);
  return shared.current;
}
function release(ctx) {
  const shared = sharedOf(ctx);
  shared.current?.runs.flush();
  shared.refs -= 1;
  if (shared.refs > 0 || shared.current === void 0) return;
  shared.current.supervisor.dispose();
  stopAllWatchers();
  shared.tables.clear();
  shared.current = void 0;
  shared.refs = 0;
}
function create(ctx, config) {
  const baseSettings = resolveSettings(config, process.env);
  const initialCloud = resolveEffectiveCloudSettings(baseSettings, process.env, {
    filePath: cloudProfilesPath(pluginDataDir())
  });
  let settings = initialCloud.settings;
  let activeCloudProfile = initialCloud.activeProfile;
  const logger = resolveLogger(ctx, "comfyui-workbench");
  const warn = (message) => {
    logger?.warn?.(message);
  };
  const info = (message) => {
    logger?.info?.(message);
  };
  const contractCollector = sharedOf(ctx).contractCollector;
  const recordHostContractError = (error, severity = "degraded") => {
    contractCollector.record(error, severity);
    warn(error.message);
  };
  const flowDir = settings.workflowsDir ?? workflowsDir();
  const uploadsDir = settings.uploadsDir ?? `${pluginDataDir()}/uploads`;
  ensureDir(uploadsDir);
  const { guess, probe: probe2 } = probeWorkspace(ctx, (err) => recordHostContractError(err, "degraded"));
  const projectDir = guess !== void 0 && guess.source !== "cwd" ? guess.dir : void 0;
  const resolved = resolveOutputDir2(settings.outputDir, guess, pluginDataDir());
  const outputDir = resolved.dir;
  ensureDir(outputDir);
  const sessionOutputDirs = /* @__PURE__ */ new Set();
  const resolveSessionDirFor = (agent) => sessionWorkspaceDir(ctx, agent, (err) => recordHostContractError(err, "degraded"));
  const resolveOutputDirFromSession = (sessionDir) => {
    if (settings.outputDir !== null) return settings.outputDir;
    if (sessionDir === void 0 || sessionDir === "") return outputDir;
    const dir = path47.join(sessionDir, "comfyui-output");
    ensureDir(dir);
    const normalized = canonical(dir);
    sessionOutputDirs.add(normalized);
    return normalized;
  };
  const resolveOutputDirFor = (sessionOrAgent) => resolveOutputDirFromSession(
    typeof sessionOrAgent === "string" ? sessionOrAgent : resolveSessionDirFor(sessionOrAgent)
  );
  const terminal = new TerminalBuffer(2e3);
  const runs = new RunRegistry(outputDir);
  const supervisor = new ComfySupervisor({
    baseUrl: settings.baseUrl,
    autoDetect: settings.autoDetect,
    autoStart: settings.autoStart,
    ...settings.startCommand.length === 0 ? {} : { startCommand: settings.startCommand },
    readyTimeoutMs: settings.readyTimeoutMs,
    idleShutdownMs: settings.idleShutdownMs,
    logger,
    onOutput: (stream, text) => terminal.push(stream, text)
  });
  const logTailRef = { current: void 0 };
  const pumpLog = () => {
    if (settings.mode !== "local") return;
    if (supervisor.status().managed) return;
    const installDir = supervisor.installDirOf();
    const file = LogTail.locate(installDir);
    if (file === void 0) return;
    if (logTailRef.current === void 0 || logTailRef.current.path !== file) {
      logTailRef.current = new LogTail(file);
      terminal.push("out", `\u2014\u2014 \u4EE5\u4E0B\u6765\u81EA\u65E5\u5FD7\u6587\u4EF6 ${file} \u2014\u2014
`);
    }
    const chunk = logTailRef.current.poll();
    if (chunk !== "") terminal.push("out", chunk);
  };
  const logTimer = setInterval(pumpLog, 2e3);
  logTimer.unref?.();
  pumpLog();
  onHostDispose(ctx, "runtime: log pump", () => {
    clearInterval(logTimer);
  });
  const client = new ComfyClient({
    baseUrl: () => supervisor.status().baseUrl,
    headers: settings.headers,
    requestTimeoutMs: settings.timeoutMs,
    viewTimeoutMs: settings.viewTimeoutMs,
    ensure: () => supervisor.ensureReady()
  });
  const index = settings.indexFile === null ? new AssetIndex() : new AssetIndex(settings.indexFile);
  const rootsSettings = { ...settings, resolvedOutputDir: outputDir };
  const resolveHostDirs = () => collectHostRootDirs(ctx, (err) => recordHostContractError(err, "degraded"));
  const assertWritableFromSession = (dir, sessionDir) => {
    const roots = rootsOf(rootsSettings, resolveHostDirs());
    if (roots.length === 0) return;
    if (isAuthorized(dir, roots)) return;
    if (sessionDir !== void 0 && sessionDir !== "") {
      const sessionOutput = canonical(path47.join(sessionDir, "comfyui-output"));
      sessionOutputDirs.add(sessionOutput);
      if (isAuthorized(dir, [...roots, { path: sessionOutput, label: "session-output", kind: "workspace" }])) return;
    }
    throw new Error(`\u8F93\u51FA\u76EE\u5F55\u4E0D\u5728\u6388\u6743\u8303\u56F4\u5185\uFF1A${dir}\u3002\u8BF7\u5728\u914D\u7F6E\u7684 assetRoots \u91CC\u52A0\u4E0A\u5B83\uFF0C\u6216\u6539\u7528 workspace \u5185\u7684\u76EE\u5F55\u3002`);
  };
  const assertWritable = (dir, sessionOrAgent) => assertWritableFromSession(
    dir,
    typeof sessionOrAgent === "string" ? sessionOrAgent : resolveSessionDirFor(sessionOrAgent)
  );
  const track = (dispose) => {
    if (typeof dispose !== "function") return;
    const owner = sharedOf(ctx).currentCaller ?? ctx;
    if (typeof owner.effect === "function") owner.effect(() => dispose, "comfyui-workbench: disposer");
  };
  info(`[comfyui-workbench] \u8FD0\u884C\u65F6\u5C31\u7EEA\uFF1A\u4EA7\u7269 ${outputDir}\uFF08\u6765\u6E90 ${resolved.source}\uFF09`);
  const materialRegistry = createMaterialRegistry();
  const driverDelegates = {
    hostContractErrors: () => contractCollector.list()
  };
  const buildDriver = (targetSettings) => createWorkbenchDriver({
    settings: targetSettings,
    ...targetSettings.mode === "local" ? { client, supervisor, terminal } : {},
    runs,
    workflowsDir: flowDir,
    outputDir,
    uploadsDir,
    materialRegistry,
    resolveHostDirs,
    assertWritable: assertWritableFromSession,
    resolveOutputDirFor: resolveOutputDirFromSession,
    logger,
    delegates: driverDelegates
  });
  let driverRef;
  try {
    driverRef = { current: buildDriver(settings) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    warn(`[comfyui-workbench] \u4E91\u7AEF\u9A71\u52A8\u521D\u59CB\u5316\u5931\u8D25\uFF08${reason}\uFF09\uFF0C\u5DF2\u81EA\u52A8\u964D\u7EA7\u5230\u672C\u673A\u6A21\u5F0F\u4EE5\u4FBF\u6253\u5F00\u9762\u677F\u4FEE\u590D\u914D\u7F6E\u3002`);
    activeCloudProfile = null;
    try {
      settings = baseSettings;
      driverRef = { current: buildDriver(baseSettings) };
    } catch {
      const localFallback = { ...baseSettings, mode: "local" };
      settings = localFallback;
      driverRef = { current: buildDriver(localFallback) };
    }
  }
  const MAX_TASK_DRIVERS = 200;
  const taskDrivers = /* @__PURE__ */ new Map();
  const rememberTaskDriver = (promptId, drv) => {
    if (promptId === "") return;
    if (taskDrivers.has(promptId)) taskDrivers.delete(promptId);
    if (taskDrivers.size >= MAX_TASK_DRIVERS) {
      let evictKey;
      for (const key of taskDrivers.keys()) {
        const st = runs.get(key)?.state;
        if (st !== "queued" && st !== "running") {
          evictKey = key;
          break;
        }
      }
      if (evictKey === void 0) evictKey = taskDrivers.keys().next().value;
      if (evictKey !== void 0) taskDrivers.delete(evictKey);
    }
    taskDrivers.set(promptId, drv);
  };
  const liveRuns = {
    list: (filter) => driverRef.current.runs.list(filter),
    get: (promptId) => driverRef.current.runs.get(promptId),
    activeCount: () => driverRef.current.runs.activeCount(),
    preview: (promptId) => driverRef.current.runs.preview(promptId),
    submit: async (input) => {
      const target = driverRef.current;
      try {
        const outcome = await target.runs.submit({
          ...input,
          onSubmitted: (promptId) => {
            rememberTaskDriver(promptId, target);
            input.onSubmitted?.(promptId);
          }
        });
        rememberTaskDriver(outcome.promptId, target);
        return outcome;
      } catch (error) {
        const failedId = promptIdOf(error);
        if (failedId !== void 0) rememberTaskDriver(failedId, target);
        throw error;
      }
    },
    poll: async (promptId, opts) => {
      const target = taskDrivers.get(promptId) ?? driverRef.current;
      if (target.runs.poll === void 0) {
        throw new Error("\u5F53\u524D\u9A71\u52A8\u672A\u5B9E\u73B0 runs.poll \u7EED\u67E5\u80FD\u529B\u3002");
      }
      return await target.runs.poll(promptId, opts);
    },
    cancel: async (promptId) => {
      const target = taskDrivers.get(promptId) ?? driverRef.current;
      return target.runs.cancel !== void 0 ? await target.runs.cancel(promptId) : await target.runs.interrupt();
    },
    recordSubmit: (promptId, workflowId, batchId, callId) => {
      rememberTaskDriver(promptId, driverRef.current);
      driverRef.current.runs.recordSubmit(promptId, workflowId, batchId, callId);
    },
    recordUpdate: (promptId, patch) => driverRef.current.runs.recordUpdate(promptId, patch),
    recordUpsert: (promptId, workflowId, patch, options) => {
      const target = driverRef.current.runs;
      if (target.recordUpsert !== void 0) return target.recordUpsert(promptId, workflowId, patch, options);
      if (target.get(promptId) !== void 0) {
        target.recordUpdate(promptId, patch);
        return true;
      }
      target.recordSubmit(promptId, workflowId);
      target.recordUpdate(promptId, patch);
      return true;
    },
    interrupt: async () => {
      const active = runs.list({ limit: 200 }).filter((r) => r.state === "queued" || r.state === "running");
      if (active.length === 0) return await driverRef.current.runs.interrupt();
      const groups = /* @__PURE__ */ new Map();
      for (const row of active) {
        const target = taskDrivers.get(row.promptId) ?? driverRef.current;
        const list = groups.get(target);
        if (list !== void 0) list.push(row);
        else groups.set(target, [row]);
      }
      const results = [];
      for (const [target, rows] of groups) {
        if (!target.capabilities.objectInfo) {
          const perTask = await Promise.all(rows.map(async (row) => {
            const ok = target.runs.cancel !== void 0 ? await target.runs.cancel(row.promptId) : await target.runs.interrupt();
            if (ok) {
              markInterrupted(row.promptId);
              stopWatcher(row.promptId, { cancelled: true });
            }
            return ok;
          }));
          results.push(perTask.some(Boolean));
        } else {
          const ok = await target.runs.interrupt();
          if (ok) {
            for (const row of rows) {
              if (row.state !== "running") continue;
              markInterrupted(row.promptId);
              runs.update(row.promptId, {
                state: "cancelled",
                finishedAt: Date.now(),
                queuePosition: void 0,
                progress: void 0,
                error: { code: "execution_interrupted", message: "\u4EFB\u52A1\u5DF2\u88AB\u7528\u6237\u624B\u52A8\u4E2D\u65AD\u3002" }
              });
              stopWatcher(row.promptId, { cancelled: true });
            }
          }
          results.push(ok);
        }
      }
      return results.some(Boolean);
    },
    free: () => driverRef.current.runs.free(),
    assertWritable: (dir, sessionDir) => driverRef.current.runs.assertWritable(dir, sessionDir),
    resolveOutputDir: (sessionDir) => driverRef.current.runs.resolveOutputDir(sessionDir)
  };
  const liveDriver = {
    get mode() {
      return driverRef.current.mode;
    },
    get capabilities() {
      return driverRef.current.capabilities;
    },
    get workflows() {
      return driverRef.current.workflows;
    },
    runs: liveRuns,
    get assets() {
      return driverRef.current.assets;
    },
    get materials() {
      return driverRef.current.materials;
    },
    get nodes() {
      return driverRef.current.nodes;
    }
  };
  const rt = {
    get settings() {
      return settings;
    },
    set settings(next) {
      settings = next;
    },
    client,
    supervisor,
    terminal,
    runs,
    index,
    flowDir,
    outputDir,
    resolveOutputDirFor,
    resolveSessionDirFor,
    projectDir,
    sessionOutputDirs,
    outputSource: resolved.source,
    outputProbe: probe2,
    uploadsDir,
    assertWritable,
    logger,
    warn,
    info,
    track,
    materialRegistry,
    driver: liveDriver,
    get activeCloudProfile() {
      return activeCloudProfile;
    },
    refreshDriver: (options) => {
      const next = resolveEffectiveCloudSettings(baseSettings, process.env, {
        filePath: cloudProfilesPath(pluginDataDir()),
        ...options?.store === void 0 ? {} : { store: options.store }
      });
      const nextDriver = buildDriver(next.settings);
      options?.commit?.();
      settings = next.settings;
      activeCloudProfile = next.activeProfile;
      client.invalidateObjectInfo();
      driverRef.current = nextDriver;
      info(`[comfyui-workbench] \u9A71\u52A8\u70ED\u5207\u6362\u5B8C\u6210\uFF1Amode=${driverRef.current.mode}${activeCloudProfile !== null ? ` (${activeCloudProfile.name})` : ""}`);
    },
    isPerTaskPrompt: (promptId) => !(taskDrivers.get(promptId) ?? driverRef.current).capabilities.objectInfo,
    driverDelegates,
    tools: { registered: [], failed: [], skipped: [] },
    get hostContractErrors() {
      return contractCollector.list();
    },
    recordHostContractError
  };
  return rt;
}

// packages/dsh/src/entries/workflow.ts
function warnDisabled(id) {
  console.warn(`[comfyui-workbench] \u7EC4\u4EF6 ${id} \u5DF2\u6309\u914D\u7F6E\u5173\u95ED\u3002`);
}
var name = "dsh-comfyui-workbench:workflow";
var inject = ["webServer", "workspaceRegistry"];
function recordFailure(error) {
  const message = error instanceof Error ? `${error.message}
${error.stack ?? ""}` : String(error);
  try {
    const dir = path48.join(process.env.USERPROFILE ?? os3.homedir(), ".dsh-comfyui-workbench");
    fs45.mkdirSync(dir, { recursive: true });
    fs45.writeFileSync(path48.join(dir, "last-error.log"), `[${(/* @__PURE__ */ new Date()).toISOString()}] workflow entry
${message}
`, "utf8");
  } catch {
  }
}
function apply(ctx, config) {
  try {
    applyInner(ctx, config);
  } catch (error) {
    recordFailure(error);
    throw error;
  }
}
function applyInner(ctx, config) {
  if (new Set(resolveSettings(config, process.env).disabledComponents).has("panel.workflow")) {
    warnDisabled("panel.workflow");
    return;
  }
  const rt = acquire(ctx, config);
  onHostDispose(ctx, "workflow: runtime", () => release(ctx));
  ensureHttp(ctx, rt);
  const routes = createWorkflowRoutes({
    driver: rt.driver,
    client: rt.client,
    supervisor: rt.supervisor,
    workflowDir: rt.flowDir,
    settings: rt.settings,
    getSettings: () => rt.settings,
    isPerTaskPrompt: (id) => rt.isPerTaskPrompt(id),
    assertWritable: rt.assertWritable,
    defaultOutputDir: rt.outputDir,
    ...rt.projectDir === void 0 ? {} : { sessionDir: () => rt.projectDir },
    runs: rt.runs,
    // 后台 sweep 与 /ws 进度订阅的降级都靠它留痕；漏了就只有"静默没有百分比"。
    logger: rt.logger,
    // 面板开关（progressStream）：每次提交时读，改完下一次就生效，不用重启。
    toggles: { read: readToggles },
    getExporter: () => rt.exportWorkflows,
    hostContractErrors: () => rt.hostContractErrors,
    // 面板 /run 的产物由后台 sweep 收，索引登记只能从这里注入
    ...rt.index === void 0 ? {} : { index: rt.index }
  });
  const table = {
    exact: routes.exact,
    prefix: [{ base: "/workflows/", ...route(["GET", "POST", "DELETE"], routes.byId) }]
  };
  mountHostRoutes(ctx, "workflow: routes", () => mountRoutes(ctx, "panel.workflow", table));
  rt.info("[comfyui-workbench] \u5DE5\u4F5C\u6D41\u7BA1\u7406\u5DF2\u4E0A\u7EBF");
}
export {
  apply,
  inject,
  name
};
