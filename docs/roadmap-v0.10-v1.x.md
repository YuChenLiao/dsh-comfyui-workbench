# `dsh-comfyui-workbench` 后续演进产品企划书（v0.10 → v1.x）

> 修订日期：2026-12-13
> 当前基线：**`v0.10.2`（已正式发布**；阶段 A 全部能力已在 `v0.10.1` 交付，并在 `v0.10.2` 完成 DSH `0.2.x` / `0.3.x` 双代际物理隔离、`0.3.0-rc.1` PTC Schema 兼容、React 19.3 工具链、手动中断精准识别、`notifyMode` 静默收图与跨平台 CI 收口）
> 历史版本：上一代路线图已归档至 [docs/archive/roadmap-v0.9-v1.x.md](archive/roadmap-v0.9-v1.x.md)  
> 演进节奏策略：下一大版本 **`v0.11.0` 合并一版交付双破圈（`packages/mcp` → npm 包 `comfyui-workbench-mcp` + 托管云无卡双层接入）**，随后按 **`v0.12.x`** 推进高阶体验深化；本仓库继续维持**轻量化 Monorepo（根发布壳与 `@cwb/core` 零外部运行时依赖；`packages/mcp` 独立引入官方 `@modelcontextprotocol/sdk` 互不污染）**，而可选重型后端 **`comfyui-workbench-server`** 作为**完全独立的外部仓库**解耦演进。

---

## 一、企划背景与现状评估

### 1.1 当前基线（`v0.9.0` → `v0.10.2` 已交付能力）

截至 `v0.10.2`，`dsh-comfyui-workbench` 已在**架构底座、人机协作体验、跨代宿主兼容与工程质量**四个维度全部收口：

- **轻量化 Monorepo 与彻底去宿主化的核心契约**：
  - 切分为纯 Node 核心引擎 `@cwb/core`（`packages/core`，仅依赖 `node:*`）与 DSH 适配壳 `@cwb/dsh`（`packages/dsh`）；根发布壳与 npm 单包 `dsh-plugin-comfyui-workbench` 均保持 `dependencies: {}`。
  - 全部 14 个核心工具已剥离 DSH 专属 `output.render` / `ToolBlock` / `exec.agent` 痕迹，只声明宿主无关的 `parameters` / `outputSchema` 并返回纯结构化 JSON；`WorkbenchDriver` 已定型 `DriverMode ('local' | 'remote' | 'cloud')` 与 `DriverCapabilities` 能力矩阵。
- **DSH `0.2.x` / `0.3.x` 物理隔离与防腐门禁**：
  - 在 `packages/dsh/src/host/compat/` 与 `client/host/compat/` 拆分 `v02.ts` / `v03.ts`，物理隔离 5 处宿主代际分叉，新增 `normalizeJsonSchemaForV03()` 无侵入兼容 DSH `0.3.0-rc.1` PTC 严格 JSON Schema；依赖升级对齐 React 19.3 运行时，声明 `engines.dsh: ">=0.2.2-rc.5 <0.4.0"`。
  - 配齐 `HostContractError` 显式告警、[scripts/arch-boundaries.mjs](../scripts/arch-boundaries.mjs) 12 域 DAG、写路由扫描、ESLint 单文件 500 行软警告 / 800 行硬红线，以及 Linux / Windows + Node 22 全绿 CI。
- **人机协作画图与冷启动闭环（阶段 A 全量落地）**：
  - **工作流级可反写 Skill 与必读门禁**：`<id>.skill.md`（16 KB 上限、原子写、`expectSkillHash` 乐观锁）、跨 bundle `SkillReadGate`（支持 `ackSkillHash` 自证与 `contextEpoch` 压缩代次失效）、`comfyui_workflow` `section` 按需加载与面板 Markdown 编辑区。
  - **`.cwb.zip` 整包分享（`cwb-workflow-bundle/v1`）**：纯零依赖 ZIP 下沉至 [foundation/zip.ts](../packages/core/src/foundation/zip.ts)，支持自动脱敏导出与两阶段导入（`?preview=1` 预检 + `modelMap` 缺失模型一键替身映射）。
  - **三模式 `MaskEditor`**：[mask-canvas.ts](../packages/dsh/src/components/panel-gallery/client/mask-canvas.ts) 支撑灯箱红笔圈选标注（双产物直连 DSH 原生附件与输入框）、黑白蒙版与 4 档比例空白草图。
  - **冷启动打平**：`bootstrapWorkflows` 同步支持 Checkpoint 与 UNET/Diffusion 自适应生成、只读端口发现 `POST /service/discover`（`:8188`/`:8000` 与常见安装目录）、动作化 `DoctorModal` 与自动收起的首启 3 步卡片 [OnboardingStrip.tsx](../packages/dsh/src/components/panel-workflow/client/OnboardingStrip.tsx)（已预留托管云入口位）。
