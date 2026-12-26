# Antigravity Integration Guide (MCP Server + Skill)

`multi-agent-chat-exporter` runs **100% locally and offline**:

- Reads agent session files in **read-only** mode (never modifies original transcripts or SQLite DBs).
- Masks detected API keys, tokens, passwords, JWTs, and PEM private keys by default (`redact: true`).
- Blocks all outbound network traffic when Playwright renders HTML to PDF/PNG (`page.route('**/*', r => r.abort())`).
- Discloses partial/unreadable data transparently via `warnings` and `probe_agents` notes.

## 1. Build First

```powershell
cd C:\path\to\multi-agent-chat-exporter
npm run build
```

## 2. Configure as a Plugin (Recommended) or Standalone MCP Server

### Option A: Native Antigravity Plugin

Create `~/.gemini/config/plugins/multi-agent-chat-exporter/` (Windows: `%USERPROFILE%\.gemini\config\plugins\multi-agent-chat-exporter\`) containing:

- `plugin.json` (from repo root)
- `README.md` (from repo root)
- `skills/export-chat/SKILL.md` (from repo)
- `mcp_config.json` (pointing to your `node` executable and `dist/mcp-server.js`; the plugin loader auto-namespaces the server as `multi-agent-chat-exporter_chat_exporter`)

### Option B: Standalone MCP Server (`mcp_config.json`)

Edit your global Antigravity MCP config file:

- Windows: `%USERPROFILE%\.gemini\config\mcp_config.json`
- macOS / Linux: `~/.gemini/config/mcp_config.json`

Add the `multi-agent-chat-exporter` entry (merge into existing `mcpServers` without overwriting other servers):

### Windows Example

```json
{
  "mcpServers": {
    "multi-agent-chat-exporter": {
      "command": "node",
      "args": [
        "C:/path/to/multi-agent-chat-exporter/dist/mcp-server.js"
      ],
      "env": {
        "ANTIGRAVITY_DIR": "C:/Users/<your-name>/.gemini/antigravity"
      }
    }
  }
}
```

### macOS / Linux Example

```json
{
  "mcpServers": {
    "multi-agent-chat-exporter": {
      "command": "node",
      "args": [
        "/abs/path/to/multi-agent-chat-exporter/dist/mcp-server.js"
      ]
    }
  }
}
```

Optional `env` overrides supported by the MCP server:

- `ANTIGRAVITY_DIR` / `AGY_DATA_DIR` (default: `~/.gemini/antigravity`)
- `CODEX_HOME` (default: `~/.codex`)
- `CLAUDE_CONFIG_DIR` / `CLAUDE_CODE_DIR` (default: `~/.claude`)
- `DSH_HOME` (default: `~/.dsh`)
- `MACE_BROWSER_PATH` (optional Chrome/Edge/Chromium executable for PDF/PNG rendering)

After saving `mcp_config.json`, reload MCP servers via **Additional Options (...) > MCP Servers** in Antigravity.

## 3. Install the Skill (`export-chat`)

Copy `skills/export-chat/` to one of Antigravity's skill roots:

- Workspace-scoped: `<your-workspace>/.agents/skills/export-chat/SKILL.md`
- Global (or inside a custom plugin): `~/.gemini/antigravity/skills/export-chat/SKILL.md`

## 4. Exposed MCP Tools

| Tool | Purpose | Key Options |
| :--- | :--- | :--- |
| `open_exporter` | Open the interactive **Chat Exporter** panel (Antigravity sidebar/side pane) and return a local `127.0.0.1` Web UI link | `agent`, `session`, `limit`, `openBrowser` |
| `chat_exporter_statusline` | Codex `/statusline` entrypoint displaying a clickable **Export Chat** link to the local Web UI | _(none)_ |
| `list_sessions` | Discover sessions offline (titles redacted) | `agent`, `since`, `until`, `query`, `workspace`, `model`, `limit` |
| `list_turns` | List user turns (`1..N`) and active models | `agent`, `session` |
| `export_session` | Export full chat, turn slice, or model slice | `format` (`md`/`html`/`pdf`/`png`), `outputPath`, `turn`, `model`, `redact`, `embedMedia`, `expandReasoning`, `expandTools` |
| `probe_agents` | Check storage paths, formats, and unreadable/binary-only notices (no message text) | `agent` |

For Codex Desktop (and zero-typing use across Windows/macOS), run `npm run install:float` to install the native Liquid Glass floating icon (`floating/windows/` WPF orb + tray, `floating/macos/` Swift `NSVisualEffectView` + `NSPanel` + menu bar `.app`) backed by `mace ui --app`, with Gemini Mist default palette, muted presets, solid/gradient toggle, custom color picker, and English/Chinese UI switching. Note that `/statusline` only works in Codex CLI, not Codex Desktop. For Codex MCP plugin integration (`@Chat Exporter`), run `npm run install:codex`.

## 5. Natural-Language Examples

- *"List my recent Antigravity sessions that used `neon`."*
- *"Show the turns in session `<session-id>`, then export turn 1 as a PNG with reasoning expanded."*
- *"Export session `<session-id>` filtered to model `gemini-4-neon-high` as Markdown to `./exports/neon.md`."*
- *"Export session `demo-session-1` to HTML with `--embed-media` and tell me which attachments couldn't be embedded."*

## 6. Known Unreadable / Partial Data Cases

- **Partial Antigravity transcripts**: Some sessions start at `step_index > 0` because earlier steps exist only as binary protobuf blobs in `conversations/*.db`. The exporter keeps the readable JSONL and surfaces a warning instead of failing or hiding the gap.
- **Binary-only brain folders**: `probe_agents` lists any `brain/<id>` folder missing `transcript_full.jsonl` / `transcript.jsonl` and reports the count of `conversations/*.db` files.
- **Attachments (`--embed-media` / `embedMedia: true`)**: Only readable local images (`png`, `jpg`, `webp`, `gif`, `<= 10 MB`) are inlined as `data:` URIs. Non-image files (`.pdf`, `.docx`, `.xlsx`), missing paths, or oversized images are labeled with the exact reason and included in `warnings`.
- **LaTeX math**: Protected from italic/markdown mangling and displayed verbatim; offline KaTeX rendering is intentionally omitted to keep bundle size small.

## 7. Troubleshooting

- **Server fails to connect**: Confirm `node -v` is `>= 22.15.0` and `dist/mcp-server.js` exists (`npm run build`).
- **PDF/PNG fails to launch browser**: Set `MACE_BROWSER_PATH` in `env` inside `mcp_config.json` to Chrome/Edge/Chromium.
- **Huge inline export truncated**: Inline `md`/`html` responses are capped at 80,000 chars; pass `outputPath` to write the full file.

## 8. Privacy & Disclaimer

This tool and Antigravity plugin run purely as a local program on your machine: source session files are read-only, there is no telemetry or outbound upload, and Playwright aborts all network requests while rendering PDF/PNG files. Built-in redaction masks common API keys, tokens, passwords, and private keys, but cannot guarantee complete coverage (for example, local paths, `file:///` links, unlabeled secrets, or pixels inside `--embed-media` images). Any privacy or security risk from sharing or publishing exported files is solely the user's responsibility.
