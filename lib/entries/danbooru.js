var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};

// packages/core/src/foundation/config.ts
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
var DEFAULT_CACHE_MS, DEFAULT_BASE_URL, DEFAULT_POSES_ORIGIN, DEFAULT_ATLAS_ORIGIN, ENV_KEYS;
var init_config = __esm({
  "packages/core/src/foundation/config.ts"() {
    "use strict";
    DEFAULT_CACHE_MS = 3e4;
    DEFAULT_BASE_URL = "http://127.0.0.1:8188";
    DEFAULT_POSES_ORIGIN = "https://ai-pose-gallery.anhao.app";
    DEFAULT_ATLAS_ORIGIN = "https://gladosai.github.io/female-appearance-atlas";
    ENV_KEYS = [
      ["COMFYUI_URL", "baseUrl"],
      ["COMFYUI_BASE_URL", "baseUrl"],
      ["COMFYUI_TIMEOUT_MS", "timeoutMs"],
      ["COMFYUI_RUN_WAIT", "runWait"],
      ["COMFYUI_NOTIFY_MODE", "notifyMode"],
      ["CWB_MODE", "mode"]
    ];
  }
});

// packages/core/src/foundation/paths.ts
import fs from "node:fs";
import path from "node:path";
function homeDir() {
  return process.env.USERPROFILE ?? process.env.HOME ?? "";
}
function pluginDataDir() {
  return path.join(homeDir(), ".dsh-comfyui-workbench");
}
function foldPathCase(value) {
  return process.platform === "win32" ? value.toLowerCase() : value;
}
var init_paths = __esm({
  "packages/core/src/foundation/paths.ts"() {
    "use strict";
  }
});

// packages/core/src/tools/types.ts
function asString(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}
var init_types = __esm({
  "packages/core/src/tools/types.ts"() {
    "use strict";
  }
});

// packages/core/src/workflow/detect.ts
var init_detect = __esm({
  "packages/core/src/workflow/detect.ts"() {
    "use strict";
  }
});

// packages/core/src/workflow/from-ui.ts
var init_from_ui = __esm({
  "packages/core/src/workflow/from-ui.ts"() {
    "use strict";
  }
});

// packages/core/src/workflow/infer.ts
var init_infer = __esm({
  "packages/core/src/workflow/infer.ts"() {
    "use strict";
  }
});

// packages/core/src/workflow/variables.ts
var init_variables = __esm({
  "packages/core/src/workflow/variables.ts"() {
    "use strict";
  }
});

// packages/core/src/workflow/surface.ts
import crypto from "node:crypto";
var init_surface = __esm({
  "packages/core/src/workflow/surface.ts"() {
    "use strict";
    init_infer();
    init_variables();
  }
});

// packages/core/src/foundation/process-state.ts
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
var PREFIX;
var init_process_state = __esm({
  "packages/core/src/foundation/process-state.ts"() {
    "use strict";
    PREFIX = "dsh-comfyui-workbench:slot:";
  }
});

// packages/core/src/workflow/skill.ts
import crypto2 from "node:crypto";
import fs6 from "node:fs";
import path6 from "node:path";
var SKILL_MAX_BYTES, SKILL_SOFT_WARN_BYTES;
var init_skill = __esm({
  "packages/core/src/workflow/skill.ts"() {
    "use strict";
    init_paths();
    init_process_state();
    SKILL_MAX_BYTES = 16 * 1024;
    SKILL_SOFT_WARN_BYTES = 4 * 1024;
  }
});

// packages/core/src/foundation/zip.ts
import zlib from "node:zlib";
var CRC_TABLE, DEFAULT_MAX_ENTRY_BYTES, DEFAULT_MAX_TOTAL_BYTES;
var init_zip = __esm({
  "packages/core/src/foundation/zip.ts"() {
    "use strict";
    CRC_TABLE = (() => {
      const table = new Int32Array(256);
      for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 3988292384 ^ c >>> 1 : c >>> 1;
        table[n] = c;
      }
      return table;
    })();
    DEFAULT_MAX_ENTRY_BYTES = 16 * 1024 * 1024;
    DEFAULT_MAX_TOTAL_BYTES = 128 * 1024 * 1024;
  }
});

// packages/core/src/workflow/store.ts
import fs7 from "node:fs";
import path7 from "node:path";
var init_store = __esm({
  "packages/core/src/workflow/store.ts"() {
    "use strict";
    init_paths();
    init_detect();
    init_from_ui();
    init_surface();
    init_skill();
  }
});

// packages/core/src/workflow/bundle.ts
import fs8 from "node:fs";
var WORKFLOW_BUNDLE_MAX_BYTES;
var init_bundle = __esm({
  "packages/core/src/workflow/bundle.ts"() {
    "use strict";
    init_zip();
    init_detect();
    init_skill();
    init_store();
    init_surface();
    init_variables();
    WORKFLOW_BUNDLE_MAX_BYTES = 16 * 1024 * 1024;
  }
});

// packages/core/src/workflow/index.ts
var init_workflow = __esm({
  "packages/core/src/workflow/index.ts"() {
    "use strict";
    init_detect();
    init_from_ui();
    init_infer();
    init_surface();
    init_skill();
    init_bundle();
    init_store();
    init_variables();
  }
});

// packages/core/src/comfy/node-index.ts
var init_node_index = __esm({
  "packages/core/src/comfy/node-index.ts"() {
    "use strict";
  }
});

// packages/core/src/run/policy.ts
var SWEEP_MIN_BUDGET_MS, BG_WATCH_MAX_MS;
var init_policy = __esm({
  "packages/core/src/run/policy.ts"() {
    "use strict";
    SWEEP_MIN_BUDGET_MS = 60 * 6e4;
    BG_WATCH_MAX_MS = 60 * 6e4;
  }
});

// packages/core/src/media/constants.ts
var IMAGE_EXTS, VIDEO_EXTS, AUDIO_EXTS, MEDIA_EXTS, SIDECAR_MAX_BYTES, PNG_META_READ_BYTES;
var init_constants = __esm({
  "packages/core/src/media/constants.ts"() {
    "use strict";
    IMAGE_EXTS = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp"]);
    VIDEO_EXTS = /* @__PURE__ */ new Set([".mp4", ".webm", ".mov", ".mkv", ".avi"]);
    AUDIO_EXTS = /* @__PURE__ */ new Set([".mp3", ".wav", ".flac", ".ogg", ".m4a"]);
    MEDIA_EXTS = /* @__PURE__ */ new Set([...IMAGE_EXTS, ...VIDEO_EXTS, ...AUDIO_EXTS]);
    SIDECAR_MAX_BYTES = 8 * 1024 * 1024;
    PNG_META_READ_BYTES = 64 * 1024;
  }
});

// packages/core/src/media/png-text.ts
import fs10 from "node:fs";
import zlib2 from "node:zlib";
var init_png_text = __esm({
  "packages/core/src/media/png-text.ts"() {
    "use strict";
    init_constants();
  }
});

// packages/core/src/run/pending-store.ts
var pending, interrupted;
var init_pending_store = __esm({
  "packages/core/src/run/pending-store.ts"() {
    "use strict";
    init_process_state();
    pending = getProcessSlot("run-pending-context", () => /* @__PURE__ */ new Map());
    interrupted = getProcessSlot("run-interrupted", () => /* @__PURE__ */ new Map());
  }
});

// packages/core/src/comfy/failure-kind.ts
var init_failure_kind = __esm({
  "packages/core/src/comfy/failure-kind.ts"() {
    "use strict";
  }
});

// packages/core/src/comfy/errors.ts
var init_errors = __esm({
  "packages/core/src/comfy/errors.ts"() {
    "use strict";
    init_failure_kind();
  }
});

// packages/core/src/comfy/http-cloud.ts
var init_http_cloud = __esm({
  "packages/core/src/comfy/http-cloud.ts"() {
    "use strict";
    init_errors();
  }
});

// packages/core/src/comfy/queue.ts
var init_queue = __esm({
  "packages/core/src/comfy/queue.ts"() {
    "use strict";
  }
});

// packages/core/src/comfy/client.ts
import crypto3 from "node:crypto";
var init_client = __esm({
  "packages/core/src/comfy/client.ts"() {
    "use strict";
    init_config();
    init_errors();
    init_http_cloud();
    init_queue();
  }
});

// packages/core/src/comfy/supervisor.ts
import { spawn } from "node:child_process";
import fs11 from "node:fs";
import net from "node:net";
import path9 from "node:path";
var init_supervisor = __esm({
  "packages/core/src/comfy/supervisor.ts"() {
    "use strict";
    init_paths();
    init_queue();
  }
});

// packages/core/src/comfy/doctor.ts
import fs12 from "node:fs";
import path10 from "node:path";
var init_doctor = __esm({
  "packages/core/src/comfy/doctor.ts"() {
    "use strict";
  }
});

