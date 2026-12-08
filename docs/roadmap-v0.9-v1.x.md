# `dsh-comfyui-workbench` 后续演进产品企划书（v0.10 → v0.x）

> 修订日期：2026-12-08  
> 当前基线：`v0.9.0`（已发布）；`v0.10.0` 插件侧 Phase 1–5 与运行链路加固已在 `feat/v0.10-phase5` 分支收口完成（待发版）  
> 版本与仓库策略说明：鉴于 DSH 宿主仍处于高频快速迭代期、短期内不会发布正式版，本插件下一个大版本定为 **`v0.10.0`**（不急于升至 `v1.0.0`），后续按 **`v0.10.x` / `v0.11.x` / `v0.x`** 节奏推进；本仓库已升级为**轻量化 Monorepo（根包继续作为 `dsh-comfyui-workbench` 发布壳 + `packages/core` + `packages/dsh` + 未来 `packages/mcp` 等多 Harness 适配壳，零重依赖）**，而可选重型后端 **`comfyui-workbench-server`** 作为**完全独立的外部仓库**演进，二者通过稳定的 REST/SSE OpenAPI v1 契约解耦。

---

## 一、企划背景与现状评估

### 1.1 当前基线（v0.9.0 已交付能力）

`dsh-comfyui-workbench` 已在 `v0.9.0` 完成“从侧栏面板走向对话流原生”以及“统一素材中心”的关键跃迁：

- **DSH 双向适配层与架构门禁（v0.9 前置已完成，Phase 5 已迁至 `@cwb/dsh`）**：服务端收口 [packages/dsh/src/host/adapter.ts](../packages/dsh/src/host/adapter.ts) / [session.ts](../packages/dsh/src/host/session.ts)，客户端收口 [packages/dsh/src/client/host/](../packages/dsh/src/client/host/)（`types` / `slots` / `props` / `runtime`），配齐 [tests/arch.mjs](../tests/arch.mjs) + ESLint AST 边界规则 + 产物级契约单测，已实证抵御 Cordis `ctx.root` 破坏性更新（issue #3）。
- **对话流原生体验**：`tool.call.toolview` 出图卡片（含按 `clientId` 复用的 `/ws` 进度与零落盘潜空间预览帧）、`conversation.input.left` 迷你状态点、`deliverables/presented` 交付物登记。
- **冷启动与工作流管理**：`GET /doctor` 五项自检、`POST /workflows/bootstrap` 三套开箱模板、底模分组与红点告警、UI/API JSON/PNG 拖放导入。
- **统一素材中心与个人素材库**：`cwb-material-pack/v1` 契约与 `rt.materialRegistry`、Danbooru（99,372 条）+ 外观图鉴（7,539 配图词条 / 246 组合卡）+ 姿势/衣装/角色库 + 本地可写个人库（`personal`）、顶层 5 页签与 `comfyui_material` 工具。

### 1.2 真实生产反馈与核心痛点

结合一线用户长期使用反馈（单/双人生产 8/10，多人与资产维护 6/10）与跨环境部署诉求，当前主要痛点集中在 **6 大方面**：

