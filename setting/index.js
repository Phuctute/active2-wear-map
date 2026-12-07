const MODE_OPTIONS = [
  { name: 'Ô tô / Xe máy', value: 'driving' },
  { name: 'Đi bộ', value: 'walking' },
  { name: 'Xe đạp', value: 'cycling' }
]

const STYLE_OPTIONS = [
  { name: 'Sáng (kiểu Google Maps)', value: 'voyager' },
  { name: 'OpenStreetMap chuẩn', value: 'osm' },
  { name: 'Tối (AMOLED)', value: 'dark' }
]

AppSettingsPage({
  build(props) {
    const { settingsStorage } = props
    const destValue = settingsStorage.getItem('dest_input') || ''
    const originValue = settingsStorage.getItem('origin_input') || ''
    const modeValue = settingsStorage.getItem('nav_mode') || 'driving'
    const styleValue = settingsStorage.getItem('map_style') || 'voyager'
    const statusText = settingsStorage.getItem('nav_status') || 'Sẵn sàng. Nhập điểm đến rồi bấm Bắt đầu.'
    const summaryText = settingsStorage.getItem('route_summary') || 'Chưa có lộ trình'

    return View(
      {
        style: {
          padding: '16px',
          backgroundColor: '#f5f7fa',
          minHeight: '100vh'
        }
      },
      [
        Section(
          {
            title: 'WearMap — Chỉ đường Active 2'
          },
          [
            Text(
              {
                paragraph: true,
                style: { color: '#4a5568', fontSize: '13px', marginBottom: '8px' }
              },
              'Nhập tên địa điểm, tọa độ (21.0285, 105.8542) hoặc dán link Google Maps.'
            ),
            TextInput({
              label: 'Điểm đến',
              placeholder: 'VD: Hồ Hoàn Kiếm, Hà Nội',
              settingsKey: 'dest_input',
              value: destValue
            }),
            TextInput({
              label: 'Xuất phát (trống = GPS đồng hồ)',
              placeholder: 'Để trống để dùng GPS đồng hồ',
              settingsKey: 'origin_input',
              value: originValue
            }),
            Select({
              label: 'Phương tiện',
              settingsKey: 'nav_mode',
              options: MODE_OPTIONS,
              value: modeValue
            }),
            Select({
              label: 'Giao diện bản đồ',
              settingsKey: 'map_style',
              options: STYLE_OPTIONS,
              value: styleValue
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
                const style = settingsStorage.getItem('map_style') || 'voyager'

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
                backgroundColor: '#e2e8f0',
                color: '#1e293b',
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
                style: { color: '#1a73e8', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }
              },
              summaryText
            ),
            Text(
              {
                paragraph: true,
                style: { color: '#475569', fontSize: '13px' }
              },
              statusText
            )
          ]
        )
      ]
    )
  }
})
