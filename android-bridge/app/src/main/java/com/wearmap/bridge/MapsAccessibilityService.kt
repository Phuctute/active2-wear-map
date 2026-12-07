package com.wearmap.bridge

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class MapsAccessibilityService : AccessibilityService() {

    companion object {
        private const val MAPS_PKG = "com.google.android.apps.maps"
        @Volatile var isConnected: Boolean = false

        private val DEST_VIEW_HINTS = listOf(
            "directions_endpoint",
            "destination",
            "waypoint_textbox",
            "search_omnibox_text_box",
            "place_title"
        )
        private val BOILERPLATE_PREFIXES = listOf(
            "vị trí của bạn",
            "your location",
            "chọn điểm đến",
            "choose destination",
            "tìm kiếm ở đây",
            "search here",
            "bắt đầu",
            "bat dau",
            "start",
            "chỉ đường",
            "chi duong",
            "directions",
            "xem trước",
            "preview",
            "các bước",
            "steps",
            "thêm điểm dừng",
            "add stop",
            "khởi hành",
            "depart",
            "đổi phương tiện",
            "ô tô",
            "xe máy",
            "đi bộ",
            "chậm hơn",
            "cham hon",
            "nhanh hơn",
            "nhanh hon",
            "slower",
            "faster",
            "tương tự",
            "tuong tu",
            "similar"
        )
        private val PURE_METRIC_REGEX = Regex(
            """^\d+(?:[.,]\d+)?\s*(?:km|m|mi|ft|phút|phut|ph|min|mins|giờ|gio|g|h|hr|hrs)(?:\s*\(.*\))?$""",
            RegexOption.IGNORE_CASE
        )
        private val ETA_REGEX = Regex(
            """(\d+\s*(?:giờ|gio|hrs?|g|h)\s*\d+\s*(?:phút|phut|mins?|ph|p|m)(?![\p{L}])|\d+\s*(?:giờ|gio|hrs?)(?![\p{L}])|\d+\s*(?:phút|phut|mins?|ph)(?![\p{L}]))""",
            RegexOption.IGNORE_CASE
        )
    }

    @Volatile private var lastScanAt: Long = 0L

    override fun onServiceConnected() {
        super.onServiceConnected()
        isConnected = true
    }

    override fun onDestroy() {
        isConnected = false
        super.onDestroy()
    }

    override fun onInterrupt() {}

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || event.packageName?.toString() != MAPS_PKG) return

        if (event.eventType == AccessibilityEvent.TYPE_VIEW_CLICKED) {
            val clicked = buildString {
                append(event.text.joinToString(" "))
                append(" ")
                append(event.contentDescription ?: "")
            }.lowercase()
            if (clicked.contains("bắt đầu") || clicked.contains("bat dau") || clicked.contains("start")) {
                NavStateStore.promotePendingDestination()
            }
        }

        val now = System.currentTimeMillis()
        if (now - lastScanAt < 500L) return
        lastScanAt = now

        val root = try {
            rootInActiveWindow
        } catch (_: Exception) {
            null
        } ?: return

        val allTexts = mutableListOf<String>()
        var destCandidate: String? = null
        try {
            destCandidate = scanTree(root, 0, allTexts)
        } catch (_: Exception) {}

        if (destCandidate == null) {
            for (i in allTexts.indices) {
                val low = allTexts[i].lowercase()
                if (low == "vị trí của bạn" || low == "your location") {
                    for (j in (i + 1) until minOf(i + 5, allTexts.size)) {
                        if (isValidDestination(allTexts[j])) {
                            destCandidate = allTexts[j]
                            break
                        }
                    }
                    if (destCandidate != null) break
                }
            }
        }

        if (destCandidate != null && isValidDestination(destCandidate)) {
            NavStateStore.updatePendingAutoDest(destCandidate)
        }

        if (NavStateStore.active && NavStateStore.eta.isBlank()) {
            for (t in allTexts) {
                val low = t.lowercase()
                if (
                    low.contains("chậm hơn") || low.contains("cham hon") ||
                    low.contains("nhanh hơn") || low.contains("nhanh hon") ||
                    low.contains("slower") || low.contains("faster") ||
                    low.contains("tương tự") || low.contains("similar")
                ) continue
                val m = ETA_REGEX.find(t)
                if (m != null) {
                    NavStateStore.updateEtaIfEmpty(normalizeEta(m.groupValues[1]))
                    break
                }
            }
        }
    }

    private fun scanTree(
        node: AccessibilityNodeInfo?,
        depth: Int,
        allTexts: MutableList<String>
    ): String? {
        if (node == null || depth > 18) return null
        val viewId = try { node.viewIdResourceName?.lowercase().orEmpty() } catch (_: Exception) { "" }
        val rawText = try {
            (node.text?.toString() ?: node.contentDescription?.toString() ?: "")
                .replace('\u00a0', ' ')
                .replace('\u202f', ' ')
                .trim()
        } catch (_: Exception) {
            ""
        }

        if (rawText.isNotEmpty() && allTexts.size < 120) {
            allTexts.add(rawText)
        }

        if (rawText.isNotEmpty() && DEST_VIEW_HINTS.any { viewId.contains(it) } && isValidDestination(rawText)) {
            return rawText
        }

        val count = try { node.childCount } catch (_: Exception) { 0 }
        for (i in 0 until count) {
            val child = try { node.getChild(i) } catch (_: Exception) { null } ?: continue
            val found = scanTree(child, depth + 1, allTexts)
            if (found != null) return found
        }
        return null
    }

    private fun isValidDestination(raw: String): Boolean {
        val s = raw.trim()
        if (s.length !in 2..100) return false
        val low = s.lowercase()
        if (BOILERPLATE_PREFIXES.any { low == it || low.startsWith("$it ") || low.startsWith("$it:") }) {
            return false
        }
        if (PURE_METRIC_REGEX.matches(s)) return false
        if (Regex("""^\d{1,2}:\d{2}$""").matches(s)) return false
        return true
    }

    private fun normalizeEta(raw: String): String {
        var s = raw.replace('\u00a0', ' ').replace('\u202f', ' ')
            .replace(Regex("""\b(\d+)\s*(?:giờ|gio|hrs?|g)(?![\p{L}])""", RegexOption.IGNORE_CASE), "$1h")
            .replace(Regex("""\b(\d+)\s*(?:phút|phut|mins?|ph)(?![\p{L}])""", RegexOption.IGNORE_CASE), "$1 min")
            .replace(Regex("""\s+"""), " ")
            .trim()
        s = s.replace(Regex("""(\d+)\s*h\s*(\d+)\s*(?:mins?|m)(?![\p{L}])""", RegexOption.IGNORE_CASE)) { m ->
            "${m.groupValues[1]}h ${m.groupValues[2].padStart(2, '0')}m"
        }
        return s
    }
}
