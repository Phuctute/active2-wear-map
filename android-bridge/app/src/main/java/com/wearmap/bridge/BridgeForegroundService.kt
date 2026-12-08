package com.wearmap.bridge

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors

class BridgeForegroundService : Service(), LocationListener {

    companion object {
        const val PORT = 18421
        const val CHANNEL_ID = "wearmap_bridge"
        const val ACTION_REFRESH_LOCATION = "com.wearmap.bridge.REFRESH_LOC"
        @Volatile var isRunning: Boolean = false

        fun ensureRunning(ctx: Context) {
            if (isRunning) return
            val intent = Intent(ctx, BridgeForegroundService::class.java)
            try {
                ContextCompat.startForegroundService(ctx, intent)
            } catch (_: Exception) {}
        }
    }

    private var serverSocket: ServerSocket? = null
    private var serverThread: Thread? = null
    private val clientPool = Executors.newFixedThreadPool(4)
    private var locationManager: LocationManager? = null
    @Volatile private var lastPreciseFixAt: Long = 0L
    @Volatile private var lastPreciseAcc: Float = 999f

    override fun onCreate() {
        super.onCreate()
        isRunning = true
        createNotificationChannel()
        startForegroundSafe()
        startHttpServer()
        startLocationUpdates()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_REFRESH_LOCATION) {
            startForegroundSafe()
            startLocationUpdates()
        } else if (locationManager == null) {
            startLocationUpdates()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        try {
            locationManager?.removeUpdates(this)
        } catch (_: Exception) {}
        try {
            serverSocket?.close()
        } catch (_: Exception) {}
        clientPool.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "WearMap Nav",
                NotificationManager.IMPORTANCE_LOW
            )
            channel.description = "Đồng bộ chỉ đường Google Maps sang Amazfit Active 2"
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun startForegroundSafe() {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("WearMap Nav đang chạy")
            .setContentText("Tự động đồng bộ Google Maps & mini-map → Active 2")
            .setSmallIcon(android.R.drawable.ic_menu_directions)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val hasLoc = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED

            val fgsType = if (hasLoc) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            }
            try {
                startForeground(101, notification, fgsType)
            } catch (_: SecurityException) {
                // Fallback when auto-started from background listener without always-allow location
                try {
                    startForeground(101, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
                } catch (_: Exception) {}
            }
        } else {
            startForeground(101, notification)
        }
    }

    private fun startLocationUpdates() {
        val hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!hasFine && !hasCoarse) return
        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return
        locationManager = lm
        try {
            lm.removeUpdates(this)
            val providers = listOf(
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER
            )
            var bestLast: Location? = null
            for (p in providers) {
                val loc = try { lm.getLastKnownLocation(p) } catch (_: Exception) { null } ?: continue
                if (bestLast == null) {
                    bestLast = loc
                } else {
                    val locAcc = if (loc.hasAccuracy()) loc.accuracy else 999f
                    val bestAcc = if (bestLast.hasAccuracy()) bestLast.accuracy else 999f
                    val newerByFar = loc.time - bestLast.time > 120_000L
                    val muchMoreAccurate = locAcc < bestAcc - 20f && bestLast.time - loc.time < 120_000L
                    if (newerByFar || muchMoreAccurate || (loc.time > bestLast.time && locAcc <= bestAcc + 15f)) {
                        bestLast = loc
                    }
                }
            }
            if (bestLast != null) {
                if (bestLast.hasAccuracy() && bestLast.accuracy <= 35f) {
                    lastPreciseFixAt = System.currentTimeMillis()
                    lastPreciseAcc = bestLast.accuracy
                }
                NavStateStore.updateLocation(
                    bestLast.latitude,
                    bestLast.longitude,
                    if (bestLast.hasBearing()) bestLast.bearing else null,
                    0f,
                    fromGps = false
                )
                MiniMapRenderer.prefetchAsync(bestLast.latitude, bestLast.longitude)
            }
            if (hasFine && lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                // minDistance = 0f ensures stationary zero-speed callbacks arrive instead of sticking on old speed
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1500L, 0f, this)
            }
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 4000L, 10f, this)
            }
            if (lm.isProviderEnabled(LocationManager.PASSIVE_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.PASSIVE_PROVIDER, 1500L, 0f, this)
            }
        } catch (_: SecurityException) {}
    }

    override fun onLocationChanged(location: Location) {
        val isGps = location.provider == LocationManager.GPS_PROVIDER
        val acc = if (location.hasAccuracy()) location.accuracy else 999f
        val now = System.currentTimeMillis()
        val isPrecise = isGps || acc <= 35f
        if (!isPrecise && now - lastPreciseFixAt < 25_000L && acc > lastPreciseAcc + 15f) {
            // Reject coarse Wi-Fi/cell drift when GPS or Google Maps Fused fix is fresh
            return
        }
        if (isPrecise) {
            lastPreciseFixAt = now
            lastPreciseAcc = acc
        }
        val spd = if (isGps && location.hasSpeed()) location.speed else 0f
        val brg = if (location.hasBearing()) {
            location.bearing
        } else {
            NavStateStore.getNextRouteBearing()
        }
        NavStateStore.updateLocation(location.latitude, location.longitude, brg, spd, fromGps = isGps)
        MiniMapRenderer.prefetchAsync(location.latitude, location.longitude)
    }

    private fun startHttpServer() {
        if (serverThread != null) return
        serverThread = Thread {
            try {
                val ss = ServerSocket(PORT, 16, InetAddress.getByName("127.0.0.1"))
                serverSocket = ss
                while (isRunning && !ss.isClosed) {
                    val client = ss.accept()
                    clientPool.execute { handleClient(client) }
                }
            } catch (_: Exception) {}
        }.apply {
            isDaemon = true
            start()
        }
    }

    private fun handleClient(socket: Socket) {
        try {
            socket.soTimeout = 3500
            val path = readHttpPath(socket.getInputStream())
            val out = socket.getOutputStream()
            if (path.startsWith("/map.png")) {
                val trail = NavStateStore.getTrailSnapshot()
                val route = NavStateStore.getRoutePolylineSnapshot()
                val pngBytes = MiniMapRenderer.renderPng(
                    NavStateStore.lat,
                    NavStateStore.lon,
                    NavStateStore.bearing,
                    trail,
                    route
                )
                val headers = buildString {
                    append("HTTP/1.1 200 OK\r\n")
                    append("Content-Type: image/png\r\n")
                    append("Access-Control-Allow-Origin: *\r\n")
                    append("Cache-Control: no-store\r\n")
                    append("Content-Length: ").append(pngBytes.size).append("\r\n")
                    append("Connection: close\r\n\r\n")
                }
                out.write(headers.toByteArray(StandardCharsets.UTF_8))
                out.write(pngBytes)
                out.flush()
                return
            }

            val bodyBytes = NavStateStore.toJson().toByteArray(StandardCharsets.UTF_8)
            val headers = buildString {
                append("HTTP/1.1 200 OK\r\n")
                append("Content-Type: application/json; charset=utf-8\r\n")
                append("Access-Control-Allow-Origin: *\r\n")
                append("Cache-Control: no-store\r\n")
                append("Content-Length: ").append(bodyBytes.size).append("\r\n")
                append("Connection: close\r\n\r\n")
            }
            out.write(headers.toByteArray(StandardCharsets.UTF_8))
            out.write(bodyBytes)
            out.flush()
        } catch (_: Exception) {
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {}
        }
    }

    private fun readHttpPath(input: InputStream): String {
        val buf = ByteArrayOutputStream()
        var prev = 0
        var crlf = 0
        var n = 0
        while (n < 4096) {
            val b = input.read()
            if (b == -1) break
            buf.write(b)
            n++
            if (b == '\n'.code && prev == '\r'.code) {
                crlf++
                if (crlf == 2) break
            } else if (b != '\r'.code) {
                crlf = 0
            }
            prev = b
        }
        val firstLine = buf.toString(StandardCharsets.UTF_8.name()).lineSequence().firstOrNull().orEmpty()
        val parts = firstLine.split(' ')
        return if (parts.size >= 2) parts[1] else "/"
    }
}
