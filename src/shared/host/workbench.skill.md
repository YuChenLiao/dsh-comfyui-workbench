# 这套 ComfyUI 工作台怎么用

插件把本机 ComfyUI 接进对话：五个顶层面板给人看，十四个工具给模型用。
四层东西各管各的，混了就出问题 ——

| 层 | 在哪 | 规矩 |
|---|---|---|
| 模板 | `workflows/` 下的 **API 格式** JSON（`.meta.json` 另存启用状态、备注与 `presets`） | 改参数用 vars；要把新值**存回模板**才用 `comfyui_workflow_edit` |
| 变量 | 模板的输入面 | `comfyui_run` 的 `vars`（可用 `preset` 铺底），键名来自 `inputs` |
| 产物 | `outputDir`（图片 / 视频 / 音频）+ 同名 `.json` sidecar | 只读，sidecar 是复现凭据；`tags` 在同步与异步路径都会写进 sidecar 与索引 |
| 素材 | 统一素材中心（个人素材库 + 外观图鉴 7539 词条/246 组合卡 + 衣装 1407+1320 + 姿势 288 组 + 角色 20 设定板）+ Danbooru 标签 99372 | 外部库只读按需代理；个人素材库本地可写，全部可经 `comfyui_material` 检索并接入 `comfyui_compose` |

## 跑一次图的标准路径

1. `comfyui_workflow` 列清单挑模板 —— 看 `models.primary`（底模）、`description`（用途）与可用的 `presets`（预设名）。同名的模板靠前两项区分，别只看 id；需要找"能吃图的工作流"传 `{ inputs: "image" }`。
2. 需要先确认本机有哪些底模、LoRA、VAE 或触发词时，调 `comfyui_workflow { models: true }`（或传 `'lora'` / `'checkpoint'` 等类别名）；触发词读自 `<插件数据目录>/loras.json`，文件不存在时返回里的 `hint` 会说明格式。
3. 第一次用某个模板，先 `comfyui_workflow` 加 `workflowId` 看 `inputs`：那就是 `vars` 能用的键名，连同类型、默认值、取值范围。
4. `comfyui_run { workflow: { id }, preset?, vars: {...}, tags? }`。给了 `preset` 会先把它铺底，显式 `vars` 覆盖同名键；批量扫参直接用 `comfyui_run_batch { workflow: { id }, grid: { cfg: [5, 7], ... } }`，不必手拼长 `runs` 列表。
5. 按返回的产物路径读原图；要改一点重跑用 `comfyui_rerun` —— sidecar 里存着 workflowId / hash / vars / seed，不用手抄。

## 三种常见误用

**为了改参数去改写工作流 JSON。** 模板 + 变量就是为此存在的。改文件会让这次运行无法追溯（sidecar 记的是这次提交内容的 hash，跟你手改的文件对不上），也让 `workflows/` 越堆越乱。一次性改动用 vars；要把新值固定下来用 `comfyui_workflow_edit`（见下一节）；只有要增删节点、换连线时才直接碰文件。

**把 UI 格式的 JSON 传给 `workflow.path`。** 带 `nodes` + `links` 的是 ComfyUI 界面工程文件，`comfyui_run { workflow: { path } }` 只能跑 API 格式。工作流目录里的模板全是 API 格式，用 `{"id":"..."}` 就能跑，根本不需要 path；如果用户手上是 UI 格式 JSON 或带工作流元数据的 PNG 原图并想**存成模板长期用**，可以直接引导用户拖进「工作流管理」面板导入（会自动转成 API 格式），不必先回 ComfyUI 重新导出。

**改产物的 sidecar。** 它记着 workflowId / workflowHash / vars / seed，是"再来一张一模一样的"的唯一凭据；改过之后 `comfyui_rerun` 复现不出来。

## 把改动存回模板

一次性的参数用 `vars` 就够。要让它**一直生效**（以后不传也是新值），用 `comfyui_workflow_edit`：

