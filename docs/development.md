# 开发者与 AI 协作者工程指南

> 本文为 `dsh-comfyui-workbench` 工程规范、构建/测试命令、三层架构门禁与高频踩坑清单的单一事实来源（SSOT）。

---

## 一、Monorepo 目录速查

```text
.
├── package.json                        # 根发布壳（dependencies 为空，含 16 个 exports 与全量 test 脚本）
├── cordis.patch.yml                    # DSH profile 挂载声明（13 条 entry，通过 &cwf 共享 41 项配置）
├── eslint.config.mjs                   # 工作区边界与宿主隔离 AST 实时校验
├── pnpm-workspace.yaml                 # 工作区包声明（packages/*）
├── tsconfig.base.json / tsconfig.json  # TS Project References 基础配置
├── lib/                                # 发布态自包含构建产物（入仓；build.mjs 生成并校验零外部依赖）
│   ├── index.js / client.js            # 包根服务端入口 + 浏览器端 __ModuleLoader__ 产物
│   ├── entries/*.js                    # 12 条可独立开关的组件入口
│   └── {workflow,store,run,comfy}.js   # 稳定域产物（供脚本与测试导入）
├── data/                               # 随包只读元数据（danbooru / atlas / costumes / poses / characters）+ NOTICE.md
├── packages/
│   ├── core/                           # @cwb/core（private: true, dependencies: {}）
│   │   ├── dist/                       # 独立 ESM 构建产物（gitignored）
│   │   └── src/
│   │       ├── foundation/             # config / cloud-store / paths / data-dir / prefs / contract-error / toggles / zip / workbench.skill.md
│   │       ├── search/                 # 前缀回退与虚词剥离
│   │       ├── media/                  # mime / png-text / constants
│   │       ├── gallery/                # NSFW 判定算法
│   │       ├── authz/                  # rootsOf / isAuthorized / excludeRoots / autoRoots
│   │       ├── workflow/               # infer v2 / surface / from-ui / variables / store / skill / bundle
│   │       ├── materials/              # cwb-material-pack/v1 注册表 / personal-store / atlas / crop / 专库适配器 / danbooru
│   │       ├── assets/                 # 扫描 / 去重 / 缩略图 / 回收站 / ZIP / JSONL 索引
│   │       ├── comfy/                  # ComfyClient / ComfySupervisor / progress / doctor / audit / http-cloud / errors
│   │       ├── run/                    # runner / notify / batch-notify / policy / overrides / registry / watcher-pool
│   │       ├── driver/                 # WorkbenchDriver 抽象 / LocalDriver / CloudComfyDriver / RunningHubDriver
│   │       ├── tools/                  # createCoreTools / TOOL_GROUPS / 15 个核心工具实现（含 comfyui_doctor）
│   │       ├── standalone.ts           # 脱离 DSH 的一步独立装配工厂（供 MCP / 裸 Node 复用）
│   │       └── index.ts                # 根导出桶
│   ├── dsh/                            # @cwb/dsh（private: true，devDependencies: @cwb/core）
│   │   └── src/
│   │       ├── index.ts                # 包根 entry（apply / applyAll / mountConfig / skill）
│   │       ├── components-manifest.ts  # 组件与顶层页签清单单一事实源（runtime.ts 与 Workbench.tsx 共用）
│   │       ├── runtime.ts              # 跨 entry 共享 Runtime、云端热切换与 componentStateOf
│   │       ├── host/                   # 服务端防腐层（adapter / session / skill / tool-wrap / workspace / compat/{v02,v03}）
│   │       ├── http/                   # 自描述路由契约（route-def.ts）与 HTTP 分派器（router.ts）
│   │       ├── entries/                # 13 条 Cordis 组件入口
│   │       ├── client/                 # Web 外壳、Workbench（6 页签）、ToolRunCard、ComposerStatusDot、i18n 与 client/host/
│   │       └── components/panel-*/     # 9 个面板的 server/(路由) + client/(React UI，含 panel-cloud)
│   └── mcp/                            # comfyui-workbench-mcp（仅依赖 @modelcontextprotocol/sdk）
│       ├── SKILL.md / README.md        # MCP 随包指南与宿主说明
│       ├── manifests/                  # Claude Code / Cursor / Antigravity / Codex / VS Code 清单模板
│       └── src/                        # server.ts（15 工具 + cwb:// 资源）与 cli.ts（stdio / Streamable HTTP）
├── scripts/                            # build.mjs / prepare-{core,dsh,mcp}-npm.mjs / arch-boundaries.mjs / accept / import / migrate
└── tests/                              # 架构门禁（arch.mjs / arch-write-routes.mjs）、渲染/烟测与全量 node --test 套
```

