#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/OwOKAIOwO/multi-agent-chat-exporter.git"
INSTALL_DIR="${MACE_INSTALL_DIR:-$HOME/multi-agent-chat-exporter}"

WANT_CODEX=0
WANT_FLOAT=0
CLI_ONLY=0
EXPLICIT=0

for arg in "$@"; do
  case "$arg" in
    --codex) WANT_CODEX=1; EXPLICIT=1 ;;
    --float) WANT_FLOAT=1; EXPLICIT=1 ;;
    --cli-only) CLI_ONLY=1; EXPLICIT=1 ;;
    -h|--help)
      echo "Usage: install.sh [--codex] [--float] [--cli-only]"
      echo "Env:   MACE_INSTALL_DIR (default: \$HOME/multi-agent-chat-exporter)"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

command -v git >/dev/null 2>&1 || { echo "Error: git is required." >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "Error: Node.js >= 22.15.0 is required." >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "Error: npm is required." >&2; exit 1; }

node -e '
  const [maj, min] = process.versions.node.split(".").map(Number);
  if (maj < 22 || (maj === 22 && min < 15)) {
    console.error(`Error: Node.js >= 22.15.0 is required (found ${process.versions.node}).`);
    process.exit(1);
  }
'

if [ -d "$INSTALL_DIR/.git" ]; then
  echo "Updating $INSTALL_DIR..."
  git -C "$INSTALL_DIR" pull --ff-only
elif [ -e "$INSTALL_DIR" ]; then
  echo "Error: $INSTALL_DIR already exists and is not a git repo. Set MACE_INSTALL_DIR to another path." >&2
  exit 1
else
  echo "Cloning $REPO_URL into $INSTALL_DIR..."
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"
npm install
npm run build

if [ "$CLI_ONLY" -eq 1 ]; then
  echo "Done. Run CLI with: node \"$INSTALL_DIR/dist/cli.js\" --help"
  exit 0
fi

if [ "$EXPLICIT" -eq 0 ]; then
  if [ "$(uname -s)" = "Darwin" ]; then
    WANT_FLOAT=1
  fi
  if command -v codex >/dev/null 2>&1 || [ -d "/Applications/Codex.app" ]; then
    WANT_CODEX=1
  fi
fi

if [ "$WANT_CODEX" -eq 1 ]; then
  npm run install:codex
fi

if [ "$WANT_FLOAT" -eq 1 ]; then
  npm run install:float
fi

echo "Installed to $INSTALL_DIR"
echo "CLI: node \"$INSTALL_DIR/dist/cli.js\" --help"
echo "UI:  npm --prefix \"$INSTALL_DIR\" run ui"
