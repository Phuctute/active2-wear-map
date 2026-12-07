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
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors

class BridgeForegroundService : Service(), LocationListener {

    companion object {
        const val PORT = 18421
        const val CHANNEL_ID = "wearmap_bridge"
        const val ACTION_REFRESH_LOCATION = "com.wearmap.bridge.REFRESH_LOC"
        private const val TILE_SCALED_SIZE = 160
        private const val MAX_DISK_TILES = 200
        private val GMAPS_DARK_STYLE = Uri.encode(
            "s.t:0|s.e:g|p.c:#ff0d131d,s.t:0|s.e:l.t.f|p.c:#ffe2e8f0,s.t:0|s.e:l.t.s|p.c:#ff0a0f18,s.t:2|p.v:off,s.t:4|p.v:off,s.t:3|s.e:g|p.c:#ff263547,s.t:3|s.e:g.s|p.c:#ff16202e,s.t:33|s.e:g|p.c:#ff3b526e,s.t:6|s.e:g|p.c:#ff071324,s.t:40|s.e:g|p.c:#ff0f241f"
        )
        @Volatile var isRunning: Boolean = false
    }

    private var serverSocket: ServerSocket? = null
    private var serverThread: Thread? = null
    private val clientPool = Executors.newFixedThreadPool(6)
    private var locationManager: LocationManager? = null
    private val tileCacheLock = Any()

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
                "WearMap Bridge",
                NotificationManager.IMPORTANCE_LOW
            )
            channel.description = "Đồng bộ Google Maps sang Amazfit Active 2"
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
            .setContentTitle("WearMap Bridge đang chạy")
            .setContentText("Sẵn sàng đồng bộ Google Maps → Active 2")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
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
            startForeground(101, notification, fgsType)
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
            if (hasFine && lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.getLastKnownLocation(LocationManager.GPS_PROVIDER)?.let { onLocationChanged(it) }
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1200L, 2f, this)
            }
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)?.let { loc ->
                    if (NavStateStore.lat == 0.0 && NavStateStore.lon == 0.0) onLocationChanged(loc)
                }
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 2500L, 5f, this)
            }
        } catch (_: SecurityException) {}
    }

    override fun onLocationChanged(location: Location) {
        NavStateStore.updateLocation(
            location.latitude,
            location.longitude,
            if (location.hasBearing()) location.bearing else 0f,
            if (location.hasSpeed()) location.speed else 0f
        )
    }

    private fun startHttpServer() {
        if (serverThread != null) return
        serverThread = Thread {
            try {
                val ss = ServerSocket(PORT, 32, InetAddress.getByName("127.0.0.1"))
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
            socket.soTimeout = 6000
            val reader = BufferedReader(InputStreamReader(socket.getInputStream()))
            val reqLine = reader.readLine() ?: ""
            val pathPart = reqLine.split(" ").getOrNull(1) ?: "/"

            if (pathPart.startsWith("/tile")) {
                handleTileRequest(socket, pathPart)
                return
            }

            val bodyBytes = NavStateStore.toJson().toByteArray(StandardCharsets.UTF_8)
            writeHttpResponse(socket, "200 OK", "application/json; charset=utf-8", bodyBytes)
        } catch (_: Exception) {
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {}
        }
    }

    private fun handleTileRequest(socket: Socket, pathPart: String) {
        val uri = Uri.parse("http://localhost$pathPart")
        val z = uri.getQueryParameter("z")?.toIntOrNull()
        val x = uri.getQueryParameter("x")?.toIntOrNull()
        val y = uri.getQueryParameter("y")?.toIntOrNull()
        val style = uri.getQueryParameter("s")?.takeIf { it in listOf("dark", "voyager", "osm") } ?: "dark"

        if (z == null || x == null || y == null || z !in 1..20 || x < 0 || y < 0) {
            writeHttpResponse(socket, "400 Bad Request", "text/plain", "Bad tile coords".toByteArray())
            return
        }

        val pngBytes = getOrFetchScaledTile(z, x, y, style)
        if (pngBytes == null) {
            writeHttpResponse(socket, "502 Bad Gateway", "text/plain", "Upstream tile failed".toByteArray())
            return
        }
        writeHttpResponse(socket, "200 OK", "image/png", pngBytes)
    }

    private fun getOrFetchScaledTile(z: Int, x: Int, y: Int, style: String): ByteArray? {
        val tilesDir = File(cacheDir, "tiles_v3")
        if (!tilesDir.exists()) tilesDir.mkdirs()
        val cacheFile = File(tilesDir, "${style}_${z}_${x}_${y}.png")
        if (cacheFile.exists() && cacheFile.length() > 100) {
            return try {
                cacheFile.readBytes()
            } catch (_: Exception) {
                null
            }
        }

        val shard = (x + y) and 3
        val upstreamUrl = when (style) {
            "voyager" -> "https://mt$shard.google.com/vt/lyrs=m,traffic&hl=vi&x=$x&y=$y&z=$z"
            "osm" -> "https://mt$shard.google.com/vt/lyrs=y&hl=vi&x=$x&y=$y&z=$z"
            else -> "https://mt$shard.google.com/vt/lyrs=m&hl=vi&x=$x&y=$y&z=$z&apistyle=$GMAPS_DARK_STYLE"
        }

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(upstreamUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 5000
                readTimeout = 5000
                setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36")
            }
            if (conn.responseCode != 200) return null
            val raw = conn.inputStream.readBytes()
            val bmp = BitmapFactory.decodeByteArray(raw, 0, raw.size) ?: return null
            val scaled = Bitmap.createScaledBitmap(bmp, TILE_SCALED_SIZE, TILE_SCALED_SIZE, true)
            if (scaled !== bmp) bmp.recycle()
            val baos = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.PNG, 100, baos)
            scaled.recycle()
            val outBytes = baos.toByteArray()

            synchronized(tileCacheLock) {
                val files = tilesDir.listFiles()
                if (files != null && files.size >= MAX_DISK_TILES) {
                    files.sortedBy { it.lastModified() }.take(40).forEach { it.delete() }
                }
                cacheFile.writeBytes(outBytes)
            }
            outBytes
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun writeHttpResponse(socket: Socket, status: String, contentType: String, body: ByteArray) {
        val headers = buildString {
            append("HTTP/1.1 ").append(status).append("\r\n")
            append("Content-Type: ").append(contentType).append("\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Cache-Control: no-store\r\n")
            append("Content-Length: ").append(body.size).append("\r\n")
            append("Connection: close\r\n\r\n")
        }
        val out = socket.getOutputStream()
        out.write(headers.toByteArray(StandardCharsets.UTF_8))
        out.write(body)
        out.flush()
    }
}
