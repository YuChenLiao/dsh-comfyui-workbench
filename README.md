# dsh-comfyui-workbench

**中文** · [English](README.en.md)

![dsh-comfyui-workbench](docs/screenshots/hero-banner.webp)

给 [DSH](https://github.com/deepseek-ai) 的 ComfyUI 工作台：**把本机的 ComfyUI 工作流交给模型调用**，并在对话流原生呈现进度、潜空间预览与产物交付。面向用户的界面收口为五大顶层面板：**资产库、工作流管理、素材库（统一聚合个人素材 / 外观图鉴 / 衣装 / 姿势 / 角色）、标签库、ComfyUI 终端** —— 不内置平行生图前端，想手动出图直接回 ComfyUI。

自 `v0.10` 起采用**轻量化 Monorepo 架构**：根发布壳保持**零运行时依赖**与 100% 向后兼容；纯 Node 核心包 `@cwb/core`（`packages/core`）与 DSH 适配壳 `@cwb/dsh`（`packages/dsh`）解耦，并抽离 `WorkbenchDriver` 双模式驱动边界与 `HostContractError` 显式契约防护。

> 本插件是 [`dsh-comfyui-album`](https://github.com/YuChenLiao/dsh-comfyui-album) 的继任者，建议卸载旧相册以避免重复入口；迁移指南见 [配置参考](docs/configuration.md#五配套插件与迁移指南)。

---

## 3 分钟高频速查（`run / batch / rerun / workflow / materials / assets`）

| 场景 | 高频调用 / 入口 | 关键规则与边界 |
| --- | --- | --- |
| **挑模板 / 体检 / 固化 Schema** (`workflow`) | `comfyui_workflow` · `workflowId` · `audit: true` · `models: true \| 'lora'` · `comfyui_workflow_edit { schema, expectHash }` | IO 反推 v2 自动裁剪孤立僵尸节点、支持 `CFGGuider`/`FluxGuidance`/视频图与 1:N `bind` 联动，联机时用 `/object_info`（30s 短 TTL + 报错热刷新）补全 `enum`/`min`/`max`/`step`/`hint`；`audit` 与 `Doctor` 覆盖 `CheckpointLoaderSimple` 与 `UNETLoader`/`DiffusionModelLoader` 并跳过 `{{...}}` 占位符；支持受控写入 `<id>.schema.json` |
| **执行单次出图** (`run`) | `comfyui_run { workflow: { id }, preset?, vars?, outputPath?, tags?, wait? }` | 优先用模板 `id` + `vars`；服务未起时懒拉起（撞非 ComfyUI 端口自动顺延换端口并全链路跟随）；相对 `outputPath` 强制按 `sessionDir` 解析，无会话根直接拒绝；统一输出 JSON 驱动对话卡片 `/ws` 实时进度与潜空间预览；宿主取消（`AbortSignal`）或同步期 `output_timeout` 自动保留活跃态转后台收图并通知 |
| **批量 / 网格扫参** (`batch`) | `comfyui_run_batch { workflow: { id }, grid: { cfg: [5, 7], ... } }` 或 `runs: [...]` | 同工作流分组连跑避免反复重载底模；最多 20 条，单条失败不连累整批；取消时立即停止后续提交并缩减汇总预期，已提交条目仍转后台并汇总通知一次 |
| **基于产物重跑 / 变体** (`rerun`) | `comfyui_rerun { from: "<图片或sidecar>", vars?, seed?, count? }` | 从产物旁 `<文件>.json` sidecar 读 `workflowId` / `vars` / `seed`，自动匹配 `seed` / `noise_seed` 槽位；自定义输出节点/路径工作流只要 `/history` 有输出一律经 `/view` 拉回并补齐 sidecar，取消时停止后续提交 |
| **检索与写入素材库** (`materials`) | `comfyui_material` · `pack` · `query` · `ref` · `action: 'schema' \| 'create' \| 'update' \| 'upsert_collection' \| 'import_bundle'` | 支持跨库检索、图鉴 246 套搭配与个人库受控写入/ZIP 导入（校验白名单、16 MB、magic bytes 与授权根，外部文本附带安全提示）；支持 `customMaterialPackDirs` 外挂本地包 |
| **资产浏览与多根治理** (`assets`) | 资产库面板 · `GET /items` · `excludeRoots` / `autoRoots` | 支持图片/视频/音频、回收站（缩略图 + 恢复/清空）、双图对比与涂蒙版；支持 `excludeRoots`（排除 profile `cwd`、`QQ` 等）、`autoRoots` 开关、规范路径折叠及 `?contentDedupe=1` SHA-256 去重 |

---

## 安装与基础配置

```sh
# 发布态
dsh plugin --profile desktop add github:YuChenLiao/dsh-comfyui-workbench

# 本地开发
dsh plugin --profile desktop add link:D:/dsh/dsh-comfyui-workbench
```

装完重启 DSH。`cordis.patch.yml` 挂载 13 条可独立开关的 entry（`core` + 12 个组件），并在宿主接口破坏时通过 `HostContractError` 主动暴露告警（`GET /doctor` 与工作台顶部告警条）。常用配置如下（全部 38 项字段见 [配置参考](docs/configuration.md)）：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `baseUrl` | `http://127.0.0.1:8188` | ComfyUI 地址；本机回环撞非 ComfyUI 端口时启动自动换端口并动态跟随 |
| `outputDir` | `null` | 留空落到 `<会话工作区>/comfyui-output`；相对 `outputPath` 强制按会话项目根解析 |
| `excludeRoots` / `autoRoots` | `[]` / 全开 | 排除 `cwd` / `QQ` 等自动根；可按需关闭 `cwd` / `workspaces` / `comfyOutput` |
| `autoStart` / `idleShutdownMs` | `true` / `0` | 按需懒拉起；默认 `0` 不空闲回收；只管理自己拉起的进程，外部实例永不动 |
| `viewTimeoutMs` | `120000` | 单次 `/view` 取产物下载上限（`10s~600s`；超时独立归为 `output_timeout`） |
| `progressStream` / `runWait` | `true` / `'async'` | `/ws` 实时进度与潜空间预览、默认异步等待（可在工作流管理面板实时切换） |
| `mode` | `'local'` | 驱动模式（`local` 默认本机；`remote` 预留对接独立后端 `comfyui-workbench-server`） |
| `disabledComponents` | `[]` | 单独停用指定面板或工具（14 个组件 ID；`tool.sync-wait` 仅能通过此项关闭） |

---

## 五大面板与十四个工具导航

- **五大顶层面板**：`资产库` · `工作流管理`（含 `Doctor` 自检、契约告警与一键基础模板）· `素材库`（个人素材库 + 外观图鉴 7,539 词条/246 组合卡 + 衣装 1,407+1,320 + 姿势 288 组 + 角色 20 设定板）· `标签库`（Danbooru 99,372 条）· `ComfyUI 终端`
- **十四个模型工具**：
  - 生图与执行：`comfyui_workflow`、`comfyui_run`、`comfyui_run_batch`、`comfyui_rerun`、`comfyui_runs`、`comfyui_node_search`、`comfyui_compose`、`comfyui_workflow_edit`
  - 素材与标签：`comfyui_material`、`comfyui_character`、`comfyui_costume`、`comfyui_pose`、`danbooru_lookup`、`danbooru_sync`
  - `@cwb/core` 另提供裸 Node 无关宿主工具工厂 `createCoreTools(driver, options)`，供未来 MCP 等多 Harness 薄壳直接复用。

---

## 文档导航

- **[docs/README.md](docs/README.md)**：文档中心与按角色阅读路线
- **[docs/panels-and-materials.md](docs/panels-and-materials.md)**：五大面板、统一素材中心开放契约（`cwb-material-pack/v1`）与产物机制
- **[docs/configuration.md](docs/configuration.md)**：全部 38 项配置参考、环境变量、13 条 entry、14 组件与迁移指南
- **[docs/architecture.md](docs/architecture.md)**：`v0.10` 轻量化 Monorepo 拓扑、12 域 DAG、`HostContractError`、`WorkbenchDriver` 与 `@cwb/core` 独立复用
- **[docs/execution-and-workflows.md](docs/execution-and-workflows.md)**：工作流 IO 反推引擎 v2、取消信号、实时进度与下载超时状态机
- **[docs/development.md](docs/development.md)**：目录速查、开发命令、ESLint/架构/写路由门禁矩阵与踩坑红线
- **[docs/roadmap-v0.9-v1.x.md](docs/roadmap-v0.9-v1.x.md)** · **[CHANGELOG.md](CHANGELOG.md)** · **[历史归档](docs/archive/)**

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
