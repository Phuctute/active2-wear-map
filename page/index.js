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
      brightActive: false,
      turnMaxMeters: 500,
      nearBuzzed: false,
      lastArrowKey: '',
      lastCueSig: '',
      lastArcEnd: -999,
      lastArcColor: -1,
      lastTopMeta: '',
      lastDistSize: 50,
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

      // Outer 360 bezel progress ring (inner edge r = 221px)
      this.arcTrack = hmUI.createWidget(hmUI.widget.ARC, {
        x: 2,
        y: 2,
        w: 462,
        h: 462,
        radius: 231,
        start_angle: -90,
        end_angle: 270,
        line_width: 10,
        color: 0x162030
      })

      this.arcFill = hmUI.createWidget(hmUI.widget.ARC, {
        x: 2,
        y: 2,
        w: 462,
        h: 462,
        radius: 231,
        start_angle: -90,
        end_angle: -45,
        line_width: 10,
        color: 0x10b981
      })
      this.arcFill.setProperty(hmUI.prop.VISIBLE, false)

      // Top Header (y: 28..52): tap to toggle wrist vibration
      this.statusDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 162,
        y: 36,
        w: 8,
        h: 8,
        radius: 4,
        color: 0x475569
      })

      this.topMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 173,
        y: 28,
        w: 120,
        h: 24,
        color: 0x94a3b8,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getTopMetaStr()
      })

      // Zone 2 — Wide Equator Split (Left Arrow 140x140 | Right Distance + Action)
      this.heroCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 72,
        y: 92,
        w: 140,
        h: 140
      })
      drawTurnArrow(this.heroCanvas, 140, false, 'straight', getUrgencyTheme(false, 'straight', null))
      this.state.lastArrowKey = '0|straight|idle'

      this.roundaboutExitText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 118,
        y: 138,
        w: 48,
        h: 42,
        color: 0xffffff,
        text_size: 34,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: ''
      })

      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 218,
        y: 100,
        w: 180,
        h: 66,
        color: 0xffffff,
        text_size: 50,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      this.actionSubText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 218,
        y: 170,
        w: 180,
        h: 36,
        color: 0x94a3b8,
        text_size: 24,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chờ lộ trình'
      })

      // Zone 3 — Spacious Street Band (y: 238..310)
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 68,
        y: 238,
        w: 330,
        h: 2,
        color: 0x1e293b
      })

      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 58,
        y: 244,
        w: 350,
        h: 66,
        color: 0xf8fafc,
        text_size: 26,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Mở Google Maps trên ĐT và bấm Bắt đầu'
      })

      // Zone 4 — Symmetrical 2-Column Telemetry Deck (y: 316..396)
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 88,
        y: 316,
        w: 290,
        h: 2,
        color: 0x1e293b
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 232,
        y: 328,
        w: 2,
        h: 64,
        color: 0x1e293b
      })

      // Left column: ETA + Arrival
      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 92,
        y: 326,
        w: 134,
        h: 38,
        color: 0x22c55e,
        text_size: 30,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '-- min'
      })

      this.arrivalText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 98,
        y: 366,
        w: 128,
        h: 26,
        color: 0x94a3b8,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Bridge'
      })

      // Right column: Remaining Distance + Live Speed
      this.remDistText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 240,
        y: 326,
        w: 134,
        h: 38,
        color: 0x38bdf8,
        text_size: 30,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '-- km'
      })

      this.speedText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 240,
        y: 366,
        w: 128,
        h: 26,
        color: 0x94a3b8,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chạm đồng bộ'
      })

      const onTopTap = () => this.toggleVib()
      this.statusDot.addEventListener(hmUI.event.CLICK_UP, onTopTap)
      this.topMetaText.addEventListener(hmUI.event.CLICK_UP, onTopTap)

      const onSyncTap = () => this.syncFromPhone(true)
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.heroCanvas.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.roundaboutExitText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.distText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.actionSubText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.streetText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.etaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.arrivalText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.remDistText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.speedText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)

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

    toggleVib() {
      this.state.vibLocalOverride = !this.isVibActive()
      hmUI.showToast({ text: this.isVibActive() ? 'Rung chỉ đường: BẬT' : 'Rung chỉ đường: TẮT' })
    },

    applyBrightPolicy(navActive) {
      if (navActive) {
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

    setDistSize(size) {
      if (this.state.lastDistSize !== size) {
        this.state.lastDistSize = size
        this.distText.setProperty(hmUI.prop.TEXT_SIZE, size)
      }
    },

    renderHud() {
      this.updateTopMeta()
      const live = this.state.live
      const active = Boolean(live && live.active)
      const maneuver = (live && live.maneuver) || 'straight'
      const meters = active ? parseDistMeters(live.distNext) : null
      const theme = getUrgencyTheme(active, maneuver, meters)

      const arrowKey = `${active ? 1 : 0}|${maneuver}|${theme.tier}`
      if (arrowKey !== this.state.lastArrowKey) {
        this.state.lastArrowKey = arrowKey
        drawTurnArrow(this.heroCanvas, 140, active, maneuver, theme)
      }
      this.roundaboutExitText.setProperty(hmUI.prop.TEXT, active ? getRoundaboutExit(maneuver) : '')

      if (!active) {
        if (this.state.lastArcEnd !== -1) {
          this.state.lastArcEnd = -1
          this.arcFill.setProperty(hmUI.prop.VISIBLE, false)
        }
        this.statusDot.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x475569)
        this.setDistSize(38)
        this.distText.setProperty(hmUI.prop.COLOR, 0xffffff)
        this.distText.setProperty(hmUI.prop.TEXT, 'WearMap')
        this.actionSubText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Sẵn sàng' : 'Chờ Bridge')
        this.streetText.setProperty(hmUI.prop.TEXT, 'Mở Google Maps trên ĐT và bấm Bắt đầu')
        this.etaText.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x94a3b8)
        this.etaText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Đã nối' : 'Offline')
        this.arrivalText.setProperty(hmUI.prop.TEXT, 'Bridge')
        this.remDistText.setProperty(hmUI.prop.COLOR, 0x38bdf8)
        this.remDistText.setProperty(hmUI.prop.TEXT, '-- km')
        this.speedText.setProperty(hmUI.prop.TEXT, 'Chạm đồng bộ')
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

      const actionLabel = maneuverFallbackLabel(maneuver)
      const hasDist = Boolean(live.distNext)
      const primaryVal = hasDist ? live.distNext : actionLabel
      const actionSubVal = hasDist ? actionLabel : 'Google Maps'

      const rawStreet = (live.street || '').trim()
      const streetVal =
        !rawStreet ||
        rawStreet.toLowerCase() === primaryVal.toLowerCase() ||
        rawStreet.toLowerCase() === actionSubVal.toLowerCase()
          ? 'Theo tuyến đường Google Maps'
          : rawStreet

      this.statusDot.setProperty(hmUI.prop.COLOR, theme.ring)
      this.setDistSize(hasDist ? (primaryVal.length >= 6 ? 42 : 50) : 36)
      this.distText.setProperty(hmUI.prop.COLOR, theme.distColor)
      this.distText.setProperty(hmUI.prop.TEXT, primaryVal)
      this.actionSubText.setProperty(hmUI.prop.TEXT, actionSubVal)
      this.streetText.setProperty(hmUI.prop.TEXT, streetVal)

      this.etaText.setProperty(hmUI.prop.COLOR, 0x22c55e)
      this.etaText.setProperty(hmUI.prop.TEXT, live.eta || 'Đang đi')
      this.arrivalText.setProperty(hmUI.prop.TEXT, live.arrival ? `Đến ${live.arrival}` : 'Google Maps')

      this.remDistText.setProperty(hmUI.prop.COLOR, 0x38bdf8)
      this.remDistText.setProperty(hmUI.prop.TEXT, live.remDist || '-- km')
      const speedKmh = live && typeof live.speedKmh === 'number' ? live.speedKmh : 0
      this.speedText.setProperty(hmUI.prop.TEXT, speedKmh >= 2 ? `${speedKmh} km/h` : 'Đang dẫn')
    }
  })
)
