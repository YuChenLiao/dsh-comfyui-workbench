// src/shared/workflow/detect.ts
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

// src/shared/workflow/from-ui.ts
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
    for (const [name, decl] of Object.entries(bag)) {
      if (isWidget(decl)) out.set(name, decl);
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
    for (const name of names) {
      if (name in raw) out[name] = raw[name];
    }
    return out;
  }
  const list = Array.isArray(raw) ? raw : [];
  let cursor = 0;
  for (const name of names) {
    if (cursor >= list.length) break;
    out[name] = list[cursor];
    cursor += 1;
    const next = list[cursor];
    if (typeof next === "string" && CONTROL_VALUES.has(next) && /seed/i.test(name)) cursor += 1;
  }
  return out;
}
function convertUiToApi(ui, objectInfo) {
  const notes = [];
  const nodes = Array.isArray(ui.nodes) ? ui.nodes : [];
  const links = linkMapOf(ui.links);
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
      skipped += 1;
      continue;
    }
    const inputs = {};
    const specInput = spec.input ?? {};
    for (const input of node.inputs ?? []) {
      if (input === null || typeof input !== "object") continue;
      const name = typeof input.name === "string" ? input.name : "";
      const linkId = input.link;
      if (name === "" || typeof linkId !== "number") continue;
      const resolved = resolveOrigin(linkId, byId, links);
      if (resolved === void 0) continue;
      inputs[name] = resolved.kind === "link" ? [resolved.nodeId, resolved.slot] : resolved.value;
    }
    const specs = widgetSpecsOf(specInput);
    for (const [name, value] of Object.entries(widgetValuesOf(node, [...specs.keys()]))) {
      if (name in inputs) continue;
      const options = comboOptionsOf(specs.get(name));
      if (options !== void 0 && typeof value === "string" && value !== "" && !options.includes(value)) {
        const fallback = options[0];
        placeholders += 1;
        if (fallback !== void 0) inputs[name] = fallback;
        continue;
      }
      inputs[name] = value;
    }
    workflow[String(node.id)] = {
      class_type: type,
      inputs,
      ...typeof node.title === "string" && node.title !== "" ? { _meta: { title: node.title } } : {}
    };
  }
  if (skipped > 0) notes.push(`${skipped} \u4E2A\u8282\u70B9\u7684\u5B9A\u4E49\u7F3A\u5931\uFF0C\u8F6C\u6362\u7ED3\u679C\u53EF\u80FD\u65E0\u6CD5\u76F4\u63A5\u8FD0\u884C\u3002`);
  if (malformed > 0) notes.push(`${malformed} \u4E2A\u8282\u70B9\u6761\u76EE\u7684\u7ED3\u6784\u4E0D\u5408\u6CD5\uFF08\u4E0D\u662F\u5BF9\u8C61\uFF09\uFF0C\u5DF2\u8DF3\u8FC7\u3002`);
  if (muted > 0) notes.push(`${muted} \u4E2A\u8282\u70B9\u5728 UI \u91CC\u88AB\u9759\u97F3\uFF08\u4E0D\u6267\u884C\uFF09\uFF0C\u5DF2\u8DF3\u8FC7\u3002`);
  if (bypassed > 0) notes.push(`${bypassed} \u4E2A\u8282\u70B9\u5728 UI \u91CC\u88AB\u65C1\u8DEF\uFF0C\u5DF2\u6309\u76F4\u901A\u63A5\u7EED\u4E0B\u6E38\u3002`);
  if (placeholders > 0) notes.push(`${placeholders} \u4E2A\u4E0B\u62C9\u6846\u7684\u5F53\u524D\u503C\u662F\u754C\u9762\u63D0\u793A\u8BED\uFF08\u4E0D\u662F\u6709\u6548\u9009\u9879\uFF09\uFF0C\u5DF2\u6309\u8282\u70B9\u9ED8\u8BA4\u5904\u7406\u3002`);
  if (Object.keys(workflow).length === 0) notes.push("\u8F6C\u6362\u540E\u6CA1\u6709\u4EFB\u4F55\u8282\u70B9\u53EF\u63D0\u4EA4\u3002");
  return { workflow, notes };
}

