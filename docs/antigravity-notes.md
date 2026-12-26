# Antigravity Parsing Notes & Reusable Playbook

This note captures real-world findings from local read-only forensic probes against `~/.gemini/antigravity` so future parsers (Codex, Claude Code, DSH, Tier 2 agents) can reuse the same patterns without hitting the same bugs.

## 1. Storage Layout & Caveats
- **Primary readable transcript**: `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript_full.jsonl` (fallback `transcript.jsonl`).
- **Session metadata index**: `~/.gemini/antigravity/conversation_summaries.db` (SQLite, opened strictly `{ readOnly: true }`). `workspace_uris` is a JSON-encoded string array and should be normalized for display. Note that the summary table may contain fewer rows than `brain/*` directories (for example, older or non-indexed sessions or `tempmedia*` folders).
- **Binary full history**: `~/.gemini/antigravity/conversations/*.db` is a standard SQLite container holding protobuf blobs (`steps.step_payload`, `gen_metadata.data`, etc.).
- **Partial JSONL transcripts**: Real transcripts can start at `step_index > 0` (observed `step_index: 302`). Always emit a non-fatal warning when `firstStepIndex > 0` instead of pretending the chat starts from turn 1.
- **Attachments**: `USER_INPUT.media` is an array of `{ mime_type, uri }` objects.

## 2. Verified Event Structure & Pairing Rules
- Observed event types and sources:
  - `USER_INPUT` (`USER_EXPLICIT`)
  - `PLANNER_RESPONSE` (`MODEL`): may carry `content`, `thinking`, `tool_calls: [{ name, args }]`, `model`, token counts, and `error`.
  - `GENERIC` (`MODEL`): positional tool result following `PLANNER_RESPONSE.tool_calls` (NO `tool_call_id` field!). Optional `exit_code` and `error`.
  - `SYSTEM_MESSAGE` (`SYSTEM`)
  - `ERROR_MESSAGE` (`SYSTEM`)
- **Critical pairing rule**:
  - Push each `PLANNER_RESPONSE.tool_calls` entry into a FIFO `pendingToolCalls` queue.
  - When a `GENERIC` record arrives, shift from `pendingToolCalls` and attach `output` (plus `isError` if `exit_code !== 0` or `error !== undefined`).
  - **Pair BEFORE filtering internal UI tools** (`update_steps`, `update_focus`), otherwise queue alignment shifts and tool outputs land on the wrong call!
  - Clear `pendingToolCalls` on `USER_INPUT`.

## 3. Why Pairing + Collapsing Matters
Before pairing and collapsing, a real 16-turn session (`349` JSONL lines) expanded to **282 standalone messages / 583 KB HTML / 184,444px scroll height**, causing Playwright `page.screenshot({ fullPage: true })` to hit the 30s timeout.

Fixes applied in shared core (reusable by every Agent):
1. Pair tool outputs onto their parent `toolCall` objects.
2. Hide noisy internal UI progress tool calls (`update_steps`, `update_focus`) unless `--include-internal`.
3. Default HTML/PDF/PNG/Markdown exports to **collapsed** reasoning and tool call cards (`<details>`), with `--expand-reasoning` / `--expand-tools` opt-in.
4. Auto-slice tall PNG exports (`maxSliceHeight = 12000px`) snapped to `.msg` card boundaries (`*-part1.png`, `*-part2.png`, ...).

## 4. Flexible Selection Model (Shared Across All Agents)
- `list-sessions` tracks `turnCount` and distinct `models` per session and supports `--model <pattern>`.
- `list-turns` lists every turn (`1..N`) with timestamp, message count, active model(s), and short prompt preview.
- `export` supports:
  - Full conversation (default)
  - Specific turn(s): `--turn 1`, `--turn last`, `--turn -1`, `--turn 2-4`, `--turn 1,3,5-7`
  - Model slice: `--model neon` (keeps the triggering `user` message + matching `assistant` steps and trailing standalone `tool` outputs, handling mid-conversation model handoffs like Plan → Execute cleanly)

## 5. Markdown Output Fidelity Checklist
Real agent outputs commonly use:
- GFM tables
- Horizontal rules (`---`)
- `file:///` links (in addition to `https://` / `http://`)
- LaTeX math (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) — protect before italic `*` parsing
- GitHub alerts (`> [!NOTE]`, etc.), task lists (`- [x]`), strikethrough (`~~text~~`)
- HTML escaping MUST happen before Markdown formatting (never allow raw HTML passthrough or `javascript:` links).

## 6. Playbook for Next Agents
When hardening Codex, Claude Code, DSH, or Tier 2 agents:
1. Run a read-only forensic script summarizing `types`, `models`, `tool_calls`, `maxLen`, and `mdFeatures` (zero private text printed).
2. Confirm whether tool results carry IDs (`call_id` / `tool_use_id`) or require FIFO positional pairing like Antigravity.
3. Populate `models` and `turnCount` on `SessionSummary` and `meta.model` on assistant messages so `list-turns`, `--turn`, and `--model` work out of the box.
4. Run a real-world stress export across all 4 formats (`md`, `html`, `pdf`, `png`) on the longest local session to confirm PNG slicing stays fast and clean.
