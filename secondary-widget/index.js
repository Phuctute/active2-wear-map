import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { push } from '@zos/router'
import { localStorage } from '@zos/storage'
import { rmSync, statSync } from '@zos/fs'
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
  setHudMode,
  setHudMapSrc,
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
      clockTimer: null,
      prevMapPath: ''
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
      let savedMode = 'map'
      try {
        const m = localStorage.getItem('wearmap_mode')
        if (m === 'hud' || m === 'map') savedMode = m
      } catch (e) {}

      this.hud = createNavHud(hmUI, {
        onBodyTap: () => {
          try {
            push({ url: 'page/index' })
          } catch (e) {}
        },
        onModeToggle: () => this.toggleMode(),
        initialTop: this.getTopMetaStr(),
        idleSub: 'Chạm mở',
        initialMode: savedMode
      })

      this.startClockTimer()
      this.renderHud()
      const sharedPath = this.globalData && this.globalData.lastMapFilePath
      if (sharedPath) {
        try {
          if (statSync({ path: sharedPath })) {
            this.state.prevMapPath = sharedPath
            setHudMapSrc(hmUI, this.hud, sharedPath)
          }
        } catch (e) {}
      }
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
          this.hud.setProp('mapTopMeta', this.hud.mapTopText, hmUI.prop.TEXT, this.getTopMetaStr())
        }
      }, 15000)
    },

    stopClockTimer() {
      if (this.state.clockTimer) {
        clearInterval(this.state.clockTimer)
        this.state.clockTimer = null
      }
    },

    toggleMode() {
      if (!this.hud) return
      const nextMode = this.hud.mode === 'map' ? 'hud' : 'map'
      setHudMode(hmUI, this.hud, nextMode)
      try {
        localStorage.setItem('wearmap_mode', nextMode)
      } catch (e) {}
      if (nextMode === 'map' && !this.hud.hasMapSrc && this.state.live && this.state.live.active) {
        this.request({ method: 'REQUEST_MAP_NOW', params: {} }).catch(() => {})
      }
    },

    onReceivedFile(file) {
      if (!file) return
      file.on('change', (ev) => {
        if (ev && ev.data && ev.data.readyState === 'transferred') {
          const params = file.params || {}
          if (params.type === 'image' && file.filePath && this.hud) {
            const oldPath = this.state.prevMapPath
            this.state.prevMapPath = file.filePath
            if (this.globalData) this.globalData.lastMapFilePath = file.filePath
            setHudMapSrc(hmUI, this.hud, file.filePath)
            if (oldPath && oldPath !== file.filePath) {
              try { rmSync({ path: oldPath }) } catch (e) {}
            }
          }
        }
      })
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
          if (this.hud && this.hud.mode === 'map' && res.live && res.live.active) {
            this.request({ method: 'REQUEST_MAP_NOW', params: {} }).catch(() => {})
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
