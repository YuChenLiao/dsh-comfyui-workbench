# `dsh-comfyui-workbench` 后续演进产品企划书（v0.10 → v1.x）

> 修订日期：2026-12-11  
> 当前基线：**`v0.10.0`（已正式发布**；双包 `dsh-plugin-comfyui-workbench` / `agent-comfyui-workbench-core` 接入 npm 发布流水线，首屏门面、5× 对话出图演示动图、全套面板 WebP 截图与 DSH 宿主版本兼容矩阵已收口）  
> 历史版本：上一代路线图已归档至 [docs/archive/roadmap-v0.9-v1.x.md](archive/roadmap-v0.9-v1.x.md)  
> 演进节奏策略：鉴于 DSH 宿主仍处于快速迭代期，插件侧保持 **`v0.10.1` → `v0.11.x` → `v0.12.x`** 小步稳进；本仓库继续维持**轻量化 Monorepo（根发布壳 + `packages/core` + `packages/dsh` + 未来 `packages/mcp`，运行时零外部依赖）**，而可选重型后端 **`comfyui-workbench-server`** 作为**完全独立的外部仓库**解耦演进。

---

## 一、企划背景与现状评估

### 1.1 当前基线（`v0.10.0` 已交付能力）

截至 `v0.10.0`，`dsh-comfyui-workbench` 已在工程底座、运行健壮性与开源门面上完成系统化收口：

- **轻量化 Monorepo 与驱动抽象**：切分为纯 Node 核心引擎 `@cwb/core`（`packages/core`，仅依赖 `node:*`、含 `createCoreTools` 宿主无关工厂）与 DSH 适配壳 `@cwb/dsh`（`packages/dsh`）；抽离覆盖 `workflows` / `runs` / `assets` / `materials` / `nodes` 5 域的 **`WorkbenchDriver`** 与默认 `LocalDriver`；根发布壳与 npm 单包 `dsh-plugin-comfyui-workbench` 均保持 `dependencies: {}` 零外部运行时依赖。
- **双向防腐层与架构门禁**：服务端/客户端宿主调用完全收口于 `packages/dsh/src/host/` 与 `packages/dsh/src/client/host/`，引入结构化 **`HostContractError`** 严格区分“可选服务未安装”与“接口契约破坏”；配齐 [scripts/arch-boundaries.mjs](../scripts/arch-boundaries.mjs)（ESLint + `tests/arch.mjs` 共用）、`tests/arch-write-routes.mjs` 与 100+ 单测。
- **工作流 IO 反推引擎 v2 与健壮执行链路**：支持输出反向可达性裁剪、`CFGGuider`/`FluxGuidance`/视频图回溯、`bind: string | string[]` 一对多联动、`/object_info` 30s 短 TTL 缓存与报错热刷新、`.schema.json` 哈希受控持久化；全链路收口 `outputPath` 相对路径强约束、多根 `excludeRoots`/`autoRoots` 与 SHA-256 去重、撞非 ComfyUI 端口自动顺延换口纳管、宿主 `AbortSignal` 取消转后台、`skipEnsure` 探活隔离与 `output_timeout` 独立分类。
- **对话流原生体验与统一素材中心**：`tool.call.toolview` 卡片实时呈现 `/ws` 采样进度与零落盘潜空间预览，`conversation.input.left` 迷你状态点、`deliverables/presented` 交付物登记；统一素材库聚合个人可写库（支持模型侧 `comfyui_material` 契约查询、受控写入与 `.zip` 导入）+ 外观图鉴（7,539 词条 / 246 组合卡）+ 衣装 + 姿势 + 角色设定板，配合 99,372 条 Danbooru 中文标签库。
- **开源门面与一键分发**：已完成中英文 README 与 npm 包页面首屏重构（5× 对话实时出图动图 + 全套 WebP 面板截图 + 30 秒 npm 一键安装 + DSH `0.2.2-rc.5` / `0.2.3-alpha.2` 兼容矩阵），打通 `publish-dsh.yml` 与 `publish-core.yml` 双包发布流水线。

### 1.2 当前阶段核心痛点与下一跃迁机会

对照一线协作画图场景与同生态插件的体验长板，当前高价值增量集中在 **3 大方向**：

1. **人机协作画图“最后一公里”体验缺口**：
   - **缺工作流级经验沉淀与防盲跑机制**：全局只有一份静态 `workbench.skill.md`，单个工作流缺少承载“提示词写法（自然语言 vs tag）、推荐参数区间、LoRA 权重上限、常见踩坑”的伴生 Skill，AI 在新会话中容易遗忘既有经验，或跳过 `comfyui_workflow` 直接盲跑 `comfyui_run`。
   - **涂蒙版场景单一**：现有 [MaskEditor.tsx](../packages/dsh/src/components/panel-gallery/client/MaskEditor.tsx) 仅服务于传统黑白 Inpaint 遮罩，缺少“在图上红笔圈选/框选打编号 `① ② ③` + 附简短批注，同时产出可视化标注图与二值蒙版”的视觉指代能力（难以最大化发挥 Flux Kontext / Qwen-Image-Edit 等多模态指令编辑模型），也缺少随手勾勒构图的空白草图入口。
   - **工作流分享仍是裸文件**：调教好的工作流分散在 `.json` / `.meta.json` / `.schema.json`（及未来 `.skill.md`）多个文件里，缺乏带自动脱敏、预览封面和“导入时缺失模型一键替身映射”的单文件整包分享格式，制约社区内容复用与传播飞轮。
