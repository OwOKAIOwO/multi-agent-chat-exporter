简体中文 | [English](./README.en.md)

# multi-agent-chat-exporter

把本机编码助手（Agent）的聊天记录离线导出来，变成方便存档和阅读的 Markdown、HTML、PDF 或 PNG 长图。

全程只读原始文件，不改原会话，也不联网上传任何内容。平时可以在命令行里用，也可以装成 Antigravity 插件，直接在对话里让它帮你导。

## 现在支持哪些助手

| 助手 | 状态 | 说明 |
| :--- | :--- | :--- |
| Antigravity | 已跑通 | 在本机 6 个真实会话上验证过列表、轮次筛选、模型筛选和四种格式导出 |
| Codex | 已跑通 | 已在本机 Codex `0.180.0-alpha.5.1` 真实环境验证插件安装、无审批阻塞调用、`open_exporter` 本地 Web UI 及四种格式导出 |
| Claude Code | 基础解析已完成 | 按公开 JSONL 格式写了解析器和单元测试，还没在真实安装环境核对 |
| DSH (DeepSeek Harness) | 基础解析已完成 | 已验证能解压本机 Zstd 压缩的 `v4` 种子日志，多轮真实对话样本待核对 |
| Cline / OpenCode / Kilo Code / Cursor Agent | 规划中 | 后续慢慢接，计划标为 experimental |

其他助手会等有真实样本后陆续校准（Codex 已完成真实环境适配，DSH 预计12.30日前完成）。你在装有对应助手的电脑上跑一次 `mace probe`（只打印字段结构，不打印聊天内容），就能看出格式对不对。

## 在 Antigravity 里直接用（插件方式）

这个项目已经带了 Antigravity 插件清单（`plugin.json`）、MCP 配置（`mcp_config.json`）和 Skill（`skills/export-chat/SKILL.md`）。

1. 先在本机编译：

```powershell
cd <path-to-repo>/multi-agent-chat-exporter
npm install
npm run build
```

