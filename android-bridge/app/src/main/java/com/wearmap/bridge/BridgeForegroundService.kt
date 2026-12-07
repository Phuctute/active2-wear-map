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
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.util.LruCache
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import kotlin.math.PI
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.sin

class BridgeForegroundService : Service(), LocationListener {

    companion object {
        const val PORT = 18421
        const val CHANNEL_ID = "wearmap_bridge"
        const val ACTION_REFRESH_LOCATION = "com.wearmap.bridge.REFRESH_LOC"
        private const val FRAME_W = 464
        private const val FRAME_H = 416
        private const val MAX_DISK_TILES = 160
        private val GMAPS_DARK_STYLE = Uri.encode(
            "s.t:0|s.e:g|p.c:#ff1d2c44,s.t:81|s.e:g|p.c:#ff253650,s.t:0|s.e:l.t.f|p.c:#fff1f5f9,s.t:0|s.e:l.t.s|p.c:#ff111827,s.t:3|s.e:g|p.c:#ff33445c,s.t:3|s.e:g.s|p.c:#ff1a2638,s.t:33|s.e:g|p.c:#ff425775,s.t:49|s.e:g|p.c:#ff526b8c,s.t:6|s.e:g|p.c:#ff0e1e36,s.t:40|s.e:g|p.c:#ff154d42"
        )
        @Volatile var isRunning: Boolean = false
    }

    private var serverSocket: ServerSocket? = null
    private var serverThread: Thread? = null
    private val clientPool = Executors.newFixedThreadPool(6)
    private val tileFetchPool = Executors.newFixedThreadPool(4)
    private var locationManager: LocationManager? = null
    private val tileCacheLock = Any()
    private val memTileCache = object : LruCache<String, Bitmap>(24) {}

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
        tileFetchPool.shutdownNow()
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
            socket.soTimeout = 10000
            val req = readHttpRequest(socket.getInputStream()) ?: return

