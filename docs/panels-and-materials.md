# 面板与素材 / 标签库专题详述

本文承接 [README.md](../README.md) 的首页速查，汇总五大顶层面板、Danbooru 标签库、各素材子库及运行产物机制的完整说明。

---

## 一、资产库（`panel.gallery`）与多根治理

资产库支持 **图片、视频与音频** 产物（视频与音频需带 sidecar 才会出现在默认成图视图；卡片通常预览首帧，灯箱播放器支持 `Range` 拖动进度条；`.mkv` / `.avi` 等浏览器不支持的容器会给出降级提示，非图片条目自动隐藏复制图片 / 涂蒙版 / 作为输入出图等图片专属按钮）：

- **检索与结构化筛选**：`/items?q=` 除文件名与提示词外也会匹配底模名与工作流 id；工具栏支持按工作流（累计保留历史选项）、底模（大小写不敏感防抖子串）与方向（横 / 竖 / 方，5% 容差）筛选，并展示真实总数。
- **多根治理与去重**：
  - 支持通过 `excludeRoots`（路径前缀、glob 如 `**/QQ/**` 或纯目录名如 `QQ`）与 `autoRoots`（`{ cwd, workspaces, comfyOutput }`）排除 DSH profile `cwd` 或无关目录；
  - 聚合扫描先按**规范路径（canonical + 平台大小写折叠）**去重，消除 junction / 符号链接造成的重复条目；
  - 默认按 `looseKey`（`seed + 尺寸 + 完整提示词`）与 `promptId` 两段式合并同一次运行的多份副本；可选开启 `?contentDedupe=1`（或 `dedupe=content`）按文件大小分桶后计算 **SHA-256** 进行精确内容去重（保留 sidecar 优先的主条目并记录 `duplicateCount`）。
- **回收站（软删除）**：默认把媒体文件连同同名 `.json` sidecar 移入 `<root>/.trash/`，回收站弹层提供缩略图预览与恢复/清空（内置确认条，无原生弹窗）；显式传 `soft=0` 才物理删除。
- **双图对比**：多选模式勾选两张图即可打开并排 / 拉杆对比弹层，仅高亮有差异的运行参数。
- **涂蒙版与吃图闭环**：灯箱内支持涂绘重绘区域导出遮罩 PNG（支持 `Esc`、`Ctrl/Cmd+Z` 撤销、`[`/`]` 调笔刷），连同原图绝对路径送入对话草稿交由 `comfyui_compose`；也可直接点「送入吃图工作流」。

### 隐藏 NSFW 过滤规则

工具条右侧省略号提供「隐藏 NSFW」开关（持久化保存）：
- **强信号**（`nsfw` / `explicit` / `hentai` / 性器官 / `完全裸露` / `完整裸露` / `赤裸` / `全裸` 等）单命中即判；
- **中信号**（`nude` / `breast` / `lingerie` / `裸露` / `乳房` 等）需凑够 **2 个**才算；
- **负向提示词不参与判定**（避免 AnimagineXL / Pony 等默认负向词模板误伤整批图）。

---

## 二、工作流管理面板（`panel.workflow`）

