# AGENTS.md — `dsh-comfyui-workbench` 协作与维护约束

本仓库是 DSH 的 ComfyUI 工作台插件，自 `v0.10` 起采用**轻量化 Monorepo**（根发布壳 + `@cwb/core` + `@cwb/dsh` + `packages/mcp` 独立 MCP 适配壳），根包、`@cwb/core` 与 `@cwb/dsh` 保持运行时零外部依赖。动手前先按需查阅对应 SSOT 文档：

- 文档索引：[docs/README.md](docs/README.md)
- 架构与包边界：[docs/architecture.md](docs/architecture.md)
- IO 引擎 v2 与执行状态机：[docs/execution-and-workflows.md](docs/execution-and-workflows.md)
- 全量配置与 13 条 Entry：[docs/configuration.md](docs/configuration.md)
- 工程规范、门禁与改动 Checklist：[docs/development.md](docs/development.md)
- 演进路线图：[docs/roadmap-v0.10-v1.x.md](docs/roadmap-v0.10-v1.x.md)

---

## 模块粒度与代码显而易见性约定

1. **双向体积红线（防巨石，也防碎片）**：
   - **禁止无上限堆砌**：单个源码文件超过 ~500 行（或单组件出现 >8 个互相独立的 `useState`）时，停止追加，按“独立变化原因”拆出深模块；
   - **禁止过度拆碎**：禁止为单次调用的辅助逻辑单独建 <30 行的小文件；只在本模块使用的私有辅助函数，直接留在当前文件底部，保持控制流“上下滚动即可读通”。
2. **按“正交职责”拆，不按“语法/步骤”拆**：
   - 优先把拥有独立异步状态、独立失败边界或独立持久化契约的子单元拆出；不要拆出纯透传 props 的浅包装文件，也不要强行把每个功能的 `types` / `constants` / `utils` 拆散成多文件。
3. **两步式动刀（涉及新增功能或跨模块改动时）**：
   - 先输出一份极简的**结构草案**（拟改/建文件列表 + 每个文件的唯一职责与对外窄接口 + 为什么不拆得更碎），确认边界后再写实现代码。

## 一、不可违背的架构红线

1. **轻量化 Monorepo 与零依赖**
   - 根 `package.json` 与 `packages/core/package.json` 的 `dependencies` 必须为空，严禁引入重型后端依赖（独立后端 `comfyui-workbench-server` 在独立仓库演进）。
   - `packages/core` 仅允许导入 `node:*` 内置模块，严格遵守 [scripts/arch-boundaries.mjs](scripts/arch-boundaries.mjs) 定义的 12 域 `CORE_ALLOWED` 单向 DAG（由 `eslint.config.mjs` 与 `tests/arch.mjs` 共用），严禁反向依赖 `@cwb/dsh` / `mcp/*` 或 Cordis / DSH / MCP 宿主对象。
   - `packages/mcp` 仅允许依赖 `@cwb/core` 与 `@modelcontextprotocol/sdk`（及子路径），严禁导入 `dsh/*`；`stdio` 模式下 stdout 严禁打印非 JSON-RPC 内容。
2. **宿主双向防腐层与显式报错**
   - 服务端仅 `packages/dsh/src/host/`、客户端仅 `packages/dsh/src/client/host/` 允许调用宿主 API（`ctx.get` / `ctx.effect` / `slots.*` / `betterSidebar` / `.followup` 等）。
   - 区分“可选插件未安装（允许缺席）”与“宿主契约破坏性变更（必抛结构化 `HostContractError` 并汇总到 `rt.hostContractErrors` / `/doctor`，禁静默吞错）”。单测假 `ctx` 必须显式调用 `markTestContext(ctx)`。
   - **跨 esbuild 多 bundle 判错与共享槽位**：`lib/index.js`、`lib/entries/*.js`、`lib/client.js` 各自打包内联，判别错误须走结构化守卫（如 `isHostContractError`）或 `codeOf()`；跨 bundle 进程级共享状态须通过 [process-state.ts](packages/core/src/foundation/process-state.ts) 的 `getProcessSlot()` 登记，不直接裸写模块级单例。
3. **产品边界与 UI 约束**
   - 不做手动调参/生图表单（`input.dock` 已永久取消），不内置强绑定特定模型的生图技法/多人分区教程；客户端走官方 `slots` / `deliverables`，不篡改宿主 DOM 或全局 CSS。
   - 样式必须写在独立 `.css` 文件中，禁止在 `.ts` / `.tsx` 内声明样式字符串常量；外壳控件复位必须使用零权重 `:where(.cwb-root) :where(button,...)` 且蓝底主按钮显式 `color:#fff`（由 `tests/classes.mjs` 守门）；客户端键盘事件与表单提交须经 `isImeComposing`（`packages/dsh/src/client/ime.ts`）过滤 IME 组合态。
4. **发布壳与跨平台兼容**
   - `lib/**` 随仓发布，修改源码或内嵌 Skill（`packages/core/src/foundation/workbench.skill.md`）后必须执行 `npm run build` 更新内联产物。
   - `package.json` 的 `scripts` 禁止声明 `prepare` / `prepack` / `prepublish` 及 POSIX `|| true` 写法（须兼容 Windows `cmd.exe` 与 git 源免构建安装）。

---

## 二、核心链路经验与历史踩坑

