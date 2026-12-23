# 轻量化 Monorepo 架构全景（v0.11）

> 本文为 `dsh-comfyui-workbench` 的架构单一事实来源（SSOT），涵盖四包划分、模块依赖 DAG、DSH 双向防腐层与 `HostContractError`、`WorkbenchDriver` 本地/双云端驱动边界、零依赖打包流水线以及独立 MCP 适配壳 `comfyui-workbench-mcp`。

---

## 一、轻量化 Monorepo 包划分与设计原则

自 `v0.10` 切分轻量化 Monorepo 并在 `v0.11` 交付独立 MCP 适配壳以来，仓库采用四包分工架构，根发布壳、`@cwb/core` 与 `@cwb/dsh` 保持**运行时零外部依赖**：

| 层级 / 包 | 目录 | `private` | `dependencies` | 职责与消费方 |
| --- | --- | --- | --- | --- |
| **发布壳**（`dsh-comfyui-workbench`） | 仓库根 | `false` | `{}` | 保留根 [package.json](../package.json)、16 个子路径 `exports`、`lib/**` 自包含构建产物、`data/**` 只读元数据与 [cordis.patch.yml](../cordis.patch.yml)。老用户 `dsh plugin add github:YuChenLiao/dsh-comfyui-workbench` 100% 零破坏 |
| **核心引擎包**（`@cwb/core` / `agent-comfyui-workbench-core`） | [packages/core](../packages/core) | `true`（staging 发布） | `{}` | 零 DSH / Cordis / React 依赖的纯 Node ESM 库（仅允许 `node:*`）。承载 12 个业务域、`standalone.ts` 独立装配、双层云驱动（`CloudComfyDriver` / `RunningHubDriver`）与宿主无关工具工厂 `createCoreTools`。另导出两个**零 `node:*` 依赖**的浏览器安全子路径：`@cwb/core/foundation/prefs` 与 `@cwb/core/foundation/contract-error` |
| **DSH 宿主适配壳**（`@cwb/dsh` / `dsh-plugin-comfyui-workbench`） | [packages/dsh](../packages/dsh) | `true`（staging 发布） | `{}`（仅 `devDependencies` 引用 `"@cwb/core": "workspace:*"`） | 承载 DSH 双向防腐层（`host/` 与 `client/host/`）、13 条 Cordis entry、HTTP 路由器、6 页签 React 工作台（含独立「云端配置」面板）与对话流槽位组件；构建期由 esbuild 通过 `coreInlinePlugin` 将 `@cwb/core` 全量内联至 `lib/**` |
| **MCP 多宿主适配壳**（`comfyui-workbench-mcp`） | [packages/mcp](../packages/mcp) | `true`（staging 发布） | `{"@modelcontextprotocol/sdk": "^1.32.2"}` | 通过 `createStandaloneRuntime` 复用 `@cwb/core` + 根 `data/`，提供 `stdio`（stderr-safe）与 `Streamable HTTP`（回环 + Bearer + Origin 防护）传输、15 个标准工具（含 `comfyui_doctor`）、Progress 转发与 `cwb://skill/*` Resources，开箱对接 Antigravity / Cursor / Codex / VS Code |

**生态扩展边界（不进本仓重依赖）**：
- **多 Harness 适配壳**：`packages/mcp`（`comfyui-workbench-mcp`）已基于 `createStandaloneRuntime` 复用 `@cwb/core` 与根 `data/`，一次对接 Antigravity / Codex / Cursor / VS Code 等 MCP 宿主；
- **独立重型后端**：可选的 `comfyui-workbench-server`（NestJS + PostgreSQL + Redis/BullMQ + MinIO）作为完全独立的外部仓库演进，通过 REST/SSE 契约对接 `RemoteDriver`，绝不污染轻量插件安装。

---

## 二、装配与运行时拓扑

