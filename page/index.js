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
      lastDistSize: 60,
      lastStreetSize: 32,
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

      // Top Header (y: 28..54): tap to toggle wrist vibration
      this.statusDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 156,
        y: 36,
        w: 10,
        h: 10,
        radius: 5,
        color: 0x475569
      })

      this.topMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 171,
        y: 28,
        w: 122,
        h: 26,
        color: 0xcbd5e1,
        text_size: 22,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getTopMetaStr()
      })

      // Zone 1 — Circular Maneuver Shield (138x138 hugging left bezel) + Large Distance & Action
      this.heroCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 48,
        y: 74,
        w: 138,
        h: 138
      })
      drawTurnArrow(this.heroCanvas, 138, false, 'straight', getUrgencyTheme(false, 'straight', null), 0x000000, 0x162030)
      this.state.lastArrowKey = '0|straight|idle'

      this.roundaboutExitText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 93,
        y: 118,
        w: 48,
        h: 44,
        color: 0xffffff,
        text_size: 32,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: ''
      })

      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 192,
        y: 88,
        w: 194,
        h: 78,
        color: 0xffffff,
        text_size: 60,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      this.actionSubText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 192,
        y: 168,
        w: 214,
        h: 42,
        color: 0xcbd5e1,
        text_size: 28,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chờ lộ trình'
      })

      // Zone 2 — Rounded Equator Street Pill Card (widest band of 466x466 circle)
      this.streetCard = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 32,
        y: 224,
        w: 402,
        h: 82,
        radius: 22,
        color: 0x0f172a
      })

      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 42,
        y: 226,
        w: 382,
        h: 78,
        color: 0xffffff,
        text_size: 32,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Mở Google Maps trên ĐT và bấm Bắt đầu'
      })

      // Zone 3 — Bold 2-Column Telemetry Deck tapered to bottom arc (y: 316..394)
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 232,
        y: 322,
        w: 2,
        h: 72,
        color: 0x1e293b
      })

      // Left column: ETA + Arrival
      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 68,
        y: 316,
        w: 158,
        h: 50,
        color: 0x22c55e,
        text_size: 40,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '-- min'
      })

      this.arrivalText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 94,
        y: 366,
        w: 132,
        h: 28,
        color: 0xcbd5e1,
        text_size: 22,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Bridge'
      })

      // Right column: Remaining Distance + Live Speed
      this.remDistText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 240,
        y: 316,
        w: 158,
        h: 50,
        color: 0x38bdf8,
        text_size: 40,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '-- km'
      })

      this.speedText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 240,
        y: 366,
        w: 132,
        h: 28,
        color: 0xcbd5e1,
        text_size: 22,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chạm đồng bộ'
      })

      // Outer 360 bezel progress ring (rendered last on perimeter; inner edge r = 219px)
      this.arcTrack = hmUI.createWidget(hmUI.widget.ARC, {
        x: 2,
        y: 2,
        w: 462,
        h: 462,
        radius: 231,
        start_angle: -90,
        end_angle: 270,
        line_width: 12,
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
        line_width: 12,
        color: 0x10b981
      })
      this.arcFill.setProperty(hmUI.prop.VISIBLE, false)

      const onTopTap = () => this.toggleVib()
      this.statusDot.addEventListener(hmUI.event.CLICK_UP, onTopTap)
      this.topMetaText.addEventListener(hmUI.event.CLICK_UP, onTopTap)

      const onSyncTap = () => this.syncFromPhone(true)
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.heroCanvas.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.roundaboutExitText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.distText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.actionSubText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.streetCard.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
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

    setStreetSize(size) {
      if (this.state.lastStreetSize !== size) {
        this.state.lastStreetSize = size
        this.streetText.setProperty(hmUI.prop.TEXT_SIZE, size)
      }
    },

    renderHud() {
      this.updateTopMeta()
      const live = this.state.live
      const active = Boolean(live && live.active)
      const maneuver = (live && live.maneuver) || 'straight'
      const meters = active ? parseDistMeters(live.distNext) : null
      const theme = getUrgencyTheme(active, maneuver, meters)

      const shieldColor = active ? theme.ring : 0x162030
      const arrowKey = `${active ? 1 : 0}|${maneuver}|${theme.tier}|${shieldColor}`
      if (arrowKey !== this.state.lastArrowKey) {
        this.state.lastArrowKey = arrowKey
        drawTurnArrow(this.heroCanvas, 138, active, maneuver, theme, 0x000000, shieldColor)
      }
      this.roundaboutExitText.setProperty(hmUI.prop.TEXT, active ? getRoundaboutExit(maneuver) : '')

      if (!active) {
        if (this.state.lastArcEnd !== -1) {
          this.state.lastArcEnd = -1
          this.arcFill.setProperty(hmUI.prop.VISIBLE, false)
        }
        this.statusDot.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x475569)
        this.setDistSize(40)
        this.distText.setProperty(hmUI.prop.COLOR, 0xffffff)
        this.distText.setProperty(hmUI.prop.TEXT, 'WearMap')
        this.actionSubText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Sẵn sàng' : 'Chờ Bridge')
        this.setStreetSize(26)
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
      const actionSubVal = hasDist ? actionLabel : 'Tiếp tục'

      const rawStreet = (live.street || '').trim()
      const streetVal =
        !rawStreet ||
        rawStreet.toLowerCase() === primaryVal.toLowerCase() ||
        rawStreet.toLowerCase() === actionSubVal.toLowerCase()
          ? 'Theo tuyến đường Google Maps'
          : rawStreet

      this.statusDot.setProperty(hmUI.prop.COLOR, theme.ring)
      const distFontSize = !hasDist
        ? 44
        : primaryVal.length <= 4
        ? 68
        : primaryVal.length <= 6
        ? 58
        : 46
      this.setDistSize(distFontSize)
      this.distText.setProperty(hmUI.prop.COLOR, theme.distColor)
      this.distText.setProperty(hmUI.prop.TEXT, primaryVal)
      this.actionSubText.setProperty(hmUI.prop.TEXT, actionSubVal)
      this.setStreetSize(streetVal.length > 22 ? 27 : 32)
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