2. **新手冷启动仍有明显断点（含两处现存实现缺陷）**：
   - **开箱模板不支持 UNET / Diffusion 生态且缺描述**：[doctor.ts](../packages/core/src/comfy/doctor.ts) 的 `runDoctor` 已支持 `diffusion_models`，但 `bootstrapWorkflows()` 仍只接受 `checkpoints`（仅装有 Flux / Anima / Qwen 等 UNET 底模的新手点「一键生成基础模板」会被直接拦死）；同时写出 `.meta.json` 时误用了 `note` 字段而非 `WorkflowMeta.description`，导致开箱模板在列表里显示为无描述。
   - **首次接入缺少自动化引导**：新手不知道 ComfyUI Desktop 默认端口（`8000`）与标准端口（`8188`）差异，也常卡在“装完连上后不知道第一句话怎么跟 AI 开口”；`DoctorModal` 里的修复指引目前仍是纯文本，无法一键触发修复动作。
3. **生态与算力边界受限（破圈核心瓶颈）**：
   - **`@cwb/core` 工具契约残留 DSH 输出格式痕迹**：虽然 `@cwb/core` 已零 Cordis/DSH 接口依赖，但 [packages/core/src/tools/types.ts](../packages/core/src/tools/types.ts) 及全部 14 个工具仍直接内嵌 DSH `dsh-tools` 专属的 `output: { schema, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] }`（`ToolBlock[]`）包装格式，且 `ToolExec` / `ToolDeps` 保留了 `agent` 透传与个别硬编码 `"DSH 宿主"` 的诊断文案；若不先剥离至 `@cwb/dsh` 适配层，对外发布 `agent-comfyui-workbench-core` 与构建 `packages/mcp` 时会携带不必要的宿主输出耦合。
   - **跨 Harness 破圈尚未启动**：`@cwb/core` 已提供 `createCoreTools`，但尚未产出独立 `packages/mcp` 薄壳，Claude Code / Cursor / Codex / AGY / VS Code 等外部 Agent 生态还无法直接使用本工作台。
   - **无卡 / 低配机用户无法接入**：当前仅支持本机 ComfyUI，缺乏面向 Comfy Cloud 官方云、带鉴权云 GPU 镜像及 RunningHub 等国内主流托管平台的无卡云端接入能力；跨环境 Windows ↔ WSL2 / 多机团队 GPU 调度则留待独立后端仓库承接。

---

## 二、总体目标与产品原则

### 2.1 演进目标与战略优先级

按**投入产出比与架构依赖无环**原则，确立清晰的三段主线：

1. **先做深、定契约（`v0.10.1` 合并一版交付）**：一次性补齐“工作流级可反写 Skill + 必读门禁、工作流整包分享、圈选标注与草图、新手冷启动打平”四大体验闭环，并**在发版前一次性定型 `WorkbenchDriver`（含 `DriverCapabilities`）与 `@cwb/core` 契约**，避免后续多端适配返工；
2. **再破圈、扩受众（`v0.11.x` 双主线）**：基于定型后的 `@cwb/core` 与 `WorkbenchDriver`，优先推进 **`packages/mcp`（跨 Harness 破圈）** 与 **托管云适配（无卡用户破圈）**；
3. **后深化、可选重型后端（`v0.12.x` + 独立仓库）**：按需补齐高阶元数据/挑图/Dry-Run 闭环，并将 `comfyui-workbench-server` 作为完全独立的重型后端仓库并行演进。

### 2.2 设计红线

1. **不做手动调参/生图表单**：繁琐的工作流选型与参数调节交给模型对话，需要纯手动操作时直接回 ComfyUI 原生界面（原 `input.dock` 表单已永久取消）。
2. **不重复造宿主原生能力**：充分尊重并复用 DSH 宿主自带的对话附件、粘图/拖图与输入框能力（如通过 `addImageToConversation` / `sendTextToComposer` 直接桥接），绝不在输入框上方叠床架屋再造平行媒体托盘。
3. **不越界内置模型专属生图教程**：插件提供承载用户与 AI 各自经验的**工作流级 Skill 容器与防失忆门禁**，不硬编码强绑定特定模型的生图技法或多人分区教程。
4. **不侵入宿主全局布局**：所有客户端能力严格走官方 `slots` / `deliverables` 体系，不注入全局覆盖型 CSS 或篡改消息树 DOM。
5. **本地零破坏与零重依赖**：根发布壳与 `@cwb/core` 的 `dependencies` 永远保持为空；`LocalDriver` 为默认模式，零额外服务开箱即用；云端与远端模式仅在显式配置时启用。
6. **进程安全优先**：本地模式沿用 `idleShutdownMs: 0` 与“只管理自己拉起的进程”，外部手动启动的 ComfyUI 实例永不干预。
7. **宿主隔离与显式报错优先**：所有 DSH API 经由双向适配层中转，依赖契约破坏必须抛出结构化 `HostContractError`，严禁静默吞错。
8. **上下文预算与写入安全**：列表/详情严格分层暴露，工作流 Skill / 整包 / 个人素材写入全部执行体积上限、路径穿越防护、白名单校验、敏感字段脱敏与原子写盘。

