# `agent-comfyui-workbench-core`

Framework-agnostic, zero-runtime-dependency Node.js core engine extracted from [`dsh-comfyui-workbench`](https://github.com/YuChenLiao/dsh-comfyui-workbench) (`packages/core`).

- **Pure Node ESM (`node >= 20`)**: only depends on `node:*` built-in modules (`dependencies: {}`). Optional `sharp` is dynamically imported if installed in your project and falls back cleanly otherwise.
- **Full TypeScript declarations (`.d.ts`)**: shipped alongside compiled ESM bundles under `dist/`.
- **Bundled `data/`**: includes read-only metadata for Danbooru tags, female appearance atlas, poses, costumes, and character sheets (along with their `NOTICE.md` / `LICENSE` files). `resolveDataDir()` resolves the bundled `data/` automatically (or via `CWB_DATA_DIR`).
- **Browser-safe subpaths**: `agent-comfyui-workbench-core/foundation/prefs` and `agent-comfyui-workbench-core/foundation/contract-error` contain zero `node:*` imports.

## Installation

```bash
npm install agent-comfyui-workbench-core
```

## Quick Start

```ts
import path from 'node:path'
import {
  ComfyClient,
  ComfySupervisor,
  RunRegistry,
  TerminalBuffer,
  createCoreTools,
  createLocalDriver,
  createMaterialRegistry,
  resolveDataDir,
  resolveSettings,
} from 'agent-comfyui-workbench-core'
import { bundledAtlasPackPath, createAtlasPack, createPersonalMaterialsStore } from 'agent-comfyui-workbench-core/materials'

const dataDir = resolveDataDir() // resolves bundled data/ automatically
const settings = resolveSettings({
  comfyUrl: 'http://127.0.0.1:8188',
  outputDir: path.resolve('./comfyui-output'),
})

const terminal = new TerminalBuffer()
const client = new ComfyClient({ baseUrl: settings.comfyUrl, settings })
const supervisor = new ComfySupervisor(settings, terminal, () => {})
const runs = new RunRegistry(path.resolve('./runtime/runs.json'))

const materialRegistry = createMaterialRegistry()
materialRegistry.register(createAtlasPack({
  dataDir: path.resolve('./runtime'),
  origin: 'https://gladosai.github.io/female-appearance-atlas',
  bundledFile: bundledAtlasPackPath(),
}))
materialRegistry.register(createPersonalMaterialsStore({
  dir: path.resolve('./runtime/personal'),
}))

const driver = createLocalDriver({
  settings,
  client,
  supervisor,
  terminal,
  runs,
  workflowsDir: path.resolve('./workflows'),
  outputDir: settings.outputDir,
  uploadsDir: path.resolve('./runtime/uploads'),
  materialRegistry,
})

// Host-agnostic tool definitions with standard JSON Schema parameters
const tools = createCoreTools(driver, {
  client,
  workflowsDir: path.resolve('./workflows'),
  outputDir: settings.outputDir,
  dataDir,
  materialRegistry,
})
```

### Standalone Runtime Options

For external hosts (MCP servers, custom apps) that prefer a single entry point, use `createStandaloneRuntime(options)`:

- `toggles`: `'file'` (default, `explicitOverrides > settings.json > baseSettings`), `'disabled'`, or a custom `() => Toggles` provider.
- `isAllowedApiKeyEnv`: custom validator for cloud profile `apiKeyEnv` names (defaults to `CWB_CLOUD_*` / `COMFY_*` / `COMFYUI_*` / `RUNNINGHUB_*`; legacy unprefixed names such as `RH_API_KEY` are rejected by default).
- `personalMaterialStore`: inject a host-managed `PersonalMaterialsStore` instead of the default JSON store under `dataDir`.

## Used By / Real-World Examples

- **[comfy-atelier](https://github.com/YuChenLiao/comfy-atelier)** — Standalone AI creative studio built on top of `agent-comfyui-workbench-core` (`createStandaloneRuntime`, unified local/cloud `WorkbenchDriver`, custom `personalMaterialStore`, and workflow IO inference).
- **[comfyui-workbench-mcp](https://github.com/YuChenLiao/dsh-comfyui-workbench/tree/main/packages/mcp)** — Zero-DSH MCP server adapter (`stdio` + Streamable HTTP) for Cursor, Codex, Antigravity, and VS Code.
- **[dsh-plugin-comfyui-workbench](https://github.com/YuChenLiao/dsh-comfyui-workbench)** — Full 6-panel visual workbench plugin for DSH with in-chat latent previews and mask annotation.

## Subpath Exports

| Subpath | Contents |
| --- | --- |
| `.` | Unified barrel re-exporting all 12 core domains (plus `createStandaloneRuntime`) |
| `./foundation` | Settings (`resolveSettings`), cloud profile store & `apiKeyEnv` allowlist (`CWB_CLOUD_*` / `COMFY_*` / `COMFYUI_*` / `RUNNINGHUB_*`), paths, toggles (`readToggles` / `writeToggles`), `resolveDataDir`, `HostContractError`, `WORKBENCH_SKILL_BODY` |
| `./foundation/prefs` | Browser-safe preference helpers (zero `node:*`) |
| `./foundation/contract-error` | Browser-safe structured contract error helpers (zero `node:*`) |
| `./workflow` | Workflow IO inference v2.1 (`infer.ts`), native `definitions.subgraphs` expansion, dangling-link import guard, `reconcileHistoricalVars`, surface/schema merge, variable substitution |
| `./comfy` | `ComfyClient`, `ComfySupervisor`, `/ws` progress tracker, `runDoctor`, workflow audit |
| `./run` | Runner execution state machine, `RunRegistry`, `BatchCollector`, failure policy |
| `./materials` | `cwb-material-pack/v1` registry, personal materials store, atlas/poses/costumes/characters/Danbooru |
| `./assets` | Media scanner, dedupe, thumbnails, trash, ZIP export, JSONL `AssetIndex` |
| `./authz` | Authorized root resolution, `excludeRoots` / `autoRoots`, path traversal guards |
| `./driver` | `WorkbenchDriver` contract, `createLocalDriver`, `createWorkbenchDriver` |
| `./tools` | `createCoreTools`, `createToolDepsFromDriver`, individual tool specs |
| `./media` | PNG metadata chunk parser (`tEXt`/`zTXt`/`iTXt`), MIME helpers |
| `./search` | Prefix-fallback keyword search helpers |
| `./gallery` | NSFW verdict heuristics |

## IO Inference v2.1 Benchmark (60 Real Workflows)

- Outlier 235 KB embedded-lexicon workflow `inspect`: **67,731 tok → 2,232 tok (`surface`) / 913 tok (`brief`)** (**-96.7% ~ -98.7%**)
- Auto `prompt` slot hit rate (60 real workflows): **44/60 (73.3%) → 50/60 (83.3%)**
- Small workflows (≤15 nodes, 30 samples) avg `inspect`: **1,093 tok (`all`) → 489 tok (`brief`)** (**-55.3%**, below minified API JSON avg 526 tok)
- Enabled small workflows ready for one-hop run (`readyToRun: true`): **13/14**
- 28 enabled workflows `list` payload: **17,623 tok → 9,784 tok (`compact: true`, -44.5%)**

## Data Notices & License

- Core code: [MITNC-1.0](./LICENSE) (MIT + NO CLAUDE License). Given Anthropic's recent pull-up-the-ladder policies and corporate values that run counter to the open-source ecosystem, this project no longer maintains Claude-specific adaptations and has removed all Claude Code support, prioritizing open-source models, Gemini, and standard OpenAI-compatible interfaces.
- Bundled metadata under `data/` retains its original upstream licenses and attributions (see each `data/*/NOTICE.md` and `data/danbooru/LICENSE`).
