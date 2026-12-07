import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { push } from '@zos/router'
import { Time } from '@zos/sensor'
import {
  parseDistMeters,
  getUrgencyTheme,
  drawTurnArrow,
  getRoundaboutExit,
  maneuverFallbackLabel
} from '../utils/nav-ui'

const SCREEN_SIZE = 466

SecondaryWidget(
  BasePage({
    state: {
      live: null,
      bridgeConnected: false,
      turnMaxMeters: 500,
      lastCueSig: '',
      lastArrowKey: '',
      lastArcEnd: -999,
      lastArcColor: -1,
      lastClock: ''
    },

    onInit() {
      this.timeSensor = new Time()
    },

    build() {
      this.bgRect = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: SCREEN_SIZE,
        h: SCREEN_SIZE,
        color: 0x000000
      })

      this.arcTrack = hmUI.createWidget(hmUI.widget.ARC, {
        x: 6,
        y: 6,
        w: 454,
        h: 454,
        radius: 227,
        start_angle: -90,
        end_angle: 270,
        line_width: 8,
        color: 0x1a2436
      })

      this.arcFill = hmUI.createWidget(hmUI.widget.ARC, {
        x: 6,
        y: 6,
        w: 454,
        h: 454,
        radius: 227,
        start_angle: -90,
        end_angle: -45,
        line_width: 8,
        color: 0x10b981
      })
      this.arcFill.setProperty(hmUI.prop.VISIBLE, false)

      this.statusDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 180,
        y: 26,
        w: 8,
        h: 8,
        radius: 4,
        color: 0x475569
      })

      this.clockText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 190,
        y: 18,
        w: 86,
        h: 24,
        color: 0x94a3b8,
        text_size: 19,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: this.getClockStr()
      })

      this.heroCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 159,
        y: 48,
        w: 148,
        h: 148
      })
      drawTurnArrow(this.heroCanvas, 148, false, 'straight', getUrgencyTheme(false, 'straight', null))
      this.state.lastArrowKey = '0|straight|idle'

      this.roundaboutExitText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 211,
        y: 101,
        w: 44,
        h: 38,
        color: 0xffffff,
        text_size: 28,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: ''
      })

      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 38,
        y: 200,
        w: 390,
        h: 62,
        color: 0xffffff,
        text_size: 58,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 46,
        y: 268,
        w: 374,
        h: 68,
        radius: 18,
        color: 0x0d131f
      })
      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 46,
        y: 268,
        w: 374,
        h: 68,
        radius: 18,
        line_width: 2,
        color: 0x1e293b
      })
      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 58,
        y: 272,
        w: 350,
        h: 60,
        color: 0xf1f5f9,
        text_size: 25,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Mở Google Maps trên ĐT và bấm Bắt đầu'
      })

      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 78,
        y: 344,
        w: 310,
        h: 38,
        color: 0x22c55e,
        text_size: 32,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chờ đồng bộ...'
      })

      this.tripText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 98,
        y: 386,
        w: 270,
        h: 28,
        color: 0x94a3b8,
        text_size: 19,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: 'Chạm để mở toàn màn hình'
      })

      const openFull = () => {
        try {
          push({ url: 'page/index' })
        } catch (e) {}
      }
      this.bgRect.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.heroCanvas.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.roundaboutExitText.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.distText.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.streetText.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.etaText.addEventListener(hmUI.event.CLICK_UP, openFull)

      this.renderHud()
      this.syncFromPhone()
    },

    onResume() {
      this.syncFromPhone()
      this.request({ method: 'START_LIVE_SYNC', params: {} }).catch(() => {})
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

    getClockStr() {
      try {
        const h = this.timeSensor.getHours()
        const m = this.timeSensor.getMinutes()
        return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`
      } catch (e) {
        return '--:--'
      }
    },

    syncFromPhone() {
      this.request({ method: 'GET_NAV_STATE', params: {} })
        .then((res) => {
          if (!res) return
          if (typeof res.bridgeConnected === 'boolean') {
            this.state.bridgeConnected = res.bridgeConnected
          }
          if (res.live) {
            this.applyState(res.live)
          } else {
            this.renderHud()
          }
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
      const clk = this.getClockStr()
      if (clk !== this.state.lastClock) {
        this.state.lastClock = clk
        this.clockText.setProperty(hmUI.prop.TEXT, clk)
      }

      const live = this.state.live
      const active = Boolean(live && live.active)
      const maneuver = (live && live.maneuver) || 'straight'
      const meters = active ? parseDistMeters(live.distNext) : null
      const theme = getUrgencyTheme(active, maneuver, meters)

      const arrowKey = `${active ? 1 : 0}|${maneuver}|${theme.tier}`
      if (arrowKey !== this.state.lastArrowKey) {
        this.state.lastArrowKey = arrowKey
        drawTurnArrow(this.heroCanvas, 148, active, maneuver, theme)
      }
      this.roundaboutExitText.setProperty(hmUI.prop.TEXT, active ? getRoundaboutExit(maneuver) : '')

      if (!active) {
        if (this.state.lastArcEnd !== -1) {
          this.state.lastArcEnd = -1
          this.arcFill.setProperty(hmUI.prop.VISIBLE, false)
        }
        this.statusDot.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x475569)
        this.distText.setProperty(hmUI.prop.COLOR, 0xffffff)
        this.distText.setProperty(hmUI.prop.TEXT, 'WearMap')
        this.streetText.setProperty(hmUI.prop.TEXT, 'Mở Google Maps trên ĐT và bấm Bắt đầu')
        this.etaText.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x94a3b8)
        this.etaText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Đã kết nối Bridge' : 'Chờ Bridge')
        this.tripText.setProperty(hmUI.prop.TEXT, 'Chạm để mở toàn màn hình')
        return
      }

      const isArrive = String(maneuver).toLowerCase().includes('arrive')
      const progress = isArrive
        ? 1
        : meters !== null
        ? Math.max(0.06, Math.min(1, 1 - meters / Math.max(200, this.state.turnMaxMeters)))
        : 0.15
      const arcEnd = -90 + Math.round(progress * 360)
      if (this.state.lastArcEnd === -1) {
        this.arcFill.setProperty(hmUI.prop.VISIBLE, true)
      }
      if (arcEnd !== this.state.lastArcEnd) {
        this.state.lastArcEnd = arcEnd
        this.arcFill.setProperty(hmUI.prop.END_ANGLE, arcEnd)
      }
      if (theme.ring !== this.state.lastArcColor) {
        this.state.lastArcColor = theme.ring
        this.arcFill.setProperty(hmUI.prop.COLOR, theme.ring)
      }

      const primaryVal = live.distNext || maneuverFallbackLabel(maneuver)
      const rawStreet = (live.street || '').trim()
      const streetVal =
        !rawStreet || rawStreet.toLowerCase() === primaryVal.toLowerCase()
          ? live.distNext
            ? 'Theo tuyến đường Google Maps'
            : 'Chuẩn bị chuyển hướng'
          : rawStreet

      this.statusDot.setProperty(hmUI.prop.COLOR, theme.ring)
      this.distText.setProperty(hmUI.prop.COLOR, theme.distColor)
      this.distText.setProperty(hmUI.prop.TEXT, primaryVal)
      this.streetText.setProperty(hmUI.prop.TEXT, streetVal)

      const topRow = [live.eta, live.arrival].filter(Boolean).join(' · ')
      this.etaText.setProperty(hmUI.prop.COLOR, 0x22c55e)
      this.etaText.setProperty(hmUI.prop.TEXT, topRow || 'Đang dẫn đường')

      this.tripText.setProperty(hmUI.prop.TEXT, live.remDist ? `Còn ${live.remDist}` : 'Chạm để mở toàn màn hình')
    }
  })
)