---

## 三、分阶段产品规划

### 已完成基线回顾（`v0.9.0` + `v0.10.0`）

- **`v0.9.0`（已发布）**：双向宿主防腐层与架构门禁、对话流原生出图卡片与 `/ws` 潜空间预览、迷你状态点、`deliverables/presented`、`Doctor` 自检、统一素材中心（外观图鉴 v81.0 + 个人素材库 + `comfyui_material`）。
- **`v0.10.0`（已发布）**：真机 P0 边界收口（`outputPath` / `excludeRoots`+去重 / `Doctor`+`audit` 误报清零 / LoRA 枚举热刷新 / 撞端口自动换口纳管）、`HostContractError` 显式告警、IO 反推引擎 v2 与 `.schema.json` 持久化、素材契约暴露与模型受控写入、轻量化 Monorepo（`@cwb/core` + `@cwb/dsh`）与 `WorkbenchDriver`（`LocalDriver`）、取消信号/JSON 卡片进度/`skipEnsure`/`output_timeout` 加固、中英 README & npm 门面首屏重构（5× 演示动图 + 全套 WebP 截图 + 兼容矩阵）及 npm 双包发布流水线。

---

### 阶段 A：`v0.10.1` — 人机协作体验闭环与 `WorkbenchDriver` 契约一次定型（合并交付）

目标：**一版打穿“AI 协作手感 + 工作流社区分享 + 新手冷启动”三大体验短板，同时把 `WorkbenchDriver` 与 `createCoreTools` 契约一次性定型，为 `v0.11.x` 的 `packages/mcp` 与托管云铺平快车道。**

#### A0：`WorkbenchDriver` 与 `@cwb/core` 契约定型前置（含输出格式彻底去 DSH 化）

修改锚点：[packages/core/src/driver/types.ts](../packages/core/src/driver/types.ts)、[local-driver.ts](../packages/core/src/driver/local-driver.ts)、[tools/types.ts](../packages/core/src/tools/types.ts)、[tools/index.ts](../packages/core/src/tools/index.ts)、[packages/dsh/src/host/tool-wrap.ts](../packages/dsh/src/host/tool-wrap.ts)

1. **`@cwb/core` 工具输出契约彻底去 DSH 化**：
   - 从 `@cwb/core` 的 `ToolSpec` 与全部 14 个工具定义中剥离 DSH 专属的 `output: { schema, render: (_args, value) => ToolBlock[] }` 与 `jsonOutput()`，收敛为纯宿主无关声明：`{ name, description, parameters, outputSchema?, execute(args, ctx) => Promise<T> }`（只返回纯结构化数据 `T`）。
   - 将 DSH 专属的 `output.render => [{ type: 'text', text: JSON.stringify(value) }]` 包装下沉到 [packages/dsh/src/host/tool-wrap.ts](../packages/dsh/src/host/tool-wrap.ts)（`wrapToolForDsh`）；未来 `packages/mcp` 则由 MCP 薄壳自行包装为 `{ content: [...], structuredContent }`（并按 MCP 能力决定是否附带图片/资源链接块）。
   - 清理 `ToolExec` / `ToolDeps` 中残留的 DSH `agent` 透传与 [comfy/doctor.ts](../packages/core/src/comfy/doctor.ts) 等处硬编码 `"DSH 宿主"` 的中性文案（`agent` / `followup` / `presentDeliverables` 完全收口在 `wrapToolForDsh` 闭包内部）。
2. **引入 `DriverCapabilities` 能力声明矩阵（为托管云提前解耦）**：
   - 将 `DriverMode` 扩展为 `'local' | 'remote' | 'cloud'`。
   - 在 `WorkbenchDriver` 上暴露只读 `capabilities`：
     - `graphEdit`（RunningHub 等节点覆写云为 `false`，面板与工具据此自动置灰/降级，杜绝 `if (mode === ...)` 散落各处）
     - `localService`（是否具备本机进程启停 / 终端 / 端口发现）
     - `wsPreview`（是否支持潜空间流式预览）
     - `workflowBundle`（是否支持 `.cwb.zip` 整包导入导出）
     - `objectInfo`（是否支持 `/object_info` 实时枚举）
   - `LocalDriver` 默认全 `true`。
