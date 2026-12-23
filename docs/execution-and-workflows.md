# 工作流 IO 引擎 v2 与出图执行全链路

> 本文为 `dsh-comfyui-workbench` 核心引擎的单一事实来源（SSOT），涵盖两大部分：工作流 IO 反推引擎 v2（`packages/core/src/workflow/`）与出图执行、进度、取消信号、下载超时及容错矩阵（`packages/core/src/run/`、`comfy/`、`tools/generate/`）。

---

## 一、工作流 IO 反推引擎 v2（`packages/core/src/workflow/`）

工作台的原则是「对用户与模型只暴露清晰的输入输出槽位（IO 面），节点连线细节留在后台」。

### 1.1 导入格式、哈希与本地三文件

- **格式识别与自动转换**：[detect.ts](../packages/core/src/workflow/detect.ts) 与 [from-ui.ts](../packages/core/src/workflow/from-ui.ts) 支持 API 格式 JSON、ComfyUI UI 工程 JSON（含 `nodes` + `links`，面板拖放导入时调用 `convertUiToApi` 转成 API 格式）以及内嵌工作流元数据的 ComfyUI 原图 PNG。
- **内容哈希**：`hashWorkflow(workflow)` 计算 API 工作流的 SHA-256，用于缓存失效、`.schema.json` 防漂移及 `comfyui_workflow_edit` 的 `expectHash` 并发锁。
- **模板目录（`~/.dsh-comfyui-workbench/workflows/`）四件套与整包分享**：
  - `<id>.json`：API 格式工作流本体；
  - `<id>.meta.json`：启用状态、标题/备注、`tags`、`presets`（`updatedBy: 'user' | 'agent'`）；
  - `<id>.schema.json`：可选人工或模型固化声明（绑 `workflowHash`）；
  - `<id>.skill.md`：工作流专属使用经验（Markdown，硬上限 16 KB，软预警 4 KB），由 [skill.ts](../packages/core/src/workflow/skill.ts) 与 `SkillReadGate`（经 `getProcessSlot('cwb.skillReadGate')` 跨 bundle 共享）管理必读门禁（`workflowSkillGate: 'with-skill' | 'always' | 'off'`），支持 `section: 'skill' | 'surface' | 'nodes' | 'all'` 按需局部读取、`options` 25 项裁剪、`workflow.skillAck` 上下文自证与 `contextEpoch` 压缩失效保护，写回支持 `expectSkillHash` 乐观锁与 `append`/`replace`；
  - `.cwb.zip` 整包（`cwb-workflow-bundle/v1`，[bundle.ts](../packages/core/src/workflow/bundle.ts)）：导出时自动清零 `secret` 槽位与本机绝对路径，导入时两阶段预检缺失节点/模型并支持 `modelMap` 替身映射。

### 1.2 离线纯同步反推（`inferSurface`）

`buildSurface` 保持**纯离线同步**（不依赖在线 `/object_info` 也能秒级出 IO 面），[infer.ts](../packages/core/src/workflow/infer.ts) v2 引入了五项核心机制：

1. **输出反向可达性裁剪（`activeNodesFromOutputs`）**：
   - 先识别末端输出节点（`inferOutputs`，按类名识别 `image` / `video` / `audio` / `file`，保留含 `save` / `preview` / `combine` / `output` 的末端节点如 `VHS_VideoCombine`），再从输出反向遍历连线；
   - 完全不连向输出的孤立/僵尸节点直接裁剪并在 `notes` 中写明忽略数量，不向模型暴露无效旋钮。
2. **噪声键与内部键过滤（`INTERNAL_INPUT`）**：
   - 跳过连线输入、模型文件名（交由 `inferModels` 统一提取）、内部键（`vae` / `clip` / `batch_size` / `filename_prefix` 等），以及 ComfyUI UI 导出残留噪声键 `control_after_generate`、`upload`。
3. **新生态图回溯与占位符跳过**：
   - 正负提示词回溯（`collectPromptBindings`）的锚点覆盖各类 `Sampler`、`CFGGuider`、`BasicGuider`、`FluxGuidance`（支持 `conditioning` 入口）；
   - `traceText` 允许空字符串默认值、自带防环 `visited`、最多下钻 `MAX_TRACE_DEPTH = 9`（10 层），并显式拦截 `ConditioningZeroOut`；
   - 模型提取（`inferModels`）覆盖 `checkpoint`、`diffusion`（`UNETLoader` / `DiffusionModelLoader` 等）、`lora`、`vae`、`upscale`，显式跳过 `{{...}}` 变量占位符（消除误报）；
   - 高频旋钮优先级列表覆盖 `length`、`num_frames`、`fps`、`frame_rate`、`shift`、`guidance`（暴露上限 `MAX_EXPOSED_SLOTS = 24`，`basic` 槽位上限 `3`）。