1. **路径、枚举与资产边界未收紧（维护成本偏高，P0 痛点）**：
   - **相对 `outputPath` 落错目录产生双份资产**：传入相对路径时容易按进程 `cwd` 落到 DSH profile 根，再复制到项目目录产生冗余副本。
   - **新 LoRA / 枚举滞后**：新放进目录的 LoRA 仍被旧 schema / 枚举缓存拒收，需要手改 schema 或重启插件。
   - **资产库多根收录重复且不可排除自动根**：`rootsOf` 默认把 `process.cwd()`、全部 workspace、历史目录等一并纳入，导致 profile / 项目 / QQ 等目录重复索引，缺少排除自动根的配置与内容去重机制。
   - **`audit` / `Doctor` 误报**：工作流里的 `{{unet_name}}` 变量占位符被当成缺失模型报错；`Doctor` 只查 `CheckpointLoaderSimple.ckpt_name`，导致 Anima / Flux / MOSS / Qwen 等 UNET / Diffusion 模型用户被误判“无可用底模”。
   - **路径工作流落盘与 sidecar 断层**：个别自带路径的工作流产物落在 ComfyUI 默认 `output` 目录、sidecar 不完整，需要人工搬运。
   - **端口冲突拉起失败**：本地默认端口（如 `8188`）被非 ComfyUI 进程占用且当前无运行中的 ComfyUI 实例时，拉起直接撞端口失败，缺乏自动顺延换端口启动并纳管的能力。
   - **文档体量与发现成本偏高**：文档累计 5 万+字，高频核心路径（`run / batch / rerun / workflow / assets`）容易被淹没。
2. **跨环境部署瓶颈（Windows DSH ↔ WSL2 / 远程 Linux GPU）**：当前本地单实例 `baseUrl` 模式强绑定本机文件系统与同机 ComfyUI，无法平滑支撑“Windows 跑 DSH 客户端 + WSL2 或远程 Linux GPU 跑 ComfyUI 与资产存储”的工程拓扑，且缺乏独立于 DSH/Cordis 的标准化服务形态。
3. **防腐层静默降级掩盖宿主破坏性变更**：现有双向适配层偏重判空降级 / `console.warn`，DSH 破坏性更新时易退化为“无声失灵”。
4. **核心 IO 反推引擎对复杂/新架构工作流覆盖不足**：`infer.ts` 缺输出反向可达性裁剪（僵尸节点干扰）、漏判 Flux/`BasicGuider`/`CFGGuider` 与空默认提示词、同名同值节点被静默丢弃（无一对多 `bind`）、未利用 `/object_info` 补齐 `enum`/`min`/`max`/`step`/`tooltip`/`output_node`，模型也无法固化 `.schema.json`。
5. **素材库开放接入仍偏“手工/面板态”**：模型尚不能查询 `cwb-material-pack/v1` 契约，也无法通过工具直接上传/导入外部素材库。
6. **高阶批量挑图与元数据盘点缺口**：`loras.json` 手工维护；`grid` 批量出图缺 X/Y 矩阵对比与星标挑图流；工作流缺低分辨率 `Dry-Run` 与异常降级重试。

---

## 二、总体目标与产品原则

### 2.1 演进目标

在不改变 **“不复制 ComfyUI 节点画布前端、把繁琐调参交给模型对话”** 的核心定位下，实现三大跃迁：

- **边界收敛、零心智内耗**：彻底消除相对路径双份资产、多根重复、LoRA 缓存拒收与 `Doctor`/`audit` 误报，让用户不必“带着规矩小心翼翼地用”；
- **核心能力开放且自解释**：防腐层显式报错、IO 反推引擎 v2、素材契约工具暴露与模型上传导入；
- **本地/远程双模式解耦**：抽离 **`WorkbenchDriver`**（`LocalDriver` + `RemoteDriver`）与独立后端 **`comfyui-workbench-server`**，做到“本地零门槛保留 + WSL2/远程 GPU 一键 Docker Compose 接入”。

### 2.2 设计红线

