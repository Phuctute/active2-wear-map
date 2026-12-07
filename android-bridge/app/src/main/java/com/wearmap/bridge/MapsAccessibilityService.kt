package com.wearmap.bridge

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class MapsAccessibilityService : AccessibilityService() {

    companion object {
        private const val MAPS_PKG = "com.google.android.apps.maps"
        @Volatile var isConnected: Boolean = false

        private val IGNORE_KEYWORDS = listOf(
            "chậm hơn", "cham hon", "nhanh hơn", "nhanh hon",
            "slower", "faster", "tương tự", "tuong tu", "similar"
        )
        private val ETA_REGEX = Regex(
            """(\d+\s*(?:giờ|gio|hrs?|g|h)\s*\d+\s*(?:phút|phut|mins?|ph|p|m)(?![\p{L}])|\d+\s*(?:giờ|gio|hrs?)(?![\p{L}])|\d+\s*(?:phút|phut|mins?|ph)(?![\p{L}]))""",
            RegexOption.IGNORE_CASE
        )
        private val DIST_REGEX = Regex("""(\d+(?:[.,]\d+)?\s*(?:km|m|mi|ft))(?![\p{L}])""", RegexOption.IGNORE_CASE)
        private val TIME_REGEX = Regex("""\b(\d{1,2}:\d{2})\b""")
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
        BridgeForegroundService.ensureRunning(this)
        if (!NavStateStore.active) return

        val now = System.currentTimeMillis()
        if (now - lastScanAt < 500L) return
        lastScanAt = now

        val root = try {
            rootInActiveWindow
        } catch (_: Exception) {
            null
        } ?: return

        val texts = mutableListOf<String>()
        val seen = HashSet<String>()
        try {
            collectTexts(root, 0, texts, seen)
        } catch (_: Exception) {}

        var foundEta = ""
        var foundRemDist = ""
        var foundArrival = ""

        for (raw in texts) {
            val low = raw.lowercase()
            if (IGNORE_KEYWORDS.any { low.contains(it) }) continue

            if (foundEta.isEmpty()) {
                val em = ETA_REGEX.find(raw)
                if (em != null && !DIST_REGEX.containsMatchIn(raw)) {
                    foundEta = normalizeEta(em.groupValues[1])
                }
            }

            if (foundRemDist.isEmpty() || foundArrival.isEmpty()) {
                val dm = DIST_REGEX.find(raw)
                val tm = TIME_REGEX.find(raw)
                if (dm != null && (tm != null || raw.contains("·") || raw.contains("•"))) {
                    if (foundRemDist.isEmpty()) {
                        foundRemDist = dm.groupValues[1].replace(",", ".").trim()
                    }
                    if (foundArrival.isEmpty() && tm != null) {
                        foundArrival = tm.groupValues[1]
                    }
                }
            }

            if (foundEta.isNotEmpty() && foundRemDist.isNotEmpty() && foundArrival.isNotEmpty()) break
        }

        if (foundEta.isNotEmpty() || foundRemDist.isNotEmpty() || foundArrival.isNotEmpty()) {
            NavStateStore.updateAccessibilityTrip(foundEta, foundRemDist, foundArrival)
        }
    }

    private fun collectTexts(
        node: AccessibilityNodeInfo?,
        depth: Int,
        out: MutableList<String>,
        seen: HashSet<String>
    ) {
        if (node == null || depth > 14 || out.size >= 100) return
        val visible = try { node.isVisibleToUser } catch (_: Exception) { true }
        if (!visible) return
        val rawText = try {
            (node.text?.toString() ?: node.contentDescription?.toString() ?: "")
                .replace('\u00a0', ' ')
                .replace('\u202f', ' ')
                .trim()
        } catch (_: Exception) {
            ""
        }
        if (rawText.isNotEmpty() && rawText.length <= 80 && seen.add(rawText)) {
            out.add(rawText)
        }
        val count = try { node.childCount } catch (_: Exception) { 0 }
        for (i in 0 until count) {
            val child = try { node.getChild(i) } catch (_: Exception) { null } ?: continue
            collectTexts(child, depth + 1, out, seen)
        }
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
