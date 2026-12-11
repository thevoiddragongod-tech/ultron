package com.ultron.assistant

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.Messenger
import android.os.Message
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CancellationException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

private const val CHANNEL_ID = "ultron_download_channel"
private const val NOTIFICATION_ID = 1001

/**
 * Foreground service that keeps the model download alive when Ultron is backgrounded.
 *
 * Progress is persisted to a state file so the download can survive process death and resume
 * on the next launch.
 */
class DownloadService : Service() {

    private lateinit var downloader: ServiceDownloader
    private var activityMessenger: Messenger? = null
    private lateinit var notificationManager: NotificationManager
    private var currentModelId: String = ""

    override fun onCreate() {
        super.onCreate()
        notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        createNotificationChannel()
    }

    private fun createNotificationChannel() {
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            NotificationChannel(
                CHANNEL_ID,
                "Ultron Core Download",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Model download progress"
                enableLights(true)
                lightColor = 0xFF1700.toInt()
            }.also { notificationManager.createNotificationChannel(it) }
        }
    }

    private fun buildNotification(progress: Int, totalBytes: Long, downloadedBytes: Long): Notification {
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return android.app.Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_ultron)
            .setContentTitle("Ultron — Downloading Core")
            .setContentText("${modelName()} · ${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}")
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setAutoCancel(false)
            .setPriority(Notification.PRIORITY_LOW)
            .setProgress(100, progress, false)
            .setColor(0xFF1700.toInt())
            .build()
    }

    private fun postNotification(progress: Int, totalBytes: Long, downloadedBytes: Long) {
        notificationManager.notify(NOTIFICATION_ID, buildNotification(progress, totalBytes, downloadedBytes))
    }

    private fun clearNotification() {
        notificationManager.cancel(NOTIFICATION_ID)
    }

    private fun modelName(): String {
        return UltronModel.findById(currentModelId)?.name ?: "Core"
    }

    private fun formatBytes(bytes: Long): String {
        if (bytes <= 0L) return "0 MB"
        val gb = bytes / 1_000_000_000.0
        return if (gb >= 1.0) {
            String.format(java.util.Locale.US, "%.2f GB", gb)
        } else {
            String.format(java.util.Locale.US, "%.0f MB", bytes / 1_000_000.0)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val modelId = intent?.getStringExtra("model_id") ?: return START_NOT_STICKY
        currentModelId = modelId
        val model = UltronModel.findById(modelId) ?: return START_NOT_STICKY
        val action = intent?.getStringExtra("action") ?: "start"

        when (action) {
            "start" -> {
                startForeground(NOTIFICATION_ID, buildNotification(0, model.approxBytes, 0L))

                downloader = ServiceDownloader(this, model, object : ServiceDownloader.Listener {
                    override fun onProgress(downloaded: Long, total: Long) {
                        val pct = if (total > 0) (downloaded * 100.0 / total).toInt() else 0
                        DownloadState.save(this@DownloadService, model.id, downloaded, total)
                        postNotification(pct, total, downloaded)
                        activityMessenger?.send(Message.obtain(null, 1, pct, 0))
                    }

                    override fun onComplete(file: File) {
                        DownloadState.clear(this@DownloadService, model.id)
                        clearNotification()
                        stopForeground(true)
                        activityMessenger?.send(Message.obtain(null, 2, 0, 0))
                        stopSelf()
                    }

                    override fun onError(error: Throwable) {
                        DownloadState.save(this@DownloadService, model.id,
                            DownloadState.load(this@DownloadService, model.id).first, -1)
                        clearNotification()
                        stopForeground(true)
                        activityMessenger?.send(Message.obtain(null, 3, 0, 0))
                        stopSelf()
                    }
                })
                downloader.start()
            }
            "cancel" -> {
                downloader.close()
                clearNotification()
                stopForeground(true)
                stopSelf()
            }
        }
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? {
        return null
    }

    fun setActivityMessenger(messenger: Messenger?) {
        activityMessenger = messenger
    }

    fun close() {
        downloader.close()
    }

    companion object {
        const val ACTION_START = "start"
        const val ACTION_CANCEL = "cancel"
        const val EXTRA_MODEL_ID = "model_id"
        const val EXTRA_ACTION = "action"
    }
}

/**
 * Download engine running inside the foreground service. Same resumable logic as ModelDownloader
 * but without Android UI callbacks — it reports through a Listener instead.
 */
class ServiceDownloader(
    private val context: android.content.Context,
    private val model: UltronModel,
    private val listener: ServiceDownloader.Listener,
) {

    private val executor: ExecutorService =
        Executors.newSingleThreadExecutor { r -> Thread(r, "ultron-service-download-${model.id}") }
    private val cancelled = AtomicBoolean(false)

    interface Listener {
        fun onProgress(downloaded: Long, total: Long)
        fun onComplete(file: File)
        fun onError(error: Throwable)
    }

    fun start() {
        cancelled.set(false)
        executor.execute {
            val dest = model.file(context)
            val part = File(dest.absolutePath + ".part")
            try {
                dest.parentFile?.mkdirs()

                val state = DownloadState.load(context, model.id)
                var existing = if (part.exists()) part.length() else state.first.coerceAtLeast(0L)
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
                            if (now - lastReport >= 1000L || downloaded >= total) {
                                lastReport = now
                                listener.onProgress(downloaded, total)
                            }
                        }
                        output.fd.sync()
                    }
                }

                if (part.length() != total) {
                    throw IllegalStateException("Incomplete download: ${part.length()} of $total bytes")
                }
                if (dest.exists() && !dest.delete()) {
                    throw IllegalStateException("Could not replace the existing model file")
                }
                if (!part.renameTo(dest)) {
                    throw IllegalStateException("Could not finalize the model file")
                }
                if (dest.length() != model.approxBytes) {
                    throw IllegalStateException("Model size mismatch: ${dest.length()} bytes")
                }
                listener.onProgress(dest.length(), dest.length())
                listener.onComplete(dest)
            } catch (t: Throwable) {
                listener.onError(t)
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
        connection.setRequestProperty("User-Agent", "Ultron/1.3 (Android; offline assistant)")
        connection.setRequestProperty("Accept-Encoding", "identity")
        if (existing > 0L) {
            connection.setRequestProperty("Range", "bytes=$existing-")
        }
        connection.connect()
        return connection
    }
}

/**
 * Persists download progress to a small state file so the download can resume after process death.
 */
object DownloadState {
    private fun stateFile(context: android.content.Context, modelId: String): File =
        File(context.getExternalFilesDir(null), "models/.state_$modelId.json")

    fun save(context: android.content.Context, modelId: String, downloaded: Long, total: Long) {
        try {
            val f = stateFile(context, modelId)
            f.parentFile?.mkdirs()
            FileOutputStream(f).use {
                it.write("{\"downloaded\":$downloaded,\"total\":$total}".toByteArray())
            }
        } catch (_: Throwable) { }
    }

    fun load(context: android.content.Context, modelId: String): Pair<Long, Long> {
        return try {
            val f = stateFile(context, modelId)
            if (!f.exists()) Pair(0L, 0L)
            val json = f.readBytes().decodeToString()
            val d = json.substringAfter("downloaded\":").substringBefore(",").toLong()
            val t = json.substringAfter("total\":").substringBefore("}").toLong()
            Pair(d, t)
        } catch (_: Throwable) {
            Pair(0L, 0L)
        }
    }

    fun clear(context: android.content.Context, modelId: String) {
        try { stateFile(context, modelId).delete() } catch (_: Throwable) { }
    }
}
