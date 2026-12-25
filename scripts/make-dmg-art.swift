// Draws the picture behind the icons in the Mac disk image: drag the app into Applications.
// swift scripts/make-dmg-art.swift <output folder>   ->  dmg.png, dmg@2x.png
import AppKit
let W: CGFloat = 640, H: CGFloat = 400
for k in [1, 2] as [CGFloat] {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(W * k), pixelsHigh: Int(H * k), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let c = NSGraphicsContext.current!.cgContext; c.scaleBy(x: k, y: k)
    // a middle grey-blue: Finder writes the icon names in black or white depending on the Mac's appearance, and both show on it
    c.setFillColor(CGColor(srgbRed: 0.47, green: 0.51, blue: 0.57, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: W, height: H))
    func text(_ s: String, _ size: CGFloat, _ weight: NSFont.Weight, _ y: CGFloat) {
        let a = NSAttributedString(string: s, attributes: [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: NSColor.white]); a.draw(at: CGPoint(x: (W - a.size().width) / 2, y: y))
    }
    text("Drag Assembly Guide into Applications", 22, .semibold, 334)
    // places for the two icons, 200 points from the top
    c.setStrokeColor(CGColor(gray: 1, alpha: 0.55)); c.setLineWidth(2); c.setLineDash(phase: 0, lengths: [7, 6])
    c.addPath(CGPath(roundedRect: CGRect(x: 395, y: 120, width: 150, height: 172), cornerWidth: 22, cornerHeight: 22, transform: nil)); c.strokePath(); c.setLineDash(phase: 0, lengths: [])
    // the guide's own red arrow with a white edge, curving over
    let path = CGMutablePath(); path.move(to: CGPoint(x: 252, y: 212)); path.addQuadCurve(to: CGPoint(x: 362, y: 214), control: CGPoint(x: 306, y: 258))
    let head = CGMutablePath(); head.addLines(between: [CGPoint(x: 384, y: 196), CGPoint(x: 350, y: 201), CGPoint(x: 372, y: 230)]); head.closeSubpath()
    c.setLineCap(.round); c.setLineJoin(.round)
    let red = CGColor(srgbRed: 0.85, green: 0.28, blue: 0.17, alpha: 1), white = CGColor(gray: 1, alpha: 1)
    c.setStrokeColor(white); c.setFillColor(white); c.setLineWidth(15); c.addPath(path); c.strokePath(); c.setLineWidth(7); c.addPath(head); c.drawPath(using: .fillStroke)
    c.setStrokeColor(red); c.setFillColor(red); c.setLineWidth(8); c.addPath(path); c.strokePath(); c.addPath(head); c.fillPath()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1] + (k == 1 ? "/dmg.png" : "/dmg@2x.png")))
}
