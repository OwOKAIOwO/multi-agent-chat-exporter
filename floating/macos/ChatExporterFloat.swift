import Cocoa
import QuartzCore

struct ThemeSpec {
    let id: String
    let label: String
    let startHex: String
    let endHex: String
    let ringHex: String
    let glowHex: String
    let fgHex: String
}

let allThemes: [ThemeSpec] = [
    ThemeSpec(id: "midnight", label: "深空靛蓝", startHex: "#1E293B", endHex: "#0F172A", ringHex: "#818CF8", glowHex: "#6366F1", fgHex: "#EEF2FF"),
    ThemeSpec(id: "ivory", label: "纯净白昼", startHex: "#FFFFFF", endHex: "#ECEAE2", ringHex: "#CBD5E1", glowHex: "#64748B", fgHex: "#1E293B"),
    ThemeSpec(id: "aurora", label: "极光青", startHex: "#0F766E", endHex: "#062936", ringHex: "#5EEAD4", glowHex: "#14B8A6", fgHex: "#ECFEFF"),
    ThemeSpec(id: "sakura", label: "樱花粉", startHex: "#F472B6", endHex: "#BE185D", ringHex: "#FBCFE8", glowHex: "#EC4899", fgHex: "#FFF5F8"),
    ThemeSpec(id: "amber", label: "琥珀金", startHex: "#F59E0B", endHex: "#92400E", ringHex: "#FDE68A", glowHex: "#D97706", fgHex: "#FFFBEB"),
    ThemeSpec(id: "terminal", label: "黑客终端", startHex: "#065F46", endHex: "#04150E", ringHex: "#34D399", glowHex: "#10B981", fgHex: "#D1FAE5"),
]

func colorFromHex(_ hex: String, alpha: CGFloat = 1.0) -> NSColor {
    let clean = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
    var rgb: UInt64 = 0
    Scanner(string: clean).scanHexInt64(&rgb)
    let r = CGFloat((rgb >> 16) & 0xFF) / 255.0
    let g = CGFloat((rgb >> 8) & 0xFF) / 255.0
    let b = CGFloat(rgb & 0xFF) / 255.0
    return NSColor(srgbRed: r, green: g, blue: b, alpha: alpha)
}

struct LauncherConfig: Codable {
    var nodePath: String?
    var cliPath: String?
}

struct LauncherPrefs: Codable {
    var theme: String
    var shape: String
    var mode: String
    var agent: String
    var x: Double?
    var y: Double?

    static let defaultValue = LauncherPrefs(theme: "midnight", shape: "orb", mode: "always", agent: "codex", x: nil, y: nil)
}

