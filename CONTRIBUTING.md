# Contributing

Thanks for helping improve `multi-agent-chat-exporter`.

## Requirements

- Node.js `>= 22.15.0` (needed for built-in `zlib.zstdDecompressSync` and `node:sqlite`)
- Chrome, Edge, or Chromium installed locally if you run PDF/PNG export or screenshot generation

## Local setup and tests

```bash
npm install
npm run build
npm test
```

All changes should keep `npm test` passing across every suite.

## Adding a new agent parser

Core exporters only read the normalized `UnifiedSession` model in `src/types.ts`.

1. Add a new file under `src/parsers/` implementing `AgentParser` (`resolveBaseDirs`, `listSessions`, `parseSession`, `probe`).
2. Register the parser in `ALL_PARSERS` inside `src/parsers/index.ts`.
3. Add a unit test under `test/` using synthetic fixtures only.

Keep all source file reads strictly read-only. Never write to or lock an agent's live session directory or database.

## Regenerating README screenshots

Screenshots in `docs/images/` are generated from synthetic temp data:

```bash
npm run build
node scripts/capture-screenshots.mjs
```

Always inspect generated screenshots before committing to make sure no local paths, usernames, or real session text appear.

## Privacy rules for pull requests

- Use synthetic fixtures in tests and screenshots.
- Avoid literal secret strings that trigger scanners (build fake test tokens at runtime when testing redaction).
- Do not commit personal file paths, real session IDs, or private chat logs.
