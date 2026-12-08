import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { push } from '@zos/router'
import {
  Time,
  Battery,
  Vibrator,
  VIBRATOR_SCENE_SHORT_LIGHT,
  VIBRATOR_SCENE_SHORT_MIDDLE,
  VIBRATOR_SCENE_SHORT_STRONG
} from '@zos/sensor'
import {
  createNavHud,
  renderNavHud,
  createCueState,
  evaluateNavCues,
  createHapticPlayer
} from '../utils/nav-ui'

SecondaryWidget(
  BasePage({
    state: {
      live: null,
      bridgeConnected: false,
      vibEnabled: true,
      turnMaxMeters: 500,
      cueState: null,
      clockTimer: null
    },

    onInit() {
      this.timeSensor = new Time()
      try {
        this.batterySensor = new Battery()
      } catch (e) {
        this.batterySensor = null
      }
      let vibrator = null
      try {
        vibrator = new Vibrator()
      } catch (e) {}
      this.haptics = createHapticPlayer(vibrator, {
        light: VIBRATOR_SCENE_SHORT_LIGHT,
        middle: VIBRATOR_SCENE_SHORT_MIDDLE,
        strong: VIBRATOR_SCENE_SHORT_STRONG
      })
      this.state.cueState = createCueState()
    },

    build() {
      this.hud = createNavHud(hmUI, {
        onBodyTap: () => {
          try {
            push({ url: 'page/index' })
          } catch (e) {}
        },
        initialTop: this.getTopMetaStr(),
        idleSub: 'Chạm mở'
      })

      this.startClockTimer()
      this.renderHud()
      this.startSync()
    },

    onResume() {
      this.startClockTimer()
      this.startSync()
    },

    onPause() {
      this.stopClockTimer()
      if (this.haptics) this.haptics.clear()
      this.request({ method: 'STOP_LIVE_SYNC', params: { owner: 'widget' } }).catch(() => {})
    },

    onDestroy() {
      this.stopClockTimer()
      if (this.haptics) this.haptics.destroy()
      this.request({ method: 'STOP_LIVE_SYNC', params: { owner: 'widget' } }).catch(() => {})
    },

    startClockTimer() {
      if (this.state.clockTimer) return
      this.state.clockTimer = setInterval(() => {
        if (this.hud) {
          this.hud.setProp('topMeta', this.hud.topMetaText, hmUI.prop.TEXT, this.getTopMetaStr())
        }
      }, 15000)
    },

    stopClockTimer() {
      if (this.state.clockTimer) {
        clearInterval(this.state.clockTimer)
        this.state.clockTimer = null
      }
    },

    onCall(req) {
      if (req && req.method === 'NAV_UPDATE' && req.params) {
        this.applyState(req.params)
      }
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

    startSync() {
      this.request({ method: 'START_LIVE_SYNC', params: { owner: 'widget' } })
        .then((res) => {
          if (!res) return
          if (typeof res.bridgeConnected === 'boolean') this.state.bridgeConnected = res.bridgeConnected
          if (typeof res.vibEnabled === 'boolean') this.state.vibEnabled = res.vibEnabled
          if (res.live) this.applyState(res.live)
          else this.renderHud()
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

      const cues = evaluateNavCues(this.state.cueState, payload)
      this.state.turnMaxMeters = this.state.cueState.turnMaxMeters

      if (cues.ottToast) {
        hmUI.showToast({ text: cues.ottToast })
        if (this.state.vibEnabled && this.haptics) this.haptics.playOtt(cues.ottIsCall)
      }
      if (this.state.vibEnabled && this.haptics && cues.buzzMode) {
        if (cues.buzzMode === 'turn_urgent') this.haptics.playTurn(cues.maneuver, true)
        else if (cues.buzzMode === 'turn_normal') this.haptics.playTurn(cues.maneuver, false)
        else if (cues.buzzMode === 'light') this.haptics.playLight()
      } else if (!payload.active && this.haptics) {
        this.haptics.clear()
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
