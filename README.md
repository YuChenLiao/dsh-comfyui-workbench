# dsh-comfyui-workbench

**中文** · [English](README.en.md)

![dsh-comfyui-workbench](docs/screenshots/hero-banner.webp)

给 [DSH](https://github.com/deepseek-ai) 的 ComfyUI 工作台：**把本机的 ComfyUI 工作流交给模型调用**，并在对话流原生呈现进度、潜空间预览与产物交付。面向用户的界面收口为五大顶层面板：**资产库、工作流管理、素材库（统一聚合个人素材 / 外观图鉴 / 衣装 / 姿势 / 角色）、标签库、ComfyUI 终端** —— 不内置平行生图前端，想手动出图直接回 ComfyUI。

> 本插件是 [`dsh-comfyui-album`](https://github.com/YuChenLiao/dsh-comfyui-album) 的继任者，建议卸载旧相册以避免重复入口；迁移见 [配置与开发指南](docs/configuration-and-architecture.md)。

---

## 3 分钟高频速查（`run / batch / rerun / workflow / assets`）

| 场景 | 高频调用 / 入口 | 关键规则与边界 |
| --- | --- | --- |
| **挑模板 / 体检 / 盘点模型** (`workflow`) | `comfyui_workflow` · `workflowId` · `audit: true` · `models: true \| 'lora'` · `refresh: true` | `audit` 与 `Doctor` 同时覆盖 `CheckpointLoaderSimple` 与 `UNETLoader` / `DiffusionModelLoader`（Flux / Anima / MOSS / Qwen），自动跳过 `{{...}}` 占位符；`/object_info` 缓存 30s 短 TTL，新放入 LoRA 免改 schema、免重启，缺模型或未知 LoRA 报错时自动刷新重检 |
| **执行单次出图** (`run`) | `comfyui_run { workflow: { id }, preset?, vars?, outputPath?, tags?, wait? }` | 优先用模板 `id` + `vars`；服务未起时自动懒拉起（本机回环撞非 ComfyUI 端口时自动顺延换端口并全链路跟随）；`outputPath` 传相对路径时强制按当前会话项目根（`sessionDir`）解析，无会话根时直接拒绝；默认异步推回，含 `/ws` 采样百分比与内存潜空间预览 |
| **批量 / 网格扫参** (`batch`) | `comfyui_run_batch { workflow: { id }, grid: { cfg: [5, 7], ... } }` 或 `runs: [...]` | 同工作流分组连跑避免反复重载底模；最多 20 条，单条失败不连累整批，最终汇总通知一次 |
| **基于产物重跑 / 变体** (`rerun`) | `comfyui_rerun { from: "<图片或sidecar>", vars?, seed?, count? }` | 从产物旁 `<文件>.json` sidecar 读 `workflowId` / `vars` / `seed`，自动匹配 `seed` / `noise_seed` 槽位；自定义输出节点 / 路径工作流只要 `/history` 有输出一律经 `/view` 拉回目标目录并补齐 sidecar，拉不回时显式告警 |
| **资产浏览与多根治理** (`assets`) | 资产库面板 · `GET /items` · `excludeRoots` / `autoRoots` | 支持图片/视频/音频、回收站（缩略图 + 恢复/清空）、双图对比与涂蒙版；支持 `excludeRoots`（排除 profile `cwd`、`QQ` 等目录）、`autoRoots` 开关、规范路径折叠及可选 `?contentDedupe=1` SHA-256 去重 |

---

## 安装与基础配置

```sh
# 发布态
dsh plugin --profile desktop add github:YuChenLiao/dsh-comfyui-workbench

# 本地开发
dsh plugin --profile desktop add link:D:/dsh/dsh-comfyui-workbench
```

装完重启 DSH。`cordis.patch.yml` 会挂载 13 条可独立开关的 entry（`core` + 12 个组件），常用配置项如下（完整 25+ 配置项表见 [配置与开发指南](docs/configuration-and-architecture.md)）：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `baseUrl` | `http://127.0.0.1:8188` | ComfyUI 地址；本机回环撞非 ComfyUI 端口时启动自动换端口并动态跟随 |
| `outputDir` | `null` | 留空落到 `<会话工作区>/comfyui-output`；`outputPath` 相对路径强制按会话项目根解析 |
| `excludeRoots` / `autoRoots` | `[]` / 全开 | 排除 `cwd` / `QQ` 等自动根；可按需关闭 `cwd` / `workspaces` / `comfyOutput` |
| `autoStart` / `idleShutdownMs` | `true` / `0` | 按需懒拉起；默认 `0` 不空闲回收；只管理自己拉起的进程，外部实例永不动 |
| `progressStream` / `runWait` | `true` / `'async'` | `/ws` 实时进度与潜空间预览、默认异步等待（可在工作流管理面板实时切换） |
| `disabledComponents` | `[]` | 单独停用指定面板或工具（`tool.sync-wait` 仅能通过此项关闭） |

---

## 五大面板与十四个工具导航

- **五大顶层面板**：`资产库` · `工作流管理`（含五项环境自检 `Doctor` 与一键基础模板）· `素材库`（个人素材库 + 外观图鉴 7,539 词条/246 组合卡 + 衣装 1,407+1,320 + 姿势 288 组 + 角色 20 设定板）· `标签库`（Danbooru 99,372 条）· `ComfyUI 终端`
- **十四个模型工具**：
  - 生图与执行：`comfyui_workflow`、`comfyui_run`、`comfyui_run_batch`、`comfyui_rerun`、`comfyui_runs`、`comfyui_node_search`、`comfyui_compose`、`comfyui_workflow_edit`
  - 素材与标签：`comfyui_material`、`comfyui_character`、`comfyui_costume`、`comfyui_pose`、`danbooru_lookup`、`danbooru_sync`

---

## 专题文档导航

- **面板、素材中心与产物详述**：[docs/panels-and-materials.md](docs/panels-and-materials.md)（资产库筛选/NSFW/回收站、工作流管理、统一素材中心与图鉴/个人库、Danbooru 索引与镜像、终端与端口换绑）
- **配置参考、架构设计与开发指南**：[docs/configuration-and-architecture.md](docs/configuration-and-architecture.md)（完整配置字段、13 条 entry、三张 Mermaid 架构/数据流/边界图、目录结构与开发命令）
- **演进规划与设计文档**：[docs/roadmap-v0.9-v1.x.md](docs/roadmap-v0.9-v1.x.md) · [docs/design.md](docs/design.md) · [CHANGELOG.md](CHANGELOG.md)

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
