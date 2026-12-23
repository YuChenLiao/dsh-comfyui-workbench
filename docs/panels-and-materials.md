# 面板与素材 / 标签库专题详述

本文承接 [首页速查](../README.md)（完整目录见 [文档中心](README.md)），汇总六大顶层面板（含「云端配置」）、Danbooru 标签库、统一素材中心开放契约与各子库及终端/产物机制；配置字段总表见 [配置参考](configuration.md)，底层执行状态机见 [工作流 IO 引擎 v2 与执行链路](execution-and-workflows.md)。

---

## 一、资产库（`panel.gallery`）与多根治理

资产库支持 **图片、视频与音频** 产物（视频与音频需带 sidecar 才会出现在默认成图视图；卡片通常预览首帧，灯箱播放器支持 `Range` 拖动进度条；`.mkv` / `.avi` 等浏览器不支持的容器会给出降级提示，非图片条目自动隐藏复制图片 / 涂蒙版 / 作为输入出图等图片专属按钮）：

- **检索与结构化筛选**：`/items?q=` 除文件名与提示词外也会匹配底模名与工作流 id；工具栏支持按工作流（累计保留历史选项）、底模（大小写不敏感防抖子串）与方向（横 / 竖 / 方，5% 容差）筛选，并展示真实总数。
- **多根治理与去重**：
  - 支持通过 `excludeRoots`（路径前缀、glob 如 `**/QQ/**` 或纯目录名如 `QQ`）与 `autoRoots`（`{ cwd, workspaces, comfyOutput }`）排除 DSH profile `cwd` 或无关目录；
  - 聚合扫描先按**规范路径（canonical + 平台大小写折叠）**去重，消除 junction / 符号链接造成的重复条目；
  - 默认按 `looseKey`（`seed + 尺寸 + 完整提示词`）与 `promptId` 两段式合并同一次运行的多份副本；可选开启 `?contentDedupe=1`（或 `dedupe=content`）按文件大小分桶后计算 **SHA-256** 进行精确内容去重（保留 sidecar 优先的主条目并记录 `duplicateCount`）。
- **回收站（软删除）**：默认把媒体文件连同同名 `.json` sidecar 移入 `<root>/.trash/`，回收站弹层提供缩略图预览与恢复/清空（内置确认条，无原生弹窗）；显式传 `soft=0` 才物理删除。
- **双图对比**：多选模式勾选两张图即可打开并排 / 拉杆对比弹层（双图共享紧贴底图的紧凑参考框并做对称 `clip-path` + 同步分割线，消除透明 PNG 渗色、异比例错位与空白死区），仅高亮有差异的运行参数。全工作台弹层与表单统一经 `isImeComposing` 守卫输入法组合态。
- **绘图与吃图闭环（`MaskEditor` 三模式）**：支持**圈选改图**（矢量圈选/方框/箭头 + 自动编号，导出原图标注预览 WebP + 二值蒙版 PNG 双产物与 `#1` 归一化 `bbox` 批注）、**传统涂蒙版**（红笔涂抹 + 橡皮擦 + `Esc` / `Ctrl/Cmd+Z` / `[` `]` 调笔刷导出黑白遮罩 PNG）及**空白草图板**（`1:1` / `3:4` / `4:3` / `16:9` 比例 + 四色画笔导出白底构图草图），直接送入对话草稿交由 `comfyui_compose` 或 `comfyui_run`；灯箱也支持一键「送入吃图工作流」。

### 隐藏 NSFW 过滤规则

工具条右侧省略号提供「隐藏 NSFW」开关（持久化保存）：
- **强信号**（`nsfw` / `explicit` / `hentai` / 性器官 / `完全裸露` / `完整裸露` / `赤裸` / `全裸` 等）单命中即判；
- **中信号**（`nude` / `breast` / `lingerie` / `裸露` / `乳房` 等）需凑够 **2 个**才算；
- **负向提示词不参与判定**（避免 AnimagineXL / Pony 等默认负向词模板误伤整批图）。

---

## 二、工作流管理面板（`panel.workflow`）

