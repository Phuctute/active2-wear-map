import * as ble from '@zos/ble'
import { notify } from '@zos/notification'
import { launchApp, setLaunchAppTimeout } from '@zos/router'
import { localStorage } from '@zos/storage'

const APP_ID = 24821
const PAGE_URL = 'page/index'

function decodeUtf8Slice(buf, startByte) {
  try {
    const view = new Uint8Array(buf, startByte)
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(view).toString('utf8')
    }
    let raw = ''
    for (let i = 0; i < view.length; i++) {
      raw += String.fromCharCode(view[i])
    }
    try {
      return decodeURIComponent(escape(raw))
    } catch (_e) {
      return raw
    }
  } catch (e) {
    return ''
  }
}

function tryExtractNavPayload(data) {
  try {
    if (!data || data.byteLength <= 84) return null
    const view = new Uint8Array(data)
    // ZML header: flag=1, version=1, type=4 (DATA), payload starts after 16+66=82 bytes
    if (view[0] !== 1 || view[2] !== 4) return null
    const raw = decodeUtf8Slice(data, 82)
    const idx = raw.indexOf('{')
    if (idx === -1) return null
    const parsed = JSON.parse(raw.slice(idx))
    if (parsed && parsed.method === 'NAV_UPDATE' && parsed.params) {
      return parsed.params
    }
  } catch (e) {}
  return null
}

AppService({
  state: {
    wasActive: false,
    bleListening: false,
    notifyTimer: null
  },

  onInit(params) {
    const p = String(params || '')
    if (p.includes('open=1')) {
      this.openHudNow()
      return
    }
    this.startBleStandby()
  },

  onDestroy() {
    this.stopBleStandby()
    if (this.state.notifyTimer) {
      clearTimeout(this.state.notifyTimer)
      this.state.notifyTimer = null
    }
  },

  openHudNow() {
    this.stopBleStandby()
    try {
      launchApp({ appId: APP_ID, url: PAGE_URL })
    } catch (e) {}
    try {
      setLaunchAppTimeout({ appId: APP_ID, url: PAGE_URL, delay: 250 })
    } catch (e) {}
  },

  startBleStandby() {
    if (this.state.bleListening) return
    try {
      if (localStorage.getItem('wearmap_ui_open') === '1') return
    } catch (e) {}

    this.state.bleListening = true
    try {
      ble.createConnect((_idx, data) => {
        try {
          if (localStorage.getItem('wearmap_ui_open') === '1') {
            this.stopBleStandby()
            return
          }
        } catch (e) {}

        const nav = tryExtractNavPayload(data)
        if (!nav) return
        if (!nav.active) {
          this.state.wasActive = false
          return
        }
        if (this.state.wasActive) return
        this.state.wasActive = true
        this.handleNavigationStarted(nav)
      })
    } catch (e) {
      this.state.bleListening = false
    }
  },

  stopBleStandby() {
    if (!this.state.bleListening) return
    this.state.bleListening = false
    try {
      ble.disConnect()
    } catch (e) {}
  },

  handleNavigationStarted(nav) {
    this.openHudNow()
    if (this.state.notifyTimer) {
      clearTimeout(this.state.notifyTimer)
    }
    // If watch OS blocks silent foreground launch from background service, fall back to a 1-tap action alert
    this.state.notifyTimer = setTimeout(() => {
      this.state.notifyTimer = null
      let uiOpen = false
      try {
        uiOpen = localStorage.getItem('wearmap_ui_open') === '1'
      } catch (e) {}
      if (uiOpen) return
      const summary = [nav.distNext, nav.street].filter(Boolean).join(' • ') || 'Google Maps đang dẫn đường'
      try {
        notify({
          title: 'WearMap • Đang dẫn đường',
          content: summary,
          vibrate: 5,
          actions: [
            {
              text: 'Mở HUD',
              file: 'app-service/index',
              param: 'open=1'
            }
          ]
        })
      } catch (e) {}
    }, 1300)
  }
})
