package com.wearmap.bridge

import org.json.JSONObject

object NavStateStore {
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
    @Volatile var ottApp: String = ""
    @Volatile var ottSender: String = ""
    @Volatile var ottText: String = ""
    @Volatile var ottIsCall: Boolean = false
    @Volatile var ottId: String = ""
    @Volatile var ottTs: Long = 0L
    @Volatile var debugNotif: String = ""
    @Volatile var ts: Long = 0L

    @Synchronized
    fun effectiveSpeed(): Float {
        if (speedUpdatedAt <= 0L) return 0f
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
}
