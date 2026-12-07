import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { Geolocation } from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { onGesture, offGesture, GESTURE_RIGHT } from '@zos/interaction'
import { rmSync } from '@zos/fs'
import {
  latLonToPixel,
  pixelToLatLon,
  haversineMeters,
  formatDist,
  formatEta,
  maneuverInfo
} from '../utils/geo'

const SCREEN_SIZE = 466
const HALF = 233
const TILE_SIZE = 256
const MIN_ZOOM = 12
const MAX_ZOOM = 18
const DEFAULT_ZOOM = 16
const MAX_WATCH_TILES = 20
const DEFAULT_LAT = 21.0285
const DEFAULT_LON = 105.8542

const BG_COLORS = {
  voyager: 0xe8ecf2,
  osm: 0xe5e3df,
  dark: 0x12161f
}

function tileIntersectsCircle(sx, sy) {
  const nx = Math.max(sx, Math.min(HALF, sx + TILE_SIZE))
  const ny = Math.max(sy, Math.min(HALF, sy + TILE_SIZE))
  const dx = nx - HALF
  const dy = ny - HALF
  return dx * dx + dy * dy <= HALF * HALF + 32
}

function drawArrowIcon(canvas, type, modifier) {
  canvas.clear({ x: 0, y: 0, w: 48, h: 48 })
  const c = 0xffffff
  canvas.setPaint({ color: c, line_width: 4 })

  if (type === 'arrive') {
    canvas.drawCircle({ center_x: 24, center_y: 20, radius: 9, color: c })
    canvas.drawCircle({ center_x: 24, center_y: 20, radius: 4, color: 0x1a73e8 })
    canvas.drawLine({ x1: 24, y1: 28, x2: 24, y2: 40, color: c })
    return
  }

  const mod = (modifier || '').toLowerCase()
  if (mod.includes('uturn')) {
    canvas.drawLine({ x1: 30, y1: 38, x2: 30, y2: 18, color: c })
    canvas.drawLine({ x1: 30, y1: 18, x2: 16, y2: 18, color: c })
    canvas.drawLine({ x1: 16, y1: 18, x2: 16, y2: 34, color: c })
    canvas.drawLine({ x1: 16, y1: 34, x2: 10, y2: 26, color: c })
    canvas.drawLine({ x1: 16, y1: 34, x2: 22, y2: 26, color: c })
    return
  }

  if (mod.includes('right')) {
    canvas.drawLine({ x1: 16, y1: 38, x2: 16, y2: 20, color: c })
    canvas.drawLine({ x1: 16, y1: 20, x2: 36, y2: 20, color: c })
    canvas.drawLine({ x1: 36, y1: 20, x2: 28, y2: 12, color: c })
    canvas.drawLine({ x1: 36, y1: 20, x2: 28, y2: 28, color: c })
    return
  }

  if (mod.includes('left')) {
    canvas.drawLine({ x1: 32, y1: 38, x2: 32, y2: 20, color: c })
    canvas.drawLine({ x1: 32, y1: 20, x2: 12, y2: 20, color: c })
    canvas.drawLine({ x1: 12, y1: 20, x2: 20, y2: 12, color: c })
    canvas.drawLine({ x1: 12, y1: 20, x2: 20, y2: 28, color: c })
    return
  }

  // Straight / default
  canvas.drawLine({ x1: 24, y1: 38, x2: 24, y2: 10, color: c })
  canvas.drawLine({ x1: 24, y1: 10, x2: 15, y2: 19, color: c })
  canvas.drawLine({ x1: 24, y1: 10, x2: 33, y2: 19, color: c })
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
      style: 'voyager',
      nav: null,
      tileCache: new Map(),
      requestedTiles: new Set(),
      drag: { active: false, lastX: 0, lastY: 0 },
      lastGpsPushAt: 0,
      lastRouteRefreshAt: 0
    },

    onInit() {
      this.geo = new Geolocation()
      this.geoCallback = () => {
        if (this.geo.getStatus() === 'A') {
          const lat = this.geo.getLatitude()
          const lon = this.geo.getLongitude()
          if (typeof lat === 'number' && typeof lon === 'number' && !isNaN(lat) && !isNaN(lon)) {
            this.onGpsFix(lat, lon)
          }
        }
      }
      this.gestureCallback = (ev) => {
        // Keep drag-right on map from accidentally closing the app; physical Back button exits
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
        color: BG_COLORS.voyager
      })

      this.tileWidgets = []
      for (let i = 0; i < 9; i++) {
        const img = hmUI.createWidget(hmUI.widget.IMG, {
          x: 0,
          y: 0,
          w: TILE_SIZE,
          h: TILE_SIZE,
          src: ''
        })
        img.setProperty(hmUI.prop.VISIBLE, false)
        this.tileWidgets.push(img)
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
      })

      this.mapCanvas.addEventListener(hmUI.event.MOVE, (info) => {
        if (!this.state.drag.active) return
        const dx = info.x - this.state.drag.lastX
        const dy = info.y - this.state.drag.lastY
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return
        this.state.drag.lastX = info.x
        this.state.drag.lastY = info.y
        this.state.followGps = false

        const curPx = latLonToPixel(this.state.centerLat, this.state.centerLon, this.state.zoom)
        const nextGeo = pixelToLatLon(curPx.x - dx, curPx.y - dy, this.state.zoom)
        this.state.centerLat = nextGeo.lat
        this.state.centerLon = nextGeo.lon
        this.renderMap()
        this.updateHud()
      })

      this.mapCanvas.addEventListener(hmUI.event.CLICK_UP, () => {
        this.state.drag.active = false
      })

      this.buildHud()

      this.geo.start()
      this.geo.onChange(this.geoCallback)

      this.renderMap()
      this.updateHud()
      this.syncFromPhone()
    },

    buildHud() {
      // Top Turn-by-Turn banner (fits safely inside 466px round top chord)
      this.topBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 78,
        y: 18,
        w: 310,
        h: 76,
        radius: 26,
        color: 0x18202c
      })

      this.arrowCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 92,
        y: 32,
        w: 48,
        h: 48
      })
      drawArrowIcon(this.arrowCanvas, 'continue', '')

      this.topPrimary = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 146,
        y: 24,
        w: 226,
        h: 34,
        color: 0xffffff,
        text_size: 26,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      this.topSecondary = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 146,
        y: 56,
        w: 226,
        h: 30,
        color: 0xdbeafe,
        text_size: 19,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'Dang tim GPS...'
      })

      // Right zoom buttons (+ / -)
      this.zoomInBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 386,
        y: 174,
        w: 54,
        h: 54,
        radius: 27,
        normal_color: 0x1e293b,
        press_color: 0x334155,
        color: 0xffffff,
        text_size: 30,
        text: '+',
        click_func: () => this.changeZoom(1)
      })

      this.zoomOutBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 386,
        y: 238,
        w: 54,
        h: 54,
        radius: 27,
        normal_color: 0x1e293b,
        press_color: 0x334155,
        color: 0xffffff,
        text_size: 30,
        text: '-',
        click_func: () => this.changeZoom(-1)
      })

      // Left Recenter GPS button
      this.recenterBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 26,
        y: 206,
        w: 54,
        h: 54,
        radius: 27,
        normal_color: 0x1e293b,
        press_color: 0x1a73e8,
        color: 0xffffff,
        text_size: 24,
        text: 'GPS',
        click_func: () => this.recenterToGps()
      })

      // Bottom ETA / Status pill (tap to refresh route from phone)
      this.bottomBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 93,
        y: 382,
        w: 280,
        h: 58,
        radius: 29,
        normal_color: 0x151b24,
        press_color: 0x263142,
        color: 0xffffff,
        text_size: 20,
        text: 'Z16 • Cho chi duong'
        ,
        click_func: () => this.refreshFromPhone()
      })
    },

    onDestroy() {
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
      if (req.method === 'ROUTE_UPDATE' && req.params) {
        if (req.params.style) this.applyStyle(req.params.style)
        if (req.params.nav) {
          this.state.nav = req.params.nav
          this.state.followGps = false
          this.state.centerLat = this.state.gpsValid ? this.state.gpsLat : req.params.nav.originLat
          this.state.centerLon = this.state.gpsValid ? this.state.gpsLon : req.params.nav.originLon
          if (this.state.gpsValid) this.state.followGps = true
          this.renderMap()
          this.updateHud()
        }
      } else if (req.method === 'ROUTE_CLEAR') {
        this.state.nav = null
        this.renderMap()
        this.updateHud()
      } else if (req.method === 'STYLE_UPDATE' && req.params && req.params.style) {
        this.applyStyle(req.params.style)
        this.renderMap()
      }
    },

    onReceivedFile(fileObj) {
      if (!fileObj) return
      const handleReady = () => {
        const params = fileObj.params || {}
        const key = params.key || `${params.style}_${params.z}_${params.x}_${params.y}`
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
        this.renderTiles()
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
            const key = p.key || `${p.style}_${p.z}_${p.x}_${p.y}`
            this.state.requestedTiles.delete(key)
          }
        })
      }
    },

    applyStyle(style) {
      if (this.state.style === style) return
      this.state.style = style
      this.state.requestedTiles.clear()
      this.bgRect.setProperty(hmUI.prop.COLOR, BG_COLORS[style] || BG_COLORS.voyager)
    },

    syncFromPhone() {
      this.request({ method: 'GET_NAV_STATE', params: {} })
        .then((res) => {
          if (!res) return
          if (res.style) this.applyStyle(res.style)
          if (res.nav) {
            this.state.nav = res.nav
            if (!this.state.gpsValid) {
              this.state.centerLat = res.nav.originLat
              this.state.centerLon = res.nav.originLon
            }
          }
          this.renderMap()
          this.updateHud()
        })
        .catch(() => {})
    },

    refreshFromPhone() {
      if (this.state.gpsValid && this.state.nav) {
        hmUI.showToast({ text: 'Dang cap nhat lo trinh...' })
        this.request({
          method: 'REROUTE_FROM_WATCH',
          params: { lat: this.state.gpsLat, lon: this.state.gpsLon }
        })
          .then((res) => {
            if (res && res.nav) {
              this.state.nav = res.nav
              this.renderMap()
              this.updateHud()
            }
          })
          .catch(() => {})
      } else {
        hmUI.showToast({ text: 'Dang dong bo dien thoai...' })
        this.syncFromPhone()
      }
    },

    onGpsFix(lat, lon) {
      this.state.gpsLat = lat
      this.state.gpsLon = lon
      const wasValid = this.state.gpsValid
      this.state.gpsValid = true

      if (this.state.followGps || !wasValid) {
        this.state.centerLat = lat
        this.state.centerLon = lon
      }

      const now = Date.now()
      if (now - this.state.lastGpsPushAt > 15000) {
        this.state.lastGpsPushAt = now
        this.request({ method: 'UPDATE_WATCH_GPS', params: { lat, lon } }).catch(() => {})
      }

      // If route was calculated from fallback origin before GPS lock, auto-reroute once
      if (!wasValid && this.state.nav && now - this.state.lastRouteRefreshAt > 15000) {
        const d = haversineMeters(lat, lon, this.state.nav.originLat, this.state.nav.originLon)
        if (d > 500) {
          this.state.lastRouteRefreshAt = now
          this.refreshFromPhone()
        }
      }

      this.renderMap()
      this.updateHud()
    },

    changeZoom(delta) {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.state.zoom + delta))
      if (next === this.state.zoom) return
      this.state.zoom = next
      this.renderMap()
      this.updateHud()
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
      this.renderMap()
      this.updateHud()
    },

    renderMap() {
      this.renderTiles()
      this.renderOverlay()
    },

    renderTiles() {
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

      for (let i = 0; i < this.tileWidgets.length; i++) {
        const w = this.tileWidgets[i]
        if (i >= visible.length) {
          w.setProperty(hmUI.prop.VISIBLE, false)
          continue
        }
        const t = visible[i]
        const key = `${style}_${zoom}_${t.tx}_${t.ty}`
        const cached = this.state.tileCache.get(key)

        w.setProperty(hmUI.prop.X, t.sx)
        w.setProperty(hmUI.prop.Y, t.sy)

        if (cached) {
          w.setProperty(hmUI.prop.SRC, cached)
          w.setProperty(hmUI.prop.VISIBLE, true)
        } else {
          w.setProperty(hmUI.prop.VISIBLE, false)
          if (!this.state.requestedTiles.has(key)) {
            this.state.requestedTiles.add(key)
            this.request({
              method: 'GET_TILE',
              params: { z: zoom, x: t.tx, y: t.ty, style }
            }).catch(() => {
              this.state.requestedTiles.delete(key)
            })
          }
        }
      }
    },

    renderOverlay() {
      const { centerLat, centerLon, zoom, nav, gpsLat, gpsLon, gpsValid } = this.state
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

        // Outer route border (Google Maps style)
        this.mapCanvas.setPaint({ color: 0x0d47a1, line_width: 11 })
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]
          const b = pts[i + 1]
          if ((a.x < -80 && b.x < -80) || (a.x > 546 && b.x > 546)) continue
          if ((a.y < -80 && b.y < -80) || (a.y > 546 && b.y > 546)) continue
          this.mapCanvas.drawLine({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: 0x0d47a1 })
        }

        // Inner bright blue route line
        this.mapCanvas.setPaint({ color: 0x2979ff, line_width: 6 })
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]
          const b = pts[i + 1]
          if ((a.x < -80 && b.x < -80) || (a.x > 546 && b.x > 546)) continue
          if ((a.y < -80 && b.y < -80) || (a.y > 546 && b.y > 546)) continue
          this.mapCanvas.drawLine({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: 0x2979ff })
        }

        // Destination pin
        const destPt = toScreen(nav.destLat, nav.destLon)
        if (destPt.x >= -20 && destPt.x <= 486 && destPt.y >= -20 && destPt.y <= 486) {
          this.mapCanvas.drawCircle({ center_x: destPt.x, center_y: destPt.y, radius: 12, color: 0xea4335 })
          this.mapCanvas.drawCircle({ center_x: destPt.x, center_y: destPt.y, radius: 5, color: 0xffffff })
        }
      }

      // Current GPS blue dot
      if (gpsValid) {
        const me = toScreen(gpsLat, gpsLon)
        if (me.x >= -20 && me.x <= 486 && me.y >= -20 && me.y <= 486) {
          this.mapCanvas.drawCircle({ center_x: me.x, center_y: me.y, radius: 14, color: 0x93c5fd })
          this.mapCanvas.drawCircle({ center_x: me.x, center_y: me.y, radius: 10, color: 0xffffff })
          this.mapCanvas.drawCircle({ center_x: me.x, center_y: me.y, radius: 7, color: 0x1a73e8 })
        }
      }
    },

    updateHud() {
      const { nav, gpsValid, gpsLat, gpsLon, zoom, followGps } = this.state
      this.recenterBtn.setProperty(hmUI.prop.COLOR, followGps ? 0x93c5fd : 0xffffff)

      if (!nav) {
        this.topBg.setProperty(hmUI.prop.COLOR, 0x18202c)
        drawArrowIcon(this.arrowCanvas, 'continue', '')
        this.topPrimary.setProperty(hmUI.prop.TEXT, `WearMap • Z${zoom}`)
        this.topSecondary.setProperty(
          hmUI.prop.TEXT,
          gpsValid ? 'GPS san sang • Keo xem map' : 'Dang bat GPS...'
        )
        this.bottomBtn.setProperty(hmUI.prop.TEXT, 'Chon diem den tren app Zepp')
        return
      }

      this.topBg.setProperty(hmUI.prop.COLOR, 0x1a73e8)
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

      const info = maneuverInfo(nextStep.type, nextStep.modifier)
      drawArrowIcon(this.arrowCanvas, nextStep.type, nextStep.modifier)
      this.topPrimary.setProperty(hmUI.prop.TEXT, `${formatDist(stepDist)}`)
      this.topSecondary.setProperty(
        hmUI.prop.TEXT,
        nextStep.name ? `${info.text} • ${nextStep.name}` : info.text
      )

      const totalDist = Math.max(1, nav.distance || 1)
      const remDist = gpsValid ? haversineMeters(gpsLat, gpsLon, nav.destLat, nav.destLon) : nav.distance
      const ratio = Math.min(1, remDist / totalDist)
      const remDur = Math.round((nav.duration || 0) * ratio)

      this.bottomBtn.setProperty(
        hmUI.prop.TEXT,
        `${formatEta(remDur)} • ${formatDist(remDist)}`
      )
    }
  })
)
