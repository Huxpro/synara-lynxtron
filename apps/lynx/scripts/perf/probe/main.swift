// perf-probe: renderer-neutral frame capture and OS-level input for the Electron/Lynx benchmark.
// Reads one JSON command per stdin line, writes one JSON reply per stdout line.
// Times are milliseconds on the Unix epoch, derived from mach time so they line up with Date.now().
import AppKit
import CoreMedia
import Foundation
import ScreenCaptureKit

setvbuf(stdout, nil, _IOLBF, 0)
_ = NSApplication.shared
var timebase = mach_timebase_info_data_t()
mach_timebase_info(&timebase)
let machAtStart = mach_absolute_time()
let epochAtStart = Date().timeIntervalSince1970 * 1000
func machToEpochMs(_ t: UInt64) -> Double {
  let delta = Double(Int64(t) - Int64(machAtStart)) * Double(timebase.numer) / Double(timebase.denom) / 1e6
  return epochAtStart + delta
}
func nowMs() -> Double { machToEpochMs(mach_absolute_time()) }

let out = FileHandle.standardOutput
let outLock = NSLock()
func reply(_ object: [String: Any]) {
  outLock.lock(); defer { outLock.unlock() }
  let data = try! JSONSerialization.data(withJSONObject: object)
  out.write(data); out.write("\n".data(using: .utf8)!)
}

final class Capture: NSObject, SCStreamOutput, SCStreamDelegate {
  let id: String
  let thumbWidth: Int
  let thumbHeight: Int
  var roi: CGRect? = nil
  var pixelDiff = false
  var quietPx = 50
  var lastChange: Double = 0
  var lastFull: [UInt8]? = nil
  var stream: SCStream?
  var frames: [[String: Any]] = []
  var idle = 0
  var lastThumb: [UInt8]? = nil
  let lock = NSLock()
  let queue = DispatchQueue(label: "capture")
  var error: String?
  init(id: String, thumbWidth: Int, thumbHeight: Int) {
    self.id = id; self.thumbWidth = thumbWidth; self.thumbHeight = thumbHeight
  }
  func stream(_ stream: SCStream, didStopWithError error: Error) { self.error = String(describing: error) }
  func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .screen,
      let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
      let info = attachments.first,
      let raw = info[.status] as? Int, let status = SCFrameStatus(rawValue: raw)
    else { return }
    if status != .complete { lock.lock(); idle += 1; lock.unlock(); return }
    let display = (info[.displayTime] as? UInt64).map(machToEpochMs) ?? nowMs()
    var entry: [String: Any] = ["t": display, "arrived": nowMs()]
    if let pixels = CMSampleBufferGetImageBuffer(sample) {
      let thumb = downsample(pixels)
      entry["thumb"] = Data(thumb).base64EncodedString()
      if pixelDiff {
        let full = grey(pixels)
        if let last = lastFull, last.count == full.count {
          var changed = 0
          for i in 0..<full.count where abs(Int(full[i]) - Int(last[i])) > 24 { changed += 1 }
          entry["changedPx"] = changed
          if changed >= quietPx { lock.lock(); lastChange = display; lock.unlock() }
        }
        lastFull = full
      }
      if let last = lastThumb { entry["diff"] = meanDiff(last, thumb) }
      lastThumb = thumb
    }
    if let rects = info[.dirtyRects] as? [NSDictionary] {
      var area = 0.0
      for r in rects { if let rect = CGRect(dictionaryRepresentation: r) { area += rect.width * rect.height } }
      entry["dirty"] = area
    }
    lock.lock(); frames.append(entry); lock.unlock()
  }
  // Every pixel of the region in grey, for changes too small for the thumbnail (a digit in a line).
  func grey(_ buffer: CVPixelBuffer) -> [UInt8] {
    CVPixelBufferLockBaseAddress(buffer, .readOnly); defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    let fullW = CVPixelBufferGetWidth(buffer), fullH = CVPixelBufferGetHeight(buffer)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    let base = CVPixelBufferGetBaseAddress(buffer)!.assumingMemoryBound(to: UInt8.self)
    let r = roi ?? CGRect(x: 0, y: 0, width: 1, height: 1)
    let x0 = min(fullW - 1, max(0, Int(r.origin.x * Double(fullW)))), y0 = min(fullH - 1, max(0, Int(r.origin.y * Double(fullH))))
    let w = max(1, min(fullW - x0, Int(r.width * Double(fullW)))), h = max(1, min(fullH - y0, Int(r.height * Double(fullH))))
    var out = [UInt8](repeating: 0, count: w * h)
    for y in 0..<h {
      let row = base + (y0 + y) * stride + x0 * 4
      for x in 0..<w {
        let p = row + x * 4
        out[y * w + x] = UInt8((Int(p[0]) * 29 + Int(p[1]) * 150 + Int(p[2]) * 77) >> 8)
      }
    }
    return out
  }
  // Grayscale average-pooled thumbnail: enough to tell blank, changed and settled frames apart.
  func downsample(_ buffer: CVPixelBuffer) -> [UInt8] {
    CVPixelBufferLockBaseAddress(buffer, .readOnly); defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    let fullW = CVPixelBufferGetWidth(buffer), fullH = CVPixelBufferGetHeight(buffer)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    var base = CVPixelBufferGetBaseAddress(buffer)!.assumingMemoryBound(to: UInt8.self)
    var w = fullW, h = fullH
    if let r = roi {
      let x0 = min(fullW - 1, max(0, Int(r.origin.x * Double(fullW)))), y0 = min(fullH - 1, max(0, Int(r.origin.y * Double(fullH))))
      w = max(1, min(fullW - x0, Int(r.width * Double(fullW)))); h = max(1, min(fullH - y0, Int(r.height * Double(fullH))))
      base = base + y0 * stride + x0 * 4
    }
    var thumb = [UInt8](repeating: 0, count: thumbWidth * thumbHeight)
    for ty in 0..<thumbHeight {
      for tx in 0..<thumbWidth {
        let x0 = tx * w / thumbWidth, x1 = max(x0 + 1, (tx + 1) * w / thumbWidth)
        let y0 = ty * h / thumbHeight, y1 = max(y0 + 1, (ty + 1) * h / thumbHeight)
        var sum = 0, count = 0
        var y = y0
        while y < y1 {
          var x = x0
          while x < x1 {
            let p = base + y * stride + x * 4
            sum += (Int(p[0]) * 29 + Int(p[1]) * 150 + Int(p[2]) * 77) >> 8
            count += 1; x += 2
          }
          y += 2
        }
        thumb[ty * thumbWidth + tx] = UInt8(sum / max(1, count))
      }
    }
    return thumb
  }
  func meanDiff(_ a: [UInt8], _ b: [UInt8]) -> Double {
    var s = 0
    for i in 0..<a.count { s += abs(Int(a[i]) - Int(b[i])) }
    return Double(s) / Double(a.count)
  }
}

