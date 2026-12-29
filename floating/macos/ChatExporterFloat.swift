import Cocoa
import QuartzCore

struct ThemeSpec {
    let id: String
    let labelZh: String
    let labelEn: String
    let stops: [String]
    let solidHex: String
    let fgHex: String
}

// Calm translucent Liquid Glass palettes matching the Windows orb and Web UI.
let allThemes: [ThemeSpec] = [
    ThemeSpec(id: "gemini", labelZh: "Gemini 雾紫蓝", labelEn: "Gemini Mist", stops: ["#6B9BF5", "#9A7FF0", "#C98BB8"], solidHex: "#8490F0", fgHex: "#F8FAFF"),
    ThemeSpec(id: "midnight", labelZh: "静谧深空", labelEn: "Quiet Slate", stops: ["#2B3447", "#1D2433"], solidHex: "#242C3D", fgHex: "#E2E8F2"),
    ThemeSpec(id: "ivory", labelZh: "柔和白昼", labelEn: "Soft Ivory", stops: ["#FAF9F6", "#EAE7E0"], solidHex: "#EFEBE6", fgHex: "#2E3440"),
    ThemeSpec(id: "aurora", labelZh: "浅雾极光", labelEn: "Mist Aurora", stops: ["#2D5C62", "#1D353C"], solidHex: "#24474E", fgHex: "#E3F2F2"),
    ThemeSpec(id: "sakura", labelZh: "淡樱雾粉", labelEn: "Dusty Sakura", stops: ["#DCA3B8", "#BD7A95"], solidHex: "#CE8FA6", fgHex: "#FFF7FA"),
    ThemeSpec(id: "amber", labelZh: "暖沙琥珀", labelEn: "Warm Sand", stops: ["#DFBF86", "#B58E52"], solidHex: "#CA9F64", fgHex: "#FFFBF2"),
    ThemeSpec(id: "terminal", labelZh: "柔雾终端", labelEn: "Soft Terminal", stops: ["#285443", "#192E26"], solidHex: "#204034", fgHex: "#DCEFE4"),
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

func hexFromColor(_ color: NSColor) -> String {
    guard let srgb = color.usingColorSpace(.sRGB) else { return "#6B9BF5" }
    let r = Int(round(max(0, min(1, srgb.redComponent)) * 255))
    let g = Int(round(max(0, min(1, srgb.greenComponent)) * 255))
    let b = Int(round(max(0, min(1, srgb.blueComponent)) * 255))
    return String(format: "#%02X%02X%02X", r, g, b)
}

func autoForegroundHex(for bgHex: String) -> String {
    let clean = bgHex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
    var rgb: UInt64 = 0
    Scanner(string: clean).scanHexInt64(&rgb)
    let r = Double((rgb >> 16) & 0xFF) / 255.0
    let g = Double((rgb >> 8) & 0xFF) / 255.0
    let b = Double(rgb & 0xFF) / 255.0
    return (0.299 * r + 0.587 * g + 0.114 * b) > 0.62 ? "#242A36" : "#F7FAFF"
}

struct LauncherConfig: Codable {
    var nodePath: String?
    var cliPath: String?
}

struct LauncherPrefs: Codable {
    var theme: String
    var fillStyle: String
    var customColor: String
    var customColor2: String
    var lang: String
    var shape: String
    var mode: String
    var agent: String
    var bindCodex: Bool
    var x: Double?
    var y: Double?

    static let defaultValue = LauncherPrefs(
        theme: "gemini",
        fillStyle: "gradient",
        customColor: "#6B9BF5",
        customColor2: "#9A7FF0",
        lang: "zh",
        shape: "orb",
        mode: "always",
        agent: "codex",
        bindCodex: true,
        x: nil,
        y: nil
    )

    // Backward-compatible decoding for prefs written by v0.6.0 / v0.7.0.
    init(
        theme: String,
        fillStyle: String,
        customColor: String,
        customColor2: String,
        lang: String,
        shape: String,
        mode: String,
        agent: String,
        bindCodex: Bool,
        x: Double?,
        y: Double?
    ) {
        self.theme = theme
        self.fillStyle = fillStyle
        self.customColor = customColor
        self.customColor2 = customColor2
        self.lang = lang
        self.shape = shape
        self.mode = mode
        self.agent = agent
        self.bindCodex = bindCodex
        self.x = x
        self.y = y
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        theme = try c.decodeIfPresent(String.self, forKey: .theme) ?? "gemini"
        fillStyle = try c.decodeIfPresent(String.self, forKey: .fillStyle) ?? "gradient"
        customColor = try c.decodeIfPresent(String.self, forKey: .customColor) ?? "#6B9BF5"
        customColor2 = try c.decodeIfPresent(String.self, forKey: .customColor2) ?? "#9A7FF0"
        lang = try c.decodeIfPresent(String.self, forKey: .lang) ?? "zh"
        shape = try c.decodeIfPresent(String.self, forKey: .shape) ?? "orb"
        mode = try c.decodeIfPresent(String.self, forKey: .mode) ?? "always"
        agent = try c.decodeIfPresent(String.self, forKey: .agent) ?? "codex"
        bindCodex = try c.decodeIfPresent(Bool.self, forKey: .bindCodex) ?? true
        x = try c.decodeIfPresent(Double.self, forKey: .x)
        y = try c.decodeIfPresent(Double.self, forKey: .y)
    }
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

final class LiquidGlassOrbView: NSView {
    var prefs: LauncherPrefs = LauncherPrefs.defaultValue { didSet { needsDisplay = true } }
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

        let pillRect = bounds
        let radius = pillRect.height / 2.0
        let outerPath = NSBezierPath(roundedRect: pillRect, xRadius: radius, yRadius: radius)

        // Translucent tint over behind-window NSVisualEffectView blur.
        let isSolid = prefs.fillStyle == "solid"
        let fgHex: String
        let tintAlpha: CGFloat = hovered ? 0.56 : 0.46

        if prefs.theme == "custom" {
            let c1 = colorFromHex(prefs.customColor, alpha: tintAlpha)
            let c2 = colorFromHex(prefs.customColor2, alpha: tintAlpha)
            if isSolid {
                c1.setFill()
                outerPath.fill()
            } else if let grad = NSGradient(starting: c1, ending: c2) {
                grad.draw(in: outerPath, angle: -45)
            }
            fgHex = autoForegroundHex(for: prefs.customColor)
        } else {
            let spec = allThemes.first(where: { $0.id == prefs.theme }) ?? allThemes[0]
            if isSolid {
                colorFromHex(spec.solidHex, alpha: tintAlpha).setFill()
                outerPath.fill()
            } else {
                let colors = spec.stops.map { colorFromHex($0, alpha: tintAlpha) }
                if let grad = NSGradient(colors: colors) {
                    grad.draw(in: outerPath, angle: -45)
                }
            }
            fgHex = spec.fgHex
        }

        // Upper liquid-lens refraction highlight + soft lower caustic bounce.
        ctx.saveGState()
        outerPath.addClip()
        let sheenRect = NSRect(x: pillRect.minX + 2, y: pillRect.midY, width: pillRect.width - 4, height: pillRect.height / 2)
        if let sheen = NSGradient(starting: colorFromHex("#FFFFFF", alpha: 0.34), ending: colorFromHex("#FFFFFF", alpha: 0.0)) {
            sheen.draw(in: NSBezierPath(roundedRect: sheenRect, xRadius: radius, yRadius: radius), angle: -90)
        }
        let causticRect = NSRect(x: pillRect.minX + 8, y: pillRect.minY + 1, width: pillRect.width - 16, height: pillRect.height * 0.32)
        if let caustic = NSGradient(starting: colorFromHex("#FFFFFF", alpha: 0.22), ending: colorFromHex("#FFFFFF", alpha: 0.0)) {
            caustic.draw(in: NSBezierPath(roundedRect: causticRect, xRadius: radius, yRadius: radius), angle: 90)
        }
        ctx.restoreGState()

        // Directional Fresnel specular rim.
        let rimPath = NSBezierPath(roundedRect: pillRect.insetBy(dx: 0.75, dy: 0.75), xRadius: radius - 0.75, yRadius: radius - 0.75)
        ctx.saveGState()
        if #available(macOS 14.0, *) {
            let stroked = rimPath.cgPath.copy(strokingWithWidth: 1.4, lineCap: .round, lineJoin: .round, miterLimit: 10)
            ctx.addPath(stroked)
            ctx.clip()
            if let rimGrad = NSGradient(colors: [
                colorFromHex("#FFFFFF", alpha: 0.72),
                colorFromHex("#FFFFFF", alpha: 0.16),
                colorFromHex("#FFFFFF", alpha: 0.42),
            ]) {
                rimGrad.draw(in: pillRect, angle: -45)
            }
        } else {
            rimPath.lineWidth = 1.35
            colorFromHex("#FFFFFF", alpha: 0.50).setStroke()
            rimPath.stroke()
        }
        ctx.restoreGState()

        let fg = colorFromHex(fgHex)
        fg.setStroke()

        let iconSize: CGFloat = 22
        let iconOriginX: CGFloat = prefs.shape == "pill" ? pillRect.minX + 18 : pillRect.midX - iconSize / 2
        let iconOriginY: CGFloat = pillRect.midY - iconSize / 2
        let scale = iconSize / 24.0

        func pt(_ x: CGFloat, _ y: CGFloat) -> NSPoint {
            NSPoint(x: iconOriginX + x * scale, y: iconOriginY + (24.0 - y) * scale)
        }

        let bubble = NSBezierPath()
        bubble.lineWidth = 1.85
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
        arrow.lineWidth = 1.85
        arrow.lineCapStyle = .round
        arrow.lineJoinStyle = .round
        arrow.move(to: pt(12, 7))
        arrow.line(to: pt(12, 13))
        arrow.move(to: pt(9.5, 10.5))
        arrow.line(to: pt(12, 13))
        arrow.line(to: pt(14.5, 10.5))
        arrow.stroke()

        if prefs.shape == "pill" {
            let label = (prefs.lang == "en" ? "Export" : "导出") as NSString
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
    private var glassEffect: NSVisualEffectView!
    private var orbView: LiquidGlassOrbView!
    private var prefs = LauncherPrefs.defaultValue
    private var config = LauncherConfig()
    private var nodeProc: Process?
    private var baseUrl: String?
    private var uiToken: String?
    private var pollTimer: Timer?
    private var lastPrefsMtime: Date?
    private var activeColorSlot: Int = 1
    private var codexBound: Bool = CommandLine.arguments.contains("--codex-bound")
    private var codexAbsentTicks: Int = 0
    private var tickCount: Int = 0

    private let maceDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".mace")
    private var configUrl: URL { maceDir.appendingPathComponent("launcher-config.json") }
    private var prefsUrl: URL { maceDir.appendingPathComponent("launcher-prefs.json") }
    private var launchAgentUrl: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/com.mace.chat-exporter-float.plist")
    }

    private func tr(_ zh: String, _ en: String) -> String {
        prefs.lang == "en" ? en : zh
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let bid = Bundle.main.bundleIdentifier,
           NSRunningApplication.runningApplications(withBundleIdentifier: bid).count > 1 {
            NSApp.terminate(nil)
            return
        }
        NSApp.setActivationPolicy(.accessory)
        loadConfig()
        loadPrefs()

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let btn = statusItem.button {
            btn.image = NSImage(systemSymbolName: "square.and.arrow.down", accessibilityDescription: "Chat Exporter")
            btn.title = btn.image == nil ? tr("导出", "Export") : ""
        }
        statusItem.menu = buildMenu()

        let initFrame = NSRect(x: 0, y: 0, width: 56, height: 56)
        panel = FloatingPanel(contentRect: initFrame, styleMask: .borderless, backing: .buffered, defer: false)

        let effect = NSVisualEffectView(frame: initFrame)
        effect.material = .hudWindow
        effect.blendingMode = .behindWindow
        effect.state = .active
        effect.wantsLayer = true
        effect.layer?.cornerRadius = initFrame.height / 2.0
        effect.layer?.masksToBounds = true
        glassEffect = effect

        orbView = LiquidGlassOrbView(frame: effect.bounds)
        orbView.autoresizingMask = [.width, .height]
        orbView.onClick = { [weak self] in self?.openExporterWindow() }
        orbView.onDragEnd = { [weak self] origin in
            guard let self = self else { return }
            self.prefs.x = Double(origin.x)
            self.prefs.y = Double(origin.y)
            self.savePrefs()
        }
        orbView.menuProvider = { [weak self] in self?.buildMenu() ?? NSMenu() }

        effect.addSubview(orbView)
        panel.contentView = effect

        applyVisualState()
        restoreOrDefaultPosition()
        if prefs.mode != "always" {
            syncCodexWindowPosition()
        } else {
            panel.orderFrontRegardless()
        }

        let wsNc = NSWorkspace.shared.notificationCenter
        wsNc.addObserver(self, selector: #selector(recoverVisibility), name: NSWorkspace.didWakeNotification, object: nil)
        wsNc.addObserver(self, selector: #selector(recoverVisibility), name: NSWorkspace.screensDidWakeNotification, object: nil)
        wsNc.addObserver(self, selector: #selector(recoverVisibility), name: NSWorkspace.sessionDidBecomeActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(recoverVisibility), name: NSApplication.didChangeScreenParametersNotification, object: nil)

        pollTimer = Timer.scheduledTimer(withTimeInterval: 0.6, repeats: true) { [weak self] _ in
            self?.tick()
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        pollTimer?.invalidate()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        NotificationCenter.default.removeObserver(self)
        stopUiServer()
    }

    @objc private func recoverVisibility() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            guard let self = self else { return }
            self.clampPanelToScreen()
            self.panel.level = .floating
            if self.prefs.mode != "always" {
                self.syncCodexWindowPosition()
            } else {
                self.panel.orderFrontRegardless()
            }
            self.orbView.needsDisplay = true
        }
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

    private func applyVisualState() {
        let size = prefs.shape == "pill" ? NSSize(width: 118, height: 46) : NSSize(width: 56, height: 56)
        let origin = panel.frame.origin
        panel.setFrame(NSRect(origin: origin, size: size), display: true)
        glassEffect.frame = NSRect(origin: .zero, size: size)
        glassEffect.layer?.cornerRadius = size.height / 2.0
        orbView.frame = glassEffect.bounds
        orbView.prefs = prefs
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
        tickCount += 1
        if let attrs = try? FileManager.default.attributesOfItem(atPath: prefsUrl.path),
           let mtime = attrs[.modificationDate] as? Date,
           mtime != lastPrefsMtime {
            let prev = prefs
            loadPrefs()
            if prev.theme != prefs.theme || prev.fillStyle != prefs.fillStyle ||
                prev.customColor != prefs.customColor || prev.customColor2 != prefs.customColor2 ||
                prev.lang != prefs.lang || prev.shape != prefs.shape ||
                prev.mode != prefs.mode || prev.agent != prefs.agent ||
                prev.bindCodex != prefs.bindCodex {
                applyVisualState()
            }
        }
        if prefs.mode != "always" {
            syncCodexWindowPosition()
        } else if tickCount % 10 == 0 {
            panel.level = .floating
            panel.orderFrontRegardless()
        }
        if codexBound && prefs.bindCodex && tickCount % 2 == 0 {
            if isTargetAppRunning() {
                codexAbsentTicks = 0
            } else {
                codexAbsentTicks += 1
                if codexAbsentTicks >= 12 {
                    NSApp.terminate(nil)
                }
            }
        }
    }

    private func isCodexApp(_ app: NSRunningApplication) -> Bool {
        let name = (app.localizedName ?? "").lowercased()
        let bid = (app.bundleIdentifier ?? "").lowercased()
        return name.contains("codex") || bid.contains("codex")
    }

    private func isGeminiApp(_ app: NSRunningApplication) -> Bool {
        let name = (app.localizedName ?? "").lowercased()
        let bid = (app.bundleIdentifier ?? "").lowercased()
        if name.contains("antigravity") || bid.contains("antigravity") { return false }
        return name.contains("gemini") || bid.contains("gemini")
    }

    private func isTargetAppRunning() -> Bool {
        NSWorkspace.shared.runningApplications.contains {
            if prefs.mode == "gemini" { return isGeminiApp($0) }
            if prefs.mode == "both" { return isCodexApp($0) || isGeminiApp($0) }
            return isCodexApp($0)
        }
    }

    private func syncCodexWindowPosition() {
        let apps: [NSRunningApplication]
        if prefs.mode == "gemini" {
            apps = NSWorkspace.shared.runningApplications.filter { isGeminiApp($0) }
        } else if prefs.mode == "both" {
            let matching = NSWorkspace.shared.runningApplications.filter { isCodexApp($0) || isGeminiApp($0) }
            if let front = NSWorkspace.shared.frontmostApplication,
               (isCodexApp(front) || isGeminiApp(front)) {
                apps = [front] + matching.filter { $0.processIdentifier != front.processIdentifier }
            } else {
                apps = matching
            }
        } else {
            apps = NSWorkspace.shared.runningApplications.filter { isCodexApp($0) }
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
            if let savedX = prefs.x, let savedY = prefs.y {
                panel.setFrameOrigin(NSPoint(x: savedX, y: savedY))
            } else {
                let cocoaY = primaryHeight - y - h + h * 0.35
                panel.setFrameOrigin(NSPoint(x: x + w - panel.frame.width - 18, y: cocoaY))
            }
            clampPanelToScreen()
            panel.level = .floating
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
        proc.arguments = [cliPath, "ui", "--no-open", "--ready-json", "--theme", prefs.theme, "--fill", prefs.fillStyle, "--lang", prefs.lang]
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
        let openGeminiImport = prefs.agent == "gemini" || prefs.mode == "gemini"
        if openGeminiImport {
            items.append(URLQueryItem(name: "agent", value: "gemini"))
            items.append(URLQueryItem(name: "tab", value: "import"))
        } else if prefs.agent != "all" {
            items.append(URLQueryItem(name: "agent", value: prefs.agent))
        }
        items.append(URLQueryItem(name: "theme", value: prefs.theme))
        items.append(URLQueryItem(name: "fill", value: prefs.fillStyle))
        items.append(URLQueryItem(name: "lang", value: prefs.lang))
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

    @objc private func selectFillStyle(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        prefs.fillStyle = id
        savePrefs()
        applyVisualState()
    }

    @objc private func selectLang(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        prefs.lang = id
        savePrefs()
        applyVisualState()
    }

    @objc private func openPrimaryColorPicker() {
        activeColorSlot = 1
        let cp = NSColorPanel.shared
        cp.setTarget(self)
        cp.setAction(#selector(colorPanelChanged(_:)))
        cp.color = colorFromHex(prefs.customColor)
        cp.orderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func openSecondaryColorPicker() {
        activeColorSlot = 2
        let cp = NSColorPanel.shared
        cp.setTarget(self)
        cp.setAction(#selector(colorPanelChanged(_:)))
        cp.color = colorFromHex(prefs.customColor2)
        cp.orderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func colorPanelChanged(_ sender: NSColorPanel) {
        let hex = hexFromColor(sender.color)
        if activeColorSlot == 2 {
            prefs.customColor2 = hex
            prefs.fillStyle = "gradient"
        } else {
            prefs.customColor = hex
        }
        prefs.theme = "custom"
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
        if id != "always" {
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

    @objc private func toggleBindCodex() {
        prefs.bindCodex.toggle()
        savePrefs()
        let fm = FileManager.default
        if fm.fileExists(atPath: launchAgentUrl.path) {
            try? fm.removeItem(at: launchAgentUrl)
        }
        statusItem.menu = buildMenu()
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }

    private func buildMenu() -> NSMenu {
        let menu = NSMenu()
        let openItem = NSMenuItem(title: tr("打开 Chat Exporter", "Open Chat Exporter"), action: #selector(openExporterWindow), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)
        menu.addItem(.separator())

        let themeItem = NSMenuItem(title: tr("切换主题", "Theme"), action: nil, keyEquivalent: "")
        let themeSub = NSMenu()
        for t in allThemes {
            let mi = NSMenuItem(title: tr(t.labelZh, t.labelEn), action: #selector(selectTheme(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = t.id
            mi.state = (prefs.theme == t.id) ? .on : .off
            themeSub.addItem(mi)
        }
        let customItem = NSMenuItem(title: tr("自定义颜色", "Custom"), action: #selector(selectTheme(_:)), keyEquivalent: "")
        customItem.target = self
        customItem.representedObject = "custom"
        customItem.state = (prefs.theme == "custom") ? .on : .off
        themeSub.addItem(customItem)
        themeSub.addItem(.separator())

        let pick1 = NSMenuItem(title: tr("自定义颜色…", "Custom Color…"), action: #selector(openPrimaryColorPicker), keyEquivalent: "")
        pick1.target = self
        themeSub.addItem(pick1)
        let pick2 = NSMenuItem(title: tr("自定义渐变次色…", "Custom Second Color…"), action: #selector(openSecondaryColorPicker), keyEquivalent: "")
        pick2.target = self
        themeSub.addItem(pick2)
        themeItem.submenu = themeSub
        menu.addItem(themeItem)

        let fillItem = NSMenuItem(title: tr("填充样式", "Fill Style"), action: nil, keyEquivalent: "")
        let fillSub = NSMenu()
        for (id, zh, en) in [("gradient", "渐变", "Gradient"), ("solid", "纯色", "Solid")] {
            let mi = NSMenuItem(title: tr(zh, en), action: #selector(selectFillStyle(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = id
            mi.state = (prefs.fillStyle == id) ? .on : .off
            fillSub.addItem(mi)
        }
        fillItem.submenu = fillSub
        menu.addItem(fillItem)

        let shapeItem = NSMenuItem(title: tr("图标形态", "Shape"), action: nil, keyEquivalent: "")
        let shapeSub = NSMenu()
        for (id, zh, en) in [("orb", "圆形悬浮球", "Floating Orb"), ("pill", "胶囊文字按钮", "Pill Button")] {
            let mi = NSMenuItem(title: tr(zh, en), action: #selector(selectShape(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = id
            mi.state = (prefs.shape == id) ? .on : .off
            shapeSub.addItem(mi)
        }
        shapeItem.submenu = shapeSub
        menu.addItem(shapeItem)

        let modeItem = NSMenuItem(title: tr("显示方式", "Display Mode"), action: nil, keyEquivalent: "")
        let modeSub = NSMenu()
        for (id, zh, en) in [
            ("always", "始终悬浮", "Always Float"),
            ("codex", "仅跟随 Codex 窗口", "Follow Codex Window"),
            ("gemini", "仅跟随 Gemini 桌面端", "Follow Gemini Desktop"),
            ("both", "跟随 Codex 或 Gemini", "Follow Codex or Gemini"),
        ] {
            let mi = NSMenuItem(title: tr(zh, en), action: #selector(selectMode(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = id
            mi.state = (prefs.mode == id) ? .on : .off
            modeSub.addItem(mi)
        }
        modeItem.submenu = modeSub
        menu.addItem(modeItem)

        let agentItem = NSMenuItem(title: tr("默认助手", "Default Agent"), action: nil, keyEquivalent: "")
        let agentSub = NSMenu()
        for (id, label) in [
            ("codex", "Codex"),
            ("antigravity", "Antigravity"),
            ("gemini", "Gemini Desktop"),
            ("all", tr("全部助手", "All Agents")),
        ] {
            let mi = NSMenuItem(title: label, action: #selector(selectAgent(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = id
            mi.state = (prefs.agent == id) ? .on : .off
            agentSub.addItem(mi)
        }
        agentItem.submenu = agentSub
        menu.addItem(agentItem)

        let langItem = NSMenuItem(title: tr("语言 / Language", "Language / 语言"), action: nil, keyEquivalent: "")
        let langSub = NSMenu()
        for (id, label) in [("zh", "简体中文"), ("en", "English")] {
            let mi = NSMenuItem(title: label, action: #selector(selectLang(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = id
            mi.state = (prefs.lang == id) ? .on : .off
            langSub.addItem(mi)
        }
        langItem.submenu = langSub
        menu.addItem(langItem)

        let bindItem = NSMenuItem(title: tr("跟随 Codex 自动启动", "Launch with Codex"), action: #selector(toggleBindCodex), keyEquivalent: "")
        bindItem.target = self
        bindItem.state = prefs.bindCodex ? .on : .off
        menu.addItem(bindItem)

        menu.addItem(.separator())
        let quitItem = NSMenuItem(title: tr("退出悬浮图标", "Quit"), action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)
        return menu
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
