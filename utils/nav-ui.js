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
    return { tier: 'idle', ring: 0x202226, banner: 0x1e2024, arrow: 0x8ab4f8, distColor: 0xffffff }
  }
  const isArrive = String(maneuver || '').toLowerCase().includes('arrive')
  if (isArrive || (meters !== null && meters <= 60)) {
    return { tier: 'imminent', ring: 0xea4335, banner: 0xb91c1c, arrow: 0xffffff, distColor: 0xfef08a }
  }
  if (meters !== null && meters <= 200) {
    return { tier: 'soon', ring: 0xf9ab00, banner: 0xb45309, arrow: 0xffffff, distColor: 0xffffff }
  }
  return { tier: 'far', ring: 0x10b981, banner: 0x0b6e41, arrow: 0xffffff, distColor: 0xffffff }
}

export function getManeuverIconSrc(active, maneuver) {
  if (!active) return 'nav_idle.png'
  const m = String(maneuver || 'straight').toLowerCase().replace(/\s+/g, '_')
  const known = {
    straight: 'nav_straight.png',
    left: 'nav_left.png',
    right: 'nav_right.png',
    slight_left: 'nav_slight_left.png',
    slight_right: 'nav_slight_right.png',
    sharp_left: 'nav_sharp_left.png',
    sharp_right: 'nav_sharp_right.png',
    uturn_left: 'nav_uturn_left.png',
    uturn: 'nav_uturn_left.png',
    uturn_right: 'nav_uturn_right.png',
    fork_left: 'nav_fork_left.png',
    fork_right: 'nav_fork_right.png',
    merge_left: 'nav_merge_left.png',
    merge_right: 'nav_merge_right.png',
    merge: 'nav_merge.png',
    roundabout_1: 'nav_roundabout_1.png',
    roundabout_2: 'nav_roundabout_2.png',
    roundabout_3: 'nav_roundabout_3.png',
    roundabout_4: 'nav_roundabout_4.png',
    roundabout: 'nav_roundabout_2.png',
    arrive_left: 'nav_arrive_left.png',
    arrive_right: 'nav_arrive_right.png',
    arrive: 'nav_arrive.png'
  }
  return known[m] || 'nav_straight.png'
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

export function drawFilledArrowhead(canvas, tipX, tipY, dirX, dirY, size, color, strokeW = 8) {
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

// Open full-canvas vector arrow renderer (180x180 reference space; optional circular shield background)
export function drawTurnArrow(canvas, size, active, maneuver, theme, bgColor = 0x000000, shieldColor = null) {
  const s = size / 180
  const hasShield = shieldColor !== null && shieldColor !== undefined
  const innerScale = hasShield ? 0.78 : 1
  const px = (v) => Math.round(((v - 90) * innerScale + 90) * s)
  const k = s * innerScale
  const sc = (v) => Math.round(v * k)
  const lw = Math.max(8, Math.round(21 * k))
  const ghostLw = Math.max(5, Math.round(13 * k))
  const elbowR = Math.max(4, Math.round(10 * k))
  const headW = Math.max(4, Math.round(9 * k))
  const ghost = hasShield ? 0x0f172a : 0x475569
  const holeBg = hasShield ? shieldColor : bgColor

  canvas.clear({ x: 0, y: 0, w: size, h: size })
  if (hasShield) {
    const r = Math.floor(size / 2) - 2
    canvas.drawCircle({ center_x: Math.floor(size / 2), center_y: Math.floor(size / 2), radius: r, color: shieldColor })
  }

  if (!active) {
    const idleC = theme.arrow || 0x3b82f6
    canvas.setPaint({ color: idleC, line_width: Math.max(6, Math.round(11 * k)) })
    canvas.drawLine({ x1: px(90), y1: px(28), x2: px(44), y2: px(142), color: idleC })
    canvas.drawLine({ x1: px(90), y1: px(28), x2: px(136), y2: px(142), color: idleC })
    canvas.drawLine({ x1: px(44), y1: px(142), x2: px(90), y2: px(114), color: idleC })
    canvas.drawLine({ x1: px(136), y1: px(142), x2: px(90), y2: px(114), color: idleC })
    return
  }

  const c = theme.arrow || 0xffffff
  const m = String(maneuver || 'straight').toLowerCase()

  if (m === 'arrive' || m === 'arrive_left' || m === 'arrive_right') {
    const pinX = m === 'arrive_left' ? 72 : m === 'arrive_right' ? 108 : 90
    canvas.drawCircle({ center_x: px(pinX), center_y: px(60), radius: sc(32), color: 0xef4444 })
    canvas.drawCircle({ center_x: px(pinX), center_y: px(60), radius: sc(12), color: c })
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(pinX), y1: px(92), x2: px(pinX), y2: px(152), color: c })
    if (m === 'arrive_left') {
      drawFilledArrowhead(canvas, px(136), px(66), -1, 0, 24 * k, c, headW)
    } else if (m === 'arrive_right') {
      drawFilledArrowhead(canvas, px(44), px(66), 1, 0, 24 * k, c, headW)
    }
    return
  }

  if (m === 'uturn_left' || m === 'uturn' || m === 'uturn_right') {
    const goRight = m === 'uturn_right'
    const startX = goRight ? 54 : 126
    const endX = goRight ? 126 : 54
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(startX), y1: px(150), x2: px(startX), y2: px(48), color: c })
    canvas.drawCircle({ center_x: px(startX), center_y: px(48), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(startX), y1: px(48), x2: px(endX), y2: px(48), color: c })
    canvas.drawCircle({ center_x: px(endX), center_y: px(48), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(endX), y1: px(48), x2: px(endX), y2: px(114), color: c })
    drawFilledArrowhead(canvas, px(endX), px(148), 0, 1, 34 * k, c, headW)
    return
  }

  if (m.startsWith('roundabout')) {
    canvas.drawCircle({ center_x: px(90), center_y: px(86), radius: sc(38), color: ghost })
    canvas.drawCircle({ center_x: px(90), center_y: px(86), radius: sc(25), color: holeBg })
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(90), y1: px(124), x2: px(90), y2: px(158), color: c })

    if (m === 'roundabout_1') {
      canvas.drawLine({ x1: px(124), y1: px(86), x2: px(136), y2: px(86), color: c })
      drawFilledArrowhead(canvas, px(160), px(86), 1, 0, 28 * k, c, headW)
    } else if (m === 'roundabout_3') {
      canvas.drawLine({ x1: px(56), y1: px(86), x2: px(44), y2: px(86), color: c })
      drawFilledArrowhead(canvas, px(20), px(86), -1, 0, 28 * k, c, headW)
    } else if (m === 'roundabout_4') {
      canvas.drawLine({ x1: px(64), y1: px(112), x2: px(48), y2: px(128), color: c })
      drawFilledArrowhead(canvas, px(30), px(146), -0.7, 0.7, 28 * k, c, headW)
    } else {
      canvas.drawLine({ x1: px(90), y1: px(50), x2: px(90), y2: px(38), color: c })
      drawFilledArrowhead(canvas, px(90), px(16), 0, -1, 28 * k, c, headW)
    }
    return
  }

  if (m === 'fork_left' || m === 'fork_right') {
    const isLeft = m === 'fork_left'
    canvas.setPaint({ color: ghost, line_width: ghostLw })
    canvas.drawLine({
      x1: px(90),
      y1: px(92),
      x2: px(isLeft ? 134 : 46),
      y2: px(44),
      color: ghost
    })
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(90), y1: px(154), x2: px(90), y2: px(92), color: c })
    canvas.drawCircle({ center_x: px(90), center_y: px(92), radius: elbowR, color: c })
    canvas.drawLine({
      x1: px(90),
      y1: px(92),
      x2: px(isLeft ? 54 : 126),
      y2: px(48),
      color: c
    })
    drawFilledArrowhead(
      canvas,
      px(isLeft ? 34 : 146),
      px(28),
      isLeft ? -0.71 : 0.71,
      -0.7,
      32 * k,
      c,
      headW
    )
    return
  }

  if (m.startsWith('merge')) {
    canvas.setPaint({ color: ghost, line_width: ghostLw })
    if (m === 'merge_left' || m === 'merge') {
      canvas.drawLine({ x1: px(40), y1: px(136), x2: px(90), y2: px(74), color: ghost })
    }
    if (m === 'merge_right' || m === 'merge') {
      canvas.drawLine({ x1: px(140), y1: px(136), x2: px(90), y2: px(74), color: ghost })
    }
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(90), y1: px(154), x2: px(90), y2: px(54), color: c })
    drawFilledArrowhead(canvas, px(90), px(24), 0, -1, 34 * k, c, headW)
    return
  }

  if (m === 'sharp_left' || m === 'sharp_right') {
    const isLeft = m === 'sharp_left'
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(90), y1: px(152), x2: px(90), y2: px(50), color: c })
    canvas.drawCircle({ center_x: px(90), center_y: px(50), radius: elbowR, color: c })
    canvas.drawLine({
      x1: px(90),
      y1: px(50),
      x2: px(isLeft ? 50 : 130),
      y2: px(90),
      color: c
    })
    drawFilledArrowhead(
      canvas,
      px(isLeft ? 32 : 148),
      px(108),
      isLeft ? -0.71 : 0.71,
      0.71,
      34 * k,
      c,
      headW
    )
    return
  }

  if (m === 'slight_left' || m === 'slight left' || m === 'slight_right' || m === 'slight right') {
    const isLeft = m.includes('left')
    canvas.setPaint({ color: ghost, line_width: ghostLw })
    canvas.drawLine({ x1: px(isLeft ? 116 : 64), y1: px(88), x2: px(isLeft ? 116 : 64), y2: px(38), color: ghost })
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(isLeft ? 116 : 64), y1: px(152), x2: px(isLeft ? 116 : 64), y2: px(88), color: c })
    canvas.drawCircle({ center_x: px(isLeft ? 116 : 64), center_y: px(88), radius: elbowR, color: c })
    canvas.drawLine({
      x1: px(isLeft ? 116 : 64),
      y1: px(88),
      x2: px(isLeft ? 64 : 116),
      y2: px(44),
      color: c
    })
    drawFilledArrowhead(
      canvas,
      px(isLeft ? 44 : 136),
      px(26),
      isLeft ? -0.74 : 0.74,
      -0.67,
      32 * k,
      c,
      headW
    )
    return
  }

  if (m === 'right') {
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(38), y1: px(158), x2: px(38), y2: px(62), color: c })
    canvas.drawCircle({ center_x: px(38), center_y: px(62), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(38), y1: px(62), x2: px(120), y2: px(62), color: c })
    drawFilledArrowhead(canvas, px(158), px(62), 1, 0, 40 * k, c, headW)
    return
  }

  if (m === 'left') {
    canvas.setPaint({ color: c, line_width: lw })
    canvas.drawLine({ x1: px(142), y1: px(158), x2: px(142), y2: px(62), color: c })
    canvas.drawCircle({ center_x: px(142), center_y: px(62), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(142), y1: px(62), x2: px(60), y2: px(62), color: c })
    drawFilledArrowhead(canvas, px(22), px(62), -1, 0, 40 * k, c, headW)
    return
  }

  canvas.setPaint({ color: c, line_width: lw })
  canvas.drawLine({ x1: px(90), y1: px(160), x2: px(90), y2: px(56), color: c })
  drawFilledArrowhead(canvas, px(90), px(18), 0, -1, 42 * k, c, headW)
}