```mermaid
flowchart LR
    subgraph Host["DSH 宿主环境"]
        HostWeb["Web 宿主服务\n(slots / betterSidebar / layout / locale)"]
        Loader["Cordis Loader\n(13 entries / webServer / tools / skills / sessionProjections)"]
        Agent["对话模型 / Agent\n(tool calls / followup / deliverables)"]
    end

    subgraph Adapter["DSH 双向防腐层 (唯一宿主接触面)"]
        ClientHost["packages/dsh/src/client/host\n(slots / props / runtime / types)"]
        ServerHost["packages/dsh/src/host\n(adapter / session / skill / tool-wrap / workspace)"]
    end

    subgraph WebUI["Web 工作台与对话流 (packages/dsh/src/client)"]
        Workbench["Workbench.tsx\n(6 页签外壳 + 契约告警条)"]
        Slots["ToolRunCard & ComposerStatusDot\n(tool.call.toolview / conversation.input.left)"]
    end

    subgraph DshServer["DSH 服务端运行时 (packages/dsh/src)"]
        CoreEntry["index.ts & runtime.ts\n(共享 Runtime 锚定 resolveHostRoot)"]
        Router["http/router.ts\n(/comfyui-workbench/api)"]
        Entries["13 条组件 entries/*.ts\n(面板后端与工具包装注册)"]
    end

    subgraph CorePkg["@cwb/core 纯 Node 核心 (packages/core/src)"]
        Driver["driver/\n(LocalDriver / CloudComfyDriver / RunningHubDriver / RemoteDriver 预留)"]
        CoreDomains["12 域引擎\n(workflow / comfy / run / assets / materials / tools ...)"]
        Data["data/\n(Danbooru / Atlas / Costumes / Poses / Characters 元数据)"]
    end

    subgraph McpShell["独立 MCP 壳 (packages/mcp)"]
        McpSrv["comfyui-workbench-mcp\n(stdio / Streamable HTTP · 15 工具 + cwb:// 资源)"]
    end

    subgraph Ext["外部服务与本地存储"]
        Comfy["ComfyUI / 云端算力\n(Local / Comfy Cloud / RunningHub)"]
        Disk["本地磁盘\n(outputDir / workflows / uploads / personal / .trash / cloud-profiles.json)"]
        Remote["comfyui-workbench-server\n(未来 RemoteDriver 后端)"]
    end

    HostWeb <--> ClientHost
    ClientHost --> Workbench & Slots
    Workbench & Slots -- "fetch /api/*" --> Router
    Loader -- "ctx / webServer / tools / skills" --> ServerHost
    Agent <-- "ToolExec / followup / deliverables" --> ServerHost
    ServerHost --> CoreEntry & Entries
    Router --> CoreEntry
    Entries --> CoreEntry
    CoreEntry --> Driver --> CoreDomains
    McpSrv --> Driver
    CoreDomains --> Data
    CoreDomains <--> Comfy & Disk
    Driver -. "mode=remote (M2)" .-> Remote
```

---

## 三、`@cwb/core` 内部 12 域单向 DAG

`@cwb/core` 严格禁止任何循环依赖，且分层规则同时写入 [eslint.config.mjs](../eslint.config.mjs)（`workbench/module-boundaries`）与 [tests/arch.mjs](../tests/arch.mjs)（`CORE_ALLOWED`）进行双重守门：

```mermaid
flowchart TD
    foundation["foundation\n(config / paths / prefs / contract-error / skill / logger)"]
    search["search\n(prefix fallback / filler tail)"]
    media["media\n(mime / png-text / constants)"]
    gallery["gallery\n(nsfw verdict)"]

    authz["authz\n(roots / isAuthorized / legacy-paths)"]
    workflow["workflow\n(infer v2 / surface / from-ui / store / variables)"]
    materials["materials\n(registry / personal-store / atlas / crop / zip / tags / 专库)"]
    assets["assets\n(scan / collect / dedupe / thumbs / trash / zip / store)"]
    comfy["comfy\n(client / supervisor / progress / doctor / audit / catalog / errors)"]
    run["run\n(runner / notify / batch-notify / policy / overrides / registry)"]
    driver["driver\n(WorkbenchDriver / Local / CloudComfy / RunningHub)"]
    tools["tools\n(createCoreTools / TOOL_GROUPS / 15 个核心工具)"]

    authz --> foundation
    workflow --> foundation
    materials --> foundation & search
    assets --> foundation & authz & media
    comfy --> foundation & workflow
    run --> foundation & comfy & workflow & media & assets
    driver --> foundation & comfy & workflow & run & materials & authz
    tools --> foundation & comfy & workflow & materials & driver & run & assets & search
```

