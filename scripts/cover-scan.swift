// Straightens and crops one sleeve photo and reads its text, using macOS's Vision framework.
//
//   cover-scan <photo> <crop.jpg> <extra degrees clockwise: 0|90|180|270> [<size> <out.jpg>]...
//
// Each <size> <out.jpg> pair also writes a square copy that many pixels wide, without metadata, for publishing.
//
// Prints JSON: { "found": bool, "ratio": width/height, "lines": [text] }. A landscape photo is first turned
// 90 degrees clockwise (the sleeve's top faces left on the copy stand). The photo is only read.
import Foundation
import Vision
import CoreImage
import CoreImage.CIFilterBuiltins

let args = CommandLine.arguments
var image = CIImage(contentsOf: URL(fileURLWithPath: args[1]), options: [.applyOrientationProperty: true])!
if image.extent.width > image.extent.height { image = image.oriented(.right) }
switch Int(args[3]) ?? 0 {
case 90: image = image.oriented(.right)
case 180: image = image.oriented(.down)
case 270: image = image.oriented(.left)
default: break
}
image = image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))

let rectangles = VNDetectRectanglesRequest()
rectangles.minimumAspectRatio = 0.85
rectangles.maximumAspectRatio = 1.0
rectangles.minimumSize = 0.4
rectangles.maximumObservations = 10
rectangles.minimumConfidence = 0.2
rectangles.quadratureTolerance = 10
try VNImageRequestHandler(ciImage: image).perform([rectangles])

let size = image.extent.size
func point(_ p: CGPoint) -> CGPoint { CGPoint(x: p.x * size.width, y: p.y * size.height) }
func area(_ r: VNRectangleObservation) -> CGFloat { r.boundingBox.width * r.boundingBox.height }

var sleeve = image  // nothing detected: keep the whole frame, and say so
var found = false
if let r = (rectangles.results ?? []).max(by: { area($0) < area($1) }) {
    let fix = CIFilter.perspectiveCorrection()
    fix.inputImage = image
    fix.topLeft = point(r.topLeft)
    fix.topRight = point(r.topRight)
    fix.bottomLeft = point(r.bottomLeft)
    fix.bottomRight = point(r.bottomRight)
    let out = fix.outputImage!
    sleeve = out.transformed(by: CGAffineTransform(translationX: -out.extent.minX, y: -out.extent.minY))
    found = true
}

let text = VNRecognizeTextRequest()
text.recognitionLevel = .accurate
try VNImageRequestHandler(ciImage: sleeve).perform([text])
let lines = (text.results ?? []).compactMap { $0.topCandidates(1).first?.string }

let scale = min(1, 800 / max(sleeve.extent.width, sleeve.extent.height))
let small = sleeve.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
try CIContext().writeJPEGRepresentation(of: small, to: URL(fileURLWithPath: args[2]), colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)

for i in stride(from: 4, to: args.count - 1, by: 2) {
    let side = CGFloat(Int(args[i])!)
    let resize = CIFilter.lanczosScaleTransform()  // a plain transform aliases at these reductions
    resize.inputImage = sleeve.clampedToExtent()
    resize.scale = Float(side / sleeve.extent.height)
    resize.aspectRatio = Float(sleeve.extent.height / sleeve.extent.width)
    let square = resize.outputImage!.cropped(to: CGRect(x: 0, y: 0, width: side, height: side)).settingProperties([:])
    try CIContext().writeJPEGRepresentation(of: square, to: URL(fileURLWithPath: args[i + 1]), colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
}

let result: [String: Any] = ["found": found, "ratio": Double(sleeve.extent.width / sleeve.extent.height), "lines": lines]
print(String(data: try JSONSerialization.data(withJSONObject: result), encoding: .utf8)!)
