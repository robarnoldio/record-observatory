// Straightens and crops one sleeve photo and reads its text, using macOS's Vision framework.
//
//   cover-scan <photo> <crop.jpg> <extra degrees clockwise: 0|90|180|270> <corners> [<size> <out.jpg>]...
//
// <corners> is "auto", or eight fractions "x,y,..." from the top left of the upright photo (TL, TR, BR, BL)
// picked by hand. A <size> of 0 writes the whole upright photo, 1000 pixels high, to pick them on.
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

func straighten(_ r: VNRectangleObservation) -> CIImage {
    let fix = CIFilter.perspectiveCorrection()
    fix.inputImage = image
    fix.topLeft = point(r.topLeft)
    fix.topRight = point(r.topRight)
    fix.bottomLeft = point(r.bottomLeft)
    fix.bottomRight = point(r.bottomRight)
    let out = fix.outputImage!
    return out.transformed(by: CGAffineTransform(translationX: -out.extent.minX, y: -out.extent.minY))
}
func skew(_ i: CIImage) -> CGFloat { abs(i.extent.width / i.extent.height - 1) }

let picked = args[4].split(separator: ",").compactMap { Double($0) }
var best: CIImage? = nil
if picked.count == 8 {
    func corner(_ i: Int) -> CGPoint { CGPoint(x: picked[i] * size.width, y: (1 - picked[i + 1]) * size.height) }
    let fix = CIFilter.perspectiveCorrection()
    fix.inputImage = image
    fix.topLeft = corner(0)
    fix.topRight = corner(2)
    fix.bottomRight = corner(4)
    fix.bottomLeft = corner(6)
    let out = fix.outputImage!
    best = out.transformed(by: CGAffineTransform(translationX: -out.extent.minX, y: -out.extent.minY))
} else {
    best = (rectangles.results ?? []).max(by: { area($0) < area($1) }).map(straighten)
}

// The rectangle detector misses some sleeves outright (busy fronts especially) and settles on a printed panel
// in others. Document segmentation gets those, so it is tried when there is nothing or the result is not square.
if picked.count != 8 && best.map({ skew($0) > 0.04 }) ?? true {
    let document = VNDetectDocumentSegmentationRequest()
    try VNImageRequestHandler(ciImage: image).perform([document])
    if let r = document.results?.first, area(r) > 0.3 {
        let other = straighten(r)
        if best.map({ skew(other) < skew($0) }) ?? true { best = other }
    }
}

let found = best != nil
let sleeve = best ?? image  // nothing detected: keep the whole frame, and say so

let text = VNRecognizeTextRequest()
text.recognitionLevel = .accurate
try VNImageRequestHandler(ciImage: sleeve).perform([text])
let lines = (text.results ?? []).compactMap { $0.topCandidates(1).first?.string }

let scale = min(1, 800 / max(sleeve.extent.width, sleeve.extent.height))
let small = sleeve.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
try CIContext().writeJPEGRepresentation(of: small, to: URL(fileURLWithPath: args[2]), colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)

for i in stride(from: 5, to: args.count - 1, by: 2) {
    let side = CGFloat(Int(args[i])!)
    if side == 0 {
        let whole = image.transformed(by: CGAffineTransform(scaleX: 1000 / size.height, y: 1000 / size.height))
        try CIContext().writeJPEGRepresentation(of: whole, to: URL(fileURLWithPath: args[i + 1]), colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
        continue
    }
    let resize = CIFilter.lanczosScaleTransform()  // a plain transform aliases at these reductions
    resize.inputImage = sleeve.clampedToExtent()
    resize.scale = Float(side / sleeve.extent.height)
    resize.aspectRatio = Float(sleeve.extent.height / sleeve.extent.width)
    let square = resize.outputImage!.cropped(to: CGRect(x: 0, y: 0, width: side, height: side)).settingProperties([:])
    try CIContext().writeJPEGRepresentation(of: square, to: URL(fileURLWithPath: args[i + 1]), colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
}

let result: [String: Any] = ["found": found, "ratio": Double(sleeve.extent.width / sleeve.extent.height), "lines": lines]
print(String(data: try JSONSerialization.data(withJSONObject: result), encoding: .utf8)!)
