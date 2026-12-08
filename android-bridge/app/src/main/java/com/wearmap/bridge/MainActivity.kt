package com.wearmap.bridge

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : Activity() {

    private lateinit var statusView: TextView
    private lateinit var destInput: EditText
    private val handler = Handler(Looper.getMainLooper())
    private val refreshTask = object : Runnable {
        override fun run() {
            updateStatusText()
            handler.postDelayed(this, 1000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
        startBridgeService(null)
        handleIncomingIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        startBridgeService(BridgeForegroundService.ACTION_REFRESH_LOCATION)
        handler.post(refreshTask)
    }

    override fun onPause() {
        handler.removeCallbacks(refreshTask)
        super.onPause()
    }

    private fun buildUi() {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#000000"))
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(44, 60, 44, 48)
        }

        val title = TextView(this).apply {
            text = "WearMap Nav"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f)
        }
        val subtitle = TextView(this).apply {
            text = "Chỉ đường Turn-by-Turn Google Maps → Active 2 (60 FPS)"
            setTextColor(Color.parseColor("#4ADE80"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setPadding(0, 8, 0, 28)
        }

        statusView = TextView(this).apply {
            setTextColor(Color.parseColor("#E2E8F0"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setPadding(28, 24, 28, 24)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#111827"))
                cornerRadius = 24f
            }
        }

        root.addView(title)
        root.addView(subtitle)
        root.addView(statusView)
        root.addView(makeSpacer(24))

        root.addView(makeButton("1. Bật quyền đọc thông báo Google Maps", "#1A73E8") {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        })
        root.addView(makeSpacer(14))

        root.addView(makeButton("2. Bật Trợ năng (Lấy ETA & km chính xác)", "#7C3AED") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        })
        root.addView(makeSpacer(14))

        root.addView(makeButton("3. Cấp quyền Thông báo & Chạy nền", "#1E293B") {
            requestAppPermissions()
        })
        root.addView(makeSpacer(14))

        destInput = EditText(this).apply {
            hint = "Nhập điểm đến / dán link Share từ Google Maps"
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setPadding(24, 22, 24, 22)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#111827"))
                cornerRadius = 18f
            }
        }
        root.addView(destInput)
        root.addView(makeSpacer(10))

        root.addView(makeButton("Vẽ tuyến thật theo đường (OSRM)", "#2563EB") {
            val q = destInput.text.toString().trim()
            if (q.isEmpty()) {
                NavStateStore.setRoutePolyline(emptyList(), "")
                Toast.makeText(this, "Đã xóa tuyến đường", Toast.LENGTH_SHORT).show()
                updateStatusText()
            } else {
                fetchRouteAsync(q)
            }
        })
        root.addView(makeSpacer(14))

        root.addView(makeButton("4. Mở Google Maps ngay", "#0F766E") {
            val mapsIntent = packageManager.getLaunchIntentForPackage("com.google.android.apps.maps")
                ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://maps.google.com/")).apply {
                    setPackage("com.google.android.apps.maps")
                }
            try {
                startActivity(mapsIntent)
            } catch (_: Exception) {
                Toast.makeText(this, "Không tìm thấy Google Maps trên máy", Toast.LENGTH_SHORT).show()
            }
        })

        val tip = TextView(this).apply {
            text = "\nCách dùng chuẩn & có tuyến đường giống Google Maps:\n• Trong Google Maps, bấm Chia sẻ địa điểm → chọn WearMap Bridge để tự vẽ tuyến đường thật theo đường bộ.\n• Bấm Bắt đầu dẫn đường và mở WearMap trên Active 2."
            setTextColor(Color.parseColor("#94A3B8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(0, 24, 0, 0)
        }
        root.addView(tip)

        scroll.addView(root)
        setContentView(scroll)
    }

    private fun makeButton(label: String, hexColor: String, onClick: () -> Unit): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setPadding(24, 28, 24, 28)
            background = GradientDrawable().apply {
                setColor(Color.parseColor(hexColor))
                cornerRadius = 22f
            }
            setOnClickListener { onClick() }
        }
    }

    private fun makeSpacer(dp: Int): TextView = TextView(this).apply { height = dp }

    private fun isNotificationListenerEnabled(): Boolean {
        val cn = ComponentName(this, MapsNotificationListener::class.java)
        val flat = Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: ""
        return !TextUtils.isEmpty(flat) && flat.contains(cn.flattenToString())
    }

    private fun isAccessibilityEnabled(): Boolean {
        if (MapsAccessibilityService.isConnected) return true
        val cn = ComponentName(this, MapsAccessibilityService::class.java)
        val flat = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
        return !TextUtils.isEmpty(flat) && flat.contains(cn.flattenToString())
    }

    private fun requestAppPermissions() {
        val perms = mutableListOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        ActivityCompat.requestPermissions(this, perms.toTypedArray(), 2001)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        startBridgeService(BridgeForegroundService.ACTION_REFRESH_LOCATION)
        updateStatusText()
    }

    private fun startBridgeService(action: String?) {
        val svc = Intent(this, BridgeForegroundService::class.java)
        if (action != null) svc.action = action
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(svc)
        } else {
            startService(svc)
        }
    }

    private fun handleIncomingIntent(inIntent: Intent?) {
        val raw = when (inIntent?.action) {
            Intent.ACTION_SEND -> inIntent.getStringExtra(Intent.EXTRA_TEXT)
            Intent.ACTION_VIEW -> inIntent.dataString
            else -> null
        }?.trim() ?: return
        if (raw.isEmpty()) return
        if (::destInput.isInitialized) {
            destInput.setText(raw)
        }
        fetchRouteAsync(raw)
    }

    private fun fetchRouteAsync(rawInput: String) {
        Toast.makeText(this, "Đang tìm tuyến đường thật...", Toast.LENGTH_SHORT).show()
        Thread {
            val (msg, pts) = OsrmRouteClient.resolveAndFetchRoute(rawInput, NavStateStore.lat, NavStateStore.lon)
            NavStateStore.setRoutePolyline(pts, msg)
            runOnUiThread {
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
                startBridgeService(BridgeForegroundService.ACTION_REFRESH_LOCATION)
                updateStatusText()
            }
        }.start()
    }

    private fun updateStatusText() {
        val listenerOk = isNotificationListenerEnabled()
        val accessOk = isAccessibilityEnabled()
        val svcOk = BridgeForegroundService.isRunning
        val navLine = if (NavStateStore.active) {
            "${NavStateStore.distNext.ifEmpty { "..." }} • ${NavStateStore.street}"
        } else {
            "Chờ Google Maps dẫn đường..."
        }
        val tripParts = listOf(NavStateStore.eta, NavStateStore.remDist, NavStateStore.arrival)
            .filter { it.isNotBlank() }
        val tripLine = if (tripParts.isNotEmpty()) tripParts.joinToString(" • ") else "-"

        statusView.text = buildString {
            val locLine = if (NavStateStore.hasLocation) {
                "ĐÃ CÓ (#${NavStateStore.mapSeq})"
            } else {
                "Chờ quyền Vị trí / Tín hiệu"
            }
            append("• Bridge Server (127.0.0.1:18421): ").append(if (svcOk) "ĐANG CHẠY" else "CHƯA BẬT").append("\n")
            append("• Vị trí & Mini-Map: ").append(locLine).append("\n")
            append("• Quyền đọc thông báo Maps: ").append(if (listenerOk) "ĐÃ BẬT" else "CHƯA BẬT").append("\n")
            append("• Quyền Trợ năng (ETA / km): ").append(if (accessOk) "ĐÃ BẬT" else "CHƯA BẬT").append("\n")
            append("• Chỉ đường: ").append(navLine).append("\n")
            append("• Hành trình: ").append(tripLine).append("\n")
            if (NavStateStore.routeLabel.isNotEmpty()) {
                append("• Tuyến OSRM: ").append(NavStateStore.routeLabel).append("\n")
            }
            append("• Debug notif: ").append(NavStateStore.debugNotif.ifEmpty { "-" })
        }
    }
}