---

## 二、常用开发、构建与数据脚本

全部命令已在 [package.json](../package.json) 声明并兼容 Windows `cmd.exe` / PowerShell：

### 2.1 日常构建与自检

| 命令 | 作用 |
| --- | --- |
| `npm install` | 安装开发依赖（运行时零依赖） |
| `npm run hooks:install` | 可选：安装 `.githooks/`（纯 Node 跨平台脚本，无 `.git` 时安全退出 `0`） |
| `npm run build` | 运行 [scripts/build.mjs](../scripts/build.mjs)：生成 `packages/core/dist/**`（含 `.js` 与 `.d.ts`）与 `lib/**`，重建 `node_modules/@cwb/core` 链接并校验零依赖 |
| `npm run core:pack` | 构建并组装可独立发布到 npm 的 `agent-comfyui-workbench-core` 包（含 `dist/`、`data/`、`README.md`、`LICENSE`），打包 `.tgz` 并执行洁净安装冒烟验证 |
| `npm run dsh:pack` | 构建并组装可独立发布到 npm 的开箱即用插件包 `dsh-plugin-comfyui-workbench`（完全内联 `@cwb/core` + `data/` + `samples/` + `cordis.patch.yml`，零外部依赖），打包 `.tgz` 并执行洁净安装与 `applyAll` 冒烟验证 |
| `npm run mcp:pack` | 构建并组装独立 MCP 服务包 `comfyui-workbench-mcp`（编译期内联 `@cwb/core` + 随包 `data/`、`samples/`、`manifests/`、`SKILL.md`，仅保留 `@modelcontextprotocol/sdk` 运行时依赖），打包 `.tgz` 并执行洁净安装与 `stdio` 握手冒烟验证 |
| `npm run watch` | 监听源码变化增量构建 |
| `npm run lint` | 运行 ESLint（校验 `@cwb/core` 12 域 DAG、前后端/外壳隔离与宿主 AST 边界） |
| `npm run typecheck` | 运行 `tsc --noEmit` 校验 `packages/core`、`packages/dsh` 与 `packages/mcp` |
| `npm test` | 触发 `pretest` 构建，依次跑 `arch` / `arch-write-routes` / `classes` / `lint` / `smoke` / `render` 及全量 `node --test` 回归套 |
| `npm run check` | `npm run lint && npm run typecheck && npm test`（全量门禁，推送前必过） |

### 2.2 实机验收与数据维护

| 命令 | 作用 |
| --- | --- |
| `npm run accept` / `npm run accept:full` | 对着运行中的 DSH 执行逐条真机验收（`--run` 跑完整出图） |
| `node scripts/import.mjs <workflow.json>` | CLI 批量导入工作流（自动识别 API / UI JSON） |
| `node scripts/migrate-album.mjs --write` | 从 `dsh-comfyui-album` 迁移配置（仅抄配置，不改原 profile） |
| `npm run danbooru:zh` / `danbooru:sync` / `danbooru:groups` | 更新 Danbooru 中文标签、wiki 别名与 91 组语义分类 |
| `npm run poses:import` / `poses:check` | 同步或校验姿势库目录与白名单 |
| `npm run costumes:import` / `costumes-anime:import` | 同步写实/二次元衣装库目录（均配 `:check`） |
| `npm run characters:import` / `characters:verify` | 同步并逐条校验角色库 20 套设定板 |
| `npm run atlas:import` / `atlas:check` | 同步并校验外观图鉴元数据 |

### 2.3 三包并行发布到 npm

三个包相互独立、按定位区分受众，仓内 `@cwb/core`、`@cwb/dsh` 与 `packages/mcp` 工作区边界保持不变：

- `agent-comfyui-workbench-core`（面向二次开发）：[.github/workflows/publish-core.yml](../.github/workflows/publish-core.yml) + [scripts/prepare-core-npm.mjs](../scripts/prepare-core-npm.mjs)（`core-v<version>` 标签或手动触发，含 `.d.ts` 与 `data/`）
- `dsh-plugin-comfyui-workbench`（面向 DSH 终端用户开箱即用）：[.github/workflows/publish-dsh.yml](../.github/workflows/publish-dsh.yml) + [scripts/prepare-dsh-npm.mjs](../scripts/prepare-dsh-npm.mjs)（`dsh-v<version>` 标签或手动触发，完全内联 `core` 且 `dependencies: {}`）
- `comfyui-workbench-mcp`（面向 Claude Code / Cursor / Antigravity / Codex / VS Code）：[.github/workflows/publish-mcp.yml](../.github/workflows/publish-mcp.yml) + [scripts/prepare-mcp-npm.mjs](../scripts/prepare-mcp-npm.mjs)（`mcp-v<version>` 标签或手动触发，内联 `core`、仅依赖 `@modelcontextprotocol/sdk`）

