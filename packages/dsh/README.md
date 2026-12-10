# `dsh-plugin-comfyui-workbench`

DSH（DeepSeek Harness）的 ComfyUI 工作台插件，**零外部运行时依赖、单包内联、开箱即用**。

> 二次开发者如需纯 Node 核心引擎与 TypeScript 类型声明，请使用 [`agent-comfyui-workbench-core`](https://www.npmjs.com/package/agent-comfyui-workbench-core)。

## 特性

- **零外部运行时依赖（`dependencies: {}`）**：`@cwb/core` 核心引擎已完全内联进 `lib/**`，并随包自带 `data/` 只读元数据（Danbooru、外观图鉴、姿势、衣装、角色库）与 `samples/` 示例工作流，安装即用。
- **开箱即用的 DSH 宿主挂载**：附带 `cordis.patch.yml`（13 条可独立开关 entry）、`icon.svg`、`./client` Web 工作台与对话流原生卡片（`ToolRunCard` / `ComposerStatusDot`）。
- **兼容既有配置与个人数据**：默认数据目录保持 `~/.dsh-comfyui-workbench`，与 GitHub 源码安装版配置、工作流和个人素材库无缝互通。

## 在 DSH 中安装

```bash
dsh plugin add dsh-plugin-comfyui-workbench
```

（请勿在同一 DSH profile 中同时启用 GitHub 版 `dsh-comfyui-workbench` 与 `dsh-plugin-comfyui-workbench`。）

## 导出入口

- `.`：包根入口（`./lib/index.js`）
- `./client`：浏览器端 `__ModuleLoader__` 工作台与槽位入口（`./lib/client.js`）
- `./gallery`、`./workflow`、`./tags`、`./poses`、`./costumes`、`./characters`、`./materials`、`./generate`、`./edit`、`./sync-wait`、`./danbooru`、`./terminal`：12 条可独立开关的组件入口
- `./icon`：插件图标（`./icon.svg`）

## 许可

- 代码：[MIT](./LICENSE)
- 随包元数据 `data/` 保留各自上游署名与许可（见 `data/*/NOTICE.md` 与 `data/danbooru/LICENSE`）。
