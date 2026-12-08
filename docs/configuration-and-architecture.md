# 配置参考、架构设计与开发指南

本文档汇总 [README.md](../README.md) 拆出的完整配置参考、`cordis.patch.yml` 十三条 entry 说明、架构拓扑图与开发自检说明。

---

## 一、完整配置项（`cordis.patch.yml`）

全部字段均可省略，优先级：**profile 配置 > 环境变量（`COMFYUI_URL` / `COMFYUI_BASE_URL` / `COMFYUI_TIMEOUT_MS` / `COMFYUI_RUN_WAIT`）> 内置默认**。

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `baseUrl` | `http://127.0.0.1:8188` | ComfyUI 地址；本机回环撞非 ComfyUI 端口时启动会自动顺延换端口并全链路跟随 |
| `headers` | `{}` | 透传请求头（反代鉴权 / Cookie 等） |
| `outputDir` | `null` | 产物目录；`null` 时优先 `<当前会话工作区>/comfyui-output`，兜底 `<插件数据目录>/outputs` |
| `workflowsDir` | `null` | 工作流模板目录（默认 `~/.dsh-comfyui-workbench/workflows`） |
| `uploadsDir` | `null` | 参考图落盘目录（默认 `~/.dsh-comfyui-workbench/uploads`） |
| `indexFile` | `null` | 资产索引 JSONL（默认 `~/.dsh-comfyui-workbench/assets.jsonl`） |
| `roots` | `[]` | 额外纳入资产库浏览的绝对路径目录 |
| `assetRoots` | `[]` | 额外允许写入的可写根（与工作区、`outputDir` 等共同构成 `assertWritable` 授权合集） |
| `excludeDirs` | `[]` | 扫描跳过的目录名（如超大素材目录） |
| `excludeRoots` | `[]` | 排除的根目录/路径或 glob（如 DSH profile `cwd`、`**/QQ/**`、`QQ`） |
| `autoRoots` | `{ cwd: true, workspaces: true, comfyOutput: true }` | 自动纳入资产库的根开关，可按需关闭其中几项 |
| `maxDepth` / `maxItems` / `cacheMs` / `includeHidden` | `3` / `4000` / `30000` / `false` | 资产扫描深度、单根上限、列表缓存与隐藏目录开关 |
| `disabledComponents` | `[]` | 关闭的组件 ID（10 个 `panel.*` 与 4 个 `tool.*`）；`tool.sync-wait` 仅能通过此项关闭 |
| `autoDetect` / `autoStart` | `true` / `true` | 自动探测本机 ComfyUI 安装并按需懒拉起 |
| `startCommand` | `[]` | 自定义启动命令数组（覆盖自动探测；换端口时会自动改写或追加 `--port`） |
| `readyTimeoutMs` / `idleShutdownMs` | `180000` / `0` | 冷启动超时与空闲回收（默认 `0` 不回收，避免打断模型下载） |
| `strictVars` | `true` | 未绑定变量是否报错 |
| `runMode` | `'conversation'` | 面板生成去向：`conversation`（进对话）或 `direct`（UI 直连） |
| `timeoutMs` / `pollIntervalMs` | `300000` / `1000` | 单次 HTTP 请求超时与 `/history` 轮询间隔 |
| `viewTimeoutMs` | `120000` | 单次取产物的下载上限（`10s~600s`；同步等待时还会被剩余预算收窄，超时归为 `output_timeout`） |
| `runWait` / `runWaitMaxMs` | `'async'` / `1800000` | 出图默认异步/同步（可在工作流面板实时切换）与同步上限 |
| `progressStream` | `true` | 是否启用 `/ws` 实时采样百分比与内存潜空间预览（可用 `COMFYUI_PROGRESS_WS=0` 关闭） |
| `indexMode` / `betterSidebarTab` | `'auto'` / `'auto'` | 索引模式与 `better-sidebar` 页签接入策略 |
| `posesOrigin` / `atlasOrigin` | 官方默认 HTTPS | 姿势库与外观图鉴图床地址（强制 `https://`） |
| `personalMaterialsDir` | `null` | 个人素材库目录（默认 `~/.dsh-comfyui-workbench/personal-materials`） |

