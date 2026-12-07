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

      // Static thin outer rim frame (drawn once, zero runtime redraw)
      hmUI.createWidget(hmUI.widget.ARC, {
        x: 3,
        y: 3,
        w: 460,
        h: 460,
        radius: 230,
        start_angle: -90,
        end_angle: 270,
        line_width: 3,
        color: 0x2a2f3a
      })

      const addPill = (x, y, w, h, radius, fill) => {
        hmUI.createWidget(hmUI.widget.FILL_RECT, { x, y, w, h, radius, color: 0x2e3440 })
        return hmUI.createWidget(hmUI.widget.FILL_RECT, {
          x: x + 2,
          y: y + 2,
          w: w - 4,
          h: h - 4,
          radius: Math.max(2, radius - 2),
          color: fill
        })
      }

      // Top-Center Giant Direction Icon (136x136, single accent color focal point)
      this.heroIcon = hmUI.createWidget(hmUI.widget.IMG, {
        x: 165,
        y: 20,
        w: 136,
        h: 136,
        src: 'nav_idle.png'
      })
      this.state.lastArrowKey = 'nav_idle.png'

      // Left Shoulder Pill: Clock (tap to toggle wrist vibration)
      this.leftPill = addPill(42, 114, 104, 34, 17, 0x14171d)
      this.clockText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 42,
        y: 114,
        w: 104,
        h: 34,
        color: 0xcbd5e1,
        text_size: 22,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getClockStr()
      })

      // Right Shoulder Pill: Arrival Time (or battery % when idle)
      this.rightPill = addPill(320, 114, 104, 34, 17, 0x14171d)
      this.rightMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 320,
        y: 114,
        w: 104,
        h: 34,
        color: 0xcbd5e1,
        text_size: 22,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getBatStr() || '--%'
      })

      // Equator Bordered Street Pill (clean white text)
      this.streetCard = addPill(32, 166, 402, 74, 24, 0x0f1217)
      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 44,
        y: 168,
        w: 378,
        h: 70,
        color: 0xffffff,
        text_size: 36,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'WearMap'
      })

      // Lower-Center Hero Distance (crisp monochrome white)
      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 64,
        y: 246,
        w: 338,
        h: 74,
        color: 0xffffff,
        text_size: 62,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Sẵn sàng'
      })

      // Bottom Bordered Telemetry Capsule
      this.footerCard = addPill(78, 328, 310, 74, 37, 0x14171d)
      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 96,
        y: 332,
        w: 132,
        h: 38,
        color: 0xffffff,
        text_size: 30,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chờ Maps'
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 232,
        y: 338,
        w: 2,
        h: 26,
        color: 0x3a414f
      })

      this.remDistText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 238,
        y: 332,
        w: 132,
        h: 38,
        color: 0xcbd5e1,
        text_size: 30,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '-- km'
      })

      this.subMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 112,
        y: 372,
        w: 242,
        h: 24,
        color: 0x94a3b8,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chạm đồng bộ'
      })

      const onTopTap = () => this.toggleVib()
      this.leftPill.addEventListener(hmUI.event.CLICK_UP, onTopTap)
      this.clockText.addEventListener(hmUI.event.CLICK_UP, onTopTap)

      const onSyncTap = () => this.syncFromPhone(true)
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.heroIcon.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.rightPill.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.rightMetaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.streetCard.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.streetText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.distText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.footerCard.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.etaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.remDistText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.subMetaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)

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
        this.setPropCached('streetSize', this.streetText, hmUI.prop.TEXT_SIZE, 36)
        this.setPropCached('street', this.streetText, hmUI.prop.TEXT, 'WearMap')
        this.setPropCached('distSize', this.distText, hmUI.prop.TEXT_SIZE, 44)
        this.setPropCached('distCol', this.distText, hmUI.prop.COLOR, 0xffffff)
        this.setPropCached('dist', this.distText, hmUI.prop.TEXT, this.state.bridgeConnected ? 'Sẵn sàng' : 'Chờ Bridge')
        this.setPropCached('eta', this.etaText, hmUI.prop.TEXT, this.state.bridgeConnected ? 'Đã nối' : 'Offline')
        this.setPropCached('rem', this.remDistText, hmUI.prop.TEXT, '-- km')
        this.setPropCached('sub', this.subMetaText, hmUI.prop.TEXT, 'Chạm đồng bộ')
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

      const streetSz = streetVal.length > 26 ? 26 : streetVal.length > 16 ? 30 : 36
      this.setPropCached('streetSize', this.streetText, hmUI.prop.TEXT_SIZE, streetSz)
      this.setPropCached('street', this.streetText, hmUI.prop.TEXT, streetVal)

      const distSz = !hasDist ? 44 : primaryDist.length <= 5 ? 62 : primaryDist.length <= 7 ? 54 : 44
      this.setPropCached('distSize', this.distText, hmUI.prop.TEXT_SIZE, distSz)
      this.setPropCached('distCol', this.distText, hmUI.prop.COLOR, theme.tier === 'imm' ? 0xf87171 : 0xffffff)
      this.setPropCached('dist', this.distText, hmUI.prop.TEXT, primaryDist)

      this.setPropCached('eta', this.etaText, hmUI.prop.TEXT, live.eta || '-- min')
      this.setPropCached('rem', this.remDistText, hmUI.prop.TEXT, live.remDist || '-- km')

      const speedKmh = live && typeof live.speedKmh === 'number' ? live.speedKmh : 0
      const subStr = speedKmh >= 2 ? `${speedKmh} km/h · ${actionLabel}` : actionLabel
      this.setPropCached('sub', this.subMetaText, hmUI.prop.TEXT, subStr)
    }
  })
)
