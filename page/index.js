import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { Geolocation, Time } from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { onGesture, offGesture, GESTURE_RIGHT } from '@zos/interaction'
import { rmSync } from '@zos/fs'
import {
  latLonToPixel,
  pixelToLatLon,
  haversineMeters,
  bearingDegrees,
  formatDist,
  formatEtaShort,
  maneuverInfo
} from '../utils/geo'

const SCREEN_SIZE = 466
const HALF = 233
const TILE_SIZE = 256
const MIN_ZOOM = 12
const MAX_ZOOM = 18
const DEFAULT_ZOOM = 16
const MAX_WATCH_TILES = 32
const DEFAULT_LAT = 21.0285
const DEFAULT_LON = 105.8542

const BG_COLORS = {
  dark: 0x0d131d,
  voyager: 0xe8ecf2,
  osm: 0x101820
}

function tileIntersectsCircle(sx, sy) {
  const nx = Math.max(sx, Math.min(HALF, sx + TILE_SIZE))
  const ny = Math.max(sy, Math.min(HALF, sy + TILE_SIZE))
  const dx = nx - HALF
  const dy = ny - HALF
  return dx * dx + dy * dy <= HALF * HALF + 32
}

function drawArrowIcon(canvas, type, modifier) {
  canvas.clear({ x: 0, y: 0, w: 44, h: 44 })
  const c = 0xffffff
  canvas.setPaint({ color: c, line_width: 4 })

  const m = `${type || ''} ${modifier || ''}`.toLowerCase()
  if (m.includes('arrive')) {
    canvas.drawCircle({ center_x: 22, center_y: 17, radius: 8, color: 0xea4335 })
    canvas.drawCircle({ center_x: 22, center_y: 17, radius: 3, color: c })
    canvas.drawLine({ x1: 22, y1: 25, x2: 22, y2: 37, color: c })
    return
  }

  if (m.includes('uturn')) {
    canvas.drawLine({ x1: 29, y1: 35, x2: 29, y2: 15, color: c })
    canvas.drawLine({ x1: 29, y1: 15, x2: 15, y2: 15, color: c })
    canvas.drawLine({ x1: 15, y1: 15, x2: 15, y2: 32, color: c })
    canvas.drawLine({ x1: 15, y1: 32, x2: 9, y2: 25, color: c })
    canvas.drawLine({ x1: 15, y1: 32, x2: 21, y2: 25, color: c })
    return
  }

  if (m.includes('slight right')) {
    canvas.drawLine({ x1: 15, y1: 35, x2: 15, y2: 24, color: c })
    canvas.drawLine({ x1: 15, y1: 24, x2: 32, y2: 10, color: c })
    canvas.drawLine({ x1: 32, y1: 10, x2: 22, y2: 10, color: c })
    canvas.drawLine({ x1: 32, y1: 10, x2: 32, y2: 20, color: c })
    return
  }

  if (m.includes('slight left')) {
    canvas.drawLine({ x1: 29, y1: 35, x2: 29, y2: 24, color: c })
    canvas.drawLine({ x1: 29, y1: 24, x2: 12, y2: 10, color: c })
    canvas.drawLine({ x1: 12, y1: 10, x2: 22, y2: 10, color: c })
    canvas.drawLine({ x1: 12, y1: 10, x2: 12, y2: 20, color: c })
    return
  }

  if (m.includes('right')) {
    canvas.drawLine({ x1: 13, y1: 35, x2: 13, y2: 18, color: c })
    canvas.drawLine({ x1: 13, y1: 18, x2: 34, y2: 18, color: c })
    canvas.drawLine({ x1: 34, y1: 18, x2: 25, y2: 9, color: c })
    canvas.drawLine({ x1: 34, y1: 18, x2: 25, y2: 27, color: c })
    return
  }

  if (m.includes('left')) {
    canvas.drawLine({ x1: 31, y1: 35, x2: 31, y2: 18, color: c })
    canvas.drawLine({ x1: 31, y1: 18, x2: 10, y2: 18, color: c })
    canvas.drawLine({ x1: 10, y1: 18, x2: 19, y2: 9, color: c })
    canvas.drawLine({ x1: 10, y1: 18, x2: 19, y2: 27, color: c })
    return
  }

  // Straight / default
  canvas.drawLine({ x1: 22, y1: 36, x2: 22, y2: 8, color: c })
  canvas.drawLine({ x1: 22, y1: 8, x2: 13, y2: 17, color: c })
  canvas.drawLine({ x1: 22, y1: 8, x2: 31, y2: 17, color: c })
}

