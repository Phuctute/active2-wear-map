AppSettingsPage({
  build(props) {
    const { settingsStorage } = props
    const readBool = (k, def = true) => {
      const raw = settingsStorage.getItem(k)
      return raw === null || raw === undefined ? def : raw === true || raw === 'true'
    }
    const bridgeStatus =
      settingsStorage.getItem('bridge_status') ||
      'Chưa kết nối WearMap Bridge (mở Google Maps hoặc WearMap trên Android)'

    return View(
      {
        style: {
          padding: '16px',
          backgroundColor: '#f8fafc',
          color: '#0f172a',
          minHeight: '100vh'
        }
      },
      [
        Section(
          {
            title: 'WearMap Nav v7.0 — Google Maps + Mini-Map'
          },
          [
            Toggle({
              label: 'Tự động đồng bộ Google Maps',
              settingsKey: 'bridge_enabled',
              value: readBool('bridge_enabled', true)
            }),
            Toggle({
              label: 'Hiển thị nền Mini-map trên đồng hồ',
              settingsKey: 'map_enabled',
              value: readBool('map_enabled', true)
            }),
            Toggle({
              label: 'Tự bật / nhắc mở HUD khi chạy Maps',
              settingsKey: 'auto_wake',
              value: readBool('auto_wake', true)
            }),
            Toggle({
              label: 'Rung cổ tay khi sắp rẽ',
              settingsKey: 'vib_enabled',
              value: readBool('vib_enabled', true)
            }),
            Text(
              {
                paragraph: true,
                style: { color: '#0369a1', fontSize: '13px', marginTop: '8px' }
              },
              bridgeStatus
            )
          ]
        )
      ]
    )
  }
})