---

## 二、十三条 Entry 组成

| entry | 形态 | 职责 |
| --- | --- | --- |
| `comfyui-workbench:core` | 服务端 | 初始化共享 `Runtime`、挂载 `/config` 与技能文本，承载浏览器端 `exports["./client"]`（`name` 必须为包根） |
| `comfyui-workbench:gallery` | 面板 | 资产库面板 + 批量导出工作流 ZIP |
| `comfyui-workbench:workflow` | 面板 | 工作流管理 + `/run`、`/rerun`、`/doctor`、`/service/*` |
| `comfyui-workbench:tags` | 面板 | 标签库面板（浏览 / 搜索 / 复制 / 发进对话 / 在线更新） |
| `comfyui-workbench:poses` | 面板 + 工具 | 姿势库子包与 `comfyui_pose` |
| `comfyui-workbench:costumes` | 面板 + 工具 | 衣装库子包（写实 + 二次元）与 `comfyui_costume` |
| `comfyui-workbench:characters` | 子库 + 工具 | 角色库子包（20 AI 娘设定板）与 `comfyui_character` |
| `comfyui-workbench:materials` | 面板 + 工具 | 统一素材中心面板（图鉴 + 个人库 + 聚合路由）与 `comfyui_material` |
| `comfyui-workbench:generate` | 工具 | `comfyui_workflow`、`comfyui_run`、`comfyui_run_batch`、`comfyui_rerun`、`comfyui_runs`、`comfyui_node_search`、`comfyui_compose` |
| `comfyui-workbench:edit` | 工具 | `comfyui_workflow_edit` |
| `comfyui-workbench:sync-wait` | 能力开关 | 控制三个出图工具是否暴露 `wait` 参数（仅支持通过 `disabledComponents` 关闭） |
| `comfyui-workbench:danbooru` | 工具 | `danbooru_lookup`、`danbooru_sync`（独立运行，不碰 ComfyUI 运行时） |
| `comfyui-workbench:terminal` | 面板 | ComfyUI 终端面板与独立日志/启停路由 |

---

## 三、架构与数据流

### 装配与运行时拓扑

```mermaid
flowchart LR
    subgraph Host["DSH 宿主"]
        HostWeb["Web 宿主槽位与服务\n(slots / betterSidebar / layout / locale)"]
        Loader["Cordis Loader\n(13 条 entry / webServer / tools)"]
        Agent["对话模型 / Agent"]
    end

    subgraph Adapter["DSH 双向适配层（唯一宿主接触面）"]
        ClientHost["client/host\n(slots / runtime / types)"]
        ServerHost["shared/host\n(adapter / session / skill)"]
    end

    subgraph WebUI["浏览器工作台"]
        UI["Workbench.tsx\n(5 页签外壳)"]
    end

    subgraph Core["core 入口 (src/index.ts)"]
        Router["HTTP 分派器\n/comfyui-workbench/api"]
        Config["/config 与 skill"]
        RT["共享 Runtime\n(锚定在 ctx.root)"]
    end

    subgraph Entries["12 个组件 entry"]
        P_Main["面板: gallery / workflow / terminal"]
        P_Mat["素材面板 + 工具:\nmaterials / characters / poses / costumes / tags"]
        T_Gen["工具: generate + edit"]
        T_Flag["开关: sync-wait"]
        T_Dan["工具: danbooru"]
    end

    HostWeb <--> ClientHost --> UI
    UI -- "fetch" --> Router
    UI -. "隐藏已关页签" .-> Config
    Loader -- "ctx / tools / effect" --> ServerHost
    Agent <-- "工具调用 / Agent.followup" --> ServerHost
    ServerHost --> Core
    ServerHost --> P_Main & P_Mat & T_Gen & T_Dan
    T_Gen --> ServerHost
    Router --> RT
    P_Main & P_Mat --> RT
    T_Gen --> RT
    T_Flag -.-> T_Gen
```

### 出图、索引与相册浏览的数据流

