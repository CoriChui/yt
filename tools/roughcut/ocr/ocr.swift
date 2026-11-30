// ocr [--lang <code>]... <image>... : prints "path<TAB>text line<TAB>x,y,w,h" for each recognized
// line (Apple Vision, on device). The box is in 0..1 of the image, origin top left.
import Foundation
import Vision
import AppKit

var args = Array(CommandLine.arguments.dropFirst())
var extraLanguages: [String] = []
while args.count >= 2 && args[0] == "--lang" {
  extraLanguages.append(args[1])
  args.removeFirst(2)
}

// A letter outside the Latin script (Latin letters end at U+024F). Punctuation such as the
// middle dot Vision reads for a bullet does not count.
func hasNonLatinLetter(_ s: String) -> Bool {
  return s.unicodeScalars.contains { $0.value > 0x024F && CharacterSet.letters.contains($0) }
}

for path in args {
  guard let img = NSImage(contentsOfFile: path),
        let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    print("\(path)\tERROR: cannot read"); continue
  }
  let req = VNRecognizeTextRequest()
  req.recognitionLevel = .accurate
  req.usesLanguageCorrection = false
  // One more pass per extra language (privacy.ocrLanguages), so leak words written in another
  // script are seen. Only its lines with a non-Latin letter are added; every other line comes from
  // the default pass above, unchanged. (Tested 2026-11-07: letting Vision detect the language
  // itself garbled small English labels.)
  let extra: [VNRecognizeTextRequest] = extraLanguages.map { lang in
    let r = VNRecognizeTextRequest()
    r.recognitionLevel = .accurate
    r.usesLanguageCorrection = false
    r.recognitionLanguages = [lang]
    return r
  }
  // a failed pass must not look like a frame with no text
  do { try VNImageRequestHandler(cgImage: cg).perform([req] + extra) } catch {
    print("\(path)\tERROR: cannot read"); continue
  }
  let other = extra.flatMap { r in
    (r.results ?? []).filter { o in hasNonLatinLetter(o.topCandidates(1).first?.string ?? "") }
  }
  // top to bottom, left to right
  let obs = ((req.results ?? []) + other).sorted {
    abs($0.boundingBox.midY - $1.boundingBox.midY) > 0.01 ? $0.boundingBox.midY > $1.boundingBox.midY : $0.boundingBox.minX < $1.boundingBox.minX
  }
  for o in obs {
    guard let t = o.topCandidates(1).first?.string else { continue }
    let b = o.boundingBox
    print("\(path)\t\(t)\t\(b.minX),\(1 - b.maxY),\(b.width),\(b.height)")
  }
}
