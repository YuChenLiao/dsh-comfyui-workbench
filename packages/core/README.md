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

## Subpath Exports

| Subpath | Contents |
| --- | --- |
| `.` | Unified barrel re-exporting all 12 core domains |
| `./foundation` | Settings (`resolveSettings`), paths, toggles, `resolveDataDir`, `HostContractError`, `WORKBENCH_SKILL_BODY` |
| `./foundation/prefs` | Browser-safe preference helpers (zero `node:*`) |
| `./foundation/contract-error` | Browser-safe structured contract error helpers (zero `node:*`) |
| `./workflow` | Workflow IO inference v2 (`infer.ts`), surface/schema merge, UI→API conversion, variable substitution |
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

## Data Notices & License

- Core code: [MIT](./LICENSE)
- Bundled metadata under `data/` retains its original upstream licenses and attributions (see each `data/*/NOTICE.md` and `data/danbooru/LICENSE`).
