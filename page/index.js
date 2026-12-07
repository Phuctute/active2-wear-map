import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import {
  Battery,
  Time,
  Vibrator,
  VIBRATOR_SCENE_SHORT_MIDDLE,
  VIBRATOR_SCENE_SHORT_STRONG
} from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { onGesture, offGesture, GESTURE_RIGHT } from '@zos/interaction'

const SCREEN_SIZE = 466
const BRIGHT_MS = 300000

function parseDistMeters(str) {
  if (!str) return null
  const m = String(str).replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(km|mi|ft|m)\b/i)
  if (!m) return null
  const val = parseFloat(m[1])
  if (isNaN(val)) return null
  const unit = m[2].toLowerCase()
  if (unit === 'km') return val * 1000
  if (unit === 'mi') return val * 1609.34
  if (unit === 'ft') return val * 0.3048
  return val
}

function getUrgencyTheme(active, maneuver, meters) {
  if (!active) {
    return { tier: 'idle', ring: 0x1e293b, halo: 0x0b1220, fill: 0x111827, distColor: 0xffffff }
  }
  const isArrive = String(maneuver || '').toLowerCase().includes('arrive')
  if (isArrive || (meters !== null && meters <= 60)) {
    return { tier: 'imminent', ring: 0xef4444, halo: 0x450a0a, fill: 0x7f1d1d, distColor: 0xfbbf24 }
  }
  if (meters !== null && meters <= 200) {
    return { tier: 'soon', ring: 0xf59e0b, halo: 0x451a03, fill: 0x78350f, distColor: 0xffffff }
  }
  return { tier: 'far', ring: 0x10b981, halo: 0x042f2e, fill: 0x064e3b, distColor: 0xffffff }
}

function drawFilledArrowhead(canvas, tipX, tipY, dirX, dirY, size, color) {
  const bx = tipX - dirX * size
  const by = tipY - dirY * size
  const halfW = size * 0.78
  const lx = bx - dirY * halfW
  const ly = by + dirX * halfW
  const rx = bx + dirY * halfW
  const ry = by - dirX * halfW
  canvas.setPaint({ color, line_width: 4 })
  for (let i = 0; i <= 4; i++) {
    const t = i / 4
    canvas.drawLine({
      x1: Math.round(lx + (rx - lx) * t),
      y1: Math.round(ly + (ry - ly) * t),
      x2: Math.round(tipX),
      y2: Math.round(tipY),
      color
    })
  }
}

