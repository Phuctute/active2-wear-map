import { BaseSideService } from '@zeppos/zml/base-side'
import { formatDist, formatEta, haversineMeters, latLonToPixel, pixelToLatLon } from '../utils/geo'

const BRIDGE_BASE = 'http://127.0.0.1:18421'
const BRIDGE_URL = `${BRIDGE_BASE}/state`
const DEFAULT_CENTER = { lat: 21.0285, lon: 105.8542, name: 'Ha Noi' }
const MAX_POLYLINE_POINTS = 140
const MAX_STEPS = 40

const GMAPS_DARK_STYLE = encodeURIComponent(
  's.t:0|s.e:g|p.c:#ff151c26,s.t:81|s.e:g|p.c:#ff1d2633,s.t:0|s.e:l.t.f|p.c:#ffe2e8f0,s.t:0|s.e:l.t.s|p.c:#ff0f141c,s.t:3|s.e:g|p.c:#ff2f3b4d,s.t:3|s.e:g.s|p.c:#ff181e28,s.t:33|s.e:g|p.c:#ff3f4f66,s.t:49|s.e:g|p.c:#ff4f627d,s.t:6|s.e:g|p.c:#ff102238,s.t:40|s.e:g|p.c:#ff15443a'
)

const TILE_SERVERS = {
  dark: (z, x, y) =>
    `https://mt${(x + y) & 3}.google.com/vt/lyrs=m&hl=vi&x=${x}&y=${y}&z=${z}&apistyle=${GMAPS_DARK_STYLE}`,
  voyager: (z, x, y) =>
    `https://mt${(x + y) & 3}.google.com/vt/lyrs=m,traffic&hl=vi&x=${x}&y=${y}&z=${z}`,
  osm: (z, x, y) =>
    `https://mt${(x + y) & 3}.google.com/vt/lyrs=y&hl=vi&x=${x}&y=${y}&z=${z}`
}

const OSRM_PROFILES = {
  driving: {
    base: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    fallback: 'https://router.project-osrm.org/route/v1/driving'
  },
  walking: {
    base: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot',
    fallback: 'https://router.project-osrm.org/route/v1/foot'
  },
  cycling: {
    base: 'https://routing.openstreetmap.de/routed-bike/route/v1/bike',
    fallback: 'https://router.project-osrm.org/route/v1/bike'
  }
}

function parseJsonBody(body) {
  if (typeof body === 'string') return JSON.parse(body)
  return body
}

