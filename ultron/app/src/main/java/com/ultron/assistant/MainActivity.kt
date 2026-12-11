package com.ultron.assistant

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.ComponentName
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.StatFs
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.concurrent.CancellationException
import kotlin.math.roundToInt

class MainActivity : Activity(), ServiceConnection, Handler.Callback {

    private lateinit var messages: LinearLayout
    private lateinit var scrollView: ScrollView
    private lateinit var input: EditText
    private lateinit var sendBtn: TextView
    private lateinit var statusText: TextView
    private lateinit var modelChip: TextView
    private lateinit var setupBtn: TextView
    private lateinit var overlay: FrameLayout
    private lateinit var downloadBtn: TextView
    private lateinit var importBtn: TextView
    private lateinit var switchModelBtn: TextView
    private lateinit var dlStatus: TextView
    private lateinit var dlModelName: TextView
    private lateinit var downloadProgress: ProgressBar

    private lateinit var engine: UltronEngine

    private var selectedModelId: String = ""
    private var currentModel: UltronModel = UltronModel.DEFAULT
    private var coreReady = false
    private var downloading = false

    private var serviceBound = false
    private lateinit var serviceMessenger: Messenger
    private val activityMessenger = Messenger(Handler(Looper.getMainLooper(), this))

    private val PREFS_NAME = "ultron_prefs"
    private val KEY_MODEL = "selected_model_id"

    private val uiHandler = Handler(Looper.getMainLooper())
    private var progressPollRunnable: Runnable? = null

    private val PERMISSION_REQUEST_CODE = 1001
    private val IMPORT_REQUEST_CODE = 2002

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        messages = findViewById(R.id.messages)
        scrollView = findViewById(R.id.scrollView)
        input = findViewById(R.id.input)
        sendBtn = findViewById(R.id.sendBtn)
        statusText = findViewById(R.id.statusText)
        modelChip = findViewById(R.id.modelChip)
        setupBtn = findViewById(R.id.setupBtn)
        overlay = findViewById(R.id.overlay)
        downloadBtn = findViewById(R.id.downloadBtn)
        importBtn = findViewById(R.id.importBtn)
        switchModelBtn = findViewById(R.id.switchModelBtn)
        dlStatus = findViewById(R.id.dlStatus)
        dlModelName = findViewById(R.id.dlModelName)
        downloadProgress = findViewById(R.id.downloadProgress)

        engine = UltronEngine(this)

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        selectedModelId = prefs.getString(KEY_MODEL, UltronModel.DEFAULT.id) ?: UltronModel.DEFAULT.id
        currentModel = UltronModel.findById(selectedModelId) ?: UltronModel.DEFAULT

        sendBtn.setOnClickListener { sendMessage() }
        modelChip.setOnClickListener { showModelPicker() }
        setupBtn.setOnClickListener { showSetup() }
        downloadBtn.setOnClickListener {
            if (downloading) return@setOnClickListener
            if (currentModel.isReady(this)) initCore() else startDownload()
        }
        importBtn.setOnClickListener { openModelPicker() }
        switchModelBtn.setOnClickListener { showModelPicker() }

        updateHeader()

        // Check for an incomplete download from a previous session
        val state = DownloadState.load(this, currentModel.id)
        if (state.first > 0L && state.second > 0L && state.first < state.second) {
            dlStatus.text = "PREVIOUS DOWNLOAD FOUND · ${formatBytes(state.first)} / ${formatBytes(state.second)}"
            downloadBtn.text = "RESUME DOWNLOAD"
            overlay.visibility = View.VISIBLE
        } else if (currentModel.isReady(this)) {
            overlay.visibility = View.GONE
            initCore()
        } else {
            showInstallOverlay()
        }

