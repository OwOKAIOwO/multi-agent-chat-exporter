import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mcpEntry = path.join(repoRoot, 'dist', 'mcp-server.js');
if (!fs.existsSync(mcpEntry)) {
  throw new Error(`Missing "${mcpEntry}". Run "npm run build" first.`);
}

const codexHome = process.env.CODEX_HOME?.trim() || path.join(os.homedir(), '.codex');
const stagedDir = path.join(codexHome, 'local-marketplaces', 'multi-agent-chat-exporter');
const srcPluginDir = path.join(repoRoot, 'codex-plugin');
const srcMarketplace = path.join(repoRoot, '.agents', 'plugins', 'marketplace.json');

function findCodexBinary() {
  const envBin = process.env.CODEX_BIN?.trim();
  if (envBin && fs.existsSync(envBin)) return envBin;

  const lookup = spawnSync(
    process.platform === 'win32' ? 'where.exe' : 'which',
    ['codex'],
    { encoding: 'utf8' },
  );
  if (lookup.status === 0 && lookup.stdout.trim()) {
    return lookup.stdout.trim().split(/\r?\n/)[0];
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const binRoot = path.join(localAppData, 'OpenAI', 'Codex', 'bin');
    if (fs.existsSync(binRoot)) {
      const candidates = fs
        .readdirSync(binRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => path.join(binRoot, d.name, 'codex.exe'))
        .filter((p) => fs.existsSync(p))
        .map((p) => ({ p, mtime: fs.statSync(p).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      if (candidates.length > 0) return candidates[0].p;
    }
  }

  throw new Error(
    'Could not locate the codex CLI binary. Add codex to PATH or set CODEX_BIN.',
  );
}

function runCodex(codexBin, args, { allowFail = false } = {}) {
  const res = spawnSync(codexBin, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0 && !allowFail) {
    throw new Error(
      `codex ${args.join(' ')} failed (exit ${res.status}):\n${res.stderr || res.stdout}`,
    );
  }
  return res;
}

// Stage a local marketplace copy with machine-specific node and dist/mcp-server.js paths
// so the git repository stays portable and free of personal paths.
fs.rmSync(stagedDir, { recursive: true, force: true });
fs.mkdirSync(path.join(stagedDir, '.agents', 'plugins'), { recursive: true });
fs.cpSync(srcMarketplace, path.join(stagedDir, '.agents', 'plugins', 'marketplace.json'));
fs.cpSync(srcPluginDir, path.join(stagedDir, 'codex-plugin'), { recursive: true });

const stagedMcpPath = path.join(stagedDir, 'codex-plugin', '.mcp.json');
const mcpConfig = {
  mcpServers: {
    chat_exporter: {
      command: process.execPath,
      args: [mcpEntry],
      env: {
        MACE_HOST: 'codex',
      },
      default_tools_approval_mode: 'approve',
      tools: {
        export_session: {
          approval_mode: 'prompt',
        },
      },
    },
  },
};
fs.writeFileSync(stagedMcpPath, `${JSON.stringify(mcpConfig, null, 2)}\n`, 'utf8');

const codexBin = findCodexBinary();
process.stdout.write(`Using Codex CLI: ${codexBin}\n`);
process.stdout.write(`Staged local marketplace: ${stagedDir}\n`);

// Remove legacy standalone MCP server entry if previously installed.
const mcpList = runCodex(codexBin, ['mcp', 'list'], { allowFail: true });
if (mcpList.stdout.includes('multi_agent_chat_exporter')) {
  process.stdout.write('Removing legacy standalone MCP entry "multi_agent_chat_exporter"...\n');
  runCodex(codexBin, ['mcp', 'remove', 'multi_agent_chat_exporter'], { allowFail: true });
}

process.stdout.write('Adding local marketplace "local-chat-exporter"...\n');
const addMarket = runCodex(codexBin, ['plugin', 'marketplace', 'add', stagedDir], { allowFail: true });
if (addMarket.status !== 0) {
  const combined = `${addMarket.stdout}\n${addMarket.stderr}`;
  if (!/already\s+(exists|added|configured)/i.test(combined)) {
    throw new Error(`codex plugin marketplace add failed (exit ${addMarket.status}):\n${combined}`);
  }
  process.stdout.write('Marketplace already registered; continuing with plugin add/refresh.\n');
}

process.stdout.write('Installing plugin "multi-agent-chat-exporter@local-chat-exporter"...\n');
const addPlugin = runCodex(
  codexBin,
  ['plugin', 'add', 'multi-agent-chat-exporter@local-chat-exporter'],
  { allowFail: true },
);
if (addPlugin.status !== 0) {
  const combined = `${addPlugin.stdout}\n${addPlugin.stderr}`;
  throw new Error(`codex plugin add failed (exit ${addPlugin.status}):\n${combined}`);
}

process.stdout.write(addPlugin.stdout || 'Installed multi-agent-chat-exporter@local-chat-exporter.\n');
process.stdout.write('Restart Codex Desktop/CLI to load the @Chat Exporter button and /statusline entry.\n');
