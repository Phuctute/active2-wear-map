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
        active = isActive
        distNext = dist
        street = streetName
        maneuver = turnType
        eta = etaStr
        remDist = remDistStr
        arrival = arrivalStr
        if (dest.isNotBlank()) {
            destQuery = dest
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
        ts = System.currentTimeMillis()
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
        obj.put("ts", ts)
        return obj.toString()
    }
}