var captures: [String: Capture] = [:]

func shareable() async throws -> SCShareableContent {
  try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
}

func windowsFor(pid: Int32) async throws -> [SCWindow] {
  try await shareable().windows.filter { $0.owningApplication?.processID == pid && $0.windowLayer == 0 }
}

func describe(_ w: SCWindow) -> [String: Any] {
  windowFrames[Int(w.windowID)] = w.frame
  return ["id": w.windowID, "pid": w.owningApplication?.processID ?? 0, "title": w.title ?? "",
   "x": w.frame.origin.x, "y": w.frame.origin.y, "width": w.frame.width, "height": w.frame.height,
   "onScreen": w.isOnScreen, "layer": w.windowLayer]
}

func biggestWindow(pids: [Int32]) async throws -> SCWindow? {
  let all = try await shareable().windows.filter {
    guard let pid = $0.owningApplication?.processID else { return false }
    return pids.contains(pid) && $0.windowLayer == 0 && $0.frame.width > 200 && $0.frame.height > 200
  }
  return all.max { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }
}

// Background input the way Owl's computer use (cua-driver) delivers it: SkyLight's per-pid post, the
// window-local point, and the window-routing fields Chromium and AppKit read for an inactive window.
let skylight = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_LAZY | RTLD_GLOBAL)
func symbol<T>(_ name: String, _ type: T.Type) -> T? {
  guard let pointer = dlsym(UnsafeMutableRawPointer(bitPattern: -2), name) else { return nil }
  return unsafeBitCast(pointer, to: type)
}
typealias PostToPid = @convention(c) (pid_t, CGEvent) -> Void
typealias SetWindowLocation = @convention(c) (CGEvent, Double, Double) -> Void
let slPostToPid = symbol("SLEventPostToPid", PostToPid.self)
let setWindowLocation = symbol("CGEventSetWindowLocation", SetWindowLocation.self)
var windowFrames: [Int: CGRect] = [:]
var postMode = "skylight"
func place(_ e: CGEvent, pid: Int32, windowId: Int, x: Double, y: Double) {
  e.location = CGPoint(x: x, y: y)
  if let frame = windowFrames[windowId] { setWindowLocation?(e, x - frame.origin.x, y - frame.origin.y) }
  for field: UInt32 in [51, 91, 92] { e.setIntegerValueField(CGEventField(rawValue: field)!, value: Int64(windowId)) }
  e.setIntegerValueField(CGEventField(rawValue: 40)!, value: Int64(pid))
}
func post(_ e: CGEvent, pid: Int32) {
  if postMode != "public", let sl = slPostToPid { sl(pid, e) }
  if postMode != "skylight" || slPostToPid == nil { e.postToPid(pid) }
}
func postMove(pid: Int32, windowId: Int, x: Double, y: Double) {
  guard let e = CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left) else { return }
  place(e, pid: pid, windowId: windowId, x: x, y: y)
  post(e, pid: pid)
}

