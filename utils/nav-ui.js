export function parseDistMeters(str) {
  if (!str) return null
  const m = String(str).replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(km|mi|ft|m)\b/i)
  if (!m) return null
  const val = parseFloat(m[1])
  if (isNaN(val)) return null
  const unit = m[2].toLowerCase()
  if (unit === 'km') return val * 1000
  if (unit === 'mi') return val * 1609.34
  if (unit === 'ft') return val * 0.3048
  return val
}

export function getUrgencyTheme(active, maneuver, meters) {
  if (!active) {
    return { tier: 'idle', ring: 0x1e293b, halo: 0x0b1220, fill: 0x111827, distColor: 0xffffff }
  }
  const isArrive = String(maneuver || '').toLowerCase().includes('arrive')
  if (isArrive || (meters !== null && meters <= 60)) {
    return { tier: 'imminent', ring: 0xef4444, halo: 0x450a0a, fill: 0x7f1d1d, distColor: 0xfbbf24 }
  }
  if (meters !== null && meters <= 200) {
    return { tier: 'soon', ring: 0xf59e0b, halo: 0x451a03, fill: 0x78350f, distColor: 0xffffff }
  }
  return { tier: 'far', ring: 0x10b981, halo: 0x042f2e, fill: 0x064e3b, distColor: 0xffffff }
}

export function getRoundaboutExit(maneuver) {
  const m = String(maneuver || '').toLowerCase()
  const match = m.match(/^roundabout_([1-4])$/)
  return match ? match[1] : ''
}

export function maneuverFallbackLabel(maneuver) {
  const m = String(maneuver || 'straight').toLowerCase()
  const labels = {
    uturn_left: 'Quay đầu',
    uturn_right: 'Quay đầu',
    sharp_left: 'Ngoặt trái',
    sharp_right: 'Ngoặt phải',
    slight_left: 'Chếch trái',
    slight_right: 'Chếch phải',
    fork_left: 'Nhánh trái',
    fork_right: 'Nhánh phải',
    merge_left: 'Nhập làn',
    merge_right: 'Nhập làn',
    merge: 'Nhập làn',
    roundabout_1: 'Lối ra 1',
    roundabout_2: 'Lối ra 2',
    roundabout_3: 'Lối ra 3',
    roundabout_4: 'Lối ra 4',
    roundabout: 'Vòng xuyến',
    arrive_left: 'Đến bên trái',
    arrive_right: 'Đến bên phải',
    arrive: 'Đã đến nơi',
    left: 'Rẽ trái',
    right: 'Rẽ phải',
    straight: 'Đi thẳng'
  }
  return labels[m] || 'Đi thẳng'
}

export function drawFilledArrowhead(canvas, tipX, tipY, dirX, dirY, size, color, strokeW = 7) {
  const bx = tipX - dirX * size
  const by = tipY - dirY * size
  const halfW = size * 0.78
  const lx = bx - dirY * halfW
  const ly = by + dirX * halfW
  const rx = bx + dirY * halfW
  const ry = by - dirX * halfW
  canvas.setPaint({ color, line_width: strokeW })
  canvas.drawLine({
    x1: Math.round(lx),
    y1: Math.round(ly),
    x2: Math.round(rx),
    y2: Math.round(ry),
    color
  })
  for (let i = 0; i <= 8; i++) {
    const t = i / 8
    canvas.drawLine({
      x1: Math.round(lx + (rx - lx) * t),
      y1: Math.round(ly + (ry - ly) * t),
      x2: Math.round(tipX),
      y2: Math.round(tipY),
      color
    })
  }
}