4. **一对多联动绑定（`bind: string | string[]`）**：
   - 当不同节点出现同名同类型同默认值的参数（如双路宽高、同值多 `seed`、SDXL `text_g`/`text_l` 同值）时，不再丢弃第二节点，而是合并为 `bind` 数组；
   - 全链路（[variables.ts](../packages/core/src/workflow/variables.ts)、[overrides.ts](../packages/core/src/run/overrides.ts)、[workflow-edit.ts](../packages/core/src/tools/workflow-edit.ts)、[workflow-inspect.ts](../packages/core/src/tools/generate/workflow-inspect.ts)）统一经由 `bindTargetsOf` 与 `matchesBind` 展开写入和匹配。
5. **下游消费角色语义标注（`inferDownstreamRole`）**：
   - 对 `image` / `mask` 槽位沿输出下探 1–2 跳，识别 `Inpaint` / `SetLatentNoiseMask`、`ControlNet`（含 `Openpose`/`DWPose`）、`IPAdapter`、`Redux`/`StyleModel`、`VAEEncode`（图生图底图）与 `Upscale`；
   - 语义写入 `label`（未设自定义节点标题时）与 `hint`，克制改稳定 `name`，直接提升 `comfyui_compose` 自动配槽命中率并保护既有 `presets` / `rerun`。

### 1.3 `/object_info` 纯同步渐进增强

联机查阅工作流或全库体检时，通过 `enrichSurfaceWithObjectInfo(surface, objectInfo, workflow?)`（[surface.ts](../packages/core/src/workflow/surface.ts)）对离线 IO 面做纯同步后处理：

- `COMBO`（或字符串选项列表）→ 自动升级为 `type: 'enum'` + `options`（超过 `MAX_ENUM_OPTIONS = 80` 项时截断并确保 `default` 保留在尾位；跳过 `image`/`mask` 槽位避免破坏传图语义）；
- 数值约束 → 仅在缺省时补齐 `min`、`max`、`step`；
- 提示文案 → 将节点输入 `tooltip` 写入 `hint`；
- 传入 `workflow` 时 → 同步校验 `missingNodes` 并将 `/object_info` 中真实标明 `output_node: true` 的节点补齐 `outputNode: true` 标记。

配套的 [ComfyClient](../packages/core/src/comfy/client.ts) 对 `/object_info` 启用 `30s` 短 TTL 缓存（`objectInfoTtlMs`）：新放入目录的 LoRA/模型无需改 `.schema.json` 或重启插件；一旦提交或选模遇缺失模型/未知 LoRA，上层可自动触发 `refresh: true` 热刷新重检。

### 1.4 受控 `.schema.json` 持久化与老模板兼容

- 模型侧通过 `comfyui_workflow_edit { workflowId, schema, expectHash }`（需传当前 `workflowHash` 防写入漂移）固化 `<id>.schema.json`，写入时逐条校验 `schema.vars[].bind` 指向真实节点输入且非上游连线，同时写入当前 `workflowHash`。
- `mergeDeclaredVars` 合并人工/模型声明与自动推断槽位时采用**「先按 `name` 匹配，找不到时按 `bind` 重叠兜底」**，保护模板升级或反推规则演进后的老 `presets` 与 `rerun`；若模板本体改动导致哈希变化，检查接口会透出 `schemaStale: true`。

---

## 二、出图执行、实时进度、取消信号与下载超时全链路

### 2.1 执行与数据流全景

