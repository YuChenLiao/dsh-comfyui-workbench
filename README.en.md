# dsh-comfyui-workbench

[中文](README.md) · **English**

![dsh-comfyui-workbench](docs/screenshots/hero-banner.webp)

A ComfyUI workbench for [DSH](https://github.com/deepseek-ai): **hand your local ComfyUI workflows to the model**, with native in-conversation progress, latent previews, and artifact delivery. The user-facing UI converges into five top-level tabs — **Assets, Workflows, Materials (unifying My Materials, Female Appearance Atlas, Costumes, Poses, and Characters), Tags, and ComfyUI Terminal** — with no parallel generation UI; open ComfyUI directly whenever you want to tweak nodes by hand.

> This plugin is the successor to [`dsh-comfyui-album`](https://github.com/YuChenLiao/dsh-comfyui-album). Uninstall the legacy album plugin to avoid duplicate entries; migration notes are in [docs/configuration-and-architecture.md](docs/configuration-and-architecture.md).

---

## 3-Minute High-Frequency Quickstart (`run / batch / rerun / workflow / assets`)

| Scenario | Primary calls / entry points | Key rules & boundaries |
| --- | --- | --- |
| **Pick workflow / Audit / Inventory** (`workflow`) | `comfyui_workflow` · `workflowId` · `audit: true` · `models: true \| 'lora'` · `refresh: true` | `audit` & `Doctor` check both `CheckpointLoaderSimple` and `UNETLoader` / `DiffusionModelLoader` (Flux / Anima / MOSS / Qwen), and ignore `{{...}}` template placeholders. `/object_info` uses a 30 s short TTL + auto-refresh on missing model/LoRA errors — new LoRAs work without editing schemas or restarting |
| **Single generation** (`run`) | `comfyui_run { workflow: { id }, preset?, vars?, outputPath?, tags?, wait? }` | Prefer template `id` + `vars`. Auto-starts ComfyUI lazily (and automatically picks a free loopback port if a non-ComfyUI process occupies the configured port). Relative `outputPath` is strictly resolved against the active session project root (`sessionDir`) and rejected when absent |
| **Batch / Grid sweep** (`batch`) | `comfyui_run_batch { workflow: { id }, grid: { cfg: [5, 7], ... } }` or `runs: [...]` | Groups consecutive runs by workflow to avoid reloading base models; up to 20 items per batch with per-item fault isolation and a single summary notification |
| **Rerun / Variants** (`rerun`) | `comfyui_rerun { from: "<image or sidecar>", vars?, seed?, count? }` | Reads `workflowId` / `vars` / `seed` from the adjacent `<file>.json` sidecar (matching `seed` or `noise_seed`). Path / custom output nodes with `/history` outputs are fetched via `/view` with sidecars completed, or explicitly warned when `/view` cannot retrieve them |
| **Assets & Multi-Root Governance** (`assets`) | Assets panel · `GET /items` · `excludeRoots` / `autoRoots` | Supports images, videos, audio, trash recovery with thumbnails, A/B compare, and mask brush. Configure `excludeRoots` (e.g. DSH profile `cwd`, `**/QQ/**`), `autoRoots` toggles, canonical path folding, and optional `?contentDedupe=1` SHA-256 deduplication |

---

## Install & Core Configuration

```sh
# from the repository
dsh plugin --profile desktop add github:YuChenLiao/dsh-comfyui-workbench

# local development
dsh plugin --profile desktop add link:D:/dsh/dsh-comfyui-workbench
```

Restart DSH afterwards. `cordis.patch.yml` mounts 13 individually toggleable entries (`core` + 12 components). Key settings (full 25+ field reference in [docs/configuration-and-architecture.md](docs/configuration-and-architecture.md)):

| Field | Default | Meaning |
| --- | --- | --- |
| `baseUrl` | `http://127.0.0.1:8188` | ComfyUI address; auto-switches to a free loopback port if a non-ComfyUI process occupies it |
| `outputDir` | `null` | Falls back to `<session workspace>/comfyui-output`; relative `outputPath` requires `sessionDir` |
| `excludeRoots` / `autoRoots` | `[]` / all `true` | Exclude `cwd`, `QQ`, etc.; toggle `cwd` / `workspaces` / `comfyOutput` auto-roots |
| `autoStart` / `idleShutdownMs` | `true` / `0` | Lazy auto-start; `0` disables idle reclaim; external instances are never stopped |
| `progressStream` / `runWait` | `true` / `'async'` | `/ws` step progress + in-memory latent previews and default async execution (live-toggleable in Workflow Admin) |
| `disabledComponents` | `[]` | Disable individual `panel.*` / `tool.*` units (`tool.sync-wait` can only be disabled here) |

---

## Five Panels & Fourteen Model Tools

- **5 Top-Level Panels**: **Assets** · **Workflows** (with 5-point `Doctor` & one-click bootstrap templates) · **Materials** (Personal Library + Female Appearance Atlas 7,539 entries / 246 collections + Costumes 1,407 + 1,320 + Poses 288 + Characters 20) · **Tags** (Danbooru 99,372 tags) · **ComfyUI Terminal**
- **14 Model Tools**:
  - Generation & workflow: `comfyui_workflow`, `comfyui_run`, `comfyui_run_batch`, `comfyui_rerun`, `comfyui_runs`, `comfyui_node_search`, `comfyui_compose`, `comfyui_workflow_edit`
  - Materials & tags: `comfyui_material`, `comfyui_character`, `comfyui_costume`, `comfyui_pose`, `danbooru_lookup`, `danbooru_sync`

---

## Topic Guides

- **Panels, Materials Hub & Artifacts**: [docs/panels-and-materials.md](docs/panels-and-materials.md) (Chinese topic reference covering Assets, NSFW filter, Workflows, Materials Hub, Danbooru, Terminal, and port fallback)
- **Configuration, Architecture & Development**: [docs/configuration-and-architecture.md](docs/configuration-and-architecture.md) (full config table, 13 entries, Mermaid architecture & data-flow diagrams, layout, dev/test commands)
- **Roadmap & Design**: [docs/roadmap-v0.9-v1.x.md](docs/roadmap-v0.9-v1.x.md) · [docs/design.md](docs/design.md) · [CHANGELOG.md](CHANGELOG.md)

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
