package expo.modules.textrecognition

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.RectF
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognizer
import java.io.IOException
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * One way of looking at a packet. Dates are printed in dots, on shiny film and on coloured
 * plastic; no single version of the picture is readable for all of them.
 *
 * @param side the longest side of the picture given to the recogniser; 0 leaves it as it is
 * @param contrast evens out shadows and faint ink
 * @param join thickens dark print by this many pixels, so that printed dots become strokes
 */
data class Look(val side: Int, val contrast: Boolean = false, val join: Int = 0)

data class Line(val text: String, val confidence: Double, val x: Double, val y: Double, val width: Double, val height: Double)
data class Reading(val width: Int, val height: Int, val lines: List<Line>)

object PacketReader {
  val LOOKS = listOf(Look(1280, contrast = true), Look(800, contrast = true, join = 1), Look(900))

  /** Opens a picture the right way up. [region] is the part to keep, as fractions of the upright picture. */
  fun open(context: Context, uri: Uri, region: RectF?): Bitmap {
    fun stream() = context.contentResolver.openInputStream(uri) ?: throw IOException("The picture could not be opened")
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    stream().use { BitmapFactory.decodeStream(it, null, size) }
    if (size.outWidth <= 0 || size.outHeight <= 0) throw IOException("Not a picture")
    val turn = stream().use { ExifInterface(it).rotationDegrees }

    // Large sensors would need hundreds of megabytes; keep at least 1600 points across the wanted part.
    val part = region?.let { max(it.width(), it.height()) } ?: 1f
    var sample = 1
    while (max(size.outWidth, size.outHeight) * part / (sample * 2) >= 1600 || size.outWidth.toLong() * size.outHeight / (sample * sample) > 16_000_000L) sample *= 2
    val raw = stream().use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) } ?: throw IOException("Not a picture")
    val upright = if (turn == 0) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, Matrix().apply { postRotate(turn.toFloat()) }, true)
    if (region == null) return upright
    val left = (region.left.coerceIn(0f, 0.98f) * upright.width).toInt()
    val top = (region.top.coerceIn(0f, 0.98f) * upright.height).toInt()
    val width = (region.width() * upright.width).toInt().coerceIn(1, upright.width - left)
    val height = (region.height() * upright.height).toInt().coerceIn(1, upright.height - top)
    return Bitmap.createBitmap(upright, left, top, width, height)
  }

  fun read(recognizer: TextRecognizer, picture: Bitmap, look: Look): Reading {
    val image = prepare(picture, look)
    val result = Tasks.await(recognizer.process(InputImage.fromBitmap(image, 0)))
    return Reading(image.width, image.height, level(result.textBlocks.flatMap { it.lines }))
  }

  private fun prepare(picture: Bitmap, look: Look): Bitmap {
    if (look.side == 0) return picture
    // Enlarging more than three times adds no detail.
    val scale = min(3f, look.side.toFloat() / max(picture.width, picture.height))
    val scaled = Bitmap.createScaledBitmap(picture, max(32, (picture.width * scale).roundToInt()), max(32, (picture.height * scale).roundToInt()), true)
    if (!look.contrast && look.join == 0) return scaled
    val w = scaled.width
    val h = scaled.height
    val pixels = IntArray(w * h)
    scaled.getPixels(pixels, 0, w, 0, 0, w, h)
    var grey = IntArray(w * h) { val p = pixels[it]; (Color.red(p) * 299 + Color.green(p) * 587 + Color.blue(p) * 114) / 1000 }
    if (look.contrast) grey = evenOut(grey, w, h)
    if (look.join > 0) grey = darkest(darkest(grey, w, h, look.join, 1, 0), w, h, look.join, 0, 1)
    for (i in pixels.indices) pixels[i] = Color.rgb(grey[i], grey[i], grey[i])
    return Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888)
  }

  /** Gives every neighbourhood the same brightness and contrast. */
  private fun evenOut(grey: IntArray, w: Int, h: Int): IntArray {
    val row = w + 1
    val sums = LongArray(row * (h + 1))
    val squares = LongArray(row * (h + 1))
    for (y in 0 until h) {
      var sum = 0L
      var square = 0L
      for (x in 0 until w) {
        val v = grey[y * w + x].toLong()
        sum += v
        square += v * v
        val at = (y + 1) * row + x + 1
        sums[at] = sums[at - row] + sum
        squares[at] = squares[at - row] + square
      }
    }
    val reach = max(12, max(w, h) / 24)
    val out = IntArray(w * h)
    for (y in 0 until h) {
      val top = max(0, y - reach) * row
      val bottom = min(h, y + reach + 1) * row
      val rows = (bottom - top) / row
      for (x in 0 until w) {
        val left = max(0, x - reach)
        val right = min(w, x + reach + 1)
        val n = (rows * (right - left)).toDouble()
        val mean = (sums[bottom + right] - sums[top + right] - sums[bottom + left] + sums[top + left]) / n
        val square = (squares[bottom + right] - squares[top + right] - squares[bottom + left] + squares[top + left]) / n
        val spread = sqrt(max(0.0, square - mean * mean))
        out[y * w + x] = (150 + (grey[y * w + x] - mean) * 55 / max(spread, 8.0)).roundToInt().coerceIn(0, 255)
      }
    }
    return out
  }

  private fun darkest(grey: IntArray, w: Int, h: Int, reach: Int, dx: Int, dy: Int): IntArray {
    val out = IntArray(w * h)
    for (y in 0 until h) for (x in 0 until w) {
      var v = 255
      for (i in -reach..reach) {
        val xx = x + dx * i
        val yy = y + dy * i
        if (xx in 0 until w && yy in 0 until h) v = min(v, grey[yy * w + xx])
      }
      out[y * w + x] = v
    }
    return out
  }

  /** Gives positions as if the text was held level, so that rows stay rows on a tilted or sideways packet. */
  private fun level(lines: List<Text.Line>): List<Line> {
    val angles = lines.filter { it.cornerPoints != null }.sortedBy { it.angle }
    val half = angles.sumOf { it.text.length } / 2
    var seen = 0
    val tilt = angles.firstOrNull { seen += it.text.length; seen > half }?.angle ?: 0f
    val turn = if (abs(tilt) < 2f) 0.0 else Math.toRadians(-tilt.toDouble())
    val placed = lines.mapNotNull { line ->
      val corners = line.cornerPoints ?: return@mapNotNull null
      val xs = corners.map { it.x * cos(turn) - it.y * sin(turn) }
      val ys = corners.map { it.x * sin(turn) + it.y * cos(turn) }
      Line(line.text, line.confidence.toDouble(), xs.min(), ys.min(), xs.max() - xs.min(), ys.max() - ys.min())
    }
    val left = placed.minOfOrNull { it.x } ?: 0.0
    val top = placed.minOfOrNull { it.y } ?: 0.0
    return if (turn == 0.0) placed else placed.map { it.copy(x = it.x - left, y = it.y - top) }
  }
}
