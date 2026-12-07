AppSettingsPage({
  build(props) {
    const { settingsStorage } = props
    const bridgeRaw = settingsStorage.getItem('bridge_enabled')
    const bridgeEnabled = bridgeRaw === null || bridgeRaw === undefined ? true : bridgeRaw === true || bridgeRaw === 'true'
    const vibRaw = settingsStorage.getItem('vib_enabled')
    const vibEnabled = vibRaw === null || vibRaw === undefined ? true : vibRaw === true || vibRaw === 'true'
    const bridgeStatus =
      settingsStorage.getItem('bridge_status') ||
      'Chưa kết nối WearMap Nav Bridge (mở app WearMap trên Android)'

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
            title: 'WearMap Nav v4 — Google Maps Turn-by-Turn'
          },
          [
            Toggle({
              label: 'Tự động đồng bộ Google Maps',
              settingsKey: 'bridge_enabled',
              value: bridgeEnabled
            }),
            Toggle({
              label: 'Rung cổ tay khi sắp rẽ',
              settingsKey: 'vib_enabled',
              value: vibEnabled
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