function parseCoords(text) {
  if (!text) return null
  const patterns = [
    /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /geo:(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/i,
    /[?&](?:q|ll)=(-?\d{1,3}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i,
    /(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/
  ]
  for (const re of patterns) {
    const m = text.match(re)
    if (m) {
      const lat = parseFloat(m[1])
      const lon = parseFloat(m[2])
      if (lat >= -85 && lat <= 85 && lon >= -180 && lon <= 180) {
        return { lat, lon }
      }
    }
  }
  return null
}

function simplifyPoints(coords, maxCount) {
  if (!Array.isArray(coords) || coords.length <= maxCount) {
    return (coords || []).map(([lon, lat]) => [
      Math.round(lat * 1e5) / 1e5,
      Math.round(lon * 1e5) / 1e5
    ])
  }
  const step = (coords.length - 1) / (maxCount - 1)
  const out = []
  for (let i = 0; i < maxCount; i++) {
    const idx = i === maxCount - 1 ? coords.length - 1 : Math.round(i * step)
    const [lon, lat] = coords[idx]
    out.push([Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5])
  }
  return out
}

AppSideService(
  BaseSideService({
    state: {
      watchGps: null,
      latestNav: null,
      frameSending: false,
      pendingFrameReq: null,
      frameSlot: 0,
      pollTimer: null,
      bridgeFetching: false,
      bridgeConnected: null,
      lastPushedBridge: null,
      lastSharedTs: 0,
      lastAutoDest: ''
    },

    onInit() {
      const savedNav = this.settings.getItem('latest_nav_json')
      if (savedNav) {
        try {
          this.state.latestNav = JSON.parse(savedNav)
        } catch (e) {}
      }
      const savedGps = this.settings.getItem('watch_gps_json')
      if (savedGps) {
        try {
          this.state.watchGps = JSON.parse(savedGps)
        } catch (e) {}
      }
      if (!this.settings.getItem('map_style')) {
        this.settings.setItem('map_style', 'dark')
      }
      this.startBridgePoller()
    },

    onRun() {
      this.startBridgePoller()
    },

    onDestroy() {
      this.stopBridgePoller()
    },

    isBridgeEnabled() {
      const raw = this.settings.getItem('bridge_enabled')
      return raw === null || raw === undefined ? true : raw === true || raw === 'true'
    },

    startBridgePoller() {
      if (this.state.pollTimer || !this.isBridgeEnabled()) return
      this.state.pollTimer = setInterval(() => {
        this.pollBridge()
      }, 1200)
      this.pollBridge()
    },

    stopBridgePoller() {
      if (this.state.pollTimer) {
        clearInterval(this.state.pollTimer)
        this.state.pollTimer = null
      }
    },

    async pollBridge() {
      if (this.state.bridgeFetching || !this.isBridgeEnabled()) return
      this.state.bridgeFetching = true
      try {
        const res = await this.fetch({
          url: BRIDGE_URL,
          method: 'GET',
          timeout: 1500
        })
        const data = parseJsonBody(res.body)
        if (!data || typeof data !== 'object') return

        if (this.state.bridgeConnected !== true) {
          this.state.bridgeConnected = true
          this.settings.setItem('bridge_status', 'Đã kết nối WearMap Bridge (Retina Maps Live)')
          if (this.state.latestNav && Array.isArray(this.state.latestNav.points)) {
            this.syncRouteToBridge(this.state.latestNav)
          }
        }

        if (typeof data.lat === 'number' && typeof data.lon === 'number' && (data.lat !== 0 || data.lon !== 0)) {
          this.state.watchGps = { lat: data.lat, lon: data.lon }
        }

        if (data.sharedDest && data.sharedTs && data.sharedTs > this.state.lastSharedTs) {
          this.state.lastSharedTs = data.sharedTs
          this.handleBridgeRoute(data.sharedDest, data)
        } else if (
          data.active &&
          !this.state.latestNav &&
          data.destQuery &&
          data.destQuery !== this.state.lastAutoDest
        ) {
          this.state.lastAutoDest = data.destQuery
          this.handleBridgeRoute(data.destQuery, data)
        }

        if (this.shouldPushBridgeUpdate(data)) {
          if (!data.active && this.state.lastPushedBridge && this.state.lastPushedBridge.active) {
            this.state.lastAutoDest = ''
          }
          this.state.lastPushedBridge = {
            active: !!data.active,
            lat: data.lat || 0,
            lon: data.lon || 0,
            bearing: data.bearing || 0,
            distNext: data.distNext || '',
            street: data.street || '',
            maneuver: data.maneuver || 'straight',
            eta: data.eta || '',
            remDist: data.remDist || '',
            arrival: data.arrival || ''
          }
          this.call({
            method: 'LIVE_UPDATE',
            params: this.state.lastPushedBridge
          })
        }
      } catch (e) {
        if (this.state.bridgeConnected !== false) {
          this.state.bridgeConnected = false
          this.settings.setItem('bridge_status', 'Chưa thấy WearMap Bridge (127.0.0.1:18421). Mở app WearMap Bridge trên Android.')
        }
      } finally {
        this.state.bridgeFetching = false
      }
    },

    shouldPushBridgeUpdate(next) {
      const prev = this.state.lastPushedBridge
      if (!prev) return true
      if (!!next.active !== prev.active) return true
      if (
        (next.distNext || '') !== prev.distNext ||
        (next.street || '') !== prev.street ||
        (next.maneuver || 'straight') !== prev.maneuver ||
        (next.eta || '') !== prev.eta ||
        (next.remDist || '') !== prev.remDist ||
        (next.arrival || '') !== prev.arrival
      ) {
        return true
      }
      if (typeof next.lat === 'number' && typeof next.lon === 'number' && (next.lat !== 0 || next.lon !== 0)) {
        if (prev.lat === 0 && prev.lon === 0) return true
        const moved = haversineMeters(prev.lat, prev.lon, next.lat, next.lon)
        if (moved >= 4) return true
      }
      const dBearing = Math.abs(((next.bearing || 0) - prev.bearing + 540) % 360 - 180)
      return dBearing >= 12
    },

    async syncRouteToBridge(nav) {
      try {
        const body = nav && Array.isArray(nav.points) && nav.points.length >= 2
          ? { points: nav.points, destLat: nav.destLat, destLon: nav.destLon }
          : { points: [] }
        await this.fetch({
          url: `${BRIDGE_BASE}/route`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          timeout: 2000
        })
      } catch (e) {}
    },

    async handleBridgeRoute(destText, bridgeData) {
      try {
        const hasBridgeGps =
          bridgeData &&
          typeof bridgeData.lat === 'number' &&
          typeof bridgeData.lon === 'number' &&
          (bridgeData.lat !== 0 || bridgeData.lon !== 0)
        const originLoc = hasBridgeGps
          ? { lat: bridgeData.lat, lon: bridgeData.lon, name: 'GPS' }
          : this.state.watchGps || DEFAULT_CENTER
        const destLoc = await this.resolveInputLocation(destText, originLoc)
        const isDirectCoordOrUrl = /^https?:\/\//i.test(destText) || Boolean(parseCoords(destText))
        if (!isDirectCoordOrUrl && haversineMeters(originLoc.lat, originLoc.lon, destLoc.lat, destLoc.lon) > 300000) {
          return
        }

        const mode = this.settings.getItem('nav_mode') || 'driving'
        const style = this.settings.getItem('map_style') || 'dark'
        const nav = await this.fetchOsrmRoute(originLoc, destLoc, mode)
        this.state.latestNav = nav
        this.settings.setItem('latest_nav_json', JSON.stringify(nav))
        this.settings.setItem('dest_coords_json', JSON.stringify(destLoc))
        this.settings.setItem('route_summary', `${destLoc.name} • ${formatDist(nav.distance)} (${formatEta(nav.duration)})`)
        this.settings.setItem('nav_status', `Đã đồng bộ tuyến đường từ Google Maps: ${destLoc.name}`)
        await this.syncRouteToBridge(nav)
        this.call({
          method: 'ROUTE_UPDATE',
          params: { nav, style }
        })
      } catch (e) {}
    },

    async onSettingsChange(change) {
      if (!change || !change.key) return
      if (change.key === 'nav_trigger' && change.newValue) {
        try {
          const payload = JSON.parse(change.newValue)
          await this.handleStartNavigation(payload)
        } catch (e) {
          this.settings.setItem('nav_status', `Lỗi xử lý yêu cầu: ${e.message || e}`)
        }
      } else if (change.key === 'nav_clear' && change.newValue) {
        this.state.latestNav = null
        this.state.lastAutoDest = ''
        this.settings.setItem('latest_nav_json', '')
        this.syncRouteToBridge(null)
        this.call({ method: 'ROUTE_CLEAR', params: {} })
      } else if (change.key === 'map_style' && change.newValue) {
        this.call({ method: 'STYLE_UPDATE', params: { style: change.newValue } })
      } else if (change.key === 'bridge_enabled') {
        if (this.isBridgeEnabled()) {
          this.startBridgePoller()
        } else {
          this.stopBridgePoller()
        }
      }
    },

    async resolveInputLocation(inputText, nearLoc = null) {
      const direct = parseCoords(inputText)
      if (direct) {
        return { lat: direct.lat, lon: direct.lon, name: `${direct.lat.toFixed(4)}, ${direct.lon.toFixed(4)}` }
      }

      if (/^https?:\/\//i.test(inputText)) {
        try {
          const pageRes = await this.fetch({
            url: inputText,
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0' },
            timeout: 10000
          })
          const bodyStr = typeof pageRes.body === 'string' ? pageRes.body : JSON.stringify(pageRes.body || '')
          const fromBody = parseCoords(bodyStr)
          if (fromBody) {
            return { lat: fromBody.lat, lon: fromBody.lon, name: 'Điểm đến' }
          }
        } catch (e) {}
      }

      const bias =
        nearLoc && typeof nearLoc.lat === 'number' && typeof nearLoc.lon === 'number' && (nearLoc.lat !== 0 || nearLoc.lon !== 0)
          ? nearLoc
          : this.state.watchGps

      if (bias) {
        const boundedUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=1&bounded=1&viewbox=${bias.lon - 1.0},${bias.lat + 1.0},${bias.lon + 1.0},${bias.lat - 1.0}&q=${encodeURIComponent(inputText)}`
        try {
          const bRes = await this.fetch({
            url: boundedUrl,
            method: 'GET',
            headers: { 'User-Agent': 'Active2WearMap/3.3' },
            timeout: 12000
          })
          const bItems = parseJsonBody(bRes.body)
          if (Array.isArray(bItems) && bItems.length > 0) {
            const top = bItems[0]
            return {
              lat: parseFloat(top.lat),
              lon: parseFloat(top.lon),
              name: (top.display_name || inputText).split(',')[0].trim()
            }
          }
        } catch (e) {}
      }

      const photonBias = bias ? `&lat=${bias.lat}&lon=${bias.lon}` : ''
      const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(inputText)}&limit=1${photonBias}`
      try {
        const pRes = await this.fetch({
          url: photonUrl,
          method: 'GET',
          headers: { 'User-Agent': 'Active2WearMap/3.3' },
          timeout: 12000
        })
        const pData = parseJsonBody(pRes.body)
        const feat = pData && Array.isArray(pData.features) ? pData.features[0] : null
        if (feat && feat.geometry && Array.isArray(feat.geometry.coordinates)) {
          const [lon, lat] = feat.geometry.coordinates
          return {
            lat: parseFloat(lat),
            lon: parseFloat(lon),
            name: (feat.properties && feat.properties.name) || inputText
          }
        }
      } catch (e) {}

      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(inputText)}`
      const res = await this.fetch({
        url,
        method: 'GET',
        headers: { 'User-Agent': 'Active2WearMap/3.3' },
        timeout: 12000
      })
      const items = parseJsonBody(res.body)
      if (Array.isArray(items) && items.length > 0) {
        const top = items[0]
        return {
          lat: parseFloat(top.lat),
          lon: parseFloat(top.lon),
          name: (top.display_name || inputText).split(',')[0].trim()
        }
      }

      throw new Error(`Không tìm thấy địa điểm "${inputText}"`)
    },

    async fetchOsrmRoute(origin, dest, mode) {
      const profile = OSRM_PROFILES[mode] || OSRM_PROFILES.driving
      const query = `/${origin.lon},${origin.lat};${dest.lon},${dest.lat}?overview=full&geometries=geojson&steps=true`
      let data = null

      for (const base of [profile.base, profile.fallback]) {
        try {
          const res = await this.fetch({
            url: `${base}${query}`,
            method: 'GET',
            timeout: 15000
          })
          const parsed = parseJsonBody(res.body)
          if (parsed && parsed.code === 'Ok' && parsed.routes && parsed.routes.length > 0) {
            data = parsed
            break
          }
        } catch (e) {}
      }

      if (!data) {
        throw new Error('Không lấy được tuyến đường từ OSRM')
      }

      const route = data.routes[0]
      const points = simplifyPoints(route.geometry.coordinates, MAX_POLYLINE_POINTS)
      const rawSteps = (route.legs && route.legs[0] && route.legs[0].steps) || []
      const steps = rawSteps.slice(0, MAX_STEPS).map((s) => ({
        lat: Math.round(s.maneuver.location[1] * 1e5) / 1e5,
        lon: Math.round(s.maneuver.location[0] * 1e5) / 1e5,
        type: s.maneuver.type || 'continue',
        modifier: s.maneuver.modifier || '',
        name: (s.name || '').slice(0, 32),
        dist: Math.round(s.distance || 0),
        dur: Math.round(s.duration || 0)
      }))

      return {
        destName: dest.name,
        destLat: dest.lat,
        destLon: dest.lon,
        originLat: origin.lat,
        originLon: origin.lon,
        mode,
        distance: Math.round(route.distance || 0),
        duration: Math.round(route.duration || 0),
        points,
        steps,
        updatedAt: Date.now()
      }
    },

    async handleStartNavigation({ dest, origin, mode, style }) {
      const destLoc = await this.resolveInputLocation(dest)
      let originLoc = null

      if (origin && origin.trim()) {
        originLoc = await this.resolveInputLocation(origin.trim())
      } else if (this.state.watchGps) {
        originLoc = { ...this.state.watchGps, name: 'GPS' }
      } else {
        originLoc = DEFAULT_CENTER
        this.settings.setItem(
          'nav_status',
          'Chưa có GPS, tạm tính từ Hà Nội. Mở app trên đồng hồ để tự tính lại.'
        )
      }

      const nav = await this.fetchOsrmRoute(originLoc, destLoc, mode || 'driving')
      this.state.latestNav = nav
      this.settings.setItem('latest_nav_json', JSON.stringify(nav))
      this.settings.setItem('dest_coords_json', JSON.stringify(destLoc))

      const summary = `${destLoc.name} • ${formatDist(nav.distance)} (${formatEta(nav.duration)})`
      this.settings.setItem('route_summary', summary)
      if (this.state.watchGps || (origin && origin.trim())) {
        this.settings.setItem('nav_status', `Đã gửi lộ trình sang đồng hồ lúc ${new Date().toLocaleTimeString()}`)
      }
      await this.syncRouteToBridge(nav)

      this.call({
        method: 'ROUTE_UPDATE',
        params: {
          nav,
          style: style || this.settings.getItem('map_style') || 'dark'
        }
      })
    },

    async onRequest(req, res) {
      const { method, params = {} } = req
      try {
        if (method === 'START_LIVE_SYNC') {
          this.startBridgePoller()
          res(null, { ok: true, live: this.state.lastPushedBridge })
          return
        }

        if (method === 'STOP_LIVE_SYNC') {
          this.stopBridgePoller()
          res(null, { ok: true })
          return
        }

        if (method === 'GET_NAV_STATE') {
          const style = this.settings.getItem('map_style') || 'dark'
          res(null, { nav: this.state.latestNav, style, live: this.state.lastPushedBridge })
          return
        }

        if (method === 'CLEAR_ROUTE') {
          this.state.latestNav = null
          this.state.lastAutoDest = ''
          this.settings.setItem('latest_nav_json', '')
          this.syncRouteToBridge(null)
          res(null, { ok: true })
          return
        }

        if (method === 'UPDATE_WATCH_GPS') {
          if (typeof params.lat === 'number' && typeof params.lon === 'number') {
            this.state.watchGps = { lat: params.lat, lon: params.lon }
            this.settings.setItem('watch_gps_json', JSON.stringify(this.state.watchGps))
          }
          res(null, { ok: true })
          return
        }

        if (method === 'REROUTE_FROM_WATCH') {
          const origin = { lat: params.lat, lon: params.lon, name: 'GPS' }
          this.state.watchGps = { lat: params.lat, lon: params.lon }
          this.settings.setItem('watch_gps_json', JSON.stringify(this.state.watchGps))

          let destLoc = null
          const savedDest = this.settings.getItem('dest_coords_json')
          if (savedDest) {
            destLoc = JSON.parse(savedDest)
          } else if (this.state.latestNav) {
            destLoc = {
              lat: this.state.latestNav.destLat,
              lon: this.state.latestNav.destLon,
              name: this.state.latestNav.destName
            }
          }

          if (!destLoc) {
            res(null, { nav: null })
            return
          }

          const mode = this.settings.getItem('nav_mode') || 'driving'
          const nav = await this.fetchOsrmRoute(origin, destLoc, mode)
          this.state.latestNav = nav
          this.settings.setItem('latest_nav_json', JSON.stringify(nav))
          this.settings.setItem('route_summary', `${destLoc.name} • ${formatDist(nav.distance)} (${formatEta(nav.duration)})`)
          await this.syncRouteToBridge(nav)
          res(null, { nav })
          return
        }

        if (method === 'GET_MAP_FRAME') {
          const frameReq = {
            lat: Number(params.lat || DEFAULT_CENTER.lat),
            lon: Number(params.lon || DEFAULT_CENTER.lon),
            z: Math.max(12, Math.min(18, parseInt(params.z || 16, 10))),
            b: Number(params.b || 0),
            style: params.style || 'dark',
            rot: params.rot ? 1 : 0,
            ay: Number(params.ay || 208),
            reqId: String(params.reqId || Date.now())
          }
          res(null, { queued: true, reqId: frameReq.reqId })
          if (this.state.frameSending) {
            this.state.pendingFrameReq = frameReq
          } else {
            this.processFrameRequest(frameReq)
          }
          return
        }

        res(null, { error: 'UNKNOWN_METHOD' })
      } catch (err) {
        res(null, { error: err.message || String(err) })
      }
    },

    async processFrameRequest(req) {
      this.state.frameSending = true
      try {
        if (this.state.bridgeConnected === null && this.isBridgeEnabled()) {
          await this.pollBridge()
        }

        const slot = (this.state.frameSlot++) % 2
        const dlPath = `data://download/frame_${slot}.png`
        const convPath = `data://download/frame_tga_${slot}.png`

        let outMeta = {
          type: 'frame',
          lat: String(req.lat),
          lon: String(req.lon),
          z: String(req.z),
          b: String(Math.round(req.b || 0)),
          rot: String(req.rot ? 1 : 0),
          ay: String(Math.round(req.ay || 208)),
          style: String(req.style || 'dark'),
          fallback: '0',
          reqId: req.reqId
        }

        let pngPath = null
        if (this.state.bridgeConnected === true) {
          const frameUrl =
            `${BRIDGE_BASE}/frame?lat=${req.lat}&lon=${req.lon}&z=${req.z}` +
            `&b=${Math.round(req.b || 0)}&s=${encodeURIComponent(req.style || 'dark')}` +
            `&rot=${req.rot ? 1 : 0}&ay=${Math.round(req.ay || 208)}&t=${Date.now()}`
          try {
            pngPath = await this.downloadFileUrl(frameUrl, dlPath, 8000)
          } catch (e) {
            pngPath = null
          }
        }

        if (!pngPath) {
          const cpx = latLonToPixel(req.lat, req.lon, req.z)
          const maxTile = Math.pow(2, req.z) - 1
          const tx = Math.max(0, Math.min(maxTile, Math.floor(cpx.x / 256)))
          const ty = Math.max(0, Math.min(maxTile, Math.floor(cpx.y / 256)))
          const tileCenter = pixelToLatLon((tx + 0.5) * 256, (ty + 0.5) * 256, req.z)
          const urlFn = TILE_SERVERS[req.style] || TILE_SERVERS.dark
          pngPath = await this.downloadFileUrl(urlFn(req.z, tx, ty), dlPath, 10000)
          outMeta.lat = String(tileCenter.lat)
          outMeta.lon = String(tileCenter.lon)
          outMeta.b = '0'
          outMeta.rot = '0'
          outMeta.fallback = '1'
        }

        const converted = await this.convert({ filePath: pngPath, targetFilePath: convPath })
        await this.sendFileSync(converted.targetFilePath, outMeta)
      } catch (e) {
        this.error('Frame sync error', e)
      } finally {
        this.state.frameSending = false
        const next = this.state.pendingFrameReq
        this.state.pendingFrameReq = null
        if (next) {
          this.processFrameRequest(next)
        }
      }
    },

    sendFileSync(filePath, params) {
      return new Promise((resolve) => {
        let settled = false
        let timer = null
        const finish = () => {
          if (settled) return
          settled = true
          if (timer) clearTimeout(timer)
          resolve()
        }
        try {
          const task = this.sendFile(filePath, params)
          timer = setTimeout(() => {
            try {
              if (task && typeof task.cancel === 'function') task.cancel()
            } catch (e) {}
            finish()
          }, 12000)
          task.on('change', (ev) => {
            const st = (ev && ev.data && ev.data.readyState) || task.readyState
            if (st === 'transferred' || st === 'error' || st === 'canceled') {
              finish()
            }
          })
        } catch (e) {
          finish()
        }
      })
    },

    downloadFileUrl(url, filePath, timeout) {
      return new Promise((resolve, reject) => {
        const task = this.download(url, {
          filePath,
          timeout,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36'
          }
        })
        task.onSuccess = (ev) => resolve(ev.filePath)
        task.onFail = (ev) => reject(new Error(ev?.message || 'Download failed'))
      })
    }
  })
)