func postScroll(pid: Int32, windowId: Int, x: Double, y: Double, dy: Int32, phase: Int64) {
  guard let e = CGEvent(scrollWheelEvent2Source: CGEventSource(stateID: .hidSystemState), units: .pixel, wheelCount: 1, wheel1: dy, wheel2: 0, wheel3: 0) else { return }
  place(e, pid: pid, windowId: windowId, x: x, y: y)
  e.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
  e.setIntegerValueField(.scrollWheelEventScrollPhase, value: phase)
  post(e, pid: pid)
}

// Chromium accepts a pid-targeted key only with SkyLight's authentication message attached.
typealias AuthFactory = @convention(c) (AnyClass, Selector, UnsafeMutableRawPointer, Int32, UInt32) -> Unmanaged<AnyObject>?
typealias SetAuth = @convention(c) (CGEvent, AnyObject) -> Void
let msgSend = symbol("objc_msgSend", AuthFactory.self)
let setAuth = symbol("SLEventSetAuthenticationMessage", SetAuth.self)
func attachAuth(_ e: CGEvent, pid: Int32) {
  guard let cls = NSClassFromString("SLSEventAuthenticationMessage"), let msgSend, let setAuth else { return }
  let sel = NSSelectorFromString("messageWithEventRecord:pid:version:")
  guard class_respondsToSelector(object_getClass(cls), sel) else { return }
  let raw = Unmanaged.passUnretained(e).toOpaque()
  for offset in [24, 32, 16] {
    guard let record = raw.load(fromByteOffset: offset, as: UnsafeMutableRawPointer?.self) else { continue }
    if let message = msgSend(cls, sel, record, pid, 0) { setAuth(e, message.takeUnretainedValue()) }
    return
  }
}
func postKey(pid: Int32, keyCode: CGKeyCode, text: String?, down: Bool) {
  guard let e = CGEvent(keyboardEventSource: CGEventSource(stateID: .hidSystemState), virtualKey: keyCode, keyDown: down) else { return }
  e.flags = []
  if let text = text {
    let units = Array(text.utf16)
    e.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
  }
  attachAuth(e, pid: pid)
  if let sl = slPostToPid { sl(pid, e) } else { e.postToPid(pid) }
}

// US layout key codes for the characters the typing workload uses.
let keyCodes: [Character: CGKeyCode] = {
  let letters: [(Character, CGKeyCode)] = [("a",0),("s",1),("d",2),("f",3),("h",4),("g",5),("z",6),("x",7),("c",8),("v",9),("b",11),("q",12),("w",13),("e",14),("r",15),("y",16),("t",17),("o",31),("u",32),("i",34),("p",35),("l",37),("j",38),("k",40),("n",45),("m",46),(" ",49)]
  return Dictionary(uniqueKeysWithValues: letters)
}()

@discardableResult
func postClick(pid: Int32, windowId: Int, x: Double, y: Double) -> Double {
  var downAt = 0.0
  postMove(pid: pid, windowId: windowId, x: x, y: y)
  usleep(30_000)
  for type in [CGEventType.leftMouseDown, .leftMouseUp] {
    guard let e = CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: type, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left) else { continue }
    e.setIntegerValueField(.mouseEventClickState, value: 1)
    place(e, pid: pid, windowId: windowId, x: x, y: y)
    if type == .leftMouseDown { downAt = nowMs() }
    post(e, pid: pid)
    usleep(30_000)
  }
  return downAt
}

