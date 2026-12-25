// Draws the app icon: a lid lowering onto a box.
import AppKit
let out = CommandLine.arguments[1]
func draw(_ s: CGFloat) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(s), pixelsHigh: Int(s), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let c = NSGraphicsContext.current!.cgContext; c.scaleBy(x: s / 100, y: s / 100)
    c.addPath(CGPath(roundedRect: CGRect(x: 10, y: 10, width: 80, height: 80), cornerWidth: 18, cornerHeight: 18, transform: nil)); c.setFillColor(NSColor.white.cgColor); c.fillPath()
    func poly(_ p: [(CGFloat, CGFloat)], _ hex: Int) {
        c.move(to: CGPoint(x: p[0].0, y: p[0].1)); p.dropFirst().forEach { c.addLine(to: CGPoint(x: $0.0, y: $0.1)) }; c.closePath()
        c.setFillColor(CGColor(srgbRed: CGFloat(hex >> 16) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1))
        c.setStrokeColor(CGColor(gray: 0.1, alpha: 1)); c.setLineWidth(2); c.setLineJoin(.round); c.drawPath(using: .fillStroke)
    }
    func block(_ y: CGFloat, _ h: CGFloat, _ top: Int, _ l: Int, _ r: Int) {
        poly([(24, y + h), (50, y + h - 13), (50, y - 13), (24, y)], l); poly([(76, y + h), (50, y + h - 13), (50, y - 13), (76, y)], r)
        poly([(24, y + h), (50, y + h + 13), (76, y + h), (50, y + h - 13)], top)
    }
    block(31, 17, 0xE8E8E4, 0xCFCFCA, 0xB4B4AE); block(66, 5, 0xE8654B, 0xD9472B, 0xB53A22)
    return rep.representation(using: .png, properties: [:])!
}
for n in [16, 32, 128, 256, 512] { for k in [1, 2] { try draw(CGFloat(n * k)).write(to: URL(fileURLWithPath: "\(out)/icon_\(n)x\(n)\(k == 2 ? "@2x" : "").png")) } }
