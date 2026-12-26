[简体中文](./README.md) | English

# multi-agent-chat-exporter

Export your local coding agent chat history to Markdown, HTML, PDF, or long PNG screenshots.

Everything runs offline and reads source files in read-only mode. Your original logs are never modified, and nothing is uploaded. You can use it from the command line, through an Antigravity or Codex plugin, or with a floating desktop button.

## Supported agents

| Agent | Status | Notes |
| :--- | :--- | :--- |
| Antigravity | Tested | Verified on 6 real local sessions for listing, turn filtering, model filtering, and all 4 export formats |
| Codex | Tested | Verified on Codex `0.180.0-alpha.5.1` for plugin install, read-only tool calls without approval blocks, local Web UI, and all 4 export formats |
| Claude Code | Basic parser | Written from the public JSONL format with unit tests; not yet checked against a live install |
| DSH (DeepSeek Harness) | Basic parser | Verified decompression of a local Zstd `v4` seed log; multi-turn live sessions still pending |
| Cline / OpenCode / Kilo Code / Cursor Agent | Planned | Will be added later as experimental parsers |

Other agents will be checked once real sample logs are available (DSH calibration is targeted by December 30). If you have one installed, run `mace probe` to inspect field structure without printing any chat text.

## Floating desktop icon (Windows and macOS, no typing)

Codex Desktop does not support custom sidebar panels, and `/statusline` only works in the Codex CLI. To export with a single click, install the floating icon:

```powershell
cd <path-to-repo>/multi-agent-chat-exporter
npm install
npm run install:float
```

- **Windows**: A borderless WPF floating icon with a frosted translucent rim, plus a system tray icon. The installer adds **Chat Exporter 悬浮图标** shortcuts to your real Desktop (including OneDrive-redirected desktops) and Start Menu, launched through a hidden VBS wrapper so no console window flashes.
- **macOS**: A native Swift AppKit app (`~/Applications/Chat Exporter.app`) using `NSVisualEffectView` for behind-window Liquid Glass blur and a menu bar icon in `NSStatusBar`. If Xcode Command Line Tools are missing, it installs a simple app launcher and prints a hint to run `xcode-select --install`. (The macOS Swift code has been reviewed and checked statically, not yet compiled on a Mac.)

How the floating icon works:
- **Left-click**: Opens the export panel in a standalone Chromium app window (`--app=` mode, no tabs or address bar). Closing the window leaves the icon ready for the next click.
- **Drag**: Move it anywhere on screen or near the Codex window. Position is saved automatically.
- **Right-click** (on the icon or tray/menu bar): Options sync live with the export window and are saved in `~/.mace/launcher-prefs.json`:
  - **7 muted presets + custom color picker**: Gemini Mist (default), Quiet Slate, Soft Ivory, Mist Aurora, Dusty Sakura, Warm Sand, Soft Terminal, or Custom (using the native Windows ColorDialog / macOS NSColorPanel, or HTML color inputs in the export window)
  - **Fill style**: Gradient or Solid
  - **Shape**: Circular orb or pill button with text (`Export` / `导出`)
  - **Display mode**: Always float or follow the Codex window
  - **Default agent**: Codex, Antigravity, or All agents
  - **Language**: English or Simplified Chinese (`中文` / `EN`)
  - **Launch at startup** and **Quit** (stops the background local UI server it spawned)

## Use inside Antigravity

The repo includes an Antigravity plugin manifest (`plugin.json`), `mcp_config.json`, and a skill (`skills/export-chat/SKILL.md`).

1. Build locally:

```powershell
cd <path-to-repo>/multi-agent-chat-exporter
npm install
npm run build
```