- **健壮执行链路、统一素材中心与开源分发**：
  - IO 反推引擎 v2 + `/object_info` 30s 缓存热刷新 + `.schema.json` 持久化；支持手动中断精确识别（`execution_interrupted`）、`notifyMode` 后台静默收图（默认 `off`）与 `watcher-pool.ts` 统一盯守；Cordis entry 收口为 12 条 / 13 组件。
  - 统一素材中心（个人可写库 + 外观图鉴 7,539 词条 / 246 组合卡 + 衣装 + 姿势 + 角色设定板 + 99,372 条 Danbooru 标签）；中英 README 5× 演示动图、全套面板截图、QQ 交流群入口与双包 npm 发布流水线已上线。

### 1.2 当前阶段痛点与架构接缝（`v0.11.0` 要打穿的问题）

进入双破圈阶段前，对着 `v0.10.2` 源码核查出 **3 个真实架构接缝**（外加 1 处顺带修复的 UI 隐患）：

1. **无宿主独立装配尚未抽离（阻塞 `packages/mcp` 薄壳化）**：
   - 虽然 [packages/core/src/tools/index.ts](../packages/core/src/tools/index.ts) 已提供 `createCoreTools`，但组装 `ComfyClient`、`ComfySupervisor`、`AssetIndex`、`MaterialRegistry`、`LocalDriver` 与配置读取的逻辑仍留在 `packages/dsh/src/runtime.ts`。需要抽离纯 Node 装配工厂 `createStandaloneRuntime`，避免 `packages/mcp` 重复复制初始化代码。
   - 外部 MCP 宿主（Claude Code / Cursor / Codex / AGY 等）没有 DSH 面板，需要补充无 UI 环境自检/发现/建模板工具 **`comfyui_doctor`** 补齐冷启动闭环。
2. **执行工具与裸 `ComfyClient` 仍有硬耦合（阻塞 RunningHub 等非原生协议云）**：
   - `createCoreTools` 中 `runBatchTool` / `rerunTool` 仍挂在 `if (options.client !== undefined)` 门控下，且 `run.ts` / `run-batch.ts` / `rerun.ts` 直接调用 `deps.client`。
   - 托管云天然分两类：**原生兼容协议云**（Comfy Cloud 官方云、仙宫云 / AutoDL / RunPod 等反代镜像）靠增强 `ComfyClient` 即可吃全套现有链路；**节点覆写型云**（RunningHub）必须走 `WorkbenchDriver.runs` 契约，解耦工具层对裸 `ComfyClient` 的硬依赖。