```mermaid
flowchart LR
    subgraph Entry["调用入口"]
        Tools["comfyui_run / batch / rerun\n(JSON output.render)"]
        Panel["工作流面板 /run 或 /rerun"]
    end

    subgraph Submit["预检与提交 (runner.ts / client.ts)"]
        Pre["resolveOutputDir + applyOverrides + preflight"]
        Ensure["queuePrompt 触发 ensureReady\n(撞非 ComfyUI 端口自动顺延换绑)"]
    end

    subgraph WaitOrBg["等待与后台跟踪 (runner.ts / notify.ts)"]
        Sync["waitForRun\n(signal 中断 + 预算约束)"]
        Bg["watchRun / sweepRun\n(异步或转后台接管)"]
        Ws["/ws 进度与内存潜空间预览\n(按 clientId 复用，单帧上限 2MB)"]
    end

    subgraph Collect["查询与收集 (skipEnsure: true)"]
        Hist["checkRun -> client.history()\n(30s 超时, skipEnsure)"]
        View["collectArtifacts -> client.view()\n(viewTimeoutMs 只收窄不放大, 单飞隔离)"]
    end

    subgraph Settle["落盘、登记与回传"]
        Disk["写入 outputDir + sidecar .json"]
        Idx["recordArtifacts (AssetIndex) + deliverables"]
        Notice["deliverNotice (Agent.followup)\nBatchCollector 批次汇总"]
        Card["ToolRunCard 轮询 /run-status & /run-preview"]
    end

    Tools & Panel --> Pre --> Ensure
    Ensure -- "wait / sync" --> Sync
    Ensure -- "async" --> Bg
    Sync -- "aborted / output_timeout" --> Bg
    Bg <--> Ws
    Sync --> Hist --> View
    Bg --> Hist
    View --> Disk --> Idx --> Notice
    Tools -. "JSON promptId" .-> Card
    Ws -. "RunRegistry.progress + previewSeq" .-> Card
```

### 2.2 `outputPath` 解析与路径工作流闭环

- **相对路径强制锚定会话根**：`resolveOutputDir(rawOutputPath, sessionDir, fallbackDir)`（[paths.ts](../packages/core/src/foundation/paths.ts)）在收到相对路径时强制按当前对话项目根 `sessionDir` 解析；若无 `sessionDir` 则直接以 `invalid_output_path` 拒绝，杜绝静默落盘进 DSH profile `cwd` 再复制导致的双份资产。
- **路径工作流/自定义输出节点收图**：`fileRefsOf()` 与 `pickArtifacts()` 优先收集 `SaveImage` 等持久化输出，过滤中间产物与临时 `PreviewImage`（并把跳过的中间产物明确记进 `notes`）；只要 `/history` 返回输出引用，统一经 `/view` 拉回目标 `outputDir` 并补齐 sidecar，全部拉不回时以 `output_unreadable` 显式报错。

### 2.3 对话卡片实时进度与 JSON 输出契约

- `comfyui_run`、`comfyui_run_batch` 与 `comfyui_rerun` 统一经由 `output.render` 输出 `JSON.stringify(value)`（见 [run.ts](../packages/core/src/tools/generate/run.ts)）。
- 对话流卡片 [ToolRunCard.tsx](../packages/dsh/src/client/components/ToolRunCard.tsx) 的 `parseToolResult()` 要求文本以 `{` 开头，从中提取 `promptId` / `promptIds` 后每 `2s` 轮询 `GET /comfyui-workbench/api/run-status` 与 `GET /comfyui-workbench/api/run-preview`。
- `watchProgress()`（[progress.ts](../packages/core/src/comfy/progress.ts)）按 `(WebSocket 构造器, url)` 共享复用基于提交方 `clientId` 的 `/ws` 连接（Node 建连显式设置 `binaryType = 'arraybuffer'`），防止同 `clientId` 并发互踢；二进制潜空间预览帧仅保留内存最新一帧（单帧上限 2 MB、运行进终态自动清除、全程零落盘）。

> [!IMPORTANT]
> **红线提示**：`ToolRunCard` 将 `state === 'unknown'` 视作终态并立即停表。因此凡是**需要转入后台继续盯守并刷新卡片**的路径（如 `aborted`、`output_timeout`），`RunRegistry` **不得**写入 `state: 'unknown'`，必须保留活跃状态交给 `watchRun` / `sweepRun` 收敛为 `'done'` 或 `'failed'`。

### 2.4 宿主取消信号（`AbortSignal`）闭环

用户点击停止或发送新消息打断当前轮次时，宿主 DSH 工具管道会将返回值改写为 `ABORTED`，但 ComfyUI 侧生成任务仍在运行（插件从不自动发 `/interrupt`，避免扔掉算了一半的图）。自 `v0.10` 起：

