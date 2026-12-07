import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { push } from '@zos/router'
import { Time, Battery } from '@zos/sensor'
import { parseDistMeters, createNavHud, renderNavHud } from '../utils/nav-ui'

SecondaryWidget(
  BasePage({
    state: {
      live: null,
      bridgeConnected: false,
      turnMaxMeters: 500,
      lastCueSig: ''
    },

    onInit() {
      this.timeSensor = new Time()
      try {
        this.batterySensor = new Battery()
      } catch (e) {
        this.batterySensor = null
      }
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

      this.renderHud()
      this.startSync()
    },

    onResume() {
      this.startSync()
    },

    onPause() {
      this.request({ method: 'STOP_LIVE_SYNC', params: {} }).catch(() => {})
    },

    onDestroy() {
      this.request({ method: 'STOP_LIVE_SYNC', params: {} }).catch(() => {})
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
      this.request({ method: 'START_LIVE_SYNC', params: {} })
        .then((res) => {
          if (!res) return
          if (typeof res.bridgeConnected === 'boolean') this.state.bridgeConnected = res.bridgeConnected
          if (res.live) this.applyState(res.live)
          else this.renderHud()
        })
        .catch(() => {})
    },

    applyState(payload) {
      if (typeof payload.bridgeConnected === 'boolean') {
        this.state.bridgeConnected = payload.bridgeConnected
      }
      this.state.live = payload
      if (payload.active) {
        const meters = parseDistMeters(payload.distNext)
        const cueSig = `${payload.maneuver || 'straight'}|${payload.street || ''}`
        if (cueSig !== this.state.lastCueSig) {
          this.state.turnMaxMeters = Math.max(200, Math.min(1000, meters || 500))
          this.state.lastCueSig = cueSig
        }
      } else {
        this.state.lastCueSig = ''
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