3. **扩展 `DriverWorkflows` 与 `DriverNodes` 契约**：
   - `workflows.updateSkill(workflowId, { mode: 'replace' | 'append', content, expectSkillHash? })`
   - `workflows.exportBundle(workflowId, { includePreview? })` / `workflows.importBundle(buffer, { workflowId?, overwrite?, modelMap?, preview? })`
   - `nodes.discover()`（只读探测本机运行中的 ComfyUI 端口与常见安装目录；非本机模式返回空列表）
4. **会话级 `SkillReadGate` 下沉至 `@cwb/core`**：
   - 在 `createToolDepsFromDriver` / `CreateCoreToolsOptions` 中内置轻量 LRU 门禁表（上限 500 会话，按 `exec.sessionId` 隔离），使未来 `packages/mcp`（Claude Code / Cursor / AGY）与 DSH 共享完全一致的必读门禁与反写语义。

#### A1：工作流级可反写 Skill（`<id>.skill.md`）+ 必读门禁

修改锚点：[workflow/store.ts](../packages/core/src/workflow/store.ts)、[workflow/types.ts](../packages/core/src/workflow/types.ts)、[tools/workflow-edit.ts](../packages/core/src/tools/workflow-edit.ts)、[tools/generate/workflow-inspect.ts](../packages/core/src/tools/generate/workflow-inspect.ts)、[tools/generate/run.ts](../packages/core/src/tools/generate/run.ts)、`run-batch.ts`、[workflows-api.ts](../packages/dsh/src/components/panel-workflow/server/workflows-api.ts)、`WorkflowRow.tsx`

1. **存储与分层暴露**：
   - `pathsOf(dir, id)` 新增伴生文件 `<id>.skill.md`（UTF-8 Markdown，单文件上限 **16 KB**，原子写盘 `.tmp + rename`；删工作流时联动清理）。
   - `WorkflowEntry` 新增 `skill?: { content: string; hash: string; summary: string }`（`hash = sha256(content).slice(0, 12)`）。
   - 列表模式（`comfyui_workflow` / 面板 `toPanelItem`）仅透出 `hasSkill: boolean` 与 `skillSummary`（首行标题/前 80 字），严格守住上下文预算；`comfyui_workflow { workflowId }` 详情模式返回完整 `skill` 并写入当前会话已读打卡。
2. **人机双向可反写**：
   - 模型侧：`comfyui_workflow_edit` 新增 `skill`、`skillMode ('replace' | 'append')` 与 `expectSkillHash`（覆盖已有非空 Skill 时必填，防覆盖用户刚写的新规矩；写入成功后自动刷新本会话已读 hash，同时令其他会话旧已读失效）。
   - 人类侧：`GET/POST /workflows/{id}` 透传与保存 `skill`；`WorkflowRow` 卡片加 `Skill` 徽标，展开区提供 Markdown 编辑框与「插入推荐骨架」（适用场景 / 提示词风格 / 推荐参数区间 / 避坑备忘）。
3. **必读门禁（Read-Before-Run Gate）**：
   - 新增配置 `workflowSkillGate: 'with-skill' | 'always' | 'off'`（默认 `'with-skill'`，仅对存在非空 `<id>.skill.md` 的工作流生效，不骚扰简单模板）。
   - `comfyui_run` 与 `comfyui_run_batch` 提交前校验：未读或 `skillHash` 已变更时拒绝提交，返回结构化错误 `{ ok: false, code: 'workflow_skill_unread', workflowId, skillHash, message }`，明确指引先调用 `comfyui_workflow({ workflowId })`。
   - `comfyui_rerun`（复用历史 sidecar）与面板人工直跑 `POST /run` 显式豁免。

#### A2：工作流整包分享（`cwb-workflow-bundle/v1`）

修改锚点：新增 `packages/core/src/workflow/bundle.ts`（复用零依赖 [assets/zip.ts](../packages/core/src/assets/assets/zip.ts)）、[workflows-api.ts](../packages/dsh/src/components/panel-workflow/server/workflows-api.ts)、`ImportModal.tsx`、`WorkflowRow.tsx`

1. **单文件包格式（`<id>.cwb.zip`，上限 16 MB）**：
   - 包含 `manifest.json`、`workflow.api.json`、`meta.json`、`schema.json?`、`skill.md?`、`preview.webp?`（`<= 2 MB`）。
   - `manifest.json` 声明 `format: 'cwb-workflow-bundle/v1'`、`workflowId`、`workflowHash`、`pluginVersion`、`requires.models[]`（**提前预留 `sha256?`、`sourceUrl?`** 供阶段 C1 填充）与 `requires.customNodes[]`（**提前预留 `managerPackage?`** 供阶段 C2 填充）。
2. **导出自动脱敏**：
   - 导出时自动清空 `schema.vars` 中 `secret: true` 槽位值，清洗 `LoadImage`/`LoadImageMask` 与 `presets` 中的本机绝对路径（Windows 盘符 / POSIX 根路径），并返回 `redactedCount` 供界面提示。