```mermaid
flowchart LR
    subgraph In["触发入口"]
        ToolRun["模型调 comfyui_run / batch / rerun"]
        PanelRun["工作流面板 /run 或 /rerun"]
        GalleryUI["相册面板浏览与操作"]
    end

    subgraph Engine["执行与收集 (shared/run + comfy)"]
        Run["submitWorkflow -> ComfyUI\n(Supervisor 换端口纳管 + /prompt)"]
        Watch["watchRun / sweepRun\n(后台盯守与断点重查)"]
        Collect["collectArtifacts\n(落盘产物 + sidecar .json)"]
        Record["recordArtifacts\n(去重写入 AssetIndex)"]
    end

    subgraph Store["外部服务与本地存储"]
        Comfy["ComfyUI 实例\n(HTTP / WS / comfyui.log)"]
        Disk["输出目录 + .trash/\n~/.dsh-comfyui-workbench/"]
        Upstream["第三方图床 / Danbooru\n(服务端代理按需缓存)"]
    end

    ToolRun & PanelRun --> Run
    Run <--> Comfy
    Run --> Watch --> Collect
    Collect --> Disk
    Collect --> Record --> Disk
    Watch --> ToolRun
    GalleryUI --> Disk
    Upstream --> Disk
```

### 模块依赖边界（由 `tests/arch.mjs` 守门）

- `shared` 内部严格单向：`shared/host` 最底；`shared/authz` / `shared/workflow` → `host`；`shared/comfy` → `host / workflow`；`shared/run` → `host / comfy / workflow / media`。
- 组件 `server/` 禁止引用任何 `client/` 模块；外壳公共模块不得反向依赖具体组件。
- 原始 DSH 宿主 API（`ctx.get` / `ctx.effect` / `slots.register` / `betterSidebar`）仅允许出现在 `shared/host` 与 `client/host` 适配层。

---

## 四、目录结构与开发验证

```text
src/client/                       UI 外壳（5 页签、api、i18n、图标、迷你状态点）
src/components/panel-gallery/     资产库：server/(路由/扫描/索引/缩略图/去重) + client/
src/components/panel-workflow/    工作流管理：server/(路由/运行/导入/配置) + client/
src/components/panel-tags/        标签库：server/(索引/搜索/更新任务) + client/
src/components/panel-materials/   统一素材中心：server/(图鉴/个人库/统一路由/工具) + client/
src/components/panel-characters/  角色库：server/(目录/Adapter/路由/工具)
src/components/panel-poses/       姿势库：server/(目录/Adapter/取图代理/工具)
src/components/panel-costumes/    衣装库：server/(目录/Adapter/路由/工具)
src/components/panel-terminal/    终端面板：server/(日志抓取) + client/
src/components/tool-generate/     生图工具
src/components/tool-workflow-edit/ 工作流编辑工具
src/components/tool-danbooru/     Danbooru 标签查询与同步工具
src/shared/                       公用层：host / materials / comfy / workflow / run / tools / http / authz / media
src/http/                         HTTP 前缀与分派（router.ts）
src/index.ts & src/entries/       13 条 Cordis 入口与共享 runtime.ts
```

常用开发命令：

```sh
npm install
npm run hooks:install       # 可选：启用 .githooks（pre-commit / pre-push 门禁）
npm run build               # esbuild 打包 lib/index.js + lib/client.js + lib/entries/*.js + 域包
npm run check               # ESLint + tsc + 全部架构/渲染/功能单测
npm run accept              # 对着运行中的 DSH 逐条真机验收（-- --run 跑完整出图）
node scripts/import.mjs <workflow.json>   # CLI 批量导入工作流（支持 API / UI JSON）
```

配套插件关系：
- [`dsh-comfyui-image`](https://github.com/wbb316/dsh-comfyui-image)：配套兼容其落盘 sidecar 与 `outputDir`。
- [`dsh-better-sidebar`](https://github.com/omdsh-dev/DSH-better-sidebar)：可选注册顶层页签。
- [`dsh-comfyui-album`](https://github.com/YuChenLiao/dsh-comfyui-album)：前身插件，建议卸载；迁移脚本 `node scripts/migrate-album.mjs --write`（仅仓库内提供）。