1. **不做手动调参/生图表单**：把繁琐的工作流选型与参数调节交给模型对话，需要纯手动操作时直接回 ComfyUI 原生界面（原 `input.dock` 表单已永久取消）。
2. **不越界提供生图技法/多人分区方案**：本插件的职责是**让模型更准确、可靠地调用 ComfyUI**，而非替代模型或用户做生图指导；不同出图模型对多人/分区控制的实现机制差异极大且无统一标准，插件不内置强绑定特定模型的多人分区工作流或生图教程。
3. **不侵入宿主全局布局**：所有客户端能力严格走官方 `slots` / `deliverables` 体系，不注入全局覆盖型 CSS 或篡改消息树 DOM。
4. **本地零破坏双模式兼容**：`LocalDriver` 为默认模式，保留现有零依赖、零额外服务开箱体验；`RemoteDriver` 仅在用户显式配置 `endpoint` + `apiKey` 时启用。
5. **进程安全优先**：本地模式沿用 `idleShutdownMs: 0` 与“只管理自己拉起的进程”；远程托管由独立可选 `comfy-supervisor` 显式开启。
6. **宿主隔离与显式报错优先（防腐层原则）**：所有 DSH API 经由双向适配层中转；**依赖的宿主接口发生破坏性变更时必须抛出结构化 `HostContractError`，严禁静默吞错**。
7. **上下文预算与素材写入安全**：契约、枚举与文档均按需分层暴露；模型写素材库严格限定在用户本地可写目录，执行白名单 ID/槽位、magic bytes/大小校验、授权根校验与原子写盘。

---

## 三、分阶段产品规划

### 已完成阶段回顾（v0.9 前置 + v0.9.0）

- **v0.9 前置（已完成）**：服务端/客户端 DSH 双向适配层、`tests/arch.mjs` 与 ESLint AST 宿主边界门禁、产物级适配单测。
- **v0.9.0（已发布）**：`tool.call.toolview` 出图卡片与 `/ws` 潜空间预览、`conversation.input.left` 迷你状态点、`deliverables/presented`、`Doctor` 自检与引导模板、统一素材中心（外观图鉴 v81.0 + 个人素材库 + `comfyui_material`）。

---

### 阶段 A：v0.10.0（插件侧核心收口与底座升级 —— ✅ 已完成，待发版）

#### 需求 A1：真机高痛点边界收口（P0，已完成）

直接回应一线使用反馈中的全部高频坑：

1. **`outputPath` 相对路径强约束与产物/sidecar 落盘闭环**
   - 统一封装 `resolveOutputDir(outputPath, sessionDir, fallbackDir)`：
     - 传入相对路径时，**优先按当前会话项目根（`sessionDir`）解析**；若无会话项目根则**直接校验拒绝并给出可执行报错**（彻底杜绝相对路径静默落到 DSH profile `cwd` 再复制产生的双份资产）。
   - 对“路径类工作流 / 自定义输出节点”导致产物留在 ComfyUI `output` 目录的情况，统一通过 `/history` + `/view` 拉取落盘至目标目录并补齐完整 sidecar（避免半成品与手动搬运）。
2. **资产库多根治理：自动根可排除 + 内容去重**
   - 在 [packages/core/src/authz/roots.ts](../packages/core/src/authz/roots.ts) 与配置项中新增 `excludeRoots`（支持按路径/glob 排除 profile `cwd`、QQ 等目录）及 `autoRoots` 精细开关（允许关闭自动纳入 `cwd` 或非当前工作区）。
   - 在资产扫描/索引层增加**去重策略**：同文件多路径命中按规范路径折叠；可选按快速文件指纹/SHA-256 去重（标注重复来源而非列表刷屏）。
3. **`Doctor` 与 `audit` 误报清零**
   - `inferModels` / `missingModels` 显式识别并跳过 `{{...}}` 变量占位符（如 `{{unet_name}}`、`{{lora_name}}`），不再误报缺模型。
   - `Doctor` 的 `models` 检项同时探测 `CheckpointLoaderSimple.ckpt_name` 与 `UNETLoader` / `DiffusionModelLoader` 等 `diffusion_models`，正确识别 Anima / Flux / MOSS / Qwen 等 UNET 生态底模。
4. **LoRA / 节点枚举实时化（彻底免改 schema / 免重启）**
   - 为 `/object_info` 客户端补齐短 TTL 缓存 + 显式/报错触发热刷新（提交遇未知 LoRA/模型报错时自动刷新一次 `/object_info` 重检），让模型与工具实时感知刚放入目录的新 LoRA，无需重启插件或手工改 `.schema.json`。
