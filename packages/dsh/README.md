# `dsh-plugin-comfyui-workbench`

[![npm version](https://img.shields.io/npm/v/dsh-plugin-comfyui-workbench?color=cb3837&label=npm)](https://www.npmjs.com/package/dsh-plugin-comfyui-workbench)
![DSH](https://img.shields.io/badge/DSH-0.2.2--rc.5%20%7C%200.2.3--alpha.2-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20-339933)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/YuChenLiao/dsh-comfyui-workbench/blob/main/LICENSE)

让 AI 对话直接驱动你本机的 ComfyUI 工作流：聊天框里实时看采样进度与潜空间预览，成图自动入库、支持对比与一键重跑；想手动连节点时直接回 ComfyUI，**零外部运行时依赖、单包开箱即用**。

![dsh-plugin-comfyui-workbench](https://raw.githubusercontent.com/YuChenLiao/dsh-comfyui-workbench/main/docs/screenshots/hero-banner.webp)

### 对话流实时出图演示（5× 加速）

![对话流实时出图与潜空间预览演示](https://raw.githubusercontent.com/YuChenLiao/dsh-comfyui-workbench/main/docs/screenshots/demo-chat-gen.webp)

<table>
  <tr>
    <td align="center"><img src="https://raw.githubusercontent.com/YuChenLiao/dsh-comfyui-workbench/main/docs/screenshots/01-gallery-panel.webp" alt="资产库面板" width="290" /><br /><sub><b>资产库与多根去重</b>：参数筛选、合并副本</sub></td>
    <td align="center"><img src="https://raw.githubusercontent.com/YuChenLiao/dsh-comfyui-workbench/main/docs/screenshots/03-workflow-admin.webp" alt="工作流管理面板" width="290" /><br /><sub><b>工作流管理与自检</b>：底模分组、<code>Doctor</code> 体检</sub></td>
    <td align="center"><img src="https://raw.githubusercontent.com/YuChenLiao/dsh-comfyui-workbench/main/docs/screenshots/04-materials-hub.webp" alt="统一素材库面板" width="290" /><br /><sub><b>统一素材库</b>：图鉴、衣装、姿势与角色</sub></td>
  </tr>
</table>

<details>
<summary>查看更多界面截图：详情灯箱 · 99,372 条 Danbooru 中文标签库</summary>

<table>
  <tr>
    <td align="center"><img src="https://raw.githubusercontent.com/YuChenLiao/dsh-comfyui-workbench/main/docs/screenshots/02-lightbox-detail.webp" alt="资产详情灯箱" width="440" /><br /><sub><b>详情灯箱与重跑</b>：完整提示词、双图对比、涂蒙版与一键变体</sub></td>
    <td align="center"><img src="https://raw.githubusercontent.com/YuChenLiao/dsh-comfyui-workbench/main/docs/screenshots/05-tags-library.webp" alt="Danbooru 中文标签库" width="440" /><br /><sub><b>Danbooru 中文标签库</b>：99,372 条中英标签与语义大类筛选</sub></td>
  </tr>
</table>

</details>

---

## 一键安装

```sh
dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
```

安装后重启 DSH 即可使用。默认数据目录保持 `~/.dsh-comfyui-workbench`，与 GitHub 源码版无缝互通。

> **老用户无损切换提示**：请勿在同一 DSH profile 中同时启用 GitHub 版 `dsh-comfyui-workbench` 与本 npm 包，否则会产生重复入口。先移除旧版再安装本包，既有配置、工作流与个人素材库会自动保留：
> ```sh
> dsh plugin --profile desktop remove dsh-comfyui-workbench
> dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
> ```

---

## 宿主版本兼容矩阵

| 插件版本 | 已验证 DSH / Cordis 版本 | 支持的 ComfyUI 生态 | Node | 说明 |
| --- | --- | --- | --- | --- |
| `0.10.x` | DSH `0.2.2-rc.5`（Cordis `4.0.2`） / `0.2.3-alpha.2`（Cordis `4.2.0-alpha.1`） | Checkpoint / UNET / Flux / 视频图 | `>= 20` | 单包零依赖开箱即用；需宿主 `slots`，`dsh-better-sidebar` 可选 |
| `0.9.x` | DSH `0.2.2-rc.5` / `0.2.3-alpha.2` | Checkpoint | `>= 20` | 旧版兼容线（已适配 `Symbol.for('cordis.root')` 与 `ctx.root`） |

---

## 核心能力

- **对话原生出图**：支持单图、批量网格扫参与基于成图一键变体；聊天流卡片实时展示采样进度与内存潜空间预览。
- **自动理解工作流**：支持导入 API / UI JSON 与 ComfyUI 原图 PNG，自动提取提示词、模型、尺寸与图像/蒙版槽位。
- **内置创意素材库**：随包提供 99,372 条 Danbooru 中文标签、7,539 条外观图鉴（含 246 套角色搭配）、衣装、姿势线稿与角色设定板，并支持本地可写个人库与 ZIP 导入导出。
- **全资产治理**：图片/视频/音频统一浏览、回收站恢复、双图对比、涂蒙版重绘与 SHA-256 去重。
- **五大顶层面板与十四项模型工具**：`资产库` · `工作流管理` · `素材库` · `标签库` · `ComfyUI 终端`，完整说明见 [仓库文档中心](https://github.com/YuChenLiao/dsh-comfyui-workbench/blob/main/docs/README.md)。

---

## 二次开发与源码

- **源码仓库**：[YuChenLiao/dsh-comfyui-workbench](https://github.com/YuChenLiao/dsh-comfyui-workbench)
- **配置参考（38 项）**：[docs/configuration.md](https://github.com/YuChenLiao/dsh-comfyui-workbench/blob/main/docs/configuration.md)
- **更新日志**：[CHANGELOG.md](https://github.com/YuChenLiao/dsh-comfyui-workbench/blob/main/CHANGELOG.md)
- **纯 Node 核心引擎（面向 MCP / CLI / 自定义宿主二开）**：[`agent-comfyui-workbench-core`](https://www.npmjs.com/package/agent-comfyui-workbench-core)

---

## 数据来源与许可

**以下数据集均非本项目产出**，图片不随包分发（仅元数据随包，图像经服务端代理按需缓存），各自保留原授权条款：

- **Danbooru 中文标签库（99,372 条）**：来自 [amenorira/danbooru-tags-data-zh](https://github.com/amenorira/danbooru-tags-data-zh)（MIT，© 2026 amenorira），语义分组来自 Danbooru `tag_groups` wiki（91 组 / 15,064 条）；详见 `data/danbooru/NOTICE.md`。
- **姿势库（288 组 / 1,439 角度）与衣装库（COSTUME-DB-01，写实 1,407 / 动画 1,320）**：原始素材出自 **ギア**（[@giaaibusi](https://x.com/giaaibusi)）[AI Pose Gallery](https://ai-pose-gallery.pages.dev/) / [AI Costume Gallery](https://ai-costume-gallery.pages.dev)，中文译名、分类与英文关键词来自 **Anhao**（[anhao/ai-pose-gallery-zh](https://github.com/anhao/ai-pose-gallery-zh)）；**姿势库不得商用，衣装库禁止再分发图像数据**，详见 `data/poses/NOTICE.md` 与 `data/costumes/NOTICE.md`。
- **角色库（20 个 AI 娘设定板 / 100 切片）**：出自 **lmy414** 的 [ai-chan-sheets](https://github.com/lmy414/ai-chan-sheets)（具体作者见上游 `制作清单.json`），采用 **CC BY-NC-SA 4.0（非商业参考、禁止商用及再分发图像）**；详见 `data/characters/NOTICE.md`。
- **外观图鉴（7,539 词条 / 219 类别 / 246 组合卡 / 781 拼图板）**：出自 **女性之美 / 女性角色外观图鉴及对应贡献者**（[GladosAI/female-appearance-atlas](https://github.com/GladosAI/female-appearance-atlas)），程序代码 **MIT**，图文数据 **[CC BY-NC 4.0（署名—非商业性使用 4.0 国际）](https://creativecommons.org/licenses/by-nc/4.0/)**（其中 6 张大都会博物馆照片为 **CC0-1.0** 例外）；详见 `data/atlas/NOTICE.md`。
- **代码许可**：[MITNC-1.0](https://github.com/YuChenLiao/dsh-comfyui-workbench/blob/main/LICENSE)（MIT + NO CLAUDE License）。鉴于 Anthropic 近期过河拆桥的政策且其公司价值观严重违背开源生态，本项目不再维护 Claude 相关适配并已移除对 Claude Code 的支持，优先支持开源模型、Gemini 或标准 OpenAI 兼容接口。
