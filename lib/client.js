window.__ModuleLoader__.load({ id: "dsh-comfyui-workbench", factory: (require) => { var module = { exports: {} }; var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// packages/dsh/src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  __test: () => __test,
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);

// packages/dsh/src/components/panel-workflow/client/OnboardingStrip.tsx
var import_react = require("react");

// packages/dsh/src/client/api/http.ts
var API = "comfyui-workbench/api";
function buildQuery(params) {
  if (params === void 0) return "";
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === void 0 || value === "") continue;
    qs.set(key, String(value));
  }
  const str2 = qs.toString();
  return str2 === "" ? "" : `?${str2}`;
}
async function apiRequest(route, options = {}) {
  const { method = "GET", params, body, headers, errorLabel = "\u8BF7\u6C42\u5931\u8D25", requireHttpOk = true } = options;
  const url = `${API}${route}${buildQuery(params)}`;
  const init = { method };
  const nextHeaders = { ...headers ?? {} };
  if (body !== void 0) {
    if (typeof Blob !== "undefined" && body instanceof Blob) {
      init.body = body;
    } else if (typeof body === "string") {
      init.body = body;
    } else {
      if (nextHeaders["Content-Type"] === void 0) nextHeaders["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
  }
  if (Object.keys(nextHeaders).length > 0) init.headers = nextHeaders;
  const res = await fetch(url, init);
  const data = await res.json().catch(() => null);
  const bag = data !== null && typeof data === "object" ? data : null;
  if (requireHttpOk && !res.ok || bag === null || bag.ok !== true) {
    const message = typeof bag?.message === "string" ? bag.message : `${errorLabel}\uFF1AHTTP ${res.status}`;
    throw new Error(message);
  }
  return bag;
}
async function apiJson(route, params) {
  return apiRequest(route, { method: "GET", ...params === void 0 ? {} : { params } });
}
async function apiPost(route, body, options = {}) {
  return apiRequest(route, { ...options, method: "POST", ...body === void 0 ? {} : { body } });
}
async function apiPut(route, body, options = {}) {
  return apiRequest(route, { ...options, method: "PUT", ...body === void 0 ? {} : { body } });
}
async function apiDelete(route, options = {}) {
  return apiRequest(route, { ...options, method: "DELETE" });
}

// packages/dsh/src/client/api/config.ts
async function setProgressStream(progressStream) {
  return postToggles({ progressStream });
}
async function setRunWait(runWait) {
  return postToggles({ runWait });
}
async function setNotifyMode(notifyMode) {
  return postToggles({ notifyMode });
}
async function postToggles(patch) {
  const bag = await apiPost("/config", patch, { errorLabel: "\u4FDD\u5B58\u5931\u8D25", requireHttpOk: false });
  const toggles = bag.toggles !== null && typeof bag.toggles === "object" ? bag.toggles : null;
  if (toggles === null) throw new Error("\u5BBF\u4E3B\u6CA1\u6709\u8FD4\u56DE\u5F00\u5173\u72B6\u6001\u3002");
  return toggles;
}
async function fetchConfig() {
  const data = await apiJson("/config");
  const bag = data.config !== null && typeof data.config === "object" ? data.config : null;
  if (bag === null) throw new Error("\u5BBF\u4E3B\u6CA1\u6709\u8FD4\u56DE\u914D\u7F6E\u3002");
  return bag;
}
async function discoverService() {
  const bag = await apiPost("/service/discover", void 0, { errorLabel: "\u63A2\u6D4B\u5931\u8D25", requireHttpOk: false });
  return bag;
}
async function freeMemory() {
  await apiPost("/free", void 0, { errorLabel: "\u91CA\u653E\u5931\u8D25", requireHttpOk: false });
}
async function fetchServiceStats() {
  const bag = await apiJson("/service/stats");
  const gpu = Array.isArray(bag.gpu) ? bag.gpu.flatMap((item) => {
    if (item === null || typeof item !== "object") return [];
    const row = item;
    const total = Number(row.vramTotal);
    if (Number.isFinite(total) === false) return [];
    return [{
      name: String(row.name ?? "GPU"),
      vramTotal: total,
      vramFree: Number(row.vramFree) || 0,
      vramUsedPct: Number(row.vramUsedPct) || 0
    }];
  }) : [];
  const active = Array.isArray(bag.active) ? bag.active.filter((item) => item !== null && typeof item === "object").map((item) => {
    const rawProgress = item.progress;
    const progress = rawProgress !== null && typeof rawProgress === "object" ? (() => {
      const value = Number(rawProgress.value);
      const max = Number(rawProgress.max);
      return Number.isFinite(value) && Number.isFinite(max) && max > 0 ? { value, max } : void 0;
    })() : void 0;
    const queuePosition = typeof item.queuePosition === "number" ? item.queuePosition : Number.NaN;
    return {
      ...typeof item.promptId === "string" ? { promptId: item.promptId } : {},
      ...typeof item.state === "string" ? { state: item.state } : {},
      ...typeof item.workflowId === "string" ? { workflowId: item.workflowId } : {},
      ...Number.isFinite(queuePosition) ? { queuePosition } : {},
      ...progress === void 0 ? {} : { progress }
    };
  }) : [];
  return {
    service: bag.service ?? null,
    ...typeof bag.mode === "string" ? { mode: bag.mode } : {},
    ...bag.capabilities !== null && typeof bag.capabilities === "object" ? { capabilities: bag.capabilities } : {},
    ...bag.activeCloud !== void 0 ? { activeCloud: bag.activeCloud } : {},
    gpu,
    active
  };
}
async function interruptRun() {
  await apiPost("/interrupt", void 0, { errorLabel: "\u4E2D\u65AD\u5931\u8D25", requireHttpOk: false });
}
async function startService() {
  const body = await apiPost("/service/start", void 0, { errorLabel: "\u542F\u52A8\u5931\u8D25" });
  return {
    started: body.started === true,
    ...body.service === void 0 ? {} : { service: body.service }
  };
}
async function stopService() {
  const body = await apiPost("/service/stop", void 0, { errorLabel: "\u505C\u6B62\u5931\u8D25", requireHttpOk: false });
  return {
    stopped: body.stopped === true,
    ...typeof body.message === "string" ? { message: body.message } : {}
  };
}
async function fetchDoctor() {
  const data = await apiJson("/doctor");
  const report = data.report;
  if (report === null || typeof report !== "object") throw new Error("\u81EA\u68C0\u6CA1\u6709\u8FD4\u56DE\u7ED3\u8BBA");
  const bag = report;
  const hostErrors = Array.isArray(bag.hostContractErrors) ? bag.hostContractErrors : Array.isArray(data.hostContractErrors) ? data.hostContractErrors : void 0;
  return {
    ok: bag.ok === true,
    items: Array.isArray(bag.items) ? bag.items : [],
    ...hostErrors === void 0 ? {} : { hostContractErrors: hostErrors }
  };
}

// packages/dsh/src/client/api/workflows.ts
var WorkflowExistsError = class extends Error {
  workflowId;
  constructor(workflowId, message) {
    super(message);
    this.name = "WorkflowExistsError";
    this.workflowId = workflowId;
  }
};
async function updateWorkflow(id, body) {
  const data = await apiPost(`/workflows/${encodeURIComponent(id)}`, body, { errorLabel: "\u4FDD\u5B58\u5931\u8D25", requireHttpOk: false });
  return data;
}
async function fetchRunStatus(promptId) {
  const bag = await apiRequest("/run-status", {
    params: { promptId },
    errorLabel: "\u67E5\u8FD0\u884C\u72B6\u6001\u5931\u8D25",
    requireHttpOk: false
  });
  return {
    found: bag.found === true,
    state: typeof bag.state === "string" ? bag.state : "unknown",
    ...typeof bag.queuePosition === "number" ? { queuePosition: bag.queuePosition } : {},
    ...bag.progress === void 0 ? {} : { progress: bag.progress },
    ...bag.error === void 0 ? {} : { error: bag.error },
    ...bag.artifacts === void 0 ? {} : { artifacts: bag.artifacts }
  };
}
async function parseImportResponse(res) {
  const data = await res.json().catch(() => null);
  const bag = data !== null && typeof data === "object" ? data : null;
  if (bag?.error === "already-exists") {
    throw new WorkflowExistsError(String(bag.workflowId ?? ""), typeof bag.message === "string" ? bag.message : "");
  }
  if (bag?.ok !== true) {
    throw new Error(typeof bag?.message === "string" ? bag.message : `\u5BFC\u5165\u5931\u8D25\uFF1AHTTP ${res.status}`);
  }
  return bag;
}
async function importWorkflow(body) {
  const res = await fetch(`${API}/workflows/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const bag = await parseImportResponse(res);
  return { workflowId: String(bag.workflowId ?? ""), replaced: bag.replaced === true };
}
async function importWorkflowPng(file, name2) {
  const headers = { "Content-Type": "image/png" };
  if (name2 !== void 0 && name2.trim() !== "") headers["x-workflow-name"] = encodeURIComponent(name2.trim());
  const res = await fetch(`${API}/workflows/import`, { method: "POST", headers, body: file });
  const bag = await parseImportResponse(res);
  return {
    workflowId: String(bag.workflowId ?? ""),
    replaced: bag.replaced === true,
    ...typeof bag.source === "string" ? { source: bag.source } : {},
    ...Array.isArray(bag.conversionNotes) ? { conversionNotes: bag.conversionNotes.filter((item) => typeof item === "string") } : {}
  };
}
function exportWorkflowBundleUrl(id) {
  return `${API}/workflows/${encodeURIComponent(id)}/export-bundle`;
}
async function previewWorkflowBundle(file) {
  const res = await fetch(`${API}/workflows/import-bundle?preview=1`, {
    method: "POST",
    headers: { "Content-Type": "application/zip" },
    body: file
  });
  const bag = await parseImportResponse(res);
  return bag;
}
async function importWorkflowBundle(file, options = {}) {
  const qs = new URLSearchParams();
  if (options.workflowId !== void 0 && options.workflowId.trim() !== "") qs.set("workflowId", options.workflowId.trim());
  if (options.overwrite === true) qs.set("overwrite", "1");
  const headers = { "Content-Type": "application/zip" };
  if (options.modelMap !== void 0 && Object.keys(options.modelMap).length > 0) {
    headers["x-workflow-model-map"] = encodeURIComponent(JSON.stringify(options.modelMap));
  }
  const suffix = qs.toString();
  const res = await fetch(`${API}/workflows/import-bundle${suffix === "" ? "" : `?${suffix}`}`, {
    method: "POST",
    headers,
    body: file
  });
  const bag = await parseImportResponse(res);
  return {
    workflowId: String(bag.workflowId ?? ""),
    replaced: bag.replaced === true,
    replacedModels: typeof bag.replacedModels === "number" ? bag.replacedModels : 0,
    redactedCount: typeof bag.redactedCount === "number" ? bag.redactedCount : 0
  };
}
async function fetchWorkflowList() {
  const data = await apiJson("/workflows");
  return {
    workflows: Array.isArray(data.workflows) ? data.workflows : [],
    ...Array.isArray(data.broken) ? { broken: data.broken } : {}
  };
}
async function fetchWorkflowDetail(workflowId) {
  const data = await apiJson(`/workflows/${encodeURIComponent(workflowId)}`);
  const surface = data.surface;
  if (surface === null || typeof surface !== "object") throw new Error("\u5BBF\u4E3B\u6CA1\u6709\u8FD4\u56DE IO \u9762\u3002");
  return {
    ...surface,
    ...typeof data.hasSkill === "boolean" ? { hasSkill: data.hasSkill } : {},
    ...typeof data.skill === "string" ? { skill: data.skill } : {},
    ...typeof data.skillHash === "string" ? { skillHash: data.skillHash } : {}
  };
}
async function postDirectRun(body, label) {
  const res = await fetch(`${API}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => null);
  const bag = data !== null && typeof data === "object" ? data : null;
  if (bag === null) throw new Error(`${label}\uFF1AHTTP ${res.status}`);
  return bag;
}
async function runDirect(input) {
  return postDirectRun(input, "\u8FD0\u884C\u5931\u8D25");
}
async function fetchWorkflowAudit() {
  const res = await fetch(`${API}/workflows/audit`);
  if (res.ok === false) throw new Error(`\u4F53\u68C0\u5931\u8D25\uFF1AHTTP ${res.status}`);
  const data = await res.json().catch(() => null);
  const bag = data !== null && typeof data === "object" ? data : {};
  const rows = (value) => Array.isArray(value) ? value.filter((item) => item !== null && typeof item === "object") : [];
  return {
    ok: bag.ok === true,
    ...typeof bag.error === "string" ? { error: bag.error } : {},
    ...typeof bag.healthy === "number" ? { healthy: bag.healthy } : {},
    ...typeof bag.total === "number" ? { total: bag.total } : {},
    ...typeof bag.verdict === "string" ? { verdict: bag.verdict } : {},
    dead: rows(bag.dead),
    degraded: rows(bag.degraded)
  };
}
async function removeWorkflow(id) {
  await apiDelete(`/workflows/${encodeURIComponent(id)}`, { errorLabel: "\u5220\u9664\u5931\u8D25" });
}
async function bootstrapWorkflowTemplates(kinds) {
  const bag = await apiPost("/workflows/bootstrap", void 0, {
    ...kinds === void 0 || kinds.length === 0 ? {} : { params: { kinds: kinds.join(",") } },
    errorLabel: "\u751F\u6210\u6A21\u677F\u5931\u8D25"
  });
  return {
    created: Array.isArray(bag.created) ? bag.created : [],
    skipped: Array.isArray(bag.skipped) ? bag.skipped : [],
    ...typeof bag.blocked === "string" ? { blocked: bag.blocked } : {}
  };
}

// packages/dsh/src/client/api/gallery.ts
async function uploadImage(blob, filename) {
  const body = await apiPost("/upload", blob, {
    params: { filename },
    headers: { "Content-Type": blob.type === "" ? "image/png" : blob.type },
    errorLabel: "\u4E0A\u4F20\u5931\u8D25"
  });
  return {
    path: String(body.path ?? ""),
    bytes: Number(body.bytes) || 0,
    name: String(body.name ?? filename),
    ...typeof body.width === "number" ? { width: body.width } : {},
    ...typeof body.height === "number" ? { height: body.height } : {}
  };
}
async function fetchMeta(path) {
  try {
    const data = await apiJson("/meta", { path });
    const meta = data.meta;
    return meta !== null && typeof meta === "object" && Array.isArray(meta) === false ? meta : void 0;
  } catch {
    return void 0;
  }
}
async function fetchTrash() {
  const data = await apiJson("/trash");
  const list = Array.isArray(data.entries) ? data.entries : [];
  return {
    entries: list.flatMap((item) => {
      if (item === null || typeof item !== "object") return [];
      const row = item;
      if (typeof row.dir !== "string" || typeof row.original !== "string") return [];
      return [{
        dir: row.dir,
        path: String(row.path ?? ""),
        original: row.original,
        name: String(row.name ?? ""),
        bytes: Number(row.bytes) || 0,
        trashedAt: String(row.trashedAt ?? "")
      }];
    })
  };
}
async function restoreTrash(dir) {
  const body = await apiPost("/trash/restore", { dir }, { errorLabel: "\u6062\u590D\u5931\u8D25" });
  return String(body.restored ?? "");
}
async function emptyTrash() {
  const body = await apiPost("/trash/empty", void 0, { errorLabel: "\u6E05\u7A7A\u5931\u8D25" });
  return Number(body.removed) || 0;
}
function fileUrl(path, thumb) {
  return `${API}/file?path=${encodeURIComponent(path)}${thumb === true ? "&thumb=1" : ""}`;
}
async function fetchBlob(path) {
  const res = await fetch(fileUrl(path));
  if (!res.ok) throw new Error(`\u8BFB\u53D6\u56FE\u7247\u5931\u8D25\uFF1AHTTP ${res.status}`);
  return await res.blob();
}
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5e3);
}

// packages/dsh/src/client/api/tags.ts
async function fetchTags(options) {
  const bag = await apiRequest("/tags", {
    params: {
      q: options.query,
      kind: options.kind,
      category: options.category,
      offset: options.offset,
      limit: options.limit
    },
    errorLabel: "\u53D6\u6807\u7B7E\u5931\u8D25",
    requireHttpOk: false
  });
  return {
    items: Array.isArray(bag.items) ? bag.items : [],
    total: typeof bag.total === "number" ? bag.total : 0
  };
}
async function fetchTagStats() {
  const bag = await apiRequest("/tags/stats", { errorLabel: "\u53D6\u6807\u7B7E\u7EDF\u8BA1\u5931\u8D25", requireHttpOk: false });
  return {
    kinds: bag.kinds !== null && typeof bag.kinds === "object" ? bag.kinds : {},
    categories: bag.categories !== null && typeof bag.categories === "object" ? bag.categories : {},
    labels: bag.labels !== null && typeof bag.labels === "object" ? bag.labels : {},
    total: typeof bag.total === "number" ? bag.total : 0
  };
}
function normalizeSyncState(bag) {
  return {
    state: bag.state ?? "idle",
    stage: typeof bag.stage === "string" ? bag.stage : "",
    done: typeof bag.done === "number" ? bag.done : 0,
    total: typeof bag.total === "number" ? bag.total : 0,
    message: typeof bag.message === "string" ? bag.message : "",
    lastSuccessAt: typeof bag.lastSuccessAt === "number" ? bag.lastSuccessAt : 0,
    results: Array.isArray(bag.results) ? bag.results : [],
    groups: bag.groups ?? null
  };
}
async function startTagSync() {
  return normalizeSyncState(await apiPost("/tags/sync", void 0, { errorLabel: "\u66F4\u65B0\u5931\u8D25", requireHttpOk: false }));
}
async function fetchTagSync() {
  return normalizeSyncState(await apiRequest("/tags/sync", { errorLabel: "\u66F4\u65B0\u5931\u8D25", requireHttpOk: false }));
}

// packages/dsh/src/client/api/materials.ts
async function fetchMaterialPacks() {
  const data = await apiJson("/materials/packs");
  return Array.isArray(data.packs) ? data.packs : [];
}
async function searchMaterials(params) {
  const data = await apiRequest("/materials/search", {
    params: {
      pack: params.pack,
      q: params.query,
      role: params.role,
      category: params.category,
      subcategory: params.subcategory,
      safe: params.safe === true ? "1" : void 0,
      limit: params.limit,
      offset: params.offset !== void 0 && params.offset > 0 ? params.offset : void 0
    }
  });
  return {
    items: Array.isArray(data.items) ? data.items : [],
    total: typeof data.total === "number" ? data.total : 0,
    ...data.countsByPack !== void 0 ? { countsByPack: data.countsByPack } : {}
  };
}
async function fetchMaterialCollections(params) {
  const data = await apiRequest("/materials/collections", {
    params: {
      pack: params.pack,
      q: params.query,
      limit: params.limit,
      offset: params.offset !== void 0 && params.offset > 0 ? params.offset : void 0
    }
  });
  return {
    items: Array.isArray(data.items) ? data.items : [],
    total: typeof data.total === "number" ? data.total : 0
  };
}
async function fetchMaterialEntry(ref) {
  const data = await apiJson("/materials/entry", { ref });
  if (data.entry === void 0 || data.entry === null) throw new Error(`\u627E\u4E0D\u5230\u7D20\u6750\uFF1A${ref}`);
  return data.entry;
}
function materialImageUrl(ref, slot = "", size = "thumb") {
  const qs = new URLSearchParams({ ref, size });
  if (slot !== "") qs.set("slot", slot);
  return `${API}/materials/image?${qs.toString()}`;
}
function materialMediaUrl(item, media, size = "thumb") {
  if (media.crop !== void 0 && item.packId === "atlas") {
    const file = size === "full" ? media.full : media.thumb || media.full;
    if (file !== "") {
      const qs = new URLSearchParams({ pack: item.packId, file });
      return `${API}/materials/image?${qs.toString()}`;
    }
  }
  return materialImageUrl(item.ref, media.slot, size);
}
async function materializeMaterial(body) {
  const bag = await apiPost("/materials/fetch", body, { errorLabel: "\u843D\u76D8\u5931\u8D25" });
  if (typeof bag.file !== "string") throw new Error("\u843D\u76D8\u5931\u8D25\uFF1A\u7F3A\u5C11\u6587\u4EF6\u8DEF\u5F84\u3002");
  return {
    file: bag.file,
    mediaType: typeof bag.mediaType === "string" ? bag.mediaType : "image/png",
    ...typeof bag.cropped === "boolean" ? { cropped: bag.cropped } : {},
    ...typeof bag.note === "string" ? { note: bag.note } : {}
  };
}
async function createPersonalMaterial(body) {
  const bag = await apiPost("/materials/personal/entries", body, { errorLabel: "\u521B\u5EFA\u5931\u8D25" });
  if (bag.entry === void 0) throw new Error("\u521B\u5EFA\u5931\u8D25\uFF1A\u7F3A\u5C11\u8FD4\u56DE\u6761\u76EE\u3002");
  return bag.entry;
}
async function updatePersonalMaterial(body) {
  const bag = await apiPut("/materials/personal/entry", body, { errorLabel: "\u66F4\u65B0\u5931\u8D25" });
  if (bag.entry === void 0) throw new Error("\u66F4\u65B0\u5931\u8D25\uFF1A\u7F3A\u5C11\u8FD4\u56DE\u6761\u76EE\u3002");
  return bag.entry;
}
async function deletePersonalMaterial(id) {
  await apiDelete("/materials/personal/entry", { params: { id }, errorLabel: "\u5220\u9664\u5931\u8D25" });
}
async function savePersonalCollection(body) {
  await apiPost("/materials/personal/collections", body, { errorLabel: "\u4FDD\u5B58\u7EC4\u5408\u5361\u5931\u8D25" });
}
async function deletePersonalCollection(id) {
  await apiDelete("/materials/personal/collections", { params: { id }, errorLabel: "\u5220\u9664\u7EC4\u5408\u5361\u5931\u8D25" });
}
function exportPersonalMaterialsUrl() {
  return `${API}/materials/personal/export`;
}
async function importPersonalMaterials(file, mode = "merge") {
  const bag = await apiPost("/materials/personal/import", file, {
    params: { mode },
    errorLabel: "\u5BFC\u5165\u5931\u8D25"
  });
  return {
    added: typeof bag.added === "number" ? bag.added : 0,
    skipped: typeof bag.skipped === "number" ? bag.skipped : 0,
    renamed: typeof bag.renamed === "number" ? bag.renamed : 0,
    collectionsAdded: typeof bag.collectionsAdded === "number" ? bag.collectionsAdded : 0
  };
}

// packages/dsh/src/client/api/cloud.ts
function asCapabilities(raw) {
  const bag = raw !== null && typeof raw === "object" ? raw : {};
  return {
    graphEdit: bag.graphEdit !== false,
    localService: bag.localService !== false,
    wsPreview: bag.wsPreview !== false,
    workflowBundle: bag.workflowBundle !== false,
    objectInfo: bag.objectInfo !== false
  };
}
function asActiveCloud(raw) {
  if (raw === null || raw === void 0 || typeof raw !== "object") return null;
  const bag = raw;
  if (typeof bag.id !== "string" || typeof bag.name !== "string") return null;
  return {
    id: bag.id,
    name: bag.name,
    provider: typeof bag.provider === "string" ? bag.provider : "custom-comfy"
  };
}
async function fetchCloudProfiles() {
  const bag = await apiJson("/cloud/profiles");
  return {
    activeProfileId: typeof bag.activeProfileId === "string" ? bag.activeProfileId : null,
    mode: typeof bag.mode === "string" ? bag.mode : "local",
    capabilities: asCapabilities(bag.capabilities),
    activeCloud: asActiveCloud(bag.activeCloud),
    profiles: Array.isArray(bag.profiles) ? bag.profiles : []
  };
}
async function saveCloudProfile(draft) {
  const bag = await apiPost("/cloud/profiles", draft, { errorLabel: "\u4FDD\u5B58\u4E91\u7AEF\u6863\u6848\u5931\u8D25", requireHttpOk: false });
  return {
    profile: bag.profile,
    activeProfileId: typeof bag.activeProfileId === "string" ? bag.activeProfileId : null,
    mode: typeof bag.mode === "string" ? bag.mode : "local",
    capabilities: asCapabilities(bag.capabilities),
    activeCloud: asActiveCloud(bag.activeCloud)
  };
}
async function deleteCloudProfileApi(id) {
  const bag = await apiPost("/cloud/profiles/delete", { id }, { errorLabel: "\u5220\u9664\u4E91\u7AEF\u6863\u6848\u5931\u8D25", requireHttpOk: false });
  return {
    deleted: bag.deleted === true,
    resetToLocal: bag.resetToLocal === true,
    activeProfileId: typeof bag.activeProfileId === "string" ? bag.activeProfileId : null,
    mode: typeof bag.mode === "string" ? bag.mode : "local",
    capabilities: asCapabilities(bag.capabilities),
    activeCloud: asActiveCloud(bag.activeCloud)
  };
}
async function activateCloudProfile(profileId) {
  const bag = await apiPost("/cloud/active", { profileId }, { errorLabel: "\u5207\u6362\u7B97\u529B\u5931\u8D25", requireHttpOk: false });
  return {
    activeProfileId: typeof bag.activeProfileId === "string" ? bag.activeProfileId : null,
    mode: typeof bag.mode === "string" ? bag.mode : "local",
    capabilities: asCapabilities(bag.capabilities),
    activeCloud: asActiveCloud(bag.activeCloud)
  };
}
async function testCloudProfile(payload) {
  const bag = await apiPost("/cloud/test", payload, { errorLabel: "\u4E91\u7AEF\u8FDE\u901A\u6D4B\u8BD5\u5931\u8D25", requireHttpOk: false });
  return {
    ok: bag.ok === true,
    latencyMs: typeof bag.latencyMs === "number" ? bag.latencyMs : 0,
    provider: typeof bag.provider === "string" ? bag.provider : "custom-comfy",
    detail: typeof bag.detail === "string" ? bag.detail : "",
    ...typeof bag.modelCount === "number" ? { modelCount: bag.modelCount } : {}
  };
}

// packages/dsh/src/client/clipboard.ts
async function toPngBlob(blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("\u65E0\u6CD5\u521B\u5EFA\u753B\u5E03\u4E0A\u4E0B\u6587\u3002");
  context.drawImage(bitmap, 0, 0);
  const png = await new Promise((resolve, reject) => {
    canvas.toBlob((out) => out !== null ? resolve(out) : reject(new Error("\u56FE\u7247\u8F6C\u7801\u5931\u8D25")), "image/png");
  });
  if (typeof bitmap.close === "function") bitmap.close();
  return png;
}
async function copyImageToClipboard(path) {
  if (typeof ClipboardItem === "undefined" || navigator.clipboard === void 0 || typeof navigator.clipboard.write !== "function") {
    throw new Error("\u8FD9\u4E2A\u73AF\u5883\u4E0D\u652F\u6301\u5199\u5165\u56FE\u7247\u526A\u8D34\u677F\uFF08\u9700\u8981\u5B89\u5168\u4E0A\u4E0B\u6587\uFF09\u3002");
  }
  const blob = await fetchBlob(path);
  const png = blob.type === "image/png" ? blob : await toPngBlob(blob);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}
async function copyTextToClipboard(text) {
  if (navigator.clipboard === void 0 || typeof navigator.clipboard.writeText !== "function") {
    throw new Error("\u8FD9\u4E2A\u73AF\u5883\u4E0D\u652F\u6301\u5199\u5165\u526A\u8D34\u677F\u3002");
  }
  await navigator.clipboard.writeText(text);
}

// packages/dsh/src/client/conversation.ts
function isVisibleElement(element) {
  if (!element.isConnected) return false;
  if (element.closest('[data-phase="settling"], [data-content-phase="settling"], [inert], [hidden]') !== null) return false;
  const view = element.ownerDocument?.defaultView ?? null;
  if (view !== null) {
    const style = view.getComputedStyle(element);
    if (style.display === "none" || style.visibility !== "visible") return false;
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
function pickComposerEditor(candidates, isVisible = isVisibleElement) {
  const usable = candidates.filter((element) => isVisible(element));
  const composer = usable.find((element) => element.hasAttribute("data-composer-input"));
  if (composer !== void 0) return composer;
  const scoped = usable.find((element) => element.closest("[data-input-scroll]") !== null);
  if (scoped !== void 0) return scoped;
  const lexical = usable.find((element) => element.hasAttribute("data-lexical-editor"));
  if (lexical !== void 0) return lexical;
  return usable[0] ?? null;
}
function findComposerEditor() {
  const candidates = Array.from(document.querySelectorAll('[contenteditable="true"]'));
  return pickComposerEditor(candidates);
}
async function waitForEditor(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = findComposerEditor();
    if (found !== null) return found;
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return null;
}
function pasteFile(editor, file) {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  let event = null;
  try {
    event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer });
  } catch {
    event = null;
  }
  if (event === null || event.clipboardData !== transfer) {
    event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: transfer });
  }
  editor.dispatchEvent(event);
}
function pasteText(editor, text) {
  const transfer = new DataTransfer();
  transfer.setData("text/plain", text);
  let event = null;
  try {
    event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer });
  } catch {
    event = null;
  }
  if (event === null || event.clipboardData !== transfer) {
    event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: transfer });
  }
  editor.dispatchEvent(event);
}
var DESCRIBE_INSTRUCTION = [
  "\u8BF7\u53C2\u8003\u8FD9\u5F20\u56FE\uFF0C\u5199\u4E00\u6761\u53EF\u4EE5\u76F4\u63A5\u7528\u4E8E\u751F\u56FE\u7684\u6B63\u5411\u63D0\u793A\u8BCD\u3002",
  "\u53EA\u8F93\u51FA\u4E00\u4E2A <prompt>\u2026</prompt> \u5757\uFF0C\u5757\u5185\u662F\u63D0\u793A\u8BCD\u672C\u8EAB\uFF0C\u4E0D\u8981\u89E3\u91CA\u3001\u4E0D\u8981\u7F57\u5217\u53C2\u6570\u3002"
].join("");
async function describeImage(item, actions) {
  await addToConversation(item, actions);
  const editor = findComposerEditor();
  if (editor === null) throw new Error("\u6CA1\u627E\u5230\u8F93\u5165\u6846\uFF0C\u65E0\u6CD5\u586B\u5165\u8F6C\u5199\u6307\u4EE4\u3002");
  try {
    editor.focus();
  } catch {
  }
  pasteText(editor, `
${DESCRIBE_INSTRUCTION}`);
}
async function sendTextToComposer(text, actions) {
  let editor = findComposerEditor();
  if (editor === null) {
    actions.goToConversation();
    editor = await waitForEditor(1400);
  }
  if (editor === null) return false;
  try {
    editor.focus();
  } catch {
  }
  pasteText(editor, text);
  return true;
}
async function addImageToConversation(blob, filename, actions, fallbackPath) {
  const type = blob.type !== "" && blob.type.startsWith("image/") ? blob.type : "image/png";
  const file = new File([blob], filename !== "" ? filename : "image.png", { type });
  let editor = findComposerEditor();
  if (editor === null) {
    actions.goToConversation();
    editor = await waitForEditor(1400);
  }
  if (editor === null) {
    if (fallbackPath !== void 0) {
      await copyImageToClipboard(fallbackPath);
      throw new Error("\u6CA1\u627E\u5230\u8F93\u5165\u6846\uFF0C\u56FE\u7247\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F\u3002");
    }
    throw new Error("\u6CA1\u627E\u5230\u8F93\u5165\u6846\uFF0C\u56FE\u7247\u6CA1\u80FD\u52A0\u5165\u5BF9\u8BDD\u3002");
  }
  try {
    editor.focus();
  } catch {
  }
  pasteFile(editor, file);
}
async function addToConversation(item, actions) {
  const blob = await fetchBlob(item.path);
  await addImageToConversation(blob, item.name, actions, item.path);
}

// packages/dsh/src/components/panel-workflow/client/OnboardingStrip.tsx
var import_jsx_runtime = require("react/jsx-runtime");
function OnboardingStrip({
  t,
  serviceOnline,
  workflowCount,
  bootstrapNote,
  goToConversation,
  onOpenCloud,
  onBootstrap,
  onOpenImport,
  onNotice,
  onError
}) {
  const [computeMode, setComputeMode] = (0, import_react.useState)("local");
  const [discovering, setDiscovering] = (0, import_react.useState)(false);
  const [discoverResult, setDiscoverResult] = (0, import_react.useState)(null);
  const [starting, setStarting] = (0, import_react.useState)(false);
  if (serviceOnline && workflowCount > 0) return null;
  const runDiscover = async () => {
    setDiscovering(true);
    try {
      const res = await discoverService();
      setDiscoverResult(res);
      if (res.recommendedBaseUrl !== void 0) {
        onNotice(t("onboardFoundEndpoint").replace("{url}", res.recommendedBaseUrl));
      } else if (res.installDir !== void 0) {
        onNotice(t("onboardFoundDir").replace("{dir}", res.installDir));
      } else {
        onNotice(t("onboardNotFound"));
      }
      onError("");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setDiscovering(false);
    }
  };
  const triggerStart = async () => {
    setStarting(true);
    try {
      await startService();
      onNotice(t("serviceStarting"));
      onError("");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setStarting(false);
    }
  };
  const sendExample = async (promptKey) => {
    const ok = await sendTextToComposer(t(promptKey), { goToConversation: goToConversation ?? (() => {
    }) });
    if (ok) onNotice(t("sendToChatDone"));
    else onError(t("sendToChatFailed"));
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "cwa-panel cwa-onboard", "aria-label": t("onboardTitle"), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-onboard-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("onboardTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-onboard-tabs", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: `cwa-chip${computeMode === "local" ? " on" : ""}`,
            onClick: () => setComputeMode("local"),
            children: t("onboardLocalMode")
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: `cwa-chip${computeMode === "remote" ? " on" : ""}`,
            onClick: () => setComputeMode("remote"),
            children: t("onboardCloudReserved")
          }
        )
      ] })
    ] }),
    computeMode === "remote" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-onboard-steps", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "cwa-hint", children: t("onboardCloudHint") }),
      onOpenCloud !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "cwf-ghost cwa-start-btn", onClick: onOpenCloud, children: t("onboardCloudAction") }) }) : null
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-onboard-steps", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: `cwa-onboard-step${serviceOnline ? " ok" : ""}`, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "cwa-badge", children: serviceOnline ? t("doctorLevelOk") : "1" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "cwa-onboard-label", children: t("onboardStep1") }),
        !serviceOnline ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-onboard-btns", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "cwf-ghost", disabled: discovering, onClick: () => {
            void runDiscover();
          }, children: discovering ? t("onboardDiscovering") : t("onboardDiscoverBtn") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "cwf-ghost cwa-start-btn", disabled: starting, onClick: () => {
            void triggerStart();
          }, children: t("startService") })
        ] }) : null
      ] }),
      discoverResult !== null ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-hint cwa-onboard-probe", children: [
        discoverResult.probedEndpoints.map((ep) => `${ep.label}: ${ep.reachable ? "\u2713" : "\xD7"}`).join(" \xB7 "),
        discoverResult.installDir !== void 0 ? ` \xB7 ${discoverResult.installDir}` : ""
      ] }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: `cwa-onboard-step${workflowCount > 0 ? " ok" : ""}`, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "cwa-badge", children: workflowCount > 0 ? t("doctorLevelOk") : "2" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "cwa-onboard-label", children: t("onboardStep2") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-onboard-btns", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "cwf-ghost", onClick: () => {
            void onBootstrap();
          }, children: t("bootstrap") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "cwf-ghost", onClick: onOpenImport, children: t("importWorkflow") })
        ] }),
        bootstrapNote !== "" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "cwa-fact", children: bootstrapNote }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-onboard-step", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "cwa-badge", children: "3" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "cwa-onboard-label", children: t("onboardStep3") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "cwa-onboard-btns", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "cwa-chip", onClick: () => {
            void sendExample("onboardExample1");
          }, children: t("onboardExampleLabel1") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "cwa-chip", onClick: () => {
            void sendExample("onboardExample2");
          }, children: t("onboardExampleLabel2") })
        ] })
      ] })
    ] })
  ] });
}

// packages/dsh/src/components/panel-workflow/client/WorkflowAdmin.tsx
var import_react6 = require("react");

// packages/dsh/src/client/icons-data.ts
var ICON_BODY = {
  workflow: '<rect x="3" y="3.5" width="7" height="6" rx="1.6"/><rect x="14" y="3.5" width="7" height="6" rx="1.6"/><rect x="3" y="14" width="7" height="6" rx="1.6"/><rect x="14" y="14" width="7" height="6" rx="1.6"/>',
  album: '<rect x="2.75" y="4.75" width="18.5" height="14.5" rx="2.6"/><circle cx="8.4" cy="9.7" r="1.55" fill="currentColor" stroke="none"/><path d="M3.9 17.4l4.35-4.2a1.6 1.6 0 0 1 2.2 0l3.55 3.5"/><path d="M12.9 14.2l1.75-1.7a1.6 1.6 0 0 1 2.2 0l2.55 2.5"/>',
  copy: '<rect x="9" y="9" width="11.5" height="11.5" rx="2.4"/><path d="M15 5.6A2.1 2.1 0 0 0 12.9 3.5H5.9A2.4 2.4 0 0 0 3.5 5.9v7a2.1 2.1 0 0 0 2.1 2.1"/>',
  text: '<path d="M4 6.5h16"/><path d="M4 12h11"/><path d="M4 17.5h8"/>',
  download: '<path d="M12 3.8v10.4"/><path d="M7.9 10.5l4.1 4.1 4.1-4.1"/><path d="M4.2 18.2v.6A2.2 2.2 0 0 0 6.4 21h11.2a2.2 2.2 0 0 0 2.2-2.2v-.6"/>',
  chat: '<path d="M4.2 5.8A2.3 2.3 0 0 1 6.5 3.5h11A2.3 2.3 0 0 1 19.8 5.8v8.2a2.3 2.3 0 0 1-2.3 2.3H9.6l-5.4 4z"/><path d="M12 7.6v5"/><path d="M9.5 10.1h5"/>',
  close: '<path d="M6.5 6.5l11 11"/><path d="M17.5 6.5l-11 11"/>',
  refresh: '<path d="M20.2 12a8.2 8.2 0 1 1-2.5-5.9"/><path d="M20.4 3.8v5h-5"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.6"/><path d="M15.6 15.6l4.4 4.4"/>',
  dock: '<rect x="3" y="4.2" width="18" height="15.6" rx="2.5"/><path d="M14.6 4.2v15.6"/>',
  chevronLeft: '<path d="M14.6 5.6L8 12l6.6 6.4"/>',
  chevronRight: '<path d="M9.4 5.6L16 12l-6.6 6.4"/>',
  minus: '<path d="M5.5 12h13"/>',
  plus: '<path d="M12 5.5v13"/><path d="M5.5 12h13"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4.5 17l4.6-4.4a2 2 0 0 1 2.7 0l2.1 2"/><path d="M13.5 15.5l1.9-1.8a2 2 0 0 1 2.7 0l1.4 1.3"/>',
  trash: '<path d="M4.5 6.8h15"/><path d="M9.4 6.8V4.9a1.4 1.4 0 0 1 1.4-1.4h2.4a1.4 1.4 0 0 1 1.4 1.4v1.9"/><path d="M6.6 6.8l.8 12a1.8 1.8 0 0 0 1.8 1.7h5.6a1.8 1.8 0 0 0 1.8-1.7l.8-12"/><path d="M10.3 10.4v6.2"/><path d="M13.7 10.4v6.2"/>'
};

// packages/dsh/src/client/icons.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
function Icon({ name: name2, size = 16 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "svg",
    {
      viewBox: "0 0 24 24",
      width: size,
      height: size,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.7,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      style: { display: "block" },
      dangerouslySetInnerHTML: { __html: ICON_BODY[name2] ?? "" }
    }
  );
}

// packages/dsh/src/client/styles.css
var styles_default = "/**\n * \u5DE5\u4F5C\u53F0\u6837\u5F0F \u2014\u2014 \u5DE6\u9884\u89C8 / \u53F3\u53C2\u6570\u7684\u7248\u5F0F\u3002\n *\n * \u53EA\u4F9D\u8D56\u5BBF\u4E3B token\uFF08`--dsw-alias-*`\uFF09\uFF0C\u6D45\u8272\u4E0E\u6DF1\u8272\u4E3B\u9898\u90FD\u81EA\u52A8\u8DDF\u968F\uFF1B\n * \u7248\u5F0F\u7528\u5BB9\u5668\u67E5\u8BE2\uFF0C\u9762\u677F\u88AB dock \u5230\u7A84\u4FA7\u680F\u65F6\u81EA\u52A8\u5E76\u6210\u5355\u5217\u3002\n */\n\n/* \u2500\u2500 \u5916\u58F3 \u2500\u2500 */\n.cwb-root{--w-bg:var(--dsw-alias-bg-base,#fff);--w-surface:var(--dsw-alias-bg-layer-1,#f6f6f7);--w-sunken:var(--dsw-alias-bg-layer-2,#ececef);--w-text:var(--dsw-alias-label-primary,#1f2023);--w-muted:var(--dsw-alias-label-secondary,#6b6f76);--w-line:var(--dsw-alias-border-l3,#dcdce0);--w-accent:var(--dsw-alias-state-business-primary,#4d6bfe);--w-danger:var(--dsw-alias-state-error-primary,#b53e3e);color:var(--w-text);font-family:inherit;font-size:var(--dsh-content-font-size,14px);line-height:1.5;height:100%;min-height:0;display:flex;flex-direction:column;container-type:inline-size;box-sizing:border-box}\n.cwb-root *,.cwb-root *::before,.cwb-root *::after{box-sizing:border-box}\n/* \u96F6\u6743\u91CD\u590D\u4F4D\u8868\u5355\u63A7\u4EF6\u7684\u5B57\u4F53\u4E0E\u989C\u8272\uFF0C\u907F\u514D\u538B\u8FC7\u5404\u9762\u677F\u5355\u7C7B\u540D\u6309\u94AE\uFF08\u5982 .cma-btn-primary / .cfa-lb-nav\uFF09\u7684\u663E\u5F0F color */\n:where(.cwb-root) :where(button,input,select,textarea){font:inherit;color:inherit}\n.cwb-root :focus-visible{outline:1px solid var(--w-accent);outline-offset:2px}\n/* \u2500\u2500 \u9876\u90E8\u9875\u7B7E \u2500\u2500 */\n.cwb-tabs{display:flex;gap:22px;padding:0 20px;border-bottom:1px solid var(--w-line);flex-shrink:0;min-height:46px;align-items:stretch}\n.cwb-tab{appearance:none;border:0;background:transparent;color:var(--w-muted);padding:0;font-size:.95em;cursor:pointer;position:relative;transition:color .12s ease}\n.cwb-tab:hover{color:var(--w-text)}\n.cwb-tab.on{color:var(--w-text);font-weight:500}\n.cwb-tab.on::after{content:'';position:absolute;left:0;right:0;bottom:-1px;height:2px;background:var(--w-accent);border-radius:2px 2px 0 0}\n/* \u2500\u2500 \u5E94\u7528\u533A\uFF1A\u9876\u90E8\u6761 + \u5DE6\u53F3\u4E24\u680F \u2500\u2500 */\n.cwb-body{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}\n.cwb-body>*{flex:1;min-height:0}\n.cwf-app{flex:1;min-height:0;display:flex;flex-direction:column}\n.cwf-top{display:flex;align-items:center;gap:10px;padding:10px 20px;flex-shrink:0;border-bottom:1px solid var(--w-line)}\n.cwf-pick{flex:1;min-width:0;display:flex;align-items:center;gap:8px;background:var(--w-surface);border:1px solid var(--w-line);border-radius:10px;padding:0 10px;height:36px}\n.cwf-pick select{flex:1;min-width:0;appearance:none;border:0;background:transparent;color:var(--w-text);font-size:.95em;cursor:pointer}\n.cwf-pick .cwf-chevron{width:7px;height:7px;border-right:1.5px solid var(--w-muted);border-bottom:1.5px solid var(--w-muted);transform:rotate(45deg);flex-shrink:0}\n.cwf-status{display:flex;align-items:center;gap:12px;font-size:.85em;color:var(--w-muted);white-space:nowrap}\n.cwf-status .cwf-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary,#5ba97a);display:inline-block;margin-right:6px}\n.cwf-status .cwf-dot.off{background:var(--w-muted)}\n.cwf-ghost{appearance:none;border:0;background:transparent;color:var(--w-muted);font-size:.9em;cursor:pointer;padding:4px 6px;border-radius:6px;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}\n.cwf-ghost:hover{background:var(--w-surface);color:var(--w-text)}\n\n.cwf-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1.32fr) minmax(330px,1fr);overflow:hidden}\n/* \u2500\u2500 \u5DE6\uFF1A\u9884\u89C8 \u2500\u2500 */\n.cwf-left{min-width:0;min-height:0;display:flex;flex-direction:column;padding:14px 16px 12px;gap:10px;border-right:1px solid var(--w-line)}\n.cwf-left-head{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:.88em;color:var(--w-muted);flex-shrink:0}\n.cwf-left-actions{display:flex;align-items:center;gap:10px}\n.cwf-stage{flex:1;min-height:200px;border-radius:14px;background:var(--w-sunken);overflow:hidden;position:relative;display:grid;place-items:center}\n.cwf-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}\n.cwf-stage-empty{display:flex;flex-direction:column;align-items:center;gap:10px;color:var(--w-muted);font-size:.88em;text-align:center;padding:24px}\n.cwf-stage-empty svg{opacity:.45}\n.cwf-stage-badge{position:absolute;left:10px;bottom:10px;display:flex;gap:6px;flex-wrap:wrap}\n.cwf-tag{background:#141519c9;color:#fff;font-size:.75em;padding:3px 8px;border-radius:6px}\n.cwf-stage-foot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex-shrink:0}\n.cwf-pill{appearance:none;border:1px solid var(--w-line);background:transparent;color:var(--w-muted);font-size:.82em;padding:5px 10px;border-radius:8px;cursor:pointer;transition:background-color .12s ease,color .12s ease}\n.cwf-pill:hover{background:var(--w-surface);color:var(--w-text)}\n.cwf-pill:disabled{opacity:.4;cursor:not-allowed}\n.cwf-strip{display:flex;gap:8px;overflow-x:auto;flex-shrink:0;padding:2px}\n.cwf-strip button{appearance:none;padding:0;width:58px;height:58px;border-radius:10px;overflow:hidden;border:1px solid var(--w-line);background:var(--w-sunken);cursor:pointer;flex-shrink:0}\n.cwf-strip button.on{border-color:var(--w-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--w-accent) 35%,transparent)}\n.cwf-strip img{width:100%;height:100%;object-fit:cover;display:block}\n/* \u2500\u2500 \u53F3\uFF1A\u8868\u5355 \u2500\u2500 */\n.cwf-right{min-width:0;min-height:0;display:flex;flex-direction:column;padding:14px 16px 0;gap:12px;overflow:auto;scrollbar-gutter:stable}\n.cwf-group{display:flex;flex-direction:column;gap:7px}\n.cwf-group-label{font-size:.86em;color:var(--w-muted);display:flex;align-items:center;justify-content:space-between;gap:8px}\n.cwf-area{width:100%;min-height:96px;max-height:26vh;resize:vertical;border-radius:12px;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-text);font-size:.95em;line-height:1.65;padding:10px 12px}\n.cwf-area:focus{border-color:var(--w-accent);background:var(--w-bg);outline:none}\n.cwf-ref{display:flex;align-items:center;gap:10px;border:1px solid var(--w-line);border-radius:12px;background:var(--w-surface);padding:8px;min-width:0}\n.cwf-ref-thumb{width:56px;height:56px;border-radius:8px;overflow:hidden;background:var(--w-sunken);flex-shrink:0;display:grid;place-items:center}\n.cwf-ref-thumb img{width:100%;height:100%;object-fit:cover;display:block}\n.cwf-ref-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}\n.cwf-ref-title{font-size:.9em}\n.cwf-ref-sub{font-size:.8em;color:var(--w-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.cwf-ratios{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}\n.cwf-ratio{appearance:none;border:1px solid var(--w-line);background:transparent;color:var(--w-muted);border-radius:10px;padding:8px 0;font-size:.88em;cursor:pointer;font-variant-numeric:tabular-nums;transition:border-color .12s ease,color .12s ease,background-color .12s ease}\n.cwf-ratio:hover{color:var(--w-text)}\n.cwf-ratio.on{border-color:var(--w-accent);color:var(--w-text);background:color-mix(in srgb,var(--w-accent) 10%,transparent)}\n.cwf-pairs{display:grid;grid-template-columns:1fr 1fr;gap:10px}\n.cwf-field{display:flex;flex-direction:column;gap:5px;min-width:0}\n.cwf-field-label{font-size:.82em;color:var(--w-muted);display:flex;align-items:center;gap:5px;min-height:16px}\n.cwf-req{color:var(--w-danger);font-weight:600}\n.cwf-field-type{font-size:.7em;opacity:.65;border:1px solid var(--w-line);padding:0 4px;border-radius:4px;letter-spacing:.02em}\n.cwf-icon-btn{appearance:none;border:0;background:transparent;color:var(--w-muted);padding:6px;border-radius:8px;cursor:pointer;display:grid;place-items:center;transition:background-color .12s ease,color .12s ease}\n.cwf-icon-btn:hover{background:var(--w-bg);color:var(--w-text)}\n.cwf-icon-danger:hover{color:var(--w-danger)}\n.cwf-drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:118px;padding:16px;border:1.5px dashed var(--w-line);border-radius:12px;background:var(--w-surface);cursor:pointer;text-align:center;transition:border-color .14s ease,background-color .14s ease}\n.cwf-drop:hover{border-color:var(--w-muted)}\n.cwf-drop.over{border-color:var(--w-accent);background:var(--w-bg)}\n.cwf-drop.busy{opacity:.7;cursor:progress}\n.cwf-drop-icon{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--w-bg);border:1px solid var(--w-line);color:var(--w-muted)}\n.cwf-drop-title{font-size:.92em;color:var(--w-text)}\n.cwf-drop-hint{font-size:.8em;color:var(--w-muted);line-height:1.5}\n.cwf-picked{display:flex;align-items:center;gap:10px;border:1px solid var(--w-line);border-radius:12px;background:var(--w-surface);padding:8px;min-width:0}\n.cwf-picked-thumb{width:56px;height:56px;flex-shrink:0;border-radius:8px;overflow:hidden;background:var(--w-sunken);display:grid;place-items:center}\n.cwf-picked-thumb img{width:100%;height:100%;object-fit:cover;display:block}\n.cwf-picked-meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}\n.cwf-picked-name{font-size:.9em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.cwf-picked-sub{font-size:.78em;color:var(--w-muted);font-variant-numeric:tabular-nums}\n.cwf-picked-actions{display:flex;gap:2px;flex-shrink:0}\n.cwf-input{width:100%;min-width:0;border-radius:10px;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-text);font-size:.92em;padding:8px 10px}\n.cwf-input:focus{border-color:var(--w-accent);background:var(--w-bg);outline:none}\n.cwf-hint{font-size:.78em;color:var(--w-muted);opacity:.9}\n.cwf-hint-err{color:var(--w-danger);opacity:1}\n.cwf-advanced{border:1px solid var(--w-line);border-radius:12px;background:var(--w-surface);overflow:hidden}\n.cwf-advanced>summary{cursor:pointer;padding:9px 12px;font-size:.86em;color:var(--w-muted);list-style:none;display:flex;align-items:center;gap:6px;user-select:none}\n.cwf-advanced>summary::-webkit-details-marker{display:none}\n.cwf-advanced>summary::before{content:'';width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);transition:transform .15s ease}\n.cwf-advanced[open]>summary::before{transform:rotate(45deg)}\n.cwf-advanced-body{padding:0 12px 12px;display:flex;flex-direction:column;gap:10px}\n.cwf-meta{font-size:.78em;color:var(--w-muted);line-height:1.6;padding:2px 0}\n\n.cwf-dock{position:sticky;bottom:0;padding:10px 0 14px;background:linear-gradient(to top,var(--w-bg) 70%,transparent);flex-shrink:0}\n.cwf-dock .cwf-generate{width:100%;appearance:none;border:1px solid transparent;border-radius:12px;padding:12px 16px;font-size:.98em;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;background:var(--w-text);color:var(--w-bg);transition:opacity .12s ease}\n.cwf-dock .cwf-generate:hover:not(:disabled){opacity:.86}\n.cwf-dock .cwf-generate:disabled{opacity:.5;cursor:not-allowed}\n.cwf-dock .cwf-kbd{margin-left:auto;font-size:.78em;opacity:.75;border:1px solid currentColor;border-radius:5px;padding:0 5px;line-height:1.5}\n\n.cwf-warn{display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap;padding:9px 11px;border:1px solid var(--w-line);border-left:3px solid var(--w-danger);border-radius:10px;background:var(--w-surface);font-size:.84em;line-height:1.55}\n.cwf-warn svg{color:var(--w-danger);flex-shrink:0;margin-top:2px}\n.cwf-warn-hint{color:var(--w-muted);flex-basis:100%}\n.cwf-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;color:var(--w-muted);padding:48px 24px}\n.cwf-empty-title{color:var(--w-text);font-size:1.05em}\n.cwf-notice{padding:8px 11px;border-radius:9px;background:var(--w-surface);border:1px solid var(--w-line);font-size:.84em}\n.cwf-notice.err{color:var(--w-danger)}\n.cwf-field .cwf-link{appearance:none;border:0;background:transparent;color:var(--w-muted);font-size:.8em;padding:2px 0;cursor:pointer;text-align:left;text-decoration:underline;text-underline-offset:3px}\n.cwf-field .cwf-link:hover{color:var(--w-text)}\n.cwf-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}\n/* \u2500\u2500 \u7A84\u9762\u677F\uFF1A\u5355\u5217 \u2500\u2500 */\n@container(max-width:900px){.cwf-main{grid-template-columns:1fr;overflow:auto}.cwf-left{border-right:0;border-bottom:1px solid var(--w-line);min-height:320px}.cwf-right{overflow:visible}.cwf-stage{min-height:240px}}\n@container(max-width:460px){.cwb-tabs{padding:0 14px;gap:14px}.cwf-top{padding:8px 12px}.cwf-ratios{grid-template-columns:repeat(2,1fr)}.cwf-pairs{grid-template-columns:1fr}}\n@media(prefers-reduced-motion:reduce){.cwb-root *{animation:none!important;transition:none!important}}\n/* \u2500\u2500 \u5DE5\u4F5C\u6D41\u7BA1\u7406 \u2500\u2500 */\n.cwa-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px 10px;border-bottom:1px solid var(--w-line);flex-shrink:0}\n.cwa-head-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}\n.cwa-title{font-size:1.02em;font-weight:600}\n.cwa-sub{font-size:.8em;color:var(--w-muted);margin-top:2px}\n.cwa-error{margin:10px 20px 0;padding:8px 11px;border-radius:9px;border:1px solid var(--w-danger);color:var(--w-danger);font-size:.84em}\n.cwa-notice{margin:10px 20px 0;padding:8px 11px;border-radius:9px;background:var(--w-surface);border:1px solid var(--w-line);font-size:.84em}\n.cwa-list{flex:1;min-height:0;overflow:auto;padding:12px 20px 24px;display:flex;flex-direction:column;gap:10px;scrollbar-gutter:stable}\n.cwa-row{border:1px solid var(--w-line);border-radius:12px;background:var(--w-surface);padding:11px 13px;display:flex;flex-direction:column;gap:8px;transition:opacity .15s ease}\n.cwa-row.off{opacity:.62}\n.cwa-row-head{display:flex;align-items:flex-start;gap:11px}\n.cwa-switch{position:relative;display:inline-flex;flex-shrink:0;cursor:pointer;margin-top:2px}\n.cwa-switch input{position:absolute;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}\n.cwa-track{width:34px;height:19px;border-radius:99px;background:var(--w-line);position:relative;transition:background-color .16s ease;display:block}\n.cwa-knob{position:absolute;top:2px;left:2px;width:15px;height:15px;border-radius:50%;background:var(--w-bg);box-shadow:0 1px 2px #0003;transition:transform .16s ease}\n.cwa-switch input:checked+.cwa-track{background:var(--w-accent)}\n.cwa-switch input:checked+.cwa-track .cwa-knob{transform:translateX(15px)}\n.cwa-switch input:focus-visible+.cwa-track{outline:1px solid var(--w-accent);outline-offset:2px}\n.cwa-meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}\n.cwa-name{font-size:.94em;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.cwa-facts{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:.78em;color:var(--w-muted)}\n.cwa-badge{background:var(--w-bg);border:1px solid var(--w-line);border-radius:5px;padding:0 5px;color:var(--w-text)}\n.cwa-warn{font-size:.78em;color:var(--w-danger)}\n.cwa-note{width:100%;resize:vertical;min-height:46px;border-radius:9px;border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-text);font-size:.86em;line-height:1.55;padding:7px 9px}\n.cwa-note:focus{border-color:var(--w-accent);outline:none}\n.cwa-note::placeholder{color:var(--w-muted)}\n.cwa-actions{display:flex;align-items:center;gap:8px;justify-content:flex-end;flex-wrap:wrap}\n.cwa-actions label.cwf-ghost{margin-right:auto}\n.cwa-strip{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}\n.cwa-strip-facts{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:.8em;color:var(--w-muted)}\n/* \u2500\u2500 \u5DE5\u4F5C\u6D41\u7BA1\u7406\uFF1A\u7D27\u51D1\u63A7\u5236\u6761\u3001\u5206\u7EC4\u6298\u53E0\u3001\u5361\u7247\u8BE6\u60C5 \u2500\u2500 */\n.cwa-dropping{outline:2px dashed var(--w-accent);outline-offset:-6px}\n.cwa-import-btn{display:inline-flex;align-items:center;gap:5px}\n.cwa-strip-line{padding:8px 20px;border-bottom:1px solid var(--w-line);flex-shrink:0}\n.cwa-service{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;color:var(--w-text);font:inherit;font-size:.82em;cursor:pointer;padding:0}\n.cwa-service-text{white-space:nowrap}\n.cwa-dot{width:8px;height:8px;border-radius:50%;background:var(--w-muted);flex-shrink:0}\n.cwa-dot.state-ready,.cwa-dot.state-external{background:#3fb950}\n.cwa-dot.state-starting{background:#d29922;animation:cwa-pulse 1.2s ease-in-out infinite}\n.cwa-dot.state-failed{background:var(--w-danger)}\n@keyframes cwa-pulse{50%{opacity:.35}}\n.cwa-queue-btn{border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-muted);cursor:pointer;font:inherit}\n.cwa-queue-btn.on{border-color:var(--w-accent);color:var(--w-accent)}\n.cwa-panel{margin:8px 20px 0;border:1px solid var(--w-line);border-radius:10px;background:var(--w-surface);padding:9px 11px;font-size:.84em}\n.cwa-list-empty{color:var(--w-muted);font-size:.86em}\n.cwa-queue-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:5px}\n.cwa-queue-row{display:flex;align-items:center;gap:7px;flex-wrap:wrap}\n.cwa-queue-wf{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em}\n.cwa-fact{color:var(--w-muted)}\n.cwa-setting-row{display:flex;align-items:flex-start;gap:11px}\n.cwa-setting-row+.cwa-setting-row{margin-top:9px;padding-top:9px;border-top:1px solid var(--w-line)}\n.cwa-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 20px 0;flex-shrink:0}\n.cwa-search{flex:1;min-width:150px;height:28px;padding:0 9px;border-radius:8px;border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-text);font:inherit;font-size:.84em}\n.cwa-search:focus{border-color:var(--w-accent);outline:none}\n.cwa-filters{display:flex;align-items:center;gap:4px;flex-wrap:wrap}\n.cwa-chip{height:26px;padding:0 9px;border-radius:99px;border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-muted);font:inherit;font-size:.78em;cursor:pointer}\n.cwa-chip.on{border-color:var(--w-accent);color:var(--w-accent);background:var(--w-surface)}\n.cwa-toolbar-actions{display:flex;align-items:center;gap:4px;margin-left:auto}\n.cwa-group{border:1px solid var(--w-line);border-radius:12px;background:var(--w-surface);overflow:hidden;flex-shrink:0}\n.cwa-group+.cwa-group{margin-top:8px}\n.cwa-group-head{display:flex;align-items:center;gap:7px;width:100%;padding:8px 11px;border:0;background:transparent;color:var(--w-text);font:inherit;font-size:.86em;text-align:left;cursor:pointer}\n.cwa-group-head:hover{background:var(--w-bg)}\n.cwa-group.open>.cwa-group-head{border-bottom:1px solid var(--w-line)}\n.cwa-group-arrow{width:12px;color:var(--w-muted);flex-shrink:0}\n.cwa-group-name{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:52%}\n.cwa-group-warn{width:16px;height:16px;border-radius:50%;background:var(--w-danger);color:#fff;font-size:.72em;line-height:16px;text-align:center;flex-shrink:0}\n.cwa-group-body{padding:9px 11px;display:flex;flex-direction:column;gap:8px}\n.cwa-card{padding:9px 11px}\n.cwa-card.open{border-color:var(--w-accent)}\n.cwa-card-title{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}\n.cwa-chip-badge{opacity:.85}\n.cwa-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.94em;color:var(--w-muted)}\n.cwa-note-preview{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:42vw}\n.cwa-expand{border:0;background:transparent;color:var(--w-muted);cursor:pointer;padding:2px;display:inline-flex;flex-shrink:0}\n.cwa-card.open .cwa-expand{transform:rotate(90deg)}\n.cwa-card-body{display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid var(--w-line)}\n.cwa-field{display:flex;flex-direction:column;gap:4px}\n.cwa-field-label{font-size:.76em;color:var(--w-muted)}\n.cwa-slots{display:flex;flex-direction:column;gap:5px}\n.cwa-slot-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:3px}\n.cwa-slot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:.8em}\n.cwa-req{border-color:var(--w-danger);color:var(--w-danger)}\n.cwa-link{border:0;background:transparent;color:var(--w-accent);font:inherit;font-size:.78em;cursor:pointer;padding:0;text-align:left}\n.cwa-hint{font-size:.78em;color:var(--w-muted);line-height:1.5}\n.cwa-confirm-text{flex:1;text-align:left}\n.cwa-confirm-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-radius:8px;border:1px solid var(--w-danger);background:var(--w-bg)}\n.cwa-start-btn{color:var(--w-accent)}\n.cwa-save{flex-shrink:0}\n.cwa-queue{display:flex;flex-direction:column;gap:6px}\n.cwa-settings{display:flex;flex-direction:column;gap:0}\n.cwa-import{gap:8px}\n.cwa-presets{display:flex;flex-direction:column;gap:5px}\n.cwa-preset-del{margin-left:auto}\n.cwa-batch-report{display:flex;flex-direction:column;gap:3px}\n.cwa-group-head[disabled]{cursor:default;opacity:.9}\n/*\n * `.cwa-list` \u662F\u552F\u4E00\u7684\u6EDA\u52A8\u533A\uFF08flex:1;min-height:0;overflow:auto\uFF09\uFF0C\u4F46\u5B83\u7684\u5B50\u9879\u9ED8\u8BA4\n * `flex-shrink:1` \u2014\u2014 \u5185\u5BB9\u4E00\u9AD8\uFF0Cflex \u5148\u628A\u6BCF\u4E2A\u7EC4\u538B\u6241\uFF0C`.cwa-group` \u7684 `overflow:hidden`\n * \u518D\u628A\u538B\u6389\u7684\u90E8\u5206\u88C1\u6389\uFF1A\u5C55\u5F00\u7684\u5361\u7247\u770B\u8D77\u6765\"\u88AB\u622A\u65AD\"\uFF0C\u800C\u4E14\u56E0\u4E3A\u6CA1\u6709\u6EA2\u51FA\u5230\u6EDA\u52A8\u533A\uFF0C\u8FDE\u6EDA\u52A8\u6761\u90FD\u4E0D\u51FA\u73B0\u3002\n * \u5B50\u9879\u4E00\u5F8B `flex-shrink:0`\uFF0C\u8BA9\u9AD8\u5EA6\u7531\u5185\u5BB9\u51B3\u5B9A\u3001\u7531 `.cwa-list` \u7EDF\u4E00\u6EDA\u52A8\u3002\n */\n.cwa-group+.cwa-group{margin-top:0}\n.cwa-panel,.cwa-import,.cwa-card{flex-shrink:0}\n.cwa-card-body{min-height:0}\n/* \u69FD\u4F4D\u5F88\u591A\u65F6\u5361\u7247\u4F1A\u5F88\u9AD8\uFF1B\u7ED9\u4E2A\u4E0A\u9650\u5E76\u8BA9\u5B83\u5728\u5361\u7247\u5185\u6EDA\u52A8\uFF0C\u907F\u514D\u4E00\u5C42\u6821\u9A8C\u628A\u6574\u5C4F\u9876\u8D70 */\n.cwa-slots{max-height:260px;overflow:auto;scrollbar-gutter:stable}\n\n/* \u73AF\u5883\u81EA\u68C0\u5F39\u7A97\u4E0E\u7A7A\u6001\u5165\u53E3\uFF08v0.9 Doctor\uFF09 */\n.cwa-doctor{display:flex;flex-direction:column;gap:8px;padding:10px 12px;flex-shrink:0}\n.cwa-doctor-head{display:flex;align-items:center;justify-content:space-between;gap:8px}\n.cwa-doctor-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;max-height:320px;overflow:auto}\n.cwa-doctor-item{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;padding:6px 8px;border-radius:6px;border:1px solid var(--w-line);font-size:12px}\n.cwa-doctor-item.lv-fail{border-color:rgba(220,90,90,.55)}\n.cwa-doctor-item.lv-warn{border-color:rgba(214,161,58,.5)}\n.cwa-doctor-title{font-weight:600}\n.cwa-doctor-fix{flex-basis:100%;font-size:11px;opacity:.75}\n.cwa-doctor-err{font-size:12px;color:#d97575}\n.cwa-doctor-sum{font-size:12px;opacity:.85}\n.cwa-doctor-sum.bad{color:#d97575}\n.cwa-empty-actions{display:flex;align-items:center;gap:8px;margin-top:6px}\n/* \u5BBF\u4E3B\u5951\u7EA6\u7834\u574F\u544A\u8B66\u6761 */\n.cwb-contract-banner{display:flex;flex-direction:column;gap:4px;padding:8px 16px;background:color-mix(in srgb,var(--w-danger) 10%,var(--w-surface));border-bottom:1px solid color-mix(in srgb,var(--w-danger) 40%,var(--w-line));font-size:12px;flex-shrink:0}\n.cwb-contract-head{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--w-danger)}\n.cwb-contract-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}\n.cwb-contract-item{display:flex;flex-wrap:wrap;gap:6px;align-items:baseline;color:var(--w-text)}\n/* \u5DE5\u4F5C\u6D41\u4E13\u5C5E Skill */\n.cwa-skill-badge{border-color:color-mix(in srgb,var(--w-accent) 55%,var(--w-line));color:var(--w-accent)}\n.cwa-skill-box{display:flex;flex-direction:column;gap:5px}\n.cwa-skill-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap}\n.cwa-skill-editor{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.82em;min-height:96px}\n/* \u5DE5\u4F5C\u6D41\u6574\u5305\u5206\u4EAB\u4E0E\u66FF\u8EAB\u6620\u5C04 */\n.cwa-bundle-preview{display:flex;flex-direction:column;gap:8px;padding:8px 10px;border:1px solid var(--w-line);border-radius:9px;background:var(--w-bg)}\n.cwa-bundle-warn{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.cwa-bundle-models{display:flex;flex-direction:column;gap:6px}\n.cwa-bundle-model-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.cwa-bundle-model-row>.cwa-mono{flex:1;min-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n/* \u65B0\u624B\u5F15\u5BFC\u4E0E\u52A8\u4F5C\u5316 Doctor */\n.cwa-onboard{display:flex;flex-direction:column;gap:8px;padding:10px 12px}\n.cwa-onboard-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}\n.cwa-onboard-tabs{display:flex;align-items:center;gap:5px}\n.cwa-onboard-steps{display:flex;flex-direction:column;gap:7px}\n.cwa-onboard-step{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:.86em}\n.cwa-onboard-step.ok .cwa-onboard-label{color:var(--w-muted)}\n.cwa-onboard-label{font-weight:500}\n.cwa-onboard-btns{display:flex;align-items:center;gap:6px;flex-wrap:wrap}\n.cwa-onboard-probe{padding-left:22px}\n.cwa-doctor-action{margin-left:auto;font-size:11px;padding:2px 8px}\n";

// packages/core/src/foundation/prefs.ts
var PREFIX = "dsh-comfyui-workbench:";
function storage() {
  try {
    const view = globalThis.window;
    return view?.localStorage;
  } catch {
    return void 0;
  }
}
function readPref(key, fallback) {
  try {
    const raw = storage()?.getItem(PREFIX + key);
    if (raw === "1") return true;
    if (raw === "0") return false;
    return fallback;
  } catch {
    return fallback;
  }
}
function writePref(key, value) {
  try {
    storage()?.setItem(PREFIX + key, value ? "1" : "0");
  } catch {
  }
}

// packages/dsh/src/components/panel-workflow/client/DoctorModal.tsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function DoctorModal({ t, doctor, showBootstrap, onClose, onBootstrap, onAction }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("article", { className: "cwa-panel cwa-doctor", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "cwa-doctor-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: t("doctorTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("button", { type: "button", className: "cwf-ghost", onClick: onClose, children: t("doctorClose") })
    ] }),
    doctor.busy ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "cwa-list-empty", children: t("doctorRunning") }) : null,
    doctor.error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "cwa-doctor-err", children: t("doctorError").replace("{message}", doctor.error) }) : null,
    !doctor.busy && doctor.error === "" ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("ul", { className: "cwa-doctor-list", children: doctor.items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("li", { className: `cwa-doctor-item lv-${item.level}`, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cwa-badge", children: item.level === "ok" ? t("doctorLevelOk") : item.level === "warn" ? t("doctorLevelWarn") : t("doctorLevelFail") }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cwa-doctor-title", children: item.title }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cwa-fact", children: item.detail }),
      item.fix !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cwa-doctor-fix", children: item.fix }) : null,
      item.action !== void 0 && onAction !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        "button",
        {
          type: "button",
          className: "cwf-ghost cwa-doctor-action",
          onClick: () => {
            void onAction(item.action.kind);
          },
          children: item.action.label
        }
      ) : null
    ] }, item.id)) }) : null,
    !doctor.busy && doctor.error === "" ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: `cwa-doctor-sum${doctor.ok ? "" : " bad"}`, children: doctor.ok ? t("doctorPass") : t("doctorBlocked") }) : null,
    showBootstrap ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("button", { type: "button", className: "cwf-ghost", onClick: () => {
      void onBootstrap();
    }, children: t("bootstrap") }) : null
  ] });
}

// packages/dsh/src/components/panel-workflow/client/grouping.ts
var TAIL_KEY = "\0tail";
var TAIL_LABEL = "\u540E\u5904\u7406 / \u901A\u7528\u5DE5\u5177";
var WEIGHT_EXT = /\.(safetensors|ckpt|gguf|pt|pth|bin)$/i;
var MODEL_KINDS = /* @__PURE__ */ new Set(["checkpoint", "diffusion"]);
function normalizePath(value) {
  return value.replace(/\\/g, "/").trim().toLowerCase();
}
function labelOf(model) {
  const normalized = model.replace(/\\/g, "/");
  const base = normalized.slice(normalized.lastIndexOf("/") + 1);
  return base.replace(WEIGHT_EXT, "");
}
function modelGroupOf(item) {
  const model = typeof item.model === "string" ? item.model.trim() : "";
  const kind = typeof item.modelKind === "string" ? item.modelKind : "";
  if (model === "" || MODEL_KINDS.has(kind) === false) {
    return { key: TAIL_KEY, label: TAIL_LABEL, kind: "", tail: true };
  }
  return { key: normalizePath(model), label: labelOf(model), kind, tail: false };
}
function matchesQuery(item, query) {
  if (query === "") return true;
  const haystack = `${item.title} ${item.workflowId} ${item.model} ${item.description}`.toLowerCase();
  return haystack.includes(query);
}
function matchesFilter(item, filter, auditWarnIds) {
  if (filter === "enabled") return item.enabled !== false;
  if (filter === "disabled") return item.enabled === false;
  if (filter === "image") return (item.imageSlots?.length ?? 0) > 0;
  if (filter === "warning") {
    return (item.missingModels?.length ?? 0) > 0 || (auditWarnIds?.has(item.workflowId) ?? false);
  }
  return true;
}
function groupWorkflows(items, options = {}) {
  const query = (options.query ?? "").trim().toLowerCase();
  const filter = options.filter ?? "all";
  const auditWarnIds = options.auditWarnIds;
  const groups = /* @__PURE__ */ new Map();
  for (const item of items) {
    if (matchesFilter(item, filter, auditWarnIds) === false) continue;
    if (matchesQuery(item, query) === false) continue;
    const shape = modelGroupOf(item);
    const itemWarning = (item.missingModels?.length ?? 0) > 0 || (auditWarnIds?.has(item.workflowId) ?? false);
    const existing = groups.get(shape.key);
    if (existing === void 0) {
      groups.set(shape.key, {
        key: shape.key,
        label: shape.label,
        kind: shape.kind,
        items: [item],
        enabledCount: item.enabled === false ? 0 : 1,
        warning: itemWarning,
        tail: shape.tail
      });
    } else {
      existing.items.push(item);
      if (item.enabled !== false) existing.enabledCount += 1;
      if (itemWarning) existing.warning = true;
    }
  }
  return [...groups.values()].sort((a, b) => {
    if (a.tail !== b.tail) return a.tail ? 1 : -1;
    if (a.enabledCount !== b.enabledCount) return b.enabledCount - a.enabledCount;
    return a.label.localeCompare(b.label);
  });
}
function resolveExpanded(groups, saved, forceExpandAll) {
  const out = {};
  for (const group of groups) {
    out[group.key] = forceExpandAll ? true : saved[group.key] === true;
  }
  return out;
}
function isFiltering(query, filter) {
  return query.trim() !== "" || filter !== "all";
}
function groupsToExpandForAudit(groups, audited) {
  return groups.filter((group) => group.items.some((item) => audited.has(item.workflowId))).map((group) => group.key);
}

// packages/dsh/src/components/panel-workflow/client/ImportModal.tsx
var import_react2 = require("react");
var import_jsx_runtime4 = require("react/jsx-runtime");
function isZipFile(file) {
  return file.type === "application/zip" || /\.(?:cwb\.)?zip$/i.test(file.name);
}
async function handleWorkflowFileDrop(list, callbacks) {
  const { t, typedName, onSingleJson, onBundleFile, onNotice, onError, onBatchReport, onImported } = callbacks;
  const files = list === void 0 ? [] : Array.from(list);
  if (files.length === 0) return;
  if (files.length === 1) {
    const file = files[0];
    if (file === void 0) return;
    if (isZipFile(file)) {
      if (onBundleFile !== void 0) {
        onBundleFile(file);
        return;
      }
      try {
        const result = await importWorkflowBundle(file, typedName?.trim() ? { workflowId: typedName.trim() } : {});
        onNotice((result.replaced ? t("importReplaced") : t("importDone")).replace("{id}", result.workflowId));
        onError("");
        onImported();
      } catch (reason) {
        onError(reason instanceof Error ? reason.message : String(reason));
      }
      return;
    }
    const isPng = file.type === "image/png" || /\.png$/i.test(file.name);
    if (isPng) {
      try {
        const name2 = typedName !== void 0 && typedName.trim() !== "" ? typedName.trim() : file.name.replace(/\.png$/i, "");
        const result = await importWorkflowPng(file, name2);
        const notes = result.conversionNotes ?? [];
        const base = (result.replaced ? t("importReplaced") : t("importDone")).replace("{id}", result.workflowId);
        onNotice(notes.length === 0 ? base : `${base} (${notes.join(" ")})`);
        onError("");
        onImported();
      } catch (reason) {
        if (reason instanceof WorkflowExistsError) {
          onError(t("importNameTaken").replace("{id}", reason.workflowId));
          return;
        }
        onError(reason instanceof Error ? reason.message : String(reason));
      }
      return;
    }
    try {
      const content = await file.text();
      onSingleJson(file.name.replace(/\.json$/i, ""), content);
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    }
    return;
  }
  onBatchReport([]);
  const done = [];
  const failed = [];
  for (const file of files) {
    try {
      if (isZipFile(file)) {
        const result = await importWorkflowBundle(file);
        done.push(result.workflowId);
      } else if (file.type === "image/png" || /\.png$/i.test(file.name)) {
        const result = await importWorkflowPng(file, file.name.replace(/\.png$/i, ""));
        done.push(result.workflowId);
      } else {
        const parsed = JSON.parse(await file.text());
        const stem = file.name.replace(/\.json$/i, "").trim();
        const result = await importWorkflow({ ...stem === "" ? {} : { name: stem }, workflow: parsed });
        done.push(result.workflowId);
      }
    } catch (reason) {
      failed.push(`${file.name}\uFF1A${reason instanceof Error ? reason.message : String(reason)}`);
    }
  }
  onBatchReport([
    ...done.length === 0 ? [] : [t("importBatchDone").replace("{n}", String(done.length)).replace("{names}", done.join("\u3001"))],
    ...failed.length === 0 ? [] : [t("importBatchFailed").replace("{n}", String(failed.length)), ...failed]
  ]);
  onImported();
}
function ImportModal({
  t,
  draft,
  onClose,
  onNotice,
  onError,
  onBatchReport,
  onImported
}) {
  const [importName, setImportName] = (0, import_react2.useState)("");
  const [importText, setImportText] = (0, import_react2.useState)("");
  const [importing, setImporting] = (0, import_react2.useState)(false);
  const [bundleState, setBundleState] = (0, import_react2.useState)(null);
  const [pendingOverwrite, setPendingOverwrite] = (0, import_react2.useState)(null);
  const inspectBundle = async (file) => {
    setImporting(true);
    setPendingOverwrite(null);
    try {
      const preview = await previewWorkflowBundle(file);
      const initialMap = {};
      for (const name2 of preview.missingModels) {
        const candidates = preview.suggestModels[name2] ?? preview.availableModels;
        if (candidates[0] !== void 0) initialMap[name2] = candidates[0];
      }
      setBundleState({ file, preview, modelMap: initialMap });
      setImportName((previous) => previous.trim() === "" ? preview.suggestedId : previous);
      setImportText("");
      onError("");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setImporting(false);
    }
  };
  (0, import_react2.useEffect)(() => {
    if (draft === null) return;
    if (draft.bundleFile !== void 0) {
      void inspectBundle(draft.bundleFile);
      return;
    }
    setBundleState(null);
    setImportText(draft.text);
    setImportName((previous) => previous.trim() === "" ? draft.name : previous);
    setPendingOverwrite(null);
  }, [draft]);
  const resetAndClose = () => {
    setImportText("");
    setImportName("");
    setBundleState(null);
    setPendingOverwrite(null);
    onClose();
  };
  const submitImport = async () => {
    const name2 = importName.trim() === "" ? void 0 : importName.trim();
    if (bundleState !== null) {
      setImporting(true);
      setPendingOverwrite(null);
      try {
        const result = await importWorkflowBundle(bundleState.file, {
          ...name2 === void 0 ? {} : { workflowId: name2 },
          modelMap: bundleState.modelMap
        });
        onNotice((result.replaced ? t("importReplaced") : t("importDone")).replace("{id}", result.workflowId));
        onError("");
        resetAndClose();
        onImported();
      } catch (reason) {
        if (reason instanceof WorkflowExistsError) {
          setPendingOverwrite({ ...name2 === void 0 ? {} : { name: name2 }, workflowId: reason.workflowId, bundle: bundleState });
          return;
        }
        onError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        setImporting(false);
      }
      return;
    }
    const text = importText.trim();
    if (text === "") {
      onError(t("importEmpty"));
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (reason) {
      onError(`JSON \u89E3\u6790\u5931\u8D25\uFF1A${reason instanceof Error ? reason.message : String(reason)}`);
      return;
    }
    setImporting(true);
    setPendingOverwrite(null);
    try {
      const result = await importWorkflow({ ...name2 === void 0 ? {} : { name: name2 }, workflow: parsed });
      onNotice((result.replaced ? t("importReplaced") : t("importDone")).replace("{id}", result.workflowId));
      onError("");
      resetAndClose();
      onImported();
    } catch (reason) {
      if (reason instanceof WorkflowExistsError) {
        setPendingOverwrite({ ...name2 === void 0 ? {} : { name: name2 }, workflow: parsed, workflowId: reason.workflowId });
        return;
      }
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setImporting(false);
    }
  };
  const confirmOverwriteImport = async () => {
    if (pendingOverwrite === null) return;
    setImporting(true);
    try {
      const result = pendingOverwrite.bundle !== void 0 ? await importWorkflowBundle(pendingOverwrite.bundle.file, {
        ...pendingOverwrite.name === void 0 ? {} : { workflowId: pendingOverwrite.name },
        overwrite: true,
        modelMap: pendingOverwrite.bundle.modelMap
      }) : await importWorkflow({
        ...pendingOverwrite.name === void 0 ? {} : { name: pendingOverwrite.name },
        workflow: pendingOverwrite.workflow,
        overwrite: true
      });
      onNotice((result.replaced ? t("importReplaced") : t("importDone")).replace("{id}", result.workflowId));
      onError("");
      resetAndClose();
      onImported();
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setImporting(false);
    }
  };
  const handleFiles = async (list) => {
    setImporting(true);
    try {
      await handleWorkflowFileDrop(list, {
        t,
        typedName: importName,
        onSingleJson: (name2, content) => {
          setBundleState(null);
          setImportText(content);
          if (importName.trim() === "") setImportName(name2);
          setPendingOverwrite(null);
        },
        onBundleFile: (file) => {
          void inspectBundle(file);
        },
        onNotice,
        onError,
        onBatchReport,
        onImported: () => {
          resetAndClose();
          onImported();
        }
      });
    } finally {
      setImporting(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
    "article",
    {
      className: "cwa-row cwa-import",
      onDragOver: (event) => {
        event.preventDefault();
      },
      onDrop: (event) => {
        event.preventDefault();
        event.stopPropagation();
        void handleFiles(event.dataTransfer.files);
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "cwa-row-head", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "cwa-meta", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "cwa-name", children: t("importWorkflow") }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "cwa-facts", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: t("importHint") }) })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
          "input",
          {
            className: "cwa-note",
            type: "text",
            value: importName,
            placeholder: t("importName"),
            disabled: importing,
            onChange: (event) => {
              setImportName(event.target.value);
              setPendingOverwrite(null);
            }
          }
        ),
        bundleState === null ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
          "textarea",
          {
            className: "cwa-note",
            value: importText,
            placeholder: t("importPlaceholder"),
            disabled: importing,
            rows: 6,
            onChange: (event) => {
              setImportText(event.target.value);
              setPendingOverwrite(null);
            }
          }
        ) : /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "cwa-bundle-preview", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "cwa-facts", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: t("bundleSummary").replace("{nodes}", String(bundleState.preview.manifest.requiredNodes.length)) }),
            bundleState.preview.manifest.hasSkill ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cwa-badge cwa-skill-badge", children: "Skill" }) : null,
            bundleState.preview.manifest.hasSchema ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cwa-badge", children: "Schema" }) : null
          ] }),
          bundleState.preview.missingNodes.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "cwa-bundle-warn", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cwa-warn", children: t("bundleMissingNodes").replace("{names}", bundleState.preview.missingNodes.join("\u3001")) }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "button",
              {
                type: "button",
                className: "cwa-link",
                onClick: () => {
                  void navigator.clipboard?.writeText(bundleState.preview.missingNodes.join("\n")).catch(() => {
                  });
                  onNotice(t("bundleCopiedNodes"));
                },
                children: t("bundleCopyNodes")
              }
            )
          ] }) : null,
          bundleState.preview.missingModels.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "cwa-bundle-models", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "cwa-field-label", children: t("bundleModelMapTitle") }),
            bundleState.preview.missingModels.map((missing) => {
              const candidates = (bundleState.preview.suggestModels[missing]?.length ?? 0) > 0 ? bundleState.preview.suggestModels[missing] : bundleState.preview.availableModels;
              return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("label", { className: "cwa-bundle-model-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cwa-mono", title: missing, children: missing }),
                /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
                  "select",
                  {
                    className: "cfa-select",
                    value: bundleState.modelMap[missing] ?? "",
                    disabled: importing,
                    onChange: (event) => {
                      const val = event.target.value;
                      setBundleState((prev) => prev === null ? null : {
                        ...prev,
                        modelMap: { ...prev.modelMap, [missing]: val }
                      });
                    },
                    children: [
                      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("option", { value: "", children: t("bundleKeepOriginal") }),
                      candidates.map((item) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("option", { value: item, children: item }, item))
                    ]
                  }
                )
              ] }, missing);
            })
          ] }) : null
        ] }),
        pendingOverwrite !== null ? /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "cwa-confirm-bar", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cwa-warn cwa-confirm-text", children: t("importConfirmOverwrite").replace("{id}", pendingOverwrite.workflowId) }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "cwf-ghost", disabled: importing, onClick: () => setPendingOverwrite(null), children: t("importCancel") }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "cwf-ghost cfa-danger", disabled: importing, onClick: () => {
            void confirmOverwriteImport();
          }, children: t("importConfirmBtn") })
        ] }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "cwa-actions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("label", { className: "cwf-ghost", title: t("importPickFile"), children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "input",
              {
                type: "file",
                accept: ".json,.png,.zip,.cwb.zip,application/json,image/png,application/zip",
                multiple: true,
                className: "cwf-sr-only",
                disabled: importing,
                onChange: (event) => {
                  void handleFiles(event.target.files ?? void 0);
                  event.target.value = "";
                }
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Icon, { name: "image", size: 15 }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: t("importPickFile") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "cwf-ghost", disabled: importing, onClick: resetAndClose, children: t("importCancel") }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "cwf-ghost", disabled: importing, onClick: () => {
            void submitImport();
          }, children: t("importSubmit") })
        ] })
      ]
    }
  );
}

// packages/dsh/src/components/panel-workflow/client/ServiceStrip.tsx
var import_react3 = require("react");
var import_jsx_runtime5 = require("react/jsx-runtime");
function serviceLabel(t, state) {
  if (state === "ready" || state === "external") return t("serviceOnline");
  if (state === "starting") return t("serviceStarting");
  if (state === "failed") return t("serviceFailed");
  return t("serviceUnknown");
}
function ServiceStrip({
  t,
  visible,
  settingsOpen,
  auditBusy,
  onToggleSettings,
  onRunAudit,
  onRunDoctor,
  onNotice,
  onError,
  onServiceState,
  onOpenCloud
}) {
  const [strip, setStrip] = (0, import_react3.useState)(null);
  const [stripBusy, setStripBusy] = (0, import_react3.useState)("");
  const [queueOpen, setQueueOpen] = (0, import_react3.useState)(false);
  (0, import_react3.useEffect)(() => {
    if (!visible) return void 0;
    let alive = true;
    let timer = null;
    let inflight = false;
    const schedule = () => {
      if (!alive) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(pull, 5e3);
    };
    const pull = () => {
      if (!alive || inflight) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        schedule();
        return;
      }
      inflight = true;
      void fetchServiceStats().then((value) => {
        if (!alive) return;
        setStrip(value);
        const st = value.service?.state;
        onServiceState?.(st === "ready" || st === "external");
      }).catch(() => {
        if (alive) setStrip((previous) => previous);
      }).finally(() => {
        inflight = false;
        schedule();
      });
    };
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") pull();
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
    pull();
    return () => {
      alive = false;
      if (timer !== null) clearTimeout(timer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [visible]);
  const refreshStrip = () => {
    void fetchServiceStats().then((value) => setStrip(value)).catch(() => {
    });
  };
  const stripAction = async (kind) => {
    setStripBusy(kind);
    try {
      if (kind === "start") {
        await startService();
        onNotice(t("serviceStarting"));
      } else if (kind === "interrupt") {
        await interruptRun();
        onNotice(t("interrupted"));
      } else if (kind === "free") {
        await freeMemory();
        onNotice(t("freed"));
      } else {
        const result = await stopService();
        onNotice(result.stopped ? t("stopped") : result.message ?? t("stoppedNothing"));
      }
      onError("");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setStripBusy("");
      refreshStrip();
    }
  };
  const busy = stripBusy !== "" || auditBusy;
  const active = strip?.active ?? [];
  const serviceState = strip === null ? void 0 : strip.service !== null && typeof strip.service === "object" ? String(strip.service.state ?? "") : "";
  const serviceManaged = strip !== null && strip.service !== null && typeof strip.service === "object" && strip.service.managed === true;
  const isCloudMode = strip?.mode === "cloud";
  const localServiceCap = strip?.capabilities?.localService ?? !isCloudMode;
  const cloudName = strip?.activeCloud?.name ?? "Cloud";
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("article", { className: "cwa-strip cwa-strip-line", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
        "button",
        {
          type: "button",
          className: "cwa-service",
          title: serviceManaged ? t("serviceManagedHint") : t("serviceHint"),
          onClick: () => setQueueOpen((open) => !open),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: `cwa-dot state-${serviceState ?? "unknown"}`, "aria-hidden": "true" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "cwa-service-text", children: isCloudMode ? `\u2601\uFE0F ${cloudName}` : serviceLabel(t, serviceState) })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "cwa-strip-facts", children: [
        strip === null || strip.gpu.length === 0 ? isCloudMode ? null : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("gpuUnknown") }) : strip.gpu.map((gpu, index) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { children: [
          gpu.name,
          " \xB7 ",
          t("vramUsed").replace("{pct}", String(gpu.vramUsedPct))
        ] }, `${gpu.name}-${index}`)),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            type: "button",
            className: `cwa-badge cwa-queue-btn${active.length > 0 ? " on" : ""}`,
            onClick: () => setQueueOpen((open) => !open),
            title: t("activeQueueHint"),
            children: t("activeRuns").replace("{n}", String(active.length))
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "cwa-actions", children: [
        localServiceCap && (serviceState === "unknown" || serviceState === "failed") ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "cwf-ghost cwa-start-btn", disabled: busy, onClick: () => {
          void stripAction("start");
        }, children: t("startService") }) : null,
        !localServiceCap && onOpenCloud !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "cwf-ghost", onClick: onOpenCloud, children: t("cloudManageBtn") }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
          "button",
          {
            type: "button",
            className: `cwf-ghost${settingsOpen ? " on" : ""}`,
            onClick: onToggleSettings,
            title: t("runSettings"),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "dock", size: 14 }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("runSettings") })
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "cwf-ghost", disabled: busy, onClick: () => {
          void stripAction("interrupt");
        }, children: t("interrupt") }),
        localServiceCap ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "cwf-ghost", disabled: busy, onClick: () => {
          void stripAction("free");
        }, children: t("freeMemory") }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "cwf-ghost", disabled: busy, onClick: () => {
          void onRunAudit();
        }, children: t("auditTemplates") }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "cwf-ghost", onClick: () => {
          void onRunDoctor();
        }, children: t("doctorRun") }),
        localServiceCap ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "cwf-ghost cfa-danger", disabled: busy, onClick: () => {
          void stripAction("stop");
        }, children: t("stopService") }) : null
      ] })
    ] }),
    queueOpen ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("article", { className: "cwa-panel cwa-queue", children: active.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "cwa-list-empty", children: t("queueEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("ul", { className: "cwa-queue-list", children: active.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("li", { className: "cwa-queue-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "cwa-queue-wf", children: row.workflowId ?? t("queueUnknownWorkflow") }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "cwa-badge", children: row.state === "running" ? t("queueRunning") : t("queueQueued") }),
      row.state === "queued" && typeof row.queuePosition === "number" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "cwa-fact", children: [
        "#",
        row.queuePosition
      ] }) : null,
      row.progress !== void 0 && row.progress.max > 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "cwa-fact", children: [
        Math.round(row.progress.value / row.progress.max * 100),
        "%"
      ] }) : null
    ] }, row.promptId ?? `run-${index}`)) }) }) : null
  ] });
}

// packages/dsh/src/components/panel-workflow/client/SettingsDrawer.tsx
var import_react4 = require("react");
var import_jsx_runtime6 = require("react/jsx-runtime");
function SettingsDrawer({
  t,
  toggles,
  onTogglesChange,
  onNotice,
  onError
}) {
  const [toggleSaving, setToggleSaving] = (0, import_react4.useState)(null);
  const toggleProgress = async (next) => {
    setToggleSaving("progress");
    try {
      const updated = await setProgressStream(next);
      onTogglesChange(updated);
      onNotice(t("adminSaved"));
      onError("");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setToggleSaving(null);
    }
  };
  const toggleRunWait = async (next) => {
    setToggleSaving("runWait");
    try {
      const updated = await setRunWait(next);
      onTogglesChange(updated);
      onNotice(t("adminSaved"));
      onError("");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setToggleSaving(null);
    }
  };
  const changeNotifyMode = async (next) => {
    if (toggles?.notifyMode === next) return;
    setToggleSaving("notifyMode");
    try {
      const updated = await setNotifyMode(next);
      onTogglesChange(updated);
      onNotice(t("adminSaved"));
      onError("");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setToggleSaving(null);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("article", { className: "cwa-panel cwa-settings", children: toggles === null ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cwa-list-empty", children: t("togglesUnavailable") }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cwa-setting-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { className: "cwa-switch", title: t("progressToggleHint").replace("{value}", "n").replace("{max}", "N"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
          "input",
          {
            type: "checkbox",
            checked: toggles.progressStream,
            disabled: toggleSaving !== null,
            onChange: (event) => {
              void toggleProgress(event.target.checked);
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cwa-track", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cwa-knob" }) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cwa-meta", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cwa-name", children: t("progressToggle") }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cwa-facts", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: t("progressToggleHint").replace("{value}", "n").replace("{max}", "N") }),
          toggles.progressStreamSource === "config" ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cwa-badge", children: t("progressToggleFromConfig") }) : null
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cwa-setting-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { className: "cwa-switch", title: t("runWaitHint"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
          "input",
          {
            type: "checkbox",
            checked: toggles.runWait === "sync",
            disabled: toggleSaving !== null,
            onChange: (event) => {
              void toggleRunWait(event.target.checked ? "sync" : "async");
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cwa-track", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cwa-knob" }) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cwa-meta", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cwa-name", children: t("runWaitToggle") }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cwa-facts", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: t("runWaitHint") }),
          toggles.runWaitSource === "config" ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cwa-badge", children: t("progressToggleFromConfig") }) : null
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cwa-setting-row", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cwa-meta", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cwa-name", children: t("notifyModeToggle") }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cwa-filters", role: "group", "aria-label": t("notifyModeToggle"), style: { marginTop: 4, marginBottom: 4 }, children: [
        ["off", t("notifyModeOff")],
        ["done-only", t("notifyModeDoneOnly")],
        ["all", t("notifyModeAll")]
      ].map(([value, label]) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
        "button",
        {
          type: "button",
          className: `cwa-chip${toggles.notifyMode === value ? " on" : ""}`,
          disabled: toggleSaving !== null,
          onClick: () => {
            void changeNotifyMode(value);
          },
          children: label
        },
        value
      )) }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cwa-facts", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: t("notifyModeHint") }),
        toggles.notifyModeSource === "config" ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cwa-badge", children: t("progressToggleFromConfig") }) : null
      ] })
    ] }) })
  ] }) });
}

// packages/dsh/src/components/panel-workflow/client/WorkflowRow.tsx
var import_react5 = require("react");

// packages/dsh/src/client/ime.ts
function isImeComposing(event) {
  if (event.isComposing === true || event.keyCode === 229) return true;
  const native = event.nativeEvent;
  if (native !== void 0 && (native.isComposing === true || native.keyCode === 229)) return true;
  return false;
}

// packages/dsh/src/components/panel-workflow/client/WorkflowRow.tsx
var import_jsx_runtime7 = require("react/jsx-runtime");
function WorkflowRow({
  item,
  t,
  saving,
  audit,
  open,
  detail,
  workflowBundleCap = true,
  runninghubMode = false,
  onToggleOpen,
  onEnabled,
  onSave,
  onRemovePreset,
  onSendToChat,
  onRemove
}) {
  const [titleDraft, setTitleDraft] = (0, import_react5.useState)(item.title);
  const [noteDraft, setNoteDraft] = (0, import_react5.useState)(item.description);
  const [skillDraft, setSkillDraft] = (0, import_react5.useState)(detail?.skill ?? "");
  const [rhWebappDraft, setRhWebappDraft] = (0, import_react5.useState)(item.cloud?.webappId ?? "");
  const [rhWorkflowDraft, setRhWorkflowDraft] = (0, import_react5.useState)(item.cloud?.workflowId ?? "");
  const [skillOpen, setSkillOpen] = (0, import_react5.useState)(false);
  const [confirmDelete, setConfirmDelete] = (0, import_react5.useState)(false);
  const [advancedOpen, setAdvancedOpen] = (0, import_react5.useState)(false);
  const detailSkill = detail?.skill ?? "";
  const skillDirty = detail !== void 0 && skillDraft !== detailSkill;
  const rhDirty = rhWebappDraft.trim() !== (item.cloud?.webappId ?? "") || rhWorkflowDraft.trim() !== (item.cloud?.workflowId ?? "");
  const dirty = titleDraft !== item.title || noteDraft !== item.description || skillDirty || rhDirty;
  const syncedRef = (0, import_react5.useRef)({
    title: item.title,
    description: item.description,
    webappId: item.cloud?.webappId ?? "",
    workflowId: item.cloud?.workflowId ?? ""
  });
  (0, import_react5.useEffect)(() => {
    const nextWebapp = item.cloud?.webappId ?? "";
    const nextWorkflow = item.cloud?.workflowId ?? "";
    if (syncedRef.current.title === item.title && syncedRef.current.description === item.description && syncedRef.current.webappId === nextWebapp && syncedRef.current.workflowId === nextWorkflow) return;
    syncedRef.current = { title: item.title, description: item.description, webappId: nextWebapp, workflowId: nextWorkflow };
    setTitleDraft(item.title);
    setNoteDraft(item.description);
    setRhWebappDraft(nextWebapp);
    setRhWorkflowDraft(nextWorkflow);
  }, [item.title, item.description, item.cloud?.webappId, item.cloud?.workflowId]);
  const syncedSkillRef = (0, import_react5.useRef)(detail?.skill);
  (0, import_react5.useEffect)(() => {
    if (detail === void 0) return;
    const nextSkill = detail.skill ?? "";
    if (syncedSkillRef.current === nextSkill) return;
    syncedSkillRef.current = nextSkill;
    setSkillDraft(nextSkill);
  }, [detail]);
  const buildSaveBody = () => {
    const webappId = rhWebappDraft.trim();
    const workflowId = rhWorkflowDraft.trim();
    return {
      title: titleDraft.trim(),
      description: noteDraft.trim(),
      ...skillDirty ? { skill: skillDraft } : {},
      ...rhDirty ? {
        cloud: webappId === "" && workflowId === "" ? null : {
          provider: "runninghub",
          ...webappId !== "" ? { webappId } : {},
          ...workflowId !== "" ? { workflowId } : {}
        }
      } : {}
    };
  };
  const dead = audit !== null && audit.dead.some((row) => row.workflowId === item.workflowId);
  const degraded = audit !== null && audit.degraded.some((row) => row.workflowId === item.workflowId);
  const missing = item.missingModels ?? [];
  const deadNodes = dead ? audit?.dead.find((row) => row.workflowId === item.workflowId)?.missingNodes ?? [] : [];
  const degradedModels = degraded ? audit?.degraded.find((row) => row.workflowId === item.workflowId)?.missingModels ?? [] : [];
  const chips = [];
  if ((item.imageSlots?.length ?? 0) > 0) chips.push(t("chipImage"));
  if (item.outputs.some((output) => output.kind === "video")) chips.push(t("chipVideo"));
  if (item.outputs.some((output) => output.kind === "audio")) chips.push(t("chipAudio"));
  const basics = detail?.inputs.filter((slot) => slot.group === "basic") ?? [];
  const advanced = detail?.inputs.filter((slot) => slot.group === "advanced") ?? [];
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("article", { className: `cwa-row cwa-card${item.enabled === false ? " off" : ""}${open ? " open" : ""}`, children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-row-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { className: "cwa-switch", title: item.enabled === false ? t("enableHint") : t("disableHint"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            type: "checkbox",
            checked: item.enabled !== false,
            disabled: saving,
            onChange: (event) => {
              void onEnabled(event.target.checked);
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-track", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-knob" }) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-meta", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-card-title", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-name", title: item.workflowId, children: item.title }),
          item.enabled === false ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-badge", children: t("disabledBadge") }) : null,
          item.hasSkill === true ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-badge cwa-skill-badge", title: item.skillSummary ?? "", children: "Skill" }) : null,
          chips.map((chip) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-badge cwa-chip-badge", children: chip }, chip))
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-facts", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-mono", children: item.workflowId }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: "\xB7" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { children: [
            item.inputCount,
            " ",
            t("inputsCount")
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: "\xB7" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { children: [
            item.nodes,
            " ",
            t("nodesCount")
          ] }),
          item.description !== "" ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "cwa-note-preview", children: [
            "\xB7 ",
            item.description
          ] }) : null
        ] }),
        missing.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-warn", children: t("missingModels").replace("{names}", missing.join("\u3001")) }) : null,
        dead ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-warn", children: t("auditDead").replace("{names}", deadNodes.join("\u3001")) }) : null,
        degraded ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-warn", children: t("auditDegraded").replace("{names}", degradedModels.join("\u3001")) }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "cwa-expand", onClick: onToggleOpen, title: open ? t("collapseCard") : t("expandCard"), children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Icon, { name: "chevronRight", size: 14 }) })
    ] }),
    open ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
      "div",
      {
        className: "cwa-card-body",
        onKeyDown: (event) => {
          if (isImeComposing(event)) return;
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            if (!saving && dirty) void onSave(buildSaveBody());
          }
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { className: "cwa-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-field-label", children: t("titleField") }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "input",
              {
                className: "cwa-note",
                type: "text",
                value: titleDraft,
                disabled: saving,
                onChange: (event) => setTitleDraft(event.target.value)
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { className: "cwa-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-field-label", children: t("noteField") }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "textarea",
              {
                className: "cwa-note",
                value: noteDraft,
                placeholder: t("notePlaceholder"),
                disabled: saving,
                rows: 2,
                onChange: (event) => setNoteDraft(event.target.value)
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-skill-box", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-skill-head", children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "cwa-link", onClick: () => setSkillOpen((value) => !value), children: skillOpen ? t("hideSkill") : item.hasSkill === true ? t("editSkill") : t("addSkill") }),
              skillOpen && skillDraft.trim() === "" ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                "button",
                {
                  type: "button",
                  className: "cwa-link",
                  disabled: saving,
                  onClick: () => setSkillDraft(t("skillSkeleton")),
                  children: t("insertSkillSkeleton")
                }
              ) : null
            ] }),
            skillOpen ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "textarea",
              {
                className: "cwa-note cwa-skill-editor",
                value: skillDraft,
                placeholder: t("skillPlaceholder"),
                disabled: saving || detail === void 0,
                rows: 6,
                onChange: (event) => setSkillDraft(event.target.value)
              }
            ) : null
          ] }),
          detail === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-slots", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-field-label", children: t("slotsTitle") }),
            basics.length === 0 && advanced.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-fact", children: t("slotsEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "cwa-slot-list", children: basics.map((slot) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("li", { className: "cwa-slot", children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-mono", children: slot.name }),
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-badge", children: slot.type }),
              slot.required ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-badge cwa-req", children: t("slotRequired") }) : null,
              slot.default !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-fact", children: t("slotDefault").replace("{value}", String(slot.default)) }) : null
            ] }, slot.name)) }),
            advanced.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "cwa-link", onClick: () => setAdvancedOpen((value) => !value), children: advancedOpen ? t("hideAdvanced") : t("showAdvanced").replace("{n}", String(advanced.length)) }),
              advancedOpen ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "cwa-slot-list", children: advanced.map((slot) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("li", { className: "cwa-slot", children: [
                /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-mono", children: slot.name }),
                /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-badge", children: slot.type }),
                slot.required ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-badge cwa-req", children: t("slotRequired") }) : null
              ] }, slot.name)) }) : null
            ] }) : null
          ] }),
          item.modelHint !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-hint", children: item.modelHint }) : null,
          runninghubMode || item.cloud !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-presets", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-field-label", children: t("cloudWorkflowRhTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { className: "cwa-field", children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-field-label", children: t("cloudWorkflowRhWebappId") }),
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                "input",
                {
                  className: "cwa-note",
                  type: "text",
                  value: rhWebappDraft,
                  disabled: saving,
                  onChange: (event) => setRhWebappDraft(event.target.value)
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { className: "cwa-field", children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-field-label", children: t("cloudWorkflowRhWorkflowId") }),
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                "input",
                {
                  className: "cwa-note",
                  type: "text",
                  value: rhWorkflowDraft,
                  disabled: saving,
                  onChange: (event) => setRhWorkflowDraft(event.target.value)
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-hint", children: t("cloudWorkflowRhHint") })
          ] }) : null,
          item.presets !== void 0 && item.presets.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cwa-presets", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-field-label", children: t("presetsTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "cwa-slot-list", children: item.presets.map((name2) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("li", { className: "cwa-slot", children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-mono", children: name2 }),
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                "button",
                {
                  type: "button",
                  className: "cwa-link cwa-preset-del",
                  disabled: saving,
                  onClick: () => {
                    void onRemovePreset(name2);
                  },
                  children: t("presetDelete")
                }
              )
            ] }, name2)) })
          ] }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cwa-actions", children: confirmDelete ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cwa-warn cwa-confirm-text", children: t("deleteWorkflowConfirm").replace("{id}", item.workflowId) }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "cwf-ghost", onClick: () => setConfirmDelete(false), children: t("importCancel") }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "button",
              {
                type: "button",
                className: "cwf-ghost cfa-danger",
                disabled: saving,
                onClick: () => {
                  void onRemove();
                },
                children: t("deleteWorkflow")
              }
            )
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
              "button",
              {
                type: "button",
                className: "cwf-ghost",
                disabled: saving || !workflowBundleCap,
                onClick: () => {
                  const link = document.createElement("a");
                  link.href = exportWorkflowBundleUrl(item.workflowId);
                  link.download = `${item.workflowId}.cwb.zip`;
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                },
                title: workflowBundleCap ? t("exportBundleHint") : t("cloudBundleDisabledTip"),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Icon, { name: "download", size: 14 }),
                  t("exportBundle")
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
              "button",
              {
                type: "button",
                className: "cwf-ghost",
                disabled: saving,
                onClick: () => {
                  void onSendToChat();
                },
                title: t("sendToChatHint"),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Icon, { name: "chat", size: 14 }),
                  t("sendToChat")
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
              "button",
              {
                type: "button",
                className: "cwf-ghost cfa-danger",
                disabled: saving,
                onClick: () => setConfirmDelete(true),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Icon, { name: "trash", size: 14 }),
                  t("deleteWorkflow")
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "button",
              {
                type: "button",
                className: "cwf-ghost cwa-save",
                disabled: saving || dirty === false,
                onClick: () => {
                  void onSave(buildSaveBody());
                },
                children: saving ? t("adminSaving") : t("adminSave")
              }
            )
          ] }) })
        ]
      }
    ) : null
  ] });
}

// packages/dsh/src/components/panel-workflow/client/WorkflowAdmin.tsx
var import_jsx_runtime8 = require("react/jsx-runtime");
var FILTERS = [
  { value: "all", label: "filterAll" },
  { value: "enabled", label: "filterEnabled" },
  { value: "image", label: "filterImage" },
  { value: "warning", label: "filterWarning" },
  { value: "disabled", label: "filterDisabled" }
];
function prefKeyOf(group) {
  return group.tail ? "workflow.group.tail" : `workflow.group.${group.key}`;
}
function WorkflowAdmin({ t, visible, goToConversation, onOpenCloud }) {
  const [items, setItems] = (0, import_react6.useState)([]);
  const [loading, setLoading] = (0, import_react6.useState)(true);
  const [saving, setSaving] = (0, import_react6.useState)({});
  const [notice, setNotice] = (0, import_react6.useState)("");
  const [error, setError] = (0, import_react6.useState)("");
  const [toggles, setToggles] = (0, import_react6.useState)(null);
  const [auditBusy, setAuditBusy] = (0, import_react6.useState)(false);
  const [audit, setAudit] = (0, import_react6.useState)(null);
  const [importOpen, setImportOpen] = (0, import_react6.useState)(false);
  const [droppedDraft, setDroppedDraft] = (0, import_react6.useState)(null);
  const [settingsOpen, setSettingsOpen] = (0, import_react6.useState)(false);
  const [doctor, setDoctor] = (0, import_react6.useState)(null);
  const [bootstrapNote, setBootstrapNote] = (0, import_react6.useState)("");
  const [query, setQuery] = (0, import_react6.useState)("");
  const [filter, setFilter] = (0, import_react6.useState)("all");
  const [expanded, setExpanded] = (0, import_react6.useState)({});
  const [openCard, setOpenCard] = (0, import_react6.useState)("");
  const [details, setDetails] = (0, import_react6.useState)({});
  const [serviceOnline, setServiceOnline] = (0, import_react6.useState)(false);
  const [capabilities, setCapabilities] = (0, import_react6.useState)(null);
  const [activeCloud, setActiveCloud] = (0, import_react6.useState)(null);
  const [dropActive, setDropActive] = (0, import_react6.useState)(false);
  const [batchReport, setBatchReport] = (0, import_react6.useState)([]);
  const auditWarnIds = audit === null ? void 0 : /* @__PURE__ */ new Set([...audit.dead.map((row) => row.workflowId), ...audit.degraded.map((row) => row.workflowId)]);
  const groups = groupWorkflows(items, { query, filter, ...auditWarnIds === void 0 ? {} : { auditWarnIds } });
  const filtering = isFiltering(query, filter);
  const shown = resolveExpanded(groups, expanded, filtering);
  (0, import_react6.useEffect)(() => {
    if (items.length === 0) return;
    setExpanded((previous) => {
      const next = { ...previous };
      for (const group of groupWorkflows(items)) {
        if (next[group.key] === void 0) next[group.key] = readPref(prefKeyOf(group), false);
      }
      return next;
    });
  }, [items]);
  const load = () => {
    setLoading(true);
    Promise.all([
      fetchWorkflowList(),
      // 拿不到开关不影响列表：老宿主 / 关掉面板时这里会失败
      fetchConfig().catch(() => null)
    ]).then(([data, config]) => {
      setItems(data.workflows);
      setToggles(config?.toggles ?? null);
      setCapabilities(config?.capabilities ?? null);
      setActiveCloud(config?.activeCloud ?? null);
      setError("");
    }).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason))).finally(() => setLoading(false));
  };
  (0, import_react6.useEffect)(() => {
    if (!visible) return void 0;
    load();
    return void 0;
  }, [visible]);
  (0, import_react6.useEffect)(() => {
    if (notice === "") return void 0;
    const timer = setTimeout(() => setNotice(""), 2200);
    return () => clearTimeout(timer);
  }, [notice]);
  const patch = async (id, body) => {
    setSaving((previous) => ({ ...previous, [id]: true }));
    try {
      const next = await updateWorkflow(id, body);
      setItems((previous) => previous.map((item) => item.workflowId === id ? { ...item, ...next } : item));
      if (next.skill !== void 0 || next.skillHash !== void 0 || next.hasSkill !== void 0) {
        setDetails((previous) => {
          const cur = previous[id];
          if (cur === void 0) return previous;
          return {
            ...previous,
            [id]: {
              ...cur,
              ...next.hasSkill === void 0 ? {} : { hasSkill: next.hasSkill },
              ...next.skill === void 0 ? {} : { skill: next.skill },
              ...next.skillHash === void 0 ? {} : { skillHash: next.skillHash }
            }
          };
        });
      }
      setNotice(t("adminSaved"));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving((previous) => ({ ...previous, [id]: false }));
    }
  };
  const runDoctorCheck = async () => {
    setDoctor({ busy: true, items: [], ok: true, error: "" });
    try {
      const report = await fetchDoctor();
      setDoctor({ busy: false, items: report.items, ok: report.ok, error: "" });
    } catch (reason) {
      setDoctor({
        busy: false,
        items: [],
        ok: false,
        error: reason instanceof Error ? reason.message : String(reason)
      });
    }
  };
  const runBootstrap = async () => {
    try {
      const result = await bootstrapWorkflowTemplates();
      if (result.blocked !== void 0) {
        setBootstrapNote(t("bootstrapBlocked").replace("{message}", result.blocked));
        return;
      }
      const skipped = result.skipped.length > 0 ? t("bootstrapSkipped").replace("{n}", String(result.skipped.length)) : "";
      setBootstrapNote(t("bootstrapDone").replace("{n}", String(result.created.length)) + skipped);
      load();
    } catch (reason) {
      setBootstrapNote(t("bootstrapBlocked").replace("{message}", reason instanceof Error ? reason.message : String(reason)));
    }
  };
  const runAudit = async () => {
    setAuditBusy(true);
    try {
      const result = await fetchWorkflowAudit();
      setAudit(result);
      setNotice(result.ok ? result.verdict ?? "" : result.error ?? t("auditFailed"));
      setError("");
      const flagged = new Set([...result.dead, ...result.degraded].map((row) => row.workflowId));
      const keys = groupsToExpandForAudit(groupWorkflows(items), flagged);
      if (keys.length > 0) {
        setExpanded((previous) => {
          const next = { ...previous };
          for (const key of keys) next[key] = true;
          return next;
        });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setAuditBusy(false);
    }
  };
  const runDoctorAction = async (kind) => {
    if (kind === "bootstrap") {
      await runBootstrap();
      return;
    }
    if (kind === "open-settings") {
      setSettingsOpen(true);
      return;
    }
    if (kind === "start-service") {
      await startService();
      setNotice(t("serviceStarting"));
      return;
    }
    if (kind === "discover") {
      const res = await discoverService();
      setNotice(res.recommendedBaseUrl !== void 0 ? t("onboardFoundEndpoint").replace("{url}", res.recommendedBaseUrl) : res.installDir !== void 0 ? t("onboardFoundDir").replace("{dir}", res.installDir) : t("onboardNotFound"));
      return;
    }
    const text = (doctor?.items ?? []).map((i) => `[${i.level}] ${i.title}: ${i.detail}${i.fix ? ` (${i.fix})` : ""}`).join("\n");
    void navigator.clipboard?.writeText(text).catch(() => {
    });
    setNotice(t("doctorReportCopied"));
  };
  const removeTemplate = async (id) => {
    setSaving((previous) => ({ ...previous, [id]: true }));
    try {
      await removeWorkflow(id);
      setNotice(t("workflowDeleted").replace("{id}", id));
      setError("");
      setOpenCard("");
      setDetails((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
      load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving((previous) => ({ ...previous, [id]: false }));
    }
  };
  const removePreset = async (id, name2) => {
    setSaving((previous) => ({ ...previous, [id]: true }));
    try {
      const next = await updateWorkflow(id, { removePreset: name2 });
      setItems((previous) => previous.map((item) => item.workflowId === id ? { ...item, ...next } : item));
      setNotice(t("presetDeleted").replace("{name}", name2));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving((previous) => ({ ...previous, [id]: false }));
    }
  };
  const toggleGroup = (group) => {
    const next = shown[group.key] !== true;
    setExpanded((previous) => ({ ...previous, [group.key]: next }));
    writePref(prefKeyOf(group), next);
  };
  const setAllGroups = (open) => {
    const next = {};
    for (const group of groups) {
      next[group.key] = open;
      writePref(prefKeyOf(group), open);
    }
    setExpanded((previous) => ({ ...previous, ...next }));
  };
  const loadDetail = (id) => {
    if (details[id] !== void 0) return;
    void fetchWorkflowDetail(id).then((surface) => setDetails((previous) => ({ ...previous, [id]: surface }))).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  const sendToChat = async (item) => {
    const text = t("sendToChatPrompt").replace("{id}", item.workflowId);
    const ok = await sendTextToComposer(text, { goToConversation: goToConversation ?? (() => {
    }) });
    if (ok) setNotice(t("sendToChatDone"));
    else setError(t("sendToChatFailed"));
  };
  const dropOnRoot = (files) => {
    void handleWorkflowFileDrop(files, {
      t,
      onSingleJson: (name2, text) => {
        setDroppedDraft({ name: name2, text, seq: Date.now() });
        setImportOpen(true);
      },
      onBundleFile: (file) => {
        setDroppedDraft({ name: file.name.replace(/\.cwb\.zip$|\.zip$/i, ""), text: "", seq: Date.now(), bundleFile: file });
        setImportOpen(true);
      },
      onNotice: setNotice,
      onError: setError,
      onBatchReport: setBatchReport,
      onImported: load
    });
  };
  if (loading) {
    return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwb-root", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("style", { children: styles_default }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwf-empty", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Icon, { name: "workflow", size: 24 }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwf-empty-title", children: t("loadingWorkflows") })
      ] })
    ] });
  }
  const enabledCount = items.filter((item) => item.enabled !== false).length;
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
    "div",
    {
      className: `cwb-root${dropActive ? " cwa-dropping" : ""}`,
      onDragOver: (event) => {
        event.preventDefault();
        setDropActive(true);
      },
      onDragLeave: () => setDropActive(false),
      onDrop: (event) => {
        event.preventDefault();
        setDropActive(false);
        dropOnRoot(event.dataTransfer.files);
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("style", { children: styles_default }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("header", { className: "cwa-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwa-title", children: t("adminTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwa-sub", children: t("adminSub").replace("{on}", String(enabledCount)).replace("{all}", String(items.length)) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwa-head-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "button",
              {
                type: "button",
                className: "cwf-ghost cwa-import-btn",
                onClick: () => setImportOpen((open) => !open),
                title: t("importWorkflow"),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Icon, { name: "download", size: 15 }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { children: t("importWorkflow") })
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { type: "button", className: "cwf-ghost", onClick: load, title: t("refresh"), children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Icon, { name: "refresh", size: 15 }) })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          ServiceStrip,
          {
            t,
            visible,
            settingsOpen,
            auditBusy,
            onToggleSettings: () => setSettingsOpen((open) => !open),
            onRunAudit: runAudit,
            onRunDoctor: runDoctorCheck,
            onNotice: setNotice,
            onError: setError,
            onServiceState: setServiceOnline,
            ...onOpenCloud === void 0 ? {} : { onOpenCloud }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          OnboardingStrip,
          {
            t,
            serviceOnline,
            workflowCount: enabledCount,
            bootstrapNote,
            ...goToConversation === void 0 ? {} : { goToConversation },
            ...onOpenCloud === void 0 ? {} : { onOpenCloud },
            onBootstrap: runBootstrap,
            onOpenImport: () => setImportOpen(true),
            onNotice: setNotice,
            onError: setError
          }
        ),
        doctor !== null ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          DoctorModal,
          {
            t,
            doctor,
            showBootstrap: items.length === 0,
            onClose: () => setDoctor(null),
            onBootstrap: runBootstrap,
            onAction: runDoctorAction
          }
        ) : null,
        settingsOpen ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          SettingsDrawer,
          {
            t,
            toggles,
            onTogglesChange: setToggles,
            onNotice: setNotice,
            onError: setError
          }
        ) : null,
        error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwa-error", children: error }) : null,
        notice !== "" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwa-notice", children: notice }) : null,
        batchReport.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwa-notice cwa-batch-report", children: [
          batchReport.map((line, index) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { children: line }, index)),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { type: "button", className: "cwa-link", onClick: () => setBatchReport([]), children: t("close") })
        ] }) : null,
        importOpen ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          ImportModal,
          {
            t,
            draft: droppedDraft,
            onClose: () => {
              setImportOpen(false);
              setDroppedDraft(null);
            },
            onNotice: setNotice,
            onError: setError,
            onBatchReport: setBatchReport,
            onImported: load
          }
        ) : null,
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwa-toolbar", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            "input",
            {
              className: "cwa-search",
              type: "search",
              value: query,
              placeholder: t("searchWorkflows"),
              "aria-label": t("searchWorkflows"),
              onChange: (event) => setQuery(event.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwa-filters", children: FILTERS.map((entry) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            "button",
            {
              type: "button",
              className: `cwa-chip${filter === entry.value ? " on" : ""}`,
              onClick: () => setFilter(entry.value),
              children: t(entry.label)
            },
            entry.value
          )) }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwa-toolbar-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { type: "button", className: "cwf-ghost", onClick: () => setAllGroups(true), children: t("expandAll") }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { type: "button", className: "cwf-ghost", onClick: () => setAllGroups(false), children: t("collapseAll") })
          ] })
        ] }),
        items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwf-empty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Icon, { name: "workflow", size: 26 }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwf-empty-title", children: t("emptyWorkflows") }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { children: t("emptyWorkflowsHint") }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwa-empty-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { type: "button", className: "cwf-ghost", onClick: () => {
              void runBootstrap();
            }, children: t("bootstrap") }),
            bootstrapNote !== "" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cwa-fact", children: bootstrapNote }) : null
          ] })
        ] }) : groups.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cwf-empty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Icon, { name: "workflow", size: 26 }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwf-empty-title", children: t("emptyWorkflowFiltered") }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { children: t("emptyWorkflowFilteredHint") })
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwa-list", children: groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("section", { className: `cwa-group${shown[group.key] === true ? " open" : ""}`, children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("button", { type: "button", className: "cwa-group-head", disabled: filtering, onClick: () => toggleGroup(group), children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cwa-group-arrow", "aria-hidden": "true", children: shown[group.key] === true ? "\u25BE" : "\u25B8" }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cwa-group-name", title: group.items[0]?.model ?? group.label, children: group.label }),
            group.kind !== "" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cwa-badge", children: group.kind }) : null,
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "cwa-fact", children: [
              group.enabledCount,
              "/",
              group.items.length
            ] }),
            group.warning ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cwa-group-warn", title: t("groupWarningHint"), children: "!" }) : null
          ] }),
          shown[group.key] === true ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cwa-group-body", children: group.items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            WorkflowRow,
            {
              item,
              t,
              saving: saving[item.workflowId] === true,
              audit,
              open: openCard === item.workflowId,
              detail: details[item.workflowId],
              workflowBundleCap: capabilities?.workflowBundle !== false,
              runninghubMode: activeCloud?.provider === "runninghub" || capabilities?.objectInfo === false,
              onToggleOpen: () => {
                const next = openCard === item.workflowId ? "" : item.workflowId;
                setOpenCard(next);
                if (next !== "") loadDetail(next);
              },
              onEnabled: (next) => patch(item.workflowId, { enabled: next }),
              onSave: (body) => patch(item.workflowId, body),
              onRemovePreset: (name2) => removePreset(item.workflowId, name2),
              onSendToChat: () => sendToChat(item),
              onRemove: () => removeTemplate(item.workflowId)
            },
            item.workflowId
          )) }) : null
        ] }, group.key)) })
      ]
    }
  );
}

// packages/dsh/src/components/panel-tags/client/TagsPanel.tsx
var import_react7 = require("react");

// packages/dsh/src/client/scroll.ts
var LOAD_MORE_MARGIN = 320;
var LOAD_MORE_GAP = 100;
function shouldLoadMore(input, margin = LOAD_MORE_MARGIN, gap = LOAD_MORE_GAP) {
  if (input.loading || input.shown === 0 || input.shown >= input.total) return false;
  if (input.now - input.busyAt < gap) return false;
  const remain = input.scrollHeight - input.scrollTop - input.clientHeight;
  return remain <= margin;
}
var AUTO_FILL_SLACK = 4;
function shouldAutoFill(input, slack = AUTO_FILL_SLACK) {
  if (input.loading) return false;
  if (input.clientHeight <= 0) return false;
  if (input.shown === 0 || input.shown >= input.total) return false;
  if (input.lastFilledShown === input.shown) return false;
  return input.scrollHeight <= input.clientHeight + slack;
}

// packages/dsh/src/components/panel-tags/client/TagsPanel.tsx
var import_jsx_runtime9 = require("react/jsx-runtime");
var PAGE = 50;
var DEBOUNCE_MS = 250;
var CATEGORY_ORDER = ["action", "clothing", "appearance", "composition", "object", "theme", "explicit", "other"];
var KIND_LABEL = {
  character: "\u89D2\u8272",
  artist: "\u753B\u5E08",
  copyright: "\u4F5C\u54C1",
  general: "\u901A\u7528"
};
function TagsPanel({ t, visible, goToConversation }) {
  const [query, setQuery] = (0, import_react7.useState)("");
  const [kind, setKind] = (0, import_react7.useState)("");
  const [category, setCategory] = (0, import_react7.useState)("");
  const [items, setItems] = (0, import_react7.useState)([]);
  const itemsRef = (0, import_react7.useRef)([]);
  const [total, setTotal] = (0, import_react7.useState)(0);
  const [stats, setStats] = (0, import_react7.useState)(null);
  const [loading, setLoading] = (0, import_react7.useState)(false);
  const [error, setError] = (0, import_react7.useState)("");
  const [notice, setNotice] = (0, import_react7.useState)("");
  const [sync, setSync] = (0, import_react7.useState)(null);
  const seq = (0, import_react7.useRef)(0);
  const prevQueryRef = (0, import_react7.useRef)(query);
  const load = (0, import_react7.useCallback)(async (nextQuery, nextKind, nextCategory, append, take) => {
    const mine = seq.current + 1;
    seq.current = mine;
    setLoading(true);
    try {
      const result = await fetchTags({
        query: nextQuery,
        kind: nextKind,
        category: nextCategory,
        // 读 ref 而不是闭包里的 `items`：前者是实时的，后者永远是首次渲染那个空数组
        offset: append ? itemsRef.current.length : 0,
        limit: take
      });
      if (seq.current !== mine) return;
      setItems((prev) => {
        const next = append ? [...prev, ...result.items] : result.items;
        itemsRef.current = next;
        return next;
      });
      setTotal(result.total);
      setError("");
    } catch (reason) {
      if (seq.current !== mine) return;
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (seq.current === mine) setLoading(false);
    }
  }, []);
  (0, import_react7.useEffect)(() => {
    if (!visible) return void 0;
    let alive = true;
    fetchTagStats().then((value) => {
      if (alive) setStats(value);
    }).catch((reason) => {
      if (alive) setError(reason instanceof Error ? reason.message : String(reason));
    });
    fetchTagSync().then((value) => {
      if (alive) setSync(value);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [visible]);
  (0, import_react7.useEffect)(() => {
    const queryChanged = prevQueryRef.current !== query;
    prevQueryRef.current = query;
    if (!visible) return void 0;
    const delay = queryChanged ? DEBOUNCE_MS : 0;
    const timer = setTimeout(() => {
      void load(query, kind, category, false, PAGE);
    }, delay);
    return () => clearTimeout(timer);
  }, [visible, query, kind, category, load]);
  (0, import_react7.useEffect)(() => {
    if (notice === "") return void 0;
    const timer = setTimeout(() => setNotice(""), 2500);
    return () => clearTimeout(timer);
  }, [notice]);
  (0, import_react7.useEffect)(() => {
    if (!visible || sync?.state !== "running") return void 0;
    const timer = setInterval(() => {
      void fetchTagSync().then((next) => {
        setSync(next);
        if (next.state !== "running") {
          void fetchTagStats().then(setStats).catch(() => {
          });
          seq.current += 1;
          void load(query, kind, category, false, PAGE);
        }
      }).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
    }, 1e3);
    return () => clearInterval(timer);
  }, [visible, sync?.state, query, kind, category, load]);
  const beginSync = () => {
    setError("");
    setNotice("");
    void startTagSync().then(setSync).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  const change = (apply2) => {
    seq.current += 1;
    itemsRef.current = [];
    setItems([]);
    setNotice("");
    autoFill.current = -1;
    apply2();
  };
  const more = () => {
    void load(query, kind, category, true, PAGE);
  };
  const scroller = (0, import_react7.useRef)(null);
  const live = (0, import_react7.useRef)({ loading: false, shown: 0, total: 0, busyAt: 0 });
  live.current.loading = loading;
  live.current.shown = items.length;
  live.current.total = total;
  const autoFill = (0, import_react7.useRef)(-1);
  const onScroll = () => {
    const element = scroller.current;
    if (element === null) return;
    const state = live.current;
    const now = Date.now();
    const go = shouldLoadMore({
      scrollHeight: element.scrollHeight,
      scrollTop: element.scrollTop,
      clientHeight: element.clientHeight,
      shown: state.shown,
      total: state.total,
      loading: state.loading,
      now,
      busyAt: state.busyAt
    });
    if (!go) return;
    state.busyAt = now;
    more();
  };
  (0, import_react7.useEffect)(() => {
    const element = scroller.current;
    if (element === null) return;
    const go = shouldAutoFill({
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      shown: items.length,
      total,
      loading,
      lastFilledShown: autoFill.current
    });
    if (!go) return;
    autoFill.current = items.length;
    more();
  }, [items.length, total, loading]);
  const copy = (tag) => {
    void copyTextToClipboard(tag).then(() => {
      setNotice(t("tagsCopied").replace("{tag}", tag));
      setError("");
    }).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  const sendToChat = (tag) => {
    void sendTextToComposer(tag, { goToConversation: goToConversation ?? (() => {
    }) }).then((ok) => {
      if (ok) {
        setNotice(t("tagsSentPrompt").replace("{tag}", tag));
        setError("");
      } else {
        setError(t("tagsSendFailed"));
      }
    }).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  if (!visible) return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ctg-root" });
  const categoryCount = stats?.categories ?? {};
  const labels = stats?.labels ?? {};
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ctg-root", ref: scroller, onScroll, children: [
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("header", { className: "ctg-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ctg-title", children: t("tagsTitle") }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ctg-sub", children: stats === null ? t("tagsLoading") : t("tagsSub").replace("{total}", String(stats.total)).replace("{shown}", String(total)) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ctg-head-actions", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
        "button",
        {
          type: "button",
          className: "ctg-sync",
          disabled: sync?.state === "running",
          title: t("tagsSyncHint"),
          onClick: beginSync,
          children: sync?.state === "running" ? t("tagsSyncRunning") : t("tagsSync")
        }
      ) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(import_jsx_runtime9.Fragment, { children: [
      sync !== null && sync.state !== "idle" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: `ctg-syncbar${sync.state === "failed" ? " bad" : ""}`, children: sync.state === "running" ? `${sync.stage}${sync.total > 0 ? `\uFF08${sync.done}/${sync.total}\uFF09` : ""}` : sync.state === "done" ? t("tagsSyncDone").replace("{kinds}", sync.results.map((item) => `${item.kind} ${item.records}`).join(" / ")).replace("{groups}", String(sync.groups?.groups ?? 0)).replace("{tags}", String(sync.groups?.tags ?? 0)) : t("tagsSyncFailed").replace("{message}", sync.message) + (sync.results.length === 0 ? "" : `\uFF08\u5DF2\u5B8C\u6210\uFF1A${sync.results.map((item) => item.kind).join(" / ")}\uFF09`) }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ctg-search", children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
          "input",
          {
            className: "ctg-input",
            type: "search",
            value: query,
            placeholder: t("tagsPlaceholder"),
            onChange: (event) => change(() => setQuery(event.target.value))
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("select", { className: "ctg-select", value: kind, onChange: (event) => change(() => setKind(event.target.value)), children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: "", children: t("tagsAllKinds") }),
          Object.entries(KIND_LABEL).map(([value, label]) => /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("option", { value, children: [
            label,
            stats === null ? "" : `\uFF08${stats.kinds[value] ?? 0}\uFF09`
          ] }, value))
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ctg-chips", children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
          "button",
          {
            type: "button",
            className: `ctg-chip${category === "" ? " on" : ""}`,
            onClick: () => change(() => setCategory("")),
            children: t("tagsAllCategories")
          }
        ),
        CATEGORY_ORDER.map((key) => /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
          "button",
          {
            type: "button",
            className: `ctg-chip${category === key ? " on" : ""}`,
            title: t("tagsCategoryHint"),
            onClick: () => change(() => setCategory(key)),
            children: [
              labels[key] ?? key,
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ctg-count", children: categoryCount[key] ?? 0 })
            ]
          },
          key
        ))
      ] }),
      error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ctg-error", children: error }) : null,
      notice !== "" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ctg-notice", children: notice }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ctg-list", children: [
        items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("article", { className: "ctg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ctg-row-main", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("code", { className: "ctg-tag", children: item.tag }),
            item.zh === "" ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ctg-zh", children: item.zh })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ctg-row-meta", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ctg-badge", children: KIND_LABEL[item.kind] ?? item.kind }),
            item.category === "other" ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ctg-badge", children: labels[item.category] ?? item.category }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ctg-hot", children: item.postCount.toLocaleString() }),
            item.aliases.length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ctg-alias", children: item.aliases.join(" / ") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ctg-row-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("button", { type: "button", className: "ctg-copy", title: t("tagsCopy"), onClick: () => copy(item.tag), children: t("tagsCopy") }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("button", { type: "button", className: "ctg-copy", title: t("tagsSendPrompt"), onClick: () => sendToChat(item.tag), children: t("tagsSendPrompt") })
          ] })
        ] }, `${item.kind}:${item.tag}`)),
        items.length === 0 && !loading && total === 0 ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ctg-empty", children: t("tagsEmpty") }) : null
      ] }),
      items.length > 0 && items.length < total ? (
        // 提示行同时是键盘可达的手动兜底：自动加载是主路径，但不该让只能按 Tab/回车的人
        // 一直等。刻意不做成按钮样式 —— 用户明确说过不要那个"再看"按钮。
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
          "div",
          {
            className: "ctg-more-hint",
            role: "button",
            tabIndex: 0,
            onClick: () => {
              if (!loading) more();
            },
            onKeyDown: (event) => {
              if (isImeComposing(event)) return;
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              if (!loading) more();
            },
            children: loading ? t("tagsLoadingMore") : t("tagsScrollMore").replace("{left}", String(total - items.length))
          }
        )
      ) : null
    ] })
  ] });
}

// packages/dsh/src/components/panel-tags/client/styles.css
var styles_default2 = "/**\n * \u6807\u7B7E\u9762\u677F\u7684\u6837\u5F0F\u3002\n *\n * \u6CBF\u7528\u5DE5\u4F5C\u53F0\u90A3\u5957 `--w-*` \u53D8\u91CF\uFF0C\u4E0D\u53E6\u8D77\u4E00\u5957\u4E3B\u9898 \u2014\u2014 \u9762\u677F\u662F\u540C\u4E00\u4E2A\u58F3\u91CC\u7684\u4E00\u4E2A\u9875\u7B7E\uFF0C\n * \u6362\u914D\u8272\u4F1A\u8BA9\u5B83\u770B\u8D77\u6765\u50CF\u53E6\u4E00\u4E2A\u5E94\u7528\u3002\n */\n\n.ctg-root{display:flex;flex-direction:column;gap:10px;padding:14px 20px 24px;min-height:0;height:100%;overflow:auto}\n.ctg-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}\n.ctg-title{font-size:1.02em;font-weight:600}\n.ctg-sub{font-size:.8em;color:var(--w-muted);margin-top:2px}\n.ctg-search{display:flex;gap:8px}\n.ctg-input{flex:1;min-width:0;border-radius:9px;border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-text);font-size:.9em;padding:8px 10px}\n.ctg-input:focus{border-color:var(--w-accent);outline:none}\n.ctg-input::placeholder{color:var(--w-muted)}\n.ctg-select{border-radius:9px;border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-text);font-size:.86em;padding:8px 6px}\n.ctg-chips{display:flex;flex-wrap:wrap;gap:6px}\n.ctg-chip{display:inline-flex;align-items:center;gap:5px;border-radius:99px;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-text);font-size:.8em;padding:4px 10px;cursor:pointer;transition:border-color .12s ease,background-color .12s ease}\n.ctg-chip:hover{border-color:var(--w-accent)}\n.ctg-chip.on{background:var(--w-accent);border-color:var(--w-accent);color:#fff}\n.ctg-count{font-size:.85em;opacity:.72;font-variant-numeric:tabular-nums}\n.ctg-error{font-size:.82em;color:var(--w-danger)}\n.ctg-notice{font-size:.82em;color:var(--w-muted)}\n.ctg-head-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}\n.ctg-sync{border-radius:8px;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-text);font-size:.8em;padding:5px 12px;cursor:pointer}\n.ctg-sync:hover:not(:disabled){border-color:var(--w-accent)}\n.ctg-sync:disabled{opacity:.6;cursor:default}\n.ctg-syncbar{font-size:.8em;color:var(--w-muted);border-left:2px solid var(--w-accent);padding-left:8px}\n.ctg-syncbar.bad{color:var(--w-danger);border-left-color:var(--w-danger)}\n.ctg-list{display:flex;flex-direction:column;gap:6px;min-height:0}\n.ctg-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:10px;border:1px solid var(--w-line);border-radius:10px;background:var(--w-surface);padding:7px 10px}\n.ctg-row-main{display:flex;align-items:baseline;gap:8px;min-width:0}\n.ctg-tag{font-size:.88em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.ctg-zh{font-size:.84em;color:var(--w-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.ctg-row-meta{display:flex;align-items:center;gap:6px;font-size:.76em;color:var(--w-muted);white-space:nowrap}\n.ctg-badge{border:1px solid var(--w-line);border-radius:5px;padding:0 5px;background:var(--w-bg);color:var(--w-text)}\n.ctg-hot{font-variant-numeric:tabular-nums}\n.ctg-alias{max-width:180px;overflow:hidden;text-overflow:ellipsis}\n.ctg-row-actions{display:flex;align-items:center;gap:6px}\n.ctg-copy{border-radius:7px;border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-text);font-size:.76em;padding:3px 8px;cursor:pointer}\n.ctg-copy:hover{border-color:var(--w-accent)}\n.ctg-empty{font-size:.86em;color:var(--w-muted);padding:18px 0;text-align:center}\n.ctg-more-hint{align-self:center;color:var(--w-muted);font-size:.78em;padding:6px 0 2px}\n";

// packages/dsh/src/components/panel-cloud/client/CloudPanel.tsx
var import_react9 = require("react");

// packages/dsh/src/components/panel-cloud/client/CloudProfileModal.tsx
var import_react8 = require("react");
var import_jsx_runtime10 = require("react/jsx-runtime");
var CLOUD_PRESETS = {
  "comfy-cloud": {
    name: "Comfy Cloud",
    endpoint: "https://cloud.comfy.org",
    apiPrefix: "/api",
    authHeader: "X-API-Key",
    authScheme: "",
    wsTokenParam: "token",
    apiKeyEnv: "COMFY_CLOUD_API_KEY"
  },
  runninghub: {
    name: "RunningHub",
    endpoint: "https://www.runninghub.cn",
    apiPrefix: "",
    authHeader: "Authorization",
    authScheme: "Bearer",
    wsTokenParam: "",
    apiKeyEnv: "RUNNINGHUB_API_KEY"
  },
  "custom-comfy": {
    name: "Custom Cloud GPU",
    endpoint: "https://",
    apiPrefix: "",
    authHeader: "Authorization",
    authScheme: "Bearer",
    wsTokenParam: "token",
    apiKeyEnv: "CWB_CLOUD_API_KEY"
  }
};
function CloudProfileModal({
  t,
  profile,
  presetProvider,
  isDuplicate,
  onClose,
  onSaved
}) {
  const initialProvider = profile?.provider ?? presetProvider ?? "comfy-cloud";
  const preset = CLOUD_PRESETS[initialProvider];
  const isEdit = profile !== null && isDuplicate !== true;
  const [provider, setProvider] = (0, import_react8.useState)(initialProvider);
  const [name2, setName] = (0, import_react8.useState)(() => profile === null ? preset.name : isDuplicate === true ? `${profile.name} (Copy)` : profile.name);
  const [endpoint, setEndpoint] = (0, import_react8.useState)(() => profile?.endpoint ?? preset.endpoint);
  const [authMode, setAuthMode] = (0, import_react8.useState)(() => profile?.authMode ?? "env");
  const [apiKeyEnv, setApiKeyEnv] = (0, import_react8.useState)(() => profile?.apiKeyEnv ?? preset.apiKeyEnv);
  const [envTouched, setEnvTouched] = (0, import_react8.useState)(false);
  const [apiKey, setApiKey] = (0, import_react8.useState)("");
  const [apiPrefix, setApiPrefix] = (0, import_react8.useState)(() => profile?.apiPrefix ?? preset.apiPrefix);
  const [authHeader, setAuthHeader] = (0, import_react8.useState)(() => profile?.authHeader ?? preset.authHeader);
  const [authScheme, setAuthScheme] = (0, import_react8.useState)(() => profile?.authScheme ?? preset.authScheme);
  const [wsTokenParam, setWsTokenParam] = (0, import_react8.useState)(() => profile?.wsTokenParam ?? preset.wsTokenParam);
  const [rhAppId, setRhAppId] = (0, import_react8.useState)(() => profile?.runninghub?.defaultAppId ?? "");
  const [rhPollMs, setRhPollMs] = (0, import_react8.useState)(() => String(profile?.runninghub?.pollIntervalMs ?? 2e3));
  const [showAdv, setShowAdv] = (0, import_react8.useState)(false);
  const [testing, setTesting] = (0, import_react8.useState)(false);
  const [testResult, setTestResult] = (0, import_react8.useState)(null);
  const [saving, setSaving] = (0, import_react8.useState)(false);
  const [error, setError] = (0, import_react8.useState)(null);
  (0, import_react8.useEffect)(() => {
    const onKey = (e) => {
      if (isImeComposing(e)) return;
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const switchProvider = (next) => {
    setProvider(next);
    setTestResult(null);
    if (!isEdit) {
      const p = CLOUD_PRESETS[next];
      setName(p.name);
      setEndpoint(p.endpoint);
      setApiPrefix(p.apiPrefix);
      setAuthHeader(p.authHeader);
      setAuthScheme(p.authScheme);
      setWsTokenParam(p.wsTokenParam);
      setApiKeyEnv(p.apiKeyEnv);
    } else if (profile !== null && next !== profile.provider) {
      if (!envTouched && profile.apiKeyEnv !== void 0 && apiKeyEnv.trim() === profile.apiKeyEnv) {
        setApiKeyEnv("");
      }
      setApiKey("");
    }
  };
  const updateEndpoint = (nextValue) => {
    setEndpoint(nextValue);
    setTestResult(null);
    if (isEdit && profile !== null && !envTouched && profile.apiKeyEnv !== void 0 && apiKeyEnv.trim() === profile.apiKeyEnv && nextValue.trim().replace(/\/+$/, "") !== profile.endpoint) {
      setApiKeyEnv("");
    }
  };
  const buildDraft = (activate) => {
    const poll = Number(rhPollMs);
    const draft = {
      ...isEdit && profile !== null ? { id: profile.id } : {},
      name: name2.trim(),
      provider,
      endpoint: endpoint.trim(),
      apiPrefix: apiPrefix.trim(),
      authHeader: authHeader.trim(),
      authScheme: authScheme.trim(),
      wsTokenParam: wsTokenParam.trim(),
      activate
    };
    if (authMode === "env") {
      draft.apiKeyEnv = apiKeyEnv.trim();
      draft.apiKey = "";
      if (envTouched) draft.confirmCredentialReuse = true;
    } else if (authMode === "inline") {
      draft.apiKeyEnv = "";
      if (apiKey.trim() !== "") draft.apiKey = apiKey.trim();
      else if (!isEdit) draft.apiKey = "";
    } else {
      draft.apiKeyEnv = "";
      draft.apiKey = "";
    }
    if (provider === "runninghub") {
      draft.runninghub = {
        ...rhAppId.trim() !== "" ? { defaultAppId: rhAppId.trim() } : {},
        ...Number.isFinite(poll) && poll >= 500 ? { pollIntervalMs: Math.round(poll) } : {}
      };
    }
    return draft;
  };
  const runDraftTest = async () => {
    setError(null);
    setTesting(true);
    setTestResult(null);
    try {
      const draft = buildDraft(false);
      if (isEdit && profile !== null && authMode === "inline" && draft.apiKey === void 0) {
        const res = await testCloudProfile({ ...draft, id: profile.id });
        setTestResult(res);
      } else {
        const res = await testCloudProfile(draft);
        setTestResult(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };
  const submit = async (activate) => {
    setError(null);
    setSaving(true);
    try {
      const saved = await saveCloudProfile(buildDraft(activate));
      onSaved(saved.profile, activate);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "cwc-modal-mask", role: "dialog", "aria-modal": "true", onClick: (e) => {
    if (e.target === e.currentTarget) onClose();
  }, children: /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-modal", children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-modal-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "cwc-modal-title", children: isEdit ? t("cloudModalEditTitle") : t("cloudModalNewTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", className: "cwc-btn", onClick: onClose, children: t("doctorClose") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "cwc-label", children: t("cloudProviderLabel") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "cwc-segs", children: ["comfy-cloud", "runninghub", "custom-comfy"].map((item) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        "button",
        {
          type: "button",
          className: `cwc-seg${provider === item ? " on" : ""}`,
          onClick: () => switchProvider(item),
          children: item === "comfy-cloud" ? t("cloudProviderComfyCloud") : item === "runninghub" ? t("cloudProviderRunninghub") : t("cloudProviderCustom")
        },
        item
      )) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudNameLabel") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        "input",
        {
          type: "text",
          className: "cwc-input",
          value: name2,
          placeholder: t("cloudNamePh"),
          onChange: (e) => setName(e.target.value)
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudEndpointLabel") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        "input",
        {
          type: "url",
          className: "cwc-input",
          value: endpoint,
          onChange: (e) => updateEndpoint(e.target.value)
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "cwc-label", children: t("cloudAuthModeLabel") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "cwc-segs", children: ["env", "inline", "none"].map((mode) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        "button",
        {
          type: "button",
          className: `cwc-seg${authMode === mode ? " on" : ""}`,
          onClick: () => setAuthMode(mode),
          children: mode === "env" ? t("cloudAuthModeEnv") : mode === "inline" ? t("cloudAuthModeInline") : t("cloudAuthModeNone")
        },
        mode
      )) })
    ] }),
    authMode === "env" && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudApiKeyEnvLabel") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        "input",
        {
          type: "text",
          className: "cwc-input",
          value: apiKeyEnv,
          onChange: (e) => {
            setEnvTouched(true);
            setApiKeyEnv(e.target.value);
          }
        }
      )
    ] }),
    authMode === "inline" && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudApiKeyLabel") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        "input",
        {
          type: "password",
          className: "cwc-input",
          value: apiKey,
          placeholder: isEdit ? t("cloudApiKeyEditPh") : "sk-... / rh-...",
          onChange: (e) => setApiKey(e.target.value)
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("button", { type: "button", className: "cwc-btn", onClick: () => setShowAdv((prev) => !prev), children: [
      showAdv ? "\u25BE " : "\u25B8 ",
      t("cloudAdvancedToggle")
    ] }) }),
    showAdv && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-adv", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudApiPrefixLabel") }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("input", { type: "text", className: "cwc-input", value: apiPrefix, onChange: (e) => setApiPrefix(e.target.value) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudWsTokenParamLabel") }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("input", { type: "text", className: "cwc-input", value: wsTokenParam, onChange: (e) => setWsTokenParam(e.target.value) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudAuthHeaderLabel") }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("input", { type: "text", className: "cwc-input", value: authHeader, onChange: (e) => setAuthHeader(e.target.value) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudAuthSchemeLabel") }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("input", { type: "text", className: "cwc-input", value: authScheme, onChange: (e) => setAuthScheme(e.target.value) })
      ] }),
      provider === "runninghub" && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(import_jsx_runtime10.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudRhAppIdLabel") }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("input", { type: "text", className: "cwc-input", value: rhAppId, onChange: (e) => setRhAppId(e.target.value) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("label", { className: "cwc-label", children: t("cloudRhPollLabel") }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("input", { type: "number", className: "cwc-input", value: rhPollMs, onChange: (e) => setRhPollMs(e.target.value) })
        ] })
      ] })
    ] }),
    testResult !== null && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: `cwc-test-line${testResult.ok ? " ok" : " bad"}`, children: [
      testResult.ok ? "\u2713 " : "\u2717 ",
      testResult.detail,
      " (",
      testResult.latencyMs,
      "ms",
      typeof testResult.modelCount === "number" ? ` \xB7 ${testResult.modelCount} nodes` : "",
      ")"
    ] }),
    error !== null && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "cwc-error", children: error }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-modal-foot", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", className: "cwc-btn", disabled: testing || saving, onClick: () => void runDraftTest(), children: testing ? t("cloudTesting") : t("cloudTestBtn") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "cwc-modal-foot-right", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", className: "cwc-btn", disabled: saving, onClick: () => void submit(false), children: t("cloudSaveBtn") }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", className: "cwc-btn cwc-btn-primary", disabled: saving, onClick: () => void submit(true), children: t("cloudSaveActivateBtn") })
      ] })
    ] })
  ] }) });
}

// packages/dsh/src/components/panel-cloud/client/CloudPanel.tsx
var import_jsx_runtime11 = require("react/jsx-runtime");
var DEFAULT_CAPS = {
  graphEdit: true,
  localService: true,
  wsPreview: true,
  workflowBundle: true,
  objectInfo: true
};
function CloudPanel({ t, onModeChanged }) {
  const [loading, setLoading] = (0, import_react9.useState)(true);
  const [profiles, setProfiles] = (0, import_react9.useState)([]);
  const [activeId, setActiveId] = (0, import_react9.useState)(null);
  const [mode, setMode] = (0, import_react9.useState)("local");
  const [caps, setCaps] = (0, import_react9.useState)(DEFAULT_CAPS);
  const [activeCloud, setActiveCloud] = (0, import_react9.useState)(null);
  const [notice, setNotice] = (0, import_react9.useState)(null);
  const [error, setError] = (0, import_react9.useState)(null);
  const [busyId, setBusyId] = (0, import_react9.useState)(null);
  const [confirmDeleteId, setConfirmDeleteId] = (0, import_react9.useState)(null);
  const [testMap, setTestMap] = (0, import_react9.useState)({});
  const [modalState, setModalState] = (0, import_react9.useState)({ open: false, profile: null });
  const reload = async () => {
    try {
      const state = await fetchCloudProfiles();
      setProfiles(state.profiles);
      setActiveId(state.activeProfileId);
      setMode(state.mode);
      setCaps(state.capabilities);
      setActiveCloud(state.activeCloud);
      return { mode: state.mode, capabilities: state.capabilities, activeCloud: state.activeCloud };
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setLoading(false);
    }
  };
  (0, import_react9.useEffect)(() => {
    void reload();
  }, []);
  const applyActiveSwitch = async (profileId, profileName) => {
    setError(null);
    setNotice(null);
    setBusyId(profileId ?? "__local__");
    try {
      const next = await activateCloudProfile(profileId);
      setActiveId(next.activeProfileId);
      setMode(next.mode);
      setCaps(next.capabilities);
      setActiveCloud(next.activeCloud);
      setNotice(
        next.mode === "local" ? t("cloudSwitchedLocal") : t("cloudSwitchedProfile").replace("{name}", profileName ?? next.activeCloud?.name ?? (profileId ?? "Cloud"))
      );
      onModeChanged?.({ mode: next.mode, capabilities: next.capabilities, activeCloud: next.activeCloud });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };
  const runTest = async (profileId) => {
    setError(null);
    setBusyId(`test:${profileId}`);
    try {
      const res = await testCloudProfile({ profileId });
      setTestMap((prev) => ({ ...prev, [profileId]: res }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };
  const confirmDelete = async (id) => {
    setError(null);
    setBusyId(`del:${id}`);
    try {
      const res = await deleteCloudProfileApi(id);
      setConfirmDeleteId(null);
      setActiveId(res.activeProfileId);
      setMode(res.mode);
      setCaps(res.capabilities);
      setActiveCloud(res.activeCloud);
      setNotice(t("cloudDeletedNotice"));
      onModeChanged?.({ mode: res.mode, capabilities: res.capabilities, activeCloud: res.activeCloud });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };
  const authLabel = (item) => {
    if (item.authMode === "env" && item.apiKeyEnv !== void 0) {
      return (item.hasApiKey ? t("cloudAuthEnvReady") : t("cloudAuthEnvMissing")).replace("{env}", item.apiKeyEnv);
    }
    if (item.authMode === "inline") {
      return t("cloudAuthInline").replace("{masked}", item.apiKeyMasked ?? "****");
    }
    return t("cloudAuthNone");
  };
  const providerLabel = (p) => p === "comfy-cloud" ? t("cloudProviderComfyCloud") : p === "runninghub" ? t("cloudProviderRunninghub") : t("cloudProviderCustom");
  const isCloudMode = mode === "cloud";
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-title", children: t("cloudPanelTitle") }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-sub", children: t("cloudPanelSub") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-head-actions", children: /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
        "button",
        {
          type: "button",
          className: "cwc-btn cwc-btn-primary",
          onClick: () => setModalState({ open: true, profile: null, preset: "comfy-cloud" }),
          children: [
            "+ ",
            t("cloudNewProfile")
          ]
        }
      ) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: `cwc-banner${isCloudMode ? " cloud" : ""}`, children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-banner-top", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-banner-title", children: isCloudMode ? t("cloudModeCloudBanner").replace("{name}", activeCloud?.name ?? activeId ?? "Cloud") : t("cloudModeLocalBanner") }),
        isCloudMode && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
          "button",
          {
            type: "button",
            className: "cwc-btn cwc-btn-primary",
            disabled: busyId !== null,
            onClick: () => void applyActiveSwitch(null),
            children: t("cloudBackToLocal")
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-caps", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: `cwc-cap${caps.graphEdit ? " on" : ""}`, children: [
          caps.graphEdit ? "\u2713 " : "\u2717 ",
          t("cloudCapGraphEdit")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: `cwc-cap${caps.localService ? " on" : ""}`, children: [
          caps.localService ? "\u2713 " : "\u2717 ",
          t("cloudCapLocalService")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: `cwc-cap${caps.wsPreview ? " on" : ""}`, children: [
          caps.wsPreview ? "\u2713 " : "\u2717 ",
          t("cloudCapWsPreview")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: `cwc-cap${caps.workflowBundle ? " on" : ""}`, children: [
          caps.workflowBundle ? "\u2713 " : "\u2717 ",
          t("cloudCapWorkflowBundle")
        ] })
      ] })
    ] }),
    notice !== null && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-notice", children: notice }),
    error !== null && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-error", children: error }),
    !loading && profiles.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-empty-title", children: t("cloudNoProfilesTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-empty-hint", children: t("cloudNoProfilesHint") }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-presets", children: ["comfy-cloud", "runninghub", "custom-comfy"].map((pid) => /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
        "button",
        {
          type: "button",
          className: "cwc-preset",
          onClick: () => setModalState({ open: true, profile: null, preset: pid }),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { children: providerLabel(pid) }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cwc-preset-sub", children: CLOUD_PRESETS[pid].endpoint })
          ]
        },
        pid
      )) })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-list", children: profiles.map((item) => {
      const isActive = item.id === activeId;
      const tested = testMap[item.id];
      return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: `cwc-card${isActive ? " active" : ""}`, children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-card-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cwc-card-name", title: item.name, children: item.name }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-badges", children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cwc-badge", children: providerLabel(item.provider) }),
            isActive && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cwc-badge on", children: t("cloudActiveBadge") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-meta", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { children: item.endpoint }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { children: authLabel(item) })
        ] }),
        tested !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: `cwc-test-line${tested.ok ? " ok" : " bad"}`, children: [
          tested.ok ? "\u2713 " : "\u2717 ",
          tested.detail,
          " (",
          tested.latencyMs,
          "ms)"
        ] }),
        confirmDeleteId === item.id ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-confirm", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { children: t("cloudDeleteConfirm").replace("{name}", item.name) }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-badges", children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
              "button",
              {
                type: "button",
                className: "cwc-btn cwc-btn-danger",
                disabled: busyId !== null,
                onClick: () => void confirmDelete(item.id),
                children: t("cloudDeleteBtn")
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("button", { type: "button", className: "cwc-btn", onClick: () => setConfirmDeleteId(null), children: t("importCancel") })
          ] })
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cwc-card-actions", children: [
          !isActive && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "button",
            {
              type: "button",
              className: "cwc-btn cwc-btn-primary",
              disabled: busyId !== null,
              onClick: () => void applyActiveSwitch(item.id, item.name),
              children: t("cloudUseProfile")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "button",
            {
              type: "button",
              className: "cwc-btn",
              disabled: busyId !== null,
              onClick: () => void runTest(item.id),
              children: busyId === `test:${item.id}` ? t("cloudTesting") : t("cloudTestBtn")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "button",
            {
              type: "button",
              className: "cwc-btn",
              onClick: () => setModalState({ open: true, profile: item }),
              children: t("cloudEditBtn")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "button",
            {
              type: "button",
              className: "cwc-btn",
              onClick: () => setModalState({ open: true, profile: item, duplicate: true }),
              children: t("cloudCopyBtn")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "button",
            {
              type: "button",
              className: "cwc-btn cwc-btn-danger",
              onClick: () => setConfirmDeleteId(item.id),
              children: t("cloudDeleteBtn")
            }
          )
        ] })
      ] }, item.id);
    }) }),
    modalState.open && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      CloudProfileModal,
      {
        t,
        profile: modalState.profile,
        ...modalState.preset === void 0 ? {} : { presetProvider: modalState.preset },
        ...modalState.duplicate === true ? { isDuplicate: true } : {},
        onClose: () => setModalState({ open: false, profile: null }),
        onSaved: (saved, activated) => {
          setModalState({ open: false, profile: null });
          setNotice((activated ? t("cloudSwitchedProfile") : t("cloudSavedNotice")).replace("{name}", saved.name));
          void reload().then((state) => {
            if (state !== null && (activated || saved.id === activeId)) {
              onModeChanged?.(state);
            }
          });
        }
      }
    )
  ] });
}

// packages/dsh/src/components/panel-cloud/client/styles.css
var styles_default3 = "/** \u4E91\u7AEF\u7B97\u529B\u914D\u7F6E\u9762\u677F\u6837\u5F0F\uFF1A\u6CBF\u7528\u5DE5\u4F5C\u53F0 `--w-*` \u4E3B\u9898\u53D8\u91CF\u3002 */\n\n.cwc-root{display:flex;flex-direction:column;gap:12px;padding:14px 20px 24px;min-height:0;height:100%;overflow:auto}\n.cwc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}\n.cwc-title{font-size:1.02em;font-weight:600}\n.cwc-sub{font-size:.8em;color:var(--w-muted);margin-top:2px}\n.cwc-head-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}\n.cwc-btn{border-radius:8px;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-text);font-size:.8em;padding:6px 11px;cursor:pointer;transition:border-color .12s ease}\n.cwc-btn:hover:not(:disabled){border-color:var(--w-accent)}\n.cwc-btn:disabled{opacity:.55;cursor:default}\n.cwc-btn-primary{background:var(--w-accent);border-color:var(--w-accent);color:#fff;font-weight:600}\n.cwc-btn-primary:hover:not(:disabled){opacity:.92;color:#fff}\n.cwc-btn-danger{border-color:var(--w-danger);color:var(--w-danger)}\n\n.cwc-banner{display:flex;flex-direction:column;gap:8px;border:1px solid var(--w-line);border-radius:11px;background:var(--w-surface);padding:12px 14px}\n.cwc-banner.cloud{border-color:var(--w-accent)}\n.cwc-banner-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}\n.cwc-banner-title{font-size:.92em;font-weight:600;display:flex;align-items:center;gap:6px}\n.cwc-caps{display:flex;flex-wrap:wrap;gap:6px}\n.cwc-cap{font-size:.75em;border-radius:99px;border:1px solid var(--w-line);padding:2px 9px;color:var(--w-muted);background:var(--w-bg)}\n.cwc-cap.on{border-color:var(--w-accent);color:var(--w-text)}\n\n.cwc-notice{font-size:.82em;color:var(--w-accent);padding:6px 10px;border-left:2px solid var(--w-accent);background:var(--w-surface);border-radius:6px}\n.cwc-error{font-size:.82em;color:var(--w-danger);padding:6px 10px;border-left:2px solid var(--w-danger);background:var(--w-surface);border-radius:6px}\n\n.cwc-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px}\n.cwc-card{display:flex;flex-direction:column;gap:8px;border:1px solid var(--w-line);border-radius:11px;background:var(--w-surface);padding:12px 14px}\n.cwc-card.active{border-color:var(--w-accent)}\n.cwc-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px}\n.cwc-card-name{font-weight:600;font-size:.92em;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.cwc-badges{display:flex;align-items:center;gap:5px;flex-shrink:0}\n.cwc-badge{font-size:.72em;border-radius:6px;border:1px solid var(--w-line);padding:1px 7px;background:var(--w-bg);color:var(--w-muted)}\n.cwc-badge.on{border-color:var(--w-accent);color:var(--w-accent);font-weight:600}\n.cwc-meta{font-size:.78em;color:var(--w-muted);display:flex;flex-direction:column;gap:3px;word-break:break-all}\n.cwc-test-line{font-size:.78em;padding:4px 8px;border-radius:6px;background:var(--w-bg);border:1px solid var(--w-line)}\n.cwc-test-line.ok{border-color:var(--w-accent);color:var(--w-text)}\n.cwc-test-line.bad{border-color:var(--w-danger);color:var(--w-danger)}\n.cwc-card-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:auto;padding-top:4px}\n.cwc-confirm{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:8px;background:var(--w-bg);border:1px solid var(--w-danger);font-size:.78em}\n\n.cwc-empty{border:1px dashed var(--w-line);border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:10px}\n.cwc-empty-title{font-weight:600;font-size:.92em}\n.cwc-empty-hint{font-size:.8em;color:var(--w-muted)}\n.cwc-presets{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}\n.cwc-preset{display:flex;flex-direction:column;align-items:flex-start;gap:4px;text-align:left;border:1px solid var(--w-line);border-radius:10px;background:var(--w-surface);color:var(--w-text);padding:10px 12px;cursor:pointer}\n.cwc-preset:hover{border-color:var(--w-accent)}\n.cwc-preset-sub{font-size:.76em;color:var(--w-muted)}\n\n.cwc-modal-mask{position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:80}\n.cwc-modal{width:min(540px,100%);max-height:90vh;overflow:auto;background:var(--w-bg);border:1px solid var(--w-line);border-radius:12px;padding:16px 18px;display:flex;flex-direction:column;gap:12px}\n.cwc-modal-head{display:flex;align-items:center;justify-content:space-between;gap:8px}\n.cwc-modal-title{font-size:.98em;font-weight:600}\n.cwc-field{display:flex;flex-direction:column;gap:4px}\n.cwc-label{font-size:.78em;color:var(--w-muted)}\n.cwc-input,.cwc-select{border-radius:8px;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-text);font-size:.86em;padding:7px 9px}\n.cwc-input:focus,.cwc-select:focus{border-color:var(--w-accent);outline:none}\n.cwc-segs{display:flex;gap:6px;flex-wrap:wrap}\n.cwc-seg{border-radius:8px;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-text);font-size:.78em;padding:5px 10px;cursor:pointer}\n.cwc-seg.on{background:var(--w-accent);border-color:var(--w-accent);color:#fff}\n.cwc-adv{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px;border:1px solid var(--w-line);border-radius:9px;background:var(--w-surface)}\n.cwc-modal-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px}\n.cwc-modal-foot-right{display:flex;align-items:center;gap:8px}\n";

// packages/dsh/src/components/panel-materials/client/MaterialsPanel.tsx
var import_react16 = require("react");

// packages/dsh/src/components/panel-materials/client/CollectionEditorModal.tsx
var import_react10 = require("react");
var import_jsx_runtime12 = require("react/jsx-runtime");
function CollectionEditorModal({ t, onClose, onSaved, onError }) {
  const [name2, setName] = (0, import_react10.useState)("");
  const [desc, setDesc] = (0, import_react10.useState)("");
  const [palette, setPalette] = (0, import_react10.useState)("");
  const [refsText, setRefsText] = (0, import_react10.useState)("");
  const [prompt, setPrompt] = (0, import_react10.useState)("");
  const [saving, setSaving] = (0, import_react10.useState)(false);
  (0, import_react10.useEffect)(() => {
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  const submit = async (event) => {
    event.preventDefault();
    if (name2.trim() === "") {
      onError(t("materialsColNameRequired"));
      return;
    }
    setSaving(true);
    onError("");
    try {
      const refs = refsText.split(/[,，\s\n]+/).map((s) => s.trim()).filter(Boolean);
      await savePersonalCollection({
        name: name2.trim(),
        ...desc.trim() === "" ? {} : { description: desc.trim() },
        ...palette.trim() === "" ? {} : { palette: palette.trim() },
        refs,
        ...prompt.trim() === "" ? {} : { prompt: prompt.trim() }
      });
      onSaved(name2.trim());
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "cma-modal", role: "dialog", "aria-modal": "true", onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
    "form",
    {
      className: "cma-modal-card",
      onClick: (e) => e.stopPropagation(),
      onKeyDown: (e) => {
        if (isImeComposing(e) && e.key === "Enter") e.preventDefault();
      },
      onSubmit: (e) => {
        void submit(e);
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "cma-modal-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("strong", { children: t("materialsColTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "cma-btn", onClick: onClose, children: t("close") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "cma-form", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: t("materialsColFieldName") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              "input",
              {
                type: "text",
                className: "cma-input",
                value: name2,
                onChange: (e) => setName(e.target.value),
                placeholder: t("materialsColFieldNamePh"),
                required: true
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: t("materialsColFieldPalette") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              "input",
              {
                type: "text",
                className: "cma-input",
                value: palette,
                onChange: (e) => setPalette(e.target.value)
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: t("materialsColFieldRefs") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              "input",
              {
                type: "text",
                className: "cma-input",
                value: refsText,
                onChange: (e) => setRefsText(e.target.value)
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: t("materialsFieldPrompt") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              "textarea",
              {
                className: "cma-textarea",
                rows: 2,
                value: prompt,
                onChange: (e) => setPrompt(e.target.value)
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: t("materialsFieldDesc") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              "textarea",
              {
                className: "cma-textarea",
                rows: 2,
                value: desc,
                onChange: (e) => setDesc(e.target.value)
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "cma-modal-foot", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "cma-btn", onClick: onClose, disabled: saving, children: t("cancel") }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "submit", className: "cma-btn cma-btn-primary", disabled: saving, children: saving ? t("materialsSaving") : t("materialsSaveBtn") })
        ] })
      ]
    }
  ) });
}

// packages/dsh/src/components/panel-materials/client/CollectionGrid.tsx
var import_jsx_runtime13 = require("react/jsx-runtime");
function CollectionGrid({
  t,
  collections,
  loading,
  busy,
  onOpenRef,
  onSendPrompt,
  onSaveCollection,
  onRequestDelete,
  onNotice
}) {
  if (collections.length === 0 && !loading) {
    return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "cma-empty", children: t("materialsEmpty") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "cma-col-grid", children: collections.map((col) => /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("article", { className: "cma-col-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cma-col-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("strong", { children: col.name }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cma-badge", children: col.packName })
    ] }),
    col.description !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("p", { className: "cma-col-desc", children: col.description }) : null,
    col.palette !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "cma-muted", children: `${t("materialsPalette")}${col.palette}` }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "cma-col-refs", children: col.refs.map((ref) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
      "button",
      {
        type: "button",
        className: "cma-badge cma-ref-btn",
        disabled: busy === ref,
        onClick: () => {
          void onOpenRef(ref);
        },
        children: ref
      },
      ref
    )) }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cma-card-actions", children: [
      col.prompt !== void 0 && col.prompt !== "" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          "button",
          {
            type: "button",
            className: "cma-btn",
            onClick: () => {
              void navigator.clipboard.writeText(col.prompt ?? "").then(() => {
                onNotice(`${t("materialsCopiedPrompt")}${(col.prompt ?? "").slice(0, 80)}`);
              }).catch(() => onNotice(col.prompt ?? ""));
            },
            children: t("materialsCopyPrompt")
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          "button",
          {
            type: "button",
            className: "cma-btn",
            onClick: () => {
              void onSendPrompt(col.prompt ?? "");
            },
            children: t("materialsSendPrompt")
          }
        )
      ] }) : null,
      col.packId === "personal" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        "button",
        {
          type: "button",
          className: "cma-btn cma-btn-danger",
          onClick: () => onRequestDelete(col),
          children: t("remove")
        }
      ) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "cma-btn", onClick: () => {
        void onSaveCollection(col);
      }, children: t("materialsSaveCol") })
    ] })
  ] }, col.ref)) });
}

// packages/dsh/src/components/panel-materials/client/crop-canvas.ts
function cropAspectOf(crop, fallbackAspect) {
  if (crop.kind === "rect") {
    return Math.max(1, crop.w) / Math.max(1, crop.h);
  }
  return typeof fallbackAspect === "number" && Number.isFinite(fallbackAspect) && fallbackAspect > 0 ? fallbackAspect : 1;
}
function cropViewportStyle(imageUrl, crop, fallbackAspect) {
  const aspect = cropAspectOf(crop, fallbackAspect);
  const roundedAspect = Math.round(aspect * 1e3) / 1e3;
  const boxSizing = aspect >= 1 ? { width: "100%", height: "auto", maxWidth: "100%", maxHeight: "100%", aspectRatio: String(roundedAspect) } : { width: "auto", height: "100%", maxWidth: "100%", maxHeight: "100%", aspectRatio: String(roundedAspect) };
  if (crop.kind === "rect") {
    const sw = Math.max(1, crop.sheetW);
    const sh = Math.max(1, crop.sheetH);
    const w = Math.max(1, crop.w);
    const h = Math.max(1, crop.h);
    const sizeX = sw / w * 100;
    const sizeY = sh / h * 100;
    const posX2 = sw > w ? crop.x / (sw - w) * 100 : 0;
    const posY2 = sh > h ? crop.y / (sh - h) * 100 : 0;
    return {
      ...boxSizing,
      backgroundImage: `url("${imageUrl}")`,
      backgroundSize: `${sizeX.toFixed(3)}% ${sizeY.toFixed(3)}%`,
      backgroundPosition: `${posX2.toFixed(3)}% ${posY2.toFixed(3)}%`,
      backgroundRepeat: "no-repeat"
    };
  }
  const cols = Math.max(1, crop.cols);
  const rows = Math.max(1, crop.rows);
  const posX = cols > 1 ? crop.col / (cols - 1) * 100 : 0;
  const posY = rows > 1 ? crop.row / (rows - 1) * 100 : 0;
  return {
    ...boxSizing,
    backgroundImage: `url("${imageUrl}")`,
    backgroundSize: `${cols * 100}% ${rows * 100}%`,
    backgroundPosition: `${posX.toFixed(3)}% ${posY.toFixed(3)}%`,
    backgroundRepeat: "no-repeat"
  };
}
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("\u62FC\u56FE\u677F\u52A0\u8F7D\u5931\u8D25"));
    img.src = url;
  });
}
function pixelRectOf(crop, actualW, actualH) {
  if (crop.kind === "rect") {
    const sx = crop.sheetW > 0 ? actualW / crop.sheetW : 1;
    const sy = crop.sheetH > 0 ? actualH / crop.sheetH : 1;
    const x2 = Math.min(actualW - 1, Math.max(0, Math.round(crop.x * sx)));
    const y2 = Math.min(actualH - 1, Math.max(0, Math.round(crop.y * sy)));
    const w2 = Math.min(actualW - x2, Math.max(1, Math.round(crop.w * sx)));
    const h2 = Math.min(actualH - y2, Math.max(1, Math.round(crop.h * sy)));
    return { x: x2, y: y2, w: w2, h: h2 };
  }
  const cols = Math.max(1, crop.cols);
  const rows = Math.max(1, crop.rows);
  const cw = actualW / cols;
  const ch = actualH / rows;
  const x = Math.min(actualW - 1, Math.max(0, Math.round(crop.col * cw)));
  const y = Math.min(actualH - 1, Math.max(0, Math.round(crop.row * ch)));
  const w = Math.min(actualW - x, Math.max(1, Math.round(cw)));
  const h = Math.min(actualH - y, Math.max(1, Math.round(ch)));
  return { x, y, w, h };
}
async function cropImageUrlToPng(imageUrl, crop) {
  const img = await loadImage(imageUrl);
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  if (sw <= 0 || sh <= 0) throw new Error("\u62FC\u56FE\u677F\u5C3A\u5BF8\u65E0\u6548");
  const rect = pixelRectOf(crop, sw, sh);
  const canvas = document.createElement("canvas");
  canvas.width = rect.w;
  canvas.height = rect.h;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("\u6D4F\u89C8\u5668\u4E0D\u652F\u6301 Canvas 2D");
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  const dataUrl = canvas.toDataURL("image/png");
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b !== null) resolve(b);
      else reject(new Error("PNG \u5BFC\u51FA\u5931\u8D25"));
    }, "image/png");
  });
  return { blob, dataUrl };
}
async function fetchUrlAsDataUrl(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`\u56FE\u7247\u8BFB\u53D6\u5931\u8D25\uFF1AHTTP ${res.status}`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("\u8BFB\u53D6\u56FE\u7247\u5931\u8D25"));
    };
    reader.onerror = () => reject(new Error("\u8BFB\u53D6\u56FE\u7247\u5931\u8D25"));
    reader.readAsDataURL(blob);
  });
}

// packages/dsh/src/components/panel-materials/client/DeleteConfirmModal.tsx
var import_react11 = require("react");
var import_jsx_runtime14 = require("react/jsx-runtime");
function DeleteConfirmModal({ t, target, onCancel, onConfirm }) {
  (0, import_react11.useEffect)(() => {
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onCancel]);
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "cma-modal", role: "dialog", "aria-modal": "true", onClick: onCancel, children: /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "cma-confirm-card", onClick: (e) => e.stopPropagation(), children: [
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "cma-modal-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("strong", { children: t("materialsDeleteTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("button", { type: "button", className: "cma-btn", onClick: onCancel, children: t("close") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("p", { className: "cma-confirm-body", children: (target.kind === "entry" ? t("materialsDeleteConfirm") : t("materialsColDeleteConfirm")).replace("{name}", target.name) }),
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "cma-modal-foot", children: [
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("button", { type: "button", className: "cma-btn", onClick: onCancel, children: t("cancel") }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("button", { type: "button", className: "cma-btn cma-btn-danger", onClick: () => {
        void onConfirm();
      }, children: t("remove") })
    ] })
  ] }) });
}

// packages/dsh/src/components/panel-materials/client/MaterialCard.tsx
var import_react12 = require("react");
var import_jsx_runtime15 = require("react/jsx-runtime");
function MaterialCard({
  item,
  t,
  busy,
  showPackBadge,
  onOpen,
  onCopyPrompt,
  onSendPrompt,
  onAddToChat,
  onMaterialize,
  onCollect,
  onEdit,
  onDelete
}) {
  const [imgBroken, setImgBroken] = (0, import_react12.useState)(false);
  const cover = item.media[0];
  const isPersonal = item.packId === "personal";
  const coverUrl = cover !== void 0 ? materialMediaUrl(item, cover, "thumb") : "";
  const isBusy = busy === item.ref;
  return /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("article", { className: "cma-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "cma-thumb", onClick: () => onOpen(item), role: "button", tabIndex: 0, onKeyDown: (e) => {
      if (!isImeComposing(e) && e.key === "Enter") onOpen(item);
    }, children: [
      cover === void 0 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "cma-prompt-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "cma-prompt-card-tag", children: t(`materialsRole_${item.role}`) }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("p", { className: "cma-prompt-card-text", children: item.prompt ?? item.description ?? item.name })
      ] }) : cover.crop !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
        "div",
        {
          className: "cma-crop-box",
          style: cropViewportStyle(coverUrl, cover.crop, cover.aspect),
          "aria-label": item.name
        }
      ) : imgBroken ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "cma-img-fail", children: t("materialsImageFail") }) : /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
        "img",
        {
          src: coverUrl,
          alt: item.name,
          loading: "lazy",
          onError: () => setImgBroken(true)
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "cma-badges", children: [
        showPackBadge === true ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "cma-badge", children: item.packName }) : null,
        item.media.length > 1 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "cma-badge", children: `${item.media.length} ${t("materialsViewsUnit")}` }) : null,
        item.adult === true ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "cma-badge cma-badge-adult", children: t("costumesAdultBadge") }) : null
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "cma-card-body", children: [
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "cma-card-title", title: item.name, onClick: () => onOpen(item), children: item.name }),
      item.en !== void 0 && item.en !== "" ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "cma-card-en", title: item.en, children: item.en }) : item.subtitle !== void 0 && item.subtitle !== "" ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "cma-card-en", title: item.subtitle, children: item.subtitle }) : null,
      item.prompt !== void 0 && item.prompt !== "" && item.prompt !== item.en ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "cma-card-prompt", title: item.prompt, children: item.prompt }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "cma-card-actions", children: [
      item.prompt !== void 0 && item.prompt !== "" ? /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)(import_jsx_runtime15.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { type: "button", className: "cma-btn", onClick: () => onCopyPrompt(item), title: t("materialsCopyPrompt"), children: t("materialsCopyPromptShort") }),
        onSendPrompt !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { type: "button", className: "cma-btn", onClick: () => onSendPrompt(item), children: t("materialsSendPrompt") }) : null
      ] }) : null,
      cover !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { type: "button", className: "cma-btn", disabled: isBusy, onClick: () => onAddToChat(item), children: t("materialsToChat") }) : null,
      cover !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { type: "button", className: "cma-btn", disabled: isBusy, onClick: () => onMaterialize(item), children: isBusy ? t("costumesFetching") : t("materialsFetch") }) : null,
      isPersonal ? /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)(import_jsx_runtime15.Fragment, { children: [
        onEdit !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { type: "button", className: "cma-btn", onClick: () => onEdit(item), children: t("materialsEdit") }) : null,
        onDelete !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { type: "button", className: "cma-btn cma-btn-danger", onClick: () => onDelete(item), children: t("remove") }) : null
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { type: "button", className: "cma-btn", disabled: isBusy, onClick: () => onCollect(item), title: t("materialsCollectHint"), children: t("materialsCollect") })
    ] })
  ] });
}

// packages/dsh/src/components/panel-materials/client/MaterialDetail.tsx
var import_react13 = require("react");
var import_jsx_runtime16 = require("react/jsx-runtime");
function MaterialDetail({
  item,
  t,
  busy,
  disableEsc,
  onClose,
  onCopyPrompt,
  onSendPrompt,
  onAddToChat,
  onMaterialize,
  onCollect,
  onCollectAll,
  onEdit,
  onDelete
}) {
  const [activeSlot, setActiveSlot] = (0, import_react13.useState)(item.media[0]?.slot ?? "");
  const [showFullSheet, setShowFullSheet] = (0, import_react13.useState)(false);
  (0, import_react13.useEffect)(() => {
    setActiveSlot(item.media[0]?.slot ?? "");
    setShowFullSheet(false);
  }, [item.ref]);
  (0, import_react13.useEffect)(() => {
    if (disableEsc === true) return void 0;
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [disableEsc, onClose]);
  const currentMedia = item.media.find((m) => m.slot === activeSlot) ?? item.media[0];
  const currentSlot = currentMedia?.slot ?? "";
  const imgUrl = currentMedia !== void 0 ? materialMediaUrl(item, currentMedia, "full") : "";
  const designTip = typeof item.extra?.designTip === "string" ? item.extra.designTip : "";
  const isPersonal = item.packId === "personal";
  const isBusy = busy === item.ref;
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-modal", role: "dialog", "aria-modal": "true", onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-card", onClick: (e) => e.stopPropagation(), children: [
    /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-modal-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("strong", { children: item.name }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "cma-badge", children: item.packName }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "cma-badge", children: item.ref })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn", onClick: onClose, children: t("close") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-body", children: [
      currentMedia !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-stage", children: [
        currentMedia.crop !== void 0 && !showFullSheet ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-detail-crop-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
          "div",
          {
            className: "cma-detail-crop",
            style: cropViewportStyle(imgUrl, currentMedia.crop, currentMedia.aspect),
            "aria-label": item.name
          }
        ) }) : /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("img", { className: "cma-detail-img", src: imgUrl, alt: item.name }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-stage-bar", children: [
          item.media.length > 1 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-slot-tabs", children: item.media.map((m) => /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
            "button",
            {
              type: "button",
              className: `cma-chip${m.slot === currentSlot ? " on" : ""}`,
              onClick: () => setActiveSlot(m.slot),
              children: m.label
            },
            m.slot
          )) }) : null,
          currentMedia.crop !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
            "button",
            {
              type: "button",
              className: "cma-chip",
              onClick: () => setShowFullSheet((v) => !v),
              children: showFullSheet ? t("materialsViewSingle") : t("materialsViewSheet")
            }
          ) : null
        ] })
      ] }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-info", children: [
        item.en !== void 0 && item.en !== "" ? /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-kv", children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-detail-k", children: t("materialsFieldEn") }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { children: item.en })
        ] }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-kv", children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-detail-k", children: t("materialsFieldCategory") }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { children: item.taxonomy.join(" / ") })
        ] }),
        item.description !== void 0 && item.description !== "" ? /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-kv", children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-detail-k", children: t("materialsFieldDesc") }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "cma-detail-text", children: item.description })
        ] }) : null,
        designTip !== "" ? /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-kv", children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-detail-k", children: t("materialsDesignTip") }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "cma-detail-text", children: designTip })
        ] }) : null,
        item.prompt !== void 0 && item.prompt !== "" ? /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-kv", children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-detail-k", children: t("prompt") }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("pre", { className: "cma-detail-prompt", children: item.prompt })
        ] }) : null,
        item.negativePrompt !== void 0 && item.negativePrompt !== "" ? /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-kv", children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-detail-k", children: t("negativePrompt") }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("pre", { className: "cma-detail-prompt", children: item.negativePrompt })
        ] }) : null,
        item.tags.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "cma-detail-tags", children: item.tags.slice(0, 20).map((tag) => /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "cma-badge", children: tag }, tag)) }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "cma-detail-actions", children: [
          item.prompt !== void 0 && item.prompt !== "" ? /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn", onClick: () => onCopyPrompt(item), children: t("materialsCopyPrompt") }),
            onSendPrompt !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn", onClick: () => onSendPrompt(item), children: t("materialsSendPrompt") }) : null
          ] }) : null,
          currentMedia !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn", disabled: isBusy, onClick: () => onAddToChat(item, currentSlot), children: t("materialsToChat") }) : null,
          currentMedia !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn cma-btn-primary", disabled: isBusy, onClick: () => onMaterialize(item, currentSlot), children: isBusy ? t("costumesFetching") : t("materialsFetch") }) : null,
          isPersonal ? /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
            onEdit !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn", onClick: () => onEdit(item), children: t("materialsEdit") }) : null,
            onDelete !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn cma-btn-danger", onClick: () => onDelete(item), children: t("remove") }) : null
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn", disabled: isBusy, onClick: () => onCollect(item, currentSlot), children: t("materialsCollect") }),
            item.media.length > 1 && onCollectAll !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("button", { type: "button", className: "cma-btn", disabled: isBusy, onClick: () => onCollectAll(item), children: t("materialsCollectAll") }) : null
          ] })
        ] })
      ] })
    ] })
  ] }) });
}

// packages/dsh/src/components/panel-materials/client/MaterialFilterBar.tsx
var import_jsx_runtime17 = require("react/jsx-runtime");
var ROLE_FILTERS = ["", "character", "costume", "pose", "style", "detail", "scene", "prompt"];
function MaterialFilterBar({
  t,
  packs,
  activePack,
  viewMode,
  query,
  role,
  category,
  subcategory,
  onlySafe,
  total,
  packCounts,
  currentFacets,
  currentFacetNode,
  subCategories,
  hasCollections,
  onSelectPack,
  onQueryChange,
  onToggleSafe,
  onToggleViewMode,
  onOpenNewEntry,
  onOpenNewCollection,
  onImportFiles,
  onSelectRole,
  onSelectCategory,
  onSelectSubcategory
}) {
  const totalCountAll = packs.reduce((sum, p) => sum + p.count, 0);
  const filteringAll = activePack === "all" && viewMode === "entries" && (query.trim() !== "" || role !== "") && packCounts !== null;
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "cma-bar", children: [
    /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "cma-packs", role: "tablist", "aria-label": t("tabMaterials"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": activePack === "all",
          className: `cma-pack-btn${activePack === "all" ? " on" : ""}`,
          onClick: () => onSelectPack("all"),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("materialsAllPacks") }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "cma-pack-cnt", children: filteringAll ? total : totalCountAll })
          ]
        }
      ),
      packs.map((p) => {
        const shownCount = filteringAll ? packCounts[p.id] ?? 0 : p.count;
        const dimmed = filteringAll && shownCount === 0;
        return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": activePack === p.id,
            className: `cma-pack-btn${activePack === p.id ? " on" : ""}${dimmed ? " dim" : ""}`,
            onClick: () => onSelectPack(p.id),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: p.name }),
              /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "cma-pack-cnt", children: shownCount })
            ]
          },
          p.id
        );
      })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "cma-controls", children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        "input",
        {
          type: "search",
          className: "cma-search",
          value: query,
          onChange: (e) => onQueryChange(e.target.value),
          placeholder: t("materialsSearchPh")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("label", { className: "cma-check", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("input", { type: "checkbox", checked: onlySafe, onChange: (e) => onToggleSafe(e.target.checked) }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("materialsOnlySafe") })
      ] }),
      hasCollections ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        "button",
        {
          type: "button",
          className: `cma-chip${viewMode === "collections" ? " on" : ""}`,
          onClick: () => onToggleViewMode(viewMode === "collections" ? "entries" : "collections"),
          children: t("materialsCollectionsTab")
        }
      ) : null,
      activePack === "personal" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("button", { type: "button", className: "cma-btn cma-btn-primary", onClick: onOpenNewEntry, children: t("materialsNewBtn") }),
        viewMode === "collections" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("button", { type: "button", className: "cma-btn", onClick: onOpenNewCollection, children: t("materialsNewColBtn") }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("label", { className: "cma-btn", children: [
          t("materialsImportBtn"),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            "input",
            {
              type: "file",
              accept: ".zip,.json,application/zip,application/json",
              hidden: true,
              onChange: (e) => {
                onImportFiles(e.target.files);
                e.target.value = "";
              }
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("a", { className: "cma-btn", href: exportPersonalMaterialsUrl(), download: true, children: t("materialsExportBtn") })
      ] }) : null
    ] }),
    viewMode === "entries" && activePack === "all" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "cma-facets", children: ROLE_FILTERS.map((r) => /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      "button",
      {
        type: "button",
        className: `cma-chip${role === r ? " on" : ""}`,
        onClick: () => onSelectRole(r),
        children: r === "" ? t("materialsRoleAll") : t(`materialsRole_${r}`)
      },
      r || "all"
    )) }) : null,
    viewMode === "entries" && activePack !== "all" && currentFacets.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "cma-facets", children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        "button",
        {
          type: "button",
          className: `cma-chip${category === "" ? " on" : ""}`,
          onClick: () => onSelectCategory(""),
          children: t("materialsAllCategories")
        }
      ),
      currentFacets.map((f) => /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        "button",
        {
          type: "button",
          className: `cma-chip${category === f.name ? " on" : ""}`,
          onClick: () => onSelectCategory(f.name),
          children: `${f.name} (${f.count})`
        },
        f.name
      ))
    ] }) : null,
    viewMode === "entries" && subCategories.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "cma-facets", children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        "button",
        {
          type: "button",
          className: `cma-chip${subcategory === "" ? " on" : ""}`,
          onClick: () => onSelectSubcategory(""),
          children: t("materialsAllCategories")
        }
      ),
      subCategories.map((sub) => /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        "button",
        {
          type: "button",
          className: `cma-chip${subcategory === sub ? " on" : ""}`,
          onClick: () => onSelectSubcategory(sub),
          children: `${sub} (${currentFacetNode?.children?.[sub] ?? 0})`
        },
        sub
      ))
    ] }) : null
  ] });
}

// packages/dsh/src/components/panel-materials/client/PersonalEditor.tsx
var import_react14 = require("react");
var import_jsx_runtime18 = require("react/jsx-runtime");
var ROLES = [
  { id: "character", labelKey: "materialsRole_character" },
  { id: "costume", labelKey: "materialsRole_costume" },
  { id: "pose", labelKey: "materialsRole_pose" },
  { id: "style", labelKey: "materialsRole_style" },
  { id: "detail", labelKey: "materialsRole_detail" },
  { id: "scene", labelKey: "materialsRole_scene" },
  { id: "prompt", labelKey: "materialsRole_prompt" },
  { id: "other", labelKey: "materialsRole_other" }
];
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("\u8BFB\u53D6\u6587\u4EF6\u5931\u8D25"));
    };
    reader.onerror = () => reject(new Error("\u8BFB\u53D6\u6587\u4EF6\u5931\u8D25"));
    reader.readAsDataURL(file);
  });
}
function PersonalEditor({ t, initial, onClose, onSaved }) {
  const isEdit = initial.editId !== void 0 && initial.editId !== "";
  const [name2, setName] = (0, import_react14.useState)(initial.name ?? "");
  const [en, setEn] = (0, import_react14.useState)(initial.en ?? "");
  const [role, setRole] = (0, import_react14.useState)(initial.role ?? "character");
  const [category, setCategory] = (0, import_react14.useState)(initial.category ?? "");
  const [tagsText, setTagsText] = (0, import_react14.useState)((initial.tags ?? []).join(", "));
  const [prompt, setPrompt] = (0, import_react14.useState)(initial.prompt ?? "");
  const [negativePrompt, setNegativePrompt] = (0, import_react14.useState)(initial.negativePrompt ?? "");
  const [description, setDescription] = (0, import_react14.useState)(initial.description ?? "");
  const [adult, setAdult] = (0, import_react14.useState)(initial.adult === true);
  const [existingMedia, setExistingMedia] = (0, import_react14.useState)(initial.existingMedia ?? []);
  const [removedSlots, setRemovedSlots] = (0, import_react14.useState)([]);
  const [pendingImages, setPendingImages] = (0, import_react14.useState)(
    initial.pendingImages ?? []
  );
  const [useAssetCopy, setUseAssetCopy] = (0, import_react14.useState)(Boolean(initial.fromAssetPath));
  const [saving, setSaving] = (0, import_react14.useState)(false);
  const [error, setError] = (0, import_react14.useState)("");
  (0, import_react14.useEffect)(() => {
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  const pickFiles = async (files) => {
    if (files === null || files.length === 0) return;
    setError("");
    try {
      const added = [];
      const existingCount = existingMedia.length + pendingImages.length;
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        if (file === void 0) continue;
        const dataUrl = await fileToDataUrl(file);
        const idx = existingCount + added.length;
        const slot = idx === 0 && !useAssetCopy ? "main" : `slot_${idx + 1}`;
        const label = idx === 0 && !useAssetCopy ? "\u4E3B\u56FE" : file.name.replace(/\.[^.]+$/, "") || `\u89C6\u56FE ${idx + 1}`;
        added.push({ slot, label, dataUrl });
      }
      setPendingImages((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const removeExisting = (slot) => {
    setExistingMedia((prev) => prev.filter((m) => m.slot !== slot));
    setRemovedSlots((prev) => prev.includes(slot) ? prev : [...prev, slot]);
  };
  const removePending = (index) => {
    setPendingImages((prev) => prev.filter((_, i) => i !== index));
  };
  const updatePendingSlot = (index, field, value) => {
    setPendingImages((prev) => prev.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };
  const submit = async (event) => {
    event.preventDefault();
    if (name2.trim() === "") {
      setError(t("materialsNameRequired"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const tags = tagsText.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
      const taxonomy = category.trim() === "" ? ["\u9ED8\u8BA4\u5206\u7C7B"] : category.split("/").map((s) => s.trim()).filter(Boolean).slice(0, 2);
      const saved = isEdit ? await updatePersonalMaterial({
        id: initial.editId,
        name: name2.trim(),
        en: en.trim(),
        role,
        taxonomy,
        tags,
        prompt: prompt.trim(),
        negativePrompt: negativePrompt.trim(),
        description: description.trim(),
        adult,
        ...pendingImages.length > 0 ? { putImages: pendingImages } : {},
        ...removedSlots.length > 0 ? { removeSlots: removedSlots } : {}
      }) : await createPersonalMaterial({
        name: name2.trim(),
        en: en.trim(),
        role,
        taxonomy,
        tags,
        prompt: prompt.trim(),
        negativePrompt: negativePrompt.trim(),
        description: description.trim(),
        adult,
        ...useAssetCopy && initial.fromAssetPath !== void 0 ? { fromAssetPath: initial.fromAssetPath } : {},
        images: pendingImages
      });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "cma-modal", role: "dialog", "aria-modal": "true", onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)(
    "form",
    {
      className: "cma-modal-card",
      onClick: (e) => e.stopPropagation(),
      onKeyDown: (e) => {
        if (isImeComposing(e) && e.key === "Enter") e.preventDefault();
      },
      onSubmit: (e) => {
        void submit(e);
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-modal-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("strong", { children: isEdit ? t("materialsEditTitle") : t("materialsCreateTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("button", { type: "button", className: "cma-btn", onClick: onClose, children: t("close") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-form", children: [
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-form-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-field", children: [
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldName") }),
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                "input",
                {
                  type: "text",
                  className: "cma-input",
                  value: name2,
                  onChange: (e) => setName(e.target.value),
                  placeholder: t("materialsFieldNamePh"),
                  required: true
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-field", children: [
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldRole") }),
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("select", { className: "cma-select", value: role, onChange: (e) => setRole(e.target.value), children: ROLES.map((r) => /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("option", { value: r.id, children: t(r.labelKey) }, r.id)) })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-form-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-field", children: [
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldCategory") }),
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                "input",
                {
                  type: "text",
                  className: "cma-input",
                  value: category,
                  onChange: (e) => setCategory(e.target.value),
                  placeholder: t("materialsFieldCategoryPh")
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-field", children: [
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldTags") }),
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                "input",
                {
                  type: "text",
                  className: "cma-input",
                  value: tagsText,
                  onChange: (e) => setTagsText(e.target.value),
                  placeholder: t("materialsFieldTagsPh")
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldEn") }),
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
              "input",
              {
                type: "text",
                className: "cma-input",
                value: en,
                onChange: (e) => setEn(e.target.value),
                placeholder: "Optional English title / trigger name"
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldPrompt") }),
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
              "textarea",
              {
                className: "cma-textarea",
                rows: 3,
                value: prompt,
                onChange: (e) => setPrompt(e.target.value),
                placeholder: t("materialsFieldPromptPh")
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldNegPrompt") }),
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
              "textarea",
              {
                className: "cma-textarea",
                rows: 2,
                value: negativePrompt,
                onChange: (e) => setNegativePrompt(e.target.value),
                placeholder: t("materialsFieldNegPromptPh")
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldDesc") }),
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
              "textarea",
              {
                className: "cma-textarea",
                rows: 2,
                value: description,
                onChange: (e) => setDescription(e.target.value),
                placeholder: t("materialsFieldDescPh")
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-media-head", children: [
              /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldImages") }),
              /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-btn", children: [
                t("materialsAddImage"),
                /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                  "input",
                  {
                    type: "file",
                    accept: "image/png,image/jpeg,image/webp",
                    multiple: true,
                    hidden: true,
                    onChange: (e) => {
                      void pickFiles(e.target.files);
                      e.target.value = "";
                    }
                  }
                )
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-media-list", children: [
              useAssetCopy && initial.fromAssetPath !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-media-item", children: [
                initial.fromAssetPreviewUrl !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("img", { src: initial.fromAssetPreviewUrl, alt: name2, className: "cma-media-thumb" }) : null,
                /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-media-meta", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "cma-badge", children: t("materialsCopyFromGallery") }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("button", { type: "button", className: "cma-btn cma-btn-danger", onClick: () => setUseAssetCopy(false), children: t("remove") })
                ] })
              ] }) : null,
              existingMedia.map((m) => /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-media-item", children: [
                /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("img", { src: materialImageUrl(m.ref, m.slot, "thumb"), alt: m.label, className: "cma-media-thumb" }),
                /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-media-meta", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("span", { children: [
                    m.label,
                    " (",
                    m.slot,
                    ")"
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("button", { type: "button", className: "cma-btn cma-btn-danger", onClick: () => removeExisting(m.slot), children: t("remove") })
                ] })
              ] }, m.slot)),
              pendingImages.map((img, i) => /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-media-item", children: [
                /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("img", { src: img.dataUrl, alt: img.label, className: "cma-media-thumb" }),
                /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-media-meta", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                    "input",
                    {
                      type: "text",
                      className: "cma-input cma-input-sm",
                      value: img.label,
                      onChange: (e) => updatePendingSlot(i, "label", e.target.value),
                      placeholder: "\u69FD\u4F4D\u540D\uFF08\u5982\u4E09\u89C6\u56FE\uFF09"
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                    "input",
                    {
                      type: "text",
                      className: "cma-input cma-input-sm",
                      value: img.slot,
                      onChange: (e) => updatePendingSlot(i, "slot", e.target.value.replace(/[^a-zA-Z0-9_-]/g, "_")),
                      placeholder: "slot id"
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("button", { type: "button", className: "cma-btn cma-btn-danger", onClick: () => removePending(i), children: t("remove") })
                ] })
              ] }, `${img.slot}-${i}`)),
              !useAssetCopy && existingMedia.length === 0 && pendingImages.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "cma-muted", children: t("materialsNoImageHint") }) : null
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "cma-check", children: [
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("input", { type: "checkbox", checked: adult, onChange: (e) => setAdult(e.target.checked) }),
            /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("materialsFieldAdult") })
          ] })
        ] }),
        error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "cma-err", children: error }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "cma-modal-foot", children: [
          /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("button", { type: "button", className: "cma-btn", onClick: onClose, disabled: saving, children: t("cancel") }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("button", { type: "submit", className: "cma-btn cma-btn-primary", disabled: saving, children: saving ? t("materialsSaving") : t("materialsSaveBtn") })
        ] })
      ]
    }
  ) });
}

// packages/dsh/src/components/panel-materials/client/useMaterialFilter.ts
var import_react15 = require("react");
var LAST_PACK_KEY = "dsh-comfyui-workbench:materials.lastPack";
function readLastPack() {
  try {
    const view = globalThis.window;
    return view?.localStorage?.getItem(LAST_PACK_KEY) ?? "all";
  } catch {
    return "all";
  }
}
function writeLastPack(packId) {
  try {
    const view = globalThis.window;
    view?.localStorage?.setItem(LAST_PACK_KEY, packId);
  } catch {
  }
}
function useMaterialFilter(packs) {
  const [activePack, setActivePack] = (0, import_react15.useState)(() => readLastPack());
  const [viewMode, setViewMode] = (0, import_react15.useState)("entries");
  const [query, setQuery] = (0, import_react15.useState)("");
  const [role, setRole] = (0, import_react15.useState)("");
  const [category, setCategory] = (0, import_react15.useState)("");
  const [subcategory, setSubcategory] = (0, import_react15.useState)("");
  const currentPackMeta = packs.find((p) => p.id === activePack) ?? null;
  const currentFacets = currentPackMeta?.facets ?? [];
  const currentFacetNode = currentFacets.find((f) => f.name === category);
  const subCategories = currentFacetNode?.children !== void 0 ? Object.keys(currentFacetNode.children) : [];
  const hasCollections = activePack === "personal" || (activePack === "all" ? packs.some((p) => p.collectionCount > 0) : (currentPackMeta?.collectionCount ?? 0) > 0);
  const selectPackState = (packId) => {
    setActivePack(packId);
    writeLastPack(packId);
    setCategory("");
    setSubcategory("");
    setRole("");
    setViewMode("entries");
  };
  return {
    activePack,
    setActivePack,
    viewMode,
    setViewMode,
    query,
    setQuery,
    role,
    setRole,
    category,
    setCategory,
    subcategory,
    setSubcategory,
    currentPackMeta,
    currentFacets,
    currentFacetNode,
    subCategories,
    hasCollections,
    selectPackState
  };
}

// packages/dsh/src/components/panel-materials/client/MaterialsPanel.tsx
var import_jsx_runtime19 = require("react/jsx-runtime");
var PAGE2 = 40;
var DEBOUNCE_MS2 = 250;
function MaterialsPanel({ t, visible, goToConversation }) {
  const [packs, setPacks] = (0, import_react16.useState)([]);
  const filter = useMaterialFilter(packs);
  const {
    activePack,
    setActivePack,
    viewMode,
    setViewMode,
    query,
    setQuery,
    role,
    setRole,
    category,
    setCategory,
    subcategory,
    setSubcategory,
    currentPackMeta,
    currentFacets,
    currentFacetNode,
    subCategories,
    hasCollections,
    selectPackState
  } = filter;
  const [onlySafe, setOnlySafe] = (0, import_react16.useState)(
    () => readPref("materials.onlySafe", readPref("poses.onlySafe", false) || readPref("costumes.onlySafe", false))
  );
  const [items, setItems] = (0, import_react16.useState)([]);
  const [total, setTotal] = (0, import_react16.useState)(0);
  const [packCounts, setPackCounts] = (0, import_react16.useState)(null);
  const [collections, setCollections] = (0, import_react16.useState)([]);
  const [collectionsTotal, setCollectionsTotal] = (0, import_react16.useState)(0);
  const [loading, setLoading] = (0, import_react16.useState)(false);
  const [error, setError] = (0, import_react16.useState)("");
  const [notice, setNotice] = (0, import_react16.useState)("");
  const [busy, setBusy] = (0, import_react16.useState)("");
  const [detailItem, setDetailItem] = (0, import_react16.useState)(null);
  const [editorInitial, setEditorInitial] = (0, import_react16.useState)(null);
  const [pendingDelete, setPendingDelete] = (0, import_react16.useState)(null);
  const [colEditorOpen, setColEditorOpen] = (0, import_react16.useState)(false);
  const timer = (0, import_react16.useRef)(null);
  const seq = (0, import_react16.useRef)(0);
  const itemsRef = (0, import_react16.useRef)([]);
  const scroller = (0, import_react16.useRef)(null);
  const live = (0, import_react16.useRef)({ loading: false, shown: 0, total: 0, busyAt: 0 });
  live.current.loading = loading;
  live.current.shown = items.length;
  live.current.total = total;
  const autoFill = (0, import_react16.useRef)(-1);
  const refreshPacks = (0, import_react16.useCallback)(async () => {
    const list = await fetchMaterialPacks();
    setPacks(list);
    return list;
  }, []);
  const loadEntries = (0, import_react16.useCallback)(async (params) => {
    const mine = seq.current + 1;
    seq.current = mine;
    setLoading(true);
    if (params.append !== true) setError("");
    try {
      const res = await searchMaterials({
        pack: params.pack,
        query: params.q,
        role: params.role,
        category: params.category,
        subcategory: params.subcategory,
        safe: params.safe,
        limit: PAGE2,
        offset: params.append === true ? itemsRef.current.length : 0
      });
      if (seq.current !== mine) return;
      const next = params.append === true ? [...itemsRef.current, ...res.items] : res.items;
      itemsRef.current = next;
      setItems(next);
      setTotal(res.total);
      setPackCounts(params.pack === "all" ? res.countsByPack ?? null : null);
    } catch (err) {
      if (seq.current !== mine) return;
      setError(err instanceof Error ? err.message : String(err));
      if (params.append !== true) {
        itemsRef.current = [];
        setItems([]);
        setTotal(0);
        setPackCounts(null);
      }
    } finally {
      if (seq.current === mine) setLoading(false);
    }
  }, []);
  const loadCollections = (0, import_react16.useCallback)(async (pack, q) => {
    const mine = seq.current + 1;
    seq.current = mine;
    setLoading(true);
    setError("");
    try {
      const res = await fetchMaterialCollections({ pack, query: q, limit: 100, offset: 0 });
      if (seq.current !== mine) return;
      setCollections(res.items);
      setCollectionsTotal(res.total);
    } catch (err) {
      if (seq.current !== mine) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq.current === mine) setLoading(false);
    }
  }, []);
  (0, import_react16.useEffect)(() => {
    if (!visible) return void 0;
    let alive = true;
    void refreshPacks().then((list) => {
      if (!alive) return;
      const valid = activePack === "all" || list.some((p) => p.id === activePack);
      const targetPack = valid ? activePack : "all";
      if (targetPack !== activePack) setActivePack(targetPack);
      if (viewMode === "collections") void loadCollections(targetPack, query);
      else void loadEntries({ pack: targetPack, q: query, role, category, subcategory, safe: onlySafe });
    }).catch((err) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      alive = false;
      if (timer.current !== null) clearTimeout(timer.current);
      seq.current += 1;
    };
  }, [visible]);
  const triggerLoad = (0, import_react16.useCallback)((next) => {
    const p = next.pack ?? activePack;
    const m = next.mode ?? viewMode;
    const q = next.q ?? query;
    const r = next.role ?? role;
    const c = next.category ?? category;
    const sc = next.subcategory ?? subcategory;
    const s = next.safe ?? onlySafe;
    if (timer.current !== null) clearTimeout(timer.current);
    seq.current += 1;
    autoFill.current = -1;
    const run = () => {
      if (m === "collections") void loadCollections(p, q);
      else void loadEntries({ pack: p, q, role: r, category: c, subcategory: sc, safe: s });
    };
    if (next.immediate === true) run();
    else timer.current = setTimeout(run, DEBOUNCE_MS2);
  }, [activePack, viewMode, query, role, category, subcategory, onlySafe, loadCollections, loadEntries]);
  const selectPack = (packId) => {
    selectPackState(packId);
    triggerLoad({ pack: packId, mode: "entries", role: "", category: "", subcategory: "", immediate: true });
  };
  const toggleSafe = (checked) => {
    setOnlySafe(checked);
    writePref("materials.onlySafe", checked);
    triggerLoad({ safe: checked, immediate: true });
  };
  const onScroll = () => {
    if (viewMode !== "entries") return;
    const el = scroller.current;
    if (el === null) return;
    const state = live.current;
    if (shouldLoadMore({
      scrollTop: el.scrollTop,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      loading: state.loading,
      shown: state.shown,
      total: state.total,
      busyAt: state.busyAt,
      now: Date.now()
    })) {
      live.current.busyAt = Date.now();
      void loadEntries({ pack: activePack, q: query, role, category, subcategory, safe: onlySafe, append: true });
    }
  };
  (0, import_react16.useEffect)(() => {
    if (!visible || viewMode !== "entries") return;
    const el = scroller.current;
    if (el === null) return;
    if (shouldAutoFill({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      loading,
      shown: items.length,
      total,
      lastFilledShown: autoFill.current
    })) {
      autoFill.current = items.length;
      void loadEntries({ pack: activePack, q: query, role, category, subcategory, safe: onlySafe, append: true });
    }
  }, [visible, viewMode, loading, items.length, total, activePack, query, role, category, subcategory, onlySafe, loadEntries]);
  const handleCopyPrompt = async (item) => {
    const text = item.prompt ?? item.en ?? item.name;
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${t("materialsCopiedPrompt")}${text.slice(0, 80)}`);
    } catch {
      setNotice(text);
    }
  };
  const handleSendPromptText = async (text) => {
    const trimmed = text.trim();
    if (trimmed === "") return;
    const ok = await sendTextToComposer(trimmed, { goToConversation });
    if (ok) setNotice(t("materialsSentPrompt"));
    else setError(t("materialsSendPromptFailed"));
  };
  const handleOpenRef = async (ref) => {
    const local = itemsRef.current.find((it) => it.ref === ref);
    if (local !== void 0) {
      setDetailItem(local);
      return;
    }
    setBusy(ref);
    setError("");
    try {
      const entry = await fetchMaterialEntry(ref);
      setDetailItem(entry);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };
  const handleAddToChat = async (item, slotArg) => {
    const media = (slotArg !== void 0 && slotArg !== "" ? item.media.find((m) => m.slot === slotArg) : void 0) ?? item.media[0];
    if (media === void 0) return;
    setBusy(item.ref);
    setError("");
    try {
      const url = materialMediaUrl(item, media, "full");
      if (media.crop !== void 0) {
        const { blob } = await cropImageUrlToPng(url, media.crop);
        await addImageToConversation(blob, `${item.id}_${media.slot}.png`, { goToConversation });
      } else {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`\u56FE\u7247\u8BFB\u53D6\u5931\u8D25\uFF1AHTTP ${res.status}`);
        const blob = await res.blob();
        await addImageToConversation(blob, `${item.id}_${media.slot}.png`, { goToConversation });
      }
      setNotice(t("added"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };
  const handleMaterialize = async (item, slotArg) => {
    const media = (slotArg !== void 0 && slotArg !== "" ? item.media.find((m) => m.slot === slotArg) : void 0) ?? item.media[0];
    if (media === void 0) return;
    setBusy(item.ref);
    setError("");
    try {
      let croppedDataUrl;
      if (media.crop !== void 0) {
        try {
          const url = materialMediaUrl(item, media, "full");
          const { dataUrl } = await cropImageUrlToPng(url, media.crop);
          croppedDataUrl = dataUrl;
        } catch {
        }
      }
      const res = await materializeMaterial({
        ref: item.ref,
        slot: media.slot,
        size: "full",
        ...croppedDataUrl === void 0 ? {} : { croppedDataUrl }
      });
      setNotice(`${t("materialsFetched")}${res.file}${res.note === void 0 ? "" : `\uFF08${res.note}\uFF09`}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };
  const handleCollect = async (item, slotArg) => {
    const media = (slotArg !== void 0 && slotArg !== "" ? item.media.find((m) => m.slot === slotArg) : void 0) ?? item.media[0];
    setBusy(item.ref);
    setError("");
    try {
      const pendingImages = [];
      if (media !== void 0) {
        const url = materialMediaUrl(item, media, "full");
        const dataUrl = media.crop !== void 0 ? (await cropImageUrlToPng(url, media.crop)).dataUrl : await fetchUrlAsDataUrl(url);
        pendingImages.push({ slot: "main", label: media.label || "\u4E3B\u56FE", dataUrl });
      }
      setEditorInitial({
        name: item.name,
        ...item.en === void 0 ? {} : { en: item.en },
        role: item.role,
        category: item.taxonomy.join(" / "),
        tags: item.tags,
        ...item.prompt === void 0 ? {} : { prompt: item.prompt },
        ...item.description === void 0 ? {} : { description: item.description },
        adult: item.adult === true,
        pendingImages
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };
  const handleCollectAll = async (item) => {
    setBusy(item.ref);
    setError("");
    try {
      const pendingImages = [];
      for (let i = 0; i < item.media.length; i += 1) {
        const media = item.media[i];
        const url = materialMediaUrl(item, media, "full");
        const dataUrl = media.crop !== void 0 ? (await cropImageUrlToPng(url, media.crop)).dataUrl : await fetchUrlAsDataUrl(url);
        pendingImages.push({
          slot: media.slot || `slot_${i + 1}`,
          label: media.label || media.slot || `\u89C6\u56FE ${i + 1}`,
          dataUrl
        });
      }
      setEditorInitial({
        name: item.name,
        ...item.en === void 0 ? {} : { en: item.en },
        role: item.role,
        category: item.taxonomy.join(" / "),
        tags: item.tags,
        ...item.prompt === void 0 ? {} : { prompt: item.prompt },
        ...item.description === void 0 ? {} : { description: item.description },
        adult: item.adult === true,
        pendingImages
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };
  const handleEdit = (item) => {
    setDetailItem(null);
    setEditorInitial({
      editId: item.id,
      name: item.name,
      ...item.en === void 0 ? {} : { en: item.en },
      role: item.role,
      category: item.taxonomy.join(" / "),
      tags: item.tags,
      ...item.prompt === void 0 ? {} : { prompt: item.prompt },
      ...item.negativePrompt === void 0 ? {} : { negativePrompt: item.negativePrompt },
      ...item.description === void 0 ? {} : { description: item.description },
      adult: item.adult === true,
      existingMedia: item.media.map((m) => ({ slot: m.slot, label: m.label, ref: item.ref }))
    });
  };
  const confirmDeleteAction = async () => {
    const target = pendingDelete;
    if (target === null) return;
    setPendingDelete(null);
    setBusy(target.id);
    setError("");
    try {
      if (target.kind === "entry") {
        await deletePersonalMaterial(target.id);
        if (detailItem?.id === target.id && detailItem.packId === "personal") setDetailItem(null);
        setNotice(`${t("materialsDeleted")}${target.name}`);
      } else {
        await deletePersonalCollection(target.id);
        setNotice(`${t("materialsColDeleted")}${target.name}`);
      }
      await refreshPacks();
      triggerLoad({ immediate: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };
  const handleImportFile = async (files) => {
    const file = files?.[0];
    if (file === void 0) return;
    setError("");
    try {
      const res = await importPersonalMaterials(file);
      setNotice(
        t("materialsImported").replace("{added}", String(res.added)).replace("{skipped}", String(res.skipped)).replace("{renamed}", String(res.renamed)).replace("{cols}", String(res.collectionsAdded))
      );
      await refreshPacks();
      triggerLoad({ immediate: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const handleSaveCollection = async (col) => {
    try {
      await savePersonalCollection({
        name: col.name,
        ...col.description === void 0 ? {} : { description: col.description },
        ...col.palette === void 0 ? {} : { palette: col.palette },
        refs: col.refs,
        ...col.prompt === void 0 ? {} : { prompt: col.prompt }
      });
      setNotice(`${t("materialsColSaved")}${col.name}`);
      await refreshPacks();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "cma-root", ref: scroller, onScroll, children: [
    /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      MaterialFilterBar,
      {
        t,
        packs,
        activePack,
        viewMode,
        query,
        role,
        category,
        subcategory,
        onlySafe,
        total,
        packCounts,
        currentFacets,
        currentFacetNode,
        subCategories,
        hasCollections,
        onSelectPack: selectPack,
        onQueryChange: (v) => {
          setQuery(v);
          triggerLoad({ q: v });
        },
        onToggleSafe: toggleSafe,
        onToggleViewMode: (next) => {
          setViewMode(next);
          triggerLoad({ mode: next, immediate: true });
        },
        onOpenNewEntry: () => setEditorInitial({ role: "character" }),
        onOpenNewCollection: () => setColEditorOpen(true),
        onImportFiles: (files) => {
          void handleImportFile(files);
        },
        onSelectRole: (r) => {
          setRole(r);
          triggerLoad({ role: r, immediate: true });
        },
        onSelectCategory: (cat) => {
          setCategory(cat);
          setSubcategory("");
          triggerLoad({ category: cat, subcategory: "", immediate: true });
        },
        onSelectSubcategory: (sub) => {
          setSubcategory(sub);
          triggerLoad({ subcategory: sub, immediate: true });
        }
      }
    ),
    notice !== "" ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "cma-notice", children: notice }) : null,
    error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "cma-err", children: error }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "cma-status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { children: t("materialsStatus").replace("{total}", String(viewMode === "collections" ? collectionsTotal : total)) }),
      currentPackMeta?.attribution !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { children: currentPackMeta.attribution }) : null
    ] }),
    viewMode === "collections" ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      CollectionGrid,
      {
        t,
        collections,
        loading,
        busy,
        onOpenRef: handleOpenRef,
        onSendPrompt: handleSendPromptText,
        onSaveCollection: handleSaveCollection,
        onRequestDelete: (col) => setPendingDelete({ kind: "collection", id: col.id, name: col.name }),
        onNotice: setNotice
      }
    ) : items.length === 0 && !loading ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "cma-empty", children: activePack === "personal" && query === "" ? t("materialsPersonalEmpty") : t("materialsEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "cma-grid", children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      MaterialCard,
      {
        item,
        t,
        busy,
        showPackBadge: activePack === "all",
        onOpen: setDetailItem,
        onCopyPrompt: (it) => {
          void handleCopyPrompt(it);
        },
        onSendPrompt: (it) => {
          void handleSendPromptText(it.prompt ?? it.en ?? "");
        },
        onAddToChat: (it) => {
          void handleAddToChat(it);
        },
        onMaterialize: (it) => {
          void handleMaterialize(it);
        },
        onCollect: (it) => {
          void handleCollect(it);
        },
        ...item.packId === "personal" ? {
          onEdit: handleEdit,
          onDelete: (it) => setPendingDelete({ kind: "entry", id: it.id, name: it.name })
        } : {}
      },
      item.ref
    )) }),
    loading ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "cma-more", children: t("materialsLoading") }) : null,
    currentPackMeta?.license !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "cma-footer", children: `${currentPackMeta.name} \xB7 ${currentPackMeta.license}` }) : null,
    detailItem !== null ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      MaterialDetail,
      {
        item: detailItem,
        t,
        busy,
        disableEsc: editorInitial !== null || pendingDelete !== null || colEditorOpen,
        onClose: () => setDetailItem(null),
        onCopyPrompt: (it) => {
          void handleCopyPrompt(it);
        },
        onSendPrompt: (it) => {
          void handleSendPromptText(it.prompt ?? it.en ?? "");
        },
        onAddToChat: (it, slot) => {
          void handleAddToChat(it, slot);
        },
        onMaterialize: (it, slot) => {
          void handleMaterialize(it, slot);
        },
        onCollect: (it, slot) => {
          void handleCollect(it, slot);
        },
        onCollectAll: (it) => {
          void handleCollectAll(it);
        },
        ...detailItem.packId === "personal" ? {
          onEdit: handleEdit,
          onDelete: (it) => setPendingDelete({ kind: "entry", id: it.id, name: it.name })
        } : {}
      }
    ) : null,
    editorInitial !== null ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      PersonalEditor,
      {
        t,
        initial: editorInitial,
        onClose: () => setEditorInitial(null),
        onSaved: (saved) => {
          setEditorInitial(null);
          setNotice(`${t("savedAsMaterial")}${saved.name}`);
          void refreshPacks().then(() => {
            if (activePack === "personal" || activePack === "all") triggerLoad({ immediate: true });
          });
        }
      }
    ) : null,
    colEditorOpen ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      CollectionEditorModal,
      {
        t,
        onClose: () => setColEditorOpen(false),
        onError: setError,
        onSaved: (savedName) => {
          setNotice(`${t("materialsColSaved")}${savedName}`);
          setColEditorOpen(false);
          void refreshPacks().then(() => triggerLoad({ mode: "collections", immediate: true }));
        }
      }
    ) : null,
    pendingDelete !== null ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      DeleteConfirmModal,
      {
        t,
        target: pendingDelete,
        onCancel: () => setPendingDelete(null),
        onConfirm: confirmDeleteAction
      }
    ) : null
  ] });
}

// packages/dsh/src/components/panel-materials/client/styles.css
var styles_default4 = "/**\n * \u7EDF\u4E00\u300C\u7D20\u6750\u5E93\u300D\u9762\u677F\u6837\u5F0F\uFF08\u524D\u7F00 `cma-`\uFF09\u3002\n *\n * \u4E25\u683C\u4F7F\u7528\u5DE5\u4F5C\u53F0\u4E3B\u9898\u53D8\u91CF\uFF08`--w-*` / `--dsw-*`\uFF09\uFF0C\u6D45\u8272\u4E0E\u6DF1\u8272\u6A21\u5F0F\u81EA\u52A8\u9002\u914D\uFF1B\n * \u5F39\u5C42 `.cma-modal` \u7684 `z-index: 2700` \u9AD8\u4E8E\u76F8\u518C\u706F\u7BB1 `.cfa-lb`\uFF082600\uFF09\uFF0C\u786E\u4FDD\u4ECE\u706F\u7BB1\u70B9\u300C\u5B58\u4E3A\u7D20\u6750\u300D\u4E0D\u88AB\u76D6\u4F4F\u3002\n */\n.cma-root{height:100%;min-height:0;overflow:auto;padding:14px 20px;display:flex;flex-direction:column;gap:12px;background:var(--w-bg);color:var(--w-text)}\n.cma-bar{position:sticky;top:-14px;z-index:10;margin:0 -20px;padding:12px 20px 10px;background:var(--w-bg);border-bottom:1px solid var(--w-line);display:flex;flex-direction:column;gap:8px}\n.cma-packs{display:flex;align-items:center;gap:6px;flex-wrap:wrap}\n.cma-pack-btn{appearance:none;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-muted);border-radius:999px;padding:4px 11px;font-size:.84em;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all .12s ease}\n.cma-pack-btn:hover{color:var(--w-text);border-color:var(--w-muted)}\n.cma-pack-btn.on{background:color-mix(in srgb,var(--w-accent) 14%,transparent);border-color:var(--w-accent);color:var(--w-text);font-weight:500}\n.cma-pack-btn.dim{opacity:.45}\n.cma-pack-cnt{font-size:.82em;opacity:.75;font-variant-numeric:tabular-nums}\n.cma-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.cma-search{flex:1;min-width:180px;height:34px;border-radius:8px;border:1px solid var(--w-line);background:var(--w-surface);color:var(--w-text);padding:0 10px;font-size:.9em}\n.cma-search:focus{outline:none;border-color:var(--w-accent);background:var(--w-bg)}\n.cma-facets{display:flex;align-items:center;gap:6px;flex-wrap:wrap}\n.cma-chip{appearance:none;border:1px solid var(--w-line);background:transparent;color:var(--w-muted);border-radius:7px;padding:3px 9px;font-size:.8em;cursor:pointer;transition:all .12s ease}\n.cma-chip:hover{background:var(--w-surface);color:var(--w-text)}\n.cma-chip.on{border-color:var(--w-accent);color:var(--w-text);background:color-mix(in srgb,var(--w-accent) 12%,transparent)}\n.cma-check{display:inline-flex;align-items:center;gap:6px;font-size:.84em;color:var(--w-muted);cursor:pointer;user-select:none}\n.cma-status{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:.82em;color:var(--w-muted)}\n.cma-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(196px,1fr));gap:12px}\n.cma-card{border:1px solid var(--w-line);border-radius:11px;background:var(--w-surface);overflow:hidden;display:flex;flex-direction:column;transition:border-color .12s ease}\n.cma-card:hover{border-color:color-mix(in srgb,var(--w-accent) 55%,var(--w-line))}\n.cma-thumb{position:relative;aspect-ratio:1/1;background:var(--w-sunken);overflow:hidden;cursor:pointer;display:grid;place-items:center}\n.cma-thumb img{width:100%;height:100%;object-fit:contain;display:block}\n.cma-crop-box{display:block;max-width:100%;max-height:100%}\n.cma-prompt-card{padding:12px;width:100%;height:100%;display:flex;flex-direction:column;gap:8px;align-items:flex-start;justify-content:flex-start;text-align:left;background:var(--w-surface)}\n.cma-prompt-card-tag{font-size:.75em;padding:2px 7px;border-radius:999px;background:color-mix(in srgb,var(--w-accent) 15%,transparent);color:var(--w-text)}\n.cma-prompt-card-text{margin:0;font-size:.82em;line-height:1.45;color:var(--w-muted);display:-webkit-box;-webkit-line-clamp:6;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}\n.cma-img-fail{font-size:.8em;color:var(--w-muted);padding:12px;text-align:center}\n.cma-badges{position:absolute;left:6px;top:6px;right:6px;display:flex;gap:4px;flex-wrap:wrap;pointer-events:none}\n.cma-badge{font-size:.72em;padding:2px 6px;border-radius:5px;background:var(--dsw-alias-bg-overlay,rgba(20,22,26,.72));color:var(--dsw-alias-label-primary,#fff);border:1px solid var(--w-line)}\n.cma-badge-adult{border-color:var(--w-danger);color:var(--w-danger)}\n.cma-card-body{padding:8px 10px 6px;display:flex;flex-direction:column;gap:2px;flex:1;min-height:0}\n.cma-card-title{font-size:.88em;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}\n.cma-card-en{font-size:.78em;color:var(--w-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.cma-card-prompt{font-size:.75em;color:var(--w-muted);opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.cma-card-actions{padding:6px 8px 8px;display:flex;gap:5px;flex-wrap:wrap;border-top:1px solid color-mix(in srgb,var(--w-line) 65%,transparent)}\n.cma-btn{appearance:none;border:1px solid var(--w-line);background:var(--w-bg);color:var(--w-text);border-radius:6px;padding:3px 8px;font-size:.78em;cursor:pointer;transition:background-color .12s ease,border-color .12s ease}\n.cma-btn:hover{background:var(--w-sunken)}\n.cma-btn:disabled{opacity:.45;cursor:not-allowed}\n.cma-btn-primary{background:var(--w-accent);border-color:var(--w-accent);color:#fff}\n.cma-btn-primary:hover{opacity:.92;background:var(--w-accent);color:#fff}\n.cma-btn-danger{color:var(--w-danger);border-color:color-mix(in srgb,var(--w-danger) 45%,var(--w-line))}\n.cma-btn-danger:hover{background:color-mix(in srgb,var(--w-danger) 10%,var(--w-bg))}\n.cma-notice{padding:8px 12px;border-radius:8px;background:color-mix(in srgb,var(--w-accent) 12%,var(--w-surface));border:1px solid color-mix(in srgb,var(--w-accent) 40%,var(--w-line));font-size:.84em;word-break:break-all}\n.cma-err{padding:8px 12px;border-radius:8px;background:color-mix(in srgb,var(--w-danger) 10%,var(--w-surface));border:1px solid color-mix(in srgb,var(--w-danger) 45%,var(--w-line));color:var(--w-danger);font-size:.84em}\n.cma-empty{padding:32px 16px;text-align:center;color:var(--w-muted);font-size:.9em}\n.cma-more{padding:12px;text-align:center;color:var(--w-muted);font-size:.84em}\n.cma-footer{margin-top:auto;padding-top:10px;border-top:1px solid var(--w-line);font-size:.78em;color:var(--w-muted)}\n.cma-col-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}\n.cma-col-card{border:1px solid var(--w-line);border-radius:10px;background:var(--w-surface);padding:12px;display:flex;flex-direction:column;gap:6px}\n.cma-col-head{display:flex;align-items:center;justify-content:space-between;gap:8px}\n.cma-col-desc{font-size:.84em;color:var(--w-muted);margin:0}\n.cma-col-refs{display:flex;gap:4px;flex-wrap:wrap}\n.cma-ref-btn{appearance:none;cursor:pointer;font-family:inherit;transition:border-color .12s ease,background-color .12s ease}\n.cma-ref-btn:hover{border-color:var(--w-accent);background:color-mix(in srgb,var(--w-accent) 14%,transparent)}\n.cma-confirm-card{width:min(420px,100%);border-radius:12px;background:var(--w-bg);color:var(--w-text);border:1px solid var(--w-line);padding:16px;display:flex;flex-direction:column;gap:12px;box-shadow:0 16px 40px rgba(0,0,0,.35)}\n.cma-confirm-body{margin:0;font-size:.9em;line-height:1.5;color:var(--w-muted)}\n/* \u2500\u2500 \u5F39\u5C42\uFF1Az-index 2700 \u5FC5\u987B\u9AD8\u4E8E\u76F8\u518C\u706F\u7BB1 .cfa-lb\uFF082600\uFF09 \u2500\u2500 */\n.cma-modal{position:fixed;inset:0;z-index:2700;background:rgba(0,0,0,.55);display:grid;place-items:center;padding:20px}\n.cma-modal-card{width:min(640px,100%);max-height:90vh;overflow:auto;border-radius:12px;background:var(--w-bg);color:var(--w-text);border:1px solid var(--w-line);padding:16px;display:flex;flex-direction:column;gap:12px;box-shadow:0 16px 40px rgba(0,0,0,.35)}\n.cma-detail-card{width:min(860px,100%);max-height:90vh;overflow:auto;border-radius:12px;background:var(--w-bg);color:var(--w-text);border:1px solid var(--w-line);padding:16px;display:flex;flex-direction:column;gap:12px;box-shadow:0 16px 40px rgba(0,0,0,.35)}\n.cma-modal-head{display:flex;align-items:center;justify-content:space-between;gap:10px}\n.cma-modal-foot{display:flex;justify-content:flex-end;gap:8px;padding-top:6px;border-top:1px solid var(--w-line)}\n.cma-detail-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.cma-detail-body{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:16px;align-items:start}\n.cma-detail-stage{display:flex;flex-direction:column;gap:8px;background:var(--w-sunken);border-radius:10px;padding:10px}\n.cma-detail-crop-wrap{width:100%;aspect-ratio:1/1;max-height:58vh;display:grid;place-items:center;overflow:hidden;border-radius:6px}\n.cma-detail-crop{border-radius:6px;display:block;max-width:100%;max-height:100%}\n.cma-detail-img{width:100%;max-height:58vh;object-fit:contain;border-radius:6px;display:block}\n.cma-detail-stage-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}\n.cma-slot-tabs{display:flex;gap:5px;flex-wrap:wrap}\n.cma-detail-info{display:flex;flex-direction:column;gap:10px;min-width:0}\n.cma-detail-kv{display:flex;flex-direction:column;gap:3px;font-size:.88em}\n.cma-detail-k{font-size:.82em;color:var(--w-muted)}\n.cma-detail-text{margin:0;line-height:1.55}\n.cma-detail-prompt{margin:0;padding:8px 10px;border-radius:8px;background:var(--w-surface);border:1px solid var(--w-line);font-family:inherit;font-size:.84em;white-space:pre-wrap;word-break:break-word;max-height:160px;overflow:auto}\n.cma-detail-tags{display:flex;gap:5px;flex-wrap:wrap}\n.cma-detail-actions{display:flex;gap:8px;flex-wrap:wrap;padding-top:4px}\n.cma-form{display:flex;flex-direction:column;gap:10px}\n.cma-form-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}\n.cma-field{display:flex;flex-direction:column;gap:4px;font-size:.86em}\n.cma-input,.cma-select,.cma-textarea{border:1px solid var(--w-line);border-radius:8px;background:var(--w-surface);color:var(--w-text);padding:7px 9px;font-size:.94em}\n.cma-input-sm{padding:4px 7px;font-size:.84em}\n.cma-textarea{resize:vertical;line-height:1.5}\n.cma-media-head{display:flex;align-items:center;justify-content:space-between;gap:8px}\n.cma-media-list{display:flex;flex-direction:column;gap:8px}\n.cma-media-item{display:flex;align-items:center;gap:10px;padding:6px;border:1px solid var(--w-line);border-radius:8px;background:var(--w-surface)}\n.cma-media-thumb{width:54px;height:54px;object-fit:cover;border-radius:6px;flex-shrink:0;background:var(--w-sunken)}\n.cma-media-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:1;min-width:0}\n.cma-muted{font-size:.82em;color:var(--w-muted)}\n@container (max-width:640px){.cma-detail-body{grid-template-columns:1fr}.cma-form-row{grid-template-columns:1fr}}\n";

// packages/dsh/src/components/panel-gallery/client/Card.tsx
var import_react17 = require("react");

// packages/dsh/src/client/format.ts
function metaLine(item) {
  const parts = [];
  if (item.width !== void 0 && item.height !== void 0 && item.width > 0 && item.height > 0) {
    parts.push(`${item.width}\xD7${item.height}`);
  }
  if (typeof item.seed === "number") parts.push(`seed ${item.seed}`);
  if (typeof item.checkpoint === "string" && item.checkpoint !== "") parts.push(item.checkpoint);
  if (parts.length === 0) parts.push(item.name);
  return parts.join(" \xB7 ");
}
function planPage(baseItems, batch, offset, total) {
  const seen = new Set(baseItems.map((entry) => entry.path));
  const appended = [];
  for (const entry of batch) {
    if (seen.has(entry.path)) continue;
    seen.add(entry.path);
    appended.push(entry);
  }
  return {
    items: [...baseItems, ...appended],
    more: appended.length > 0 && offset + batch.length < total
  };
}

// packages/dsh/src/components/panel-gallery/client/Card.tsx
var import_jsx_runtime20 = require("react/jsx-runtime");
function Card({ item, t, selecting, selected, onToggle, onOpen, onAction }) {
  const act = (kind) => (event) => {
    event.stopPropagation();
    event.preventDefault();
    onAction(kind, item);
  };
  const dupCount = typeof item.duplicateCount === "number" ? item.duplicateCount : 0;
  const isImage = (item.kind ?? "image") === "image";
  const [mediaBroken, setMediaBroken] = (0, import_react17.useState)(false);
  return /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(
    "figure",
    {
      className: `cfa-card${selecting ? " cfa-selectable" : ""}${selecting && selected ? " selected" : ""}`,
      onClick: () => selecting ? onToggle(item) : onOpen(item),
      title: item.prompt !== void 0 && item.prompt !== "" ? item.prompt : item.name,
      children: [
        item.kind === "video" && mediaBroken === false ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
          "video",
          {
            className: "cfa-thumb",
            src: fileUrl(item.path),
            muted: true,
            preload: "metadata",
            playsInline: true,
            onError: () => setMediaBroken(true)
          }
        ) : item.kind === "video" || item.kind === "audio" ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "cfa-thumb cfa-thumb-audio", title: item.name, "aria-label": item.name, children: item.kind === "video" ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "cfa-thumb-broken", children: t("mediaUnsupported") }) : "\u266A" }) : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
          "img",
          {
            className: "cfa-thumb",
            src: fileUrl(item.path, true),
            alt: item.name,
            loading: "lazy",
            decoding: "async",
            draggable: false
          }
        ),
        selecting ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: `cfa-pick${selected ? " on" : ""}`, "aria-hidden": "true", children: selected ? "\u2713" : "" }) : null,
        !selecting && dupCount > 1 ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "cfa-dup", title: t("duplicateBadge").replace("{n}", String(dupCount)), children: `\xD7${dupCount}` }) : null,
        selecting ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "cfa-actions", children: [
          isImage ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("button", { type: "button", className: "cfa-btn", title: t("copyImage"), "aria-label": t("copyImage"), onClick: act("copyImage"), children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Icon, { name: "copy", size: 15 }) }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("button", { type: "button", className: "cfa-btn", title: t("copyPrompt"), "aria-label": t("copyPrompt"), onClick: act("copyPrompt"), children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Icon, { name: "text", size: 15 }) }),
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("button", { type: "button", className: "cfa-btn", title: t("exportWorkflow"), "aria-label": t("exportWorkflow"), onClick: act("exportWorkflow"), children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Icon, { name: "download", size: 15 }) }),
          isImage ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("button", { type: "button", className: "cfa-btn", title: t("addToChat"), "aria-label": t("addToChat"), onClick: act("addToChat"), children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Icon, { name: "chat", size: 15 }) }) : null,
          isImage ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("button", { type: "button", className: "cfa-btn", title: t("useAsInput"), "aria-label": t("useAsInput"), onClick: act("useAsInput"), children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Icon, { name: "image", size: 15 }) }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("button", { type: "button", className: "cfa-btn cfa-danger", title: t("remove"), "aria-label": t("remove"), onClick: act("remove"), children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Icon, { name: "trash", size: 15 }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("figcaption", { className: "cfa-cap", children: [
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "cfa-prompt", children: item.prompt !== void 0 && item.prompt !== "" ? item.prompt : item.name }),
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "cfa-meta", children: metaLine(item) })
        ] })
      ]
    }
  );
}

// packages/dsh/src/components/panel-gallery/client/Confirm.tsx
var import_react18 = require("react");
var import_jsx_runtime21 = require("react/jsx-runtime");
function useEscClose(busy, onCancel) {
  (0, import_react18.useEffect)(() => {
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) onCancel();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [busy, onCancel]);
}
function ConfirmRemove(props) {
  const { item, t, busy, onCancel, onConfirm } = props;
  useEscClose(busy, onCancel);
  const dupCount = typeof item.duplicateCount === "number" ? item.duplicateCount : 0;
  const copyCount = dupCount > 1 ? Math.min((item.duplicates ?? []).length, dupCount - 1) : 0;
  return /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("div", { className: "cfa-modal", onClick: busy ? void 0 : onCancel, children: /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { className: "cfa-modal-card", onClick: (event) => event.stopPropagation(), children: [
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("div", { className: "cfa-modal-title", children: t("removeTitle") }),
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("p", { className: "cfa-modal-body", children: t("removeBody") }),
    copyCount > 0 ? /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("p", { className: "cfa-modal-body", children: t("duplicateHint").replace("{n}", String(copyCount)) }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("div", { className: "cfa-modal-name", children: item.name }),
    /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { className: "cfa-modal-actions", children: [
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("button", { type: "button", className: "cfa-chip", onClick: onCancel, disabled: busy, children: t("cancel") }),
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("button", { type: "button", className: "cfa-btn-solid-danger", onClick: () => onConfirm(), disabled: busy, children: t("removeConfirm") })
    ] })
  ] }) });
}
function ConfirmBulkRemove(props) {
  const { count, t, busy, onCancel, onConfirm } = props;
  useEscClose(busy, onCancel);
  return /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("div", { className: "cfa-modal", onClick: busy ? void 0 : onCancel, children: /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { className: "cfa-modal-card", onClick: (event) => event.stopPropagation(), children: [
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("div", { className: "cfa-modal-title", children: t("bulkRemoveTitle").replace("{n}", String(count)) }),
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("p", { className: "cfa-modal-body", children: t("bulkRemoveBody") }),
    /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { className: "cfa-modal-actions", children: [
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("button", { type: "button", className: "cfa-chip", onClick: onCancel, disabled: busy, children: t("cancel") }),
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("button", { type: "button", className: "cfa-btn-solid-danger", onClick: () => onConfirm(), disabled: busy, children: t("removeConfirm") })
    ] })
  ] }) });
}

// packages/dsh/src/components/panel-gallery/client/Gallery.tsx
var import_react25 = require("react");

// packages/dsh/src/client/actions.ts
async function copyPrompt(item, t) {
  let prompt = item.prompt;
  if (prompt === void 0 || prompt === "" || item.promptClipped === true) {
    try {
      const data = await apiJson("/meta", { path: item.path });
      const meta = data.meta !== null && typeof data.meta === "object" ? data.meta : null;
      if (typeof meta?.prompt === "string" && meta.prompt !== "") prompt = meta.prompt;
    } catch {
    }
  }
  if (prompt === void 0 || prompt === "") throw new Error(t("noPrompt"));
  await copyTextToClipboard(prompt);
  return t("copiedPrompt");
}
async function exportWorkflow(item, t) {
  const res = await fetch(`${API}/workflow?path=${encodeURIComponent(item.path)}`);
  if (!res.ok) {
    let message = `\u5BFC\u51FA\u5931\u8D25\uFF1AHTTP ${res.status}`;
    try {
      const data = await res.json();
      const bag = data !== null && typeof data === "object" ? data : null;
      if (typeof bag?.message === "string") message = bag.message;
    } catch {
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const base = item.name.replace(/\.[^.]+$/, "");
  const filename = `${base}.workflow.json`;
  download(blob, filename);
  return `${t("exported")} ${filename}`;
}
async function runAction(kind, item, t, handlers) {
  if (kind === "copyImage") {
    await copyImageToClipboard(item.path);
    return t("copiedImage");
  }
  if (kind === "copyPrompt") return await copyPrompt(item, t);
  if (kind === "exportWorkflow") return await exportWorkflow(item, t);
  if (kind === "describe") {
    await describeImage(item, handlers);
    return t("describeQueued");
  }
  await addToConversation(item, handlers);
  return t("added");
}

// packages/dsh/src/components/panel-gallery/client/hooks/useGalleryData.ts
var import_react19 = require("react");

// packages/dsh/src/client/types.ts
var PAGE3 = 60;

// packages/dsh/src/components/panel-gallery/client/hooks/useGalleryData.ts
function useGalleryData(options) {
  const { visible, root, query, includeBare, mergeDuplicates, workflow = "", checkpoint = "", aspect = "" } = options;
  const [items, setItems] = (0, import_react19.useState)([]);
  const [total, setTotal] = (0, import_react19.useState)(0);
  const [truncated, setTruncated] = (0, import_react19.useState)(false);
  const [loading, setLoading] = (0, import_react19.useState)(true);
  const [loadingMore, setLoadingMore] = (0, import_react19.useState)(false);
  const [hasMore, setHasMore] = (0, import_react19.useState)(false);
  const [notice, setNotice] = (0, import_react19.useState)(null);
  const [roots, setRoots] = (0, import_react19.useState)([]);
  const itemsRef = (0, import_react19.useRef)([]);
  const hasMoreRef = (0, import_react19.useRef)(false);
  const inFlightRef = (0, import_react19.useRef)(false);
  const requestRef = (0, import_react19.useRef)(0);
  const scrollRef = (0, import_react19.useRef)(null);
  const loadRef = (0, import_react19.useRef)(null);
  const observerRef = (0, import_react19.useRef)(null);
  const prevTextRef = (0, import_react19.useRef)({ query, checkpoint });
  const load = (0, import_react19.useCallback)(async (reset, force = false) => {
    if (!reset && inFlightRef.current) return;
    const token = ++requestRef.current;
    inFlightRef.current = true;
    if (reset) setLoading(true);
    else setLoadingMore(true);
    try {
      const offset = reset ? 0 : itemsRef.current.length;
      const params = {
        offset: String(offset),
        limit: String(PAGE3),
        all: includeBare ? "1" : "0",
        dedupe: mergeDuplicates ? "1" : "0"
      };
      if (root !== "all") params.root = root;
      if (query.trim() !== "") params.q = query.trim();
      if (workflow !== "") params.workflow = workflow;
      if (checkpoint !== "") params.checkpoint = checkpoint;
      if (aspect !== "") params.aspect = aspect;
      if (force) params.refresh = "1";
      const data = await apiJson("/items", params);
      if (token !== requestRef.current) return;
      const batch = Array.isArray(data.items) ? data.items : [];
      const totalValue = typeof data.total === "number" ? data.total : 0;
      const base = reset ? [] : itemsRef.current;
      const planned = planPage(base, batch, offset, totalValue);
      itemsRef.current = planned.items;
      setItems(planned.items);
      setTotal(totalValue);
      setTruncated(data.truncated === true);
      hasMoreRef.current = planned.more;
      setHasMore(planned.more);
    } catch (error) {
      if (token === requestRef.current) {
        hasMoreRef.current = false;
        setHasMore(false);
        setNotice({ kind: "err", text: error instanceof Error ? error.message : String(error) });
      }
    } finally {
      if (token === requestRef.current) {
        inFlightRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [root, query, includeBare, mergeDuplicates, workflow, checkpoint, aspect]);
  loadRef.current = load;
  const sentinelRef = (0, import_react19.useCallback)((node) => {
    if (observerRef.current !== null) {
      observerRef.current.disconnect();
      observerRef.current = null;
    }
    if (node === null || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      if (inFlightRef.current || !hasMoreRef.current) return;
      if (typeof loadRef.current === "function") loadRef.current(false);
    }, { root: scrollRef.current, rootMargin: "180px" });
    observer.observe(node);
    observerRef.current = observer;
  }, []);
  (0, import_react19.useEffect)(() => {
    if (!visible) return void 0;
    let alive = true;
    apiJson("/roots").then((data) => {
      if (alive) setRoots(Array.isArray(data.roots) ? data.roots : []);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [visible]);
  (0, import_react19.useEffect)(() => {
    const prev = prevTextRef.current;
    const textChanged = prev.query !== query || prev.checkpoint !== checkpoint;
    prevTextRef.current = { query, checkpoint };
    if (!visible) return void 0;
    const delay = textChanged ? 240 : 0;
    const timer = setTimeout(() => {
      void load(true);
    }, delay);
    return () => clearTimeout(timer);
  }, [visible, root, includeBare, query, workflow, checkpoint, aspect, load]);
  (0, import_react19.useEffect)(() => {
    if (notice === null) return void 0;
    const timer = setTimeout(() => setNotice(null), 2800);
    return () => clearTimeout(timer);
  }, [notice]);
  const dropItems = (0, import_react19.useCallback)((paths, totalDelta) => {
    const remaining = itemsRef.current.filter((entry) => !paths.has(entry.path));
    itemsRef.current = remaining;
    setItems(remaining);
    setTotal((value) => Math.max(0, value - totalDelta));
    if (hasMoreRef.current && typeof loadRef.current === "function") loadRef.current(false);
  }, []);
  return {
    items,
    itemsRef,
    total,
    truncated,
    loading,
    loadingMore,
    hasMore,
    hasMoreRef,
    notice,
    roots,
    scrollRef,
    sentinelRef,
    setNotice,
    reload: (reset, force = false) => {
      void load(reset, force);
    },
    dropItems
  };
}

// packages/core/src/gallery/nsfw.ts
var STRONG = [
  "nsfw",
  "explicit",
  "hentai",
  "r18",
  "rule34",
  "ahegao",
  "pussy",
  "pussies",
  "penis",
  "vagina",
  "areola",
  "genital",
  "semen",
  "sexual",
  "bdsm",
  "erotic",
  "nudity",
  "cameltoe",
  "oppai",
  // 中文：这几个词不会出现在正常描述里
  "\u8272\u60C5",
  "\u88F8\u4F53",
  "\u5B8C\u5168\u88F8\u9732",
  "\u5B8C\u6574\u88F8\u9732",
  "\u8D64\u88F8",
  "\u5168\u88F8",
  "\u534A\u88F8",
  "\u6027\u4EA4",
  "\u9732\u70B9"
];
var MEDIUM = [
  "nude",
  "naked",
  "topless",
  "breast",
  "nipple",
  "lingerie",
  "bondage",
  "underwear",
  "panty",
  "cleavage",
  "seductive",
  "lewd",
  "ecchi",
  "booty",
  "cum",
  "sex",
  // 「裸露」单独出现太常见（“肩头裸露”“背部裸露”都是正常穿着描述），
  // 363 张真实语料里它单命中会误伤 4 张 SFW 插画。降级后要配一个别的才判。
  "\u88F8\u9732",
  // 「乳房」是明确指向，配上「赤裸」就能接住兔女郎那类描述。
  "\u4E73\u623F"
];
var MEDIUM_THRESHOLD = 2;
function nsfwVerdictOf(item) {
  const text = [
    item.name ?? "",
    item.prompt ?? "",
    item.checkpoint ?? "",
    item.workflowId ?? ""
  ].join(" ").toLowerCase();
  if (text.trim() === "") return { nsfw: false, why: [] };
  const strong = STRONG.filter((word) => text.includes(word));
  if (strong.length > 0) return { nsfw: true, why: strong };
  const medium = MEDIUM.filter((word) => text.includes(word));
  if (medium.length >= MEDIUM_THRESHOLD) return { nsfw: true, why: medium };
  return { nsfw: false, why: medium };
}
function isNsfw(item) {
  return nsfwVerdictOf(item).nsfw;
}

// packages/dsh/src/components/panel-gallery/client/styles.css
var styles_default5 = '/**\n * \u9762\u677F\u6837\u5F0F\u3002\n *\n * \u4EE5\u5B57\u7B26\u4E32\u8FD4\u56DE\uFF0C\u7531\u6839\u7EC4\u4EF6\u5185\u8054\u6CE8\u5165\uFF08<style>{CSS}</style>\uFF09\u3002\n * \u7528\u5185\u8054\u800C\u4E0D\u662F\u5916\u90E8 CSS \u6587\u4EF6\uFF1A\u63D2\u4EF6\u4EA7\u7269\u662F\u5355\u6587\u4EF6\uFF0C\u7701\u6389\u4E00\u6B21\u8D44\u6E90\u52A0\u8F7D\u4E0E\u8DEF\u5F84\u89E3\u6790\u3002\n */\n\n.cfa-root{display:flex;flex-direction:column;height:100%;min-height:0;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:13px}\n.cfa-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);position:sticky;top:0;z-index:5;background:var(--dsw-alias-bg-base)}\n.cfa-head{display:flex;align-items:center;gap:8px;font-weight:600}\n.cfa-head svg{color:var(--dsw-alias-brand-primary)}\n.cfa-title{font-size:13.5px;letter-spacing:.01em}\n.cfa-count{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border-radius:999px;padding:1px 8px;min-width:10px;text-align:center}\n.cfa-tools{display:flex;align-items:center;gap:6px;margin-left:auto;flex-wrap:wrap}\n.cfa-search{display:flex;align-items:center;gap:6px;padding:4px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary)}\n.cfa-search:focus-within{border-color:var(--dsw-alias-brand-primary)}\n.cfa-search input{border:none;outline:none;background:transparent;color:var(--dsw-alias-label-primary);font-size:12.5px;width:150px;font-family:inherit}\n.cfa-search input::placeholder{color:var(--dsw-alias-label-secondary)}\n.cfa-select{appearance:none;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12.5px;padding:5px 9px;outline:none;max-width:180px;font-family:inherit}\n.cfa-select:focus{border-color:var(--dsw-alias-brand-primary)}\n.cfa-chip{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;padding:5px 9px;cursor:pointer;font-family:inherit}\n.cfa-chip:hover{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}\n.cfa-chip.on{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)}\n.cfa-btn{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0}\n.cfa-btn:hover,.cfa-btn:focus-visible{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);outline:none}\n.cfa-btn[disabled]{opacity:.45;cursor:default}\n.cfa-btn.cfa-danger:hover,.cfa-btn.cfa-danger:focus-visible{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}\n.cfa-body{flex:1;min-height:240px;overflow:auto;padding:14px 16px 28px;scrollbar-gutter:stable}\n.cfa-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(172px,1fr));gap:12px}\n.cfa-card{position:relative;margin:0;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);cursor:zoom-in;transition:transform .14s ease,box-shadow .14s ease,border-color .14s ease}\n.cfa-card:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(0,0,0,.16);border-color:var(--dsw-alias-border-l2)}\n.cfa-thumb{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;background:var(--dsw-alias-bg-layer-2)}\n.cfa-actions{position:absolute;top:6px;right:6px;display:flex;gap:4px;opacity:0;transform:translateY(-3px);transition:opacity .14s ease,transform .14s ease}\n.cfa-card:hover .cfa-actions,.cfa-card:focus-within .cfa-actions{opacity:1;transform:none}\n.cfa-actions .cfa-btn{width:27px;height:27px;color:#fff;border-color:rgba(255,255,255,.22);background:rgba(14,14,18,.62);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px)}\n.cfa-actions .cfa-btn:hover{background:var(--dsw-alias-brand-primary);border-color:transparent;color:#fff}\n.cfa-actions .cfa-btn.cfa-danger:hover{background:var(--dsw-alias-state-error-primary);border-color:transparent;color:#fff}\n.cfa-dup{position:absolute;left:6px;top:6px;z-index:2;pointer-events:none;padding:1px 7px;border-radius:999px;font-size:10.5px;line-height:1.5;color:#fff;background:rgba(14,14,18,.66);border:1px solid rgba(255,255,255,.22);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px)}\n.cfa-dup-list{max-height:132px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px}\n.cfa-selectable{cursor:pointer}\n.cfa-pick{position:absolute;left:6px;top:6px;z-index:3;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;border:1.5px solid rgba(255,255,255,.8);background:rgba(14,14,18,.5);color:#fff;font-size:12px;line-height:1;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}\n.cfa-pick.on{background:var(--dsw-alias-brand-primary);border-color:transparent}\n.cfa-card.selected{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 42%,transparent)}\n.cfa-bulk{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2500;display:flex;align-items:center;gap:6px;padding:8px 10px;border-radius:12px;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);box-shadow:0 14px 40px rgba(0,0,0,.34);flex-wrap:wrap;max-width:min(680px,92vw)}\n.cfa-bulk-count{font-size:12.5px;color:var(--dsw-alias-label-primary);padding:0 4px;white-space:nowrap}\n.cfa-bulk-gap{width:6px}\n.cfa-bulk .cfa-chip{display:inline-flex;align-items:center;gap:5px}\n.cfa-chip.cfa-bulk-danger{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent)}\n.cfa-chip.cfa-bulk-danger:hover{border-color:var(--dsw-alias-state-error-primary)}\n.cfa-chip[disabled]{opacity:.45;cursor:default}\n.cfa-cap{display:flex;flex-direction:column;gap:2px;padding:7px 9px 8px;background:var(--dsw-alias-bg-layer-1)}\n.cfa-prompt{font-size:11.5px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.cfa-meta{font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.cfa-hint,.cfa-empty{color:var(--dsw-alias-label-secondary);padding:48px 24px;text-align:center;line-height:1.7}\n.cfa-more{display:flex;justify-content:center;align-items:center;min-height:38px;padding:8px 0 4px}\n.cfa-notice{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:3000;max-width:min(560px,86vw);padding:8px 14px;border-radius:10px;font-size:12.5px;line-height:1.5;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);box-shadow:0 10px 30px rgba(0,0,0,.28);animation:cfa-in .16s ease}\n.cfa-notice.err{color:var(--dsw-alias-state-error-primary)}\n@keyframes cfa-in{from{opacity:0;transform:translate(-50%,6px)}to{opacity:1;transform:translate(-50%,0)}}\n.cfa-modal{position:fixed;inset:0;z-index:2900;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(8,8,11,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}\n.cfa-modal-card{width:340px;max-width:100%;display:flex;flex-direction:column;gap:10px;padding:16px 17px;border-radius:12px;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);box-shadow:0 20px 60px rgba(0,0,0,.4);color:var(--dsw-alias-label-primary)}\n.cfa-modal-title{font-size:13.5px;font-weight:600}\n.cfa-modal-body{margin:0;font-size:12.5px;line-height:1.65;color:var(--dsw-alias-label-secondary)}\n.cfa-modal-name{padding:7px 9px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);font-size:11.5px;word-break:break-all}\n.cfa-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}\n.cfa-btn-solid-danger{border:1px solid var(--dsw-alias-state-error-primary);background:var(--dsw-alias-state-error-primary);color:#fff;border-radius:8px;padding:5px 12px;font-size:12.5px;font-family:inherit;cursor:pointer}\n.cfa-btn-solid-danger:hover{filter:brightness(1.08)}\n.cfa-btn-solid-danger[disabled]{opacity:.5;cursor:default}\n.cfa-lb{position:fixed;inset:0;z-index:2600;display:flex;gap:16px;padding:20px;background:rgba(8,8,11,.76);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px)}\n.cfa-lb-stage{position:relative;overflow:hidden;flex:1;min-width:0;display:flex;align-items:center;justify-content:center}\n.cfa-lb-img{max-width:100%;max-height:calc(100vh - 40px);border-radius:10px;box-shadow:0 24px 70px rgba(0,0,0,.5);user-select:none;touch-action:none;will-change:transform}\n.cfa-lb-img.dragging{cursor:grabbing}\n.cfa-lb-nav{position:absolute;top:50%;transform:translateY(-50%);display:grid;place-items:center;width:40px;height:40px;padding:0;border-radius:50%;border:1px solid rgba(255,255,255,.24);background:rgba(14,14,18,.68);color:#fff;cursor:pointer;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);transition:background .12s ease}\n.cfa-lb-nav:hover{background:var(--dsw-alias-brand-primary);border-color:transparent;color:#fff}\n.cfa-lb-nav.prev{left:12px}\n.cfa-lb-nav.next{right:12px}\n.cfa-lb-count{position:absolute;top:10px;left:50%;transform:translateX(-50%);padding:2px 9px;border-radius:999px;font-size:11.5px;color:#fff;background:rgba(14,14,18,.6);border:1px solid rgba(255,255,255,.16);font-variant-numeric:tabular-nums}\n.cfa-lb-zoom{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;padding:4px 6px;border-radius:10px;background:rgba(14,14,18,.66);border:1px solid rgba(255,255,255,.18);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}\n.cfa-lb-zbtn{display:grid;place-items:center;width:24px;height:24px;border-radius:6px;border:none;background:transparent;color:#fff;cursor:pointer;padding:0}\n.cfa-lb-zbtn:hover{background:rgba(255,255,255,.14)}\n.cfa-lb-zvalue{min-width:50px;border:none;background:transparent;color:#fff;font-size:11.5px;cursor:pointer;font-variant-numeric:tabular-nums;font-family:inherit}\n.cfa-lb-side{width:344px;flex:none;display:flex;flex-direction:column;gap:12px;padding:14px 15px;border-radius:12px;overflow:auto;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary)}\n.cfa-lb-head{display:flex;align-items:center;gap:8px;justify-content:space-between}\n.cfa-lb-head strong{font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.cfa-lb-actions{display:flex;gap:6px;flex-wrap:wrap}\n.cfa-lb-actions .cfa-btn{width:auto;padding:0 10px;height:28px;display:flex;align-items:center;gap:5px;font-size:12px;font-family:inherit}\n.cfa-kv{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:0;font-size:12px}\n.cfa-kv dt{color:var(--dsw-alias-label-secondary);white-space:nowrap}\n.cfa-kv dd{margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.cfa-kv-k{font-size:11px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}\n.cfa-prompt-box{margin:0;padding:9px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;user-select:text}\n@media (hover:none){.cfa-actions{opacity:1;transform:none}}\n@media (max-width:820px){.cfa-lb{flex-direction:column;padding:12px}.cfa-lb-side{width:auto;max-height:44vh}.cfa-lb-img{max-height:62vh}.cfa-lb-nav{width:34px;height:34px}}\n.cfa-extra{position:relative;display:inline-flex}\n.cfa-extra-trigger{letter-spacing:1px;line-height:1;padding:0 8px}\n/* top:100% + \u81EA\u8EAB padding \u6491\u51FA\u95F4\u8DDD\uFF1A\u4E0D\u80FD\u7528 top:calc(100% + 6px)\uFF0C\u90A3\u4E2D\u95F4\u7684 6px \u662F\u771F\u7A7A\uFF0C */\n/* \u9F20\u6807\u659C\u7740\u79FB\u8FC7\u53BB\u65F6 :hover \u4F1A\u65AD\uFF0C\u9762\u677F\u5728\u6307\u9488\u5230\u8FBE\u4E4B\u524D\u5C31\u6CA1\u4E86\u3002 */\n.cfa-extra-panel{display:none;position:absolute;top:100%;margin-top:0;right:0;z-index:20;min-width:150px;padding:12px 6px 6px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.35)}\n/* \u60AC\u6D6E\u624D\u5C55\u5F00\uFF1A\u5E38\u9A7B\u4F1A\u4E00\u76F4\u6324\u5360\u5DE5\u5177\u6761\uFF0C\u8FD9\u4E2A\u5F00\u5173\u4E0D\u662F\u6BCF\u6B21\u90FD\u8981\u70B9 */\n.cfa-extra:hover .cfa-extra-panel,.cfa-extra:focus-within .cfa-extra-panel{display:block}\n.cfa-extra-item{display:flex;align-items:center;gap:8px;width:100%;padding:6px 9px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;font-size:12px;text-align:left;cursor:pointer}\n.cfa-extra-item:hover{background:var(--dsw-alias-bg-layer-2)}\n.cfa-extra-item.on{color:var(--dsw-alias-brand-primary)}\n.cfa-extra-count{margin-left:auto;font-size:11px;opacity:.65}\n\n/* \u8499\u7248\u753B\u7B14\uFF1A\u4E00\u4E2A\u8986\u76D6\u6574\u5C4F\u7684\u5F39\u5C42\uFF0C\u4E2D\u95F4\u662F\u7B49\u6BD4\u7684\u753B\u5E03\u3002 */\n.cmf-root{position:fixed;inset:0;z-index:2900;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.62);padding:16px}\n.cmf-panel{display:flex;flex-direction:column;gap:10px;max-width:min(960px,96vw);max-height:92vh;padding:12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:0 18px 48px rgba(0,0,0,.45)}\n.cmf-head{display:flex;align-items:center;justify-content:space-between;gap:10px}\n.cmf-title{font-size:.95em;font-weight:500}\n.cmf-stage{position:relative;display:flex;align-items:center;justify-content:center;overflow:auto;border-radius:8px;background:#000}\n.cmf-canvas{display:block;max-width:100%;max-height:62vh;cursor:crosshair;touch-action:none}\n.cmf-hidden{display:none}\n.cmf-loading{position:absolute;font-size:.85em;color:var(--dsw-alias-label-secondary)}\n.cmf-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.cmf-brush{display:flex;align-items:center;gap:6px;font-size:.8em;color:var(--dsw-alias-label-secondary)}\n.cmf-brush input{width:120px}\n.cmf-brush-value{min-width:2.2em;text-align:right}\n.cmf-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}\n.cmf-hint{flex:1;min-width:200px;font-size:.76em;color:var(--dsw-alias-label-secondary)}\n.cmf-actions{display:flex;gap:8px}\n.cmf-panel .cfa-btn{width:auto;padding:0 10px}\n.cmf-panel .cfa-btn.cfa-primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}\n.cmf-panel .cfa-btn.cfa-primary:hover,.cmf-panel .cfa-btn.cfa-primary:focus-visible{background:var(--dsw-alias-brand-primary);color:#fff}\n\n/* \u300C\u9001\u5165\u5176\u4ED6\u5DE5\u4F5C\u6D41\u300D\uFF1A\u4E0E\u8499\u7248\u540C\u4E00\u79CD\u5F39\u5C42\uFF0C\u5217\u8868\u91CC\u53EA\u51FA\u73B0\u5403\u56FE\u7684\u6A21\u677F\u3002 */\n.csf-root{position:fixed;inset:0;z-index:2900;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.62);padding:16px}\n.csf-panel{display:flex;flex-direction:column;gap:10px;width:min(460px,94vw);max-height:80vh;padding:12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:0 18px 48px rgba(0,0,0,.45)}\n.csf-head{display:flex;align-items:center;justify-content:space-between;gap:10px}\n.csf-title{font-size:.95em;font-weight:500}\n.csf-source{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.78em;color:var(--dsw-alias-label-secondary)}\n.csf-empty{padding:14px 4px;font-size:.84em;color:var(--dsw-alias-label-secondary)}\n.csf-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px;overflow:auto}\n.csf-item{display:flex;flex-direction:column;gap:3px;width:100%;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:inherit;font:inherit;text-align:left;cursor:pointer}\n.csf-item:hover:not([disabled]),.csf-item:focus-visible:not([disabled]){border-color:var(--dsw-alias-brand-primary);outline:none}\n.csf-item[disabled]{opacity:.5;cursor:default}\n.csf-item-name{font-size:.88em}\n.csf-item-meta{font-size:.76em;color:var(--dsw-alias-label-secondary)}\n.csf-foot{font-size:.76em;color:var(--dsw-alias-label-secondary)}\n\n/*\n * \u5F39\u5C42\u5C42\u7EA7\uFF1A\u5FC5\u987B\u5728\u706F\u7BB1\u4E4B\u4E0A\u3002\n * `.cfa-lb` \u662F 2600 \u2014\u2014 \u539F\u6765\u8FD9\u4E24\u4E2A\u5F39\u5C42\u7528 60\uFF0C\u4ECE\u706F\u7BB1\u6253\u5F00\u65F6\u4F1A\u88AB\u6574\u4E2A\u76D6\u4F4F\uFF0C\n * \u70B9\u6309\u94AE\u770B\u8D77\u6765"\u6BEB\u65E0\u53CD\u5E94"\uFF08\u5165\u53E3\u53EA\u6709\u706F\u7BB1\u91CC\u90A3\u4E2A\u6309\u94AE\uFF0C\u6240\u4EE5\u529F\u80FD\u5B8C\u5168\u8FDB\u4E0D\u53BB\uFF09\u3002\n * \u4E5F\u4F4E\u4E8E `.cfa-notice`\uFF083000\uFF09\uFF0C\u63D0\u793A\u4ECD\u7136\u538B\u5728\u5F39\u5C42\u4E0A\u3002\n */\n.cmf-wrap{position:relative;display:flex;align-items:center;justify-content:center;max-width:100%;max-height:62vh}\n/* \u5E95\u56FE\u7528 <img>\uFF0C\u4E0D\u70D8\u7119\u8FDB canvas\uFF1A\u6A61\u76AE\u53EA\u8BE5\u64E6\u663E\u793A\u5C42\u7684\u7EA2\u7B14\uFF0C\u4E0D\u8BE5\u628A\u56FE\u64E6\u6389 */\n.cmf-base{display:block;max-width:100%;max-height:62vh;user-select:none;-webkit-user-drag:none}\n.cmf-canvas{position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;touch-action:none;cursor:crosshair}\n\n/* \u56DE\u6536\u7AD9\uFF1A\u4E0E\u5176\u4F59\u5F39\u5C42\u540C\u4E00\u6863\uFF082900\uFF0C\u9AD8\u4E8E\u706F\u7BB1 2600\uFF09\u3002 */\n.csm-root{position:fixed;inset:0;z-index:2900;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.62);padding:16px}\n.csm-panel{display:flex;flex-direction:column;gap:10px;width:min(520px,94vw);max-height:80vh;padding:12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:0 18px 48px rgba(0,0,0,.45)}\n.csm-head{display:flex;align-items:center;justify-content:space-between;gap:10px}\n.csm-title{font-size:.95em;font-weight:500}\n.csm-empty{padding:14px 4px;font-size:.84em;color:var(--dsw-alias-label-secondary)}\n.csm-list{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none;overflow:auto}\n.csm-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}\n.csm-thumb{width:40px;height:40px;object-fit:cover;border-radius:6px;flex-shrink:0;background:var(--dsw-alias-bg-layer-1)}\n.csm-thumb-fallback{width:40px;height:40px;border-radius:6px;flex-shrink:0;display:grid;place-items:center;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1)}\n.csm-meta{flex:1;display:flex;flex-direction:column;gap:2px;min-width:0}\n.csm-name{font-size:.86em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.csm-sub{font-size:.74em;color:var(--dsw-alias-label-secondary)}\n.csm-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}\n.csm-hint{flex:1;min-width:200px;font-size:.76em;color:var(--dsw-alias-label-secondary)}\n.csm-actions{display:flex;gap:8px}\n.csm-confirm{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.csm-confirm-text{font-size:.78em;color:var(--dsw-alias-state-error-primary)}\n.csm-panel .cfa-btn{width:auto;padding:0 10px}\n\n/* \u53CC\u56FE\u5BF9\u6BD4\uFF1A\u5E76\u6392 / \u62C9\u6746 + \u53F3\u4FA7\u53C2\u6570\u5DEE\u5F02\u3002\u5C42\u7EA7\u4E0E\u5176\u4F59\u5F39\u5C42\u4E00\u81F4\uFF08\u9AD8\u4E8E\u706F\u7BB1 2600\uFF09\u3002 */\n.cpm-root{position:fixed;inset:0;z-index:2900;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.68);padding:16px}\n.cpm-panel{display:flex;flex-direction:column;gap:10px;width:min(1100px,96vw);max-height:92vh;padding:12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:0 18px 48px rgba(0,0,0,.45)}\n.cpm-head{display:flex;align-items:center;gap:10px}\n.cpm-title{flex:1;font-size:.95em;font-weight:500}\n.cpm-modes{display:flex;gap:6px}\n.cpm-modes .cfa-btn{width:auto;padding:0 10px}\n.cpm-modes .cfa-btn.cfa-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:#fff}\n.cpm-body{display:flex;gap:12px;min-height:0;overflow:hidden}\n.cpm-stage{flex:1;min-width:0;display:flex;align-items:center;justify-content:center;overflow:auto;border-radius:8px;background:rgba(0,0,0,.35)}\n.cpm-side{display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%}\n.cpm-figure{display:flex;flex-direction:column;gap:4px;margin:0;min-width:0}\n.cpm-figure img{width:100%;max-height:62vh;object-fit:contain;border-radius:6px;background:#000}\n.cpm-figure figcaption{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.74em;color:var(--dsw-alias-label-secondary)}\n.cpm-slider{position:relative;display:inline-flex;align-items:center;justify-content:center;max-width:100%;max-height:62vh;min-width:0;overflow:hidden;border-radius:6px}\n.cpm-layer{display:block;border-radius:6px;pointer-events:none}\n.cpm-base{max-width:100%;max-height:62vh;width:auto;height:auto;object-fit:contain}\n.cpm-clip{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;z-index:1}\n.cpm-divider{position:absolute;top:0;bottom:0;z-index:2;width:2px;transform:translateX(-1px);background:rgba(255,255,255,.85);box-shadow:0 0 4px rgba(0,0,0,.6);pointer-events:none}\n.cpm-range{position:absolute;left:50%;bottom:8px;z-index:3;transform:translateX(-50%);width:min(60%,calc(100% - 16px));accent-color:var(--dsw-alias-brand-primary)}\n.cpm-diff{width:min(340px,38vw);display:flex;flex-direction:column;gap:6px;min-height:0}\n.cpm-diff-head{font-size:.78em;color:var(--dsw-alias-label-secondary)}\n.cpm-list{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none;overflow:auto}\n.cpm-row{display:flex;flex-direction:column;gap:2px;padding:5px 7px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border-left:2px solid var(--dsw-alias-brand-primary)}\n.cpm-row.same{border-left-color:transparent;opacity:.55}\n.cpm-key{font-size:.72em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dsw-alias-label-secondary)}\n.cpm-values{display:flex;flex-direction:column;gap:1px}\n.cpm-value{font-size:.78em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n\n/* \u7ED3\u6784\u5316\u7B5B\u9009\uFF1A\u4E00\u4E2A\u4E0B\u62C9 + \u4E00\u4E2A\u7A84\u8F93\u5165 + \u56DB\u4E2A\u80F6\u56CA */\n.cfa-facet{max-width:130px}\n.cfa-facet-input{width:110px;height:26px;padding:0 7px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px}\n.cfa-facet-input:focus{border-color:var(--dsw-alias-brand-primary);outline:none}\n\n/* \u89C6\u9891/\u97F3\u9891\uFF1A\u6CA1\u6709\u7F29\u7565\u56FE\uFF0C\u5361\u7247\u7528\u64AD\u653E\u5668\u9996\u5E27\uFF08\u97F3\u9891\u7528\u5360\u4F4D\u5757\uFF09 */\nvideo.cfa-thumb{object-fit:cover;background:#000}\n.cfa-thumb-audio{display:grid;place-items:center;font-size:26px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2)}\n.cfa-lb-audio{display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;min-width:min(520px,86vw);padding:24px}\n.cfa-lb-audio-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;font-size:.9em;color:var(--dsw-alias-label-secondary)}\n.cfa-lb-audio audio{width:100%}\n.cfa-thumb-broken{padding:0 8px;font-size:.72em;line-height:1.3;text-align:center}\n.cfa-lb-audio-path{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.75em;color:var(--dsw-alias-label-secondary)}\n/* MaskEditor \u4E09\u6A21\u5F0F\uFF08\u5708\u9009\u6807\u6CE8 / \u8499\u7248 / \u7A7A\u767D\u8349\u56FE\uFF09 */\n.cmf-mode-tabs{display:flex;align-items:center;gap:6px}\n.cmf-stage-sketch{background:var(--dsw-alias-bg-layer-2);padding:12px}\n.cmf-sketch-bg{width:min(540px,78vw);max-height:60vh;background:#ffffff;border-radius:6px;box-shadow:0 2px 12px rgba(0,0,0,.18)}\n.cmf-layer-pass{pointer-events:none}\n.cmf-colors{display:flex;align-items:center;gap:5px}\n.cmf-swatch{width:20px;height:20px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0}\n.cmf-swatch.on{border-color:#ffffff;box-shadow:0 0 0 2px var(--dsw-alias-brand-primary)}\n.cmf-regions{display:flex;flex-direction:column;gap:5px;max-height:120px;overflow:auto}\n.cmf-region-row{display:flex;align-items:center;gap:6px}\n.cmf-region-idx{min-width:26px;font-size:.8em;font-weight:600;color:var(--dsw-alias-brand-primary)}\n.cmf-region-input,.cmf-note-input{flex:1;min-width:0;padding:5px 8px;border-radius:7px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:inherit;font:inherit;font-size:.82em}\n';

// packages/dsh/src/components/panel-gallery/client/BulkBar.tsx
var import_jsx_runtime22 = require("react/jsx-runtime");
function BulkBar(props) {
  const { t, selectedCount, busy } = props;
  const idle = selectedCount === 0 || busy.startsWith("bulk:");
  return /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "cfa-bulk", children: [
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "cfa-bulk-count", children: t("selectedCount").replace("{n}", String(selectedCount)) }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("button", { type: "button", className: "cfa-chip", onClick: props.onSelectAll, children: t("selectAll") }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("button", { type: "button", className: "cfa-chip", onClick: props.onSelectNone, children: t("selectNone") }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "cfa-bulk-gap" }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
      "button",
      {
        type: "button",
        className: "cfa-chip",
        disabled: selectedCount !== 2,
        title: selectedCount === 2 ? void 0 : t("compareNeedsTwo"),
        onClick: props.onCompare,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Icon, { name: "image", size: 14 }),
          " ",
          t("compareTitle")
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("button", { type: "button", className: "cfa-chip", disabled: idle, onClick: props.onExport, children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Icon, { name: "download", size: 14 }),
      " ",
      t("bulkExport")
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("button", { type: "button", className: "cfa-chip cfa-bulk-danger", disabled: idle, onClick: props.onRemove, children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Icon, { name: "trash", size: 14 }),
      " ",
      t("bulkDelete")
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("button", { type: "button", className: "cfa-chip", onClick: props.onExit, children: t("exitSelect") })
  ] });
}

// packages/dsh/src/components/panel-gallery/client/MaskEditor.tsx
var import_react21 = require("react");

// packages/dsh/src/components/panel-gallery/client/Lightbox.tsx
var import_react20 = require("react");
var import_jsx_runtime23 = require("react/jsx-runtime");
function clampZoom(value) {
  return Math.min(8, Math.max(0.2, value));
}
function isEditableEventTarget(target) {
  if (target === null || typeof target !== "object") return false;
  const el = target;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable === true) return true;
  if (typeof el.getAttribute === "function") {
    const ce = el.getAttribute("contenteditable");
    if (ce !== null && ce !== "false") return true;
  }
  return false;
}
function Kv({ k, v }) {
  return /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)(import_jsx_runtime23.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("dt", { children: k }),
    /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("dd", { title: String(v), children: String(v) })
  ] });
}
function Lightbox(props) {
  const { item, index, count, t, onClose, onAction, onPrev, onNext } = props;
  const [zoom, setZoom] = (0, import_react20.useState)(1);
  const [pan, setPan] = (0, import_react20.useState)({ x: 0, y: 0 });
  const [dragging, setDragging] = (0, import_react20.useState)(false);
  const [mediaBroken, setMediaBroken] = (0, import_react20.useState)(false);
  const [fullMeta, setFullMeta] = (0, import_react20.useState)(null);
  const isImage = (item.kind ?? "image") === "image";
  const isAudio = item.kind === "audio";
  const stageRef = (0, import_react20.useRef)(null);
  const dragRef = (0, import_react20.useRef)(null);
  (0, import_react20.useEffect)(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    dragRef.current = null;
    setDragging(false);
    setMediaBroken(false);
  }, [item.path]);
  (0, import_react20.useEffect)(() => {
    if (item.promptClipped !== true && item.negativePromptClipped !== true) {
      setFullMeta(null);
      return void 0;
    }
    let alive = true;
    setFullMeta(null);
    void fetchMeta(item.path).then((meta) => {
      if (!alive || meta === void 0) return;
      const fullPrompt = typeof meta.prompt === "string" && meta.prompt !== "" ? meta.prompt : void 0;
      const fullNegative = typeof meta.negativePrompt === "string" && meta.negativePrompt !== "" ? meta.negativePrompt : void 0;
      if (fullPrompt === void 0 && fullNegative === void 0) return;
      setFullMeta({
        path: item.path,
        ...fullPrompt === void 0 ? {} : { prompt: fullPrompt },
        ...fullNegative === void 0 ? {} : { negativePrompt: fullNegative }
      });
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [item.path, item.promptClipped, item.negativePromptClipped]);
  (0, import_react20.useEffect)(() => {
    const node = stageRef.current;
    if (node === null) return void 0;
    const onWheel = (event) => {
      event.preventDefault();
      setZoom((previous) => clampZoom(previous * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [item.path]);
  (0, import_react20.useEffect)(() => {
    if (props.shortcutsDisabled === true) return void 0;
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (isEditableEventTarget(event.target)) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoom((previous) => clampZoom(previous * 1.2));
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        setZoom((previous) => clampZoom(previous / 1.2));
      } else if (event.key === "0") {
        event.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [props.shortcutsDisabled]);
  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const onPointerDown = (event) => {
    if (zoom <= 1) return;
    dragRef.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
    setDragging(true);
    if (typeof event.currentTarget.setPointerCapture === "function") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };
  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (drag === null) return;
    setPan({ x: drag.panX + (event.clientX - drag.x), y: drag.panY + (event.clientY - drag.y) });
  };
  const endDrag = () => {
    dragRef.current = null;
    setDragging(false);
  };
  const matchedMeta = fullMeta !== null && fullMeta.path === item.path ? fullMeta : null;
  const displayPrompt = matchedMeta?.prompt ?? item.prompt;
  const displayNegative = matchedMeta?.negativePrompt ?? item.negativePrompt;
  const act = (kind) => (event) => {
    event.stopPropagation();
    if ((kind === "copyPrompt" || kind === "saveAsMaterial") && matchedMeta !== null) {
      onAction(kind, {
        ...item,
        ...matchedMeta.prompt === void 0 ? {} : { prompt: matchedMeta.prompt, promptClipped: false },
        ...matchedMeta.negativePrompt === void 0 ? {} : { negativePrompt: matchedMeta.negativePrompt, negativePromptClipped: false }
      });
      return;
    }
    onAction(kind, item);
  };
  const rows = [];
  if (item.width !== void 0 && item.height !== void 0 && item.width > 0 && item.height > 0) {
    rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("size"), v: `${item.width}\xD7${item.height}` }, "size"));
  }
  if (typeof item.seed === "number") rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("seed"), v: item.seed }, "seed"));
  if (typeof item.checkpoint === "string" && item.checkpoint !== "") rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("model"), v: item.checkpoint }, "model"));
  if (typeof item.samplerName === "string" && item.samplerName !== "") {
    rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("sampler"), v: item.samplerName + (item.scheduler !== void 0 && item.scheduler !== "" ? ` / ${item.scheduler}` : "") }, "sampler"));
  }
  if (typeof item.steps === "number" && item.steps > 0) rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("steps"), v: item.steps }, "steps"));
  if (typeof item.cfgScale === "number" && item.cfgScale > 0) rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("cfg"), v: item.cfgScale }, "cfg"));
  if (typeof item.mode === "string" && item.mode !== "") rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("mode"), v: item.mode }, "mode"));
  if (typeof item.createdAt === "string" && item.createdAt !== "") {
    rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("createdAt"), v: String(item.createdAt).replace("T", " ").slice(0, 19) }, "created"));
  }
  rows.push(/* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Kv, { k: t("filePath"), v: item.path }, "path"));
  const dupCount = typeof item.duplicateCount === "number" ? item.duplicateCount : 0;
  return /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "cfa-lb", onClick: onClose, children: [
    /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)(
      "div",
      {
        className: "cfa-lb-stage",
        ref: stageRef,
        onClick: (event) => event.stopPropagation(),
        onDoubleClick: () => zoom > 1 ? resetZoom() : setZoom(2),
        onPointerDown,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onPointerLeave: endDrag,
        children: [
          item.kind === "video" && mediaBroken === false ? (
            // 视频不做缩放/平移：自带的控件和捏合手势会打架。muted 必须有：
            // 相册是浏览场景，自动出声比"不上自动播放"更打扰。
            /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
              "video",
              {
                className: "cfa-lb-img",
                src: fileUrl(item.path),
                controls: true,
                muted: true,
                autoPlay: true,
                loop: true,
                playsInline: true,
                onError: () => setMediaBroken(true)
              },
              item.path
            )
          ) : item.kind === "video" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "cfa-lb-audio", children: [
            /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { className: "cfa-lb-audio-name", children: t("mediaUnsupported") }),
            /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { className: "cfa-lb-audio-path", title: item.path, children: item.path })
          ] }) : item.kind === "audio" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "cfa-lb-audio", children: [
            /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { className: "cfa-lb-audio-name", children: item.name }),
            /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("audio", { src: fileUrl(item.path), controls: true, autoPlay: true })
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
            "img",
            {
              className: `cfa-lb-img${dragging ? " dragging" : ""}`,
              src: fileUrl(item.path),
              alt: item.name,
              draggable: false,
              style: {
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                cursor: zoom > 1 ? dragging ? "grabbing" : "grab" : "zoom-in",
                transition: dragging ? "none" : "transform .1s ease"
              }
            },
            item.path
          ),
          count > 1 ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("button", { type: "button", className: "cfa-lb-nav prev", title: t("prevImage"), "aria-label": t("prevImage"), onClick: (event) => {
            event.stopPropagation();
            onPrev();
          }, children: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "chevronLeft", size: 18 }) }) : null,
          count > 1 ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("button", { type: "button", className: "cfa-lb-nav next", title: t("nextImage"), "aria-label": t("nextImage"), onClick: (event) => {
            event.stopPropagation();
            onNext();
          }, children: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "chevronRight", size: 18 }) }) : null,
          typeof index === "number" && count > 0 ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("span", { className: "cfa-lb-count", children: `${index + 1} / ${count}` }) : null,
          isImage ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "cfa-lb-zoom", onClick: (event) => event.stopPropagation(), children: [
            /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("button", { type: "button", className: "cfa-lb-zbtn", title: t("zoomOut"), "aria-label": t("zoomOut"), onClick: () => setZoom((previous) => clampZoom(previous / 1.2)), children: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "minus", size: 14 }) }),
            /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("button", { type: "button", className: "cfa-lb-zvalue", title: t("zoomReset"), onClick: resetZoom, children: `${Math.round(zoom * 100)}%` }),
            /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("button", { type: "button", className: "cfa-lb-zbtn", title: t("zoomIn"), "aria-label": t("zoomIn"), onClick: () => setZoom((previous) => clampZoom(previous * 1.2)), children: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "plus", size: 14 }) })
          ] }) : null
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("aside", { className: "cfa-lb-side", onClick: (event) => event.stopPropagation(), children: [
      /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "cfa-lb-head", children: [
        /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("strong", { title: item.name, children: item.name }),
        /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("button", { type: "button", className: "cfa-btn", title: t("close"), "aria-label": t("close"), onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "close", size: 15 }) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "cfa-lb-actions", children: [
        isImage ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("copyImage"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "copy", size: 14 }),
          t("copyImage")
        ] }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("copyPrompt"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "text", size: 14 }),
          t("copyPrompt")
        ] }),
        isImage ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("annotate"), title: t("annotateHint"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "chat", size: 14 }),
          t("annotateBtn")
        ] }) : null,
        isImage ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("mask"), title: t("maskHint"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "image", size: 14 }),
          t("maskEditor")
        ] }) : null,
        isImage || isAudio ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("sendToWorkflow"), title: t("sendHint"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "workflow", size: 14 }),
          t("sendToWorkflow")
        ] }) : null,
        isImage ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("saveAsMaterial"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "album", size: 14 }),
          t("saveAsMaterial")
        ] }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("exportWorkflow"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "download", size: 14 }),
          t("exportWorkflow")
        ] }),
        /\.png$/i.test(item.name) ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("saveAsWorkflow"), title: t("saveAsWorkflowHint"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "workflow", size: 14 }),
          t("saveAsWorkflow")
        ] }) : null,
        isImage ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("addToChat"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "chat", size: 14 }),
          t("addToChat")
        ] }) : null,
        isImage ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn", onClick: act("describe"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "text", size: 14 }),
          t("describe")
        ] }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("button", { type: "button", className: "cfa-btn cfa-danger", onClick: act("remove"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Icon, { name: "trash", size: 14 }),
          t("remove")
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("dl", { className: "cfa-kv", children: rows }),
      dupCount > 1 ? /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { className: "cfa-kv-k", children: `${t("duplicates")} \xB7 ${dupCount}` }),
        /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { className: "cfa-prompt-box cfa-dup-list", children: (item.duplicates ?? []).map((other) => /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { children: other }, other)) })
      ] }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { className: "cfa-kv-k", children: t("prompt") }),
      /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("p", { className: "cfa-prompt-box", children: displayPrompt !== void 0 && displayPrompt !== "" ? displayPrompt : t("noPrompt") }),
      displayNegative !== void 0 && displayNegative !== "" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { className: "cfa-kv-k", children: t("negativePrompt") }) : null,
      displayNegative !== void 0 && displayNegative !== "" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("p", { className: "cfa-prompt-box", children: displayNegative }) : null
    ] })
  ] });
}

// packages/dsh/src/components/panel-gallery/client/mask-canvas.ts
var SKETCH_DIMENSIONS = {
  "1:1": { width: 1024, height: 1024 },
  "3:4": { width: 768, height: 1024 },
  "4:3": { width: 1024, height: 768 },
  "16:9": { width: 1280, height: 720 }
};
var SKETCH_COLORS = ["#ef4444", "#2563eb", "#16a34a", "#111827"];
function round3(value) {
  return Math.round(value * 1e3) / 1e3;
}
function normalizeBBox(points, width, height, padPx = 0) {
  if (points.length === 0 || width <= 0 || height <= 0) return [0, 0, 0, 0];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const x1 = Math.max(0, Math.min(1, (minX - padPx) / width));
  const y1 = Math.max(0, Math.min(1, (minY - padPx) / height));
  const x2 = Math.max(0, Math.min(1, (maxX + padPx) / width));
  const y2 = Math.max(0, Math.min(1, (maxY + padPx) / height));
  return [round3(x1), round3(y1), round3(Math.max(x1, x2)), round3(Math.max(y1, y2))];
}
function nextAnnotationIndex(regions) {
  if (regions.length === 0) return 1;
  let max = 0;
  for (const item of regions) {
    if (item.index > max) max = item.index;
  }
  return max + 1;
}
function hasCanvasContent(input) {
  if (input.mode === "annotate") return input.painted || input.regionsCount > 0;
  return input.painted;
}
function buildAnnotateComposerText(input) {
  const lines = [`\u539F\u56FE\u8DEF\u5F84: ${input.basePath}`];
  if (input.maskPath !== void 0 && input.maskPath !== "") {
    lines.push(`\u4E8C\u503C\u8499\u7248: ${input.maskPath}`);
  }
  if (input.regions.length > 0) {
    lines.push("\u5708\u9009\u6807\u6CE8\u533A\u57DF (bbox=[x1, y1, x2, y2]):");
    for (const region of input.regions) {
      const box = `[${region.bbox.join(", ")}]`;
      const note = region.note.trim();
      lines.push(`- #${region.index} ${box}${note === "" ? "" : `: ${note}`}`);
    }
  }
  const extra = input.generalNote?.trim() ?? "";
  if (extra !== "") {
    lines.push(`\u4FEE\u6539\u8981\u6C42: ${extra}`);
  }
  return lines.join("\n");
}
function buildSketchComposerText(sketchPath, aspect, note) {
  const lines = [`\u53C2\u8003\u8349\u56FE (${aspect}): ${sketchPath}`];
  const extra = note?.trim() ?? "";
  if (extra !== "") lines.push(`\u753B\u9762\u8BF4\u660E: ${extra}`);
  return lines.join("\n");
}
function drawBadge(ctx, index, x, y, color) {
  const r = 14;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(index), x, y + 0.5);
  ctx.restore();
}
function drawArrow(ctx, from, to, lineWidth) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const headLen = Math.max(12, lineWidth * 3.5);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - headLen * Math.cos(angle - Math.PI / 6), to.y - headLen * Math.sin(angle - Math.PI / 6));
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - headLen * Math.cos(angle + Math.PI / 6), to.y - headLen * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
}
function drawOneShape(ctx, shape, badgeIndex) {
  const start = shape.points[0];
  const end = shape.points[shape.points.length - 1];
  if (start === void 0 || end === void 0) return;
  ctx.save();
  ctx.strokeStyle = shape.color;
  ctx.lineWidth = shape.lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const w = Math.abs(end.x - start.x);
  const h = Math.abs(end.y - start.y);
  if (shape.kind === "rect") {
    ctx.strokeRect(x, y, w, h);
  } else if (shape.kind === "circle") {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(2, w / 2), Math.max(2, h / 2), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    drawArrow(ctx, start, end, shape.lineWidth);
  }
  ctx.restore();
  if (badgeIndex !== void 0) {
    const bx = shape.kind === "arrow" ? start.x : Math.max(16, x);
    const by = shape.kind === "arrow" ? start.y : Math.max(16, y);
    drawBadge(ctx, badgeIndex, bx, by, shape.color);
  }
}
function renderAnnotationOverlay(ctx, regions, draft) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (const region of regions) {
    drawOneShape(ctx, region, region.index);
  }
  if (draft !== void 0 && draft !== null) {
    drawOneShape(ctx, draft);
  }
}
function paintShapesToBinaryMask(ctx, regions) {
  ctx.save();
  ctx.fillStyle = "#ffffff";
  for (const region of regions) {
    if (region.kind === "arrow") continue;
    const start = region.points[0];
    const end = region.points[region.points.length - 1];
    if (start === void 0 || end === void 0) continue;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    if (region.kind === "rect") {
      ctx.fillRect(x, y, w, h);
    } else if (region.kind === "circle") {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(2, w / 2), Math.max(2, h / 2), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });
}
async function exportDualAnnotateArtifacts(input) {
  const previewCanvas = document.createElement("canvas");
  previewCanvas.width = input.width;
  previewCanvas.height = input.height;
  const pctx = previewCanvas.getContext("2d");
  if (pctx === null) throw new Error("\u65E0\u6CD5\u521B\u5EFA\u6807\u6CE8\u9884\u89C8\u753B\u5E03");
  pctx.drawImage(input.baseImage, 0, 0, input.width, input.height);
  pctx.drawImage(input.brushViewCanvas, 0, 0);
  for (const region of input.regions) drawOneShape(pctx, region, region.index);
  const previewBlob = await canvasToBlob(previewCanvas, "image/webp", 0.92) ?? await canvasToBlob(previewCanvas, "image/jpeg", 0.92);
  if (previewBlob === null) throw new Error("\u5BFC\u51FA\u6807\u6CE8\u9884\u89C8\u56FE\u5931\u8D25");
  const maskOut = document.createElement("canvas");
  maskOut.width = input.width;
  maskOut.height = input.height;
  const mctx = maskOut.getContext("2d");
  if (mctx === null) throw new Error("\u65E0\u6CD5\u521B\u5EFA\u4E8C\u503C\u8499\u7248\u753B\u5E03");
  mctx.fillStyle = "#000000";
  mctx.fillRect(0, 0, input.width, input.height);
  mctx.drawImage(input.binaryMaskCanvas, 0, 0);
  paintShapesToBinaryMask(mctx, input.regions);
  const maskBlob = await canvasToBlob(maskOut, "image/png") ?? void 0;
  return maskBlob === void 0 ? { previewBlob } : { previewBlob, maskBlob };
}
async function exportSketchPng(viewCanvas, width, height) {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d");
  if (ctx === null) throw new Error("\u65E0\u6CD5\u521B\u5EFA\u8349\u56FE\u5BFC\u51FA\u753B\u5E03");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(viewCanvas, 0, 0);
  const blob = await canvasToBlob(out, "image/png");
  if (blob === null) throw new Error("\u5BFC\u51FA\u8349\u56FE PNG \u5931\u8D25");
  return blob;
}

// packages/dsh/src/components/panel-gallery/client/MaskEditor.tsx
var import_jsx_runtime24 = require("react/jsx-runtime");
var UNDO_BUDGET_BYTES = 96 * 1024 * 1024;
function MaskEditor({
  src,
  initialMode,
  t,
  onCancel,
  onDone,
  onAnnotateDone,
  onSketchDone
}) {
  const startMode = initialMode ?? (src !== void 0 && src !== "" ? "mask" : "sketch");
  const viewRef = (0, import_react21.useRef)(null);
  const maskRef = (0, import_react21.useRef)(null);
  const overlayRef = (0, import_react21.useRef)(null);
  const baseImgRef = (0, import_react21.useRef)(null);
  const undoRef = (0, import_react21.useRef)([]);
  const dragRef = (0, import_react21.useRef)(null);
  const [mode, setMode] = (0, import_react21.useState)(startMode);
  const [size, setSize] = (0, import_react21.useState)(null);
  const [toolState, setToolState] = (0, import_react21.useState)({
    tool: startMode === "annotate" ? "circle" : "brush",
    brush: startMode === "sketch" ? 8 : startMode === "annotate" ? 6 : 48,
    color: "#ef4444",
    aspect: "3:4",
    drawing: false,
    saving: false,
    error: ""
  });
  const [paintState, setPaintState] = (0, import_react21.useState)({
    undoDepth: 0,
    painted: false,
    note: "",
    regions: []
  });
  const activeBrushSize = mode === "annotate" && (toolState.tool === "brush" || toolState.tool === "eraser") ? Math.max(12, toolState.brush * 4) : toolState.brush;
  (0, import_react21.useEffect)(() => {
    if (mode === "sketch") {
      const dims = SKETCH_DIMENSIONS[toolState.aspect];
      const view = viewRef.current;
      const mask = maskRef.current;
      const overlay = overlayRef.current;
      if (view !== null && mask !== null && overlay !== null) {
        for (const c of [view, mask, overlay]) {
          c.width = dims.width;
          c.height = dims.height;
          c.getContext("2d")?.clearRect(0, 0, dims.width, dims.height);
        }
      }
      baseImgRef.current = null;
      undoRef.current = [];
      setPaintState({ undoDepth: 0, painted: false, note: "", regions: [] });
      setSize({ w: dims.width, h: dims.height });
      return void 0;
    }
    if (src === void 0 || src === "") {
      setToolState((prev) => ({ ...prev, error: t("maskLoadFailed") }));
      return void 0;
    }
    let alive = true;
    const image = new Image();
    image.onload = () => {
      if (!alive) return;
      const w = image.naturalWidth;
      const h = image.naturalHeight;
      if (w === 0 || h === 0) {
        setToolState((prev) => ({ ...prev, error: t("maskLoadFailed") }));
        return;
      }
      baseImgRef.current = image;
      const view = viewRef.current;
      const mask = maskRef.current;
      const overlay = overlayRef.current;
      if (view === null || mask === null || overlay === null) return;
      for (const c of [view, mask, overlay]) {
        c.width = w;
        c.height = h;
        c.getContext("2d")?.clearRect(0, 0, w, h);
      }
      undoRef.current = [];
      setPaintState({ undoDepth: 0, painted: false, note: "", regions: [] });
      setToolState((prev) => ({ ...prev, error: "" }));
      setSize({ w, h });
    };
    image.onerror = () => {
      if (alive) setToolState((prev) => ({ ...prev, error: t("maskLoadFailed") }));
    };
    image.src = src;
    return () => {
      alive = false;
    };
  }, [src, mode, toolState.aspect]);
  (0, import_react21.useEffect)(() => {
    const overlay = overlayRef.current;
    if (overlay === null || size === null) return;
    const ctx = overlay.getContext("2d");
    if (ctx === null) return;
    renderAnnotationOverlay(ctx, paintState.regions, dragRef.current?.draft ?? null);
  }, [paintState.regions, size]);
  const pointOf = (event) => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width === 0 ? 1 : canvas.width / rect.width;
    const scaleY = rect.height === 0 ? 1 : canvas.height / rect.height;
    return { x: (event.clientX - rect.left) * scaleX, y: (event.clientY - rect.top) * scaleY };
  };
  const paintBrush = (from, to) => {
    const view = viewRef.current;
    const mask = maskRef.current;
    if (view === null || mask === null) return;
    const vctx = view.getContext("2d");
    const mctx = mask.getContext("2d");
    if (vctx === null || mctx === null) return;
    const isErasing = toolState.tool === "eraser";
    const layers = mode === "sketch" ? [[vctx, toolState.color]] : [[mctx, "#ffffff"], [vctx, "rgba(255,69,69,0.55)"]];
    for (const [ctx, color] of layers) {
      ctx.save();
      ctx.globalCompositeOperation = isErasing ? "destination-out" : "source-over";
      ctx.lineWidth = activeBrushSize;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.restore();
    }
    if (!isErasing) setPaintState((prev) => prev.painted ? prev : { ...prev, painted: true });
  };
  const pushBitmapUndo = () => {
    const target = mode === "sketch" ? viewRef.current : maskRef.current;
    const ctx = target?.getContext("2d") ?? null;
    if (target === null || ctx === null) return;
    const snapshot = ctx.getImageData(0, 0, target.width, target.height);
    if (snapshot.data.byteLength === 0) return;
    const limit = Math.max(1, Math.min(8, Math.floor(UNDO_BUDGET_BYTES / snapshot.data.byteLength)));
    undoRef.current.push({ kind: "bitmap", data: snapshot });
    const bitmapCount = undoRef.current.filter((entry) => entry.kind === "bitmap").length;
    if (bitmapCount > limit) {
      const idx = undoRef.current.findIndex((entry) => entry.kind === "bitmap");
      if (idx >= 0) undoRef.current.splice(idx, 1);
    }
    setPaintState((prev) => ({ ...prev, undoDepth: undoRef.current.length }));
  };
  const repaintMaskView = () => {
    const view = viewRef.current;
    const mask = maskRef.current;
    const vctx = view?.getContext("2d") ?? null;
    if (view === null || mask === null || vctx === null) return;
    vctx.clearRect(0, 0, view.width, view.height);
    vctx.drawImage(mask, 0, 0);
    vctx.save();
    vctx.globalCompositeOperation = "source-in";
    vctx.fillStyle = "rgba(255,69,69,0.55)";
    vctx.fillRect(0, 0, view.width, view.height);
    vctx.restore();
  };
  const undo = () => {
    const step = undoRef.current.pop();
    if (step === void 0) return;
    if (step.kind === "region") {
      setPaintState((prev) => ({
        ...prev,
        undoDepth: undoRef.current.length,
        regions: prev.regions.filter((item) => item.id !== step.id)
      }));
      return;
    }
    const target = mode === "sketch" ? viewRef.current : maskRef.current;
    const ctx = target?.getContext("2d") ?? null;
    if (target === null || ctx === null) return;
    ctx.putImageData(step.data, 0, 0);
    if (mode !== "sketch") repaintMaskView();
    setPaintState((prev) => ({ ...prev, undoDepth: undoRef.current.length }));
  };
  const strokeStart = (event) => {
    if (size === null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const pt = pointOf(event);
    const isShape = mode === "annotate" && (toolState.tool === "circle" || toolState.tool === "rect" || toolState.tool === "arrow");
    if (isShape) {
      const draft = {
        kind: toolState.tool,
        points: [pt, pt],
        color: toolState.color,
        lineWidth: Math.max(3, toolState.brush)
      };
      dragRef.current = { start: pt, last: pt, draft };
      setToolState((prev) => ({ ...prev, drawing: true }));
      return;
    }
    pushBitmapUndo();
    dragRef.current = { start: pt, last: pt, draft: null };
    setToolState((prev) => ({ ...prev, drawing: true }));
    paintBrush(pt, pt);
  };
  const strokeMove = (event) => {
    if (!toolState.drawing || dragRef.current === null) return;
    if (event.buttons === 0) {
      strokeEnd();
      return;
    }
    const pt = pointOf(event);
    if (dragRef.current.draft !== null) {
      dragRef.current.draft = { ...dragRef.current.draft, points: [dragRef.current.start, pt] };
      const octx = overlayRef.current?.getContext("2d");
      if (octx !== void 0 && octx !== null) renderAnnotationOverlay(octx, paintState.regions, dragRef.current.draft);
      return;
    }
    paintBrush(dragRef.current.last, pt);
    dragRef.current.last = pt;
  };
  const strokeEnd = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setToolState((prev) => ({ ...prev, drawing: false }));
    if (drag?.draft != null && size !== null) {
      const [p1, p2] = drag.draft.points;
      if (p1 !== void 0 && p2 !== void 0 && Math.hypot(p2.x - p1.x, p2.y - p1.y) >= 8) {
        const id = Date.now() + Math.floor(Math.random() * 1e3);
        setPaintState((prev) => {
          const index = nextAnnotationIndex(prev.regions);
          const region = {
            id,
            index,
            kind: drag.draft.kind,
            points: [p1, p2],
            color: drag.draft.color,
            lineWidth: drag.draft.lineWidth,
            bbox: normalizeBBox([p1, p2], size.w, size.h),
            note: ""
          };
          undoRef.current.push({ kind: "region", id });
          return { ...prev, undoDepth: undoRef.current.length, regions: [...prev.regions, region] };
        });
      } else {
        const octx = overlayRef.current?.getContext("2d");
        if (octx !== void 0 && octx !== null) renderAnnotationOverlay(octx, paintState.regions, null);
      }
    }
  };
  (0, import_react21.useEffect)(() => {
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (isEditableEventTarget(event.target)) return;
      if (event.key === "Escape" && !toolState.saving) {
        event.preventDefault();
        onCancel();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
        return;
      }
      if (event.key === "[") {
        event.preventDefault();
        setToolState((prev) => ({ ...prev, brush: Math.max(2, prev.brush - 4) }));
      } else if (event.key === "]") {
        event.preventDefault();
        setToolState((prev) => ({ ...prev, brush: Math.min(200, prev.brush + 4) }));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toolState.saving, onCancel]);
  const clearCanvas = () => {
    if (size === null) return;
    pushBitmapUndo();
    for (const c of [viewRef.current, maskRef.current, overlayRef.current]) {
      c?.getContext("2d")?.clearRect(0, 0, size.w, size.h);
    }
    setPaintState((prev) => ({ ...prev, painted: false, regions: [] }));
  };
  const apply2 = async () => {
    if (size === null) return;
    setToolState((prev) => ({ ...prev, saving: true, error: "" }));
    try {
      if (mode === "sketch") {
        const view = viewRef.current;
        if (view === null || onSketchDone === void 0) return;
        const sketchBlob = await exportSketchPng(view, size.w, size.h);
        await onSketchDone({ sketchBlob, width: size.w, height: size.h, aspect: toolState.aspect, note: paintState.note });
        return;
      }
      if (mode === "annotate" && onAnnotateDone !== void 0) {
        const baseImage = baseImgRef.current;
        const view = viewRef.current;
        const mask2 = maskRef.current;
        if (baseImage === null || view === null || mask2 === null) return;
        const { previewBlob, maskBlob } = await exportDualAnnotateArtifacts({
          baseImage,
          brushViewCanvas: view,
          binaryMaskCanvas: mask2,
          regions: paintState.regions,
          width: size.w,
          height: size.h
        });
        await onAnnotateDone({
          previewBlob,
          ...maskBlob === void 0 ? {} : { maskBlob },
          width: size.w,
          height: size.h,
          regions: paintState.regions,
          note: paintState.note
        });
        return;
      }
      const mask = maskRef.current;
      if (mask === null || onDone === void 0) return;
      const out = document.createElement("canvas");
      out.width = mask.width;
      out.height = mask.height;
      const ctx = out.getContext("2d");
      if (ctx === null) throw new Error(t("maskSaveFailed"));
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(mask, 0, 0);
      const blob = await new Promise((resolve) => out.toBlob(resolve, "image/png"));
      if (blob === null) throw new Error(t("maskSaveFailed"));
      await onDone(blob, out.width, out.height);
    } catch (reason) {
      setToolState((prev) => ({ ...prev, error: reason instanceof Error ? reason.message : String(reason) }));
    } finally {
      setToolState((prev) => ({ ...prev, saving: false }));
    }
  };
  const canSubmit = !toolState.saving && size !== null && hasCanvasContent({
    mode,
    painted: paintState.painted,
    regionsCount: paintState.regions.length
  });
  const hasImageSource = src !== void 0 && src !== "";
  return /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
    "div",
    {
      className: "cmf-root",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": mode === "sketch" ? t("sketchTitle") : mode === "annotate" ? t("annotateTitle") : t("maskEditorTitle"),
      onClick: (event) => {
        if (event.target === event.currentTarget && !toolState.saving) onCancel();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("div", { className: "cmf-panel", children: [
        /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("header", { className: "cmf-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("div", { className: "cmf-mode-tabs", children: hasImageSource ? /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)(import_jsx_runtime24.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
              "button",
              {
                type: "button",
                className: `cfa-chip${mode === "annotate" ? " on" : ""}`,
                onClick: () => {
                  setMode("annotate");
                  setToolState((prev) => ({ ...prev, tool: "circle", brush: 6 }));
                },
                children: t("annotateMode")
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
              "button",
              {
                type: "button",
                className: `cfa-chip${mode === "mask" ? " on" : ""}`,
                onClick: () => {
                  setMode("mask");
                  setToolState((prev) => ({ ...prev, tool: "brush", brush: 48 }));
                },
                children: t("maskMode")
              }
            )
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("div", { className: "cmf-title", children: t("sketchTitle") }) }),
          /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("button", { type: "button", className: "cfa-btn", onClick: onCancel, title: t("close"), "aria-label": t("close"), children: /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(Icon, { name: "close", size: 15 }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("div", { className: `cmf-stage${mode === "sketch" ? " cmf-stage-sketch" : ""}`, children: [
          /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("div", { className: "cmf-wrap", children: [
            hasImageSource && mode !== "sketch" ? /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("img", { className: "cmf-base", src, alt: "", draggable: false }) : /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("div", { className: "cmf-sketch-bg", style: size === null ? void 0 : { aspectRatio: `${size.w} / ${size.h}` } }),
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("canvas", { ref: viewRef, className: "cmf-canvas cmf-layer-pass" }),
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
              "canvas",
              {
                ref: overlayRef,
                className: "cmf-canvas",
                onPointerDown: strokeStart,
                onPointerMove: strokeMove,
                onPointerUp: strokeEnd,
                onPointerCancel: strokeEnd,
                onLostPointerCapture: strokeEnd
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("canvas", { ref: maskRef, className: "cmf-hidden" }),
          size === null && toolState.error === "" ? /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("div", { className: "cmf-loading", children: t("loading") }) : null
        ] }),
        toolState.error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("div", { className: "cwa-error", children: toolState.error }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("div", { className: "cmf-tools", children: [
          mode === "annotate" ? /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(import_jsx_runtime24.Fragment, { children: ["circle", "rect", "arrow", "brush", "eraser"].map((kind) => /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
            "button",
            {
              type: "button",
              className: `cfa-chip${toolState.tool === kind ? " on" : ""}`,
              onClick: () => setToolState((prev) => ({ ...prev, tool: kind })),
              children: t(`tool_${kind}`)
            },
            kind
          )) }) : /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
            "button",
            {
              type: "button",
              className: `cfa-btn${toolState.tool === "eraser" ? " cfa-danger" : ""}`,
              onClick: () => setToolState((prev) => ({ ...prev, tool: prev.tool === "eraser" ? "brush" : "eraser" })),
              title: t("maskEraserHint"),
              children: t("maskEraser")
            }
          ),
          mode === "sketch" ? /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)(import_jsx_runtime24.Fragment, { children: [
            ["1:1", "3:4", "4:3", "16:9"].map((ratio) => /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
              "button",
              {
                type: "button",
                className: `cfa-chip${toolState.aspect === ratio ? " on" : ""}`,
                onClick: () => setToolState((prev) => ({ ...prev, aspect: ratio })),
                children: ratio
              },
              ratio
            )),
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("div", { className: "cmf-colors", children: SKETCH_COLORS.map((hex) => /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
              "button",
              {
                type: "button",
                className: `cmf-swatch${toolState.color === hex && toolState.tool !== "eraser" ? " on" : ""}`,
                style: { background: hex },
                "aria-label": hex,
                onClick: () => setToolState((prev) => ({ ...prev, color: hex, tool: "brush" }))
              },
              hex
            )) })
          ] }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("label", { className: "cmf-brush", children: [
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("span", { children: t("maskBrush") }),
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
              "input",
              {
                type: "range",
                min: mode === "mask" ? 8 : 2,
                max: mode === "mask" ? 200 : 48,
                step: mode === "mask" ? 2 : 1,
                value: toolState.brush,
                onChange: (event) => setToolState((prev) => ({ ...prev, brush: Number(event.target.value) }))
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("span", { className: "cmf-brush-value", children: toolState.brush })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("button", { type: "button", className: "cfa-btn", disabled: paintState.undoDepth === 0, onClick: undo, children: t("maskUndo") }),
          /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("button", { type: "button", className: "cfa-btn", onClick: clearCanvas, children: t("maskClear") })
        ] }),
        mode === "annotate" && paintState.regions.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("div", { className: "cmf-regions", children: paintState.regions.map((region) => /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("div", { className: "cmf-region-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("span", { className: "cmf-region-idx", children: [
            "#",
            region.index
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
            "input",
            {
              className: "cmf-region-input",
              type: "text",
              value: region.note,
              placeholder: t("regionNotePh"),
              onChange: (event) => {
                const val = event.target.value;
                setPaintState((prev) => ({
                  ...prev,
                  regions: prev.regions.map((item) => item.id === region.id ? { ...item, note: val } : item)
                }));
              }
            }
          )
        ] }, region.id)) }) : null,
        mode !== "mask" ? /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
          "input",
          {
            className: "cmf-note-input",
            type: "text",
            value: paintState.note,
            placeholder: mode === "sketch" ? t("sketchNotePh") : t("annotateNotePh"),
            onChange: (event) => setPaintState((prev) => ({ ...prev, note: event.target.value }))
          }
        ) : null,
        /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("footer", { className: "cmf-foot", children: [
          /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("span", { className: "cmf-hint", children: mode === "annotate" ? t("annotateHint") : mode === "sketch" ? t("sketchHint") : t("maskHint") }),
          /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("div", { className: "cmf-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("button", { type: "button", className: "cfa-btn", onClick: onCancel, children: t("importCancel") }),
            /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("button", { type: "button", className: "cfa-btn cfa-primary", disabled: !canSubmit, onClick: () => {
              void apply2();
            }, children: toolState.saving ? t("maskSaving") : mode === "mask" ? t("maskApply") : t("sendToComposerBtn") })
          ] })
        ] })
      ] })
    }
  );
}

// packages/dsh/src/components/panel-gallery/client/SendToWorkflow.tsx
var import_react22 = require("react");
var import_jsx_runtime25 = require("react/jsx-runtime");
function SendToWorkflow({ item, t, onCancel, onStarted }) {
  const [items, setItems] = (0, import_react22.useState)(null);
  const [error, setError] = (0, import_react22.useState)("");
  const [busyId, setBusyId] = (0, import_react22.useState)("");
  const isAudio = item.kind === "audio";
  (0, import_react22.useEffect)(() => {
    let alive = true;
    void fetchWorkflowList().then((data) => {
      if (!alive) return;
      setItems(data.workflows.filter((row) => {
        if (row.enabled === false) return false;
        if (isAudio) {
          return (row.audioSlots?.length ?? 0) === 1;
        }
        if ((row.imageSlots?.length ?? 0) !== 1) return false;
        return row.inputKinds.includes("mask") === false;
      }));
    }).catch((reason) => {
      if (!alive) return;
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(/没有这个接口|unknown-route|404/.test(message) ? t("sendNeedWorkflowPanel") : message);
    });
    return () => {
      alive = false;
    };
  }, [t, isAudio]);
  (0, import_react22.useEffect)(() => {
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape" && busyId === "") {
        event.preventDefault();
        onCancel();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busyId, onCancel]);
  const start = async (row) => {
    const slot = isAudio ? row.audioSlots?.[0] : row.imageSlots?.[0];
    if (slot === void 0) return;
    setBusyId(row.workflowId);
    setError("");
    try {
      const result = await runDirect({ workflowId: row.workflowId, vars: { [slot]: item.path } });
      if (result.ok !== true) {
        setError(result.hint ?? result.message ?? t("sendFailed"));
        return;
      }
      onStarted(
        t("sendStarted").replace("{id}", row.title || row.workflowId),
        typeof result.promptId === "string" && result.promptId !== "" ? result.promptId : void 0
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusyId("");
    }
  };
  const loading = items === null && error === "";
  return /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(
    "div",
    {
      className: "csf-root",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("sendToWorkflow"),
      onClick: (event) => {
        if (event.target === event.currentTarget && busyId === "") onCancel();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime25.jsxs)("div", { className: "csf-panel", children: [
        /* @__PURE__ */ (0, import_jsx_runtime25.jsxs)("header", { className: "csf-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("div", { className: "csf-title", children: t("sendToWorkflow") }),
          /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("button", { type: "button", className: "cfa-btn", onClick: onCancel, title: t("close"), "aria-label": t("close"), children: /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(Icon, { name: "close", size: 15 }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("div", { className: "csf-source", title: item.path, children: item.name }),
        loading ? /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("div", { className: "csf-empty", children: t("sendLoading") }) : null,
        error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("div", { className: "cwa-error", children: error }) : null,
        items !== null && error === "" && items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("div", { className: "csf-empty", children: t("sendNoWorkflow") }) : null,
        items !== null && items.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("ul", { className: "csf-list", children: items.map((row) => {
          const missing = row.missingModels ?? [];
          const blocked = missing.length > 0;
          return /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime25.jsxs)(
            "button",
            {
              type: "button",
              className: "csf-item",
              disabled: busyId !== "" || blocked,
              title: blocked ? row.modelHint ?? missing.join("\u3001") : void 0,
              onClick: () => {
                void start(row);
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("span", { className: "csf-item-name", children: row.title || row.workflowId }),
                /* @__PURE__ */ (0, import_jsx_runtime25.jsxs)("span", { className: "csf-item-meta", children: [
                  row.model !== "" ? row.model : t("noModel"),
                  busyId === row.workflowId ? ` \xB7 ${t("sendStarting")}` : "",
                  blocked ? ` \xB7 ${t("missingModels").replace("{names}", missing.join("\u3001"))}` : ""
                ] })
              ]
            }
          ) }, row.workflowId);
        }) }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("footer", { className: "csf-foot", children: t("sendHint") })
      ] })
    }
  );
}

// packages/dsh/src/components/panel-gallery/client/TrashModal.tsx
var import_react23 = require("react");
var import_jsx_runtime26 = require("react/jsx-runtime");
var isImageName = (name2) => /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(name2);
function TrashModal({ t, onClose, onChanged }) {
  const [rows, setRows] = (0, import_react23.useState)(null);
  const [error, setError] = (0, import_react23.useState)("");
  const [busy, setBusy] = (0, import_react23.useState)("");
  const [confirmEmpty, setConfirmEmpty] = (0, import_react23.useState)(false);
  const [brokenThumbs, setBrokenThumbs] = (0, import_react23.useState)({});
  const load = () => {
    void fetchTrash().then((data) => {
      setRows(data.entries);
      setError("");
    }).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  (0, import_react23.useEffect)(() => {
    load();
  }, []);
  (0, import_react23.useEffect)(() => {
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape" && busy === "") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);
  const restore = async (row) => {
    setBusy(row.dir);
    try {
      await restoreTrash(row.dir);
      load();
      onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy("");
    }
  };
  const empty = async () => {
    setBusy("empty");
    try {
      await emptyTrash();
      setConfirmEmpty(false);
      load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy("");
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
    "div",
    {
      className: "csm-root",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("trashTitle"),
      onClick: (event) => {
        if (event.target === event.currentTarget && busy === "") onClose();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: "csm-panel", children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("header", { className: "csm-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: "csm-title", children: t("trashTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("button", { type: "button", className: "cfa-btn", disabled: busy !== "", onClick: onClose, title: t("close"), "aria-label": t("close"), children: /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(Icon, { name: "close", size: 15 }) })
        ] }),
        error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: "cwa-error", children: error }) : null,
        rows === null && error === "" ? /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: "csm-empty", children: t("loading") }) : null,
        rows !== null && rows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: "csm-empty", children: t("trashEmpty") }) : null,
        rows !== null && rows.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("ul", { className: "csm-list", children: rows.map((row) => {
          const showThumb = isImageName(row.name) && row.path !== "" && brokenThumbs[row.dir] !== true;
          return /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("li", { className: "csm-item", children: [
            showThumb ? /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
              "img",
              {
                className: "csm-thumb",
                src: fileUrl(row.path, true),
                alt: row.name,
                loading: "lazy",
                onError: () => setBrokenThumbs((prev) => ({ ...prev, [row.dir]: true }))
              }
            ) : /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: "csm-thumb-fallback", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(Icon, { name: "image", size: 16 }) }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: "csm-meta", children: [
              /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { className: "csm-name", title: row.original, children: row.name }),
              /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("span", { className: "csm-sub", children: [
                row.trashedAt,
                " \xB7 ",
                Math.round(row.bytes / 1024),
                " KB"
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
              "button",
              {
                type: "button",
                className: "cfa-btn",
                disabled: busy !== "",
                onClick: () => {
                  void restore(row);
                },
                children: t("trashRestore")
              }
            )
          ] }, row.dir);
        }) }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("footer", { className: "csm-foot", children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { className: "csm-hint", children: t("trashHint") }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: "csm-actions", children: confirmEmpty ? /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: "csm-confirm", children: [
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { className: "csm-confirm-text", children: t("trashEmptyConfirm") }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("button", { type: "button", className: "cfa-btn", disabled: busy !== "", onClick: () => setConfirmEmpty(false), children: t("cancel") }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("button", { type: "button", className: "cfa-btn cfa-danger", disabled: busy !== "", onClick: () => {
              void empty();
            }, children: t("trashEmptyAll") })
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)(import_jsx_runtime26.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("button", { type: "button", className: "cfa-btn cfa-danger", disabled: busy !== "" || (rows?.length ?? 0) === 0, onClick: () => setConfirmEmpty(true), children: t("trashEmptyAll") }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("button", { type: "button", className: "cfa-btn", disabled: busy !== "", onClick: onClose, children: t("close") })
          ] }) })
        ] })
      ] })
    }
  );
}

// packages/dsh/src/components/panel-gallery/client/CompareModal.tsx
var import_react24 = require("react");

// packages/dsh/src/components/panel-gallery/client/compare.ts
var FIELDS = [
  "prompt",
  "negativePrompt",
  "seed",
  "steps",
  "cfgScale",
  "samplerName",
  "scheduler",
  "checkpoint",
  "workflowId",
  "width",
  "height",
  "mode"
];
function show(value) {
  if (value === void 0 || value === null || value === "") return "\u2014";
  return String(value);
}
function diffItems(a, b) {
  return FIELDS.map((key) => {
    const left = show(a[key]);
    const right = show(b[key]);
    return { key, a: left, b: right, same: left === right };
  });
}
function changedRows(rows) {
  return rows.filter((row) => row.same === false);
}
function scalar(value) {
  if (typeof value === "string") return value === "" ? void 0 : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return void 0;
}
function flattenMeta(meta) {
  const out = {};
  if (meta === null || typeof meta !== "object") return out;
  const bag = meta;
  const vars = bag.vars !== null && typeof bag.vars === "object" && Array.isArray(bag.vars) === false ? bag.vars : {};
  for (const source of [vars, bag]) {
    for (const [key, value] of Object.entries(source)) {
      const text = scalar(value);
      if (text === void 0) continue;
      out[key] = text;
    }
  }
  return out;
}
function diffRecords(a, b) {
  const keys = /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)]);
  const known = FIELDS.filter((key) => keys.has(key));
  const rest = [...keys].filter((key) => FIELDS.includes(key) === false).sort();
  return [...known, ...rest].map((key) => {
    const left = a[key] ?? "\u2014";
    const right = b[key] ?? "\u2014";
    return { key, a: left, b: right, same: left === right };
  });
}

// packages/dsh/src/components/panel-gallery/client/CompareModal.tsx
var import_jsx_runtime27 = require("react/jsx-runtime");
function CompareModal({ a, b, t, onClose }) {
  const [mode, setMode] = (0, import_react24.useState)("side");
  const [split, setSplit] = (0, import_react24.useState)(50);
  const [rows, setRows] = (0, import_react24.useState)(null);
  const [fromMeta, setFromMeta] = (0, import_react24.useState)(false);
  (0, import_react24.useEffect)(() => {
    let alive = true;
    setRows(diffItems(a, b));
    setFromMeta(false);
    void Promise.all([fetchMeta(a.path), fetchMeta(b.path)]).then(([left, right]) => {
      if (!alive) return;
      const flatLeft = flattenMeta(left);
      const flatRight = flattenMeta(right);
      if (Object.keys(flatLeft).length === 0 && Object.keys(flatRight).length === 0) return;
      setRows(diffRecords(flatLeft, flatRight));
      setFromMeta(true);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [a, b]);
  const changed = (0, import_react24.useMemo)(() => changedRows(rows ?? []), [rows]);
  (0, import_react24.useEffect)(() => {
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
    "div",
    {
      className: "cpm-root",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("compareTitle"),
      onClick: (event) => {
        if (event.target === event.currentTarget) onClose();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "cpm-panel", children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("header", { className: "cpm-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: "cpm-title", children: t("compareTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "cpm-modes", children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
              "button",
              {
                type: "button",
                className: `cfa-btn${mode === "side" ? " cfa-primary" : ""}`,
                onClick: () => setMode("side"),
                children: t("compareSide")
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
              "button",
              {
                type: "button",
                className: `cfa-btn${mode === "slider" ? " cfa-primary" : ""}`,
                onClick: () => setMode("slider"),
                children: t("compareSlider")
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", className: "cfa-btn", onClick: onClose, title: t("close"), "aria-label": t("close"), children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "close", size: 15 }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "cpm-body", children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: "cpm-stage", children: mode === "side" ? /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "cpm-side", children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("figure", { className: "cpm-figure", children: [
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("img", { src: fileUrl(a.path), alt: a.name }),
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("figcaption", { title: a.path, children: a.name })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("figure", { className: "cpm-figure", children: [
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("img", { src: fileUrl(b.path), alt: b.name }),
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("figcaption", { title: b.path, children: b.name })
            ] })
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "cpm-slider", children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
              "img",
              {
                className: "cpm-layer cpm-base",
                src: fileUrl(b.path),
                alt: b.name,
                width: typeof b.width === "number" && b.width > 0 ? b.width : void 0,
                height: typeof b.height === "number" && b.height > 0 ? b.height : void 0,
                style: { clipPath: `inset(0 0 0 ${split}%)` }
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
              "img",
              {
                className: "cpm-layer cpm-clip",
                src: fileUrl(a.path),
                alt: a.name,
                style: { clipPath: `inset(0 ${100 - split}% 0 0)` }
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: "cpm-divider", style: { left: `${split}%` }, "aria-hidden": "true" }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
              "input",
              {
                className: "cpm-range",
                type: "range",
                min: 0,
                max: 100,
                value: split,
                onChange: (event) => setSplit(Number(event.target.value)),
                "aria-label": t("compareSlider")
              }
            )
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("aside", { className: "cpm-diff", children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: "cpm-diff-head", children: rows === null ? t("loading") : changed.length === 0 ? fromMeta ? t("compareSame") : t("compareSameSummary") : t("compareChanged").replace("{n}", String(changed.length)) }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("ul", { className: "cpm-list", children: (rows === null ? [] : changed.length === 0 ? rows : changed).map((row) => /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("li", { className: `cpm-row${row.same ? " same" : ""}`, children: [
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: "cpm-key", children: row.key }),
              /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "cpm-values", children: [
                /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: "cpm-value", title: row.a, children: row.a }),
                /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: "cpm-value", title: row.b, children: row.b })
              ] })
            ] }, row.key)) })
          ] })
        ] })
      ] })
    }
  );
}

// packages/dsh/src/components/panel-gallery/client/Toolbar.tsx
var import_jsx_runtime28 = require("react/jsx-runtime");
function Toolbar(props) {
  const { t, total, roots, root, query, includeBare, mergeDuplicates, selecting, embedded, hideNsfw, hiddenNsfwCount, onToggleNsfw, visibleCount, loadedCount } = props;
  return /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)("header", { className: "cfa-bar", children: [
    /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)("div", { className: "cfa-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(Icon, { name: "album", size: 18 }),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { className: "cfa-title", children: t("tabAssets") }),
      total > 0 ? /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { className: "cfa-count", children: hideNsfw && visibleCount < loadedCount ? `${visibleCount} / ${total}` : loadedCount < total ? `${loadedCount} / ${total}` : String(total) }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)("div", { className: "cfa-tools", children: [
      /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)("label", { className: "cfa-search", children: [
        /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(Icon, { name: "search", size: 14 }),
        /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("input", { value: query, placeholder: t("search"), onChange: (event) => props.onQuery(event.target.value) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)("select", { className: "cfa-select", value: root, title: t("allRoots"), onChange: (event) => props.onRoot(event.target.value), children: [
        /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("option", { value: "all", children: t("allRoots") }),
        roots.map((entry) => /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("option", { value: entry.path, title: entry.path, children: entry.label !== "" ? entry.label : entry.path }, entry.path))
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(
        "button",
        {
          type: "button",
          className: `cfa-chip${includeBare ? " on" : ""}`,
          title: includeBare ? t("onlyGenerated") : t("onlyGeneratedOn"),
          onClick: props.onToggleBare,
          children: includeBare ? t("onlyGeneratedOn") : t("onlyGenerated")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(
        "button",
        {
          type: "button",
          className: `cfa-chip${mergeDuplicates ? " on" : ""}`,
          title: t("mergeDuplicates"),
          onClick: props.onToggleDuplicates,
          children: t("mergeDuplicates")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(
        "button",
        {
          type: "button",
          className: `cfa-chip${selecting ? " on" : ""}`,
          title: selecting ? t("exitSelect") : t("select"),
          onClick: props.onToggleSelecting,
          children: selecting ? t("exitSelect") : t("select")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("button", { type: "button", className: "cfa-btn", title: t("refresh"), "aria-label": t("refresh"), onClick: props.onRefresh, children: /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(Icon, { name: "refresh", size: 15 }) }),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("button", { type: "button", className: "cfa-btn", title: t("trashTitle"), "aria-label": t("trashTitle"), onClick: props.onTrash, children: /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(Icon, { name: "trash", size: 15 }) }),
      props.onSketch === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("button", { type: "button", className: "cfa-chip", title: t("sketchHint"), onClick: props.onSketch, children: t("sketchBtn") }),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)(
        "select",
        {
          className: "cfa-select cfa-facet",
          value: props.facetWorkflow,
          title: t("facetWorkflow"),
          "aria-label": t("facetWorkflow"),
          onChange: (event) => props.onFacetWorkflow(event.target.value),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("option", { value: "", children: t("facetAllWorkflows") }),
            props.facetWorkflowOptions.map((id) => /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("option", { value: id, children: id }, id))
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(
        "input",
        {
          className: "cfa-facet-input",
          value: props.facetCheckpoint,
          placeholder: t("facetCheckpoint"),
          title: t("facetCheckpointHint"),
          "aria-label": t("facetCheckpoint"),
          onChange: (event) => props.onFacetCheckpoint(event.target.value)
        }
      ),
      [["", "facetAspectAll"], ["landscape", "facetLandscape"], ["portrait", "facetPortrait"], ["square", "facetSquare"]].map(([value, label]) => /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(
        "button",
        {
          type: "button",
          className: `cfa-chip${props.facetAspect === value ? " on" : ""}`,
          onClick: () => props.onFacetAspect(value),
          children: t(label)
        },
        value === "" ? "all" : value
      )),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)("div", { className: "cfa-extra", children: [
        /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("button", { type: "button", className: "cfa-btn cfa-extra-trigger", title: t("moreActions"), "aria-label": t("moreActions"), children: /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { "aria-hidden": "true", children: "\u22EF" }) }),
        /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("div", { className: "cfa-extra-panel", children: /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)(
          "button",
          {
            type: "button",
            className: `cfa-extra-item${hideNsfw ? " on" : ""}`,
            title: t("hideNsfwHint"),
            onClick: props.onToggleNsfw,
            children: [
              hideNsfw ? t("showNsfw") : t("hideNsfw"),
              hiddenNsfwCount > 0 ? /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { className: "cfa-extra-count", children: hiddenNsfwCount }) : null
            ]
          }
        ) })
      ] }),
      embedded ? null : /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("button", { type: "button", className: "cfa-btn", title: t("openSidebar"), "aria-label": t("openSidebar"), onClick: props.onOpenSidebar, children: /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(Icon, { name: "dock", size: 15 }) })
    ] })
  ] });
}

// packages/dsh/src/components/panel-gallery/client/Gallery.tsx
var import_jsx_runtime29 = require("react/jsx-runtime");
var POLL_MS = 1500;
var POLL_MAX_TICKS = 200;
function Gallery({ t, visible, embedded, goToConversation, openSidebar }) {
  const [root, setRoot] = (0, import_react25.useState)("all");
  const [query, setQuery] = (0, import_react25.useState)("");
  const [includeBare, setIncludeBare] = (0, import_react25.useState)(false);
  const [mergeDuplicates, setMergeDuplicates] = (0, import_react25.useState)(true);
  const [hideNsfw, setHideNsfw] = (0, import_react25.useState)(() => readPref("gallery.hideNsfw", false));
  const [activePath, setActivePath] = (0, import_react25.useState)(null);
  const [busy, setBusy] = (0, import_react25.useState)("");
  const [pendingDelete, setPendingDelete] = (0, import_react25.useState)(null);
  const [editorTarget, setEditorTarget] = (0, import_react25.useState)(null);
  const [sendTarget, setSendTarget] = (0, import_react25.useState)(null);
  const [materialTarget, setMaterialTarget] = (0, import_react25.useState)(null);
  const [trashOpen, setTrashOpen] = (0, import_react25.useState)(false);
  const [comparePair, setComparePair] = (0, import_react25.useState)(null);
  const [facetWorkflow, setFacetWorkflow] = (0, import_react25.useState)("");
  const [facetCheckpoint, setFacetCheckpoint] = (0, import_react25.useState)("");
  const [facetAspect, setFacetAspect] = (0, import_react25.useState)("");
  const [seenWorkflows, setSeenWorkflows] = (0, import_react25.useState)([]);
  const [selecting, setSelecting] = (0, import_react25.useState)(false);
  const [selected, setSelected] = (0, import_react25.useState)(() => /* @__PURE__ */ new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = (0, import_react25.useState)(false);
  const [watching, setWatching] = (0, import_react25.useState)(null);
  const gallery = useGalleryData({
    visible,
    root,
    query,
    includeBare,
    mergeDuplicates,
    workflow: facetWorkflow,
    checkpoint: facetCheckpoint,
    aspect: facetAspect
  });
  const { items, itemsRef, total, truncated, loading, loadingMore, hasMore, notice, setNotice, reload } = gallery;
  const reloadRef = (0, import_react25.useRef)(reload);
  reloadRef.current = reload;
  (0, import_react25.useEffect)(() => {
    setSeenWorkflows([]);
  }, [root, includeBare]);
  (0, import_react25.useEffect)(() => {
    setSeenWorkflows((previous) => {
      const next = new Set(previous);
      let changed = false;
      for (const row of items) {
        if (typeof row.workflowId === "string" && row.workflowId !== "" && !next.has(row.workflowId)) {
          next.add(row.workflowId);
          changed = true;
        }
      }
      return changed ? [...next].sort() : previous;
    });
  }, [items]);
  const nsfwFlags = items.map((item) => isNsfw({
    name: item.name,
    prompt: item.prompt,
    negativePrompt: item.negativePrompt,
    checkpoint: item.checkpoint
  }));
  const hiddenNsfwCount = nsfwFlags.filter(Boolean).length;
  const visibleItems = hideNsfw ? items.filter((_, i) => nsfwFlags[i] !== true) : items;
  const activeIndex = activePath === null ? -1 : visibleItems.findIndex((entry) => entry.path === activePath);
  const activeItem = activeIndex >= 0 ? visibleItems[activeIndex] ?? null : null;
  const stepActive = (delta) => {
    if (activeIndex < 0 || visibleItems.length === 0) return;
    const next = (activeIndex + delta + visibleItems.length) % visibleItems.length;
    const target = visibleItems[next];
    if (target !== void 0) setActivePath(target.path);
  };
  (0, import_react25.useEffect)(() => {
    if (hideNsfw && activePath !== null && activeItem === null) setActivePath(null);
  }, [hideNsfw, activePath, activeItem]);
  (0, import_react25.useEffect)(() => {
    if (activePath === null) return void 0;
    const onKey = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") {
        if (materialTarget !== null) setMaterialTarget(null);
        else if (pendingDelete !== null) setPendingDelete(null);
        else setActivePath(null);
        return;
      }
      if (pendingDelete !== null || materialTarget !== null) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepActive(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        stepActive(1);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [activePath, pendingDelete, materialTarget, items]);
  const handlers = { goToConversation };
  const rerunAsInput = async (item) => {
    try {
      const res = await fetch(`${API}/rerun`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: item.path, asInput: true })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok !== true) throw new Error(String(data.message ?? data.error ?? "\u91CD\u8DD1\u5931\u8D25"));
      setNotice({ kind: "ok", text: t("useAsInputStarted").replace("{id}", item.name) });
      if (typeof data.promptId === "string" && data.promptId !== "") setWatching(data.promptId);
    } catch (error) {
      setNotice({ kind: "err", text: error instanceof Error ? error.message : String(error) });
    }
  };
  (0, import_react25.useEffect)(() => {
    if (watching === null) return void 0;
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
      if (ticks > POLL_MAX_TICKS) {
        clearInterval(timer);
        setWatching(null);
        setNotice({ kind: "err", text: t("rerunUnknown") });
        return;
      }
      void fetchRunStatus(watching).then((status) => {
        if (!status.found) return;
        if (status.state === "done") {
          setWatching(null);
          setNotice({ kind: "ok", text: t("rerunDone") });
          reloadRef.current(true, true);
          return;
        }
        if (status.state === "failed") {
          setWatching(null);
          setNotice({ kind: "err", text: t("rerunFailed").replace("{message}", status.error?.message ?? status.state) });
          return;
        }
        if (status.state === "cancelled") {
          setWatching(null);
          setNotice({ kind: "ok", text: t("rerunCancelled") });
          return;
        }
        if (status.state === "unknown") {
          setWatching(null);
          reloadRef.current(true, true);
          setNotice({ kind: "err", text: t("rerunUnknown") });
        }
      }).catch(() => {
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [watching]);
  const onAction = (kind, item) => {
    if (kind === "remove") {
      setPendingDelete(item);
      return;
    }
    if (kind === "mask" || kind === "annotate") {
      setActivePath(null);
      setEditorTarget({ mode: kind, item });
      return;
    }
    if (kind === "sendToWorkflow") {
      setActivePath(null);
      setSendTarget(item);
      return;
    }
    if (kind === "saveAsMaterial") {
      setMaterialTarget(item);
      return;
    }
    if (kind === "useAsInput") {
      const key2 = `useAsInput:${item.path}`;
      if (busy === key2) return;
      setBusy(key2);
      void rerunAsInput(item).finally(() => setBusy(""));
      return;
    }
    if (kind === "saveAsWorkflow") {
      const key2 = `saveAsWorkflow:${item.path}`;
      if (busy === key2) return;
      setBusy(key2);
      void (async () => {
        try {
          const blob = await fetchBlob(item.path);
          const name2 = item.name.replace(/\.[^.]+$/, "");
          const result = await importWorkflowPng(blob, name2);
          const notes = result.conversionNotes ?? [];
          setNotice({
            kind: "ok",
            text: `${t("saveAsWorkflowDone").replace("{id}", result.workflowId)}${notes.length === 0 ? "" : ` (${notes.join(" ")})`}`
          });
        } catch (error) {
          setNotice({ kind: "err", text: error instanceof Error ? error.message : String(error) });
        } finally {
          setBusy("");
        }
      })();
      return;
    }
    const key = `${kind}:${item.path}`;
    if (busy === key) return;
    setBusy(key);
    void runAction(kind, item, t, handlers).then((message) => {
      if (message !== "") setNotice({ kind: "ok", text: message });
    }).catch((error) => setNotice({ kind: "err", text: error instanceof Error ? error.message : String(error) })).finally(() => setBusy(""));
  };
  const onMaskDone = async (item, mask) => {
    const key = `mask:${item.path}`;
    setBusy(key);
    try {
      const base = item.name.replace(/\.[^.]+$/, "");
      const saved = await uploadImage(mask, `mask-${base}.png`);
      const pasted = await sendTextToComposer(
        `${t("maskPasteBase")} ${item.path}
${t("maskPasteMask")} ${saved.path}`,
        { goToConversation }
      );
      if (!pasted) await addImageToConversation(mask, saved.name, { goToConversation }, saved.path);
      setEditorTarget(null);
      setNotice({
        kind: "ok",
        text: `${t("maskSaved")}
${t("maskPasteBase")} ${item.path}
${t("maskPasteMask")} ${saved.path}`
      });
    } catch (reason) {
      setNotice({ kind: "err", text: reason instanceof Error ? reason.message : String(reason) });
      throw reason;
    } finally {
      setBusy("");
    }
  };
  const onAnnotateDone = async (item, result) => {
    setBusy(`annotate:${item.path}`);
    try {
      const base = item.name.replace(/\.[^.]+$/, "");
      const maskSaved = result.maskBlob === void 0 ? void 0 : await uploadImage(result.maskBlob, `mask-${base}.png`);
      const previewExt = result.previewBlob.type === "image/jpeg" ? "jpg" : "webp";
      await addImageToConversation(result.previewBlob, `annotate-${base}.${previewExt}`, { goToConversation });
      const text = buildAnnotateComposerText({
        basePath: item.path,
        ...maskSaved === void 0 ? {} : { maskPath: maskSaved.path },
        regions: result.regions,
        generalNote: result.note
      });
      await sendTextToComposer(text, { goToConversation });
      setEditorTarget(null);
      setNotice({ kind: "ok", text: t("annotateSent") });
    } catch (reason) {
      setNotice({ kind: "err", text: reason instanceof Error ? reason.message : String(reason) });
      throw reason;
    } finally {
      setBusy("");
    }
  };
  const onSketchDone = async (result) => {
    setBusy("sketch:new");
    try {
      const saved = await uploadImage(result.sketchBlob, `sketch-${Date.now()}.png`);
      await addImageToConversation(result.sketchBlob, saved.name, { goToConversation }, saved.path);
      await sendTextToComposer(buildSketchComposerText(saved.path, result.aspect, result.note), { goToConversation });
      setEditorTarget(null);
      setNotice({ kind: "ok", text: t("sketchSent") });
    } catch (reason) {
      setNotice({ kind: "err", text: reason instanceof Error ? reason.message : String(reason) });
      throw reason;
    } finally {
      setBusy("");
    }
  };
  const removeBusyKey = pendingDelete === null ? "" : `remove:${pendingDelete.path}`;
  const confirmRemove = async () => {
    const target = pendingDelete;
    if (target === null || busy === `remove:${target.path}`) return;
    setBusy(`remove:${target.path}`);
    try {
      const paths = [target.path, ...target.duplicates ?? []];
      const res = await fetch(`${API}/delete-many`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths })
      });
      let payload = null;
      try {
        payload = await res.json();
      } catch {
      }
      const bag = payload !== null && typeof payload === "object" ? payload : null;
      if (!res.ok || bag === null || bag.ok !== true) {
        throw new Error(typeof bag?.message === "string" ? bag.message : `\u5220\u9664\u5931\u8D25\uFF1AHTTP ${res.status}`);
      }
      const failures = Array.isArray(bag.failed) ? bag.failed : [];
      const failure = failures[0];
      if (failure !== void 0) throw new Error(typeof failure.message === "string" ? failure.message : "\u5220\u9664\u5931\u8D25");
      const removedSet = new Set(Array.isArray(bag.removed) ? bag.removed : []);
      gallery.dropItems(removedSet, 1);
      setActivePath((current) => current !== null && removedSet.has(current) ? null : current);
      setNotice({ kind: "ok", text: t("removed") });
    } catch (error) {
      setNotice({ kind: "err", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy("");
      setPendingDelete(null);
    }
  };
  const selectedItems = () => itemsRef.current.filter((entry) => selected.has(entry.path));
  const toggleSelect = (item) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(item.path)) next.delete(item.path);
      else next.add(item.path);
      return next;
    });
  };
  const exitSelect = () => {
    setSelecting(false);
    setSelected(/* @__PURE__ */ new Set());
    setBulkConfirmOpen(false);
  };
  const selectAllShown = () => setSelected(new Set(visibleItems.map((entry) => entry.path)));
  const selectNone = () => setSelected(/* @__PURE__ */ new Set());
  const bulkExport = async () => {
    const chosen = selectedItems();
    if (chosen.length === 0) return;
    const paths = chosen.map((entry) => entry.path);
    setBusy("bulk:export");
    try {
      const res = await fetch(`${API}/workflows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths })
      });
      if (!res.ok) {
        let message = `\u5BFC\u51FA\u5931\u8D25\uFF1AHTTP ${res.status}`;
        try {
          const data = await res.json();
          const bag = data !== null && typeof data === "object" ? data : null;
          if (typeof bag?.message === "string") message = bag.message;
        } catch {
        }
        throw new Error(message);
      }
      const skipped = Number(res.headers.get("X-Workbench-Skipped") ?? "0");
      const blob = await res.blob();
      const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[-:T]/g, "").slice(0, 14);
      download(blob, `comfyui-workbench-workflows-${stamp}.zip`);
      const exported = Math.max(0, paths.length - skipped);
      setNotice({
        kind: "ok",
        text: skipped > 0 ? t("bulkExportedSkipped").replace("{n}", String(exported)).replace("{m}", String(skipped)) : t("bulkExported").replace("{n}", String(exported))
      });
    } catch (error) {
      setNotice({ kind: "err", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy("");
    }
  };
  const bulkRemove = async () => {
    const chosen = selectedItems();
    if (chosen.length === 0) return;
    const paths = [];
    for (const entry of chosen) {
      paths.push(entry.path);
      for (const extra of entry.duplicates ?? []) paths.push(extra);
    }
    setBusy("bulk:delete");
    try {
      const res = await fetch(`${API}/delete-many`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths })
      });
      let payload = null;
      try {
        payload = await res.json();
      } catch {
      }
      const bag = payload !== null && typeof payload === "object" ? payload : null;
      if (!res.ok || bag === null || bag.ok !== true) {
        throw new Error(typeof bag?.message === "string" ? bag.message : `\u5220\u9664\u5931\u8D25\uFF1AHTTP ${res.status}`);
      }
      const failures = Array.isArray(bag.failed) ? bag.failed : [];
      const failedSet = new Set(failures.map((entry) => String(entry.path ?? "")));
      const chosenPaths = new Set(chosen.map((entry) => entry.path));
      const failedPrimary = chosen.filter((entry) => failedSet.has(entry.path)).length;
      const removedCount = chosen.length - failedPrimary;
      const removedPaths = new Set([...chosenPaths].filter((path) => !failedSet.has(path)));
      gallery.dropItems(removedPaths, removedCount);
      setActivePath((current) => current !== null && chosenPaths.has(current) ? null : current);
      setNotice({
        kind: failedPrimary > 0 ? "err" : "ok",
        text: failedPrimary > 0 ? t("bulkDeletePartial").replace("{n}", String(removedCount)).replace("{m}", String(failedPrimary)) : t("bulkDeleted").replace("{n}", String(removedCount))
      });
      setSelected(/* @__PURE__ */ new Set());
      setBulkConfirmOpen(false);
    } catch (error) {
      setNotice({ kind: "err", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy("");
    }
  };
  const openInSidebar = () => {
    if (openSidebar() === false) setNotice({ kind: "err", text: t("noSidebar") });
  };
  const emptyText = query.trim() !== "" ? t("emptyFiltered") : hideNsfw && items.length > 0 ? t("emptyAllHidden") : t("empty");
  return /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)("div", { className: "cfa-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("style", { children: styles_default5 }),
    /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      Toolbar,
      {
        t,
        total,
        visibleCount: visibleItems.length,
        loadedCount: items.length,
        roots: gallery.roots,
        root,
        query,
        includeBare,
        mergeDuplicates,
        hideNsfw,
        hiddenNsfwCount,
        onToggleNsfw: () => setHideNsfw((value) => {
          const next = !value;
          writePref("gallery.hideNsfw", next);
          return next;
        }),
        selecting,
        embedded: embedded === true,
        onQuery: setQuery,
        onRoot: setRoot,
        onToggleBare: () => setIncludeBare((value) => !value),
        onToggleDuplicates: () => setMergeDuplicates((value) => !value),
        onToggleSelecting: () => selecting ? exitSelect() : setSelecting(true),
        onRefresh: () => gallery.reload(true, true),
        onTrash: () => setTrashOpen(true),
        facetWorkflow,
        facetCheckpoint,
        facetAspect,
        facetWorkflowOptions: facetWorkflow !== "" && !seenWorkflows.includes(facetWorkflow) ? [...seenWorkflows, facetWorkflow].sort() : seenWorkflows,
        onFacetWorkflow: (value) => setFacetWorkflow(value),
        onFacetCheckpoint: (value) => setFacetCheckpoint(value),
        onFacetAspect: (value) => setFacetAspect(value),
        onSketch: () => setEditorTarget({ mode: "sketch" }),
        onOpenSidebar: openInSidebar
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)("div", { className: "cfa-body", ref: gallery.scrollRef, children: [
      loading && visibleItems.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("div", { className: "cfa-hint", children: t("loading") }) : null,
      !loading && visibleItems.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("div", { className: "cfa-empty", children: emptyText }) : null,
      visibleItems.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("div", { className: "cfa-grid", children: visibleItems.map((item) => /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
        Card,
        {
          item,
          t,
          selecting,
          selected: selected.has(item.path),
          onToggle: toggleSelect,
          onOpen: (entry) => setActivePath(entry.path),
          onAction
        },
        item.path
      )) }) : null,
      items.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)("div", { className: "cfa-more", ref: gallery.sentinelRef, children: [
        loadingMore ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "cfa-hint", children: t("loading") }) : null,
        !loadingMore && hasMore ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("button", { type: "button", className: "cfa-chip", onClick: () => gallery.reload(false), children: t("loadMore") }) : null
      ] }) : null,
      truncated ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("div", { className: "cfa-hint", children: t("truncated") }) : null
    ] }),
    notice !== null ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("div", { className: `cfa-notice${notice.kind === "err" ? " err" : ""}`, children: notice.text }) : null,
    selecting ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      BulkBar,
      {
        t,
        selectedCount: selected.size,
        busy,
        onSelectAll: selectAllShown,
        onSelectNone: selectNone,
        onCompare: () => {
          const picked = selectedItems();
          const first = picked[0];
          const second = picked[1];
          if (picked.length === 2 && first !== void 0 && second !== void 0) setComparePair([first, second]);
        },
        onExport: () => {
          void bulkExport();
        },
        onRemove: () => setBulkConfirmOpen(true),
        onExit: exitSelect
      }
    ) : null,
    activeItem !== null ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      Lightbox,
      {
        item: activeItem,
        index: activeIndex,
        count: visibleItems.length,
        t,
        shortcutsDisabled: materialTarget !== null || pendingDelete !== null,
        onClose: () => setActivePath(null),
        onAction,
        onPrev: () => stepActive(-1),
        onNext: () => stepActive(1)
      }
    ) : null,
    editorTarget !== null ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      MaskEditor,
      {
        ...editorTarget.item === void 0 ? {} : { src: fileUrl(editorTarget.item.path) },
        initialMode: editorTarget.mode,
        t,
        onCancel: () => setEditorTarget(null),
        ...editorTarget.item === void 0 ? {} : {
          onDone: (mask) => onMaskDone(editorTarget.item, mask),
          onAnnotateDone: (result) => onAnnotateDone(editorTarget.item, result)
        },
        onSketchDone
      }
    ) : null,
    sendTarget !== null ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      SendToWorkflow,
      {
        item: sendTarget,
        t,
        onCancel: () => setSendTarget(null),
        onStarted: (message, promptId) => {
          setSendTarget(null);
          setNotice({ kind: "ok", text: message });
          if (promptId !== void 0) setWatching(promptId);
        }
      }
    ) : null,
    materialTarget !== null ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      PersonalEditor,
      {
        t,
        initial: {
          name: materialTarget.name.replace(/\.[^.]+$/, ""),
          role: "character",
          category: "\u76F8\u518C\u6536\u85CF",
          ...materialTarget.prompt === void 0 ? {} : { prompt: materialTarget.prompt },
          ...materialTarget.negativePrompt === void 0 ? {} : { negativePrompt: materialTarget.negativePrompt },
          fromAssetPath: materialTarget.path,
          fromAssetPreviewUrl: fileUrl(materialTarget.path)
        },
        onClose: () => setMaterialTarget(null),
        onSaved: (saved) => {
          setMaterialTarget(null);
          setNotice({ kind: "ok", text: `${t("savedAsMaterial")}${saved.name}` });
        }
      }
    ) : null,
    trashOpen ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      TrashModal,
      {
        t,
        onClose: () => setTrashOpen(false),
        onChanged: () => gallery.reload(true, true)
      }
    ) : null,
    comparePair !== null ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(CompareModal, { a: comparePair[0], b: comparePair[1], t, onClose: () => setComparePair(null) }) : null,
    pendingDelete !== null ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      ConfirmRemove,
      {
        item: pendingDelete,
        t,
        busy: busy === removeBusyKey,
        onCancel: () => {
          if (busy !== removeBusyKey) setPendingDelete(null);
        },
        onConfirm: () => {
          void confirmRemove();
        }
      }
    ) : null,
    bulkConfirmOpen && selecting ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      ConfirmBulkRemove,
      {
        count: selected.size,
        t,
        busy: busy === "bulk:delete",
        onCancel: () => {
          if (busy !== "bulk:delete") setBulkConfirmOpen(false);
        },
        onConfirm: () => {
          void bulkRemove();
        }
      }
    ) : null
  ] });
}

// packages/dsh/src/client/components/Workbench.tsx
var import_react27 = require("react");

// packages/core/src/foundation/contract-error.ts
var HOST_TEST_CONTEXT = Symbol.for("cwb.host.testContext");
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
function isHostContractError(error) {
  if (error instanceof HostContractError) return true;
  if (error === null || typeof error !== "object") return false;
  const bag = error;
  return bag.name === "HostContractError" && (bag.surface === "server" || bag.surface === "client") && typeof bag.capability === "string" && typeof bag.feature === "string" && typeof bag.expected === "string" && typeof bag.actual === "string";
}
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

// packages/dsh/src/client/host/compat/types.ts
function attachScopeEffect(scope, label, register) {
  if (typeof scope.effect === "function") {
    scope.effect(register, label);
  } else {
    register();
  }
}

// packages/dsh/src/client/host/compat/v02.ts
var TAB_ID = "comfyui-workbench:workbench";
function mountSidebarV02(ctx, deps) {
  const { handlers, recordContractError } = deps;
  let sidebar = null;
  ctx.inject?.(["betterSidebar"], (scope) => {
    const bag = scope ?? {};
    const service = scope?.betterSidebar ?? scope?.get?.("betterSidebar");
    if (service === void 0 && !("betterSidebar" in bag)) return;
    if (service === void 0 || service === null || typeof service.registerTab !== "function" || typeof service.openTab !== "function") {
      const feature = service === void 0 || service === null ? "service" : typeof service.registerTab !== "function" ? "registerTab" : "openTab";
      const err = new HostContractError({
        surface: "client",
        capability: "betterSidebar",
        feature,
        expected: "object({ registerTab: fn, openTab: fn })",
        actual: describeActual(service)
      });
      recordContractError(err, "degraded");
      console.warn(err.message);
      return;
    }
    attachScopeEffect(scope, "comfyui-workbench: better-sidebar tab", () => {
      try {
        const dispose = service.registerTab({
          id: TAB_ID,
          title: handlers.title,
          description: handlers.description,
          icon: handlers.renderTabIcon,
          order: 40,
          single: true,
          component: handlers.renderTab
        });
        sidebar = service;
        return () => {
          sidebar = null;
          dispose();
        };
      } catch (error) {
        recordContractError(new HostContractError({
          surface: "client",
          capability: "betterSidebar",
          feature: "registerTab()",
          expected: "disposer function",
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`
        }), "degraded");
        return () => {
        };
      }
    });
  });
  return {
    isActive: () => sidebar !== null,
    open: () => {
      if (sidebar === null) return false;
      try {
        sidebar.openTab({ type: TAB_ID });
        return true;
      } catch (error) {
        recordContractError(new HostContractError({
          surface: "client",
          capability: "betterSidebar",
          feature: "openTab",
          expected: "openTab({ type: string }) without error",
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`
        }), "degraded");
        return false;
      }
    }
  };
}
function navigateToConversationV02(layout) {
  if (layout.selectPanel === void 0) return;
  try {
    layout.selectPanel("conversation");
  } catch {
    layout.selectPanel(null);
  }
}

// packages/dsh/src/client/host/compat/v03.ts
var SIDEBAR_RIGHT_TAB_ID = "dsh-comfyui-workbench:workbench";
var SIDEBAR_RIGHT_KIND = "comfyui-workbench";
function resolveSidebarRightVisible(tabProps) {
  if (tabProps === void 0 || tabProps === null) return true;
  const useTabInfo = tabProps.useTabInfo;
  if (typeof useTabInfo === "function") {
    try {
      const info = useTabInfo();
      if (typeof info?.tab?.visible === "boolean") return info.tab.visible;
    } catch {
    }
  }
  return tabProps.visible !== false;
}
function mountSidebarV03(ctx, deps) {
  const { handlers, resolveSlots: resolveSlots2, recordContractError } = deps;
  let sidebarRight = null;
  ctx.inject?.(["sidebarRight", "sidebarRightTabs"], (scope) => {
    const bag = scope ?? {};
    const right = scope?.sidebarRight ?? scope?.get?.("sidebarRight");
    const tabs = scope?.sidebarRightTabs ?? scope?.get?.("sidebarRightTabs");
    const hasExplicitKey = "sidebarRight" in bag || "sidebarRightTabs" in bag;
    if (right === void 0 && tabs === void 0 && !hasExplicitKey) return;
    if (right === void 0 || right === null || typeof right.openTab !== "function") {
      const feature = right === void 0 || right === null ? "service" : "openTab";
      const err = new HostContractError({
        surface: "client",
        capability: "sidebarRight",
        feature,
        expected: "object({ openTab: fn })",
        actual: describeActual(right)
      });
      recordContractError(err, "degraded");
      console.warn(err.message);
      return;
    }
    if (tabs === void 0 || tabs === null || typeof tabs.register !== "function") {
      const feature = tabs === void 0 || tabs === null ? "service" : "register";
      const err = new HostContractError({
        surface: "client",
        capability: "sidebarRightTabs",
        feature,
        expected: "object({ register: fn })",
        actual: describeActual(tabs)
      });
      recordContractError(err, "degraded");
      console.warn(err.message);
      return;
    }
    attachScopeEffect(scope, "comfyui-workbench: sidebar-right tab", () => {
      let disposeTab;
      let disposeSlot;
      try {
        disposeTab = tabs.register({
          id: SIDEBAR_RIGHT_TAB_ID,
          kind: SIDEBAR_RIGHT_KIND,
          multiple: false,
          priority: "extension",
          title: () => handlers.title(),
          guide: [{
            id: "workbench",
            order: 40,
            title: handlers.title,
            description: handlers.description,
            icon: (props) => handlers.renderTabIcon(props?.size)
          }]
        });
        sidebarRight = right;
      } catch (error) {
        recordContractError(new HostContractError({
          surface: "client",
          capability: "sidebarRightTabs",
          feature: "register()",
          expected: "disposer function",
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`
        }), "degraded");
        return () => {
        };
      }
      let targetSlots;
      try {
        targetSlots = resolveSlots2(scope) ?? resolveSlots2(ctx);
      } catch {
        targetSlots = void 0;
      }
      if (targetSlots !== void 0) {
        try {
          disposeSlot = targetSlots.inject("sidebar.right.pane.tab", () => targetSlots.register(
            { name: "sidebar.right.pane.tab", key: SIDEBAR_RIGHT_TAB_ID },
            (tabProps = {}) => handlers.renderTab({
              visible: resolveSidebarRightVisible(tabProps)
            })
          ));
        } catch (error) {
          recordContractError(new HostContractError({
            surface: "client",
            capability: "slots",
            feature: "inject(sidebar.right.pane.tab)",
            expected: "successful slot registration",
            actual: `threw: ${error instanceof Error ? error.message : String(error)}`
          }), "degraded");
        }
      }
      return () => {
        sidebarRight = null;
        if (typeof disposeSlot === "function") disposeSlot();
        disposeTab?.();
      };
    });
  });
  return {
    isActive: () => sidebarRight !== null,
    open: () => {
      if (sidebarRight === null) return false;
      try {
        const mounted = typeof sidebarRight.mounted?.getSnapshot === "function" ? sidebarRight.mounted.getSnapshot() : "unknown";
        if (mounted === void 0) return false;
        sidebarRight.openTab(SIDEBAR_RIGHT_KIND);
        return true;
      } catch (error) {
        recordContractError(new HostContractError({
          surface: "client",
          capability: "sidebarRight",
          feature: "openTab",
          expected: "openTab(kind) without error",
          actual: `threw: ${error instanceof Error ? error.message : String(error)}`
        }), "degraded");
        return false;
      }
    }
  };
}
function tryNavigateToConversationV03(layout) {
  if (layout.panelInfo === void 0 || layout.selectPanel === void 0) return false;
  layout.selectPanel(null);
  return true;
}

// packages/dsh/src/client/host/props.ts
function str(value) {
  return typeof value === "string" ? value : void 0;
}
function textOf(content) {
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (block === null || typeof block !== "object") continue;
    const item = block;
    if (item.type !== "text") continue;
    if (typeof item.text === "string") parts.push(item.text);
  }
  return parts.join("\n");
}
function toolViewPropsFrom(host, onContractError) {
  if (host.phase !== void 0 && host.phase !== "preparing" && host.phase !== "start" && host.phase !== "result") {
    onContractError?.(new HostContractError({
      surface: "client",
      capability: "slot.tool.call.toolview",
      feature: "phase",
      expected: '"preparing" | "start" | "result"',
      actual: describeActual(host.phase)
    }));
  }
  if (host.block !== void 0 && (host.block === null || typeof host.block !== "object" || Array.isArray(host.block))) {
    onContractError?.(new HostContractError({
      surface: "client",
      capability: "slot.tool.call.toolview",
      feature: "block",
      expected: "object({ content, isError, argsRaw })",
      actual: describeActual(host.block)
    }));
  }
  const block = host.block !== null && typeof host.block === "object" ? host.block : {};
  if (block.content !== void 0 && !Array.isArray(block.content)) {
    onContractError?.(new HostContractError({
      surface: "client",
      capability: "slot.tool.call.toolview",
      feature: "block.content",
      expected: "Array<{ type, text }>",
      actual: describeActual(block.content)
    }));
  }
  const phase = host.phase === "result" ? "result" : host.phase === "start" ? "start" : "preparing";
  const error = block.error !== null && typeof block.error === "object" ? block.error : {};
  const errorCode = str(error.code);
  const call = block.call !== null && typeof block.call === "object" ? block.call : {};
  const argsRaw = str(block.argsRaw) ?? str(call.argsRaw) ?? "";
  return {
    callId: str(host.callId) ?? "",
    toolName: str(host.toolName) ?? "",
    phase,
    text: textOf(block.content) || textOf(host.content),
    isError: block.isError === true,
    ...errorCode === void 0 ? {} : { errorCode },
    argsRaw
  };
}
function composerStatusPropsFrom(host, _onContractError) {
  const sessionId = str(host.sessionId);
  return { ...sessionId === void 0 ? {} : { sessionId } };
}
function inputDockPropsFrom(host, onContractError) {
  const rawZone = host.inputZone ?? host.zone;
  if (rawZone !== void 0 && (rawZone === null || typeof rawZone !== "object" || Array.isArray(rawZone))) {
    onContractError?.(new HostContractError({
      surface: "client",
      capability: "slot.conversation.input.dock",
      feature: "inputZone",
      expected: "object({ session, input })",
      actual: describeActual(rawZone)
    }));
  }
  const zone = rawZone !== null && typeof rawZone === "object" ? rawZone : host;
  const input = zone.input !== null && typeof zone.input === "object" ? zone.input : {};
  const session = zone.session !== null && typeof zone.session === "object" ? zone.session : {};
  const draft = str(input.draft) ?? str(input.text) ?? str(host.draft) ?? "";
  const sessionId = str(session.id) ?? str(host.sessionId);
  return {
    ...sessionId === void 0 ? {} : { sessionId },
    draft
  };
}

// packages/dsh/src/client/host/slots.ts
var clientContracts = createHostContractCollector();
function getClientHostContractIssues() {
  return clientContracts.list();
}
function recordClientContractError(error, severity = "degraded") {
  return clientContracts.record(error, severity);
}
function clearClientHostContractIssues() {
  clientContracts.clear();
}
var PANEL_ID = "comfyui-workbench";
function resolveSlots(ctx) {
  const raw = ctx.get?.("slots");
  if (raw === void 0 || raw === null) return void 0;
  const slots = raw;
  if (typeof slots !== "object" || typeof slots.inject !== "function" || typeof slots.register !== "function") {
    const feature = typeof slots !== "object" ? "service" : typeof slots.inject !== "function" ? "inject" : "register";
    const err = new HostContractError({
      surface: "client",
      capability: "slots",
      feature,
      expected: "object({ inject: fn, register: fn })",
      actual: describeActual(typeof raw === "object" ? raw[feature] ?? raw : raw)
    });
    recordClientContractError(err, "fatal");
    throw err;
  }
  return slots;
}
function mountSlot(ctx, slotName, options, component, adapter) {
  const slots = resolveSlots(ctx);
  if (slots === void 0) return false;
  const onContractError = (error) => {
    recordClientContractError(error, "degraded");
  };
  const rendered = adapter === void 0 ? component : (hostProps) => component(adapter(hostProps, onContractError));
  try {
    slots.inject(slotName, () => slots.register({ ...options, name: slotName }, rendered));
  } catch (error) {
    const err = new HostContractError({
      surface: "client",
      capability: "slots",
      feature: `inject(${slotName})`,
      expected: "successful slot registration",
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`
    });
    recordClientContractError(err, "fatal");
    throw err;
  }
  return true;
}
function mountWorkbenchEntries(ctx, handlers) {
  const sidebarDeps = {
    handlers,
    resolveSlots,
    recordContractError: (error, severity = "degraded") => {
      recordClientContractError(error, severity);
    }
  };
  const sidebarV03 = mountSidebarV03(ctx, sidebarDeps);
  const sidebarV02 = mountSidebarV02(ctx, sidebarDeps);
  const openSidebar = () => {
    if (sidebarV03.isActive()) return sidebarV03.open();
    if (sidebarV02.isActive()) return sidebarV02.open();
    return false;
  };
  const slots = resolveSlots(ctx);
  if (slots === void 0) {
    console.warn("[comfyui-workbench] \u62FF\u4E0D\u5230 slots \u670D\u52A1\uFF0C\u5DE5\u4F5C\u6D41\u7BA1\u7406\u754C\u9762\u672A\u6CE8\u518C\u3002");
    return { openSidebar };
  }
  mountSlot(ctx, "sidebar.panellist", {
    id: PANEL_ID,
    order: 40,
    label: handlers.title
  }, handlers.renderPanelIcon);
  mountSlot(ctx, "main", {
    key: PANEL_ID
  }, handlers.renderMain);
  console.info("[comfyui-workbench] \u5DE5\u4F5C\u6D41\u7BA1\u7406\u754C\u9762\u5DF2\u6CE8\u518C\uFF08\u4FA7\u8FB9\u680F\u5165\u53E3 + \u4E3B\u9762\u677F\uFF09");
  return { openSidebar };
}
function mountToolView(ctx, toolName, component, adapter = toolViewPropsFrom) {
  return mountSlot(ctx, "tool.call.toolview", { key: toolName }, component, adapter);
}
function mountComposerStatus(ctx, id, component, order = 40, adapter = composerStatusPropsFrom) {
  return mountSlot(ctx, "conversation.input.left", { id, order }, component, adapter);
}
function mountInputDock(ctx, id, component, order = 40, adapter = inputDockPropsFrom) {
  return mountSlot(ctx, "conversation.input.dock", { id, order }, component, adapter);
}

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
function defaultEnabledPanels() {
  const out = {};
  for (const id of PANEL_COMPONENTS) out[id] = true;
  return out;
}

// packages/dsh/src/components/panel-terminal/client/Terminal.tsx
var import_react26 = require("react");

// packages/dsh/src/components/panel-terminal/client/buttons.ts
function terminalActions(input) {
  const { hasStatus, state, managed, busy } = input;
  if (!hasStatus) {
    return { canStart: false, canStop: false, canceling: false, stopDisabled: false, confirmBeforeStop: false };
  }
  if (state === "external") {
    return { canStart: false, canStop: false, canceling: false, stopDisabled: true, confirmBeforeStop: false };
  }
  if (state === "starting") {
    return { canStart: false, canStop: managed, canceling: managed, stopDisabled: false, confirmBeforeStop: false };
  }
  if (state === "failed") {
    return managed ? { canStart: false, canStop: true, canceling: false, stopDisabled: false, confirmBeforeStop: false } : { canStart: true, canStop: false, canceling: false, stopDisabled: false, confirmBeforeStop: false };
  }
  if (state === "unknown") {
    return { canStart: !managed, canStop: false, canceling: false, stopDisabled: false, confirmBeforeStop: false };
  }
  if (state === "ready" && managed) {
    return { canStart: false, canStop: true, canceling: false, stopDisabled: false, confirmBeforeStop: busy };
  }
  return { canStart: false, canStop: false, canceling: false, stopDisabled: false, confirmBeforeStop: false };
}

// packages/dsh/src/components/panel-terminal/client/styles.css
var styles_default6 = "/*\n * \u7EC8\u7AEF\u9762\u677F\u7684\u6837\u5F0F\u3002\n *\n * \u523B\u610F\u7528\u300C\u7EC8\u7AEF\u300D\u7684\u89C6\u89C9\u8BED\u8A00\u800C\u4E0D\u662F\u5361\u7247\uFF1A\u6DF1\u5E95\u3001\u7B49\u5BBD\u3001\u65E0\u5706\u89D2\u3001\u884C\u9AD8\u7D27\u3002\n * \u8FD9\u4E0D\u662F\u88C5\u9970\u504F\u597D \u2014\u2014 \u65E5\u5FD7\u8981\u80FD\u88AB\u626B\u8BFB\uFF0C\u884C\u8DDD\u548C\u5B57\u4F53\u6BD4\u914D\u8272\u91CD\u8981\u5F97\u591A\u3002\n *\n * \u6CE8\u5165\u65B9\u5F0F\uFF1A\u6784\u5EFA\u65F6\u6309\u6587\u672C\u5BFC\u5165\uFF08`loader: { '.css': 'text' }`\uFF09\uFF0C\u8FD0\u884C\u65F6\u7531\u9762\u677F\n * `<style>{TERMINAL_CSS}</style>` \u63D2\u8FDB\u9875\u9762\u3002\u5BA2\u6237\u7AEF\u662F esbuild \u6253\u6210\u7684\u5355\u6587\u4EF6\u3001\n * \u7ECF `__ModuleLoader__` \u52A0\u8F7D\uFF0C\u6CA1\u6709 HTML \u5165\u53E3\uFF0C\u6240\u4EE5\u53EA\u80FD\u8FD0\u884C\u65F6\u6CE8\u5165 \u2014\u2014 \u4F46**\u6837\u5F0F\u5185\u5BB9\u672C\u8EAB\n * \u7559\u5728\u72EC\u7ACB\u7684 .css \u6587\u4EF6\u91CC**\uFF0C\u4E0D\u5199\u6210 TS \u5B57\u7B26\u4E32\u5E38\u91CF\u3002\n */\n\n.cwt-root{display:flex;flex-direction:column;height:100%;min-height:0;background:#11151a;color:#cfd6de;font-family:ui-monospace,SFMono-Regular,\"SF Mono\",Menlo,Consolas,\"Liberation Mono\",monospace}\n.cwt-bar{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid #232a32;flex-shrink:0;flex-wrap:wrap}\n.cwt-state{font-size:11px;letter-spacing:.04em;text-transform:uppercase;padding:2px 7px;border:1px solid #2c353f;border-radius:3px;color:#8b98a6}\n.cwt-state-ready{color:#5ec98a;border-color:#2c5140}\n.cwt-state-starting{color:#e0b354;border-color:#5a4a24}\n.cwt-state-failed{color:#e0705f;border-color:#5c322c}\n.cwt-state-external{color:#7f8b99;border-color:#333c46}\n.cwt-meta{font-size:11px;color:#6d7987}\n.cwt-filter{flex:1;min-width:120px;background:#0c1014;border:1px solid #232a32;border-radius:3px;color:#cfd6de;font:inherit;font-size:12px;padding:4px 8px;outline:none}\n.cwt-filter:focus{border-color:#3d4a58}\n.cwt-btn{background:#171d24;border:1px solid #232a32;border-radius:3px;color:#9aa7b5;font:inherit;font-size:11px;padding:4px 10px;cursor:pointer}\n.cwt-btn:hover{color:#cfd6de;border-color:#3d4a58}\n.cwt-btn.on{color:#79b8e0;border-color:#35506a;background:#16202a}\n.cwt-btn-primary{color:#8fd0a0;border-color:#2f5a3f;background:#14201a}\n.cwt-btn-primary:hover{color:#b6e6c3;border-color:#3f7a55}\n.cwt-btn-warn{color:#e0b080;border-color:#5a3f2f;background:#201814}\n.cwt-btn-warn:hover{color:#f2c79a;border-color:#7a5535}\n.cwt-btn:disabled{cursor:not-allowed;opacity:.45}\n.cwt-btn:disabled:hover{color:#9aa7b5;border-color:#232a32}\n.cwt-tip{display:inline-flex}\n.cwt-confirm{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 12px;background:#201814;border-bottom:1px solid #4a3324;font-size:12px}\n.cwt-confirm-text{flex:1;color:#f2c79a}\n.cwt-action-note{padding:5px 12px;font-size:11px;color:#8fd0a0;background:#14201a;border-bottom:1px solid #263f2f}\n.cwt-action-note.err{color:#e08a7a;background:#241514;border-bottom-color:#4c2824}\n.cwt-note{padding:4px 12px;font-size:11px;color:#8a6f3a;background:#1b1810;border-bottom:1px solid #2a2418}\n.cwt-hint{padding:10px 12px;font-size:12px;color:#75818f;line-height:1.5}\n.cwt-box{flex:1;min-height:0;overflow-y:auto;padding:8px 0;font-size:12px;line-height:1.45}\n.cwt-line{display:flex;padding:0 12px;white-space:pre-wrap;word-break:break-word}\n.cwt-line:hover{background:#161c23}\n.cwt-line.err .cwt-text{color:#b8938a}\n.cwt-text{flex:1;min-width:0}\n.cwt-box::-webkit-scrollbar{width:10px}\n.cwt-box::-webkit-scrollbar-thumb{background:#2a333d;border-radius:5px}\n.cwt-box::-webkit-scrollbar-track{background:transparent}\n";

// packages/dsh/src/components/panel-terminal/client/Terminal.tsx
var import_jsx_runtime30 = require("react/jsx-runtime");
var POLL_MS2 = 1e3;
var MAX_RENDER = 2e3;
function Terminal({ t, visible, onOpenCloud }) {
  const [lines, setLines] = (0, import_react26.useState)([]);
  const [status, setStatus] = (0, import_react26.useState)(void 0);
  const [localService, setLocalService] = (0, import_react26.useState)(true);
  const [dropped, setDropped] = (0, import_react26.useState)(0);
  const [following, setFollowing] = (0, import_react26.useState)(true);
  const [filter, setFilter] = (0, import_react26.useState)("");
  const [paused, setPaused] = (0, import_react26.useState)(false);
  const [busy, setBusy] = (0, import_react26.useState)(false);
  const [confirmStop, setConfirmStop] = (0, import_react26.useState)(false);
  const [actionBusy, setActionBusy] = (0, import_react26.useState)("");
  const [actionNote, setActionNote] = (0, import_react26.useState)(null);
  const cursor = (0, import_react26.useRef)(0);
  const epochRef = (0, import_react26.useRef)("");
  const inflight = (0, import_react26.useRef)(false);
  const mountedRef = (0, import_react26.useRef)(true);
  const boxRef = (0, import_react26.useRef)(null);
  (0, import_react26.useEffect)(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  (0, import_react26.useEffect)(() => {
    if (actionNote === null) return void 0;
    const timer = setTimeout(() => setActionNote(null), 2500);
    return () => clearTimeout(timer);
  }, [actionNote]);
  const pull = (0, import_react26.useCallback)(async () => {
    if (inflight.current) return;
    inflight.current = true;
    let repull = false;
    try {
      const res = await fetch(`${API}/terminal?since=${cursor.current}`, {
        headers: { Accept: "application/json" }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.ok) return;
      setStatus((prev) => prev !== void 0 && prev.state === data.status.state && prev.managed === data.status.managed && prev.pid === data.status.pid && prev.detail === data.status.detail ? prev : data.status);
      setBusy(data.busy === true);
      if (data.capabilities?.localService !== void 0) {
        setLocalService(data.capabilities.localService !== false);
      } else if (data.status.detail?.startsWith("cloud:") === true) {
        setLocalService(false);
      } else {
        setLocalService(true);
      }
      setDropped(data.dropped);
      if (epochRef.current === "") {
        epochRef.current = data.epoch;
      } else if (data.epoch !== epochRef.current) {
        epochRef.current = data.epoch;
        cursor.current = 0;
        setLines([]);
        repull = true;
        return;
      }
      if (data.lines.length > 0) {
        cursor.current = data.cursor;
        setLines((prev) => {
          const merged = [...prev, ...data.lines];
          return merged.length > MAX_RENDER ? merged.slice(-MAX_RENDER) : merged;
        });
      } else {
        cursor.current = data.cursor;
      }
    } catch {
    } finally {
      inflight.current = false;
      if (repull && mountedRef.current) void pull();
    }
  }, []);
  (0, import_react26.useEffect)(() => {
    if (!visible || paused) return void 0;
    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void pull();
    };
    tick();
    const timer = setInterval(tick, POLL_MS2);
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") tick();
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [visible, paused, pull]);
  (0, import_react26.useEffect)(() => {
    if (!following) return;
    const box = boxRef.current;
    if (box !== null) box.scrollTop = box.scrollHeight;
  }, [lines, following]);
  const onScroll = () => {
    const box = boxRef.current;
    if (box === null) return;
    setFollowing(box.scrollHeight - box.scrollTop - box.clientHeight < 24);
  };
  const clear = async () => {
    if (actionBusy !== "") return;
    setActionBusy("clear");
    try {
      const res = await fetch(`${API}/terminal`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setActionNote({ kind: "err", text: typeof body?.message === "string" ? body.message : `HTTP ${res.status}` });
        return;
      }
      setLines([]);
      cursor.current = 0;
      setDropped(0);
    } catch (error) {
      setActionNote({ kind: "err", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setActionBusy("");
    }
  };
  const start = async () => {
    if (actionBusy !== "") return;
    setActionBusy("start");
    setConfirmStop(false);
    try {
      const res = await fetch(`${API}/terminal?action=start`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setActionNote({ kind: "err", text: typeof body?.message === "string" ? body.message : `HTTP ${res.status}` });
      }
    } catch (error) {
      setActionNote({ kind: "err", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setActionBusy("");
      void pull();
    }
  };
  const execStop = async () => {
    if (actionBusy !== "") return;
    setConfirmStop(false);
    setActionBusy("stop");
    try {
      const res = await fetch(`${API}/terminal?action=stop`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setActionNote({ kind: "err", text: typeof body?.message === "string" ? body.message : `HTTP ${res.status}` });
      }
    } catch (error) {
      setActionNote({ kind: "err", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setActionBusy("");
      void pull();
    }
  };
  const stop = () => {
    const actions2 = terminalActions({ hasStatus: status !== void 0, state, managed, busy });
    if (actions2.confirmBeforeStop && !confirmStop) {
      setConfirmStop(true);
      return;
    }
    void execStop();
  };
  const shown = filter.trim() === "" ? lines : lines.filter((line) => line.text.toLowerCase().includes(filter.trim().toLowerCase()));
  const copyLogs = async () => {
    if (shown.length === 0) return;
    try {
      await copyTextToClipboard(shown.map((line) => line.text).join("\n"));
      setActionNote({ kind: "ok", text: t("termCopied") });
    } catch (error) {
      setActionNote({ kind: "err", text: error instanceof Error ? error.message : String(error) });
    }
  };
  const managed = status?.managed === true;
  const state = status?.state ?? "unknown";
  const cloudName = status?.detail?.startsWith("cloud:") === true ? status.detail.slice("cloud:".length) : "Cloud";
  const isCloud = !localService;
  const hint = isCloud ? "" : status === void 0 ? t("termConnecting") : state === "external" ? lines.length > 0 ? t("termNotManaged") : t("termNoLog") : state === "failed" ? status.detail ?? t("termFailed") : state === "starting" ? t("termStarting") : state === "unknown" ? lines.length > 0 ? t("termLogOnly") : t("termNotStarted") : lines.length === 0 ? t("termEmpty") : "";
  const actions = isCloud ? { canStart: false, canStop: false, canceling: false, stopDisabled: false, confirmBeforeStop: false } : terminalActions({ hasStatus: status !== void 0, state, managed, busy });
  return /* @__PURE__ */ (0, import_jsx_runtime30.jsxs)("div", { className: "cwt-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("style", { children: styles_default6 }),
    /* @__PURE__ */ (0, import_jsx_runtime30.jsxs)("div", { className: "cwt-bar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("span", { className: `cwt-state cwt-state-${state === "external" ? "external" : state}`, children: state === "external" ? t("termExternal") : state }),
      status?.pid !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime30.jsxs)("span", { className: "cwt-meta", children: [
        "pid ",
        status.pid
      ] }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)(
        "input",
        {
          className: "cwt-filter",
          value: filter,
          placeholder: t("termFilter"),
          onChange: (event) => setFilter(event.target.value)
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("button", { type: "button", className: `cwt-btn${paused ? " on" : ""}`, onClick: () => setPaused((value) => !value), children: paused ? t("termResume") : t("termPause") }),
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("button", { type: "button", className: `cwt-btn${following ? " on" : ""}`, onClick: () => setFollowing(true), children: t("termFollow") }),
      actions.canStart ? /* @__PURE__ */ (0, import_jsx_runtime30.jsx)(
        "button",
        {
          type: "button",
          className: "cwt-btn cwt-btn-primary",
          disabled: actionBusy !== "",
          onClick: () => {
            void start();
          },
          children: t("termStart")
        }
      ) : null,
      actions.canStop ? /* @__PURE__ */ (0, import_jsx_runtime30.jsx)(
        "button",
        {
          type: "button",
          className: "cwt-btn cwt-btn-warn",
          disabled: actionBusy !== "",
          onClick: stop,
          children: actions.canceling ? t("termCancelStart") : t("termStop")
        }
      ) : null,
      actions.stopDisabled ? (
        // 外面包一层 span：disabled 按钮在 Chrome 上不触发 hover，title 写了也看不到。
        /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("span", { className: "cwt-tip", title: t("termStopExternal"), children: /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("button", { type: "button", className: "cwt-btn", disabled: true, children: t("termStop") }) })
      ) : null,
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("button", { type: "button", className: "cwt-btn", disabled: shown.length === 0, onClick: () => {
        void copyLogs();
      }, children: t("termCopy") }),
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("button", { type: "button", className: "cwt-btn", disabled: actionBusy !== "", onClick: () => {
        void clear();
      }, children: t("termClear") })
    ] }),
    confirmStop && actions.canStop ? /* @__PURE__ */ (0, import_jsx_runtime30.jsxs)("div", { className: "cwt-confirm", children: [
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("span", { className: "cwt-confirm-text", children: t("termStopBusy") }),
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("button", { type: "button", className: "cwt-btn", disabled: actionBusy !== "", onClick: () => setConfirmStop(false), children: t("cancel") }),
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("button", { type: "button", className: "cwt-btn cwt-btn-warn", disabled: actionBusy !== "", onClick: () => {
        void execStop();
      }, children: t("termStopConfirm") })
    ] }) : null,
    actionNote !== null ? /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("div", { className: `cwt-action-note${actionNote.kind === "err" ? " err" : ""}`, children: actionNote.text }) : null,
    dropped > 0 ? /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("div", { className: "cwt-note", children: t("termDropped").replace("{n}", String(dropped)) }) : null,
    isCloud ? /* @__PURE__ */ (0, import_jsx_runtime30.jsxs)("div", { className: "cwt-hint", children: [
      /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("span", { children: t("cloudTerminalNotice").replace("{name}", cloudName) }),
      onOpenCloud !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime30.jsxs)(import_jsx_runtime30.Fragment, { children: [
        " ",
        /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("button", { type: "button", className: "cwt-btn", onClick: onOpenCloud, children: t("cloudManageBtn") })
      ] }) : null
    ] }) : null,
    hint !== "" ? /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("div", { className: "cwt-hint", children: hint }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime30.jsxs)("div", { className: "cwt-box", ref: boxRef, onScroll, children: [
      shown.map((line) => /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("div", { className: `cwt-line${line.stream === "err" ? " err" : ""}`, children: /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("span", { className: "cwt-text", children: line.text }) }, line.seq)),
      shown.length === 0 && lines.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime30.jsx)("div", { className: "cwt-hint", children: t("termNoMatch") }) : null
    ] })
  ] });
}

// packages/dsh/src/client/components/Workbench.tsx
var import_jsx_runtime31 = require("react/jsx-runtime");
function Workbench({ t, visible, embedded, goToConversation, openSidebar }) {
  const [tab, setTab] = (0, import_react27.useState)("assets");
  const [enabled, setEnabled] = (0, import_react27.useState)(() => defaultEnabledPanels());
  const [serverIssues, setServerIssues] = (0, import_react27.useState)([]);
  const [bannerDismissed, setBannerDismissed] = (0, import_react27.useState)(false);
  const [cloudTick, setCloudTick] = (0, import_react27.useState)(0);
  (0, import_react27.useEffect)(() => {
    if (!visible) return void 0;
    let alive = true;
    fetchConfig().then((config) => {
      if (!alive) return;
      if (config.components !== void 0) setEnabled(config.components);
      if (Array.isArray(config.hostContractErrors)) setServerIssues(config.hostContractErrors);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [visible, cloudTick]);
  const contractIssues = [...serverIssues];
  for (const issue of getClientHostContractIssues()) {
    const dup = contractIssues.some((item) => item.surface === issue.surface && item.capability === issue.capability && item.feature === issue.feature && item.expected === issue.expected && item.actual === issue.actual);
    if (!dup) contractIssues.push(issue);
  }
  const anyMaterialPackOn = MATERIAL_SUB_COMPONENTS.some((key) => enabled[key] !== false);
  const available = WORKBENCH_TABS.filter((item) => {
    if (enabled[item.component] === false) return false;
    if (item.component === "panel.materials" && !anyMaterialPackOn) return false;
    return true;
  });
  const current = available.some((item) => item.id === tab) ? tab : available[0]?.id;
  return /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("div", { className: "cwb-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("style", { children: [styles_default, styles_default2, styles_default4, styles_default3].join("\n") }),
    contractIssues.length > 0 && !bannerDismissed ? /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("aside", { className: "cwb-contract-banner", role: "alert", children: [
      /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("div", { className: "cwb-contract-head", children: [
        /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("strong", { children: [
          t("hostContractTitle"),
          " (",
          contractIssues.length,
          ")"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("button", { type: "button", className: "cwf-ghost", onClick: () => setBannerDismissed(true), children: t("hostContractDismiss") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("ul", { className: "cwb-contract-list", children: contractIssues.map((issue, idx) => /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("li", { className: "cwb-contract-item", children: [
        /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("code", { children: [
          "[",
          issue.surface,
          "] ",
          issue.capability,
          ".",
          issue.feature
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("span", { children: [
          issue.expected,
          " \u2260 ",
          issue.actual
        ] })
      ] }, `${issue.surface}:${issue.capability}:${issue.feature}:${idx}`)) }),
      /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("div", { className: "cwf-hint", children: t("hostContractHint") })
    ] }) : null,
    available.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("div", { className: "cwf-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("div", { className: "cwf-empty-title", children: t("allPanelsOff") }),
      /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("div", { children: t("allPanelsOffHint") })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)(import_jsx_runtime31.Fragment, { children: [
      available.length > 1 ? /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("nav", { className: "cwb-tabs", role: "tablist", "aria-label": "\u5DE5\u4F5C\u53F0", children: available.map((item) => /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": current === item.id,
          className: `cwb-tab${current === item.id ? " on" : ""}`,
          onClick: () => setTab(item.id),
          children: t(item.label)
        },
        item.id
      )) }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("div", { className: "cwb-body", children: current === "assets" ? /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(Gallery, { t, visible, ...embedded === true ? { embedded } : {}, goToConversation, openSidebar }) : current === "workflow" ? /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(WorkflowAdmin, { t, visible, goToConversation, onOpenCloud: () => setTab("cloud") }) : current === "materials" ? /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(MaterialsPanel, { t, visible, goToConversation }) : current === "tags" ? /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(TagsPanel, { t, visible, goToConversation }) : current === "cloud" ? /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(CloudPanel, { t, onModeChanged: () => setCloudTick((n) => n + 1) }) : current === "terminal" ? /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(Terminal, { t, visible, onOpenCloud: () => setTab("cloud") }) : null })
    ] })
  ] });
}

// packages/dsh/src/client/components/ComposerStatusDot.tsx
var import_react28 = require("react");

// packages/dsh/src/client/components/ComposerStatusDot.css
var ComposerStatusDot_default = "/* \u8F93\u5165\u6846\u65C1\u7684\u8FF7\u4F60\u72B6\u6001\u70B9\uFF08`.cst-` \u524D\u7F00\uFF09\u3002\u523B\u610F\u505A\u8584\uFF1A\u8FD9\u6761\u69FD\u4F4D\u5728\u5DE5\u5177\u680F\u91CC\uFF0C\u5BBD\u4E00\u70B9\u5C31\u6362\u884C\u3002 */\n\n.cst-root{position:relative;display:inline-flex;align-items:center}\n.cst-dot{display:inline-flex;align-items:center;gap:5px;padding:2px 7px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:11px;line-height:1.6;cursor:pointer}\n.cst-dot:hover{color:var(--dsw-alias-label-primary,inherit);border-color:var(--dsw-alias-border-l3,rgba(127,127,127,.5))}\n.cst-point{width:6px;height:6px;border-radius:50%;background:#8b949e;flex:0 0 auto}\n.cst-ok .cst-point{background:#4ea86b}\n.cst-wait .cst-point{background:#d6a13a}\n.cst-busy .cst-point{background:#4b8fd6}\n.cst-ext .cst-point{background:#9a7bd0}\n.cst-bad .cst-point{background:#c9564f}\n.cst-idle .cst-point{background:#8b949e}\n.cst-label{white-space:nowrap}\n.cst-menu{position:absolute;bottom:calc(100% + 6px);left:0;min-width:150px;padding:4px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));border-radius:8px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1,#fff));color:var(--dsw-alias-label-primary,#1f2023);box-shadow:0 6px 20px rgba(0,0,0,.16);z-index:60;display:flex;flex-direction:column}\n.cst-item{display:block;width:100%;box-sizing:border-box;padding:6px 8px;border-radius:6px;font-size:12px;color:var(--dsw-alias-label-primary,inherit);text-decoration:none;text-align:left;background:transparent;border:0;font-family:inherit;cursor:pointer}\n.cst-item:hover{background:rgba(127,127,127,.14)}\n";

// packages/dsh/src/client/components/ComposerStatusDot.tsx
var import_jsx_runtime32 = require("react/jsx-runtime");
var POLL_MS3 = 5e3;
function statusLabel(state, running) {
  if (running > 0) return `\u51FA\u56FE\u4E2D ${running}`;
  if (state === "ready") return "\u5728\u7EBF";
  if (state === "starting") return "\u542F\u52A8\u4E2D";
  if (state === "external") return "\u5916\u90E8\u5B9E\u4F8B";
  if (state === "failed") return "\u79BB\u7EBF";
  return "\u672A\u77E5";
}
function dotKind(state, running) {
  if (running > 0) return "busy";
  if (state === "ready") return "ok";
  if (state === "starting") return "wait";
  if (state === "external") return "ext";
  if (state === "failed") return "bad";
  return "idle";
}
function ComposerStatusDot(props) {
  const [state, setState] = (0, import_react28.useState)(void 0);
  const [failed, setFailed] = (0, import_react28.useState)(false);
  const [running, setRunning] = (0, import_react28.useState)(0);
  const [cloudName, setCloudName] = (0, import_react28.useState)(null);
  const [open, setOpen] = (0, import_react28.useState)(false);
  const [busy, setBusy] = (0, import_react28.useState)(false);
  const timerRef = (0, import_react28.useRef)(null);
  const rootRef = (0, import_react28.useRef)(null);
  (0, import_react28.useEffect)(() => {
    if (!open || typeof document === "undefined") return void 0;
    const onPointerDown = (event) => {
      const target = event.target;
      if (rootRef.current !== null && target !== null && !rootRef.current.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);
  (0, import_react28.useEffect)(() => {
    let alive = true;
    let inflight = false;
    const schedule = () => {
      if (!alive) return;
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        void pull();
      }, POLL_MS3);
    };
    const pull = async () => {
      if (!alive || inflight) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        schedule();
        return;
      }
      inflight = true;
      try {
        const res = await fetch(`${API}/service/stats`);
        if (!res.ok) return;
        const data = await res.json();
        if (!alive || data.ok !== true) return;
        setState(data.service?.state);
        setFailed(false);
        setCloudName(data.mode === "cloud" ? data.activeCloud?.name ?? "Cloud" : null);
        const active = Array.isArray(data.active) ? data.active : [];
        setRunning(active.filter((row) => row.state === "running" || row.state === "queued").length);
      } catch {
        if (alive) setFailed(true);
      } finally {
        inflight = false;
        schedule();
      }
    };
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") void pull();
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
    void pull();
    return () => {
      alive = false;
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  const effective = failed ? "failed" : state;
  const label = failed ? "\u672A\u8FDE\u63A5" : cloudName !== null && running === 0 ? `\u2601\uFE0F \u4E91\u7AEF\u5728\u7EBF \xB7 ${cloudName}` : statusLabel(effective, running);
  const kind = dotKind(effective, running);
  const canStart = cloudName === null && (effective === "unknown" || effective === "failed" || failed) && !busy;
  const start = async () => {
    setBusy(true);
    try {
      await fetch(`${API}/service/start`, { method: "POST" });
    } catch {
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime32.jsxs)("div", { ref: rootRef, className: "cst-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("style", { children: ComposerStatusDot_default }),
    /* @__PURE__ */ (0, import_jsx_runtime32.jsxs)(
      "button",
      {
        type: "button",
        className: `cst-dot cst-${kind}`,
        title: failed ? "\u63D2\u4EF6\u63A5\u53E3\u4E0D\u53EF\u7528" : props.sessionId === void 0 ? label : `${label} \xB7 \u4F1A\u8BDD ${props.sessionId.slice(0, 6)}`,
        onClick: () => setOpen((value) => !value),
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("span", { className: "cst-point" }),
          /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("span", { className: "cst-label", children: label })
        ]
      }
    ),
    open ? /* @__PURE__ */ (0, import_jsx_runtime32.jsxs)("div", { className: "cst-menu", children: [
      canStart ? /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("button", { type: "button", className: "cst-item", onClick: () => {
        setOpen(false);
        void start();
      }, children: "\u542F\u52A8 ComfyUI" }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime32.jsx)(
        "button",
        {
          type: "button",
          className: "cst-item",
          onClick: () => {
            setOpen(false);
            props.onOpenWorkbench?.();
          },
          children: "\u6253\u5F00\u5DE5\u4F5C\u53F0"
        }
      )
    ] }) : null
  ] });
}

// packages/dsh/src/client/components/ToolRunCard.tsx
var import_react29 = require("react");

// packages/dsh/src/client/components/ToolRunCard.css
var ToolRunCard_default = "/* \u5BF9\u8BDD\u6D41\u91CC\u7684\u51FA\u56FE\u5361\u7247\uFF08`.ctv-` \u524D\u7F00\uFF09\u3002\u989C\u8272\u8DDF\u5DE5\u4F5C\u53F0\u4E00\u81F4\uFF0C\u6DF1\u6D45\u4E24\u5957\u90FD\u7531\u5BBF\u4E3B\u4E3B\u9898\u51B3\u5B9A\u3002 */\n\n.ctv-card{border:1px solid rgba(127,127,127,.28);border-radius:8px;padding:8px 10px;background:rgba(127,127,127,.06);display:flex;flex-direction:column;gap:6px;max-width:520px}\n.ctv-head{display:flex;align-items:center;gap:8px;font-size:12px;line-height:1.4}\n.ctv-tool{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;opacity:.75}\n.ctv-state{font-size:11px;padding:1px 6px;border-radius:999px;border:1px solid rgba(127,127,127,.35)}\n.ctv-state.err{border-color:rgba(220,90,90,.6);color:#d97575}\n.ctv-meta{font-size:11px;opacity:.7}\n.ctv-id{margin-left:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;opacity:.45}\n.ctv-bar{height:3px;border-radius:999px;background:rgba(127,127,127,.22);overflow:hidden}\n.ctv-bar>span{display:block;height:100%;background:#79b8e0;transition:width .3s ease}\n.ctv-preview{width:100%;max-width:320px;border-radius:6px;image-rendering:auto;opacity:.9}\n.ctv-shots{display:flex;flex-wrap:wrap;gap:6px}\n.ctv-shot{display:block;line-height:0}\n.ctv-media{width:132px;height:132px;object-fit:cover;border-radius:6px;border:1px solid rgba(127,127,127,.25)}\n.ctv-err{font-size:12px;color:#d97575;white-space:pre-wrap;word-break:break-word}\n.ctv-note{font-size:11px;opacity:.65;white-space:pre-wrap;word-break:break-word}\n";

// packages/dsh/src/client/components/ToolRunCard.tsx
var import_jsx_runtime33 = require("react/jsx-runtime");
var POLL_MS4 = 2e3;
var START_POLL_MS = 1200;
function expectedCountFromArgs(argsRaw) {
  const trimmed = argsRaw.trim();
  if (trimmed === "" || trimmed[0] !== "{") return 0;
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed.runs) && parsed.runs.length > 0) return parsed.runs.length;
    if (parsed.grid !== null && typeof parsed.grid === "object" && !Array.isArray(parsed.grid)) {
      const dims = Object.values(parsed.grid);
      if (dims.length > 0 && dims.every((item) => Array.isArray(item) && item.length > 0)) {
        const product = dims.reduce((acc, item) => acc * item.length, 1);
        if (product > 0 && product <= 20) return product;
      }
    }
    if (typeof parsed.count === "number" && Number.isFinite(parsed.count) && parsed.count >= 1) {
      return Math.min(20, Math.round(parsed.count));
    }
  } catch {
  }
  return 0;
}
function isTerminalState(state) {
  return state === "done" || state === "failed" || state === "cancelled" || state === "unknown";
}
function collectPaths(list, out, seen) {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    const p = typeof item === "string" ? item : item !== null && typeof item === "object" && typeof item.path === "string" ? item.path : "";
    if (p !== "" && !seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
}
function parseToolResult(text) {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed[0] !== "{") return void 0;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === "object" ? parsed : void 0;
  } catch {
    return void 0;
  }
}
function artifactPathsOf(result) {
  if (result === void 0) return [];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  collectPaths(result.artifacts, out, seen);
  if (Array.isArray(result.results)) {
    for (const item of result.results) {
      if (item !== null && typeof item === "object") collectPaths(item.artifacts, out, seen);
    }
  }
  return out;
}
function trackedPromptIdsOf(result) {
  if (result === void 0 || result.ok === false) return [];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (id) => {
    if (typeof id === "string" && id !== "" && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  if (result.pending === true) push(result.promptId);
  if (Array.isArray(result.results) && result.results.length > 0) {
    for (const item of result.results) {
      if (item === null || typeof item !== "object" || item.ok === false) continue;
      const hasArtifacts = Array.isArray(item.artifacts) && item.artifacts.length > 0;
      if (item.pending === true || !hasArtifacts) push(item.promptId);
    }
    return out;
  }
  if (Array.isArray(result.promptIds) && result.promptIds.length > 0) {
    const hasTopArtifacts = Array.isArray(result.artifacts) && result.artifacts.length > 0;
    if (!hasTopArtifacts) {
      for (const id of result.promptIds) push(id);
    }
  }
  return out;
}
function isVideoPath(path) {
  return /\.(mp4|webm|mkv|avi|mov)$/i.test(path);
}
function ToolRunCard(props) {
  const { callId, toolName, phase, text, isError, errorCode, argsRaw } = props;
  const result = phase === "result" ? parseToolResult(text) : void 0;
  const resultTrackedIds = (0, import_react29.useMemo)(
    () => phase === "result" && !isError ? trackedPromptIdsOf(result) : [],
    [phase, isError, result]
  );
  const resultTrackedKey = resultTrackedIds.join(",");
  const resultTracking = resultTrackedIds.length > 0;
  const startTracking = phase === "start" && !isError && callId !== "";
  const expectedBatchTotal = (0, import_react29.useMemo)(() => expectedCountFromArgs(argsRaw), [argsRaw]);
  const done = (0, import_react29.useMemo)(() => artifactPathsOf(result), [result]);
  const [callRunIds, setCallRunIds] = (0, import_react29.useState)([]);
  const [snapshots, setSnapshots] = (0, import_react29.useState)({});
  const [brokenKey, setBrokenKey] = (0, import_react29.useState)("");
  const timerRef = (0, import_react29.useRef)(null);
  (0, import_react29.useEffect)(() => {
    if (!startTracking) return void 0;
    let alive = true;
    const pullByCall = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const res = await fetch(`${API}/run-status?callId=${encodeURIComponent(callId)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!alive || data.ok !== true || !Array.isArray(data.runs)) return;
        const ids = [];
        const nextMap = {};
        for (const snap of data.runs) {
          if (typeof snap.promptId === "string" && snap.promptId !== "") {
            ids.push(snap.promptId);
            nextMap[snap.promptId] = snap;
          }
        }
        if (ids.length > 0) {
          setCallRunIds((prev) => prev.join(",") === ids.join(",") ? prev : ids);
          setSnapshots((prev) => ({ ...prev, ...nextMap }));
        }
      } catch {
      }
    };
    void pullByCall();
    const quickTimer = setTimeout(() => {
      void pullByCall();
    }, 350);
    const interval = setInterval(() => {
      void pullByCall();
    }, START_POLL_MS);
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void pullByCall();
      }
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      clearTimeout(quickTimer);
      clearInterval(interval);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [startTracking, callId]);
  (0, import_react29.useEffect)(() => {
    if (!resultTracking) return void 0;
    let alive = true;
    const ids = resultTrackedKey.split(",").filter(Boolean);
    const stopTimer = () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
    const pull = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const endpoint = ids.length === 1 ? `${API}/run-status?promptId=${encodeURIComponent(ids[0])}` : `${API}/run-status?promptIds=${encodeURIComponent(ids.join(","))}`;
        const res = await fetch(endpoint);
        if (!res.ok) return;
        const data = await res.json();
        if (!alive || data.ok !== true) return;
        const incoming = Array.isArray(data.runs) ? data.runs : [{ ...data, promptId: data.promptId ?? ids[0] }];
        const nextMap = {};
        for (const snap of incoming) {
          if (typeof snap.promptId === "string" && snap.promptId !== "") nextMap[snap.promptId] = snap;
        }
        setSnapshots((prev) => ({ ...prev, ...nextMap }));
        const settled = ids.every((id) => {
          const snap = nextMap[id];
          return snap !== void 0 && (!snap.found || isTerminalState(snap.state));
        });
        if (settled) stopTimer();
      } catch {
      }
    };
    void pull();
    timerRef.current = setInterval(() => {
      void pull();
    }, POLL_MS4);
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible" && timerRef.current !== null) {
        void pull();
      }
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      stopTimer();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [resultTracking, resultTrackedKey]);
  const trackedIds = phase === "result" ? resultTrackedIds : callRunIds;
  const tracking = phase === "result" ? resultTracking : startTracking && callRunIds.length > 0;
  const trackedSnaps = trackedIds.map((id) => snapshots[id]).filter((snap) => snap !== void 0);
  const preDoneCount = Array.isArray(result?.results) ? result.results.filter((item) => item.ok !== false && Array.isArray(item.artifacts) && item.artifacts.length > 0).length : 0;
  const preFailedCount = Array.isArray(result?.results) ? result.results.filter((item) => item.ok === false).length : typeof result?.failed === "number" ? result.failed : 0;
  const liveDoneCount = trackedSnaps.filter((snap) => snap.state === "done").length;
  const liveFailedCount = trackedSnaps.filter((snap) => snap.state === "failed").length;
  const liveCancelledCount = trackedSnaps.filter((snap) => snap.state === "cancelled").length;
  const liveUnknownCount = trackedSnaps.filter((snap) => !snap.found || snap.state === "unknown").length;
  const doneTotal = preDoneCount + liveDoneCount;
  const failedTotal = preFailedCount + liveFailedCount;
  const totalCount = phase === "result" ? Array.isArray(result?.results) && result.results.length > 0 ? result.results.length : Math.max(
    trackedIds.length,
    Array.isArray(result?.promptIds) ? result.promptIds.length : 0,
    done.length > 0 ? 1 : 0
  ) : Math.max(trackedIds.length, expectedBatchTotal);
  const isBatch = totalCount > 1 || toolName === "comfyui_run_batch";
  const allSettled = phase === "result" && tracking && trackedIds.every((id) => {
    const snap = snapshots[id];
    return snap !== void 0 && (!snap.found || isTerminalState(snap.state));
  });
  const runningSnap = trackedSnaps.find((snap) => snap.state === "running");
  const queuedSnap = trackedSnaps.find((snap) => snap.state === "queued");
  const activeSnap = runningSnap ?? queuedSnap ?? trackedSnaps[0];
  const progress = runningSnap?.progress ?? (!allSettled ? activeSnap?.progress : void 0);
  const percent = progress !== void 0 && progress.max > 0 ? Math.min(100, Math.round(progress.value / progress.max * 100)) : void 0;
  const previewSnap = !allSettled ? runningSnap?.previewSeq !== void 0 ? runningSnap : trackedSnaps.find((snap) => !isTerminalState(snap.state) && snap.previewSeq !== void 0) : void 0;
  const previewPromptId = previewSnap?.promptId ?? "";
  const previewSeq = previewSnap?.previewSeq;
  const previewKey = previewPromptId !== "" && previewSeq !== void 0 ? `${previewPromptId}:${previewSeq}` : "";
  const shots = (0, import_react29.useMemo)(() => {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    collectPaths(done, out, seen);
    for (const id of trackedIds) {
      collectPaths(snapshots[id]?.artifacts, out, seen);
    }
    return out;
  }, [done, trackedIds, snapshots]);
  const singleSnap = trackedIds.length === 1 ? snapshots[trackedIds[0]] : void 0;
  const resultCancelled = result?.cancelled === true || result?.code === "execution_interrupted" || result?.code === "cancelled";
  const singleCancelled = resultCancelled || phase === "result" && !isBatch && singleSnap?.state === "cancelled";
  const allBatchCancelled = isBatch && allSettled && doneTotal === 0 && failedTotal === 0 && liveCancelledCount > 0;
  const allBatchFailed = isBatch && allSettled && doneTotal === 0 && failedTotal > 0;
  const failure = isError || result?.ok === false && !resultCancelled || phase === "result" && !isBatch && singleSnap?.state === "failed" || allBatchFailed;
  const firstFailedSnap = trackedSnaps.find((snap) => snap.state === "failed");
  const firstFailedItem = Array.isArray(result?.results) ? result.results.find((item) => item.ok === false) : void 0;
  const failureText = firstFailedSnap?.error?.message ?? firstFailedItem?.error ?? result?.error ?? result?.message ?? (isError ? text || "\u5DE5\u5177\u6267\u884C\u5931\u8D25" : "");
  const stateLabel = (() => {
    if (failure) return errorCode ?? firstFailedSnap?.error?.code ?? "failed";
    if (singleCancelled || allBatchCancelled) return "\u5DF2\u4E2D\u65AD";
    if (phase === "preparing") return "\u51C6\u5907\u4E2D";
    if (phase === "start") {
      if (!tracking) return "\u51C6\u5907\u4E2D";
      if (isBatch && totalCount > 0) {
        return runningSnap !== void 0 || queuedSnap === void 0 ? `\u51FA\u56FE\u4E2D ${doneTotal}/${totalCount}` : `\u6392\u961F\u4E2D ${doneTotal}/${totalCount}`;
      }
      return singleSnap?.state === "queued" ? "\u6392\u961F\u4E2D" : "\u51FA\u56FE\u4E2D";
    }
    if (isBatch && totalCount > 0) {
      if (tracking && !allSettled) {
        return runningSnap !== void 0 || queuedSnap === void 0 ? `\u51FA\u56FE\u4E2D ${doneTotal}/${totalCount}` : `\u6392\u961F\u4E2D ${doneTotal}/${totalCount}`;
      }
      if (failedTotal > 0 && liveCancelledCount > 0) return `\u5B8C\u6210 ${doneTotal}/${totalCount} \xB7 \u5931\u8D25 ${failedTotal} \xB7 \u5DF2\u4E2D\u65AD ${liveCancelledCount}`;
      if (failedTotal > 0) return `\u5B8C\u6210 ${doneTotal}/${totalCount} \xB7 \u5931\u8D25 ${failedTotal}`;
      if (liveCancelledCount > 0) return `\u5B8C\u6210 ${doneTotal}/${totalCount} \xB7 \u5DF2\u4E2D\u65AD ${liveCancelledCount}`;
      if (liveUnknownCount > 0) return `\u5B8C\u6210 ${doneTotal}/${totalCount} \xB7 \u672A\u77E5 ${liveUnknownCount}`;
      return `\u5DF2\u5B8C\u6210 ${doneTotal}/${totalCount}`;
    }
    if (tracking && !allSettled) return singleSnap?.state === "queued" ? "\u6392\u961F\u4E2D" : "\u51FA\u56FE\u4E2D";
    if (tracking && singleSnap !== void 0 && (!singleSnap.found || singleSnap.state === "unknown")) return "\u72B6\u6001\u672A\u77E5";
    return "\u5DF2\u5B8C\u6210";
  })();
  const notes = [];
  if (typeof result?.note === "string" && result.note !== "") notes.push(result.note);
  if (Array.isArray(result?.notes)) {
    for (const item of result.notes) {
      if (typeof item === "string" && item !== "") notes.push(item);
    }
  }
  return /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("div", { className: "ctv-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("style", { children: ToolRunCard_default }),
    /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("div", { className: "ctv-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("span", { className: "ctv-tool", children: toolName }),
      /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("span", { className: `ctv-state${failure ? " err" : ""}`, children: stateLabel }),
      activeSnap?.queuePosition !== void 0 && activeSnap.queuePosition > 0 && !allSettled ? /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("span", { className: "ctv-meta", children: [
        "\u961F\u5217\u7B2C ",
        activeSnap.queuePosition,
        " \u4F4D"
      ] }) : null,
      percent !== void 0 && !allSettled ? /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("span", { className: "ctv-meta", children: [
        percent,
        "%"
      ] }) : null,
      callId !== "" ? /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("span", { className: "ctv-id", children: callId.slice(0, 8) }) : null
    ] }),
    percent !== void 0 && !allSettled && !failure ? /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("div", { className: "ctv-bar", children: /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("span", { style: { width: `${percent}%` } }) }) : null,
    previewKey !== "" && brokenKey !== previewKey ? /* @__PURE__ */ (0, import_jsx_runtime33.jsx)(
      "img",
      {
        className: "ctv-preview",
        alt: "\u6F5C\u7A7A\u95F4\u9884\u89C8",
        src: `${API}/run-preview?promptId=${encodeURIComponent(previewPromptId)}&v=${previewSeq}`,
        onError: () => setBrokenKey(previewKey)
      }
    ) : null,
    shots.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("div", { className: "ctv-shots", children: shots.map((path) => /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("a", { className: "ctv-shot", href: fileUrl(path), target: "_blank", rel: "noreferrer", children: isVideoPath(path) ? /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("video", { className: "ctv-media", src: fileUrl(path), controls: true, preload: "metadata" }) : /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("img", { className: "ctv-media", src: fileUrl(path, true), alt: path.split(/[\\/]/).pop() ?? "\u4EA7\u7269", loading: "lazy" }) }, path)) }) : null,
    failure || !isBatch && firstFailedSnap !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("div", { className: "ctv-err", children: failureText }) : null,
    notes.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("div", { className: "ctv-note", children: notes.join(" \xB7 ") }) : null
  ] });
}

// packages/dsh/src/client/i18n-en.ts
var EN = {
  title: "ComfyUI",
  sidebarDescription: "Manage the workflows offered to the model: availability and purpose.",
  search: "Search prompt / filename",
  allRoots: "All folders",
  refresh: "Rescan",
  openSidebar: "Open in sidebar",
  onlyGenerated: "Generated only",
  onlyGeneratedOn: "All images",
  loading: "Scanning images\u2026",
  empty: "No images yet. Generate one with generate_image, or drop images into the workspace.",
  emptyFiltered: "No matching images.",
  loadMore: "Load more",
  copyImage: "Copy image",
  copyPrompt: "Copy prompt",
  maskEditor: "Paint mask",
  maskEditorTitle: "Paint the area to repaint",
  sendToWorkflow: "Send to workflow",
  trashTitle: "Trash",
  compareTitle: "Compare",
  mediaUnsupported: "This format can't be played in the browser \u2014 open it with your system player",
  facetWorkflow: "Filter by workflow",
  facetAllWorkflows: "All workflows",
  facetCheckpoint: "Checkpoint",
  facetCheckpointHint: "Filter by part of the checkpoint filename, e.g. sdxl",
  facetAspectAll: "Any shape",
  facetLandscape: "Landscape",
  facetPortrait: "Portrait",
  facetSquare: "Square",
  compareSide: "Side by side",
  compareSlider: "Slider",
  compareNeedsTwo: "Select exactly two images to compare",
  compareSame: "These two share identical parameters",
  compareSameSummary: "No differences in the fields visible in the list (detailed metadata unavailable)",
  compareChanged: "{n} parameters differ",
  trashEmpty: "The trash is empty.",
  trashRestore: "Restore",
  trashEmptyAll: "Empty trash",
  trashEmptyConfirm: "Empty the trash? Those images and their parameter records will be gone for good.",
  trashHint: "Deleting moves items here. Their sidecar records come back with them.",
  sendLoading: "Loading available workflows\u2026",
  sendNeedWorkflowPanel: "The workflow panel is disabled \u2014 this feature needs it.",
  maskPasteBase: "source image:",
  maskPasteMask: "mask:",
  sendHint: "Feed this image into an image-input workflow. The result lands in the gallery, not in the chat.",
  sendStarted: 'Submitted to "{id}" \u2014 the result will show up in the gallery.',
  sendFailed: "Submission failed.",
  sendStarting: "Submitting\u2026",
  sendNoWorkflow: "No image-input workflows found. Import one on the workflow tab (it needs an image input slot).",
  maskHint: "White = repaint, black = keep. Hit Done and the mask is saved into uploads with the source path attached.",
  maskBrush: "Brush",
  maskEraser: "Eraser",
  maskEraserHint: "Erase what you already painted",
  maskUndo: "Undo",
  maskClear: "Clear",
  maskApply: "Done",
  maskSaving: "Exporting\u2026",
  maskSaved: "Mask saved into uploads and attached to the conversation.",
  maskLoadFailed: "Could not load the source image \u2014 nothing to paint on.",
  maskSaveFailed: "Failed to export the mask.",
  exportWorkflow: "Export workflow",
  saveAsWorkflow: "Save as template",
  saveAsWorkflowHint: "Recover the workflow embedded in this image (only PNGs saved by ComfyUI carry one)",
  saveAsWorkflowDone: "Saved as template: {id}",
  importNameTaken: "\u300C{id}\u300Dwas already restored from an image. Rename it, or delete the old one first.",
  addToChat: "Add to current chat",
  useAsInput: "Use as input",
  useAsInputStarted: "Re-ran with a new seed: {id} (generating\u2026)",
  rerunDone: "Done \u2014 the gallery has been refreshed.",
  rerunFailed: "Generation failed: {message}",
  rerunUnknown: "Submitted, but the result cannot be looked up (run records are lost after a restart). Check the gallery for new images.",
  describe: "To prompt",
  describeQueued: "Image and instruction are in the composer \u2014 press Enter to send.",
  copiedImage: "Image copied to clipboard",
  copiedPrompt: "Prompt copied",
  added: "Added to the composer draft",
  noPrompt: "(no prompt recorded for this image)",
  prompt: "Prompt",
  negativePrompt: "Negative prompt",
  size: "Size",
  model: "Checkpoint",
  sampler: "Sampler",
  seed: "Seed",
  steps: "Steps",
  cfg: "CFG",
  mode: "Mode",
  createdAt: "Created",
  filePath: "Path",
  close: "Close",
  noSidebar: "dsh-better-sidebar is not installed.",
  truncated: "Too many images; only the first batch is listed.",
  exported: "Exported",
  remove: "Delete",
  removeTitle: "Move this item to trash?",
  removeBody: "The image / video / audio file and its metadata go to the trash together \u2014 you can restore them from the Trash panel.",
  removeConfirm: "Move to trash",
  cancel: "Cancel",
  removed: "Moved to trash",
  mergeDuplicates: "Merge duplicates",
  duplicates: "Copies",
  duplicateHint: "Its {n} copies move to the trash too.",
  duplicateBadge: "{n} copies of the same image, merged",
  select: "Select",
  exitSelect: "Done",
  selectAll: "Select all",
  selectNone: "Clear",
  selectedCount: "{n} selected",
  bulkExport: "Export workflows",
  bulkDelete: "Delete",
  bulkRemoveTitle: "Move these {n} items to trash?",
  bulkRemoveBody: "The selected media files, their metadata, copies and thumbnail cache all go to the trash \u2014 restorable later.",
  bulkExported: "Exported {n} workflows",
  bulkExportedSkipped: "Exported {n} workflows, skipped {m} without one",
  bulkDeleted: "Moved {n} items to trash",
  bulkDeletePartial: "Moved {n} to trash, {m} failed",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  zoomReset: "Fit to window",
  prevImage: "Previous (\u2190)",
  nextImage: "Next (\u2192)",
  adminTitle: "Workflow admin",
  importBatchDone: "Imported {n}: {names}",
  importBatchFailed: "{n} failed to import",
  presetsTitle: "Presets (the model can apply them with comfyui_run { preset })",
  presetDelete: "Delete",
  presetDeleted: 'Deleted preset "{name}"',
  sendToChat: "Send to chat",
  sendToChatHint: "Fills a ready-to-use prompt into the composer; generation still goes through the model-side tools",
  sendToChatPrompt: "Please generate with workflow {id}:",
  sendToChatDone: "Filled into the chat composer",
  sendToChatFailed: "Composer not found \u2014 switch to the chat panel and try again",
  filterAll: "All",
  filterEnabled: "Enabled",
  filterImage: "Image input",
  filterWarning: "With warnings",
  filterDisabled: "Disabled",
  searchWorkflows: "Search title / id / model / note",
  expandAll: "Expand all",
  collapseAll: "Collapse all",
  runSettings: "Run settings",
  activeQueueHint: "Show active runs",
  queueEmpty: "Nothing is running right now",
  queueRunning: "Running",
  queueQueued: "Queued",
  queueUnknownWorkflow: "(unknown workflow)",
  serviceOnline: "Online",
  serviceStarting: "Starting",
  serviceFailed: "Start failed",
  serviceUnknown: "Unknown",
  serviceHint: "Click to see active runs",
  serviceManagedHint: "This instance is managed by the plugin; click to see active runs",
  togglesUnavailable: "Run settings are not editable in this deployment",
  chipImage: "Image input",
  chipVideo: "Video",
  chipAudio: "Audio",
  inputsCount: "inputs",
  nodesCount: "nodes",
  expandCard: "Show details",
  collapseCard: "Hide details",
  titleField: "Title",
  noteField: "Purpose note",
  adminSave: "Save",
  adminSaving: "Saving\u2026",
  slotsTitle: "Input slots (the keys vars accepts)",
  slotsEmpty: "This template exposes no fillable parameters",
  slotRequired: "required",
  slotDefault: "default {value}",
  showAdvanced: "Show {n} advanced parameters",
  hideAdvanced: "Hide advanced parameters",
  groupWarningHint: "A template in this group is missing nodes or models",
  emptyWorkflowFiltered: "No workflow matches the filter",
  emptyWorkflowFilteredHint: "Clear the search or switch the filter back to All",
  gpuUnknown: "VRAM unknown (ComfyUI not reachable)",
  vramUsed: "VRAM used {pct}%",
  activeRuns: "{n} run(s) active",
  interrupt: "Interrupt current run",
  startService: "Start ComfyUI",
  stopService: "Stop managed service",
  auditTemplates: "Audit templates",
  doctorTitle: "Environment check",
  doctorRun: "Environment check",
  doctorRunning: "Checking\u2026",
  doctorClose: "Close",
  doctorLevelOk: "OK",
  doctorLevelWarn: "Note",
  doctorLevelFail: "Blocked",
  doctorPass: "All set \u2014 you can generate right away.",
  doctorBlocked: "Something blocks generation; fix the items below and re-run.",
  doctorError: "Check failed: {message}",
  hostContractTitle: "Host contract mismatch detected",
  hostContractHint: "Open Workflow \u2192 Environment check for details, or verify DSH host compatibility.",
  hostContractDismiss: "Dismiss",
  bootstrap: "Generate starter workflows",
  bootstrapDone: "Created {n} templates",
  bootstrapSkipped: "({n} already existed, left untouched)",
  bootstrapBlocked: "Cannot create: {message}",
  interrupted: "Requested an interrupt for the current run.",
  freed: "Requested a VRAM free.",
  stopped: "Stopped the ComfyUI instance this plugin launched.",
  stoppedNothing: "No process was launched by this plugin \u2014 nothing stopped.",
  auditFailed: "The audit did not succeed.",
  deleteWorkflow: "Delete template",
  deleteWorkflowConfirm: 'Delete template "{id}"? Its notes go with it; generated images are untouched.',
  workflowDeleted: "Deleted template: {id}",
  auditDead: "Missing nodes (cannot run): {names}",
  auditDegraded: "Missing models (will drift): {names}",
  adminSub: "{on}/{all} available to the model",
  adminSaved: "Saved",
  progressToggle: "Exact progress (WebSocket)",
  progressToggleHint: "When on, both panel and tool runs track {value}/{max} progress and live latent previews over /ws (in-memory only, never written to disk). Takes effect on the next submission, no restart needed.",
  progressToggleFromConfig: "Value comes from the startup config or the built-in default (not changed in the panel yet)",
  runWaitToggle: "Wait for the image after submitting",
  runWaitHint: "When on, tool runs wait for artifacts to land on disk (up to `runWaitMaxMs`, default 30 minutes; past that the run returns pending and hands off to the background) and index them. When off they hand control back to the conversation immediately while the background collects artifacts and updates the card. Affects the tool default only \u2014 an explicit wait argument still wins. Takes effect on the next submission.",
  notifyModeToggle: "Notify conversation on background completion",
  notifyModeHint: 'Controls whether background runs wake the conversation via Agent.followup. "Off" still collects artifacts, indexes assets, and updates cards silently; "Done only" notifies once on success while keeping interrupts, failures, and timeouts silent; "Done & failure" also reports real execution failures (manual interrupts and background handoffs never notify). Takes effect on the next submission.',
  notifyModeOff: "Off (silent)",
  notifyModeDoneOnly: "Done only",
  notifyModeAll: "Done & failure",
  rerunCancelled: "Rerun was interrupted.",
  importWorkflow: "Import workflow",
  importName: "Workflow name (used for the id; optional)",
  importPlaceholder: "Paste ComfyUI workflow JSON (API or UI format), or drop .json / .png files here",
  importPickFile: "Choose file",
  importSubmit: "Import",
  importConfirmBtn: "Overwrite",
  importCancel: "Cancel",
  importDone: "Imported {id}",
  importReplaced: "Overwrote {id} (notes and schema kept)",
  importHint: "Supports API / UI format JSON or ComfyUI PNGs with workflow metadata (drag-and-drop or multi-file supported; UI format auto-converts when ComfyUI is online)",
  importEmpty: "Paste workflow JSON first (or choose / drop .json or .png files)",
  importConfirmOverwrite: "A workflow named {id} already exists. Overwriting replaces the template (notes and schema are kept, the old template is backed up as .json.bak). Overwrite?",
  enableHint: "Click to enable: the model can use it",
  disableHint: "Click to disable: the model will not see it",
  disabledBadge: "Disabled",
  noModel: "No model detected",
  notePlaceholder: "One line on what this workflow is for (the model uses it to decide)",
  loadingWorkflows: "Loading workflows\u2026",
  tabCloud: "Cloud",
  tabTerminal: "Terminal",
  moreActions: "More",
  hideNsfw: "Hide NSFW",
  showNsfw: "Show NSFW",
  hideNsfwHint: "Hide assets judged NSFW (keyword-based, not a classifier).",
  emptyAllHidden: "Nothing to show \u2014 everything here was judged NSFW and hidden.",
  termConnecting: "Reading ComfyUI output\u2026",
  termNoLog: "External instance, but its log file was not found (default: <install>/user/comfyui.log). If --user-directory moved it, this panel cannot read it.",
  termNotManaged: "This is an external instance \u2014 its stdout belongs to whatever terminal started it. What you see here is its user/comfyui.log.",
  termNotStarted: "Not started yet. Hit Start to launch ComfyUI; loading logs will appear here.",
  termStarting: "Starting ComfyUI \u2014 loading logs will show up here (cold start can take a while).",
  termLogOnly: "Reading ComfyUI's log file (service state unknown \u2014 this is from its last run).",
  termFailed: "Startup failed \u2014 see the reason below (or the error in the conversation).",
  termStart: "Start",
  termStop: "Stop",
  termCancelStart: "Cancel start",
  termStopBusy: "The queue still has work. Stopping now will lose those jobs \u2014 really stop?",
  termStopExternal: "This instance was not started by the plugin, so it will not touch the process.",
  termEmpty: "No output yet. Loading logs show up here once the service starts.",
  termExternal: "external",
  termFilter: "Filter\u2026",
  termPause: "Pause",
  termResume: "Resume",
  termFollow: "Follow",
  termCopy: "Copy logs",
  termCopied: "Logs copied to clipboard",
  termStopConfirm: "Stop anyway",
  termClear: "Clear",
  termDropped: "{n} earlier lines scrolled out of the buffer (2000 max).",
  termNoMatch: "No matching lines.",
  allPanelsOff: "All panels are turned off.",
  allPanelsOffHint: "Clear disabledComponents in the config, or remove the panel.* entries.",
  freeMemory: "Free memory",
  ready: "Model ready",
  offline: "Offline",
  done: "Done",
  clearPreview: "Clear",
  download: "Download",
  useAsReference: "Use as reference",
  usedAsReference: "Set as reference",
  reuseParams: "Reuse params",
  reuseHint: "Parameters already reflect the last run",
  promptLabel: "Prompt",
  promptPlaceholder: "Describe what you want",
  referenceImage: "Reference image",
  aspectRatio: "Aspect ratio",
  paramsLabel: "Parameters",
  modelLabel: "Model",
  memoryFreed: "Asked ComfyUI to free memory",
  requiredField: "required",
  replaceImage: "Replace",
  clearImage: "Clear",
  uploading: "Uploading\u2026",
  dropImage: "Drop an image, or click to choose",
  dropImageHint: "Paste works too \xB7 PNG / JPG / WEBP / GIF",
  manualPath: "Already have the file? Paste its path",
  manualPathCancel: "Hide path input",
  manualPathHint: "Absolute path, press Enter",
  previewInput: "Input",
  previewOutput: "Output",
  previewInputTag: "pending",
  previewEmpty: "Results appear here after you run it",
  previewPickWorkflow: "Pick a workflow first",
  runModeLabel: "Run mode",
  runDone: "Done: {n} artifact(s) in {ms} ms",
  runFailed: "Run failed",
  missingModels: "Missing on this machine: {names} \u2014 running it will fail.",
  outputDirLabel: "Output to",
  outputDirReset: "Reset",
  outputDirHint: "Leave empty to use the host default. A custom path must sit inside the workspace or an authorized root.",
  submitted: "Submitted \u2014 generating\u2026",
  tabAssets: "Assets",
  tabWorkflow: "Workflow",
  tabTags: "Tags",
  tabPoses: "Poses",
  tagsTitle: "Tag library",
  tagsSub: "{total} tags total, {shown} matching",
  tagsLoading: "Building index\u2026",
  tagsPlaceholder: "Search tags: Chinese name, Japanese name or tag (e.g. \u957F\u53D1 / long_hair)",
  tagsAllKinds: "All kinds",
  tagsAllCategories: "All categories",
  tagsCategoryHint: "Categories come from Danbooru tag groups and cover only ~27% of general tags; drop the category filter if nothing matches",
  tagsCopy: "Copy",
  tagsCopied: "Copied {tag}",
  tagsSendPrompt: "To chat",
  tagsSentPrompt: "Filled {tag} into the composer",
  tagsSendFailed: "Composer not found \u2014 switch to chat first",
  tagsEmpty: "No matching tags. Try a shorter word, or clear the category filter.",
  tagsScrollMore: "Keep scrolling \u2014 {left} more",
  tagsLoadingMore: "Loading\u2026",
  tagsSync: "Update tags",
  tagsSyncRunning: "Updating\u2026",
  tagsSyncHint: "Re-fetch the four CSVs and 91 wiki group pages (~2.5 min). Writes to the plugin data dir only.",
  tagsSyncDone: "Updated: {kinds}; categories {groups} groups / {tags} tags",
  tagsSyncFailed: "Update failed: {message}",
  posesTitle: "Pose library",
  posesSub: "{poses} poses / {views} angles, all available",
  posesLoading: "Reading the pose catalog\u2026",
  posesPlaceholder: "Search poses: Chinese name, code or category (e.g. \u5750\u59FF / P001)",
  posesAllSystems: "All systems",
  posesAllCategories: "All",
  posesSystemsLabel: "Pose systems",
  posesCategoriesLabel: "Action categories",
  tabCountHint: "Counts are catalog totals; they do not change with search or filters",
  posesOnlySafe: "Safe only",
  posesAdultBadge: "Adult",
  posesAddToChat: "Add to chat",
  posesFetch: "Get file",
  posesFetching: "Fetching\u2026",
  posesFetched: "Saved to uploads",
  posesEmpty: "No pose matches. Try a shorter word, or drop the system / category filter.",
  posesScrollMore: "Keep scrolling \u2014 {left} more",
  posesLoadingMore: "Loading\u2026",
  tabCostumes: "Costumes",
  tabCharacters: "Characters",
  charactersTitle: "Character sheets",
  charactersSub: "{total} characters across {brands} brands \u2014 turnaround, expressions, outfits and props",
  charactersPlaceholder: "Search by name / brand / description (fox, bunny, whale\u2026)",
  charactersBrandsLabel: "Brand filter",
  charactersCountHint: "Counts are catalog totals; they do not change with search",
  charactersAllBrands: "All",
  charactersEmpty: "No matching characters. Try GLM / whale / Gemini.",
  charactersLoading: "Loading character library\u2026",
  charactersClose: "Collapse",
  charactersSave: "Save",
  charactersToChat: "To chat",
  charactersImageFail: "Image fetch failed",
  charactersSaved: "Saved: ",
  charactersFooter: "Sheets from lmy414/ai-chan-sheets (CC BY-NC-SA 4.0, non-commercial reference only). The plugin proxies images on demand \u2014 nothing is bundled or prefetched.",
  charactersSlotTurnaround: "Turnaround",
  charactersSlotExpression: "Expressions",
  charactersSlotOutfit: "Outfits",
  charactersSlotProps: "Props",
  charactersSlotSheet: "Full sheet",
  costumesTitle: "Costume library",
  costumesSub: "{total} costumes across {cats} categories, each with English keywords",
  costumesLoading: "Reading the costume catalog\u2026",
  costumesPlaceholder: "Search: Chinese name, tag or English keywords (e.g. \u725B\u4ED4\u88D9 / denim knit)",
  costumesAllCategories: "All",
  costumesCategoriesLabel: "Costume categories",
  costumesOnlySafe: "Safe only",
  costumesStyleReal: "Real style",
  costumesStyleAnime: "Anime style",
  costumesSourceHint: "Switch style: 1,407 photo-style / 1,320 anime-style outfits. Neither set contains people.",
  costumesAdultBadge: "Adult",
  costumesCopyKeywords: "Copy keywords",
  costumesCopied: "Keywords copied: ",
  costumesAddToChat: "Add to chat",
  costumesFetch: "Get file",
  costumesFetching: "Fetching\u2026",
  costumesFetched: "Saved to uploads",
  costumesEmpty: "No costume matches. Try another word, or drop the category filter.",
  costumesScrollMore: "Keep scrolling \u2014 {left} more",
  costumesLoadingMore: "Loading\u2026",
  costumesImageFail: "Image unavailable",
  costumesSource: "Source & license",
  posesImageFail: "Sketch unavailable",
  posesSource: "Source & license",
  posesAngle_front: "Front",
  posesAngle_diag: "3/4",
  posesAngle_side: "Side",
  posesAngle_high: "High",
  posesAngle_low: "Low",
  selectWorkflow: "Choose a workflow\u2026",
  modeConversation: "To chat",
  modeConversationHint: "Send the run instruction into this chat and let the model execute it; the image lands in the conversation",
  modeDirect: "Direct",
  modeDirectHint: "Run it here without a model round-trip; output stays in this panel",
  run: "Generate",
  running: "Running\u2026",
  moreParams: "More parameters",
  outputTitle: "Output",
  emptyWorkflows: "No workflows yet.",
  emptyWorkflowsHint: "Drag ComfyUI workflow JSON (API or UI format) or PNG images with embedded workflows onto this panel, or use Import workflow at the top right.",
  needRequired: "Missing required: ",
  instructionFilled: "Instruction is in the composer \u2014 press Enter to send.",
  instructionFailed: "Could not find the composer; copy the parameters and ask the model to run it.",
  undescribedHint: "This workflow has no description, so neither you nor the model can tell what it does. Consider asking the model to write one.",
  fieldImagePlaceholder: "Absolute image path (or copy one from the asset library)",
  brokenHint: "Some files are not valid API-format workflows and were skipped ({n}).",
  tabMaterials: "Materials",
  saveAsMaterial: "Save as material",
  savedAsMaterial: "Saved to My Materials: ",
  materialsAllPacks: "All",
  materialsSearchPh: "Search name / tags / prompt (space-separated AND)",
  materialsOnlySafe: "Safe only",
  materialsRoleAll: "All roles",
  materialsRole_character: "Character",
  materialsRole_pose: "Pose",
  materialsRole_costume: "Costume",
  materialsRole_style: "Style",
  materialsRole_detail: "Detail",
  materialsRole_scene: "Scene",
  materialsRole_prompt: "Prompt",
  materialsRole_other: "Other",
  materialsAllCategories: "All categories",
  materialsCollectionsTab: "Collections",
  materialsNewBtn: "+ New",
  materialsImportBtn: "Import",
  materialsExportBtn: "Export",
  materialsEmpty: "No matching materials. Try another query or switch to All.",
  materialsPersonalEmpty: 'Your personal library is empty. Click "+ New" or collect from gallery / atlas.',
  materialsLoading: "Loading materials\u2026",
  materialsCopyPrompt: "Copy prompt",
  materialsCopyPromptShort: "Prompt",
  materialsCopiedPrompt: "Prompt copied: ",
  materialsToChat: "To chat",
  materialsFetch: "Fetch",
  materialsFetched: "Saved to uploads: ",
  materialsCollect: "\u2605 Collect",
  materialsCollectHint: "Save a local copy to My Materials",
  materialsEdit: "Edit",
  materialsViewsUnit: "views",
  materialsImageFail: "Image unavailable",
  materialsViewSingle: "Single cell",
  materialsViewSheet: "Full sheet",
  materialsDesignTip: "Design tip",
  materialsCreateTitle: "New personal material",
  materialsEditTitle: "Edit personal material",
  materialsFieldName: "Name",
  materialsFieldNamePh: "e.g. OC Alice / Clear-line comic style",
  materialsFieldRole: "Role",
  materialsFieldCategory: "Category",
  materialsFieldCategoryPh: "e.g. OC / Styles (use / for subcategory)",
  materialsFieldTags: "Tags (comma separated)",
  materialsFieldTagsPh: "blonde, anime, lora trigger",
  materialsFieldEn: "English term",
  materialsFieldPrompt: "Positive prompt / trigger",
  materialsFieldPromptPh: "Prompt snippet or LoRA trigger words",
  materialsFieldNegPrompt: "Negative prompt (optional)",
  materialsFieldNegPromptPh: "Optional negative prompt",
  materialsFieldDesc: "Notes / description",
  materialsFieldDescPh: "Usage notes, weights, or lore",
  materialsFieldImages: "Reference images (0 for prompt-only, or multiple slots)",
  materialsAddImage: "+ Add image",
  materialsCopyFromGallery: "Will copy original image from gallery",
  materialsNoImageHint: "No images yet (will be saved as a prompt-only card)",
  materialsFieldAdult: "Mark as adult (hidden when Safe only is on)",
  materialsNameRequired: "Name is required.",
  materialsSaving: "Saving\u2026",
  materialsSaveBtn: "Save",
  materialsDeleted: "Deleted: ",
  materialsDeleteConfirm: 'Delete "{name}"? Its local images will be removed.',
  materialsImported: "Imported: {added} added ({skipped} skipped, {renamed} renamed, {cols} collections)",
  materialsSaveCol: "Save to My Collections",
  materialsColSaved: "Saved collection: ",
  materialsPalette: "Palette: ",
  materialsStatus: "{total} items",
  materialsSendPrompt: "To prompt",
  materialsSentPrompt: "Prompt filled into the composer",
  materialsSendPromptFailed: "Composer not found \u2014 switch to chat first",
  materialsCollectAll: "\u2605 Collect all slots",
  materialsNewColBtn: "+ New collection",
  materialsColTitle: "New personal collection",
  materialsColFieldName: "Collection name",
  materialsColFieldNamePh: "e.g. Casual sweet outfit",
  materialsColFieldPalette: "Palette (optional)",
  materialsColFieldRefs: "Member refs (comma-separated, e.g. atlas:HT012)",
  materialsColNameRequired: "Collection name is required.",
  materialsColDeleted: "Deleted collection: ",
  materialsColDeleteConfirm: 'Delete collection "{name}"?',
  materialsDeleteTitle: "Confirm delete",
  addSkill: "+ Add workflow Skill",
  editSkill: "Edit workflow Skill (Markdown)",
  hideSkill: "Hide Skill editor",
  insertSkillSkeleton: "Insert template",
  skillPlaceholder: "Document prompt conventions, recommended sampler/steps, or workflow caveats (max 16 KB)...",
  skillSkeleton: "## When to use\n- \n\n## Parameters & prompt notes\n- Recommended sampler / steps / CFG:\n- Prompt style:\n\n## Caveats\n- \n",
  exportBundle: "Share (.cwb.zip)",
  exportBundleHint: "Export sanitized workflow bundle (.cwb.zip with workflow, schema, meta, and Skill)",
  bundleSummary: "Bundle preview \xB7 {nodes} node types",
  bundleMissingNodes: "Missing nodes: {names}",
  bundleCopyNodes: "Copy list",
  bundleCopiedNodes: "Copied missing nodes list",
  bundleModelMapTitle: "Missing models \xB7 Map to local substitute",
  bundleKeepOriginal: "(Keep original name)",
  annotateBtn: "Annotate edit",
  annotateTitle: "Circle & Annotate Edit",
  annotateMode: "Annotate",
  maskMode: "Brush mask",
  sketchBtn: "Sketch",
  sketchTitle: "Blank Sketch Pad",
  sketchHint: "Choose canvas ratio and colors; sends sketch PNG into chat composer.",
  annotateHint: "Draw numbered circles/boxes/arrows and optional brush mask; attaches preview WebP + binary mask PNG.",
  annotateSent: "Annotated preview, mask path, and bbox filled into composer",
  sketchSent: "Sketch image and notes filled into composer",
  tool_circle: "Circle",
  tool_rect: "Box",
  tool_arrow: "Arrow",
  tool_brush: "Brush",
  tool_eraser: "Eraser",
  regionNotePh: "Note for this region (optional)...",
  annotateNotePh: "Overall edit instructions (optional)...",
  sketchNotePh: "Describe composition / subject for this sketch...",
  sendToComposerBtn: "Send to composer",
  onboardTitle: "Quick start (collapses automatically once ready)",
  onboardLocalMode: "Local ComfyUI",
  onboardCloudReserved: "Managed Cloud / Remote",
  onboardCloudHint: "No local GPU needed: connect Comfy Cloud, Xiangong/AutoDL reverse proxies, or RunningHub in the Cloud panel with instant hot-switching.",
  onboardCloudAction: "Open Cloud panel",
  onboardStep1: "Connect or start ComfyUI service",
  onboardStep2: "Prepare starter workflows (Checkpoint & Flux/UNET)",
  onboardStep3: "Try your first prompt in conversation",
  onboardDiscoverBtn: "Auto-discover ports",
  onboardDiscovering: "Probing...",
  onboardFoundEndpoint: "Reachable ComfyUI found: {url}",
  onboardFoundDir: "Detected ComfyUI install dir: {dir} (click Start ComfyUI)",
  onboardNotFound: "No running ComfyUI on :8188 / :8000; check installation or baseUrl.",
  onboardExampleLabel1: "Example 1: Generate an anime illustration",
  onboardExampleLabel2: "Example 2: List my local models & workflows",
  onboardExample1: "Draw a cheerful anime girl in sunlight using the starter workflow",
  onboardExample2: "Check which local ComfyUI models and workflows are available",
  doctorReportCopied: "Diagnostic report copied",
  cloudPanelTitle: "Cloud Compute Profiles",
  cloudPanelSub: "Hot-switch without restarting DSH; shared with comfyui-workbench-mcp.",
  cloudModeLocalBanner: "Active Compute: Local ComfyUI",
  cloudModeCloudBanner: "Active Compute: Cloud \xB7 {name}",
  cloudBackToLocal: "Switch to Local",
  cloudNewProfile: "New Profile",
  cloudManageBtn: "Manage Cloud",
  cloudCapGraphEdit: "Graph Edit",
  cloudCapLocalService: "Local Service",
  cloudCapWsPreview: "Live Preview",
  cloudCapWorkflowBundle: "Bundles",
  cloudNoProfilesTitle: "No cloud profiles saved yet",
  cloudNoProfilesHint: "Pick a quick preset below to add one. Your local setup remains untouched.",
  cloudUseProfile: "Activate",
  cloudActiveBadge: "Active",
  cloudTestBtn: "Test",
  cloudTesting: "Testing...",
  cloudEditBtn: "Edit",
  cloudCopyBtn: "Duplicate",
  cloudDeleteBtn: "Delete",
  cloudDeleteConfirm: 'Delete "{name}"?',
  cloudAuthEnvReady: "Env {env} (set)",
  cloudAuthEnvMissing: "Env {env} (not set)",
  cloudAuthInline: "Inline key ({masked})",
  cloudAuthNone: "No auth key",
  cloudModalNewTitle: "New Cloud Profile",
  cloudModalEditTitle: "Edit Cloud Profile",
  cloudProviderLabel: "Provider",
  cloudProviderComfyCloud: "Comfy Cloud",
  cloudProviderRunninghub: "RunningHub",
  cloudProviderCustom: "Custom Comfy Proxy / Cloud GPU",
  cloudNameLabel: "Profile Name",
  cloudNamePh: "e.g. Comfy Cloud / AutoDL 4090",
  cloudEndpointLabel: "Endpoint (https:// or loopback only)",
  cloudAuthModeLabel: "Credential Storage",
  cloudAuthModeEnv: "Environment variable (recommended)",
  cloudAuthModeInline: "Inline API Key",
  cloudAuthModeNone: "No authentication",
  cloudApiKeyEnvLabel: "Env Variable Name",
  cloudApiKeyLabel: "API Key",
  cloudApiKeyEditPh: "Leave blank to keep existing key",
  cloudAdvancedToggle: "Advanced protocol options (apiPrefix / Header / WS Token / RunningHub)",
  cloudApiPrefixLabel: "API Prefix (apiPrefix)",
  cloudAuthHeaderLabel: "Auth Header",
  cloudAuthSchemeLabel: "Auth Scheme",
  cloudWsTokenParamLabel: "WebSocket Token Query Param",
  cloudRhAppIdLabel: "Default RunningHub App ID (webappId)",
  cloudRhPollLabel: "Poll Interval (ms)",
  cloudSaveBtn: "Save",
  cloudSaveActivateBtn: "Save & Activate",
  cloudSwitchedLocal: "Switched back to Local ComfyUI",
  cloudSwitchedProfile: "Hot-switched to cloud profile: {name}",
  cloudSavedNotice: "Saved cloud profile: {name}",
  cloudDeletedNotice: "Cloud profile deleted",
  cloudTerminalNotice: 'Using cloud compute "{name}"; local ComfyUI logs are not available.',
  cloudBundleDisabledTip: "Not supported in the current cloud driver",
  cloudWorkflowRhTitle: "RunningHub Cloud Mapping",
  cloudWorkflowRhWebappId: "AI App ID (webappId)",
  cloudWorkflowRhWorkflowId: "Workflow ID (workflowId)",
  cloudWorkflowRhHint: "webappId takes precedence; falls back to the profile default App ID when both are empty.",
  cloudComposerOnline: "Cloud online \xB7 {name}"
};

// packages/dsh/src/client/i18n-zh.ts
var ZH = {
  title: "ComfyUI",
  sidebarDescription: "\u7BA1\u7406\u63D0\u4F9B\u7ED9\u6A21\u578B\u7684\u5DE5\u4F5C\u6D41\uFF1A\u662F\u5426\u53EF\u7528\u3001\u7528\u9014\u5907\u6CE8\u3002",
  search: "\u641C\u7D22\u63D0\u793A\u8BCD / \u6587\u4EF6\u540D",
  allRoots: "\u5168\u90E8\u76EE\u5F55",
  refresh: "\u91CD\u65B0\u626B\u63CF",
  openSidebar: "\u5728\u4FA7\u8FB9\u680F\u6253\u5F00",
  onlyGenerated: "\u4EC5\u751F\u6210\u56FE",
  onlyGeneratedOn: "\u542B\u5168\u90E8\u56FE\u7247",
  loading: "\u6B63\u5728\u626B\u63CF\u56FE\u7247\u2026",
  empty: "\u8FD8\u6CA1\u6709\u56FE\u7247\u3002\u7528 generate_image \u751F\u6210\u4E00\u5F20\uFF0C\u6216\u628A\u56FE\u7247\u653E\u8FDB\u5DE5\u4F5C\u76EE\u5F55\u3002",
  emptyFiltered: "\u6CA1\u6709\u5339\u914D\u7684\u56FE\u7247\u3002",
  loadMore: "\u52A0\u8F7D\u66F4\u591A",
  copyImage: "\u590D\u5236\u56FE\u7247",
  copyPrompt: "\u590D\u5236\u63D0\u793A\u8BCD",
  maskEditor: "\u6D82\u8499\u7248",
  maskEditorTitle: "\u6D82\u4E00\u5757\u8981\u91CD\u7ED8\u7684\u533A\u57DF",
  sendToWorkflow: "\u9001\u5165\u5DE5\u4F5C\u6D41",
  trashTitle: "\u56DE\u6536\u7AD9",
  compareTitle: "\u5BF9\u6BD4",
  mediaUnsupported: "\u6D4F\u89C8\u5668\u89E3\u4E0D\u4E86\u8FD9\u4E2A\u683C\u5F0F\uFF0C\u7528\u7CFB\u7EDF\u64AD\u653E\u5668\u6253\u5F00",
  facetWorkflow: "\u6309\u5DE5\u4F5C\u6D41\u7B5B\u9009",
  facetAllWorkflows: "\u5168\u90E8\u5DE5\u4F5C\u6D41",
  facetCheckpoint: "\u5E95\u6A21",
  facetCheckpointHint: "\u6309\u5E95\u6A21\u6587\u4EF6\u540D\u7684\u4E00\u90E8\u5206\u7B5B\u9009\uFF0C\u4F8B\u5982 sdxl",
  facetAspectAll: "\u5168\u90E8\u65B9\u5411",
  facetLandscape: "\u6A2A",
  facetPortrait: "\u7AD6",
  facetSquare: "\u65B9",
  compareSide: "\u5E76\u6392",
  compareSlider: "\u62C9\u6746",
  compareNeedsTwo: "\u9009\u4E2D\u4E24\u5F20\u624D\u80FD\u5BF9\u6BD4",
  compareSame: "\u4E24\u5F20\u56FE\u7684\u53C2\u6570\u5B8C\u5168\u76F8\u540C",
  compareSameSummary: "\u5217\u8868\u53EF\u89C1\u5B57\u6BB5\u6CA1\u6709\u5DEE\u5F02\uFF08\u53C2\u6570\u660E\u7EC6\u8BFB\u4E0D\u5230\uFF09",
  compareChanged: "{n} \u9879\u53C2\u6570\u4E0D\u540C",
  trashEmpty: "\u56DE\u6536\u7AD9\u662F\u7A7A\u7684\u3002",
  trashRestore: "\u6062\u590D",
  trashEmptyAll: "\u5F7B\u5E95\u6E05\u7A7A",
  trashEmptyConfirm: "\u5F7B\u5E95\u6E05\u7A7A\u56DE\u6536\u7AD9\uFF1F\u5220\u6389\u7684\u56FE\u548C\u5B83\u4EEC\u7684\u53C2\u6570\u8BB0\u5F55\u90FD\u4F1A\u6D88\u5931\uFF0C\u65E0\u6CD5\u6062\u590D\u3002",
  trashHint: "\u5220\u9664\u9ED8\u8BA4\u79FB\u8FDB\u56DE\u6536\u7AD9\u3002\u4EA7\u7269\u65C1\u7684\u53C2\u6570\u8BB0\u5F55\u4F1A\u4E00\u8D77\u56DE\u6765\u3002",
  sendLoading: "\u6B63\u5728\u8BFB\u53D6\u53EF\u7528\u5DE5\u4F5C\u6D41\u2026",
  sendNeedWorkflowPanel: "\u5DE5\u4F5C\u6D41\u9762\u677F\u6CA1\u6709\u542F\u7528\uFF0C\u8FD9\u4E2A\u529F\u80FD\u9700\u8981\u5B83\u3002",
  maskPasteBase: "\u539F\u56FE\uFF1A",
  maskPasteMask: "\u8499\u7248\uFF1A",
  sendHint: "\u628A\u8FD9\u5F20\u56FE\u586B\u8FDB\u67D0\u4E2A\u5403\u56FE\u5DE5\u4F5C\u6D41\u7684\u8F93\u5165\u69FD\u8DD1\u4E00\u6B21\u3002\u4EA7\u7269\u8FDB\u8D44\u4EA7\u5E93\uFF0C\u4E0D\u4F1A\u8FDB\u5BF9\u8BDD\u3002",
  sendStarted: "\u5DF2\u63D0\u4EA4\u7ED9\u300C{id}\u300D\uFF0C\u51FA\u56FE\u540E\u4F1A\u81EA\u52A8\u8FDB\u8D44\u4EA7\u5E93\u3002",
  sendFailed: "\u63D0\u4EA4\u5931\u8D25\u3002",
  sendStarting: "\u63D0\u4EA4\u4E2D\u2026",
  sendNoWorkflow: "\u6CA1\u6709\u5403\u56FE\u7684\u5DE5\u4F5C\u6D41\u3002\u5148\u5728\u5DE5\u4F5C\u6D41\u9875\u5BFC\u5165\u4E00\u4E2A\uFF08\u5E26 image \u8F93\u5165\u69FD\u7684\u90A3\u79CD\uFF09\u3002",
  maskHint: "\u767D\u8272 = \u91CD\u7ED8\u533A\uFF0C\u9ED1\u8272 = \u4FDD\u7559\u3002\u6D82\u5B8C\u540E\u70B9\u300C\u5B8C\u6210\u300D\uFF0C\u8499\u7248\u4F1A\u5B58\u8FDB uploads \u5E76\u9644\u4E0A\u539F\u56FE\u8DEF\u5F84\u3002",
  maskBrush: "\u7B14\u5237",
  maskEraser: "\u6A61\u76AE",
  maskEraserHint: "\u64E6\u6389\u5DF2\u7ECF\u6D82\u4E0A\u7684\u90E8\u5206",
  maskUndo: "\u64A4\u9500",
  maskClear: "\u6E05\u7A7A",
  maskApply: "\u5B8C\u6210",
  maskSaving: "\u5BFC\u51FA\u4E2D\u2026",
  maskSaved: "\u8499\u7248\u5DF2\u5B58\u8FDB uploads\uFF0C\u5E76\u5DF2\u9644\u5230\u5BF9\u8BDD\u91CC\u3002",
  maskLoadFailed: "\u5E95\u56FE\u52A0\u8F7D\u5931\u8D25\uFF0C\u6D82\u4E0D\u4E86\u8499\u7248\u3002",
  maskSaveFailed: "\u8499\u7248\u5BFC\u51FA\u5931\u8D25\u3002",
  exportWorkflow: "\u5BFC\u51FA\u5DE5\u4F5C\u6D41",
  saveAsWorkflow: "\u5B58\u4E3A\u6A21\u677F",
  saveAsWorkflowHint: "\u4ECE\u8FD9\u5F20\u56FE\u91CC\u6062\u590D\u5DE5\u4F5C\u6D41\uFF08\u53EA\u6709 ComfyUI \u4FDD\u5B58\u7684 PNG \u5E26\u5DE5\u4F5C\u6D41\uFF09",
  saveAsWorkflowDone: "\u5DF2\u5B58\u4E3A\u6A21\u677F\uFF1A{id}",
  importNameTaken: "\u5DF2\u7ECF\u4ECE\u8FD9\u5F20\u56FE\u6062\u590D\u8FC7\u300C{id}\u300D\u4E86\u3002\u6362\u4E2A\u540D\u5B57\u518D\u5BFC\uFF0C\u6216\u5148\u5220\u6389\u65E7\u7684\u90A3\u4EFD\u3002",
  addToChat: "\u6DFB\u52A0\u5230\u5F53\u524D\u5BF9\u8BDD",
  useAsInput: "\u4F5C\u4E3A\u8F93\u5165\u51FA\u56FE",
  useAsInputStarted: "\u5DF2\u7528\u65B0 seed \u91CD\u8DD1\uFF1A{id}\uFF08\u51FA\u56FE\u4E2D\u2026\uFF09",
  rerunDone: "\u51FA\u56FE\u5B8C\u6210\uFF0C\u5DF2\u5237\u65B0\u8D44\u4EA7\u5E93\u3002",
  rerunFailed: "\u51FA\u56FE\u5931\u8D25\uFF1A{message}",
  rerunUnknown: "\u63D0\u4EA4\u6210\u529F\u4E86\uFF0C\u4F46\u67E5\u4E0D\u5230\u7ED3\u679C\uFF08\u63D2\u4EF6\u91CD\u542F\u540E\u8FD0\u884C\u8BB0\u5F55\u4F1A\u4E22\uFF09\u3002\u5230\u8D44\u4EA7\u5E93\u770B\u6709\u6CA1\u6709\u65B0\u56FE\u3002",
  describe: "\u8F6C\u63D0\u793A\u8BCD",
  describeQueued: "\u5DF2\u628A\u56FE\u7247\u4E0E\u6307\u4EE4\u586B\u5165\u8F93\u5165\u6846\uFF0C\u6309\u56DE\u8F66\u53D1\u9001\u3002",
  copiedImage: "\u56FE\u7247\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F",
  copiedPrompt: "\u63D0\u793A\u8BCD\u5DF2\u590D\u5236",
  added: "\u5DF2\u52A0\u5165\u8F93\u5165\u6846\u8349\u7A3F",
  noPrompt: "\uFF08\u8FD9\u5F20\u56FE\u6CA1\u6709\u63D0\u793A\u8BCD\u8BB0\u5F55\uFF09",
  prompt: "\u63D0\u793A\u8BCD",
  negativePrompt: "\u8D1F\u5411\u63D0\u793A\u8BCD",
  size: "\u5C3A\u5BF8",
  model: "\u5E95\u6A21",
  sampler: "\u91C7\u6837",
  seed: "\u79CD\u5B50",
  steps: "\u6B65\u6570",
  cfg: "CFG",
  mode: "\u6A21\u5F0F",
  createdAt: "\u751F\u6210\u65F6\u95F4",
  filePath: "\u8DEF\u5F84",
  close: "\u5173\u95ED",
  noSidebar: "\u6CA1\u6709\u68C0\u6D4B\u5230 dsh-better-sidebar\u3002",
  truncated: "\u56FE\u7247\u592A\u591A\uFF0C\u53EA\u5217\u51FA\u4E86\u524D\u9762\u4E00\u90E8\u5206\u3002",
  exported: "\u5DF2\u5BFC\u51FA",
  remove: "\u5220\u9664",
  removeTitle: "\u79FB\u5165\u56DE\u6536\u7AD9\uFF1F",
  removeBody: "\u56FE\u7247 / \u89C6\u9891 / \u97F3\u9891\u4E0E\u540C\u540D\u5143\u6570\u636E\u4F1A\u4E00\u8D77\u79FB\u8FDB\u56DE\u6536\u7AD9\uFF0C\u53EF\u4EE5\u4ECE\u300C\u56DE\u6536\u7AD9\u300D\u91CC\u6062\u590D\u3002",
  removeConfirm: "\u79FB\u5165\u56DE\u6536\u7AD9",
  cancel: "\u53D6\u6D88",
  removed: "\u5DF2\u79FB\u5165\u56DE\u6536\u7AD9",
  mergeDuplicates: "\u5408\u5E76\u91CD\u590D",
  duplicates: "\u540C\u56FE\u526F\u672C",
  duplicateHint: "\u8FD9\u4E00\u9879\u8FD8\u6709 {n} \u4EFD\u526F\u672C\uFF0C\u4F1A\u4E00\u5E76\u79FB\u5165\u56DE\u6536\u7AD9\u3002",
  duplicateBadge: "\u540C\u56FE\u526F\u672C {n} \u4EFD\uFF0C\u5DF2\u5408\u5E76\u663E\u793A",
  select: "\u9009\u62E9",
  exitSelect: "\u9000\u51FA\u9009\u62E9",
  selectAll: "\u5168\u9009",
  selectNone: "\u6E05\u9664",
  selectedCount: "\u5DF2\u9009 {n} \u5F20",
  bulkExport: "\u5BFC\u51FA\u5DE5\u4F5C\u6D41",
  bulkDelete: "\u5220\u9664",
  bulkRemoveTitle: "\u628A\u8FD9 {n} \u9879\u79FB\u5165\u56DE\u6536\u7AD9\uFF1F",
  bulkRemoveBody: "\u6240\u9009\u5A92\u4F53\u6587\u4EF6\u3001\u540C\u540D\u5143\u6570\u636E\u3001\u540C\u7EC4\u526F\u672C\u4E0E\u7F29\u7565\u56FE\u7F13\u5B58\u4F1A\u4E00\u8D77\u79FB\u8FDB\u56DE\u6536\u7AD9\uFF0C\u4E4B\u540E\u53EF\u4EE5\u6062\u590D\u3002",
  bulkExported: "\u5DF2\u5BFC\u51FA {n} \u4EFD\u5DE5\u4F5C\u6D41",
  bulkExportedSkipped: "\u5DF2\u5BFC\u51FA {n} \u4EFD\u5DE5\u4F5C\u6D41\uFF0C{m} \u5F20\u6CA1\u6709\u5DE5\u4F5C\u6D41\u88AB\u8DF3\u8FC7",
  bulkDeleted: "\u5DF2\u79FB\u5165\u56DE\u6536\u7AD9 {n} \u9879",
  bulkDeletePartial: "\u5DF2\u79FB\u5165\u56DE\u6536\u7AD9 {n} \u9879\uFF0C{m} \u9879\u5931\u8D25",
  zoomIn: "\u653E\u5927",
  zoomOut: "\u7F29\u5C0F",
  zoomReset: "\u9002\u5E94\u7A97\u53E3",
  prevImage: "\u4E0A\u4E00\u5F20\uFF08\u2190\uFF09",
  nextImage: "\u4E0B\u4E00\u5F20\uFF08\u2192\uFF09",
  tabAssets: "\u8D44\u4EA7\u5E93",
  moreActions: "\u66F4\u591A",
  hideNsfw: "\u9690\u85CF NSFW",
  showNsfw: "\u663E\u793A NSFW",
  hideNsfwHint: "\u628A\u5224\u5B9A\u4E3A NSFW \u7684\u8D44\u4EA7\u4ECE\u5217\u8868\u91CC\u85CF\u6389\uFF08\u6309\u63D0\u793A\u8BCD\u4E0E\u6587\u4EF6\u540D\u5224\u65AD\uFF0C\u4E0D\u662F\u5206\u7C7B\u5668\uFF09\u3002",
  emptyAllHidden: "\u8FD9\u4E2A\u5E93\u91CC\u6CA1\u6709\u53EF\u663E\u793A\u7684\u8D44\u4EA7 \u2014\u2014 \u5168\u90E8\u88AB\u5224\u4E3A NSFW \u5E76\u5DF2\u9690\u85CF\u3002",
  tabWorkflowAdmin: "\u5DE5\u4F5C\u6D41\u7BA1\u7406",
  tabTags: "\u6807\u7B7E\u5E93",
  tabPoses: "\u59FF\u52BF\u5E93",
  tagsTitle: "\u6807\u7B7E\u5E93",
  tagsSub: "\u5171 {total} \u6761\u6807\u7B7E\uFF0C\u5F53\u524D {shown} \u6761\u547D\u4E2D",
  tagsLoading: "\u6B63\u5728\u5EFA\u7D22\u5F15\u2026",
  tagsPlaceholder: "\u641C\u6807\u7B7E\uFF1A\u4E2D\u6587\u540D\u3001\u65E5\u6587\u540D\u6216 tag\uFF08\u5982 \u957F\u53D1 / long_hair\uFF09",
  tagsAllKinds: "\u5168\u90E8\u7C7B\u522B",
  tagsAllCategories: "\u5168\u90E8\u5927\u7C7B",
  tagsCategoryHint: "\u5206\u7C7B\u6765\u81EA Danbooru \u7684 tag group\uFF0C\u53EA\u8986\u76D6\u7EA6 27% \u7684\u901A\u7528\u6807\u7B7E\uFF1B\u67E5\u4E0D\u5230\u5C31\u53BB\u6389\u5927\u7C7B\u518D\u641C",
  tagsCopy: "\u590D\u5236",
  tagsCopied: "\u5DF2\u590D\u5236 {tag}",
  tagsSendPrompt: "\u53D1\u8FDB\u5BF9\u8BDD",
  tagsSentPrompt: "\u5DF2\u628A {tag} \u586B\u8FDB\u5BF9\u8BDD\u8F93\u5165\u6846",
  tagsSendFailed: "\u6CA1\u627E\u5230\u5BF9\u8BDD\u8F93\u5165\u6846\uFF0C\u8BF7\u5148\u5207\u5230\u5BF9\u8BDD\u9762\u677F\u518D\u8BD5",
  tagsEmpty: "\u6CA1\u6709\u5339\u914D\u7684\u6807\u7B7E\u3002\u8BD5\u8BD5\u66F4\u77ED\u7684\u8BCD\uFF0C\u6216\u53BB\u6389\u5927\u7C7B\u7B5B\u9009\u3002",
  tagsScrollMore: "\u7EE7\u7EED\u5F80\u4E0B\u6EDA\u8FD8\u6709 {left} \u6761",
  tagsLoadingMore: "\u6B63\u5728\u52A0\u8F7D\u2026",
  tagsSync: "\u66F4\u65B0\u6807\u7B7E",
  tagsSyncRunning: "\u6B63\u5728\u66F4\u65B0\u2026",
  tagsSyncHint: "\u4ECE\u4E0A\u6E38\u91CD\u65B0\u62C9\u56DB\u7C7B CSV \u4E0E 91 \u4E2A wiki \u5206\u7EC4\u9875\uFF0C\u7EA6\u4E24\u5206\u534A\u3002\u53EA\u5199\u63D2\u4EF6\u6570\u636E\u76EE\u5F55\uFF0C\u4E0D\u52A8\u968F\u5305\u6570\u636E\u3002",
  tagsSyncDone: "\u5DF2\u66F4\u65B0\uFF1A{kinds}\uFF1B\u5206\u7C7B {groups} \u7EC4 / {tags} \u6761",
  tagsSyncFailed: "\u66F4\u65B0\u5931\u8D25\uFF1A{message}",
  posesTitle: "\u59FF\u52BF\u5E93",
  posesSub: "{poses} \u7EC4 / {views} \u4E2A\u89D2\u5EA6\uFF0C\u5168\u90E8\u53EF\u7528",
  posesLoading: "\u6B63\u5728\u8BFB\u59FF\u52BF\u76EE\u5F55\u2026",
  posesPlaceholder: "\u641C\u59FF\u52BF\uFF1A\u4E2D\u6587\u540D\u3001\u7F16\u53F7\u6216\u5206\u7C7B\uFF08\u5982 \u5750\u59FF / P001 / \u540E\u4EF0\uFF09",
  posesAllSystems: "\u5168\u90E8\u4F53\u7CFB",
  posesAllCategories: "\u5168\u90E8",
  posesSystemsLabel: "\u59FF\u52BF\u4F53\u7CFB",
  posesCategoriesLabel: "\u52A8\u4F5C\u5206\u7C7B",
  tabCountHint: "\u6570\u5B57\u662F\u76EE\u5F55\u5185\u603B\u6570\uFF0C\u4E0D\u968F\u641C\u7D22\u4E0E\u7B5B\u9009\u53D8\u5316",
  posesOnlySafe: "\u53EA\u770B\u5E38\u89C4",
  posesAdultBadge: "\u6210\u4EBA\u5411",
  posesAddToChat: "\u52A0\u5165\u5BF9\u8BDD",
  posesFetch: "\u53D6\u539F\u56FE",
  posesFetching: "\u53D6\u56FE\u4E2D\u2026",
  posesFetched: "\u5DF2\u5B58\u5230 uploads",
  posesEmpty: "\u6CA1\u6709\u5339\u914D\u7684\u59FF\u52BF\u3002\u8BD5\u8BD5\u66F4\u77ED\u7684\u8BCD\uFF0C\u6216\u53BB\u6389\u4F53\u7CFB / \u5206\u7C7B\u7B5B\u9009\u3002",
  posesScrollMore: "\u7EE7\u7EED\u5F80\u4E0B\u6EDA\u8FD8\u6709 {left} \u7EC4",
  posesLoadingMore: "\u6B63\u5728\u52A0\u8F7D\u2026",
  tabCostumes: "\u8863\u88C5\u5E93",
  tabCharacters: "\u89D2\u8272\u5E93",
  charactersTitle: "\u89D2\u8272\u5E93",
  charactersSub: "{total} \u4E2A\u89D2\u8272 / {brands} \u4E2A\u54C1\u724C\uFF0C\u6BCF\u4E2A\u542B\u4E09\u89C6\u56FE\u3001\u8868\u60C5\u3001\u670D\u88C5\u3001\u9053\u5177",
  charactersPlaceholder: "\u641C\u7D22\u89D2\u8272\u540D / \u54C1\u724C / \u63CF\u8FF0\uFF08\u72D0\u5A18\u3001\u5154\u5A18\u3001\u9CB8\u9C7C\u2026\uFF09",
  charactersBrandsLabel: "\u54C1\u724C\u7B5B\u9009",
  charactersCountHint: "\u6570\u5B57\u662F\u5E93\u5185\u603B\u6570\uFF0C\u4E0D\u968F\u641C\u7D22\u53D8\u5316",
  charactersAllBrands: "\u5168\u90E8",
  charactersEmpty: "\u6CA1\u6709\u5339\u914D\u7684\u89D2\u8272\u3002\u6362\u4E2A\u8BCD\u8BD5\u8BD5\uFF1AGLM / \u9CB8\u9C7C / Gemini\u3002",
  charactersLoading: "\u6B63\u5728\u8BFB\u53D6\u89D2\u8272\u5E93\u2026",
  charactersClose: "\u6536\u8D77",
  charactersSave: "\u843D\u76D8",
  charactersToChat: "\u5165\u5BF9\u8BDD",
  charactersImageFail: "\u53D6\u56FE\u5931\u8D25",
  charactersSaved: "\u5DF2\u843D\u76D8\uFF1A",
  charactersFooter: "\u89D2\u8272\u8BBE\u5B9A\u56FE\u6765\u81EA lmy414/ai-chan-sheets\uFF08CC BY-NC-SA 4.0\uFF0C\u4EC5\u975E\u5546\u4E1A\u53C2\u8003\uFF09\uFF1B\u63D2\u4EF6\u53EA\u4EE3\u7406\u53D6\u56FE\uFF0C\u4E0D\u968F\u5305\u5206\u53D1\uFF0C\u4E5F\u4E0D\u505A\u9884\u53D6\u3002",
  charactersSlotTurnaround: "\u4E09\u89C6\u56FE",
  charactersSlotExpression: "\u8868\u60C5",
  charactersSlotOutfit: "\u670D\u88C5",
  charactersSlotProps: "\u9053\u5177",
  charactersSlotSheet: "\u6574\u677F",
  costumesTitle: "\u8863\u88C5\u5E93",
  costumesSub: "{total} \u5957 / {cats} \u7C7B\uFF0C\u6BCF\u6761\u90FD\u5E26\u82F1\u6587\u5173\u952E\u8BCD",
  costumesLoading: "\u6B63\u5728\u8BFB\u8863\u88C5\u76EE\u5F55\u2026",
  costumesPlaceholder: "\u641C\u8863\u88C5\uFF1A\u4E2D\u6587\u63CF\u8FF0\u3001\u6807\u7B7E\u6216\u82F1\u6587\u5173\u952E\u8BCD\uFF08\u5982 \u725B\u4ED4\u88D9 / \u8377\u53F6\u8FB9 / denim knit\uFF09",
  costumesAllCategories: "\u5168\u90E8",
  costumesCategoriesLabel: "\u8863\u88C5\u5206\u7C7B",
  costumesOnlySafe: "\u53EA\u770B\u5E38\u89C4",
  costumesStyleReal: "\u5199\u5B9E\u98CE",
  costumesStyleAnime: "\u4E8C\u6B21\u5143\u98CE",
  costumesSourceHint: "\u5207\u6362\u753B\u98CE\uFF1A\u5199\u5B9E 1407 \u5957\u5B9E\u62CD\u7167 / \u4E8C\u6B21\u5143 1320 \u5957\u52A8\u753B\u3002\u4E24\u6279\u90FD\u662F\u4E0D\u542B\u4EBA\u7269\u7684\u8863\u88C5\u3002",
  costumesAdultBadge: "\u6210\u4EBA\u5411",
  costumesCopyKeywords: "\u590D\u5236\u5173\u952E\u8BCD",
  costumesCopied: "\u5DF2\u590D\u5236\u5173\u952E\u8BCD\uFF1A",
  costumesAddToChat: "\u52A0\u5165\u5BF9\u8BDD",
  costumesFetch: "\u53D6\u539F\u56FE",
  costumesFetching: "\u53D6\u56FE\u4E2D\u2026",
  costumesFetched: "\u5DF2\u5B58\u5230 uploads",
  costumesEmpty: "\u6CA1\u6709\u5339\u914D\u7684\u8863\u88C5\u3002\u6362\u4E2A\u8BCD\u8BD5\u8BD5\uFF0C\u6216\u8005\u53BB\u6389\u5206\u7C7B\u7B5B\u9009\u3002",
  costumesScrollMore: "\u7EE7\u7EED\u5F80\u4E0B\u6EDA\u8FD8\u6709 {left} \u5957",
  costumesLoadingMore: "\u6B63\u5728\u52A0\u8F7D\u2026",
  costumesImageFail: "\u56FE\u6682\u65F6\u53D6\u4E0D\u5230",
  costumesSource: "\u6765\u6E90\u4E0E\u7248\u6743",
  posesImageFail: "\u7EBF\u7A3F\u6682\u65F6\u53D6\u4E0D\u5230",
  posesSource: "\u6765\u6E90\u4E0E\u7248\u6743",
  posesAngle_front: "\u6B63\u9762",
  posesAngle_diag: "\u659C\u4FA7",
  posesAngle_side: "\u4FA7\u9762",
  posesAngle_high: "\u4FEF\u89C6",
  posesAngle_low: "\u4EF0\u89C6",
  tabCloud: "\u4E91\u7AEF",
  tabTerminal: "\u7EC8\u7AEF",
  termConnecting: "\u6B63\u5728\u8BFB\u53D6 ComfyUI \u7684\u8F93\u51FA\u2026",
  termNoLog: "\u5F53\u524D\u670D\u52A1\u662F\u5916\u90E8\u5B9E\u4F8B\uFF0C\u4F46\u6CA1\u627E\u5230\u5B83\u7684\u65E5\u5FD7\u6587\u4EF6\uFF08\u9ED8\u8BA4\u5728 <\u5B89\u88C5\u76EE\u5F55>/user/comfyui.log\uFF09\u3002\u82E5\u7528 --user-directory \u6539\u8FC7\u4F4D\u7F6E\uFF0C\u8FD9\u91CC\u5C31\u8BFB\u4E0D\u5230\u3002",
  termNotManaged: "\u5F53\u524D\u670D\u52A1\u662F\u5916\u90E8\u5B9E\u4F8B \u2014\u2014 \u5B83\u7684 stdout \u5728\u542F\u52A8\u5B83\u7684\u90A3\u4E2A\u7EC8\u7AEF\u91CC\uFF0C\u63D2\u4EF6\u8BFB\u4E0D\u5230\u3002\u8FD9\u91CC\u663E\u793A\u7684\u662F\u5B83\u5199\u7684 user/comfyui.log\u3002",
  termNotStarted: "\u670D\u52A1\u8FD8\u6CA1\u542F\u52A8\u3002\u70B9\u53F3\u4FA7\u300C\u542F\u52A8\u300D\u4F1A\u62C9\u8D77 ComfyUI\uFF0C\u52A0\u8F7D\u65E5\u5FD7\u4F1A\u51FA\u73B0\u5728\u8FD9\u91CC\u3002",
  termStarting: "\u6B63\u5728\u542F\u52A8 ComfyUI\uFF0C\u52A0\u8F7D\u65E5\u5FD7\u4F1A\u9646\u7EED\u51FA\u73B0\uFF08\u51B7\u542F\u53EF\u80FD\u8981\u51E0\u5341\u79D2\uFF09\u3002",
  termLogOnly: "\u6B63\u5728\u8BFB\u53D6 ComfyUI \u7684\u65E5\u5FD7\u6587\u4EF6\uFF08\u670D\u52A1\u5F53\u524D\u72B6\u6001\u672A\u77E5\uFF0C\u65E5\u5FD7\u662F\u5B83\u4E0A\u4E00\u6B21\u8FD0\u884C\u65F6\u5199\u7684\uFF09\u3002",
  termFailed: "\u542F\u52A8\u5931\u8D25\uFF0C\u539F\u56E0\u89C1\u4E0B\uFF08\u6216\u56DE\u5BF9\u8BDD\u91CC\u770B\u9519\u8BEF\u8BE6\u60C5\uFF09\u3002",
  termStart: "\u542F\u52A8",
  termStop: "\u5173\u673A",
  termCancelStart: "\u53D6\u6D88\u542F\u52A8",
  termStopBusy: "\u961F\u5217\u91CC\u8FD8\u6709\u4EFB\u52A1\u5728\u8DD1\uFF0C\u73B0\u5728\u5173\u673A\u8FD9\u4E9B\u4EFB\u52A1\u4F1A\u4E22\u5931\u3002\u786E\u5B9A\u8981\u505C\u6389\u5417\uFF1F",
  termStopExternal: "\u8FD9\u4E2A\u5B9E\u4F8B\u4E0D\u662F\u63D2\u4EF6\u62C9\u8D77\u7684\uFF0C\u63D2\u4EF6\u4E0D\u4F1A\u53BB\u5173\u522B\u4EBA\u7684\u8FDB\u7A0B\u3002",
  termEmpty: "\u8FD8\u6CA1\u6709\u8F93\u51FA\u3002\u670D\u52A1\u521A\u62C9\u8D77\u65F6\u8FD9\u91CC\u4F1A\u9646\u7EED\u51FA\u73B0\u52A0\u8F7D\u65E5\u5FD7\u3002",
  termExternal: "\u5916\u90E8\u5B9E\u4F8B",
  termFilter: "\u8FC7\u6EE4\u2026",
  termPause: "\u6682\u505C",
  termResume: "\u7EE7\u7EED",
  termFollow: "\u8DDF\u968F\u5E95\u90E8",
  termCopy: "\u590D\u5236\u65E5\u5FD7",
  termCopied: "\u65E5\u5FD7\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F",
  termStopConfirm: "\u4ECD\u8981\u505C\u6B62",
  termClear: "\u6E05\u5C4F",
  termDropped: "\u66F4\u65E9\u7684 {n} \u884C\u5DF2\u6EDA\u51FA\u7F13\u51B2\uFF08\u6700\u591A\u4FDD\u7559 2000 \u884C\uFF09\u3002",
  termNoMatch: "\u6CA1\u6709\u5339\u914D\u7684\u884C\u3002",
  tabWorkflow: "\u5DE5\u4F5C\u6D41",
  selectWorkflow: "\u9009\u62E9\u5DE5\u4F5C\u6D41\u2026",
  modeConversation: "\u53D1\u8FDB\u5BF9\u8BDD",
  modeConversationHint: "\u628A\u8FD0\u884C\u6307\u4EE4\u53D1\u8FDB\u5F53\u524D\u5BF9\u8BDD\uFF0C\u7531\u6A21\u578B\u6267\u884C\uFF1B\u56FE\u7247\u4F1A\u51FA\u73B0\u5728\u5BF9\u8BDD\u91CC",
  modeDirect: "\u76F4\u63A5\u751F\u6210",
  modeDirectHint: "\u76F4\u63A5\u6267\u884C\uFF0C\u4E0D\u6D88\u8017\u6A21\u578B\u5F80\u8FD4\uFF1B\u4EA7\u7269\u53EA\u5728\u672C\u9762\u677F\u663E\u793A",
  run: "\u751F\u6210",
  running: "\u8FD0\u884C\u4E2D\u2026",
  moreParams: "\u66F4\u591A\u53C2\u6570",
  outputTitle: "\u8F93\u51FA",
  emptyWorkflows: "\u8FD8\u6CA1\u6709\u5DE5\u4F5C\u6D41\u3002",
  emptyWorkflowsHint: "\u628A ComfyUI \u5BFC\u51FA\u7684\u5DE5\u4F5C\u6D41 JSON\uFF08API / UI \u683C\u5F0F\uFF09\u6216\u539F\u56FE PNG \u76F4\u63A5\u62D6\u8FDB\u9762\u677F\uFF0C\u6216\u70B9\u53F3\u4E0A\u89D2\u300C\u5BFC\u5165\u5DE5\u4F5C\u6D41\u300D\u9009\u62E9/\u7C98\u8D34\u3002",
  needRequired: "\u8FD8\u5DEE\u5FC5\u586B\u53C2\u6570\uFF1A",
  instructionFilled: "\u5DF2\u628A\u8FD0\u884C\u6307\u4EE4\u586B\u5165\u8F93\u5165\u6846\uFF0C\u6309\u56DE\u8F66\u53D1\u9001\u540E\u7531\u6A21\u578B\u6267\u884C\u3002",
  instructionFailed: "\u6CA1\u627E\u5230\u8F93\u5165\u6846\uFF0C\u8BF7\u624B\u52A8\u590D\u5236\u53C2\u6570\u540E\u8BA9\u6A21\u578B\u8FD0\u884C\u3002",
  undescribedHint: "\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\u8FD8\u6CA1\u6709\u7528\u9014\u8BF4\u660E\uFF0C\u6A21\u578B\u4E0E\u4F60\u81EA\u5DF1\u90FD\u53EA\u80FD\u9760\u6807\u9898\u731C\u3002\u53EF\u4EE5\u8BA9\u6A21\u578B\u8865\u4E00\u6761\u3002",
  fieldImagePlaceholder: "\u56FE\u7247\u7EDD\u5BF9\u8DEF\u5F84\uFF08\u4E5F\u53EF\u4EE5\u5148\u5728\u8D44\u4EA7\u5E93\u590D\u5236\u8DEF\u5F84\uFF09",
  brokenHint: "\u6709 {n} \u4E2A\u6587\u4EF6\u4E0D\u662F\u53EF\u7528\u7684 API \u683C\u5F0F\u5DE5\u4F5C\u6D41\uFF0C\u5DF2\u8DF3\u8FC7\u3002",
  requiredField: "\u5FC5\u586B",
  replaceImage: "\u6362\u4E00\u5F20",
  clearImage: "\u6E05\u9664",
  uploading: "\u6B63\u5728\u4E0A\u4F20\u2026",
  dropImage: "\u62D6\u5165\u56FE\u7247\uFF0C\u6216\u70B9\u51FB\u9009\u62E9",
  dropImageHint: "\u4E5F\u652F\u6301\u76F4\u63A5\u7C98\u8D34 \xB7 PNG / JPG / WEBP / GIF",
  manualPath: "\u56FE\u5DF2\u7ECF\u5728\u67D0\u4E2A\u76EE\u5F55\u91CC\uFF1F\u76F4\u63A5\u586B\u8DEF\u5F84",
  manualPathCancel: "\u6536\u8D77\u624B\u586B",
  manualPathHint: "\u56FE\u7247\u7684\u7EDD\u5BF9\u8DEF\u5F84\uFF0C\u56DE\u8F66\u786E\u8BA4",
  previewInput: "\u8F93\u5165\u56FE",
  previewOutput: "\u8F93\u51FA",
  previewInputTag: "\u5F85\u751F\u6210",
  previewEmpty: "\u751F\u6210\u540E\u7ED3\u679C\u4F1A\u51FA\u73B0\u5728\u8FD9\u91CC",
  previewPickWorkflow: "\u5148\u9009\u4E00\u4E2A\u5DE5\u4F5C\u6D41",
  runModeLabel: "\u8FD0\u884C\u65B9\u5F0F",
  runDone: "\u5B8C\u6210\uFF1A{n} \u4E2A\u4EA7\u7269\uFF0C\u7528\u65F6 {ms} ms",
  runFailed: "\u8FD0\u884C\u5931\u8D25",
  missingModels: "\u672C\u673A\u6CA1\u6709\u8FD9\u4E9B\u6A21\u578B\uFF1A{names}\uFF0C\u76F4\u63A5\u8DD1\u4F1A\u5931\u8D25\u3002",
  outputDirLabel: "\u8F93\u51FA\u5230",
  outputDirReset: "\u6062\u590D\u9ED8\u8BA4",
  outputDirHint: "\u7559\u7A7A\u5C31\u7528\u5BBF\u4E3B\u9ED8\u8BA4\u76EE\u5F55\uFF1B\u586B\u7684\u8DEF\u5F84\u5FC5\u987B\u5728 workspace \u6216\u5DF2\u6388\u6743\u7684\u76EE\u5F55\u91CC\u3002",
  submitted: "\u5DF2\u63D0\u4EA4\uFF0C\u6B63\u5728\u51FA\u56FE\u2026",
  adminTitle: "\u5DE5\u4F5C\u6D41\u7BA1\u7406",
  importBatchDone: "\u5DF2\u5BFC\u5165 {n} \u4E2A\uFF1A{names}",
  importBatchFailed: "{n} \u4E2A\u5BFC\u5165\u5931\u8D25",
  presetsTitle: "\u9884\u8BBE\uFF08\u6A21\u578B\u53EF\u7528 comfyui_run \u7684 preset \u5957\u7528\uFF09",
  presetDelete: "\u5220\u9664",
  presetDeleted: "\u5DF2\u5220\u9664\u9884\u8BBE\u300C{name}\u300D",
  sendToChat: "\u9001\u8FDB\u5BF9\u8BDD",
  sendToChatHint: "\u628A\u4E00\u6761\u80FD\u76F4\u63A5\u7528\u7684\u63D0\u793A\u8BCD\u586B\u8FDB\u8F93\u5165\u6846\uFF0C\u751F\u56FE\u4ECD\u8D70\u6A21\u578B\u4FA7\u5DE5\u5177",
  sendToChatPrompt: "\u8BF7\u7528\u5DE5\u4F5C\u6D41 {id} \u51FA\u56FE\uFF1A",
  sendToChatDone: "\u5DF2\u586B\u8FDB\u5BF9\u8BDD\u8F93\u5165\u6846",
  sendToChatFailed: "\u6CA1\u627E\u5230\u5BF9\u8BDD\u8F93\u5165\u6846 \u2014\u2014 \u5148\u5207\u5230\u5BF9\u8BDD\u9762\u677F\u518D\u8BD5",
  filterAll: "\u5168\u90E8",
  filterEnabled: "\u5DF2\u542F\u7528",
  filterImage: "\u5403\u56FE",
  filterWarning: "\u6709\u544A\u8B66",
  filterDisabled: "\u5DF2\u505C\u7528",
  searchWorkflows: "\u641C\u7D22\u6807\u9898 / id / \u5E95\u6A21 / \u5907\u6CE8",
  expandAll: "\u5168\u90E8\u5C55\u5F00",
  collapseAll: "\u5168\u90E8\u6536\u8D77",
  runSettings: "\u8FD0\u884C\u8BBE\u7F6E",
  activeQueueHint: "\u5C55\u5F00\u6D3B\u8DC3\u4EFB\u52A1",
  queueEmpty: "\u5F53\u524D\u6CA1\u6709\u6B63\u5728\u8DD1\u7684\u4EFB\u52A1",
  queueRunning: "\u8FD0\u884C\u4E2D",
  queueQueued: "\u6392\u961F\u4E2D",
  queueUnknownWorkflow: "\uFF08\u672A\u77E5\u5DE5\u4F5C\u6D41\uFF09",
  serviceOnline: "\u5728\u7EBF",
  serviceStarting: "\u542F\u52A8\u4E2D",
  serviceFailed: "\u542F\u52A8\u5931\u8D25",
  serviceUnknown: "\u72B6\u6001\u672A\u77E5",
  serviceHint: "\u70B9\u51FB\u67E5\u770B\u6D3B\u8DC3\u4EFB\u52A1",
  serviceManagedHint: "\u8FD9\u4E2A\u5B9E\u4F8B\u7531\u63D2\u4EF6\u62C9\u8D77\uFF1B\u70B9\u5F00\u53EF\u770B\u6D3B\u8DC3\u4EFB\u52A1",
  togglesUnavailable: "\u8FD9\u4E2A\u90E8\u7F72\u4E0D\u7ED9\u6539\u8FD0\u884C\u8BBE\u7F6E",
  chipImage: "\u5403\u56FE",
  chipVideo: "\u51FA\u89C6\u9891",
  chipAudio: "\u51FA\u97F3\u9891",
  inputsCount: "\u8F93\u5165",
  nodesCount: "\u8282\u70B9",
  expandCard: "\u5C55\u5F00\u8BE6\u60C5",
  collapseCard: "\u6536\u8D77\u8BE6\u60C5",
  titleField: "\u6807\u9898",
  noteField: "\u7528\u9014\u5907\u6CE8",
  adminSave: "\u4FDD\u5B58",
  adminSaving: "\u4FDD\u5B58\u4E2D\u2026",
  slotsTitle: "\u8F93\u5165\u69FD\u4F4D\uFF08vars \u80FD\u7528\u7684\u952E\uFF09",
  slotsEmpty: "\u8FD9\u5957\u6A21\u677F\u6CA1\u6709\u66B4\u9732\u53EF\u586B\u7684\u53C2\u6570",
  slotRequired: "\u5FC5\u586B",
  slotDefault: "\u9ED8\u8BA4 {value}",
  showAdvanced: "\u5C55\u5F00 {n} \u4E2A\u9AD8\u7EA7\u53C2\u6570",
  hideAdvanced: "\u6536\u8D77\u9AD8\u7EA7\u53C2\u6570",
  groupWarningHint: "\u7EC4\u5185\u6709\u6A21\u677F\u7F3A\u8282\u70B9\u6216\u7F3A\u6A21\u578B",
  emptyWorkflowFiltered: "\u6CA1\u6709\u7B26\u5408\u7B5B\u9009\u7684\u5DE5\u4F5C\u6D41",
  emptyWorkflowFilteredHint: "\u6E05\u7A7A\u641C\u7D22\u6216\u628A\u7B5B\u9009\u5207\u56DE\u300C\u5168\u90E8\u300D",
  gpuUnknown: "\u663E\u5B58\u672A\u77E5\uFF08ComfyUI \u6CA1\u8FDE\u4E0A\uFF09",
  vramUsed: "\u663E\u5B58\u5DF2\u7528 {pct}%",
  activeRuns: "{n} \u4E2A\u4EFB\u52A1\u5728\u8DD1",
  interrupt: "\u4E2D\u65AD\u5F53\u524D\u4EFB\u52A1",
  startService: "\u542F\u52A8 ComfyUI",
  stopService: "\u505C\u6B62\u6258\u7BA1\u670D\u52A1",
  auditTemplates: "\u4F53\u68C0\u6A21\u677F",
  doctorTitle: "\u73AF\u5883\u81EA\u68C0",
  doctorRun: "\u73AF\u5883\u81EA\u68C0",
  doctorRunning: "\u81EA\u68C0\u4E2D\u2026",
  doctorClose: "\u5173\u95ED",
  doctorLevelOk: "\u6B63\u5E38",
  doctorLevelWarn: "\u6CE8\u610F",
  doctorLevelFail: "\u963B\u65AD",
  doctorPass: "\u4E00\u5207\u5C31\u7EEA\uFF0C\u53EF\u4EE5\u76F4\u63A5\u51FA\u56FE\u3002",
  doctorBlocked: "\u6709\u963B\u65AD\u9879\uFF0C\u6309\u4E0B\u9762\u7684\u5EFA\u8BAE\u5904\u7406\u540E\u91CD\u8DD1\u81EA\u68C0\u3002",
  doctorError: "\u81EA\u68C0\u6CA1\u8DD1\u6210\uFF1A{message}",
  hostContractTitle: "\u68C0\u6D4B\u5230\u5BBF\u4E3B\u63A5\u53E3\u5951\u7EA6\u5F02\u5E38",
  hostContractHint: "\u8BF7\u67E5\u770B\u300C\u5DE5\u4F5C\u6D41 \u2192 \u73AF\u5883\u81EA\u68C0\u300D\u5B9A\u4F4D\u5177\u4F53\u63A5\u53E3\u53D8\u66F4\uFF0C\u6216\u6838\u5BF9 DSH \u5BBF\u4E3B\u7248\u672C\u517C\u5BB9\u6027\u3002",
  hostContractDismiss: "\u77E5\u9053\u4E86",
  bootstrap: "\u4E00\u952E\u751F\u6210\u57FA\u7840\u6A21\u677F",
  bootstrapDone: "\u5DF2\u751F\u6210 {n} \u4E2A\u6A21\u677F",
  bootstrapSkipped: "\uFF08{n} \u4E2A\u5DF2\u5B58\u5728\uFF0C\u672A\u8986\u76D6\uFF09",
  bootstrapBlocked: "\u751F\u6210\u4E0D\u4E86\uFF1A{message}",
  interrupted: "\u5DF2\u8BF7\u6C42\u4E2D\u65AD\u5F53\u524D\u4EFB\u52A1\u3002",
  freed: "\u5DF2\u8BF7\u6C42\u91CA\u653E\u663E\u5B58\u3002",
  stopped: "\u5DF2\u505C\u6389\u672C\u63D2\u4EF6\u62C9\u8D77\u7684 ComfyUI\u3002",
  stoppedNothing: "\u6CA1\u6709\u672C\u63D2\u4EF6\u62C9\u8D77\u7684\u8FDB\u7A0B\uFF0C\u672A\u505C\u6B62\u4EFB\u4F55\u4E1C\u897F\u3002",
  auditFailed: "\u4F53\u68C0\u6CA1\u6210\u529F\u3002",
  deleteWorkflow: "\u5220\u6A21\u677F",
  deleteWorkflowConfirm: "\u5220\u9664\u6A21\u677F\u300C{id}\u300D\uFF1F\u4F1A\u8FDE\u5B83\u7684\u53D8\u91CF\u5907\u6CE8\u4E00\u8D77\u5220\u6389\uFF0C\u4EA7\u7269\u4E0D\u53D7\u5F71\u54CD\u3002",
  workflowDeleted: "\u5DF2\u5220\u9664\u6A21\u677F\uFF1A{id}",
  auditDead: "\u7F3A\u8282\u70B9\uFF08\u8DD1\u4E0D\u8D77\u6765\uFF09\uFF1A{names}",
  auditDegraded: "\u7F3A\u6A21\u578B\uFF08\u4F1A\u8DD1\u504F\uFF09\uFF1A{names}",
  adminSub: "{on}/{all} \u4E2A\u5BF9\u6A21\u578B\u53EF\u7528",
  adminSaved: "\u5DF2\u4FDD\u5B58",
  progressToggle: "\u7CBE\u786E\u8FDB\u5EA6\uFF08WebSocket\uFF09",
  progressToggleHint: "\u5F00\u542F\u540E\uFF0C\u9762\u677F\u4E0E\u5DE5\u5177\u63D0\u4EA4\u7684\u8FD0\u884C\u90FD\u4F1A\u901A\u8FC7 /ws \u8BB0\u5F55 {value}/{max} \u767E\u5206\u6BD4\u4E0E\u5B9E\u65F6\u6F5C\u7A7A\u95F4\u9884\u89C8\u5E27\uFF08\u5168\u7A0B\u4EC5\u5185\u5B58\u7F13\u5B58\u3001\u96F6\u843D\u76D8\uFF09\u3002\u6539\u5B8C\u4E0B\u4E00\u6B21\u63D0\u4EA4\u5373\u751F\u6548\uFF0C\u4E0D\u7528\u91CD\u542F\u3002",
  progressToggleFromConfig: "\u5F53\u524D\u503C\u6765\u81EA\u542F\u52A8\u914D\u7F6E\u6216\u5185\u7F6E\u9ED8\u8BA4\uFF08\u8FD8\u6CA1\u5728\u9762\u677F\u4E0A\u6539\u8FC7\uFF09",
  runWaitToggle: "\u51FA\u56FE\u540E\u540C\u6B65\u7B49\u7ED3\u679C",
  runWaitHint: "\u5F00\u542F\u540E\uFF0C\u5DE5\u5177\u51FA\u56FE\u4F1A\u7B49\u5230\u4EA7\u7269\u843D\u76D8\u624D\u8FD4\u56DE\uFF08\u6700\u591A\u7B49\u914D\u7F6E\u91CC\u7684 runWaitMaxMs\uFF0C\u9ED8\u8BA4 30 \u5206\u949F\uFF1B\u8D85\u65F6\u8FD4\u56DE pending \u5E76\u8F6C\u540E\u53F0\u7EE7\u7EED\u6536\u56FE\uFF09\uFF0C\u987A\u5E26\u628A\u4EA7\u7269\u767B\u8BB0\u8FDB\u8D44\u4EA7\u5E93\uFF1B\u5173\u95ED\u65F6\u63D0\u4EA4\u5B8C\u5C31\u628A\u63A7\u5236\u6743\u4EA4\u56DE\u5BF9\u8BDD\uFF0C\u7531\u540E\u53F0\u81EA\u52A8\u6536\u56FE\u843D\u76D8\u5E76\u66F4\u65B0\u5361\u7247\u3002\u53EA\u5F71\u54CD\u5DE5\u5177\u7684\u9ED8\u8BA4\u884C\u4E3A\uFF0C\u5DE5\u5177\u8C03\u7528\u91CC\u663E\u5F0F\u4F20 wait \u4ECD\u4EE5\u5B83\u4E3A\u51C6\u3002\u6539\u5B8C\u4E0B\u4E00\u6B21\u63D0\u4EA4\u5373\u751F\u6548\u3002",
  notifyModeToggle: "\u540E\u53F0\u51FA\u56FE\u5B8C\u6210\u540E\u63D0\u9192\u5BF9\u8BDD",
  notifyModeHint: "\u63A7\u5236\u540E\u53F0\u6536\u56FE\u7ED3\u675F\u540E\u662F\u5426\u4E3B\u52A8\u5524\u9192\u5BF9\u8BDD\uFF08Agent.followup\uFF09\u3002\u300C\u5173\u95ED\u300D\u4E0B\u540E\u53F0\u4ECD\u4F1A\u81EA\u52A8\u6536\u56FE\u3001\u767B\u8BB0\u76F8\u518C\u5E76\u66F4\u65B0\u5361\u7247\uFF0C\u4F46\u7EDD\u4E0D\u4E3B\u52A8\u6253\u65AD\u5BF9\u8BDD\uFF1B\u300C\u4EC5\u6210\u529F\u300D\u53EA\u5728\u771F\u6B63\u51FA\u56FE\u6210\u529F\u65F6\u63D0\u9192\u4E00\u6B21\uFF0C\u4E2D\u65AD/\u5931\u8D25/\u8D85\u65F6\u4E00\u5F8B\u9759\u9ED8\uFF1B\u300C\u6210\u529F\u4E0E\u5931\u8D25\u300D\u4F1A\u989D\u5916\u56DE\u62A5\u771F\u5B9E\u6267\u884C\u5931\u8D25\uFF08\u7528\u6237\u624B\u52A8\u4E2D\u65AD\u4E0E\u8F6C\u540E\u53F0\u6C38\u4E0D\u63D0\u9192\uFF09\u3002\u6539\u5B8C\u4E0B\u4E00\u6B21\u63D0\u4EA4\u5373\u751F\u6548\u3002",
  notifyModeOff: "\u5173\u95ED\uFF08\u9759\u9ED8\u540E\u53F0\uFF09",
  notifyModeDoneOnly: "\u4EC5\u51FA\u56FE\u6210\u529F",
  notifyModeAll: "\u6210\u529F\u4E0E\u5931\u8D25",
  rerunCancelled: "\u91CD\u8DD1\u4EFB\u52A1\u5DF2\u4E2D\u65AD\u3002",
  importWorkflow: "\u5BFC\u5165\u5DE5\u4F5C\u6D41",
  importName: "\u5DE5\u4F5C\u6D41\u540D\uFF08\u7528\u6765\u751F\u6210 id\uFF0C\u53EF\u7559\u7A7A\uFF09",
  importPlaceholder: "\u7C98\u8D34 ComfyUI \u5DE5\u4F5C\u6D41 JSON\uFF08API \u6216 UI \u683C\u5F0F\uFF09\uFF0C\u6216\u76F4\u63A5\u62D6\u5165 .json / .png \u6587\u4EF6",
  importPickFile: "\u9009\u62E9\u6587\u4EF6",
  importSubmit: "\u5BFC\u5165",
  importConfirmBtn: "\u786E\u8BA4\u8986\u76D6",
  importCancel: "\u53D6\u6D88",
  importDone: "\u5DF2\u5BFC\u5165 {id}",
  importReplaced: "\u5DF2\u8986\u76D6 {id}\uFF08\u5907\u6CE8\u4E0E schema \u4FDD\u7559\uFF09",
  importHint: "\u652F\u6301 API / UI \u683C\u5F0F JSON \u6216\u5E26\u5DE5\u4F5C\u6D41\u5143\u6570\u636E\u7684 ComfyUI \u539F\u56FE PNG\uFF08\u53EF\u76F4\u63A5\u62D6\u653E\u6216\u6279\u91CF\u9009\u62E9\uFF1BUI \u683C\u5F0F\u9700 ComfyUI \u5728\u7EBF\u81EA\u52A8\u8F6C\u6362\uFF09",
  importEmpty: "\u5148\u628A\u5DE5\u4F5C\u6D41 JSON \u7C98\u8FDB\u6765\uFF08\u6216\u70B9\u300C\u9009\u62E9\u6587\u4EF6\u300D/ \u76F4\u63A5\u62D6\u5165 JSON\u3001PNG\uFF09",
  importConfirmOverwrite: "\u5DF2\u5B58\u5728\u540D\u4E3A {id} \u7684\u5DE5\u4F5C\u6D41\u3002\u8986\u76D6\u4F1A\u66FF\u6362\u6A21\u677F\uFF08\u5907\u6CE8\u4E0E schema \u4FDD\u7559\uFF0C\u65E7\u6A21\u677F\u5907\u4EFD\u4E3A .json.bak\uFF09\u3002\u786E\u5B9A\u8986\u76D6\u5417\uFF1F",
  enableHint: "\u70B9\u51FB\u542F\u7528\uFF1A\u6A21\u578B\u53EF\u4EE5\u8C03\u7528\u5B83",
  disableHint: "\u70B9\u51FB\u505C\u7528\uFF1A\u6A21\u578B\u4E0D\u518D\u770B\u5230\u5B83",
  disabledBadge: "\u5DF2\u505C\u7528",
  noModel: "\u672A\u8BC6\u522B\u5E95\u6A21",
  notePlaceholder: "\u5199\u4E00\u53E5\u7528\u9014\u5907\u6CE8\uFF08\u6A21\u578B\u9760\u5B83\u5224\u65AD\u8BE5\u4E0D\u8BE5\u7528\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\uFF09",
  loadingWorkflows: "\u6B63\u5728\u8BFB\u53D6\u5DE5\u4F5C\u6D41\u2026",
  allPanelsOff: "\u9762\u677F\u90FD\u88AB\u5173\u6389\u4E86\u3002",
  allPanelsOffHint: "\u5728\u914D\u7F6E\u91CC\u628A disabledComponents \u6E05\u7A7A\uFF0C\u6216\u5220\u6389\u5176\u4E2D\u7684 panel.* \u9879\u3002",
  freeMemory: "\u91CA\u653E\u5185\u5B58",
  ready: "\u6A21\u578B\u5DF2\u5C31\u7EEA",
  offline: "\u670D\u52A1\u79BB\u7EBF",
  done: "\u5DF2\u5B8C\u6210",
  clearPreview: "\u6E05\u9664\u9884\u89C8",
  download: "\u4E0B\u8F7D",
  useAsReference: "\u7528\u4F5C\u53C2\u8003",
  usedAsReference: "\u5DF2\u8BBE\u4E3A\u53C2\u8003\u56FE",
  reuseParams: "\u590D\u7528\u53C2\u6570",
  reuseHint: "\u53C2\u6570\u5DF2\u662F\u6700\u65B0\u4E00\u6B21\u8FD0\u884C\u7684\u503C",
  promptLabel: "\u753B\u9762\u63CF\u8FF0",
  promptPlaceholder: "\u63CF\u8FF0\u4F60\u60F3\u8981\u7684\u753B\u9762",
  referenceImage: "\u53C2\u8003\u539F\u56FE",
  aspectRatio: "\u753B\u9762\u6BD4\u4F8B",
  paramsLabel: "\u751F\u6210\u53C2\u6570",
  modelLabel: "\u6A21\u578B",
  memoryFreed: "\u5DF2\u901A\u77E5 ComfyUI \u91CA\u653E\u663E\u5B58",
  tabMaterials: "\u7D20\u6750\u5E93",
  saveAsMaterial: "\u5B58\u4E3A\u7D20\u6750",
  savedAsMaterial: "\u5DF2\u5B58\u8FDB\u4E2A\u4EBA\u7D20\u6750\u5E93\uFF1A",
  materialsAllPacks: "\u5168\u90E8",
  materialsSearchPh: "\u641C\u7D22\u4E2D\u82F1\u6587\u540D / \u6807\u7B7E / \u63D0\u793A\u8BCD\uFF08\u7A7A\u683C\u5206\u9694 AND\uFF09",
  materialsOnlySafe: "\u53EA\u770B\u5E38\u89C4",
  materialsRoleAll: "\u5168\u90E8\u7528\u9014",
  materialsRole_character: "\u89D2\u8272",
  materialsRole_pose: "\u59FF\u52BF",
  materialsRole_costume: "\u670D\u88C5",
  materialsRole_style: "\u753B\u98CE",
  materialsRole_detail: "\u7EC6\u8282",
  materialsRole_scene: "\u573A\u666F",
  materialsRole_prompt: "\u63D0\u793A\u8BCD",
  materialsRole_other: "\u5176\u5B83",
  materialsAllCategories: "\u5168\u90E8\u5206\u7C7B",
  materialsCollectionsTab: "\u89D2\u8272\u7EC4\u5408\u5361",
  materialsNewBtn: "+ \u65B0\u5EFA\u7D20\u6750",
  materialsImportBtn: "\u5BFC\u5165",
  materialsExportBtn: "\u5BFC\u51FA",
  materialsEmpty: "\u6682\u65E0\u5339\u914D\u7684\u7D20\u6750\u3002\u6362\u4E2A\u8BCD\u8BD5\u8BD5\uFF0C\u6216\u5207\u5230\u300C\u5168\u90E8\u300D\u8DE8\u5E93\u641C\u7D22\u3002",
  materialsPersonalEmpty: "\u4E2A\u4EBA\u7D20\u6750\u5E93\u8FD8\u662F\u7A7A\u7684\u3002\u70B9\u300C+ \u65B0\u5EFA\u7D20\u6750\u300D\uFF0C\u6216\u4ECE\u76F8\u518C/\u56FE\u9274\u4E00\u952E\u6536\u85CF\u3002",
  materialsLoading: "\u6B63\u5728\u52A0\u8F7D\u7D20\u6750\u2026",
  materialsCopyPrompt: "\u590D\u5236\u63D0\u793A\u8BCD",
  materialsCopyPromptShort: "\u63D0\u793A\u8BCD",
  materialsCopiedPrompt: "\u5DF2\u590D\u5236\u63D0\u793A\u8BCD\uFF1A",
  materialsToChat: "\u585E\u5BF9\u8BDD",
  materialsFetch: "\u843D\u76D8",
  materialsFetched: "\u5DF2\u843D\u76D8\uFF1A",
  materialsCollect: "\u2605 \u6536\u85CF",
  materialsCollectHint: "\u53E6\u5B58\u4E00\u4EFD\u5230\u4E2A\u4EBA\u7D20\u6750\u5E93\uFF08\u79BB\u7EBF\u53EF\u7528\u3001\u53EF\u81EA\u7531\u8865\u5145\u5907\u6CE8\u548C\u89E6\u53D1\u8BCD\uFF09",
  materialsEdit: "\u7F16\u8F91",
  materialsViewsUnit: "\u89C6\u56FE",
  materialsImageFail: "\u56FE\u6682\u65F6\u8BFB\u4E0D\u5230",
  materialsViewSingle: "\u770B\u5355\u683C",
  materialsViewSheet: "\u770B\u6574\u677F",
  materialsDesignTip: "\u8BBE\u8BA1\u8981\u70B9",
  materialsCreateTitle: "\u65B0\u5EFA\u4E2A\u4EBA\u7D20\u6750",
  materialsEditTitle: "\u7F16\u8F91\u4E2A\u4EBA\u7D20\u6750",
  materialsFieldName: "\u540D\u79F0",
  materialsFieldNamePh: "\u4F8B\u5982\uFF1A\u6211\u5BB6 OC \u7231\u4E3D\u4E1D / \u6B27\u6F2B\u6E05\u7EBF\u753B\u98CE",
  materialsFieldRole: "\u7528\u9014\u89D2\u8272",
  materialsFieldCategory: "\u5206\u7C7B",
  materialsFieldCategoryPh: "\u4F8B\u5982\uFF1AOC / \u5E38\u7528\u753B\u98CE\uFF08\u53EF\u7528 / \u5206\u4E8C\u7EA7\uFF09",
  materialsFieldTags: "\u6807\u7B7E\uFF08\u9017\u53F7\u5206\u9694\uFF09",
  materialsFieldTagsPh: "\u91D1\u53D1, \u5B66\u9662\u98CE, LoRA\u89E6\u53D1\u8BCD",
  materialsFieldEn: "\u82F1\u6587\u540D / \u672F\u8BED",
  materialsFieldPrompt: "\u6B63\u5411\u63D0\u793A\u8BCD / \u89E6\u53D1\u8BCD",
  materialsFieldPromptPh: "\u53EF\u76F4\u63A5\u62FC\u8FDB\u751F\u6210\u63D0\u793A\u8BCD\u7684\u8BCD\u7EC4\u6216 LoRA \u89E6\u53D1\u8BCD",
  materialsFieldNegPrompt: "\u8D1F\u5411\u63D0\u793A\u8BCD\uFF08\u53EF\u9009\uFF09",
  materialsFieldNegPromptPh: "\u53EF\u9009\uFF0C\u914D\u8FDB\u8D1F\u5411\u69FD\u4F4D",
  materialsFieldDesc: "\u7B80\u4ECB / \u5907\u6CE8",
  materialsFieldDescPh: "\u8BB0\u5F55\u4F7F\u7528\u5EFA\u8BAE\u3001\u642D\u914D\u6743\u91CD\u6216\u4EBA\u7269\u8BBE\u5B9A",
  materialsFieldImages: "\u53C2\u8003\u56FE\uFF08\u53EF 0 \u5F20\u4F5C\u7EAF\u63D0\u793A\u8BCD\u5361\uFF0C\u4E5F\u53EF\u591A\u56FE\u4F5C\u591A\u69FD\u4F4D\u8BBE\u5B9A\u5361\uFF09",
  materialsAddImage: "+ \u6DFB\u52A0\u56FE\u7247",
  materialsCopyFromGallery: "\u5C06\u4ECE\u76F8\u518C\u590D\u5236\u539F\u56FE\u8FDB\u4E2A\u4EBA\u5E93",
  materialsNoImageHint: "\u672A\u6DFB\u52A0\u56FE\u7247\uFF08\u5C06\u4FDD\u5B58\u4E3A\u7EAF\u63D0\u793A\u8BCD\u7D20\u6750\u5361\uFF09",
  materialsFieldAdult: "\u6807\u8BB0\u4E3A\u6210\u4EBA\u5411\uFF08\u5F00\u542F\u300C\u53EA\u770B\u5E38\u89C4\u300D\u65F6\u9690\u85CF\uFF09",
  materialsNameRequired: "\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A\u3002",
  materialsSaving: "\u4FDD\u5B58\u4E2D\u2026",
  materialsSaveBtn: "\u4FDD\u5B58",
  materialsDeleted: "\u5DF2\u5220\u9664\u4E2A\u4EBA\u7D20\u6750\uFF1A",
  materialsDeleteConfirm: "\u786E\u8BA4\u5220\u9664\u300C{name}\u300D\uFF1F\u5173\u8054\u7684\u672C\u5730\u56FE\u7247\u4E5F\u4F1A\u4E00\u5E76\u5220\u9664\u3002",
  materialsImported: "\u5BFC\u5165\u5B8C\u6210\uFF1A\u65B0\u589E {added} \u6761\uFF08\u8DF3\u8FC7 {skipped} \u6761\uFF0C\u91CD\u547D\u540D {renamed} \u6761\uFF0C\u7EC4\u5408\u5361 {cols} \u5957\uFF09",
  materialsSaveCol: "\u53E6\u5B58\u4E3A\u4E2A\u4EBA\u7EC4\u5408\u5361",
  materialsColSaved: "\u5DF2\u5B58\u4E3A\u4E2A\u4EBA\u7EC4\u5408\u5361\uFF1A",
  materialsPalette: "\u914D\u8272\uFF1A",
  materialsStatus: "\u5171 {total} \u6761",
  materialsSendPrompt: "\u53D1\u63D0\u793A\u8BCD",
  materialsSentPrompt: "\u5DF2\u628A\u63D0\u793A\u8BCD\u586B\u8FDB\u5BF9\u8BDD\u8F93\u5165\u6846",
  materialsSendPromptFailed: "\u6CA1\u627E\u5230\u5BF9\u8BDD\u8F93\u5165\u6846\uFF0C\u8BF7\u5148\u5207\u5230\u5BF9\u8BDD\u9762\u677F\u518D\u8BD5",
  materialsCollectAll: "\u2605 \u6536\u85CF\u5168\u90E8\u69FD\u4F4D",
  materialsNewColBtn: "+ \u65B0\u5EFA\u7EC4\u5408\u5361",
  materialsColTitle: "\u65B0\u5EFA\u4E2A\u4EBA\u7EC4\u5408\u5361",
  materialsColFieldName: "\u7EC4\u5408\u5361\u540D\u79F0",
  materialsColFieldNamePh: "\u4F8B\u5982\uFF1A\u65E5\u5E38\u751C\u7F8E\u642D\u914D",
  materialsColFieldPalette: "\u914D\u8272\u65B9\u6848\uFF08\u53EF\u9009\uFF09",
  materialsColFieldRefs: "\u6210\u5458\u5F15\u7528\uFF08\u9017\u53F7\u5206\u9694\uFF0C\u5982 atlas:HT012, personal:oc_01\uFF09",
  materialsColNameRequired: "\u7EC4\u5408\u5361\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A\u3002",
  materialsColDeleted: "\u5DF2\u5220\u9664\u4E2A\u4EBA\u7EC4\u5408\u5361\uFF1A",
  materialsColDeleteConfirm: "\u786E\u8BA4\u5220\u9664\u4E2A\u4EBA\u7EC4\u5408\u5361\u300C{name}\u300D\uFF1F",
  materialsDeleteTitle: "\u786E\u8BA4\u5220\u9664",
  addSkill: "+ \u6DFB\u52A0\u4E13\u5C5E Skill",
  editSkill: "\u7F16\u8F91\u4E13\u5C5E Skill (Markdown)",
  hideSkill: "\u6536\u8D77 Skill \u7F16\u8F91\u533A",
  insertSkillSkeleton: "\u63D2\u5165\u63A8\u8350\u9AA8\u67B6",
  skillPlaceholder: "\u5199\u4E0B\u8FD9\u5957\u5DE5\u4F5C\u6D41\u7684\u4F7F\u7528\u7ECF\u9A8C\u3001\u63D0\u793A\u8BCD\u7EA6\u5B9A\u3001\u63A8\u8350\u91C7\u6837\u5668/\u6B65\u6570\u6216\u5E38\u89C1\u5751\u70B9\uFF08\u4E0A\u9650 16 KB\uFF09\u2026",
  skillSkeleton: "## \u9002\u7528\u573A\u666F\n- \n\n## \u53C2\u6570\u4E0E\u63D0\u793A\u8BCD\u5EFA\u8BAE\n- \u63A8\u8350\u91C7\u6837 / \u6B65\u6570 / CFG\uFF1A\n- \u63D0\u793A\u8BCD\u5199\u6CD5\uFF1A\n\n## \u5E38\u89C1\u907F\u5751\n- \n",
  exportBundle: "\u5BFC\u51FA\u5206\u4EAB\u5305",
  exportBundleHint: "\u5BFC\u51FA\u5DF2\u8131\u654F\u7684 .cwb.zip \u5DE5\u4F5C\u6D41\u6574\u5305\uFF08\u542B\u6A21\u677F\u3001schema\u3001\u5907\u6CE8\u4E0E\u4E13\u5C5E Skill\uFF09",
  bundleSummary: "\u6574\u5305\u9884\u68C0 \xB7 \u5171\u9700 {nodes} \u7C7B\u8282\u70B9",
  bundleMissingNodes: "\u7F3A\u5C11\u8282\u70B9\uFF1A{names}",
  bundleCopyNodes: "\u590D\u5236\u7F3A\u5931\u8282\u70B9",
  bundleCopiedNodes: "\u5DF2\u590D\u5236\u7F3A\u5931\u8282\u70B9\u5217\u8868",
  bundleModelMapTitle: "\u7F3A\u5931\u6A21\u578B \xB7 \u4E00\u952E\u66FF\u8EAB\u6620\u5C04",
  bundleKeepOriginal: "\uFF08\u4FDD\u7559\u539F\u540D\uFF0C\u7A0D\u540E\u624B\u52A8\u6539\uFF09",
  annotateBtn: "\u5708\u9009\u6539\u56FE",
  annotateTitle: "\u5708\u9009\u6539\u56FE\u4E0E\u5C40\u90E8\u6807\u6CE8",
  annotateMode: "\u5708\u9009\u6807\u6CE8",
  maskMode: "\u6D82\u8499\u7248",
  sketchBtn: "\u753B\u8349\u56FE",
  sketchTitle: "\u7A7A\u767D\u8349\u56FE\u53C2\u8003\u677F",
  sketchHint: "\u652F\u6301 4 \u6863\u753B\u5E03\u6BD4\u4F8B\u4E0E 4 \u8272\u753B\u7B14\uFF1B\u5B8C\u6210\u540E\u5C06\u8349\u56FE\u9644\u56FE\u4E0E\u8BF4\u660E\u586B\u8FDB\u5BF9\u8BDD\u8F93\u5165\u6846\u3002",
  annotateHint: "\u7EA2\u7B14\u5708\u9009/\u65B9\u6846/\u7BAD\u5934\u5E76\u53EF\u8865\u5145\u6BCF\u5904\u7F16\u53F7\u6279\u6CE8\uFF1B\u5C06\u540C\u65F6\u5BFC\u51FA\u539F\u56FE\u6807\u6CE8\u9884\u89C8\uFF08\u9644\u5165\u5BF9\u8BDD\uFF09\u4E0E\u4E8C\u503C\u8499\u7248 PNG\u3002",
  annotateSent: "\u5DF2\u628A\u6807\u6CE8\u56FE\u4E0E\u8499\u7248/\u5750\u6807\u586B\u8FDB\u5BF9\u8BDD\u8F93\u5165\u6846",
  sketchSent: "\u5DF2\u628A\u8349\u56FE\u53C2\u8003\u56FE\u4E0E\u8BF4\u660E\u586B\u8FDB\u5BF9\u8BDD\u8F93\u5165\u6846",
  tool_circle: "\u5708\u9009",
  tool_rect: "\u65B9\u6846",
  tool_arrow: "\u7BAD\u5934",
  tool_brush: "\u753B\u7B14",
  tool_eraser: "\u6A61\u76AE",
  regionNotePh: "\u5199\u4E0B\u8FD9\u4E00\u5708\u8981\u600E\u4E48\u6539\uFF08\u53EF\u9009\uFF09\u2026",
  annotateNotePh: "\u6574\u4F53\u4FEE\u6539\u8981\u6C42\uFF08\u53EF\u9009\uFF0C\u5982\u300C\u4FDD\u7559\u753B\u98CE\u4E0E\u6784\u56FE\uFF0C\u53EA\u4FEE\u624B\u90E8\u4E0E\u8863\u9886\u300D\uFF09\u2026",
  sketchNotePh: "\u63CF\u8FF0\u8349\u56FE\u60F3\u8868\u8FBE\u7684\u6784\u56FE\u4E0E\u4E3B\u4F53\u2026",
  sendToComposerBtn: "\u586B\u8FDB\u5BF9\u8BDD",
  onboardTitle: "\u51B7\u542F\u52A8\u5FEB\u901F\u4E0A\u624B\uFF08\u5168\u90E8\u5C31\u7EEA\u540E\u81EA\u52A8\u6536\u8D77\uFF09",
  onboardLocalMode: "\u672C\u673A\u76F4\u8FDE",
  onboardCloudReserved: "\u6258\u7BA1\u4E91 / \u8FDC\u7A0B",
  onboardCloudHint: "\u65E0\u9700\u672C\u673A\u663E\u5361\uFF1A\u63A5\u5165 Comfy Cloud \u5B98\u65B9\u4E91\u3001\u4ED9\u5BAB\u4E91 / AutoDL \u7B49\u81EA\u5B9A\u4E49\u53CD\u4EE3\u6216 RunningHub\uFF0C\u5728\u300C\u4E91\u7AEF\u914D\u7F6E\u300D\u9762\u677F\u4E00\u952E\u7BA1\u7406\u591A\u4EFD\u6863\u6848\u4E0E\u70ED\u5207\u6362\u3002",
  onboardCloudAction: "\u524D\u5F80\u4E91\u7AEF\u914D\u7F6E\u9762\u677F",
  onboardStep1: "\u8FDE\u63A5\u6216\u62C9\u8D77\u7B97\u529B\u670D\u52A1",
  onboardStep2: "\u51C6\u5907\u57FA\u7840\u5DE5\u4F5C\u6D41\u6A21\u677F\uFF08\u652F\u6301 Checkpoint \u4E0E Flux / UNET\uFF09",
  onboardStep3: "\u8BD5\u7740\u5728\u5BF9\u8BDD\u91CC\u53D1\u7B2C\u4E00\u53E5\u6307\u4EE4",
  onboardDiscoverBtn: "\u81EA\u52A8\u63A2\u6D4B\u7AEF\u53E3",
  onboardDiscovering: "\u63A2\u6D4B\u4E2D\u2026",
  onboardFoundEndpoint: "\u5DF2\u68C0\u6D4B\u5230\u5728\u7EBF ComfyUI\uFF1A{url}",
  onboardFoundDir: "\u68C0\u6D4B\u5230\u672C\u673A ComfyUI \u5B89\u88C5\u76EE\u5F55\uFF1A{dir}\uFF08\u53EF\u70B9\u300C\u542F\u52A8 ComfyUI\u300D\u62C9\u8D77\uFF09",
  onboardNotFound: "\u672A\u63A2\u6D4B\u5230\u6B63\u5728\u8FD0\u884C\u7684 :8188 / :8000 \u670D\u52A1\uFF0C\u8BF7\u68C0\u67E5\u5B89\u88C5\u76EE\u5F55\u6216\u914D\u7F6E baseUrl\u3002",
  onboardExampleLabel1: "\u793A\u4F8B 1\uFF1A\u753B\u4E2A\u5143\u6C14\u52A8\u6F2B\u5C11\u5973",
  onboardExampleLabel2: "\u793A\u4F8B 2\uFF1A\u5148\u770B\u770B\u6211\u672C\u673A\u6709\u54EA\u4E9B\u6A21\u578B\u548C\u5DE5\u4F5C\u6D41",
  onboardExample1: "\u5E2E\u6211\u7528\u9ED8\u8BA4\u5DE5\u4F5C\u6D41\u753B\u4E00\u5F20\u9633\u5149\u4E0B\u7684\u5143\u6C14\u52A8\u6F2B\u5C11\u5973\u63D2\u753B\uFF0C\u753B\u98CE\u6E05\u65B0\u901A\u900F",
  onboardExample2: "\u5148\u5E2E\u6211\u68C0\u67E5\u4E00\u4E0B\u672C\u673A\u6709\u54EA\u4E9B\u53EF\u7528\u7684 ComfyUI \u6A21\u578B\u548C\u5DE5\u4F5C\u6D41",
  doctorReportCopied: "\u5DF2\u590D\u5236\u73AF\u5883\u8BCA\u65AD\u62A5\u544A",
  cloudPanelTitle: "\u4E91\u7AEF\u7B97\u529B\u914D\u7F6E",
  cloudPanelSub: "\u591A\u6863\u6848\u70ED\u5207\u6362\uFF0C\u65E0\u9700\u91CD\u542F DSH\uFF1B\u4E0E comfyui-workbench-mcp \u5171\u7528\u540C\u4E00\u4EFD\u914D\u7F6E\u3002",
  cloudModeLocalBanner: "\u5F53\u524D\u7B97\u529B\uFF1A\u672C\u673A ComfyUI",
  cloudModeCloudBanner: "\u5F53\u524D\u7B97\u529B\uFF1A\u4E91\u7AEF \xB7 {name}",
  cloudBackToLocal: "\u5207\u56DE\u672C\u673A",
  cloudNewProfile: "\u65B0\u5EFA\u914D\u7F6E",
  cloudManageBtn: "\u7BA1\u7406\u4E91\u7AEF\u914D\u7F6E",
  cloudCapGraphEdit: "\u8282\u70B9\u56FE\u7F16\u8F91",
  cloudCapLocalService: "\u672C\u673A\u542F\u505C",
  cloudCapWsPreview: "\u5B9E\u65F6\u6F5C\u7A7A\u95F4\u9884\u89C8",
  cloudCapWorkflowBundle: "\u6574\u5305\u5206\u4EAB",
  cloudNoProfilesTitle: "\u5C1A\u672A\u4FDD\u5B58\u4E91\u7AEF\u7B97\u529B\u6863\u6848",
  cloudNoProfilesHint: "\u70B9\u51FB\u4E0B\u65B9\u5FEB\u6377\u9884\u8BBE\u5373\u53EF\u5F00\u59CB\uFF1B\u4E0D\u5220\u672C\u673A\u914D\u7F6E\uFF0C\u968F\u65F6\u53EF\u4E00\u952E\u5207\u56DE\u672C\u673A\u663E\u5361\u3002",
  cloudUseProfile: "\u542F\u7528",
  cloudActiveBadge: "\u5F53\u524D\u4F7F\u7528\u4E2D",
  cloudTestBtn: "\u6D4B\u8BD5\u8FDE\u901A",
  cloudTesting: "\u6D4B\u8BD5\u4E2D\u2026",
  cloudEditBtn: "\u7F16\u8F91",
  cloudCopyBtn: "\u590D\u5236",
  cloudDeleteBtn: "\u5220\u9664",
  cloudDeleteConfirm: "\u786E\u5B9A\u5220\u9664\u300C{name}\u300D\uFF1F",
  cloudAuthEnvReady: "\u73AF\u5883\u53D8\u91CF {env}\uFF08\u5DF2\u8BBE\u7F6E\uFF09",
  cloudAuthEnvMissing: "\u73AF\u5883\u53D8\u91CF {env}\uFF08\u5F53\u524D\u672A\u8BBE\u7F6E\uFF09",
  cloudAuthInline: "\u5185\u8054\u5BC6\u94A5\uFF08{masked}\uFF09",
  cloudAuthNone: "\u65E0\u9700\u5BC6\u94A5",
  cloudModalNewTitle: "\u65B0\u5EFA\u4E91\u7AEF\u914D\u7F6E",
  cloudModalEditTitle: "\u7F16\u8F91\u4E91\u7AEF\u914D\u7F6E",
  cloudProviderLabel: "\u4E91\u7AEF\u7C7B\u578B",
  cloudProviderComfyCloud: "Comfy Cloud \u5B98\u65B9\u4E91",
  cloudProviderRunninghub: "RunningHub",
  cloudProviderCustom: "\u81EA\u5B9A\u4E49\u4E91\u7AEF / GPU \u955C\u50CF",
  cloudNameLabel: "\u6863\u6848\u540D\u79F0",
  cloudNamePh: "\u4F8B\u5982\uFF1A\u4ED9\u5BAB\u4E91 4090 / Comfy Cloud \u5B98\u670D",
  cloudEndpointLabel: "\u670D\u52A1\u7AEF\u70B9\uFF08\u4EC5 https:// \u6216\u672C\u673A\u56DE\u73AF\uFF09",
  cloudAuthModeLabel: "\u5BC6\u94A5\u4FDD\u5B58\u65B9\u5F0F",
  cloudAuthModeEnv: "\u73AF\u5883\u53D8\u91CF\uFF08\u63A8\u8350\uFF0C\u4E0D\u843D\u76D8\u660E\u6587\uFF09",
  cloudAuthModeInline: "\u76F4\u63A5\u586B\u5199 API Key",
  cloudAuthModeNone: "\u65E0\u9700\u9274\u6743",
  cloudApiKeyEnvLabel: "\u73AF\u5883\u53D8\u91CF\u540D",
  cloudApiKeyLabel: "API Key",
  cloudApiKeyEditPh: "\u7559\u7A7A\u5219\u4FDD\u7559\u539F\u5BC6\u94A5\u4E0D\u4FEE\u6539",
  cloudAdvancedToggle: "\u9AD8\u7EA7\u534F\u8BAE\u53C2\u6570\uFF08apiPrefix / Header / WS Token / RunningHub\uFF09",
  cloudApiPrefixLabel: "API \u8DEF\u5F84\u524D\u7F00\uFF08apiPrefix\uFF09",
  cloudAuthHeaderLabel: "\u9274\u6743\u8BF7\u6C42\u5934\uFF08authHeader\uFF09",
  cloudAuthSchemeLabel: "\u9274\u6743\u524D\u7F00\uFF08authScheme\uFF09",
  cloudWsTokenParamLabel: "WebSocket Token \u53C2\u6570\u540D",
  cloudRhAppIdLabel: "\u9ED8\u8BA4 RunningHub App ID\uFF08webappId\uFF09",
  cloudRhPollLabel: "\u8F6E\u8BE2\u95F4\u9694\uFF08ms\uFF09",
  cloudSaveBtn: "\u4FDD\u5B58",
  cloudSaveActivateBtn: "\u4FDD\u5B58\u5E76\u7ACB\u5373\u542F\u7528",
  cloudSwitchedLocal: "\u5DF2\u5207\u56DE\u672C\u673A ComfyUI \u6A21\u5F0F",
  cloudSwitchedProfile: "\u5DF2\u70ED\u5207\u6362\u81F3\u4E91\u7AEF\u6863\u6848\uFF1A{name}",
  cloudSavedNotice: "\u5DF2\u4FDD\u5B58\u4E91\u7AEF\u6863\u6848\uFF1A{name}",
  cloudDeletedNotice: "\u5DF2\u5220\u9664\u4E91\u7AEF\u6863\u6848",
  cloudTerminalNotice: "\u5F53\u524D\u4F7F\u7528\u4E91\u7AEF\u7B97\u529B\u300C{name}\u300D\uFF0C\u65E0\u672C\u673A ComfyUI \u7EC8\u7AEF\u65E5\u5FD7\u3002",
  cloudBundleDisabledTip: "\u5F53\u524D\u4E91\u7AEF\u6A21\u5F0F\u4E0D\u652F\u6301\u5DE5\u4F5C\u6D41\u6574\u5305\u5206\u4EAB / \u7F16\u8F91",
  cloudWorkflowRhTitle: "RunningHub \u4E91\u7AEF\u6620\u5C04",
  cloudWorkflowRhWebappId: "AI \u5E94\u7528 ID\uFF08webappId\uFF09",
  cloudWorkflowRhWorkflowId: "\u5DE5\u4F5C\u6D41 ID\uFF08workflowId\uFF09",
  cloudWorkflowRhHint: "\u4F18\u5148\u4F7F\u7528 webappId\uFF1B\u4E24\u8005\u5747\u4E3A\u7A7A\u5219\u56DE\u9000\u4E91\u7AEF\u6863\u6848\u7684\u9ED8\u8BA4 App ID\u3002",
  cloudComposerOnline: "\u4E91\u7AEF\u5728\u7EBF \xB7 {name}"
};

// packages/dsh/src/client/i18n-data.ts
var DICT = {
  zh: ZH,
  en: EN
};

// packages/dsh/src/client/i18n.ts
function makeTranslate(active) {
  const table = /^en/i.test(active) ? DICT.en : DICT.zh;
  const fallback = DICT.zh;
  return (key) => table[key] ?? fallback[key] ?? key;
}
function activeLocaleOf(locale) {
  try {
    const bag = locale;
    const snapshot = typeof bag?.getSnapshot === "function" ? bag.getSnapshot() : typeof bag?.getLocale === "function" ? bag.getLocale() : null;
    if (typeof snapshot === "string" && snapshot !== "") return snapshot;
    const active = snapshot !== null && typeof snapshot === "object" ? snapshot.active : void 0;
    if (typeof active === "string") return active;
  } catch {
  }
  return "zh";
}

// packages/dsh/src/client/host/runtime.ts
function resolveLayout(ctx) {
  let raw;
  try {
    raw = ctx.get?.("layout");
  } catch (error) {
    recordClientContractError(new HostContractError({
      surface: "client",
      capability: "layout",
      feature: "get",
      expected: "Layout service | undefined",
      actual: `threw: ${error instanceof Error ? error.message : String(error)}`
    }), "degraded");
    return void 0;
  }
  if (raw === null || raw === void 0) return void 0;
  if (typeof raw !== "object" || typeof raw.selectPanel !== "function") {
    recordClientContractError(new HostContractError({
      surface: "client",
      capability: "layout",
      feature: "selectPanel",
      expected: "function",
      actual: describeActual(typeof raw === "object" ? raw.selectPanel ?? raw : raw)
    }), "degraded");
    return void 0;
  }
  return raw;
}
function navigateToConversation(ctx) {
  try {
    const layout = resolveLayout(ctx);
    if (layout?.selectPanel === void 0) return;
    if (tryNavigateToConversationV03(layout)) return;
    navigateToConversationV02(layout);
  } catch {
  }
}
function navigateToWorkbench(ctx) {
  try {
    const layout = resolveLayout(ctx);
    if (layout?.selectPanel !== void 0) {
      layout.selectPanel(PANEL_ID);
      return true;
    }
  } catch {
  }
  return false;
}
function hostLocale(ctx) {
  return activeLocaleOf(ctx.get?.("locale"));
}

// packages/dsh/src/client/index.tsx
var import_jsx_runtime34 = require("react/jsx-runtime");
var name = "dsh-comfyui-workbench";
var TOOL_VIEW_TOOLS = ["comfyui_run", "comfyui_run_batch", "comfyui_rerun"];
var inject = ["slots"];
function apply(ctx) {
  const t = makeTranslate(hostLocale(ctx));
  const goToConversation = () => navigateToConversation(ctx);
  let openSidebarFn = () => false;
  const openSidebar = () => openSidebarFn();
  const openWorkbench = () => {
    if (openSidebar() === false) navigateToWorkbench(ctx);
  };
  const Tab = (tabProps) => /* @__PURE__ */ (0, import_jsx_runtime34.jsx)(
    Workbench,
    {
      t,
      visible: tabProps === void 0 || tabProps.visible !== false,
      embedded: true,
      goToConversation,
      openSidebar
    }
  );
  for (const toolName of TOOL_VIEW_TOOLS) mountToolView(ctx, toolName, ToolRunCard);
  mountComposerStatus(ctx, "comfyui-workbench:status", (dotProps) => /* @__PURE__ */ (0, import_jsx_runtime34.jsx)(ComposerStatusDot, { ...dotProps, onOpenWorkbench: openWorkbench }));
  const mounted = mountWorkbenchEntries(ctx, {
    title: () => t("title"),
    description: () => t("sidebarDescription"),
    renderTabIcon: (size) => /* @__PURE__ */ (0, import_jsx_runtime34.jsx)(Icon, { name: "album", size: size ?? 16 }),
    renderPanelIcon: (props) => /* @__PURE__ */ (0, import_jsx_runtime34.jsx)("span", { style: { display: "grid", placeItems: "center" }, children: /* @__PURE__ */ (0, import_jsx_runtime34.jsx)(Icon, { name: "album", size: props?.size ?? 18 }) }),
    renderTab: Tab,
    renderMain: () => /* @__PURE__ */ (0, import_jsx_runtime34.jsx)(Workbench, { t, visible: true, goToConversation, openSidebar })
  });
  openSidebarFn = mounted.openSidebar;
}
var __test = {
  Gallery,
  Card,
  Lightbox,
  MaskEditor,
  buildAnnotateComposerText,
  buildSketchComposerText,
  hasCanvasContent,
  nextAnnotationIndex,
  normalizeBBox,
  SKETCH_COLORS,
  SKETCH_DIMENSIONS,
  isEditableEventTarget,
  TrashModal,
  ConfirmRemove,
  ConfirmBulkRemove,
  Workbench,
  OnboardingStrip,
  WorkflowAdmin,
  WorkflowRow,
  TagsPanel,
  TAGS_CSS: styles_default2,
  CloudPanel,
  CloudProfileModal,
  CLOUD_CSS: styles_default3,
  Terminal,
  terminalActions,
  MaterialsPanel,
  MaterialCard,
  MaterialDetail,
  PersonalEditor,
  cropAspectOf,
  cropViewportStyle,
  MATERIALS_CSS: styles_default4,
  metaLine,
  planPage,
  shouldLoadMore,
  shouldAutoFill,
  copyPrompt,
  addToConversation,
  addImageToConversation,
  pasteFile,
  findComposerEditor,
  pickComposerEditor,
  isVisibleElement,
  DICT,
  CSS: styles_default5,
  WORKBENCH_CSS: styles_default,
  // 工作流面板的分组/筛选纯函数：React 之外的逻辑，单独用单测钉住
  groupWorkflows,
  groupsToExpandForAudit,
  isFiltering,
  matchesFilter,
  modelGroupOf,
  resolveExpanded,
  TAIL_LABEL,
  // 客户端 DSH 适配层：供 host-adapter.test.mjs 验证降级与槽位挂载
  mountWorkbenchEntries,
  SIDEBAR_RIGHT_TAB_ID,
  SIDEBAR_RIGHT_KIND,
  TAB_ID,
  mountToolView,
  ToolRunCard,
  ComposerStatusDot,
  statusLabel,
  dotKind,
  parseToolResult,
  artifactPathsOf,
  trackedPromptIdsOf,
  expectedCountFromArgs,
  isVideoPath,
  mountComposerStatus,
  mountInputDock,
  toolViewPropsFrom,
  composerStatusPropsFrom,
  inputDockPropsFrom,
  navigateToConversation,
  navigateToWorkbench,
  hostLocale,
  getClientHostContractIssues,
  clearClientHostContractIssues,
  HostContractError,
  isHostContractError
};
return module.exports; } });