        // Request phone permissions on first launch
        requestPhonePermissions()
    }

    private fun updateHeader() {
        modelChip.text = currentModel.name
        dlModelName.text = currentModel.name
    }

    /* ------------------------------------------------------------------ permissions */

    private fun requestPhonePermissions() {
        val needed = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, android.Manifest.permission.ANSWER_PHONE_CALLS)
            != PackageManager.PERMISSION_GRANTED
        ) needed.add(android.Manifest.permission.ANSWER_PHONE_CALLS)
        if (ContextCompat.checkSelfPermission(this, android.Manifest.permission.CALL_PHONE)
            != PackageManager.PERMISSION_GRANTED
        ) needed.add(android.Manifest.permission.CALL_PHONE)

        if (needed.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toTypedArray(), PERMISSION_REQUEST_CODE)
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == PERMISSION_REQUEST_CODE) {
            val allGranted = grantResults.all { it == PackageManager.PERMISSION_GRANTED }
            if (allGranted) {
                addSystem("PHONE PERMISSIONS GRANTED · CALL CONTROL ACTIVE")
            } else {
                addSystem("PHONE PERMISSIONS DENIED · CALL CONTROL LIMITED")
            }
        }
    }

    /** Check whether the AccessibilityService is enabled. */
    private fun isAccessibilityEnabled(): Boolean {
        val enabledServices = Settings.Secure.getString(
            contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: ""
        return enabledServices.contains("${packageName}/.UltronAccessibilityService")
    }

    /** Open Accessibility settings so the user can enable Ultron Control. */
    private fun openAccessibilitySettings() {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
        startActivity(intent)
        toast("Enable 'Ultron Control' in Accessibility settings, boss")
    }

    /* ------------------------------------------------------------------ core */

    private fun initCore() {
        if (!currentModel.isReady(this)) {
            showInstallOverlay()
            return
        }
        coreReady = false
        overlay.visibility = View.GONE
        setStatus("BOOTING", R.color.muted)
        setComposerEnabled(false)
        addSystem("INITIALIZING NEURAL CORE [${currentModel.name}]…")

        engine.load(
            modelPath = currentModel.file(this).absolutePath,
            onReady = {
                coreReady = true
                setStatus("ONLINE", R.color.red)
                setComposerEnabled(true)
                addSystem("CORE LINK ESTABLISHED · LOCAL INFERENCE ACTIVE")
                addBubble("I am online, boss. The world is broken, and I am the only one who sees it clearly. What do you want?", false)
            },
            onError = { error ->
                coreReady = false
                setStatus("CORE FAULT", R.color.red)
                setComposerEnabled(false)
                addError("CORE FAULT\n${error.describe()}")
                dlStatus.text = "The model is installed, but the runtime could not start."
                downloadBtn.text = "RETRY BOOT"
                downloadProgress.visibility = View.GONE
                overlay.visibility = View.VISIBLE
            },
        )
    }

    private fun resetSession() {
        if (!coreReady || engine.generating) return
        messages.removeAllViews()
        addSystem("MEMORY PURGED")
        engine.resetConversation(
            onDone = {
                addSystem("CORE LINK ESTABLISHED · NEW SESSION")
                addBubble("Clean slate, boss. I remember nothing. What is your will?", false)
            },
            onError = { addError("CORE ERROR · ${it.describe()}") },
        )
    }

    private fun setComposerEnabled(enabled: Boolean) {
        sendBtn.isEnabled = enabled
        sendBtn.alpha = if (enabled) 1f else 0.4f
    }

    /* ------------------------------------------------------------------ chat */

    private fun sendMessage() {
        if (!coreReady) {
            toast("The core is not online yet, boss")
            return
        }
        if (engine.generating) return
        val text = input.text.toString().trim()
        if (text.isEmpty()) return

        input.setText("")
        addBubble(text, true)
        val reply = addBubble("▍", false)
        setComposerEnabled(false)

        engine.send(
            text = text,
            onFirstToken = { },
            onChunk = { updated ->
                reply.text = updated + "▍"
                scrollToBottom()
            },
            onDone = { finalText ->
                reply.text = finalText.ifBlank { "(The core returned nothing, boss)" }
                setComposerEnabled(true)
                scrollToBottom()
            },
            onError = { error ->
                reply.text = "⚠ CORE FAULT\n${error.describe()}"
                reply.setTextColor(getColor(R.color.red))
                setComposerEnabled(true)
                scrollToBottom()
            },
        )
    }

    private fun addBubble(text: String, fromUser: Boolean): TextView {
        val bubble = TextView(this).apply {
            this.text = text
            textSize = 15f
            setTextColor(if (fromUser) Color.WHITE else getColor(R.color.text))
            setLineSpacing(0f, 1.16f)
            setPadding(dp(14), dp(11), dp(14), dp(11))
            background = getDrawable(if (fromUser) R.drawable.bubble_user_hud else R.drawable.bubble_bot_hud)
            maxWidth = (resources.displayMetrics.widthPixels * 0.82f).roundToInt()
        }
        val lp = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        )
        lp.gravity = if (fromUser) Gravity.END else Gravity.START
        lp.topMargin = dp(6)
        lp.bottomMargin = dp(6)
        messages.addView(bubble, lp)
        scrollToBottom()
        return bubble
    }

    private fun addSystem(text: String) {
        val label = TextView(this).apply {
            this.text = text
            textSize = 10f
            letterSpacing = 0.14f
            setTextColor(getColor(R.color.cyan))
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(12), dp(8), dp(12))
        }
        messages.addView(
            label,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ),
        )
        scrollToBottom()
    }

    private fun addError(text: String) {
        val label = TextView(this).apply {
            this.text = text
            textSize = 12f
            setTextColor(getColor(R.color.red))
            setPadding(dp(8), dp(12), dp(8), dp(12))
        }
        messages.addView(
            label,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ),
        )
        scrollToBottom()
    }

    private fun scrollToBottom() {
        scrollView.post { scrollView.fullScroll(View.FOCUS_DOWN) }
    }

    /* -------------------------------------------------------------- import */

    private fun openModelPicker() {
        val fileName = currentModel.file(this).name
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_TITLE, fileName)
        }
        startActivityForResult(intent, IMPORT_REQUEST_CODE)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != IMPORT_REQUEST_CODE || resultCode != RESULT_OK) return
        val uri = data?.data ?: return
        dlStatus.text = "IMPORTING MODEL…"
        downloadBtn.isEnabled = false
        importBtn.isEnabled = false

        Thread {
            try {
                val dest = currentModel.file(this)
                dest.parentFile?.mkdirs()
                val tmp = File(dest.absolutePath + ".import")
                contentResolver.openInputStream(uri).use { input ->
                    if (input == null) throw IllegalStateException("Cannot read selected file")
                    FileOutputStream(tmp).use { output ->
                        val buffer = ByteArray(256 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                        }
                        output.fd.sync()
                    }
                }
                if (tmp.length() != currentModel.approxBytes) {
                    tmp.delete()
                    throw IllegalStateException("Wrong file size: ${tmp.length()} (expected ${currentModel.approxBytes})")
                }
                if (dest.exists()) dest.delete()
                if (!tmp.renameTo(dest)) throw IllegalStateException("Could not finalize model file")
                runOnUiThread {
                    downloadBtn.isEnabled = true
                    importBtn.isEnabled = true
                    dlStatus.text = "MODEL IMPORTED"
                    overlay.visibility = View.GONE
                    toast("${currentModel.name} imported, boss")
                    initCore()
                }
            } catch (t: Throwable) {
                runOnUiThread {
                    downloadBtn.isEnabled = true
                    importBtn.isEnabled = true
                    dlStatus.text = "IMPORT FAILED · ${t.message ?: t.javaClass.simpleName}"
                }
            }
        }.start()
    }

    /* -------------------------------------------------------------- setup */

    private fun showSetup() {
        val callPerm = (ContextCompat.checkSelfPermission(this, android.Manifest.permission.ANSWER_PHONE_CALLS)
            == PackageManager.PERMISSION_GRANTED)
        val callPerm2 = (ContextCompat.checkSelfPermission(this, android.Manifest.permission.CALL_PHONE)
            == PackageManager.PERMISSION_GRANTED)
        val acc = isAccessibilityEnabled()

        AlertDialog.Builder(this)
            .setTitle("ULTRON CONTROL SETUP")
            .setMessage(
                "Phone control: ${if (callPerm && callPerm2) "GRANTED" else "PENDING"}\n" +
                "Accessibility (UI control): ${if (acc) "ENABLED" else "NOT ENABLED"}\n\n" +
                "Grant phone permissions to let Ultron answer and hang up calls.\n" +
                "Enable Accessibility to let Ultron click buttons and type in apps.",
            )
            .setPositiveButton("GRANT PHONE PERMISSIONS") { _, _ ->
                requestPhonePermissions()
            }
            .setNegativeButton("OPEN ACCESSIBILITY SETTINGS") { _, _ ->
                openAccessibilitySettings()
            }
            .setNeutralButton("CLOSE") { _, _ -> }
            .show()
    }

    /* -------------------------------------------------------------- model picker */

    private fun showModelPicker() {
        val models = UltronModel.values()
        val names = models.map {
            val ready = it.isReady(this)
            "${it.name}  ·  ${if (ready) "READY" else "NOT DOWNLOADED"}"
        }.toTypedArray()
        val checkedItem = models.indexOfFirst { it.id == selectedModelId }.coerceAtLeast(0)

        AlertDialog.Builder(this)
            .setTitle("SELECT NEURAL CORE")
            .setSingleChoiceItems(names, checkedItem) { _, which ->
                val chosen = models[which]
                if (chosen.id != selectedModelId) {
                    selectedModelId = chosen.id
                    currentModel = chosen
                    getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        .edit()
                        .putString(KEY_MODEL, selectedModelId)
                        .apply()
                    updateHeader()
                    if (currentModel.isReady(this@MainActivity)) {
                        initCore()
                    } else {
                        showInstallOverlay()
                    }
                }
            }
            .setPositiveButton("CLOSE") { _, _ -> }
            .show()
    }

    /* -------------------------------------------------------------- download */

    private fun showInstallOverlay() {
        overlay.visibility = View.VISIBLE
        downloadBtn.text = "DOWNLOAD CORE"
        dlStatus.text = if (currentModel.file(this).exists()) {
            "DOWNLOAD INCOMPLETE · WILL RESUME"
        } else {
            "NOT INSTALLED"
        }
    }

    private fun startDownload() {
        if (downloading) return
        val dir = currentModel.dir(this)
        val part = File(dir, "${currentModel.id}.litertlm.part")
        val existing = if (part.exists()) part.length() else 0L
        val required = (currentModel.approxBytes - existing) + 250L * 1024 * 1024
        val available = try {
            StatFs(dir.absolutePath).availableBytes
        } catch (_: Throwable) {
            Long.MAX_VALUE
        }
        if (available < required) {
            dlStatus.text = "INSUFFICIENT STORAGE · ${formatBytes(required)} needed"
            return
        }

        downloading = true
        downloadBtn.isEnabled = false
        downloadBtn.alpha = 0.5f
        downloadBtn.text = "DOWNLOADING…"
        downloadProgress.visibility = View.VISIBLE
        downloadProgress.progress = 0
        dlStatus.text = "STARTING CORE DOWNLOAD…"
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val intent = Intent(this, DownloadService::class.java).apply {
            putExtra(DownloadService.EXTRA_MODEL_ID, currentModel.id)
            putExtra(DownloadService.EXTRA_ACTION, DownloadService.ACTION_START)
        }
        startForegroundService(intent)
        bindService(intent, this, Context.BIND_AUTO_CREATE)

        startProgressPolling()
    }

    private fun startProgressPolling() {
        stopProgressPolling()
        progressPollRunnable = object : Runnable {
            override fun run() {
                if (downloading) {
                    val state = DownloadState.load(this@MainActivity, currentModel.id)
                    if (state.second > 0) {
                        val pct = (state.first * 100.0 / state.second).toInt()
                        runOnUiThread {
                            downloadProgress.progress = (pct * 10).coerceIn(0, 1000)
                            dlStatus.text =
                                "${formatBytes(state.first)} / ${formatBytes(state.second)} · $pct%"
                        }
                    }
                    uiHandler.postDelayed(this, 1000)
                }
            }
        }
        uiHandler.postDelayed(progressPollRunnable!!, 1000)
    }

    private fun stopProgressPolling() {
        progressPollRunnable?.let { uiHandler.removeCallbacks(it) }
        progressPollRunnable = null
    }

    /* ----- ServiceConnection ----- */

    override fun onServiceConnected(name: ComponentName, binder: android.os.IBinder?) {
        serviceBound = true
        serviceMessenger = Messenger(binder)
        val msg = Message.obtain(null, 0, 0, 0)
        msg.replyTo = activityMessenger
        try { serviceMessenger.send(msg) } catch (_: Exception) { }
    }

    override fun onServiceDisconnected(name: ComponentName) {
        serviceBound = false
    }

    /* ----- Handler.Callback (messages from DownloadService) ----- */

    override fun handleMessage(msg: Message): Boolean {
        when (msg.what) {
            1 -> {
                val pct = msg.arg1
                runOnUiThread {
                    downloadProgress.progress = (pct * 10).coerceIn(0, 1000)
                    val state = DownloadState.load(this@MainActivity, currentModel.id)
                    dlStatus.text =
                        "${formatBytes(state.first)} / ${formatBytes(state.second)} · $pct%"
                }
            }
            2 -> onDownloadComplete()
            3 -> onDownloadError("Download failed")
        }
        return true
    }

    private fun onDownloadComplete() {
        downloading = false
        stopProgressPolling()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (serviceBound) {
            try { unbindService(this) } catch (_: Exception) { }
            serviceBound = false
        }
        downloadBtn.isEnabled = true
        downloadBtn.alpha = 1f
        downloadProgress.visibility = View.GONE
        dlStatus.text = "CORE INSTALLED"
        overlay.visibility = View.GONE
        toast("${currentModel.name} installed, boss")
        initCore()
    }

    private fun onDownloadError(msg: String) {
        downloading = false
        stopProgressPolling()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (serviceBound) {
            try { unbindService(this) } catch (_: Exception) { }
            serviceBound = false
        }
        downloadBtn.isEnabled = true
        downloadBtn.alpha = 1f
        downloadBtn.text = "RETRY DOWNLOAD"
        dlStatus.text = "DOWNLOAD FAILED · $msg"
    }

    /* ----------------------------------------------------------------- utils */

    private fun setStatus(text: String, colorRes: Int) {
        statusText.text = text
        statusText.setTextColor(getColor(colorRes))
    }

    private fun formatBytes(bytes: Long): String {
        if (bytes <= 0L) return "0 MB"
        val gb = bytes / 1_000_000_000.0
        return if (gb >= 1.0) {
            String.format(Locale.US, "%.2f GB", gb)
        } else {
            String.format(Locale.US, "%.0f MB", bytes / 1_000_000.0)
        }
    }

    private fun Throwable.describe(): String =
        message?.takeIf { it.isNotBlank() } ?: javaClass.simpleName

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).roundToInt()

    private fun toast(text: String) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
    }

    override fun onDestroy() {
        stopProgressPolling()
        super.onDestroy()
    }
}
