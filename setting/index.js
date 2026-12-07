const MODE_OPTIONS = [
  { name: 'Ô tô / Xe máy', value: 'driving' },
  { name: 'Đi bộ', value: 'walking' },
  { name: 'Xe đạp', value: 'cycling' }
]

const STYLE_OPTIONS = [
  { name: 'Google Maps Tối Wear OS (Khuyên dùng)', value: 'dark' },
  { name: 'Google Maps Sáng + Giao thông', value: 'voyager' },
  { name: 'Google Maps Vệ tinh', value: 'osm' }
]

AppSettingsPage({
  build(props) {
    const { settingsStorage } = props
    const destValue = settingsStorage.getItem('dest_input') || ''
    const originValue = settingsStorage.getItem('origin_input') || ''
    const modeValue = settingsStorage.getItem('nav_mode') || 'driving'
    const styleValue = settingsStorage.getItem('map_style') || 'dark'
    const bridgeRaw = settingsStorage.getItem('bridge_enabled')
    const bridgeEnabled = bridgeRaw === null || bridgeRaw === undefined ? true : bridgeRaw === true || bridgeRaw === 'true'
    const bridgeStatus = settingsStorage.getItem('bridge_status') || 'Chưa kết nối WearMap Bridge (mở app WearMap Bridge trên Android)'
    const statusText = settingsStorage.getItem('nav_status') || 'Sẵn sàng. Mở Google Maps hoặc nhập điểm đến bên dưới.'
    const summaryText = settingsStorage.getItem('route_summary') || 'Chưa có lộ trình'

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
            title: 'WearMap v3.2 — Wear OS Google Maps'
          },
          [
            Toggle({
              label: 'Tự động đồng bộ từ Google Maps (WearMap Bridge)',
              settingsKey: 'bridge_enabled',
              value: bridgeEnabled
            }),
            Text(
              {
                paragraph: true,
                style: { color: '#0369a1', fontSize: '12px', marginBottom: '6px' }
              },
              bridgeStatus
            ),
            Select({
              label: 'Giao diện bản đồ',
              settingsKey: 'map_style',
              options: STYLE_OPTIONS,
              value: styleValue
            }),
            Select({
              label: 'Phương tiện',
              settingsKey: 'nav_mode',
              options: MODE_OPTIONS,
              value: modeValue
            })
          ]
        ),
        Section(
          {
            title: 'Hoặc tìm đường thủ công',
            style: { marginTop: '10px' }
          },
          [
            TextInput({
              label: 'Điểm đến',
              placeholder: 'Tên địa điểm, tọa độ, hoặc link Google Maps',
              settingsKey: 'dest_input',
              value: destValue
            }),
            TextInput({
              label: 'Xuất phát (trống = GPS)',
              placeholder: 'Để trống để dùng GPS đồng hồ/điện thoại',
              settingsKey: 'origin_input',
              value: originValue
            })
          ]
        ),
        View(
          {
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              marginTop: '12px'
            }
          },
          [
            Button({
              label: 'Bắt đầu chỉ đường',
              style: {
                backgroundColor: '#1a73e8',
                color: '#ffffff',
                borderRadius: '10px',
                padding: '12px',
                fontWeight: 'bold'
              },
              onClick: () => {
                const dest = (settingsStorage.getItem('dest_input') || '').trim()
                const origin = (settingsStorage.getItem('origin_input') || '').trim()
                const mode = settingsStorage.getItem('nav_mode') || 'driving'
                const style = settingsStorage.getItem('map_style') || 'dark'

                if (!dest) {
                  settingsStorage.setItem('nav_status', 'Vui lòng nhập điểm đến trước.')
                  return
                }

                settingsStorage.setItem('nav_status', 'Đang tìm đường & đồng bộ sang đồng hồ...')
                settingsStorage.setItem(
                  'nav_trigger',
                  JSON.stringify({ dest, origin, mode, style, ts: Date.now() })
                )
              }
            }),
            Button({
              label: 'Xóa lộ trình (Chỉ xem bản đồ)',
              style: {
                backgroundColor: '#334155',
                color: '#f8fafc',
                borderRadius: '10px',
                padding: '10px'
              },
              onClick: () => {
                settingsStorage.setItem('nav_clear', String(Date.now()))
                settingsStorage.setItem('nav_status', 'Đã xóa lộ trình. Đồng hồ đang ở chế độ xem bản đồ.')
                settingsStorage.setItem('route_summary', 'Chưa có lộ trình')
              }
            })
          ]
        ),
        Section(
          {
            title: 'Trạng thái đồng bộ',
            style: { marginTop: '14px' }
          },
          [
            Text(
              {
                paragraph: true,
                style: { color: '#1d4ed8', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }
              },
              summaryText
            ),
            Text(
              {
                paragraph: true,
                style: { color: '#334155', fontSize: '13px' }
              },
              statusText
            )
          ]
        )
      ]
    )
  }
})
