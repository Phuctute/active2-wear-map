package com.wearmap.bridge

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.RemoteViews
import android.widget.TextView

class MapsNotificationListener : NotificationListenerService() {

    companion object {
        private const val MAPS_PKG = "com.google.android.apps.maps"
        private val DIST_REGEX = Regex("""(\d+(?:[.,]\d+)?\s*(?:km|m|mi|ft))""", RegexOption.IGNORE_CASE)
        private val ETA_REGEX = Regex(
            """(\d+\s*(?:giờ|gio|g|hr|h)\s*\d+\s*(?:phút|phut|ph|min|m)\b|\d+\s*(?:giờ|gio|hr)\b|\d+\s*(?:phút|phut|ph|min)\b)""",
            RegexOption.IGNORE_CASE
        )
        private val TIME_REGEX = Regex("""\b(\d{1,2}:\d{2})\b""")
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null || sbn.packageName != MAPS_PKG) return
        val notification = sbn.notification ?: return
        val extras = notification.extras ?: return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val bigTitle = extras.getCharSequence("android.title.big")?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val infoText = extras.getCharSequence(Notification.EXTRA_INFO_TEXT)?.toString()?.trim().orEmpty()
        val summaryText = extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT)?.toString()?.trim().orEmpty()

        val rvTexts = extractRemoteViewTexts(notification)
        val allFields = (listOf(title, bigTitle, text, subText, bigText, infoText, summaryText) + rvTexts)
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
        if (allFields.isEmpty()) return

        val combined = allFields.joinToString(" | ")
        if (!sbn.isOngoing && !looksLikeNavigation(combined)) return

        val turnPrimary = listOf(title, text).filter { it.isNotEmpty() }.joinToString(" ")
        val turnFallback = allFields.filter { !isEtaOrArrivalLine(it) }.take(2).joinToString(" ")
        val turnSource = turnPrimary.ifBlank { turnFallback }

        // Detect turn ONLY from primary instruction text (never subText/arrival lines like "Đến lúc 10:55")
        val maneuver = detectManeuver(turnSource)
        val distNext = extractDistance(title)
            ?: extractDistance(text)
            ?: allFields.firstNotNullOfOrNull { f -> if (!isEtaOrArrivalLine(f)) extractDistance(f) else null }
            ?: ""

        val effectiveTitle = title.ifBlank { bigTitle.ifBlank { rvTexts.firstOrNull().orEmpty() } }
        val effectiveText = text.ifBlank { rvTexts.getOrNull(1).orEmpty() }
        val street = extractStreet(effectiveTitle, effectiveText, bigText)

        val etaCandidates = listOf(subText, infoText, summaryText, bigText) + rvTexts + listOf(title, text)
        val etaInfo = parseSubText(etaCandidates.filter { it.isNotBlank() }.joinToString(" | "))

        NavStateStore.debugNotif = allFields.take(4).joinToString(" / ").take(120)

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

    private fun extractRemoteViewTexts(notification: Notification): List<String> {
        val out = mutableListOf<String>()
        @Suppress("DEPRECATION")
        val views = listOfNotNull(notification.bigContentView, notification.contentView)
        for (rv in views) {
            extractFromRemoteViews(rv, out)
        }
        return out
    }

    private fun extractFromRemoteViews(rv: RemoteViews, out: MutableList<String>) {
        try {
            val applied = rv.apply(applicationContext, FrameLayout(applicationContext))
            collectTextViews(applied, out)
        } catch (_: Exception) {}
    }

    private fun collectTextViews(view: View, out: MutableList<String>) {
        if (view is TextView) {
            val t = view.text?.toString()?.trim()
            if (!t.isNullOrEmpty() && !out.contains(t)) {
                out.add(t)
            }
        }
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) {
                collectTextViews(view.getChildAt(i), out)
            }
        }
    }

    private fun isEtaOrArrivalLine(line: String): Boolean {
        val low = line.lowercase()
        return low.contains("đến lúc") || low.contains("den luc") ||
            low.contains("arrive") || ETA_REGEX.containsMatchIn(low)
    }

    private fun looksLikeNavigation(text: String): Boolean {
        val low = text.lowercase()
        return (DIST_REGEX.containsMatchIn(low) || ETA_REGEX.containsMatchIn(low)) && (
            low.contains("phút") || low.contains("phut") || low.contains("ph") || low.contains("min") ||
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
            .replace(Regex("""\b(\d+)\s*(?:giờ|gio|hr|g)\b""", RegexOption.IGNORE_CASE), "$1h")
            .replace(Regex("""\b(\d+)\s*(?:phút|phut|min|ph)\b""", RegexOption.IGNORE_CASE), "$1 min")
            .replace(Regex("""\s+"""), " ")
            .trim()
        s = s.replace(Regex("""(\d+)\s*h\s*(\d+)\s*(?:min|m)\b""", RegexOption.IGNORE_CASE)) { m ->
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
                if (tm != null && !ETA_REGEX.containsMatchIn(p)) {
                    arr = tm.groupValues[1]
                    continue
                }
            }
            if (eta.isEmpty()) {
                val em = ETA_REGEX.find(p)
                if (em != null) {
                    eta = normalizeEta(em.groupValues[1])
                    continue
                }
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
