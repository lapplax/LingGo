import Foundation
import Vision
import ImageIO

let rawArgs = Array(CommandLine.arguments.dropFirst())
let cpuOnly = rawArgs.contains("--cpu-only")
let positionalArgs = rawArgs.filter { $0 != "--cpu-only" }

guard positionalArgs.count == 1 || (positionalArgs.count == 2 && positionalArgs[0] == "--json") else {
    FileHandle.standardError.write(Data("usage: vision_ocr [--cpu-only] <image>|--json <image>|--server\n".utf8))
    exit(2)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]
request.usesLanguageCorrection = false
// 默认允许 Neural Engine / GPU 加速；需要规避模拟器 GPU 争抢时传 --cpu-only
request.usesCPUOnly = cpuOnly

struct OcrItem: Codable {
    let text: String
    let confidence: Double
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let px: Int
    let py: Int
    let pw: Int
    let ph: Int
    let cx: Int
    let cy: Int
}

struct OcrPayload: Codable {
    let ok: Bool
    let width: Int
    let height: Int
    let count: Int
    let elapsed_ms: Int
    let items: [OcrItem]
}

func recognizeItems(_ path: String) throws -> (width: Int, height: Int, items: [OcrItem], elapsedMs: Int) {
    let start = Date()
    let url = URL(fileURLWithPath: path)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw NSError(domain: "SanguoOCR", code: 2,
                      userInfo: [NSLocalizedDescriptionKey: "cannot decode image"])
    }
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    let observations = request.results ?? []
    let width = image.width
    let height = image.height
    var items: [OcrItem] = []
    items.reserveCapacity(observations.count)

    for observation in observations {
        guard let candidate = observation.topCandidates(1).first else { continue }
        let box = observation.boundingBox
        // Vision boundingBox uses bottom-left origin; convert to top-left pixel coordinates.
        let px = Int((box.origin.x * Double(width)).rounded())
        let py = Int(((1.0 - box.origin.y - box.size.height) * Double(height)).rounded())
        let pw = Int((box.size.width * Double(width)).rounded())
        let ph = Int((box.size.height * Double(height)).rounded())
        items.append(OcrItem(
            text: candidate.string,
            confidence: Double(candidate.confidence),
            x: box.origin.x,
            y: box.origin.y,
            w: box.size.width,
            h: box.size.height,
            px: px,
            py: py,
            pw: pw,
            ph: ph,
            cx: px + pw / 2,
            cy: py + ph / 2
        ))
    }
    let elapsedMs = Int(Date().timeIntervalSince(start) * 1000)
    return (width, height, items, elapsedMs)
}

func formatRaw(_ width: Int, _ height: Int, _ items: [OcrItem]) -> String {
    var lines = ["pixel size: \(width) x \(height)", "text observations: \(items.count)"]
    for item in items {
        lines.append(String(format: "[x=%.3f y=%.3f w=%.3f h=%.3f] px=(%d,%d %dx%d) c=(%d,%d) conf=%.2f  %@",
                            item.x, item.y, item.w, item.h,
                            item.px, item.py, item.pw, item.ph,
                            item.cx, item.cy,
                            item.confidence, item.text))
    }
    return lines.joined(separator: "\n") + "\n"
}

if positionalArgs[0] == "--server" {
    // Keep the recognition model warm across frames; stdout is JSON-lines only.
    while let line = readLine() {
        var response: [String: Any] = [:]
        do {
            guard let data = line.data(using: .utf8),
                  let input = try JSONSerialization.jsonObject(with: data) as? [String: String],
                  let id = input["id"], let path = input["path"] else {
                throw NSError(domain: "SanguoOCR", code: 2)
            }
            response["id"] = id
            response["path"] = path
            let res = try recognizeItems(path)
            response["width"] = res.width
            response["height"] = res.height
            response["count"] = res.items.count
            response["elapsed_ms"] = res.elapsedMs
            response["raw"] = formatRaw(res.width, res.height, res.items)
            let itemsData = try JSONEncoder().encode(res.items)
            if let itemsJson = try JSONSerialization.jsonObject(with: itemsData) as? [[String: Any]] {
                response["items"] = itemsJson
            }
            response["ok"] = true
        } catch {
            response["ok"] = false
            response["error"] = String(describing: error)
        }
        do {
            var data = try JSONSerialization.data(withJSONObject: response, options: [.sortedKeys])
            data.append(0x0A)
            FileHandle.standardOutput.write(data)
        } catch {
            FileHandle.standardError.write(Data("cannot serialize OCR response: \(error)\n".utf8))
            exit(3)
        }
    }
} else if positionalArgs[0] == "--json" {
    do {
        let res = try recognizeItems(positionalArgs[1])
        let payload = OcrPayload(
            ok: true,
            width: res.width,
            height: res.height,
            count: res.items.count,
            elapsed_ms: res.elapsedMs,
            items: res.items
        )
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        var data = try encoder.encode(payload)
        data.append(0x0A)
        FileHandle.standardOutput.write(data)
    } catch {
        let err: [String: Any] = ["ok": false, "error": String(describing: error)]
        if var data = try? JSONSerialization.data(withJSONObject: err, options: [.sortedKeys]) {
            data.append(0x0A)
            FileHandle.standardOutput.write(data)
        }
        exit(3)
    }
} else {
    do {
        let res = try recognizeItems(positionalArgs[0])
        print(formatRaw(res.width, res.height, res.items), terminator: "")
    } catch {
        FileHandle.standardError.write(Data("Vision failed: \(error)\n".utf8))
        exit(3)
    }
}