### 12 域职责速览

| 域 | 核心模块 | 关键约束与对外契约 |
| --- | --- | --- |
| `foundation` | `config.ts` / `contract-error.ts` / `paths.ts` / `data-dir.ts` / `process-state.ts` / `zip.ts` / `workbench.skill.md` | 最底层；`prefs.ts` 与 `contract-error.ts` 保持零 `node:*` 依赖供浏览器端复用；`zip.ts` 为全仓唯一零依赖 ZIP 引擎 |
| `search` | `fallback.ts` | 关键词尾部虚词剥离与前缀回退检索 |
| `media` | `png-text.ts` / `mime.ts` / `constants.ts` | PNG `tEXt`/`zTXt`/`iTXt` 块解析与媒体 MIME 判定 |
| `gallery` | `nsfw.ts` | 纯算法 NSFW 强弱信号判定（跳过负向提示词） |
| `authz` | `roots.ts` / `authorize.ts` / `legacy-paths.ts` | 授权根聚合、`excludeRoots` / `autoRoots` 过滤与读写路径防穿越校验 |
| `workflow` | `infer.ts` / `surface.ts` / `from-ui.ts` / `variables.ts` / `store.ts` / `skill.ts` / `bundle.ts` | IO 反推引擎 v2、`.meta.json`/`.schema.json`/`.skill.md` 读写、`SkillReadGate` 与 `.cwb.zip` 分享包 |
| `materials` | `registry.ts` / `personal-store.ts` / `atlas-pack.ts` / `crop.ts` / `zip.ts` / `danbooru/` | `cwb-material-pack/v1` 注册表、个人可写库、图鉴/姿势/衣装/角色适配器、Danbooru 索引 |
| `assets` | `scan/` / `assets/` / `store/` | 媒体目录扫描、两段式与 SHA-256 去重、回收站、ZIP 导出、JSONL 资产索引 |
| `comfy` | `client.ts` / `supervisor.ts` / `progress.ts` / `doctor.ts` / `audit.ts` / `errors.ts` | ComfyUI HTTP/WS 客户端、端口顺延换绑托管、5+1 项 `Doctor` 自检、全库体检 |
| `run` | `runner.ts` / `notify.ts` / `batch-notify.ts` / `policy.ts` / `overrides.ts` / `registry.ts` | 提交/轮询/取消/预算收窄收集、二维容错策略、`BatchCollector` 与运行状态注册表 |
| `driver` | `types.ts` / `local-driver.ts` / `cloud-comfy.ts` / `cloud-runninghub.ts` / `runninghub-tasks.ts` / `shared-ops.ts` / `index.ts` | `WorkbenchDriver` 五域统一抽象、能力矩阵、`LocalDriver` / `CloudComfyDriver` / `RunningHubDriver` 实现与 `mode` 路由 |
| `tools` | `index.ts` / `types.ts` / `doctor-tool.ts` / `generate/` / `danbooru/` / `material-tool.ts` / `workflow-edit.ts` | `createCoreTools` 宿主无关 15 工具工厂（DSH 侧经 `TOOL_GROUPS` 注册 14 工具） |

---

## 四、DSH 双向防腐层与 `HostContractError`

所有原始 DSH / Cordis 宿主 API 调用（`ctx.get`、`ctx.effect`、`slots.register`、`slots.inject`、`sidebarRight` / `sidebarRightTabs`、`betterSidebar`、`agents` / `sessionProjections`、`Agent.followup`）均被锁死在两处适配层内，业务逻辑与组件不得直接触碰：

