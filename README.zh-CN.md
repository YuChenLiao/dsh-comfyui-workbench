# dsh-comfyui-workbench

[English](README.md) · **简体中文**

[![MCP](https://img.shields.io/badge/MCP-Compatible-6e40c9)](packages/mcp/README.md)
[![npm mcp](https://img.shields.io/npm/v/comfyui-workbench-mcp?color=cb3837&label=mcp)](https://www.npmjs.com/package/comfyui-workbench-mcp)
[![npm core](https://img.shields.io/npm/v/agent-comfyui-workbench-core?color=cb3837&label=core)](https://www.npmjs.com/package/agent-comfyui-workbench-core)
[![npm dsh](https://img.shields.io/npm/v/dsh-plugin-comfyui-workbench?color=cb3837&label=dsh)](https://www.npmjs.com/package/dsh-plugin-comfyui-workbench)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](package.json)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

让任意 AI Agent（**Cursor / Codex / VS Code / Antigravity / DSH**）直接驱动 **ComfyUI**——扔进任意工作流 JSON 或原图 PNG 自动反推输入输出 Schema，同时兼容**本机显卡与零显卡托管云（Comfy Cloud / RunningHub / 自定义反代）**。不在插件里套壳复制节点画布：需要手动连节点时随时回 ComfyUI，Agent 只负责选型、调参、扫参、重跑与产物治理。

![dsh-comfyui-workbench](docs/screenshots/hero-banner.webp)

---

## 30 秒上手

按你的使用场景直接选一条入口：

### 方式一（最广受众）：作为 MCP Server 接入 Cursor / Codex / VS Code / Antigravity

通过独立包 **[comfyui-workbench-mcp](packages/mcp/README.md)** 零 DSH 依赖运行（提供 15 个标准 MCP 工具、`notifications/progress` 实时进度、`AbortSignal` 取消与 `cwb://skill/*` 资源）：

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

- **本机 ComfyUI**：开箱自动探测并按需懒拉起本机实例（也可用 `--comfy-url http://127.0.0.1:8188` 指定）。
- **无显卡云端模式**：传 `--mode cloud` 并配置 `CWB_CLOUD_PROVIDER` / `CWB_CLOUD_ENDPOINT` / `CWB_CLOUD_API_KEY`（支持 **Comfy Cloud**、**RunningHub** 与自定义 GPU 反代），或自动复用 `~/.dsh-comfyui-workbench/cloud-profiles.json` 中的多档案配置。
- **Streamable HTTP、工具集分档与多平台清单**：支持 `npx -y comfyui-workbench-mcp --transport http --port 3188 --token <secret>`；在非懒加载 MCP 宿主中可传 `--toolset core`（8 工具）或 `--toolset lite`（5 工具 + 精简指令）降低静态起步税；Cursor / Antigravity / Codex / VS Code 现成配置模板见 [packages/mcp/manifests/](packages/mcp/manifests/)。

### 方式二（完整可视化工作台）：作为 DSH 插件安装

```sh
dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
```

单包零外部运行时依赖，安装后解锁完整可视化界面：**6 大顶层面板**（资产库、工作流管理、素材库、标签库、云端配置、ComfyUI 终端）、**对话流实时潜空间预览卡片**、**涂抹蒙版与红笔圈选灯箱**，以及**多根资产库治理**。

### 方式三（二次开发 / 自研 Agent 集成）：直接引入纯 Node 核心引擎

```sh
npm install agent-comfyui-workbench-core
```

将工作流 IO 反推、抗中断执行状态机、素材检索与统一 `WorkbenchDriver` 驱动抽象直接嵌入你的 CLI、服务或 Agent 运行时，详见 [packages/core/README.md](packages/core/README.md)。

---

## 可视化界面预览（DSH 模式）

### 对话流实时出图与潜空间预览（5× 加速）

![对话流实时出图与潜空间预览演示](docs/screenshots/demo-chat-gen.webp)

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/01-gallery-panel.webp" alt="资产库面板" width="300" /><br /><sub><b>资产库与多根去重</b>：按生成参数筛选、合并同图副本</sub></td>
    <td align="center"><img src="docs/screenshots/03-workflow-admin.webp" alt="工作流管理面板" width="300" /><br /><sub><b>工作流管理与自检</b>：按底模分组、<code>Doctor</code> 体检与云端绑定</sub></td>
    <td align="center"><img src="docs/screenshots/04-materials-hub.webp" alt="统一素材库面板" width="300" /><br /><sub><b>可插拔素材中心</b>：个人库、图鉴、衣装、姿势与角色设定</sub></td>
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

## 核心工作流闭环

不把原始节点 ID 或上千行工作流 JSON 直接丢给大模型，而是收口为四条高频闭环：

1. **扔进任意 JSON / PNG → 自动反推结构化 Schema**：支持导入 ComfyUI API JSON、UI JSON 或内嵌工作流的原图 PNG；自动识别提示词、模型、尺寸与图像/蒙版槽位（覆盖 Checkpoint / Flux / UNET / 视频图），联机自动从 `/object_info` 补全枚举与范围，并支持每条工作流伴生 `<id>.skill.md` 操作经验与 `.cwb.zip` 脱敏整包分享。
2. **对话实时潜空间预览与网格扫参**：出图期间实时返回排队位次、采样百分比与内存潜空间预览帧；`comfyui_run_batch` 支持参数网格展开，并按工作流分组连跑避免反复重载底模、单条失败不连累整批。
3. **基于产物 Sidecar 一键重跑变体**：每次成图自动写出可追溯的 `<file>.json` sidecar（含 `workflowId`、`vars`、`seed` 与多图 `artifacts` 清单），支持拿任意产物（含多图副图）直接 `comfyui_rerun` 出变体，并支持路径与 SHA-256 资产去重。
4. **多云端免重启热切换**：通过 DSH 与 `comfyui-workbench-mcp` 共用的 `cloud-profiles.json` 或 `CWB_CLOUD_*` 环境变量，在本机 ComfyUI、**Comfy Cloud**、**RunningHub** 与自定义 GPU 反代间免重启热切，并在 `/view` 跨域 `302` 重定向时自动剥离鉴权头防密钥泄漏。

同时，内置素材体系基于**可插拔开放契约（`cwb-material-pack/v1`）**：随包仅携带元数据（Danbooru 中文标签、外观图鉴、衣装、姿势、角色设定），图像经服务端按需代理缓存且绝不随包分发，并配齐可写个人素材库。

---

## 架构设计与工程壁垒（Engineering Highlights）

```mermaid
flowchart LR
  H1["MCP Server (Cursor / Codex / Antigravity)"] --> C["@cwb/core (零运行时依赖): IO 反推 / 执行状态机 / WorkbenchDriver"]
  H2["DSH 插件 (6 大可视化面板)"] --> C
  H3["独立 CLI 与二次开发 SDK"] --> C
  C --> B1["本机 ComfyUI"]
  C --> B2["Comfy Cloud 与自定义反代"]
  C --> B3["RunningHub"]
```

### 为什么不是又一个 ComfyUI 套壳脚本

- **不复制节点画布**：从末端输出节点反向可达性遍历裁剪孤立僵尸节点，将联动参数收拢为一对多 `bind` 数组并固化类型 Schema，把真正需要可视化连线的部分留给原生 ComfyUI。
- **抗中断与超时的执行状态机**：客户端 `AbortSignal` 取消或下载阶段 `output_timeout` 绝不丢弃在途任务——保留活跃追踪并自动移交后台收图池（`watcher-pool`），配合 `RunRegistry` 终态单调防回退、单飞收集与 `<file>.json` sidecar 溯源，避免重复下载和状态回滚。
- **统一多端驱动契约**：本机直连、原生云端协议（支持 `apiPrefix`、`/history_v2` + `/api/jobs` 兜底与 `/view` 302 跨域剥离鉴权头）以及节点覆写型云端（`RunningHub` `nodeInfoList`）共用同一套 `WorkbenchDriver` 抽象，并由 `driver-contract` 与 `cloud-e2e-matrix` 契约测试矩阵联合兜底。
- **严格的 Monorepo 边界门禁**：`@cwb/core` 内部 12 域单向 DAG 约束由 ESLint 与 `tests/arch.mjs`（[scripts/arch-boundaries.mjs](scripts/arch-boundaries.mjs)）双重锁死；`@cwb/core` 与 DSH 根包保持零外部运行时依赖（`@modelcontextprotocol/sdk` 严格隔离在 `packages/mcp`），本机 ComfyUI 采用按需懒拉起且永不关闭用户手动启动的外部实例。

### IO 反推 v2.1 与 Token 经济性实测（60 份真实工作流）

基于本机 **60 份真实 ComfyUI API 工作流**实测（小型 ≤15 节点 30 份、中型 16–45 节点 22 份、大型/超大型 46–247 节点 8 份）：

| 指标 | 优化前 | 优化后（`v0.11.2`） | 变化 |
| --- | --- | --- | --- |
| 235 KB 内置词库异常模板单次 `inspect`（`civitai-marduk191-animaginexl3-2`） | 67,731 tok | `surface` **2,232 tok** / `brief` **913 tok** | **-96.7% ~ -98.7%** |
| 60 份样本 `prompt` 槽位自动命中率 | 44/60 (73.3%) | **50/60 (83.3%)** | **+6 份真实工作流** |
| 30 份小型工作流（≤15 节点）`inspect` 均值 | 1,093 tok (`all`) | **489 tok (`brief`)** | **-55.3%**（已低于压缩 API JSON 均值 526 tok） |
| 启用小工作流可一跳直跑（`readyToRun: true`） | 无标记（两跳） | **13/14** | 直接省去整轮 `inspect` 往返 |
| 28 份启用模板 `list` 总体积 | 17,623 tok（全量） | **9,784 tok（`compact: true`）** | **-44.5%**（可叠加 `limit`/`offset` 分页） |
| MCP 静态起步税（非懒加载宿主） | 16,885 tok（`full`, 15 工具） | **11,217 tok（`core`, 8 工具）** / **3,764 tok（`lite`, 5 工具）** | **-33.6% / -77.7%** |

> **客观说明**：在 ≤15 节点小工作流单次出图场景下，主要收益来自 `readyToRun: true` 免 `inspect` 一跳直跑与 `--toolset lite` 削减静态工具税，而非图裁剪；在复杂工作流多轮调参/扫参场景下，IO 反推把 `/object_info` 消解留在内存，并让每次提交的 Output Tokens 稳定在 ~40–120 tokens（同时保证 `1:N` 联动绑定与 RunningHub `nodeInfoList` 映射不出错）。

---

## 文档导航

全部 39 项配置字段、环境变量、面板细节与开发门禁清单均收口在 `docs/`：

- **[docs/README.md](docs/README.md)**：文档中心与按角色阅读路线
- **[docs/architecture.md](docs/architecture.md)**：轻量化 Monorepo 拓扑、12 域 DAG、防腐层契约与 `@cwb/core` 独立复用
- **[docs/execution-and-workflows.md](docs/execution-and-workflows.md)**：工作流 IO 反推 v2、取消转后台、实时进度与下载超时状态机
- **[docs/configuration.md](docs/configuration.md)**：全部 39 项配置参考、环境变量、13 条 entry、14 组件与迁移指南
- **[docs/panels-and-materials.md](docs/panels-and-materials.md)**：面板交互、开放素材契约（`cwb-material-pack/v1`）与多根资产治理
- **[docs/development.md](docs/development.md)**：目录速查、开发命令、门禁矩阵与多包发布流程
- **[docs/roadmap-v0.10-v1.x.md](docs/roadmap-v0.10-v1.x.md)** · **[CHANGELOG.md](CHANGELOG.md)** · **[历史归档](docs/archive/)**

<details>
<summary>DSH 宿主版本兼容矩阵、备用安装方式与旧版迁移指南</summary>

### 备用 DSH 安装方式与迁移

- **GitHub 源码安装**：
  ```sh
  dsh plugin --profile desktop add github:YuChenLiao/dsh-comfyui-workbench
  ```
- **本地源码开发挂载**：
  ```sh
  dsh plugin --profile desktop add link:D:/dsh/dsh-comfyui-workbench
  ```
- **从旧 GitHub 版切换为 npm 版（无损保留数据）**：
  两个包共用 `~/.dsh-comfyui-workbench` 数据目录，请先移除旧包再装 npm 版（不能在同一个 profile 同时启用）：
  ```sh
  dsh plugin --profile desktop remove dsh-comfyui-workbench
  dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
  ```
- **从旧版 `dsh-comfyui-album` 迁移**：本插件已全量吸收其能力，建议卸载旧相册以避免重复入口；详见 [配置参考](docs/configuration.md#五配套插件与迁移指南)。

### DSH 宿主版本兼容矩阵

| 插件版本 | 已验证 DSH / Cordis 版本 | 支持的 ComfyUI 生态 | Node | 说明 |
| --- | --- | --- | --- | --- |
| `0.10.x+` | DSH `0.2.2-rc.5`（Cordis `4.0.2`） / `0.2.3-alpha.2`（Cordis `4.2.0-alpha.1`） / `0.3.0-rc.1`（Cordis `4.2.0`） | Checkpoint / UNET / Flux / 视频图 | `>= 20` | `engines.dsh: ">=0.2.2-rc.5 <0.4.0"`；0.2.x / 0.3.x 适配层物理隔离（`compat/v02.ts` / `compat/v03.ts`），同时兼容 Native 与 PTC 工具注册表、React 18/19 与内置 `sidebarRight` / `dsh-better-sidebar` |
| `0.9.x` | DSH `0.2.2-rc.5` / `0.2.3-alpha.2` | Checkpoint | `>= 20` | 上一版兼容线（同时支持 `Symbol.for('cordis.root')` 与 `ctx.root`） |

</details>

---

## 交流与反馈

- **问题反馈与建议**：欢迎在 [GitHub Issues](https://github.com/YuChenLiao/dsh-comfyui-workbench/issues) 提交 Bug、MCP 宿主适配或新功能想法。
- **QQ 交流反馈群**：[![QQ交流群](https://img.shields.io/badge/QQ%E4%BA%A4%E6%B5%81%E7%BE%A4-868254738-12B7F5?logo=tencentqq&logoColor=white)](https://qm.qq.com/q/vEyF02dVtu)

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

本项目代码采用 **[MITNC-1.0](LICENSE)（MIT + NO CLAUDE License）** ——对除 Anthropic, PBC 以外的所有人沿用 MIT 风格宽松条款；`data/` 下第三方数据集保留各自原授权。

> **关于停止支持 Claude Code 的说明**：鉴于 Anthropic 近期过河拆桥的政策且其公司价值观严重违背开源生态，本项目已切换至 `MITNC-1.0` 许可证，不再维护任何 Claude 相关适配并彻底移除了对 Claude Code 的支持。后续将优先支持开源模型、Gemini 或标准 OpenAI 兼容接口。