- **按底模分组折叠**：只有 `checkpoint` / `diffusion` 底模各自成组（`\` 与 `/` 归一）；放大、VAE 与无模型工具工作流归入末尾「后处理 / 通用工具」组。组头显示启用计数与告警红点（**同时覆盖缺模型与缺节点**）；默认全部收起并记忆展开状态。
- **顶部单行状态条 + 运行设置**：展示服务状态灯（在线 / 启动中 / 外部实例 / 失败）、显存与活跃队列抽屉；离线/失败时可直接点「启动 ComfyUI」（独立 `POST /service/start`）；中断、释放显存、停服内联确认、五项环境自检（`GET /doctor`）与全库体检（`GET /workflows/audit`）均在此行；`progressStream` 与 `runWait` 收进「运行设置」折叠区。
- **卡片详情与快捷动作**：点开才拉取 `GET /workflows/{id}`，支持受控标题/备注编辑（`Ctrl/Cmd+S` 保存）、`basic`/`advanced` IO 槽位、替代模型建议（`modelHint`）、预设查看/删除（`presets`）、一键「送进对话」及卡片内二次确认删除。
- **整面拖放与多文件导入**：将 `.json`（API 或 UI 格式，自动保留原文件名）、或带工作流元数据的 `.png` 原图直接拖入面板即可批量导入；空库时可通过「一键生成基础模板」生成 `quick-txt2img` / `quick-img2img` / `quick-inpaint`。

---

## 三、统一素材中心（`panel.materials`）与子库

顶层页签「素材库」统一聚合 **个人素材库**、**外观图鉴**、**衣装库**、**姿势库**、**角色库**，并共用 `comfyui_material` 工具：

1. **个人素材库（`panel.personal`）**：本地可写（`~/.dsh-comfyui-workbench/personal-materials`），支持 0 图纯提示词卡、单图参考、多槽位 OC 设定卡与个人组合卡；打通相册灯箱「存为素材」、外部库「★ 收藏 / ★ 收藏全部槽位」、一键「发提示词」进对话草稿及标准 ZIP 导入导出。
2. **外观图鉴（`panel.atlas`）**：基于 `GladosAI/female-appearance-atlas`（v81.0，**7,539 配图词条 / 9 大领域 / 219 类别 / 246 系统角色组合卡 / 781 张 WebP 拼图板**，**CC BY-NC 4.0 仅非商业使用**）。仅元数据随包，图床图片按需代理缓存 + 等比裁切渲染 + 同板浏览器缓存复用；Agent 侧存在 `sharp` 或本机 ComfyUI `Python + Pillow` 时自动裁出单格 PNG，否则诚实返回 `cropped: false` 并由 `comfyui_compose` 拦截防误塞图槽。
3. **衣装库（`panel.costumes`）**：支持写实（1,407 套）与二次元（1,320 套）两套切换；每条带 100% 覆盖英文 `keywords`，仅作为创作参考，禁止再分发图像数据。
4. **姿势库（`panel.poses`）**：288 组人体姿势 / 1,439 角度线稿，支持 5 个视角切换与 `onlySafe`（98 组）过滤，非商业使用。
5. **角色库（`panel.characters`）**：20 个 AI 娘设定板（100 张切片，5 个固定槽位 `turnaround` / `expression` / `outfit` / `props` / `sheet`），**CC BY-NC-SA 4.0** 严禁商用与再分发。

---

## 四、标签库面板（`panel.tags`）与 Danbooru 标签库

- 随包内置 `data/danbooru/{characters,artists,copyrights,general}.jsonl`（**四类共 99,372 条**，来自 `danbooru-tags-data-zh`）与 `groups.jsonl`（91 组 / 15,064 条映射为 8 大类，覆盖 `general` 的 26.9%），2-gram 倒排索引热查询约 **1 ms**。
- **在线兜底与镜像**：本地未命中时自动走 Danbooru 在线接口（`source: online`），并在主站超时 / 5xx / 429 / 404 时自动切换至官方 SFW 镜像 `safebooru.donmai.us`。
- **更新本地数据**：`npm run danbooru:zh`（全量约 25s，写入 `~/.dsh-comfyui-workbench/danbooru/`）；或 `npm run danbooru:sync` 增量抓 wiki 别名。
- 面板支持四类切换、大类实数计数、按热度预排序翻页、「复制」与「发进对话」、以及同步进度条。

---

## 五、ComfyUI 终端面板（`panel.terminal`）与产物机制

- **终端面板**：受管子进程直读 stdout/stderr（强制 `PYTHONIOENCODING=utf-8` 并剥除 ANSI 转义）；外部实例自动增量跟踪 `<安装目录>/user/comfyui.log`；支持关键字过滤、暂停、清屏、一键「复制日志」、内联停服确认及后台切页签暂停轮询。
- **端口冲突自动换端口**：若目标地址为本机回环（`127.0.0.1` / `localhost` / `::1`）且目标端口被非 ComfyUI 进程占用（`probe()` 校验 `/system_stats` 含 `system` / `devices`），托管器自动顺延扫描空闲端口（`port + 1 .. port + 20`，兜底系统临时端口）并改写 `--port` 拉起纳管，`ComfyClient`、`/ws`、`Doctor` 与状态点实时跟随切换；目标端口已是 ComfyUI 实例时维持 `external` 接入。
- **产物与交付物**：默认写入 `<会话工作区>/comfyui-output`；`outputPath` 传相对路径时强制按当前会话项目根（`sessionDir`）解析，无会话根时直接拒绝。主产物旁写 `<文件>.json` sidecar；回合仍开放时通过 `deliverables/presented` 登记交付物，异步完成后通过 `Agent.followup` 主动推回对话。