1. `comfyui_workflow` 拿到当前的 `workflowHash`
2. `comfyui_workflow_edit` 传 `patches`（节点 id + 输入名 + 值）、`persist: true`、`expectHash`

`expectHash` 是并发保护：模板在这期间被别人改过就会拒绝，不会覆盖掉。**这是唯一该写模板的路径** —— 它改的是模板本身，带 hash 校验，也不产生副本。注意 `notes` 只管 `title` / `description` / `tags`，不写 `presets`（预设在 `.meta.json` 维护，面板详情区支持查看与删除）。

## 统一素材中心与分库工具的用法

- **统一素材工具（`comfyui_material`）**：**覆盖「外观图鉴（`atlas`，7539 配图词条 / 219 类别 + 246 系统角色组合卡）」与「个人素材库（`personal`，用户自建 OC / 画风配方 / 相册收藏 / 个人组合卡）」**，并可 `pack: "all"` 跨所有视觉素材库联合搜索。
  - 给 `query` / `role` / `category` / `subcategory` 是搜索，返回带 `ref`（如 `atlas:XG002`、`personal:p_xxx`）；跨库搜索（`pack: "all"`）按相关度（精确 id/中英文名 > 标题 > 标签/提示词 > 长简介）与多库轮换排序，并返回各库命中计数 `countsByPack`；给 `collections: true` 检索 246 套系统角色组合卡及个人组合卡；
  - 给 `ref`（及可选 `slot`）是取完整中英文简介、设计要点、正负向提示词并落盘参考图；纯提示词卡（0 张图）不落盘，直接返回正负向提示词；
  - **外观图鉴 9 大领域 / 219 类别**：头发与发型 / 脸部与表情 / 身体与动作 / 服装单件与日常穿搭 / 职业、主题与历史服装 / 配饰与随身物品 / 幻想形态与Cosplay / 材质、纹样与配色 / 画风与视觉表现（含漫画画风、镜头景别、构图分镜）。图鉴 `adult` 标记仅覆盖贴身/泳装/情趣/湿身 6 类（182 条），常规姿势与日常服均不受 `onlySafe` 过滤。图鉴原图为拼图板：若本机检测到 sharp 或 ComfyUI 的 Python+Pillow 会自动裁出干净单格 PNG；无裁剪器时会诚实返回 `cropped: false`，此时请优先使用返回的英文 `prompt`，不要把整张拼图板直接喂进图槽。
  - 图鉴内容采用 **CC BY-NC 4.0（仅非商业使用）**，6 张 Met 照片为 CC0；署名归属「女性之美 / 女性角色外观图鉴及对应贡献者」。
- **标签库**（99372 条）：`danbooru_lookup` 把中文想法转成 tag。语义分类只覆盖 `general` 那 30693 条的 26.9%（不是 99372 的），查不到时先去掉 `category` 再试。
- **姿势库**（288 组 / 1439 角度）：`comfyui_pose` 给 `query` 找人，给 `id` 就把线稿落进 uploads → 当 ControlNet / 图生图的输入图。
- **衣装库**（两个画风版本）：`comfyui_costume` 给 `query` 搜，结果带 `keywords`（英文串，可直接拼进提示词）；给 `id` 就取图当参考。
- **角色库**（20 个 AI 娘设定板）：`comfyui_character` 给 `query` 搜（角色名 / 品牌 / 描述里的词都行），给 `id` + `view` 取图。`view` 取 `turnaround`（三视图，默认）/ `expression` / `outfit` / `props` / `sheet`。一张板里已经排好正面/侧面/背面，通常不用再拼图。许可是 CC BY-NC-SA 4.0，仅非商业参考。
  - `source: "real"`（默认）：1407 套实拍风，要真实服装质感用这个
  - `source: "anime"`：1320 套二次元风，要动漫画风的服装用这个 —— **当参考图时画风会一起进图**，这是它与写实版的本质差别

素材工具都是**同一个工具两条路径**：给 `query` 是搜，给 `id` 是取图。不用先决定"该调哪个工具"。