export function drawTurnArrow(canvas, size, active, maneuver, theme) {
  const s = size / 132
  const px = (v) => Math.round(v * s)
  const lw = Math.max(5, Math.round(12 * s))
  const ghostLw = Math.max(4, Math.round(9 * s))
  const elbowR = Math.max(2, Math.round(6 * s))
  const headW = Math.max(4, Math.round(7 * s))
  const ghost = 0x64748b

  canvas.clear({ x: 0, y: 0, w: size, h: size })
  canvas.drawCircle({ center_x: px(66), center_y: px(66), radius: px(62), color: theme.halo })
  canvas.drawCircle({ center_x: px(66), center_y: px(66), radius: px(55), color: theme.fill })

  if (!active) {
    canvas.setPaint({ color: 0x60a5fa, line_width: Math.max(4, Math.round(7 * s)) })
    canvas.drawLine({ x1: px(66), y1: px(28), x2: px(38), y2: px(96), color: 0x60a5fa })
    canvas.drawLine({ x1: px(66), y1: px(28), x2: px(94), y2: px(96), color: 0x60a5fa })
    canvas.drawLine({ x1: px(38), y1: px(96), x2: px(66), y2: px(78), color: 0x60a5fa })
    canvas.drawLine({ x1: px(94), y1: px(96), x2: px(66), y2: px(78), color: 0x60a5fa })
    return
  }

  const c = 0xffffff
  const m = String(maneuver || 'straight').toLowerCase()

  if (m === 'arrive' || m === 'arrive_left' || m === 'arrive_right') {
    const pinX = m === 'arrive_left' ? 54 : m === 'arrive_right' ? 78 : 66
    canvas.drawCircle({ center_x: px(pinX), center_y: px(48), radius: px(21), color: 0xef4444 })
    canvas.drawCircle({ center_x: px(pinX), center_y: px(48), radius: px(8), color: c })
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(pinX), y1: px(69), x2: px(pinX), y2: px(102), color: c })
    if (m === 'arrive_left') {
      drawFilledArrowhead(canvas, px(92), px(52), -1, 0, 16 * s, c, headW)
    } else if (m === 'arrive_right') {
      drawFilledArrowhead(canvas, px(40), px(52), 1, 0, 16 * s, c, headW)
    }
    return
  }

  if (m === 'uturn_left' || m === 'uturn' || m === 'uturn_right') {
    const goRight = m === 'uturn_right'
    const startX = goRight ? 44 : 88
    const endX = goRight ? 88 : 44
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(startX), y1: px(98), x2: px(startX), y2: px(40), color: c })
    canvas.drawCircle({ center_x: px(startX), center_y: px(40), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(startX), y1: px(40), x2: px(endX), y2: px(40), color: c })
    canvas.drawCircle({ center_x: px(endX), center_y: px(40), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(endX), y1: px(40), x2: px(endX), y2: px(78), color: c })
    drawFilledArrowhead(canvas, px(endX), px(98), 0, 1, 22 * s, c, headW)
    return
  }

  if (m.startsWith('roundabout')) {
    canvas.drawCircle({ center_x: px(66), center_y: px(64), radius: px(26), color: ghost })
    canvas.drawCircle({ center_x: px(66), center_y: px(64), radius: px(17), color: theme.fill })
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(66), y1: px(90), x2: px(66), y2: px(108), color: c })

    if (m === 'roundabout_1') {
      canvas.drawLine({ x1: px(90), y1: px(64), x2: px(98), y2: px(64), color: c })
      drawFilledArrowhead(canvas, px(112), px(64), 1, 0, 18 * s, c, headW)
    } else if (m === 'roundabout_3') {
      canvas.drawLine({ x1: px(42), y1: px(64), x2: px(34), y2: px(64), color: c })
      drawFilledArrowhead(canvas, px(20), px(64), -1, 0, 18 * s, c, headW)
    } else if (m === 'roundabout_4') {
      canvas.drawLine({ x1: px(48), y1: px(82), x2: px(38), y2: px(92), color: c })
      drawFilledArrowhead(canvas, px(27), px(103), -0.7, 0.7, 18 * s, c, headW)
    } else {
      canvas.drawLine({ x1: px(66), y1: px(40), x2: px(66), y2: px(32), color: c })
      drawFilledArrowhead(canvas, px(66), px(18), 0, -1, 18 * s, c, headW)
    }
    return
  }

  if (m === 'fork_left' || m === 'fork_right') {
    const isLeft = m === 'fork_left'
    canvas.setPaint({ color: ghost, line_width: ghostLw })
    canvas.drawLine({
      x1: px(66),
      y1: px(66),
      x2: px(isLeft ? 94 : 38),
      y2: px(36),
      color: ghost
    })
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(66), y1: px(104), x2: px(66), y2: px(66), color: c })
    canvas.drawCircle({ center_x: px(66), center_y: px(66), radius: elbowR, color: c })
    canvas.drawLine({
      x1: px(66),
      y1: px(66),
      x2: px(isLeft ? 42 : 90),
      y2: px(38),
      color: c
    })
    drawFilledArrowhead(
      canvas,
      px(isLeft ? 30 : 102),
      px(26),
      isLeft ? -0.71 : 0.71,
      -0.7,
      21 * s,
      c,
      headW
    )
    return
  }

  if (m.startsWith('merge')) {
    canvas.setPaint({ color: ghost, line_width: ghostLw })
    if (m === 'merge_left' || m === 'merge') {
      canvas.drawLine({ x1: px(34), y1: px(94), x2: px(66), y2: px(54), color: ghost })
    }
    if (m === 'merge_right' || m === 'merge') {
      canvas.drawLine({ x1: px(98), y1: px(94), x2: px(66), y2: px(54), color: ghost })
    }
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(66), y1: px(104), x2: px(66), y2: px(42), color: c })
    drawFilledArrowhead(canvas, px(66), px(22), 0, -1, 22 * s, c, headW)
    return
  }

  if (m === 'sharp_left' || m === 'sharp_right') {
    const isLeft = m === 'sharp_left'
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(66), y1: px(102), x2: px(66), y2: px(40), color: c })
    canvas.drawCircle({ center_x: px(66), center_y: px(40), radius: elbowR, color: c })
    canvas.drawLine({
      x1: px(66),
      y1: px(40),
      x2: px(isLeft ? 40 : 92),
      y2: px(66),
      color: c
    })
    drawFilledArrowhead(
      canvas,
      px(isLeft ? 28 : 104),
      px(78),
      isLeft ? -0.71 : 0.71,
      0.71,
      22 * s,
      c,
      headW
    )
    return
  }

  if (m === 'slight_left' || m === 'slight left' || m === 'slight_right' || m === 'slight right') {
    const isLeft = m.includes('left')
    canvas.setPaint({ color: ghost, line_width: ghostLw })
    canvas.drawLine({ x1: px(isLeft ? 84 : 48), y1: px(64), x2: px(isLeft ? 84 : 48), y2: px(32), color: ghost })
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(isLeft ? 84 : 48), y1: px(102), x2: px(isLeft ? 84 : 48), y2: px(64), color: c })
    canvas.drawCircle({ center_x: px(isLeft ? 84 : 48), center_y: px(64), radius: elbowR, color: c })
    canvas.drawLine({
      x1: px(isLeft ? 84 : 48),
      y1: px(64),
      x2: px(isLeft ? 50 : 82),
      y2: px(36),
      color: c
    })
    drawFilledArrowhead(
      canvas,
      px(isLeft ? 36 : 96),
      px(24),
      isLeft ? -0.74 : 0.74,
      -0.67,
      22 * s,
      c,
      headW
    )
    return
  }

  if (m === 'right') {
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(38), y1: px(102), x2: px(38), y2: px(50), color: c })
    canvas.drawCircle({ center_x: px(38), center_y: px(50), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(38), y1: px(50), x2: px(80), y2: px(50), color: c })
    drawFilledArrowhead(canvas, px(102), px(50), 1, 0, 23 * s, c, headW)
    return
  }

  if (m === 'left') {
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(94), y1: px(102), x2: px(94), y2: px(50), color: c })
    canvas.drawCircle({ center_x: px(94), center_y: px(50), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(94), y1: px(50), x2: px(52), y2: px(50), color: c })
    drawFilledArrowhead(canvas, px(30), px(50), -1, 0, 23 * s, c, headW)
    return
  }

  canvas.setPaint({ color: c, line_width: lw })
  canvas.drawLine({ x1: px(66), y1: px(104), x2: px(66), y2: px(44), color: c })
  drawFilledArrowhead(canvas, px(66), px(22), 0, -1, 24 * s, c, headW)
}