function drawHeroArrow(canvas, active, maneuver, theme) {
  canvas.clear({ x: 0, y: 0, w: 132, h: 132 })
  canvas.drawCircle({ center_x: 66, center_y: 66, radius: 62, color: theme.halo })
  canvas.drawCircle({ center_x: 66, center_y: 66, radius: 55, color: theme.fill })

  if (!active) {
    canvas.setPaint({ color: 0x60a5fa, line_width: 7 })
    canvas.drawLine({ x1: 66, y1: 28, x2: 38, y2: 96, color: 0x60a5fa })
    canvas.drawLine({ x1: 66, y1: 28, x2: 94, y2: 96, color: 0x60a5fa })
    canvas.drawLine({ x1: 38, y1: 96, x2: 66, y2: 78, color: 0x60a5fa })
    canvas.drawLine({ x1: 94, y1: 96, x2: 66, y2: 78, color: 0x60a5fa })
    return
  }

  const c = 0xffffff
  canvas.setPaint({ color: c, line_width: 10 })
  const m = String(maneuver || 'straight').toLowerCase()

  if (m.includes('arrive')) {
    canvas.drawCircle({ center_x: 66, center_y: 48, radius: 22, color: 0xef4444 })
    canvas.drawCircle({ center_x: 66, center_y: 48, radius: 8, color: c })
    canvas.drawLine({ x1: 66, y1: 70, x2: 66, y2: 102, color: c })
    return
  }

  if (m.includes('uturn')) {
    canvas.drawLine({ x1: 86, y1: 98, x2: 86, y2: 40, color: c })
    canvas.drawCircle({ center_x: 86, center_y: 40, radius: 5, color: c })
    canvas.drawLine({ x1: 86, y1: 40, x2: 44, y2: 40, color: c })
    canvas.drawCircle({ center_x: 44, center_y: 40, radius: 5, color: c })
    canvas.drawLine({ x1: 44, y1: 40, x2: 44, y2: 78, color: c })
    drawFilledArrowhead(canvas, 44, 98, 0, 1, 22, c)
    return
  }

  if (m.includes('roundabout')) {
    canvas.drawCircle({ center_x: 66, center_y: 68, radius: 19, color: c })
    canvas.drawCircle({ center_x: 66, center_y: 68, radius: 10, color: theme.fill })
    canvas.drawLine({ x1: 66, y1: 87, x2: 66, y2: 104, color: c })
    canvas.drawLine({ x1: 66, y1: 49, x2: 66, y2: 38, color: c })
    drawFilledArrowhead(canvas, 66, 22, 0, -1, 18, c)
    return
  }

  if (m.includes('slight right')) {
    canvas.drawLine({ x1: 46, y1: 100, x2: 46, y2: 66, color: c })
    canvas.drawCircle({ center_x: 46, center_y: 66, radius: 5, color: c })
    canvas.drawLine({ x1: 46, y1: 66, x2: 78, y2: 38, color: c })
    drawFilledArrowhead(canvas, 92, 26, 0.74, -0.67, 22, c)
    return
  }

  if (m.includes('slight left')) {
    canvas.drawLine({ x1: 86, y1: 100, x2: 86, y2: 66, color: c })
    canvas.drawCircle({ center_x: 86, center_y: 66, radius: 5, color: c })
    canvas.drawLine({ x1: 86, y1: 66, x2: 54, y2: 38, color: c })
    drawFilledArrowhead(canvas, 40, 26, -0.74, -0.67, 22, c)
    return
  }

  if (m.includes('right')) {
    canvas.drawLine({ x1: 40, y1: 100, x2: 40, y2: 52, color: c })
    canvas.drawCircle({ center_x: 40, center_y: 52, radius: 5, color: c })
    canvas.drawLine({ x1: 40, y1: 52, x2: 80, y2: 52, color: c })
    drawFilledArrowhead(canvas, 100, 52, 1, 0, 23, c)
    return
  }

  if (m.includes('left')) {
    canvas.drawLine({ x1: 92, y1: 100, x2: 92, y2: 52, color: c })
    canvas.drawCircle({ center_x: 92, center_y: 52, radius: 5, color: c })
    canvas.drawLine({ x1: 92, y1: 52, x2: 52, y2: 52, color: c })
    drawFilledArrowhead(canvas, 32, 52, -1, 0, 23, c)
    return
  }

  canvas.drawLine({ x1: 66, y1: 102, x2: 66, y2: 44, color: c })
  drawFilledArrowhead(canvas, 66, 24, 0, -1, 24, c)
}

