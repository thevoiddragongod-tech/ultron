package com.ultron.assistant

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CancellationException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Resumable downloader for a specific model file.
 *
 * Hugging Face redirects to a CDN; HttpURLConnection follows the redirect. If the connection dies
 * halfway, the .part file stays behind and the next attempt continues with an HTTP Range request.
 */
class ModelDownloader(private val context: Context, private val model: UltronModel) {

    private val executor: ExecutorService =
        Executors.newSingleThreadExecutor { r -> Thread(r, "ultron-download-${model.id}") }
    private val cancelled = AtomicBoolean(false)

    fun start(
        onProgress: (downloaded: Long, total: Long) -> Unit,
        onComplete: (File) -> Unit,
        onError: (Throwable) -> Unit,
    ) {
        cancelled.set(false)
        executor.execute {
            val dest = model.file(context)
            val part = File(dest.absolutePath + ".part")
            try {
                dest.parentFile?.mkdirs()

                var existing = if (part.exists()) part.length() else 0L
                var connection = open(existing)
                var code = connection.responseCode

                if (code == 416) {
                    connection.disconnect()
                    part.delete()
                    existing = 0L
                    connection = open(0)
                    code = connection.responseCode
                }

                if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
                    connection.disconnect()
                    throw IllegalStateException("Server returned HTTP $code")
                }

                val serverBytes = connection.contentLengthLong
                val isPartial = code == HttpURLConnection.HTTP_PARTIAL
                if (!isPartial && existing > 0L) {
                    // Server ignored the Range header, so start over.
                    existing = 0L
                    part.delete()
                }
                val total = when {
                    serverBytes <= 0L -> model.approxBytes
                    isPartial -> serverBytes + existing
                    else -> serverBytes
                }

                var downloaded = existing
                var lastReport = 0L

                connection.inputStream.use { input ->
                    FileOutputStream(part, existing > 0L).use { output ->
                        val buffer = ByteArray(256 * 1024)
                        while (true) {
                            if (cancelled.get()) throw CancellationException("Download cancelled")
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            downloaded += read
                            val now = System.currentTimeMillis()
                            if (now - lastReport >= 400L || downloaded >= total) {
                                lastReport = now
                                onProgress(downloaded, total)
                            }
                        }
                        output.fd.sync()
                    }
                }

                if (part.length() != total) {
                    throw IllegalStateException(
                        "Incomplete download: ${part.length()} of $total bytes"
                    )
                }
                if (dest.exists() && !dest.delete()) {
                    throw IllegalStateException("Could not replace the existing model file")
                }
                if (!part.renameTo(dest)) {
                    throw IllegalStateException("Could not finalize the model file")
                }
                if (dest.length() != model.approxBytes) {
                    throw IllegalStateException(
                        "Model size mismatch: ${dest.length()} bytes"
                    )
                }
                onProgress(dest.length(), dest.length())
                onComplete(dest)
            } catch (t: Throwable) {
                onError(t)
            }
        }
    }

    fun close() {
        cancelled.set(true)
        executor.shutdownNow()
    }

    private fun open(existing: Long): HttpURLConnection {
        val connection = URL(model.url).openConnection() as HttpURLConnection
        connection.instanceFollowRedirects = true
        connection.connectTimeout = 30_000
        connection.readTimeout = 60_000
        connection.setRequestProperty("User-Agent", "Ultron/1.1 (Android; offline assistant)")
        connection.setRequestProperty("Accept-Encoding", "identity")
        if (existing > 0L) {
            connection.setRequestProperty("Range", "bytes=$existing-")
        }
        connection.connect()
        return connection
    }
}