触发步骤：
1. 在 npmjs.com 分别为各包配置 GitHub OIDC Trusted Publishing（首次发布新包可先使用一次性 `NPM_TOKEN` 引导后删除）。
2. 更新对应 `packages/{core,dsh,mcp}/package.json`（及 `packages/mcp/manifests/**`）的 `version` 并提交。
3. 推送标签 `core-v<version>` / `dsh-v<version>` / `mcp-v<version>`，或在 Actions 页面手动触发（均支持 `dry_run` / `dist_tag`）。

---

## 三、三层静态与运行时门禁矩阵

本项目用自动化门禁守住边界，防止随着多人 / AI 协作逐步腐化：

### 3.1 编码期门禁（[eslint.config.mjs](../eslint.config.mjs)）
1. **`workbench/module-boundaries`**：
   - `@cwb/core` 内严格执行 12 域 `CORE_ALLOWED` 有向无环图；禁止导入任何外部包或 `@cwb/dsh`（仅允许 `node:*`）。
   - `@cwb/dsh` 仅允许导入 `@cwb/core*` 与 `react` / `react-dom` / `react/jsx-runtime`；`server/` 禁止引用 `client/`；公共 `client/`（除 `Workbench.tsx` 与 `client/index.tsx` 装配层外）禁止依赖具体组件。
2. **`no-restricted-syntax` 宿主隔离规则**：
   - 在 `@cwb/core` 全域及 `@cwb/dsh` 非适配层中，禁止出现 `ctx.get(...)`、`ctx.effect(...)`、`slots.register(...)`、`slots.inject(...)`、`betterSidebar`、`.followup(...)` 与硬编码 `'plugin:dsh-comfyui-workbench'`。

### 3.2 测试期结构性门禁
- **[tests/arch.mjs](../tests/arch.mjs)**：
  1. 重新校验 `@cwb/core` 纯净度、DAG 与根壳/`@cwb/core`/`@cwb/dsh` 的 `dependencies` / `private` 约束；
  2. 校验 `Settings` 接口全部字段都写进 [cordis.patch.yml](../cordis.patch.yml)；
  3. 动态导入编译后的 13 条 `lib/entries/*.js` 与 `lib/index.js`，校验静态 `inject` 声明（`danbooru` 绝不注入 `workspaceRegistry`）；
  4. 比对 [components-manifest.ts](../packages/dsh/src/components-manifest.ts) 驱动的 `Workbench.tsx` 页签与 `runtime.ts` 的 `componentStateOf`，防止关掉组件后页签仍显示；
  5. 校验 [package.json](../package.json) `scripts.test` 经由 `scripts/run-tests.mjs` 自动扫描全量 `tests/*.test.mjs`，杜绝新增测试漏跑；
  6. 校验姿势/写实衣装/二次元衣装/外观图鉴 4 组图路径白名单正则与对应 `scripts/import-*.mjs` **逐字一致**；
  7. 校验双画风服装库挂载与落盘目录隔离（`uploads/anime`）；
  8. 禁止在 `.ts`/`.tsx` 中定义样式字符串常量（必须走独立 `.css` 文件）；
  9. 校验 `gallery.hideNsfw` 与 `materials.onlySafe` 的 `readPref` / `writePref` 读写成对；
  10. 禁止在 `package.json` 的 `scripts` 中声明 `prepare` / `prepack` / `prepublish`（防 git 源安装误拉 `devDependencies`）及 POSIX `|| true` 写法（兼容 Windows `cmd.exe`）。
- **[tests/arch-write-routes.mjs](../tests/arch-write-routes.mjs)**：动态扫描 `applyAll()` 挂载到 [router.ts](../packages/dsh/src/http/router.ts) 的全部自描述写路由（[route-def.ts](../packages/dsh/src/http/route-def.ts) 的 `post()` / `postOrDelete()` / `route([...], handle)`），强制要求每一条都在 `tests/api.test.mjs` 中存在走 `applyAll()` + 真实 HTTP `fetch` 的端到端用例，彻底杜绝「直接调 handler 全绿、真机走分派器 405」。
- **专项契约与回归套**：`tests/classes.mjs`、`tests/lint.mjs`、`tests/smoke.mjs`、`tests/render.mjs`（含 `ToolRunCard` / 卡片 / 灯箱 SSR 校验），以及重点覆盖核心演进的 `core-standalone.test.mjs`、`driver-contract.test.mjs`、`host-contract.test.mjs`、`infer-v2.test.mjs`、`schema-edit.test.mjs`、`workflow-skill-gate.test.mjs`、`workflow-bundle.test.mjs`、`cloud-comfy.test.mjs`、`cloud-runninghub.test.mjs`、`cloud-e2e-matrix.test.mjs`、`mcp-protocol.test.mjs`、`run-lifecycle-regressions.test.mjs`、`material-write-tools.test.mjs`、`run-abort.test.mjs`、`output-timeout.test.mjs`。

