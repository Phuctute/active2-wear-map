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
import { parseDistMeters, createNavHud, renderNavHud } from '../utils/nav-ui'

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
      triggeredThresholds: {},
      lastOttAlertId: '',
      lastCueSig: '',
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

      this.hud = createNavHud(hmUI, {
        onTopTap: () => this.toggleVib(),
        onBodyTap: () => this.syncFromPhone(true),
        initialTop: this.getTopMetaStr(),
        idleSub: 'Chạm đồng bộ'
      })

      this.state.clockTimer = setInterval(() => {
        if (this.hud) {
          this.hud.setProp('topMeta', this.hud.topMetaText, hmUI.prop.TEXT, this.getTopMetaStr())
        }
      }, 15000)

      this.renderHud()
      this.request({ method: 'START_LIVE_SYNC', params: {} })
        .then((res) => {
          if (!res) return
          if (typeof res.bridgeConnected === 'boolean') this.state.bridgeConnected = res.bridgeConnected
          if (typeof res.vibEnabled === 'boolean') this.state.vibEnabled = res.vibEnabled
          if (res.live) this.applyState(res.live)
          else this.renderHud()
        })
        .catch(() => {})
    },

    getTopMetaStr() {
      let clockStr = '--:--'
      try {
        const h = this.timeSensor.getHours()
        const m = this.timeSensor.getMinutes()
        clockStr = `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`
      } catch (e) {}
      try {
        if (this.batterySensor) {
          const pct = this.batterySensor.getCurrent()
          if (typeof pct === 'number' && !isNaN(pct)) {
            return `${clockStr} · ${Math.round(pct)}%`
          }
        }
      } catch (e) {}
      return clockStr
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

    buzzOttAlert(isCall) {
      if (!this.isVibActive() || !this.vibrator) return
      this.clearHapticTimer()
      if (isCall) {
        this.pulseOnce(VIBRATOR_SCENE_SHORT_STRONG)
        this.state.hapticTimer = setTimeout(() => {
          this.pulseOnce(VIBRATOR_SCENE_SHORT_STRONG)
          this.state.hapticTimer = setTimeout(() => {
            this.state.hapticTimer = null
            this.pulseOnce(VIBRATOR_SCENE_SHORT_STRONG)
          }, 300)
        }, 300)
      } else {
        this.pulseOnce(VIBRATOR_SCENE_SHORT_MIDDLE)
      }
    },

    normalizeThresholds(raw) {
      if (!Array.isArray(raw) || !raw.length) return [200, 50, 20]
      const out = []
      for (let i = 0; i < raw.length; i++) {
        const n = Number(raw[i])
        if (!isNaN(n) && n >= 10 && n <= 5000 && out.indexOf(n) === -1) {
          out.push(n)
        }
      }
      out.sort((a, b) => b - a)
      return out.length ? out : [200, 50, 20]
    },

    applyState(payload) {
      if (typeof payload.bridgeConnected === 'boolean') {
        this.state.bridgeConnected = payload.bridgeConnected
      }
      if (typeof payload.vibEnabled === 'boolean') {
        this.state.vibEnabled = payload.vibEnabled
      }
      this.state.live = payload

      const ott = payload.ottAlert
      if (ott && ott.id && ott.id !== this.state.lastOttAlertId) {
        this.state.lastOttAlertId = ott.id
        const prefix = ott.isCall ? 'Cuộc gọi ' : ''
        hmUI.showToast({ text: `${prefix}${ott.app || 'Tin nhắn'}: ${ott.sender || ''}` })
        this.buzzOttAlert(Boolean(ott.isCall))
      }

      const active = Boolean(payload.active)
      this.applyBrightPolicy(active)

      if (active) {
        const thresholds = this.normalizeThresholds(payload.alertThresholds)
        const meters =
          typeof payload.distNextMeters === 'number' && payload.distNextMeters > 0
            ? payload.distNextMeters
            : parseDistMeters(payload.distNext)
        const maneuver = payload.maneuver || 'straight'
        const cueSig = `${maneuver}|${payload.street || ''}`
        if (cueSig !== this.state.lastCueSig) {
          const maxThresh = thresholds[0] || 200
          this.state.turnMaxMeters = Math.max(maxThresh, Math.min(1000, meters || 500))
          this.state.triggeredThresholds = {}
          if (this.state.lastCueSig) {
            this.buzzPattern(maneuver, false)
          }
          this.state.lastCueSig = cueSig
        }
        if (meters !== null && meters > 0) {
          // Iterate smallest -> largest threshold so the most urgent newly crossed threshold wins
          const closestThresh = thresholds[thresholds.length - 1]
          for (let i = thresholds.length - 1; i >= 0; i--) {
            const t = thresholds[i]
            if (meters <= t && !this.state.triggeredThresholds[t]) {
              for (let j = i; j >= 0; j--) {
                this.state.triggeredThresholds[thresholds[j]] = true
              }
              if (t === closestThresh || t <= 30) {
                this.buzzPattern(maneuver, true)
              } else if (t <= 80) {
                this.buzzPattern(maneuver, false)
              } else if (this.isVibActive() && this.vibrator) {
                this.pulseOnce(VIBRATOR_SCENE_SHORT_LIGHT)
              }
              break
            }
          }
        }
      } else {
        this.clearHapticTimer()
        this.state.lastCueSig = ''
        this.state.triggeredThresholds = {}
      }

      this.renderHud()
    },

    renderHud() {
      if (this.hud) {
        renderNavHud(hmUI, this.hud, this.state, this.getTopMetaStr())
      }
    }
  })
)
