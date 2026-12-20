// Reference window for perf-probe calibration: redraws on every display frame, so any frame the
// capture misses is the capture's (or the machine's) noise, not a renderer's.
import AppKit
import QuartzCore

let args = CommandLine.arguments
let x = args.count > 1 ? Double(args[1])! : 3000
let y = args.count > 2 ? Double(args[2])! : 3000
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let window = NSWindow(contentRect: NSRect(x: x, y: y, width: 640, height: 410), styleMask: [.titled], backing: .buffered, defer: false)
window.title = "perf-probe pacer"
let view = NSView(frame: window.contentView!.bounds)
view.wantsLayer = true
window.contentView = view
window.orderFrontRegardless()
window.setFrameOrigin(NSPoint(x: x, y: y))
var tick = 0
final class Driver: NSObject { @objc func step(_ link: CADisplayLink) {
  tick += 1
  CATransaction.begin(); CATransaction.setDisableActions(true)
  view.layer!.backgroundColor = CGColor(gray: CGFloat(tick % 2 == 0 ? 0.2 : 0.8), alpha: 1)
  CATransaction.commit()
} }
let driver = Driver()
let link = view.displayLink(target: driver, selector: #selector(Driver.step(_:)))
link.add(to: .main, forMode: .common)
app.run()