5. **启动撞端口自动换端口拉起与纳管**
   - 拉起本机 ComfyUI 前先区分“目标端口已有运行中的 ComfyUI 实例（校验 `/system_stats` 特征）”与“端口被其他非 ComfyUI 进程占用”：
     - 已有 ComfyUI 实例 → 沿用现有逻辑标记为 `external` 接入，不重复拉起；
     - 撞端口且无运行中的 ComfyUI 实例（仅限回环地址 `127.0.0.1` / `localhost`）→ 自动探测并顺延选取可用空闲端口（如 `8189..8208`），以新 `--port` 拉起并纳管（`managed: true`）；
     - 同步将 `ComfyClient`、`/ws` 进度订阅、`Doctor` 与状态面板的 `baseUrl` 改为动态读取当前活跃端口，并在状态详情中明示“原端口被占用，已切至 `<port>` 纳管”。
6. **文档与 Skill 分层减负**
   - 文档与 Skill 分层重构：首页置顶 **「3 分钟高频速查（`run / batch / rerun / workflow / assets`）」**，专题体系拆分为 [docs/](README.md) 下按角色与单一事实来源组织的独立文档。

#### 需求 A2：防腐层显式报错机制（`HostContractError`，已完成）

- 引入统一结构化错误 `HostContractError`（携带 `surface`、`capability`、`feature`、`expected`、`actual`）。
- 严格区分**“可选插件未安装”**（允许静默缺席）与**“服务存在但接口发生破坏性变更”**（必选核心依赖 Fail-Fast 抛错；可选依赖破坏性变更隔离捕获并强制上报）。
- 汇总至 `rt.hostContractErrors` 并接入 `GET /doctor` 与面板顶部告警，单测环境改用显式注入标记 `markTestContext` 而非放松生产判空。

#### 需求 A3：工作流 IO 反推引擎 v2（已完成）

- **输出反向可达性裁剪 + UI 噪声过滤**：只对从输出节点反向可达的活跃子图反推旋钮，剔除僵尸节点与 `control_after_generate` / `upload` 等无效键。
- **新生态图回溯**：扩展采样器/导引器锚点至 `CFGGuider`、`BasicGuider`、`FluxGuidance`、视频采样/编码节点；放开空默认串限制、防环并放宽回溯深度至 8–10 层；补齐视频/新架构高频旋钮优先级（`length`、`fps`、`shift`、`guidance`）。
- **一对多联动绑定（`bind: string | string[]`）**：修复同名同值第二节点静默丢弃 Bug，抽离共用 `matchesBind` 适配 `variables.ts` / `overrides.ts` / `workflow-edit.ts` / `workflow-inspect.ts`，实现双路宽高、同值 `seed`、SDXL `text_g/text_l` 同步更新。
- **下游消费角色反推**：沿输出下探 1–2 跳（`VAEEncode`/`Inpaint`/`ControlNet`/`IPAdapter`/`Redux`/`Upscale`），语义写入 `label`/`hint`（并在 `workflow-inspect` 透出 `hint`/`step`），克制改稳定 `name`，直接提升 `comfyui_compose` 自动配槽命中率。
- **`/object_info` 纯同步渐进增强**：保持 `buildSurface` 离线同步，新增 `enrichSurfaceWithObjectInfo(surface, objectInfo)` 自动补齐 `COMBO → enum/options`（超长列表截断）、`min/max/step`、`tooltip → hint` 与真实 `output_node: true`。
- **模型侧固化 `<id>.schema.json` + 老模板兼容**：`comfyui_workflow_edit` 支持受控写 `.schema.json`（绑 `workflowHash` 防漂移）；`surface.ts` 合并人工声明支持“先按 `name`、找不到按 `bind` 兜底”，保护既有 `presets` 与 `rerun`。

