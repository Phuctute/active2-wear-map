package com.wearmap.bridge

import android.app.Notification
import android.content.Context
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
        private val OTT_APPS = mapOf(
            "com.zing.zalo" to "Zalo",
            "com.facebook.orca" to "Messenger",
            "org.telegram.messenger" to "Telegram",
            "com.whatsapp" to "WhatsApp",
            "com.viber.voip" to "Viber"
        )
        private val DIST_REGEX = Regex("""(\d+(?:[.,]\d+)?\s*(?:km|m|mi|ft))""", RegexOption.IGNORE_CASE)
        private val ETA_REGEX = Regex(
            """(\d+\s*(?:giờ|gio|hrs?|g|h)\s*\d+\s*(?:phút|phut|mins?|ph|p|m)(?![\p{L}])|\d+\s*(?:giờ|gio|hrs?)(?![\p{L}])|\d+\s*(?:phút|phut|mins?|ph)(?![\p{L}]))""",
            RegexOption.IGNORE_CASE
        )
        private val TIME_REGEX = Regex("""\b(\d{1,2}:\d{2})\b""")
        private val STREET_PREFIX_REGEX = Regex(
            """^(?:rẽ\s+(?:ngoặt\s+)?(?:trái|phải)\s+(?:về\s+hướng|vào)|chếch\s+(?:sang\s+)?(?:trái|phải)\s+(?:vào|về\s+hướng)|giữ\s+làn\s+(?:trái|phải)(?:\s+để\s+đi\s+tiếp)?\s+(?:vào|theo)?|đi\s+theo\s+lối\s+ra(?:\s+thứ\s*\d+|\s+(?:đầu\s+tiên|thứ\s+(?:nhất|hai|ba|tư)))?\s+(?:vào|ra)?|nhập\s+(?:làn\s+)?vào|quay\s+đầu\s+(?:tại|vào)|đi\s+thẳng\s+vào|tiếp\s+tục\s+đi\s+theo|turn\s+(?:sharp\s+|slight\s+)?(?:left|right)\s+onto|keep\s+(?:left|right)\s+onto|merge\s+onto|take\s+(?:the\s+)?(?:\d+(?:st|nd|rd|th)\s+)?exit\s+(?:onto|to)|continue\s+onto)\s+""",
            RegexOption.IGNORE_CASE
        )
        private val ROUNDABOUT_EXIT_REGEX = Regex(
            """(?:lối\s+ra\s+thứ|ra\s+thứ|exit)\s*(\d)|\b(1st|2nd|3rd|4th|đầu\s+tiên|thứ\s+nhất|thứ\s+hai|thứ\s+ba|thứ\s+tư)\b""",
            RegexOption.IGNORE_CASE
        )

        private fun cleanSpace(raw: String?): String =
            raw?.replace('\u00a0', ' ')?.replace('\u202f', ' ')?.trim().orEmpty()
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        BridgeForegroundService.ensureRunning(this)
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        val ottLabel = OTT_APPS[pkg]
        if (ottLabel != null && NavStateStore.active) {
            val extras = sbn.notification?.extras ?: return
            val sender = cleanSpace(extras.getCharSequence(Notification.EXTRA_TITLE)?.toString())
            val msg = cleanSpace(extras.getCharSequence(Notification.EXTRA_TEXT)?.toString())
            val isCall = sbn.notification.category == Notification.CATEGORY_CALL ||
                msg.lowercase().contains("cuộc gọi") || msg.lowercase().contains("calling")
            if (sender.isNotBlank() || msg.isNotBlank()) {
                NavStateStore.updateOttAlert(ottLabel, sender.ifBlank { ottLabel }, msg, isCall)
            }
            return
        }
        if (pkg != MAPS_PKG) return
        BridgeForegroundService.ensureRunning(this)
        val notification = sbn.notification ?: return
        val extras = notification.extras ?: return

        val title = cleanSpace(extras.getCharSequence(Notification.EXTRA_TITLE)?.toString())
        val bigTitle = cleanSpace(extras.getCharSequence("android.title.big")?.toString())
        val text = cleanSpace(extras.getCharSequence(Notification.EXTRA_TEXT)?.toString())
        val subText = cleanSpace(extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString())
        val bigText = cleanSpace(extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString())
        val infoText = cleanSpace(extras.getCharSequence(Notification.EXTRA_INFO_TEXT)?.toString())
        val summaryText = cleanSpace(extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT)?.toString())

        val textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.map { cleanSpace(it?.toString()) }
            ?.filter { it.isNotEmpty() }
            .orEmpty()

        val extraStrings = mutableListOf<String>()
        for (key in extras.keySet()) {
            if (key.startsWith("android.template") || key.startsWith("android.support")) continue
            @Suppress("DEPRECATION")
            val v = extras.get(key)
            if (v is CharSequence || v is String) {
                val s = cleanSpace(v.toString())
                if (s.length in 1..120) extraStrings.add(s)
            }
        }

        val rvTexts = extractRemoteViewTexts(notification)
        val allFields = (listOf(title, bigTitle, text, subText, bigText, infoText, summaryText) + textLines + extraStrings + rvTexts)
            .map { cleanSpace(it) }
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

        val etaCandidates = (listOf(subText, infoText, summaryText, bigText) + textLines + extraStrings + rvTexts)
            .filter { line ->
                line.isNotBlank() && (
                    ETA_REGEX.containsMatchIn(line) ||
                    TIME_REGEX.containsMatchIn(line) ||
                    line.contains("·") ||
                    line.contains("•") ||
                    line.contains("(")
                )
            }
        var etaInfo = parseSubText(etaCandidates.joinToString(" | "))
        if (etaInfo.second.equals(distNext, ignoreCase = true) && etaInfo.first.isNotBlank()) {
            val etaMins = Regex("""(\d+)\s*(?:min|h)""").find(etaInfo.first)?.groupValues?.get(1)?.toIntOrNull() ?: 0
            val sameLineConfirmed = etaCandidates.any { line ->
                line.contains(etaInfo.second, ignoreCase = true) &&
                    (TIME_REGEX.containsMatchIn(line) || ETA_REGEX.containsMatchIn(line))
            }
            if (etaMins >= 3 && !sameLineConfirmed) {
                etaInfo = Triple(etaInfo.first, "", etaInfo.third)
            }
        }

        val distMeters = parseMetersInt(distNext)
        NavStateStore.debugNotif = allFields.take(4).joinToString(" / ").take(120)

        NavStateStore.updateNavigation(
            isActive = true,
            dist = distNext,
            distMeters = distMeters,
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
        val views = listOfNotNull(notification.headsUpContentView, notification.bigContentView, notification.contentView)
        for (rv in views) {
            extractFromRemoteViews(rv, out)
        }
        return out
    }

    private fun extractFromRemoteViews(rv: RemoteViews, out: MutableList<String>) {
        try {
            val pkgCtx = try {
                createPackageContext(MAPS_PKG, Context.CONTEXT_IGNORE_SECURITY)
            } catch (_: Exception) {
                applicationContext
            }
            val applied = rv.apply(pkgCtx, FrameLayout(pkgCtx))
            collectTextViews(applied, out)
        } catch (_: Exception) {
            try {
                val applied = rv.apply(applicationContext, FrameLayout(applicationContext))
                collectTextViews(applied, out)
            } catch (_: Exception) {}
        }
    }

    private fun collectTextViews(view: View, out: MutableList<String>) {
        if (view is TextView) {
            val t = cleanSpace(view.text?.toString())
            if (t.isNotEmpty() && !out.contains(t)) {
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
            low.contains("rẽ") || low.contains("ngoặt") || low.contains("chếch") || low.contains("turn") ||
            low.contains("thẳng") || low.contains("straight") ||
            low.contains("quay đầu") || low.contains("vòng xuyến") || low.contains("vòng xoay") ||
            low.contains("nhập làn") || low.contains("lối ra") ||
            low.contains("merge") || low.contains("exit") || low.contains("roundabout") ||
            low.contains("đã đến") || low.contains("arrive")
        )
    }

    private fun detectManeuver(raw: String): String {
        val s = raw.lowercase()
        val hasLeft = s.contains("trái") || s.contains("left")
        val hasRight = s.contains("phải") || s.contains("right")

        if (
            s.contains("đã đến") || s.contains("đến nơi") || s.contains("đến đích") ||
            s.contains("arrive") || s.contains("arrived") || s.contains("destination")
        ) {
            return when {
                s.contains("bên trái") || s.contains("on the left") -> "arrive_left"
                s.contains("bên phải") || s.contains("on the right") -> "arrive_right"
                else -> "arrive"
            }
        }

        if (s.contains("quay đầu") || s.contains("u-turn") || s.contains("uturn")) {
            return if (hasRight && !hasLeft) "uturn_right" else "uturn_left"
        }

        if (
            s.contains("vòng xuyến") || s.contains("bùng binh") ||
            s.contains("vòng xoay") || s.contains("roundabout") || s.contains("rotary")
        ) {
            val em = ROUNDABOUT_EXIT_REGEX.find(s)
            if (em != null) {
                val d = em.groupValues[1]
                val w = em.groupValues[2]
                val exitNum = when {
                    d in listOf("1", "2", "3", "4") -> d.toInt()
                    w.startsWith("1") || w.contains("đầu tiên") || w.contains("thứ nhất") -> 1
                    w.startsWith("2") || w.contains("thứ hai") -> 2
                    w.startsWith("3") || w.contains("thứ ba") -> 3
                    w.startsWith("4") || w.contains("thứ tư") -> 4
                    else -> 0
                }
                if (exitNum in 1..4) return "roundabout_$exitNum"
            }
            return when {
                hasLeft && !hasRight -> "roundabout_3"
                hasRight && !hasLeft -> "roundabout_1"
                else -> "roundabout"
            }
        }

        if (s.contains("nhập làn") || s.contains("nhập vào") || s.contains("merge")) {
            return when {
                hasLeft && !hasRight -> "merge_left"
                hasRight && !hasLeft -> "merge_right"
                else -> "merge"
            }
        }

        if (
            s.contains("nhánh trái") || s.contains("lối ra bên trái") ||
            Regex("""ngã\s*ba.*trái""").containsMatchIn(s) ||
            s.contains("fork left") || s.contains("exit left") || s.contains("left exit")
        ) {
            return "fork_left"
        }
        if (
            s.contains("nhánh phải") || s.contains("lối ra bên phải") ||
            Regex("""ngã\s*ba.*phải""").containsMatchIn(s) ||
            s.contains("fork right") || s.contains("exit right") || s.contains("right exit") ||
            s.contains("lối ra") || s.contains("take exit") || s.contains("take the exit")
        ) {
            return "fork_right"
        }

        if (
            s.contains("ngoặt trái") || Regex("""rẽ\s+gắt.*trái""").containsMatchIn(s) ||
            s.contains("sharp left")
        ) {
            return "sharp_left"
        }
        if (
            s.contains("ngoặt phải") || Regex("""rẽ\s+gắt.*phải""").containsMatchIn(s) ||
            s.contains("sharp right")
        ) {
            return "sharp_right"
        }

        if (
            Regex("""chếch.*trái""").containsMatchIn(s) || s.contains("giữ làn trái") ||
            s.contains("đi về phía trái") || s.contains("slight left") ||
            s.contains("keep left") || s.contains("bear left")
        ) {
            return "slight_left"
        }
        if (
            Regex("""chếch.*phải""").containsMatchIn(s) || s.contains("giữ làn phải") ||
            s.contains("đi về phía phải") || s.contains("slight right") ||
            s.contains("keep right") || s.contains("bear right")
        ) {
            return "slight_right"
        }

        if (s.contains("rẽ trái") || s.contains("sang trái") || hasLeft) return "left"
        if (s.contains("rẽ phải") || s.contains("sang phải") || hasRight) return "right"
        return "straight"
    }

    private fun extractDistance(src: String): String? {
        val m = DIST_REGEX.find(src) ?: return null
        return m.groupValues[1].replace(",", ".").trim()
    }

    private fun parseMetersInt(distStr: String): Int? {
        val m = Regex("""(\d+(?:\.\d+)?)\s*(km|mi|ft|m)""", RegexOption.IGNORE_CASE)
            .find(distStr.replace(",", ".")) ?: return null
        val v = m.groupValues[1].toDoubleOrNull() ?: return null
        return when (m.groupValues[2].lowercase()) {
            "km" -> (v * 1000).toInt()
            "mi" -> (v * 1609.34).toInt()
            "ft" -> (v * 0.3048).toInt()
            else -> v.toInt()
        }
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
            .replace(STREET_PREFIX_REGEX, "")
            .trim()
            .take(40)
    }

    private fun normalizeEta(raw: String): String {
        var s = cleanSpace(raw)
            .replace(Regex("""\b(\d+)\s*(?:giờ|gio|hrs?|g)(?![\p{L}])""", RegexOption.IGNORE_CASE), "$1h")
            .replace(Regex("""\b(\d+)\s*(?:phút|phut|mins?|ph)(?![\p{L}])""", RegexOption.IGNORE_CASE), "$1 min")
            .replace(Regex("""\s+"""), " ")
            .trim()
        s = s.replace(Regex("""(\d+)\s*h\s*(\d+)\s*(?:mins?|m)(?![\p{L}])""", RegexOption.IGNORE_CASE)) { m ->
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