3. **两阶段导入与「缺失模型一键替身映射」**：
   - 严格校验 ZIP 体积上限、防 zip-slip 路径穿越、校验 `manifest.format` 与 API 图合法性；工作流面板整面拖放区直接识别 `.cwb.zip`。
   - **预检阶段（`POST /workflows/import-bundle?preview=1`）**：解析包内清单并对照本机 `/object_info` 跑 `missingModels`、`suggestModels` 与缺失 `class_type` 检查。
   - **落地阶段（`POST /workflows/import-bundle`）**：若存在缺失模型，导入弹窗为每项提供**本机同类模型替身下拉框**（`modelMap`），选定后服务端自动替换 `workflow.api.json` 对应节点字段并一次性落盘 `.json`/`.meta.json`/`.schema.json`/`.skill.md`；缺失自定义节点列出 `class_type` 清单与一键复制按钮。

#### A3：`MaskEditor` 三模式升级（圈选标注 + 蒙版 + 空白草图）

修改锚点：[MaskEditor.tsx](../packages/dsh/src/components/panel-gallery/client/MaskEditor.tsx)、[Gallery.tsx](../packages/dsh/src/components/panel-gallery/client/Gallery.tsx)、[Lightbox.tsx](../packages/dsh/src/components/panel-gallery/client/Lightbox.tsx)、`Toolbar.tsx`

1. **统一标注坐标契约（直接服务阶段 C3 原图坐标叠回对比）**：
   - 定义 `AnnotationRegion { index: number; kind: 'freehand' | 'rect' | 'arrow'; bbox: [number, number, number, number]; note: string }`（归一化 `[0, 1]` 坐标）。
2. **三模式复用现有三层 Canvas 与 96 MB 字节预算撤销栈**：
   - **红笔圈选 / 视觉指代模式（灯箱「圈选改图」默认进入）**：支持自由圈画 / 矩形框 / 箭头，自动递增标号 `① ② ③` 并可填简短批注；完成后**导出双产物并直接桥接 DSH 原生能力**：
     1. 叠画可视化标注图（WebP/JPEG）→ 经 `addImageToConversation` 塞进 DSH 原生附件给多模态模型看；
     2. 合并生成的纯黑白二值蒙版 PNG → 经 `uploadImage` 落盘，连同原图路径、蒙版路径、各编号归一化 `bbox` 与批注，经 `sendTextToComposer` 回填输入框（不自动发送，便于补充文字）。
   - **黑白蒙版模式（保留现有）**：继续服务传统精准笔刷局部重绘，零回归。
   - **空白草图模式（资产库顶栏「画草图」入口）**：纯白画布 + 常用比例预设（`1:1` / `3:4` / `4:3` / `16:9`）+ 4 色画笔 + 粗细/橡皮/撤销；完成后存盘并走 `addImageToConversation` + `sendTextToComposer` 递给对话。

#### A4：新手冷启动打平（含 2 处现存缺陷修复 + 云端入口预留）

修改锚点：[comfy/doctor.ts](../packages/core/src/comfy/doctor.ts)、新增 `packages/core/src/comfy/discover.ts`、[service-api.ts](../packages/dsh/src/components/panel-workflow/server/service-api.ts)、[DoctorModal.tsx](../packages/dsh/src/components/panel-workflow/client/DoctorModal.tsx)、[WorkflowAdmin.tsx](../packages/dsh/src/components/panel-workflow/client/WorkflowAdmin.tsx)

1. **修复并升级 `bootstrapWorkflows`**：
   - 修复现存 Bug 1：写 `.meta.json` 将 `note` 改为 `description`，消除开箱模板 `undescribed: true` 问题。
   - 修复现存 Bug 2：入参扩展为 `{ checkpoints, diffusionModels, clips, vaes }`：
     - 有 `checkpoints` → 生成现有 3 套模板 + 基础 `<id>.skill.md`；
     - 无 `checkpoints` 但有 `diffusionModels`（Flux / Anima / Qwen 等）→ 自动探测本机 `CLIPLoader`/`DualCLIPLoader` + `VAELoader` 枚举生成可直接跑通的 `quick-unet-txt2img` + 基础 `<id>.skill.md`（缺 CLIP/VAE 时精准报缺项）。
2. **本机只读发现 `POST /service/discover`**：
   - 并行嗅探 `127.0.0.1:8188`（标准 ComfyUI）与 `127.0.0.1:8000`（ComfyUI Desktop 官方桌面版）并校验 `/system_stats` 特征；按 OS 只读扫描常见默认安装目录，返回可一键填入 `baseUrl`/`startCommand` 的候选建议（绝不擅自启动进程）。
3. **首启 3 步引导卡片（零打扰老用户）**：
   - 仅当“服务未连通”或“可用工作流 === 0”时在工作流面板顶部出现，全部达标后自动收起：
     - **Step 1 · 连接算力**：提供「自动发现端口 / 立即启动 / 手填地址」，并在布局上**预留「托管云 / 远程」接入切换位**供阶段 B2 直接挂载；
     - **Step 2 · 准备首个工作流**：一键「按本机模型生成开箱模板」或拖入 `.json` / `.png` / `.cwb.zip`；
     - **Step 3 · 发第一句话试跑**：提供 2 个示例胶囊按钮，点一下直接走 `sendTextToComposer` + `goToConversation` 跳回对话。
