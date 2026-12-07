import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { Geolocation, Time } from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { onGesture, offGesture, onDigitalCrown, GESTURE_RIGHT } from '@zos/interaction'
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
const FRAME_W = 464
const FRAME_H = 416
const FRAME_BASE_X = 1
const FRAME_BASE_Y = 0
const FALLBACK_HALF = 128
const MIN_ZOOM = 12
const MAX_ZOOM = 18
const DEFAULT_ZOOM = 16
const DEFAULT_LAT = 21.0285
const DEFAULT_LON = 105.8542

const BG_COLORS = {
  dark: 0x0b101a,
  voyager: 0xe8ecf2,
  osm: 0x101820
}

function rotatePoint(vx, vy, deg) {
  if (!deg) return { x: vx, y: vy }
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return {
    x: vx * cos - vy * sin,
    y: vx * sin + vy * cos
  }
}

function angularDiff(a, b) {
  return Math.abs((((a || 0) - (b || 0) + 540) % 360) - 180)
}

function drawArrowIcon(canvas, type, modifier) {
  canvas.clear({ x: 0, y: 0, w: 46, h: 46 })
  const c = 0xffffff
  canvas.setPaint({ color: c, line_width: 4 })

  const m = `${type || ''} ${modifier || ''}`.toLowerCase()
  if (m.includes('arrive')) {
    canvas.drawCircle({ center_x: 23, center_y: 17, radius: 9, color: 0xea4335 })
    canvas.drawCircle({ center_x: 23, center_y: 17, radius: 3, color: c })
    canvas.drawLine({ x1: 23, y1: 26, x2: 23, y2: 39, color: c })
    return
  }

  if (m.includes('uturn')) {
    canvas.drawLine({ x1: 31, y1: 37, x2: 31, y2: 15, color: c })
    canvas.drawLine({ x1: 31, y1: 15, x2: 15, y2: 15, color: c })
    canvas.drawLine({ x1: 15, y1: 15, x2: 15, y2: 34, color: c })
    canvas.drawLine({ x1: 15, y1: 34, x2: 9, y2: 27, color: c })
    canvas.drawLine({ x1: 15, y1: 34, x2: 21, y2: 27, color: c })
    return
  }

  if (m.includes('slight right')) {
    canvas.drawLine({ x1: 15, y1: 37, x2: 15, y2: 25, color: c })
    canvas.drawLine({ x1: 15, y1: 25, x2: 34, y2: 10, color: c })
    canvas.drawLine({ x1: 34, y1: 10, x2: 23, y2: 10, color: c })
    canvas.drawLine({ x1: 34, y1: 10, x2: 34, y2: 21, color: c })
    return
  }

  if (m.includes('slight left')) {
    canvas.drawLine({ x1: 31, y1: 37, x2: 31, y2: 25, color: c })
    canvas.drawLine({ x1: 31, y1: 25, x2: 12, y2: 10, color: c })
    canvas.drawLine({ x1: 12, y1: 10, x2: 23, y2: 10, color: c })
    canvas.drawLine({ x1: 12, y1: 10, x2: 12, y2: 21, color: c })
    return
  }

  if (m.includes('right')) {
    canvas.drawLine({ x1: 13, y1: 37, x2: 13, y2: 18, color: c })
    canvas.drawLine({ x1: 13, y1: 18, x2: 36, y2: 18, color: c })
    canvas.drawLine({ x1: 36, y1: 18, x2: 26, y2: 8, color: c })
    canvas.drawLine({ x1: 36, y1: 18, x2: 26, y2: 28, color: c })
    return
  }

  if (m.includes('left')) {
    canvas.drawLine({ x1: 33, y1: 37, x2: 33, y2: 18, color: c })
    canvas.drawLine({ x1: 33, y1: 18, x2: 10, y2: 18, color: c })
    canvas.drawLine({ x1: 10, y1: 18, x2: 20, y2: 8, color: c })
    canvas.drawLine({ x1: 10, y1: 18, x2: 20, y2: 28, color: c })
    return
  }

  canvas.drawLine({ x1: 23, y1: 38, x2: 23, y2: 8, color: c })
  canvas.drawLine({ x1: 23, y1: 8, x2: 13, y2: 18, color: c })
  canvas.drawLine({ x1: 23, y1: 8, x2: 33, y2: 18, color: c })
}