1. **探活隔离（`skipEnsure`）**：`ComfyClient.history()` 与 `view()` 必须保留 `skipEnsure: true`。只有 `queuePrompt()` 与显式启动可触发 `supervisor.ensureReady()`；否则写盘或轮询瞬间 3s `/system_stats` 超时会被误判宕机，进而触发 `supervisor.start()` 自动换端口（如 `8189`）另起第二个实例导致状态漂移。
2. **下载超时与单飞隔离**：
   - `view()` 传入的剩余预算只允许向 `viewTimeoutMs` **收窄**（`Math.min`），绝不能用 `runWaitMaxMs`（30min）把单次下载超时放大。
   - `view()` 超时或读取 body 超时独立归类为 `output_timeout`（不可重试、`finalStateOf = 'failed'`），在 `waitForRun` 中转成 `pending`（`reason: 'output_timeout'`）交后台继续取图。
   - `collectArtifacts` 中携带 `budgetMs` 或 `signal` 的有界调用绝不写入共享单飞表 `collecting`，防止短预算把并发的 `watchRun` / `sweepRun` / `resumeRun` 连坐判死；无预算调用超时时须透传原始错误（保留真实耗时，禁改写成 `等了 0 秒`）。
3. **宿主取消（`AbortSignal`）闭环**：
   - DSH 宿主取消工具调用时会等 body 排干后再把结果改写为 `ABORTED`；`waitForRun`、`client.history()`、`client.view()` 必须接入 `exec.signal`（`AbortSignal.any`）立即收手。
   - 取消或 `output_timeout` 转后台收图时，**严禁把 `RunRegistry` 写成终态 `state: 'unknown'`**（`ToolRunCard` 会直接停表），须保留活跃态交给 `watchRun` / `sweepFallback` 收敛。
   - `run_batch` 与 `rerun` 的外层循环入口须检查 `exec?.signal?.aborted` 立即 `break`，避免继续向 ComfyUI 提交剩余项；`run_batch` 跳出时须调用 `BatchCollector.shrinkTotal()` 缩减预期总数，防止汇总定时器空等。
   - 主动投递通知（`pendingDeliver` / `deliverNotice`）必须包 `try/catch`；注意 DSH 侧底层是 `agent.followup`，会触发新一轮模型回复，改动通知时机时需审慎评估体验。
4. **对话卡片进度与 `render` 契约**：`comfyui_run`、`comfyui_run_batch`、`comfyui_rerun` 的 `output.render` 均须返回 `JSON.stringify(value)`；`ToolRunCard.parseToolResult` 强依赖 `{` 开头提取 `promptId` 才能轮询 `/run-status` 展示进度与潜空间预览帧（`progressStream` 默认已开启，排查时以源码而非旧注释为准）。
5. **路由、路径与工作流细节**：
   - 路由采用自描述契约（[route-def.ts](packages/dsh/src/http/route-def.ts) 的 `get()` / `post()` / `postOrDelete()` / `route(methods, handle)`），方法白名单由各组件在注册路由时直接声明，[router.ts](packages/dsh/src/http/router.ts) 统一按 `RouteDef.methods` 校验 405 与 `Allow` 头；所有写路由都必须在 `tests/api.test.mjs` 存在走 `applyAll()` + 真实 `fetch` 的端到端用例（`tests/arch-write-routes.mjs` 动态扫描 `applyAll()` + `mergedRoutes` 强校验）。
   - `resolveOutputDir` 传入相对路径时只按会话 `sessionDir` 解析，无会话根直接拒绝，避免落到 profile `cwd` 产生双份产物。
   - IO 反推引擎 v2 支持 `bind: string | string[]`（统一用 `matchesBind`）；`buildSurface` 保持离线同步，在线元数据通过 `enrichSurfaceWithObjectInfo` 渐进增强；新增 LoRA/模型提交被拒时会自动刷新一次 `/object_info` 缓存。
   - esbuild 并发构建偶发在 `lib/entries/*.js` 的 `__esm` 包装中增减单行 `"use strict";`，提交前务必检查 `git diff` 避免夹带无关构建抖动。

---

## 三、开发、联动与验收命令

```powershell
npm run build       # 构建 packages/core/dist 与 lib/**，校验零外部依赖
npm run lint        # ESLint 模块 DAG 与宿主隔离 AST 校验
npm run typecheck   # tsc 校验 packages/core 与 packages/dsh
npm test            # pretest 构建 + arch / arch-write-routes / classes / lint / smoke / render + 全量 node --test
npm run check       # lint + typecheck + test（提交/发版前必过）
```

高频联动速查（完整表见 [docs/development.md](docs/development.md)）：

- **新增配置项**：`config.ts`（`Settings` & `resolveSettings`）→ `cordis.patch.yml`（`&cwf`）→（如需前端可见）`config-api.ts` → `docs/configuration.md`。
- **新增写路由**：在组件 `routes.ts` 用 `post()` / `postOrDelete()` / `route([...], handle)` 自描述声明 → `tests/api.test.mjs` 补真入口用例。
- **新增/修改组件或页签**：仅改 [components-manifest.ts](packages/dsh/src/components-manifest.ts)（`runtime.ts` 与 `Workbench.tsx` 共用）。
- **修改内嵌 Skill / 工具用法**：`workbench.skill.md` + `packages/mcp/SKILL.md` + `skill.ts` + 对应工具 `description` → 核对 `tests/components.test.mjs` 关键字与防漂移断言 → `npm run build`。
- **提交规范**：遵循现有中文 commit 风格（`feat:` / `fix:` / `docs:` / `refactor:`），提交前保持 `.githooks/pre-commit`（lint + typecheck + arch）全绿。
