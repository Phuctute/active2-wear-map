package com.wearmap.bridge

import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

object NavStateStore {
    data class TrailPoint(val lat: Double, val lon: Double)

    @Volatile var active: Boolean = false
    @Volatile var source: String = "gmaps"
    @Volatile var distNext: String = ""
    @Volatile var distNextMeters: Int? = null
    @Volatile var street: String = ""
    @Volatile var maneuver: String = "straight"
    @Volatile var eta: String = ""
    @Volatile var remDist: String = ""
    @Volatile var arrival: String = ""
    @Volatile var speed: Float = 0f
    @Volatile var speedUpdatedAt: Long = 0L
    @Volatile var lat: Double = Double.NaN
    @Volatile var lon: Double = Double.NaN
    @Volatile var bearing: Float = 0f
    @Volatile var hasLocation: Boolean = false
    @Volatile var mapSeq: Long = 0L
    @Volatile var ottApp: String = ""
    @Volatile var ottSender: String = ""
    @Volatile var ottText: String = ""
    @Volatile var ottIsCall: Boolean = false
    @Volatile var ottId: String = ""
    @Volatile var ottTs: Long = 0L
    @Volatile var debugNotif: String = ""
    @Volatile var ts: Long = 0L

    private val trail = ArrayDeque<TrailPoint>()
    @Volatile var routeLabel: String = ""
    private var routePolyline: List<TrailPoint> = emptyList()
    private var lastMapLat: Double = Double.NaN
    private var lastMapLon: Double = Double.NaN
    private var lastMapBearing: Float = 0f
    private var lastMapBumpAt: Long = 0L

    @Synchronized
    fun updateLocation(
        newLat: Double,
        newLon: Double,
        newBearing: Float?,
        newSpeed: Float,
        fromGps: Boolean = true
    ) {
        val now = System.currentTimeMillis()
        if (fromGps) {
            speed = if (newSpeed >= 0f) newSpeed else 0f
            speedUpdatedAt = now
        }

        val prevLat = lat
        val prevLon = lon
        lat = newLat
        lon = newLon
        hasLocation = !newLat.isNaN() && !newLon.isNaN()

        if (newBearing != null && !newBearing.isNaN()) {
            bearing = ((newBearing % 360f) + 360f) % 360f
        } else if (!prevLat.isNaN() && !prevLon.isNaN() && distanceMeters(prevLat, prevLon, newLat, newLon) >= 4.0) {
            bearing = bearingDeg(prevLat, prevLon, newLat, newLon)
        }

        if (active && hasLocation) {
            val lastTrail = trail.lastOrNull()
            if (lastTrail == null || distanceMeters(lastTrail.lat, lastTrail.lon, newLat, newLon) >= 8.0) {
                trail.addLast(TrailPoint(newLat, newLon))
                while (trail.size > 40) trail.removeFirst()
            }
        }

        val distMoved = if (lastMapLat.isNaN() || lastMapLon.isNaN()) 999.0
        else distanceMeters(lastMapLat, lastMapLon, newLat, newLon)
        val bearingDiff = angleDiff(bearing, lastMapBearing)
        if (distMoved >= 16.0 || bearingDiff >= 15f || now - lastMapBumpAt >= 3000L) {
            lastMapLat = newLat
            lastMapLon = newLon
            lastMapBearing = bearing
            lastMapBumpAt = now
            mapSeq++
        }
        ts = now
    }

    @Synchronized
    fun getTrailSnapshot(): List<TrailPoint> = trail.toList()

    @Synchronized
    fun setRoutePolyline(points: List<TrailPoint>, label: String) {
        routePolyline = points
        routeLabel = label
        if (hasLocation) mapSeq++
        ts = System.currentTimeMillis()
    }

    @Synchronized
    fun getRoutePolylineSnapshot(): List<TrailPoint> = routePolyline

    @Synchronized
    fun getNextRouteBearing(): Float? {
        if (!hasLocation || routePolyline.size < 2) return null
        var bestIdx = 0
        var bestDist = Double.MAX_VALUE
        for (i in routePolyline.indices) {
            val d = distanceMeters(lat, lon, routePolyline[i].lat, routePolyline[i].lon)
            if (d < bestDist) {
                bestDist = d
                bestIdx = i
            }
        }
        val targetIdx = minOf(routePolyline.size - 1, bestIdx + 2)
        if (targetIdx == bestIdx) return null
        val target = routePolyline[targetIdx]
        if (distanceMeters(lat, lon, target.lat, target.lon) < 5.0) return null
        return bearingDeg(lat, lon, target.lat, target.lon)
    }

    @Synchronized
    fun effectiveSpeed(): Float {
        if (!hasLocation || speedUpdatedAt <= 0L) return 0f
        if (System.currentTimeMillis() - speedUpdatedAt > 5000L) return 0f
        return speed
    }

