import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { Time, Vibrator, VIBRATOR_SCENE_SHORT_MIDDLE } from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { onGesture, offGesture, GESTURE_RIGHT } from '@zos/interaction'

const SCREEN_SIZE = 466
const BRIGHT_MS = 300000

function drawHeroArrow(canvas, active, maneuver) {
  canvas.clear({ x: 0, y: 0, w: 120, h: 120 })
  canvas.drawCircle({
    center_x: 60,
    center_y: 60,
    radius: 56,
    color: active ? 0x064e3b : 0x111827
  })

  if (!active) {
    // Navigation compass emblem when idle
    canvas.setPaint({ color: 0x60a5fa, line_width: 7 })
    canvas.drawLine({ x1: 60, y1: 24, x2: 34, y2: 88, color: 0x60a5fa })
    canvas.drawLine({ x1: 60, y1: 24, x2: 86, y2: 88, color: 0x60a5fa })
    canvas.drawLine({ x1: 34, y1: 88, x2: 60, y2: 72, color: 0x60a5fa })
    canvas.drawLine({ x1: 86, y1: 88, x2: 60, y2: 72, color: 0x60a5fa })
    return
  }

  const c = 0xffffff
  canvas.setPaint({ color: c, line_width: 9 })
  const m = String(maneuver || 'straight').toLowerCase()

  if (m.includes('arrive')) {
    canvas.drawCircle({ center_x: 60, center_y: 44, radius: 20, color: 0xef4444 })
    canvas.drawCircle({ center_x: 60, center_y: 44, radius: 7, color: c })
    canvas.drawLine({ x1: 60, y1: 64, x2: 60, y2: 96, color: c })
    return
  }

  if (m.includes('uturn')) {
    canvas.drawLine({ x1: 80, y1: 92, x2: 80, y2: 38, color: c })
    canvas.drawLine({ x1: 80, y1: 38, x2: 38, y2: 38, color: c })
    canvas.drawLine({ x1: 38, y1: 38, x2: 38, y2: 86, color: c })
    canvas.drawLine({ x1: 38, y1: 86, x2: 22, y2: 68, color: c })
    canvas.drawLine({ x1: 38, y1: 86, x2: 54, y2: 68, color: c })
    return
  }

  if (m.includes('roundabout')) {
    canvas.drawCircle({ center_x: 60, center_y: 62, radius: 18, color: c })
    canvas.drawCircle({ center_x: 60, center_y: 62, radius: 10, color: 0x064e3b })
    canvas.drawLine({ x1: 60, y1: 80, x2: 60, y2: 98, color: c })
    canvas.drawLine({ x1: 60, y1: 44, x2: 60, y2: 22, color: c })
    canvas.drawLine({ x1: 60, y1: 22, x2: 44, y2: 36, color: c })
    canvas.drawLine({ x1: 60, y1: 22, x2: 76, y2: 36, color: c })
    return
  }

  if (m.includes('slight right')) {
    canvas.drawLine({ x1: 40, y1: 94, x2: 40, y2: 62, color: c })
    canvas.drawLine({ x1: 40, y1: 62, x2: 84, y2: 26, color: c })
    canvas.drawLine({ x1: 84, y1: 26, x2: 58, y2: 26, color: c })
    canvas.drawLine({ x1: 84, y1: 26, x2: 84, y2: 52, color: c })
    return
  }

  if (m.includes('slight left')) {
    canvas.drawLine({ x1: 80, y1: 94, x2: 80, y2: 62, color: c })
    canvas.drawLine({ x1: 80, y1: 62, x2: 36, y2: 26, color: c })
    canvas.drawLine({ x1: 36, y1: 26, x2: 62, y2: 26, color: c })
    canvas.drawLine({ x1: 36, y1: 26, x2: 36, y2: 52, color: c })
    return
  }

  if (m.includes('right')) {
    canvas.drawLine({ x1: 34, y1: 94, x2: 34, y2: 46, color: c })
    canvas.drawLine({ x1: 34, y1: 46, x2: 90, y2: 46, color: c })
    canvas.drawLine({ x1: 90, y1: 46, x2: 68, y2: 24, color: c })
    canvas.drawLine({ x1: 90, y1: 46, x2: 68, y2: 68, color: c })
    return
  }

  if (m.includes('left')) {
    canvas.drawLine({ x1: 86, y1: 94, x2: 86, y2: 46, color: c })
    canvas.drawLine({ x1: 86, y1: 46, x2: 30, y2: 46, color: c })
    canvas.drawLine({ x1: 30, y1: 46, x2: 52, y2: 24, color: c })
    canvas.drawLine({ x1: 30, y1: 46, x2: 52, y2: 68, color: c })
    return
  }

  canvas.drawLine({ x1: 60, y1: 96, x2: 60, y2: 24, color: c })
  canvas.drawLine({ x1: 60, y1: 24, x2: 36, y2: 48, color: c })
  canvas.drawLine({ x1: 60, y1: 24, x2: 84, y2: 48, color: c })
}

