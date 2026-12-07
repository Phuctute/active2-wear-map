import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import {
  Battery,
  Time,
  Vibrator,
  VIBRATOR_SCENE_SHORT_LIGHT,
  VIBRATOR_SCENE_SHORT_MIDDLE,
  VIBRATOR_SCENE_SHORT_STRONG
} from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { onGesture, offGesture, GESTURE_RIGHT } from '@zos/interaction'
import {
  parseDistMeters,
  getUrgencyTheme,
  drawTurnArrow,
  getRoundaboutExit,
  maneuverFallbackLabel
} from '../utils/nav-ui'

const SCREEN_SIZE = 466
const BRIGHT_MS = 300000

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
      clockTimer: null,
      hapticTimer: null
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

      this.arcTrack = hmUI.createWidget(hmUI.widget.ARC, {
        x: 6,
        y: 6,
        w: 454,
        h: 454,
        radius: 227,
        start_angle: -90,
        end_angle: 270,
        line_width: 8,
        color: 0x1a2436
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

      // Compact top status meta (centered)
      this.statusDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 160,
        y: 26,
        w: 8,
        h: 8,
        radius: 4,
        color: 0x475569
      })

      this.topMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 170,
        y: 18,
        w: 126,
        h: 24,
        color: 0x94a3b8,
        text_size: 19,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getTopMetaStr()
      })

      // Compact side quick pills
      this.leftPillBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 46,
        y: 105,
        w: 76,
        h: 42,
        radius: 21,
        color: 0x0f172a
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 46,
        y: 105,
        w: 76,
        h: 42,
        radius: 21,
        line_width: 2,
        color: 0x1e293b
      })
      this.leftPillText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 48,
        y: 108,
        w: 72,
        h: 36,
        color: 0x60a5fa,
        text_size: 17,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '5p'
      })

      // Enlarged 156x156 hero turn emblem + Beeline exit digit
      this.heroCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 155,
        y: 48,
        w: 156,
        h: 156
      })
      const idleTheme = getUrgencyTheme(false, 'straight', null)
      drawTurnArrow(this.heroCanvas, 156, false, 'straight', idleTheme)
      this.state.lastArrowKey = '0|straight|idle'

      this.roundaboutExitText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 209,
        y: 102,
        w: 48,
        h: 42,
        color: 0xffffff,
        text_size: 32,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: ''
      })

      this.rightPillBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 344,
        y: 105,
        w: 76,
        h: 42,
        radius: 21,
        color: 0x0f172a
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 344,
        y: 105,
        w: 76,
        h: 42,
        radius: 21,
        line_width: 2,
        color: 0x1e293b
      })
      this.rightPillText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 346,
        y: 108,
        w: 72,
        h: 36,
        color: 0x22c55e,
        text_size: 17,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Rung'
      })

      // Enlarged 62px primary distance
      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 38,
        y: 206,
        w: 390,
        h: 64,
        color: 0xffffff,
        text_size: 62,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      // Elevated street card
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 46,
        y: 274,
        w: 374,
        h: 68,
        radius: 18,
        color: 0x0d131f
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 46,
        y: 274,
        w: 374,
        h: 68,
        radius: 18,
        line_width: 2,
        color: 0x1e293b
      })
      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 58,
        y: 278,
        w: 350,
        h: 60,
        color: 0xf1f5f9,
        text_size: 26,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Mở Google Maps trên ĐT và bấm Bắt đầu'
      })

      // Enlarged 34px ETA row + compact secondary telemetry
      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 78,
        y: 348,
        w: 310,
        h: 40,
        color: 0x22c55e,
        text_size: 34,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Đang kết nối...'
      })

      this.tripText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 108,
        y: 390,
        w: 250,
        h: 28,
        color: 0x94a3b8,
        text_size: 19,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chạm để đồng bộ'
      })

      const onLeftTap = () => this.toggleAwakeMode()
      this.leftPillBg.addEventListener(hmUI.event.CLICK_UP, onLeftTap)
      this.leftPillText.addEventListener(hmUI.event.CLICK_UP, onLeftTap)

      const onRightTap = () => this.toggleVib()
      this.rightPillBg.addEventListener(hmUI.event.CLICK_UP, onRightTap)
      this.rightPillText.addEventListener(hmUI.event.CLICK_UP, onRightTap)

      const onSyncTap = () => this.syncFromPhone(true)
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.heroCanvas.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.roundaboutExitText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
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
      hmUI.showToast({ text: this.state.keepAwake ? 'Giữ sáng 5p' : 'Tiết kiệm pin (30s)' })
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

    clearHapticTimer() {
      if (this.state.hapticTimer) {
        clearTimeout(this.state.hapticTimer)
        this.state.hapticTimer = null
      }
    },

    pulseOnce(scene) {
      try {
        this.vibrator.stop()
        this.vibrator.setMode(scene)
        this.vibrator.start()
      } catch (e) {}
    },

    buzzPattern(maneuver, urgent) {
      if (!this.isVibActive() || !this.vibrator) return
      this.clearHapticTimer()
      const m = String(maneuver || 'straight').toLowerCase()
      const isRight =
        m === 'right' ||
        m === 'slight_right' ||
        m === 'sharp_right' ||
        m === 'fork_right' ||
        m === 'merge_right' ||
        m === 'uturn_right' ||
        m === 'roundabout_1' ||
        m === 'arrive_right'
      const isLeft =
        m === 'left' ||
        m === 'slight_left' ||
        m === 'sharp_left' ||
        m === 'fork_left' ||
        m === 'merge_left' ||
        m === 'uturn_left' ||
        m === 'roundabout_3' ||
        m === 'arrive_left'

      if (urgent || m.startsWith('arrive')) {
        this.pulseOnce(VIBRATOR_SCENE_SHORT_STRONG)
        this.state.hapticTimer = setTimeout(() => {
          this.state.hapticTimer = null
          this.pulseOnce(VIBRATOR_SCENE_SHORT_STRONG)
        }, 260)
        return
      }

      if (isRight) {
        this.pulseOnce(VIBRATOR_SCENE_SHORT_MIDDLE)
        this.state.hapticTimer = setTimeout(() => {
          this.state.hapticTimer = null
          this.pulseOnce(VIBRATOR_SCENE_SHORT_MIDDLE)
        }, 220)
        return
      }

      if (isLeft) {
        this.pulseOnce(VIBRATOR_SCENE_SHORT_STRONG)
        return
      }

      this.pulseOnce(VIBRATOR_SCENE_SHORT_LIGHT)
    },

    onDestroy() {
      this.clearHapticTimer()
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
        const maneuver = payload.maneuver || 'straight'
        const cueSig = `${maneuver}|${payload.street || ''}`
        if (cueSig !== this.state.lastCueSig) {
          this.state.turnMaxMeters = Math.max(200, Math.min(1000, meters || 500))
          this.state.nearBuzzed = false
          if (this.state.lastCueSig) {
            this.buzzPattern(maneuver, false)
          }
          this.state.lastCueSig = cueSig
        }
        if (meters !== null && meters > 0 && meters <= 80 && !this.state.nearBuzzed) {
          this.state.nearBuzzed = true
          this.buzzPattern(maneuver, true)
        }
      } else {
        this.clearHapticTimer()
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

      const speedKmh = live && typeof live.speedKmh === 'number' ? live.speedKmh : 0
      const leftLabel = active && speedKmh >= 2 ? `${speedKmh}km` : this.state.keepAwake ? '5p' : '30s'
      this.leftPillText.setProperty(hmUI.prop.TEXT, leftLabel)
      this.leftPillText.setProperty(hmUI.prop.COLOR, this.state.keepAwake || speedKmh >= 2 ? 0x60a5fa : 0x64748b)

      const vibOn = this.isVibActive()
      this.rightPillText.setProperty(hmUI.prop.TEXT, vibOn ? 'Rung' : 'Tắt')
      this.rightPillText.setProperty(hmUI.prop.COLOR, vibOn ? 0x22c55e : 0x64748b)

      const arrowKey = `${active ? 1 : 0}|${maneuver}|${theme.tier}`
      if (arrowKey !== this.state.lastArrowKey) {
        this.state.lastArrowKey = arrowKey
        drawTurnArrow(this.heroCanvas, 156, active, maneuver, theme)
      }

      const exitDigit = active ? getRoundaboutExit(maneuver) : ''
      this.roundaboutExitText.setProperty(hmUI.prop.TEXT, exitDigit)

      if (!active) {
        if (this.state.lastArcEnd !== -1) {
          this.state.lastArcEnd = -1
          this.arcFill.setProperty(hmUI.prop.VISIBLE, false)
        }
        this.statusDot.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x475569)
        this.distText.setProperty(hmUI.prop.COLOR, 0xffffff)
        this.distText.setProperty(hmUI.prop.TEXT, 'WearMap')
        this.streetText.setProperty(hmUI.prop.TEXT, 'Mở Google Maps trên ĐT và bấm Bắt đầu')
        this.etaText.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x94a3b8)
        this.etaText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Đã kết nối Bridge' : 'Chờ Bridge')
        this.tripText.setProperty(hmUI.prop.TEXT, 'Chạm để đồng bộ')
        return
      }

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

      const primaryVal = live.distNext || maneuverFallbackLabel(maneuver)
      const rawStreet = (live.street || '').trim()
      const streetVal =
        !rawStreet || rawStreet.toLowerCase() === primaryVal.toLowerCase()
          ? live.distNext
            ? 'Theo tuyến đường Google Maps'
            : 'Chuẩn bị chuyển hướng'
          : rawStreet

      this.statusDot.setProperty(hmUI.prop.COLOR, theme.ring)
      this.distText.setProperty(hmUI.prop.COLOR, theme.distColor)
      this.distText.setProperty(hmUI.prop.TEXT, primaryVal)
      this.streetText.setProperty(hmUI.prop.TEXT, streetVal)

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