#### 需求 A4：向模型暴露素材库契约与模型侧上传 / 导入能力（已完成）

- **契约按需暴露**：在 `comfyui_material` 增加契约查询模式（`action: 'schema'`），按需返回 `cwb-material-pack/v1` 字段规范、多槽位/`crop`/组合卡结构、ZIP 布局与最小样例。
- **模型侧受控写入与包导入**：复用 `PersonalMaterialsStore`（安全白名单、16 MB + magic bytes、`canReadAsset`、原子写盘），开放单条/批量创建更新、相册原图归档、`cwb-material-pack/v1` 目录/ZIP 导入（`merge`/`rename`）及外挂自定义 Pack 目录挂载，外部文本标注数据来源安全提示。

#### 需求 A5：轻量化 Monorepo 切分（`packages/core` + `packages/dsh`）与 `WorkbenchDriver` 双模式抽象（已完成；`RemoteDriver` 待阶段 B M2 激活）

- **轻量化 Monorepo 架构（绝不混入重型后端依赖）**：
  - **仓库根继续作为 `dsh-comfyui-workbench` 发布壳**（保留根 `package.json`、`exports`、`lib/`、`data/`、`cordis.patch.yml`，老用户 `github:YuChenLiao/dsh-comfyui-workbench` 安装与更新 100% 零破坏，根 `dependencies` 保持为空）。
  - **`packages/core`**（`private: true`，零宿主依赖纯 TS，仅依赖 `node:*`）：承载工作流 IO 反推引擎 v2、变量/覆盖/Preset/Grid/Rerun 编排、`ComfyClient` & `Supervisor`、素材契约与个人库、资产索引、`WorkbenchDriver` 抽象、标准 JSON Schema 宿主无关工具集（`createCoreTools`）；**改 `core` 无需发 npm 即可与所有适配壳同仓联调**。
  - **`packages/dsh`**：DSH 双向适配层、13 条 Cordis entry 与 5 面板 React 客户端；构建时通过 esbuild 将 `packages/core` 编译期内联至根 `lib/`，产物继续保持**运行时零外部依赖**。
  - **未来多 Harness 扩展位**（`packages/mcp` 一次覆盖 AGY / Claude Code / Codex / Cursor / VS Code / Cline / Goose；以及按需扩展薄壳），全部直接引用 `packages/core` 并复用根目录 `data/`。
  - 升级 [tests/arch.mjs](../tests/arch.mjs) + [eslint.config.mjs](../eslint.config.mjs) 为 Workspace 级门禁，锁死 `packages/core` 不反向依赖任何适配壳。
- **`WorkbenchDriver` 双模式驱动抽象**：
  - 覆盖 5 组核心能力：`workflows`、`runs`、`assets`、`materials`、`nodes`。
  - **`LocalDriver`**（默认，已完成）：无损收口现有本地文件系统、扫描索引、本地 `ComfyClient` 与 `Supervisor`，5 面板与 14 工具零回归。
  - **`RemoteDriver`**（预留边界，待阶段 B M2 联调激活）：`createWorkbenchDriver` 已按 `settings.mode === 'remote'` 路由校验，将在 `comfyui-workbench-server` M2 阶段接通 REST/SSE 远端驱动。

#### 需求 A6：运行健壮性与对话卡片闭环加固（已完成）

