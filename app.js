import { BaseApp } from '@zeppos/zml/base-app'
import { localStorage } from '@zos/storage'

App(
  BaseApp({
    globalData: {},
    onCreate() {
      this.globalData.lastMapFilePath = ''
      try {
        localStorage.setItem('wearmap_ui_open', '1')
      } catch (e) {}
    },
    onDestroy() {
      try {
        localStorage.setItem('wearmap_ui_open', '0')
      } catch (e) {}
    }
  })
)
