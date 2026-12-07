import { BaseSideService } from '@zeppos/zml/base-side'
import { formatDist, formatEta } from '../utils/geo'

const DEFAULT_CENTER = { lat: 21.0285, lon: 105.8542, name: 'Ha Noi' }
const MAX_POLYLINE_POINTS = 140
const MAX_STEPS = 40
const MAX_TILE_CACHE = 40
const MAX_TILE_QUEUE = 12

const TILE_SERVERS = {
  voyager: (z, x, y) => `https://basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`,
  osm: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  dark: (z, x, y) => `https://basemaps.cartocdn.com/dark_all/${z}/${x}/${y}.png`
}

const OSRM_PROFILES = {
  driving: { base: 'https://routing.openstreetmap.de/routed-car/route/v1/driving', fallback: 'https://router.project-osrm.org/route/v1/driving' },
  walking: { base: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot', fallback: 'https://router.project-osrm.org/route/v1/foot' },
  cycling: { base: 'https://routing.openstreetmap.de/routed-bike/route/v1/bike', fallback: 'https://router.project-osrm.org/route/v1/bike' }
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
      tileActive: false,
      tileCache: new Map(),
      currentZoom: null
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
    },

    onRun() {},

    onDestroy() {},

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
        this.settings.setItem('latest_nav_json', '')
        this.call({ method: 'ROUTE_CLEAR', params: {} })
      } else if (change.key === 'map_style' && change.newValue) {
        this.state.tileCache.clear()
        this.call({ method: 'STYLE_UPDATE', params: { style: change.newValue } })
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
            return { lat: fromBody.lat, lon: fromBody.lon, name: 'Vị trí từ link' }
          }
        } catch (e) {}
      }

      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(inputText)}`
      const res = await this.fetch({
        url,
        method: 'GET',
        headers: { 'User-Agent': 'Active2WearMap/1.0' },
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
          'Chưa có GPS từ đồng hồ, tạm tính từ Hà Nội. Mở app trên đồng hồ để tự tính lại.'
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
          style: style || this.settings.getItem('map_style') || 'voyager'
        }
      })
    },

    async onRequest(req, res) {
      const { method, params = {} } = req
      try {
        if (method === 'GET_NAV_STATE') {
          const style = this.settings.getItem('map_style') || 'voyager'
          res(null, { nav: this.state.latestNav, style })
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

        if (method === 'GET_TILE') {
          const { z, x, y, style = 'voyager' } = params
          this.enqueueTile({ z, x, y, style })
          res(null, { queued: true })
          return
        }

        res(null, { error: 'UNKNOWN_METHOD' })
      } catch (err) {
        res(null, { error: err.message || String(err) })
      }
    },

    enqueueTile(tile) {
      const key = `${tile.style}_${tile.z}_${tile.x}_${tile.y}`
      this.state.currentZoom = tile.z

      if (this.state.tileCache.has(key)) {
        const cachedPath = this.state.tileCache.get(key)
        try {
          this.sendFile(cachedPath, {
            key,
            z: String(tile.z),
            x: String(tile.x),
            y: String(tile.y),
            style: String(tile.style)
          })
          return
        } catch (e) {
          this.state.tileCache.delete(key)
        }
      }

      if (this.state.tileQueue.some((t) => t.key === key)) return

      // Drop stale zoom tiles so current viewport loads first
      this.state.tileQueue = this.state.tileQueue.filter((t) => t.z === tile.z)
      if (this.state.tileQueue.length >= MAX_TILE_QUEUE) {
        this.state.tileQueue.shift()
      }
      this.state.tileQueue.push({ ...tile, key })
      this.processTileQueue()
    },

    async processTileQueue() {
      if (this.state.tileActive) return
      this.state.tileActive = true

      while (this.state.tileQueue.length > 0) {
        const job = this.state.tileQueue.shift()
        if (this.state.currentZoom !== null && job.z !== this.state.currentZoom) {
          continue
        }
        try {
          const urlFn = TILE_SERVERS[job.style] || TILE_SERVERS.voyager
          const url = urlFn(job.z, job.x, job.y)
          const pngPath = await this.downloadTile(url, job.key)
          const converted = await this.convert({ filePath: pngPath })
          const outPath = converted.targetFilePath

          if (this.state.tileCache.size >= MAX_TILE_CACHE) {
            const oldestKey = this.state.tileCache.keys().next().value
            this.state.tileCache.delete(oldestKey)
          }
          this.state.tileCache.set(job.key, outPath)

          this.sendFile(outPath, {
            key: job.key,
            z: String(job.z),
            x: String(job.x),
            y: String(job.y),
            style: String(job.style)
          })
        } catch (e) {
          this.error('Tile sync error', job.key, e)
        }
      }

      this.state.tileActive = false
    },

    downloadTile(url, key) {
      return new Promise((resolve, reject) => {
        const task = this.download(url, {
          filePath: `data://download/tile_${key}.png`,
          timeout: 12000,
          headers: { 'User-Agent': 'Active2WearMap/1.0' }
        })
        task.onSuccess = (ev) => resolve(ev.filePath)
        task.onFail = (ev) => reject(new Error(ev?.message || 'Download failed'))
      })
    }
  })
)
