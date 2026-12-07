import { BaseSideService } from '@zeppos/zml/base-side'

const BRIDGE_URL = 'http://127.0.0.1:18421/state'

function parseJsonBody(body) {
  if (typeof body === 'string') return JSON.parse(body)
  return body
}

AppSideService(
  BaseSideService({
    state: {
      pollTimer: null,
      fetching: false,
      bridgeConnected: null,
      lastPushed: null
    },

    onInit() {
      this.startPoller()
    },

    onRun() {
      this.startPoller()
    },

    onDestroy() {
      this.stopPoller()
    },

    isBridgeEnabled() {
      const raw = this.settings.getItem('bridge_enabled')
      return raw === null || raw === undefined ? true : raw === true || raw === 'true'
    },

    isVibEnabled() {
      const raw = this.settings.getItem('vib_enabled')
      return raw === null || raw === undefined ? true : raw === true || raw === 'true'
    },

    startPoller() {
      if (this.state.pollTimer || !this.isBridgeEnabled()) return
      this.state.pollTimer = setInterval(() => {
        this.pollBridge()
      }, 700)
      this.pollBridge()
    },

    stopPoller() {
      if (this.state.pollTimer) {
        clearInterval(this.state.pollTimer)
        this.state.pollTimer = null
      }
    },

    buildPayload(data) {
      const vibPref = this.isVibEnabled()
      const thresholds =
        data && Array.isArray(data.alertThresholds) && data.alertThresholds.length
          ? data.alertThresholds
          : [200, 50, 20]
      return {
        active: Boolean(data && data.active),
        source: (data && data.source) || '',
        distNext: (data && data.distNext) || '',
        distNextMeters: data && typeof data.distNextMeters === 'number' ? data.distNextMeters : null,
        street: (data && data.street) || '',
        maneuver: (data && data.maneuver) || 'straight',
        eta: (data && data.eta) || '',
        remDist: (data && data.remDist) || '',
        arrival: (data && data.arrival) || '',
        speedKmh: Math.round(((data && data.speed) || 0) * 3.6),
        alertThresholds: thresholds,
        ottAlert: data && data.ottAlert && data.ottAlert.id ? data.ottAlert : null,
        bridgeConnected: this.state.bridgeConnected === true,
        vibEnabled: data && typeof data.vibEnabled === 'boolean' ? data.vibEnabled && vibPref : vibPref
      }
    },

    hasChanged(next) {
      const prev = this.state.lastPushed
      if (!prev) return true
      const prevSpd = prev.speedKmh || 0
      const nextSpd = next.speedKmh || 0
      const spdChanged =
        Math.abs(nextSpd - prevSpd) >= 2 || (prevSpd === 0) !== (nextSpd === 0)
      const prevOttId = prev.ottAlert ? prev.ottAlert.id : ''
      const nextOttId = next.ottAlert ? next.ottAlert.id : ''
      return (
        next.active !== prev.active ||
        next.source !== prev.source ||
        next.distNext !== prev.distNext ||
        next.street !== prev.street ||
        next.maneuver !== prev.maneuver ||
        next.eta !== prev.eta ||
        next.remDist !== prev.remDist ||
        next.arrival !== prev.arrival ||
        next.bridgeConnected !== prev.bridgeConnected ||
        next.vibEnabled !== prev.vibEnabled ||
        prevOttId !== nextOttId ||
        JSON.stringify(next.alertThresholds) !== JSON.stringify(prev.alertThresholds) ||
        spdChanged
      )
    },

    async pollBridge() {
      if (this.state.fetching || !this.isBridgeEnabled()) return
      this.state.fetching = true
      try {
        const res = await this.fetch({
          url: BRIDGE_URL,
          method: 'GET',
          timeout: 600
        })
        const data = parseJsonBody(res.body)
        if (!data || typeof data !== 'object') return

        if (this.state.bridgeConnected !== true) {
          this.state.bridgeConnected = true
          this.settings.setItem('bridge_status', 'Đã kết nối WristNav / WearMap Bridge (127.0.0.1:18421)')
        }

        const payload = this.buildPayload(data)
        if (this.hasChanged(payload)) {
          this.state.lastPushed = payload
          this.call({
            method: 'NAV_UPDATE',
            params: payload
          })
        }
      } catch (e) {
        if (this.state.bridgeConnected !== false) {
          this.state.bridgeConnected = false
          this.settings.setItem(
            'bridge_status',
            'Chưa thấy WristNav / WearMap Bridge (127.0.0.1:18421). Mở app WristNav trên Android.'
          )
          const offlinePayload = this.buildPayload(null)
          this.state.lastPushed = offlinePayload
          this.call({
            method: 'NAV_UPDATE',
            params: offlinePayload
          })
        }
      } finally {
        this.state.fetching = false
      }
    },

    onSettingsChange(change) {
      if (!change || !change.key) return
      if (change.key === 'bridge_enabled') {
        if (this.isBridgeEnabled()) {
          this.startPoller()
        } else {
          this.stopPoller()
        }
      } else if (change.key === 'vib_enabled' && this.state.lastPushed) {
        const next = { ...this.state.lastPushed, vibEnabled: this.isVibEnabled() }
        this.state.lastPushed = next
        this.call({ method: 'NAV_UPDATE', params: next })
      }
    },

    async onRequest(req, res) {
      const { method } = req || {}
      if (method === 'START_LIVE_SYNC') {
        this.startPoller()
        res(null, {
          ok: true,
          live: this.state.lastPushed,
          bridgeConnected: this.state.bridgeConnected === true,
          vibEnabled: this.isVibEnabled()
        })
        return
      }
      if (method === 'STOP_LIVE_SYNC') {
        this.stopPoller()
        res(null, { ok: true })
        return
      }
      if (method === 'GET_NAV_STATE') {
        if (!this.state.fetching) {
          await this.pollBridge()
        }
        res(null, {
          live: this.state.lastPushed,
          bridgeConnected: this.state.bridgeConnected === true,
          vibEnabled: this.isVibEnabled()
        })
        return
      }
      res(null, { error: 'UNKNOWN_METHOD' })
    }
  })
)
