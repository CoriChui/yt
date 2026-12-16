// face <image>... : prints "path<TAB>count" for each image, the number of faces Apple Vision finds (on device).
// An image it cannot read prints "path<TAB>ERROR: cannot read".
import Foundation
import Vision
import AppKit

for path in CommandLine.arguments.dropFirst() {
  guard let img = NSImage(contentsOfFile: path),
        let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    print("\(path)\tERROR: cannot read"); continue
  }
  let req = VNDetectFaceRectanglesRequest()
  do { try VNImageRequestHandler(cgImage: cg).perform([req]) } catch {
    print("\(path)\tERROR: cannot read"); continue
  }
  print("\(path)\t\((req.results ?? []).count)")
}