4. **`DoctorModal` 动作化**：
   - `DoctorItem` 新增可选 `action?: { kind: 'discover' | 'start-service' | 'open-settings' | 'bootstrap' | 'copy-report'; label: string }`，将纯文本建议升级为一键可点动作按钮。

#### A5：门禁测试与文档同步

- 新增 `tests/workflow-skill-gate.test.mjs`、`tests/workflow-bundle.test.mjs`，扩充 `tests/doctor.test.mjs` 与 `tests/driver-contract.test.mjs`，全部写路由登记进 `route-def.ts` 通过 `tests/arch-write-routes.mjs`；
- 同步更新 `workbench.skill.md`、`docs/execution-and-workflows.md`、`docs/panels-and-materials.md` 及中英 README 场景截图。

---

### 阶段 B：`v0.11.x` — 破圈主线：多 Harness MCP 生态 + 无卡托管云适配

目标：**基于 `v0.10.1` 彻底定型的 `@cwb/core` 与 `WorkbenchDriver`（含 `DriverCapabilities`、Skill 门禁与整包能力），向非 DSH 宿主与无本地 GPU 用户双轨破圈。**

#### B1：`packages/mcp` 多 Harness 适配薄壳（跨 Harness 破圈）

- **形态**：零重依赖薄壳包（与 `packages/core`、`packages/dsh` 并列于本 Monorepo），直接调用 `createCoreTools(driver, options)` 暴露全套标准工具（工作流反推/审计/编辑/Skill 反写与必读门禁/整包导入导出/单图与批量运行/99k Danbooru + 统一素材中心）。
- **传输协议**：同时支持 `stdio`（本地桌面 Agent 零配置直连）与 `Streamable HTTP`（远程/多客户端共享）。
- **多平台分发清单与 Skill**：
  - 提供 `.antigravity-plugin` / `.claude-plugin` / `.cursor-plugin` 等多平台清单与统一 `SKILL.md`（同步自 `workbench.skill.md`），一次覆盖 **Antigravity、Claude Code、Codex、Cursor、VS Code、Cline、Goose、Hermes** 等主流 Harness；
  - 视宿主支持度提供可选 MCP Apps 进度/预览卡片；按需以 ~150 行薄壳扩展 OpenCode / Pi / OpenClaw 原生插件。
- **核心解耦收口**：彻底移除 `createCoreTools` 中 `runBatchTool`/`rerunTool` 对裸 `ComfyClient` 的条件依赖，使其完全经由 `WorkbenchDriver` 运行。

#### B2：托管 ComfyUI 云服务商适配（无卡 / 低配机破圈）

面向没有本地高端显卡或不想折腾 Python/CUDA 环境的用户，按协议兼容性分两层接入，并直接挂载进 `v0.10.1` 预留的首启引导 Step 1：

1. **原生 API 协议兼容（优先落地）**：
   - 为 `ComfyClient` 补齐可选 `apiPrefix`（如 `"/api"`）、鉴权头（`X-API-Key` / `Authorization: Bearer`）、`ws` Token 参数、`/view` 302 重定向跨域自动剥离鉴权头，以及 `/history_v2` / `/api/jobs` 兜底；
   - 一键兼容 **Comfy Cloud 官方云** 及带鉴权代理的云 GPU 镜像（仙宫云 / AutoDL / RunPod 等）。
2. **节点覆写型云托管驱动（`CloudDriver`）**：
   - 面向国内主流无卡托管平台（以 **RunningHub** 为代表），基于 `WorkbenchDriver` 实现 `CloudDriver`：将既有 `IOSlot.bind` 直接映射为 `nodeInfoList: [{ nodeId, fieldName, fieldValue }]` 提交运行；
   - 借由 `v0.10.1` 的 `DriverCapabilities`（如 `graphEdit: false, localService: false`）自动隐藏/置灰不支持的本机能力，完整保留“自然语言调参 + 资产归档 + 素材中心”核心体验。

---

### 阶段 C：`v0.11.x` / `v0.12.x` — 高阶体验深化与远期扩展