1. **立即退出等待**：`waitForRun` 接受 `exec.signal`，并将其透传至 `client.history()`、`client.view()`（通过 `AbortSignal.any([timeoutSignal, externalSignal])` 实时打断挂起中的 HTTP 请求与 body 读取）以及可打断的 `sleepUnlessAborted()`，取消发生时立即返回 `{ ok: true, pending: true, aborted: true, reason: 'aborted' }`。
2. **`comfyui_run` 转后台与通知**：检测到 `outcome.aborted === true` 后，保留活跃状态、挂载 `watchRun`（有 `deliverNotice` 时）或 `sweepFallback` 继续后台收图/写 sidecar/登记索引与交付物，并在 `try/catch` 保护下通过 `deliverNotice` 投递一条「已取消但已转后台等图」通知。
3. **`comfyui_run_batch` 与 `comfyui_rerun` 停止后续提交**：两者外层 `for` 循环入口检查 `exec?.signal?.aborted`，一旦取消或 `waitForRun` 返回 `aborted` 立即 `break`，不再把剩余批次提交给 ComfyUI 队列；`run_batch` 调用 `BatchCollector.shrinkTotal()` 将汇总期望条数缩减为实际已提交数（`0` 条时销毁定时器），保证已提交任务跑完后立即汇总，不会空等 `30` 分钟。

### 2.5 探活隔离（`skipEnsure`）、下载超时（`output_timeout`）与容错矩阵

1. **`skipEnsure` 隔离**：
   - 仅 `queuePrompt()` 与显式启停走 `supervisor.ensureReady()`；
   - `history()` 与 `view()` 显式传 `skipEnsure: true`，消除轮询或 ComfyUI 写盘期间 `3s` `/system_stats` 探活超时被误判为「服务已死」进而触发 `supervisor.start()` 另起第二个实例与端口漂移的风险。
2. **`viewTimeoutMs` 与 `output_timeout` 独立分类**：
   - [ComfyClient.view()](../packages/core/src/comfy/client.ts) 默认下载预算为 `settings.viewTimeoutMs`（默认 `120s`，范围 `10s~600s`）；同步等待路径传入剩余预算 `remaining` 时**只收窄不放大**（`Math.min(this.viewTimeoutMs, Math.max(1, options.timeoutMs))`）。
   - 请求头超时或读取 response body 中途超时统一归类为 `output_timeout`（而非 `comfy_unreachable`），区别于 HTTP 4xx/5xx 或空文件的 `output_unreadable`。
3. **`collectArtifacts` 单飞隔离与真实耗时保留**：
   - 无约束调用（`watchRun` / `sweepRun` / `resumeRun`）共享 `collecting.get(promptId)` 单飞表；
   - 带 `budgetMs` 或 `signal` 的有界调用（`waitForRun`）**不写入共享单飞表**；若恰好遇到无界在途收集，通过 `waitWithinConstraints()` 局部限时等待，确保短预算或单次取消不会把并发的后台 watcher 判死；
   - 记录 `lastTimeoutError`，无预算调用撞到 `viewTimeoutMs` 时保留原始超时错误与真实耗时，不再被重写成 `等了 0 秒`。
4. **`output_timeout` 转后台**：`waitForRun` 在 `deadline <= now` 或 `collectArtifacts` 抛出 `output_timeout` 时返回 `{ pending: true, reason: 'output_timeout' }`；`comfyui_run`（以及 `run-batch`/`rerun`）将其保持活跃态交后台继续取回产物，不记为「仍未出图」。

#### 失败容忍二维策略（[policy.ts](../packages/core/src/run/policy.ts)）

`isRetryable`（还要不要继续等）与 `finalStateOf`（放弃时写什么终态）严格解耦：

| 错误码（`code`） | 典型成因 | `isRetryable` | 放弃后 `finalStateOf` | 同步 `waitForRun` 行为 |
| --- | --- | --- | --- | --- |
| `execution_interrupted` / `cancelled` | 用户在面板或 ComfyUI 主动中断 | `false`（立即放弃） | `cancelled`（中性终态，绝不唤醒对话） | 直接抛出，工具返回 `cancelled: true` 并禁止自动重试 |
| `execution_failed` | ComfyUI 执行报错（OOM / 缺模型等，附 `FailureKind`） | `false`（立即放弃） | `failed` | 直接抛出 |
| `auth_failed` | 反向代理 / 鉴权失败（HTTP 401/403） | `false`（立即放弃） | `failed` | 直接抛出 |
| `output_timeout` | 取产物超过 `viewTimeoutMs` 或等待预算 | `false`（不重试放大） | `failed`（`giveUpMessage` 提示去 `output/` 或调大 `viewTimeoutMs`） | 转为 `pending`（`reason: 'output_timeout'`）交后台继续拉取 |
| `no_output` | 执行成功但 `/history` 无可收集输出 | `true`（容忍写盘竞态，上限 `TRANSIENT_LIMIT = 6`） | `failed` | 重试 6 次后抛出 |
| `output_unreadable` | `/view` HTTP 错误或文件为空 | `true`（上限 `6`） | `failed` | 重试 6 次后抛出 |
| `comfy_unreachable` / 5xx | 网络抖动 / ComfyUI 重启窗口 | `true`（上限 `6`） | `unknown` | 6 次内转 `unknown` 并返 `pending` 供续查 |

