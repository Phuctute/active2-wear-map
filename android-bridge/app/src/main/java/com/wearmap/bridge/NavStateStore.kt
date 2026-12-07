package com.wearmap.bridge

import org.json.JSONObject

object NavStateStore {
    @Volatile var active: Boolean = false
    @Volatile var distNext: String = ""
    @Volatile var street: String = ""
    @Volatile var maneuver: String = "straight"
    @Volatile var eta: String = ""
    @Volatile var remDist: String = ""
    @Volatile var arrival: String = ""
    @Volatile var speed: Float = 0f
    @Volatile var debugNotif: String = ""
    @Volatile var ts: Long = 0L

    @Synchronized
    fun updateSpeed(newSpeed: Float) {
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
        @Suppress("UNUSED_PARAMETER") dest: String = ""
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
        ts = System.currentTimeMillis()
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
        street = ""
        maneuver = "straight"
        eta = ""
        remDist = ""
        arrival = ""
        ts = System.currentTimeMillis()
    }

    @Synchronized
    fun toJson(): String {
        val obj = JSONObject()
        obj.put("active", active)
        obj.put("distNext", distNext)
        obj.put("street", street)
        obj.put("maneuver", maneuver)
        obj.put("eta", eta)
        obj.put("remDist", remDist)
        obj.put("arrival", arrival)
        obj.put("speed", speed.toDouble())
        obj.put("debugNotif", debugNotif)
        obj.put("ts", ts)
        return obj.toString()
    }
}