- **服务端适配层**（[packages/dsh/src/host](../packages/dsh/src/host)）：`adapter.ts`、`session.ts`、`skill.ts`、`tool-wrap.ts`、`workspace.ts`、`types.ts`，以及按代际物理隔离的 `compat/v03.ts`（DSH 0.3.x / Cordis 4.2+）与 `compat/v02.ts`（DSH 0.2.x / Cordis 4.0.x）
- **客户端适配层**（[packages/dsh/src/client/host](../packages/dsh/src/client/host)）：`slots.ts`、`props.ts`、`runtime.ts`、`types.ts`，以及按代际物理隔离的 `compat/v03.ts`（DSH 0.3.x）与 `compat/v02.ts`（DSH 0.2.x）

### 1. 代际物理隔离（`compat/v03.ts` vs `compat/v02.ts`）与按能力自动切换

所有 0.2.x 与 0.3.x 的协议分叉点均物理隔离到 `compat/v02.ts` 与 `compat/v03.ts`，主适配层仅保留共用逻辑，运行时**逐项按能力探测（优先 v03，未命中回退 v02）**，避免中间版本（如 `0.2.3-alpha.2` 既有 Cordis 4.2 Symbol 根上下文又未上线 `sidebarRight`）两头踩空，将来弃用 0.2.x 时可直接删除两个 `compat/v02.ts`：

- **根上下文**（`host/compat/v03.ts` → `v02.ts`）：优先 `ctx[Symbol.for('cordis.root')]`（Cordis 4.2+ / DSH `0.2.3-alpha.2+` / `0.3.x`），未命中再读 `ctx.root`（Cordis 4.0.x / DSH `0.2.2`）；仅显式 `markTestContext(ctx)` 允许退回 `ctx` 自身，生产全失效则记录 `HostContractError` 并告警。
- **回合边界与交付物**（`host/compat/v03.ts` → `v02.ts` + `session.ts`）：优先 `ctx.get('agents').turnBoundaryOf(session)`（避免触发 0.3.0 废弃的 `sessionProjections.stateOf` 告警），缺失时无感回退 `sessionProjections`；并强制校验非空 `callId` 以匹配 0.3.0 `isPresentedData` 契约。
- **上下文压缩代次与无损 JSON**（`host/compat/v03.ts` → `v02.ts` + `tool-wrap.ts`）：优先 `session.surface.replaceGeneration`，回退旧 `contextEpoch`/`compactionSeq`；统一规整工具 Schema 与返回值（兼容 0.3.0 `snapshotJsonValue` 与 PTC `json-schema` `oneOf` 子集）。
- **右侧栏与全局导航**（`client/host/compat/v03.ts` → `v02.ts` + `slots.ts` / `runtime.ts`）：`v03.ts` 负责 `sidebarRight` + `sidebarRightTabs` + `sidebar.right.pane.tab`（`useTabInfo`）与 `layout.panelInfo` → `selectPanel(null)`；`v02.ts` 负责 `betterSidebar` 与 `selectPanel('conversation')`。客户端 HTTP 路由采用 document-relative 相对路径（`comfyui-workbench/api`），并按 React 19.3 类型编译（保持 18/19 公共子集以通吃双代运行时）。

### 2. 分级契约策略：可选缺席 vs 契约破坏

自 Phase 2 起，适配层严禁对宿主破坏性变更静默吞错：

| 依赖类别 | 涉及宿主能力 | 缺失时（未安装） | 接口契约破坏时（存在但缺少方法/结构异常） |
| --- | --- | --- | --- |
| **核心必选** | 服务端 `cordis.ctx.effect`、`webServer`、`tools.register`；客户端 `slots`（`inject` / `register`） | `tools` 缺席时允许纯面板启动并打日志；其余核心缺失按测试标记判定 | **Fail-Fast**：立即记录并抛出结构化 `HostContractError` |
| **可选增强** | 服务端 `skills`、`agents`、`sessionProjections`、`workingDirectory`；客户端 `sidebarRight` / `sidebarRightTabs`、`betterSidebar`、`layout`、槽位 `props` 归一化 | **静默缺席**，零告警、零契约错误 | **隔离降级 + 上报**：写入去重收集器 `createHostContractCollector(50)`，不阻塞插件启动与 UI 渲染 |