1. **C1 模型元数据自动补全与只读抽屉**：按本地/远端模型 SHA-256 哈希按需抓取 Civitai / Hugging Face 元数据缓存，工作流面板提供只读“本机模型与 LoRA”抽屉；并自动回填 `.cwb.zip` 整包 `manifest.json` 预留的 `sha256` / `sourceUrl` 字段。
2. **C2 工作流“缺节点包名引导 → 低分辨率 Dry-Run → OOM 异常降级”闭环**：对接 ComfyUI-Manager 注册表，自动识别缺失节点对应的包名与安装指引（同时回填整包 `managerPackage`）；在整包导入与首启生成后支持 1–2 步低分辨率 `Dry-Run` 冒烟验证，并在纯黑图 / OOM 时提供降参重试策略。
3. **C3 批量挑图与局部重绘深化**：X/Y Grid 网格对比视图、星标（收藏/淘汰）挑图与批量清理；基于 `v0.10.1` 确立的 `AnnotationRegion` 归一化坐标，实现局部重绘产物的原图坐标叠回滑动对比（创作配方跨会话沉淀已由 `<id>.skill.md` + `presets` + 个人素材库自然承接，不另造独立记忆模块）。
4. **C4 远期扩展**：ComfyUI 原生 Lazy Execution / Switch 条件槽位识别、`VarType` 扩展 `video`/`audio` 输入、多计算节点按工作流标签/底模自动路由，以及与 DSH 本地推理插件（如 Strata）的显存协同。

---

### 独立可选轨道：`comfyui-workbench-server`（独立仓库、与插件主线彻底解耦）

定位：面向 **Windows DSH ↔ WSL2 / 远程 Linux GPU / 小团队多机共享** 的可选重型后端仓库（绝不放进插件 Monorepo，避免 NestJS / Prisma / Redis / Docker 重依赖污染轻量插件安装与 CI），零 DSH / Cordis 依赖，与插件侧通过稳定 OpenAPI/SSE v1 契约及 `WorkbenchDriver`（`RemoteDriver`）解耦。

#### 技术栈
- **服务框架**：NestJS（TypeScript）+ Zod / `class-validator` + Pino（结构化日志 + `traceId`）
- **数据库**：PostgreSQL + Prisma（或 Drizzle）
- **队列与缓存**：Redis + BullMQ（显存/并发控制、Pub/Sub 实时推流、滑动窗口限流、热点缓存）
- **对象存储**：MinIO（S3 兼容，SHA-256 秒传去重、预签名直传/直读、异步 WebP 缩略图）
- **网关与部署**：Nginx 单端口聚合（默认 `:8090`，`/v1/*` API + SSE 关闭缓冲透传 + `/storage/*` 代理 MinIO）+ Docker Compose 双 Profile（默认连宿主机/WSL2 `:8188`；可选 `--profile comfy-gpu` 拉起云端 NVIDIA ComfyUI 容器）+ `setup.sh` 一键引导脚本。

#### 6 大领域模块（天然兼容 `v0.10.1` 契约）
1. **`auth`**：`users` / `api_keys`（`cw_live_*` 仅存 Hash、Scope、吊销），预留 JWT Access+Refresh 与 RBAC，Redis 滑动窗口限流。
2. **`workflows`**：`workflows` / `workflow_presets`，接管 `.meta.json` / `.schema.json` / **`skill_md` + `skill_hash`** 与 `.cwb.zip` 整包导入导出，用数据库 `version` + `content_hash` 乐观锁替代本地 `expectHash`（冲突返回 `409 Conflict`）。
3. **`runs`**：`run_batches` / `runs`，BullMQ 按节点并发度控流、`Idempotency-Key` 幂等、严格状态机 `QUEUED → DISPATCHED → RUNNING → SUCCEEDED / FAILED / CANCELED`、入参快照落库替代 sidecar；Worker 消费 ComfyUI WS → Redis Pub/Sub → NestJS SSE。
4. **`assets` & `materials`**：`assets` / `asset_tags`（MinIO `object_key` / `thumb_key` / `sha256`、软删 `deleted_at` + Cron 清理、复合索引）；`materials` / `danbooru_tags`（PostgreSQL `pg_trgm` GIN 索引 + Redis 缓存）。
5. **`nodes` + 可选 `comfy-supervisor`**：`compute_nodes` 维护 `/system_stats` 心跳、VRAM 水位与模型/节点快照；宿主机侧可选跑轻量 `comfy-supervisor` 承接远程启停、空闲释放显存与实时日志流。
6. **`ops`**：`/v1/health/live` & `/v1/health/ready`、优雅停机（`SIGTERM` 停止领新任务，等待当前产物落盘完成）。

#### 独立后端里程碑
- **M1（底座与契约）**：基于 `v0.10.1` 定型的 `WorkbenchDriver` 生成 OpenAPI/SSE v1 契约；搭建独立仓库骨架、DB Schema、Docker Compose + Nginx 单端口代理与 `setup.sh`。
- **M2（核心执行闭环）**：跑通 `auth` + `workflows`（含 `skill_md` 与乐观锁）+ `runs`（BullMQ + MinIO + SSE 进度/预览）+ 插件侧 `RemoteDriver`，完成 Windows DSH → WSL2 后端 → WSL2 ComfyUI 真机出图闭环。
- **M3（迁移、托管与压测）**：提供本地旧 `.meta.json` / `.skill.md` / 资产 / 素材库导入 PG+MinIO 的 CLI，补齐可选 `comfy-supervisor` 与并发压测调优。

---

## 四、总览里程碑与验收标准

