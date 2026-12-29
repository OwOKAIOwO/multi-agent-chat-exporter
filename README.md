<div align="center">

<img src="./assets/exporter.svg" width="64" height="64" alt="multi-agent-chat-exporter logo">

# multi-agent-chat-exporter

离线、只读地把本机编码助手的聊天记录导出为 **Markdown / HTML / PDF / PNG 长图**

简体中文 | [English](./README.en.md)

[![CI](https://github.com/OwOKAIOwO/multi-agent-chat-exporter/actions/workflows/ci.yml/badge.svg)](https://github.com/OwOKAIOwO/multi-agent-chat-exporter/actions/workflows/ci.yml)
[![Release](https://img.shields.io/badge/version-v0.9.0-627fe0?style=flat-square)](./CHANGELOG.md)
[![Node](https://img.shields.io/badge/node-%3E%3D22.15.0-3c873a?style=flat-square)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-5c657d?style=flat-square)](#快速开始)
[![License: MIT](https://img.shields.io/badge/license-MIT-b08344?style=flat-square)](./LICENSE)

[核心特性](#核心特性) · [界面预览](#界面与导出效果) · [支持矩阵](#支持矩阵) · [快速开始](#快速开始) · [架构一览](#架构一览) · [已知限制](#已知限制) · [隐私声明](#隐私与免责声明)

</div>

<p align="center">
  <img src="./docs/images/ui-gemini-zh.png" width="900" alt="Chat Exporter 中文导出面板（Gemini 雾紫蓝液态玻璃主题）">
</p>

## 核心特性

- **纯本地离线、全程只读**：直接读取本机历史记录文件，不改原会话，没有遥测和上传逻辑；Playwright 渲染 PDF/PNG 时主动拦截所有网络请求。
- **自由选范围**：支持整段导出、按轮次勾选（如 `1`、`2-4,last`）或按模型筛选，多模型切换对话会自动保留触发该回答的用户提问。
- **四种输出格式**：默认 Markdown，外加离线安全的 HTML、PDF（默认 Playwright 复用本机 Chrome/Edge/Chromium，也可选 Pandoc）和按消息边界自动切分的长 PNG。
- **默认脱敏**：导出和列表标题默认用正则掩码常见的 API Key、token、JWT、PEM 私钥和 `KEY=value` 密钥，支持 `--redact-pattern` 追加规则或 `--no-redact` 关闭。
- **三种使用方式**：Windows/macOS 一键悬浮图标（点一下弹出独立应用窗口，不用打字）、Antigravity / Codex 插件，以及独立 CLI。

## 界面与导出效果

### 液态玻璃悬浮球与 7 套柔和预设

支持 **Gemini 雾紫蓝**（默认）和其他 6 套低饱和预设，纯色 / 渐变切换，以及自定义颜色取色器（导出窗口、Windows 系统 `ColorDialog`、macOS `NSColorPanel` 双向同步）：

<p align="center">
  <img src="./docs/images/themes-and-orb.png" width="900" alt="液态玻璃悬浮球与多套主题预览">
</p>

### 导出的离线 HTML 预览

默认折叠思考链和工具调用卡片，保留 GFM 表格、代码块、模型标签和脱敏提示，不依赖外部字体或 CDN：

<p align="center">
  <img src="./docs/images/exported-html-preview.png" width="880" alt="导出的离线 HTML 示例（使用合成测试数据）">
</p>

## 支持矩阵

| 助手 | 状态 | 说明 |
| :--- | :--- | :--- |
| Antigravity | 已跑通 | 在本机 6 个真实会话上验证过列表、轮次筛选、模型筛选和四种格式导出 |
| Codex | 已跑通 | 已在本机 Codex `0.180.0-alpha.5.1` 真实环境验证插件安装、无审批阻塞调用、`open_exporter` 本地 Web UI 及四种格式导出 |
| Gemini Desktop | 已适配 | 云端存储，不读取加密 Cookies/auth；支持悬浮球跟随/绑定 `Gemini.exe`/`Gemini.app`、Web UI「粘贴 / 导入」一键导出，以及离线解析 Google Takeout（`MyActivity.json` / `MyActivity.html`） |
| Claude Code | 基础解析已完成 | 按公开 JSONL 格式写了解析器和单元测试，还没在真实安装环境核对 |
| DSH (DeepSeek Harness) | 基础解析已完成 | 已验证能解压本机 Zstd 压缩的 `v4` 种子日志，多轮真实对话样本待核对 |
| Cline / OpenCode / Kilo Code / Cursor Agent | 规划中 | 后续慢慢接，计划标为 experimental |

其他助手会等有真实样本后陆续校准（Codex 已完成真实环境适配，DSH 预计 12.30 日前完成）。你在装有对应助手的电脑上跑一次 `mace probe`（只打印字段结构，不打印聊天内容），就能看出格式对不对。

## 快速开始

环境要求：**Node.js >= 22.15.0**（读取 DSH `.zstd` 压缩日志和 Antigravity `conversation_summaries.db` 需要内置的 `zlib.zstdDecompressSync` 和 `node:sqlite`）。

### 一行安装（自动拉取到 `~/multi-agent-chat-exporter`）

建议先打开脚本内容确认后再执行，也可通过 `MACE_INSTALL_DIR` 自定义目录：

```bash
# macOS / Linux（默认安装悬浮图标 + 检测到的 Codex 插件）
curl -fsSL https://raw.githubusercontent.com/OwOKAIOwO/multi-agent-chat-exporter/main/install.sh | bash
```

```powershell
# Windows PowerShell（默认安装悬浮图标 + 检测到的 Codex 插件）
irm https://raw.githubusercontent.com/OwOKAIOwO/multi-agent-chat-exporter/main/install.ps1 | iex
```

手动安装：

```powershell
git clone https://github.com/OwOKAIOwO/multi-agent-chat-exporter.git
cd multi-agent-chat-exporter
npm install
npm run build
```

<details>
<summary>关键插件清单与安装脚本路径（供开发者或其他 AI 助手直接定位）</summary>

| 路径 | 用途 |
| :--- | :--- |
| `plugin.json` / `mcp_config.json` / `skills/export-chat/SKILL.md` | Antigravity 插件清单、MCP 配置与 Skill |
| `codex-plugin/.codex-plugin/plugin.json` / `codex-plugin/.mcp.json` | Codex 插件清单与 MCP 配置（含 `MACE_HOST=codex`） |
| `.agents/plugins/marketplace.json` | Codex 本地 marketplace 入口 |
| `scripts/install-codex-plugin.mjs` | 将 Codex 插件暂存到 `~/.codex/local-marketplaces/` 并注册 |
| `scripts/install-floating.mjs` | 生成 Windows 快捷方式 / 编译 macOS `Chat Exporter.app` |
| `install.sh` / `install.ps1` | 跨平台一行引导安装脚本 |

</details>

### 1. 一键悬浮图标（Windows + macOS，免输入）

Codex 桌面版没有开放侧边栏插件按钮接口，`/statusline` 也只在命令行版 Codex CLI 里生效。想**点一下就导出、完全不用打字**，装桌面悬浮图标：

```powershell
npm run install:float
```

- **Windows**：原生 WPF 悬浮图标 + 系统托盘图标，自动在真实桌面（含 OneDrive 重定向桌面）和开始菜单创建 **Chat Exporter 悬浮图标** 快捷方式，经隐藏 VBS 启动不弹黑框。使用 `SoftwareOnly` 软件渲染避免待机/休眠/锁屏后丢失图层消失，并在唤醒、解锁、分辨率变化后自动恢复置顶和托盘图标。
- **macOS**：原生 Swift AppKit 应用（`~/Applications/Chat Exporter.app`），用 `NSVisualEffectView` 做背后毛玻璃虚化，并在顶部菜单栏保留入口，同时监听唤醒和屏幕变化自动恢复显示；未装 Xcode Command Line Tools 时会自动回退为一键启动器并提示运行 `xcode-select --install`。（macOS 分支已完成代码与静态检查，尚未在真机 Mac 上编译运行。）

操作方式：
- **左键点一下**：在无标签栏、无地址栏的独立应用窗口（`--app=` 模式）打开导出界面。
- **按住拖动**：自由摆到屏幕或 Codex 窗口边上，自动记住位置（**跟随 Codex 窗口**模式下也会保留你拖过的位置）。
- **右键图标或托盘/菜单栏**：实时切换 **7 套柔和预设 / 自定义颜色**、**纯色 / 渐变**、**中英文**、**圆形悬浮球 / 胶囊文字按钮**、**始终悬浮 / 跟随 Codex / 跟随 Gemini / 同时跟随 Codex & Gemini**、**默认助手**（选 **Gemini Desktop** 或跟随 Gemini 时直接打开「粘贴 / 导入」页）、**跟随 Codex 自动启动**（装好 Codex 插件后打开 Codex 即自动拉起、关闭约 15 秒后自动退出），或**退出悬浮图标**（会顺带关掉它拉起的本地服务）。所有设置保存在 `~/.mace/launcher-prefs.json`，异常日志写入 `~/.mace/float.log`。

### 2. 在 Antigravity 里用（插件 / MCP App）

把 `plugin.json`、`mcp_config.json`、`README.md`、`README.en.md`、`assets/exporter.svg` 和 `skills/export-chat/SKILL.md` 复制到 `~/.gemini/config/plugins/multi-agent-chat-exporter/`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\multi-agent-chat-exporter\`），并将 `mcp_config.json` 指向本机 `node` 与 `dist/mcp-server.js`。独立 MCP 配置方式见 [docs/antigravity-integration.md](./docs/antigravity-integration.md)。

装好后可在 Antigravity **左侧栏** 或 **右侧边栏 `+` 菜单** 点开 **Chat Exporter**，也可以直接对话调用：`open_exporter`、`list_sessions`、`list_turns`、`export_session`、`probe_agents`、`chat_exporter_statusline`（供 Codex CLI 使用）。

### 3. 在 Codex 里用（插件 + CLI `/statusline`）

仓库自带可移植的 `codex-plugin/`（不含个人路径）：

```powershell
npm run install:codex
```

脚本会生成本地 marketplace（`~/.codex/local-marketplaces/multi-agent-chat-exporter`）并安装 `multi-agent-chat-exporter@local-chat-exporter`，自动清理旧的独立 `multi_agent_chat_exporter` MCP 配置。重启 Codex 后可用：
- **输入框 `@Chat Exporter` 菜单**：只读工具默认放行，写文件的 `export_session` 仍会弹确认。
- **`/statusline` 页脚链接（仅 Codex CLI，桌面版不支持）**：输入 `/statusline` 选 **Chat Exporter**，底部会显示可点击的 **Export Chat** 链接，自动预选当前会话 ID。

### 4. 命令行 CLI

```powershell
# 启动独立本地 Web UI（只绑定 127.0.0.1，带随机 CSRF 令牌）
npm run ui
node dist/cli.js ui --agent codex --theme gemini --fill gradient --lang zh --app

# 列出所有会话 / 查看单会话轮次
node dist/cli.js list-sessions --agent antigravity
node dist/cli.js list-turns --agent antigravity --session <session-id>

# 导出整段、指定轮次或指定模型
node dist/cli.js export --agent antigravity --session <session-id> --format pdf --output .\exports\full.pdf
node dist/cli.js export --agent antigravity --session <session-id> --turn 2-4,last --format html --output .\exports\slice.html
node dist/cli.js export --agent antigravity --session <session-id> --model neon --format md --output .\exports\neon.md

# 只探测目录和日志字段结构（不输出正文）
node dist/cli.js probe
```

<details>
<summary>展开更多 CLI 参数与环境变量</summary>

```powershell
# 四种格式整段导出
node dist/cli.js export --agent antigravity --session <session-id> --format md   --output .\exports\full.md
node dist/cli.js export --agent antigravity --session <session-id> --format html --output .\exports\full.html
node dist/cli.js export --agent antigravity --session <session-id> --format pdf  --output .\exports\full.pdf
node dist/cli.js export --agent antigravity --session <session-id> --format png  --output .\exports\full.png

# 常用开关：展开思考链/工具输出、内联本地图片、Pandoc 导 PDF、关闭脱敏
node dist/cli.js export --agent antigravity --session <session-id> --format html --expand-reasoning --expand-tools --embed-media --output .\exports\full-expanded.html
node dist/cli.js export --agent antigravity --session <session-id> --format pdf --pdf-engine pandoc --output .\exports\full-pandoc.pdf
node dist/cli.js export --agent antigravity --session <session-id> --format md --no-redact --output .\exports\raw.md
```

| 环境变量 | 默认目录 |
| :--- | :--- |
| `ANTIGRAVITY_DIR` / `AGY_DATA_DIR` | `~/.gemini/antigravity` |
| `CODEX_HOME` | `~/.codex` |
| `CLAUDE_CONFIG_DIR` / `CLAUDE_CODE_DIR` | `~/.claude` |
| `DSH_HOME` | `~/.dsh` |
| `GEMINI_EXPORT_DIR` | `~/.mace/gemini-exports`、`~/Downloads/Takeout/...` |
| `MACE_BROWSER_PATH` | 自动探测本机 Chrome / Edge / Chromium |

</details>

## 架构一览

```mermaid
flowchart LR
    subgraph Sources["本地只读会话源"]
        AGY["Antigravity (JSONL + SQLite)"]
        CDX["Codex (JSONL + state_*.sqlite)"]
        CC["Claude Code (JSONL)"]
        DSH["DSH (Zstd v4)"]
        GMN["Gemini Desktop (Takeout / 粘贴)"]
    end

    subgraph Core["统一中间层"]
        Parsers["AgentParser 解析层"]
        Model["UnifiedSession + 筛选 + 默认脱敏"]
    end

    subgraph Outputs["导出格式"]
        MD["Markdown"]
        HTML["离线 HTML"]
        PDF["PDF (Playwright / Pandoc)"]
        PNG["自动切分长 PNG"]
    end

    subgraph Entry["交互入口"]
        CLI["CLI (mace)"]
        MCP["MCP Server & App"]
        Float["悬浮图标 (WPF / Swift)"]
    end

    AGY & CDX & CC & DSH & GMN --> Parsers --> Model --> MD & HTML & PDF & PNG
    CLI & MCP & Float --> Model
```

## 已知限制

- **Gemini Desktop 聊天记录在云端**：本机客户端不落盘可读的聊天数据库（工具绝不读取加密 Cookies 或 `auth`）。请导出 Google Takeout（`MyActivity.json` / `MyActivity.html`）放到 `GEMINI_EXPORT_DIR` 或 `~/.mace/gemini-exports`，或者直接复制对话内容在 Web UI「粘贴 / 导入」标签页里一键导出。
- **部分 Antigravity 旧会话缺开头**：有些 `transcript_full.jsonl` 不是从 `step_index: 0` 开始记录，更早的步骤仅存于 `conversations/*.db` 的二进制 protobuf 中。当前不强行解码，导出时会给出警告。
- **缺失日志文件的目录**：`probe` 会列出缺失 `transcript_full.jsonl` / `transcript.jsonl` 的 `brain/` 子目录和 `conversations/*.db` 文件数量。
- **附件默认不嵌入**：不加 `--embed-media` 时仅显示文件名（不含本地绝对路径）。开启后仅内联 `<= 10 MB` 的 `png`、`jpg`、`webp`、`gif`；非图片、缺失或超限文件会在警告里写明原因。
- **超长截图自动切分**：单张 PNG 超过 `12,000 px` 会按消息边界切分为 `*-part1.png`、`*-part2.png`……避免截断文字或超时。
- **PDF 引擎**：默认复用本机 Chrome/Edge/Chromium；选 `--pdf-engine pandoc` 需自行安装 `pandoc` 和 PDF 后端（xelatex / weasyprint / wkhtmltopdf）。
- **数学公式**：HTML/PDF/PNG 会保护 `$...$`、`$$...$$`、`\(...\)`、`\[...\]` 不被 Markdown 破坏，当前按等宽原文展示，未打包 KaTeX。
- **脱敏范围有限**：正则仅覆盖常见密钥、token、JWT、PEM 私钥和 `KEY=value` 形式，不会识别无前缀口令或图片像素里的文字。

## 如何接入新助手与测试

核心导出逻辑只认 `src/types.ts` 里的 `UnifiedSession`：
1. 在 `src/parsers/` 新建实现 `AgentParser` 接口的解析器。
2. 在 `src/parsers/index.ts` 把它加入 `ALL_PARSERS`。
3. 运行 `npm test` 验证全部测试套件。

踩坑记录见 [docs/antigravity-notes.md](./docs/antigravity-notes.md)，贡献流程见 [CONTRIBUTING.md](./CONTRIBUTING.md)，更新日志见 [CHANGELOG.md](./CHANGELOG.md)。

## 隐私与免责声明

1. **纯本地运行**：CLI、插件、MCP Server 和悬浮图标都以本地程序形式运行在你自己的电脑上，只读本地会话文件，不包含任何上报、遥测或联网上传逻辑。Playwright 渲染 PDF/PNG 时主动拦截所有网络请求。
2. **不传播隐私数据**：除了你主动指定 `--output` 写入的导出文件，以及你在对话中主动调用 MCP 工具返回给宿主客户端的内容之外，程序自身不会对外传播数据。
3. **脱敏能力有限**：内置规则仅覆盖常见格式的密钥和 token，无法保证 100% 检出。正文里的本地路径、`file:///` 链接、自定义业务密钥以及开启 `--embed-media` 后嵌入的截图内容都不会被彻底擦除。
4. **分享风险自负**：文件导出到本地后，是否审查、加密、公开或分享以及由此带来的隐私与安全风险均由用户自行承担。本项目按“现状”提供。

## 反馈与建议

遇到问题、格式对不上，或者想提改进意见，可以在 GitHub 提 Issue / PR，也可以发邮件到 `jiamu.xihu@gmail.com`。

## License

MIT