### 3. 异常透出与跨 Bundle 识别

- **服务端收集**：`rt.hostContractErrors` 透出至 `GET /comfyui-workbench/api/config` 与 `GET /comfyui-workbench/api/doctor`（存在异常时追加 `id: 'host'` 诊断项并按严重度决定整体 `ok`）。
- **客户端展示**：`getClientHostContractIssues()` 与服务端 `config.hostContractErrors` 合并去重后，在 [Workbench.tsx](../packages/dsh/src/client/components/Workbench.tsx) 顶部渲染醒目的 `.cwb-contract-banner` 告警条。
- **跨 Bundle 判定**：由于 `lib/index.js`、`lib/entries/*.js` 与 `lib/client.js` 各自内联代码，不能仅依赖 `instanceof`，统一使用 `isHostContractError(error)` 做结构化特征校验。
- **测试边界**：所有单测构筑假 `ctx` 必须显式调用 `markTestContext(ctx)`（内部写入 `Symbol.for('cwb.host.testContext')`），不在生产路径放松判空检查。

---

## 五、`WorkbenchDriver` 5 域双模式驱动边界

[packages/core/src/driver/types.ts](../packages/core/src/driver/types.ts) 定义了覆盖 5 大领域的 `WorkbenchDriver` 契约，将面板与模型工具从本地文件/进程细节中彻底解耦：

| 领域 | 接口 | 核心能力 |
| --- | --- | --- |
| **工作流** | `DriverWorkflows` | `list` / `get` / `inspect` / `importValue` / `updateMeta` / `updateSchema` / `updateWorkflow` / `updateSkill` / `exportBundle` / `importBundle` / `remove` / `audit` / `bootstrap` |
| **运行与任务** | `DriverRuns` | `list` / `get` / `activeCount` / `preview` / `submit`（含 `onSubmitted` 提前回调）/ `poll` / `cancel` / `recordSubmit` / `recordUpdate` / `recordUpsert` / `interrupt` / `free` / `assertWritable` / `resolveOutputDir` |
| **资产** | `DriverAssets` | `roots` / `isAuthorizedPath` / `listItems` / `getMeta` / `deleteAsset` / `deleteMany` / `listTrash` / `restoreTrash` / `emptyTrash` / `rebuildIndex` |
| **素材与标签** | `DriverMaterials` | `listPacks` / `search` / `getEntry` / `listCollections` / `fetchImage` / `materialize` / `schema` / `uploadsDir` / `personal()` / `searchTags` / `tagStats` |
| **节点与健康** | `DriverNodes` | `baseUrl` / `status` / `start` / `stop` / `recheckExternal` / `objectInfo` / `lastInfoWasCached` / `systemStats` / `queue` / `doctor` / `discover` / `terminalSince` / `clearTerminal` |

**委托解耦与模式路由**：
- `LocalDriver`（[local-driver.ts](../packages/core/src/driver/local-driver.ts)）暴露 `capabilities: DriverCapabilities` 并默认接管本地文件系统、`ComfyClient`、`ComfySupervisor`、`RunRegistry`、`TerminalBuffer` 与 `MaterialRegistry`。资产扫描/标签检索等组件侧能力通过 `LocalDriverDelegates`（由 `gallery`、`tags`、`materials` 等 entry 上线时动态挂载进 `rt.driverDelegates`）反向注入，保持 `@cwb/core` 对组件层的零反向依赖。
- `createWorkbenchDriver(deps)` 读取 `settings.mode`：`local`（默认）返回 `createLocalDriver(deps)`；`cloud` 按 `settings.cloud.provider` 路由至 `createCloudComfyDriver`（Comfy Cloud 官方云 / 反代镜像，302 跨域自动剥离鉴权头）或 `createRunningHubDriver`（节点覆写与异步轮询）；`remote` 在独立后端接通前显式校验提示。
- DSH 面板支持通过 [cloud-store.ts](../packages/core/src/foundation/cloud-store.ts)（`~/.dsh-comfyui-workbench/cloud-profiles.json`）在「云端配置」面板免重启热切换 `local` / `cloud` 档案，全工作台按 `driver.capabilities` 自动降级/隐藏本机专属入口；`comfyui_run` / `comfyui_run_batch` 统一经由 `driver.runs` 路由，`liveRuns.submit` 通过 `onSubmitted` 在拿到 `promptId`/`taskId` 时即登记 `taskDrivers`，保证异步与同步 `wait: true` 期间热切后的续查与中断均精准命中原驱动。

