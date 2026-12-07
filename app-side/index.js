import { BaseSideService } from '@zeppos/zml/base-side'
import { formatDist, formatEta, haversineMeters } from '../utils/geo'

const BRIDGE_URL = 'http://127.0.0.1:18421/state'
const DEFAULT_CENTER = { lat: 21.0285, lon: 105.8542, name: 'Ha Noi' }
const MAX_POLYLINE_POINTS = 140
const MAX_STEPS = 40
const MAX_TILE_CACHE = 64
const MAX_TILE_QUEUE = 18
const TILE_WORKERS = 2

const GMAPS_DARK_STYLE = encodeURIComponent(
  's.t:0|s.e:g|p.c:#ff121a26,s.t:0|s.e:l.t.f|p.c:#ffe2e8f0,s.t:0|s.e:l.t.s|p.c:#ff0b101a,s.t:3|s.e:g|p.c:#ff2b3a4f,s.t:33|s.e:g|p.c:#ff3b4f6b,s.t:6|s.e:g|p.c:#ff091426,s.t:40|s.e:g|p.c:#ff102822'
)

const TILE_SERVERS = {
  dark: (z, x, y) =>
    `https://mt${(x + y) & 3}.google.com/vt/lyrs=m,traffic&hl=vi&x=${x}&y=${y}&z=${z}&apistyle=${GMAPS_DARK_STYLE}`,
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
      tileQueue: [],
      activeWorkers: 0,
      sendQueue: [],
      sendingFile: false,
      tileCache: new Map(),
      currentZoom: null,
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
          this.settings.setItem('bridge_status', 'Đã kết nối WearMap Bridge (Google Maps Live)')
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

    async handleBridgeRoute(destText, bridgeData) {
      try {
        const destLoc = await this.resolveInputLocation(destText)
        const hasBridgeGps =
          bridgeData &&
          typeof bridgeData.lat === 'number' &&
          typeof bridgeData.lon === 'number' &&
          (bridgeData.lat !== 0 || bridgeData.lon !== 0)
        const originLoc = hasBridgeGps
          ? { lat: bridgeData.lat, lon: bridgeData.lon, name: 'GPS' }
          : this.state.watchGps || DEFAULT_CENTER

        const mode = this.settings.getItem('nav_mode') || 'driving'
        const style = this.settings.getItem('map_style') || 'dark'
        const nav = await this.fetchOsrmRoute(originLoc, destLoc, mode)
        this.state.latestNav = nav
        this.settings.setItem('latest_nav_json', JSON.stringify(nav))
        this.settings.setItem('dest_coords_json', JSON.stringify(destLoc))
        this.settings.setItem('route_summary', `${destLoc.name} • ${formatDist(nav.distance)} (${formatEta(nav.duration)})`)
        this.settings.setItem('nav_status', `Đã đồng bộ tuyến đường từ Google Maps: ${destLoc.name}`)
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
        this.call({ method: 'ROUTE_CLEAR', params: {} })
      } else if (change.key === 'map_style' && change.newValue) {
        this.state.tileCache.clear()
        this.call({ method: 'STYLE_UPDATE', params: { style: change.newValue } })
      } else if (change.key === 'bridge_enabled') {
        if (this.isBridgeEnabled()) {
          this.startBridgePoller()
        } else {
          this.stopBridgePoller()
        }
      }
    },

    async resolveInputLocation(inputText) {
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

      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(inputText)}`
      const res = await this.fetch({
        url,
        method: 'GET',
        headers: { 'User-Agent': 'Active2WearMap/2.0' },
        timeout: 12000
      })
      const items = parseJsonBody(res.body)
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error(`Không tìm thấy địa điểm "${inputText}"`)
      }
      const top = items[0]
      return {
        lat: parseFloat(top.lat),
        lon: parseFloat(top.lon),
        name: (top.display_name || inputText).split(',')[0].trim()
      }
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
          res(null, { nav })
          return
        }

        if (method === 'GET_TILES_BATCH') {
          const tiles = Array.isArray(params.tiles) ? params.tiles : []
          if (typeof params.currentZoom === 'number') {
            this.state.currentZoom = params.currentZoom
            this.state.tileQueue = this.state.tileQueue.filter((t) => t.z === params.currentZoom)
          }
          for (let i = 0; i < tiles.length; i++) {
            this.enqueueTile(tiles[i])
          }
          res(null, { queued: tiles.length })
          return
        }

        if (method === 'GET_TILE') {
          this.enqueueTile({
            z: params.z,
            x: params.x,
            y: params.y,
            style: params.style || 'dark'
          })
          res(null, { queued: true })
          return
        }

        res(null, { error: 'UNKNOWN_METHOD' })
      } catch (err) {
        res(null, { error: err.message || String(err) })
      }
    },

    enqueueTile(tile) {
      const style = tile.style || 'dark'
      const key = `g2_${style}_${tile.z}_${tile.x}_${tile.y}`
      this.state.currentZoom = tile.z

      if (this.state.tileCache.has(key)) {
        const cachedPath = this.state.tileCache.get(key)
        this.enqueueFileSend(cachedPath, {
          key,
          z: String(tile.z),
          x: String(tile.x),
          y: String(tile.y),
          style: String(style)
        })
        return
      }

      if (this.state.tileQueue.some((t) => t.key === key)) return

      this.state.tileQueue = this.state.tileQueue.filter((t) => t.z === tile.z)
      if (this.state.tileQueue.length >= MAX_TILE_QUEUE) {
        this.state.tileQueue.shift()
      }
      this.state.tileQueue.push({ ...tile, style, key })
      this.kickWorkers()
    },

    kickWorkers() {
      while (this.state.activeWorkers < TILE_WORKERS && this.state.tileQueue.length > 0) {
        this.runTileWorker()
      }
    },

    async runTileWorker() {
      this.state.activeWorkers += 1
      try {
        while (this.state.tileQueue.length > 0) {
          const job = this.state.tileQueue.shift()
          if (this.state.currentZoom !== null && job.z !== this.state.currentZoom) {
            continue
          }
          try {
            const urlFn = TILE_SERVERS[job.style] || TILE_SERVERS.dark
            const url = urlFn(job.z, job.x, job.y)
            const pngPath = await this.downloadTile(url, job.key)
            const converted = await this.convert({ filePath: pngPath })
            const outPath = converted.targetFilePath

            if (this.state.tileCache.size >= MAX_TILE_CACHE) {
              const oldestKey = this.state.tileCache.keys().next().value
              this.state.tileCache.delete(oldestKey)
            }
            this.state.tileCache.set(job.key, outPath)

            if (this.state.currentZoom === null || job.z === this.state.currentZoom) {
              this.enqueueFileSend(outPath, {
                key: job.key,
                z: String(job.z),
                x: String(job.x),
                y: String(job.y),
                style: String(job.style)
              })
            }
          } catch (e) {
            this.error('Tile sync error', job.key, e)
          }
        }
      } finally {
        this.state.activeWorkers -= 1
      }
    },

    enqueueFileSend(filePath, opts) {
      if (this.state.sendQueue.some((item) => item.opts.key === opts.key)) return
      this.state.sendQueue.push({ filePath, opts })
      this.drainSendQueue()
    },

    drainSendQueue() {
      if (this.state.sendingFile || this.state.sendQueue.length === 0) return
      this.state.sendingFile = true

      const { filePath, opts } = this.state.sendQueue.shift()
      try {
        const fileObj = this.sendFile(filePath, opts)
        if (fileObj && typeof fileObj.on === 'function') {
          let settled = false
          const done = () => {
            if (settled) return
            settled = true
            this.state.sendingFile = false
            this.drainSendQueue()
          }
          fileObj.on('change', (ev) => {
            const st = (ev && ev.data && ev.data.readyState) || fileObj.readyState
            if (st === 'transferred' || st === 'error' || st === 'canceled') {
              done()
            }
          })
          setTimeout(done, 5000)
          return
        }
      } catch (e) {
        this.state.tileCache.delete(opts.key)
      }
      this.state.sendingFile = false
      this.drainSendQueue()
    },

    downloadTile(url, key) {
      return new Promise((resolve, reject) => {
        const task = this.download(url, {
          filePath: `data://download/tile_${key}.png`,
          timeout: 12000,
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