// packages/core/src/comfy/discover.ts
import fs13 from "node:fs";
import path11 from "node:path";
var init_discover = __esm({
  "packages/core/src/comfy/discover.ts"() {
    "use strict";
    init_paths();
    init_doctor();
    init_supervisor();
  }
});

// packages/core/src/comfy/upload.ts
import fs14 from "node:fs";
import path12 from "node:path";
var init_upload = __esm({
  "packages/core/src/comfy/upload.ts"() {
    "use strict";
    init_errors();
  }
});

// packages/core/src/comfy/models.ts
var init_models = __esm({
  "packages/core/src/comfy/models.ts"() {
    "use strict";
  }
});

// packages/core/src/comfy/catalog.ts
import fs15 from "node:fs";
import "node:path";
var init_catalog = __esm({
  "packages/core/src/comfy/catalog.ts"() {
    "use strict";
  }
});

// packages/core/src/comfy/audit.ts
var init_audit = __esm({
  "packages/core/src/comfy/audit.ts"() {
    "use strict";
    init_models();
    init_workflow();
  }
});

// packages/core/src/comfy/log-tail.ts
import fs16 from "node:fs";
import path14 from "node:path";
var init_log_tail = __esm({
  "packages/core/src/comfy/log-tail.ts"() {
    "use strict";
  }
});

// packages/core/src/comfy/output-buffer.ts
var init_output_buffer = __esm({
  "packages/core/src/comfy/output-buffer.ts"() {
    "use strict";
  }
});

// packages/core/src/comfy/preview-frame.ts
var init_preview_frame = __esm({
  "packages/core/src/comfy/preview-frame.ts"() {
    "use strict";
  }
});

// packages/core/src/comfy/progress.ts
var init_progress = __esm({
  "packages/core/src/comfy/progress.ts"() {
    "use strict";
    init_config();
    init_process_state();
    init_preview_frame();
  }
});

// packages/core/src/comfy/index.ts
var init_comfy = __esm({
  "packages/core/src/comfy/index.ts"() {
    "use strict";
    init_client();
    init_http_cloud();
    init_errors();
    init_errors();
    init_supervisor();
    init_doctor();
    init_discover();
    init_queue();
    init_upload();
    init_models();
    init_catalog();
    init_audit();
    init_failure_kind();
    init_log_tail();
    init_node_index();
    init_output_buffer();
    init_preview_frame();
    init_progress();
    init_doctor();
  }
});

// packages/core/src/run/artifacts.ts
import crypto4 from "node:crypto";
import fs17 from "node:fs";
import path15 from "node:path";
var collecting;
var init_artifacts = __esm({
  "packages/core/src/run/artifacts.ts"() {
    "use strict";
    init_paths();
    init_process_state();
    init_constants();
    init_png_text();
    init_policy();
    init_pending_store();
    init_comfy();
    collecting = getProcessSlot("run-collecting-inflight", () => /* @__PURE__ */ new Map());
  }
});

// packages/core/src/run/runner.ts
var init_runner = __esm({
  "packages/core/src/run/runner.ts"() {
    "use strict";
    init_policy();
    init_artifacts();
    init_pending_store();
    init_progress();
    init_comfy();
    init_variables();
  }
});

// packages/core/src/run/watcher-pool.ts
var watchers, progressStops;
var init_watcher_pool = __esm({
  "packages/core/src/run/watcher-pool.ts"() {
    "use strict";
    init_progress();
    init_process_state();
    init_pending_store();
    watchers = getProcessSlot("run-watchers", () => /* @__PURE__ */ new Map());
    progressStops = getProcessSlot("run-progress-stops", () => /* @__PURE__ */ new Set());
  }
});

// packages/core/src/run/notify.ts
var init_notify = __esm({
  "packages/core/src/run/notify.ts"() {
    "use strict";
    init_policy();
    init_runner();
    init_watcher_pool();
  }
});

// packages/core/src/run/record.ts
var registered;
var init_record = __esm({
  "packages/core/src/run/record.ts"() {
    "use strict";
    init_process_state();
    registered = getProcessSlot("run-artifacts-registered", () => /* @__PURE__ */ new Set());
  }
});

// packages/core/src/run/batch-notify.ts
var init_batch_notify = __esm({
  "packages/core/src/run/batch-notify.ts"() {
    "use strict";
    init_watcher_pool();
    init_policy();
  }
});

// packages/core/src/run/events.ts
var init_events = __esm({
  "packages/core/src/run/events.ts"() {
    "use strict";
  }
});

// packages/core/src/run/record-schema.ts
var RUN_STATES, ALL_STATES;
var init_record_schema = __esm({
  "packages/core/src/run/record-schema.ts"() {
    "use strict";
    RUN_STATES = ["queued", "running", "done", "failed", "cancelled", "unknown"];
    ALL_STATES = new Set(RUN_STATES);
  }
});

// packages/core/src/run/registry.ts
import fs18 from "node:fs";
import path16 from "node:path";
import { isDeepStrictEqual } from "node:util";
var MAX_PREVIEW_BYTES;
var init_registry = __esm({
  "packages/core/src/run/registry.ts"() {
    "use strict";
    init_events();
    init_record_schema();
    init_record_schema();
    MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
  }
});

// packages/core/src/run/overrides.ts
var init_overrides = __esm({
  "packages/core/src/run/overrides.ts"() {
    "use strict";
    init_variables();
  }
});

// packages/core/src/run/index.ts
var init_run = __esm({
  "packages/core/src/run/index.ts"() {
    "use strict";
    init_runner();
    init_artifacts();
    init_notify();
    init_record();
    init_batch_notify();
    init_registry();
    init_overrides();
    init_policy();
  }
});

// packages/core/src/tools/generate/driver-bg.ts
var settledDriverRuns;
var init_driver_bg = __esm({
  "packages/core/src/tools/generate/driver-bg.ts"() {
    "use strict";
    init_process_state();
    init_run();
    settledDriverRuns = getProcessSlot("driver-bg-settled", () => /* @__PURE__ */ new Set());
  }
});

// packages/core/src/tools/generate/run.ts
import fs19 from "node:fs";
import path17 from "node:path";
var init_run2 = __esm({
  "packages/core/src/tools/generate/run.ts"() {
    "use strict";
    init_workflow();
    init_paths();
    init_run();
    init_workflow();
    init_detect();
    init_types();
    init_driver_bg();
  }
});

// packages/core/src/tools/index.ts
init_config();
init_paths();

// packages/core/src/tools/character-tool.ts
init_types();

// packages/core/src/tools/costume-tool.ts
init_types();

// packages/core/src/materials/danbooru/api.ts
var MIRRORS = ["https://danbooru.donmai.us", "https://safebooru.donmai.us"];
var UA = "dsh-comfyui-workbench (+https://github.com/YuChenLiao/dsh-comfyui-workbench)";
var timeoutMs = 8e3;
var preferred = 0;
var mirrors = [...MIRRORS];
async function fetchJson(path24, init) {
  let lastError;
  const total = mirrors.length;
  for (let step = 0; step < total; step += 1) {
    const index = (preferred + step) % total;
    const host = mirrors[index];
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    }, timeoutMs);
    const signal = init?.signal === void 0 || init.signal === null ? controller.signal : AbortSignal.any([init.signal, controller.signal]);
    try {
      const res = await fetch(host + path24, {
        ...init,
        signal,
        headers: { "User-Agent": UA, ...init?.headers ?? {} }
      });
      if (res.ok) {
        preferred = index;
        return res;
      }
      const retryAfter = Number(res.headers.get("retry-after")) || 0;
      const error = new Error(`Danbooru \u8FD4\u56DE ${res.status}\uFF1A${path24}`);
      error.status = res.status;
      if (retryAfter > 0) error.retryAfterMs = retryAfter * 1e3;
      lastError = error;
      if (res.status === 404 || res.status === 429 || res.status >= 500) continue;
      throw error;
    } catch (caught) {
      const failure = caught;
      if (typeof failure.status === "number" && failure.status !== 404 && failure.status !== 429 && failure.status < 500) {
        throw failure;
      }
      lastError = failure instanceof Error ? failure : new Error(String(caught));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error(`Danbooru \u8BF7\u6C42\u5931\u8D25\uFF1A${path24}`);
}
async function getJson(path24, init) {
  const res = await fetchJson(path24, init);
  return res.json();
}

// packages/core/src/materials/danbooru/store.ts
import fs3 from "node:fs";
import path3 from "node:path";

