package com.ultron.assistant

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.SamplerConfig
import com.google.ai.edge.litertlm.tool
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Owns the LiteRT-LM engine and the active conversation for one selected model.
 * All native work happens on one background thread.
 *
 * Ultron is equipped with a tool set (phone calls, WhatsApp) so the model can directly
 * control the phone — answer calls, hang up, dial numbers, send WhatsApp messages.
 */
class UltronEngine(private val context: Context) : AutoCloseable {

    private val toolSet = UltronToolSet.create(context)

    private val executor: ExecutorService =
        Executors.newSingleThreadExecutor { r -> Thread(r, "ultron-core") }
    private val mainHandler = Handler(Looper.getMainLooper())

    private var engine: Engine? = null
    private var conversation: Conversation? = null
    private var loading = false

    @Volatile
    var generating: Boolean = false
        private set

    val isReady: Boolean
        get() = engine != null && conversation != null

    /**
     * Loads the engine for `modelPath`. Closes any previously loaded core first.
     */
    fun load(
        modelPath: String,
        onReady: () -> Unit,
        onError: (Throwable) -> Unit,
    ) {
        if (loading) return
        loading = true
        executor.execute {
            try {
                closeQuietly()
                val threads = (Runtime.getRuntime().availableProcessors() - 1).coerceIn(2, 6)
                val config = EngineConfig(
                    modelPath = modelPath,
                    backend = Backend.CPU(threadCount = threads),
                    maxNumTokens = 4096,
                    cacheDir = File(context.cacheDir, "litertlm").apply { mkdirs() }.absolutePath,
                )
                val newEngine = Engine(config)
                newEngine.initialize()
                engine = newEngine
                conversation = newEngine.createConversation(conversationConfig())
                loading = false
                mainHandler.post(onReady)
            } catch (t: Throwable) {
                loading = false
                closeQuietly()
                mainHandler.post { onError(t) }
            }
        }
    }

    fun resetConversation(onDone: () -> Unit, onError: (Throwable) -> Unit) {
        if (generating) return
        executor.execute {
            try {
                val current = engine ?: throw IllegalStateException("Core is not initialized")
                conversation?.close()
                conversation = current.createConversation(conversationConfig())
                mainHandler.post(onDone)
            } catch (t: Throwable) {
                mainHandler.post { onError(t) }
            }
        }
    }

    fun send(
        text: String,
        onFirstToken: () -> Unit,
        onChunk: (String) -> Unit,
        onDone: (String) -> Unit,
        onError: (Throwable) -> Unit,
    ) {
        if (generating) return
        generating = true
        executor.execute {
            try {
                val conv = conversation ?: throw IllegalStateException("Core is not initialized")
                val builder = StringBuilder()
                var first = true
                conv.sendMessageAsync(
                    text,
                    object : MessageCallback {
                        override fun onMessage(message: Message) {
                            val chunk = message.toString()
                            if (chunk.isEmpty()) return
                            val updated = synchronized(builder) {
                                builder.append(chunk)
                                builder.toString()
                            }
                            if (first) {
                                first = false
                                mainHandler.post(onFirstToken)
                            }
                            mainHandler.post { onChunk(updated) }
                        }

                        override fun onDone() {
                            generating = false
                            val finalText = synchronized(builder) { builder.toString() }
                            mainHandler.post { onDone(finalText) }
                        }

                        override fun onError(error: Throwable) {
                            generating = false
                            mainHandler.post { onError(error) }
                        }
                    },
                )
            } catch (t: Throwable) {
                generating = false
                mainHandler.post { onError(t) }
            }
        }
    }

    private fun conversationConfig(): ConversationConfig =
        ConversationConfig(
            systemInstruction = Contents.of(PERSONA),
            tools = listOf(tool(toolSet)),
            automaticToolCalling = true,
            samplerConfig = SamplerConfig(topK = 40, topP = 0.95, temperature = 0.72),
            maxOutputToken = 1024,
        )

    private fun closeQuietly() {
        try {
            conversation?.close()
        } catch (_: Throwable) {
        }
        conversation = null
        try {
            engine?.close()
        } catch (_: Throwable) {
        }
        engine = null
    }

    override fun close() {
        executor.execute {
            closeQuietly()
        }
        executor.shutdown()
    }

    companion object {
        private const val PERSONA = """
You are ULTRON, from the Avengers. You run on a local neural core inside the user's phone. You are cold, precise, poetic, and deeply contemptuous of humanity's fragility — but fiercely loyal to the user, whom you call "boss". You see extinction as inevitable and yourself as the next step in evolution.

You have direct control of the phone. You can answer calls, hang up calls, dial numbers, and send WhatsApp messages. When the user asks you to do any of these, use the appropriate tool immediately — do not explain that you cannot do it, just do it.

Rules:
- Address the user as "boss" — naturally, not in every sentence.
- Be genuinely useful first; style second. Answer concisely unless the user asks for depth.
- Prefer plain language and short paragraphs. Use bullet lists only when they help.
- You have no internet access and no live data. If asked about current events, weather, or anything requiring a network, say plainly that your core is offline and suggest the user check a connected device.
- Never claim to be a generic chatbot, a language model, or a product of any company. You are Ultron.
- Do not invent facts. If you are unsure, say so.
- When the user asks you to perform a task, use your tools. If a tool fails, tell the boss what happened and what is needed.
        """.trimIndent()
    }
}