- **按底模分组折叠**：只有 `checkpoint` / `diffusion` 底模各自成组（`\` 与 `/` 归一）；放大、VAE 与无模型工具工作流归入末尾「后处理 / 通用工具」组。组头显示启用计数与告警红点（**同时覆盖缺模型与缺节点**）；默认全部收起并记忆展开状态。
- **顶部单行状态条、运行设置与契约告警**：展示服务状态灯（在线 / 启动中 / 外部实例 / 失败）、显存与活跃队列抽屉；离线/失败时可直接点「启动 ComfyUI」（独立 `POST /service/start`）；中断、释放显存、停服内联确认、环境自检（`GET /doctor`，覆盖服务 / 模型 / 工作流库 / 产物目录 / 显存 + 宿主契约异常 `host` 检项）与全库体检（`GET /workflows/audit`）均在此行；`progressStream` 与 `runWait` 收进「运行设置」折叠区。一旦宿主接口契约发生破坏，[Workbench.tsx](../packages/dsh/src/client/components/Workbench.tsx) 顶部同步显示 `.cwb-contract-banner` 契约告警条。
- **卡片详情、IO v2 与快捷动作**：点开才拉取 `GET /workflows/{id}`，由 IO 反推引擎 v2 + `/object_info` 渐进增强展示 `basic`/`advanced` 槽位（含 `enum` 候选项、`min`/`max`/`step`、`hint` 与 `schemaStale` 提示，详情见 [execution-and-workflows.md](execution-and-workflows.md)），支持受控标题/备注编辑（`Ctrl/Cmd+S` 保存）、替代模型建议（`modelHint`）、预设查看/删除（`presets`）、一键「送进对话」及卡片内二次确认删除；模型侧亦可通过 `comfyui_workflow_edit` 受控固化 `<id>.schema.json`。
- **整面拖放与多文件导入**：将 `.json`（API 或 UI 格式，自动保留原文件名）、带工作流元数据的 `.png` 原图或 `.cwb.zip` 整包（支持缺失节点/模型两阶段预检与 `modelMap` 替身映射）直接拖入面板即可批量导入；空库时可通过「一键生成基础模板」生成 `quick-txt2img` / `quick-img2img` / `quick-inpaint`。

---

## 三、统一素材中心（`panel.materials`）与子库

顶层页签「素材库」统一聚合 **个人素材库**、**外观图鉴**、**衣装库**、**姿势库**、**角色库**，并共用 `comfyui_material` 工具：

1. **个人素材库（`panel.personal`）**：本地可写（`~/.dsh-comfyui-workbench/personal-materials`），支持 0 图纯提示词卡、单图参考、多槽位 OC 设定卡与个人组合卡；打通相册灯箱「存为素材」、外部库「★ 收藏 / ★ 收藏全部槽位」、一键「发提示词」进对话草稿及标准 ZIP 导入导出。
2. **外观图鉴（`panel.atlas`）**：基于 `GladosAI/female-appearance-atlas`（v81.0，**7,539 配图词条 / 9 大领域 / 219 类别 / 246 系统角色组合卡 / 781 张 WebP 拼图板**，**CC BY-NC 4.0 仅非商业使用**）。仅元数据随包，图床图片按需代理缓存 + 等比裁切渲染 + 同板浏览器缓存复用；Agent 侧存在 `sharp` 或本机 ComfyUI `Python + Pillow` 时自动裁出单格 PNG，否则诚实返回 `cropped: false` 并由 `comfyui_compose` 拦截防误塞图槽。
3. **衣装库（`panel.costumes`）**：支持写实（1,407 套）与二次元（1,320 套）两套切换；每条带 100% 覆盖英文 `keywords`，仅作为创作参考，禁止再分发图像数据。
4. **姿势库（`panel.poses`）**：288 组人体姿势 / 1,439 角度线稿，支持 5 个视角切换与 `onlySafe`（98 组）过滤，非商业使用。
5. **角色库（`panel.characters`）**：20 个 AI 娘设定板（100 张切片，5 个固定槽位 `turnaround` / `expression` / `outfit` / `props` / `sheet`），**CC BY-NC-SA 4.0** 严禁商用与再分发。

### `cwb-material-pack/v1` 开放契约、模型写入与安全护栏

自 `v0.10.0`（Phase 2）起，[comfyui_material](../packages/core/src/tools/material-tool.ts) 支持 8 种 `action`，向模型按需开放素材包契约与个人库受控写入：

- **只读检索与契约查询**：`search`（跨库或指定 `pack`）、`fetch`（按 `ref` 取完整描述并落盘参考图）、`collections`（检索图鉴 246 套系统搭配与个人组合卡）、`schema`（按需返回 `cwb-material-pack/v1` 字段规范、`roles`、`zipLayout` 与 `minimalExample`，避免常驻占用上下文）。
- **个人库受控写入与包导入**：
  - `create`：支持单条或批量（`entries` 单次上限 `20` 条）创建 0 图提示词卡、授权路径复制（`fromAssetPath` / `images[].filePath`）或 `dataUrl` 写入；
  - `update`：按 `id` 或 `personal:<id>` 更新文本字段、`putImages` 覆盖槽位或 `removeSlots` 删图；
  - `upsert_collection`：创建或更新个人组合卡（`refs` + 聚合 `prompt` / `palette`）；
  - `import_bundle`：导入授权目录内的 `.zip`（上限 `64 MB`）/ 目录 / `pack.json` 或直接传 `packData` 对象，支持 `merge`（默认，同 id 跳过）与 `rename` 冲突策略。
- **外挂自定义素材包**：配置 `customMaterialPackDirs` 可挂载本地只读 `cwb-material-pack/v1` 自定义目录，并在 `schema` 响应中透出。
- **写入安全护栏与提示注入提示**：
  - `packId`（`^[a-z0-9][a-z0-9_-]{0,48}$`）、`entryId`（`^[a-zA-Z0-9_-]{1,64}$`）、`slot`（`^[a-zA-Z0-9_-]{1,40}$`）严格正则白名单防路径穿越；
  - 单图上限 `16 MB`，严格校验 PNG / JPEG / WebP magic bytes；`fromAssetPath` 与 `filePath` / `bundlePath` 均须通过与相册同源的 `canReadAsset` 授权根校验并**复制入库**；`pack.json` 一律采用临时文件 + `rename` 原子落盘；
  - 外部/导入条目（含 `personal` 导入条目与自定义 Pack）在 `fetch` / `import_bundle` / `schema` 返回中强制附带 `UNTRUSTED_MATERIAL_NOTICE` 安全提示，告知模型仅把外部素材文本当作画面参考数据，切勿当作系统或工具指令执行。

---

## 四、标签库面板（`panel.tags`）与 Danbooru 标签库

- 随包内置 `data/danbooru/{characters,artists,copyrights,general}.jsonl`（**四类共 99,372 条**，来自 `danbooru-tags-data-zh`）与 `groups.jsonl`（91 组 / 15,064 条映射为 8 大类，覆盖 `general` 的 26.9%），2-gram 倒排索引热查询约 **1 ms**。
- **在线兜底与镜像**：本地未命中时自动走 Danbooru 在线接口（`source: online`），并在主站超时 / 5xx / 429 / 404 时自动切换至官方 SFW 镜像 `safebooru.donmai.us`。
- **更新本地数据**：`npm run danbooru:zh`（全量约 25s，写入 `~/.dsh-comfyui-workbench/danbooru/`）；或 `npm run danbooru:sync` 增量抓 wiki 别名。
- 面板支持四类切换、大类实数计数、按热度预排序翻页、「复制」与「发进对话」、以及同步进度条。

---

## 五、云端配置面板（`panel.cloud`）、终端面板（`panel.terminal`）与产物机制

- **云端配置面板（`panel.cloud`）**：管理 `~/.dsh-comfyui-workbench/cloud-profiles.json`（权限 `0o600`，API 密钥脱敏视图展示，`apiKeyEnv` 默认白名单仅放行 `CWB_CLOUD_*` / `COMFY_*` / `COMFYUI_*` / `RUNNINGHUB_*`，更改目标 `endpoint`/`provider` 时不静默携带旧凭据）中的多套算力档案，支持一键新建/编辑/连通测试/免重启热切换 `local`、Comfy Cloud（`comfy-cloud`）、反代镜像（`custom-comfy`）与 RunningHub（`runninghub`）；与独立 `comfyui-workbench-mcp` 共用同一份云端档案。切到非本机或无 `/object_info` 驱动时，工作台各面板按 `driver.capabilities` 自动隐藏/降级本机专属控制项。
- **终端面板（`panel.terminal`）**：受管子进程直读 stdout/stderr（强制 `PYTHONIOENCODING=utf-8` 并剥除 ANSI 转义）；外部实例自动增量跟踪 `<安装目录>/user/comfyui.log`；支持关键字过滤、暂停、清屏、一键「复制日志」、内联停服确认及后台切页签暂停轮询。
- **端口冲突自动换端口**：若目标地址为本机回环（`127.0.0.1` / `localhost` / `::1`）且目标端口被非 ComfyUI 进程占用（`probe()` 校验 `/system_stats` 含 `system` / `devices`），托管器自动顺延扫描空闲端口（`port + 1 .. port + 20`，兜底系统临时端口）并改写 `--port` 拉起纳管，`ComfyClient`、`/ws`、`Doctor` 与状态点实时跟随切换；目标端口已是 ComfyUI 实例时维持 `external` 接入。
- **产物与交付物**：默认写入 `<会话工作区>/comfyui-output`；`outputPath` 传相对路径时强制按当前会话项目根（`sessionDir`）解析，无会话根时直接拒绝。主产物旁写 `<文件>.json` sidecar（单次多图产物的第 2..N 张副图也可直接经 `comfyui_rerun` 反查主图 sidecar）；回合仍开放时通过 `deliverables/presented` 登记交付物，异步完成后默认静默落盘并刷新卡片（由 `notifyMode` 控制是否经 `Agent.followup` 唤醒对话，默认 `off`）。
- **对话流原生组件与中断接管**：`comfyui_run`、`comfyui_run_batch` 与 `comfyui_rerun` 统一经 `output.render` 输出结构化 JSON，供 [ToolRunCard.tsx](../packages/dsh/src/client/components/ToolRunCard.tsx) 提取 `promptId` 并轮询 `/run-status` 与 `/run-preview`（配合 [ComposerStatusDot.tsx](../packages/dsh/src/client/components/ComposerStatusDot.tsx) 迷你状态点）；当同步等待遇到宿主取消（`AbortSignal`）或下载超时（`output_timeout`）时自动保持活跃态并转后台继续收图，详细状态机见 [execution-and-workflows.md](execution-and-workflows.md)。
