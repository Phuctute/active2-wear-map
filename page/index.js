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
  getManeuverIconSrc,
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
      uiCache: {},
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

      // Top-Center Giant Direction Icon (136x136, zero overdraw, Navigation Wear style)
      this.heroIcon = hmUI.createWidget(hmUI.widget.IMG, {
        x: 165,
        y: 26,
        w: 136,
        h: 136,
        src: 'nav_idle.png'
      })
      this.state.lastArrowKey = 'nav_idle.png'

      // Left Shoulder: Current Clock (tap to toggle wrist vibration)
      this.clockText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 46,
        y: 120,
        w: 110,
        h: 36,
        color: 0xe2e8f0,
        text_size: 26,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getClockStr()
      })

      // Right Shoulder: Arrival Time (or battery % when idle)
      this.rightMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 310,
        y: 120,
        w: 110,
        h: 36,
        color: 0xe2e8f0,
        text_size: 26,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getBatStr() || '--%'
      })

      // Widest Equator Band: Bold Yellow Street / Instruction Name
      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 30,
        y: 168,
        w: 406,
        h: 84,
        color: 0xfacc15,
        text_size: 38,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'WearMap'
      })

      // Lower-Center Hero: Giant Green/Amber/Red Turn Distance
      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 56,
        y: 256,
        w: 354,
        h: 74,
        color: 0x4ade80,
        text_size: 62,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Sẵn sàng'
      })

      // Bottom Bowl: Coral Remaining ETA & Remaining Distance
      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 92,
        y: 336,
        w: 282,
        h: 40,
        color: 0xf87171,
        text_size: 34,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chờ Google Maps'
      })

      this.remDistText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 112,
        y: 378,
        w: 242,
        h: 32,
        color: 0xfca5a5,
        text_size: 24,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chạm đồng bộ'
      })

      const onTopTap = () => this.toggleVib()
      this.clockText.addEventListener(hmUI.event.CLICK_UP, onTopTap)

      const onSyncTap = () => this.syncFromPhone(true)
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.heroIcon.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.rightMetaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.streetText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.distText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.etaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.remDistText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)

      this.state.clockTimer = setInterval(() => {
        this.setPropCached('clockText', this.clockText, hmUI.prop.TEXT, this.getClockStr())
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

    getBatStr() {
      try {
        if (this.batterySensor) {
          const pct = this.batterySensor.getCurrent()
          if (typeof pct === 'number' && !isNaN(pct)) {
            return `${Math.round(pct)}%`
          }
        }
      } catch (e) {}
      return ''
    },

    setPropCached(id, widget, prop, val) {
      const key = `${id}|${prop}`
      if (this.state.uiCache[key] !== val) {
        this.state.uiCache[key] = val
        widget.setProperty(prop, val)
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

    renderHud() {
      this.setPropCached('clockText', this.clockText, hmUI.prop.TEXT, this.getClockStr())
      const live = this.state.live
      const active = Boolean(live && live.active)
      const maneuver = (live && live.maneuver) || 'straight'
      const meters = active ? parseDistMeters(live.distNext) : null
      const theme = getUrgencyTheme(active, maneuver, meters)

      const iconSrc = getManeuverIconSrc(active, maneuver, theme.tier)
      if (iconSrc !== this.state.lastArrowKey) {
        this.state.lastArrowKey = iconSrc
        this.heroIcon.setProperty(hmUI.prop.SRC, iconSrc)
      }

      if (!active) {
        this.setPropCached('right', this.rightMetaText, hmUI.prop.TEXT, this.getBatStr() || '--%')
        this.setPropCached('streetSize', this.streetText, hmUI.prop.TEXT_SIZE, 38)
        this.setPropCached('streetCol', this.streetText, hmUI.prop.COLOR, 0xfacc15)
        this.setPropCached('street', this.streetText, hmUI.prop.TEXT, 'WearMap')
        this.setPropCached('distSize', this.distText, hmUI.prop.TEXT_SIZE, 44)
        this.setPropCached('distCol', this.distText, hmUI.prop.COLOR, this.state.bridgeConnected ? 0x4ade80 : 0x94a3b8)
        this.setPropCached('dist', this.distText, hmUI.prop.TEXT, this.state.bridgeConnected ? 'Sẵn sàng' : 'Chờ Bridge')
        this.setPropCached('etaCol', this.etaText, hmUI.prop.COLOR, this.state.bridgeConnected ? 0x4ade80 : 0xf87171)
        this.setPropCached('eta', this.etaText, hmUI.prop.TEXT, this.state.bridgeConnected ? 'Đã nối' : 'Offline')
        this.setPropCached('rem', this.remDistText, hmUI.prop.TEXT, 'Chạm đồng bộ')
        return
      }

      const actionLabel = maneuverFallbackLabel(maneuver)
      const hasDist = Boolean(live.distNext)
      const primaryDist = hasDist ? live.distNext : actionLabel
      const rawStreet = (live.street || '').trim()
      const streetVal =
        !rawStreet || rawStreet.toLowerCase() === primaryDist.toLowerCase()
          ? actionLabel
          : rawStreet

      this.setPropCached('right', this.rightMetaText, hmUI.prop.TEXT, live.arrival || this.getBatStr() || '--:--')

      const streetSz = streetVal.length > 26 ? 28 : streetVal.length > 15 ? 32 : 38
      this.setPropCached('streetSize', this.streetText, hmUI.prop.TEXT_SIZE, streetSz)
      this.setPropCached('streetCol', this.streetText, hmUI.prop.COLOR, 0xfacc15)
      this.setPropCached('street', this.streetText, hmUI.prop.TEXT, streetVal)

      const distSz = !hasDist ? 44 : primaryDist.length <= 5 ? 64 : primaryDist.length <= 7 ? 56 : 44
      this.setPropCached('distSize', this.distText, hmUI.prop.TEXT_SIZE, distSz)
      this.setPropCached('distCol', this.distText, hmUI.prop.COLOR, theme.distColor)
      this.setPropCached('dist', this.distText, hmUI.prop.TEXT, primaryDist)

      this.setPropCached('etaCol', this.etaText, hmUI.prop.COLOR, 0xf87171)
      this.setPropCached('eta', this.etaText, hmUI.prop.TEXT, live.eta || actionLabel)

      const speedKmh = live && typeof live.speedKmh === 'number' ? live.speedKmh : 0
      const remBase = live.remDist || '-- km'
      const remLine = speedKmh >= 2 ? `${remBase} · ${speedKmh} km/h` : remBase
      this.setPropCached('rem', this.remDistText, hmUI.prop.TEXT, remLine)
    }
  })
)
