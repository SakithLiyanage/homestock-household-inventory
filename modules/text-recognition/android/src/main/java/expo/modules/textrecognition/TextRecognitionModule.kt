package expo.modules.textrecognition

import android.graphics.Bitmap
import android.graphics.RectF
import android.net.Uri
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TextRecognitionModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val opened = lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

  override fun definition() = ModuleDefinition {
    Name("TextRecognition")

    AsyncFunction("recognizeAsync") { uri: String -> answer(read(open(uri, null), Look(0))) }

    // region: left, top, width and height as fractions of the upright picture.
    AsyncFunction("readPacketAsync") { uri: String, region: List<Double>?, quick: Boolean ->
      val part = region?.takeIf { it.size == 4 }?.map { it.toFloat() }?.let { (x, y, w, h) -> RectF(x, y, x + w, y + h) }
      val picture = open(uri, part)
      (if (quick) PacketReader.LOOKS.take(2) else PacketReader.LOOKS).map { answer(read(picture, it)) }
    }

    OnDestroy { if (opened.isInitialized()) opened.value.close() }
  }

  private fun open(uri: String, region: RectF?): Bitmap = try {
    PacketReader.open(context, Uri.parse(uri), region)
  } catch (e: Exception) {
    throw CodedException("ERR_IMAGE_LOAD", "The image could not be opened", e)
  }

  private fun read(picture: Bitmap, look: Look): Reading = try {
    PacketReader.read(opened.value, picture, look)
  } catch (e: Exception) {
    throw CodedException("ERR_TEXT_RECOGNITION", "Text recognition failed", e)
  }

  private fun answer(reading: Reading) = mapOf(
    "text" to reading.lines.joinToString("\n") { it.text },
    "imageWidth" to reading.width,
    "imageHeight" to reading.height,
    "lines" to reading.lines.map { mapOf("text" to it.text, "confidence" to it.confidence, "x" to it.x, "y" to it.y, "width" to it.width, "height" to it.height) }
  )
}
