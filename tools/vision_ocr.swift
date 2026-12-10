// Reads text in images with Apple's Vision framework, for tools/text_twins.py.
// Usage: swift tools/vision_ocr.swift <image>...
// Prints one JSON line per image: {"file", "lang" (dominant language code, or null), "lines": [{"text", "conf", "box"}]},
// box being [x, y, w, h] as fractions of the image with the origin at the top left.
import AppKit
import Foundation
import NaturalLanguage
import Vision

let languages = ["en-US", "ja-JP", "zh-Hans", "zh-Hant", "ko-KR", "es-ES", "pt-BR", "fr-FR", "de-DE", "it-IT", "ru-RU"]

func emit(_ obj: [String: Any]) {
    let data = try! JSONSerialization.data(withJSONObject: obj, options: [])
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}

for path in CommandLine.arguments.dropFirst() {
    autoreleasepool {
        guard let image = NSImage(contentsOfFile: path),
              let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
            emit(["file": path, "error": "unreadable"])
            return
        }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = languages
        request.automaticallyDetectsLanguage = true
        request.usesLanguageCorrection = true
        do {
            try VNImageRequestHandler(cgImage: cg, options: [:]).perform([request])
        } catch {
            emit(["file": path, "error": "\(error)"])
            return
        }
        var lines: [[String: Any]] = []
        var all = ""
        for obs in request.results ?? [] {
            guard let top = obs.topCandidates(1).first else { continue }
            let b = obs.boundingBox
            lines.append(["text": top.string, "conf": top.confidence,
                          "box": [b.minX, 1 - b.maxY, b.width, b.height]])
            all += top.string + "\n"
        }
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(all)
        emit(["file": path, "lang": recognizer.dominantLanguage?.rawValue ?? NSNull(), "lines": lines])
    }
}