// packages/core/src/foundation/data-dir.ts
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
function resolveDataDir(override, fromUrl = import.meta.url) {
  const trimmed = override?.trim() ?? "";
  if (trimmed !== "") return path2.resolve(trimmed);
  const env = process.env.CWB_DATA_DIR?.trim() ?? "";
  if (env !== "") return path2.resolve(env);
  let dir = path2.dirname(fileURLToPath(fromUrl));
  for (let i = 0; i < 10; i += 1) {
    const candidate = path2.join(dir, "data");
    if (fs2.existsSync(candidate) && fs2.statSync(candidate).isDirectory()) {
      return candidate;
    }
    const parent = path2.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path2.resolve(path2.dirname(fileURLToPath(fromUrl)), "..", "..", "..", "..", "data");
}

// packages/core/src/materials/danbooru/store.ts
init_paths();
var CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
function worthKeeping(name2, tag) {
  const value = name2.trim();
  if (value === "" || value.length > 16) return false;
  if (value.toLowerCase() === tag.toLowerCase()) return false;
  if (!CJK.test(value)) return false;
  if (/(19|20)\d{2}$/.test(value)) return false;
  if (/[×✕✖&+＋/~～]/.test(value)) return false;
  if (/(cp|攻|受|cross)/i.test(value)) return false;
  if (/^(兄|妹|姉|弟|父|母|親|子|友|敵|相方|コンビ)$/.test(value)) return false;
  return true;
}
function pickNames(tag, otherNames) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const raw of otherNames ?? []) {
    if (typeof raw !== "string") continue;
    if (!worthKeeping(raw, tag)) continue;
    const key = raw.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(raw.trim());
  }
  const isChinese = (value) => /[一-鿿]/.test(value) && !/[぀-ヿ가-힯]/.test(value);
  return out.sort((a, b) => Number(isChinese(b)) - Number(isChinese(a)));
}
function danbooruDir(dataDir) {
  return path3.join(dataDir, "danbooru");
}
function bundledDir(fromUrl = import.meta.url) {
  return path3.join(resolveDataDir(void 0, fromUrl), "danbooru");
}
var FILE_OF_KIND = {
  character: "characters.jsonl",
  artist: "artists.jsonl",
  general: "general.jsonl",
  copyright: "copyrights.jsonl"
};
var TAG_KINDS = ["character", "artist", "copyright", "general"];
function ownStorePath(dataDir, kind) {
  return path3.join(danbooruDir(dataDir), FILE_OF_KIND[kind]);
}
function storePath(dataDir, kind) {
  const own = ownStorePath(dataDir, kind);
  if (fs3.existsSync(own)) return own;
  const bundled = path3.join(bundledDir(), FILE_OF_KIND[kind]);
  return fs3.existsSync(bundled) ? bundled : own;
}
var storeCache = /* @__PURE__ */ new Map();
function readStore(file) {
  if (!fs3.existsSync(file)) return [];
  try {
    const stat = fs3.statSync(file);
    const hit = storeCache.get(file);
    if (hit !== void 0 && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.records;
    const parsed = parseStore(file);
    storeCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, records: parsed });
    return parsed;
  } catch {
    return [];
  }
}
function parseStore(file) {
  const out = [];
  for (const line of fs3.readFileSync(file, "utf8").split("\n")) {
    const text = line.trim();
    if (text === "") continue;
    try {
      const record = JSON.parse(text);
      if (typeof record.tag !== "string" || record.tag === "") continue;
      if (!Array.isArray(record.names)) record.names = [];
      record.names = record.names.filter((name2) => typeof name2 === "string");
      out.push(record);
    } catch {
    }
  }
  return out;
}
function writeStore(file, records) {
  const guard = foldPathCase(path3.resolve(path3.dirname(file)));
  const bundled = foldPathCase(path3.resolve(bundledDir()));
  if (guard === bundled || guard.startsWith(bundled + path3.sep)) {
    throw new Error(`\u62D2\u7EDD\u5199\u5165\u968F\u5305\u6570\u636E\u76EE\u5F55\uFF1A${file}\uFF08\u5199\u5165\u8BF7\u7528 ownStorePath\uFF09`);
  }
  fs3.mkdirSync(path3.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const body = records.map((record) => JSON.stringify(record)).join("\n");
  fs3.writeFileSync(tmp, body === "" ? "" : `${body}
`, "utf8");
  fs3.renameSync(tmp, file);
}
function pruneSharedAliases(records) {
  const owners = /* @__PURE__ */ new Map();
  for (const record of records) {
    for (const name2 of record.names) {
      const key = name2.toLowerCase();
      const list = owners.get(key);
      if (list === void 0) owners.set(key, [record]);
      else list.push(record);
    }
  }
  let removed = 0;
  for (const [name2, list] of owners) {
    if (list.length < 2) continue;
    const keeper = list.reduce((best, record) => record.postCount > best.postCount ? record : best, list[0]);
    for (const record of list) {
      if (record === keeper) continue;
      const before = record.names.length;
      record.names = record.names.filter((item) => item.toLowerCase() !== name2);
      removed += before - record.names.length;
    }
  }
  return removed;
}

// packages/core/src/materials/danbooru/groups.ts
import fs4 from "node:fs";
import path4 from "node:path";
init_paths();
function groupsPath(dataDir) {
  return dataDir === void 0 ? path4.join(bundledDir(), "groups.jsonl") : ownStorePath(dataDir, "general").replace(/[^\\/]+$/, "groups.jsonl");
}
function readGroups(dataDir) {
  const candidates = dataDir === void 0 ? [groupsPath()] : [groupsPath(dataDir), groupsPath()];
  for (const file of candidates) {
    try {
      const text = fs4.readFileSync(file, "utf8");
      const out = /* @__PURE__ */ new Map();
      for (const line of text.split("\n")) {
        if (line.trim() === "") continue;
        try {
          const record = JSON.parse(line);
          if (typeof record.tag !== "string" || !Array.isArray(record.groups)) continue;
          out.set(record.tag, record.groups.filter((g) => typeof g === "string"));
        } catch {
        }
      }
      if (out.size > 0) return out;
    } catch {
    }
  }
  return /* @__PURE__ */ new Map();
}
function categoryMapPath(dataDir) {
  return groupsPath(dataDir).replace(/[^\\/]+$/, "category-map.json");
}
function readCategoryMap(dataDir, log) {
  const empty = { labels: {}, groups: {}, priority: [] };
  const candidates = dataDir === void 0 ? [categoryMapPath()] : [categoryMapPath(dataDir), categoryMapPath()];
  for (const file of candidates) {
    try {
      const raw = JSON.parse(fs4.readFileSync(file, "utf8"));
      const labels = raw.categories !== null && typeof raw.categories === "object" ? Object.fromEntries(Object.entries(raw.categories).filter(([, v]) => typeof v === "string")) : {};
      const groups = raw.groups !== null && typeof raw.groups === "object" ? Object.fromEntries(Object.entries(raw.groups).filter(([, v]) => typeof v === "string")) : {};
      if (Object.keys(groups).length === 0) continue;
      const priority = Array.isArray(raw.priority) ? raw.priority.filter((key) => typeof key === "string") : [];
      return { labels, groups, priority };
    } catch {
    }
  }
  return empty;
}
var DEFAULT_PRIORITY = ["explicit", "clothing", "appearance", "action", "object", "composition", "theme"];
function categoryOf(groups, map) {
  const priority = map.priority.length > 0 ? map.priority : DEFAULT_PRIORITY;
  const rank = new Map(priority.map((key, i) => [key, i]));
  let best;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const group of groups) {
    const category = map.groups[group];
    if (category === void 0) continue;
    const at = rank.get(category) ?? priority.length;
    if (at < bestRank) {
      best = category;
      bestRank = at;
    }
  }
  return best ?? "other";
}