Page(
  BasePage({
    state: {
      live: null,
      bridgeConnected: false,
      vibEnabled: true,
      lastArrowKey: '',
      lastCueSig: '',
      lastClock: '',
      clockTimer: null
    },

    onInit() {
      this.timeSensor = new Time()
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
      try {
        setPageBrightTime({ brightTime: BRIGHT_MS })
      } catch (e) {}
      onGesture({ callback: this.gestureCallback })

      this.bgRect = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: SCREEN_SIZE,
        h: SCREEN_SIZE,
        color: 0x000000
      })

      this.statusDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 184,
        y: 27,
        w: 10,
        h: 10,
        radius: 5,
        color: 0x475569
      })

      this.clockText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 202,
        y: 16,
        w: 96,
        h: 32,
        color: 0x94a3b8,
        text_size: 24,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: this.getClockStr()
      })

      this.heroCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 173,
        y: 62,
        w: 120,
        h: 120
      })
      drawHeroArrow(this.heroCanvas, false, 'straight')
      this.state.lastArrowKey = '0|straight'

      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 43,
        y: 194,
        w: 380,
        h: 62,
        color: 0xffffff,
        text_size: 46,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap Nav'
      })

      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 48,
        y: 260,
        w: 370,
        h: 78,
        color: 0xe2e8f0,
        text_size: 26,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Mở Google Maps trên ĐT và bấm Bắt đầu'
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 93,
        y: 348,
        w: 280,
        h: 2,
        color: 0x1e293b
      })

      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 63,
        y: 358,
        w: 340,
        h: 36,
        color: 0x22c55e,
        text_size: 30,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Đang kết nối...'
      })

      this.tripText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 63,
        y: 396,
        w: 340,
        h: 32,
        color: 0x94a3b8,
        text_size: 22,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chạm để đồng bộ'
      })

      const onTap = () => this.syncFromPhone(true)
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, onTap)
      this.heroCanvas.addEventListener(hmUI.event.CLICK_UP, onTap)
      this.distText.addEventListener(hmUI.event.CLICK_UP, onTap)
      this.streetText.addEventListener(hmUI.event.CLICK_UP, onTap)

      this.state.clockTimer = setInterval(() => {
        this.updateClock()
      }, 15000)

      this.renderHud()
      this.syncFromPhone(false)
      this.request({ method: 'START_LIVE_SYNC', params: {} }).catch(() => {})
    },

    getClockStr() {
      try {
        const h = this.timeSensor.getHours()
        const m = this.timeSensor.getMinutes()
        return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`
      } catch (e) {
        return '--:--'
      }
    },

    updateClock() {
      const next = this.getClockStr()
      if (this.clockText && next !== this.state.lastClock) {
        this.state.lastClock = next
        this.clockText.setProperty(hmUI.prop.TEXT, next)
      }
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

      if (payload.active) {
        try {
          setPageBrightTime({ brightTime: BRIGHT_MS })
        } catch (e) {}
        const cueSig = `${payload.maneuver || 'straight'}|${payload.street || ''}`
        if (this.state.lastCueSig && cueSig !== this.state.lastCueSig && this.state.vibEnabled && this.vibrator) {
          try {
            this.vibrator.stop()
            this.vibrator.setMode(VIBRATOR_SCENE_SHORT_MIDDLE)
            this.vibrator.start()
          } catch (e) {}
        }
        this.state.lastCueSig = cueSig
      } else {
        this.state.lastCueSig = ''
      }

      this.renderHud()
    },

    renderHud() {
      this.updateClock()
      const live = this.state.live
      const active = Boolean(live && live.active)
      const maneuver = (live && live.maneuver) || 'straight'
      const arrowKey = `${active ? 1 : 0}|${maneuver}`

      if (arrowKey !== this.state.lastArrowKey) {
        this.state.lastArrowKey = arrowKey
        drawHeroArrow(this.heroCanvas, active, maneuver)
      }

      if (!active) {
        this.statusDot.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x475569)
        this.distText.setProperty(hmUI.prop.TEXT, 'WearMap Nav')
        this.streetText.setProperty(hmUI.prop.TEXT, 'Mở Google Maps trên ĐT và bấm Bắt đầu')
        this.etaText.setProperty(
          hmUI.prop.COLOR,
          this.state.bridgeConnected ? 0x22c55e : 0x94a3b8
        )
        this.etaText.setProperty(
          hmUI.prop.TEXT,
          this.state.bridgeConnected ? 'Đã kết nối Bridge' : 'Chờ WearMap Bridge'
        )
        this.tripText.setProperty(hmUI.prop.TEXT, 'Chạm để đồng bộ')
        return
      }

      this.statusDot.setProperty(hmUI.prop.COLOR, 0x22c55e)
      this.distText.setProperty(hmUI.prop.TEXT, live.distNext || 'Đang đi')
      this.streetText.setProperty(hmUI.prop.TEXT, live.street || 'Theo tuyến đường Google Maps')

      this.etaText.setProperty(hmUI.prop.COLOR, 0x22c55e)
      this.etaText.setProperty(hmUI.prop.TEXT, live.eta || 'Đang dẫn đường')

      const details = [live.remDist, live.arrival].filter(Boolean).join(' · ')
      this.tripText.setProperty(hmUI.prop.TEXT, details || 'Google Maps Live')
    }
  })
)