final class FloatingPanel: NSPanel {
    override init(contentRect: NSRect, styleMask style: NSWindow.StyleMask, backing backingStoreType: NSWindow.BackingStoreType, defer flag: Bool) {
        super.init(
            contentRect: contentRect,
            styleMask: [.nonactivatingPanel, .borderless],
            backing: backingStoreType,
            defer: flag
        )
        isFloatingPanel = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        hidesOnDeactivate = false
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class OrbView: NSView {
    var theme: ThemeSpec = allThemes[0] { didSet { needsDisplay = true } }
    var shape: String = "orb" { didSet { needsDisplay = true } }
    var onClick: (() -> Void)?
    var onDragEnd: ((NSPoint) -> Void)?
    var menuProvider: (() -> NSMenu)?

    private var dragOriginScreen: NSPoint?
    private var panelOriginStart: NSPoint?
    private var didMove = false
    private var hovered = false
    private var trackingArea: NSTrackingArea?

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let existing = trackingArea { removeTrackingArea(existing) }
        let area = NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways], owner: self, userInfo: nil)
        addTrackingArea(area)
        trackingArea = area
    }

    override func mouseEntered(with event: NSEvent) {
        hovered = true
        needsDisplay = true
    }

    override func mouseExited(with event: NSEvent) {
        hovered = false
        needsDisplay = true
    }

    override func mouseDown(with event: NSEvent) {
        dragOriginScreen = NSEvent.mouseLocation
        panelOriginStart = window?.frame.origin
        didMove = false
    }

    override func mouseDragged(with event: NSEvent) {
        guard let start = dragOriginScreen, let winStart = panelOriginStart, let win = window else { return }
        let cur = NSEvent.mouseLocation
        let dx = cur.x - start.x
        let dy = cur.y - start.y
        if !didMove && (abs(dx) > 5 || abs(dy) > 5) {
            didMove = true
        }
        if didMove {
            win.setFrameOrigin(NSPoint(x: winStart.x + dx, y: winStart.y + dy))
        }
    }

    override func mouseUp(with event: NSEvent) {
        if didMove, let origin = window?.frame.origin {
            onDragEnd?(origin)
        } else {
            onClick?()
        }
        dragOriginScreen = nil
        panelOriginStart = nil
        didMove = false
    }

    override func rightMouseDown(with event: NSEvent) {
        if let menu = menuProvider?() {
            NSMenu.popUpContextMenu(menu, with: event, for: self)
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        let inset: CGFloat = hovered ? 10 : 12
        let pillRect = bounds.insetBy(dx: inset, dy: inset)
        let radius = pillRect.height / 2.0
        let path = NSBezierPath(roundedRect: pillRect, xRadius: radius, yRadius: radius)

        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -2), blur: 10, color: colorFromHex(theme.glowHex, alpha: 0.55).cgColor)
        colorFromHex(theme.endHex).setFill()
        path.fill()
        ctx.restoreGState()

        if let grad = NSGradient(starting: colorFromHex(theme.startHex), ending: colorFromHex(theme.endHex)) {
            grad.draw(in: path, angle: -45)
        }

        let sheenRect = pillRect.insetBy(dx: 1.5, dy: 1.5)
        let sheenPath = NSBezierPath(roundedRect: NSRect(x: sheenRect.minX, y: sheenRect.midY, width: sheenRect.width, height: sheenRect.height / 2), xRadius: radius - 2, yRadius: radius - 2)
        colorFromHex("#FFFFFF", alpha: 0.14).setFill()
        sheenPath.fill()

        colorFromHex(theme.ringHex).setStroke()
        path.lineWidth = 1.6
        path.stroke()

        let fg = colorFromHex(theme.fgHex)
        fg.setStroke()

        let iconSize: CGFloat = 22
        let iconOriginX: CGFloat = shape == "pill" ? pillRect.minX + 18 : pillRect.midX - iconSize / 2
        let iconOriginY: CGFloat = pillRect.midY - iconSize / 2
        let scale = iconSize / 24.0

        func pt(_ x: CGFloat, _ y: CGFloat) -> NSPoint {
            NSPoint(x: iconOriginX + x * scale, y: iconOriginY + (24.0 - y) * scale)
        }

        let bubble = NSBezierPath()
        bubble.lineWidth = 1.9
        bubble.lineCapStyle = .round
        bubble.lineJoinStyle = .round
        bubble.move(to: pt(6, 3))
        bubble.line(to: pt(18, 3))
        bubble.curve(to: pt(21, 6), controlPoint1: pt(19.66, 3), controlPoint2: pt(21, 4.34))
        bubble.line(to: pt(21, 14))
        bubble.curve(to: pt(18, 17), controlPoint1: pt(21, 15.66), controlPoint2: pt(19.66, 17))
        bubble.line(to: pt(9, 17))
        bubble.line(to: pt(5, 20))
        bubble.line(to: pt(5, 17))
        bubble.curve(to: pt(3, 14), controlPoint1: pt(3.9, 17), controlPoint2: pt(3, 15.66))
        bubble.line(to: pt(3, 6))
        bubble.curve(to: pt(6, 3), controlPoint1: pt(3, 4.34), controlPoint2: pt(4.34, 3))
        bubble.stroke()

        let arrow = NSBezierPath()
        arrow.lineWidth = 1.9
        arrow.lineCapStyle = .round
        arrow.lineJoinStyle = .round
        arrow.move(to: pt(12, 7))
        arrow.line(to: pt(12, 13))
        arrow.move(to: pt(9.5, 10.5))
        arrow.line(to: pt(12, 13))
        arrow.line(to: pt(14.5, 10.5))
        arrow.stroke()

        if shape == "pill" {
            let label = "导出" as NSString
            let attrs: [NSAttributedString.Key: Any] = [
                .font: NSFont.systemFont(ofSize: 13.5, weight: .semibold),
                .foregroundColor: fg,
            ]
            let size = label.size(withAttributes: attrs)
            label.draw(at: NSPoint(x: iconOriginX + iconSize + 8, y: pillRect.midY - size.height / 2), withAttributes: attrs)
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var statusItem: NSStatusItem!
    private var panel: FloatingPanel!
    private var orbView: OrbView!
    private var prefs = LauncherPrefs.defaultValue
    private var config = LauncherConfig()
    private var nodeProc: Process?
    private var baseUrl: String?
    private var uiToken: String?
    private var pollTimer: Timer?
    private var lastPrefsMtime: Date?

    private let maceDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".mace")
    private var configUrl: URL { maceDir.appendingPathComponent("launcher-config.json") }
    private var prefsUrl: URL { maceDir.appendingPathComponent("launcher-prefs.json") }
    private var launchAgentUrl: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/com.mace.chat-exporter-float.plist")
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        loadConfig()
        loadPrefs()

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let btn = statusItem.button {
            btn.image = NSImage(systemSymbolName: "square.and.arrow.down", accessibilityDescription: "Chat Exporter")
            btn.title = btn.image == nil ? "导出" : ""
        }
        statusItem.menu = buildMenu()

        panel = FloatingPanel(contentRect: NSRect(x: 0, y: 0, width: 78, height: 78), styleMask: .borderless, backing: .buffered, defer: false)
        orbView = OrbView(frame: NSRect(x: 0, y: 0, width: 78, height: 78))
        orbView.onClick = { [weak self] in self?.openExporterWindow() }
        orbView.onDragEnd = { [weak self] origin in
            guard let self = self else { return }
            self.prefs.x = Double(origin.x)
            self.prefs.y = Double(origin.y)
            self.savePrefs()
        }
        orbView.menuProvider = { [weak self] in self?.buildMenu() ?? NSMenu() }
        panel.contentView = orbView

        applyVisualState()
        restoreOrDefaultPosition()
        if prefs.mode == "codex" {
            syncCodexWindowPosition()
        } else {
            panel.orderFrontRegardless()
        }

        pollTimer = Timer.scheduledTimer(withTimeInterval: 0.6, repeats: true) { [weak self] _ in
            self?.tick()
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        pollTimer?.invalidate()
        stopUiServer()
    }

    private func loadConfig() {
        guard let data = try? Data(contentsOf: configUrl),
              let decoded = try? JSONDecoder().decode(LauncherConfig.self, from: data) else { return }
        config = decoded
    }

    private func loadPrefs() {
        guard let data = try? Data(contentsOf: prefsUrl),
              let decoded = try? JSONDecoder().decode(LauncherPrefs.self, from: data) else { return }
        prefs = decoded
        lastPrefsMtime = (try? FileManager.default.attributesOfItem(atPath: prefsUrl.path)[.modificationDate]) as? Date
    }

    private func savePrefs() {
        try? FileManager.default.createDirectory(at: maceDir, withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        if let data = try? encoder.encode(prefs) {
            try? data.write(to: prefsUrl, options: .atomic)
            lastPrefsMtime = (try? FileManager.default.attributesOfItem(atPath: prefsUrl.path)[.modificationDate]) as? Date
        }
    }

    private func activeTheme() -> ThemeSpec {
        allThemes.first(where: { $0.id == prefs.theme }) ?? allThemes[0]
    }

    private func applyVisualState() {
        let size = prefs.shape == "pill" ? NSSize(width: 136, height: 68) : NSSize(width: 78, height: 78)
        let origin = panel.frame.origin
        panel.setFrame(NSRect(origin: origin, size: size), display: true)
        orbView.frame = NSRect(origin: .zero, size: size)
        orbView.theme = activeTheme()
        orbView.shape = prefs.shape
        statusItem.menu = buildMenu()
    }

    private func restoreOrDefaultPosition() {
        if let x = prefs.x, let y = prefs.y {
            panel.setFrameOrigin(NSPoint(x: x, y: y))
            clampPanelToScreen()
            return
        }
        guard let screen = NSScreen.main?.visibleFrame else { return }
        let x = screen.maxX - panel.frame.width - 20
        let y = screen.minY + screen.height * 0.35
        panel.setFrameOrigin(NSPoint(x: x, y: y))
    }

    private func clampPanelToScreen() {
        guard let screen = NSScreen.main?.visibleFrame else { return }
        var origin = panel.frame.origin
        origin.x = min(max(origin.x, screen.minX), max(screen.minX, screen.maxX - panel.frame.width))
        origin.y = min(max(origin.y, screen.minY), max(screen.minY, screen.maxY - panel.frame.height))
        panel.setFrameOrigin(origin)
    }

    private func tick() {
        if let attrs = try? FileManager.default.attributesOfItem(atPath: prefsUrl.path),
           let mtime = attrs[.modificationDate] as? Date,
           mtime != lastPrefsMtime {
            let prev = prefs
            loadPrefs()
            if prev.theme != prefs.theme || prev.shape != prefs.shape || prev.mode != prefs.mode || prev.agent != prefs.agent {
                applyVisualState()
            }
        }
        if prefs.mode == "codex" {
            syncCodexWindowPosition()
        }
    }

    private func syncCodexWindowPosition() {
        let apps = NSWorkspace.shared.runningApplications.filter {
            let name = ($0.localizedName ?? "").lowercased()
            let bid = ($0.bundleIdentifier ?? "").lowercased()
            return name.contains("codex") || bid.contains("codex")
        }
        let pids = Set(apps.map { $0.processIdentifier })
        if pids.isEmpty {
            panel.orderOut(nil)
            return
        }
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]],
              let primaryHeight = NSScreen.screens.first?.frame.height else {
            panel.orderOut(nil)
            return
        }
        for info in list {
            guard let pid = info[kCGWindowOwnerPID as String] as? pid_t, pids.contains(pid),
                  let bounds = info[kCGWindowBounds as String] as? [String: Any],
                  let x = bounds["X"] as? CGFloat,
                  let y = bounds["Y"] as? CGFloat,
                  let w = bounds["Width"] as? CGFloat,
                  let h = bounds["Height"] as? CGFloat,
                  w >= 300, h >= 200 else { continue }
            let cocoaY = primaryHeight - y - h + h * 0.35
            panel.setFrameOrigin(NSPoint(x: x + w - panel.frame.width - 18, y: cocoaY))
            clampPanelToScreen()
            panel.orderFrontRegardless()
            return
        }
        panel.orderOut(nil)
    }

    private func stopUiServer() {
        if let proc = nodeProc, proc.isRunning {
            proc.terminate()
        }
        nodeProc = nil
        baseUrl = nil
        uiToken = nil
    }

    private func ensureUiServer() -> Bool {
        if let proc = nodeProc, proc.isRunning, baseUrl != nil, uiToken != nil {
            return true
        }
        stopUiServer()
        let nodePath = config.nodePath ?? "/usr/local/bin/node"
        guard let cliPath = config.cliPath, FileManager.default.fileExists(atPath: cliPath) else {
            return false
        }

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodePath)
        proc.arguments = [cliPath, "ui", "--no-open", "--ready-json", "--theme", prefs.theme]
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = FileHandle.nullDevice

        do {
            try proc.run()
        } catch {
            return false
        }

        let deadline = Date().addingTimeInterval(10.0)
        var buffer = Data()
        let handle = pipe.fileHandleForReading
        while Date() < deadline {
            if !proc.isRunning { break }
            let chunk = handle.availableData
            if chunk.isEmpty {
                Thread.sleep(forTimeInterval: 0.05)
                continue
            }
            buffer.append(chunk)
            if let text = String(data: buffer, encoding: .utf8) {
                for line in text.components(separatedBy: .newlines) {
                    if line.hasPrefix("MACE_UI_READY ") {
                        let jsonStr = String(line.dropFirst("MACE_UI_READY ".count))
                        if let jsonData = jsonStr.data(using: .utf8),
                           let obj = try? JSONSerialization.jsonObject(with: jsonData) as? [String: Any],
                           let b = obj["baseUrl"] as? String,
                           let t = obj["token"] as? String {
                            nodeProc = proc
                            baseUrl = b
                            uiToken = t
                            return true
                        }
                    }
                }
            }
        }
        if proc.isRunning { proc.terminate() }
        return false
    }

    @objc private func openExporterWindow() {
        guard ensureUiServer(), let base = baseUrl, let token = uiToken else { return }
        var comps = URLComponents(string: "\(base)/")
        var items: [URLQueryItem] = []
        if prefs.agent != "all" {
            items.append(URLQueryItem(name: "agent", value: prefs.agent))
        }
        items.append(URLQueryItem(name: "theme", value: prefs.theme))
        items.append(URLQueryItem(name: "token", value: token))
        comps?.queryItems = items
        guard let url = comps?.url else { return }

        let browsers = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Arc.app/Contents/MacOS/Arc",
        ]
        if let appBin = browsers.first(where: { FileManager.default.fileExists(atPath: $0) }) {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: appBin)
            p.arguments = ["--app=\(url.absoluteString)", "--window-size=1080,760"]
            if (try? p.run()) != nil { return }
        }
        NSWorkspace.shared.open(url)
    }

    @objc private func selectTheme(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        prefs.theme = id
        savePrefs()
        applyVisualState()
    }

    @objc private func selectShape(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        prefs.shape = id
        savePrefs()
        applyVisualState()
        clampPanelToScreen()
    }

    @objc private func selectMode(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        prefs.mode = id
        savePrefs()
        if id == "codex" {
            syncCodexWindowPosition()
        } else {
            restoreOrDefaultPosition()
            panel.orderFrontRegardless()
        }
        statusItem.menu = buildMenu()
    }

    @objc private func selectAgent(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        prefs.agent = id
        savePrefs()
        statusItem.menu = buildMenu()
    }

    @objc private func toggleLaunchAtLogin() {
        let fm = FileManager.default
        if fm.fileExists(atPath: launchAgentUrl.path) {
            try? fm.removeItem(at: launchAgentUrl)
        } else {
            let execPath = Bundle.main.executablePath ?? CommandLine.arguments[0]
            let plist = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
            <plist version="1.0">
            <dict>
              <key>Label</key><string>com.mace.chat-exporter-float</string>
              <key>ProgramArguments</key>
              <array><string>\(execPath)</string></array>
              <key>RunAtLoad</key><true/>
            </dict>
            </plist>
            """
            try? fm.createDirectory(at: launchAgentUrl.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? plist.write(to: launchAgentUrl, atomically: true, encoding: .utf8)
        }
        statusItem.menu = buildMenu()
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }

    private func buildMenu() -> NSMenu {
        let menu = NSMenu()
        let openItem = NSMenuItem(title: "打开 Chat Exporter", action: #selector(openExporterWindow), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)
        menu.addItem(.separator())

        let themeItem = NSMenuItem(title: "切换主题", action: nil, keyEquivalent: "")
        let themeSub = NSMenu()
        for t in allThemes {
            let mi = NSMenuItem(title: t.label, action: #selector(selectTheme(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = t.id
            mi.state = (prefs.theme == t.id) ? .on : .off
            themeSub.addItem(mi)
        }
        themeItem.submenu = themeSub
        menu.addItem(themeItem)

        let shapeItem = NSMenuItem(title: "图标形态", action: nil, keyEquivalent: "")
        let shapeSub = NSMenu()
        for (id, label) in [("orb", "圆形悬浮球"), ("pill", "胶囊文字按钮")] {
            let mi = NSMenuItem(title: label, action: #selector(selectShape(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = id
            mi.state = (prefs.shape == id) ? .on : .off
            shapeSub.addItem(mi)
        }
        shapeItem.submenu = shapeSub
        menu.addItem(shapeItem)

        let modeItem = NSMenuItem(title: "显示方式", action: nil, keyEquivalent: "")
        let modeSub = NSMenu()
        for (id, label) in [("always", "始终悬浮"), ("codex", "仅跟随 Codex 窗口")] {
            let mi = NSMenuItem(title: label, action: #selector(selectMode(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = id
            mi.state = (prefs.mode == id) ? .on : .off
            modeSub.addItem(mi)
        }
        modeItem.submenu = modeSub
        menu.addItem(modeItem)

        let agentItem = NSMenuItem(title: "默认助手", action: nil, keyEquivalent: "")
        let agentSub = NSMenu()
        for (id, label) in [("codex", "Codex"), ("antigravity", "Antigravity"), ("all", "全部助手")] {
            let mi = NSMenuItem(title: label, action: #selector(selectAgent(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = id
            mi.state = (prefs.agent == id) ? .on : .off
            agentSub.addItem(mi)
        }
        agentItem.submenu = agentSub
        menu.addItem(agentItem)

        let loginItem = NSMenuItem(title: "开机自动启动", action: #selector(toggleLaunchAtLogin), keyEquivalent: "")
        loginItem.target = self
        loginItem.state = FileManager.default.fileExists(atPath: launchAgentUrl.path) ? .on : .off
        menu.addItem(loginItem)

        menu.addItem(.separator())
        let quitItem = NSMenuItem(title: "退出悬浮图标", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)
        return menu
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
