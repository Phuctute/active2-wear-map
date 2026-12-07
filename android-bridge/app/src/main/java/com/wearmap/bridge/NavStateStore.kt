package com.wearmap.bridge

import org.json.JSONObject

object NavStateStore {
    @Volatile var active: Boolean = false
    @Volatile var lat: Double = 0.0
    @Volatile var lon: Double = 0.0
    @Volatile var bearing: Float = 0f
    @Volatile var speed: Float = 0f
    @Volatile var distNext: String = ""
    @Volatile var street: String = ""
    @Volatile var maneuver: String = "straight"
    @Volatile var eta: String = ""
    @Volatile var remDist: String = ""
    @Volatile var arrival: String = ""
    @Volatile var destQuery: String = ""
    @Volatile var sharedDest: String = ""
    @Volatile var sharedTs: Long = 0L
    @Volatile var routePoints: List<Pair<Double, Double>> = emptyList()
    @Volatile var destLat: Double = 0.0
    @Volatile var destLon: Double = 0.0
    @Volatile var routeVersion: Long = 0L
    @Volatile var debugNotif: String = ""
    @Volatile var pendingAutoDest: String = ""
    @Volatile var pendingAutoTs: Long = 0L
    @Volatile var lastAutoTriggeredDest: String = ""
    @Volatile var ts: Long = 0L

    @Synchronized
    fun updateLocation(newLat: Double, newLon: Double, newBearing: Float, newSpeed: Float) {
        lat = newLat
        lon = newLon
        if (newBearing > 0f) {
            bearing = newBearing
        }
        speed = newSpeed
        ts = System.currentTimeMillis()
    }

    @Synchronized
    fun updateNavigation(
        isActive: Boolean,
        dist: String,
        streetName: String,
        turnType: String,
        etaStr: String,
        remDistStr: String,
        arrivalStr: String,
        dest: String
    ) {
        val wasActive = active
        active = isActive
        distNext = dist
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
        if (dest.isNotBlank()) {
            destQuery = dest
        }
        if (!wasActive && isActive) {
            promotePendingDestination()
        }
        ts = System.currentTimeMillis()
    }

    @Synchronized
    fun clearNavigation() {
        active = false
        distNext = ""
        street = ""
        maneuver = "straight"
        eta = ""
        remDist = ""
        arrival = ""
        lastAutoTriggeredDest = ""
        ts = System.currentTimeMillis()
    }

    @Synchronized
    fun updatePendingAutoDest(dest: String) {
        val cleaned = dest.trim()
        if (cleaned.isNotEmpty()) {
            pendingAutoDest = cleaned
            pendingAutoTs = System.currentTimeMillis()
        }
    }

    @Synchronized
    fun promotePendingDestination() {
        val now = System.currentTimeMillis()
        if (
            pendingAutoDest.isNotBlank() &&
            now - pendingAutoTs < 180_000L &&
            pendingAutoDest != lastAutoTriggeredDest
        ) {
            lastAutoTriggeredDest = pendingAutoDest
            setSharedDestination(pendingAutoDest)
        }
    }

    @Synchronized
    fun updateEtaIfEmpty(newEta: String) {
        val cleaned = newEta.trim()
        if (active && eta.isBlank() && cleaned.isNotEmpty()) {
            eta = cleaned
            ts = System.currentTimeMillis()
        }
    }

    @Synchronized
    fun setSharedDestination(dest: String) {
        val cleaned = dest.trim()
        if (cleaned.isNotEmpty()) {
            sharedDest = cleaned
            sharedTs = System.currentTimeMillis()
            ts = sharedTs
        }
    }

    @Synchronized
    fun updateRoute(points: List<Pair<Double, Double>>, dLat: Double, dLon: Double) {
        routePoints = points
        destLat = dLat
        destLon = dLon
        routeVersion += 1L
        ts = System.currentTimeMillis()
    }

    @Synchronized
    fun clearRoute() {
        routePoints = emptyList()
        destLat = 0.0
        destLon = 0.0
        routeVersion += 1L
        ts = System.currentTimeMillis()
    }

    @Synchronized
    fun toJson(): String {
        val obj = JSONObject()
        obj.put("active", active)
        obj.put("lat", lat)
        obj.put("lon", lon)
        obj.put("bearing", bearing.toDouble())
        obj.put("speed", speed.toDouble())
        obj.put("distNext", distNext)
        obj.put("street", street)
        obj.put("maneuver", maneuver)
        obj.put("eta", eta)
        obj.put("remDist", remDist)
        obj.put("arrival", arrival)
        obj.put("destQuery", destQuery)
        obj.put("sharedDest", sharedDest)
        obj.put("sharedTs", sharedTs)
        obj.put("routeVersion", routeVersion)
        obj.put("debugNotif", debugNotif)
        obj.put("ts", ts)
        return obj.toString()
    }
}