// packages/core/src/materials/danbooru/tag-index.ts
var RANK = { tag: 0, exact: 1, prefix: 2, contains: 3 };
function gramsOf(text) {
  if (text.length < 2) return [];
  const out = [];
  for (let i = 0; i + 2 <= text.length; i += 1) out.push(text.slice(i, i + 2));
  return out;
}
function normalize(value) {
  return value.trim().toLowerCase().replace(/[\s_]+/g, "_");
}
var TagIndex = class {
  prepared;
  /** 2-gram → 记录下标。 */
  grams;
  constructor(records) {
    this.prepared = records.map((record) => {
      const tagL = record.tag.trim().toLowerCase();
      return {
        record,
        tagL,
        tagN: tagL.replace(/[\s_]+/g, "_"),
        namesL: record.names.map((name2) => ({
          raw: name2.trim().toLowerCase(),
          normalized: name2.trim().toLowerCase().replace(/[\s_]+/g, "_")
        }))
      };
    });
    const grams = /* @__PURE__ */ new Map();
    const add = (text, index) => {
      for (const gram of gramsOf(text)) {
        let bucket = grams.get(gram);
        if (bucket === void 0) {
          bucket = [];
          grams.set(gram, bucket);
        }
        if (bucket[bucket.length - 1] !== index) bucket.push(index);
      }
    };
    this.prepared.forEach((item, index) => {
      add(item.tagN, index);
      for (const name2 of item.namesL) add(name2.normalized, index);
    });
    this.grams = grams;
  }
  /** 记录条数。 */
  get size() {
    return this.prepared.length;
  }
  /**
   * 搜索。
   *
   * @param query - 查询串（中文、日文、tag 都行；空格与下划线等价）。
   * @param limit - 最多返回几条。
   */
  search(query, limit = 10) {
    const needle = normalize(query);
    if (needle === "") return [];
    const original = query.trim().toLowerCase();
    const spaced = needle.replace(/_+/g, " ");
    const candidates = needle.length < 2 ? this.prepared.map((_, index) => index) : this.grams.get(needle.slice(0, 2)) ?? [];
    const matches = [];
    for (const index of candidates) {
      const item = this.prepared[index];
      let best;
      if (item.tagL === needle || item.tagN === needle) best = "tag";
      else if (item.tagL.startsWith(needle) || item.tagN.startsWith(needle)) best = "prefix";
      else if (item.tagL.includes(needle) || item.tagN.includes(needle)) best = "contains";
      if (best === void 0 || best === "prefix" || best === "contains") {
        for (const name2 of item.namesL) {
          if (name2.raw === needle || name2.normalized === needle) {
            best = "exact";
            break;
          }
          if (name2.raw.startsWith(needle) || name2.normalized.startsWith(needle)) {
            if (best === void 0) best = "prefix";
            continue;
          }
          if (name2.raw.includes(original) || name2.raw.includes(spaced)) {
            if (best === void 0) best = "contains";
          }
        }
      }
      if (best !== void 0) matches.push({ item, how: best });
    }
    matches.sort((a, b) => RANK[a.how] - RANK[b.how] || b.item.record.postCount - a.item.record.postCount);
    return matches.slice(0, limit).map((match) => ({ record: match.item.record, how: match.how }));
  }
};

// packages/core/src/tools/danbooru/lookup.ts
init_types();

// packages/core/src/tools/danbooru/lookup-batch.ts
init_types();
var MAX_BATCH_QUERIES = 50;
async function batchLookup(deps, args) {
  const raw = Array.isArray(args.queries) ? args.queries : [];
  const queries = raw.map((item) => asString(item).trim()).filter((query) => query !== "").filter((query, index, all) => all.indexOf(query) === index);
  if (queries.length === 0) return { ok: false, error: "queries \u4E0D\u80FD\u4E3A\u7A7A\uFF0C\u81F3\u5C11\u8981\u7ED9\u4E00\u4E2A\u540D\u5B57\u3002" };
  if (queries.length > MAX_BATCH_QUERIES) {
    return { ok: false, error: `\u4E00\u6B21\u6700\u591A\u67E5 ${MAX_BATCH_QUERIES} \u4E2A\u540D\u5B57\uFF0C\u6536\u5230 ${queries.length} \u4E2A\u3002\u8BF7\u5206\u6279\u3002` };
  }
  const kindArg = asString(args.kind, "all");
  const kinds = TAG_KINDS.includes(kindArg) ? [kindArg] : TAG_KINDS;
  const limit = Math.min(Math.max(Number(args.limit ?? 3) || 3, 1), 10);
  const rank = { tag: 0, exact: 1, prefix: 2, contains: 3 };
  const results = [];
  for (const query of queries) {
    const hits = [];
    for (const kind of kinds) {
      for (const match of deps.cache.search(kind, query, limit)) {
        hits.push({ tag: match.record.tag, how: match.how, postCount: match.record.postCount });
      }
    }
    hits.sort((a, b) => {
      const byHow = (rank[a.how] ?? 4) - (rank[b.how] ?? 4);
      return byHow !== 0 ? byHow : b.postCount - a.postCount;
    });
    const seen = /* @__PURE__ */ new Set();
    const tags = [];
    for (const hit of hits) {
      if (seen.has(hit.tag)) continue;
      seen.add(hit.tag);
      tags.push(hit.tag);
      if (tags.length >= limit) break;
    }
    results.push({
      query,
      tags,
      ...hits[0] === void 0 ? {} : { how: hits[0].how },
      found: tags.length > 0
    });
  }
  const missing = results.filter((item) => !item.found).map((item) => item.query);
  return {
    ok: true,
    count: results.length,
    found: results.length - missing.length,
    results,
    ...missing.length === 0 ? {} : {
      missing,
      hint: `\u8FD9 ${missing.length} \u4E2A\u540D\u5B57\u672C\u5730\u5E93\u91CC\u6CA1\u6709\u3002\u7528\u5355\u6761 danbooru_lookup \u67E5\u4F1A\u81EA\u52A8\u8D70\u5728\u7EBF\uFF0C\u6216\u5148\u8DD1 danbooru_sync\u3002`
    }
  };
}