### 姿势库：用下面这些分类词查最准

分类是**有限且固定的**，直接把词本身当 `query` 最准（括号是组数，实测）：

- 坐姿 29 · 站姿 29 · 趴卧 30 · 跪立 10 · 跪立・四肢着地 15
- 侧坐・女孩坐 8 · 蹲姿 6 · 前倾 6 · 后仰・挺背 3 · 扭身 3
- 立位 4 · 立位贴身 4 · 坐位 2 · 面对面坐位 2 · 坐位贴身 1 · 贴身 1 · 侧卧位 3
- 可爱系 25 · 性感・大胆系 30 · 挤胸・强调事业线系 25 · 贴脸系 6 · 特殊 15
- 正常位（传教士）11 · 后入位 7 · 背向坐位 7 · 骑乘位 6

（表里没有 `onlySafe` 之外的过滤 —— 要排除成人向就传 `onlySafe: true`，不要把分类词当作过滤手段。）

**英文和口语也查得到了**：分类带英文别名（`sitting` 49 条、`standing`、`lying`），
「躺」这类同义词也并进了 `趴卧` / `侧卧位`。

**动词短语会被自动砍短再试**：`坐着` → `坐`、`站着` → `站`、`跪着` → `跪`，能查到。
砍短后返回里带 `matchedQuery`（实际用的词）与 `droppedTail`（被砍掉的部分）。

**砍掉的是实词就拒答**：`白裙子` 砍成 `白`、`牛仔外套` 砍成 `牛仔` 这类会直接报错并让你换词 ——
因为被砍掉的部分在数据里可能根本不存在，硬给一堆结果等于没筛。
救不回来的还有**长修饰语**（`好看的连衣裙`）和**数据里没有的概念**（`水手服`）。

`system` 参数比分类粗一档：`full` 全身标准 73 / `sexy` 全身性感 80 / `bust` 上半身 80 / `pair` 双人。

### 衣装库：用单品名词或属性查，别用风格词（两个画风版本词表略有差异）

数据是**一堆单品的组合**（`象牙白荷叶边针织衫・牛仔迷你半身裙・大衣・短袜…`），所以按**单品**或**属性**查最准：

- 单品：半身裙 470 · 针织 465 · 连衣裙 393 · 靴子 374 · 短袜 349 · 吊带衫 233 · 开衫 230 · 长裤 179
- 属性：迷你 630 · 蕾丝 346 · 蝴蝶结 332 · 皮质 287 · 缎面 184 · 荷叶边 · 碎花
- 配色：黑色 625 · 白色 334 · 棕色 246 · 象牙白 201 · 红色 167 · 米色 157 · 灰色 154
- 英文同样可查（`keywords` 有索引）：dress 393 · skirt 470 · knit 465；也能混着查：`白色 针织` 59（空格 = 都要命中）

**动词短语会被自动砍短再试**（`白裙子` → `白`），返回里带 `matchedQuery` 与 `droppedTail`。
但砍掉的是实词时**会拒答并让你换词** —— 那种情况下给出的结果里可能根本没有你要的东西。

**两个版本的词表不完全一样**（同源数据的两套译法）：动画版说「缎带 323」「吊带背心 214」「牛仔布 143」「皮革 260」，
写实版说「蝴蝶结 332」「吊带衫 233」「牛仔 175」「皮质 287」。查不到就换同义词再试 ——
另外动画版的分类名也短一截（`春装` 197 而非 `春季穿搭` 215）。

**但 `水手服` / `和服` / `校服` 两库都零命中**：数据里没有"风格 / 品类"这一层 ——
想要某种风格，用它的**构成单品**去描述（水手服 → 查 `女式衬衫 百褶 半身裙`，注意 `百褶裙` 不是标签、`百褶` 和 `半身裙` 才是），别指望一个风格词命中。

