package com.ppdguate.app

import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

/**
 * Canal «ppd/share»: manda la imagen del resultado directo a una app
 * (Instagram, WhatsApp, Facebook) o la guarda en la galería.
 */
class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "ppd/share")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "shareTo" -> result.success(
                        shareTo(call.argument<String>("path")!!, call.argument<String>("package")!!),
                    )
                    "saveImage" -> result.success(
                        saveImage(call.argument<String>("path")!!, call.argument<String>("name")!!),
                    )
                    else -> result.notImplemented()
                }
            }
    }

    /** false si la app no está instalada: Flutter abre la hoja general. */
    private fun shareTo(path: String, pkg: String): Boolean {
        val uri = FileProvider.getUriForFile(this, "$packageName.ppd_share", File(path))
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            setPackage(pkg)
        }
        return try {
            startActivity(intent)
            true
        } catch (e: ActivityNotFoundException) {
            false
        }
    }

    /** Guarda en Imágenes/ProPlayer (Android 10 o más; sin permisos). */
    private fun saveImage(path: String, name: String): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, "image/png")
            put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/ProPlayer")
        }
        val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
            ?: return false
        contentResolver.openOutputStream(uri)?.use { out ->
            File(path).inputStream().use { it.copyTo(out) }
        } ?: return false
        return true
    }
}
