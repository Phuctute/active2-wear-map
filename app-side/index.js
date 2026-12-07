import { BaseSideService } from '@zeppos/zml/base-side'

const BRIDGE_URL = 'http://127.0.0.1:18421/state'
const BRIDGE_MAP_URL = 'http://127.0.0.1:18421/map.png'

function parseJsonBody(body) {
  if (typeof body === 'string') return JSON.parse(body)
  return body
}

function readBoolPref(settings, key, fallback = true) {
  const raw = settings.getItem(key)
  return raw === null || raw === undefined ? fallback : raw === true || raw === 'true'
}

AppSideService(
  BaseSideService({
    state: {
      pollTimer: null,
      pollIntervalMs: 2500,
      uiOpen: false,
      fetching: false,
      bridgeConnected: null,
      lastPushed: null,
      lastMapSeq: 0,
      lastMapSentAt: 0,
      mapSlot: 0,
      mapTransferring: false,
      mapResetTimer: null
    },

    onInit() {
      this.startPoller(false)
    },

    onRun() {
      this.startPoller(this.state.uiOpen)
    },

    onDestroy() {
      this.stopPoller()
    },

    isBridgeEnabled() {
      return readBoolPref(this.settings, 'bridge_enabled', true)
    },

    isVibEnabled() {
      return readBoolPref(this.settings, 'vib_enabled', true)
    },

    isMapEnabled() {
      return readBoolPref(this.settings, 'map_enabled', true)
    },

    isAutoWakeEnabled() {
      return readBoolPref(this.settings, 'auto_wake', true)
    },

    startPoller(fastUi = false) {
      this.state.uiOpen = Boolean(fastUi)
      if (!this.isBridgeEnabled()) return
      if (!this.state.uiOpen && !this.isAutoWakeEnabled()) {
        this.stopPoller()
        return
      }
      const wantedMs = this.state.uiOpen ? 700 : 2500
      if (this.state.pollTimer && this.state.pollIntervalMs === wantedMs) return
      if (this.state.pollTimer) {
        clearInterval(this.state.pollTimer)
      }
      this.state.pollIntervalMs = wantedMs
      this.state.pollTimer = setInterval(() => {
        this.pollBridge()
      }, wantedMs)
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
        hasLocation: Boolean(data && data.hasLocation),
        mapSeq: (data && data.mapSeq) || 0,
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

    clearMapTransferLock() {
      if (this.state.mapResetTimer) {
        clearTimeout(this.state.mapResetTimer)
        this.state.mapResetTimer = null
      }
      this.state.mapTransferring = false
    },

    pushMapImage(seq) {
      if (this.state.mapTransferring || !this.state.uiOpen || !this.isMapEnabled()) return
      this.state.mapTransferring = true
      if (this.state.mapResetTimer) clearTimeout(this.state.mapResetTimer)
      // Safety unlock if Zepp fileTransfer stalls on BLE disconnect
      this.state.mapResetTimer = setTimeout(() => {
        this.state.mapTransferring = false
        this.state.mapResetTimer = null
      }, 11000)

      const slot = this.state.mapSlot
      const rawName = `map_raw_${slot}.png`
      const outPath = `data://download/map_${slot}.png`
      const url = `${BRIDGE_MAP_URL}?seq=${seq}`
      try {
        const dlTask = this.download(url, { filePath: rawName, timeout: 8000 })
        dlTask.onSuccess = async () => {
          try {
            await this.convert({
              filePath: `data://download/${rawName}`,
              targetFilePath: outPath
            })
            const xfer = this.sendFile(outPath, { type: 'image', seq })
            xfer.on('change', (ev) => {
              const st = ev && ev.data && ev.data.readyState
              if (st === 'transferred' || st === 'error' || st === 'canceled') {
                if (st === 'transferred') {
                  this.state.lastMapSeq = seq
                  this.state.lastMapSentAt = Date.now()
                  this.state.mapSlot = 1 - slot
                }
                this.clearMapTransferLock()
              }
            })
          } catch (e) {
            this.clearMapTransferLock()
          }
        }
        dlTask.onFail = () => {
          this.clearMapTransferLock()
        }
      } catch (e) {
        this.clearMapTransferLock()
      }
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
          this.settings.setItem('bridge_status', 'Đã kết nối WearMap Bridge (127.0.0.1:18421)')
        }

        const payload = this.buildPayload(data)
        if (this.hasChanged(payload)) {
          this.state.lastPushed = payload
          this.call({
            method: 'NAV_UPDATE',
            params: payload
          })
        }

        if (
          this.state.uiOpen &&
          this.isMapEnabled() &&
          payload.active &&
          payload.hasLocation &&
          payload.mapSeq > 0 &&
          payload.mapSeq !== this.state.lastMapSeq &&
          Date.now() - this.state.lastMapSentAt >= 2600
        ) {
          this.pushMapImage(payload.mapSeq)
        }
      } catch (e) {
        if (this.state.bridgeConnected !== false) {
          this.state.bridgeConnected = false
          this.settings.setItem(
            'bridge_status',
            'Chưa thấy WearMap Bridge (127.0.0.1:18421). Mở Google Maps hoặc WearMap trên Android.'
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
      if (change.key === 'bridge_enabled' || change.key === 'auto_wake') {
        if (this.isBridgeEnabled()) {
          this.startPoller(this.state.uiOpen)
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
        // Reset lastMapSeq whenever watch UI opens so the current map tile always pushes cleanly
        this.state.lastMapSeq = 0
        this.state.lastMapSentAt = 0
        this.startPoller(true)
        res(null, {
          ok: true,
          live: this.state.lastPushed,
          bridgeConnected: this.state.bridgeConnected === true,
          vibEnabled: this.isVibEnabled()
        })
        return
      }
      if (method === 'STOP_LIVE_SYNC') {
        this.state.uiOpen = false
        if (this.isAutoWakeEnabled() && this.isBridgeEnabled()) {
          this.startPoller(false)
        } else {
          this.stopPoller()
        }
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
      if (method === 'REQUEST_MAP_NOW') {
        if (this.state.lastPushed && this.state.lastPushed.active && this.state.lastPushed.mapSeq > 0) {
          this.pushMapImage(this.state.lastPushed.mapSeq)
        }
        res(null, { ok: true })
        return
      }
      res(null, { error: 'UNKNOWN_METHOD' })
    }
  })
)
