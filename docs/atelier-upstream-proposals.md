# Comfy Atelier 集成反馈与回流提案（面向 `packages/core` 与 `packages/dsh`）

> **背景说明**：本文档沉淀自外部宿主项目 `comfy-atelier`（M1–M7 全周期）深度集成 `agent-comfyui-workbench-core@0.11.3` 过程中真实踩出的底层缺陷、安全边界问题与高复利交互经验。写入前已对照本仓当前源码（`HEAD = b09992d`）逐行核对，去除了本仓已具备的能力，仅保留**实锤存在的缺陷**与**确认空白的高价值增强项**，供维护对话评审与排期参考。

---

## 一、现状核对（本仓已有，避免重复建设）

以下能力经源码核对在本仓已落地，**无需重复造轮子**（其中 2 处顺手发现了真实缺陷，已归入后文提案）：

| 能力 | 核对结果 | 本仓源码位置 | 备注 |
| --- | --- | --- | --- |
| **`RunState` 单调迁移与终态防回退** | `core` 已有 | `packages/core/src/run/registry.ts`（L25–29, L99–140） | 已有 `canTransitionRunState`、`TERMINAL_STATES` 及多写入者 `mergeRecordsForFlush` 防回退。 |
| **包隔离、纯净度与架构门禁** | 仓库已有 | `tests/arch.mjs`（L106–152） | 已强制 `@cwb/core` 零依赖与 `CORE_ALLOWED` 单向白名单、`server -> client` 隔离（可按需再补细粒度文件级环检测）。 |
| **Lightbox 双图并排 / 拉杆对比** | `dsh` 已有 | `packages/dsh/src/components/panel-gallery/client/CompareModal.tsx` | 已有并排/拉杆模式与 sidecar Diff，但 **L116–123 存在透明图/异比例渗色 Bug**（见第三节 1）。 |
| **三模式蒙版 / 圈选 / 草图画布** | `dsh` 已有 | `packages/dsh/src/components/panel-gallery/client/MaskEditor.tsx` | 已有 `annotate` / `mask` / `sketch` 三模式，但缺少滚轮缩放与空格/中键平移（仅 `Lightbox` 有）。 |
| **Lightbox 存为素材** | `dsh` 已有 | `packages/dsh/src/components/panel-gallery/client/Lightbox.tsx`（L41–45） | 已有入口与快捷键禁用联动。 |
| **批量导出工作流 JSON ZIP** | `dsh` 已有（仅工作流） | `packages/dsh/src/components/panel-gallery/server/routes.ts`（L344–374） | 仅打包 `.workflow.json`，尚未提供「批量导出原图 ZIP + 可选去元数据」。 |

---

## 二、`packages/core` 回流提案（保持纯 Node、零外部依赖）

### 1. [P0 安全] `cloud-store.ts` 两处凭证外泄风险 + 一处删档回落缺陷

- **源码位置**：`packages/core/src/foundation/cloud-store.ts`
- **核实问题**：
  1. **`apiKeyEnv` 零校验（任意环境变量外泄）**：`normalizeCloudProfile`（L96）未对 `apiKeyEnv` 做任何白名单/前缀限制，`toPublicCloudProfile`（L262）与 `cloudSettingsFromProfile`（L288–289）直接读取 `env[envName]`。若调用方写入 `apiKeyEnv: "OPENAI_API_KEY"` 或 `"AWS_SECRET_ACCESS_KEY"` 并配合自定义 `endpoint`，即可借云端请求把宿主机任意环境变量外发。
  2. **变更 `endpoint` 时静默沿用旧 `apiKey`**：`prepareCloudProfileUpsert`（L184–186）仅判断 `input.apiKey === undefined && input.preserveExistingKey !== false && !hasEnvKey`，未比较归一化后的 `endpoint` 是否发生变化。修改云端地址时若未传新 Key，会把原 Key 静默带往新域名。
  3. **删除当前激活档案未置 `preferLocal: true`**：`prepareDeleteCloudProfile`（L221–227）删除当前激活档案时只把 `activeProfileId` 置为 `null`，但漏设 `preferLocal: true`（对比 `prepareActiveCloudProfile` L246 有设）。若宿主基础配置本身是 `mode: 'cloud'`，删档后无法回落到 `local`。
