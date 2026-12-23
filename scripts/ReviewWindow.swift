import Cocoa
import WebKit
import Foundation

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var webView: WKWebView!
    let targetURL: String
    let prefsPath: String
    let lockPath: String
    var saveWorkItem: DispatchWorkItem?

    init(targetURL: String, prefsPath: String, lockPath: String) {
        self.targetURL = targetURL
        self.prefsPath = prefsPath
        self.lockPath = lockPath
        super.init()
    }

    func loadPrefs() -> [String: Any] {
        guard let data = try? Data(contentsOf: URL(fileURLWithPath: prefsPath)),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return [:]
        }
        return obj
    }

    func saveWindowGeometry() {
        guard let win = self.window else { return }
        let frame = win.frame
        var prefs = loadPrefs()
        var winDict = (prefs["window"] as? [String: Any]) ?? [:]
        winDict["x"] = Int(frame.origin.x)
        winDict["y"] = Int(frame.origin.y)
        winDict["width"] = Int(frame.size.width)
        winDict["height"] = Int(frame.size.height)
        prefs["window"] = winDict

        if let data = try? JSONSerialization.data(withJSONObject: prefs, options: [.prettyPrinted]) {
            try? data.write(to: URL(fileURLWithPath: prefsPath), options: .atomic)
        }
    }

    func scheduleGeometrySave() {
        saveWorkItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            self?.saveWindowGeometry()
        }
        saveWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: item)
    }

    func writeLock() {
        let info: [String: Any] = [
            "pid": ProcessInfo.processInfo.processIdentifier,
            "url": targetURL
        ]
        if let data = try? JSONSerialization.data(withJSONObject: info, options: [.prettyPrinted]) {
            try? data.write(to: URL(fileURLWithPath: lockPath), options: .atomic)
        }
    }

    func removeLock() {
        try? FileManager.default.removeItem(atPath: lockPath)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let prefs = loadPrefs()
        let winPrefs = (prefs["window"] as? [String: Any]) ?? [:]
        let pinned = (prefs["pinned"] as? Bool) ?? false

        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let w = max(380, min(CGFloat((winPrefs["width"] as? Int) ?? 500), screenFrame.width - 40))
        let h = max(520, min(CGFloat((winPrefs["height"] as? Int) ?? 740), screenFrame.height - 40))

        var x = screenFrame.maxX - w - 32
        var y = screenFrame.midY - h / 2
        if let sx = winPrefs["x"] as? Int, let sy = winPrefs["y"] as? Int {
            let cx = CGFloat(sx)
            let cy = CGFloat(sy)
            if cx >= screenFrame.minX - w + 120 && cx <= screenFrame.maxX - 120 &&
               cy >= screenFrame.minY - h + 120 && cy <= screenFrame.maxY - 80 {
                x = cx
                y = cy
            }
        }

        let rect = NSRect(x: x, y: y, width: w, height: h)
        let style: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
        window = NSWindow(contentRect: rect, styleMask: style, backing: .buffered, defer: false)
        window.title = "萤窗 Glowworm · 期末复习小窗"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovableByWindowBackground = false
        window.minSize = NSSize(width: 370, height: 500)
        window.delegate = self
        window.level = pinned ? .floating : .normal
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "nativeHost")
        let bridgeJS = WKUserScript(
            source: "window.__NATIVE_MAC_WINDOW__ = true;",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        config.userContentController.addUserScript(bridgeJS)

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        window.contentView?.addSubview(webView)

        if let url = URL(string: targetURL) {
            webView.load(URLRequest(url: url))
        }

        writeLock()
        NSApp.setActivationPolicy(.regular)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func windowDidResize(_ notification: Notification) {
        scheduleGeometrySave()
    }

    func windowDidMove(_ notification: Notification) {
        scheduleGeometrySave()
    }

    func windowWillClose(_ notification: Notification) {
        saveWindowGeometry()
        removeLock()
        NSApp.terminate(nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        saveWindowGeometry()
        removeLock()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "nativeHost",
              let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }

        switch type {
        case "setPin":
            let pin = (body["pinned"] as? Bool) ?? false
            window.level = pin ? .floating : .normal
        case "copyText":
            if let text = body["text"] as? String {
                let pb = NSPasteboard.general
                pb.clearContents()
                pb.setString(text, forType: .string)
            }
        case "revealPath":
            if let path = body["path"] as? String {
                let url = URL(fileURLWithPath: path)
                NSWorkspace.shared.activateFileViewerSelecting([url])
            }
        default:
            break
        }
    }
}

let args = CommandLine.arguments
let skillRoot = URL(fileURLWithPath: args[0]).resolvingSymlinksInPath()
    .deletingLastPathComponent().deletingLastPathComponent().path
let urlArg = args.count > 1 ? args[1] : "http://127.0.0.1:18765"
let prefsArg = args.count > 2 ? args[2] : (skillRoot + "/.user_ui_prefs.json")
let lockArg = args.count > 3 ? args[3] : (skillRoot + "/.window_lock.json")

let app = NSApplication.shared
let delegate = AppDelegate(targetURL: urlArg, prefsPath: prefsArg, lockPath: lockArg)
app.delegate = delegate
app.run()
