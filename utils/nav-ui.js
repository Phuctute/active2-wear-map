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

export function drawFilledArrowhead(canvas, tipX, tipY, dirX, dirY, size, color, strokeW = 4) {
  const bx = tipX - dirX * size
  const by = tipY - dirY * size
  const halfW = size * 0.78
  const lx = bx - dirY * halfW
  const ly = by + dirX * halfW
  const rx = bx + dirY * halfW
  const ry = by - dirX * halfW
  canvas.setPaint({ color, line_width: strokeW })
  for (let i = 0; i <= 4; i++) {
    const t = i / 4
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
  const lw = Math.max(4, Math.round(10 * s))
  const elbowR = Math.max(2, Math.round(5 * s))
  const headW = Math.max(2, Math.round(4 * s))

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
  canvas.setPaint({ color: c, line_width: lw })
  const m = String(maneuver || 'straight').toLowerCase()

  if (m.includes('arrive')) {
    canvas.drawCircle({ center_x: px(66), center_y: px(48), radius: px(22), color: 0xef4444 })
    canvas.drawCircle({ center_x: px(66), center_y: px(48), radius: px(8), color: c })
    canvas.drawLine({ x1: px(66), y1: px(70), x2: px(66), y2: px(102), color: c })
    return
  }

  if (m.includes('uturn')) {
    canvas.drawLine({ x1: px(86), y1: px(98), x2: px(86), y2: px(40), color: c })
    canvas.drawCircle({ center_x: px(86), center_y: px(40), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(86), y1: px(40), x2: px(44), y2: px(40), color: c })
    canvas.drawCircle({ center_x: px(44), center_y: px(40), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(44), y1: px(40), x2: px(44), y2: px(78), color: c })
    drawFilledArrowhead(canvas, px(44), px(98), 0, 1, 22 * s, c, headW)
    return
  }

  if (m.includes('roundabout')) {
    canvas.drawCircle({ center_x: px(66), center_y: px(68), radius: px(19), color: c })
    canvas.drawCircle({ center_x: px(66), center_y: px(68), radius: px(10), color: theme.fill })
    canvas.drawLine({ x1: px(66), y1: px(87), x2: px(66), y2: px(104), color: c })
    canvas.drawLine({ x1: px(66), y1: px(49), x2: px(66), y2: px(38), color: c })
    drawFilledArrowhead(canvas, px(66), px(22), 0, -1, 18 * s, c, headW)
    return
  }

  if (m.includes('slight right')) {
    canvas.drawLine({ x1: px(46), y1: px(100), x2: px(46), y2: px(66), color: c })
    canvas.drawCircle({ center_x: px(46), center_y: px(66), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(46), y1: px(66), x2: px(78), y2: px(38), color: c })
    drawFilledArrowhead(canvas, px(92), px(26), 0.74, -0.67, 22 * s, c, headW)
    return
  }

  if (m.includes('slight left')) {
    canvas.drawLine({ x1: px(86), y1: px(100), x2: px(86), y2: px(66), color: c })
    canvas.drawCircle({ center_x: px(86), center_y: px(66), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(86), y1: px(66), x2: px(54), y2: px(38), color: c })
    drawFilledArrowhead(canvas, px(40), px(26), -0.74, -0.67, 22 * s, c, headW)
    return
  }

  if (m.includes('right')) {
    canvas.drawLine({ x1: px(40), y1: px(100), x2: px(40), y2: px(52), color: c })
    canvas.drawCircle({ center_x: px(40), center_y: px(52), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(40), y1: px(52), x2: px(80), y2: px(52), color: c })
    drawFilledArrowhead(canvas, px(100), px(52), 1, 0, 23 * s, c, headW)
    return
  }

  if (m.includes('left')) {
    canvas.drawLine({ x1: px(92), y1: px(100), x2: px(92), y2: px(52), color: c })
    canvas.drawCircle({ center_x: px(92), center_y: px(52), radius: elbowR, color: c })
    canvas.drawLine({ x1: px(92), y1: px(52), x2: px(52), y2: px(52), color: c })
    drawFilledArrowhead(canvas, px(32), px(52), -1, 0, 23 * s, c, headW)
    return
  }

  canvas.drawLine({ x1: px(66), y1: px(102), x2: px(66), y2: px(44), color: c })
  drawFilledArrowhead(canvas, px(66), px(24), 0, -1, 24 * s, c, headW)
}
