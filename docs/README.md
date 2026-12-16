# `dsh-comfyui-workbench` 文档中心

欢迎查阅 `dsh-comfyui-workbench` 文档体系。仓库采用**轻量化 Monorepo**（根发布壳 + `@cwb/core` + `@cwb/dsh` + `packages/mcp` 独立 MCP 适配壳）、`WorkbenchDriver` 本地/云端双层驱动抽象与运行链路加固架构，全仓文档按**角色分层 + 单一事实来源（SSOT）**编排。

---

## 按角色阅读路线

| 你是谁 / 想做什么 | 推荐阅读顺序 |
| --- | --- |
| **普通用户 / DSH 插件使用者** | [首页概览（English）](../README.md) · [简体中文](../README.zh-CN.md) → [面板与素材 / 标签库详述](panels-and-materials.md) → [配置参考与 Entry 清单](configuration.md) |
| **模型调用 / Prompt 编排 / 工作流调优** | [运行时核心 Skill（`workbench.skill.md`）](../packages/core/src/foundation/workbench.skill.md) · [MCP Skill](../packages/mcp/SKILL.md) → [工作流 IO 引擎 v2 与执行链路](execution-and-workflows.md) → [面板与素材 / 标签库详述](panels-and-materials.md) |
| **架构理解 / 二次开发 / AI 协作者** | [Monorepo 架构全景](architecture.md) → [工作流 IO 引擎 v2 与执行链路](execution-and-workflows.md) → [开发者与门禁指南](development.md) |
| **演进规划与历史背景** | [后续演进产品企划书（v0.10 → v1.x）](roadmap-v0.10-v1.x.md) · [CHANGELOG](../CHANGELOG.md) · [v0.9 企划归档](archive/roadmap-v0.9-v1.x.md) · [早期设计归档](archive/design.md) · [工具瘦身 RFC 归档](archive/tool-consolidation-plan.md) |

---

## 文档地图与单一事实来源（SSOT）

为避免同一份规则在多篇文档里各写一套并随着代码演进发生漂移，各文档职责边界约定如下：

| 文档 | 定位 | 单一事实来源（由本篇权威维护） |
| --- | --- | --- |
| [README.md](../README.md) / [README.zh-CN.md](../README.zh-CN.md) | 英中文入口页 | 30 秒三入口上手、4 大核心闭环、Mermaid 架构与 Engineering Highlights、数据来源与致谢、开源协议 |
| [configuration.md](configuration.md) | 配置与部署参考 | 全部 41 项 `Settings` 字段与边界、环境变量优先级、运行时热开关、13 条 Cordis entry 与 14 组件 ID、迁移与配套插件 |
| [panels-and-materials.md](panels-and-materials.md) | 界面与素材域详述 | 6 大面板交互规范（含「云端配置」）、`MaskEditor` 三模式、多根/去重/NSFW/回收站规则、`cwb-material-pack/v1` 开放契约与安全护栏、Danbooru、终端与端口换绑 |
| [architecture.md](architecture.md) | Monorepo 架构全景 | Monorepo 四包划分（根壳 / `@cwb/core` / `@cwb/dsh` / `packages/mcp`）、12 域单向 DAG、`HostContractError` 双向防腐层、`WorkbenchDriver` 5 域与双云端驱动契约、构建流水线与 MCP 独立复用 |
| [execution-and-workflows.md](execution-and-workflows.md) | 核心引擎与执行状态机 | IO 反推引擎 v2、`/object_info` 渐进增强、`.schema.json`/`.skill.md` 持久化、双云端驱动执行链路、实时进度、宿主 `AbortSignal` 转后台、终态单调性与 `output_timeout` 容错矩阵 |
| [development.md](development.md) | 工程与门禁指南 | 目录映射、开发/打包/数据/验收脚本、ESLint + `arch.mjs` + `arch-write-routes.mjs` + 构建门禁、高频改动 Checklist、历史踩坑红线 |
| [roadmap-v0.10-v1.x.md](roadmap-v0.10-v1.x.md) | 演进路线图 | `v0.10.2` 基线收口、`v0.11.0` 双破圈（`comfyui-workbench-mcp` 多 Harness 薄壳 + 无卡托管云双层接入）、`v0.12.x` 高阶深化与独立后端 `comfyui-workbench-server` 轨道 |
| [workbench.skill.md](../packages/core/src/foundation/workbench.skill.md) / [MCP SKILL.md](../packages/mcp/SKILL.md) | 模型运行时知识层 | 注册给 DSH Agent、MCP `instructions` 与 `cwb://skill/workbench` 的统一操作心智（四层分工、云端能力矩阵、标准路径、常见误用、执行与安全规则） |
| [archive/](archive/) | 只读历史归档 | 已完成历史阶段的原始设计稿（[design.md](archive/design.md)）、工具合并讨论（[tool-consolidation-plan.md](archive/tool-consolidation-plan.md)）与上一代路线图（[roadmap-v0.9-v1.x.md](archive/roadmap-v0.9-v1.x.md)），仅作溯源参考 |
