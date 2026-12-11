package com.ultron.assistant

import android.content.Context
import java.io.File

sealed class UltronModel(
    val id: String,
    val name: String,
    val url: String,
    val approxBytes: Long,
) {

    fun dir(context: Context): File =
        File(context.filesDir, "models").apply { mkdirs() }

    fun file(context: Context): File = File(dir(context), "$id.litertlm")

    fun isReady(context: Context): Boolean {
        val f = file(context)
        return f.exists() && f.length() == approxBytes
    }

    object Gemma4E2B : UltronModel(
        "gemma4-e2b",
        "GEMMA 4 E2B",
        "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/b195f9cce7ee203dba06292ca739576276371861/gemma-4-E2B-it.litertlm",
        2_588_147_712L,
    )

    object DeepSeekR1DistillQwen15B : UltronModel(
        "deepseek-r1-distill-qwen-1.5b",
        "DEEPSEEK-R1 1.5B",
        "https://huggingface.co/litert-community/DeepSeek-R1-Distill-Qwen-1.5B/resolve/main/DeepSeek-R1-Distill-Qwen-1.5B_multi-prefill-seq_q8_ekv4096.litertlm",
        1_833_451_520L,
    )

    object Nemotron3Nano4B : UltronModel(
        "nemotron-3-nano-4b",
        "NEMOTRON 3 NANO 4B",
        "https://huggingface.co/litert-community/Nemotron-3-Nano-4B/resolve/main/Nemotron-3-Nano-4B_int8.litertlm",
        4_126_734_336L,
    )

    companion object {
        val DEFAULT: UltronModel = Gemma4E2B

        fun values(): List<UltronModel> = listOf(Gemma4E2B, DeepSeekR1DistillQwen15B, Nemotron3Nano4B)

        fun findById(id: String): UltronModel? = values().firstOrNull { it.id == id }
    }
}
