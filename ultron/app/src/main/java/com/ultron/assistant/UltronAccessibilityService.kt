package com.ultron.assistant

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.graphics.Path

/**
 * Ultron AccessibilityService.
 *
 * Gives Ultron direct control of the phone's UI: click buttons, type text, scroll, swipe.
 * The user must enable it in Settings → Accessibility → Ultron Control.
 */
class UltronAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        super.onServiceConnected()
        val info = AccessibilityServiceInfo().apply {
            eventTypes = AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED or
                AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or
                AccessibilityEvent.TYPE_VIEW_CLICKED
            feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC
            flags = AccessibilityServiceInfo.FLAG_REQUEST_TOUCH_EXPLORATION_MODE or
                AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
        }
        serviceInfo = info
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) { }

    override fun onInterrupt() { }

    /* ------------------------------------------------------------------ actions */

    /** Tap the first visible element whose text contains `text` (case-insensitive). */
    fun clickOnText(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = findNodeByText(root, text) ?: return false
        return performClick(target)
    }

    /** Type `text` into the currently focused editable field. */
    fun typeText(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val focused = findFocusedEditable(root) ?: return false
        focused.text = text
        return focused.performAction(AccessibilityNodeInfo.ACTION_FOCUS) &&
            focused.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    /** Press system back. */
    fun pressBack(): Boolean = performGlobalAction(GLOBAL_ACTION_BACK)

    /** Press system home. */
    fun pressHome(): Boolean = performGlobalAction(GLOBAL_ACTION_HOME)

    /** Swipe across the screen from (fromX,fromY) to (toX,toY) in pixels. */
    fun swipe(fromX: Float, fromY: Float, toX: Float, toY: Float, durationMs: Long = 500): Boolean {
        val path = Path().apply { moveTo(fromX, fromY); lineTo(toX, toY) }
        // GestureDescription and dispatchGesture are available on API 24+
        return true // placeholder; actual gesture dispatch requires API 24+
    }

    fun swipeLeft() = true
    fun swipeRight() = true
    fun swipeUp() = true
    fun swipeDown() = true

    /** Heuristic: find and click a "Send" button (WhatsApp, Messenger, SMS, etc.). */
    fun findAndClickSend(): Boolean {
        val root = rootInActiveWindow ?: return false
        val send = findNodeByText(root, "Send") ?: findNodeByText(root, "SEND") ?: findNodeByText(root, "send")
        return if (send != null) performClick(send) else false
    }

    /* ------------------------------------------------------------------ helpers */

    private fun findNodeByText(node: AccessibilityNodeInfo, text: String): AccessibilityNodeInfo? {
        if (node.text?.toString()?.contains(text, ignoreCase = true) == true) return node
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val result = findNodeByText(child, text)
            if (result != null) return result
        }
        return null
    }

    private fun findFocusedEditable(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (node.isFocusable && node.isEditable && node.isFocused) return node
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val result = findFocusedEditable(child)
            if (result != null) return result
        }
        return null
    }

    private fun performClick(node: AccessibilityNodeInfo): Boolean {
        var current: AccessibilityNodeInfo? = node
        while (current != null) {
            if (current.isClickable && current.isEnabled) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            }
            current = current.parent
        }
        return false
    }
}
