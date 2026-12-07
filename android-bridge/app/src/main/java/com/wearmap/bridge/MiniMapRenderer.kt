package com.wearmap.bridge

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.util.LruCache
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.PI
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.tan

object MiniMapRenderer {
    private const val TILE_SIZE = 256
    private const val OUT_SIZE = 233
    private const val ZOOM = 16
    private const val ANCHOR_X = 116.5f
    private const val ANCHOR_Y = 99f
    private const val MAX_LAT = 85.05112878

    private val tileCache = object : LruCache<String, Bitmap>(36) {}
    private val failedTileAt = HashMap<String, Long>()

    private val bgPaint = Paint().apply {
        color = Color.parseColor("#0B0F17")
        style = Paint.Style.FILL
    }
    private val tilePaint = Paint(Paint.FILTER_BITMAP_FLAG).apply {
        val cm = android.graphics.ColorMatrix(
            floatArrayOf(
                1.9f, 0f, 0f, 0f, -75f,
                0f, 1.9f, 0f, 0f, -75f,
                0f, 0f, 1.95f, 0f, -70f,
                0f, 0f, 0f, 1f, 0f
            )
        )
        colorFilter = android.graphics.ColorMatrixColorFilter(cm)
    }
    private val gridPaint = Paint().apply {
        color = Color.parseColor("#182232")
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

    fun renderPng(
        lat: Double,
        lon: Double,
        bearingDeg: Float,
        trail: List<NavStateStore.TrailPoint>
    ): ByteArray {
        val out = Bitmap.createBitmap(OUT_SIZE, OUT_SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawRect(0f, 0f, OUT_SIZE.toFloat(), OUT_SIZE.toFloat(), bgPaint)

        if (!lat.isNaN() && !lon.isNaN()) {
            val centerPx = latLonToWorldPx(lat, lon, ZOOM)
            val centerTileX = floor(centerPx.first / TILE_SIZE).toInt()
            val centerTileY = floor(centerPx.second / TILE_SIZE).toInt()
            val nTiles = 1 shl ZOOM

            canvas.save()
            canvas.translate(ANCHOR_X, ANCHOR_Y)
            canvas.rotate(-bearingDeg)

            var drewAnyTile = false
            for (dx in -1..1) {
                for (dy in -1..1) {
                    val tx = ((centerTileX + dx) % nTiles + nTiles) % nTiles
                    val ty = centerTileY + dy
                    if (ty < 0 || ty >= nTiles) continue
                    val tileBmp = fetchTileCached(ZOOM, tx, ty) ?: continue
                    val left = (centerTileX + dx) * TILE_SIZE.toDouble() - centerPx.first
                    val top = ty * TILE_SIZE.toDouble() - centerPx.second
                    canvas.drawBitmap(tileBmp, left.toFloat(), top.toFloat(), tilePaint)
                    drewAnyTile = true
                }
            }

            if (!drewAnyTile) {
                for (g in -240..240 step 40) {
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
                val lastWp = latLonToWorldPx(lat, lon, ZOOM)
                path.lineTo(0f, 0f)
                if (lastWp.first >= 0) {
                    canvas.drawPath(path, trailGlowPaint)
                    canvas.drawPath(path, trailPaint)
                }
            }
            canvas.restore()
        }

        val bos = ByteArrayOutputStream(8192)
        out.compress(Bitmap.CompressFormat.PNG, 90, bos)
        out.recycle()
        return bos.toByteArray()
    }

    private fun latLonToWorldPx(latRaw: Double, lon: Double, zoom: Int): Pair<Double, Double> {
        val lat = max(-MAX_LAT, min(MAX_LAT, latRaw))
        val world = TILE_SIZE * 2.0.pow(zoom.toDouble())
        val sinLat = sin(lat * PI / 180.0)
        val x = ((lon + 180.0) / 360.0) * world
        val y = (0.5 - ln((1.0 + sinLat) / (1.0 - sinLat)) / (4.0 * PI)) * world
        return Pair(x, y)
    }

    private fun fetchTileCached(z: Int, x: Int, y: Int): Bitmap? {
        val key = "$z/$x/$y"
        synchronized(tileCache) {
            tileCache.get(key)?.let { return it }
            val lastFail = failedTileAt[key]
            if (lastFail != null && System.currentTimeMillis() - lastFail < 15_000L) return null
        }

        return try {
            // Esri World Dark Gray Base uses {z}/{y}/{x} ordering and requires no API key
            val url = URL("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/$z/$y/$x")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                connectTimeout = 2500
                readTimeout = 2500
                setRequestProperty("User-Agent", "WearMapBridge/1.0 (Amazfit Active 2)")
            }
            val code = conn.responseCode
            if (code == 200) {
                val bmp = conn.inputStream.use { BitmapFactory.decodeStream(it) }
                conn.disconnect()
                if (bmp != null) {
                    synchronized(tileCache) {
                        tileCache.put(key, bmp)
                    }
                }
                bmp
            } else {
                conn.disconnect()
                synchronized(tileCache) { failedTileAt[key] = System.currentTimeMillis() }
                null
            }
        } catch (_: Exception) {
            synchronized(tileCache) { failedTileAt[key] = System.currentTimeMillis() }
            null
        }
    }
}
