import AppKit
import PDFKit
import UniformTypeIdentifiers
import WebKit

/// Turns the laid-out pages into a real PDF, using a second, off-screen web view.
final class PDFMaker: NSObject, WKNavigationDelegate {
    private var web: WKWebView!
    private var done: ((Result<Data, Error>) -> Void)?
    private var count = 0, size = CGSize.zero

    func make(html: String, count: Int, size: CGSize, done: @escaping (Result<Data, Error>) -> Void) {
        self.count = count; self.size = size; self.done = done
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: size.width, height: size.height * CGFloat(count)))
        web.navigationDelegate = self
        web.loadHTMLString(html, baseURL: nil)
    }
    func webView(_ v: WKWebView, didFinish n: WKNavigation!) {
        // every picture must be decoded before the page is captured
        v.callAsyncJavaScript("await Promise.all([...document.images].map(i => i.decode().catch(() => {}))); await document.fonts.ready", in: nil, in: .page) { [self] _ in page(0, PDFDocument()) }
    }
    func webView(_ v: WKWebView, didFail n: WKNavigation!, withError e: Error) { finish(.failure(e)) }
    func webView(_ v: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { finish(.failure(e)) }

    private func page(_ i: Int, _ out: PDFDocument) {
        guard i < count else {
            guard let d = Self.shrink(out) else { return finish(.failure(CocoaError(.fileWriteUnknown))) }
            return finish(.success(d))
        }
        let c = WKPDFConfiguration()
        c.rect = CGRect(x: 0, y: size.height * CGFloat(i), width: size.width, height: size.height)
        web.createPDF(configuration: c) { [self] r in
            switch r {
            case .failure(let e): finish(.failure(e))
            case .success(let d):
                guard let p = PDFDocument(data: d)?.page(at: 0) else { return finish(.failure(CocoaError(.fileWriteUnknown))) }
                out.insert(p, at: out.pageCount); page(i + 1, out)
            }
        }
    }
    /// Page layout is in screen pixels (96 per inch); paper is in points (72 per inch).
    private static func shrink(_ doc: PDFDocument) -> Data? {
        let data = NSMutableData()
        guard let sink = CGDataConsumer(data: data as CFMutableData), let ctx = CGContext(consumer: sink, mediaBox: nil, nil) else { return nil }
        for i in 0..<doc.pageCount {
            guard let p = doc.page(at: i)?.pageRef else { return nil }
            let b = p.getBoxRect(.mediaBox)
            var box = CGRect(x: 0, y: 0, width: b.width * 0.75, height: b.height * 0.75)
            ctx.beginPage(mediaBox: &box)
            ctx.scaleBy(x: 0.75, y: 0.75); ctx.translateBy(x: -b.minX, y: -b.minY)
            ctx.drawPDFPage(p); ctx.endPage()
        }
        ctx.closePDF()
        return data as Data
    }
    private func finish(_ r: Result<Data, Error>) { let d = done; done = nil; web = nil; d?(r) }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKURLSchemeHandler, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var pending: URL?, ready = false
    private let pdf = PDFMaker()
    private let ui = Bundle.main.resourceURL!.appendingPathComponent("ui")
    private let env = ProcessInfo.processInfo.environment
    private lazy var data: URL = {
        let u = env["GUIDE_DATA"].map { URL(fileURLWithPath: $0) }
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Assembly Guide")
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }()
    private lazy var projects: URL = {
        let u = data.appendingPathComponent("projects"); try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true); return u
    }()

    func applicationDidFinishLaunching(_ n: Notification) {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(self, forURLScheme: "guide")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "app")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self; web.uiDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1360, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Assembly Guide"
        window.appearance = NSAppearance(named: .darkAqua)
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(srgbRed: 0x33 / 255, green: 0x33 / 255, blue: 0x36 / 255, alpha: 1)
        web.setValue(false, forKey: "drawsBackground")
        window.contentView = web
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 960, height: 600)
        window.center(); window.setFrameAutosaveName("main")
        buildMenu()
        web.load(URLRequest(url: URL(string: "guide://app/index.html")!))
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ a: NSApplication) -> NSApplication.TerminateReply {
        var answered = false
        let finish = { if !answered { answered = true; a.reply(toApplicationShouldTerminate: true) } }
        web.callAsyncJavaScript("await window.flushSave?.()", in: nil, in: .page) { _ in finish() }
        let t = Timer(timeInterval: 4, repeats: false) { _ in finish() }
        RunLoop.main.add(t, forMode: .common)
        return .terminateLater
    }
    func application(_ a: NSApplication, open urls: [URL]) {
        pending = urls.first
        if ready { js("app.openPending()") }
    }

    // MARK: Requests from the page
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage, replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard let m = message.body as? [String: Any], let op = m["op"] as? String else { return reply(nil, "Bad request") }
        let name = ((m["name"] as? String) ?? "Assembly guide") as NSString
        switch op {
        case "autosave":
            guard let f = m["file"] as? String, f.range(of: "^[a-z0-9]{1,16}\\.(asmguide|json)$", options: .regularExpression) != nil, let d = Data(base64Encoded: m["b64"] as? String ?? "") else { return reply(nil, "Bad request") }
            do { try d.write(to: projects.appendingPathComponent(f), options: .atomic); reply(true, nil) } catch { reply(nil, error.localizedDescription) }
        case "projects":
            let all = (try? FileManager.default.contentsOfDirectory(atPath: projects.path)) ?? []
            reply(all.filter { $0.hasSuffix(".json") }.map { String($0.dropLast(5)) }, nil)
        case "remove":
            guard let id = m["id"] as? String, id.range(of: "^[a-z0-9]{1,16}$", options: .regularExpression) != nil else { return reply(nil, "Bad request") }
            do {
                for ext in ["json", "asmguide"] {
                    let u = projects.appendingPathComponent(id + "." + ext); guard FileManager.default.fileExists(atPath: u.path) else { continue }
                    if env["GUIDE_DATA"] != nil { try FileManager.default.removeItem(at: u) } else { try FileManager.default.trashItem(at: u, resultingItemURL: nil) }
                }
                reply(true, nil)
            } catch { reply(nil, error.localizedDescription) }
        case "retire":      // the single session of older versions, now in the project list
            for ext in ["json", "asmguide"] {
                let u = data.appendingPathComponent("session." + ext), old = data.appendingPathComponent("session-old." + ext)
                if FileManager.default.fileExists(atPath: u.path) { try? FileManager.default.removeItem(at: old); try? FileManager.default.moveItem(at: u, to: old) }
            }
            reply(true, nil)
        case "save":
            guard let d = Data(base64Encoded: m["b64"] as? String ?? "") else { return reply(nil, "Couldn't save.") }
            save(d, name as String, reply)
        case "pdf":
            guard let html = m["html"] as? String, let n = m["count"] as? Int, let w = m["w"] as? Double, let h = m["h"] as? Double else { return reply(nil, "Bad request") }
            pdf.make(html: html, count: n, size: CGSize(width: w, height: h)) { [self] r in
                switch r {
                case .success(let d): save(d, name as String, reply)
                case .failure(let e): reply(nil, "The PDF couldn't be made. \(e.localizedDescription)")
                }
            }
        default: reply(nil, "Unknown request")
        }
    }
    private func save(_ d: Data, _ name: String, _ reply: @escaping (Any?, String?) -> Void) {
        let write = { (u: URL) in do { try d.write(to: u, options: .atomic); reply(u.path, nil) } catch { reply(nil, error.localizedDescription) } }
        if env["GUIDE_DATA"] != nil { return write(data.appendingPathComponent(name)) }     // tests: no save dialog
        let p = NSSavePanel()
        p.nameFieldStringValue = name; p.canCreateDirectories = true
        p.beginSheetModal(for: window) { r in
            guard r == .OK, let u = p.url else { return reply(false, nil) }
            write(u)
            if ["pdf", "mp4"].contains(u.pathExtension) { NSWorkspace.shared.open(u) }
        }
    }

    // MARK: Files for the page
    func webView(_ v: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!, name = url.lastPathComponent
        var file: URL? = ui.appendingPathComponent(name)
        if url.path.hasPrefix("/session/") { file = data.appendingPathComponent(name) }
        if url.path.hasPrefix("/projects/") { file = projects.appendingPathComponent(name) }
        if url.path.hasPrefix("/pending/") { file = pending; pending = nil }
        guard let file, let d = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: nil, headerFields: nil)!); task.didFinish(); return
        }
        let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": mime + (mime.hasPrefix("text/") ? "; charset=utf-8" : ""), "Content-Length": "\(d.count)"])!)
        task.didReceive(d); task.didFinish()
    }
    func webView(_ v: WKWebView, stop task: WKURLSchemeTask) {}
    func webView(_ v: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let s = a.request.url?.scheme; decisionHandler(s == "guide" || s == "about" ? .allow : .cancel)
    }
    func webView(_ v: WKWebView, didFinish n: WKNavigation!) {
        ready = true
        // tests only: run a script inside the real app, print what it returns, quit
        guard env["GUIDE_DATA"] != nil, let f = env["GUIDE_TEST_JS"], let s = try? String(contentsOfFile: f, encoding: .utf8) else { return }
        v.callAsyncJavaScript(s, in: nil, in: .page) { r in print("test script:", r); fflush(stdout); NSApp.terminate(nil) }
    }
    func webView(_ v: WKWebView, runOpenPanelWith o: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping ([URL]?) -> Void) {
        let p = NSOpenPanel(); p.allowsMultipleSelection = o.allowsMultipleSelection
        p.beginSheetModal(for: window) { r in done(r == .OK ? p.urls : nil) }
    }
    func webView(_ v: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "Continue"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window) { done($0 == .alertFirstButtonReturn) }
    }

    // MARK: Menus
    private func js(_ s: String) { web.evaluateJavaScript(s + "; 0") }
    @objc private func new() { js("app.fresh()") }
    @objc private func openFile() { web.evaluateJavaScript("app.open(); 0") }
    @objc private func saveFile() { js("app.save()") }
    @objc private func export() { js("app.pdf()") }
    @objc private func exportVideo() { js("app.video()") }
    @objc private func licenses() { NSWorkspace.shared.open(Bundle.main.resourceURL!.appendingPathComponent("Open Source Licenses.txt")) }
    @objc private func undoEdit() { js("app.undo()") }
    @objc private func redoEdit() { js("app.redo()") }
    private func buildMenu() {
        let main = NSMenu()
        func menu(_ t: String, _ items: [NSMenuItem]) { let top = NSMenuItem(), m = NSMenu(title: t); items.forEach(m.addItem); top.submenu = m; main.addItem(top) }
        func item(_ t: String, _ a: Selector?, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command, mine: Bool = false) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mods; if mine { i.target = self }; return i
        }
        menu("Assembly Guide", [item("About Assembly Guide", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), item("Open Source Licenses", #selector(licenses), mine: true), .separator(), item("Hide Assembly Guide", #selector(NSApplication.hide(_:)), "h"), .separator(), item("Quit Assembly Guide", #selector(NSApplication.terminate(_:)), "q")])
        menu("File", [item("New Project", #selector(new), "n", mine: true), item("Open or Add Files…", #selector(openFile), "o", mine: true), .separator(), item("Save Project…", #selector(saveFile), "s", mine: true), item("Export PDF…", #selector(export), "e", mine: true), item("Export Video…", #selector(exportVideo), "e", [.command, .shift], mine: true), .separator(), item("Close", #selector(NSWindow.performClose(_:)), "w")])
        menu("Edit", [item("Undo", #selector(undoEdit), "z", mine: true), item("Redo", #selector(redoEdit), "z", [.command, .shift], mine: true), .separator(), item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"), item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")])
        menu("Window", [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])])
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared, delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