- **建议改法**：
  - 对 `apiKeyEnv` 增加环境变量名白名单前缀校验（例如仅允许 `CWB_*` / `COMFY_*` / `RUNNINGHUB_*`，或允许宿主传入自定义校验钩子）。
  - 在 `prepareCloudProfileUpsert` 中对比 `normalizeCloudEndpoint(input.endpoint) !== existing.endpoint`：一旦 `endpoint` 变更，禁止静默继承旧 `existing.apiKey`（直接报错要求重新提交 Key 或清空）。
  - 在 `prepareDeleteCloudProfile` 中当 `resetToLocal === true` 时同步写入 `preferLocal: true`。

### 2. [P0/P1 运行时] `attachDriverBackground` 漏传 `progressStream` + `shouldUseDriverRuns` 热切分裂

- **源码位置**：`packages/core/src/tools/generate/driver-bg.ts`
- **核实问题**：
  1. **后台盯守丢失实时进度流**：`attachDriverBackground`（L177–185）调用 `poller(opts.promptId, { ... })` 时漏传了 `progressStream: deps.progressStream?.() === true`（同文件 `pollViaDriver` L112 是有传的），导致异步提交走 `driver` 路径时后台无法通过 `/ws` 推送步数进度与潜空间预览帧。
  2. **本机 ↔ 云端热切换路由分裂**：`shouldUseDriverRuns`（L36–38）定义为 `deps.driver !== undefined && (deps.client === undefined || deps.driver.mode !== 'local' || !deps.driver.capabilities.objectInfo)`。宿主一旦传入 `deps.client`（本机客户端），`local` 模式下就会绕开 `driver.runs`；做本机 ↔ 云端免重启热切换时，在途任务（Local → Cloud / Cloud → Local）会出现双向断联。
- **建议改法**：
  - 在 `attachDriverBackground` L177–185 补传 `progressStream: deps.progressStream?.() === true`。
  - 支持统一走 `driver.runs`（或在 `driver` / `RunRegistry` 内按 `promptId` 绑定提交时的驱动实例 `taskDrivers`），让所有宿主无需剥离 `deps.client` 即可实现无缝热切。

### 3. [P1 宿主集成] `toggles.ts` 写路径硬编码 + `standalone.ts` 覆盖 `overrides`

- **源码位置**：
  - `packages/core/src/foundation/toggles.ts`（L44–46, L95–115）
  - `packages/core/src/standalone.ts`（L386–397）
- **核实问题**：
  1. `readToggles(filePath = togglesPath())` 支持传入 `filePath`，但 `writeToggles(patch)`（L95）没有可选 `filePath` 参数，永远写死到 `pluginDataDir()/settings.json`，在宿主指定自定义 `dataDir` / `CWB_PLUGIN_DIR` 时与 `standalone.ts` L386 的 `path.join(pluginDir, 'settings.json')` 错位。
  2. `standalone.ts` L394–397 直接用 `readToggles(togglesFile)` 覆盖 `runWait` / `notifyMode` / `progressStream`，导致外部宿主通过 `options.overrides` 显式传入的值会被本机残留的 `settings.json` 静默覆盖，迫使宿主绕道重新包装 `runTool`/`rerunTool`/`runBatchTool`。
- **建议改法**：
  - 为 `writeToggles(patch, filePath = togglesPath())` 增加可选 `filePath` 参数。
  - `createStandaloneRuntime` 支持显式配置开关来源（例如 `toggles: 'file' | 'disabled' | TogglesProvider`）或确立 `explicitOverrides > toggles > settings` 优先级。

### 4. [P1 宿主扩展] `createStandaloneRuntime` 暴露外部 `personalMaterialStore` 注入

- **源码位置**：
  - `packages/core/src/driver/shared-ops.ts`（L412）
  - `packages/core/src/standalone.ts`（L367–384）
- **核实问题**：`LocalDriver` 的 `createMaterialsOps`（L412）已经是通过 `delegates.personal` 暴露个人素材写接口，但 `createStandaloneRuntime` 未对外开放注入自定义 `personal` delegate 的选项。数据库型宿主（如用 PostgreSQL/SQLite 托管个人素材的宿主）仅注册 `materialRegistry` Provider 会导致读走 DB、写工具 `comfyui_material` 仍闭包落旧 JSON 文件的读写脑裂，只能靠 monkey-patch 绕过。
- **建议改法**：在 `createStandaloneRuntime` 入参开放可选 `personalMaterialStore`（或 `delegates.personal`）注入项，并保持默认文件版向后兼容。

