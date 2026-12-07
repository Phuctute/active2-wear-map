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
      lastShieldColor: -1,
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

      // Top Header (y: 24..48): tap to toggle wrist vibration
      this.statusDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 158,
        y: 32,
        w: 8,
        h: 8,
        radius: 4,
        color: 0x5f6368
      })

      this.topMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 170,
        y: 24,
        w: 126,
        h: 24,
        color: 0x9aa0a6,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getTopMetaStr()
      })

      // Zone 1 — Google Maps / Wear OS Stadium Turn Banner (x:56..410, y:58..206, radius:74)
      this.heroShield = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 56,
        y: 58,
        w: 354,
        h: 148,
        radius: 74,
        color: 0x1e2024
      })

      this.heroIcon = hmUI.createWidget(hmUI.widget.IMG, {
        x: 84,
        y: 84,
        w: 96,
        h: 96,
        src: 'nav_idle.png'
      })
      this.state.lastArrowKey = 'nav_idle.png'
      this.state.lastShieldColor = 0x1e2024

      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 184,
        y: 72,
        w: 182,
        h: 72,
        color: 0xffffff,
        text_size: 58,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      this.actionSubText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 184,
        y: 146,
        w: 194,
        h: 40,
        color: 0xe8f5e9,
        text_size: 28,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chờ lộ trình'
      })

      // Zone 2 — Pure AMOLED Equator Street Name (y: 218..312)
      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 34,
        y: 218,
        w: 398,
        h: 94,
        color: 0xffffff,
        text_size: 36,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Mở Google Maps trên ĐT và bấm Bắt đầu'
      })

      // Zone 3 — Wear OS Floating Bottom ETA Capsule (x:76..390, y:324..402, radius:39)
      this.footerCard = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 76,
        y: 324,
        w: 314,
        h: 78,
        radius: 39,
        color: 0x1e2024
      })

      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 92,
        y: 330,
        w: 136,
        h: 38,
        color: 0x34a853,
        text_size: 32,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '-- min'
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 230,
        y: 346,
        w: 6,
        h: 6,
        radius: 3,
        color: 0x5f6368
      })

      this.remDistText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 238,
        y: 330,
        w: 136,
        h: 38,
        color: 0x8ab4f8,
        text_size: 32,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: '-- km'
      })

      this.subMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 102,
        y: 370,
        w: 262,
        h: 24,
        color: 0x9aa0a6,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Bridge · Chạm đồng bộ'
      })

      // Outer 360 sleek Wear OS progress ring (inner edge r = 225px)
      this.arcTrack = hmUI.createWidget(hmUI.widget.ARC, {
        x: 2,
        y: 2,
        w: 462,
        h: 462,
        radius: 231,
        start_angle: -90,
        end_angle: 270,
        line_width: 6,
        color: 0x1c1e22
      })

      this.arcFill = hmUI.createWidget(hmUI.widget.ARC, {
        x: 2,
        y: 2,
        w: 462,
        h: 462,
        radius: 231,
        start_angle: -90,
        end_angle: -45,
        line_width: 6,
        color: 0x10b981
      })
      this.arcFill.setProperty(hmUI.prop.VISIBLE, false)

      const onTopTap = () => this.toggleVib()
      this.statusDot.addEventListener(hmUI.event.CLICK_UP, onTopTap)
      this.topMetaText.addEventListener(hmUI.event.CLICK_UP, onTopTap)

      const onSyncTap = () => this.syncFromPhone(true)
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.heroShield.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.heroIcon.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.distText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.actionSubText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.streetText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.footerCard.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.etaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.remDistText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)
      this.subMetaText.addEventListener(hmUI.event.CLICK_UP, onSyncTap)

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

      const iconSrc = getManeuverIconSrc(active, maneuver)
      if (iconSrc !== this.state.lastArrowKey) {
        this.state.lastArrowKey = iconSrc
        this.heroIcon.setProperty(hmUI.prop.SRC, iconSrc)
      }
      if (theme.banner !== this.state.lastShieldColor) {
        this.state.lastShieldColor = theme.banner
        this.heroShield.setProperty(hmUI.prop.COLOR, theme.banner)
      }

      if (!active) {
        if (this.state.lastArcEnd !== -1) {
          this.state.lastArcEnd = -1
          this.arcFill.setProperty(hmUI.prop.VISIBLE, false)
        }
        this.statusDot.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x34a853 : 0x5f6368)
        this.setDistSize(40)
        this.distText.setProperty(hmUI.prop.COLOR, 0xffffff)
        this.distText.setProperty(hmUI.prop.TEXT, 'WearMap')
        this.actionSubText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Sẵn sàng' : 'Chờ Bridge')
        this.setStreetSize(28)
        this.streetText.setProperty(hmUI.prop.TEXT, 'Mở Google Maps trên ĐT và bấm Bắt đầu')
        this.etaText.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x34a853 : 0x9aa0a6)
        this.etaText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Đã nối' : 'Offline')
        this.remDistText.setProperty(hmUI.prop.COLOR, 0x8ab4f8)
        this.remDistText.setProperty(hmUI.prop.TEXT, '-- km')
        this.subMetaText.setProperty(hmUI.prop.TEXT, 'Bridge · Chạm đồng bộ')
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
      this.setStreetSize(streetVal.length > 22 ? 30 : 36)
      this.streetText.setProperty(hmUI.prop.TEXT, streetVal)

      this.etaText.setProperty(hmUI.prop.COLOR, 0x34a853)
      this.etaText.setProperty(hmUI.prop.TEXT, live.eta || 'Đang đi')
      this.remDistText.setProperty(hmUI.prop.COLOR, 0x8ab4f8)
      this.remDistText.setProperty(hmUI.prop.TEXT, live.remDist || '-- km')
      const arrPart = live.arrival ? `Đến ${live.arrival}` : 'Google Maps'
      const speedKmh = live && typeof live.speedKmh === 'number' ? live.speedKmh : 0
      const spdPart = speedKmh >= 2 ? `${speedKmh} km/h` : 'Đang dẫn'
      this.subMetaText.setProperty(hmUI.prop.TEXT, `${arrPart} · ${spdPart}`)
    }
  })
)