// src/shared/workflow/infer.ts
var INTERNAL_INPUT = [
  /^(ckpt_name|unet_name|model_name|lora_name|vae_name|control_net_name|clip_name|style_model_name)$/i,
  /^(vae|clip|batch_size|filename_prefix|sampler_state|widgets_values|noise_seed_offset)$/i,
  /^(save_prefix|save_to_comfyui|output_dir)$/i
];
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
function traceText(byId, link, depth = 0) {
  if (depth > 3 || !isLink(link)) return void 0;
  const node = byId.get(String(link[0]));
  if (node === void 0) return void 0;
  for (const [key, value] of Object.entries(node.inputs)) {
    if (typeof value === "string" && value.trim() !== "" && /^(text|prompt|text_g|text_l|positive)$/i.test(key)) {
      return { nodeId: String(link[0]), key };
    }
  }
  for (const value of Object.values(node.inputs)) {
    if (isLink(value)) {
      const found = traceText(byId, value, depth + 1);
      if (found !== void 0) return found;
    }
  }
  return void 0;
}
function imageKindOf(key, value) {
  const nameHit = /(input_?image|image|mask|init_image|reference)/i.test(key);
  const pathHit = typeof value === "string" && /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(value);
  if (!nameHit && !pathHit) return void 0;
  return /mask/i.test(key) ? "mask" : "image";
}
function typeOf(key, value) {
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
var MODEL_EXT = /\.(safetensors|ckpt|pt|pth|gguf|bin)$/i;
var TEMPLATE_PLACEHOLDER = /\{\{[^{}]+\}\}/;
function inferModels(nodes) {
  const found = [];
  for (const [id, node] of nodes) {
    const classType = typeof node.class_type === "string" ? node.class_type : "";
    const rule = MODEL_RULES.find((entry) => entry.pattern.test(classType));
    for (const key of rule?.fields ?? []) {
      const value = node.inputs[key];
      if (typeof value === "string" && value !== "" && !TEMPLATE_PLACEHOLDER.test(value)) {
        found.push({ name: value, kind: rule?.kind ?? "other", nodeId: id });
        break;
      }
    }
    if (rule !== void 0) continue;
    for (const [key, value] of Object.entries(node.inputs)) {
      if (/(ckpt|checkpoint|unet|model|lora|vae).*name$/i.test(key) && typeof value === "string" && !TEMPLATE_PLACEHOLDER.test(value) && MODEL_EXT.test(value)) {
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
    if (/loader|encode|sampler|conditioning|lora|vae|clip/i.test(classType) && !/save|preview/i.test(classType)) continue;
    outputs.push({ nodeId: id, key: "images", kind: outputKindOf(classType), count: "dynamic", label: titleOf(node) });
  }
  if (outputs.length === 0) {
    notes.push('\u6CA1\u6709\u8BC6\u522B\u51FA\u672B\u7AEF\u8F93\u51FA\u8282\u70B9\uFF08\u6309\u7C7B\u540D\u5224\u65AD\uFF09\uFF1A\u6A21\u677F\u53EF\u80FD\u7F3A\u5C11 SaveImage / PreviewImage \u8FD9\u7C7B\u8F93\u51FA\u8282\u70B9\u3002\u82E5\u786E\u5B9E\u4E00\u4E2A\u8F93\u51FA\u8282\u70B9\u90FD\u6CA1\u6709\uFF0C\u63D0\u4EA4\u65F6\u4F1A\u88AB ComfyUI \u4EE5 "Prompt has no outputs" \u62D2\u6389\uFF1B\u7528\u7684\u662F\u81EA\u5B9A\u4E49\u8F93\u51FA\u8282\u70B9\u7684\u8BDD\u53EF\u4EE5\u5FFD\u7565\u8FD9\u6761\u3002');
  }
  return outputs;
}
function inferSurface(workflow, extraInternal = []) {
  const nodes = nodesOf(workflow);
  const notes = [];
  const byId = new Map(nodes.map(([id, node]) => [id, node]));
  const sampler = nodes.find(
    ([, node]) => /sampler/i.test(String(node.class_type)) && node.inputs.positive !== void 0 && node.inputs.negative !== void 0
  );
  const positive = sampler === void 0 ? void 0 : traceText(byId, sampler[1].inputs.positive);
  const negative = sampler === void 0 ? void 0 : traceText(byId, sampler[1].inputs.negative);
  const slots = [];
  const taken = /* @__PURE__ */ new Map();
  for (const [id, node] of nodes) {
    for (const [key, value] of Object.entries(node.inputs)) {
      if (isLink(value)) continue;
      if (INTERNAL_INPUT.some((pattern) => pattern.test(key))) continue;
      if (extraInternal.includes(key)) continue;
      const type = typeOf(key, value);
      if (type === void 0) continue;
      let name = key;
      if (positive !== void 0 && positive.nodeId === id && positive.key === key) name = "prompt";
      else if (negative !== void 0 && negative.nodeId === id && negative.key === key) name = "negative_prompt";
      const existing = taken.get(name);
      if (existing !== void 0) {
        if (existing.type === type && existing.default === value) continue;
        const renamed = `${name}_${id}`;
        notes.push(`\u53C2\u6570 ${name} \u5728\u8282\u70B9 ${id} \u4E0A\u53E6\u6709\u53D6\u503C\uFF0C\u5DF2\u91CD\u547D\u540D\u4E3A ${renamed}\u3002`);
        name = renamed;
      }
      const empty = value === "" || value === null || value === void 0;
      const required = empty && (type === "image" || type === "mask");
      const slot = {
        name,
        bind: `${id}.inputs.${key}`,
        label: titleOf(node),
        type,
        required,
        group: classify({ name, type, required }),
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
    outputs: inferOutputs(nodes, notes),
    notes
  };
}
var MAX_EXPOSED_SLOTS = 24;
var PRIORITY = [
  /^(prompt|negative_prompt|text|text_g|text_l|caption|character|action|wildcard)$/i,
  /^(seed|noise_seed|steps|cfg|denoise|strength|width|height|batch_size|guidance)$/i,
  /^(sampler_name|scheduler|checkpoint|model|lora_name)$/i
];
function rankOf(slot) {
  if (slot.group === "basic") return 0;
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
  if (slot.required && (slot.type === "image" || slot.type === "mask")) return "basic";
  if (slot.type === "image" && /^(input_image|image|init_image|reference|image_path)$/i.test(slot.name)) return "basic";
  if (slot.type === "string" && /^(prompt|negative_prompt|text)$/i.test(slot.name)) return "basic";
  return "advanced";
}

// src/shared/workflow/surface.ts
import crypto from "node:crypto";
function hashWorkflow(workflow) {
  return crypto.createHash("sha256").update(JSON.stringify(workflow)).digest("hex");
}
function mergeSlot(base, override) {
  const merged = { ...base, ...override, name: override.name };
  if (override.bind === void 0 && base.bind !== void 0) merged.bind = base.bind;
  return merged;
}
function extraSlots(slots, schema) {
  if (schema?.vars === void 0) return slots;
  const known = new Set(slots.map((slot) => slot.name));
  const out = [...slots];
  for (const declared of schema.vars) {
    if (known.has(declared.name)) continue;
    out.push({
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
    });
  }
  return out;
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
  const slots = extraSlots(inferred.slots, schema).map((slot) => {
    const override = declared.find((entry) => entry.name === slot.name);
    return override === void 0 ? slot : mergeSlot(slot, override);
  });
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

// src/shared/workflow/store.ts
import fs2 from "node:fs";
import path2 from "node:path";

// src/shared/host/paths.ts
import fs from "node:fs";
import path from "node:path";
function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

// src/shared/workflow/store.ts
var WorkflowFormatError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowFormatError";
  }
};
function sanitizeId(name) {
  const base = path2.basename(name, path2.extname(name));
  const cleaned = base.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return cleaned === "" ? "workflow" : [...cleaned].slice(0, 64).join("").replace(/-+$/g, "");
}
function pathsOf(dir, id) {
  return {
    workflow: path2.join(dir, `${id}.json`),
    schema: path2.join(dir, `${id}.schema.json`),
    meta: path2.join(dir, `${id}.meta.json`)
  };
}
function readJson(file) {
  try {
    const parsed = JSON.parse(fs2.readFileSync(file, "utf8"));
    return parsed !== null && typeof parsed === "object" ? parsed : void 0;
  } catch {
    return void 0;
  }
}
function listWorkflowIds(dir) {
  let names;
  try {
    names = fs2.readdirSync(dir);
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
  return { id, workflow, schema, meta, surface: buildSurface({ workflowId: id, workflow, schema, meta }) };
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
  fs2.writeFileSync(pathsOf(dir, id).workflow, `${JSON.stringify(workflow, null, 2)}
`, "utf8");
}
function writeSchema(dir, id, schema) {
  ensureDir(dir);
  fs2.writeFileSync(pathsOf(dir, id).schema, `${JSON.stringify(schema, null, 2)}
`, "utf8");
}
function writeMeta(dir, id, meta) {
  ensureDir(dir);
  const merged = {
    ...meta,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  fs2.writeFileSync(pathsOf(dir, id).meta, `${JSON.stringify(merged, null, 2)}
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
  for (const [name, value] of Object.entries(raw)) {
    if (value !== null && typeof value === "object" && Array.isArray(value) === false) {
      out[name] = value;
    }
  }
  return out;
}
function hasPreset(presets, name) {
  return Object.hasOwn(presets, name);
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
  } else if (format !== "api") {
    throw new WorkflowFormatError(formatHint(format));
  }
  const id = sanitizeId(nameHint);
  const target = pathsOf(dir, id).workflow;
  const replaced = fs2.existsSync(target);
  if (replaced && options.overwrite !== true) throw new WorkflowExistsError(id);
  if (replaced) {
    try {
      fs2.copyFileSync(target, `${target}.bak`);
    } catch {
    }
  }
  writeWorkflow(dir, id, value);
  const entry = readEntry(dir, id);
  if (entry === void 0) throw new WorkflowFormatError("\u5BFC\u5165\u540E\u8BFB\u4E0D\u56DE\u8FD9\u4EFD\u5DE5\u4F5C\u6D41\uFF0C\u8BF7\u68C0\u67E5\u6587\u4EF6\u6743\u9650\u3002");
  return { id, surface: entry.surface, replaced, conversionNotes };
}
function importWorkflowFile(dir, sourcePath) {
  let raw;
  try {
    raw = JSON.parse(fs2.readFileSync(sourcePath, "utf8"));
  } catch (error) {
    throw new WorkflowFormatError(`\u8BFB\u4E0D\u4E86\u8FD9\u4E2A JSON\uFF1A${error instanceof Error ? error.message : String(error)}`);
  }
  const { id, surface } = importWorkflowValue(dir, raw, sourcePath, { overwrite: true });
  return { id, surface };
}
function isSafeWorkflowId(id) {
  if (id === "" || id === "." || id === ".." || id.startsWith(".")) return false;
  return /[/\\\u0000-\u001f]/.test(id) === false;
}
function removeWorkflow(dir, id) {
  if (isSafeWorkflowId(id) === false) return false;
  const files = pathsOf(dir, id);
  let removed = false;
  for (const file of [files.workflow, files.schema, files.meta]) {
    try {
      fs2.unlinkSync(file);
      removed = true;
    } catch {
    }
  }
  return removed;
}

// src/shared/workflow/variables.ts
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
function setByBind(workflow, bind, value) {
  const parts = bind.split(".");
  if (parts.length !== 3 || parts[1] !== "inputs") return false;
  const nodeId = parts[0];
  const key = parts[2];
  if (nodeId === void 0 || key === void 0) return false;
  const node = workflow[nodeId];
  if (node === void 0 || node.inputs === null || typeof node.inputs !== "object") return false;
  node.inputs[key] = value;
  return true;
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
export {
  VariableError,
  WorkflowExistsError,
  WorkflowFormatError,
  applyVariables,
  buildSurface,
  convertUiToApi,
  detectFormat,
  formatHint,
  hasPreset,
  hashWorkflow,
  importWorkflowFile,
  importWorkflowValue,
  inferSurface,
  isSafeWorkflowId,
  listEntries,
  listWorkflowIds,
  normalizedPresets,
  pathsOf,
  readEntry,
  removeWorkflow,
  sanitizeId,
  writeMeta,
  writeSchema,
  writeWorkflow
};
