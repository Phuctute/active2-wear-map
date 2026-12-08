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
import { localStorage } from '@zos/storage'
import { rmSync, statSync } from '@zos/fs'
import { queryPermission, requestPermission } from '@zos/app'
import { start as startAppService, getAllAppServices } from '@zos/app-service'
import { getAllNotifications, cancel as cancelNotification } from '@zos/notification'
import {
  createNavHud,
  renderNavHud,
  setHudMode,
  setHudMapSrc,
  createCueState,
  evaluateNavCues,
  createHapticPlayer
} from '../utils/nav-ui'

const BRIGHT_MS = 300000
const SERVICE_FILE = 'app-service/index'

function formatTopMeta(timeSensor, batterySensor) {
  let clockStr = '--:--'
  try {
    const h = timeSensor.getHours()
    const m = timeSensor.getMinutes()
    clockStr = `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`
  } catch (e) {}
  try {
    if (batterySensor) {
      const pct = batterySensor.getCurrent()
      if (typeof pct === 'number' && !isNaN(pct)) {
        return `${clockStr} · ${Math.round(pct)}%`
      }
    }
  } catch (e) {}
  return clockStr
}

Page(
  BasePage({
    state: {
      live: null,
      bridgeConnected: false,
      vibEnabled: true,
      vibLocalOverride: null,
      brightActive: false,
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
      this.gestureCallback = (ev) => {
        if (ev === GESTURE_RIGHT) return false
        return false
      }
      try {
        localStorage.setItem('wearmap_ui_open', '1')
      } catch (e) {}
      this.clearWatchNotifications()
      this.ensureStandbyService()
    },

    build() {
      onGesture({ callback: this.gestureCallback })

      let savedMode = 'map'
      try {
        const m = localStorage.getItem('wearmap_mode')
        if (m === 'hud' || m === 'map') savedMode = m
      } catch (e) {}

      this.hud = createNavHud(hmUI, {
        onTopTap: () => this.toggleVib(),
        onBodyTap: () => this.syncFromPhone(true),
        onModeToggle: () => this.toggleMode(),
        initialTop: this.getTopMetaStr(),
        idleSub: 'Chạm đồng bộ',
        initialMode: savedMode
      })

      this.state.clockTimer = setInterval(() => {
        if (this.hud) {
          this.hud.setProp('topMeta', this.hud.topMetaText, hmUI.prop.TEXT, this.getTopMetaStr())
          this.hud.setProp('mapTopMeta', this.hud.mapTopText, hmUI.prop.TEXT, this.getTopMetaStr())
        }
      }, 15000)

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
      this.request({ method: 'START_LIVE_SYNC', params: { owner: 'page' } })
        .then((res) => {
          if (!res) return
          if (typeof res.bridgeConnected === 'boolean') this.state.bridgeConnected = res.bridgeConnected
          if (typeof res.vibEnabled === 'boolean') this.state.vibEnabled = res.vibEnabled
          if (res.live) this.applyState(res.live)
          else this.renderHud()
          if (this.hud.mode === 'map' && res.live && res.live.active) {
            this.request({ method: 'REQUEST_MAP_NOW', params: {} }).catch(() => {})
          }
        })
        .catch(() => {})
    },

    onResume() {
      try {
        localStorage.setItem('wearmap_ui_open', '1')
      } catch (e) {}
      this.clearWatchNotifications()
    },

    onDestroy() {
      if (this.haptics) this.haptics.destroy()
      if (this.state.clockTimer) {
        clearInterval(this.state.clockTimer)
        this.state.clockTimer = null
      }
      this.request({ method: 'STOP_LIVE_SYNC', params: { owner: 'page' } }).catch(() => {})
      try {
        offGesture()
      } catch (e) {}
      try {
        resetPageBrightTime()
      } catch (e) {}
      try {
        localStorage.setItem('wearmap_ui_open', '0')
      } catch (e) {}
      this.ensureStandbyService()
    },

    clearWatchNotifications() {
      try {
        const ids = getAllNotifications()
        if (ids && ids.length) cancelNotification(ids)
      } catch (e) {}
    },

    ensureStandbyService() {
      try {
        const running = getAllAppServices()
        if (running && running.indexOf(SERVICE_FILE) !== -1) return
        const perms = ['device:os.bg_service', 'device:os.notification']
        const st = queryPermission({ permissions: perms })
        const needReq = !st || st[0] !== 2 || st[1] !== 2
        if (needReq) {
          requestPermission({
            permissions: perms,
            callback: (res) => {
              if (res && res[0] === 2) {
                try {
                  startAppService({ file: SERVICE_FILE, reload: true, complete_func: () => {} })
                } catch (e) {}
              }
            }
          })
        } else {
          startAppService({ file: SERVICE_FILE, reload: true, complete_func: () => {} })
        }
      } catch (e) {}
    },

    getTopMetaStr() {
      return formatTopMeta(this.timeSensor, this.batterySensor)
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
      if (!req || !req.method) return
      if (req.method === 'NAV_UPDATE' && req.params) {
        this.applyState(req.params)
      }
    },

    syncFromPhone(showToastOnTap = false) {
      this.request({ method: 'GET_NAV_STATE', params: {} })
        .then((res) => {
          if (!res) return
          if (typeof res.bridgeConnected === 'boolean') this.state.bridgeConnected = res.bridgeConnected
          if (typeof res.vibEnabled === 'boolean') this.state.vibEnabled = res.vibEnabled
          if (res.live) this.applyState(res.live)
          else this.renderHud()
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

      const cues = evaluateNavCues(this.state.cueState, payload)
      this.state.turnMaxMeters = this.state.cueState.turnMaxMeters

      if (cues.ottToast) {
        hmUI.showToast({ text: cues.ottToast })
        if (this.isVibActive() && this.haptics) this.haptics.playOtt(cues.ottIsCall)
      }
      if (this.isVibActive() && this.haptics && cues.buzzMode) {
        if (cues.buzzMode === 'turn_urgent') this.haptics.playTurn(cues.maneuver, true)
        else if (cues.buzzMode === 'turn_normal') this.haptics.playTurn(cues.maneuver, false)
        else if (cues.buzzMode === 'light') this.haptics.playLight()
      } else if (!active && this.haptics) {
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
