// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "AssemblyGuide",
    platforms: [.macOS(.v13)],
    targets: [.executableTarget(name: "AssemblyGuide", path: "Sources/AssemblyGuide")]
)
