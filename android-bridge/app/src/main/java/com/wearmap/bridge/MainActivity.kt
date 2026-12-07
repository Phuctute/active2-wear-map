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
    private val handler = Handler(Looper.getMainLooper())
    private val refreshTask = object : Runnable {
        override fun run() {
            updateStatusText()
            handler.postDelayed(this, 1500)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
        handleIncomingIntent(intent)
        startBridgeService(null)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        if (intent != null) handleIncomingIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        handler.post(refreshTask)
    }

    override fun onPause() {
        handler.removeCallbacks(refreshTask)
        super.onPause()
    }

    private fun buildUi() {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#0B101A"))
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(44, 60, 44, 48)
        }

        val title = TextView(this).apply {
            text = "WearMap Bridge"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f)
        }
        val subtitle = TextView(this).apply {
            text = "Đồng bộ Google Maps → Amazfit Active 2 (99% Wear OS)"
            setTextColor(Color.parseColor("#93C5FD"))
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
        root.addView(makeSpacer(20))

        val destInput = EditText(this).apply {
            hint = "Nhập điểm đến (vd: Hồ Gươm, Sân bay Nội Bài...)"
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setPadding(28, 24, 28, 24)
            isSingleLine = true
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#111827"))
                cornerRadius = 20f
                setStroke(2, Color.parseColor("#334155"))
            }
        }
        root.addView(destInput)
        root.addView(makeSpacer(12))
        root.addView(makeButton("Chỉ đường (Đường xanh + Mở GG Maps)", "#2563EB") {
            val dest = destInput.text?.toString()?.trim().orEmpty()
            if (dest.isEmpty()) {
                Toast.makeText(this, "Vui lòng nhập điểm đến trước", Toast.LENGTH_SHORT).show()
                return@makeButton
            }
            NavStateStore.setSharedDestination(dest)
            Toast.makeText(this, "Đang gửi lộ trình xanh sang Active 2...", Toast.LENGTH_SHORT).show()
            val navUri = Uri.parse("google.navigation:q=" + Uri.encode(dest))
            val navIntent = Intent(Intent.ACTION_VIEW, navUri).apply {
                setPackage("com.google.android.apps.maps")
            }
            try {
                startActivity(navIntent)
            } catch (_: Exception) {
                val mapsIntent = packageManager.getLaunchIntentForPackage("com.google.android.apps.maps")
                if (mapsIntent != null) startActivity(mapsIntent)
            }
        })
        root.addView(makeSpacer(18))

        root.addView(makeButton("1. Bật quyền đọc thông báo Google Maps", "#1A73E8") {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        })
        root.addView(makeSpacer(14))

        root.addView(makeButton("2. Bật Trợ năng (Tự vẽ vạch xanh GG Maps)", "#7C3AED") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        })
        root.addView(makeSpacer(14))

        root.addView(makeButton("3. Cấp quyền Vị trí (GPS) & Thông báo", "#1E293B") {
            requestAppPermissions()
        })
        root.addView(makeSpacer(14))

        root.addView(makeButton("4. Khởi động / Làm mới Bridge", "#1E293B") {
            startBridgeService(BridgeForegroundService.ACTION_REFRESH_LOCATION)
            Toast.makeText(this, "WearMap Bridge đang chạy", Toast.LENGTH_SHORT).show()
        })
        root.addView(makeSpacer(14))

        root.addView(makeButton("5. Mở Google Maps ngay", "#0F766E") {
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
            text = "\nMẹo vẽ đường xanh chính xác:\n• Bấm Bắt đầu (Start) trên Google Maps để đồng bộ hướng rẽ & ETA.\n• Hoặc bấm Chia sẻ (Share) địa điểm từ Google Maps → chọn WearMap Bridge để vẽ lộ trình xanh ngay lên đồng hồ."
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

    private fun hasLocationPermission(): Boolean {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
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

    private fun handleIncomingIntent(intent: Intent) {
        val action = intent.action ?: return
        var shared: String? = null
        if (action == Intent.ACTION_SEND) {
            shared = intent.getStringExtra(Intent.EXTRA_TEXT)
        } else if (action == Intent.ACTION_VIEW && intent.data != null) {
            shared = intent.data.toString()
        }
        if (!shared.isNullOrBlank()) {
            NavStateStore.setSharedDestination(shared)
            Toast.makeText(this, "Đã gửi điểm đến sang WearMap Active 2!", Toast.LENGTH_LONG).show()
        }
    }

    private fun updateStatusText() {
        val listenerOk = isNotificationListenerEnabled()
        val accessOk = isAccessibilityEnabled()
        val locOk = hasLocationPermission()
        val svcOk = BridgeForegroundService.isRunning
        val navLine = if (NavStateStore.active) {
            "Đang dẫn đường: ${NavStateStore.distNext} • ${NavStateStore.street} (ETA: ${NavStateStore.eta.ifEmpty { "?" }})"
        } else {
            "Chờ Google Maps dẫn đường..."
        }
        val routeLine = if (NavStateStore.routePoints.size >= 2) {
            "Đã đồng bộ (${NavStateStore.routePoints.size} điểm)"
        } else {
            "Chưa có lộ trình xanh"
        }
        val gpsLine = if (NavStateStore.lat != 0.0 || NavStateStore.lon != 0.0) {
            String.format("%.5f, %.5f (%.0f°)", NavStateStore.lat, NavStateStore.lon, NavStateStore.bearing)
        } else {
            "Chưa có tín hiệu GPS"
        }

        statusView.text = buildString {
            append("• Bridge Server (127.0.0.1:18421): ").append(if (svcOk) "ĐANG CHẠY" else "CHƯA BẬT").append("\n")
            append("• Quyền đọc thông báo Maps: ").append(if (listenerOk) "ĐÃ BẬT" else "CHƯA BẬT").append("\n")
            append("• Quyền Trợ năng (Tự vẽ xanh): ").append(if (accessOk) "ĐÃ BẬT" else "CHƯA BẬT").append("\n")
            append("• Quyền Vị trí (GPS): ").append(if (locOk) "ĐÃ CẤP" else "CHƯA CẤP").append("\n")
            append("• GPS hiện tại: ").append(gpsLine).append("\n")
            append("• Đích tự nhận diện: ").append(NavStateStore.pendingAutoDest.ifEmpty { "-" }).append("\n")
            append("• Tuyến xanh: ").append(routeLine).append("\n")
            append("• Trạng thái Maps: ").append(navLine).append("\n")
            append("• Debug notif: ").append(NavStateStore.debugNotif.ifEmpty { "-" })
        }
    }
}