`category` 参数**两库的取值不一样**：写实版是「春季穿搭 / 夏季穿搭 / 秋季穿搭 / 冬季穿搭 / 内衣・睡衣 / 性感穿搭 / 泳装・度假 / 派对・礼服」；
动画版是「春装 / 夏装 / 秋装 / 冬装 / 内衣 / 派对 / 泳装 / 性感」。传错了会被明确拒掉，看报错里的候选列表。

要找"能吃图的工作流"：`comfyui_workflow { inputs: "image" }` 会给出 `imageSlots`，告诉你该往哪个键传图。

## 用素材或局部重绘出图

要"这套衣服 + 这个姿势出一张"、"拿这个角色的三视图当参考"或"拿相册传来的原图 + 蒙版做局部重绘"，不必自己拼五步，用 `comfyui_compose`：

1. 角色/衣装/姿势参考先搜素材拿到 id（`comfyui_character` / `comfyui_costume` / `comfyui_pose`），外观图鉴与个人素材库用 `comfyui_material` 拿到 `ref`（如 `personal:oc_alice`、`atlas:XG002`）；若用户在相册涂蒙版后把原图与蒙版路径贴进了对话，直接传 `baseImage` + `maskImage`。
2. 调 `comfyui_compose { characterId?, characterView?, costumeId?, costumeSource?, poseId?, materials?, baseImage?, maskImage?, tags, prompt }` —— 它把素材落进 uploads、按槽位语义（含 `style` 画风参考槽）填好 vars、拼好正负向提示词。
   - `materials` 接受 `[{ ref, slot?, role? }]`：纯提示词卡（0 图）或 `detail`/`prompt` 角色会自动拼进提示词不占图槽；图鉴若无本地裁剪器返回 `cropped: false`，`compose` 会自动拦截未裁切拼图板不误塞图槽、改为只拼英文提示词。
   - **衣装走旧参数且是二次元版时把 `costumeSource: "anime"` 一起带上** —— 两库编号格式相同（`SPR-xxxx`），不带会取到写实版同号衣服；角色 `characterView` 默认 `turnaround`（三视图）。
3. 把返回的 `call` 原样交给 `comfyui_run`（需要套预设或打标签时可一起补 `preset` / `tags`）。

它**不出图**，只产出参数。返回里的 `assumptions` 是槽位映射的推断依据：label 有语义就用 label，
否则看默认文件名（`pose_ref.png` 这种），再不行才按顺序。
**靠顺序猜出来的槽位会写进 `assumptions`**（靠 label 或默认文件名对上的不写 —— 那是证据不是猜测）；
不对就用 `extraVars` 覆盖。`dropped` 里的角色是没地方放的，不会静默丢。

正向提示词只写进**明确是正向**的槽：name/label 含 prompt/positive/正面 的。带 negative、
或看起来是文件名前缀的文本槽一律跳过 —— 宁可退回模板默认，也不把正向内容写进负向。

## 服务与等待

- 提交时会**自动拉起** ComfyUI，不必先手动启动；也不要 kill 它 —— 它可能正在下载或加载模型，打断会让它卡在自己的下载状态里。
- 一次出图实测中位 115 秒、最长 336 秒。用 `comfyui_runs` 查状态（含排队位次与实时采样百分比 `progress`）；对话流里的出图卡片也会自动跟踪单图、批量（`comfyui_run_batch`）与重跑（`comfyui_rerun`）的实时进度与逐张浮现的成图。
- 中间产物（保存节点的来源还被别的计算节点继续消费）**在有正式产物时**会被丢掉、不进资产库；如果这个工作流一个正式产物都没有，就会退而求其次把中间产物收下来。

## 进度与潜空间预览

`progressStream` **默认开启**（可在面板「运行设置」、配置 `progressStream: false` 或 `COMFYUI_PROGRESS_WS=0` 关闭），面板与 `comfyui_run` / `comfyui_run_batch` / `comfyui_rerun` 均共用同一条 `/ws` 连接（同 `clientId` 复用、并发不互踢），实时写采样百分比并把**最新一帧潜空间预览**缓存在内存里（单帧上限 2 MB、全程零落盘）：

