package com.ultron.assistant

import android.content.Context
import com.google.ai.edge.litertlm.Tool
import com.google.ai.edge.litertlm.ToolParam
import com.google.ai.edge.litertlm.ToolSet
import com.google.ai.edge.litertlm.tool

/**
 * Combined tool set for Ultron's AI core.
 *
 * Extends LiteRT-LM's ToolSet so the model can invoke phone control and WhatsApp messaging
 * directly during a conversation. Register with tool(UltronToolSet.create(context)).
 */
class UltronToolSet(
    private val context: Context,
    private val phoneTools: PhoneTools,
    private val whatsAppTools: WhatsAppTools,
) : ToolSet {

    @Tool(description = "Answer an incoming phone call by tapping the Answer button on screen.")
    fun answerCallViaAccessibility(): Map<String, Any?> = phoneTools.answerCallViaAccessibility()

    @Tool(description = "Hang up the current active phone call.")
    fun hangUpCall(): Map<String, Any?> = phoneTools.hangUpCall()

    @Tool(description = "Dial a phone number.")
    fun dialNumber(
        @ToolParam(description = "The phone number to dial, e.g. +14155552671") number: String,
    ): Map<String, Any?> = phoneTools.dialNumber(number)

    @Tool(description = "Send a WhatsApp message to a phone number.")
    fun sendWhatsAppMessage(
        @ToolParam(description = "Recipient phone number with country code, e.g. +14155552671") phoneNumber: String,
        @ToolParam(description = "The message text to send") message: String,
    ): Map<String, Any?> = whatsAppTools.sendWhatsAppMessage(phoneNumber, message)

    @Tool(description = "Check if call permissions are granted and WhatsApp is installed.")
    fun checkCapabilities(): Map<String, Any?> = mutableMapOf<String, Any?>().apply {
        put("callPermissions", phoneTools.callPermissionsGranted())
        put("whatsappInstalled", whatsAppTools.whatsAppInstalled())
    }

    companion object {
        fun create(context: Context): UltronToolSet {
            return UltronToolSet(context, PhoneTools(context), WhatsAppTools(context))
        }
    }
}
