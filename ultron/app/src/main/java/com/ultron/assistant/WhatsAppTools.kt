package com.ultron.assistant

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.core.content.ContextCompat

/**
 * WhatsApp messaging tools for Ultron.
 *
 * Sends a message via WhatsApp deep-link intent. Opens WhatsApp with the recipient and message
 * pre-filled. Full end-to-end automation (auto-tap send) requires the AccessibilityService.
 */
class WhatsAppTools(private val context: Context) {

    /**
     * Send a WhatsApp message to a phone number.
     *
     * @param phoneNumber The recipient's phone number with country code, e.g. "+14155552671"
     * @param message The message text to send
     */
    @com.google.ai.edge.litertlm.Tool(description = "Send a WhatsApp message to a phone number.")
    fun sendWhatsAppMessage(
        @com.google.ai.edge.litertlm.ToolParam(description = "Recipient phone number with country code, e.g. +14155552671")
        phoneNumber: String,
        @com.google.ai.edge.litertlm.ToolParam(description = "The message text to send")
        message: String,
    ): Map<String, Any?> {
        val cleanNumber = phoneNumber.replace("+", "").replace(" ", "").replace("-", "")

        val url = "https://wa.me/$cleanNumber?text=${Uri.encode(message)}"
        try {
            val intent = Intent(Intent.ACTION_VIEW).apply {
                data = Uri.parse(url)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            if (intent.resolveActivity(context.packageManager) != null) {
                context.startActivity(intent)
                return mutableMapOf<String, Any?>().apply {
                    put("success", true)
                    put("action", "whatsapp_opened")
                    put("number", phoneNumber)
                    put("note", "WhatsApp opened with message pre-filled. Tap send to deliver.")
                }
            } else {
                return mutableMapOf<String, Any?>().apply {
                    put("success", false)
                    put("error", "WhatsApp is not installed on this device")
                }
            }
        } catch (e: Exception) {
            return mutableMapOf<String, Any?>().apply {
                put("success", false)
                put("error", e.message ?: "failed to open WhatsApp")
            }
        }
    }

    /** Check whether WhatsApp is installed. */
    fun whatsAppInstalled(): Boolean {
        val permGranted = ContextCompat.checkSelfPermission(
            context,
            android.Manifest.permission.QUERY_ALL_PACKAGES,
        ) == PackageManager.PERMISSION_GRANTED
        val whatsAppPresent = context.packageManager.getLaunchIntentForPackage("com.whatsapp") != null
        return permGranted || whatsAppPresent
    }
}