- **对话卡片进度修复**：统一 `comfyui_run` 的 `output.render` 为 `JSON.stringify(value)`，解决 `ToolRunCard.parseToolResult` 无法提取 `promptId` 导致进度条与潜空间预览失效的问题。
- **宿主取消信号（`AbortSignal`）闭环**：`waitForRun` 与 `client.history()`/`view()` 接入 `exec.signal`；取消后 `comfyui_run` 保留活跃态转后台 `watchRun`/`sweepFallback` 收图并投递通知，`run_batch`/`rerun` 立即停止后续提交并通过 `BatchCollector.shrinkTotal()` 收敛汇总。
- **探活隔离与下载超时独立分类**：`history()`/`view()` 补 `skipEnsure: true` 杜绝运行中途误触发另起实例与端口漂移；新增 `viewTimeoutMs`（默认 120s）与 `output_timeout` 错误码，`collectArtifacts` 实现单飞隔离与只收窄不放大预算，同步期下载超时转后台续拉。
- **文档体系重编排**：建立 [docs/README.md](README.md)、[architecture.md](architecture.md)、[execution-and-workflows.md](execution-and-workflows.md)、[configuration.md](configuration.md)、[development.md](development.md) 与 [docs/archive/](archive/)。

---

### 阶段 B：独立可选后端仓库 `comfyui-workbench-server`（独立仓库、与插件侧双轨并行）

定位：作为**完全独立的可选重型后端仓库**（不放进插件 Monorepo，避免 NestJS / Prisma / Redis / Docker 重依赖污染轻量插件安装与 CI），零 DSH / Cordis 依赖，解决 **Windows DSH + WSL2 / 远程 Linux GPU ComfyUI** 跨环境解耦与一键部署；与插件侧通过 OpenAPI/SSE v1 契约及稳定版 `core` 纯算法（按里程碑引入）协作。

#### 技术栈
- **服务框架**：NestJS（TypeScript）+ Zod / `class-validator` + Pino（结构化日志 + `traceId`）
- **数据库**：PostgreSQL + Prisma（或 Drizzle）
- **队列与缓存**：Redis + BullMQ（显存/并发控制、Pub/Sub 实时推流、滑动窗口限流、热点缓存）
- **对象存储**：MinIO（S3 兼容，SHA-256 秒传去重、预签名直传/直读、异步 WebP 缩略图）
- **网关与部署**：Nginx 单端口聚合（默认 `:8090`，`/v1/*` API + SSE 关闭缓冲透传 + `/storage/*` 代理 MinIO）+ Docker Compose 双 Profile（默认连宿主机/WSL2 `:8188`；可选 `--profile comfy-gpu` 拉起云端 NVIDIA ComfyUI 容器）+ `setup.sh` 一键引导脚本（生成 `.env`、跑迁移、打印可直接粘贴回插件的配置片段）。

#### 6 大领域模块与核心数据模型
1. **`auth`**：`users` / `api_keys`（`cw_live_*` 仅存 Hash、Scope、吊销），预留 JWT Access+Refresh 与 RBAC，Redis 滑动窗口限流。
2. **`workflows`**：`workflows` / `workflow_presets`，接管 `.meta.json` / `.schema.json` 与 `io_schema(JSONB)`，用 **`version` + `content_hash` 数据库乐观锁**替代本地 `expectHash`（冲突返回 `409 Conflict`）。
3. **`runs`**：`run_batches` / `runs`，BullMQ 按节点并发度控流、`Idempotency-Key` 幂等、严格状态机 `QUEUED → DISPATCHED → RUNNING → SUCCEEDED / FAILED / CANCELED`、入参快照落库替代 sidecar；Worker 消费 ComfyUI WS → Redis Pub/Sub → NestJS SSE。
4. **`assets` & `materials`**：`assets` / `asset_tags`（MinIO `object_key` / `thumb_key` / `sha256`、软删 `deleted_at` + Cron 清理、复合索引 `(owner_id, deleted_at, is_nsfw, workflow_id, created_at DESC)`）；`materials` / `danbooru_tags`（PostgreSQL `pg_trgm` GIN 索引 + Redis 缓存）。
5. **`nodes` + 可选 `comfy-supervisor`**：`compute_nodes` 维护 `/system_stats` 心跳、VRAM 水位与模型/节点快照；宿主机侧可选跑轻量 `comfy-supervisor` 承接远程启停、空闲释放显存与实时日志流。
6. **`ops`**：`/v1/health/live` & `/v1/health/ready`、优雅停机（`SIGTERM` 停止领新任务，等待当前产物落盘完成）。

