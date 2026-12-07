package com.wearmap.bridge

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.util.LruCache
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

object MiniMapRenderer {
    private const val TILE_SIZE = 256
    private const val OUT_SIZE = 233
    private const val ZOOM = 16
    private const val ANCHOR_X = 116.5f
    private const val ANCHOR_Y = 99f
    private const val MAX_LAT = 85.05112878
    private const val SAMPLE_HALF_EXTENT = 178.0

    private val tilePool = Executors.newFixedThreadPool(4)
    private val tileCache = object : LruCache<String, CachedTile>(36) {}
    private val failedTileAt = HashMap<String, Long>()

    data class CachedTile(val bitmap: Bitmap, val isDarkBase: Boolean)

    private val bgPaint = Paint().apply {
        color = Color.parseColor("#0B0F17")
        style = Paint.Style.FILL
    }
    private val esriPaint = Paint(Paint.FILTER_BITMAP_FLAG).apply {
        val cm = ColorMatrix(
            floatArrayOf(
                1.75f, 0f, 0f, 0f, -45f,
                0f, 1.75f, 0f, 0f, -45f,
                0f, 0f, 1.80f, 0f, -40f,
                0f, 0f, 0f, 1f, 0f
            )
        )
        colorFilter = ColorMatrixColorFilter(cm)
    }
    private val osmDarkPaint = Paint(Paint.FILTER_BITMAP_FLAG).apply {
        // Invert light OSM tile into clean dark mode
        val cm = ColorMatrix(
            floatArrayOf(
                -0.85f, 0f, 0f, 0f, 225f,
                0f, -0.85f, 0f, 0f, 225f,
                0f, 0f, -0.80f, 0f, 230f,
                0f, 0f, 0f, 1f, 0f
            )
        )
        colorFilter = ColorMatrixColorFilter(cm)
    }
    private val gridPaint = Paint().apply {
        color = Color.parseColor("#1D2636")
        strokeWidth = 1f
        style = Paint.Style.STROKE
    }
    private val trailGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#6638BDF8")
        strokeWidth = 7f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        style = Paint.Style.STROKE
    }
    private val trailPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#38BDF8")
        strokeWidth = 3.5f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        style = Paint.Style.STROKE
    }
    private val routeGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#B31D4ED8")
        strokeWidth = 11f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        style = Paint.Style.STROKE
    }
    private val routeCorePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#FF60A5FA")
        strokeWidth = 6f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        style = Paint.Style.STROKE
    }
    private val routeHeadPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.FILL
    }

    fun prefetchAsync(lat: Double, lon: Double) {
        if (lat.isNaN() || lon.isNaN()) return
        tilePool.execute {
            val centerPx = latLonToWorldPx(lat, lon, ZOOM)
            ensureTilesForCenter(centerPx)
        }
    }

    fun renderPng(
        lat: Double,
        lon: Double,
        bearingDeg: Float,
        trail: List<NavStateStore.TrailPoint>,
        active: Boolean,
        maneuver: String,
        distNextMeters: Int?
    ): ByteArray {
        val out = Bitmap.createBitmap(OUT_SIZE, OUT_SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawRect(0f, 0f, OUT_SIZE.toFloat(), OUT_SIZE.toFloat(), bgPaint)

        if (!lat.isNaN() && !lon.isNaN()) {
            val centerPx = latLonToWorldPx(lat, lon, ZOOM)
            val tiles = ensureTilesForCenter(centerPx)

            canvas.save()
            canvas.translate(ANCHOR_X, ANCHOR_Y)
            canvas.rotate(-bearingDeg)

            var drewAnyTile = false
            for (entry in tiles) {
                val left = entry.tx * TILE_SIZE.toDouble() - centerPx.first
                val top = entry.ty * TILE_SIZE.toDouble() - centerPx.second
                val paint = if (entry.tile.isDarkBase) esriPaint else osmDarkPaint
                canvas.drawBitmap(entry.tile.bitmap, left.toFloat(), top.toFloat(), paint)
                drewAnyTile = true
            }

            if (!drewAnyTile) {
                for (g in -240..240 step 36) {
                    canvas.drawLine(g.toFloat(), -240f, g.toFloat(), 240f, gridPaint)
                    canvas.drawLine(-240f, g.toFloat(), 240f, g.toFloat(), gridPaint)
                }
            }

            if (trail.size >= 2) {
                val path = Path()
                var started = false
                for (pt in trail) {
                    val wp = latLonToWorldPx(pt.lat, pt.lon, ZOOM)
                    val rx = (wp.first - centerPx.first).toFloat()
                    val ry = (wp.second - centerPx.second).toFloat()
                    if (!started) {
                        path.moveTo(rx, ry)
                        started = true
                    } else {
                        path.lineTo(rx, ry)
                    }
                }
                path.lineTo(0f, 0f)
                canvas.drawPath(path, trailGlowPaint)
                canvas.drawPath(path, trailPaint)
            }
            canvas.restore()

            if (active) {
                drawForwardGuidance(canvas, lat, maneuver, distNextMeters)
            }
        }

        val bos = ByteArrayOutputStream(16384)
        out.compress(Bitmap.CompressFormat.PNG, 90, bos)
        out.recycle()
        return bos.toByteArray()
    }

    private fun drawForwardGuidance(canvas: Canvas, lat: Double, maneuver: String, distMeters: Int?) {
        val mPerPx = max(0.8, cos(Math.toRadians(lat)) * 156543.03392 / 65536.0)
        val m = maneuver.lowercase()
        val p = Path()
        p.moveTo(ANCHOR_X, ANCHOR_Y)

        var tipX = ANCHOR_X
        var tipY = 28f
        var dirX = 0f
        var dirY = -1f

        val isTurn = m != "straight" && (distMeters == null || distMeters <= 240)
        if (isTurn) {
            val rawPx = ((distMeters ?: 90) / mPerPx).toFloat()
            val legPx = max(18f, min(64f, rawPx))
            val turnY = ANCHOR_Y - legPx
            p.lineTo(ANCHOR_X, turnY)

            when {
                m.contains("sharp_left") -> {
                    tipX = ANCHOR_X - 38f; tipY = turnY + 26f; dirX = -0.82f; dirY = 0.57f
                }
                m.contains("sharp_right") -> {
                    tipX = ANCHOR_X + 38f; tipY = turnY + 26f; dirX = 0.82f; dirY = 0.57f
                }
                m.contains("slight_left") || m.contains("fork_left") || m.contains("merge_left") -> {
                    tipX = ANCHOR_X - 34f; tipY = turnY - 34f; dirX = -0.71f; dirY = -0.71f
                }
                m.contains("slight_right") || m.contains("fork_right") || m.contains("merge_right") -> {
                    tipX = ANCHOR_X + 34f; tipY = turnY - 34f; dirX = 0.71f; dirY = -0.71f
                }
                m.contains("uturn_right") -> {
                    p.lineTo(ANCHOR_X + 30f, turnY)
                    tipX = ANCHOR_X + 30f; tipY = turnY + 34f; dirX = 0f; dirY = 1f
                }
                m.contains("uturn") -> {
                    p.lineTo(ANCHOR_X - 30f, turnY)
                    tipX = ANCHOR_X - 30f; tipY = turnY + 34f; dirX = 0f; dirY = 1f
                }
                m.contains("left") || m == "roundabout_3" -> {
                    tipX = ANCHOR_X - 46f; tipY = turnY; dirX = -1f; dirY = 0f
                }
                m.contains("right") || m == "roundabout_1" -> {
                    tipX = ANCHOR_X + 46f; tipY = turnY; dirX = 1f; dirY = 0f
                }
                else -> {
                    tipX = ANCHOR_X; tipY = 26f; dirX = 0f; dirY = -1f
                }
            }
            p.lineTo(tipX, tipY)
        } else {
            p.lineTo(ANCHOR_X, tipY)
        }

        canvas.drawPath(p, routeGlowPaint)
        canvas.drawPath(p, routeCorePaint)

        // Small crisp arrowhead at tip
        val headLen = 9f
        val backX = tipX - dirX * headLen
        val backY = tipY - dirY * headLen
        val perpX = -dirY * 6f
        val perpY = dirX * 6f
        val head = Path().apply {
            moveTo(tipX + dirX * 3f, tipY + dirY * 3f)
            lineTo(backX + perpX, backY + perpY)
            lineTo(backX - perpX, backY - perpY)
            close()
        }
        canvas.drawPath(head, routeHeadPaint)
    }

    private data class TileDrawEntry(val tx: Int, val ty: Int, val tile: CachedTile)

    private fun ensureTilesForCenter(centerPx: Pair<Double, Double>): List<TileDrawEntry> {
        val nTiles = 1 shl ZOOM
        val minTx = floor((centerPx.first - SAMPLE_HALF_EXTENT) / TILE_SIZE).toInt()
        val maxTx = floor((centerPx.first + SAMPLE_HALF_EXTENT) / TILE_SIZE).toInt()
        val minTy = floor((centerPx.second - SAMPLE_HALF_EXTENT) / TILE_SIZE).toInt()
        val maxTy = floor((centerPx.second + SAMPLE_HALF_EXTENT) / TILE_SIZE).toInt()

        val coords = ArrayList<Pair<Int, Int>>(6)
        for (tx in minTx..maxTx) {
            for (ty in minTy..maxTy) {
                if (ty < 0 || ty >= nTiles) continue
                coords.add(Pair(tx, ty))
            }
        }

        val results = arrayOfNulls<TileDrawEntry>(coords.size)
        val missingIndices = ArrayList<Int>()
        for (i in coords.indices) {
            val tx = coords[i].first
            val ty = coords[i].second
            val normTx = ((tx % nTiles) + nTiles) % nTiles
            val cached = synchronized(tileCache) { tileCache.get("$ZOOM/$normTx/$ty") }
            if (cached != null) {
                results[i] = TileDrawEntry(tx, ty, cached)
            } else {
                missingIndices.add(i)
            }
        }

        if (missingIndices.isNotEmpty()) {
            val latch = CountDownLatch(missingIndices.size)
            for (idx in missingIndices) {
                tilePool.execute {
                    try {
                        val tx = coords[idx].first
                        val ty = coords[idx].second
                        val normTx = ((tx % nTiles) + nTiles) % nTiles
                        val fetched = fetchTileWithFallback(ZOOM, normTx, ty)
                        if (fetched != null) {
                            results[idx] = TileDrawEntry(tx, ty, fetched)
                        }
                    } finally {
                        latch.countDown()
                    }
                }
            }
            try {
                latch.await(3200, TimeUnit.MILLISECONDS)
            } catch (_: InterruptedException) {}
        }

        return results.filterNotNull()
    }

    private fun latLonToWorldPx(latRaw: Double, lon: Double, zoom: Int): Pair<Double, Double> {
        val lat = max(-MAX_LAT, min(MAX_LAT, latRaw))
        val world = TILE_SIZE * 2.0.pow(zoom.toDouble())
        val sinLat = sin(lat * PI / 180.0)
        val x = ((lon + 180.0) / 360.0) * world
        val y = (0.5 - ln((1.0 + sinLat) / (1.0 - sinLat)) / (4.0 * PI)) * world
        return Pair(x, y)
    }

    private fun fetchTileWithFallback(z: Int, x: Int, y: Int): CachedTile? {
        val key = "$z/$x/$y"
        synchronized(tileCache) {
            tileCache.get(key)?.let { return it }
            val lastFail = failedTileAt[key]
            if (lastFail != null && System.currentTimeMillis() - lastFail < 10_000L) return null
        }

        val esriBmp = downloadBitmap(
            "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/$z/$y/$x"
        )
        if (esriBmp != null) {
            val ct = CachedTile(esriBmp, true)
            synchronized(tileCache) { tileCache.put(key, ct) }
            return ct
        }

        val osmBmp = downloadBitmap("https://tile.openstreetmap.org/$z/$x/$y.png")
        if (osmBmp != null) {
            val ct = CachedTile(osmBmp, false)
            synchronized(tileCache) { tileCache.put(key, ct) }
            return ct
        }

        synchronized(tileCache) { failedTileAt[key] = System.currentTimeMillis() }
        return null
    }

    private fun downloadBitmap(urlStr: String): Bitmap? {
        return try {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 2500
                readTimeout = 2500
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "WearMapBridge/1.0 (Amazfit Active 2)")
            }
            val code = conn.responseCode
            if (code == 200) {
                val bmp = conn.inputStream.use { BitmapFactory.decodeStream(it) }
                conn.disconnect()
                bmp
            } else {
                conn.disconnect()
                null
            }
        } catch (_: Exception) {
            null
        }
    }
}
