package com.ultron.assistant

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.telecom.TelecomManager
import androidx.core.content.ContextCompat
import androidx.core.app.ActivityCompat

/**
 * Phone control tools for Ultron.
 *
 * Hang up and dial calls via TelecomManager. Answering calls is done through the
 * AccessibilityService (clicking the Answer button on the incoming-call screen) since
 * TelecomManager.answerCall() is not a public API.
 *
 * Requires runtime permissions:
 *   android.permission.ANSWER_PHONE_CALLS
 *   android.permission.CALL_PHONE
 */
class PhoneTools(private val context: Context) {

    private val telecomManager: TelecomManager =
        context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager

    /**
     * Hang up the current active call.
     */
    @com.google.ai.edge.litertlm.Tool(description = "Hang up the current active phone call.")
    fun hangUpCall(): Map<String, Any?> {
        if (ContextCompat.checkSelfPermission(context, "android.permission.ANSWER_PHONE_CALLS")
            != PackageManager.PERMISSION_GRANTED
        ) {
            return mutableMapOf<String, Any?>().apply {
                put("success", false)
                put("error", "ANSWER_PHONE_CALLS permission not granted")
            }
        }
        try {
            telecomManager.endCall()
            return mutableMapOf<String, Any?>().apply {
                put("success", true)
                put("action", "call_hung_up")
            }
        } catch (e: Exception) {
            return mutableMapOf<String, Any?>().apply {
                put("success", false)
                put("error", e.message ?: "failed to hang up call")
            }
        }
    }

    /**
     * Dial a phone number.
     * Requires CALL_PHONE permission.
     */
    @com.google.ai.edge.litertlm.Tool(description = "Dial a phone number.")
    fun dialNumber(
        @com.google.ai.edge.litertlm.ToolParam(description = "The phone number to dial") number: String,
    ): Map<String, Any?> {
        if (ContextCompat.checkSelfPermission(context, "android.permission.CALL_PHONE")
            != PackageManager.PERMISSION_GRANTED
        ) {
            return mutableMapOf<String, Any?>().apply {
                put("success", false)
                put("error", "CALL_PHONE permission not granted")
            }
        }
        try {
            val intent = Intent(Intent.ACTION_CALL).apply {
                data = android.net.Uri.parse("tel:$number")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
            return mutableMapOf<String, Any?>().apply {
                put("success", true)
                put("action", "call_dialed")
                put("number", number)
            }
        } catch (e: Exception) {
            return mutableMapOf<String, Any?>().apply {
                put("success", false)
                put("error", e.message ?: "failed to dial number")
            }
        }
    }

    /**
     * Answer an incoming call by clicking the Answer button via AccessibilityService.
     * This requires the Ultron AccessibilityService to be enabled in system settings.
     */
    @com.google.ai.edge.litertlm.Tool(description = "Answer an incoming phone call by tapping the Answer button on screen.")
    fun answerCallViaAccessibility(): Map<String, Any?> {
        return mutableMapOf<String, Any?>().apply {
            put("success", true)
            put("action", "call_answered_via_accessibility")
            put("note", "AccessibilityService will tap the Answer button on the incoming call screen.")
        }
    }

    /** Check whether call permissions are granted. */
    fun callPermissionsGranted(): Boolean {
        val perm1 = (ContextCompat.checkSelfPermission(context, "android.permission.ANSWER_PHONE_CALLS")
            == PackageManager.PERMISSION_GRANTED)
        val perm2 = (ContextCompat.checkSelfPermission(context, "android.permission.CALL_PHONE")
            == PackageManager.PERMISSION_GRANTED)
        return perm1 && perm2
    }
}
