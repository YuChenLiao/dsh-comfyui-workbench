# dsh-comfyui-workbench

**中文** · [English](README.en.md)

![dsh-comfyui-workbench](docs/screenshots/hero-banner.webp)

给 [DSH](https://github.com/deepseek-ai) 的 ComfyUI 工作台：**把本机的 ComfyUI 工作流交给模型调用**，并管理"哪些工作流对模型可用"。

面向用户的界面是五大顶层面板：**资产库、工作流管理、素材库（统一聚合个人素材 / 外观图鉴 / 衣装 / 姿势 / 角色）、标签库、ComfyUI 终端** —— 都由 ComfyUI 原生能力支撑，不新增一套平行的状态。**不内置生图前端** —— 想手工出图直接开 ComfyUI 就行。

> 本插件是 [`dsh-comfyui-album`](https://github.com/YuChenLiao/dsh-comfyui-album) 的继任者，资产浏览能力从相册继承（源码同源）。两者同时启用会出现两套入口与两套删除按钮，建议卸载相册。`scripts/migrate-album.mjs` 只在仓库里有 —— 装了包的人要迁移得先 clone 仓库，在仓库目录里跑。

## 目录

- **快速上手**：[十二个组件](#十二个组件) · [安装](#安装) · [配置](#配置) · [模型工具](#模型工具)
- **功能与面板**：[Danbooru 标签库](#danbooru-标签库) · [资产库与媒体浏览](#资产库与媒体浏览) · [隐藏 NSFW](#隐藏-nsfw) · [工作流管理面板](#工作流管理面板) · [标签库面板](#标签库面板) · [角色库](#角色库) · [姿势库](#姿势库) · [衣装库](#衣装库) · [终端面板](#终端面板) · [产物与通知](#产物与通知)
- **架构与开发**：[架构与设计](#架构与设计) · [目录结构](#目录结构) · [开发](#开发) · [兼容](#兼容) · [文档](#文档)
- **其它**：[数据来源与致谢](#数据来源与致谢) · [Star 趋势](#star-趋势) · [License](#license)

## 十二个组件

装载在 profile 的 `cordis.patch.yml` 里，每一条都是独立的 loader entry —— 在宿主「设置 → 插件」里能看到、能单独开关。

| entry | 形态 | 职责 |
| --- | --- | --- |
| `comfyui-workbench:core` | 服务端 | 初始化共享运行时（ComfyUI 客户端 / 进程托管 / 资产索引 / 产物目录）；承载浏览器端。**name 必须是包根**，宿主只给包根装配 `exports["./client"]` |
| `comfyui-workbench:gallery` | 面板 | 资产库：列表、结构化筛选（工作流 / 底模 / 方向）、缩略图、音视频播放、双图对比、涂蒙版、送入吃图工作流、回收站软删除、批量导出工作流 ZIP |
| `comfyui-workbench:workflow` | 面板 | 工作流管理：按底模分组折叠、搜索与五档筛选、展开看 IO 槽位与替代模型、预设查看/删除、一键送进对话、`enabled` 开关、标题/备注受控编辑、全库体检、整面多文件拖放导入（API / UI / PNG）、顶部服务状态条与活跃队列抽屉，外加 `/run`、`/rerun`、`/config`、服务托管接口 |
| `comfyui-workbench:tags` | 面板 | 标签库：搜索四类标签、按语义大类筛、一键复制 tag；浏览只读，「更新标签」按钮会从上游刷新数据 |
| `comfyui-workbench:poses` | 面板 + 工具 | 姿势库：288 组人体姿势 / 1439 个角度，搜索与体系、分类筛选，取线稿存进 uploads 当工作流输入图；另出 `comfyui_pose` 一个工具（给 `query` 搜、给 `id` 取图） |
| `comfyui-workbench:costumes` | 面板 + 工具 | 衣装库：**面板可在写实 / 二次元两套之间切换**（1407 套实拍照风 + 1320 套二次元）；工具侧用 `comfyui_costume { source: "anime" }` 指定二次元版。两批都不含人物，搜索与分类筛选，**每条都带英文关键词**，取图存进 uploads 当参考图；另出 `comfyui_costume` 一个工具（给 `query` 搜、给 `id` 取图） |
| `comfyui-workbench:characters` | 子库 + 工具 | 角色库：20 个 AI 娘设定板（三视图 / 表情 / 服装 / 道具 / 整板），来自 lmy414/ai-chan-sheets，**CC BY-NC-SA 4.0 仅非商业参考**；另出 `comfyui_character` 一个工具（给 `query` 搜、给 `id`+`view` 取图） |
| `comfyui-workbench:materials` | 面板 + 工具 | 统一素材中心：挂载统一 `/materials/*` 路由、**女性角色外观图鉴**（`GladosAI/female-appearance-atlas` v81.0，7539 词条 / 246 组合卡，**CC BY-NC 4.0 仅非商业使用**，拼图板按需代理与单格裁切）与**本地个人素材库**（支持相册复制存图、外部库收藏、多槽位 OC 设定、纯提示词卡、标准 ZIP 导入导出）；另出 `comfyui_material` 统一检索/取用工具 |
| `comfyui-workbench:generate` | 工具 | `comfyui_workflow`、`comfyui_run`、`comfyui_run_batch`、`comfyui_rerun`、`comfyui_runs`、`comfyui_node_search`、`comfyui_compose` |
| `comfyui-workbench:edit` | 工具 | `comfyui_workflow_edit` |
| `comfyui-workbench:sync-wait` | 工具（能力开关） | 决定三个出图工具是否暴露 `wait` 参数；关掉后一律异步、面板上「同步等结果」开关一并隐藏。本身不注册工具或路由，**只能通过 `disabledComponents` 关**（见下） |
| `comfyui-workbench:danbooru` | 工具 | `danbooru_lookup`、`danbooru_sync`：角色 / 画师 / 作品 / 通用标签库（含中文名，四类共 99372 条）。不碰 ComfyUI 运行时，可单独关 |
| `comfyui-workbench:terminal` | 面板 | ComfyUI 终端：展示子进程输出或 `user/comfyui.log`，可在面板上直接拉起服务 |

关掉某一条只影响它自己：例如关掉 `gallery`，资产库路由随之 404，工作流管理与工具照常（两个例外：批量导出工作流 ZIP 要读图与 sidecar，依赖相册；关掉 `core` 等于关掉整个插件——HTTP API 与浏览器端都会消失）。

**`sync-wait` 是唯一的例外，它只能通过 `disabledComponents` 关。** 这条 entry 本身不注册任何东西，真正读开关的是 `generate` 这个 entry（它才是装配 `comfyui_run` / `comfyui_rerun` / `comfyui_run_batch` 的那一处）。在宿主插件页里把它停掉，`disabledComponents` 里并没有这个键，`wait` 参数照旧存在——要关就在配置里写 `disabledComponents: ['tool.sync-wait']`。

## 安装

```sh
# 发布态
dsh plugin --profile desktop add github:YuChenLiao/dsh-comfyui-workbench

# 本地开发
dsh plugin --profile desktop add link:D:/dsh/dsh-comfyui-workbench
```

装完重启 DSH。`cordis.patch.yml` 里会插入十三条 entry（包根 core + 十二个组件），配置用 YAML 锚点共享，只写一次：

```yaml
- insert:
    - id: comfyui-workbench:core
      name: dsh-comfyui-workbench
      config: &cwf
        baseUrl: http://127.0.0.1:8188
        autoStart: true
        disabledComponents: []
    - id: comfyui-workbench:gallery
      name: dsh-comfyui-workbench/gallery
      config: *cwf
    # :workflow / :tags / :poses / :costumes / :generate / :edit / :danbooru / :terminal 同理
```

## 配置

| 字段 | 说明 |
| --- | --- |
| `baseUrl` | ComfyUI 地址，默认 `http://127.0.0.1:8188` |
| `outputDir` | 产物目录。**留空则落在 `<当前工作区>/comfyui-output`**；探测不到工作区时回退到 `<插件数据目录>/outputs`（`GET /config` 的 `outputSource` 会显示 `data`，`workspaceProbe` 给出探测过程：`cwd` 是否被判为宿主内部目录、`workspaceRegistry` 服务取到几个路径）。要钉死位置就显式配置这一项 |
| `workflowsDir` | 工作流仓库，默认 `~/.dsh-comfyui-workbench/workflows` |
| `autoStart` | 探测到本机安装时是否自动拉起 ComfyUI。**提交任务、列工作流、看工作流详情都会触发这一步**（等到 `/system_stats` 通为止，上限 `readyTimeoutMs`），所以不用先手动启动；只停自己拉起的进程 |
| `idleShutdownMs` | 空闲多久后停止「自己拉起的」进程。**默认 `0`（不回收）**——`/queue` 只能看到 prompt 队列、看不到模型下载，回收容易在你拉大模型时把进程打断；想省显存再设成 `300000`。开着时回收前会先问 `/queue`，**有任务在跑或在排队就顺延**；外部实例永不被停 |
| `disabledComponents` | 关掉的组件，如 `['panel.gallery']`。空数组即全开。可关的：`panel.gallery` / `panel.workflow` / `panel.materials` / `panel.atlas` / `panel.personal` / `panel.tags` / `panel.characters` / `panel.poses` / `panel.costumes` / `panel.terminal` / `tool.generate` / `tool.workflow-edit` / `tool.danbooru` / `tool.sync-wait`（关掉后出图工具不再接受 `wait`，一律异步） |
| `timeoutMs` | 单次 HTTP 请求超时。`/run`、`/rerun` 的 `timeoutMs` 另外用来**放宽**后台盯守时长（下限 30 分钟，传更小的值会被抬高，实际预算写在返回的 `notes` 里） |
| `pollIntervalMs` | 执行状态轮询间隔 |
| `runWait` | 出图工具默认等不等：`async`（默认，提交完就把控制权交回对话，出图完成后插件往会话推一条消息）或 `sync`（等到产物落盘才返回，顺带登记资产索引）。**可以在「工作流管理」面板上直接开关**，改完下一次提交即生效；工具调用里显式传 `wait` 仍以它为准。注意**配置优先于环境变量**：patch 里写了这一项之后 `COMFYUI_RUN_WAIT` 就不生效了，想用环境变量要先删掉那一行 |
| `runWaitMaxMs` | 同步等待的上限，默认 `1800000`（30 分钟），夹到 `[1s, 30min]`。**与 `timeoutMs` 是两件事**：后者是单次 HTTP 请求超时（默认 2 分钟），拿它当等待上限会让「同步」变成「等 2 分钟然后返回 pending」，而正常出图就能超过 2 分钟 |
| `progressStream` | 用 `/ws` 读精确进度与潜空间预览帧（默认 `true`）。**可以在「工作流管理」面板「运行设置」里直接开关**（写进插件数据目录 `settings.json`，改完下一次提交即生效，也可用 `COMFYUI_PROGRESS_WS=0` 关闭）。面板与工具提交（`comfyui_run` / `comfyui_run_batch` / `comfyui_rerun`、`/run`、`/rerun`）共用同一条 `/ws` 连接，实时记录 `progress: {value, max}` 并内存缓存最新一帧预览（零落盘） |
| `atlasOrigin` | 外观图鉴（`female-appearance-atlas`）的 WebP 图床根地址（必须 `https`），默认 `https://gladosai.github.io/female-appearance-atlas` |
| `personalMaterialsDir` | 个人素材库目录，默认 `~/.dsh-comfyui-workbench/personal-materials` |
| `roots` | 额外纳入资产库的目录（默认已含当前工作区、`dsh-comfyui-image` 的 `outputDir`、产物目录） |
| `assetRoots` | 额外的**可写**根。`assertWritable` 取的是全部授权根的合集（`roots` / 工作区 / cwd / 产物目录 / uploads / assetRoots），只有落在合集之外才拒绝写入 |

## 模型工具

| 工具 | 作用 |
| --- | --- |
| `comfyui_workflow` | 工作流的**五档只读视角**：不给参数列可用工作流（id、标题、用途、底模、输入种类、输出形状、可套的预设；被停用的不列出，`hiddenCount` 告知藏了几条）；给 `workflowId` 看 IO 面与节点清单（顺带报缺节点、缺模型与替代建议）；再加 `nodeId` 看单节点完整配置；给 `audit: true` 体检全库；给 `models: true`（或指定类别名如 `'lora'`）盘点本机模型（checkpoint / lora / vae / controlnet / upscaler / other），并读取 `<插件数据目录>/loras.json` 带出 LoRA 触发词备注。拿不到 `/object_info` 时不标缺模型，避免把"离线"说成"缺模型" |
| `comfyui_run` | **默认按配置 `runWait`（内置 async）**：提交后立即返回 `promptId`，后台盯着并在出图后主动通知对话。支持 `wait` 同步等（`true` 或直接给毫秒数，一参两用）、`promptId` 续查、`preset` 套用 `<id>.meta.json` 预设（显式 `vars` 覆盖同名键）、`tags` 标产物标签（同步与异步路径都会写进 sidecar 与资产索引）。停用的工作流直接拒绝。**服务没在跑会自动拉起**（等到 `/system_stats` 通为止，默认上限 `readyTimeoutMs` 3 分钟），提交排在拉起之后 —— 不需要先手动启动 ComfyUI，也不该在它加载 / 下载模型时 kill 进程 |
| `comfyui_workflow_edit` | 改标题 / 说明 / 标签，以及单节点参数。默认只影响下一次运行，写回模板需 `persist` + `expectHash`。被变量绑定的参数不能在这里改（会报 `param_bound`），变量请经 `comfyui_run` 的 `vars` 传 |
| `comfyui_node_search` | 按类名 / 显示名 / 别名 / 分类 / 输入输出类型 / 包名搜索本机节点，四档排序。默认只回一行摘要，`detail` 才给输入输出 |
| `comfyui_rerun` | 用某个产物当时的参数再跑一次（或做几张变体）。参数从产物旁的 sidecar 读，不必手抄 seed / prompt |
| `comfyui_runs` | 查任务状态：正在跑（`state: running`）、排队中（带 `queuePosition`）、最近完成或失败的。进度只落记录、**不进对话**，所以不打断当前回合。开启 `progressStream`（默认开启）时，面板与工具提交的运行都会记录实时 `progress` 与内存潜空间预览帧序号 `previewSeq`；百分比按采样节点重置，可能回跳 |
| `comfyui_run_batch` | 一次提交多个任务（同一工作流跑多组参数、不同工作流各跑一次，或传 `grid` 按维度笛卡尔展开参数网格）。逐条报结果，**一条失败不影响其它条**；默认按配置 `runWait`（内置 async，即全部异步） |
| `danbooru_lookup` | 把名字转成 Danbooru tag，**两条路径**：给 `query` 查单个（走本地库，没命中自动联网兜底）；给 `queries` 查一批（上限 50，**只查本地不联网** —— 一次查几十个还逐个联网会慢且容易限流，缺哪个再用 `query` 补）。`kind` 可限定角色 / 画师 / 作品 / 通用四类。查「长发」→`long_hair`、「东方Project」→`touhou` |
| `danbooru_sync` | 把角色 / 画师标签（含中文名）抓到本地库。几千次请求，只在用户明确要求时调用 |
| `comfyui_pose` | 姿势库的**两条路径**：给 `query` 搜索（288 组 / 1439 角度，按中文名、编号、分类；返回 `id` 与角度数，不含图片；默认全给，`onlySafe` 才收窄到常规 98 组）；给 `id` 取图（某个角度或正面的线稿落进 uploads，可直接当 ControlNet / 图生图的输入图） |
| `comfyui_costume` | 衣装库的**两条路径**：给 `query` 搜索（1407 套，按中文描述、标签、英文关键词或编号；返回 `id` 与 **`keywords`**，后者可直接拼进提示词）；给 `id` 取图（落进 uploads，当服装参考图） |
| `comfyui_character` | 角色库的**两条路径**：给 `query` 搜索（20 个 AI 娘设定板，按角色名 / 品牌 / 描述里的词；返回 `id`、副标题、品牌与可用视图）；给 `id` + `view` 取图（`turnaround` 三视图 / `expression` / `outfit` / `props` / `sheet`，落进 uploads 当参考图）。许可 CC BY-NC-SA 4.0，仅非商业参考 |
| `comfyui_material` | 统一素材中心工具：覆盖「外观图鉴（`atlas`，7539 词条 / 219 类别 + 246 系统组合卡）」、「个人素材库（`personal`）」与全库跨库联合搜索；给 `query` / `role` / `category` 或 `collections: true` 检索，给 `ref`（如 `atlas:XG002`、`personal:p_xxx`）取完整中英文简介、提示词并落盘参考图 |
| `comfyui_compose` | 把素材整理成**一次可直接交给 `comfyui_run` 的调用**：支持通用 `materials[]`（来自 `comfyui_material` 的 `ref`，含 `style` 画风槽与纯提示词卡）及角色设定板（`characterId` / `characterView`）、衣装、姿势、局部重绘底图与蒙版（`baseImage` / `maskImage`）、标签与自由描述 —— 选工作流、把图落进 uploads、按槽位语义填 vars、拼好提示词。它自己不出图；`assumptions` 写清每条推断，不对就用 `extraVars` 覆盖 |

工作流的"可用"由 `<id>.meta.json` 的 `enabled` 决定（缺省 `true`），面板与 `comfyui_workflow_edit` 写同一份文件；常用参数组合（`presets`）也配在同一份 `.meta.json` 里。

## Danbooru 标签库

模型写提示词时常常知道「甘雨」却不知道 `ganyu_(genshin_impact)`，或者反过来。`danbooru_lookup` 把两边对上，**只返回 tag**：

```json
{ "ok": true, "tags": ["ganyu_(genshin_impact)"], "source": "local" }
```

上下文是稀缺资源，所以结果里不放 `postCount`、别名列表、匹配方式这些 —— 模型要的只是"这个名字对应哪个 tag"。

**主站挂了会自动换镜像**：`safebooru.donmai.us` 是 Danbooru 官方的 SFW 镜像 —— 同一套接口、同一份数据（实测 `post_count`、wiki 的 `other_names`、别名反查结果与主站逐字段一致）。主站超时（8 秒无响应）、`5xx`、`429` 或端点 `404` 时自动切过去，查询结果不变。切过一次之后会优先走能用的那个。

不能用的是 `aibooru.online` 这类「同一套软件、不同数据库」的站：它的 `hatsune_miku` 是 1821 帖而主站是 148311，拿它当镜像会给出错误的热度与结果。

**本地没数据也能查**：库为空或没命中时会自动走 Danbooru 在线接口（`source` 变成 `online`）。中文/日文名走 `search[other_names_match]`（这是 Danbooru 唯一能按别名反查的字段），纯英文名走 `search[name_matches]` 模糊匹配 tag。所以没同步过也能立刻用，只是慢一点、且每次查询都打网络。

**首选数据源**是 [`danbooru-tags-data-zh`](https://github.com/amenorira/danbooru-tags-data-zh)（MIT，© 2026 amenorira）——**数据随插件内聚在 `data/danbooru/`**，装好即可用，不必先联网同步：社区维护的中文翻译库，收录 Danbooru 上图片数 > 50 的标签，含中文名、别名（社区昵称也有，比如初音的「葱娘」）和一句注释（注释只入库、不进查询结果 —— 模型只需要 tag）。

**四类全导，合计 99372 条**：

| 类别 | 条数 | 有中文/别名 | 文件 |
|---|---|---|---|
| 角色 character | 35384 | 98.7% | `characters.jsonl` |
| 画师 artist | 24881 | 94.9% | `artists.jsonl` |
| 作品 copyright | 8414 | 96.6% | `copyrights.jsonl` |
| 通用 general | 30693 | 98.9% | `general.jsonl` |

`general` 是动作、服装、外貌、构图这些非角色非画师的标签，`copyright` 是作品名（`touhou` → 东方Project）。四类一起建 2-gram 倒排索引：读取+解析 129ms、建索引 420ms、常驻约 **172 MB**、单次查询 **约 1ms**（线性扫描 56ms，快约 45 倍）。

**通用标签带语义分类**。Danbooru 的 tag 分组（`tag_groups` 是 wiki 不是 API）抓下来是 **91 个组、15064 个 tag**，归并成八类：动作 / 服装 / 外貌 / 构图 / 物件 / 主题 / 性相关 / 其它。`danbooru_lookup` 的 `category` 参数可以「只在服装里找」：

```text
danbooru_lookup({ query: 'skirt', category: 'clothing' })   → ["skirt"]
danbooru_lookup({ query: 'sitting', category: 'action' })   → ["sitting", "seiza", ...]
```

覆盖率要心里有数：这 91 组（15064 个 tag）对 `general` 的 30693 条只直接命中 **26.9%**（8261 条），其余落「其它」——`ponytail`、`braid` 这种最常见的词都不在 wiki 分组里。所以**分类是增强维度，搜索才是主路径**；筛不到时工具会明说「是筛掉的，去掉 category 再查」。更新分类用 `npm run danbooru:groups`（92 次请求，约 2.5 分钟）。

这比自己抓 wiki 强得多 —— 那份方案对画师几乎拿不到中文名（Danbooru 的画师 wiki 不填 `other_names`），而且 400 条就要 100 秒。

想把本地库更新到上游最新，下面几条按需选一条（命令要在 `package.json` 所在目录执行 —— 仓库根，或安装目录里的 `node_modules/dsh-comfyui-workbench/`）：

```sh
npm run danbooru:zh                        # 四类全导，约 25 秒（首次下 9 MB CSV）
npm run danbooru:zh -- --kind general      # 只导某一类（character / artist / copyright / general）
npm run danbooru:zh -- --kind character --kind artist   # 可以给多次
npm run danbooru:zh -- --dry               # 走完整下载与解析，但写到 .dry-run 子目录，不动正式库
```

注意它写的是**插件数据目录**（`~/.dsh-comfyui-workbench/danbooru/`），不会动仓库里的 `data/danbooru/` —— 后者是随包分发的快照。想把随包数据也更新，导入完再把它同步过去：

```sh
cp ~/.dsh-comfyui-workbench/danbooru/*.jsonl data/danbooru/
```

**补充路径**：也可以直接从 Danbooru 抓（`tags.json` + 逐条 `wiki_pages.json`），数据更新更及时、能拿到 wiki 里最新的别名，但请求量大、适合只抓热门段：

```sh
npm run danbooru:sync                      # 热度 ≥ 100，每类最多 3000 条
npm run danbooru:sync -- --min 0 --max 0   # 全量（角色 tag 40 万+，按实测速率 30 小时上下）
```

`--min` 是热度门槛（走 `search[post_count]=>N`），`--max` 是每类条数上限，`0` 表示不限。全量很慢 —— 瓶颈是逐条查 wiki，实测 8 并发下约 3~4 条/秒，40 万条要 30 小时上下。`--max` 就是为这个准备的：先拉热门段（比如 `--min 300 --max 400`，两类合计约四分钟），需要时再放宽。

**万一本地库是空的**（旧版本安装、或只拷了 `lib/` 的装置 —— `github:` 安装按 `files` 打包、`link:` 直接指向仓库，两种都带 `data/`）：查询会自动走在线（`source: online`），功能不中断，但慢得多 —— 实测本地热查询 **约 1 毫秒**（四类各建一份 2-gram 索引；新进程首查约 530ms，要先读四类合计约 20MB JSONL 再把索引建起来），在线 **约 1 秒**（纯英文 tag，每类一次模糊匹配）/ **约 2 秒**（中文名单候选）/ **4~6 秒**（中文名多候选：先 wiki 反查、再逐条回查热度），网络差时更久。结果也更窄：本地对「圣园未花」会给 `mika_(blue_archive)` 及其泳装、体操服变体共 3 个 tag，在线只回主 tag 一个。

想补数据：

```sh
# 同上：cwd 必须是 package.json 所在目录，否则 npm 报没有该 script
cd <安装目录>/node_modules/dsh-comfyui-workbench && npm run danbooru:zh

# 或者任意目录，直接给脚本路径（与 cwd 无关）
node <安装目录>/node_modules/dsh-comfyui-workbench/scripts/import-danbooru-zh.mjs
```

它写的是**插件数据目录**（`~/.dsh-comfyui-workbench/danbooru/`），不是安装目录里的 `data/` —— 后者是随包快照，运行时不写它（安装目录也可能只读）。

想手工补单条也可以，但要清楚三件事：

一是**按 kind 分文件**取代：只写 `characters.jsonl` 只影响角色；画师不受影响，仍走它自己那份（插件数据目录里没有 `artists.jsonl` 时才回退随包）。二是 `>>` 是追加，跑过 `danbooru:zh`、已经有全库的，追加就是在库尾加一条（在下次导入前只增不减）；只有靠随包快照、还没有自己那份时，新建这个文件才会让那一类只剩这一条（角色 35384 条 / 画师 24881 条被整体遮蔽）。三是补完要**重启插件**：已经查过该类的话，标签进了内存缓存，不重启看不到改动。

```sh
mkdir -p ~/.dsh-comfyui-workbench/danbooru
echo '{"tag":"mika_(blue_archive)","kind":"character","postCount":16024,"names":["圣园未花"]}' \
  >> ~/.dsh-comfyui-workbench/danbooru/characters.jsonl
```

格式是 JSONL，**不是**上游的 CSV（运行时只读 `<kind>s.jsonl`，CSV 放进去会被忽略）。

`danbooru:zh` / `danbooru:sync` 写入时都是**整份替换**：会重写整个 `<插件数据目录>/danbooru/<kind>s.jsonl`（先写临时文件再 rename，中途失败不会留半个文件）。所以上面手工追加的那几条，跑一次导入或同步后会被覆盖掉。

**没有别名时不会留空**：这类条目（随包数据里角色 473 条、画师 1258 条）的 `names` 是空数组，但仍能按 tag 名查到 —— 查 `chainsaw_man_(character)` 返回的就是它自己，`danbooru_lookup` 返回的永远是 Danbooru 认的那个标准名。

自抓路径（`danbooru:sync`）会过滤掉二创活动名、带年份的、纯英文变体；导入中文库（`danbooru:zh`）则照单全收 —— 那份数据的别名本来就经过整理，含社区昵称与旧译名。**CP 名**（`レイマリ` 这种两人合称）主要靠「是否被多个 tag 共用」判断 —— 那比猜字符可靠，也不会误伤 `初音ミク`；共用时只保留在热度最高的那条记录上。另有一层保守的字符过滤（带 `×`/`&` 之类的、字面含 `cp` 的、单独一个关系词的）。这样每个别名最多对应一条结果，不会出现"查一个名字弹出两个人、都标精确"。

同步时若遇到限流或网络错误，会退避重试；仍失败的条目会在日志里报出条数（这些条目别名缺失，重跑一次即可补上）。

本组件可以单独关掉（宿主插件页，或配置 `disabledComponents: ['tool.danbooru']`），不影响生图链路。

## 资产库与媒体浏览

资产库支持**图片、视频与音频**产物（视频与音频需带 sidecar 才会出现在默认成图视图；卡片通常显示首帧，灯箱播放器支持 Range 拖动进度条；`.mkv` / `.avi` 等浏览器解不了的容器会给出降级提示，非图片条目不显示复制图片 / 涂蒙版等图片专属按钮）：

- **检索与结构化筛选**：`/items?q=` 除文件名与提示词外也会匹配底模名与工作流 id；工具栏支持按工作流、底模（大小写不敏感子串）与方向（横 / 竖 / 方，5% 容差）筛选。
- **回收站（软删除）**：默认把媒体文件连同同名 `.json` sidecar 与副本移入 `<root>/.trash/`，可在「回收站」弹层里恢复或彻底清空（显式传 `soft=0` 才物理删除）。
- **双图对比**：多选模式勾两张图即可打开对比弹层，支持并排与拉杆两种模式，侧栏只高亮有差异的运行参数。
- **涂蒙版与吃图闭环**：灯箱里可涂绘重绘区域导出遮罩 PNG，连同原图绝对路径填进对话草稿交由 `comfyui_compose` 局部重绘；也可直接点「送入吃图工作流」一键跑放大、去背景等模板。

## 隐藏 NSFW

资产库工具条上，刷新按钮右侧有个省略号 —— 悬浮展开「隐藏 NSFW」。点了之后列表里判定为 NSFW 的资产会被藏起来，按钮旁显示藏了多少张。

判定是**启发式词表**，不是分类器。扫的是文件名、正向提示词、底模名与工作流 id：

- 强信号（`nsfw` / `explicit` / `hentai` / 性器官 / 中文「完全裸露」「完整裸露」「赤裸」「全裸」等）单命中即判
- 中信号（`nude` / `breast` / `lingerie` / 「裸露」「乳房」等）要凑够**两个**才算 —— 动漫 tag 里 `breasts`+`nipples` 是泳装与解剖图的标配，单命中必然误伤

**负向提示词不参与判定**。Danbooru 系底模（AnimagineXL / Pony）的官方推荐负向模板里就写着 `nsfw`，拿它判定会让一整套工作流的图全被藏起来，而那恰恰是在排除成人内容。

过滤只在渲染层：数据仍在内存里，切回「显示」立刻可见，不用重新拉。隐藏状态下的「全选」只会选看得见的那些 —— 否则一次删除会把看不见的一起删掉。

## 工作流管理面板

第二个页签：管理对模型暴露哪些工作流，以及服务当前能不能跑 —— 不复制 ComfyUI 自己的生图前端。

- **按底模分组折叠**：只有 `checkpoint` / `diffusion` 底模各自成组（`\` 与 `/` 路径归一），放大、VAE 或无模型模板统一收进末尾「后处理 / 通用工具」组。组头显示启用计数与缺模型红点；**首次默认全部收起**并记忆展开状态，搜索、筛选、刚导入或体检命中告警时自动展开对应组。
- **顶部单行状态条 + 运行设置**：显示服务状态灯（在线 / 启动中 / 失败）、显存与「运行中 N」（点开是活跃队列抽屉，含排队位次与进度百分比）；中断、释放显存、停止服务（带确认）与全库体检都在此行；`progressStream` 与 `runWait` 收进「运行设置」折叠区。
- **卡片详情与快捷动作**：默认两行紧凑展示，点开卡片才拉取 `GET /workflows/{id}` 展开编辑标题/备注（受控输入 + 脏标记保存）、查看 `basic`/`advanced` 输入槽位、查看缺失模型的本机替代建议（`modelHint`）、查看或删除预设（`presets`）、一键「送进对话」填草稿，以及卡片内二次确认删除。
- **整面拖放与多文件导入**：不用先点开导入框，把 `.json`（API 或 UI 格式）或带工作流元数据的 `.png` 原图直接拖进面板即可导入，支持多文件逐条汇总结果。

## 标签库面板

第三个页签：搜 Danbooru 的四类标签（99372 条），拿到 `tag` 与中文名再贴进提示词。一个输入框同时匹配 tag、中文名、别名——查「长发」「long_hair」「长髪」都会落到 `long_hair`。

- **大类筛选带实到条数**：动作 / 服装 / 外貌 / 构图 / 物件 / 主题 / 性相关 / 其它，每个按钮旁边标着能筛出多少条。分类只覆盖通用标签的 **26.9%**（`ponytail`、`braid` 这种最常见的词都不在 Danbooru 的 wiki 分组里），所以查不到时先看计数——那是"分类没覆盖"，去掉大类再搜就有了。
- **只读 + 复制**：点「复制」拿到裸 tag，没有草稿状态。想攒提示词用 `{{变量}}` 那套工作流模板。
- 首屏约 550ms（读 129ms + 建索引 420ms，四类 99372 条），之后查询 **1–3ms**。关掉组件：`disabledComponents: ["panel.tags"]`。

## 角色库

**20 个 AI 娘角色设定板**（共 100 张切片），用来给工作流找一个角色的标准外观：三视图、表情、服装拆解、道具细节。素材出自 **lmy414** 的 [ai-chan-sheets](https://github.com/lmy414/ai-chan-sheets)，每个条目的具体作者见上游各目录的 `制作清单.json`（01 号起多数是 ZipZipPipe / 胖次狐）。

- **一个角色挂五个槽位**，取图要指明要哪张：`turnaround`（三视图，默认）/ `expression`（表情）/ `outfit`（服装拆解）/ `props`（道具细节）/ `sheet`（整板总览）。这是它和另两个库的结构差别——姿势是「一组多角度」，衣装是「一套一张」，角色是「一个角色五张」。
- **设定板本身就是横的**，一张板里已经排好正面 / 侧面 / 背面，所以喂给模型时通常**不用再拼图**；面板卡片也用 4:3 横版，竖卡片会把三视图裁成中间一个正面。
- **图不随包**：`data/characters/catalog.json` 只有 id、角色名、副标题、品牌与五个槽位的相对路径。图在 GitHub 的 `设定图/` 与 `docs/previews/` 两棵子树下，运行时经服务端代理按需取、落本机缓存，**不预取也不镜像**。
- **15 个品牌**：DeepSeek 4 / OpenAI 2 / 小米 2，其余智谱 GLM、百度、阿里、月之暗面、字节、MiniMax、xAI、Google、Anthropic、美团、Mistral、Meta 各 1。面板按品牌筛，点开卡片才拉那五张——20×5 全预加载会把上游打满。
- **许可比另两个库严格一档**：CC BY-NC-SA 4.0，可作生成参考，但**不得商用，也不得再分发图像数据**。12–14 号上游标注作者为 `unknown`，这里照实保留。详见 [data/characters/NOTICE.md](data/characters/NOTICE.md)。
- 关掉组件：`disabledComponents: ["panel.characters"]`。数据更新：`npm run characters:import`（`npm run characters:check` 只校验不写盘）。
- **上游变了会有人发现**：`npm run characters:verify` 对 120 条路径发 HEAD，核对每一条仍可达、且字节数与 `catalog.json` 记的一致；不一致会逐条列出来并非零退出。默认只拿状态码与长度（缺长度时才补一个 `Range: bytes=0-0` 取首字节），**不下载、不落缓存** —— 上面那条许可边界不变。`--limit 10` 抽查，`--json` 给 CI 读。

## 姿势库

第四块：**288 组人体姿势、1439 个角度**的人体线稿，用来给工作流找一个"人要怎么站/坐/躺"的参考图。素材出自 **ギア**（[@giaaibusi](https://x.com/giaaibusi)）的 [AI Pose Gallery](https://ai-pose-gallery.pages.dev/)；中文译名、分类体系与四体系划分来自 **Anhao** 的 [中文版镜像](https://github.com/anhao/ai-pose-gallery-zh)。本插件只做聚合，没有重画任何一张线稿 —— 详见[致谢](#数据来源与致谢)。

- **图不随包**。仓库里只有名称、分类与图地址（`data/poses/catalog.json`，253 KB）；线稿在用到时经**服务端代理**读取并落盘缓存到 `<插件数据目录>/cache/poses/`。浏览器不直连第三方图床 —— 既不为一张缩略图把出口 IP 交出去，也绕不开我们自己的缓存与失败短路。版权与使用限制见 [data/poses/NOTICE.md](data/poses/NOTICE.md)：素材**不得用于商业用途**，本项目的 MIT 不覆盖任何一张线稿。
- **取一次就算数**：内存 32 张 + 磁盘缓存（上限 256 MB，按最久未用清理），同一个视角的并发请求只打一次上游。上游连着失败几次会短路 30 秒，面板显示「线稿暂时取不到」而不是让几十个缩略图各自挂 20 秒超时。
- **五个角度**：正面 / 斜侧 / 侧面 / 俯视 / 仰视，卡片上直接切。287 组有满 5 个角度，1 组只有 4 个。
- **默认全给**：288 组都在，不做内容筛选。标了成人向的 190 组（性感系 + 双人体系，加两个明确分类）只在卡片上有个小标记；想收窄就勾「只看常规」，那是使用者自己的选择。
- **拿它出图**：点「取原图」把线稿存进 uploads，返回的路径就是工作流的图片输入；模型侧用 `comfyui_pose`：给 `query` 找、给 `id` 取。这个面板不自己调生图 API —— 出图只有 `comfyui_run` 一条路。
- 检索是本地线性扫 288 组（微秒级）。**这里不做倒排索引**：标签库 99372 条才值得建 2-gram，288 条建索引是负优化。
- 关掉组件：`disabledComponents: ["panel.poses"]`。数据更新：`npm run poses:import`。

## 衣装库

第五块：**1407 套现实风格衣装**（图里没有人物），用来给工作流找服装参考。衣装集 **COSTUME-DB-01** 出自 **ギア**（[@giaaibusi](https://x.com/giaaibusi)）的 [AI Costume Gallery](https://ai-costume-gallery.pages.dev)；中文名称、中文标签与英文关键词来自 **Anhao** 的镜像。接入方式与姿势库完全一样 —— 元数据随包、图经服务端代理按需取。

- **自带英文关键词**，这是它比姿势库更有用的地方：每套都有一条 `ivory frill knit denim mini skirt coat socks white sneakers` 这样的英文串，卡片上一行、一键复制，直接能拼进提示词。1407 套覆盖率 100%。
- **图不随包**：`data/costumes/catalog.json`（560 KB）只有编号、中文描述、中文标签、英文关键词与图地址。图在 `ai-pose-gallery.anhao.app` 的 `thumbs/costume/` 与 `img/costume/`，格式是 **webp**（姿势库是 jpg/png，所以两条路径白名单是分开的，互不接受对方的形状）。
- **八类**：春季 215 / 夏季 254 / 秋季 244 / 冬季 253 / 内衣・睡衣 199 / 性感穿搭 140 / 泳装・度假 54 / 派对・礼服 48。
- **默认全给 1407 套**，不做内容筛选；标了成人向的 393 套（内衣、泳装、性感三类）只在卡片上有个小标记，勾「只看常规」才收窄到 1014 套。
- **缓存与短路**与姿势库共用同一个实现（`createImageCache`），只是换了缓存目录 `cache/costumes/` 与路径白名单 —— 单飞、失败冷却、字节头校验复制一遍必然漂移。
- 授权与姿势库不同：上游允许把服装图**用作创作参考**（含编辑与商业作品中的参考），但禁止再分发图像数据本身。详见 [data/costumes/NOTICE.md](data/costumes/NOTICE.md)。
- 关掉组件：`disabledComponents: ["panel.costumes"]`。数据更新：`npm run costumes:import`。

## 终端面板

第七个面板（在资产库、工作流管理、标签库、角色库、姿势库、衣装库之后），展示 ComfyUI 的**命令行输出**。想看服务在干什么、卡在哪一步、模型加载到几成 —— 这些只在终端里，GUI 上看不到。

- **外部启动的实例也能看**：插件拉起的进程直接接 stdout / stderr；外部实例（Desktop 自己起的那些）拿不到 stdout，改读它写的 `user/comfyui.log`。两条路只走一条 —— ComfyUI 的 logger 同时挂 Stream 与 File 两个 handler，两边都读是每行两份。
- 服务没在跑时，面板上有「启动」按钮，直接拉起，不用先回对话生成一张图。
- 1 秒轮询拉增量（带 cursor，不重复下载整屏）；自动跟随底部，但你往上翻时不会被拽回来。
- 支持暂停、按关键字过滤、清屏。缓冲保留最近 2000 行，更早的会滚出并提示。
- ANSI 转义（颜色、进度条的 `\r` 刷新）在入库前剥掉，否则是一屏乱码。
- 子进程被强制 `PYTHONIOENCODING=utf-8` —— Windows 上不指定的话 Python 按控制台代码页输出，中文全是豆腐块。

关掉它只影响这个面板（`panel.terminal`），其它组件照常。

## 产物与通知

- 产物默认写入 `<当前工作区>/comfyui-output`，主产物旁写一份 `<文件>.json` sidecar（提示词、seed、工作流、原始尺寸、promptId）；一次出多张时只有第一张带 sidecar。
- 图片**只给路径与原始像素尺寸**，不内联字节：宿主会按 `{type:'image', attachment}` 重建请求，裸 base64 会抛错并污染该会话的后续请求。
- 出图完成后由插件主动通知对话（`Agent.followup`，来源 `plugin:dsh-comfyui-workbench`）；完成 / 失败 / 超时三条路径都只投递一次。

## 架构与设计

插件由 **1 个包根 `core` + 12 个可独立开关的子路径 entry** 组成。每个 entry 单独用 esbuild 打包，模块级状态不跨 bundle 共享，因此全部运行时状态、HTTP 路由表与素材注册表统一收敛到锚定在 `ctx.root` 上的共享 `Runtime`。

### 装配与运行时拓扑

```mermaid
flowchart LR
    subgraph Host["DSH 宿主"]
        HostWeb["Web 宿主槽位与服务\n(slots / betterSidebar / layout / locale)"]
        Loader["Cordis Loader\n(13 条 entry / webServer / tools)"]
        Agent["对话模型 / Agent"]
    end

    subgraph Adapter["DSH 双向适配层（唯一宿主接触面）"]
        ClientHost["client/host\n(slots / runtime / types)"]
        ServerHost["shared/host\n(adapter / session / skill)"]
    end

    subgraph WebUI["浏览器工作台"]
        UI["Workbench.tsx\n(5 页签外壳)"]
    end

    subgraph Core["core 入口 (src/index.ts)"]
        Router["HTTP 分派器\n/comfyui-workbench/api\n(WRITABLE / POST_ONLY / selfManaged)"]
        Config["/config 与 skill"]
        RT["共享 Runtime\n(锚定在 ctx.root)"]
    end

    subgraph Entries["12 个组件 entry"]
        P_Main["面板: gallery / workflow / terminal\n(挂载路由)"]
        P_Mat["素材面板 + 工具:\nmaterials / characters / poses / costumes / tags\n(注册 rt.materialRegistry / rt.materials 与路由)"]
        T_Gen["工具: generate + edit\n(读 rt.materialRegistry 与 rt.runs)"]
        T_Flag["开关: sync-wait\n(由 generate 读 disabledComponents)"]
        T_Dan["工具: danbooru\n(独立，不碰 Runtime)"]
    end

    HostWeb <--> ClientHost --> UI
    UI -- "fetch" --> Router
    UI -. "隐藏已关页签" .-> Config

    Loader -- "ctx / tools / effect" --> ServerHost
    Agent <-- "工具调用 / Agent.followup" --> ServerHost
    ServerHost -- "路由与生命周期" --> Core
    ServerHost -- "统一注册工具与路由" --> P_Main & P_Mat & T_Gen & T_Dan
    T_Gen -- "session 完结通知" --> ServerHost

    Router -- "查 mergedRoutes" --> RT
    P_Main & P_Mat -- "acquire() 挂载" --> RT
    T_Gen -- "acquire() 读写" --> RT
    T_Flag -. "影响 wait 参数" .-> T_Gen
```

### 出图、索引与相册浏览的数据流

```mermaid
flowchart LR
    subgraph In["触发入口"]
        ToolRun["模型调 comfyui_run / batch / rerun"]
        PanelRun["工作流面板 /run 或 /rerun"]
        GalleryUI["相册面板浏览与操作"]
    end

    subgraph Engine["执行与收集 (shared/run + comfy)"]
        Run["submitWorkflow -> ComfyUI\n(自动拉起 Supervisor + /prompt)"]
        Watch["watchRun / sweepRun\n(后台盯守与断点重查)"]
        Collect["collectArtifacts\n(落盘产物 + sidecar .json)"]
        Record["recordArtifacts\n(去重写入 AssetIndex)"]
    end

    subgraph Store["外部服务与本地存储"]
        Comfy["ComfyUI 实例\n(HTTP / WS / comfyui.log)"]
        Disk["输出目录 + .trash/\n~/.dsh-comfyui-workbench/"]
        Upstream["第三方图床 / Danbooru\n(服务端代理按需缓存)"]
    end

    ToolRun & PanelRun --> Run
    Run <--> Comfy
    Run --> Watch --> Collect
    Collect -- "写图/音视频 + sidecar" --> Disk
    Collect -- "onCollected" --> Record --> Disk
    Watch -- "shared/host/session\n(deliverSessionNotice -> Agent.followup)" --> ToolRun

    GalleryUI -- "/items /file(Range) /trash /meta" --> Disk
    P_Proxy["角色 / 姿势 / 衣装代理"] --> Upstream
    P_Proxy -- "落盘到 cache & uploads" --> Disk
```

### 模块依赖边界（由 `tests/arch.mjs` 守门）

```mermaid
flowchart BT
    DSH["DSH 宿主原始 API\n(ctx.get / ctx.effect / slots / betterSidebar / followup)\n※ 仅适配层可直调，其余层由 arch.mjs 阻断"]

    subgraph Bottom["shared 最底层 (无内部上行依赖)"]
        Host["shared/host【服务端适配层】\n(adapter / session / config / paths / prefs / skill / toggles)"]
        HTTP["shared/http\n(respond / readRawBody)"]
        Media["shared/media\n(MIME / 媒体类型 / PNG 文本块)"]
    end

    subgraph Mid["shared 中层"]
        Authz["shared/authz\n(rootsOf / isAuthorized)"]
        Workflow["shared/workflow\n(API/UI 转换 / IO 推断 / store)"]
        Comfy["shared/comfy\n(client / supervisor / catalog / audit)"]
        Tools["shared/tools\n(ToolSpec / 解析辅助)"]
        Run["shared/run\n(submit / watch / sweep / sidecar / record)"]
    end

    subgraph Comp["组件与入口层 (组件之间禁止互相 import；server 不得依赖 client)"]
        Entry["src/index.ts & src/entries/*\n(13 条 Cordis 入口)"]
        Server["components/*/server & tools"]
        ClientPanel["components/*/client"]
    end

    subgraph Shell["浏览器外壳 (src/client/)"]
        ClientHost["client/host【客户端适配层】\n(slots / runtime / types)"]
        ShellCore["api / i18n / icons / types / actions"]
        Assembly["Workbench.tsx & client/index.tsx\n(唯一允许的 SHELL_ASSEMBLY)"]
    end

    Host -- "唯一服务端宿主入口" --> DSH
    ClientHost -- "唯一客户端宿主入口" --> DSH

    Authz --> Host
    Workflow --> Host
    Comfy --> Host & Workflow
    Tools --> Host & Comfy & Workflow
    Run --> Host & Comfy & Workflow & Media

    Entry --> Server & Host
    Server --> Mid & Bottom
    ClientPanel --> ShellCore
    Assembly --> ClientPanel & ClientHost & ShellCore
```

- **跨 bundle 幂等靠 `Runtime` 与磁盘 sidecar**：`RunRegistry` 挂在 `Runtime` 上供各 entry 共享；重复收集产物的最终幂等判据落在磁盘 sidecar 的 `comfy.promptId`，索引 `assets.jsonl` 也可从 sidecar 完整重建。
- **组件解耦靠运行时注册表**：`comfyui_compose` 等编排工具不直接 import 姿势/衣装/角色面板源码，而是读取组件上线时挂进 `rt.materials` 的接口；HTTP 路由也通过 `rt.routes` 动态汇总。
- **只由包根挂载浏览器端**：宿主只给包根说明符装配 `exports["./client"]`，因此 `core` 负责托管前端外壳与 `/config`、兜底 HTTP 前缀。

## 目录结构

```
src/client/styles.css             工作台外壳样式（面板的样式各自一份 .css，与组件同目录）
src/components/panel-gallery/     资产库：server/(路由/扫描/索引/缩略图) + client/
src/components/panel-workflow/    工作流管理：server/(路由/运行/导入/配置) + client/
src/components/panel-tags/        标签库：server/(索引/搜索/更新任务) + client/
src/components/panel-materials/   统一素材中心：server/(图鉴/个人库/统一路由/工具) + client/
src/components/panel-characters/  角色库：server/(目录/Adapter/路由/工具)
src/components/panel-poses/       姿势库：server/(目录/Adapter/取图代理/工具)
src/components/panel-costumes/    衣装库：server/(目录/Adapter/路由/工具)
src/components/panel-terminal/    终端面板：server/(日志抓取) + client/
src/components/tool-generate/     生图工具
src/components/tool-workflow-edit/ 工作流编辑工具
src/components/tool-danbooru/     Danbooru 标签查询工具
src/shared/                       公用逻辑：host(含 DSH 服务端适配) / materials / comfy / workflow / run / tools / http / authz / media
src/http/                         HTTP 前缀与分派（router）
src/client/                       UI 外壳：页签、api、i18n、图标
src/client/host/                  DSH Web 宿主适配层：slots / runtime / types
src/index.ts                      包根入口（承载浏览器端 + 初始化共享运行时）
src/entries/                      十二个组件 entry 的入口（core 即 src/index.ts）
src/runtime.ts                    跨 entry 共享的运行时（锚点挂在 ctx.root 上）
```

`npm test` 的首项（`node tests/arch.mjs`）会强制四条边界：`shared` 内部单向（host 最底）、组件 `server` 不依赖任何 `client`、外壳公共模块不依赖具体组件、原始 DSH 宿主 API 只允许出现在 `shared/host` 与 `client/host` 等适配层。紧跟着的 `tests/arch-write-routes.mjs` 走 `router.ts` 的三张表，要求每个写接口都有一条走真实分派层与 `fetch` 的用例 —— 直接调组件 handler 的单测反复出现「全绿但真机 405」，这道检查就是为此设的。`KNOWN_UNTESTED` 已清零，目前 **21/21** 全覆盖。

## 开发

```sh
npm install
npm run hooks:install  # 可选：启用仓库原生 .githooks（pre-commit / pre-push 门禁）
npm run build      # src → lib/index.js（宿主）+ lib/client.js（浏览器）+ lib/entries/*.js + lib/{workflow,store,run,comfy}.js（测试用）
npm test           # 架构边界 + 写接口覆盖 + 类名 + 宿主接口 + 客户端渲染 + 各组件功能
npm run typecheck
npm run accept     # 对着跑着的 DSH 逐条打勾（真实环境验收）；-- --run 会跑一次完整出图
node scripts/compat.mjs   # 工作流兼容性扫描：缺节点 / 缺模型 / 需选图
```

`node scripts/smoke-workflows.mjs` 逐个真跑工作流（参数压到 512 长边、1 步），只验证"能提交、能出图、能取回"。

导入工作流：在「工作流管理」面板点右上角「导入」或直接把文件拖进面板（支持多文件批量拖入），同时支持 **API 格式 JSON**、**ComfyUI UI 格式工程 JSON**（自动转换，面板在线时优先结合 `/object_info` 映射控件）与**带工作流元数据的 PNG 原图**（从内嵌 `prompt` / `workflow` 块还原）。CLI 批量导入用 `node scripts/import.mjs <workflow.json>`（`--list` 看已有），同样支持 API 与 UI 格式 JSON。

## 兼容

| 插件 | 关系 |
| --- | --- |
| [`dsh-comfyui-image`](https://github.com/wbb316/dsh-comfyui-image) | **配套**：读它落盘的图片与 sidecar，以及它配置里的 `outputDir`。不 import 它的代码 |
| [`dsh-better-sidebar`](https://github.com/omdsh-dev/DSH-better-sidebar) | **可选**：注册页签；没装不影响原生侧栏入口。页签需在侧栏「+」菜单里添加一次 |
| [`dsh-comfyui-album`](https://github.com/YuChenLiao/dsh-comfyui-album) | **前身**：建议卸载。迁移：在本仓库目录里跑 `node scripts/migrate-album.mjs --write`（该脚本不随包分发） |

## 文档

- 设计方案：[docs/design.md](docs/design.md)
- 变更记录：[CHANGELOG.md](CHANGELOG.md)

## 数据来源与致谢

**这几个数据集都不是本项目的产出。** 本插件做的是聚合、字段规范与索引；图片一张都不随包分发
（元数据随包，图由使用方经服务端代理按需读取）。各数据集的授权彼此不同，逐条写在各自的
`NOTICE.md` 里，这里只点名作者。

### 标签库：Danbooru 与它的中文译名库

`data/danbooru/{characters,artists,copyrights,general}.jsonl`（共 99372 条）来自
[amenorira/danbooru-tags-data-zh](https://github.com/amenorira/danbooru-tags-data-zh)
（MIT，© 2026 amenorira），收录 Danbooru 上图片数 > 50 的标签及其中文名、别名与注释。
数据随插件分发在 `data/danbooru/`，上游的许可原文一并保留（见 [data/danbooru/LICENSE](data/danbooru/LICENSE)
与 [NOTICE.md](data/danbooru/NOTICE.md)）。

本插件只做了这些转换：字段名映射（CSV → JSONL）、按 `category` 过滤行、`names` 规范化
（中文名前置、丢弃与 tag 同名的项、丢弃空串、记录内去重）、以及共用别名去重（去掉被多条记录
共用的 CP 名等，同一别名只保留在热度最高的那条记录上）。tag、中文名与注释文本本身未改动。
上游更新后按上文的 `danbooru:zh` 重新导入。

### 标签分组：Danbooru 的 wiki

`data/danbooru/groups.jsonl`（91 组 / 15064 个 tag）来自 **Danbooru** 的
[`tag_groups`](https://danbooru.donmai.us/wiki_pages/tag_groups) wiki 文章 —— 这套分组只有
wiki 而没有 API，所以是把那篇文章解析下来的（`npm run danbooru:groups`）。分组名与成员关系归
Danbooru 及其贡献者所有；本插件只做了归并（把 91 组映射到界面上的八类）与索引。

### 姿势库：ギア 的 AI Pose Gallery

| | |
|---|---|
| 288 组姿势线稿（1439 个角度）与原始日文数据 | **ギア**（[@giaaibusi](https://x.com/giaaibusi)），[AI Pose Gallery](https://ai-pose-gallery.pages.dev/) |
| 中文译名、分类体系与四体系划分 | **Anhao**（[anhao/ai-pose-gallery-zh](https://github.com/anhao/ai-pose-gallery-zh)），镜像站 <https://ai-pose-gallery.anhao.app> |

本插件只取了**白模那一套**（深度图、人像库、二次元服装都没取），只做聚合与索引。
素材**不得用于商业用途**，本项目的 MIT 不覆盖任何一张线稿 —— 详见 [data/poses/NOTICE.md](data/poses/NOTICE.md)。

### 衣装库：ギア 的 COSTUME-DB-01

| | |
|---|---|
| 1407 套衣装图与原始数据（COSTUME-DB-01） | **ギア**（[@giaaibusi](https://x.com/giaaibusi)），[AI Costume Gallery](https://ai-costume-gallery.pages.dev) |
| 中文名称、中文标签、英文关键词 | **Anhao**（[anhao/ai-pose-gallery-zh](https://github.com/anhao/ai-pose-gallery-zh)），镜像站 <https://ai-pose-gallery.anhao.app> |

授权与姿势库**不同**：上游允许把服装图用作创作参考（含编辑与商业作品中的参考），但禁止再分发
图像数据本身（原尺寸与加工后的都一样）。详见 [data/costumes/NOTICE.md](data/costumes/NOTICE.md)。

### 角色库：lmy414 的 ai-chan-sheets

| | |
|---|---|
| 20 个 AI 娘设定板（三视图 / 表情 / 服装 / 道具 / 整板，共 100 张切片） | **lmy414**（[lmy414/ai-chan-sheets](https://github.com/lmy414/ai-chan-sheets)），各角色的具体作者见上游 `制作清单.json`（01 号起多数为 ZipZipPipe / 胖次狐） |
| 图片索引与预览图 | 编译期从该仓库的 README 图鉴表格与 git tree 生成，不含任何图像字节 |

授权是 **CC BY-NC-SA 4.0**：可作生成参考，**不得商用，也不得再分发图像数据**（含镜像与批量预取）。
所以本插件只把元数据随包，图片在用户点开/取图时代理一次、落本机缓存，不做预取也不做镜像。
12–14 号在上游标注的作者为 `unknown`，这里照实保留、不代为归属。
详见 [data/characters/NOTICE.md](data/characters/NOTICE.md)。

### 外观图鉴：女性之美 / Female Appearance Atlas

| | |
|---|---|
| 7,539 个配图词条（9 大领域 / 219 个类别）、246 套系统角色组合卡与 781 张 WebP 拼图板 | **女性之美 / 女性角色外观图鉴及对应贡献者**（[GladosAI/female-appearance-atlas](https://github.com/GladosAI/female-appearance-atlas)），在线图鉴 <https://gladosai.github.io/female-appearance-atlas/> |
| 本仓库元数据转换 | 编译期通过 `scripts/import-atlas.mjs` 转换为 `data/atlas/pack.json`，不含任何图像字节 |

授权边界：上游程序代码采用 **MIT**；图鉴词条名称、中文简介、设计要点、分类编排、组合卡与 AI 配图采用 **[CC BY-NC 4.0（署名—非商业性使用 4.0 国际）](https://creativecommons.org/licenses/by-nc/4.0/)**，仅限非商业使用，使用时需合理署名并保留许可链接；其中 6 张大都会博物馆馆藏照片保留 **Met Open Access / CC0-1.0** 第三方例外状态。本插件只随包分发元数据与裁切坐标，图片由服务端代理按需从 GitHub Pages 拉取并缓存于本机数据目录。
详见 [data/atlas/NOTICE.md](data/atlas/NOTICE.md)。

### 设计上的参考

服务端代理取图这套做法的起点是澜资的 gen-ai-pose-image 插件（"元数据随包、图按需取"）；
本插件在此基础上补了磁盘缓存上限、单飞、失败冷却与字节头校验。代码是重写的，没有复用其源码。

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
