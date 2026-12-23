# 配置参考、13 条 Entry 与部署迁移

> 本文为 `dsh-comfyui-workbench` 配置项、Cordis entry 与组件开关的单一事实来源（SSOT），内容与 [config.ts](../packages/core/src/foundation/config.ts)、[cloud-store.ts](../packages/core/src/foundation/cloud-store.ts)、[cordis.patch.yml](../cordis.patch.yml) 及 [runtime.ts](../packages/dsh/src/runtime.ts) 逐字段对齐。

---

## 一、配置加载优先级与环境变量

`resolveSettings(input, env)` 解析全部配置，缺失字段使用内置默认，越界数值自动夹取到安全区间（配置写错不会阻止 DSH 启动）。

**优先级**：`~/.dsh-comfyui-workbench/cloud-profiles.json 活跃云端档案 > 环境变量 CWB_CLOUD_* > profile 配置（cordis.patch.yml） > 环境变量 COMFYUI_* > 内置默认`

| 环境变量 | 映射配置项 | 说明 |
| --- | --- | --- |
| `COMFYUI_URL` / `COMFYUI_BASE_URL` | `baseUrl` | ComfyUI 服务根地址 |
| `COMFYUI_TIMEOUT_MS` | `timeoutMs` | 单次通用 HTTP 请求超时（毫秒） |
| `COMFYUI_RUN_WAIT` | `runWait` | `async` \| `sync`（注意：[cordis.patch.yml](../cordis.patch.yml) 显式写了 `runWait: async` 会覆盖该环境变量，需使用环境变量时请删去或注释该行） |
| `COMFYUI_PROGRESS_WS` | `progressStream` | `0`/`false`/`off` 关闭或 `1`/`true`/`on` 开启 `/ws` 实时进度与潜空间预览 |
| `CWB_DATA_DIR` | （随包只读目录） | 由 `resolveDataDir()` 读取，覆盖默认随仓 `data/` 资产根目录定位 |
| `CWB_MODE` | `mode` | `local` \| `cloud` \| `remote` |
| `CWB_CLOUD_PROVIDER` | `cloud.provider` | `none` \| `comfy-cloud` \| `runninghub` \| `custom-comfy` |
| `CWB_CLOUD_ENDPOINT` | `cloud.endpoint` | 云端服务根地址（强制 `https://`，回环调试地址除外） |
| `CWB_CLOUD_API_KEY` | `cloud.apiKey` | 云端 API 密钥（仅进程内注入鉴权头，永不写入日志/响应/Bundle） |
| `CWB_CLOUD_API_PREFIX` | `cloud.apiPrefix` | 云端 API 路径前缀（如 Comfy Cloud 的 `/api`） |
| `CWB_CLOUD_AUTH_HEADER` / `CWB_CLOUD_AUTH_SCHEME` | `cloud.authHeader` / `authScheme` | 自定义鉴权头（默认 `X-API-Key` 或 `Authorization` + `Bearer`） |
| `CWB_CLOUD_WS_TOKEN_PARAM` | `cloud.wsTokenParam` | `/ws` 握手 Token query 参数名（如 `token`；日志严格脱敏） |

---

## 二、完整 41 项 `Settings` 配置参考

### 2.1 资产库与多根治理（8 项）

| 字段 | 默认值 | 区间 / 类型 | 说明 |
| --- | --- | --- | --- |
| `roots` | `[]` | `string[]` | 额外纳入资产库浏览的绝对路径目录 |
| `maxDepth` | `3` | `0 – 8` | 目录扫描深度，`0` 表示仅看根目录本身 |
| `maxItems` | `4000` | `50 – 20000` | 单个根目录最多收集的文件条数 |
| `cacheMs` | `30000` | `0 – 60000`（ms） | 目录列表缓存时长；刷新按钮、出图完成、删除/归档会带 `refresh=1` 主动清缓存 |
| `excludeDirs` | `[]` | `string[]` | 扫描时额外跳过的目录名（与内置跳过名单合并） |
| `excludeRoots` | `[]` | `string[]` | 排除的自动根/目录，支持路径前缀、glob（如 `**/QQ/**`）或纯目录名（如 `QQ`） |
| `autoRoots` | `{ cwd: true, workspaces: true, comfyOutput: true }` | 对象开关 | 是否自动纳入进程 `cwd`、宿主 `workspaces` 及 ComfyUI 输出目录 |
| `includeHidden` | `false` | `boolean` | 是否进入以 `.` 开头的隐藏目录 |

