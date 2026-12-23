# dsh-comfyui-workbench

**English** · [简体中文](README.zh-CN.md)

[![MCP](https://img.shields.io/badge/MCP-Compatible-6e40c9)](packages/mcp/README.md)
[![npm mcp](https://img.shields.io/npm/v/comfyui-workbench-mcp?color=cb3837&label=mcp)](https://www.npmjs.com/package/comfyui-workbench-mcp)
[![npm core](https://img.shields.io/npm/v/agent-comfyui-workbench-core?color=cb3837&label=core)](https://www.npmjs.com/package/agent-comfyui-workbench-core)
[![npm dsh](https://img.shields.io/npm/v/dsh-plugin-comfyui-workbench?color=cb3837&label=dsh)](https://www.npmjs.com/package/dsh-plugin-comfyui-workbench)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](package.json)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

Let any AI Agent (**Cursor / Codex / VS Code / Antigravity / DSH**) drive **ComfyUI** directly — with **automatic workflow IO inference** from any JSON or PNG, plus seamless execution across **local GPUs and zero-GPU cloud backends** (**Comfy Cloud / RunningHub / custom proxies**). No node canvas is duplicated: wire graphs in ComfyUI when you want, and let agents run, sweep, and iterate cleanly from chat or IDE.

![dsh-comfyui-workbench](docs/screenshots/hero-banner.webp)

---

## 30-Second Quickstart

Choose the entry point that matches your stack:

### Option 1 (Widest Reach): MCP Server for Cursor / Codex / VS Code / Antigravity

Works standalone with zero DSH dependency via **[comfyui-workbench-mcp](packages/mcp/README.md)** (15 standard MCP tools, `notifications/progress`, `AbortSignal` cancellation, and `cwb://skill/*` resources):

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

- **Local ComfyUI**: auto-discovers and lazy-starts local ComfyUI out of the box (or pass `--comfy-url http://127.0.0.1:8188`).
- **No-GPU Cloud**: pass `--mode cloud` with `CWB_CLOUD_PROVIDER` / `CWB_CLOUD_ENDPOINT` / `CWB_CLOUD_API_KEY` (supports **Comfy Cloud**, **RunningHub**, and custom proxies), or reuse profiles saved in `~/.dsh-comfyui-workbench/cloud-profiles.json`.
- **Streamable HTTP, Toolset Profiles & IDE Manifests**: run `npx -y comfyui-workbench-mcp --transport http --port 3188 --token <secret>`; pass `--toolset core` (8 tools) or `--toolset lite` (5 tools + compact instructions) on non-lazy MCP clients to cut static schema overhead; ready-to-use configs for Cursor, Antigravity, Codex, and VS Code live in [packages/mcp/manifests/](packages/mcp/manifests/).

### Option 2 (Full Visual Workbench): Install as a DSH Plugin

```sh
dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
```

Installs as a zero-runtime-dependency plugin inside **DSH** and unlocks the full visual suite: **6 top-level panels** (Assets Gallery, Workflow Admin, Materials Hub, Tag Library, Cloud Profiles, ComfyUI Terminal), **in-chat live latent preview cards**, **mask-painting & red-pen annotation lightbox**, and **multi-root gallery governance**.

### Option 3 (Embed in Your Own Agent): Pure-Node Core SDK

```sh
npm install agent-comfyui-workbench-core
```

Embed workflow IO inference, resilient run/abort/timeout state management, material search, and unified `WorkbenchDriver` backends directly into your own CLI, server, or agent runtime. See [packages/core/README.md](packages/core/README.md).

---

## Visual Showcase (DSH Mode)

### In-Chat Live Generation & Latent Previews (5× Speed)

![In-chat live progress and latent preview demo](docs/screenshots/demo-chat-gen.webp)

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/01-gallery-panel.webp" alt="Assets Gallery Panel" width="300" /><br /><sub><b>Assets & Multi-Root Dedup</b>: filter by parameters and collapse duplicates</sub></td>
    <td align="center"><img src="docs/screenshots/03-workflow-admin.webp" alt="Workflow Admin Panel" width="300" /><br /><sub><b>Workflows & Doctor</b>: base-model grouping, health checks & cloud bindings</sub></td>
    <td align="center"><img src="docs/screenshots/04-materials-hub.webp" alt="Unified Materials Hub" width="300" /><br /><sub><b>Pluggable Materials Hub</b>: personal library, atlas, costumes, poses & characters</sub></td>
  </tr>
</table>

<details>
<summary>More screenshots: Detail Lightbox · 99,372 Bilingual Danbooru Tags</summary>

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/02-lightbox-detail.webp" alt="Asset Detail Lightbox" width="450" /><br /><sub><b>Detail Lightbox & Variants</b>: full prompts, duplicate paths, mask brush & one-click rerun</sub></td>
    <td align="center"><img src="docs/screenshots/05-tags-library.webp" alt="Danbooru Tag Library" width="450" /><br /><sub><b>Danbooru Tag Library</b>: 99,372 tags with semantic categories & one-click composer insert</sub></td>
  </tr>
</table>

</details>

---

## 4 Core Agent Loops

Instead of exposing raw node IDs or massive JSON blobs to the LLM, everything centers around four tight loops:

1. **Drop Any JSON / PNG → Auto-Inferred Typed Schema**: Import ComfyUI API JSON, UI JSON, or workflow-embedded PNGs. The engine automatically detects prompts, models, dimensions, and image/mask slots (Checkpoint, Flux, UNET, video graphs), enriches enums/ranges from `/object_info`, and pairs each template with a writable `<id>.skill.md` and `.cwb.zip` bundle export/import.
2. **In-Chat Latent Previews & Grid Parameter Sweeps**: Follow queue position, step percentage, and in-memory latent preview frames during generation. Run `comfyui_run_batch` parameter grids grouped by workflow to avoid reloading base models, with per-item fault isolation.
3. **Sidecar-Backed One-Click Variants**: Every output writes traceable `<file>.json` metadata (`workflowId`, `vars`, `seed`, `artifacts` manifest), enabling one-call `comfyui_rerun` variants (even from secondary multi-image outputs) and path / SHA-256 asset deduplication.
4. **Local + Multi-Cloud Hot-Switching**: Switch between local ComfyUI, **Comfy Cloud**, **RunningHub**, and custom GPU proxies without restarting via shared `cloud-profiles.json` or `CWB_CLOUD_*` env vars — with safe cross-origin `302` redirect handling on `/view`.

Plus **pluggable creative material packs** built on an open contract (`cwb-material-pack/v1`): ships metadata-only packs (99,372 Danbooru tags, poses, costumes, character sheets, and appearance atlas) whose images are proxied on demand and cached locally, alongside a writable personal library.

---

## Architecture & Engineering Highlights

```mermaid
flowchart LR
  H1["MCP Server (Cursor / Codex / Antigravity)"] --> C["@cwb/core (Zero Deps): IO Inference / State Machine / WorkbenchDriver"]
  H2["DSH Plugin (6 Visual Panels)"] --> C
  H3["Standalone CLI & SDK"] --> C
  C --> B1["Local ComfyUI"]
  C --> B2["Comfy Cloud & Custom Proxies"]
  C --> B3["RunningHub"]
```

### Why This Isn't Another Thin ComfyUI Wrapper

- **No duplicated node canvas**: Parses API/UI JSON and PNG metadata via reverse reachability from output sinks, prunes dead/orphan nodes, collapses linked multi-node inputs into 1:N `bind` arrays, and leaves visual node wiring to ComfyUI itself.
- **Abort- and timeout-resilient state machine**: An `AbortSignal` or sync `output_timeout` never kills or drops an in-flight ComfyUI job — it preserves active tracking, hands off to background collection (`watcher-pool`), enforces terminal-state monotonicity in `RunRegistry`, and guarantees single-flight download + sidecar provenance.
- **Unified multi-backend driver contract**: Local ComfyUI, native HTTP/WS clouds (with `apiPrefix`, `/history_v2` / `/api/jobs` fallbacks, and cross-origin `302` auth-header stripping on `/view`), and node-override clouds (`RunningHub` `nodeInfoList`) implement one `WorkbenchDriver` interface verified by shared `driver-contract` and `cloud-e2e-matrix` test suites.
- **Strict Monorepo boundary gates**: 12 internal `@cwb/core` domains form an acyclic DAG enforced simultaneously by ESLint and `tests/arch.mjs` ([scripts/arch-boundaries.mjs](scripts/arch-boundaries.mjs)). Both `@cwb/core` and the DSH bundle keep zero external runtime dependencies (`@modelcontextprotocol/sdk` is strictly isolated in `packages/mcp`), and local ComfyUI is lazy-started without ever shutting down user-managed instances.

### IO Inference v2.1 & Context Economics (60 Real Workflows)

Measured locally against **60 real ComfyUI API workflows** (30 small ≤15 nodes, 22 medium 16–45 nodes, 8 large/huge 46–247 nodes):

| Metric | Before | After (`v0.11.2`) | Change |
| --- | --- | --- | --- |
| Outlier 235 KB embedded-lexicon workflow `inspect` (`civitai-marduk191-animaginexl3-2`) | 67,731 tok | `surface` **2,232 tok** / `brief` **913 tok** | **-96.7% ~ -98.7%** |
| Auto `prompt` slot hit rate across 60 workflows | 44/60 (73.3%) | **50/60 (83.3%)** | **+6 workflows** |
| Small workflows (≤15 nodes) `inspect` avg | 1,093 tok (`all`) | **489 tok (`brief`)** | **-55.3%** (below minified API JSON avg 526 tok) |
| Enabled small workflows eligible for one-hop run (`readyToRun: true`) | N/A (two-hop) | **13/14** | Skips the `inspect` round-trip entirely |
| 28 enabled workflows `list` payload | 17,623 tok (full) | **9,784 tok (`compact: true`)** | **-44.5%** (+ `limit`/`offset` pagination) |
| MCP static overhead (non-lazy clients) | 16,885 tok (`full`, 15 tools) | **11,217 tok (`core`, 8 tools)** / **3,764 tok (`lite`, 5 tools)** | **-33.6% / -77.7%** |

> **Honest note**: On tiny ≤15-node templates run only once, the real savings come from skipping `inspect` via `readyToRun: true` and trimming MCP static schemas with `--toolset lite`, not from graph pruning. Across multi-turn runs on larger workflows, IO inference eliminates repeated `/object_info` lookups and cuts output tokens to ~40–120 tokens per `vars` call while keeping `1:N` linked edits and `nodeInfoList` mapping deterministic.

---

## Documentation & Reference

Full configuration (all 39 `Settings` fields + env vars), tool contracts, 6 panels, and development guides live in `docs/`:

- **[docs/README.md](docs/README.md)**: Documentation hub & reading paths (Chinese)
- **[docs/architecture.md](docs/architecture.md)**: Monorepo layout, 12-domain DAG, `WorkbenchDriver` & anti-corruption boundaries (Chinese)
- **[docs/execution-and-workflows.md](docs/execution-and-workflows.md)**: IO inference v2, progress streaming, abort handoff & timeout state machine (Chinese)
- **[docs/configuration.md](docs/configuration.md)**: Full 39-field configuration reference, env vars, 13 entries & 14 components (Chinese)
- **[docs/panels-and-materials.md](docs/panels-and-materials.md)**: Visual panels, `cwb-material-pack/v1` contract & asset governance (Chinese)
- **[docs/development.md](docs/development.md)**: Commands, gate matrix & npm publishing workflow (Chinese)
- **[docs/roadmap-v0.10-v1.x.md](docs/roadmap-v0.10-v1.x.md)** · **[CHANGELOG.md](CHANGELOG.md)** · **[Archive](docs/archive/)**

<details>
<summary>DSH Host Compatibility Matrix, Alternative Installs & Legacy Migration</summary>

### Alternative DSH Installs & Migration

- **Install from GitHub**:
  ```sh
  dsh plugin --profile desktop add github:YuChenLiao/dsh-comfyui-workbench
  ```
- **Mount local source for development**:
  ```sh
  dsh plugin --profile desktop add link:D:/dsh/dsh-comfyui-workbench
  ```
- **Switch from GitHub install to npm package (keeps your data)**:
  Both share `~/.dsh-comfyui-workbench` — remove the old entry first so they don't run side by side:
  ```sh
  dsh plugin --profile desktop remove dsh-comfyui-workbench
  dsh plugin --profile desktop add dsh-plugin-comfyui-workbench
  ```
- **Migrating from `dsh-comfyui-album`**: This plugin supersedes `dsh-comfyui-album`; uninstall the legacy plugin to avoid duplicate entries. See [docs/configuration.md](docs/configuration.md#五配套插件与迁移指南).

### DSH Host Compatibility Matrix

| Plugin Version | Verified DSH / Cordis Versions | ComfyUI Ecosystems | Node | Notes |
| --- | --- | --- | --- | --- |
| `0.10.x+` | DSH `0.2.2-rc.5` (Cordis `4.0.2`) / `0.2.3-alpha.2` (Cordis `4.2.0-alpha.1`) / `0.3.0-rc.1` (Cordis `4.2.0`) | Checkpoint / UNET / Flux / Video | `>= 20` | `engines.dsh: ">=0.2.2-rc.5 <0.4.0"`; physically isolated `compat/v02.ts` & `compat/v03.ts` adapters, Native + PTC tool schemas, React 18/19, and `sidebarRight` / `dsh-better-sidebar` |
| `0.9.x` | DSH `0.2.2-rc.5` / `0.2.3-alpha.2` | Checkpoint | `>= 20` | Legacy line (supports both `Symbol.for('cordis.root')` and `ctx.root`) |

</details>

---

## Community & Feedback

- **Glama MCP Directory & Inspector**: Browse our MCP server listing on [Glama MCP Servers](https://glama.ai/mcp/servers) (`YuChenLiao/dsh-comfyui-workbench`) to review tools and quality scores, or test the server online with [Glama MCP Inspector](https://glama.ai/mcp/inspector).
- **Issues & Suggestions**: Open a [GitHub Issue](https://github.com/YuChenLiao/dsh-comfyui-workbench/issues) for bug reports, MCP client integration notes, or feature ideas.
- **QQ Group (中文交流群)**: [![QQ Group](https://img.shields.io/badge/QQ%20Group-868254738-12B7F5?logo=tencentqq&logoColor=white)](https://qm.qq.com/q/vEyF02dVtu)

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

Code in this repository is licensed under **[MITNC-1.0](LICENSE) (MIT + NO CLAUDE License)** — permissive MIT-style terms for everyone except Anthropic, PBC. Third-party datasets under `data/` retain their original licenses.

> **Notice on Dropping Claude Code Support**: Given Anthropic's recent pull-up-the-ladder policies and corporate values that run fundamentally counter to the open-source ecosystem, this project has switched to `MITNC-1.0`, ceased maintaining any Claude-specific adaptations, and removed all support for Claude Code. Development prioritizes open-source models, Gemini, and standard OpenAI-compatible interfaces.