    @Synchronized
    fun updateSpeed(newSpeed: Float) {
        speed = if (newSpeed >= 0f) newSpeed else 0f
        speedUpdatedAt = System.currentTimeMillis()
        ts = speedUpdatedAt
    }

    @Synchronized
    fun updateOttAlert(appName: String, sender: String, text: String, isCall: Boolean) {
        ottApp = appName
        ottSender = sender
        ottText = text
        ottIsCall = isCall
        ottTs = System.currentTimeMillis()
        ottId = "${appName}_${sender}_${ottTs}"
        ts = ottTs
    }

    @Synchronized
    fun updateNavigation(
        isActive: Boolean,
        dist: String,
        distMeters: Int? = null,
        streetName: String,
        turnType: String,
        etaStr: String,
        remDistStr: String,
        arrivalStr: String,
        @Suppress("UNUSED_PARAMETER") dest: String = "",
        navSource: String = "gmaps"
    ) {
        val wasActive = active
        val prevTurn = maneuver
        val prevDist = distNext
        val now = System.currentTimeMillis()
        active = isActive
        source = navSource
        distNext = dist
        distNextMeters = distMeters
        street = streetName
        maneuver = turnType
        if (etaStr.isNotBlank()) {
            eta = etaStr
        } else if (!wasActive) {
            eta = ""
        }
        if (remDistStr.isNotBlank()) {
            remDist = remDistStr
        } else if (!wasActive) {
            remDist = ""
        }
        if (arrivalStr.isNotBlank()) {
            arrival = arrivalStr
        } else if (!wasActive) {
            arrival = ""
        }
        if (!wasActive && isActive && hasLocation) {
            mapSeq++
        } else if (wasActive && isActive && hasLocation && (prevTurn != turnType || prevDist != dist)) {
            mapSeq++
        }
        ts = now
    }

    @Synchronized
    fun updateAccessibilityTrip(newEta: String, newRemDist: String, newArrival: String) {
        if (!active) return
        var changed = false
        if (newEta.isNotBlank() && eta != newEta) {
            eta = newEta
            changed = true
        }
        if (newRemDist.isNotBlank() && remDist != newRemDist) {
            remDist = newRemDist
            changed = true
        }
        if (newArrival.isNotBlank() && arrival != newArrival) {
            arrival = newArrival
            changed = true
        }
        if (changed) {
            ts = System.currentTimeMillis()
        }
    }

    @Synchronized
    fun clearNavigation() {
        active = false
        distNext = ""
        distNextMeters = null
        street = ""
        maneuver = "straight"
        eta = ""
        remDist = ""
        arrival = ""
        speed = 0f
        speedUpdatedAt = 0L
        trail.clear()
        ts = System.currentTimeMillis()
    }

    @Synchronized
    fun toJson(): String {
        val now = System.currentTimeMillis()
        val obj = JSONObject()
        obj.put("active", active)
        obj.put("source", source)
        obj.put("distNext", distNext)
        obj.put("distNextMeters", distNextMeters ?: JSONObject.NULL)
        obj.put("street", street)
        obj.put("maneuver", maneuver)
        obj.put("eta", eta)
        obj.put("remDist", remDist)
        obj.put("arrival", arrival)
        obj.put("speed", effectiveSpeed().toDouble())
        obj.put("hasLocation", hasLocation)
        obj.put("lat", if (hasLocation) lat else JSONObject.NULL)
        obj.put("lon", if (hasLocation) lon else JSONObject.NULL)
        obj.put("bearing", bearing.toDouble())
        obj.put("mapSeq", mapSeq)
        obj.put("debugNotif", debugNotif)
        obj.put("ts", ts)
        if (ottId.isNotEmpty() && now - ottTs <= 20_000L) {
            val ott = JSONObject()
            ott.put("id", ottId)
            ott.put("app", ottApp)
            ott.put("sender", ottSender)
            ott.put("text", ottText)
            ott.put("isCall", ottIsCall)
            obj.put("ottAlert", ott)
        }
        return obj.toString()
    }

    private fun distanceMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val r = 6371000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
            sin(dLon / 2) * sin(dLon / 2)
        return r * 2.0 * atan2(sqrt(a), sqrt(1.0 - a))
    }

    private fun bearingDeg(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Float {
        val phi1 = Math.toRadians(lat1)
        val phi2 = Math.toRadians(lat2)
        val dLon = Math.toRadians(lon2 - lon1)
        val y = sin(dLon) * cos(phi2)
        val x = cos(phi1) * sin(phi2) - sin(phi1) * cos(phi2) * cos(dLon)
        return (((Math.toDegrees(atan2(y, x)) + 360.0) % 360.0)).toFloat()
    }

    private fun angleDiff(a: Float, b: Float): Float {
        val d = abs(a - b) % 360f
        return if (d > 180f) 360f - d else d
    }
}
