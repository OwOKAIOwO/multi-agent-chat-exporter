---
name: export-chat
description: >-
  Export local coding agent chat histories (Antigravity, Codex, Claude Code, DSH, Gemini Desktop) offline
  to Markdown, HTML, PDF, or PNG screenshots with secret redaction, turn selection, and model
  filtering. Use when the user asks to list, inspect turns of, probe, or export a local agent conversation.
---

# Export Local Agent Chats (`multi-agent-chat-exporter`)

This workflow uses the `multi-agent-chat-exporter` MCP tools (all local, offline, and read-only on source files).

## Steps

0. **Interactive panel option**:
   If the user asks for a visual button/panel to pick scope and format interactively, call `open_exporter` (opens the **Chat Exporter** MCP App in Antigravity, or returns a local `127.0.0.1` Web UI link in Codex; pass `openBrowser: true` to launch the browser directly). In Codex CLI/Desktop, users can also select **Chat Exporter** in `/statusline` for a persistent footer link.

1. **Discover sessions (if session ID is unknown)**:
   Call `list_sessions` with optional `agent`, `model`, `since`, `until`, `query`, `workspace`, and `limit`.
   Note: session titles returned by MCP are already redacted.

2. **Inspect turns (when the user wants a single turn or multi-model slice)**:
   Call `list_turns` with `agent` and `session` to get turn numbers (`1..N`), timestamps, active models, and short previews.

3. **Export the conversation**:
   Call `export_session` with:
   - `agent`: `antigravity` | `codex` | `claude-code` | `dsh` | `gemini`
   - `session`: session ID or unique prefix
   - `format`: `md` | `html` | `pdf` | `png`
   - `outputPath`: required for `pdf`/`png`; strongly recommended for multi-turn `md`/`html` (inline text caps at 80,000 chars)
   - `turn`: optional slice (`"1"`, `"last"`, `"2-4"`, `"1,3,5-7"`)
   - `model`: optional substring filter (keeps triggering user prompt + matching model responses)
   - `redact`: keep `true` (default) unless the user explicitly asks to disable it
   - `embedMedia`: set `true` only when the user asks to inline local images into HTML/PDF/PNG
   - `expandReasoning` / `expandTools`: leave `false` by default for compact exports unless requested

4. **Always report status and limitations**:
   From the JSON receipt, report:
   - Written output file path(s) (including all sliced PNG part paths if `screenshot.sliced === true`)
   - Message count, active models, and redaction count
   - **Every entry in `warnings`** (for example, partial `step_index > 0` transcripts, or non-image / missing / oversized attachments that could not be embedded)

5. **Gemini Desktop note**:
   Gemini Desktop keeps chat history in the Google cloud (no readable local transcript DB). Users can export via Google Takeout (`MyActivity.json` / `MyActivity.html`, set `GEMINI_EXPORT_DIR` or place under `~/Downloads/Takeout`), or use the **Import / Paste** tab in the Web UI (`open_exporter`).

6. **Diagnose storage issues**:
   If no sessions are found or formats look unfamiliar, call `probe_agents` (structural metadata only, no message content).