function drawLeftActionIcon(canvas, mode) {
  canvas.clear({ x: 0, y: 0, w: 32, h: 32 })
  if (mode === 'close') {
    canvas.setPaint({ color: 0xffffff, line_width: 3 })
    canvas.drawLine({ x1: 9, y1: 9, x2: 23, y2: 23, color: 0xffffff })
    canvas.drawLine({ x1: 23, y1: 9, x2: 9, y2: 23, color: 0xffffff })
    return
  }

  const c = mode === 'recenter' ? 0x38bdf8 : 0xcbd5e1
  canvas.setPaint({ color: c, line_width: 2 })
  canvas.drawCircle({ center_x: 16, center_y: 16, radius: 6, color: c })
  canvas.drawCircle({ center_x: 16, center_y: 16, radius: 4, color: 0x111927 })
  canvas.drawCircle({ center_x: 16, center_y: 16, radius: 2, color: c })
  canvas.drawLine({ x1: 16, y1: 4, x2: 16, y2: 8, color: c })
  canvas.drawLine({ x1: 16, y1: 24, x2: 16, y2: 28, color: c })
  canvas.drawLine({ x1: 4, y1: 16, x2: 8, y2: 16, color: c })
  canvas.drawLine({ x1: 24, y1: 16, x2: 28, y2: 16, color: c })
}

