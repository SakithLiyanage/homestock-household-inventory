package expo.modules.textrecognition

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TextRecognitionModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("TextRecognition")

    AsyncFunction("recognizeAsync") { uri: String, promise: Promise ->
      val image = try {
        InputImage.fromFilePath(context, Uri.parse(uri))
      } catch (e: Exception) {
        promise.reject(CodedException("ERR_IMAGE_LOAD", "The image could not be opened", e))
        return@AsyncFunction
      }
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(image)
        .addOnSuccessListener { result ->
          val lines = result.textBlocks.flatMap { it.lines }.map { line ->
            val box = line.boundingBox
            mapOf(
              "text" to line.text,
              "confidence" to line.confidence.toDouble(),
              "x" to (box?.left ?: 0),
              "y" to (box?.top ?: 0),
              "width" to (box?.width() ?: 0),
              "height" to (box?.height() ?: 0)
            )
          }
          promise.resolve(
            mapOf(
              "text" to result.text,
              "imageWidth" to image.width,
              "imageHeight" to image.height,
              "lines" to lines
            )
          )
        }
        .addOnFailureListener { e ->
          promise.reject(CodedException("ERR_TEXT_RECOGNITION", "Text recognition failed", e))
        }
        .addOnCompleteListener { recognizer.close() }
    }
  }
}