// packages/core/src/tools/danbooru/lookup.ts
function createTagCache(dataDir) {
  const cache = /* @__PURE__ */ new Map();
  let groupCache = null;
  let mapCache = null;
  const load = (kind) => {
    const hit = cache.get(kind);
    if (hit !== void 0) return hit;
    const records = readStore(storePath(dataDir, kind));
    const entry = { records, index: new TagIndex(records) };
    cache.set(kind, entry);
    return entry;
  };
  return {
    read: (kind) => load(kind).records,
    search: (kind, query, limit = 10) => load(kind).index.search(query, limit).map((match) => ({ record: match.record, how: match.how })),
    invalidate: (kind) => {
      if (kind === void 0) cache.clear();
      else cache.delete(kind);
      groupCache = null;
      mapCache = null;
    },
    groups: () => {
      groupCache ??= readGroups(dataDir);
      return groupCache;
    },
    categoryMap: () => {
      mapCache ??= readCategoryMap(dataDir);
      return mapCache;
    }
  };
}
var CJK2 = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
var CATEGORY = { character: 4, artist: 1, copyright: 3, general: 0 };
async function searchOnlineDetailed(query, limit, kind) {
  const trimmed = query.trim();
  if (trimmed === "") return { tags: [], throttled: false };
  const kinds = kind === void 0 ? TAG_KINDS : [kind];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (name2) => {
    if (typeof name2 !== "string" || name2 === "" || seen.has(name2)) return;
    seen.add(name2);
    out.push(name2);
  };
  let throttled = false;
  for (const one of kinds) {
    try {
      if (CJK2.test(trimmed)) {
        const res = await fetchJson(`/wiki_pages.json?search[other_names_match]=${encodeURIComponent(trimmed)}&limit=5`);
        if (res.status === 429) throttled = true;
        if (res.ok) {
          const body = await res.json();
          const titles = (Array.isArray(body) ? body : []).map((page) => page.title).filter((title) => typeof title === "string" && title !== "");
          const ranked = [];
          for (const title of titles.slice(0, 5)) {
            try {
              const check = await fetchJson(`/tags.json?search[name]=${encodeURIComponent(title)}&limit=1`);
              if (check.status === 429) throttled = true;
              if (!check.ok) continue;
              const rows = await check.json();
              const row = Array.isArray(rows) ? rows[0] : void 0;
              if (row === void 0) continue;
              ranked.push({ title, postCount: typeof row.post_count === "number" ? row.post_count : 0, category: row.category });
            } catch {
            }
          }
          ranked.sort((a, b) => b.postCount - a.postCount);
          const best = ranked.find((row) => kind === void 0 || row.category === CATEGORY[one]);
          if (best !== void 0) push(best.title);
        }
      } else {
        const res = await fetchJson(
          `/tags.json?search[name_matches]=*${encodeURIComponent(trimmed)}*&search[category]=${CATEGORY[one]}&search[order]=count&limit=${limit}`
        );
        if (res.status === 429) throttled = true;
        if (res.ok) {
          const body = await res.json();
          if (Array.isArray(body)) for (const tag of body) push(tag.name);
        } else if (res.status === 404) {
          const exact = await fetchJson(`/tags.json?search[name]=${encodeURIComponent(trimmed)}&limit=${limit}`);
          if (exact.ok) {
            const body = await exact.json();
            if (Array.isArray(body)) for (const tag of body) push(tag.name);
          }
        }
      }
    } catch (error) {
      if (error.status === 429) throttled = true;
    }
  }
  const norm = (value) => value.trim().toLowerCase().replace(/[\s_]+/g, "_");
  const target = norm(trimmed);
  out.sort((a, b) => Number(norm(b) === target) - Number(norm(a) === target));
  return { tags: out.slice(0, limit), throttled };
}
function danbooruLookupTool(deps) {
  return {
    name: "danbooru_lookup",
    description: '\u628A\u89D2\u8272 / \u753B\u5E08\u7684\u540D\u5B57\u8F6C\u6210 Danbooru \u80FD\u8BA4\u7684 tag\u3002\u7ED9\u4E2D\u6587\u540D\uFF08\u7518\u96E8\u3001\u521D\u97F3\u672A\u6765\uFF09\u3001\u65E5\u6587\u540D\uFF08\u521D\u97F3\u30DF\u30AF\uFF09\u6216 tag \u672C\u8EAB\u90FD\u884C\uFF0C\u8FD4\u56DE\u53EF\u76F4\u63A5\u5199\u8FDB\u63D0\u793A\u8BCD\u7684 tag \u5217\u8868\u3002\u5199\u63D0\u793A\u8BCD\u524D\u7528\u5B83\u5BF9\u9F50\u540D\u5B57\uFF0C\u80FD\u663E\u8457\u51CF\u5C11\u751F\u56FE\u65F6\u89D2\u8272\u8DD1\u504F\u3002**\u7ED9 query \u67E5\u4E00\u4E2A\uFF08\u4F1A\u8054\u7F51\u515C\u5E95\uFF09\uFF0C\u7ED9 queries \u67E5\u4E00\u6279\uFF08\u53EA\u67E5\u672C\u5730\uFF09** \u2014\u2014 \u4E24\u4EF6\u4E8B\u5408\u5728\u4E00\u4E2A\u5DE5\u5177\u91CC\uFF0C\u56E0\u4E3A"\u67E5\u540D\u5B57"\u8FD9\u4E2A\u52A8\u4F5C\u6CA1\u6709"\u5148\u67E5\u4E00\u4E2A\u518D\u67E5\u4E00\u6279"\u7684\u987A\u5E8F\u3002',
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "\u8981\u67E5\u7684**\u5355\u4E2A**\u540D\u5B57\uFF1A\u4E2D\u6587\u540D\u3001\u65E5\u6587\u540D\u6216 Danbooru tag\uFF0C\u5982\u300C\u7518\u96E8\u300D\u300C\u521D\u97F3\u30DF\u30AF\u300D\u300Chatsune_miku\u300D\u3002\u6CA1\u547D\u4E2D\u4F1A\u81EA\u52A8\u8054\u7F51\u515C\u5E95\u3002\u7ED9 queries \u65F6\u5FFD\u7565\u3002"
        },
        queries: {
          type: "array",
          items: { type: "string" },
          description: `\u8981\u67E5\u7684**\u4E00\u6279**\u540D\u5B57\uFF0C\u6700\u591A ${MAX_BATCH_QUERIES} \u4E2A\uFF0C\u4E14**\u53EA\u67E5\u672C\u5730\u5E93\u3001\u4E0D\u8054\u7F51** \u2014\u2014\u4E00\u6B21\u67E5\u51E0\u5341\u4E2A\u8FD8\u9010\u4E2A\u8054\u7F51\u4F1A\u6162\u4E14\u5BB9\u6613\u9650\u6D41\uFF1B\u7F3A\u54EA\u4E2A\u518D\u7528\u5355\u4E2A query \u8865\uFF08\u90A3\u6761\u4F1A\u81EA\u52A8\u8D70\u5728\u7EBF\uFF09\u3002`
        },
        kind: {
          type: "string",
          enum: ["character", "artist", "copyright", "general", "all"],
          description: "\u9650\u5B9A\u7C7B\u522B\uFF1A\u89D2\u8272 / \u753B\u5E08 / \u4F5C\u54C1 / \u901A\u7528\uFF08\u52A8\u4F5C\u3001\u670D\u88C5\u3001\u5916\u8C8C\u7B49\uFF09\u3002\u9ED8\u8BA4 all \u67E5\u5168\u90E8\u56DB\u7C7B\u3002"
        },
        category: {
          type: "string",
          enum: ["action", "clothing", "appearance", "composition", "object", "theme", "explicit", "other"],
          description: "\u6309\u8BED\u4E49\u5927\u7C7B\u7B5B\uFF08\u53EA\u5BF9 general \u6709\u6548\uFF0C\u4E14**\u53EA\u5BF9\u5355\u4E2A query \u751F\u6548**\uFF09\uFF1Aaction \u52A8\u4F5C / clothing \u670D\u88C5 / appearance \u5916\u8C8C / composition \u6784\u56FE / object \u7269\u4EF6 / theme \u4E3B\u9898 / explicit \u6027\u76F8\u5173 / other \u5176\u5B83\u3002\u5206\u7C7B\u6765\u81EA Danbooru \u7684 tag group\uFF0C\u8986\u76D6 30693 \u4E2A\u901A\u7528\u6807\u7B7E\u91CC\u7684\u7EA6 26.9%\uFF088261 \u6761\uFF09\uFF0C\u7B5B\u4E0D\u5230\u65F6\u53BB\u6389\u8FD9\u4E2A\u53C2\u6570\u91CD\u8BD5\u3002"
        },
        limit: {
          type: "integer",
          description: "\u6BCF\u4E2A\u540D\u5B57\u6700\u591A\u8FD4\u56DE\u51E0\u4E2A tag\uFF1A\u5355\u4E2A query \u9ED8\u8BA4 5\u3001\u4E0A\u9650 20\uFF1B\u6279\u91CF queries \u9ED8\u8BA4 3\u3001\u4E0A\u9650 10\u3002"
        }
      },
      required: [],
      additionalProperties: false
    },
    outputSchema: { type: "object", additionalProperties: true },
    execute: async (args) => {
      const queries = Array.isArray(args.queries) ? args.queries : [];
      if (queries.length > 0) {
        if (asString(args.category, "").trim() !== "") {
          return {
            ok: false,
            error: "category \u53EA\u5BF9\u5355\u4E2A query \u751F\u6548\uFF08\u6279\u91CF\u53EA\u67E5\u672C\u5730\u5E93\uFF0C\u4E0D\u6309\u8BED\u4E49\u5927\u7C7B\u7B5B\uFF09\u3002\u8981\u6309 category \u7B5B\u5C31\u9010\u4E2A\u67E5\uFF1B\u6279\u91CF\u65F6\u53BB\u6389\u8FD9\u4E2A\u53C2\u6570\u5373\u53EF\u3002"
          };
        }
        return batchLookup(deps, args);
      }
      const query = asString(args.query);
      const kindArg = asString(args.kind, "all");
      const categoryArg = asString(args.category, "").trim();
      const limit = Math.min(Math.max(Number(args.limit ?? 5) || 5, 1), 20);
      if (query === "") {
        return { ok: false, error: "\u8981\u67E5\u4EC0\u4E48\uFF1F\u7ED9 query\uFF08\u5355\u4E2A\u540D\u5B57\uFF0C\u4F1A\u8054\u7F51\u515C\u5E95\uFF09\u6216 queries\uFF08\u4E00\u6279\u540D\u5B57\uFF0C\u53EA\u67E5\u672C\u5730\uFF09\u3002" };
      }
      const kinds = TAG_KINDS.includes(kindArg) ? [kindArg] : TAG_KINDS;
      const knownCategories = Object.keys(deps.cache.categoryMap().labels);
      if (categoryArg !== "" && knownCategories.length > 0 && !knownCategories.includes(categoryArg)) {
        return {
          ok: false,
          error: `category \u53EA\u80FD\u662F ${knownCategories.join(" / ")}\uFF0C\u6536\u5230\u300C${categoryArg}\u300D\u3002`
        };
      }
      const rank = { tag: 0, exact: 1, prefix: 2, contains: 3 };
      const hits = [];
      const searchLimit = categoryArg === "" ? limit : Math.max(limit * 10, 100);
      for (const kind of kinds) {
        for (const match of deps.cache.search(kind, query, searchLimit)) {
          hits.push({ tag: match.record.tag, how: match.how, postCount: match.record.postCount });
        }
      }
      hits.sort((a, b) => {
        const byHow = (rank[a.how] ?? 4) - (rank[b.how] ?? 4);
        return byHow !== 0 ? byHow : b.postCount - a.postCount;
      });
      let kept = hits;
      if (categoryArg !== "") {
        const groupMap = deps.cache.groups();
        const categoryMap = deps.cache.categoryMap();
        const label = categoryMap.labels[categoryArg] ?? categoryArg;
        kept = hits.filter((hit) => categoryOf(groupMap.get(hit.tag) ?? [], categoryMap) === categoryArg);
        if (kept.length === 0) {
          const generalOnly = !kinds.includes("general");
          return {
            ok: false,
            error: generalOnly ? `\u300C${label}\u300D\u8FD9\u4E2A\u5206\u7C7B\u53EA\u4F5C\u7528\u4E8E\u901A\u7528\uFF08general\uFF09\u6807\u7B7E\uFF0C\u800C\u8FD9\u6B21\u67E5\u7684\u662F\u89D2\u8272 / \u753B\u5E08 / \u4F5C\u54C1 \u2014\u2014 \u5B83\u4EEC\u672C\u8EAB\u5DF2\u7ECF\u662F\u5206\u7C7B\uFF0C\u6CA1\u6709\u66F4\u7EC6\u7684\u7EC4\u3002\u53BB\u6389 category \u6216\u52A0 kind:'general' \u518D\u8BD5\u3002` : `\u300C${query.trim()}\u300D\u5728\u300C${label}\u300D\u7C7B\u91CC\u6CA1\u6709\u5339\u914D\u3002\u5206\u7C7B\u6765\u81EA Danbooru \u7684 tag group\uFF0C\u53EA\u8986\u76D6 30693 \u4E2A\u901A\u7528\u6807\u7B7E\u91CC\u7684\u7EA6 26.9%\uFF08ponytail\u3001braid \u8FD9\u79CD\u6700\u5E38\u89C1\u7684\u8BCD\u90FD\u4E0D\u5728 wiki \u5206\u7EC4\u91CC\uFF09\uFF1B\u53BB\u6389 category \u53C2\u6570\u518D\u67E5\u4E00\u6B21\u901A\u5E38\u5C31\u6709\u4E86\u3002`
          };
        }
      }
      const found = kept.map((hit) => hit.tag);
      let source = "local";
      let throttled = false;
      if (found.length === 0 && categoryArg === "") {
        source = "online";
        const only = TAG_KINDS.includes(kindArg) ? kindArg : void 0;
        const online = await searchOnlineDetailed(query, limit, only);
        throttled = online.throttled;
        found.push(...online.tags);
      }
      if (found.length === 0 && categoryArg !== "") {
        return {
          ok: false,
          error: `\u672C\u5730\u5E93\u91CC\u6CA1\u6709\u300C${query.trim()}\u300D\uFF0C\u800C\u5E26 category \u65F6\u4E0D\u4F1A\u53BB\u95EE\u5728\u7EBF\u63A5\u53E3\uFF08\u5B83\u6CA1\u6709\u5206\u7EC4\u7EF4\u5EA6\uFF09\u3002\u8981\u4E48\u53BB\u6389 category\uFF0C\u8981\u4E48\u5148\u8DD1\u4E00\u6B21 npm run danbooru:zh \u628A\u6807\u7B7E\u5E93\u66F4\u65B0\u5230\u6700\u65B0\u3002`
        };
      }
      const tags = [...new Set(found)].slice(0, limit);
      if (tags.length === 0) {
        return {
          ok: false,
          error: throttled ? `Danbooru \u6B63\u5728\u9650\u6D41\uFF0C\u8FD9\u6B21\u6CA1\u67E5\u6210\uFF08\u4E0D\u662F\u540D\u5B57\u7684\u95EE\u9898\uFF09\u3002\u7A0D\u540E\u518D\u8BD5\uFF0C\u6216\u5148\u8DD1\u4E00\u6B21 danbooru_sync \u628A\u5E38\u7528\u6807\u7B7E\u843D\u5230\u672C\u5730\u3002` : `\u6CA1\u627E\u5230\u300C${query.trim()}\u300D\u3002\u8BD5\u8BD5\u65E5\u6587\u539F\u540D\u6216\u53EA\u7528\u4E00\u90E8\u5206\u540D\u5B57\u3002`
        };
      }
      return { ok: true, tags, source };
    }
  };
}