### 5. [P2 新能力] 血缘字段原生透传 & `core/authz` 工具权限与预算纯评估器

- **源码位置**：
  - `packages/core/src/run/registry.ts`（L62–87，`RunRecord`）
  - `packages/core/src/authz/`（目前仅含磁盘目录授权 `authorize.ts` / `roots.ts` / `legacy-paths.ts`）
- **核实现状**：全仓 `parentPromptId` / `parentAssetId` 为 **0 命中**；工具级审批与算力预算护栏目前依赖各宿主各自实现。
- **建议新增（均为零外部依赖纯逻辑）**：
  1. **血缘 provenance**：在 `RunRecord` 与 sidecar 元数据中增加可选 `parentPromptId?: string` / `parentAssetId?: string`，并在 `comfyui_rerun`（含通过 `from` 文件路径反查）和图生图/重绘提交时自动传递，供所有宿主直接渲染「草图 → 重绘 → 放大」血缘链。
  2. **工具权限与预算纯评估器（`core/authz`）**：抽出一套无状态纯函数评估器，统一维护工具的只读/写/高开销分类（避免各宿主漏掉 `comfyui_material` / `comfyui_doctor` 写操作）、`Allow / Ask / Deny` 规则匹配（大小写与空白归一化、`strict` 模式未知工具 Fail-Closed）、`comfyui_run_batch` 的 `runs`/`grid` 笛卡尔积张数计算，以及用户修改参数（`editedArgs`）后的二次重评。

### 6. [P2 零依赖纯函数复用]

- **支持嵌套与转义括号的 Prompt 权重语法解析器**（对应 `Ctrl+↑/↓` 调权，避免各前端重复踩嵌套括号损坏坑）。
- **批次孤儿 `promptId` 槽位归因纯函数**（仅在未匹配槽位与孤儿 `promptId` 数量一致时归因，防张冠李戴）。
- **Stage 1 废图预检接口契约**（保持 `core` 零 `sharp` 依赖，仅定义输入像素统计契约与全黑/全白/低熵短路判定函数，由宿主注入解码器，降低所有宿主 VLM 审图 Token 消耗）。

---

## 三、`packages/dsh` 插件端回流提案（按投入产出比排序）

### 1. [P1 顺手修复] 已有弹窗的 3 处真实缺陷与体验缺口

- **`CompareModal.tsx` 底层右图渗色 Bug**（`packages/dsh/src/components/panel-gallery/client/CompareModal.tsx` L116–123）：
  - 当前拉杆模式下仅左图设置了 `clipPath: inset(0 ${100 - split}% 0 0)`，底层右图（L116）未做对称裁剪；遇到**透明 PNG（抠图/角色立绘）**或**不同长宽比图**时，左半侧会透出右图内容。
  - 建议：为右图补上对称 `clipPath: inset(0 0 0 ${split}%)`，并确保双图层统一 `object-fit: contain` 且占满同一参考框，保证原图与高清放大图严格对齐。
- **中文输入法（IME）`isComposing` 守卫**：
  - 全仓搜索 `isComposing` 为 **0 命中**。建议在所有面板搜索框、弹窗快捷键与表单 `Enter`/`Escape` 监听中统一加上 `event.isComposing || event.keyCode === 229` 守卫，避免中文选词误提交或误关弹层。
- **`MaskEditor.tsx` 画布缩放与平移**：
  - `Lightbox.tsx` 已具备滚轮缩放与拖拽平移，但 `MaskEditor.tsx` 编辑大图局部区域时仍无法缩放平移。建议补齐以光标为中心的滚轮缩放 + 空格/中键平移（注意避免滚轮与平移状态竞争及 `onPointerCancel` 误提交笔迹）。

### 2. [P1 高体感新能力] 工作流完整参数「零 Token 直跑表单（Direct Run Form）」