#### 独立后端里程碑
- **M1（底座与契约）**：冻结 `WorkbenchDriver` 抽象与 OpenAPI/SSE 契约；搭建 `comfyui-workbench-server` 仓库骨架、DB Schema、Docker Compose + Nginx 单端口代理与 `setup.sh`。
- **M2（核心执行闭环）**：跑通 `auth` + `workflows`（乐观锁）+ `runs`（BullMQ + 幂等 + ComfyUI 执行器 + MinIO 落盘 + SSE 进度/预览）+ 插件侧 `RemoteDriver`，完成 **Windows DSH → WSL2 后端 → WSL2 ComfyUI** 真机出图闭环。
- **M3（迁移工具、托管与完善）**：提供本地旧 `.meta.json` / 资产 / 素材与标签库导入 PG+MinIO 的 CLI；补齐可选 `comfy-supervisor`（远程启停/空闲休眠/日志）与并发压测调优。

---

### 阶段 C：v0.10.x / v0.11.x 体验深化与远期扩展

1. **模型元数据自动补全**：按本地/远端模型 SHA256 哈希按需抓取 Civitai / HF 元数据缓存，工作流面板提供只读“本机模型与 LoRA”抽屉。
2. **工作流“补齐引导 → 低分辨率 Dry-Run → OOM 异常降级”闭环**：结合 ComfyUI-Manager 注册表给出缺节点包名与安装指引，支持 1–2 步冒烟测试与纯黑图/OOM 自动降参重试。
3. **批量挑图与局部重绘体验**：X/Y Grid 网格对比视图、星标（收藏/淘汰）挑图与批量清理、基于 `MaskEditor` 的原图坐标叠回预览对比、跨会话创作配方记忆。
4. **托管 ComfyUI 云服务商适配（面向低配机 / 无自建云 GPU 用户）**：
   - **原生 API 协议兼容（优先）**：为 `ComfyClient` 补齐可选 `apiPrefix`（`"/api"`）、鉴权头（`X-API-Key` / `Bearer`）、`ws` Token 参数、`/view` 302 重定向（跨域剥离鉴权头）与 `/history_v2` / `/api/jobs` 兜底，一键兼容 **Comfy Cloud 官方云** 与带鉴权代理的远程云 GPU 镜像（仙宫云 / AutoDL 等）。
   - **节点覆写型云托管驱动（基于 `WorkbenchDriver`）**：面向国内主流无卡托管平台（以 **RunningHub** 为代表），新增可选云端 Provider 驱动，将现有 `IOSlot.bind` 直接映射为 `nodeInfoList: [{ nodeId, fieldName, fieldValue }]` 提交运行（保留模型对话调参体验，结构编辑等不支持能力自动置灰）。
5. **多 Harness 适配生态扩展（基于 `packages/core`）**：新增 `packages/mcp` 薄壳（`stdio` + Streamable HTTP + `.antigravity-plugin` / `.claude-plugin` / `.cursor-plugin` 多平台清单 + `SKILL.md` + 可选 MCP Apps 卡片），一次覆盖 AGY、Claude Code、Codex、Cursor、VS Code、Goose、Hermes 等主流 Harness；视需求按 ~150 行薄壳扩展 OpenCode / Pi / OpenClaw 原生插件。
6. **远期扩展（v0.11.x / v0.x）**：ComfyUI 原生 Lazy Execution / Switch 条件槽位识别、`VarType` 扩展 `video`/`audio` 输入、多计算节点按工作流标签/底模自动路由，以及与 DSH 本地推理插件（如 Strata）的显存协同。

---

## 四、总览里程碑与验收标准