// packages/core/src/materials/danbooru/sync.ts
import fs5 from "node:fs";
var CATEGORY2 = { character: 4, artist: 1 };
async function getJson2(path24, signal) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await getJson(path24, signal === void 0 ? void 0 : { signal });
    } catch (error) {
      const failure = error;
      const status = failure.status;
      if (typeof status === "number" && status !== 404 && status !== 429 && status < 500) throw error;
      if (attempt === 3 || signal?.aborted === true) throw error;
      const hinted = typeof failure.retryAfterMs === "number" ? Math.min(failure.retryAfterMs, 3e4) : 0;
      await new Promise((resolve) => setTimeout(resolve, hinted > 0 ? hinted : 800 * (attempt + 1)));
    }
  }
  throw new Error(`Danbooru \u8BF7\u6C42\u5931\u8D25\uFF1A${path24}`);
}
async function fetchTagNames(kind, options) {
  const out = [];
  const pageSize = Math.min(Math.max(options.pageSize, 1), 1e3);
  for (let page = 1; ; page += 1) {
    if (options.signal?.aborted === true) break;
    const query = `/tags.json?search[category]=${CATEGORY2[kind]}&search[post_count]=${encodeURIComponent(`>=${options.minPostCount}`)}&search[order]=count&limit=${pageSize}&page=${page}`;
    const raw = await getJson2(query, options.signal);
    if (!Array.isArray(raw) || raw.length === 0) break;
    for (const item of raw) {
      if (typeof item.name !== "string" || item.name === "") continue;
      out.push({ tag: item.name, postCount: typeof item.post_count === "number" ? item.post_count : 0 });
      if (options.maxTags > 0 && out.length >= options.maxTags) break;
    }
    if (options.maxTags > 0 && out.length >= options.maxTags) break;
    if (raw.length < pageSize) break;
  }
  return out;
}
async function fetchOtherNames(tag, signal) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const raw = await getJson2(`/wiki_pages.json?search[title]=${encodeURIComponent(tag)}&limit=1`, signal);
      if (!Array.isArray(raw) || raw.length === 0) return [];
      const page = raw[0];
      if (!Array.isArray(page.other_names)) return [];
      return page.other_names.filter((name2) => typeof name2 === "string");
    } catch (error) {
      const status = error.status;
      if (status === 404) return [];
      if (attempt === 2 || signal?.aborted === true) return void 0;
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  return void 0;
}
async function syncKind(kind, options) {
  const log = options.log ?? (() => {
  });
  log(`\u5F00\u59CB\u540C\u6B65${kind === "character" ? "\u89D2\u8272" : "\u753B\u5E08"}\uFF1A\u70ED\u5EA6 \u2265 ${options.minPostCount}`);
  const tags = await fetchTagNames(kind, options);
  log(`\u62FF\u5230 ${tags.length} \u4E2A tag\uFF0C\u5F00\u59CB\u8865\u4E2D\u6587\u540D\uFF08\u5E76\u53D1 ${options.concurrency}\uFF09`);
  const records = [];
  const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  let done = 0;
  let withNames = 0;
  let failed = 0;
  for (let i = 0; i < tags.length; i += options.concurrency) {
    if (options.signal?.aborted === true) break;
    const slice = tags.slice(i, i + options.concurrency);
    const names = await Promise.all(slice.map((item) => fetchOtherNames(item.tag, options.signal)));
    for (let j = 0; j < slice.length; j += 1) {
      const item = slice[j];
      const raw = names[j];
      if (raw === void 0) {
        failed += 1;
        records.push({ tag: item.tag, kind, postCount: item.postCount, names: [], updatedAt });
        done += 1;
        continue;
      }
      const picked = pickNames(item.tag, raw);
      if (picked.length > 0) withNames += 1;
      records.push({ tag: item.tag, kind, postCount: item.postCount, names: picked, updatedAt });
      done += 1;
    }
    options.onProgress?.({ kind, done, total: tags.length, withNames, written: records.length, failed });
    if (done % 200 === 0) log(`  \u8FDB\u5EA6 ${done}/${tags.length}\uFF0C\u5176\u4E2D\u6709\u4E2D\u6587\u540D ${withNames}`);
  }
  const pruned = pruneSharedAliases(records);
  if (pruned > 0) log(`\u53BB\u6389 ${pruned} \u4E2A\u88AB\u591A\u4E2A tag \u5171\u7528\u7684\u522B\u540D\uFF08CP \u540D/\u7EC4\u5408\u540D\uFF09`);
  const file = ownStorePath(options.dataDir, kind);
  const existing = readStore(file);
  if (records.length === 0) {
    log(`\u62FF\u5230 0 \u6761\uFF0C\u4FDD\u7559\u65E7\u5E93\uFF08${existing.length} \u6761\uFF09\u4E0D\u52A8`);
    return existing;
  }
  if (existing.length > 0 && records.length < existing.length * 0.5) {
    try {
      fs5.copyFileSync(file, `${file}.bak`);
      log(`\u65B0\u7ED3\u679C\u53EA\u6709 ${records.length} \u6761\uFF08\u65E7\u5E93 ${existing.length} \u6761\uFF09\uFF0C\u5DF2\u5907\u4EFD\u65E7\u5E93\u5230 ${file}.bak`);
    } catch {
    }
  }
  writeStore(file, records);
  const kept = records.filter((record) => record.names.length > 0).length;
  log(`\u540C\u6B65\u5B8C\u6210\uFF1A${records.length} \u6761\uFF0C${kept} \u6761\u6709\u522B\u540D${failed > 0 ? `\uFF0C**${failed} \u6761\u67E5\u8BE2\u5931\u8D25**\uFF08\u8FD9\u4E9B\u6761\u76EE\u7684\u522B\u540D\u7F3A\u5931\uFF0C\u91CD\u8DD1\u4E00\u6B21\u53EF\u8865\uFF09` : ""}`);
  return records;
}

