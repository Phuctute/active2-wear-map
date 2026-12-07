package com.wearmap.bridge

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class MapsNotificationListener : NotificationListenerService() {

    companion object {
        private const val MAPS_PKG = "com.google.android.apps.maps"
        private val DIST_REGEX = Regex("""(\d+(?:[.,]\d+)?\s*(?:km|m|mi|ft))""", RegexOption.IGNORE_CASE)
        private val ETA_REGEX = Regex("""(\d+\s*(?:giờ|gio|h|hr|phút|phut|min|m)\b(?:\s*\d+\s*(?:phút|phut|min|m)\b)?)""", RegexOption.IGNORE_CASE)
        private val TIME_REGEX = Regex("""\b(\d{1,2}:\d{2})\b""")
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null || sbn.packageName != MAPS_PKG) return
        val notification = sbn.notification ?: return
        val extras = notification.extras ?: return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()

        val turnSource = listOf(title, text).filter { it.isNotEmpty() }.joinToString(" ")
        val combined = listOf(title, text, subText, bigText).filter { it.isNotEmpty() }.joinToString(" | ")
        if (combined.isBlank()) return

        if (!sbn.isOngoing && !looksLikeNavigation(combined)) return

        // Detect turn ONLY from title + text (never subText which may say "Đến lúc 10:55")
        val maneuver = detectManeuver(turnSource.ifBlank { bigText })
        val distNext = extractDistance(title) ?: extractDistance(text) ?: ""
        val street = extractStreet(title, text, bigText)
        val etaInfo = parseSubText(subText.ifEmpty { bigText })

        NavStateStore.updateNavigation(
            isActive = true,
            dist = distNext,
            streetName = street,
            turnType = maneuver,
            etaStr = etaInfo.first,
            remDistStr = etaInfo.second,
            arrivalStr = etaInfo.third,
            dest = ""
        )
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        if (sbn != null && sbn.packageName == MAPS_PKG && sbn.isOngoing) {
            NavStateStore.clearNavigation()
        }
    }

    private fun looksLikeNavigation(text: String): Boolean {
        val low = text.lowercase()
        return DIST_REGEX.containsMatchIn(low) && (
            low.contains("phút") || low.contains("min") ||
            low.contains("rẽ") || low.contains("turn") ||
            low.contains("thẳng") || low.contains("straight") ||
            low.contains("đã đến") || low.contains("arrive")
        )
    }

    private fun detectManeuver(raw: String): String {
        val s = raw.lowercase()
        return when {
            s.contains("đã đến") || s.contains("đến nơi") || s.contains("đến đích") ||
                s.contains("arrive") || s.contains("arrived") || s.contains("destination") -> "arrive"
            s.contains("quay đầu") || s.contains("u-turn") || s.contains("uturn") -> "uturn"
            s.contains("vòng xuyến") || s.contains("bùng binh") || s.contains("roundabout") || s.contains("rotary") -> "roundabout"
            s.contains("chếch phải") || s.contains("slight right") || s.contains("keep right") -> "slight right"
            s.contains("chếch trái") || s.contains("slight left") || s.contains("keep left") -> "slight left"
            s.contains("rẽ phải") || s.contains("ngoặt phải") || s.contains("right") -> "right"
            s.contains("rẽ trái") || s.contains("ngoặt trái") || s.contains("left") -> "left"
            else -> "straight"
        }
    }

    private fun extractDistance(src: String): String? {
        val m = DIST_REGEX.find(src) ?: return null
        return m.groupValues[1].replace(",", ".").trim()
    }

    private fun extractStreet(title: String, text: String, bigText: String): String {
        val candidate = when {
            text.isNotBlank() && !DIST_REGEX.matches(text) -> text
            title.contains("-") -> title.substringAfter("-").trim()
            title.contains("·") -> title.substringAfter("·").trim()
            bigText.isNotBlank() -> bigText
            else -> title
        }
        return candidate
            .replace(DIST_REGEX, "")
            .replace(Regex("""^[·\-–•\s]+"""), "")
            .trim()
            .take(40)
    }

    private fun normalizeEta(raw: String): String {
        var s = raw
            .replace("giờ", "h", ignoreCase = true)
            .replace("gio", "h", ignoreCase = true)
            .replace("phút", "min", ignoreCase = true)
            .replace("phut", "min", ignoreCase = true)
            .replace(Regex("""\s+"""), " ")
            .trim()
        s = s.replace(Regex("""(\d+)\s*h\s*(\d+)\s*min""", RegexOption.IGNORE_CASE)) { m ->
            val mins = m.groupValues[2].padStart(2, '0')
            "${m.groupValues[1]}h ${mins}m"
        }
        return s
    }

    private fun parseSubText(sub: String): Triple<String, String, String> {
        if (sub.isBlank()) return Triple("", "", "")
        val parts = sub.split("·", "•", "|", "(", ")").map { it.trim() }.filter { it.isNotEmpty() }
        var eta = ""
        var rem = ""
        var arr = ""
        for (p in parts) {
            if (arr.isEmpty()) {
                val tm = TIME_REGEX.find(p)
                if (tm != null && !p.contains("phút", true) && !p.contains("min", true)) {
                    arr = tm.groupValues[1]
                    continue
                }
            }
            if (eta.isEmpty() && (p.contains("phút", true) || p.contains("min", true) || p.contains("giờ", true) || p.contains("hr", true))) {
                val em = ETA_REGEX.find(p)
                eta = normalizeEta(em?.groupValues?.get(1) ?: p)
                continue
            }
            if (rem.isEmpty() && DIST_REGEX.containsMatchIn(p)) {
                rem = extractDistance(p) ?: p
            }
        }
        if (eta.isEmpty()) {
            val em = ETA_REGEX.find(sub)
            if (em != null) eta = normalizeEta(em.groupValues[1])
        }
        return Triple(eta, rem, arr)
    }
}