2. 把 `plugin.json`、`mcp_config.json`、`README.md` 和 `skills/export-chat/SKILL.md` 放到 `~/.gemini/config/plugins/multi-agent-chat-exporter/`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\multi-agent-chat-exporter\`）。如果希望插件直接指向源码目录的 `dist/mcp-server.js`，把 `mcp_config.json` 里的路径改成你的 `node.exe` 和 `dist/mcp-server.js` 的绝对路径即可。

3. 如果不想装成插件，也可以只把 `dist/mcp-server.js` 配进 `~/.gemini/config/mcp_config.json`，详见 [docs/antigravity-integration.md](./docs/antigravity-integration.md)。

装好之后，你可以直接点开可视化面板，也可以在对话里喊它：

- **可视化导出按钮（MCP App 面板）**：装好插件后，可以在 Antigravity **左侧栏** 或 **右侧边栏 `+` 菜单** 里点开 **Chat Exporter**，也可以直接说“打开导出面板”。面板里能搜索/选择会话、选导出范围（整段对话 / 勾选轮次 / 按模型筛选）、选格式（MD / HTML / PDF / 长截图）、开关脱敏和图片内嵌，点一下 **导出** 就保存本地文件。
- **对话里直接说**：
  - “列出我最近的 Antigravity 对话和使用的模型”
  - “看看 `<session-id>` 有哪几轮对话，把第 1 轮导出成 PNG”
  - “把 `<session-id>` 里 `gemini-4-neon-high` 的回复导出成 Markdown 存到 `exports/neon.md`”

插件暴露了这些工具：`open_exporter`（打开交互面板或返回本地 `127.0.0.1` Web UI 链接）、`list_sessions`、`list_turns`、`export_session`、`probe_agents`，以及给 Codex 页脚用的 `chat_exporter_statusline`。导出默认开启脱敏，遇到读不了或缺少开头的内容会原样把 `warnings` 告诉你。

## 一键悬浮图标（Windows + macOS，免输入）

Codex 桌面版没有开放侧边栏插件按钮接口，`/statusline` 也只在命令行版 Codex CLI 里生效。想**点一下就导出、完全不用打字**，装这个桌面悬浮图标就行：

```powershell
cd <path-to-repo>/multi-agent-chat-exporter
npm install
npm run install:float
```

- **Windows**：用原生 WPF 做了一个透明发光悬浮图标，自动在真实桌面（包括 OneDrive 桌面）和开始菜单创建 **Chat Exporter 悬浮图标** 快捷方式，并通过隐藏 VBS 启动，不弹黑框。同时在右下角系统托盘保留图标。
- **macOS**：用原生 Swift（AppKit `NSPanel` + `NSStatusBar`）编成 `~/Applications/Chat Exporter.app`，顶部菜单栏也有入口；如果电脑还没装 Xcode Command Line Tools，会自动回退成一键启动器并提示运行 `xcode-select --install`（macOS 分支目前做了代码审查和结构校验，还没在真机 Mac 上实测）。

悬浮图标支持：
- **左键点一下**：自动在无标签栏、无地址栏的独立应用窗口（`--app=` 模式）里打开导出界面；关闭后点一下还能秒开。
- **按住拖动**：自由摆到屏幕或 Codex 窗口边上，自动记住位置。
- **右键切换自定义选项**（和导出窗口顶部实时同步，保存在 `~/.mace/launcher-prefs.json`）：
  - **液态玻璃质感**：macOS 用原生 `NSVisualEffectView` 做背后毛玻璃虚化，Windows 用半透明 Fresnel 高光边框、柔和镜面反光和轻阴影；默认改为低饱和的 **Gemini 雾紫蓝**
  - **7 套柔和预设 + 自定义调色盘**：Gemini 雾紫蓝（`gemini`）、静谧深空（`midnight`）、柔和白昼（`ivory`）、浅雾极光（`aurora`）、淡樱雾粉（`sakura`）、暖沙琥珀（`amber`）、柔雾终端（`terminal`），以及自定义颜色（Windows 调系统 `ColorDialog`、macOS 调 `NSColorPanel`、导出窗口自带取色器）
  - **纯色 / 渐变切换**：所有预设和自定义颜色都支持纯色和渐变两种填充
  - **中英文切换**：界面按钮、右键菜单、托盘菜单和文档都支持简体中文 / English
  - **2 种形态**：圆形悬浮球 / 带「导出 / Export」文字的胶囊按钮
  - **2 种显示方式**：始终悬浮 / 仅跟随 Codex 窗口
  - **默认助手**：Codex / Antigravity / 全部助手
  - **开机自动启动**开关，以及一键**退出悬浮图标**（会顺带关掉它拉起的本地服务，不留后台残留）

## 在 Codex 里直接用（插件 + CLI 页脚链接）

仓库里也自带了可移植的 `codex-plugin/` 和安装脚本（不写入任何个人路径）：

```powershell
cd <path-to-repo>/multi-agent-chat-exporter
npm install
npm run install:codex
```

脚本会编译项目，把包含当前机器 `node` 和 `dist/mcp-server.js` 路径的本地 marketplace 放到 `~/.codex/local-marketplaces/multi-agent-chat-exporter`，安装 `multi-agent-chat-exporter@local-chat-exporter`（如果以前装过旧的独立 `multi_agent_chat_exporter` MCP 配置，会自动清理）。装完重启 Codex Desktop / CLI 即可用：

- **输入框 `@Chat Exporter` 菜单**：只读工具默认自动放行，写入文件的 `export_session` 仍会弹确认。
- **`/statusline` 页脚常驻链接（仅 Codex CLI 生效，桌面版不支持）**：在命令行版 Codex 里输入 `/statusline` 选择 **Chat Exporter**，底部会出现 **`Export Chat`** 链接，打开后自动预选当前会话 ID。
- **独立网页界面（手动启动）**：`npm run ui`（或 `node dist/cli.js ui --agent codex --app`）。

## 命令行使用（CLI）

环境要求：**Node.js >= 22.15.0**（读取 DSH 的 `.zstd` 压缩日志和 Antigravity 的 `conversation_summaries.db` 需要内置的 `zlib.zstdDecompressSync` 和 `node:sqlite`）。

导出 PDF 和 PNG 默认复用本机已经安装的 Chrome、Edge 或 Chromium（不需要额外下载几百 MB 的浏览器）。找不到时可以设置环境变量 `MACE_BROWSER_PATH` 指向浏览器可执行文件。

```powershell
npm install
npm run build

# 启动独立本地 Web UI（只绑定 127.0.0.1，带随机令牌，不联网；加 --app 打开独立应用窗口）
npm run ui
node dist/cli.js ui --agent codex --theme aurora --app

# 列出所有会话（支持 --agent / --model / --since / --until / --query / --workspace / --limit / --json）
node dist/cli.js list-sessions --agent antigravity
node dist/cli.js list-sessions --agent antigravity --model neon

# 查看某个会话每一轮的编号、时间、模型和开头摘要
node dist/cli.js list-turns --agent antigravity --session <session-id>

# 整段导出成四种格式
node dist/cli.js export --agent antigravity --session <session-id> --format md   --output .\exports\full.md
node dist/cli.js export --agent antigravity --session <session-id> --format html --output .\exports\full.html
node dist/cli.js export --agent antigravity --session <session-id> --format pdf  --output .\exports\full.pdf
node dist/cli.js export --agent antigravity --session <session-id> --format png  --output .\exports\full.png

# 只导出某一轮、多轮、最后一轮，或者按模型筛选
node dist/cli.js export --agent antigravity --session <session-id> --turn 1 --format png --output .\exports\t1.png
node dist/cli.js export --agent antigravity --session <session-id> --turn 2-4,last --format html --output .\exports\slice.html
node dist/cli.js export --agent antigravity --session <session-id> --model neon --format md --output .\exports\neon.md

# 常用开关：展开思考链和工具输出、内联本地图片、用 pandoc 导 PDF、关闭脱敏
node dist/cli.js export --agent antigravity --session <session-id> --format html --expand-reasoning --expand-tools --embed-media --output .\exports\full-expanded.html
node dist/cli.js export --agent antigravity --session <session-id> --format pdf --pdf-engine pandoc --output .\exports\full-pandoc.pdf
node dist/cli.js export --agent antigravity --session <session-id> --format md --no-redact --output .\exports\raw.md