function drawHeadingMarker(canvas, sx, sy, bearing) {
  canvas.drawCircle({ center_x: sx, center_y: sy, radius: 15, color: 0xffffff })
  canvas.drawCircle({ center_x: sx, center_y: sy, radius: 12, color: 0x2563eb })

  const rad = ((bearing || 0) * Math.PI) / 180
  const tipX = Math.round(sx + Math.sin(rad) * 8)
  const tipY = Math.round(sy - Math.cos(rad) * 8)
  const leftRad = rad + (Math.PI * 3) / 4
  const rightRad = rad - (Math.PI * 3) / 4
  const lx = Math.round(sx + Math.sin(leftRad) * 6)
  const ly = Math.round(sy - Math.cos(leftRad) * 6)
  const rx = Math.round(sx + Math.sin(rightRad) * 6)
  const ry = Math.round(sy - Math.cos(rightRad) * 6)

  canvas.setPaint({ color: 0xffffff, line_width: 3 })
  canvas.drawLine({ x1: lx, y1: ly, x2: tipX, y2: tipY, color: 0xffffff })
  canvas.drawLine({ x1: rx, y1: ry, x2: tipX, y2: tipY, color: 0xffffff })
}

Page(
  BasePage({
    state: {
      centerLat: DEFAULT_LAT,
      centerLon: DEFAULT_LON,
      zoom: DEFAULT_ZOOM,
      followGps: true,
      gpsLat: DEFAULT_LAT,
      gpsLon: DEFAULT_LON,
      gpsValid: false,
      bearing: 0,
      style: 'dark',
      nav: null,
      liveNav: null,
      tileCache: new Map(),
      requestedTiles: new Set(),
      drag: { active: false, lastX: 0, lastY: 0, lastDrawAt: 0 },
      lastGpsPushAt: 0,
      lastRouteRefreshAt: 0,
      lastOverlaySig: '',
      lastArrowKey: '',
      lastNavActiveTheme: null,
      clockTimer: null
    },

    onInit() {
      this.geo = new Geolocation()
      this.timeSensor = new Time()
      this.geoCallback = () => {
        if (this.geo.getStatus() === 'A') {
          const lat = this.geo.getLatitude()
          const lon = this.geo.getLongitude()
          if (typeof lat === 'number' && typeof lon === 'number' && !isNaN(lat) && !isNaN(lon)) {
            this.onGpsFix(lat, lon, 'watch')
          }
        }
      }
      this.gestureCallback = (ev) => {
        if (ev === GESTURE_RIGHT) return true
        return false
      }
    },

    build() {
      setPageBrightTime({ brightTime: 60000 })
      onGesture({ callback: this.gestureCallback })

      this.bgRect = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: SCREEN_SIZE,
        h: SCREEN_SIZE,
        color: BG_COLORS.dark
      })

      this.tileSlots = []
      for (let i = 0; i < 9; i++) {
        const w = hmUI.createWidget(hmUI.widget.IMG, {
          x: 0,
          y: 0,
          w: TILE_SIZE,
          h: TILE_SIZE,
          auto_scale: true,
          src: ''
        })
        w.setProperty(hmUI.prop.VISIBLE, false)
        this.tileSlots.push({ w, src: '', x: -9999, y: -9999, vis: false })
      }

      this.mapCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 0,
        y: 0,
        w: SCREEN_SIZE,
        h: SCREEN_SIZE
      })

      this.mapCanvas.addEventListener(hmUI.event.CLICK_DOWN, (info) => {
        this.state.drag.active = true
        this.state.drag.lastX = info.x
        this.state.drag.lastY = info.y
        this.state.drag.lastDrawAt = 0
      })

      this.mapCanvas.addEventListener(hmUI.event.MOVE, (info) => {
        if (!this.state.drag.active) return
        const dx = info.x - this.state.drag.lastX
        const dy = info.y - this.state.drag.lastY
        if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return

        this.state.drag.lastX = info.x
        this.state.drag.lastY = info.y
        this.state.followGps = false

        const curPx = latLonToPixel(this.state.centerLat, this.state.centerLon, this.state.zoom)
        const nextGeo = pixelToLatLon(curPx.x - dx, curPx.y - dy, this.state.zoom)
        this.state.centerLat = nextGeo.lat
        this.state.centerLon = nextGeo.lon

        const now = Date.now()
        if (now - this.state.drag.lastDrawAt >= 45) {
          this.state.drag.lastDrawAt = now
          this.renderTiles(false)
          this.renderOverlay()
          this.updateHud()
        }
      })

      this.mapCanvas.addEventListener(hmUI.event.CLICK_UP, () => {
        if (!this.state.drag.active) return
        this.state.drag.active = false
        this.renderMap(true)
        this.updateHud()
      })

      this.buildHud()

      this.geo.start()
      this.geo.onChange(this.geoCallback)

      this.state.clockTimer = setInterval(() => {
        this.updateClock()
      }, 15000)

      this.renderMap(true)
      this.updateHud()
      this.syncFromPhone()
      this.request({ method: 'START_LIVE_SYNC', params: {} }).catch(() => {})
    },

    buildHud() {
      // Top frosted Apple/Wear OS pill [ETA | 10:45]
      this.topBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 118,
        y: 14,
        w: 230,
        h: 42,
        radius: 21,
        color: 0x1a2436
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 118,
        y: 14,
        w: 230,
        h: 42,
        radius: 21,
        line_width: 2,
        color: 0x334155
      })

      this.topEtaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 134,
        y: 17,
        w: 112,
        h: 36,
        color: 0x38bdf8,
        text_size: 22,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'Z16'
      })

      this.topClockText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 246,
        y: 17,
        w: 88,
        h: 36,
        color: 0xffffff,
        text_size: 22,
        align_h: hmUI.align.RIGHT,
        align_v: hmUI.align.CENTER_V,
        text: this.getClockStr()
      })

      // Left frosted circular button (Recenter or Clear)
      this.leftActionBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 14,
        y: 205,
        w: 54,
        h: 54,
        radius: 27,
        normal_color: 0x1a2436,
        press_color: 0x2b3a52,
        color: 0xffffff,
        text_size: 22,
        text: '◎',
        click_func: () => this.onLeftAction()
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 14,
        y: 205,
        w: 54,
        h: 54,
        radius: 27,
        line_width: 2,
        color: 0x3b4c66
      })

      // Right unified Apple/Wear OS zoom capsule (+ / -)
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 398,
        y: 178,
        w: 50,
        h: 108,
        radius: 25,
        color: 0x1a2436
      })
      this.zoomInBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 400,
        y: 180,
        w: 46,
        h: 50,
        radius: 23,
        normal_color: 0x1a2436,
        press_color: 0x2b3a52,
        color: 0xffffff,
        text_size: 28,
        text: '+',
        click_func: () => this.changeZoom(1)
      })
      this.zoomOutBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 400,
        y: 234,
        w: 46,
        h: 50,
        radius: 23,
        normal_color: 0x1a2436,
        press_color: 0x2b3a52,
        color: 0xffffff,
        text_size: 28,
        text: '-',
        click_func: () => this.changeZoom(-1)
      })
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 408,
        y: 231,
        w: 30,
        h: 2,
        color: 0x334155
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 398,
        y: 178,
        w: 50,
        h: 108,
        radius: 25,
        line_width: 2,
        color: 0x3b4c66
      })

      // Bottom elevated Turn-by-Turn card (safe inside 466px circle chord)
      this.bottomCardBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 68,
        y: 348,
        w: 330,
        h: 82,
        radius: 41,
        color: 0x1a2436
      })
      this.bottomCardBorder = hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 68,
        y: 348,
        w: 330,
        h: 82,
        radius: 41,
        line_width: 2,
        color: 0x334155
      })

      this.arrowCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 84,
        y: 367,
        w: 44,
        h: 44
      })
      drawArrowIcon(this.arrowCanvas, 'straight', '')
      this.state.lastArrowKey = 'straight|'

      this.bottomPrimary = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 136,
        y: 356,
        w: 244,
        h: 34,
        color: 0xffffff,
        text_size: 26,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      this.bottomSecondary = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 136,
        y: 391,
        w: 244,
        h: 28,
        color: 0x93c5fd,
        text_size: 18,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'Dang dong bo...'
      })

      this.bottomCardBg.addEventListener(hmUI.event.CLICK_UP, () => this.refreshFromPhone())
      this.bottomPrimary.addEventListener(hmUI.event.CLICK_UP, () => this.refreshFromPhone())
      this.bottomSecondary.addEventListener(hmUI.event.CLICK_UP, () => this.refreshFromPhone())
    },

    getClockStr() {
      try {
        const h = this.timeSensor.getHours()
        const m = this.timeSensor.getMinutes()
        return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`
      } catch (e) {
        return '--:--'
      }
    },

    updateClock() {
      if (this.topClockText) {
        this.topClockText.setProperty(hmUI.prop.TEXT, this.getClockStr())
      }
    },

    onDestroy() {
      if (this.state.clockTimer) {
        clearInterval(this.state.clockTimer)
        this.state.clockTimer = null
      }
      this.request({ method: 'STOP_LIVE_SYNC', params: {} }).catch(() => {})
      try {
        this.geo.offChange(this.geoCallback)
        this.geo.stop()
      } catch (e) {}
      try {
        offGesture()
      } catch (e) {}
      resetPageBrightTime()
    },

    onCall(req) {
      if (!req || !req.method) return
      if (req.method === 'LIVE_UPDATE' && req.params) {
        this.applyLiveUpdate(req.params)
      } else if (req.method === 'ROUTE_UPDATE' && req.params) {
        if (req.params.style) this.applyStyle(req.params.style)
        if (req.params.nav) {
          this.state.nav = req.params.nav
          this.state.centerLat = this.state.gpsValid ? this.state.gpsLat : req.params.nav.originLat
          this.state.centerLon = this.state.gpsValid ? this.state.gpsLon : req.params.nav.originLon
          this.state.followGps = true
          this.state.lastOverlaySig = ''
          this.renderMap(true)
          this.updateHud()
        }
      } else if (req.method === 'ROUTE_CLEAR') {
        this.state.nav = null
        this.state.lastOverlaySig = ''
        this.renderMap(true)
        this.updateHud()
      } else if (req.method === 'STYLE_UPDATE' && req.params && req.params.style) {
        this.applyStyle(req.params.style)
        this.renderMap(true)
      }
    },

    applyLiveUpdate(live) {
      this.state.liveNav = live
      if (typeof live.bearing === 'number' && !isNaN(live.bearing)) {
        this.state.bearing = live.bearing
      }
      if (typeof live.lat === 'number' && typeof live.lon === 'number' && (live.lat !== 0 || live.lon !== 0)) {
        this.onGpsFix(live.lat, live.lon, 'phone')
        return
      }
      this.renderOverlay()
      this.updateHud()
    },

    onReceivedFile(fileObj) {
      if (!fileObj) return
      const handleReady = () => {
        const params = fileObj.params || {}
        const key = params.key || `g3_${params.style}_${params.z}_${params.x}_${params.y}`
        if (!key || !fileObj.filePath) return

        if (this.state.tileCache.size >= MAX_WATCH_TILES && !this.state.tileCache.has(key)) {
          const oldestKey = this.state.tileCache.keys().next().value
          const oldPath = this.state.tileCache.get(oldestKey)
          this.state.tileCache.delete(oldestKey)
          this.state.requestedTiles.delete(oldestKey)
          try {
            if (oldPath) rmSync(oldPath)
          } catch (e) {}
        }

        this.state.tileCache.set(key, fileObj.filePath)
        this.renderTiles(false)
      }

      if (fileObj.readyState === 'transferred') {
        handleReady()
      } else {
        fileObj.on('change', (ev) => {
          const ready = (ev && ev.data && ev.data.readyState) || fileObj.readyState
          if (ready === 'transferred') {
            handleReady()
          } else if (ready === 'error' || ready === 'canceled') {
            const p = fileObj.params || {}
            const key = p.key || `g3_${p.style}_${p.z}_${p.x}_${p.y}`
            this.state.requestedTiles.delete(key)
          }
        })
      }
    },

    applyStyle(style) {
      if (this.state.style === style) return
      this.state.style = style
      this.state.requestedTiles.clear()
      this.bgRect.setProperty(hmUI.prop.COLOR, BG_COLORS[style] || BG_COLORS.dark)
    },

    syncFromPhone() {
      this.request({ method: 'GET_NAV_STATE', params: {} })
        .then((res) => {
          if (!res) return
          if (res.style) this.applyStyle(res.style)
          if (res.live) this.applyLiveUpdate(res.live)
          if (res.nav) {
            this.state.nav = res.nav
            if (!this.state.gpsValid) {
              this.state.centerLat = res.nav.originLat
              this.state.centerLon = res.nav.originLon
            }
          }
          this.state.lastOverlaySig = ''
          this.renderMap(true)
          this.updateHud()
        })
        .catch(() => {})
    },

    refreshFromPhone() {
      if (this.state.gpsValid && this.state.nav) {
        hmUI.showToast({ text: this.state.nav.destName || 'Cap nhat lo trinh...' })
        this.request({
          method: 'REROUTE_FROM_WATCH',
          params: { lat: this.state.gpsLat, lon: this.state.gpsLon }
        })
          .then((res) => {
            if (res && res.nav) {
              this.state.nav = res.nav
              this.state.lastOverlaySig = ''
              this.renderMap(true)
              this.updateHud()
            }
          })
          .catch(() => {})
      } else {
        hmUI.showToast({ text: 'Dong bo voi dien thoai...' })
        this.syncFromPhone()
      }
    },

    onGpsFix(lat, lon, source) {
      const prevLat = this.state.gpsLat
      const prevLon = this.state.gpsLon
      const wasValid = this.state.gpsValid

      if (wasValid && source === 'watch') {
        const moved = haversineMeters(prevLat, prevLon, lat, lon)
        if (moved >= 3) {
          this.state.bearing = bearingDegrees(prevLat, prevLon, lat, lon)
        }
      }

      this.state.gpsLat = lat
      this.state.gpsLon = lon
      this.state.gpsValid = true

      if (this.state.followGps || !wasValid) {
        this.state.centerLat = lat
        this.state.centerLon = lon
      }

      const now = Date.now()
      if (source === 'watch' && now - this.state.lastGpsPushAt > 15000) {
        this.state.lastGpsPushAt = now
        this.request({ method: 'UPDATE_WATCH_GPS', params: { lat, lon } }).catch(() => {})
      }

      if (!wasValid && this.state.nav && now - this.state.lastRouteRefreshAt > 15000) {
        const d = haversineMeters(lat, lon, this.state.nav.originLat, this.state.nav.originLon)
        if (d > 500) {
          this.state.lastRouteRefreshAt = now
          this.refreshFromPhone()
        }
      }

      this.renderMap(true)
      this.updateHud()
    },

    changeZoom(delta) {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.state.zoom + delta))
      if (next === this.state.zoom) return
      this.state.zoom = next
      this.state.lastOverlaySig = ''
      this.renderMap(true)
      this.updateHud()
    },

    onLeftAction() {
      if (!this.state.followGps) {
        this.recenterToGps()
        return
      }
      if (this.state.nav || (this.state.liveNav && this.state.liveNav.active)) {
        this.state.nav = null
        if (this.state.liveNav) this.state.liveNav.active = false
        this.state.lastOverlaySig = ''
        this.request({ method: 'CLEAR_ROUTE', params: {} }).catch(() => {})
        this.renderMap(true)
        this.updateHud()
        hmUI.showToast({ text: 'Da tat lo trinh' })
        return
      }
      this.recenterToGps()
    },

    recenterToGps() {
      this.state.followGps = true
      if (this.state.gpsValid) {
        this.state.centerLat = this.state.gpsLat
        this.state.centerLon = this.state.gpsLon
      } else if (this.state.nav) {
        this.state.centerLat = this.state.nav.originLat
        this.state.centerLon = this.state.nav.originLon
      }
      this.state.lastOverlaySig = ''
      this.renderMap(true)
      this.updateHud()
    },

    renderMap(allowRequests = true) {
      this.renderTiles(allowRequests)
      this.renderOverlay()
    },

    renderTiles(allowRequests = true) {
      const { centerLat, centerLon, zoom, style } = this.state
      const maxTile = Math.pow(2, zoom) - 1
      const cpx = latLonToPixel(centerLat, centerLon, zoom)

      const minTx = Math.max(0, Math.floor((cpx.x - HALF) / TILE_SIZE))
      const maxTx = Math.min(maxTile, Math.floor((cpx.x + HALF) / TILE_SIZE))
      const minTy = Math.max(0, Math.floor((cpx.y - HALF) / TILE_SIZE))
      const maxTy = Math.min(maxTile, Math.floor((cpx.y + HALF) / TILE_SIZE))

      const visible = []
      for (let tx = minTx; tx <= maxTx; tx++) {
        for (let ty = minTy; ty <= maxTy; ty++) {
          const sx = Math.round(HALF + tx * TILE_SIZE - cpx.x)
          const sy = Math.round(HALF + ty * TILE_SIZE - cpx.y)
          if (!tileIntersectsCircle(sx, sy)) continue
          const cx = sx + TILE_SIZE / 2 - HALF
          const cy = sy + TILE_SIZE / 2 - HALF
          visible.push({ tx, ty, sx, sy, dist: cx * cx + cy * cy })
        }
      }

      visible.sort((a, b) => a.dist - b.dist)
      const toRequest = []

      for (let i = 0; i < this.tileSlots.length; i++) {
        const slot = this.tileSlots[i]
        if (i >= visible.length) {
          if (slot.vis) {
            slot.w.setProperty(hmUI.prop.VISIBLE, false)
            slot.vis = false
          }
          continue
        }

        const t = visible[i]
        const key = `g3_${style}_${zoom}_${t.tx}_${t.ty}`
        const cached = this.state.tileCache.get(key)

        if (slot.x !== t.sx) {
          slot.w.setProperty(hmUI.prop.X, t.sx)
          slot.x = t.sx
        }
        if (slot.y !== t.sy) {
          slot.w.setProperty(hmUI.prop.Y, t.sy)
          slot.y = t.sy
        }

        if (cached) {
          if (slot.src !== cached) {
            slot.w.setProperty(hmUI.prop.SRC, cached)
            slot.src = cached
          }
          if (!slot.vis) {
            slot.w.setProperty(hmUI.prop.VISIBLE, true)
            slot.vis = true
          }
        } else {
          if (slot.vis) {
            slot.w.setProperty(hmUI.prop.VISIBLE, false)
            slot.vis = false
          }
          if (allowRequests && !this.state.requestedTiles.has(key)) {
            this.state.requestedTiles.add(key)
            toRequest.push({ z: zoom, x: t.tx, y: t.ty, style })
          }
        }
      }

      if (allowRequests && toRequest.length === 0 && (this.state.nav || this.state.liveNav?.active)) {
        const rad = (this.state.bearing * Math.PI) / 180
        const ax = cpx.x + Math.sin(rad) * 220
        const ay = cpx.y - Math.cos(rad) * 220
        const atx = Math.max(0, Math.min(maxTile, Math.floor(ax / TILE_SIZE)))
        const aty = Math.max(0, Math.min(maxTile, Math.floor(ay / TILE_SIZE)))
        const akey = `g3_${style}_${zoom}_${atx}_${aty}`
        if (!this.state.tileCache.has(akey) && !this.state.requestedTiles.has(akey)) {
          this.state.requestedTiles.add(akey)
          toRequest.push({ z: zoom, x: atx, y: aty, style })
        }
      }

      if (toRequest.length > 0) {
        this.request({
          method: 'GET_TILES_BATCH',
          params: { tiles: toRequest, currentZoom: zoom }
        }).catch(() => {
          for (let i = 0; i < toRequest.length; i++) {
            const t = toRequest[i]
            this.state.requestedTiles.delete(`g3_${t.style}_${t.z}_${t.x}_${t.y}`)
          }
        })
      }
    },

    renderOverlay() {
      const { centerLat, centerLon, zoom, nav, gpsLat, gpsLon, gpsValid, bearing } = this.state
      const sig = `${centerLat.toFixed(5)}_${centerLon.toFixed(5)}_${zoom}_${gpsValid ? 1 : 0}_${gpsLat.toFixed(5)}_${gpsLon.toFixed(5)}_${Math.round(bearing / 5)}_${nav ? nav.updatedAt || 1 : 0}`
      if (sig === this.state.lastOverlaySig) return
      this.state.lastOverlaySig = sig

      const cpx = latLonToPixel(centerLat, centerLon, zoom)
      this.mapCanvas.clear({ x: 0, y: 0, w: SCREEN_SIZE, h: SCREEN_SIZE })

      const toScreen = (lat, lon) => {
        const p = latLonToPixel(lat, lon, zoom)
        return {
          x: Math.round(HALF + p.x - cpx.x),
          y: Math.round(HALF + p.y - cpx.y)
        }
      }

      if (nav && Array.isArray(nav.points) && nav.points.length >= 2) {
        const pts = nav.points.map(([lat, lon]) => toScreen(lat, lon))

        this.mapCanvas.setPaint({ color: 0x0b3d91, line_width: 11 })
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]
          const b = pts[i + 1]
          if ((a.x < -80 && b.x < -80) || (a.x > 546 && b.x > 546)) continue
          if ((a.y < -80 && b.y < -80) || (a.y > 546 && b.y > 546)) continue
          this.mapCanvas.drawLine({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: 0x0b3d91 })
        }

        this.mapCanvas.setPaint({ color: 0x2979ff, line_width: 6 })
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]
          const b = pts[i + 1]
          if ((a.x < -80 && b.x < -80) || (a.x > 546 && b.x > 546)) continue
          if ((a.y < -80 && b.y < -80) || (a.y > 546 && b.y > 546)) continue
          this.mapCanvas.drawLine({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: 0x2979ff })
        }

        const destPt = toScreen(nav.destLat, nav.destLon)
        if (destPt.x >= -24 && destPt.x <= 490 && destPt.y >= -24 && destPt.y <= 490) {
          this.mapCanvas.setPaint({ color: 0xea4335, line_width: 4 })
          this.mapCanvas.drawLine({ x1: destPt.x - 6, y1: destPt.y - 4, x2: destPt.x, y2: destPt.y + 11, color: 0xea4335 })
          this.mapCanvas.drawLine({ x1: destPt.x + 6, y1: destPt.y - 4, x2: destPt.x, y2: destPt.y + 11, color: 0xea4335 })
          this.mapCanvas.drawCircle({ center_x: destPt.x, center_y: destPt.y - 7, radius: 10, color: 0xea4335 })
          this.mapCanvas.drawCircle({ center_x: destPt.x, center_y: destPt.y - 7, radius: 4, color: 0x7f1d1d })
        }
      }

      if (gpsValid) {
        const me = toScreen(gpsLat, gpsLon)
        if (me.x >= -20 && me.x <= 486 && me.y >= -20 && me.y <= 486) {
          drawHeadingMarker(this.mapCanvas, me.x, me.y, bearing)
        }
      }
    },

    setBottomCardTheme(isNavigating) {
      if (this.state.lastNavActiveTheme === isNavigating) return
      this.state.lastNavActiveTheme = isNavigating
      if (isNavigating) {
        this.bottomCardBg.setProperty(hmUI.prop.COLOR, 0x0d652d)
        this.bottomCardBorder.setProperty(hmUI.prop.COLOR, 0x22c55e)
        this.bottomSecondary.setProperty(hmUI.prop.COLOR, 0xd1fae5)
      } else {
        this.bottomCardBg.setProperty(hmUI.prop.COLOR, 0x1a2436)
        this.bottomCardBorder.setProperty(hmUI.prop.COLOR, 0x334155)
        this.bottomSecondary.setProperty(hmUI.prop.COLOR, 0x93c5fd)
      }
    },

    setArrowIfChanged(type, modifier) {
      const k = `${type || ''}|${modifier || ''}`
      if (k === this.state.lastArrowKey) return
      this.state.lastArrowKey = k
      drawArrowIcon(this.arrowCanvas, type, modifier)
    },

    updateHud() {
      const { nav, liveNav, gpsValid, gpsLat, gpsLon, zoom, followGps } = this.state
      this.updateClock()

      if (!followGps) {
        this.leftActionBtn.setProperty(hmUI.prop.TEXT, '◎')
        this.leftActionBtn.setProperty(hmUI.prop.COLOR, 0x38bdf8)
      } else if (nav || (liveNav && liveNav.active)) {
        this.leftActionBtn.setProperty(hmUI.prop.TEXT, '✕')
        this.leftActionBtn.setProperty(hmUI.prop.COLOR, 0xffffff)
      } else {
        this.leftActionBtn.setProperty(hmUI.prop.TEXT, '◎')
        this.leftActionBtn.setProperty(hmUI.prop.COLOR, 0x94a3b8)
      }

      if (liveNav && liveNav.active) {
        this.setBottomCardTheme(true)
        this.topEtaText.setProperty(hmUI.prop.TEXT, liveNav.eta || (nav ? formatEtaShort(nav.duration) : `Z${zoom}`))
        this.setArrowIfChanged(liveNav.maneuver || 'straight', '')
        this.bottomPrimary.setProperty(hmUI.prop.TEXT, liveNav.distNext || 'Dang dan duong')
        this.bottomSecondary.setProperty(hmUI.prop.TEXT, liveNav.street || 'Google Maps Live')
        return
      }

      if (nav) {
        this.setBottomCardTheme(true)
        const refLat = gpsValid ? gpsLat : nav.originLat
        const refLon = gpsValid ? gpsLon : nav.originLon
        const steps = Array.isArray(nav.steps) ? nav.steps : []
        let nextStep = steps[steps.length - 1] || { type: 'arrive', modifier: '', name: nav.destName, dist: 0 }
        let stepDist = haversineMeters(refLat, refLon, nav.destLat, nav.destLon)

        for (let i = 0; i < steps.length; i++) {
          const s = steps[i]
          if (s.type === 'depart' && i + 1 < steps.length) continue
          const d = haversineMeters(refLat, refLon, s.lat, s.lon)
          if (d > 25 || i === steps.length - 1) {
            nextStep = s
            stepDist = d
            break
          }
        }

        const totalDist = Math.max(1, nav.distance || 1)
        const remDist = gpsValid ? haversineMeters(gpsLat, gpsLon, nav.destLat, nav.destLon) : nav.distance
        const remDur = Math.round((nav.duration || 0) * Math.min(1, remDist / totalDist))
        const info = maneuverInfo(nextStep.type, nextStep.modifier)

        this.topEtaText.setProperty(hmUI.prop.TEXT, formatEtaShort(remDur))
        this.setArrowIfChanged(nextStep.type, nextStep.modifier)
        this.bottomPrimary.setProperty(hmUI.prop.TEXT, formatDist(stepDist))
        this.bottomSecondary.setProperty(hmUI.prop.TEXT, nextStep.name || info.text)
        return
      }

      this.setBottomCardTheme(false)
      this.topEtaText.setProperty(hmUI.prop.TEXT, `Z${zoom}`)
      this.setArrowIfChanged('straight', '')
      this.bottomPrimary.setProperty(hmUI.prop.TEXT, gpsValid ? 'GPS san sang' : 'Tim GPS...')
      this.bottomSecondary.setProperty(hmUI.prop.TEXT, 'Mo GG Maps tren DT')
    }
  })
)
