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
import crypto from "node:crypto";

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
function reconcileHistoricalVars(slots, historicalVars) {
  const known = new Set(slots.map((slot) => slot.name));
  const vars = {};
  const migrated = [];
  const dropped = [];
  for (const [key, value] of Object.entries(historicalVars)) {
    if (known.has(key)) {
      vars[key] = value;
      continue;
    }
    const suffix = `.inputs.${key}`;
    const candidates = slots.filter((slot) => bindTargetsOf(slot.bind).some((target) => target.endsWith(suffix)));
    if (candidates.length === 1) {
      const targetName = candidates[0].name;
      if (!(targetName in historicalVars) && !(targetName in vars)) {
        vars[targetName] = value;
        migrated.push(`${key}\u2192${targetName}`);
        continue;
      }
    }
    dropped.push(key);
  }
  return { vars, migrated, dropped };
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
  return crypto.createHash("sha256").update(JSON.stringify(workflow)).digest("hex");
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
import crypto2 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";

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

// packages/core/src/workflow/skill.ts
var SKILL_MAX_BYTES = 16 * 1024;
var SKILL_SOFT_WARN_BYTES = 4 * 1024;
var SKILL_GATE_MAX_SESSIONS = 500;
var NO_SKILL_MARKER = "__none__";
var DEFAULT_SESSION_KEY = "__default__";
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
  return path2.join(dir, `${id}.skill.md`);
}
function normalizeSkillContent(raw) {
  return raw.replace(/\r\n/g, "\n");
}
function skillHashOf(raw) {
  const normalized = normalizeSkillContent(raw);
  if (normalized.trim() === "") return "";
  return crypto2.createHash("sha256").update(normalized, "utf8").digest("hex").slice(0, 12);
}
function skillAckOf(workflowId, raw) {
  const normalized = normalizeSkillContent(raw);
  if (normalized.trim() === "") return "";
  return crypto2.createHash("sha256").update(`cwb-skill-ack:v1:${workflowId}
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
    raw = fs2.readFileSync(skillPathOf(dir, id), "utf8");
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
      fs2.unlinkSync(file);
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
  fs2.writeFileSync(tmp, finalContent, "utf8");
  fs2.renameSync(tmp, file);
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
var SkillReadGate = class {
  sessions = /* @__PURE__ */ new Map();
  maxSessions;
  constructor(maxSessions = SKILL_GATE_MAX_SESSIONS) {
    this.maxSessions = Math.max(1, maxSessions);
  }
  hasSessionId(sessionId) {
    return sessionId !== void 0 && sessionId.trim() !== "";
  }
  normalizeSession(sessionId) {
    return this.hasSessionId(sessionId) ? sessionId.trim() : DEFAULT_SESSION_KEY;
  }
  normalizeEpoch(epoch) {
    if (epoch === void 0) return void 0;
    const text = String(epoch).trim();
    return text === "" ? void 0 : text;
  }
  markerOf(currentHash) {
    return currentHash !== void 0 && currentHash !== "" ? currentHash : NO_SKILL_MARKER;
  }
  touchSession(key) {
    let state = this.sessions.get(key);
    if (state !== void 0) {
      this.sessions.delete(key);
      this.sessions.set(key, state);
      return state;
    }
    state = { workflows: /* @__PURE__ */ new Map() };
    this.sessions.set(key, state);
    while (this.sessions.size > this.maxSessions) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === void 0) break;
      this.sessions.delete(oldest);
    }
    return state;
  }
  /**
   * 标记当前会话已阅读某工作流的最新 Skill。
   *
   * 仅当具备有效 `sessionId`（或目标工作流无 Skill 且需适配 `always` 模式）时才写入内存缓存，
   * 避免无 `sessionId` 的多调用方通过 `__default__` 互相穿透。
   */
  markRead(sessionId, workflowId, currentHash, contextEpoch) {
    const hasSkill = currentHash !== void 0 && currentHash !== "";
    if (!this.hasSessionId(sessionId) && hasSkill) return;
    const key = this.normalizeSession(sessionId);
    const state = this.touchSession(key);
    const nextEpoch = this.normalizeEpoch(contextEpoch);
    if (nextEpoch !== void 0) {
      if (state.epoch !== void 0 && state.epoch !== nextEpoch) {
        state.workflows.clear();
      }
      state.epoch = nextEpoch;
    }
    state.workflows.set(workflowId, this.markerOf(currentHash));
  }
  /** 只读检查当前会话是否已读（不改变 LRU 顺序与缓存状态，供 compose / rerun 轻量提示用）。 */
  hasRead(input) {
    const hasSkill = input.currentHash !== void 0 && input.currentHash !== "";
    if (!this.hasSessionId(input.sessionId) && hasSkill) return false;
    const key = this.normalizeSession(input.sessionId);
    const state = this.sessions.get(key);
    if (state === void 0) return false;
    const nextEpoch = this.normalizeEpoch(input.contextEpoch);
    if (nextEpoch !== void 0 && state.epoch !== void 0 && state.epoch !== nextEpoch) return false;
    return state.workflows.get(input.workflowId) === this.markerOf(input.currentHash);
  }
  /** 校验当前会话在运行前是否已读取过最新 Skill（或提供了匹配的上下文 `skillAck` 自证凭证）。 */
  check(input) {
    if (input.mode === "off") return { allowed: true };
    const hasSkill = input.currentHash !== void 0 && input.currentHash !== "";
    if (input.mode === "with-skill" && !hasSkill) return { allowed: true };
    const providedAck = input.ack?.trim() ?? "";
    if (hasSkill && providedAck !== "") {
      if (input.expectedAck !== void 0 && input.expectedAck !== "" && providedAck === input.expectedAck) {
        this.markRead(input.sessionId, input.workflowId, input.currentHash, input.contextEpoch);
        return { allowed: true };
      }
      return {
        allowed: false,
        code: "workflow_skill_unread",
        reason: "stale_ack",
        workflowId: input.workflowId,
        skillHash: input.currentHash,
        message: `\u5DE5\u4F5C\u6D41 ${input.workflowId} \u7684 Skill \u51ED\u8BC1\uFF08workflow.skillAck\uFF09\u5DF2\u8FC7\u671F\u6216\u4E0D\u5339\u914D\uFF08\u6700\u65B0 Skill hash ${input.currentHash}\uFF09\u3002\u8BF7\u5148\u8C03\u7528 comfyui_workflow({ workflowId: "${input.workflowId}", section: "skill" }) \u8F7B\u91CF\u91CD\u8BFB\u6700\u65B0\u7ECF\u9A8C\u540E\u518D\u6267\u884C\u3002`
      };
    }
    if (!this.hasSessionId(input.sessionId) && hasSkill) {
      return {
        allowed: false,
        code: "workflow_skill_unread",
        reason: "missing_session_id",
        workflowId: input.workflowId,
        skillHash: input.currentHash,
        message: `\u5DE5\u4F5C\u6D41 ${input.workflowId} \u9644\u6709\u4E13\u5C5E\u4F7F\u7528\u7ECF\u9A8C\uFF08Skill hash ${input.currentHash}\uFF09\uFF0C\u4E14\u5F53\u524D\u8FD0\u884C\u4E0A\u4E0B\u6587\u7F3A\u5C11\u4F1A\u8BDD\u6807\u8BC6\u3002\u8BF7\u5148\u8C03\u7528 comfyui_workflow({ workflowId: "${input.workflowId}", section: "skill" }) \u83B7\u53D6\u7ECF\u9A8C\u4E0E skillAck\uFF0C\u518D\u5728 workflow.skillAck \u4E2D\u4F20\u5165\u8BE5\u51ED\u8BC1\u3002`
      };
    }
    const key = this.normalizeSession(input.sessionId);
    const state = this.sessions.get(key);
    const nextEpoch = this.normalizeEpoch(input.contextEpoch);
    if (state !== void 0 && nextEpoch !== void 0 && state.epoch !== void 0 && state.epoch !== nextEpoch) {
      state.workflows.clear();
      state.epoch = nextEpoch;
      return {
        allowed: false,
        code: "workflow_skill_unread",
        reason: "context_compacted",
        workflowId: input.workflowId,
        ...hasSkill ? { skillHash: input.currentHash } : {},
        message: hasSkill ? `\u68C0\u6D4B\u5230\u4F1A\u8BDD\u4E0A\u4E0B\u6587\u5DF2\u538B\u7F29\u6216\u91CD\u7F6E\uFF0C\u4E3A\u907F\u514D\u9057\u5FD8\u5DE5\u4F5C\u6D41 ${input.workflowId} \u7684\u4F7F\u7528\u7981\u5FCC\uFF0C\u8BF7\u5148\u8C03\u7528 comfyui_workflow({ workflowId: "${input.workflowId}", section: "skill" }) \u8F7B\u91CF\u590D\u6838\u7ECF\u9A8C\u540E\u518D\u6267\u884C\u3002` : `\u68C0\u6D4B\u5230\u4F1A\u8BDD\u4E0A\u4E0B\u6587\u5DF2\u538B\u7F29\u6216\u91CD\u7F6E\uFF0C\u8BF7\u5148\u8C03\u7528 comfyui_workflow({ workflowId: "${input.workflowId}", section: "surface" }) \u590D\u6838\u69FD\u4F4D\u540E\u518D\u6267\u884C\u3002`
      };
    }
    const expected = this.markerOf(input.currentHash);
    if (state?.workflows.get(input.workflowId) === expected) {
      this.touchSession(key);
      return { allowed: true };
    }
    return {
      allowed: false,
      code: "workflow_skill_unread",
      reason: "unread",
      workflowId: input.workflowId,
      ...hasSkill ? { skillHash: input.currentHash } : {},
      message: hasSkill ? `\u5DE5\u4F5C\u6D41 ${input.workflowId} \u9644\u6709\u4E13\u5C5E\u4F7F\u7528\u7ECF\u9A8C\uFF08Skill hash ${input.currentHash}\uFF09\uFF0C\u5F53\u524D\u4F1A\u8BDD\u5C1A\u672A\u8BFB\u53D6\u6216\u5185\u5BB9\u5DF2\u66F4\u65B0\u3002\u8BF7\u5148\u8C03\u7528 comfyui_workflow({ workflowId: "${input.workflowId}" }) \u9605\u8BFB\u540E\u518D\u6267\u884C\uFF08\u82E5\u5DF2\u770B\u8FC7\u69FD\u4F4D\u53EA\u9700\u8865\u8BFB\u7ECF\u9A8C\uFF0C\u53EF\u4F20 section: "skill"\uFF09\u3002` : `\u5F53\u524D\u542F\u7528\u4E86\u5F3A\u5236\u5148\u8BFB\u518D\u8DD1\u7B56\u7565\uFF08workflowSkillGate=always\uFF09\uFF0C\u8BF7\u5148\u8C03\u7528 comfyui_workflow({ workflowId: "${input.workflowId}" }) \u67E5\u770B\u69FD\u4F4D\u4E0E\u8BF4\u660E\u540E\u518D\u6267\u884C\u3002`
    };
  }
  /** 清除所有会话记录（供单测使用）。 */
  clear() {
    this.sessions.clear();
  }
};
function getSharedSkillReadGate() {
  return getProcessSlot("cwb.skillReadGate", () => new SkillReadGate());
}

// packages/core/src/workflow/bundle.ts
import fs4 from "node:fs";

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
    const name = Buffer.from(entry.name, "utf8");
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(67324752, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(2048, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, entry.data);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(33639248, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(2048, 8);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(entry.data.length, 20);
    header.writeUInt32LE(entry.data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += local.length + name.length + entry.data.length;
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
import fs3 from "node:fs";
import path3 from "node:path";
var WorkflowFormatError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowFormatError";
  }
};
function sanitizeId(name) {
  const base = path3.basename(name, path3.extname(name));
  const cleaned = base.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return cleaned === "" ? "workflow" : [...cleaned].slice(0, 64).join("").replace(/-+$/g, "");
}
function pathsOf(dir, id) {
  return {
    workflow: path3.join(dir, `${id}.json`),
    schema: path3.join(dir, `${id}.schema.json`),
    meta: path3.join(dir, `${id}.meta.json`),
    skill: skillPathOf(dir, id)
  };
}
function readJson(file) {
  try {
    const parsed = JSON.parse(fs3.readFileSync(file, "utf8"));
    return parsed !== null && typeof parsed === "object" ? parsed : void 0;
  } catch {
    return void 0;
  }
}
function listWorkflowIds(dir) {
  let names;
  try {
    names = fs3.readdirSync(dir);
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
function writeWorkflow(dir, id, workflow) {
  ensureDir(dir);
  fs3.writeFileSync(pathsOf(dir, id).workflow, `${JSON.stringify(workflow, null, 2)}
`, "utf8");
}
function writeSchema(dir, id, schema) {
  ensureDir(dir);
  fs3.writeFileSync(pathsOf(dir, id).schema, `${JSON.stringify(schema, null, 2)}
`, "utf8");
}
function writeMeta(dir, id, meta) {
  ensureDir(dir);
  const merged = {
    ...meta,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  fs3.writeFileSync(pathsOf(dir, id).meta, `${JSON.stringify(merged, null, 2)}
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
  const replaced = fs3.existsSync(target);
  if (replaced && options.overwrite !== true) throw new WorkflowExistsError(id);
  if (replaced) {
    try {
      fs3.copyFileSync(target, `${target}.bak`);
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
    raw = JSON.parse(fs3.readFileSync(sourcePath, "utf8"));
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
  for (const file of [files.workflow, files.schema, files.meta, files.skill]) {
    try {
      fs3.unlinkSync(file);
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
  const missingNodes = knownNodes === void 0 || knownNodes === null || knownNodes.size === 0 ? [] : collectRequiredNodes(parsed.workflow).filter((name) => !knownNodes.has(name));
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
  const replaced = fs4.existsSync(files.workflow);
  if (replaced && options.overwrite !== true) {
    throw new WorkflowExistsError(id);
  }
  const mapped = applyModelMap(parsed.workflow, options.modelMap ?? {}, parsed.schema);
  if (replaced) {
    try {
      fs4.copyFileSync(files.workflow, `${files.workflow}.bak`);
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
export {
  SKILL_GATE_MAX_SESSIONS,
  SKILL_MAX_BYTES,
  SKILL_SOFT_WARN_BYTES,
  SkillReadGate,
  VariableError,
  WORKFLOW_BUNDLE_FORMAT,
  WORKFLOW_BUNDLE_MAX_BYTES,
  WorkflowBundleFormatError,
  WorkflowBundleTooLargeError,
  WorkflowExistsError,
  WorkflowFormatError,
  WorkflowSkillHashError,
  WorkflowSkillTooLargeError,
  applyModelMap,
  applyVariables,
  bindTargetsOf,
  buildSurface,
  commitWorkflowBundle,
  convertUiToApi,
  detectFormat,
  enrichSurfaceWithObjectInfo,
  exportWorkflowBundle,
  extractSkillHighlights,
  extractSkillSummary,
  formatHint,
  getSharedSkillReadGate,
  hasPreset,
  hashWorkflow,
  importWorkflowFile,
  importWorkflowValue,
  inferSurface,
  isSafeWorkflowId,
  listEntries,
  listWorkflowIds,
  matchesBind,
  normalizedPresets,
  parseWorkflowBundle,
  pathsOf,
  previewWorkflowBundle,
  readEntry,
  readWorkflowSkill,
  reconcileHistoricalVars,
  removeWorkflow,
  sanitizeId,
  skillAckOf,
  skillHashOf,
  skillPathOf,
  writeMeta,
  writeSchema,
  writeWorkflow,
  writeWorkflowSkill
};