func sleepMs(_ ms: Double) async { try? await Task.sleep(nanoseconds: UInt64(max(0, ms) * 1e6)) }

func handle(_ cmd: [String: Any]) async -> [String: Any] {
  let name = cmd["cmd"] as? String ?? ""
  let pids = ((cmd["pids"] as? [Int]) ?? (cmd["pid"] as? Int).map { [$0] } ?? []).map { Int32($0) }
  do {
    switch name {
    case "config":
      if let mode = cmd["postMode"] as? String { postMode = mode }
      return ["postMode": postMode, "skylight": slPostToPid != nil, "windowLocation": setWindowLocation != nil]
    case "now":
      return ["now": nowMs()]
    case "access":
      return ["screen": CGPreflightScreenCaptureAccess(), "accessibility": AXIsProcessTrusted()]
    case "displays":
      var ids = [CGDirectDisplayID](repeating: 0, count: 8); var n: UInt32 = 0
      CGGetOnlineDisplayList(8, &ids, &n)
      return ["displays": (0..<Int(n)).map { i -> [String: Any] in
        let b = CGDisplayBounds(ids[i]); let m = CGDisplayCopyDisplayMode(ids[i])
        return ["id": ids[i], "width": b.width, "height": b.height, "hz": m?.refreshRate ?? 0, "main": CGDisplayIsMain(ids[i]) != 0]
      }]
    case "windows":
      var list: [[String: Any]] = []
      for pid in pids { list += try await windowsFor(pid: pid).map(describe) }
      return ["windows": list]
    case "waitWindow":
      let deadline = nowMs() + (cmd["timeoutMs"] as? Double ?? 30000)
      while nowMs() < deadline {
        if let w = try await biggestWindow(pids: pids) { return ["window": describe(w), "at": nowMs()] }
        await sleepMs(10)
      }
      return ["error": "no window"]
    case "captureStart":
      let id = cmd["id"] as? String ?? "default"
      let windowId = cmd["windowId"] as? Int
      let content = try await shareable()
      guard let window = content.windows.first(where: { windowId != nil ? Int($0.windowID) == windowId! : pids.contains($0.owningApplication?.processID ?? -1) && $0.windowLayer == 0 && $0.frame.width > 200 })
      else { return ["error": "window not found"] }
      let filter = SCContentFilter(desktopIndependentWindow: window)
      let config = SCStreamConfiguration()
      let scale = cmd["scale"] as? Double ?? 0.5
      config.width = Int(window.frame.width * scale)
      config.height = Int(window.frame.height * scale)
      let fps = cmd["fps"] as? Int ?? 120
      config.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(fps))
      config.queueDepth = 8
      config.showsCursor = false
      config.pixelFormat = kCVPixelFormatType_32BGRA
      let capture = Capture(id: id, thumbWidth: cmd["thumbWidth"] as? Int ?? 64, thumbHeight: cmd["thumbHeight"] as? Int ?? 40)
      // Region of interest as fractions of the window, so it does not depend on the capture scale.
      capture.pixelDiff = cmd["pixelDiff"] as? Bool ?? false
      capture.quietPx = cmd["quietPx"] as? Int ?? 50
      if let r = cmd["roi"] as? [String: Double] {
        capture.roi = CGRect(x: r["x"]! / window.frame.width, y: r["y"]! / window.frame.height, width: r["width"]! / window.frame.width, height: r["height"]! / window.frame.height)
      }
      let stream = SCStream(filter: filter, configuration: config, delegate: capture)
      try stream.addStreamOutput(capture, type: .screen, sampleHandlerQueue: capture.queue)
      try await stream.startCapture()
      capture.stream = stream
      captures[id] = capture
      return ["started": nowMs(), "window": describe(window)]
    case "captureMark":
      guard let capture = captures[cmd["id"] as? String ?? "default"] else { return ["error": "no capture"] }
      capture.lock.lock(); let count = capture.frames.count; let lastChange = capture.lastChange; capture.lock.unlock()
      return ["frames": count, "now": nowMs(), "lastChange": lastChange]
    case "captureStop":
      let id = cmd["id"] as? String ?? "default"
      guard let capture = captures.removeValue(forKey: id) else { return ["error": "no capture"] }
      try? await capture.stream?.stopCapture()
      capture.lock.lock(); let frames = capture.frames; let idle = capture.idle; capture.lock.unlock()
      let keepThumbs = cmd["thumbs"] as? Bool ?? true
      return ["frames": keepThumbs ? frames : frames.map { $0.filter { $0.key != "thumb" } }, "idle": idle, "error": capture.error as Any]
    case "snapshot":
      let content = try await shareable()
      guard let window = content.windows.first(where: { Int($0.windowID) == (cmd["windowId"] as? Int ?? -1) }) else { return ["error": "window not found"] }
      let config = SCStreamConfiguration()
      let scale = cmd["scale"] as? Double ?? 1
      config.width = Int(window.frame.width * scale); config.height = Int(window.frame.height * scale)
      config.showsCursor = false
      let image = try await SCScreenshotManager.captureImage(contentFilter: SCContentFilter(desktopIndependentWindow: window), configuration: config)
      let rep = NSBitmapImageRep(cgImage: image)
      try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: cmd["path"] as! String))
      return ["path": cmd["path"] as! String, "width": image.width, "height": image.height]
    case "scroll":
      // A trackpad-style gesture: began, changed × steps, ended; no momentum, so both apps get the same deltas.
      let pid = pids[0]
      let windowId = cmd["windowId"] as? Int ?? 0
      let x = cmd["x"] as? Double ?? 0, y = cmd["y"] as? Double ?? 0
      let steps = cmd["steps"] as? Int ?? 12
      let total = cmd["dy"] as? Double ?? 400
      let interval = cmd["intervalMs"] as? Double ?? 16
      postMove(pid: pid, windowId: windowId, x: x, y: y)
      await sleepMs(30)
      let started = nowMs()
      postScroll(pid: pid, windowId: windowId, x: x, y: y, dy: 0, phase: 1)
      var sent = 0.0
      var posts: [Double] = []
      for step in 1...steps {
        await sleepMs(started + interval * Double(step) - nowMs())
        let target = (total * Double(step) / Double(steps)).rounded()
        posts.append(nowMs())
        postScroll(pid: pid, windowId: windowId, x: x, y: y, dy: Int32(target - sent), phase: 2)
        sent = target
      }
      let lastDelta = nowMs()
      await sleepMs(interval)
      postScroll(pid: pid, windowId: windowId, x: x, y: y, dy: 0, phase: 4)
      // `firstDelta` / `lastDelta` bracket the events that carry movement; `started` is the dy=0 began.
      return ["started": started, "firstDelta": posts.first ?? started, "lastDelta": lastDelta, "posts": posts, "ended": nowMs()]
    case "move":
      postMove(pid: pids[0], windowId: cmd["windowId"] as? Int ?? 0, x: cmd["x"] as? Double ?? 0, y: cmd["y"] as? Double ?? 0)
      return ["at": nowMs()]
    case "click":
      let at = postClick(pid: pids[0], windowId: cmd["windowId"] as? Int ?? 0, x: cmd["x"] as? Double ?? 0, y: cmd["y"] as? Double ?? 0)
      return ["at": at]
    case "type":
      // One key per character, keyCode 0 with the character attached, like an IME-less keyboard.
      let pid = pids[0]
      let text = cmd["text"] as? String ?? ""
      let interval = cmd["intervalMs"] as? Double ?? 120
      var times: [Double] = []
      let started = nowMs()
      for (i, ch) in text.enumerated() {
        await sleepMs(started + interval * Double(i) - nowMs())
        times.append(nowMs())
        let code = keyCodes[ch] ?? 0
        postKey(pid: pid, keyCode: code, text: String(ch), down: true)
        try? await Task.sleep(nanoseconds: 8_000_000)
        postKey(pid: pid, keyCode: code, text: String(ch), down: false)
      }
      return ["keys": times]
    default:
      return ["error": "unknown command \(name)"]
    }
  } catch {
    return ["error": String(describing: error)]
  }
}

Task {
  while let line = readLine() {
    guard let data = line.data(using: .utf8),
      let cmd = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
    var result = await handle(cmd)
    if let seq = cmd["seq"] { result["seq"] = seq }
    reply(result)
  }
  exit(0)
}
RunLoop.main.run()