            when {
                req.path.startsWith("/frame") -> handleFrameRequest(socket, req.path)
                req.path.startsWith("/tile") -> handleTileRequest(socket, req.path)
                req.method.equals("POST", ignoreCase = true) && req.path.startsWith("/route") ->
                    handleRoutePost(socket, req.body)
                else -> {
                    val bodyBytes = NavStateStore.toJson().toByteArray(StandardCharsets.UTF_8)
                    writeHttpResponse(socket, "200 OK", "application/json; charset=utf-8", bodyBytes)
                }
            }
        } catch (_: Exception) {
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {}
        }
    }

    private data class HttpReq(val method: String, val path: String, val body: String)

    private fun readHttpRequest(input: InputStream): HttpReq? {
        val headerBuf = ByteArrayOutputStream()
        var prev = 0
        var crlfCount = 0
        var totalHeader = 0
        while (totalHeader < 16384) {
            val b = input.read()
            if (b == -1) break
            headerBuf.write(b)
            totalHeader++
            if (b == '\n'.code && prev == '\r'.code) {
                crlfCount++
                if (crlfCount == 2) break
            } else if (b != '\r'.code) {
                crlfCount = 0
            }
            prev = b
        }
        val headerStr = headerBuf.toString(StandardCharsets.UTF_8.name())
        if (headerStr.isBlank()) return null

        val lines = headerStr.split("\r\n")
        val firstParts = lines.firstOrNull()?.split(" ") ?: return null
        val method = firstParts.getOrNull(0) ?: "GET"
        val path = firstParts.getOrNull(1) ?: "/"

        var contentLength = 0
        for (i in 1 until lines.size) {
            val line = lines[i]
            val idx = line.indexOf(':')
            if (idx > 0 && line.substring(0, idx).trim().equals("Content-Length", ignoreCase = true)) {
                contentLength = line.substring(idx + 1).trim().toIntOrNull()?.coerceIn(0, 65536) ?: 0
            }
        }

        val body = if (contentLength > 0) {
            val buf = ByteArray(contentLength)
            var read = 0
            while (read < contentLength) {
                val n = input.read(buf, read, contentLength - read)
                if (n <= 0) break
                read += n
            }
            String(buf, 0, read, StandardCharsets.UTF_8)
        } else {
            ""
        }
        return HttpReq(method, path, body)
    }

    private fun handleRoutePost(socket: Socket, body: String) {
        try {
            val obj = JSONObject(body)
            val arr = obj.optJSONArray("points")
            if (arr == null || arr.length() < 2) {
                NavStateStore.clearRoute()
            } else {
                val pts = ArrayList<Pair<Double, Double>>(arr.length())
                for (i in 0 until arr.length()) {
                    val p = arr.optJSONArray(i) ?: continue
                    if (p.length() >= 2) {
                        pts.add(Pair(p.getDouble(0), p.getDouble(1)))
                    }
                }
                if (pts.size >= 2) {
                    val dLat = obj.optDouble("destLat", pts.last().first)
                    val dLon = obj.optDouble("destLon", pts.last().second)
                    NavStateStore.updateRoute(pts, dLat, dLon)
                } else {
                    NavStateStore.clearRoute()
                }
            }
            writeHttpResponse(socket, "200 OK", "application/json", "{\"ok\":true}".toByteArray())
        } catch (_: Exception) {
            writeHttpResponse(socket, "400 Bad Request", "application/json", "{\"ok\":false}".toByteArray())
        }
    }

    private fun handleFrameRequest(socket: Socket, pathPart: String) {
        val uri = Uri.parse("http://localhost$pathPart")
        val lat = uri.getQueryParameter("lat")?.toDoubleOrNull()?.takeIf { it != 0.0 } ?: NavStateStore.lat
        val lon = uri.getQueryParameter("lon")?.toDoubleOrNull()?.takeIf { it != 0.0 } ?: NavStateStore.lon
        val z = (uri.getQueryParameter("z")?.toIntOrNull() ?: 16).coerceIn(12, 18)
        val bearing = uri.getQueryParameter("b")?.toFloatOrNull() ?: 0f
        val style = uri.getQueryParameter("s")?.takeIf { it in listOf("dark", "voyager", "osm") } ?: "dark"
        val rot = uri.getQueryParameter("rot") == "1"
        val anchorY = (uri.getQueryParameter("ay")?.toFloatOrNull() ?: 208f).coerceIn(160f, 300f)

        val effLat = if (lat != 0.0 || lon != 0.0) lat else 21.0285
        val effLon = if (lat != 0.0 || lon != 0.0) lon else 105.8542

        val pngBytes = renderMapFrame(effLat, effLon, z, bearing, style, rot, anchorY)
        if (pngBytes == null) {
            writeHttpResponse(socket, "502 Bad Gateway", "text/plain", "Frame render failed".toByteArray())
            return
        }
        writeHttpResponse(socket, "200 OK", "image/png", pngBytes)
    }

    private fun lonToWorldX(lon: Double, worldSize: Double): Double = (lon + 180.0) / 360.0 * worldSize

    private fun latToWorldY(lat: Double, worldSize: Double): Double {
        val clamped = lat.coerceIn(-85.05112878, 85.05112878)
        val sinLat = sin(Math.toRadians(clamped))
        return (0.5 - ln((1.0 + sinLat) / (1.0 - sinLat)) / (4.0 * PI)) * worldSize
    }

    private fun renderMapFrame(
        lat: Double,
        lon: Double,
        z: Int,
        bearing: Float,
        mapStyle: String,
        rot: Boolean,
        anchorY: Float
    ): ByteArray? {
        val tileZ = (z - 1).coerceIn(11, 18)
        val worldSize = 256.0 * (1 shl z)
        val tileWorldSpan = worldSize / (1 shl tileZ)
        val maxTileIdx = (1 shl tileZ) - 1

        val cx = lonToWorldX(lon, worldSize)
        val cy = latToWorldY(lat, worldSize)
        val radius = 360.0

        val minTx = floor((cx - radius) / tileWorldSpan).toInt().coerceIn(0, maxTileIdx)
        val maxTx = floor((cx + radius) / tileWorldSpan).toInt().coerceIn(0, maxTileIdx)
        val minTy = floor((cy - radius) / tileWorldSpan).toInt().coerceIn(0, maxTileIdx)
        val maxTy = floor((cy + radius) / tileWorldSpan).toInt().coerceIn(0, maxTileIdx)

        val jobs = mutableListOf<Triple<Int, Int, Future<Bitmap?>>>()
        for (tx in minTx..maxTx) {
            for (ty in minTy..maxTy) {
                val f = tileFetchPool.submit(Callable { getOrFetchRetinaTile(tileZ, tx, ty, mapStyle) })
                jobs.add(Triple(tx, ty, f))
            }
        }

        val outBmp = Bitmap.createBitmap(FRAME_W, FRAME_H, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(outBmp)
        val bgColor = when (mapStyle) {
            "voyager" -> Color.parseColor("#e8ecf2")
            "osm" -> Color.parseColor("#101820")
            else -> Color.parseColor("#1d2c44")
        }
        canvas.drawColor(bgColor)

        val bmpPaint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG)
        canvas.save()
        canvas.translate(FRAME_W / 2f, anchorY)
        if (rot) {
            canvas.rotate(-bearing)
        }

        for ((tx, ty, future) in jobs) {
            val tileBmp = try {
                future.get()
            } catch (_: Exception) {
                null
            } ?: continue
            val left = (tx * tileWorldSpan - cx).toFloat()
            val top = (ty * tileWorldSpan - cy).toFloat()
            val right = ((tx + 1) * tileWorldSpan - cx).toFloat()
            val bottom = ((ty + 1) * tileWorldSpan - cy).toFloat()
            canvas.drawBitmap(tileBmp, null, RectF(left, top, right, bottom), bmpPaint)
        }

        val pts = NavStateStore.routePoints
        if (pts.size >= 2) {
            val routePath = Path()
            pts.forEachIndexed { idx, (pLat, pLon) ->
                val px = (lonToWorldX(pLon, worldSize) - cx).toFloat()
                val py = (latToWorldY(pLat, worldSize) - cy).toFloat()
                if (idx == 0) routePath.moveTo(px, py) else routePath.lineTo(px, py)
            }

            val casingPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                color = Color.parseColor("#0d47a1")
                strokeWidth = 15f
                strokeCap = Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
            }
            val corePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                color = Color.parseColor("#2979ff")
                strokeWidth = 10f
                strokeCap = Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
            }
            val innerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                color = Color.parseColor("#64b5f6")
                strokeWidth = 3.5f
                strokeCap = Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
            }
            canvas.drawPath(routePath, casingPaint)
            canvas.drawPath(routePath, corePaint)
            canvas.drawPath(routePath, innerPaint)

            val dLat = if (NavStateStore.destLat != 0.0) NavStateStore.destLat else pts.last().first
            val dLon = if (NavStateStore.destLon != 0.0) NavStateStore.destLon else pts.last().second
            val dx = (lonToWorldX(dLon, worldSize) - cx).toFloat()
            val dy = (latToWorldY(dLat, worldSize) - cy).toFloat()
            canvas.save()
            canvas.translate(dx, dy)
            if (rot) canvas.rotate(bearing)
            val pinPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.FILL
                color = Color.parseColor("#ea4335")
            }
            val tipPath = Path().apply {
                moveTo(-9f, -12f)
                lineTo(9f, -12f)
                lineTo(0f, 3f)
                close()
            }
            canvas.drawPath(tipPath, pinPaint)
            canvas.drawCircle(0f, -15f, 11f, pinPaint)
            val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.FILL
                color = Color.parseColor("#7f1d1d")
            }
            canvas.drawCircle(0f, -15f, 4.5f, dotPaint)
            canvas.restore()
        }

        canvas.restore()

        val baos = ByteArrayOutputStream()
        outBmp.compress(Bitmap.CompressFormat.PNG, 100, baos)
        outBmp.recycle()
        return baos.toByteArray()
    }

    private fun getOrFetchRetinaTile(z: Int, x: Int, y: Int, style: String): Bitmap? {
        val cacheKey = "v5_${style}_s2_${z}_${x}_${y}"
        memTileCache.get(cacheKey)?.let { return it }

        val raw = getOrFetchRawTile(z, x, y, style, scale = 2) ?: return null
        val bmp = BitmapFactory.decodeByteArray(raw, 0, raw.size) ?: return null
        memTileCache.put(cacheKey, bmp)
        return bmp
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

        val pngBytes = getOrFetchRawTile(z, x, y, style, scale = 1)
        if (pngBytes == null) {
            writeHttpResponse(socket, "502 Bad Gateway", "text/plain", "Upstream tile failed".toByteArray())
            return
        }
        writeHttpResponse(socket, "200 OK", "image/png", pngBytes)
    }

    private fun getOrFetchRawTile(z: Int, x: Int, y: Int, style: String, scale: Int): ByteArray? {
        val tilesDir = File(cacheDir, "tiles_v5_s2")
        if (!tilesDir.exists()) tilesDir.mkdirs()
        val cacheFile = File(tilesDir, "${style}_s${scale}_${z}_${x}_${y}.png")
        if (cacheFile.exists() && cacheFile.length() > 100) {
            return try {
                cacheFile.readBytes()
            } catch (_: Exception) {
                null
            }
        }

        val shard = (x + y) and 3
        val upstreamUrl = when (style) {
            "voyager" -> "https://mt$shard.google.com/vt/lyrs=m,traffic&hl=vi&scale=$scale&x=$x&y=$y&z=$z"
            "osm" -> "https://mt$shard.google.com/vt/lyrs=y&hl=vi&scale=$scale&x=$x&y=$y&z=$z"
            else -> "https://mt$shard.google.com/vt/lyrs=m&hl=vi&scale=$scale&x=$x&y=$y&z=$z&apistyle=$GMAPS_DARK_STYLE"
        }

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(upstreamUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 5000
                readTimeout = 5000
                setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36")
            }
            if (conn.responseCode != 200) return null
            val outBytes = conn.inputStream.readBytes()
            if (outBytes.size < 100) return null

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