// packages/core/src/tools/danbooru/sync-tool.ts
init_types();
async function runSync(deps, defaults, kinds, overrides) {
  const result = {};
  for (const kind of kinds) {
    let failed = 0;
    const options = {
      dataDir: deps.dataDir,
      minPostCount: overrides.minPostCount ?? defaults.minPostCount,
      pageSize: defaults.pageSize,
      maxTags: overrides.maxTags ?? defaults.maxTags,
      concurrency: defaults.concurrency,
      log: (message) => deps.logger?.info?.(`[danbooru] ${message}`),
      onProgress: (progress) => {
        failed = progress.failed;
      }
    };
    const records = await syncKind(kind, options);
    result[kind] = {
      total: records.length,
      withNames: records.filter((record) => record.names.length > 0).length,
      // 真实失败数（wiki 查询没成功）。不要用"没有别名的条数"代替 —— 画师类
      // 天生没有别名，那样报出来会让模型以为"全量查询失败"并重跑一次。
      failed,
      top: records.slice(0, 3).map((record) => record.tag)
    };
    deps.cache?.invalidate(kind);
  }
  return result;
}
function danbooruSyncTool(deps, defaults) {
  return {
    name: "danbooru_sync",
    description: "\u4ECE Danbooru \u540C\u6B65\u89D2\u8272 / \u753B\u5E08\u6807\u7B7E\u4E0E\u5B83\u4EEC\u7684\u5176\u5B83\u5199\u6CD5\uFF08\u542B\u4E2D\u6587\u540D\uFF09\u5230\u672C\u5730\u5E93\uFF0C\u8BA9 danbooru_lookup \u66F4\u5FEB\u3001\u66F4\u51C6\u3002\u8FD9\u662F\u4E00\u6B21\u51E0\u5343\u6761\u7F51\u7EDC\u8BF7\u6C42\u7684\u8017\u65F6\u64CD\u4F5C\uFF0C**\u53EA\u5728\u7528\u6237\u660E\u786E\u8981\u6C42\u6216\u9700\u8981\u6279\u91CF\u67E5\u8BE2\u65F6\u8C03\u7528**\u3002\u6CE8\u610F\uFF1A\u4E0D\u540C\u6B65 danbooru_lookup \u4E5F\u80FD\u7528\uFF08\u5B83\u4F1A\u81EA\u52A8\u8D70\u5728\u7EBF\u67E5\u8BE2\uFF09\uFF0C\u53EA\u662F\u6BCF\u6B21\u90FD\u8981\u8054\u7F51\u3001\u6162\u4E00\u4E9B\u3002",
    parameters: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["character", "artist", "all"],
          description: "\u540C\u6B65\u54EA\u4E00\u7C7B\uFF0C\u9ED8\u8BA4 all\u3002"
        },
        minPostCount: {
          type: "integer",
          description: `\u70ED\u5EA6\u4E0B\u9650\uFF0C\u4F4E\u4E8E\u5B83\u7684 tag \u4E0D\u6536\u5F55\uFF08\u8D8A\u5C11\u8D8A\u5FEB\uFF09\u3002\u9ED8\u8BA4 ${defaults.minPostCount}\u3002`
        },
        maxTags: { type: "integer", description: `\u5355\u7C7B\u6700\u591A\u6536\u5F55\u591A\u5C11\u6761\uFF0C\u9ED8\u8BA4 ${defaults.maxTags}\uFF0C0 \u8868\u793A\u4E0D\u9650\u3002` }
      },
      additionalProperties: false
    },
    outputSchema: { type: "object", additionalProperties: true },
    execute: async (args) => {
      const kindArg = asString(args.kind, "all");
      const kinds = kindArg === "character" ? ["character"] : kindArg === "artist" ? ["artist"] : ["character", "artist"];
      const rawMin = typeof args.minPostCount === "number" ? args.minPostCount : defaults.minPostCount;
      const minPostCount = Number.isFinite(rawMin) ? Math.max(rawMin, 0) : defaults.minPostCount;
      const rawMax = typeof args.maxTags === "number" ? args.maxTags : defaults.maxTags;
      const maxTags = Number.isFinite(rawMax) ? Math.max(rawMax, 0) : defaults.maxTags;
      try {
        const synced = await runSync(deps, defaults, kinds, { minPostCount, maxTags });
        return { ok: true, minPostCount, synced };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `\u540C\u6B65\u5931\u8D25\uFF1A${message}` };
      }
    }
  };
}

// packages/core/src/materials/danbooru/upstream.ts
import path5 from "node:path";

// packages/core/src/tools/danbooru/index.ts
var DANBOORU_COMPONENT = "tool.danbooru";
var DEFAULT_SYNC = {
  minPostCount: 100,
  pageSize: 1e3,
  maxTags: 3e3,
  concurrency: 8
};

// packages/core/src/tools/doctor-tool.ts
init_config();
init_types();

// packages/core/src/tools/generate/compose.ts
init_types();
init_workflow();
import fs9 from "node:fs";
import path8 from "node:path";

// packages/core/src/tools/generate/node-search.ts
init_node_index();
init_types();

// packages/core/src/tools/generate/rerun.ts
init_runner();
init_types();
init_paths();
init_run();
init_workflow();
init_driver_bg();
init_run2();
import fs20 from "node:fs";
import path18 from "node:path";

// packages/core/src/tools/generate/run-batch.ts
init_runner();
init_run();
init_overrides();
init_batch_notify();
init_policy();
init_types();
init_paths();
init_notify();
init_workflow();
init_driver_bg();
import path19 from "node:path";

// packages/core/src/tools/index.ts
init_run2();

// packages/core/src/tools/generate/runs.ts
init_types();

// packages/core/src/tools/generate/workflow.ts
init_types();

// packages/core/src/tools/generate/workflow-audit.ts
init_audit();

// packages/core/src/tools/generate/workflow-inspect.ts
init_comfy();
init_workflow();
init_types();

// packages/core/src/tools/generate/workflow-list.ts
init_comfy();
init_workflow();
init_types();

// packages/core/src/tools/generate/workflow-models.ts
init_catalog();
init_paths();
init_types();
import path20 from "node:path";

// packages/core/src/tools/material-tool.ts
import fs21 from "node:fs";
import path21 from "node:path";
init_types();
var MAX_ZIP_IMPORT_BYTES = 64 * 1024 * 1024;

// packages/core/src/tools/pose-tool.ts
init_types();

// packages/core/src/tools/workflow-edit.ts
init_workflow();
init_types();

// packages/core/src/tools/index.ts
init_types();

// packages/core/src/tools/generate/registry.ts
init_run2();

// packages/core/src/tools/index.ts
init_run2();
init_driver_bg();

// packages/core/src/foundation/index.ts
init_config();

// packages/core/src/foundation/cloud-store.ts
init_config();
init_paths();
import crypto5 from "node:crypto";
import fs22 from "node:fs";
import path22 from "node:path";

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

// packages/core/src/foundation/index.ts
init_paths();
init_process_state();

// packages/core/src/foundation/toggles.ts
init_paths();
import fs23 from "node:fs";
import path23 from "node:path";

// packages/core/src/foundation/index.ts
init_zip();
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

// packages/dsh/src/host/compat/v02.ts
function extractContextEpochV02(session) {
  for (const key of ["contextEpoch", "compactionSeq", "compactionCount", "epoch"]) {
    const val = session[key];
    if (typeof val === "number" && Number.isFinite(val)) return val;
    if (typeof val === "string" && val.trim() !== "") return val.trim();
  }
  return void 0;
}