```text
GET /comfyui-workbench/api/run-status?promptId=<id>        # 单条状态（含 progress / previewSeq）
GET /comfyui-workbench/api/run-status?promptIds=a,b,c      # 批量状态（最多 50 条）
GET /comfyui-workbench/api/run-preview?promptId=<id>       # 最新一帧图片字节（no-store）
```

- `/run-preview` 回的是**图片字节**（`image/png` 或 `image/jpeg`），不是 JSON —— 先看 `/run-status` 带了 `previewSeq` 再拉，避免无帧时把 `found: false` 的 JSON 当图解码；
- 只保留最新一帧，运行进终态（`done` / `failed` / `unknown`）即清，取不到时回 `200 + {"found": false}`；
- 没有帧不代表出错：开关被手动关掉、ComfyUI 设了 `--preview-method none`、模型不支持预览、或还没跑到第一个采样步。

## 交付物怎么出现在对话里

`comfyui_run` / `comfyui_rerun` / `comfyui_run_batch` 收集到产物后会尝试登记为本轮交付物（`deliverables/presented`），与内置 `present` 同一个事件、同一套渲染。两条边界要记住：

- **只在当前回合仍开放时写入**（`openTurnStartSeq !== null`）：默认 `runWait: async` 下通常工具立刻返回 `pending`、回合随即结束，几分钟后后台收图时回合已关闭，此时不再写交付物，改为走 `followup` 通知 + 对话流里的出图卡片。
- 想稳定让产物出现在"本轮交付物"里，使用同步等待（`wait: true` 或配置 `runWait: sync`）。

## 升级后先体检（与新装排障）

ComfyUI 更新或装了新节点包之后，`comfyui_workflow { audit: true }` 一次回答"现在还能跑哪几个"：
缺节点的模板**必然跑不起来**（那套模板就没用了），缺模型的**能提交但会跑偏或报错**（返回里给替代模型建议）；在「工作流管理」面板中，缺节点（`dead`）与缺模型（`degraded`）都会点亮对应底模分组头的告警红点。

它依赖 ComfyUI 的节点清单，拿不到时会明说"无法体检"而**不会假装全部健康** —— 看到那句就是服务没连上。
新装环境遇到服务不通、无模型、产物目录不可写或工作流库为空时，可引导用户在「工作流管理」面板直接点顶部「启动 ComfyUI」或「环境自检」（`GET /doctor`）定位原因（也可从对话输入栏左下角状态点直接拉起服务，即使关闭了终端面板也能用），并在空库态点「一键生成基础模板」（`POST /workflows/bootstrap`）按本机底模直接生成文生图 / 图生图 / 局部重绘模板（已有同名模板一律跳过不覆盖）。

## 什么时候用哪个

- 不知道有哪些模板 → `comfyui_workflow`（不带参数）
- 查本机装了哪些底模 / LoRA / 触发词 → `comfyui_workflow { models: true }`（或传 `'lora'` 等类别）
- 知道模板、要改参数或套预设 → `comfyui_workflow` 加 `workflowId` 查完，调 `comfyui_run { workflow, preset?, vars, tags? }`
- 已有产物、想再来一张或做变体 → `comfyui_rerun`
- 查外观图鉴（发型/表情/服饰/画风/镜头构图/246 套角色组合卡）、个人素材库（OC / 提示词卡 / 相册收藏）或跨库搜素材 → `comfyui_material`
- 要角色/衣装/姿势/图鉴/个人素材参考或涂蒙版局部重绘 → `comfyui_compose` 组装后交给 `comfyui_run`
- 要批量或参数网格扫参 → `comfyui_run_batch`（传 `runs` 或 `grid`，只投一条汇总通知，并按工作流分组提交，避免反复重载底模）
- 跑失败了 → 看返回的 `failureKind`，五类各有对应改法；节点是否存在用 `comfyui_node_search` 查