Page(
  BasePage({
    state: {
      live: null,
      bridgeConnected: false,
      vibEnabled: true,
      vibLocalOverride: null,
      keepAwake: true,
      brightActive: false,
      turnMaxMeters: 500,
      nearBuzzed: false,
      lastArrowKey: '',
      lastCueSig: '',
      lastArcEnd: -999,
      lastArcColor: -1,
      lastTopMeta: '',
      clockTimer: null
    },

    onInit() {
      this.timeSensor = new Time()
      try {
        this.batterySensor = new Battery()
      } catch (e) {
        this.batterySensor = null
      }
      try {
        this.vibrator = new Vibrator()
      } catch (e) {
        this.vibrator = null
      }
      this.gestureCallback = (ev) => {
        if (ev === GESTURE_RIGHT) return false
        return false
      }
    },

    build() {
      onGesture({ callback: this.gestureCallback })

      this.bgRect = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: SCREEN_SIZE,
        h: SCREEN_SIZE,
        color: 0x000000
      })

      // Outer bezel proximity ring
      this.arcTrack = hmUI.createWidget(hmUI.widget.ARC, {
        x: 6,
        y: 6,
        w: 454,
        h: 454,
        radius: 227,
        start_angle: -90,
        end_angle: 270,
        line_width: 8,
        color: 0x111827
      })

      this.arcFill = hmUI.createWidget(hmUI.widget.ARC, {
        x: 6,
        y: 6,
        w: 454,
        h: 454,
        radius: 227,
        start_angle: -90,
        end_angle: -45,
        line_width: 8,
        color: 0x10b981
      })
      this.arcFill.setProperty(hmUI.prop.VISIBLE, false)

      // Top clock + battery status
      this.statusDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 148,
        y: 31,
        w: 10,
        h: 10,
        radius: 5,
        color: 0x475569
      })

      this.topMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 164,
        y: 22,
        w: 158,
        h: 28,
        color: 0x94a3b8,
        text_size: 22,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: this.getTopMetaStr()
      })

      // Left quick pill: speed (moving) or keep-awake mode
      this.leftPillBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 44,
        y: 100,
        w: 96,
        h: 48,
        radius: 24,
        color: 0x0f172a
      })
      this.leftPillBorder = hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 44,
        y: 100,
        w: 96,
        h: 48,
        radius: 24,
        line_width: 2,
        color: 0x1e293b
      })
      this.leftPillText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 46,
        y: 104,
        w: 92,
        h: 40,
        color: 0x60a5fa,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '5p'
      })

      // Center hero maneuver emblem
      this.heroCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 167,
        y: 60,
        w: 132,
        h: 132
      })
      const idleTheme = getUrgencyTheme(false, 'straight', null)
      drawHeroArrow(this.heroCanvas, false, 'straight', idleTheme)
      this.state.lastArrowKey = '0|straight|idle'

      // Right quick pill: instant vibration toggle
      this.rightPillBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 326,
        y: 100,
        w: 96,
        h: 48,
        radius: 24,
        color: 0x0f172a
      })
      this.rightPillBorder = hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 326,
        y: 100,
        w: 96,
        h: 48,
        radius: 24,
        line_width: 2,
        color: 0x1e293b
      })
      this.rightPillText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 328,
        y: 104,
        w: 92,
        h: 40,
        color: 0x22c55e,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Rung'
      })

      // Primary distance
      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 43,
        y: 200,
        w: 380,
        h: 56,
        color: 0xffffff,
        text_size: 50,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap Nav'
      })

      // Elevated street card
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 48,
        y: 262,
        w: 370,
        h: 72,
        radius: 18,
        color: 0x0d131f
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 48,
        y: 262,
        w: 370,
        h: 72,
        radius: 18,
        line_width: 2,
        color: 0x1e293b
      })
      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 62,
        y: 266,
        w: 342,
        h: 64,
        color: 0xf1f5f9,
        text_size: 25,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Mở Google Maps trên ĐT và bấm Bắt đầu'
      })

      // Bottom telemetry deck
      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 83,
        y: 344,
        w: 300,
        h: 38,
        color: 0x22c55e,
        text_size: 28,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Đang kết nối...'
      })

      this.tripText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 98,
        y: 384,
        w: 270,
        h: 30,
        color: 0x94a3b8,
        text_size: 21,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chạm để đồng bộ'
      })

      // Listeners
      const onLeftTap = () => this.toggleAwakeMode()
      this.leftPillBg.addEventListener(hmUI.event.CLICK_UP, onLeftTap)
      this.leftPillText.addEventListener(hmUI.event.CLICK_UP, onLeftTap)

      const onRightTap = () => this.toggleVib()
      this.rightPillBg.addEventListener(hmUI.event.CLICK_UP, onRightTap)
      this.rightPillText.addEventListener(hmUI.event.CLICK_UP, onRightTap)

      const onSyncTap = () => this.syncFromPhone(true)
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.heroCanvas.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.distText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.streetText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.etaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)

      this.state.clockTimer = setInterval(() => {
        this.updateTopMeta()
      }, 15000)

      this.renderHud()
      this.syncFromPhone(false)
      this.request({ method: 'START_LIVE_SYNC', params: {} }).catch(() => {})
    },

    getTopMetaStr() {
      let clockStr = '--:--'
      try {
        const h = this.timeSensor.getHours()
        const m = this.timeSensor.getMinutes()
        clockStr = `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`
      } catch (e) {}

      let batStr = ''
      try {
        if (this.batterySensor) {
          const pct = this.batterySensor.getCurrent()
          if (typeof pct === 'number' && !isNaN(pct)) {
            batStr = ` · ${Math.round(pct)}%`
          }
        }
      } catch (e) {}
      return `${clockStr}${batStr}`
    },

    updateTopMeta() {
      const next = this.getTopMetaStr()
      if (this.topMetaText && next !== this.state.lastTopMeta) {
        this.state.lastTopMeta = next
        this.topMetaText.setProperty(hmUI.prop.TEXT, next)
      }
    },

    isVibActive() {
      return this.state.vibLocalOverride !== null ? this.state.vibLocalOverride : this.state.vibEnabled
    },

    toggleAwakeMode() {
      this.state.keepAwake = !this.state.keepAwake
      this.applyBrightPolicy(Boolean(this.state.live && this.state.live.active))
      this.renderHud()
      hmUI.showToast({ text: this.state.keepAwake ? 'Giữ màn hình sáng 5p' : 'Tiết kiệm pin (30s)' })
    },

    toggleVib() {
      this.state.vibLocalOverride = !this.isVibActive()
      this.renderHud()
      hmUI.showToast({ text: this.isVibActive() ? 'Đã bật rung khi rẽ' : 'Đã tắt rung' })
    },

    applyBrightPolicy(navActive) {
      if (navActive && this.state.keepAwake) {
        try {
          setPageBrightTime({ brightTime: BRIGHT_MS })
          this.state.brightActive = true
        } catch (e) {}
      } else if (this.state.brightActive) {
        try {
          resetPageBrightTime()
        } catch (e) {}
        this.state.brightActive = false
      }
    },

    buzz(scene) {
      if (!this.isVibActive() || !this.vibrator) return
      try {
        this.vibrator.stop()
        this.vibrator.setMode(scene)
        this.vibrator.start()
      } catch (e) {}
    },

    onDestroy() {
      if (this.state.clockTimer) {
        clearInterval(this.state.clockTimer)
        this.state.clockTimer = null
      }
      this.request({ method: 'STOP_LIVE_SYNC', params: {} }).catch(() => {})
      try {
        if (this.vibrator) this.vibrator.stop()
      } catch (e) {}
      try {
        offGesture()
      } catch (e) {}
      try {
        resetPageBrightTime()
      } catch (e) {}
    },

    onCall(req) {
      if (!req || !req.method) return
      if (req.method === 'NAV_UPDATE' && req.params) {
        this.applyState(req.params)
      }
    },

    syncFromPhone(showToastOnTap = false) {
      this.request({ method: 'GET_NAV_STATE', params: {} })
        .then((res) => {
          if (!res) return
          if (typeof res.bridgeConnected === 'boolean') {
            this.state.bridgeConnected = res.bridgeConnected
          }
          if (typeof res.vibEnabled === 'boolean') {
            this.state.vibEnabled = res.vibEnabled
          }
          if (res.live) {
            this.applyState(res.live)
          } else {
            this.renderHud()
          }
          if (showToastOnTap && (!this.state.live || !this.state.live.active)) {
            hmUI.showToast({
              text: this.state.bridgeConnected ? 'Đã đồng bộ — chờ GG Maps' : 'Chưa thấy WearMap Bridge'
            })
          }
        })
        .catch(() => {})
    },

    applyState(payload) {
      if (typeof payload.bridgeConnected === 'boolean') {
        this.state.bridgeConnected = payload.bridgeConnected
      }
      if (typeof payload.vibEnabled === 'boolean') {
        this.state.vibEnabled = payload.vibEnabled
      }
      this.state.live = payload

      const active = Boolean(payload.active)
      this.applyBrightPolicy(active)

      if (active) {
        const meters = parseDistMeters(payload.distNext)
        const cueSig = `${payload.maneuver || 'straight'}|${payload.street || ''}`
        if (cueSig !== this.state.lastCueSig) {
          this.state.turnMaxMeters = Math.max(200, Math.min(1000, meters || 500))
          this.state.nearBuzzed = false
          if (this.state.lastCueSig) {
            this.buzz(VIBRATOR_SCENE_SHORT_MIDDLE)
          }
          this.state.lastCueSig = cueSig
        }
        if (meters !== null && meters > 0 && meters <= 80 && !this.state.nearBuzzed) {
          this.state.nearBuzzed = true
          this.buzz(VIBRATOR_SCENE_SHORT_STRONG)
        }
      } else {
        this.state.lastCueSig = ''
        this.state.nearBuzzed = false
      }

      this.renderHud()
    },

    renderHud() {
      this.updateTopMeta()
      const live = this.state.live
      const active = Boolean(live && live.active)
      const maneuver = (live && live.maneuver) || 'straight'
      const meters = active ? parseDistMeters(live.distNext) : null
      const theme = getUrgencyTheme(active, maneuver, meters)

      // Update left & right quick pills
      const speedKmh = live && typeof live.speedKmh === 'number' ? live.speedKmh : 0
      const leftLabel = active && speedKmh >= 2 ? `${speedKmh} km/h` : this.state.keepAwake ? 'Sáng 5p' : '30s'
      this.leftPillText.setProperty(hmUI.prop.TEXT, leftLabel)
      this.leftPillText.setProperty(hmUI.prop.COLOR, this.state.keepAwake || speedKmh >= 2 ? 0x60a5fa : 0x64748b)

      const vibOn = this.isVibActive()
      this.rightPillText.setProperty(hmUI.prop.TEXT, vibOn ? 'Rung' : 'Tắt')
      this.rightPillText.setProperty(hmUI.prop.COLOR, vibOn ? 0x22c55e : 0x64748b)

      // Hero arrow
      const arrowKey = `${active ? 1 : 0}|${maneuver}|${theme.tier}`
      if (arrowKey !== this.state.lastArrowKey) {
        this.state.lastArrowKey = arrowKey
        drawHeroArrow(this.heroCanvas, active, maneuver, theme)
      }

      if (!active) {
        if (this.state.lastArcEnd !== -1) {
          this.state.lastArcEnd = -1
          this.arcFill.setProperty(hmUI.prop.VISIBLE, false)
        }
        this.statusDot.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x475569)
        this.distText.setProperty(hmUI.prop.COLOR, 0xffffff)
        this.distText.setProperty(hmUI.prop.TEXT, 'WearMap Nav')
        this.streetText.setProperty(hmUI.prop.TEXT, 'Mở Google Maps trên ĐT và bấm Bắt đầu')
        this.etaText.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x94a3b8)
        this.etaText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Đã kết nối Bridge' : 'Chờ WearMap Bridge')
        this.tripText.setProperty(hmUI.prop.TEXT, 'Chạm để đồng bộ')
        return
      }

      // Outer proximity ring update
      const isArrive = String(maneuver).toLowerCase().includes('arrive')
      const progress = isArrive
        ? 1
        : meters !== null
        ? Math.max(0.06, Math.min(1, 1 - meters / Math.max(200, this.state.turnMaxMeters)))
        : 0.15
      const arcEnd = -90 + Math.round(progress * 360)
      if (this.state.lastArcEnd === -1) {
        this.arcFill.setProperty(hmUI.prop.VISIBLE, true)
      }
      if (arcEnd !== this.state.lastArcEnd) {
        this.state.lastArcEnd = arcEnd
        this.arcFill.setProperty(hmUI.prop.END_ANGLE, arcEnd)
      }
      if (theme.ring !== this.state.lastArcColor) {
        this.state.lastArcColor = theme.ring
        this.arcFill.setProperty(hmUI.prop.COLOR, theme.ring)
      }

      this.statusDot.setProperty(hmUI.prop.COLOR, theme.ring)
      this.distText.setProperty(hmUI.prop.COLOR, theme.distColor)
      this.distText.setProperty(hmUI.prop.TEXT, live.distNext || 'Đang đi')
      this.streetText.setProperty(hmUI.prop.TEXT, live.street || 'Theo tuyến đường Google Maps')

      const topRow = [live.eta, live.arrival].filter(Boolean).join(' · ')
      this.etaText.setProperty(hmUI.prop.COLOR, 0x22c55e)
      this.etaText.setProperty(hmUI.prop.TEXT, topRow || 'Đang dẫn đường')

      const bottomParts = []
      if (live.remDist) bottomParts.push(`Còn ${live.remDist}`)
      if (speedKmh >= 2) bottomParts.push(`${speedKmh} km/h`)
      this.tripText.setProperty(hmUI.prop.TEXT, bottomParts.join(' · ') || 'Google Maps Live')
    }
  })
)
