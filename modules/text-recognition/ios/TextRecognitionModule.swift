import ExpoModulesCore
import UIKit
import Vision

public class TextRecognitionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TextRecognition")

    AsyncFunction("recognizeAsync") { (uri: URL, promise: Promise) in
      guard let data = try? Data(contentsOf: uri), let image = UIImage(data: data), let cg = image.cgImage else {
        promise.reject("ERR_IMAGE_LOAD", "The image could not be opened")
        return
      }
      let width = Double(image.size.width * image.scale)
      let height = Double(image.size.height * image.scale)
      let request = VNRecognizeTextRequest { request, error in
        if let error {
          promise.reject("ERR_TEXT_RECOGNITION", error.localizedDescription)
          return
        }
        let lines: [[String: Any]] = (request.results as? [VNRecognizedTextObservation] ?? []).compactMap { item in
          guard let best = item.topCandidates(1).first else { return nil }
          let box = item.boundingBox
          return [
            "text": best.string,
            "confidence": Double(best.confidence),
            "x": box.minX * width,
            "y": (1 - box.maxY) * height,
            "width": box.width * width,
            "height": box.height * height
          ]
        }
        promise.resolve([
          "text": lines.compactMap { $0["text"] as? String }.joined(separator: "\n"),
          "imageWidth": width,
          "imageHeight": height,
          "lines": lines
        ])
      }
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = false
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          try VNImageRequestHandler(cgImage: cg, orientation: .init(image.imageOrientation)).perform([request])
        } catch {
          promise.reject("ERR_TEXT_RECOGNITION", error.localizedDescription)
        }
      }
    }
  }
}

private extension CGImagePropertyOrientation {
  init(_ o: UIImage.Orientation) {
    switch o {
    case .up: self = .up
    case .down: self = .down
    case .left: self = .left
    case .right: self = .right
    case .upMirrored: self = .upMirrored
    case .downMirrored: self = .downMirrored
    case .leftMirrored: self = .leftMirrored
    case .rightMirrored: self = .rightMirrored
    @unknown default: self = .up
    }
  }
}