### 2.6 双层云端驱动、终态单调性与并发运行收敛

1. **双层云端驱动路由（`driver/cloud-comfy.ts` / `cloud-runninghub.ts` / `tools/generate/driver-bg.ts`）**：
   - **标准协议云（`CloudComfyDriver`）**：对接 Comfy Cloud 官方云（`comfy-cloud`，默认 `X-API-Key` + `/api` 前缀）与仙宫云 / AutoDL / RunPod 等反代镜像（`custom-comfy`），复用 `ComfyClient` + `fetchViewWithSafeRedirects`（跨域 302 下载自动剥离鉴权头防密钥泄漏），具备 `objectInfo / graphEdit / wsPreview / workflowBundle` 全能力（`localService: false`）。
   - **节点覆写云（`RunningHubDriver`）**：五项本机/图能力均为 `false`；按模板 `<id>.meta.json` 中的 `cloud.webappId` > `cloud.workflowId` > 档案 `defaultAppId` 路由，通过 `buildNodeInfoList()` 把 `vars` 按 `IOSlot.bind`（含 1:N 数组）展开为 `nodeInfoList`，图片/蒙版槽自动经授权校验后预上传至 `/task/openapi/upload`，产物下载后经 `saveExternalArtifacts()` 落盘并写标准 sidecar。
   - **统一驱动路由与后台收口**：只要装配了 `driver`（含本机与全部云端模式），`comfyui_run` / `comfyui_run_batch` 统一经 `executeDriverRun` / `submitViaDriver` / `pollViaDriver` / `attachDriverBackground`（`driver-bg.ts`）执行，透传 `progressStream` 与 `onSubmitted`（提交拿到 `promptId`/`taskId` 立即登记 `taskDrivers` 与清理一次性覆盖），并保留提交期 `submitNotes` 告警与 `unknown` 终态 `finishedAt` 冻结耗时。
2. **状态机与多写入者 `RunRegistry` 合并隔离（`run/registry.ts`）**：
   - 进程内状态转移由显式 6×6 表约束（见 2.7）：`done` 只允许保持 `done`；`failed` / `cancelled` 仅允许凭新产物升级为 `done`，不接受迟到的活跃态或降级终态；
   - 落盘 `runs.json` 使用按进程隔离的临时文件 + 原子 `rename`，并在 `flush()` 前与磁盘现存记录按 `promptId` 合并，防止 DSH 与 MCP 并发写入互相抹掉记录。
3. **多图去重重跑与副图反查（`run/artifacts.ts` / `tools/generate/rerun.ts`）**：
   - 单次运行产出多图时，`collectArtifacts` 仅对主图写 `<主图>.json` sidecar 并在 `artifacts[]` 记录全部产物；再次收图惰性按需读 sidecar 避免全目录扫盘；
   - `comfyui_rerun` 传入第 2..N 张副图路径时，按「完整路径精确匹配优先 → 文件名兜底」从主图 sidecar 反查运行参数，保证换图重跑不串参数。

> 后台 `watchRun` / `sweepRun` / `BatchCollector` / `attachDriverBackground` 默认最长盯守预算与 `sweepBudgetOf(timeoutMs)` 下限均统一为 `BG_WATCH_MAX_MS = SWEEP_MIN_BUDGET_MS = 60 分钟`（`Math.max(60 * 60_000, timeoutMs)`），防止长耗时高清/视频任务或连续多张排队被提前截断为 `unknown`。后台主动提醒由 `notifyMode` 控制（默认 `off` 静默后台收图，绝不主动唤醒对话）。

### 2.7 `RunRegistry` 状态机、续查补建与事件订阅

