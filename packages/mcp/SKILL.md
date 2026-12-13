# ComfyUI Workbench MCP Skill

本指南面向通过 MCP 接入 `comfyui-workbench-mcp` 的 AI 宿主（Claude Code / Cursor / Codex / Antigravity / VS Code Copilot）。工作台把本机 ComfyUI 或托管云（Comfy Cloud / 算力反代 / RunningHub）封装为 15 个标准工具，并将结构、变量与产物职责严格分层：

| 层 | 在哪 | 规矩 |
|---|---|---|
| 模板 | `workflows/` 下的 **API 格式** JSON（`.meta.json` 存启用/备注/`presets`；`.schema.json` 存固化槽位；`.skill.md` 存专属经验） | 改参数用 `vars`；要把新值、`.schema.json` 或 `.skill.md` **存回模板**才用 `comfyui_workflow_edit` |
| 变量 | 模板的输入面 | `comfyui_run` 的 `vars`（可用 `preset` 铺底），键名来自 `inputs`（支持 1:N `bind` 联动） |
| 产物 | `outputDir` + 同名 `.json` sidecar | 只读，sidecar 是复现凭据；`tags` 会写进 sidecar 与资产索引 |
| 素材 | 统一素材中心（外观图鉴 + 个人素材库 + 衣装 1407+1320 + 姿势 288 组 + 角色 20 设定板）+ Danbooru 99372 标签 | 外部库只读按需代理；全部可经 `comfyui_material` 检索并接入 `comfyui_compose` |

## 第一次接入或排障（无 UI 环境必读）

1. 先调 `comfyui_doctor({ action: "check" })` 确认当前算力模式（`local` / `cloud`）、服务连通、`capabilities` 与工作流状态。
2. 若在 `local` 模式找不到地址，调 `comfyui_doctor({ action: "discover" })` 扫描本机 `:8188` / `:8000` 与安装目录。
3. 若工作流库为空，调 `comfyui_doctor({ action: "bootstrap" })` 按当前可用底模自动生成开箱模板。

## 跑一次图的标准路径

1. `comfyui_workflow` 列清单挑模板（找吃图模板传 `{ inputs: "image" }`）。
2. 首次使用或遇 `workflow_skill_unread` 时，先调 `comfyui_workflow({ workflowId, section: "skill" })`（或完整 `workflowId`）读专属 `skill` 与 `inputs` 槽位，拿到 `skillAck`。
3. 需要配参考图、姿势线稿或角色三视图时，用 `comfyui_material` / `comfyui_pose` / `comfyui_costume` / `comfyui_character` + `comfyui_compose` 组装调用参数。
4. 调 `comfyui_run({ workflow: { id, skillAck? }, preset?, vars, tags? })` 执行出图；批量扫参用 `comfyui_run_batch`，基于 sidecar 做变体用 `comfyui_rerun`。
5. 若当前连接的是节点覆写型云端（如 RunningHub，`capabilities.objectInfo === false`），`vars` 直接映射到云端 `nodeInfoList`；需要修改结构时仅在本地标准 ComfyUI 模式可用。
