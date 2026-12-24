# comfyui-workbench-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-yuchenliao-dsh-comfyui-workbench-70055a39/badge.svg)](https://www.tensorblock.co/mcp/servers/github-yuchenliao-dsh-comfyui-workbench-70055a39)

Standard MCP (Model Context Protocol) server for **ComfyUI Workbench** — drive local ComfyUI or hosted clouds (Comfy Cloud, RunningHub, AutoDL / RunPod / custom reverse proxies) from **Cursor, Antigravity, Codex, and VS Code**.

- **Zero ComfyUI-node guesswork**: Workflow IO inference v2 turns raw API JSON into typed variable slots (`vars`), presets, and per-workflow `.skill.md` guardrails.
- **15 tools + 2 MCP resources out of the box**: `comfyui_doctor`, `comfyui_workflow`, `comfyui_run`, `comfyui_run_batch`, `comfyui_rerun`, `comfyui_runs`, `comfyui_compose`, `comfyui_workflow_edit`, `comfyui_node_search`, `comfyui_material`, `danbooru_lookup`, `danbooru_sync`, `comfyui_pose`, `comfyui_costume`, `comfyui_character`.
- **Dual transport**: `stdio` (default, zero stdout pollution) and `Streamable HTTP` (`--transport http --port 3188 --token ...`).
- **No local GPU required**: Set `--mode cloud` or activate a cloud profile in `~/.dsh-comfyui-workbench/cloud-profiles.json` (or via `CWB_MODE=cloud` / `CWB_CLOUD_*` env vars).
- **Official MCP Registry**: published as `io.github.YuChenLiao/comfyui-workbench-mcp` (npm package `comfyui-workbench-mcp` carries the matching `mcpName` field).

## Quick Start

### stdio (Cursor / Antigravity / Codex / VS Code)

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

### Hosted Cloud Mode (No Local GPU)

```bash
CWB_MODE=cloud \
CWB_CLOUD_PROVIDER=comfy-cloud \
CWB_CLOUD_ENDPOINT=https://cloud.comfy.org \
CWB_CLOUD_API_KEY=your-api-key \
CWB_CLOUD_API_PREFIX=/api \
npx -y comfyui-workbench-mcp
```

### Streamable HTTP

```bash
npx -y comfyui-workbench-mcp --transport http --host 127.0.0.1 --port 3188 --token my-secret
```

## CLI Options

- `--transport <stdio|http>` (default `stdio`)
- `--host <addr>` (default `127.0.0.1`)
- `--port <port>` (default `3188`)
- `--token <secret>` (or `CWB_MCP_TOKEN`)
- `--comfy-url <url>`
- `--mode <local|cloud>`
- `--cloud-profile <id>`
- `--toolset <full|core|lite>` (or `CWB_MCP_TOOLSET`, default `full`):
  - `full`: 15 tools (~16.9k static tok on non-lazy clients)
  - `core`: 8 workflow/run/edit/node-search tools (~11.2k static tok, -33.6%)
  - `lite`: 5 essential tools + compact instructions (~3.8k static tok, -77.7%; full guide stays at `cwb://skill/workbench`)
- `--image-preview`
- `--config <path>`
- `-v, --version`, `-h, --help`

## License

[MITNC-1.0](./LICENSE) (MIT + NO CLAUDE License) — permissive MIT-style terms for everyone except Anthropic, PBC. Third-party datasets under `data/` retain their original licenses.

> **Notice on Dropping Claude Code Support**: Given Anthropic's recent pull-up-the-ladder policies and corporate values that run fundamentally counter to the open-source ecosystem, this project has switched to `MITNC-1.0`, ceased maintaining any Claude-specific adaptations, and removed all support for Claude Code. Development prioritizes open-source models, Gemini, and standard OpenAI-compatible interfaces.
