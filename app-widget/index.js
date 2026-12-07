import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { push } from '@zos/router'
import {
  parseDistMeters,
  getUrgencyTheme,
  drawTurnArrow,
  getRoundaboutExit,
  maneuverFallbackLabel
} from '../utils/nav-ui'

const CARD_H = 176

AppWidget(
  BasePage({
    state: {
      live: null,
      bridgeConnected: false,
      lastArrowKey: ''
    },

    onInit() {},

    onDataRestore() {},

    build() {
      let cardW = 416
      try {
        hmUI.setAppWidgetSize({ h: CARD_H })
        const sz = hmUI.getAppWidgetSize()
        if (sz && typeof sz.w === 'number' && sz.w > 100) {
          cardW = sz.w
        }
      } catch (e) {}

      this.cardBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: cardW,
        h: CARD_H,
        radius: 28,
        color: 0x0d131f
      })

      hmUI.createWidget(hmUI.widget.STROKE_RECT, {
        x: 0,
        y: 0,
        w: cardW,
        h: CARD_H,
        radius: 28,
        line_width: 2,
        color: 0x1e293b
      })

      this.arrowCanvas = hmUI.createWidget(hmUI.widget.CANVAS, {
        x: 14,
        y: 44,
        w: 88,
        h: 88
      })
      drawTurnArrow(this.arrowCanvas, 88, false, 'straight', getUrgencyTheme(false, 'straight', null), 0x0d131f)
      this.state.lastArrowKey = '0|straight|idle'

      this.roundaboutExitText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 40,
        y: 72,
        w: 36,
        h: 30,
        color: 0xffffff,
        text_size: 21,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: ''
      })

      const textX = 112
      const textW = Math.max(160, cardW - textX - 16)

      this.distText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: textX,
        y: 12,
        w: textW,
        h: 48,
        color: 0xffffff,
        text_size: 38,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'WearMap'
      })

      this.streetText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: textX,
        y: 62,
        w: textW,
        h: 62,
        color: 0xe2e8f0,
        text_size: 23,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Mở Google Maps trên ĐT'
      })

      this.etaText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: textX,
        y: 128,
        w: textW,
        h: 34,
        color: 0x22c55e,
        text_size: 24,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text: 'Chờ đồng bộ...'
      })

      const openFull = () => {
        try {
          push({ url: 'page/index' })
        } catch (e) {}
      }
      this.cardBg.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.arrowCanvas.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.roundaboutExitText.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.distText.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.streetText.addEventListener(hmUI.event.CLICK_UP, openFull)
      this.etaText.addEventListener(hmUI.event.CLICK_UP, openFull)

      this.renderCard()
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
            this.renderCard()
          }
        })
        .catch(() => {})
    },

    applyState(payload) {
      if (typeof payload.bridgeConnected === 'boolean') {
        this.state.bridgeConnected = payload.bridgeConnected
      }
      this.state.live = payload
      this.renderCard()
    },

    renderCard() {
      const live = this.state.live
      const active = Boolean(live && live.active)
      const maneuver = (live && live.maneuver) || 'straight'
      const meters = active ? parseDistMeters(live.distNext) : null
      const theme = getUrgencyTheme(active, maneuver, meters)

      const arrowKey = `${active ? 1 : 0}|${maneuver}|${theme.tier}`
      if (arrowKey !== this.state.lastArrowKey) {
        this.state.lastArrowKey = arrowKey
        drawTurnArrow(this.arrowCanvas, 88, active, maneuver, theme, 0x0d131f)
      }
      this.roundaboutExitText.setProperty(hmUI.prop.TEXT, active ? getRoundaboutExit(maneuver) : '')

      if (!active) {
        this.distText.setProperty(hmUI.prop.COLOR, 0xffffff)
        this.distText.setProperty(hmUI.prop.TEXT, 'WearMap')
        this.streetText.setProperty(hmUI.prop.TEXT, 'Mở Google Maps trên ĐT')
        this.etaText.setProperty(hmUI.prop.COLOR, this.state.bridgeConnected ? 0x22c55e : 0x94a3b8)
        this.etaText.setProperty(hmUI.prop.TEXT, this.state.bridgeConnected ? 'Đã kết nối Bridge' : 'Chờ Bridge')
        return
      }

      const primaryVal = live.distNext || maneuverFallbackLabel(maneuver)
      const rawStreet = (live.street || '').trim()
      const streetVal =
        !rawStreet || rawStreet.toLowerCase() === primaryVal.toLowerCase()
          ? live.distNext
            ? 'Theo tuyến đường'
            : 'Chuẩn bị chuyển hướng'
          : rawStreet

      this.distText.setProperty(hmUI.prop.COLOR, theme.distColor)
      this.distText.setProperty(hmUI.prop.TEXT, primaryVal)
      this.streetText.setProperty(hmUI.prop.TEXT, streetVal)
      const etaLine = [live.eta, live.remDist, live.arrival].filter(Boolean).join(' · ')
      this.etaText.setProperty(hmUI.prop.COLOR, 0x22c55e)
      this.etaText.setProperty(hmUI.prop.TEXT, etaLine || 'Đang dẫn đường')
    }
  })
)