1. **进程内显式 6×6 状态转移表**（[record-schema.ts](../packages/core/src/run/record-schema.ts) `canTransitionRunState`）：

   | 当前 → 目标 | queued | running | done | failed | cancelled | unknown |
   | --- | --- | --- | --- | --- | --- | --- |
   | queued | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
   | running | — | ✓ | ✓ | ✓ | ✓ | ✓ |
   | unknown | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
   | done | — | — | ✓ | — | — | — |
   | failed | — | — | ✓ | ✓ | — | — |
   | cancelled | — | — | ✓ | — | ✓ | — |

   - `running → queued` 被拒绝，防止 WS 进度已推进后被迟到的 `/queue` pending 快照拉回排队。`failed → done` 与 `cancelled → done` 是证据升级：重试耗尽的 `no_output` / `output_unreadable`、修复鉴权后的续查、或中断没赶上的已落盘产物都可凭新结果收敛为 `done`。`done` 不接受任何回退或另一终态。
   - `update()` 在没有传入 `state` 时不做状态转移，但仍拦截终态上只含 `progress` / `queuePosition` / `startedAt` 的迟到心跳，允许补写 `artifacts` 等结果字段。
   - `unknown` 的语义是**本次自动观察已结束，但结果尚未证实为终态**。超时写 `unknown` 时保留 `finishedAt`（最后一次停止观察的时刻），保证 `comfyui_runs` 的耗时冻结且 `ToolRunCard` 按既有契约停表；后续续查仍可按上表恢复为 `running` / `queued` 或升级为终态。`unknown → running/queued` 时由 `update()` 统一清掉旧 `error`、`finishedAt`、`stale`，无新值时也清掉旧 `queuePosition` / `progress`。
   - 这套表只约束**进程内 `update()`**。`flush()` 的跨进程磁盘合并继续采用独立的「终态优先 / `done` 优先」规则，不回灌到内存；外部进程写入也不会触发内存事件。
   - `driver-bg.ts` 的晚到异常收口先检查注册表是否已是 `done` / `failed` / `cancelled` 或 `isDriverRunSettled`；已收敛时同时跳过状态写入、失败通知与收集器第二次 `settle()`。

2. **续查缺失记录的全驱动补建**（[registry.ts](../packages/core/src/run/registry.ts) `RunRegistry.upsert`）：
   - 记录被 `MAX_RECORDS = 200` 淘汰或 `runs.json` 被清后，本机 `comfyui_run` 续查（done / failed / pending）以及标准协议云、反代云、RunningHub 的 `poll` 都通过 `upsert(promptId, workflowId, patch, options?)` 写回真实观测。记录存在时与 `update()` 同路径；不存在时先建最小骨架再应用同一状态机。
   - `RunRecordPatch` 是窄字段类型，且 `update()` / `upsert()` 运行时只拷贝白名单字段（`state / batchId / callId / startedAt / finishedAt / queuePosition / progress / artifacts / error / stale`）；`promptId / workflowId / seq / submittedAt` 只能由注册表维护，JS 调用方伪造也不会覆盖。
   - 补建时间优先用 `PendingContext.submittedAt`；没有时用 `finishedAt - outcome.durationMs` 还原，仍拿不到才用当前时间，避免把旧终态记成“刚提交、耗时 0”。
   - 注册表已满 200 条且全部是 `queued/running` 时，历史终态 / `unknown` 回填直接返回 `false`，不挤掉活跃任务；新的活跃回填沿用 `trim()` 的既有兜底（优先淘汰非活跃，极端全活跃时以新活跃换最老活跃）。正常运行中的 `pending` 续查会先写入活跃记录，使后台 watcher 后续状态能落到同一条目。

3. **同进程运行事件订阅**（[events.ts](../packages/core/src/run/events.ts) `RunRegistry.subscribe(listener)`）：
   - 公开事件：`submit`、`update`、`preview`、`preview_dropped`、`evict`、`clear`。`subscribe()` 返回幂等退订函数；`update()` 按字段值比较，重复写相同内容或被状态机/终态守卫拒绝时不发事件、不置 dirty。`trim()` 淘汰记录发 `evict`；`dropPreview()` 或进入 `done/failed/cancelled/unknown` 自动清缓存时，原本存在预览帧才发 `preview_dropped`。
   - `record` 是深拷贝快照（进度、产物、错误全部复制），`preview.bytes` 传拷贝；多个 listener 各拿独立事件副本，回调内修改不会污染注册表或影响其他 listener。
   - 派发同步进行并对当前 listener 集合拍快照：回调内退订/新增只影响下一次派发；重入 `update()` 按自然同步调用顺序执行。单个 listener 抛错被 `try/catch` 吞掉，不影响其他 listener、落盘与内存状态。
   - **边界**：事件只覆盖同进程内存变化；现有 DSH 浏览器 `ToolRunCard` 仍走 `/run-status` `/run-preview` HTTP 轮询，需宿主另行接 SSE/WS。跨进程共享 `runs.json` 的文件写入不承诺实时推送。