3. **生态与算力边界尚未打开**：
   - 外部 MCP 生态与无本地 GPU 用户仍无法直接上手；同时 DSH 面板尚未按 `DriverCapabilities` 动态裁切非本机能力（且 [OnboardingStrip.tsx](../packages/dsh/src/components/panel-workflow/client/OnboardingStrip.tsx#L35-L40) 第 35 行早退 `return null` 位于 `useState` 之前，存在 React Hooks 顺序风险，激活托管云入口时须一并修复）。

---

## 二、总体目标与产品原则

### 2.1 演进目标与战略优先级

1. **双破圈合流交付（`v0.11.0` 合并一版）**：一次性打通 **`packages/mcp`（npm 包 `comfyui-workbench-mcp`，复用 `@modelcontextprotocol/sdk`）** 与 **托管云双层接入（Comfy Cloud 原生协议 + RunningHub `CloudDriver`）**，让「任意 MCP 宿主 + 零本地显卡」成为完整可用组合；
2. **高阶体验深化（`v0.12.x`）**：补齐模型哈希元数据抽屉、缺节点包名引导 + Dry-Run + OOM 降级、X/Y Grid 挑图与原图坐标叠回对比；
3. **跨环境重型后端（独立仓库 `comfyui-workbench-server`）**：面向 Windows ↔ WSL2 / 团队多机 GPU 的独立可选轨道，与轻量插件主线彻底解耦。

### 2.2 设计红线

1. **不做手动调参/生图表单**：繁琐的工作流选型与参数调节交给模型对话，需要纯手动操作时直接回 ComfyUI 原生界面。
2. **不重复造宿主原生能力**：充分复用 DSH 宿主自带的对话附件、粘图/拖图与输入框能力，绝不在输入框上方叠床架屋。
3. **不越界内置模型专属生图教程**：插件提供工作流级 Skill 容器与防失忆门禁，不硬编码强绑定特定模型的生图技法。
4. **不侵入宿主全局布局**：客户端严格走官方 `slots` / `deliverables` 体系，不注入全局覆盖型 CSS 或篡改消息树 DOM。
5. **依赖隔离与本地零破坏**：根发布壳与 `@cwb/core` 的 `dependencies` 永远保持为空；`packages/mcp` 引入 `@modelcontextprotocol/sdk` 严格限定在 `packages/mcp` 子包内，绝不反向渗透根包与 `@cwb/core`；`LocalDriver` 保持默认模式，云端与远端模式仅在显式配置时启用。
6. **进程安全与凭证安全优先**：本地模式沿用 `idleShutdownMs: 0` 与“只管理自己拉起的进程”；云端 `apiKey` 严禁落进日志、`GET /config` 明文回传、sidecar 或 `.cwb.zip` 整包，`/view` 遇 `302` 跨域重定向必须自动剥离鉴权头防泄漏给 CDN/对象存储。
7. **宿主隔离与显式报错优先**：所有 DSH API 经由双向适配层中转，依赖契约破坏必须抛出结构化 `HostContractError`，严禁静默吞错。
8. **上下文预算与写入安全**：列表/详情严格分层暴露，工作流 Skill / 整包 / 个人素材写入全部执行体积上限、路径穿越防护、白名单校验、敏感字段脱敏与原子写盘。

---

## 三、分阶段产品规划

### 已完成基线回顾（`v0.9.0` → `v0.10.2`）

- **`v0.9.0`**：双向宿主防腐层与架构门禁、对话流原生出图卡片与 `/ws` 潜空间预览、迷你状态点、`deliverables/presented`、`Doctor` 自检、统一素材中心。
- **`v0.10.0`**：真机 P0 边界收口、显式 `HostContractError`、IO 反推引擎 v2 与 `.schema.json`、素材契约暴露与受控写入、轻量化 Monorepo（`@cwb/core` + `@cwb/dsh`）与 `WorkbenchDriver`、取消转后台与 `output_timeout` 加固、中英 README 首屏重构（5× 动图 + 全套截图）与双包 npm 流水线。
- **`v0.10.1`（阶段 A 完成）**：`@cwb/core` 工具契约彻底去 DSH 化与 `DriverCapabilities`、工作流级可反写 `<id>.skill.md` + `SkillReadGate`（含 `ackSkillHash`/`contextEpoch`）、`foundation/zip.ts` 下沉与 `.cwb.zip` 整包脱敏/替身映射、三模式 `MaskEditor`（红笔圈选双产物/蒙版/空白草图）、冷启动打平（UNET bootstrap + `discover` + 动作化 `Doctor` + `OnboardingStrip`）及跨平台 Linux/Node 22 CI 修复。
- **`v0.10.2`**：DSH `0.2.x` / `0.3.x` 物理隔离适配与 `0.3.0-rc.1` PTC 严格 JSON Schema 兼容、React 19.3 对齐、手动中断精准识别（`execution_interrupted`）、`notifyMode` 后台静默收图 + `watcher-pool.ts`、精简移除独立 `tool.sync-wait`（12 entry / 13 组件）。

---

### 阶段 B：`v0.11.0` — 双破圈合并版本：`comfyui-workbench-mcp` + 无卡托管云接入

目标：**一版同时打开「多 Harness MCP 生态」与「无本地显卡云端算力」两大增长面，实现 `任意 MCP 宿主 / DSH` × `本机 ComfyUI / Comfy Cloud / 云 GPU 镜像 / RunningHub` 全排列组合可用。**

#### B0：`@cwb/core` 独立装配与 `DriverRuns` 解耦前置

修改锚点：[packages/core/src/tools/index.ts](../packages/core/src/tools/index.ts)、新增 `packages/core/src/tools/doctor-tool.ts`、新增 `packages/core/src/driver/standalone.ts`、[driver/types.ts](../packages/core/src/driver/types.ts)、[foundation/config.ts](../packages/core/src/foundation/config.ts)、`run.ts` / `run-batch.ts` / `rerun.ts`

1. **纯 Node 独立装配工厂 `createStandaloneRuntime(options)`**：
   - 支持合并默认配置、配置文件（`~/.dsh-comfyui-workbench/config.json`，与 DSH 插件无缝共享工作流/素材/索引）与环境变量（`COMFYUI_BASE_URL`、`CWB_MODE`、`CWB_CLOUD_PROVIDER`、`CWB_CLOUD_ENDPOINT`、`CWB_CLOUD_API_KEY` 等）；
   - 一步装配 `ComfyClient` / `Supervisor` / `AssetIndex` / `MaterialRegistry`（自动挂载随包 `data/` 全部子库与本地个人库）/ `WorkbenchDriver`（按 `mode` 路由 `LocalDriver` 或 `CloudDriver`）/ `SkillReadGate` 与 `dispose()` 优雅回收。
2. **新增无 UI 冷启动工具 `comfyui_doctor`**：
   - 并入 `createCoreTools`，支持 `action: 'check' | 'discover' | 'bootstrap'`：
     - `check`：返回 `runDoctor` 结构化报告（含当前 `mode`、`provider`、`capabilities` 与脱敏后的连通态）；
     - `discover`：本机模式探测 `:8188`/`:8000` 与安装路径（云端模式诚实返回不支持）；
     - `bootstrap`：按本机 Checkpoint / UNET 自动生成最小可用模板与基础 `.skill.md`。
3. **工具层解除对裸 `ComfyClient` 的硬耦合**：
   - `DriverRuns` 补齐云端驱动所需的轮询/结果拉取与取消边界（`poll` / `wait` / `collect` 或统一由 `driver.runs.submit` 承接同步等待与产物落盘）；
   - `run.ts` / `run-batch.ts` / `rerun.ts` 在 `driver.mode === 'cloud' && !driver.capabilities.objectInfo` 时统一走 `driver.runs` 抽象路径，移除 `createCoreTools` 里 `if (options.client !== undefined)` 对 `runBatchTool` / `rerunTool` 的硬门控。

#### B1：`packages/mcp` 多 Harness 适配薄壳（npm 包 `comfyui-workbench-mcp`）

新增目录：`packages/mcp/`、`scripts/prepare-mcp-npm.mjs`、`.github/workflows/publish-mcp.yml`；更新 [scripts/arch-boundaries.mjs](../scripts/arch-boundaries.mjs)

1. **包架构与依赖边界**：
   - 在 Monorepo 新增 `packages/mcp`（发布包名 **`comfyui-workbench-mcp`**，提供 `bin` 入口支持 `npx -y comfyui-workbench-mcp` 零安装启动）；
   - 直接复用官方 **`@modelcontextprotocol/sdk`**（严格隔离在 `packages/mcp/package.json` 的 `dependencies` 中；构建/打包脚本与 `arch-boundaries.mjs` 锁死 `packages/mcp` 仅依赖 `@cwb/core` 与 `@modelcontextprotocol/sdk`，严禁反向依赖 `@cwb/dsh`，且不向根包和 `@cwb/core` 注入任何依赖）；
   - 随包内联 `@cwb/core` 并携带只读 `data/` 元数据与 `samples/`，确保单包开箱即用。
2. **双传输模式与安全护栏**：
   - **`stdio` 模式（默认）**：stdout 严格保留给 MCP JSON-RPC 帧，所有日志强制走 `stderr`（严禁污染 stdout 破坏握手）；支持 Claude Code / Cursor / Codex / Antigravity / VS Code / Cline / Goose 一行命令拉起；
   - **`Streamable HTTP` 模式（`--transport http --host 127.0.0.1 --port 3188`）**：支持可选 `--token` / `CWB_MCP_TOKEN` Bearer 鉴权与 `Origin` 校验，默认仅监听回环地址，防止暴露未鉴权局域网端口。
3. **MCP Tools / Resources / Progress 全映射**：
   - **Tools**：将 `createCoreTools` 全部工具 1:1 注册至 `McpServer`，原样透传 JSON Schema `parameters` 与 `outputSchema`，返回标准 `{ content: [{ type: 'text', text: JSON.stringify(val) }], structuredContent: val }`；提供可选 `--image-preview` 开关（面向支持图片块的宿主按需附带压缩预览 `image` 块，默认仅返回原图路径与原始尺寸以保清晰度与上下文预算）；
   - **Progress & Cancellation**：将工具 `exec.onProgress` 桥接至 MCP `notifications/progress`（携带调用方 `progressToken`），将 MCP 请求取消信号透传至 `exec.signal`；
   - **Skill 门禁会话隔离**：按 MCP 传输会话 ID（`stdio` 单进程稳定 ID / HTTP `mcp-session-id`）驱动 `SkillReadGate`；
   - **Resources**：暴露 `cwb://skill/workbench`（通用操作规程）与 `cwb://workflow/{id}/skill`（各工作流伴生 Skill），便于支持 `@resource` 的宿主主动加载。
4. **多平台分发清单与发布流水线**：
   - 提供开箱即用的多平台配置与插件清单：`.antigravity-plugin` / `.claude-plugin` / `.cursor-plugin` + 统一 `SKILL.md` + VS Code `mcp.json` / Codex `config.toml` 示例；
   - 新增 `scripts/prepare-mcp-npm.mjs`、`npm run mcp:pack` 与 `.github/workflows/publish-mcp.yml`（沿用 OIDC Trusted Publishing + 独立临时目录安装验证 + `bin` 冒烟测试）。

#### B2：托管 ComfyUI 云服务商双层适配（无卡 / 低配机破圈）

修改锚点：[foundation/config.ts](../packages/core/src/foundation/config.ts)、新增 `packages/core/src/foundation/cloud-store.ts`、[comfy/client.ts](../packages/core/src/comfy/client.ts)、新增 `packages/core/src/driver/cloud-comfy.ts`、新增 `packages/core/src/driver/cloud-runninghub.ts`、[driver/index.ts](../packages/core/src/driver/index.ts)

1. **统一云端配置与多档案存储（`Settings.cloud` + `cloud-profiles.json`）**：
   - 新增 `packages/core/src/foundation/cloud-store.ts` 管理 `~/.dsh-comfyui-workbench/cloud-profiles.json`（原子写、POSIX `0o600` 权限，**DSH 与 `comfyui-workbench-mcp` 天然共享**），支持保存多套云端档案（`CloudProfile[]`）与 `activeProfileId: string | null`（`null` 表示本机 ComfyUI，支持免重启热切换，MCP 另支持 `--cloud-profile <id>`）：
     - `provider`: `'comfy-cloud' | 'runninghub' | 'custom-comfy'`
     - `endpoint`: 云端根地址（仅允许 `https://`，本机调试回环除外）
     - `apiKey` / `apiKeyEnv`: 密钥支持直接填写（接口/日志/`GET /config`/`Doctor`/sidecar/`.cwb.zip` 强制脱敏为 `hasApiKey` + 尾号，绝不回传明文，编辑留空保留旧值）或引用环境变量名（推荐，不落明文）
     - `apiPrefix` / `authHeader` / `authScheme` / `wsTokenParam`: 原生协议参数（如 Comfy Cloud 的 `"/api"`、`X-API-Key`、`token`）
     - `runninghub`: `{ defaultAppId?: string; pollIntervalMs?: number }`（RunningHub 专属可选配置）
2. **第一层：原生 API 协议兼容（优先覆盖 Comfy Cloud 官方云 + 仙宫云 / AutoDL / RunPod 等反代镜像）**：
   - 增强 [comfy/client.ts](../packages/core/src/comfy/client.ts)：
     - 统一请求路径拼接 `apiPrefix`（`baseUrl + apiPrefix + path`）；
     - 统一注入鉴权头，WebSocket 建连按 `wsTokenParam` 拼接鉴权参数（打日志时自动脱敏 query token）；
     - **`/view` 跨域 302 安全重定向**：改用 `redirect: 'manual'`，遇 `301/302/303/307/308` 跨 origin 跳转时**自动剥离 `Authorization` / `X-API-Key` / 自定义鉴权头**再拉取对象存储文件，杜绝密钥泄漏；
     - 补齐 `/history_v2` 与 `/api/jobs` 状态查询兜底，兼容官方云任务接口差异。
   - `createCloudComfyDriver` 封装上述 `ComfyClient`（`capabilities`: `localService: false`，其余均 `true`），零重构复用全部现有工作流反推、批量、重跑、进度与潜空间预览。
3. **第二层：节点覆写型 `CloudDriver`（RunningHub）**：
   - 实现 `packages/core/src/driver/cloud-runninghub.ts` 接入 `WorkbenchDriver`：
     - `capabilities` 诚实声明：`{ graphEdit: false, localService: false, wsPreview: false, workflowBundle: false, objectInfo: false }`；
     - 复用工作流元数据（如 `.meta.json` 关联的 `cloudWorkflowId` / `appId`）与既有 `IOSlot.bind`（`"<nodeId>.inputs.<fieldName>"`，含 1:N 数组），自动映射为 RunningHub 的 `nodeInfoList: [{ nodeId, fieldName, fieldValue }]`；
     - 打通输入图/蒙版云端上传、任务提交、状态轮询与取消、产物下载至本地 `outputDir` 并补齐标准 sidecar + 写入本地资产索引（保证相册浏览与 `comfyui_rerun` 体验一致）。
4. **`createWorkbenchDriver` 激活 `mode: 'cloud'`**：
   - 在 [driver/index.ts](../packages/core/src/driver/index.ts) 按 `settings.cloud.provider` 路由至原生云驱动或 RunningHub 驱动；缺 `endpoint`/`apiKey` 时给出明确可执行报错。

#### B3：独立「云端配置」面板、多档案热切换与全工作台 `capabilities` 自适应

修改锚点：[components-manifest.ts](../packages/dsh/src/components-manifest.ts)、新增 `packages/dsh/src/entries/cloud.ts`、新增 `packages/dsh/src/components/panel-cloud/`（`server/routes.ts`、`client/CloudPanel.tsx`、`client/CloudProfileModal.tsx`、`client/styles.css`）、[Workbench.tsx](../packages/dsh/src/client/components/Workbench.tsx)、[config-api.ts](../packages/dsh/src/components/panel-workflow/server/config-api.ts)、[OnboardingStrip.tsx](../packages/dsh/src/components/panel-workflow/client/OnboardingStrip.tsx)、`ServiceStrip.tsx`、`WorkflowRow.tsx`、`Terminal.tsx`、`ComposerStatusDot.tsx`

1. **新增独立顶层面板「云端配置」（`panel.cloud`，顶层页签 5 → 6，Cordis entry 12 → 13）**：
   - 接入 [components-manifest.ts](../packages/dsh/src/components-manifest.ts) SSOT、独立 `entries/cloud.ts` 与 `prepare-dsh-npm.mjs`，支持 `disabledComponents: ['panel.cloud']` 独立关闭；
   - 服务端路由（全部登记进 `route-def.ts`）：`GET/POST /cloud/profiles`、`DELETE /cloud/profiles/{id}`（删当前活跃档案自动回切本机）、`POST /cloud/active`（免重启热切换 `LocalDriver` ↔ `CloudComfyDriver` ↔ `RunningHubDriver` 并清缓存）、`POST /cloud/test`（支持直接测未保存草稿连通并返回脱敏延迟与状态）；
   - 前端 `CloudPanel` + `CloudProfileModal`：顶部「当前算力横幅 + 一键切回本机 + `DriverCapabilities` 能力徽章条」、多档案卡片列表（启用/测连/编辑/复制/内联确认删除）、Provider 快捷预设模板（Comfy Cloud / RunningHub / 自定义云 GPU 镜像）与「直接填写 / 环境变量引用」双密钥录入模式。
2. **全工作台联动与 `capabilities` 自适应**：
   - `GET /config` 透出 `mode`、`capabilities` 与 `activeCloud: { id, name, provider } | null`（严禁明文密钥）；
   - 修复 [OnboardingStrip.tsx](../packages/dsh/src/components/panel-workflow/client/OnboardingStrip.tsx#L35-L40) 早退 `return null` 位于 `useState` 之前的 Hooks 顺序问题，并将「托管云 / 远程」Tab 激活为直跳「云端配置」面板的分流入口；
   - `ServiceStrip` 与对话左下角 `ComposerStatusDot` 在云端态醒目展示 `☁️ <档案名>`；`Terminal` 在 `localService: false` 时展示清晰云端模式提示；`WorkflowRow` 按 `capabilities` 置灰不支持项并在 RunningHub 态露出云端 `webappId`/`workflowId` 绑定栏。
3. **测试与门禁矩阵**：
   - 新增 `tests/mcp-protocol.test.mjs`、`tests/cloud-comfy.test.mjs`（必测 `/view` 302 跨域剥离鉴权头）、`tests/cloud-runninghub.test.mjs` 与 `tests/cloud-store.test.mjs`（原子写、HTTPS 校验、密钥脱敏、删活跃回切本机）；
   - 扩充 `tests/driver-contract.test.mjs`、`tests/render.mjs`、`tests/api.test.mjs`、`tests/arch.mjs`（纳入 `packages/mcp` 边界）与 `tests/arch-write-routes.mjs`，跑通 `npm run check`、`npm run core:pack`、`npm run dsh:pack` 与 `npm run mcp:pack`。

---

### 阶段 C：`v0.12.x` — 高阶体验深化与远期扩展

1. **C1 模型元数据自动补全与只读抽屉**：按本地/远端模型 SHA-256 哈希按需抓取 Civitai / Hugging Face 元数据缓存，工作流面板提供只读“本机模型与 LoRA”抽屉；自动回填 `.cwb.zip` 整包 `manifest.json` 预留的 `sha256` / `sourceUrl` 字段。
2. **C2 工作流“缺节点包名引导 → 低分辨率 Dry-Run → OOM 异常降级”闭环**：对接 ComfyUI-Manager 注册表，自动识别缺失节点对应的包名与安装指引（同时回填整包 `managerPackage`）；在整包导入与首启生成后支持 1–2 步低分辨率 `Dry-Run` 冒烟验证，并在纯黑图 / OOM 时提供降参重试策略。
3. **C3 批量挑图与局部重绘深化**：X/Y Grid 网格对比视图、星标（收藏/淘汰）挑图与批量清理；基于 `v0.10.1` 确立的 `AnnotationRegion` 归一化坐标，实现局部重绘产物的原图坐标叠回滑动对比（创作配方跨会话沉淀已由 `<id>.skill.md` + `presets` + 个人素材库自然承接，不另造独立记忆模块）。
4. **C4 远期扩展**：ComfyUI 原生 Lazy Execution / Switch 条件槽位识别、`VarType` 扩展 `video`/`audio` 输入、多计算节点按工作流标签/底模自动路由，以及与 DSH 本地推理插件（如 Strata）的显存协同；按需基于 `@cwb/core` 扩展 OpenCode / Pi / OpenClaw ~150 行原生薄壳。

---

### 独立可选轨道：`comfyui-workbench-server`（独立仓库、与插件主线彻底解耦）

定位：面向 **Windows DSH ↔ WSL2 / 远程 Linux GPU / 小团队多机共享** 的可选重型后端仓库（绝不放进插件 Monorepo，避免 NestJS / Prisma / Redis / Docker 重依赖污染轻量插件安装与 CI），零 DSH / Cordis 依赖，与插件侧通过稳定 OpenAPI/SSE v1 契约及 `WorkbenchDriver`（`RemoteDriver`）解耦。

#### 技术栈
- **服务框架**：NestJS（TypeScript）+ Zod / `class-validator` + Pino（结构化日志 + `traceId`）
- **数据库**：PostgreSQL + Prisma（或 Drizzle）
- **队列与缓存**：Redis + BullMQ（显存/并发控制、Pub/Sub 实时推流、滑动窗口限流、热点缓存）
- **对象存储**：MinIO（S3 兼容，SHA-256 秒传去重、预签名直传/直读、异步 WebP 缩略图）
- **网关与部署**：Nginx 单端口聚合（默认 `:8090`，`/v1/*` API + SSE 关闭缓冲透传 + `/storage/*` 代理 MinIO）+ Docker Compose 双 Profile（默认连宿主机/WSL2 `:8188`；可选 `--profile comfy-gpu` 拉起云端 NVIDIA ComfyUI 容器）+ `setup.sh` 一键引导脚本。

#### 6 大领域模块（天然兼容 `v0.10.1+` 契约）
1. **`auth`**：`users` / `api_keys`（`cw_live_*` 仅存 Hash、Scope、吊销），预留 JWT Access+Refresh 与 RBAC，Redis 滑动窗口限流。
2. **`workflows`**：`workflows` / `workflow_presets`，接管 `.meta.json` / `.schema.json` / `skill_md` + `skill_hash` 与 `.cwb.zip` 整包导入导出，用数据库 `version` + `content_hash` 乐观锁替代本地 `expectHash`（冲突返回 `409 Conflict`）。
3. **`runs`**：`run_batches` / `runs`，BullMQ 按节点并发度控流、`Idempotency-Key` 幂等、严格状态机 `QUEUED → DISPATCHED → RUNNING → SUCCEEDED / FAILED / CANCELED`、入参快照落库替代 sidecar；Worker 消费 ComfyUI WS → Redis Pub/Sub → NestJS SSE。
4. **`assets` & `materials`**：`assets` / `asset_tags`（MinIO `object_key` / `thumb_key` / `sha256`、软删 `deleted_at` + Cron 清理、复合索引）；`materials` / `danbooru_tags`（PostgreSQL `pg_trgm` GIN 索引 + Redis 缓存）。
5. **`nodes` + 可选 `comfy-supervisor`**：`compute_nodes` 维护 `/system_stats` 心跳、VRAM 水位与模型/节点快照；宿主机侧可选跑轻量 `comfy-supervisor` 承接远程启停、空闲释放显存与实时日志流。
6. **`ops`**：`/v1/health/live` & `/v1/health/ready`、优雅停机（`SIGTERM` 停止领新任务，等待当前产物落盘完成）。

#### 独立后端里程碑
- **M1（底座与契约）**：基于定型的 `WorkbenchDriver` 生成 OpenAPI/SSE v1 契约；搭建独立仓库骨架、DB Schema、Docker Compose + Nginx 单端口代理与 `setup.sh`。
- **M2（核心执行闭环）**：跑通 `auth` + `workflows`（含 `skill_md` 与乐观锁）+ `runs`（BullMQ + MinIO + SSE 进度/预览）+ 插件侧 `RemoteDriver`，完成 Windows DSH → WSL2 后端 → WSL2 ComfyUI 真机出图闭环。
- **M3（迁移、托管与压测）**：提供本地旧 `.meta.json` / `.skill.md` / 资产 / 素材库导入 PG+MinIO 的 CLI，补齐可选 `comfy-supervisor` 与并发压测调优。

---

## 四、总览里程碑与验收标准

| 阶段 | 状态 | 核心交付物 | 关键验收指标 |
| --- | --- | --- | --- |
| **`v0.9.0` → `v0.10.0`** | ✅ 已发布 | 双向防腐层 + `HostContractError`、对话卡片与潜空间预览、统一素材中心、P0 边界收口、IO 反推 v2、轻量化 Monorepo + `WorkbenchDriver`（`LocalDriver`）、取消转后台与 `output_timeout`、README 首屏重构（5× 动图 + 全套 WebP）与双包 npm 流水线 | `dsh plugin add dsh-plugin-comfyui-workbench` 零依赖开箱即用；架构与写路由门禁全绿 |
| **`v0.10.1` → `v0.10.2`（阶段 A）** | ✅ 已发布 | `@cwb/core` 工具契约去 DSH 化与 `DriverCapabilities`、工作流 `<id>.skill.md` + `SkillReadGate`、`.cwb.zip` 整包脱敏/替身映射、三模式 `MaskEditor`、冷启动打平（UNET bootstrap/`discover`/动作化 `Doctor`/`OnboardingStrip`）、DSH `0.2.x`/`0.3.x` 物理隔离与 PTC 兼容、React 19.3、`execution_interrupted`、`notifyMode` 静默收图与跨平台 CI | 阶段 A 指标全达标；DSH `0.2.2-rc.5` 与 `0.3.0-rc.1` 双代际兼容；Linux/Windows + Node 22 CI 全绿 |
| **`v0.11.0`（阶段 B，合并一版）** | 🎯 下一版本 | **`packages/mcp`（npm 包 `comfyui-workbench-mcp`，基于 `@modelcontextprotocol/sdk`）**：`createStandaloneRuntime`、`comfyui_doctor`、`stdio` + Streamable HTTP、MCP Tools/Resources/Progress、多平台清单与 `publish-mcp.yml`；**托管云双层接入与独立「云端配置」面板**：`cloud-profiles.json` 多档案免重启热切换、`ComfyClient` 原生云协议（`apiPrefix`/鉴权/302 剥头/`/history_v2`）、RunningHub `CloudDriver`、新增 `panel.cloud` 顶层面板（5 → 6 页签）与全工作台 `capabilities` 自适应（含 `OnboardingStrip` 跳转与修 Hooks） | `npx -y comfyui-workbench-mcp` 在 Claude Code / Cursor / Codex / AGY 零改造跑通（自动共享云端档案、Skill 门禁与素材库）；根包与 `@cwb/core` 仍保持 `dependencies: {}`；`/view` 302 跨域与全部 HTTP 接口零密钥泄漏；「云端配置」面板支持多档案测连与免重启热切本机/云端，无本地 GPU 机器可通过 Comfy Cloud / RunningHub 完成端到端出图 |
| **`v0.12.x`（阶段 C）** | 📋 体验深化 | C1 模型哈希元数据抽屉 + C2 缺节点包名引导/低分辨率 Dry-Run/OOM 降级 + C3 X/Y Grid/星标挑图/`AnnotationRegion` 原图坐标叠回对比 + C4 Lazy/音视频输入/多节点路由 | 整包自动显示缺模型下载页与缺节点包名；导入后支持 1 步 Dry-Run 冒烟；批量挑图与局部重绘叠回对比成型 |
| **Server M1–M3** | 🔧 独立可选轨道 | 独立仓库 `comfyui-workbench-server`（NestJS + PG + Redis/BullMQ + MinIO + Nginx 单端口 Docker Compose）+ `RemoteDriver` + 迁移 CLI + `comfy-supervisor` | Windows DSH 单端口直连 WSL2/远程 GPU 后端完成出图、SSE 预览与 MinIO 存储；不污染插件仓库依赖，本地模式零回归 |

---

## 五、风险与应对

1. **MCP SDK 依赖向核心与 DSH 根包泄漏**：严格把 `@modelcontextprotocol/sdk` 锁定在 `packages/mcp/package.json`，在 `scripts/arch-boundaries.mjs`、`scripts/prepare-core-npm.mjs`、`scripts/prepare-dsh-npm.mjs` 保持零外部依赖断言；`stdio` 模式下禁止任何 `console.log` 写 stdout 破坏 JSON-RPC 协议帧。
2. **托管云凭证（API Key）泄漏风险**：强制要求 `apiKey` 在日志、异常文本、`GET /config`、sidecar、`.cwb.zip` 中脱敏或省略；`ComfyClient.view()` 显式采用 `redirect: 'manual'` 并在跨域 302 跳转时剥离全部鉴权头，防止将云平台密钥转发给第三方对象存储 CDN。
3. **多驱动（Local / Cloud / Remote）能力差异导致 UI 与工具分叉**：全面基于 `DriverCapabilities` 驱动面板置灰与工具降级文案，并用统一契约单测同时覆盖 `LocalDriver`、原生云驱动与 RunningHub `CloudDriver`。
4. **RunningHub 等第三方云平台接口变动风险**：将 RunningHub 传输、错误码映射与 `nodeInfoList` 翻译隔离在独立模块 `cloud-runninghub.ts`，协议字段变动不影响 `@cwb/core` 通用工作流与执行状态机。
5. **DSH 宿主高频破坏性更新风险**：继续依托 `v02.ts`/`v03.ts` 物理隔离与 `HostContractError` 显式报错；随着 `comfyui-workbench-mcp` 上线，项目核心价值进一步跨越多 Harness 生态，彻底降低对单一宿主的依赖。