---

## 六、零依赖构建与打包流水线

[scripts/build.mjs](../scripts/build.mjs) 使用 `esbuild` 编译四类构建目标：

1. **`@cwb/core` 独立包产物**（`packages/core/dist/**`，已 `.gitignore`）：
   - 根入口 `dist/index.js` + 12 个子域入口 `dist/<domain>/index.js`（Node ESM，`.md` 按 `text` 内联，`external: ['node:*', 'sharp']`）
   - 2 个浏览器安全独立子路径：`dist/foundation/prefs.js`、`dist/foundation/contract-error.js`（`platform: 'neutral'`，零 `node:*`）
2. **DSH 服务端 13 条 Entry**（入仓的 `lib/index.js` + `lib/entries/*.js`）：
   - 通过 `coreInlinePlugin` 将 `@cwb/core` 与 `@cwb/core/*` 在编译期全量内联，仅保留 `node:*` 与可选 `sharp` 为 external。
3. **DSH 浏览器端包**（入仓的 `lib/client.js`）：
   - `platform: 'browser'`、CJS 包装为 `window.__ModuleLoader__.load({ id: "dsh-comfyui-workbench", factory: (require) => ... })`，`react` / `react-dom` / `react/jsx-runtime` 由宿主 `require` 注入，`.css` 与 `.md` 按文本内联。
4. **测试与工具域单文件包**（入仓的 `lib/{workflow,store,run,comfy}.js`）：
   - 供独立测试或脚本稳定按旧路径导入。

构建收尾时，`ensureCoreWorkspaceLink()` 自动维护 `node_modules/@cwb/core` 软链/junction 指向 `packages/core`；随后 `verifyBuiltBundles()` 扫描全部 `lib/**/*.js`，确保**零 `@cwb/core` 残留引用**且**无任何未授权外部依赖**。

---

## 七、裸 Node 独立复用 `@cwb/core` 与 `comfyui-workbench-mcp`

`@cwb/core` 支持完全脱离 DSH、Cordis 与 React，在纯 Node 环境下独立运行（[standalone.ts](../packages/core/src/standalone.ts) + [packages/mcp](../packages/mcp)）：

1. **一步独立装配 `createStandaloneRuntime(options)`**：自动合并配置、`cloud-profiles.json` 与 `CWB_*` 环境变量，支持 `toggles`（`'file' | 'disabled' | (() => Toggles)`）、`isAllowedApiKeyEnv` 与 `personalMaterialStore` 外部宿主扩展钩子，挂载全部随包 `data/` 素材子库与个人库，输出 `{ driver, tools, settings, materialRegistry, dispose() }` 与全套 **15 个宿主无关标准工具**（原 14 工具 + 无 UI `comfyui_doctor`）；典型外部消费项目包括 [comfy-atelier](https://github.com/YuChenLiao/comfy-atelier)。
2. **`comfyui-workbench-mcp` 三包并行发布**：根仓库（`dsh-comfyui-workbench`，零依赖）、核心包（`agent-comfyui-workbench-core`，零依赖）、DSH 插件（`dsh-plugin-comfyui-workbench`，零依赖）、MCP 服务（`comfyui-workbench-mcp`，仅依赖 `@modelcontextprotocol/sdk`），共享同一份 `~/.dsh-comfyui-workbench/` 数据与云端档案。