- **现状**：目前仅在相册中有 `SendToWorkflow.tsx`（仅限**恰好 1 个图槽且无 `mask` 槽**的一键直发），`WorkflowAdmin.tsx` 缺少参数级直跑表单。
- **建议**：在工作流卡片和相册详情中增加按 IO 槽位动态渲染的直跑弹窗（支持文本/数值/枚举/快捷预设/`image`/`mask` 上传 + 提示词 `Ctrl+↑/↓` 调权），让用户微调 Seed/步数/几个关键词时无需唤醒 LLM 烧 Token。
- **避坑要点**（Atelier M6-A 实测教训）：
  - 服务端直跑接口媒体槽位白名单务必包含 `'mask'`，禁止任意本地路径注入。
  - 前端切换快捷预设时显式覆盖预填的旧 `vars`，防止预设被静默吞掉；提交中锁定 `Escape`/关闭按钮。

### 3. [P1 高体感新能力] 相册批量导出原图 ZIP（含可选 Fail-Close 去元数据）

- **现状**：`packages/dsh/src/components/panel-gallery/server/routes.ts`（L344–374）仅支持批量导出 `.workflow.json` 的 ZIP。
- **建议**：在 `BulkBar` 与后端路由补齐「批量导出选中原图 ZIP」，并提供「剥离 Prompt / Workflow / EXIF 元数据」开关（创作者发公网分享图刚需）。
- **避坑要点**（Atelier M6-D 实测教训）：
  - 务必做**并发度与总大小上限控制**（避免多张大图同时读入内存导致 >1GB 峰值 OOM）。
  - 去元数据开关必须 **Fail-Close**：剥离失败直接报错中断，绝不可静默塞入带 Prompt 原图。

### 4. [P2 体验增强] Lightbox 血缘时间条 & 后台完成 Web Notification 提醒

- **血缘时间条（Lineage Strip）**：待 `core` 补齐 `parentPromptId`/`parentAssetId` 后，在 `Lightbox.tsx` 底部展示可点击跳转的祖先/后代生成链条。
- **后台完成桌面通知**：全仓目前 `Notification` 为 **0 命中**。可在运行设置中提供默认关闭（Opt-in）的桌面提醒开关，仅当已授权且 `document.hidden === true`（标签页切后台）时在长出图完成或失败时弹出系统通知，点击聚焦回工作台。

---

## 四、明确建议**不**回流的内容（保持边界清晰）

以下属于通用 Agent 宿主框架（DSH 本体或 Atelier 自身）的能力，**不建议**放进 `agent-comfyui-workbench-core` 或 `dsh-comfyui-workbench`：

1. **多模型 LLM 适配器与对话控制流**：DeepSeek/Gemini 思考等级、分阶段采样编排、对话分叉（Fork）、结构化摘要压缩（Compact）、Mid-turn Steering 排队插话。
2. **PostgreSQL / PGlite 混合 RAG 向量库与 ONNX Embedding 引擎**：依赖较重且强绑定宿主数据库，违背 `core` 零依赖定位。
3. **四层提示词体系与创作模式管理**：DSH 本体已有原生的模式与插件生态，ComfyUI 插件侧无需重复建设。

---

## 五、建议评审与分批落地顺序

1. **第一批（低风险、高收益修坑 — 优先）**：
   - `packages/core`：`cloud-store.ts` 3 项修复（`apiKeyEnv` 限制、换 `endpoint` 防带旧 Key、删档置 `preferLocal: true`）+ `driver-bg.ts` 补传 `progressStream` + `toggles.ts` `writeToggles` 可选 `filePath` + `CompareModal.tsx` 对称 `clipPath`。
2. **第二批（宿主集成解耦 + 核心体验增量）**：
   - `packages/core`：`standalone.ts` 的 `overrides` 优先级与 `personalMaterialStore` 注入 + `liveDriver` 统一路由。
   - `packages/dsh`：零 Token 直跑表单、相册原图批量去元数据 ZIP 导出、`MaskEditor` 缩放平移与全仓 `isComposing` 守卫。
3. **第三批（可观测性与生态护栏）**：
   - `packages/core`：`RunRecord`/sidecar 血缘字段、`core/authz` 权限与预算纯评估器。
   - `packages/dsh`：Lightbox 血缘时间条、后台完成桌面通知。