| 阶段 | 状态 | 核心交付物 | 关键验收指标 |
| --- | --- | --- | --- |
| **v0.9 前置** | ✅ 已完成 | 服务端/客户端 DSH 双向适配层、`tests/arch.mjs` 与 ESLint 门禁 | 业务组件与 `entries/*` 零直接宿主耦合 |
| **v0.9.0** | ✅ 已发布 | `tool.call.toolview` 卡片+潜空间预览、迷你状态点、`deliverables/presented`、`Doctor`、统一素材中心 | 对话内可看进度/预览与成图；5 页签统一素材中心跑通 |
| **v0.10.0（插件侧）** | ✅ 已完成（待发版） | **P0 边界收口**（`outputPath` / `excludeRoots`+去重 / `Doctor`+`audit` 误报清零 / LoRA 枚举热刷新 / 撞端口自动换口纳管 / 文档体系重编排）、防腐层 `HostContractError`、**IO 反推引擎 v2**、素材契约暴露+模型上传、**轻量化 Monorepo（`packages/core` + `packages/dsh`）+ `WorkbenchDriver`（`LocalDriver`）**、取消信号/JSON 卡片进度/`skipEnsure`/`output_timeout` 加固 | 相对 `outputPath` 不再落到 profile 根；UNET/占位符零误报；新放 LoRA 免重启免改 schema 可用；撞非 ComfyUI 端口可自动换端口拉起并全链路联动；宿主破坏性更新有精准报错；Flux/多图/僵尸节点反推准确且兼容老预设；取消转后台收图且老用户 Git 直装 100% 零破坏 |
| **Server M1–M3（独立后端仓库）** | 🎯 独立可选 | 独立仓库 `comfyui-workbench-server`（NestJS + PG + Redis/BullMQ + MinIO + Nginx 单端口 Docker Compose + `setup.sh`）、`RemoteDriver` 联调、迁移 CLI、`comfy-supervisor` | Windows DSH 通过单端口直连 WSL2/远程 GPU 后端完成出图、SSE 预览与 MinIO 资产读写；不污染插件仓库依赖，本地模式零回归 |
| **v0.10.x / v0.11.x** | 📋 后续演进 | `packages/mcp` 多 Harness 适配壳（AGY/Claude/Cursor/Codex）、哈希元数据抽屉、`Dry-Run` 与异常降级、X/Y Grid 对比与星标挑图、托管 ComfyUI 云服务商适配（Comfy Cloud 原生协议 + RunningHub 节点覆写驱动）、Lazy 分支与 `video/audio` 输入、多节点路由与显存协同 | 一套 `core` 跨多 Harness 复用；批量抽卡挑图闭环成型；低配无卡机型可直接接入云端托管 ComfyUI；支持多算力节点自动路由 |

---

## 五、风险与应对

1. **双模式维护成本与行为漂移风险**：严格以 `WorkbenchDriver` + OpenAPI 契约为唯一边界，共用同一套契约级测试集同时跑 `LocalDriver` 与 `RemoteDriver`，防止双端出现两套状态机语义。
2. **DSH 宿主高频破坏性更新风险**：通过 `HostContractError` 严格区分“可选服务未安装”与“接口契约破坏”，确保破坏性更新秒级定位；独立后端本身零依赖 DSH/Cordis，天然免疫宿主变动。
3. **IO 反推演进对既有预设与历史重跑的兼容风险**：语义优先写入 `label`/`hint`、克制改稳定 `name`，`.schema.json` 支持按 `bind` 兜底对齐；`/object_info` 增强保持纯同步后处理。
4. **跨系统文件传输与预签名地址可达性**：Nginx 单端口代理 `/storage/*` 至 MinIO，预签名 URL 统一签发为外部可达网关地址（而非容器内部 `minio:9000`），规避 Windows ↔ WSL2 / 局域网跨域与多端口放行问题。
5. **模型侧写素材库安全与上下文膨胀**：素材写入复用白名单、magic bytes、16 MB 与授权根校验；契约说明、枚举与速查文档均按需分层返回，控制上下文预算。
