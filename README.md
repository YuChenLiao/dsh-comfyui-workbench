# dsh-comfyui-workbench

**中文** · [English](README.en.md)

[![npm version](https://img.shields.io/npm/v/dsh-plugin-comfyui-workbench?color=cb3837&label=npm)](https://www.npmjs.com/package/dsh-plugin-comfyui-workbench)
![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.0--rc.1-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20-339933)
[![QQ交流群](https://img.shields.io/badge/QQ%E4%BA%A4%E6%B5%81%E7%BE%A4-868254738-12B7F5?logo=tencentqq&logoColor=white)](https://qm.qq.com/q/vEyF02dVtu)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

让 AI 对话直接驱动你本机的 ComfyUI 工作流：在聊天流里直接看实时采样进度与潜空间预览，成图自动入库、支持对比与一键重跑；需要手动连节点时随时回 ComfyUI，不在插件里套壳复制画布。

![dsh-comfyui-workbench](docs/screenshots/hero-banner.webp)

### 对话流实时出图演示（5× 加速）

![对话流实时出图与潜空间预览演示](docs/screenshots/demo-chat-gen.webp)

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/01-gallery-panel.webp" alt="资产库面板" width="300" /><br /><sub><b>资产库与多根去重</b>：按生成参数筛选、合并同图副本</sub></td>
    <td align="center"><img src="docs/screenshots/03-workflow-admin.webp" alt="工作流管理面板" width="300" /><br /><sub><b>工作流管理与自检</b>：按底模分组、<code>Doctor</code> 体检与一键启停</sub></td>
    <td align="center"><img src="docs/screenshots/04-materials-hub.webp" alt="统一素材库面板" width="300" /><br /><sub><b>统一素材库</b>：个人库、图鉴、衣装、姿势与角色设定</sub></td>
  </tr>
</table>

<details>
<summary>查看更多界面截图：详情灯箱 · 99,372 条 Danbooru 中文标签库</summary>

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/02-lightbox-detail.webp" alt="资产详情灯箱" width="450" /><br /><sub><b>详情灯箱与重跑</b>：完整正负向提示词、同图副本、涂蒙版与一键变体</sub></td>
    <td align="center"><img src="docs/screenshots/05-tags-library.webp" alt="Danbooru 中文标签库" width="450" /><br /><sub><b>Danbooru 中文标签库</b>：99,372 条中英标签、语义大类筛选与一键发进对话</sub></td>
  </tr>
</table>

</details>

---

## 30 秒安装

### 推荐：通过 npm 一键安装（单包零依赖、开箱即用）

```sh
dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
```

<details>
<summary>备用安装方式（GitHub 源码安装 / 本地开发 / 老用户无损迁移）</summary>

- **GitHub 源码安装**：
  ```sh
  dsh plugin --profile desktop add github:YuChenLiao/dsh-comfyui-workbench
  ```
- **本地源码开发挂载**：
  ```sh
  dsh plugin --profile desktop add link:D:/dsh/dsh-comfyui-workbench
  ```
- **从旧 GitHub 版切换为 npm 版（无损保留数据）**：
  两个包共用 `~/.dsh-comfyui-workbench` 数据目录，但**不能在同一个 profile 同时启用**。先移除旧插件再装 npm 版，既有配置、工作流与个人素材库会自动继承：
  ```sh
  dsh plugin --profile desktop remove dsh-comfyui-workbench
  dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
  ```
- **从旧版 `dsh-comfyui-album` 迁移**：本插件已全量吸收其能力，建议卸载旧相册以避免重复入口；迁移步骤见 [配置参考](docs/configuration.md#五配套插件与迁移指南)。

</details>

安装后重启 DSH 即可使用。

### 宿主版本兼容矩阵

| 插件版本 | 已验证 DSH / Cordis 版本 | 支持的 ComfyUI 生态 | Node | 说明 |
| --- | --- | --- | --- | --- |
| `0.10.x` | DSH `0.2.2-rc.5`（Cordis `4.0.2`） / `0.2.3-alpha.2`（Cordis `4.2.0-alpha.1`） / `0.3.0-rc.1`（Cordis `4.2.0`） | Checkpoint / UNET / Flux / 视频图 | `>= 20` | 当前主线；`engines.dsh: ">=0.2.2-rc.5 <0.4.0"`；0.2.x / 0.3.x 适配层物理隔离（`compat/v02.ts` / `compat/v03.ts`），同时兼容 Native 与 PTC 工具注册表、React 18/19 与内置 `sidebarRight` / `dsh-better-sidebar` |
| `0.9.x` | DSH `0.2.2-rc.5` / `0.2.3-alpha.2` | Checkpoint | `>= 20` | 上一版兼容线（已适配新版 `Symbol.for('cordis.root')` 与旧版 `ctx.root`） |

---

## 你能得到什么

- **对话里直接出图与实时预览**：在聊天流里查看排队位次、采样百分比与内存潜空间预览帧，支持批量网格扫参，以及基于任意成图一键重跑变体。
- **自动读懂工作流输入输出**：支持导入 API / UI 格式 JSON 或 ComfyUI 原图 PNG，自动识别提示词、模型、尺寸与图像/蒙版槽位（含 Checkpoint / Flux / UNET / 视频图），无需手写复杂配置。
- **开箱自带中文创意素材库**：随包提供 99,372 条 Danbooru 中文标签、7,539 条外观图鉴（含 246 套角色搭配）、写实/二次元衣装、姿势线稿与角色设定板，并支持在本地可写个人库收藏、建卡与导入导出 ZIP。
- **多根资产治理与图片工具**：统一浏览图片、视频与音频产物，支持回收站恢复、双图对比、涂抹局部重绘蒙版、按路径或 SHA-256 去重，并可排除无关自动目录。
- **轻量安全、零外部运行时依赖**：按需懒拉起本机 ComfyUI 且永不关闭你手动启动的外部实例；不篡改宿主全局布局，可按组件 ID 单独开关 14 个面板与工具组。
- **支持托管云与多 MCP 宿主（`v0.11.0`）**：无本地显卡也可通过独立的 **「云端配置」** 面板一键热切换 **Comfy Cloud**、**仙宫云 / AutoDL 等自定义反代** 与 **RunningHub**（与 `comfyui-workbench-mcp` 共用多档案配置）；同时通过 `npx -y comfyui-workbench-mcp` 开箱接入 Antigravity / Claude Code / Cursor / Codex / VS Code。

---

## 常用配置与高阶速查

默认开箱可用；如需自定义地址、目录或开关，可修改插件配置（全部 39 项字段见 [docs/configuration.md](docs/configuration.md)）：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `baseUrl` | `http://127.0.0.1:8188` | ComfyUI 服务地址；本机回环撞非 ComfyUI 端口时自动顺延换端口 |
| `outputDir` | `null` | 留空默认落到当前会话工作区下的 `comfyui-output` |
| `autoStart` / `idleShutdownMs` | `true` / `0` | 按需拉起本机 ComfyUI；默认 `0` 不空闲回收，外部实例永不干涉 |
| `progressStream` / `runWait` | `true` / `'async'` | 实时进度与潜空间预览开关、默认异步等待（均可在工作流面板免重启切换） |
| `excludeRoots` | `[]` | 排除不想扫描进资产库的目录（如 `**/QQ/**` 或 profile 目录） |

<details>
<summary>展开查看：六大面板 · 十四项模型工具 · 3 分钟高频速查</summary>

### 六大顶层面板与十四个工具

- **六大面板**：`资产库` · `工作流管理`（含环境自检与一键基础模板）· `素材库`（个人素材库 + 外观图鉴 7,539 词条/246 组合卡 + 衣装 1,407+1,320 + 姿势 288 组 + 角色 20 设定板）· `标签库`（Danbooru 99,372 条）· `云端配置`（多档案管理与免重启热切换）· `ComfyUI 终端`
- **十四个模型工具**：
  - 生图与执行：`comfyui_workflow`、`comfyui_run`、`comfyui_run_batch`、`comfyui_rerun`、`comfyui_runs`、`comfyui_node_search`、`comfyui_compose`、`comfyui_workflow_edit`
  - 素材与标签：`comfyui_material`、`comfyui_character`、`comfyui_costume`、`comfyui_pose`、`danbooru_lookup`、`danbooru_sync`

### 3 分钟高频速查

| 场景 | 高频调用 / 入口 | 关键规则与边界 |
| --- | --- | --- |
| **挑模板 / 体检 / 固化 Schema** (`workflow`) | `comfyui_workflow` · `workflowId` · `audit: true` · `models: true \| 'lora'` · `comfyui_workflow_edit { schema, expectHash }` | 自动裁剪孤立僵尸节点、支持 `CFGGuider`/`FluxGuidance`/视频图与一对多 `bind` 联动；联机时自动补全枚举与参数范围，支持受控写入 `<id>.schema.json` |
| **执行单次出图** (`run`) | `comfyui_run { workflow: { id }, preset?, vars?, outputPath?, tags?, wait? }` | 优先用模板 `id` + `vars`；相对 `outputPath` 按会话项目根解析；取消或下载超时时自动保留活跃态转后台收图并通知 |
| **批量 / 网格扫参** (`batch`) | `comfyui_run_batch { workflow: { id }, grid: { cfg: [5, 7], ... } }` 或 `runs: [...]` | 同工作流分组连跑避免反复重载底模；单批上限 20 条，单条失败不连累整批 |
| **基于产物重跑 / 变体** (`rerun`) | `comfyui_rerun { from: "<图片或sidecar>", vars?, seed?, count? }` | 自动读取产物旁 sidecar 里的 `workflowId` / `vars` / `seed`，并支持自定义输出节点回拉补全 sidecar |
| **检索与写入素材库** (`materials`) | `comfyui_material` · `pack` · `query` · `ref` · `action: 'schema' \| 'create' \| 'update' \| 'upsert_collection' \| 'import_bundle'` | 支持跨库检索、图鉴组合卡、个人库创建编辑、授权目录 `.zip` 导入与 `customMaterialPackDirs` 外挂本地包 |
| **资产浏览与多根治理** (`assets`) | 资产库面板 · `GET /items` · `excludeRoots` / `autoRoots` | 支持图片/视频/音频、回收站、双图对比、涂蒙版，以及按路径或内容 SHA-256（`?contentDedupe=1`）去重 |

</details>

---

## 通过 MCP 接入 Claude Code / Cursor / Antigravity / Codex（无 DSH 独立运行）

独立 MCP 服务包 **[comfyui-workbench-mcp](packages/mcp/README.md)** 直接复用 `@cwb/core` 与全套内置素材库，额外提供无 UI 自检工具 `comfyui_doctor`（共 15 个工具）以及 `cwb://skill/workbench`、`cwb://workflow/{id}/skill` MCP Resources：

```json
{
  "mcpServers": {
    "comfyui-workbench": {
      "command": "npx",
      "args": ["-y", "comfyui-workbench-mcp"]
    }
  }
}
```

- **本机 ComfyUI**：默认零配置自动发现并拉起本机 ComfyUI（可用 `--comfy-url http://127.0.0.1:8188` 指定）。
- **无本地显卡接入 Comfy Cloud / RunningHub / 自定义反代**：在 DSH「云端配置」面板配好档案后自动共享，或传 `--mode cloud` + 环境变量 `CWB_CLOUD_PROVIDER` / `CWB_CLOUD_ENDPOINT` / `CWB_CLOUD_API_KEY`。
- **远程 Streamable HTTP 模式**：`comfyui-workbench-mcp --transport http --port 3188 --token <secret>`；多平台现成配置清单见 [packages/mcp/manifests/](packages/mcp/manifests/)。

---

## 架构与二次开发

如果你想脱离 DSH，将工作流反推、执行状态机、ComfyUI 客户端与素材检索接入自己的 **MCP Server / CLI / Agent 宿主**，请直接安装核心引擎 npm 包：

```sh
npm install agent-comfyui-workbench-core
```

更多工程架构、12 域依赖规范与门禁清单见 [docs/architecture.md](docs/architecture.md) 与 [docs/README.md](docs/README.md)。

---

## 文档导航

- **[docs/README.md](docs/README.md)**：文档中心与按角色阅读路线
- **[docs/panels-and-materials.md](docs/panels-and-materials.md)**：五大面板、统一素材中心开放契约（`cwb-material-pack/v1`）与产物机制
- **[docs/configuration.md](docs/configuration.md)**：全部 39 项配置参考、环境变量、12 条 entry、13 组件与迁移指南
- **[docs/architecture.md](docs/architecture.md)**：轻量化 Monorepo 拓扑、12 域 DAG、防腐层契约与 `@cwb/core` 独立复用
- **[docs/execution-and-workflows.md](docs/execution-and-workflows.md)**：工作流 IO 反推、取消信号、实时进度与下载超时状态机
- **[docs/development.md](docs/development.md)**：目录速查、开发命令、门禁矩阵与双包发布流程
- **[docs/roadmap-v0.10-v1.x.md](docs/roadmap-v0.10-v1.x.md)** · **[CHANGELOG.md](CHANGELOG.md)** · **[历史归档](docs/archive/)**

---

## 交流与反馈

- **QQ 交流反馈群**：[点击直接加入【dsh-comfyui-workbench交流反馈群】（群号 `868254738`）](https://qm.qq.com/q/vEyF02dVtu)
- **问题反馈与建议**：欢迎在 [GitHub Issues](https://github.com/YuChenLiao/dsh-comfyui-workbench/issues) 提交 Bug、兼容反馈或新功能想法。

---

## 数据来源与致谢

**以下数据集均非本项目产出**，图片不随包分发（仅元数据随包，图像经服务端代理按需缓存），各自保留原授权条款：

- **Danbooru 中文标签库（99,372 条）**：来自 [amenorira/danbooru-tags-data-zh](https://github.com/amenorira/danbooru-tags-data-zh)（MIT，© 2026 amenorira），语义分组来自 Danbooru `tag_groups` wiki（91 组 / 15,064 条）；详见 [data/danbooru/NOTICE.md](data/danbooru/NOTICE.md)。
- **姿势库（288 组 / 1,439 角度）与衣装库（COSTUME-DB-01，写实 1,407 / 动画 1,320）**：原始素材出自 **ギア**（[@giaaibusi](https://x.com/giaaibusi)）[AI Pose Gallery](https://ai-pose-gallery.pages.dev/) / [AI Costume Gallery](https://ai-costume-gallery.pages.dev)，中文译名、分类与英文关键词来自 **Anhao**（[anhao/ai-pose-gallery-zh](https://github.com/anhao/ai-pose-gallery-zh)）；**姿势库不得商用，衣装库禁止再分发图像数据**，详见 [data/poses/NOTICE.md](data/poses/NOTICE.md) 与 [data/costumes/NOTICE.md](data/costumes/NOTICE.md)。
- **角色库（20 个 AI 娘设定板 / 100 切片）**：出自 **lmy414** 的 [ai-chan-sheets](https://github.com/lmy414/ai-chan-sheets)（具体作者见上游 `制作清单.json`），采用 **CC BY-NC-SA 4.0（非商业参考、禁止商用及再分发图像）**；详见 [data/characters/NOTICE.md](data/characters/NOTICE.md)。
- **外观图鉴（7,539 词条 / 219 类别 / 246 组合卡 / 781 拼图板）**：出自 **女性之美 / 女性角色外观图鉴及对应贡献者**（[GladosAI/female-appearance-atlas](https://github.com/GladosAI/female-appearance-atlas)），程序代码 **MIT**，图文数据 **[CC BY-NC 4.0（署名—非商业性使用 4.0 国际）](https://creativecommons.org/licenses/by-nc/4.0/)**（其中 6 张大都会博物馆照片为 **CC0-1.0** 例外）；详见 [data/atlas/NOTICE.md](data/atlas/NOTICE.md)。
- **设计参考**：服务端按需代理策略灵感来自澜资的 `gen-ai-pose-image`（源码全部独立重写）。

## Star 趋势

<a href="https://www.star-history.com/#YuChenLiao/dsh-comfyui-workbench&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=YuChenLiao/dsh-comfyui-workbench&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=YuChenLiao/dsh-comfyui-workbench&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=YuChenLiao/dsh-comfyui-workbench&type=Date" />
  </picture>
</a>

## License

MIT