### 2.2 ComfyUI 连接、目录与组件开关（8 项）

| 字段 | 默认值 | 区间 / 类型 | 说明 |
| --- | --- | --- | --- |
| `baseUrl` | `'http://127.0.0.1:8188'` | `string` | ComfyUI 地址；本机回环撞非 ComfyUI 端口时启动会顺延换端口并全链路跟随 |
| `headers` | `{}` | `Record<string, string>` | 透传 HTTP 请求头（反代鉴权 / Cookie 等），插件不内置默认值 |
| `outputDir` | `null` | `string \| null` | 产物落盘目录；`null` 时优先 `<当前会话工作区>/comfyui-output`，兜底 `<插件数据目录>/outputs` |
| `workflowsDir` | `null` | `string \| null` | 工作流模板目录（默认 `~/.dsh-comfyui-workbench/workflows`） |
| `uploadsDir` | `null` | `string \| null` | 上传参考图目录（默认 `~/.dsh-comfyui-workbench/uploads`） |
| `indexFile` | `null` | `string \| null` | 资产索引 JSONL 路径（默认 `~/.dsh-comfyui-workbench/assets.jsonl`） |
| `assetRoots` | `[]` | `string[]` | 除 `outputDir` 外纳入索引与写入授权集合的目录 |
| `disabledComponents` | `[]` | `string[]` | 单独关闭的组件 ID（共 14 个，见[第四节](#四13-条-cordis-entry-与-14-组件对照)） |

### 2.3 服务托管（5 项）

| 字段 | 默认值 | 区间 / 类型 | 说明 |
| --- | --- | --- | --- |
| `autoDetect` | `true` | `boolean` | 自动探测本机 ComfyUI 安装（判据：含 `main.py` 与 `models` 目录） |
| `autoStart` | `true` | `boolean` | 未运行时按需懒拉起；只管理本插件拉起的进程，外部实例永不停止 |
| `startCommand` | `[]` | `string[]` | 自定义完整启动命令数组（覆盖自动拼装；换端口时会自动改写或追加 `--port`） |
| `readyTimeoutMs` | `180000` | `5000 – 900000`（ms） | 冷启动就绪超时上限 |
| `idleShutdownMs` | `0` | `0 – 3600000`（ms） | 空闲多久后停掉自管进程；默认 `0` 不回收（避免拉大模型时被误判空闲杀掉） |

### 2.4 执行、超时、等待与进度（11 项）

| 字段 | 默认值 | 区间 / 类型 | 说明 |
| --- | --- | --- | --- |
| `strictVars` | `true` | `boolean` | 未绑定变量是否报错；关掉则保留 `{{var}}` 原样 |
| `workflowSkillGate` | `'with-skill'` | `'with-skill' \| 'always' \| 'off'` | 工作流专属 `.skill.md` 必读门禁策略（默认含 Skill 工作流首次/更新后需先 `inspect`） |
| `runMode` | `'conversation'` | `'conversation' \| 'direct'` | 面板点生成去向：进对话由模型执行，或 UI 直连执行 |
| `returnImages` | `'first'` | `'first' \| 'all' \| 'none'` | **已弃用**：工具响应现只交付路径，字段仅为兼容旧配置保留解析 |
| `timeoutMs` | `120000`（[cordis.patch.yml](../cordis.patch.yml) 模板值 `300000`） | `1000 – 3600000`（ms） | 单次通用 HTTP 请求超时（如 `/object_info` / `/prompt`），**不是**同步等待上限 |
| `viewTimeoutMs` | `120000` | `10000 – 600000`（ms） | 单次 `/view` 取大产物下载上限；同步等待时只按剩余预算收窄不放大，超时归为 `output_timeout` |
| `pollIntervalMs` | `1000` | `100 – 10000`（ms） | 轮询 `/history/{promptId}` 的时间间隔 |
| `runWait` | `'async'` | `'async' \| 'sync'` | 出图工具默认异步返回还是同步等待落盘（可在工作流面板实时切换） |
| `notifyMode` | `'off'` | `'off' \| 'done-only' \| 'all'` | 后台出图完成后是否经 `Agent.followup` 主动唤醒对话（默认 `off` 静默后台收图并更新卡片；`done-only` 仅成功提醒一次；`all` 成功与真实失败提醒，手动中断与转后台永不提醒；可用 `COMFYUI_NOTIFY_MODE` 或面板热切换） |
| `runWaitMaxMs` | `1800000` | `1000 – 1800000`（ms） | 同步等待 `wait: true` 的上限（默认 30 分钟；后台最长盯守预算默认 60 分钟） |
| `progressStream` | `true` | `boolean` | 是否启用 `/ws` 实时采样百分比与内存潜空间预览（可用 `COMFYUI_PROGRESS_WS=0` 或面板切换关闭） |

### 2.5 界面、索引与素材库（6 项）

| 字段 | 默认值 | 区间 / 类型 | 说明 |
| --- | --- | --- | --- |
| `indexMode` | `'auto'` | `'auto' \| 'off'` | `auto` 启用 JSONL 增量索引；`off` 仅实时扫描目录 |
| `betterSidebarTab` | `'auto'` | `'auto' \| 'on' \| 'off'` | `better-sidebar` 顶层页签接入策略 |
| `posesOrigin` | `'https://ai-pose-gallery.anhao.app'` | HTTPS URL | 姿势库线稿图床基地址（强制 `https://`，非 HTTPS 回退默认） |
| `atlasOrigin` | `'https://gladosai.github.io/female-appearance-atlas'` | HTTPS URL | 外观图鉴 WebP 拼图板基地址（强制 `https://`） |
| `personalMaterialsDir` | `null` | `string \| null` | 个人素材库目录（默认 `~/.dsh-comfyui-workbench/personal-materials`） |
| `customMaterialPackDirs` | `[]` | `string[]` | 额外挂载的本地 `cwb-material-pack/v1` 自定义素材包目录列表（含 `pack.json` 或其父目录） |

### 2.6 双模式与托管云驱动（3 项）

| 字段 | 默认值 | 区间 / 类型 | 说明 |
| --- | --- | --- | --- |
| `mode` | `'local'` | `'local' \| 'remote' \| 'cloud'` | 驱动模式：`local` 为本机默认模式；`cloud` 接入托管云/云反代；`remote` 预留对接独立后端 |
| `remote` | `{ endpoint: '', apiKey: '' }` | `{ endpoint: string; apiKey: string }` | `remote` 模式下后端地址与 API 凭据 |
| `cloud` | `{ provider: 'none', endpoint: '', apiKey: '', apiPrefix: '', authHeader: '', authScheme: '', wsTokenParam: '', runninghub: { defaultAppId: '', pollIntervalMs: 2000 } }` | `CloudSettings` | 托管云配置：支持 Comfy Cloud 官方云（`comfy-cloud`）、RunningHub 节点覆写（`runninghub`）及仙宫云/AutoDL 等反代镜像（`custom-comfy`）；面板「云端配置」页签将多档案与活跃 ID 保存在 `~/.dsh-comfyui-workbench/cloud-profiles.json`（`0o600`），与 `comfyui-workbench-mcp` 共用并支持免重启热切换。`apiKeyEnv` 默认白名单仅允许 `CWB_CLOUD_*` / `COMFY_*` / `COMFYUI_*` / `RUNNINGHUB_*`（外部宿主可通过 `isAllowedApiKeyEnv` 自定义）；修改档案 `endpoint` 或 `provider` 时默认不沿用旧 `apiKey` / `apiKeyEnv`（须显式重新填写或 `confirmCredentialReuse`）；删除当前激活云端档案时同步写入 `preferLocal: true` 以可靠回落本机 |

---

## 三、运行时热开关与 `/config` 快照

修改 [cordis.patch.yml](../cordis.patch.yml) 需要重启 DSH 生效；而**工作流管理面板 →「运行设置」** 提供免重启热开关，调用 `POST /comfyui-workbench/api/config` 将覆盖值写入 `~/.dsh-comfyui-workbench/settings.json`，下一次提交立即生效：

- 支持热切换字段：`progressStream`（`boolean | null`）、`runWait`（`'async' | 'sync' | null`）与 `notifyMode`（`'off' | 'done-only' | 'all' | null`）；传 `null` 表示清除覆盖并回退 `cordis.patch.yml` / 环境变量默认值。`writeToggles(patch, filePath?)` 支持指定自定义落盘路径；在 `createStandaloneRuntime({ toggles })` 默认 `'file'` 模式下遵循 `explicitOverrides > 磁盘 settings.json > baseSettings` 优先级。
- `GET /comfyui-workbench/api/config` 返回当前只读运行快照（不含 `headers` 等凭据），包含 `baseUrl`、`outputDir`、`outputSource`、`workflowsDir`、`runMode`、`returnImages`、`timeoutMs`、`viewTimeoutMs`、`toggles`（含 `progressStreamSource` / `runWaitSource`）、`workspaceProbe`、`components`、`tools` 与 `hostContractErrors`。

---

## 四、13 条 Cordis Entry 与 14 组件对照

[cordis.patch.yml](../cordis.patch.yml) 通过 YAML 锚点 `&cwf` 为全部 13 条 entry 共享同一份配置；其中仅包根 `comfyui-workbench:core` 携带浏览器端 `exports["./client"]`：

| Cordis Entry ID | 包路径导出 | 形态 | 静态 `inject` | 对应 `disabledComponents` ID |
| --- | --- | --- | --- | --- |
| `comfyui-workbench:core` | `.`（`lib/index.js`） | 核心 + 客户端载体 | `['webServer', 'workspaceRegistry']` | （常驻根入口） |
| `comfyui-workbench:gallery` | `./gallery` | 顶层面板 | `['webServer', 'workspaceRegistry']` | `panel.gallery` |
| `comfyui-workbench:workflow` | `./workflow` | 顶层面板 | `['webServer', 'workspaceRegistry']` | `panel.workflow` |
| `comfyui-workbench:materials` | `./materials` | 顶层面板 + 工具 | `['webServer', 'workspaceRegistry', 'tools']` | `panel.materials`（另含子开关 `panel.atlas`、`panel.personal`） |
| `comfyui-workbench:poses` | `./poses` | 素材子库 + 工具 | `['webServer', 'workspaceRegistry', 'tools']` | `panel.poses` |
| `comfyui-workbench:costumes` | `./costumes` | 素材子库 + 工具 | `['webServer', 'workspaceRegistry', 'tools']` | `panel.costumes` |
| `comfyui-workbench:characters` | `./characters` | 素材子库 + 工具 | `['webServer', 'workspaceRegistry', 'tools']` | `panel.characters` |
| `comfyui-workbench:tags` | `./tags` | 顶层面板 | `['webServer', 'workspaceRegistry']` | `panel.tags` |
| `comfyui-workbench:cloud` | `./cloud` | 顶层面板 | `['webServer', 'workspaceRegistry']` | `panel.cloud` |
| `comfyui-workbench:terminal` | `./terminal` | 顶层面板 | `['webServer', 'workspaceRegistry']` | `panel.terminal` |
| `comfyui-workbench:generate` | `./generate` | 模型工具（7 个） | `['tools', 'workspaceRegistry']` | `tool.generate` |
| `comfyui-workbench:edit` | `./edit` | 模型工具（1 个） | `['tools', 'workspaceRegistry']` | `tool.workflow-edit` |
| `comfyui-workbench:danbooru` | `./danbooru` | 模型工具（2 个，不建 Runtime） | `['tools']` | `tool.danbooru` |

**14 个可关闭组件 ID 汇总**：
- 6 个顶层面板：`panel.gallery`、`panel.workflow`、`panel.materials`、`panel.tags`、`panel.cloud`、`panel.terminal`
- 5 个素材子包：`panel.personal`、`panel.atlas`、`panel.costumes`、`panel.poses`、`panel.characters`（全部关闭时自动隐藏「素材库」顶层页签）
- 3 个工具组：`tool.generate`、`tool.workflow-edit`、`tool.danbooru`

---

## 五、配套插件与迁移指南

- **[`dsh-comfyui-image`](https://github.com/wbb316/dsh-comfyui-image)**：互补关系（对方负责内置四模式快速出图，本工作台负责任意工作流编排与全资产治理）；`autoRoots.comfyOutput` 为 `true` 时自动兼容读取其 `~/.dsh-comfyui-image/config.json` 输出目录与 sidecar。
- **[`dsh-better-sidebar`](https://github.com/omdsh-dev/DSH-better-sidebar)**：可选接入顶层工作台页签（未安装时优雅退回原生侧栏面板）。
- **[`dsh-comfyui-album`](https://github.com/YuChenLiao/dsh-comfyui-album)**：本插件的前身，能力已全量吸收，建议停用或卸载避免重复侧栏入口。仓库内置迁移脚本仅抄配置与工作区不改原 profile：
  ```sh
  node scripts/migrate-album.mjs --write
  ```