function drawHeadingMarker(canvas, sx, sy, bearing) {
  canvas.drawCircle({ center_x: sx, center_y: sy, radius: 21, color: 0xffffff })
  canvas.drawCircle({ center_x: sx, center_y: sy, radius: 17, color: 0x2563eb })

  const rad = ((bearing || 0) * Math.PI) / 180
  const tipX = Math.round(sx + Math.sin(rad) * 10)
  const tipY = Math.round(sy - Math.cos(rad) * 10)
  const leftRad = rad + (Math.PI * 3) / 4
  const rightRad = rad - (Math.PI * 3) / 4
  const lx = Math.round(sx + Math.sin(leftRad) * 8)
  const ly = Math.round(sy - Math.cos(leftRad) * 8)
  const rx = Math.round(sx + Math.sin(rightRad) * 8)
  const ry = Math.round(sy - Math.cos(rightRad) * 8)

  canvas.setPaint({ color: 0xffffff, line_width: 3 })
  canvas.drawLine({ x1: lx, y1: ly, x2: tipX, y2: tipY, color: 0xffffff })
  canvas.drawLine({ x1: rx, y1: ry, x2: tipX, y2: tipY, color: 0xffffff })
  canvas.drawLine({ x1: lx, y1: ly, x2: sx, y2: sy - Math.round(Math.cos(rad) * 2), color: 0xffffff })
  canvas.drawLine({ x1: rx, y1: ry, x2: sx, y2: sy - Math.round(Math.cos(rad) * 2), color: 0xffffff })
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
      routeVersion: 0,
      activeSlot: 0,
      frameMeta: {
        ready: false,
        lat: DEFAULT_LAT,
        lon: DEFAULT_LON,
        zoom: DEFAULT_ZOOM,
        bearing: 0,
        rot: 0,
        anchorY: 208,
        fallback: false,
        filePath: ''
      },
      lastReqId: 0,
      lastFrameReqAt: 0,
      lastFrameReqLat: 0,
      lastFrameReqLon: 0,
      lastFrameReqZoom: 0,
      lastFrameReqStyle: '',
      lastFrameReqRot: -1,
      lastFrameReqBearing: 0,
      lastFrameReqRouteVer: -1,
      drag: { active: false, lastX: 0, lastY: 0, lastDrawAt: 0 },
      crownAcc: 0,
      lastCrownZoomAt: 0,
      lastActionTapAt: 0,
      lastGpsPushAt: 0,
      lastRouteRefreshAt: 0,
      lastOverlaySig: '',
      lastArrowKey: '',
      lastLeftIconKey: '',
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

      this.mapSlots = []
      for (let i = 0; i < 2; i++) {
        const w = hmUI.createWidget(hmUI.widget.IMG, {
          x: FRAME_BASE_X,
          y: FRAME_BASE_Y,
          w: FRAME_W,
          h: FRAME_H,
          src: ''
        })
        w.setProperty(hmUI.prop.VISIBLE, false)
        this.mapSlots.push({ w, x: FRAME_BASE_X, y: FRAME_BASE_Y, vis: false })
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
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return

        const mapBearing = this.getActiveMapBearing()
        const delta = rotatePoint(-dx, -dy, mapBearing)

        this.state.drag.lastX = info.x
        this.state.drag.lastY = info.y
        this.state.followGps = false

        const curPx = latLonToPixel(this.state.centerLat, this.state.centerLon, this.state.zoom)
        const nextGeo = pixelToLatLon(curPx.x + delta.x, curPx.y + delta.y, this.state.zoom)
        this.state.centerLat = nextGeo.lat
        this.state.centerLon = nextGeo.lon

        const now = Date.now()
        if (now - this.state.drag.lastDrawAt >= 33) {
          this.state.drag.lastDrawAt = now
          this.shiftActiveFrame()
          this.renderOverlay()
          this.updateHud()
        }
      })

      this.mapCanvas.addEventListener(hmUI.event.CLICK_UP, () => {
        if (!this.state.drag.active) return
        this.state.drag.active = false
        this.shiftActiveFrame()
        this.renderOverlay()
        this.updateHud()
        this.requestFrameIfNeeded(true)
      })

      this.buildHud()

      try {
        onDigitalCrown({
          callback: (_key, degree) => {
            if (typeof degree !== 'number' || degree === 0) return
            this.state.crownAcc += degree
            const now = Date.now()
            if (Math.abs(this.state.crownAcc) >= 15 && now - this.state.lastCrownZoomAt >= 350) {
              const dir = this.state.crownAcc > 0 ? 1 : -1
              this.state.crownAcc = 0
              this.state.lastCrownZoomAt = now
              this.changeZoom(dir)
            }
          }
        })
      } catch (e) {}

      this.geo.start()
      this.geo.onChange(this.geoCallback)

      this.state.clockTimer = setInterval(() => {
        this.updateClock()
      }, 15000)

      this.shiftActiveFrame()
      this.renderOverlay()
      this.updateHud()
      this.requestFrameIfNeeded(true)
      this.syncFromPhone()
      this.request({ method: 'START_LIVE_SYNC', params: {} }).catch(() => {})
    },

    buildHud() {
      // Top borderless Wear OS pill [ETA | 10:45]
      this.topBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 108,
        y: 10,
        w: 250,
        h: 42,
        radius: 22,
        color: 0x0d1421
      })

      this.topEtaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 126,
        y: 13,
        w: 128,
        h: 36,
        color: 0x5eb5ff,
        text_size: 26,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'Z16'
      })

      this.topClockText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 254,
        y: 13,
        w: 88,
        h: 36,
        color: 0xffffff,
        text_size: 26,
        align_h: hmUI.align.RIGHT,
        align_v: hmUI.align.CENTER_V,
        text: this.getClockStr()
      })

      // Left circular button with vector icon (eliminates missing glyph box)
      this.leftActionBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 14,
        y: 205,
        w: 52,
        h: 52,
        radius: 26,
        normal_color: 0x111927,
        press_color: 0x243247,
        color: 0xffffff,
        text_size: 16,
        text: '',
        click_func: () => this.onLeftAction()
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 14,
        y: 205,
        w: 52,
        h: 52,
        radius: 26,
        line_width: 2,
        color: 0x283548
      })
      this.leftIconCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 24,
        y: 215,
        w: 32,
        h: 32
      })
      this.leftIconCanvas.addEventListener(hmUI.event.CLICK_UP, () => this.onLeftAction())
      drawLeftActionIcon(this.leftIconCanvas, 'idle')
      this.state.lastLeftIconKey = 'idle'

      // Right separate Wear OS zoom buttons (+ and -)
      this.zoomInBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 404,
        y: 170,
        w: 46,
        h: 46,
        radius: 23,
        normal_color: 0x111927,
        press_color: 0x243247,
        color: 0xffffff,
        text_size: 28,
        text: '+',
        click_func: () => this.changeZoom(1)
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 404,
        y: 170,
        w: 46,
        h: 46,
        radius: 23,
        line_width: 2,
        color: 0x283548
      })

      this.zoomOutBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 404,
        y: 228,
        w: 46,
        h: 46,
        radius: 23,
        normal_color: 0x111927,
        press_color: 0x243247,
        color: 0xffffff,
        text_size: 28,
        text: '-',
        click_func: () => this.changeZoom(-1)
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 404,
        y: 228,
        w: 46,
        h: 46,
        radius: 23,
        line_width: 2,
        color: 0x283548
      })

      // Bottom elevated Wear OS Turn-by-Turn card
      this.bottomCardBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 54,
        y: 350,
        w: 358,
        h: 86,
        radius: 43,
        color: 0x111927
      })
      this.bottomCardBorder = hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 54,
        y: 350,
        w: 358,
        h: 86,
        radius: 43,
        line_width: 2,
        color: 0x283548
      })

      this.arrowCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 72,
        y: 370,
        w: 46,
        h: 46
      })
      drawArrowIcon(this.arrowCanvas, 'straight', '')
      this.state.lastArrowKey = 'straight|'

      this.bottomPrimary = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 128,
        y: 357,
        w: 266,
        h: 36,
        color: 0xffffff,
        text_size: 28,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      this.bottomSecondary = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 128,
        y: 394,
        w: 266,
        h: 28,
        color: 0x93c5fd,
        text_size: 19,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'Đang đồng bộ...'
      })

      this.bottomCardBg.addEventListener(hmUI.event.CLICK_UP, () => this.refreshFromPhone())
      this.bottomPrimary.addEventListener(hmUI.event.CLICK_UP, () => this.refreshFromPhone())
      this.bottomSecondary.addEventListener(hmUI.event.CLICK_UP, () => this.refreshFromPhone())
    },

    isNavigating() {
      return Boolean(this.state.nav || (this.state.liveNav && this.state.liveNav.active))
    },

    isHeadingUp() {
      return this.state.followGps && this.isNavigating()
    },

    getAnchorY() {
      return this.isHeadingUp() ? 244 : 208
    },

    getActiveMapBearing() {
      const fm = this.state.frameMeta
      if (fm.ready && fm.rot === 1 && fm.zoom === this.state.zoom) {
        return fm.bearing || 0
      }
      return 0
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
          this.state.routeVersion += 1
          this.state.centerLat = this.state.gpsValid ? this.state.gpsLat : req.params.nav.originLat
          this.state.centerLon = this.state.gpsValid ? this.state.gpsLon : req.params.nav.originLon
          this.state.followGps = true
          this.state.lastOverlaySig = ''
          this.shiftActiveFrame()
          this.renderOverlay()
          this.updateHud()
          this.requestFrameIfNeeded(true)
        }
      } else if (req.method === 'ROUTE_CLEAR') {
        this.state.nav = null
        this.state.routeVersion += 1
        this.state.lastOverlaySig = ''
        this.shiftActiveFrame()
        this.renderOverlay()
        this.updateHud()
        this.requestFrameIfNeeded(true)
      } else if (req.method === 'STYLE_UPDATE' && req.params && req.params.style) {
        this.applyStyle(req.params.style)
        this.shiftActiveFrame()
        this.requestFrameIfNeeded(true)
      }
    },

    applyLiveUpdate(live) {
      const wasActive = Boolean(this.state.liveNav && this.state.liveNav.active)
      this.state.liveNav = live
      if (typeof live.bearing === 'number' && !isNaN(live.bearing)) {
        this.state.bearing = live.bearing
      }
      const nowActive = Boolean(live.active)
      if (typeof live.lat === 'number' && typeof live.lon === 'number' && (live.lat !== 0 || live.lon !== 0)) {
        this.onGpsFix(live.lat, live.lon, 'phone')
        if (wasActive !== nowActive) this.requestFrameIfNeeded(true)
        return
      }
      this.shiftActiveFrame()
      this.renderOverlay()
      this.updateHud()
      if (wasActive !== nowActive) this.requestFrameIfNeeded(true)
    },

    onReceivedFile(fileObj) {
      if (!fileObj) return
      const handleReady = () => {
        const p = fileObj.params || {}
        const newPath = fileObj.filePath
        if (!newPath) return

        if (p.style && p.style !== this.state.style) {
          try { rmSync(newPath) } catch (e) {}
          return
        }

        const oldPath = this.state.frameMeta.filePath
        const backIdx = this.state.activeSlot === 0 ? 1 : 0
        const frontSlot = this.mapSlots[this.state.activeSlot]
        const backSlot = this.mapSlots[backIdx]

        this.state.frameMeta = {
          ready: true,
          lat: parseFloat(p.lat) || this.state.centerLat,
          lon: parseFloat(p.lon) || this.state.centerLon,
          zoom: parseInt(p.z || this.state.zoom, 10),
          bearing: parseFloat(p.b) || 0,
          rot: p.rot === '1' ? 1 : 0,
          anchorY: parseInt(p.ay || 208, 10),
          style: p.style || this.state.style,
          fallback: p.fallback === '1',
          filePath: newPath
        }

        backSlot.w.setProperty(hmUI.prop.SRC, newPath)
        this.state.activeSlot = backIdx
        this.shiftSlot(backSlot)

        if (!backSlot.vis) {
          backSlot.w.setProperty(hmUI.prop.VISIBLE, true)
          backSlot.vis = true
        }
        if (frontSlot.vis) {
          frontSlot.w.setProperty(hmUI.prop.VISIBLE, false)
          frontSlot.vis = false
        }

        if (oldPath && oldPath !== newPath) {
          try { rmSync(oldPath) } catch (e) {}
        }

        this.state.lastOverlaySig = ''
        this.renderOverlay()
      }

      if (fileObj.readyState === 'transferred') {
        handleReady()
      } else {
        fileObj.on('change', (ev) => {
          const ready = (ev && ev.data && ev.data.readyState) || fileObj.readyState
          if (ready === 'transferred') {
            handleReady()
          }
        })
      }
    },

    applyStyle(style) {
      if (this.state.style === style) return
      this.state.style = style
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
            this.state.routeVersion += 1
            if (!this.state.gpsValid) {
              this.state.centerLat = res.nav.originLat
              this.state.centerLon = res.nav.originLon
            }
          }
          this.state.lastOverlaySig = ''
          this.shiftActiveFrame()
          this.renderOverlay()
          this.updateHud()
          this.requestFrameIfNeeded(true)
        })
        .catch(() => {})
    },

    refreshFromPhone() {
      if (this.state.gpsValid && this.state.nav) {
        hmUI.showToast({ text: this.state.nav.destName || 'Cập nhật lộ trình...' })
        this.request({
          method: 'REROUTE_FROM_WATCH',
          params: { lat: this.state.gpsLat, lon: this.state.gpsLon }
        })
          .then((res) => {
            if (res && res.nav) {
              this.state.nav = res.nav
              this.state.routeVersion += 1
              this.state.lastOverlaySig = ''
              this.shiftActiveFrame()
              this.renderOverlay()
              this.updateHud()
              this.requestFrameIfNeeded(true)
            }
          })
          .catch(() => {})
      } else {
        hmUI.showToast({ text: 'Đang đồng bộ...' })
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

      this.shiftActiveFrame()
      this.renderOverlay()
      this.updateHud()
      this.requestFrameIfNeeded(!wasValid)
    },

    changeZoom(delta) {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.state.zoom + delta))
      if (next === this.state.zoom) return
      this.state.zoom = next
      this.state.lastOverlaySig = ''
      this.shiftActiveFrame()
      this.renderOverlay()
      this.updateHud()
      this.requestFrameIfNeeded(true)
    },

    onLeftAction() {
      const now = Date.now()
      if (now - this.state.lastActionTapAt < 300) return
      this.state.lastActionTapAt = now

      if (!this.state.followGps) {
        this.recenterToGps()
        return
      }
      if (this.isNavigating()) {
        this.state.nav = null
        if (this.state.liveNav) this.state.liveNav.active = false
        this.state.routeVersion += 1
        this.state.lastOverlaySig = ''
        this.request({ method: 'CLEAR_ROUTE', params: {} }).catch(() => {})
        this.shiftActiveFrame()
        this.renderOverlay()
        this.updateHud()
        this.requestFrameIfNeeded(true)
        hmUI.showToast({ text: 'Đã tắt lộ trình' })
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
      this.shiftActiveFrame()
      this.renderOverlay()
      this.updateHud()
      this.requestFrameIfNeeded(true)
    },

    shiftActiveFrame() {
      const active = this.mapSlots[this.state.activeSlot]
      this.shiftSlot(active)
    },

    shiftSlot(slot) {
      const fm = this.state.frameMeta
      if (!fm.ready) return
      if (fm.zoom !== this.state.zoom || (fm.style && fm.style !== this.state.style)) {
        if (slot.vis) {
          slot.w.setProperty(hmUI.prop.VISIBLE, false)
          slot.vis = false
        }
        return
      }

      if (!slot.vis) {
        slot.w.setProperty(hmUI.prop.VISIBLE, true)
        slot.vis = true
      }

      const curAnchorY = this.getAnchorY()
      const cpx = latLonToPixel(this.state.centerLat, this.state.centerLon, this.state.zoom)
      const fpx = latLonToPixel(fm.lat, fm.lon, this.state.zoom)
      const rotDeg = fm.rot === 1 ? -fm.bearing : 0
      const r = rotatePoint(fpx.x - cpx.x, fpx.y - cpx.y, rotDeg)

      const baseX = fm.fallback ? HALF - FALLBACK_HALF : FRAME_BASE_X
      const baseAnchorOffsetY = fm.fallback ? FALLBACK_HALF : fm.anchorY
      const nx = Math.round(baseX + r.x)
      const ny = Math.round(curAnchorY - baseAnchorOffsetY + r.y)

      if (slot.x !== nx) {
        slot.w.setProperty(hmUI.prop.X, nx)
        slot.x = nx
      }
      if (slot.y !== ny) {
        slot.w.setProperty(hmUI.prop.Y, ny)
        slot.y = ny
      }
    },

    requestFrameIfNeeded(force = false) {
      const { centerLat, centerLon, zoom, style, bearing, routeVersion, frameMeta } = this.state
      const rot = this.isHeadingUp() ? 1 : 0
      const ay = this.getAnchorY()
      const now = Date.now()

      if (force && now - this.state.lastFrameReqAt < 120) return
      if (!force && now - this.state.lastFrameReqAt < 900) return

      let need = force || this.state.lastFrameReqAt === 0 || !frameMeta.ready
      if (!need) {
        if (
          zoom !== this.state.lastFrameReqZoom ||
          style !== this.state.lastFrameReqStyle ||
          rot !== this.state.lastFrameReqRot ||
          routeVersion !== this.state.lastFrameReqRouteVer
        ) {
          need = true
        } else {
          const curPx = latLonToPixel(centerLat, centerLon, zoom)
          const refPx = latLonToPixel(this.state.lastFrameReqLat, this.state.lastFrameReqLon, zoom)
          const distSq = (curPx.x - refPx.x) * (curPx.x - refPx.x) + (curPx.y - refPx.y) * (curPx.y - refPx.y)
          if (distSq >= 70 * 70) {
            need = true
          } else if (rot === 1 && angularDiff(bearing, this.state.lastFrameReqBearing) >= 30 && now - this.state.lastFrameReqAt >= 4000) {
            need = true
          }
        }
      }

      if (!need) return

      this.state.lastReqId += 1
      this.state.lastFrameReqAt = now
      this.state.lastFrameReqLat = centerLat
      this.state.lastFrameReqLon = centerLon
      this.state.lastFrameReqZoom = zoom
      this.state.lastFrameReqStyle = style
      this.state.lastFrameReqRot = rot
      this.state.lastFrameReqBearing = bearing
      this.state.lastFrameReqRouteVer = routeVersion

      this.request({
        method: 'GET_MAP_FRAME',
        params: {
          lat: centerLat,
          lon: centerLon,
          z: zoom,
          b: Math.round(bearing || 0),
          s: style,
          rot,
          ay,
          reqId: this.state.lastReqId
        }
      }).catch(() => {})
    },

    renderOverlay() {
      const { centerLat, centerLon, zoom, nav, gpsLat, gpsLon, gpsValid, bearing, frameMeta } = this.state
      const curAnchorY = this.getAnchorY()
      const mapBearing = this.getActiveMapBearing()
      const useFallbackDraw = !frameMeta.ready || frameMeta.fallback || frameMeta.zoom !== zoom
      const sig = `${centerLat.toFixed(5)}_${centerLon.toFixed(5)}_${zoom}_${gpsValid ? 1 : 0}_${gpsLat.toFixed(5)}_${gpsLon.toFixed(5)}_${Math.round(bearing / 5)}_${Math.round(mapBearing / 5)}_${curAnchorY}_${useFallbackDraw ? 1 : 0}_${nav ? nav.updatedAt || 1 : 0}`
      if (sig === this.state.lastOverlaySig) return
      this.state.lastOverlaySig = sig

      const cpx = latLonToPixel(centerLat, centerLon, zoom)
      this.mapCanvas.clear({ x: 0, y: 0, w: SCREEN_SIZE, h: SCREEN_SIZE })

      const toScreen = (lat, lon) => {
        const p = latLonToPixel(lat, lon, zoom)
        const r = rotatePoint(p.x - cpx.x, p.y - cpx.y, -mapBearing)
        return {
          x: Math.round(HALF + r.x),
          y: Math.round(curAnchorY + r.y)
        }
      }

      // Draw vector polyline on canvas ONLY when fallback single-tile mode is active
      if (useFallbackDraw && nav && Array.isArray(nav.points) && nav.points.length >= 2) {
        const pts = nav.points.map(([lat, lon]) => toScreen(lat, lon))

        this.mapCanvas.setPaint({ color: 0x0b3d91, line_width: 12 })
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]
          const b = pts[i + 1]
          if ((a.x < -80 && b.x < -80) || (a.x > 546 && b.x > 546)) continue
          if ((a.y < -80 && b.y < -80) || (a.y > 546 && b.y > 546)) continue
          this.mapCanvas.drawLine({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: 0x0b3d91 })
        }

        this.mapCanvas.setPaint({ color: 0x2979ff, line_width: 7 })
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
        if (me.x >= -24 && me.x <= 490 && me.y >= -24 && me.y <= 490) {
          const chevronBearing = (bearing || 0) - mapBearing
          drawHeadingMarker(this.mapCanvas, me.x, me.y, chevronBearing)
        }
      }
    },

    setBottomCardTheme(isNavigating) {
      if (this.state.lastNavActiveTheme === isNavigating) return
      this.state.lastNavActiveTheme = isNavigating
      if (isNavigating) {
        this.bottomCardBg.setProperty(hmUI.prop.COLOR, 0x0f6a34)
        this.bottomCardBorder.setProperty(hmUI.prop.COLOR, 0x22c55e)
        this.bottomSecondary.setProperty(hmUI.prop.COLOR, 0xd1fae5)
      } else {
        this.bottomCardBg.setProperty(hmUI.prop.COLOR, 0x111927)
        this.bottomCardBorder.setProperty(hmUI.prop.COLOR, 0x283548)
        this.bottomSecondary.setProperty(hmUI.prop.COLOR, 0x93c5fd)
      }
    },

    setArrowIfChanged(type, modifier) {
      const k = `${type || ''}|${modifier || ''}`
      if (k === this.state.lastArrowKey) return
      this.state.lastArrowKey = k
      drawArrowIcon(this.arrowCanvas, type, modifier)
    },

    setLeftIconIfChanged(mode) {
      if (mode === this.state.lastLeftIconKey) return
      this.state.lastLeftIconKey = mode
      drawLeftActionIcon(this.leftIconCanvas, mode)
    },

    updateHud() {
      const { nav, liveNav, gpsValid, gpsLat, gpsLon, zoom, followGps } = this.state
      this.updateClock()

      if (!followGps) {
        this.setLeftIconIfChanged('recenter')
      } else if (this.isNavigating()) {
        this.setLeftIconIfChanged('close')
      } else {
        this.setLeftIconIfChanged('idle')
      }

      if (liveNav && liveNav.active) {
        this.setBottomCardTheme(true)
        this.topEtaText.setProperty(hmUI.prop.TEXT, liveNav.eta || (nav ? formatEtaShort(nav.duration) : 'Đang đi'))
        this.setArrowIfChanged(liveNav.maneuver || 'straight', '')
        this.bottomPrimary.setProperty(hmUI.prop.TEXT, liveNav.distNext || 'Đang dẫn đường')
        const sec = liveNav.street
          ? (liveNav.remDist ? `${liveNav.street} (${liveNav.remDist})` : liveNav.street)
          : (liveNav.remDist || 'Google Maps Live')
        this.bottomSecondary.setProperty(hmUI.prop.TEXT, sec)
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
      this.bottomPrimary.setProperty(hmUI.prop.TEXT, gpsValid ? 'GPS sẵn sàng' : 'Đang tìm GPS...')
      this.bottomSecondary.setProperty(hmUI.prop.TEXT, 'Mở Google Maps trên ĐT')
    }
  })
)