2. Copy `plugin.json`, `mcp_config.json`, `README.md`, `README.en.md`, `assets/exporter.svg`, and `skills/export-chat/SKILL.md` into `~/.gemini/config/plugins/multi-agent-chat-exporter/` (on Windows: `%USERPROFILE%\.gemini\config\plugins\multi-agent-chat-exporter\`). Point `mcp_config.json` at your `node` binary and the built `dist/mcp-server.js`.

3. If you prefer a standalone MCP entry instead of a plugin, add `dist/mcp-server.js` to `~/.gemini/config/mcp_config.json`. See [docs/antigravity-integration.md](./docs/antigravity-integration.md).

Once installed, open **Chat Exporter** from the Antigravity left sidebar or the right pane `+` menu, or ask in chat:
- "List my recent Antigravity chats and the models used"
- "Show the turns in `<session-id>` and export turn 1 as PNG"
- "Export replies from `gemini-4-neon-high` in `<session-id>` to `exports/neon.md`"

Exposed MCP tools: `open_exporter`, `list_sessions`, `list_turns`, `export_session`, `probe_agents`, and `chat_exporter_statusline` (for Codex CLI). Redaction is on by default, and unreadable or partial data is surfaced in `warnings`.

## Use inside Codex (plugin + CLI statusline)

The repo also includes a portable `codex-plugin/` bundle with no personal paths:

```powershell
cd <path-to-repo>/multi-agent-chat-exporter
npm install
npm run install:codex
```

This builds the project, stages a local marketplace under `~/.codex/local-marketplaces/multi-agent-chat-exporter` with your local `node` and `dist/mcp-server.js` paths, and installs `multi-agent-chat-exporter@local-chat-exporter` (removing any legacy standalone `multi_agent_chat_exporter` entry). Restart Codex Desktop or CLI afterward:

- **`@Chat Exporter` menu**: Read-only tools run without approval prompts; `export_session` still asks before writing files.
- **`/statusline` footer link (Codex CLI only)**: Run `/statusline` in the CLI and choose **Chat Exporter** to show a clickable **Export Chat** link that opens the local Web UI pre-selected to the active thread.
- **Standalone Web UI**: Run `npm run ui` (or `node dist/cli.js ui --agent codex --theme gemini --lang en --app`).

## CLI usage

Requires **Node.js >= 22.15.0** (uses built-in `zlib.zstdDecompressSync` for DSH `.zstd` logs and `node:sqlite` for Antigravity `conversation_summaries.db`).

PDF and PNG exports reuse an installed Chrome, Edge, or Chromium binary so you do not have to download another browser. Set `MACE_BROWSER_PATH` if detection misses yours.

```powershell
npm install
npm run build

# Open the local Web UI (127.0.0.1 only, random CSRF token, offline)
npm run ui
node dist/cli.js ui --agent codex --theme gemini --fill gradient --lang en --app

# List sessions (--agent / --model / --since / --until / --query / --workspace / --limit / --json)
node dist/cli.js list-sessions --agent antigravity
node dist/cli.js list-sessions --agent antigravity --model neon

# List turns with numbers, timestamps, models, and short previews
node dist/cli.js list-turns --agent antigravity --session <session-id>

# Export a full session
node dist/cli.js export --agent antigravity --session <session-id> --format md   --output .\exports\full.md
node dist/cli.js export --agent antigravity --session <session-id> --format html --output .\exports\full.html
node dist/cli.js export --agent antigravity --session <session-id> --format pdf  --output .\exports\full.pdf
node dist/cli.js export --agent antigravity --session <session-id> --format png  --output .\exports\full.png

# Export selected turns or models
node dist/cli.js export --agent antigravity --session <session-id> --turn 1 --format png --output .\exports\t1.png
node dist/cli.js export --agent antigravity --session <session-id> --turn 2-4,last --format html --output .\exports\slice.html
node dist/cli.js export --agent antigravity --session <session-id> --model neon --format md --output .\exports\neon.md

# Common options: expand reasoning/tools, embed local images, use pandoc PDF, turn off redaction
node dist/cli.js export --agent antigravity --session <session-id> --format html --expand-reasoning --expand-tools --embed-media --output .\exports\full-expanded.html
node dist/cli.js export --agent antigravity --session <session-id> --format pdf --pdf-engine pandoc --output .\exports\full-pandoc.pdf
node dist/cli.js export --agent antigravity --session <session-id> --format md --no-redact --output .\exports\raw.md

# Inspect directories and event keys only (no message content)
node dist/cli.js probe
```

Environment overrides:

| Variable | Default |
| :--- | :--- |
| `ANTIGRAVITY_DIR` / `AGY_DATA_DIR` | `~/.gemini/antigravity` |
| `CODEX_HOME` | `~/.codex` |
| `CLAUDE_CONFIG_DIR` / `CLAUDE_CODE_DIR` | `~/.claude` |
| `DSH_HOME` | `~/.dsh` |
| `MACE_BROWSER_PATH` | Auto-detected Chrome / Edge / Chromium |

## Known limits

- **Some older Antigravity transcripts omit earlier steps**: A few `transcript_full.jsonl` files start after `step_index: 0` because earlier steps live only as binary protobuf records in `conversations/*.db`. The exporter keeps the readable JSONL and emits a warning rather than reverse-engineering protobuf internals.
- **Session folders without transcripts**: `probe` lists `brain/` subdirectories missing `transcript_full.jsonl` / `transcript.jsonl` along with the count of `conversations/*.db` files.
- **Attachments**: Without `--embed-media`, exports show only the filename (not your full disk path). With `--embed-media`, only local `png`, `jpg`, `webp`, and `gif` files up to 10 MB are inlined; non-images (`.pdf`, `.docx`, `.xlsx`), missing files, and oversized images are called out in `warnings`.
- **Tall screenshots split into parts**: PNG exports taller than 12,000 px are sliced along message card boundaries into `*-part1.png`, `*-part2.png`, and so on so text is not cut in half.
- **PDF engines**: Playwright + your local Chrome/Edge/Chromium is the default and matches the HTML layout. `--pdf-engine pandoc` requires `pandoc` and a PDF backend (such as xelatex, weasyprint, or wkhtmltopdf).
- **Math**: `$...$`, `$$...$$`, `\(...\)`, and `\[...\]` are protected from Markdown formatting mangling and shown verbatim in monospace. KaTeX is not bundled.
- **Redaction covers text patterns only**: Built-in regex rules mask common API keys, tokens, JWTs, PEM keys, and `KEY=value` secrets. They do not detect unlabeled private passwords or text inside embedded image pixels.

## Tests

```powershell
npm test
```

## Adding a new agent parser

Core exporters only depend on `UnifiedSession` in `src/types.ts`. To add another agent:

1. Create a parser in `src/parsers/` implementing `AgentParser` (`resolveBaseDirs`, `listSessions`, `parseSession`, `probe`).
2. Add it to `ALL_PARSERS` in `src/parsers/index.ts`.

Notes on tool pairing, multi-model switching, screenshot slicing, and HTML escaping are in [docs/antigravity-notes.md](./docs/antigravity-notes.md).

## Privacy and disclaimer

1. **Runs locally**: The CLI, plugins, MCP server, and floating launcher run strictly on your machine. Source session logs are opened read-only, with no telemetry or upload logic. Playwright aborts outbound network requests while rendering PDF and PNG files.
2. **No background data sharing**: The tool only writes files to paths you choose and returns tool output to the host client when you invoke it.
3. **Redaction has limits**: Built-in regex masking catches common credential formats, but local paths, `file:///` links, custom business secrets, and pixels inside `--embed-media` images may remain.
4. **Sharing is your responsibility**: After files are written locally, reviewing, encrypting, publishing, or sharing them is up to you. The project is provided "as is" without warranty for privacy leaks or account issues caused by sharing exported files.

## Feedback

Open an issue or PR on GitHub, or email `jiamu.xihu@gmail.com`.

## License

MIT