# 只探测目录和日志字段结构（不输出正文）
node dist/cli.js probe
```

如果想让 `export` 从自定义目录读取记录，可以设下面这些环境变量：

| 变量名 | 默认目录 |
| :--- | :--- |
| `ANTIGRAVITY_DIR` / `AGY_DATA_DIR` | `~/.gemini/antigravity` |
| `CODEX_HOME` | `~/.codex` |
| `CLAUDE_CONFIG_DIR` / `CLAUDE_CODE_DIR` | `~/.claude` |
| `DSH_HOME` | `~/.dsh` |
| `MACE_BROWSER_PATH` | 自动探测本机 Chrome / Edge / Chromium |

## 读不了或和原界面有差异的地方

下面这些限制提前说清楚，遇到时工具也会在输出里提示，不会悄悄吞掉：

- **部分 Antigravity 旧会话缺开头**：有些 `transcript_full.jsonl` 不是从第 `0` 步开始记的（比如本机有会话从 `step_index: 302` 和 `221` 开始）。更早的步骤只在 `conversations/*.db` 的二进制 protobuf 数据里，当前不强行解码，导出时会给出警告，避免软件一更新就坏。
- **没有日志文件的会话目录**：`probe` 会把缺失 `transcript_full.jsonl` / `transcript.jsonl` 的 `brain/` 子目录和 `conversations/*.db` 文件数量列出来。
- **附件不会默认塞进导出文件**：不加 `--embed-media` 时只显示文件名（不显示你电脑上的完整路径）。加上 `--embed-media` 后，也只会内联 10 MB 以内的本地图片（`png`、`jpg`、`webp`、`gif`）；像 `.pdf`、`.docx`、`.xlsx` 这类非图片文件、找不到路径的文件或超过 10 MB 的大图，都会在页面警告区和终端里写明原因。
- **超长聊天截图会自动切多张**：单张 PNG 超过 12000px 高容易让浏览器超时或截断，工具会按消息卡片底部边界自动切成 `*-part1.png`、`*-part2.png`……保证不拦腰截断文字。
- **PDF 引擎差异**：默认使用 Playwright + 本机 Chrome/Edge/Chromium 渲染，样式和 HTML 一致；选 `--pdf-engine pandoc` 需要你自己装好 `pandoc` 和 PDF 后端（如 xelatex、weasyprint、wkhtmltopdf）。
- **数学公式**：HTML/PDF/PNG 会保护 `$...$`、`$$...$$`、`\(...\)`、`\[...\]` 不被 markdown 符号搞乱，目前以等宽原文展示，没有打包 KaTeX 渲染库和字体。
- **脱敏只处理文本**：默认正则会掩码常见的 API Key、token、JWT、PEM 私钥和 `KEY=value` 密钥，不会识别无前缀的私有口令，也不会处理图片像素里的文字。

## 测试

```powershell
npm test
```

## 怎么接新的助手

核心导出逻辑不认识具体助手，只认 `src/types.ts` 里的 `UnifiedSession` 结构。接新助手只要两步：

1. 在 `src/parsers/` 下新建解析器，实现 `AgentParser` 接口（`resolveBaseDirs`、`listSessions`、`parseSession`、`probe`）。
2. 在 `src/parsers/index.ts` 里把它加进 `ALL_PARSERS`。

具体的踩坑记录（FIFO 工具配对、多模型切换、长图切分、HTML 转义顺序）都记在 [docs/antigravity-notes.md](./docs/antigravity-notes.md) 里。

## 隐私与免责声明

1. **纯本地运行**：本项目（包括 CLI 工具和 Antigravity 插件/MCP Server）以本地程序形式运行在你自己的电脑上。它只读你本地的会话文件，不包含任何数据上报、遥测、统计或联网上传逻辑。使用 Playwright 渲染 PDF 和截图时，程序会主动拦截所有网络请求。
2. **不传播隐私数据**：除了你主动指定 `--output` 写入的导出文件，以及你在对话中主动调用 MCP 工具返回给宿主客户端的内容之外，程序自身不存在读取并向外传播隐私信息的行为。
3. **脱敏能力有限**：内置脱敏规则仅覆盖常见格式的密钥、token 和密码，不能保证 100% 检出所有敏感信息。正文里的本地路径、`file:///` 链接、自定义业务密钥，以及开启 `--embed-media` 后嵌入的截图内容，都不会被彻底擦除。
4. **分享风险自负**：导出的 Markdown / HTML / PDF / PNG 文件保存在你本地后，是否审查、加密、公开、上传或分享，以及由此产生的任何隐私泄露、账号安全或合规风险，均由用户自行承担。本项目按“现状”提供，作者不对因分享导出文件或依赖脱敏结果造成的损失负责。

## 反馈与建议

遇到问题、格式对不上，或者想提改进意见，可以在 GitHub 提 Issue / PR，也可以发邮件到 `jiamu.xihu@gmail.com`。

## License

MIT
