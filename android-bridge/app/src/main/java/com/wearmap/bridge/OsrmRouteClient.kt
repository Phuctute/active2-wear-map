package com.wearmap.bridge

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

object OsrmRouteClient {
    data class DestCoord(val lat: Double, val lon: Double, val label: String)

    fun resolveAndFetchRoute(rawInput: String, startLat: Double, startLon: Double): Pair<String, List<NavStateStore.TrailPoint>> {
        val dest = resolveDestination(rawInput)
            ?: return Pair("Không tìm thấy tọa độ điểm đến", emptyList())
        if (startLat.isNaN() || startLon.isNaN()) {
            return Pair("Chưa có vị trí hiện tại của ĐT", emptyList())
        }
        val pts = fetchOsrmPolyline(startLat, startLon, dest.lat, dest.lon)
        if (pts.isEmpty()) {
            return Pair("Không lấy được tuyến OSRM tới ${dest.label}", emptyList())
        }
        return Pair("Tuyến thật tới ${dest.label} (${pts.size} điểm)", pts)
    }

    fun resolveDestination(rawInput: String): DestCoord? {
        val text = rawInput.trim()
        if (text.isEmpty()) return null

        extractCoordsFromText(text)?.let { return it }

        val urlMatch = Regex("""https?://\S+""").find(text)?.value
        if (urlMatch != null) {
            val resolvedUrl = followRedirects(urlMatch)
            extractCoordsFromText(resolvedUrl)?.let { return it }
        }

        // Fall back to Nominatim free geocoding for place names / addresses
        val query = text
            .replace(Regex("""https?://\S+"""), "")
            .replace(Regex("""\s+"""), " ")
            .trim()
        if (query.length < 2) return null

        return try {
            val encoded = URLEncoder.encode(query, "UTF-8")
            val api = "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=$encoded"
            val conn = (URL(api).openConnection() as HttpURLConnection).apply {
                connectTimeout = 4500
                readTimeout = 4500
                setRequestProperty("User-Agent", "WearMapBridge/1.0")
            }
            val body = if (conn.responseCode == 200) conn.inputStream.bufferedReader().use { it.readText() } else ""
            conn.disconnect()
            if (body.isBlank()) return null
            val arr = JSONArray(body)
            if (arr.length() == 0) return null
            val item = arr.getJSONObject(0)
            val lat = item.getString("lat").toDoubleOrNull() ?: return null
            val lon = item.getString("lon").toDoubleOrNull() ?: return null
            val name = item.optString("display_name", query).substringBefore(",").take(28)
            DestCoord(lat, lon, name)
        } catch (_: Exception) {
            null
        }
    }

    private fun extractCoordsFromText(s: String): DestCoord? {
        val patterns = listOf(
            Regex("""!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)"""),
            Regex("""@(-?\d+\.\d+),(-?\d+\.\d+)"""),
            Regex("""[?&](?:q|query|ll|destination)=(-?\d+\.\d+),(-?\d+\.\d+)"""),
            Regex("""geo:(-?\d+\.\d+),(-?\d+\.\d+)"""),
            Regex("""^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$""")
        )
        for (re in patterns) {
            val m = re.find(s) ?: continue
            val lat = m.groupValues[1].toDoubleOrNull() ?: continue
            val lon = m.groupValues[2].toDoubleOrNull() ?: continue
            if (lat in -85.0..85.0 && lon in -180.0..180.0) {
                return DestCoord(lat, lon, "%.4f,%.4f".format(lat, lon))
            }
        }
        return null
    }

    private fun followRedirects(urlStr: String): String {
        var current = urlStr
        for (step in 0..4) {
            try {
                val conn = (URL(current).openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = false
                    connectTimeout = 3500
                    readTimeout = 3500
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                }
                val code = conn.responseCode
                val loc = conn.getHeaderField("Location")
                conn.disconnect()
                if (code in 300..399 && !loc.isNullOrBlank()) {
                    current = URL(URL(current), loc).toString()
                    if (extractCoordsFromText(current) != null) return current
                } else {
                    return current
                }
            } catch (_: Exception) {
                return current
            }
        }
        return current
    }

    private fun fetchOsrmPolyline(startLat: Double, startLon: Double, destLat: Double, destLon: Double): List<NavStateStore.TrailPoint> {
        return try {
            val api = "https://router.project-osrm.org/route/v1/driving/$startLon,$startLat;$destLon,$destLat?overview=full&geometries=geojson"
            val conn = (URL(api).openConnection() as HttpURLConnection).apply {
                connectTimeout = 5000
                readTimeout = 5000
                setRequestProperty("User-Agent", "WearMapBridge/1.0")
            }
            val body = if (conn.responseCode == 200) conn.inputStream.bufferedReader().use { it.readText() } else ""
            conn.disconnect()
            if (body.isBlank()) return emptyList()
            val root = JSONObject(body)
            val routes = root.optJSONArray("routes") ?: return emptyList()
            if (routes.length() == 0) return emptyList()
            val coords = routes.getJSONObject(0).getJSONObject("geometry").getJSONArray("coordinates")
            val out = ArrayList<NavStateStore.TrailPoint>(coords.length())
            for (i in 0 until coords.length()) {
                val pt = coords.getJSONArray(i)
                out.add(NavStateStore.TrailPoint(pt.getDouble(1), pt.getDouble(0)))
            }
            out
        } catch (_: Exception) {
            emptyList()
        }
    }
}