### 3.3 构建期与 Git Hooks 门禁
- `scripts/build.mjs` 中的 `verifyBuiltBundles()` 确保 `lib/**` 产物零 `@cwb/core` 残留引用、零未授权外部导入；
- `.githooks/pre-commit` 执行 `npm run lint` + `npm run typecheck` + `tests/arch.mjs`；`.githooks/pre-push` 执行完整 `npm run check`。

---

## 四、高频改动 Checklist

| 改动类型 | 必须同步的联动点 |
| --- | --- |
| **新增配置项** | [config.ts](../packages/core/src/foundation/config.ts) `Settings` & `resolveSettings` → [cordis.patch.yml](../cordis.patch.yml) `&cwf` →（若需前端读取）[config-api.ts](../packages/dsh/src/components/panel-workflow/server/config-api.ts) → [docs/configuration.md](configuration.md) |
| **新增 HTTP 写路由** | 在组件 `routes.ts` 用 [route-def.ts](../packages/dsh/src/http/route-def.ts) 的 `post()` / `postOrDelete()` / `route([...], handle)` 自描述声明 → `tests/api.test.mjs` 补一条走 `applyAll()` + `fetch` 的真入口用例 |
| **新增组件或面板** | `packages/dsh/src/entries/*.ts` → [components-manifest.ts](../packages/dsh/src/components-manifest.ts)（`runtime.ts` 与 `Workbench.tsx` 共用）→ [package.json](../package.json) `exports` → [scripts/build.mjs](../scripts/build.mjs) `entryJob` → [cordis.patch.yml](../cordis.patch.yml) |
| **新增/修改宿主能力** | 仅允许在 `packages/dsh/src/host/` 或 `client/host/` 中调用；明确区分可选缺席与 `HostContractError`；测试假 `ctx` 必须传 `markTestContext(ctx)` |
| **修改内嵌 Skill / 工具用法** | [workbench.skill.md](../packages/core/src/foundation/workbench.skill.md) + [packages/mcp/SKILL.md](../packages/mcp/SKILL.md) + [skill.ts](../packages/dsh/src/host/skill.ts) + 对应工具 `description` → 保持 `tests/components.test.mjs` 关键字/防漂移断言通过 → 必须执行 `npm run build` 更新 `lib/**` 与 `packages/mcp/dist/**` |

---

## 五、历史踩坑红线速记

1. **自描述路由方法白名单（`route-def.ts`）**：同路径兼具 GET 与 POST 语义的路由（如 `/terminal`、`/workflows`、`/config`）必须用 `route(['GET', 'POST'], handle)` 显式声明全部允许方法，并在 handler 内按 `req.method` 分发；漏写 GET 会被路由器直接拦成 405。
2. **绝不在 `package.json` 添加 `prepare` 或 `|| true`**：Windows `cmd.exe` 下必挂，且 git 源安装会在无 `.git` 临时目录触发不必要的依赖拉取。
3. **修改源码或 Skill 后必须更新 `lib/`**：`lib/**` 随仓发布，测试与 DSH 宿主加载的是构建后的单文件产物（含 `.md` 与 `.css` 内联文本）。
4. **`history()` 与 `view()` 必须保留 `skipEnsure: true`**：轮询或取大图瞬间绝对不能每秒走 `supervisor.ensureReady()` 的 3 秒 `/system_stats` 探活，否则会误判服务已死并触发 `supervisor.start()` 换端口另起实例。
5. **跨 esbuild 多 bundle 错误识别禁仅靠 `instanceof`**：`lib/index.js`、`lib/entries/*.js` 与 `lib/client.js` 各自打包内联，错误判别需走结构化守卫（如 `isHostContractError`）或读 `code` 字段（如 `codeOf`）。
6. **`comfyui_run` 的 `output.render` 必须维持 JSON 输出**：`ToolRunCard.parseToolResult` 强依赖 `{` 开头提取 `promptId` 才能轮询实时进度与预览；改回纯文本会让卡片永久停在「已完成」。
7. **转后台运行禁止写 `state: 'unknown'`**：`ToolRunCard` 把 `'unknown'` 视为终态停表；取消或 `output_timeout` 转后台继续收图时必须保留活跃态直到后台收敛。