| 阶段 | 状态 | 核心交付物 | 关键验收指标 |
| --- | --- | --- | --- |
| **`v0.9.0` + `v0.10.0`** | ✅ 已发布 | 双向防腐层 + `HostContractError`、对话卡片与潜空间预览、统一素材中心、P0 边界收口、IO 反推 v2、轻量化 Monorepo + `WorkbenchDriver`（`LocalDriver`）、取消转后台与 `output_timeout`、README 首屏重构（5× 动图 + 全套 WebP）与 npm 双包发布 | `dsh plugin add dsh-plugin-comfyui-workbench` 零依赖开箱即用；100+ 单测与架构/写路由门禁全绿 |
| **`v0.10.1`（阶段 A）** | 🎯 下一版本（合并一版） | `@cwb/core` 输出契约彻底去 DSH 化（剥离 `output.render/ToolBlock[]` 与 `agent` 透传至 `wrapToolForDsh`）、`WorkbenchDriver` 契约一次定型（`DriverCapabilities` + `skill`/`bundle`/`discover` + core 级 `SkillReadGate`）、工作流 `<id>.skill.md` 可反写 + `skillHash` 必读门禁、`.cwb.zip` 整包分享（脱敏 + 缺失模型替身映射）、`MaskEditor` 三模式（红笔圈选双产物直连 DSH 原生附件 + 蒙版 + 空白草图）、冷启动打平（修 UNET bootstrap & `note→description` + 端口发现 + 3 步引导含云端位 + Doctor 动作化） | `packages/core` 零 `output.render/ToolBlock` 与 `agent` 透传残留；带 Skill 工作流未读必拦、修改后自动重锁、`rerun` 豁免；`.cwb.zip` 脱敏且缺失模型可一键映射跑通；红笔圈选一次交付可视化标注图与二值蒙版；仅装 UNET 底模的新手可在 2 分钟内跑出首图 |
| **`v0.11.x`（阶段 B）** | 🚀 破圈主线 | **`packages/mcp` 多 Harness 薄壳**（`stdio` + Streamable HTTP + 多平台清单 + `SKILL.md`）+ **托管云适配**（Comfy Cloud 原生协议兼容 + RunningHub `CloudDriver` 挂载至首启 Step 1） | 同一套 `@cwb/core` 在 Claude Code / Cursor / Codex / AGY 零改造可用（自带 Skill 门禁与素材库）；无本地 GPU 机器可通过托管云跑通全流程且不支持能力按 `capabilities` 自动降级 |
| **`v0.12.x`（阶段 C）** | 📋 体验深化 | C1 模型哈希元数据抽屉 + C2 缺节点包名引导/低分辨率 Dry-Run/OOM 降级 + C3 X/Y Grid/星标挑图/`AnnotationRegion` 原图坐标叠回对比 + C4 Lazy/音视频输入/多节点路由 | 整包自动显示缺模型下载页与缺节点包名；导入后支持 1 步 Dry-Run 冒烟；批量挑图与局部重绘叠回对比成型 |
| **Server M1–M3** | 🔧 独立可选轨道 | 独立仓库 `comfyui-workbench-server`（NestJS + PG + Redis/BullMQ + MinIO + Nginx 单端口 Docker Compose）+ `RemoteDriver` + 迁移 CLI + `comfy-supervisor` | Windows DSH 单端口直连 WSL2/远程 GPU 后端完成出图、SSE 预览与 MinIO 存储；不污染插件仓库依赖，本地模式零回归 |

---

## 五、风险与应对

1. **多驱动（Local / Cloud / Remote）能力差异导致 UI 与工具分叉**：在 `v0.10.1` 冻结 `DriverCapabilities` 能力矩阵，面板按钮置灰与工具降级文案统一消费 `capabilities`，并用同一套驱动契约测试集覆盖所有驱动实现。
2. **工作流级 Skill 门禁误伤或上下文膨胀**：默认策略采用 `'with-skill'`（仅拦截显式配置了 `<id>.skill.md` 的工作流），单文件限 `16 KB`、列表仅暴露 80 字摘要、`comfyui_rerun` 与面板人工直跑显式豁免，既防 AI 盲跑又不拖慢常规出图。
3. **工作流整包分享的隐私泄漏与安全风险**：导出强制清洗 `secret` 字段与本机绝对路径并回报脱敏计数；导入沿用素材包同级护栏（16 MB 上限、zip-slip 路径穿越防护、格式校验与显式覆盖确认）。
4. **DSH 宿主高频破坏性更新风险**：继续依托 `HostContractError` 严格区分“可选服务缺席”与“契约破坏”，每次发版联动更新 README 兼容矩阵；随着 `packages/mcp` 上线，核心价值进一步脱离单一宿主波动。
5. **IO 反推与标注数据结构演进的向后兼容**：`.schema.json` 保持按 `name` 优先、`bind` 兜底对齐；`MaskEditor` 的 `AnnotationRegion` 与整包 `manifest.json` 采用显式版本号与可选扩展字段，保证旧数据与旧预设持续可读可用。
