# Changelog

## v0.9.0

- Added offline **Gemini Desktop** (`gemini`) parser (`src/parsers/gemini.ts`) supporting Google Takeout `MyActivity.json` / `MyActivity.html`, generic `{ sessionId, messages }` JSON, and saved `.md`/`.txt`/`.html` transcripts, with honest `probe` disclosure for cloud-only chat history (never touches encrypted cookies or auth files).
- Added the **Import / Paste** (`粘贴 / 导入`) tab to the Web UI and authenticated `POST /api/preview-pasted` & `POST /api/export-pasted` endpoints (10 MB cap) with clipboard read, local file upload, live turn preview, turn slicing, default secret redaction, and MD/HTML/PDF/PNG export.
- Extended floating desktop icon docking and auto-exit modes to `always | codex | gemini | both` on Windows (`Gemini.exe`) and macOS (`Gemini.app`), plus `Gemini Desktop` as a default agent that opens directly on `?agent=gemini&tab=import`.
- Isolated existing test suites from host `GEMINI_EXPORT_DIR` and added `test/v0.9-gemini-desktop.test.mjs`.

## v0.8.0

- Replaced OS-boot auto-start with **Launch with Codex** (`bindCodex: true` by default): the Codex plugin sets `MACE_HOST=codex`, `src/mcp-server.ts` auto-launches the floating icon single-instance safe (`--codex-bound`), and the icon exits cleanly ~15s after Codex closes.
- Fixed the floating icon disappearing after long standby/sleep on Windows by switching WPF to `RenderMode.SoftwareOnly`, adding Win32 `SetWindowPos(HWND_TOPMOST)` heartbeats, guarding `Clamp-WindowPosition` against collapsed sleep work areas, refreshing `NotifyIcon` on resume/unlock/display changes, and logging errors to `~/.mace/float.log`.
- Preserved manually dragged `(x, y)` coordinates in **Follow Codex Window** mode on both Windows and macOS.
- Added matching sleep/wake/screen-change recovery and single-instance check to `floating/macos/ChatExporterFloat.swift`.

## v0.7.0

- Added Liquid Glass styling to the Web UI and floating desktop icons (native macOS `NSVisualEffectView` behind-window blur and Windows WPF translucent Fresnel rim/sheen).
- Added the soft **Gemini Mist** default palette and lowered saturation across the other 6 presets.
- Added a Gradient / Solid toggle and custom color pickers (HTML color inputs, Windows `ColorDialog`, macOS `NSColorPanel`).
- Added Chinese / English UI switching across the export panel, floating icon menus, and system tray/menu bar.
- Added `README.en.md` linked from `README.md`.

## v0.6.0

- Added one-click native floating desktop icons for Windows (WPF + tray + hidden VBS launcher) and macOS (Swift `NSPanel` + `NSStatusBar` `.app`), plus `scripts/install-floating.mjs`.
- Added `/api/prefs` persistence (`~/.mace/launcher-prefs.json`), standalone Chromium `--app=` window launching, and `--ready-json` startup handshake.
- Resolved OneDrive-redirected Windows Desktop paths dynamically when creating shortcuts and default export folders.

## v0.5.0

- Added the local `127.0.0.1` Web UI (`src/web-ui.ts` and `mace ui`) with CSRF token, `Host`/`Origin` checks, and strict CSP.
- Added the portable `codex-plugin/` bundle, `.agents/plugins/marketplace.json`, `scripts/install-codex-plugin.mjs`, MCP tool annotations, and Codex CLI `/statusline` entrypoint.
- Verified against Codex `0.180.0-alpha.5.1` (fixed `\\?\` path deduplication and internal `world_state`/`token_usage_record`/injected preamble filtering).

## v0.4.0

- Added the interactive **Chat Exporter** MCP App UI (`src/app/main.ts`, bundled into single-file `dist/app.html`) for Antigravity sidebar and side pane entrypoints.

## v0.3.0

- Added the stdio MCP server (`open_exporter`, `list_sessions`, `list_turns`, `export_session`, `probe_agents`), Antigravity plugin files, and `skills/export-chat/SKILL.md`.
- Added opt-in `--embed-media` image inlining (`<= 10 MB`) with explicit warnings for non-image, missing, or oversized attachments.

## v0.2.0

- Added offline XSS-safe HTML export, Playwright/Pandoc PDF export, boundary-aware PNG auto-slicing (`12,000px` max height), deep idempotent secret redaction, and time/query/workspace/role/model filters.

## v0.1.0

- Initial CLI (`list-sessions`, `list-turns`, `export`, `probe`), unified intermediate session model, Markdown export, and Tier 1 parsers for Antigravity, Codex, Claude Code, and DSH.
