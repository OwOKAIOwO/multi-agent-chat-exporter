<div align="center">

<img src="./assets/exporter.svg" width="64" height="64" alt="multi-agent-chat-exporter logo">

# multi-agent-chat-exporter

Export local coding agent chats offline to **Markdown, HTML, PDF, or long PNG screenshots**

[简体中文](./README.md) | English

[![CI](https://github.com/OwOKAIOwO/multi-agent-chat-exporter/actions/workflows/ci.yml/badge.svg)](https://github.com/OwOKAIOwO/multi-agent-chat-exporter/actions/workflows/ci.yml)
[![Release](https://img.shields.io/badge/version-v0.9.0-627fe0?style=flat-square)](./CHANGELOG.md)
[![Node](https://img.shields.io/badge/node-%3E%3D22.15.0-3c873a?style=flat-square)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-5c657d?style=flat-square)](#quick-start)
[![License: MIT](https://img.shields.io/badge/license-MIT-b08344?style=flat-square)](./LICENSE)

[Features](#what-it-does) · [Screenshots](#screenshots) · [Support](#supported-agents) · [Quick start](#quick-start) · [Architecture](#architecture) · [Limits](#known-limits) · [Privacy](#privacy-and-disclaimer)

</div>

<p align="center">
  <img src="./docs/images/ui-gemini-en.png" width="900" alt="Chat Exporter English UI in the Gemini Mist Liquid Glass theme">
</p>

## What it does

- **Local and read-only**: Reads session logs directly from disk without changing them. No telemetry or uploads, and Playwright aborts outbound network requests when rendering PDF or PNG files.
- **Flexible scope**: Export a full thread, pick specific turns (`1`, `2-4,last`), or filter by model while keeping the user prompt that triggered each reply.
- **Four output formats**: Markdown by default, offline-safe HTML, PDF (Playwright with your installed Chrome/Edge/Chromium, or Pandoc), and long PNGs sliced at message boundaries.
- **Redaction on by default**: Masks common API keys, tokens, JWTs, PEM keys, and `KEY=value` secrets in titles and exports. Add custom rules with `--redact-pattern` or disable with `--no-redact`.
- **Multiple entry points**: One-click floating icon for Windows and macOS, Antigravity and Codex plugins, or a standalone CLI.

## Screenshots

### Floating Liquid Glass icon and color presets

Seven muted presets (defaulting to **Gemini Mist**), a Solid / Gradient toggle, and custom color pickers (HTML color inputs in the export panel, native Windows `ColorDialog`, and macOS `NSColorPanel`):

<p align="center">
  <img src="./docs/images/themes-and-orb.png" width="900" alt="Liquid Glass floating orb shapes and theme presets">
</p>

### Exported offline HTML

Reasoning and tool cards start collapsed. Tables, code blocks, model pills, and redaction notices stay self-contained with zero external fonts or CDNs:

<p align="center">
  <img src="./docs/images/exported-html-preview.png" width="880" alt="Exported offline HTML preview using synthetic sample data">
</p>

## Supported agents

| Agent | Status | Notes |
| :--- | :--- | :--- |
| Antigravity | Tested | Verified on 6 real local sessions for listing, turn filtering, model filtering, and all 4 export formats |
| Codex | Tested | Verified on Codex `0.180.0-alpha.5.1` for plugin install, read-only tool calls without approval blocks, local Web UI, and all 4 export formats |
| Gemini Desktop | Supported | Chat history stays in the Google cloud (encrypted Cookies/auth are never read). Supports floating icon docking for `Gemini.exe`/`Gemini.app`, one-click **Import / Paste** in the Web UI, and offline Google Takeout (`MyActivity.json` / `MyActivity.html`) parsing |
| Claude Code | Basic parser | Written from the public JSONL format with unit tests; not yet checked against a live install |
| DSH (DeepSeek Harness) | Basic parser | Verified decompression of a local Zstd `v4` seed log; multi-turn live sessions still pending |
| Cline / OpenCode / Kilo Code / Cursor Agent | Planned | Will be added later as experimental parsers |

Other agents will be calibrated once real sample logs are available (DSH is targeted by December 30). Run `mace probe` on a machine with the agent installed to check field structure without printing message content.

## Quick start

Requires **Node.js >= 22.15.0** (uses built-in `zlib.zstdDecompressSync` for DSH `.zstd` logs and `node:sqlite` for Antigravity `conversation_summaries.db`).

### One-line install (clones to `~/multi-agent-chat-exporter`)

Review the script first if you prefer, and set `MACE_INSTALL_DIR` to override the target directory:

```bash
# macOS / Linux (installs the floating icon and Codex plugin if detected)
curl -fsSL https://raw.githubusercontent.com/OwOKAIOwO/multi-agent-chat-exporter/main/install.sh | bash
```

```powershell
# Windows PowerShell (installs the floating icon and Codex plugin if detected)
irm https://raw.githubusercontent.com/OwOKAIOwO/multi-agent-chat-exporter/main/install.ps1 | iex
```

Manual setup:

```bash
git clone https://github.com/OwOKAIOwO/multi-agent-chat-exporter.git
cd multi-agent-chat-exporter
npm install
npm run build
```

<details>
<summary>Plugin manifests and installer script paths</summary>

| Path | Purpose |
| :--- | :--- |
| `plugin.json` / `mcp_config.json` / `skills/export-chat/SKILL.md` | Antigravity plugin manifest, MCP config, and skill |
| `codex-plugin/.codex-plugin/plugin.json` / `codex-plugin/.mcp.json` | Codex plugin manifest and MCP config (`MACE_HOST=codex`) |
| `.agents/plugins/marketplace.json` | Local Codex marketplace entry |
| `scripts/install-codex-plugin.mjs` | Stages the Codex plugin under `~/.codex/local-marketplaces/` and registers it |
| `scripts/install-floating.mjs` | Creates Windows shortcuts / compiles macOS `Chat Exporter.app` |
| `install.sh` / `install.ps1` | Cross-platform bootstrap installers |

</details>

### 1. Floating desktop icon (Windows and macOS, no typing)

Codex Desktop does not expose a custom sidebar panel API, and `/statusline` only works in the Codex CLI. Install the floating icon for one-click exports:

```powershell
npm run install:float
```

- **Windows**: A borderless WPF icon with a frosted translucent rim and a system tray icon. Shortcuts are added to your real Desktop (including OneDrive-redirected desktops) and Start Menu, launched through a hidden VBS wrapper with no console flash. Uses WPF `SoftwareOnly` rendering so the layered window does not lose its surface after sleep/standby, and re-asserts topmost + tray visibility after resume, unlock, and display changes.
- **macOS**: A native Swift AppKit app (`~/Applications/Chat Exporter.app`) using `NSVisualEffectView` behind-window blur plus an `NSStatusBar` menu bar item, with wake/screen-change recovery. If Xcode Command Line Tools are missing, it installs a simple fallback launcher and reminds you to run `xcode-select --install`. (Reviewed and statically checked, not yet compiled on a live Mac.)

Controls:
- **Left-click**: Opens the export panel in a standalone Chromium window (`--app=` mode, no tabs or address bar).
- **Drag**: Place it anywhere on screen or near the Codex window. Position is remembered (including in **Follow Codex Window** mode).
- **Right-click** (icon, tray, or menu bar): Switch between the **7 muted presets / custom color picker**, **Gradient / Solid**, **English / Chinese**, **Orb / Pill**, **Always float / Follow Codex / Follow Gemini / Follow Both**, **default agent** (picking **Gemini Desktop** or Follow Gemini opens the Import / Paste tab directly), **Launch with Codex** (starts automatically when the Codex plugin's MCP server loads and exits ~15s after Codex closes), or **Quit** (also stops the local UI server it started). Settings persist in `~/.mace/launcher-prefs.json`; unexpected errors log to `~/.mace/float.log`.

### 2. Antigravity plugin (MCP App)

Copy `plugin.json`, `mcp_config.json`, `README.md`, `README.en.md`, `assets/exporter.svg`, and `skills/export-chat/SKILL.md` into `~/.gemini/config/plugins/multi-agent-chat-exporter/` (on Windows: `%USERPROFILE%\.gemini\config\plugins\multi-agent-chat-exporter\`), pointing `mcp_config.json` at your `node` binary and `dist/mcp-server.js`. Standalone MCP setup lives in [docs/antigravity-integration.md](./docs/antigravity-integration.md).

After loading, open **Chat Exporter** from the Antigravity sidebar or right pane `+` menu, or call `open_exporter`, `list_sessions`, `list_turns`, `export_session`, `probe_agents`, and `chat_exporter_statusline` (Codex CLI) from chat.

### 3. Codex plugin and CLI statusline

The repo includes a portable `codex-plugin/` bundle with no personal paths:

```powershell
npm run install:codex
```

This stages a local marketplace under `~/.codex/local-marketplaces/multi-agent-chat-exporter`, installs `multi-agent-chat-exporter@local-chat-exporter`, and removes any legacy standalone `multi_agent_chat_exporter` entry. Restart Codex afterward:
- **`@Chat Exporter` menu**: Read-only tools run without approval prompts; `export_session` still asks before writing files.
- **`/statusline` footer link (Codex CLI only)**: Pick **Chat Exporter** in `/statusline` for a clickable **Export Chat** link targeting the active thread.

### 4. CLI

```powershell
# Launch the local Web UI (127.0.0.1 only, random CSRF token)
npm run ui
node dist/cli.js ui --agent codex --theme gemini --fill gradient --lang en --app

# List sessions or inspect turns
node dist/cli.js list-sessions --agent antigravity
node dist/cli.js list-turns --agent antigravity --session <session-id>

# Export a full session, turn slice, or model filter
node dist/cli.js export --agent antigravity --session <session-id> --format pdf --output .\exports\full.pdf
node dist/cli.js export --agent antigravity --session <session-id> --turn 2-4,last --format html --output .\exports\slice.html
node dist/cli.js export --agent antigravity --session <session-id> --model neon --format md --output .\exports\neon.md

# Print directories and field structure only (no message content)
node dist/cli.js probe
```

<details>
<summary>More CLI flags and environment overrides</summary>

```powershell
# All 4 formats
node dist/cli.js export --agent antigravity --session <session-id> --format md   --output .\exports\full.md
node dist/cli.js export --agent antigravity --session <session-id> --format html --output .\exports\full.html
node dist/cli.js export --agent antigravity --session <session-id> --format pdf  --output .\exports\full.pdf
node dist/cli.js export --agent antigravity --session <session-id> --format png  --output .\exports\full.png

# Expand reasoning/tools, embed local images, use Pandoc PDF, or turn off redaction
node dist/cli.js export --agent antigravity --session <session-id> --format html --expand-reasoning --expand-tools --embed-media --output .\exports\full-expanded.html
node dist/cli.js export --agent antigravity --session <session-id> --format pdf --pdf-engine pandoc --output .\exports\full-pandoc.pdf
node dist/cli.js export --agent antigravity --session <session-id> --format md --no-redact --output .\exports\raw.md
```

| Variable | Default |
| :--- | :--- |
| `ANTIGRAVITY_DIR` / `AGY_DATA_DIR` | `~/.gemini/antigravity` |
| `CODEX_HOME` | `~/.codex` |
| `CLAUDE_CONFIG_DIR` / `CLAUDE_CODE_DIR` | `~/.claude` |
| `DSH_HOME` | `~/.dsh` |
| `GEMINI_EXPORT_DIR` | `~/.mace/gemini-exports`, `~/Downloads/Takeout/...` |
| `MACE_BROWSER_PATH` | Auto-detected Chrome / Edge / Chromium |

</details>

## Architecture

```mermaid
flowchart LR
    subgraph Sources["Read-only local logs"]
        AGY["Antigravity (JSONL + SQLite)"]
        CDX["Codex (JSONL + state_*.sqlite)"]
        CC["Claude Code (JSONL)"]
        DSH["DSH (Zstd v4)"]
        GMN["Gemini Desktop (Takeout / Paste)"]
    end

    subgraph Core["Shared core"]
        Parsers["AgentParser adapters"]
        Model["UnifiedSession + filter + redaction"]
    end

    subgraph Outputs["Exporters"]
        MD["Markdown"]
        HTML["Offline HTML"]
        PDF["PDF (Playwright / Pandoc)"]
        PNG["Sliced long PNG"]
    end

    subgraph Entry["Entry points"]
        CLI["CLI (mace)"]
        MCP["MCP Server & App"]
        Float["Floating icon (WPF / Swift)"]
    end

    AGY & CDX & CC & DSH & GMN --> Parsers --> Model --> MD & HTML & PDF & PNG
    CLI & MCP & Float --> Model
```

## Known limits

- **Gemini Desktop stores chats in the cloud**: There is no readable local chat database on disk, and the tool never touches encrypted Cookies or `auth` files. Export Google Takeout (`MyActivity.json` / `MyActivity.html`) into `GEMINI_EXPORT_DIR` or `~/.mace/gemini-exports`, or copy and paste a conversation into the Web UI **Import / Paste** tab.
- **Older Antigravity sessions may lack early steps**: Some `transcript_full.jsonl` files start after `step_index: 0` because earlier steps live only as binary protobuf records in `conversations/*.db`. The exporter keeps readable JSONL and warns instead of decoding protobuf internals.
- **Session folders without logs**: `probe` lists `brain/` subdirectories missing transcript files along with the count of `conversations/*.db` files.
- **Attachments**: Without `--embed-media`, exports show only filenames. With `--embed-media`, only local `png`, `jpg`, `webp`, and `gif` files up to 10 MB are inlined; non-images, missing paths, and oversized images appear in `warnings`.
- **Tall screenshots split into parts**: PNGs taller than 12,000 px slice at message card boundaries (`*-part1.png`, `*-part2.png`, ...).
- **PDF engines**: Playwright + local Chrome/Edge/Chromium is the default. `--pdf-engine pandoc` requires `pandoc` and a PDF backend (xelatex, weasyprint, or wkhtmltopdf).
- **Math**: `$...$`, `$$...$$`, `\(...\)`, and `\[...\]` are protected from Markdown mangling and shown in monospace without bundling KaTeX.
- **Redaction covers text patterns only**: Built-in regexes catch common credentials, not unlabeled private passwords or text inside embedded image pixels.

## Adding a new parser and testing

Exporters only depend on `UnifiedSession` in `src/types.ts`:
1. Add a parser under `src/parsers/` implementing `AgentParser`.
2. Register it in `ALL_PARSERS` inside `src/parsers/index.ts`.
3. Run `npm test`.

See [docs/antigravity-notes.md](./docs/antigravity-notes.md) for parser edge cases, [CONTRIBUTING.md](./CONTRIBUTING.md) for contribution steps, and [CHANGELOG.md](./CHANGELOG.md) for release notes.

## Privacy and disclaimer

1. **Runs locally**: The CLI, plugins, MCP server, and floating launcher run strictly on your machine. Source session logs are opened read-only, with no telemetry or upload logic. Playwright aborts outbound network requests during PDF and PNG rendering.
2. **No background sharing**: The tool only writes files to paths you choose and returns tool output to the host client when you invoke it.
3. **Redaction has limits**: Built-in regex rules miss unlabeled secrets, local paths, `file:///` links, and pixels inside `--embed-media` images.
4. **Sharing is your responsibility**: Reviewing, encrypting, publishing, or sharing exported files is up to you. The project is provided "as is".

## Feedback

Open an issue or PR on GitHub, or email `jiamu.xihu@gmail.com`.

## License

MIT