// packages/dsh/src/host/compat/v03.ts
var HOST_ROOT_SYMBOL = Symbol.for("cordis.root");
function extractContextEpochV03(session) {
  const surface = session.surface;
  if (surface !== null && surface !== void 0 && typeof surface === "object") {
    const gen = surface.replaceGeneration;
    if (typeof gen === "number" && Number.isFinite(gen)) return `surface:${gen}`;
  }
  return void 0;
}
function normalizeJsonSchemaForV03(node) {
  if (node === null || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map((item) => normalizeJsonSchemaForV03(item));
  const rec = node;
  const out = {};
  for (const [key, value] of Object.entries(rec)) {
    if (key === "type" && Array.isArray(value)) {
      const types = value.filter((item) => typeof item === "string" && item !== "");
      out.oneOf = types.map((type) => ({ type }));
      continue;
    }
    if (key === "anyOf" && Array.isArray(value)) {
      out.oneOf = value.map((branch) => normalizeJsonSchemaForV03(branch));
      continue;
    }
    if (key === "properties" && value !== null && typeof value === "object" && !Array.isArray(value)) {
      const props = {};
      for (const [propKey, propSchema] of Object.entries(value)) {
        props[propKey] = normalizeJsonSchemaForV03(propSchema);
      }
      out.properties = props;
      continue;
    }
    if (key === "items") {
      out.items = normalizeJsonSchemaForV03(value);
      continue;
    }
    if (key === "oneOf" && Array.isArray(value)) {
      out.oneOf = value.map((branch) => normalizeJsonSchemaForV03(branch));
      continue;
    }
    out[key] = value;
  }
  return out;
}

// packages/dsh/src/host/session.ts
import crypto6 from "node:crypto";
var NOTICE_SOURCE_KIND = "plugin:dsh-comfyui-workbench";
function noticeMessage(text, id = crypto6.randomUUID()) {
  return {
    id,
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: NOTICE_SOURCE_KIND }
  };
}
function deliverSessionNotice(target, text, options) {
  const tag = options?.tag ?? "notify";
  try {
    target.followup(noticeMessage(text, options?.id));
  } catch (error) {
    try {
      options?.logger?.warn?.(`[${tag}] \u901A\u77E5\u672A\u9001\u8FBE\uFF1A${error instanceof Error ? error.message : String(error)}`);
    } catch {
    }
  }
}

// packages/dsh/src/host/tool-wrap.ts
function extractSessionId(agent) {
  if (agent === null || agent === void 0 || typeof agent !== "object") return void 0;
  const session = agent.session;
  if (session === null || session === void 0 || typeof session !== "object") return void 0;
  const id = session.id;
  return typeof id === "string" && id !== "" ? id : void 0;
}
function extractContextEpoch(agent) {
  if (agent === null || agent === void 0 || typeof agent !== "object") return void 0;
  const session = agent.session;
  if (session === null || session === void 0 || typeof session !== "object") return void 0;
  const rec = session;
  return extractContextEpochV03(rec) ?? extractContextEpochV02(rec);
}
function sanitizeLosslessJson(value, seen = /* @__PURE__ */ new WeakSet()) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => item === void 0 ? null : sanitizeLosslessJson(item, seen));
    }
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === void 0 || typeof item === "function" || typeof item === "symbol") continue;
      out[key] = sanitizeLosslessJson(item, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}
function wrapToolForDsh(spec, deps = {}) {
  const existingOutput = spec.output;
  const rawSchema = existingOutput?.schema ?? spec.outputSchema ?? { type: "object", additionalProperties: true };
  const output = {
    schema: normalizeJsonSchemaForV03(sanitizeLosslessJson(rawSchema)),
    render: existingOutput?.render ?? ((_args, value) => [
      { type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }
    ])
  };
  const parameters = normalizeJsonSchemaForV03(sanitizeLosslessJson(spec.parameters));
  return {
    ...spec,
    parameters,
    output,
    execute: async (args, exec) => {
      const sessionDir = exec?.sessionDir ?? deps.resolveSessionDirFor?.(exec?.agent);
      const outputDir = exec?.outputDir ?? deps.resolveOutputDirFor?.(exec?.agent);
      const sessionId = exec?.sessionId ?? extractSessionId(exec?.agent);
      const contextEpoch = exec?.contextEpoch ?? extractContextEpoch(exec?.agent);
      const agent = exec?.agent;
      const deliverNotice = exec?.deliverNotice ?? (agent !== void 0 && typeof agent.followup === "function" ? (text) => deliverSessionNotice(agent, text, {
        logger: deps.logger,
        tag: spec.name === "comfyui_run_batch" ? "batch" : "notify"
      }) : void 0);
      const onDeliverables = exec?.onDeliverables ?? (deps.presentDeliverables === void 0 ? void 0 : (files) => deps.presentDeliverables?.(exec?.agent, files, exec?.callId));
      const cleanExec = {
        ...exec?.callId === void 0 ? {} : { callId: exec.callId },
        ...exec?.signal === void 0 ? {} : { signal: exec.signal },
        // 注：DSH 0.3.0 `ToolRunContext` 不提供 `onProgress`；此处仅透传单测或自定义宿主显式注入的回调。
        ...exec?.onProgress === void 0 ? {} : { onProgress: exec.onProgress },
        ...sessionDir === void 0 ? {} : { sessionDir },
        ...outputDir === void 0 ? {} : { outputDir },
        ...sessionId === void 0 ? {} : { sessionId },
        ...contextEpoch === void 0 ? {} : { contextEpoch },
        ...deliverNotice === void 0 ? {} : { deliverNotice },
        ...onDeliverables === void 0 ? {} : { onDeliverables }
      };
      const result = await spec.execute(args, cleanExec);
      return sanitizeLosslessJson(result);
    }
  };
}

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
function resolveHostTools(ctx, options) {
  const tools = ctx.get?.("tools");
  if (tools === void 0 || tools === null) return void 0;
  if (typeof tools.register !== "function") {
    const err = new HostContractError({
      surface: "server",
      capability: "tools",
      feature: "register",
      expected: "function",
      actual: describeActual(typeof tools === "object" ? tools.register ?? tools : tools)
    });
    options?.onContractError?.(err);
    throw err;
  }
  return tools;
}
function registerHostTool(ctx, spec, options) {
  const warn = options?.warn ?? ((message) => console.warn(message));
  const tools = resolveHostTools(ctx, options?.onContractError === void 0 ? void 0 : { onContractError: options.onContractError });
  if (tools === void 0) {
    if (options?.missingMessage !== void 0) warn(options.missingMessage);
    return false;
  }
  const adaptedSpec = typeof spec.execute === "function" && spec.output === void 0 ? wrapToolForDsh(spec, options?.wrapDeps) : spec;
  try {
    const dispose = tools.register(adaptedSpec);
    if (options?.track !== void 0) {
      options.track(dispose);
    } else if (typeof dispose === "function") {
      onHostDispose(ctx, `${options?.label ?? "host"}: tool ${adaptedSpec.name}`, dispose);
    }
    options?.onRegistered?.(adaptedSpec, ctx);
    return true;
  } catch (error) {
    if (options?.throwOnError === true) throw error;
    const message = error instanceof Error ? error.message : String(error);
    warn(`[comfyui-workbench] \u5DE5\u5177 ${adaptedSpec.name} \u672A\u6CE8\u518C\uFF1A${message}`);
    return false;
  }
}
function registerHostTools(ctx, specs, options) {
  const warn = options?.warn ?? ((message) => console.warn(message));
  if (resolveHostTools(ctx, options?.onContractError === void 0 ? void 0 : { onContractError: options.onContractError }) === void 0) {
    if (options?.missingMessage !== void 0) warn(options.missingMessage);
    return 0;
  }
  let registered2 = 0;
  for (const spec of specs) {
    if (registerHostTool(ctx, spec, { ...options, warn })) {
      registered2 += 1;
    }
  }
  return registered2;
}

// packages/dsh/src/entries/danbooru.ts
var name = "dsh-comfyui-workbench:danbooru";
var inject = ["tools"];
function apply(ctx, config) {
  if (new Set(resolveSettings(config, process.env).disabledComponents).has(DANBOORU_COMPONENT)) {
    console.warn(`[comfyui-workbench] \u7EC4\u4EF6 ${DANBOORU_COMPONENT} \u5DF2\u6309\u914D\u7F6E\u5173\u95ED\u3002`);
    return;
  }
  const dataDir = pluginDataDir();
  const cache = createTagCache(dataDir);
  const logger = {
    info: (...args) => console.log(...args),
    warn: (...args) => console.warn(...args),
    error: (...args) => console.error(...args)
  };
  const deps = { dataDir, logger, cache };
  const registered2 = registerHostTools(ctx, [danbooruLookupTool(deps), danbooruSyncTool(deps, DEFAULT_SYNC)], {
    label: "danbooru",
    missingMessage: "[comfyui-workbench] \u62FF\u4E0D\u5230 tools \u670D\u52A1\uFF0CDanbooru \u5DE5\u5177\u672A\u6CE8\u518C\u3002"
  });
  if (registered2 === 0) return;
  console.log(`[comfyui-workbench] Danbooru \u5DE5\u5177\u5DF2\u6CE8\u518C ${registered2} \u4E2A\uFF08\u6570\u636E\u76EE\u5F55 ${dataDir}\uFF09`);
}
export {
  apply,
  inject,
  name
};
