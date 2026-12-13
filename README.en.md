# dsh-comfyui-workbench

[中文](README.md) · **English**

[![npm version](https://img.shields.io/npm/v/dsh-plugin-comfyui-workbench?color=cb3837&label=npm)](https://www.npmjs.com/package/dsh-plugin-comfyui-workbench)
![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.0--rc.1-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20-339933)
[![QQ Group](https://img.shields.io/badge/QQ%20Group-868254738-12B7F5?logo=tencentqq&logoColor=white)](https://qm.qq.com/q/vEyF02dVtu)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Let AI chat drive your local ComfyUI workflows: watch live sampling progress and latent previews right inside the conversation, with automatic gallery indexing, comparison, and one-click variants. Switch back to ComfyUI whenever you want to wire nodes by hand — no parallel canvas UI is duplicated here.

![dsh-comfyui-workbench](docs/screenshots/hero-banner.webp)

### In-Chat Generation Demo (5× Speed)

![In-chat live progress and latent preview demo](docs/screenshots/demo-chat-gen.webp)

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/01-gallery-panel.webp" alt="Assets Gallery Panel" width="300" /><br /><sub><b>Assets & Deduplication</b>: filter by parameters and collapse duplicates</sub></td>
    <td align="center"><img src="docs/screenshots/03-workflow-admin.webp" alt="Workflow Admin Panel" width="300" /><br /><sub><b>Workflows & Doctor</b>: grouped by base model with health checks</sub></td>
    <td align="center"><img src="docs/screenshots/04-materials-hub.webp" alt="Unified Materials Hub" width="300" /><br /><sub><b>Unified Materials Hub</b>: personal library, atlas, costumes, poses & characters</sub></td>
  </tr>
</table>

<details>
<summary>More screenshots: Detail Lightbox · 99,372 Chinese Danbooru Tags</summary>

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/02-lightbox-detail.webp" alt="Asset Detail Lightbox" width="450" /><br /><sub><b>Detail Lightbox & Variants</b>: full prompts, duplicate paths, mask brush & rerun</sub></td>
    <td align="center"><img src="docs/screenshots/05-tags-library.webp" alt="Danbooru Tag Library" width="450" /><br /><sub><b>Danbooru Tag Library</b>: 99,372 bilingual tags with semantic categories</sub></td>
  </tr>
</table>

</details>

---

## 30-Second Install

### Recommended: One-Line npm Install (Zero Runtime Dependencies)

```sh
dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
```

<details>
<summary>Alternative Installs (GitHub Source / Local Dev / Lossless Migration)</summary>

- **Install from GitHub repository**:
  ```sh
  dsh plugin --profile desktop add github:YuChenLiao/dsh-comfyui-workbench
  ```
- **Mount local source for development**:
  ```sh
  dsh plugin --profile desktop add link:D:/dsh/dsh-comfyui-workbench
  ```
- **Switch from GitHub version to npm version (keeps your data)**:
  Both packages share `~/.dsh-comfyui-workbench`, so **do not enable both in the same profile**. Remove the GitHub entry first and install the npm package — your settings, workflows, and personal materials stay intact:
  ```sh
  dsh plugin --profile desktop remove dsh-comfyui-workbench
  dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
  ```
- **Migrating from `dsh-comfyui-album`**: This plugin supersedes `dsh-comfyui-album`. Uninstall the legacy plugin to avoid duplicate sidebar entries; see [docs/configuration.md](docs/configuration.md#五配套插件与迁移指南).

</details>

Restart DSH after installing.

### Host Compatibility Matrix

| Plugin Version | Verified DSH / Cordis Versions | ComfyUI Ecosystems | Node | Notes |
| --- | --- | --- | --- | --- |
| `0.10.x` | DSH `0.2.2-rc.5` (Cordis `4.0.2`) / `0.2.3-alpha.2` (Cordis `4.2.0-alpha.1`) / `0.3.0-rc.1` (Cordis `4.2.0`) | Checkpoint / UNET / Flux / Video | `>= 20` | Current release; `engines.dsh: ">=0.2.2-rc.5 <0.4.0"`; physically isolated `compat/v02.ts` & `compat/v03.ts` adapters with capability-based switching, Native + PTC tool schemas, React 18/19, and `sidebarRight` / `dsh-better-sidebar` |
| `0.9.x` | DSH `0.2.2-rc.5` / `0.2.3-alpha.2` | Checkpoint | `>= 20` | Legacy line (supports both `Symbol.for('cordis.root')` and `ctx.root`) |

---

## What You Get

- **In-Conversation Generation & Live Previews**: Follow queue position, step percentage, and in-memory latent preview frames right in chat, run batch parameter sweeps, or create variants from any existing output in one call.
- **Zero-Config Workflow Understanding**: Import API JSON, UI JSON, or ComfyUI-embedded PNGs. Automatically detects prompts, models, dimensions, and image/mask slots across Checkpoint, Flux, UNET, and video graphs.
- **Built-In Creative Material Libraries**: Ships with 99,372 Chinese Danbooru tags, 7,539 Female Appearance Atlas entries (246 character collections), real/anime costumes, pose line-art, and character sheets, plus a writable Personal Library with ZIP import/export.
- **Multi-Root Asset Gallery & Image Tools**: Unified browsing for images, videos, and audio with trash recovery, A/B compare, inpaint mask brush, path/SHA-256 deduplication, and `excludeRoots` filtering.
- **Lightweight & Non-Intrusive**: Zero external runtime dependencies; lazy-starts local ComfyUI only when needed and never stops instances you launched manually; toggle all 14 components individually.
- **Hosted Cloud & Multi-MCP Host Ready**: Connect **Comfy Cloud**, custom reverse-proxy GPUs, or **RunningHub** without a local GPU via the dedicated **Cloud** tab (multi-profile hot-switching without restarting DSH, shared with `comfyui-workbench-mcp`), and run inside Antigravity / Claude Code / Cursor / Codex / VS Code via `npx -y comfyui-workbench-mcp`.

---

## Common Settings & Quick Reference

Works out of the box with defaults. Full 39-field reference is in [docs/configuration.md](docs/configuration.md):

| Field | Default | Meaning |
| --- | --- | --- |
| `baseUrl` | `http://127.0.0.1:8188` | ComfyUI server URL; automatically picks another free loopback port on non-ComfyUI conflicts |
| `outputDir` | `null` | Defaults to `comfyui-output` inside the active session workspace |
| `autoStart` / `idleShutdownMs` | `true` / `0` | Lazy-starts managed ComfyUI; `0` disables idle shutdown; external instances are untouched |
| `progressStream` / `runWait` | `true` / `'async'` | Live step progress & latent previews, plus default async execution (toggleable in Workflow Admin) |
| `excludeRoots` | `[]` | Directories to exclude from asset scanning (e.g. `**/QQ/**` or profile directories) |

<details>
<summary>Expand: Six Panels · Fourteen Model Tools · 3-Minute Quickstart</summary>

### Six Panels & Fourteen Model Tools

- **6 Top-Level Panels**: **Assets** · **Workflows** (with `Doctor`, host alerts & one-click bootstrap templates) · **Materials** (Personal Library + Female Appearance Atlas 7,539 entries / 246 collections + Costumes 1,407 + 1,320 + Poses 288 + Characters 20) · **Tags** (Danbooru 99,372 tags) · **Cloud** (multi-profile hot-switching) · **ComfyUI Terminal**
- **14 Model Tools**:
  - Generation & workflow: `comfyui_workflow`, `comfyui_run`, `comfyui_run_batch`, `comfyui_rerun`, `comfyui_runs`, `comfyui_node_search`, `comfyui_compose`, `comfyui_workflow_edit`
  - Materials & tags: `comfyui_material`, `comfyui_character`, `comfyui_costume`, `comfyui_pose`, `danbooru_lookup`, `danbooru_sync`

### 3-Minute High-Frequency Quickstart

| Scenario | Primary calls / entry points | Key rules & boundaries |
| --- | --- | --- |
| **Pick workflow / Audit / Schema** (`workflow`) | `comfyui_workflow` · `workflowId` · `audit: true` · `models: true \| 'lora'` · `comfyui_workflow_edit { schema, expectHash }` | Prunes dead unreachable nodes, traces `CFGGuider`/`FluxGuidance`/video graphs and 1:N `bind` arrays, enriches options/ranges from `/object_info`, and supports hash-guarded `.schema.json` persistence |
| **Single generation** (`run`) | `comfyui_run { workflow: { id }, preset?, vars?, outputPath?, tags?, wait? }` | Prefer template `id` + `vars`; relative `outputPath` resolves against `sessionDir`; abort or sync download timeout detaches cleanly into background collection |
| **Batch / Grid sweep** (`batch`) | `comfyui_run_batch { workflow: { id }, grid: { cfg: [5, 7], ... } }` or `runs: [...]` | Groups consecutive runs by workflow to avoid reloading base models; up to 20 items with per-item fault isolation |
| **Rerun / Variants** (`rerun`) | `comfyui_rerun { from: "<image or sidecar>", vars?, seed?, count? }` | Reads `workflowId` / `vars` / `seed` from the adjacent `<file>.json` sidecar; completes sidecars even for custom output nodes |
| **Search & write materials** (`materials`) | `comfyui_material` · `pack` · `query` · `ref` · `action: 'schema' \| 'create' \| 'update' \| 'upsert_collection' \| 'import_bundle'` | Cross-pack search, Atlas collections, controlled writes & `.zip` imports to Personal Library, plus `customMaterialPackDirs` |
| **Assets & Multi-Root Governance** (`assets`) | Assets panel · `GET /items` · `excludeRoots` / `autoRoots` | Supports images, videos, audio, trash recovery, A/B compare, mask brush, and optional `?contentDedupe=1` SHA-256 deduplication |

</details>

---

## Use via MCP in Claude Code / Cursor / Antigravity / Codex

The standalone **[comfyui-workbench-mcp](packages/mcp/README.md)** server brings all 14 core tools + `comfyui_doctor` (15 tools total), `notifications/progress` step updates, and `cwb://skill/*` MCP Resources to any MCP client:

```json
{
  "mcpServers": {
    "comfyui-workbench": {
      "command": "npx",
      "args": ["-y", "comfyui-workbench-mcp"]
    }
  }
}
```

- **Local or No-GPU Cloud**: Supports local ComfyUI, **Comfy Cloud**, custom Comfy proxies, and **RunningHub** (`--mode cloud` + `CWB_CLOUD_*` env vars, or sharing `~/.dsh-comfyui-workbench/cloud-profiles.json` configured in DSH).
- **Streamable HTTP Transport**: `comfyui-workbench-mcp --transport http --port 3188 --token <secret>`; ready-to-use manifests live in [packages/mcp/manifests/](packages/mcp/manifests/).

---

## Architecture & Secondary Development

Building an **MCP Server, CLI, or custom Agent host** on top of the pure-Node core engine? Install the standalone core package:

```sh
npm install agent-comfyui-workbench-core
```

See [docs/architecture.md](docs/architecture.md) and [docs/README.md](docs/README.md) for the Monorepo layout, 12-domain DAG, and driver/tool extension guides.

---

## Topic Guides

- **[docs/README.md](docs/README.md)**: Documentation index & reading paths (Chinese)
- **[docs/panels-and-materials.md](docs/panels-and-materials.md)**: Five panels, `cwb-material-pack/v1` open contract & write guardrails, Danbooru, terminal & artifacts (Chinese)
- **[docs/configuration.md](docs/configuration.md)**: Full 39-field configuration reference, env vars, 12 entries, 13 components & migration (Chinese)
- **[docs/architecture.md](docs/architecture.md)**: Lightweight Monorepo topology, 12-domain DAG, anti-corruption boundaries & standalone `@cwb/core` (Chinese)
- **[docs/execution-and-workflows.md](docs/execution-and-workflows.md)**: Workflow IO inference, live progress, cancellation & timeout state machine (Chinese)
- **[docs/development.md](docs/development.md)**: Directory layout, scripts, gate matrix & npm publishing workflow (Chinese)
- **[docs/roadmap-v0.10-v1.x.md](docs/roadmap-v0.10-v1.x.md)** · **[CHANGELOG.md](CHANGELOG.md)** · **[Archive](docs/archive/)**

---

## Community & Feedback

- **QQ Group**: [Click to join **dsh-comfyui-workbench交流反馈群** (Group ID: `868254738`)](https://qm.qq.com/q/vEyF02dVtu)
- **Issues & Suggestions**: Feel free to open a [GitHub Issue](https://github.com/YuChenLiao/dsh-comfyui-workbench/issues) for bug reports, compatibility notes, or feature ideas.

---

## Data Sources and Credits

**None of these datasets were created by this project.** Images do not ship with the package (metadata only; images are proxied on demand and cached locally), and each source retains its original license:

- **Danbooru Chinese Tag Library (99,372 tags)**: [amenorira/danbooru-tags-data-zh](https://github.com/amenorira/danbooru-tags-data-zh) (MIT, © 2026 amenorira) plus Danbooru `tag_groups` wiki categories (91 groups / 15,064 tags); see [data/danbooru/NOTICE.md](data/danbooru/NOTICE.md).
- **Pose Library (288 poses / 1,439 angles) & Costume Library (COSTUME-DB-01, 1,407 real / 1,320 anime)**: original art by **ギア** ([@giaaibusi](https://x.com/giaaibusi)) via [AI Pose Gallery](https://ai-pose-gallery.pages.dev/) and [AI Costume Gallery](https://ai-costume-gallery.pages.dev); Chinese names, categories and English keywords from **Anhao** ([anhao/ai-pose-gallery-zh](https://github.com/anhao/ai-pose-gallery-zh)). **No commercial use for poses; no image redistribution for costumes** — see [data/poses/NOTICE.md](data/poses/NOTICE.md) and [data/costumes/NOTICE.md](data/costumes/NOTICE.md).
- **Character Library (20 AI-girl reference sheets / 100 slices)**: **lmy414**'s [ai-chan-sheets](https://github.com/lmy414/ai-chan-sheets) under **CC BY-NC-SA 4.0 (non-commercial reference only, no redistribution)**; see [data/characters/NOTICE.md](data/characters/NOTICE.md).
- **Female Appearance Atlas (7,539 entries / 219 categories / 246 collections / 781 boards)**: **Female Appearance Atlas & contributors** ([GladosAI/female-appearance-atlas](https://github.com/GladosAI/female-appearance-atlas)); code is **MIT**, curated content and images are **[CC BY-NC 4.0 (Attribution-NonCommercial 4.0 International)](https://creativecommons.org/licenses/by-nc/4.0/)** with 6 Met Open Access **CC0-1.0** photo exceptions; see [data/atlas/NOTICE.md](data/atlas/NOTICE.md).
- **Design reference**: server-side on-demand image proxying was inspired by Lanzi's `gen-ai-pose-image` plugin (rewritten independently from scratch).

## Star History

<a href="https://www.star-history.com/#YuChenLiao/dsh-comfyui-workbench&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=YuChenLiao/dsh-comfyui-workbench&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=YuChenLiao/dsh-comfyui-workbench&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=YuChenLiao/dsh-comfyui-workbench&type=Date" />
  </picture>
</a>

## License

MIT
