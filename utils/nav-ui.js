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

export function getUrgencyTheme(active, maneuver, meters, thresholds) {
  if (!active) {
    return { tier: 'idle', ring: 0x202226, arrow: 0x8ab4f8, distColor: 0xffffff }
  }
  const isArrive = String(maneuver || '').toLowerCase().includes('arrive')
  let imminentMax = 60
  let soonMax = 200
  if (Array.isArray(thresholds) && thresholds.length > 0) {
    const sorted = thresholds.slice().sort((a, b) => b - a)
    soonMax = sorted[0]
    imminentMax = sorted.length >= 2 ? sorted[sorted.length - 2] : sorted[0]
  }
  if (isArrive || (meters !== null && meters <= imminentMax)) {
    return { tier: 'imminent', ring: 0xea4335, arrow: 0xffffff, distColor: 0xfef08a }
  }
  if (meters !== null && meters <= soonMax) {
    return { tier: 'soon', ring: 0xf9ab00, arrow: 0xffffff, distColor: 0xffffff }
  }
  return { tier: 'far', ring: 0x0f9d58, arrow: 0xffffff, distColor: 0xffffff }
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

export function normalizeThresholds(raw) {
  if (!Array.isArray(raw) || !raw.length) return [200, 50, 20]
  const out = []
  for (let i = 0; i < raw.length; i++) {
    const n = Number(raw[i])
    if (!isNaN(n) && n >= 10 && n <= 5000 && out.indexOf(n) === -1) {
      out.push(n)
    }
  }
  out.sort((a, b) => b - a)
  return out.length ? out : [200, 50, 20]
}

export function createCueState() {
  return {
    turnMaxMeters: 500,
    triggeredThresholds: {},
    lastCueSig: '',
    lastOttAlertId: ''
  }
}

export function evaluateNavCues(cueState, payload) {
  const result = {
    ottToast: null,
    ottIsCall: false,
    buzzMode: null,
    maneuver: (payload && payload.maneuver) || 'straight'
  }
  if (!payload) return result

  const ott = payload.ottAlert
  if (ott && ott.id && ott.id !== cueState.lastOttAlertId) {
    cueState.lastOttAlertId = ott.id
    const prefix = ott.isCall ? 'Cuộc gọi ' : ''
    result.ottToast = `${prefix}${ott.app || 'Tin nhắn'}: ${ott.sender || ''}`
    result.ottIsCall = Boolean(ott.isCall)
  }

  if (!payload.active) {
    cueState.lastCueSig = ''
    cueState.triggeredThresholds = {}
    return result
  }

  const thresholds = normalizeThresholds(payload.alertThresholds)
  const meters =
    typeof payload.distNextMeters === 'number' && payload.distNextMeters > 0
      ? payload.distNextMeters
      : parseDistMeters(payload.distNext)
  const cueSig = `${result.maneuver}|${payload.street || ''}`

  if (cueSig !== cueState.lastCueSig) {
    const maxThresh = thresholds[0] || 200
    cueState.turnMaxMeters = Math.max(maxThresh, Math.min(1000, meters || 500))
    cueState.triggeredThresholds = {}
    if (cueState.lastCueSig) {
      result.buzzMode = 'turn_normal'
    }
    cueState.lastCueSig = cueSig
  }

  if (meters !== null && meters > 0) {
    const closestThresh = thresholds[thresholds.length - 1]
    for (let i = thresholds.length - 1; i >= 0; i--) {
      const t = thresholds[i]
      if (meters <= t && !cueState.triggeredThresholds[t]) {
        for (let j = i; j >= 0; j--) {
          cueState.triggeredThresholds[thresholds[j]] = true
        }
        if (t === closestThresh || t <= 30) {
          result.buzzMode = 'turn_urgent'
        } else if (t <= 80) {
          result.buzzMode = 'turn_normal'
        } else {
          result.buzzMode = 'light'
        }
        break
      }
    }
  }
  return result
}

export function createHapticPlayer(vibrator, scenes) {
  let timer = null
  const clear = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }
  const pulse = (scene) => {
    if (!vibrator) return
    try {
      vibrator.stop()
      vibrator.setMode(scene)
      vibrator.start()
    } catch (e) {}
  }
  const playTurn = (maneuver, urgent) => {
    if (!vibrator) return
    clear()
    const m = String(maneuver || 'straight').toLowerCase()
    const isRight =
      m === 'right' || m === 'slight_right' || m === 'sharp_right' ||
      m === 'fork_right' || m === 'merge_right' || m === 'uturn_right' ||
      m === 'roundabout_1' || m === 'arrive_right'
    const isLeft =
      m === 'left' || m === 'slight_left' || m === 'sharp_left' ||
      m === 'fork_left' || m === 'merge_left' || m === 'uturn_left' ||
      m === 'roundabout_3' || m === 'arrive_left'

    if (urgent || m.startsWith('arrive')) {
      pulse(scenes.strong)
      timer = setTimeout(() => {
        timer = null
        pulse(scenes.strong)
      }, 260)
      return
    }
    if (isRight) {
      pulse(scenes.middle)
      timer = setTimeout(() => {
        timer = null
        pulse(scenes.middle)
      }, 220)
      return
    }
    if (isLeft) {
      pulse(scenes.strong)
      return
    }
    pulse(scenes.light)
  }
  const playOtt = (isCall) => {
    if (!vibrator) return
    clear()
    if (isCall) {
      pulse(scenes.strong)
      timer = setTimeout(() => {
        pulse(scenes.strong)
        timer = setTimeout(() => {
          timer = null
          pulse(scenes.strong)
        }, 300)
      }, 300)
    } else {
      pulse(scenes.middle)
    }
  }
  const playLight = () => {
    clear()
    pulse(scenes.light)
  }
  const destroy = () => {
    clear()
    try {
      if (vibrator) vibrator.stop()
    } catch (e) {}
  }
  return { playTurn, playOtt, playLight, clear, destroy }
}

export function createNavHud(
  hmUI,
  { onTopTap, onBodyTap, onModeToggle, initialTop = '--:--', idleSub = 'Chạm đồng bộ', initialMode = 'map' }
) {
  const cache = {}
  const setProp = (id, w, prop, val) => {
    const key = `${id}|${prop}`
    if (cache[key] !== val) {
      cache[key] = val
      w.setProperty(prop, val)
    }
  }

  const mode = initialMode === 'hud' ? 'hud' : 'map'

  // Shared black canvas
  const bgRect = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 0, y: 0, w: 466, h: 466, color: 0x0b0f17
  })

  // === MAP MODE LAYER (bottom z-order) ===
  const mapBgImg = hmUI.createWidget(hmUI.widget.IMG, {
    x: 0, y: 0, w: 466, h: 466, auto_scale: true, src: 'nav_idle.png'
  })
  const mapPuckImg = hmUI.createWidget(hmUI.widget.IMG, {
    x: 215, y: 180, w: 36, h: 36, src: 'nav_puck.png'
  })
  const mapTopPill = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 146, y: 25, w: 174, h: 36, radius: 18, color: 0x111418
  })
  const mapDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 158, y: 38, w: 10, h: 10, radius: 5, color: 0x5f6368
  })
  const mapTopText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 168, y: 27, w: 138, h: 32, color: 0xe5e7eb, text_size: 22,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: initialTop
  })
  const mapSpeedBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 54, y: 116, w: 82, h: 54, radius: 18, color: 0x14171d
  })
  const mapSpeedVal = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 54, y: 117, w: 82, h: 32, color: 0xffffff, text_size: 26,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: '--'
  })
  const mapSpeedUnit = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 54, y: 148, w: 82, h: 18, color: 0x9aa0a6, text_size: 13,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'km/h'
  })
  const mapToggleBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 334, y: 116, w: 80, h: 44, radius: 22, color: 0x1e222a
  })
  const mapToggleText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 334, y: 116, w: 80, h: 44, color: 0x8ab4f8, text_size: 20,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'HUD'
  })
  const mapDockBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 30, y: 252, w: 406, h: 162, radius: 28, color: 0x101319
  })
  const mapShield = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 60, y: 262, w: 68, h: 68, radius: 34, color: 0x202226
  })
  const mapTurnIcon = hmUI.createWidget(hmUI.widget.IMG, {
    x: 68, y: 270, w: 52, h: 52, auto_scale: true, src: 'nav_idle.png'
  })
  const mapDistText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 142, y: 260, w: 250, h: 48, color: 0xffffff, text_size: 42,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'WearMap'
  })
  const mapActionText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 142, y: 306, w: 250, h: 28, color: 0xe8eaed, text_size: 22,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'Chờ lộ trình'
  })
  const mapStreetText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 64, y: 340, w: 338, h: 32, color: 0x93c5fd, text_size: 24,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'Bật Google Maps trên ĐT'
  })
  const mapTripText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 96, y: 374, w: 274, h: 28, color: 0x4ade80, text_size: 21,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: idleSub
  })

  // === CLASSIC HUD LAYER ===
  const hudBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 0, y: 0, w: 466, h: 466, color: 0x000000
  })
  const statusDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 144, y: 40, w: 10, h: 10, radius: 5, color: 0x5f6368
  })
  const topMetaText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 156, y: 29, w: 158, h: 32, color: 0xd1d5db, text_size: 26,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: initialTop
  })
  const heroShield = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 44, y: 68, w: 148, h: 148, radius: 74, color: 0x202226
  })
  const heroIcon = hmUI.createWidget(hmUI.widget.IMG, {
    x: 56, y: 80, w: 124, h: 124, src: 'nav_idle.png'
  })
  const distText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 198, y: 82, w: 190, h: 78, color: 0xffffff, text_size: 58,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'WearMap'
  })
  const actionSubText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 198, y: 162, w: 208, h: 40, color: 0xe8eaed, text_size: 28,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'Chờ lộ trình'
  })
  const streetCard = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 28, y: 222, w: 410, h: 84, radius: 26, color: 0x1e2024
  })
  const streetText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 42, y: 225, w: 382, h: 78, color: 0xffffff, text_size: 32,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V,
    text_style: hmUI.text_style.WRAP, text: 'Mở Google Maps trên ĐT và bấm Bắt đầu'
  })
  const dividerBar = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 232, y: 320, w: 2, h: 70, color: 0x26292e
  })
  const etaText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 68, y: 314, w: 158, h: 48, color: 0x34a853, text_size: 38,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: '-- min'
  })
  const arrivalText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 92, y: 364, w: 134, h: 26, color: 0x9aa0a6, text_size: 21,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'Bridge'
  })
  const remDistText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 240, y: 314, w: 158, h: 48, color: 0x8ab4f8, text_size: 38,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: '-- km'
  })
  const speedText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 240, y: 364, w: 134, h: 26, color: 0x9aa0a6, text_size: 21,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: idleSub
  })
  const hudToggleBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 175, y: 406, w: 116, h: 32, radius: 16, color: 0x1e222a
  })
  const hudToggleText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 175, y: 406, w: 116, h: 32, color: 0x8ab4f8, text_size: 18,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text: 'Bản đồ'
  })

  // === SHARED PERIMETER PROGRESS RING ===
  const arcTrack = hmUI.createWidget(hmUI.widget.ARC, {
    x: 2, y: 2, w: 462, h: 462, radius: 231,
    start_angle: -90, end_angle: 270, line_width: 6, color: 0x202327
  })
  const arcFill = hmUI.createWidget(hmUI.widget.ARC, {
    x: 2, y: 2, w: 462, h: 462, radius: 231,
    start_angle: -90, end_angle: -45, line_width: 6, color: 0x0f9d58
  })
  arcFill.setProperty(hmUI.prop.VISIBLE, false)

  const mapWidgets = [
    mapBgImg, mapPuckImg, mapTopPill, mapDot, mapTopText,
    mapSpeedBg, mapSpeedVal, mapSpeedUnit, mapToggleBg, mapToggleText,
    mapDockBg, mapShield, mapTurnIcon, mapDistText, mapActionText, mapStreetText, mapTripText
  ]
  const hudWidgets = [
    hudBg, statusDot, topMetaText, heroShield, heroIcon, distText, actionSubText,
    streetCard, streetText, dividerBar, etaText, arrivalText, remDistText, speedText,
    hudToggleBg, hudToggleText
  ]

  if (onTopTap) {
    statusDot.addEventListener(hmUI.event.CLICK_UP, onTopTap)
    topMetaText.addEventListener(hmUI.event.CLICK_UP, onTopTap)
    mapTopPill.addEventListener(hmUI.event.CLICK_UP, onTopTap)
    mapDot.addEventListener(hmUI.event.CLICK_UP, onTopTap)
    mapTopText.addEventListener(hmUI.event.CLICK_UP, onTopTap)
  }
  if (onModeToggle) {
    mapToggleBg.addEventListener(hmUI.event.CLICK_UP, onModeToggle)
    mapToggleText.addEventListener(hmUI.event.CLICK_UP, onModeToggle)
    hudToggleBg.addEventListener(hmUI.event.CLICK_UP, onModeToggle)
    hudToggleText.addEventListener(hmUI.event.CLICK_UP, onModeToggle)
  }
  if (onBodyTap) {
    const bodyWidgets = [
      bgRect, mapBgImg, mapPuckImg, mapDockBg, mapShield, mapTurnIcon,
      mapDistText, mapActionText, mapStreetText, mapTripText,
      hudBg, heroShield, heroIcon, distText, actionSubText,
      streetCard, streetText, etaText, arrivalText, remDistText, speedText
    ]
    if (!onTopTap) bodyWidgets.push(statusDot, topMetaText, mapTopPill, mapDot, mapTopText)
    for (let i = 0; i < bodyWidgets.length; i++) {
      bodyWidgets[i].addEventListener(hmUI.event.CLICK_UP, onBodyTap)
    }
  }

  const hud = {
    setProp,
    idleSub,
    mode,
    hasMapSrc: false,
    mapSrc: '',
    mapWidgets,
    hudWidgets,
    mapBgImg, mapDot, mapTopText, mapSpeedVal, mapShield, mapTurnIcon,
    mapDistText, mapActionText, mapStreetText, mapTripText,
    statusDot, topMetaText, heroShield, heroIcon, distText, actionSubText,
    streetText, etaText, arrivalText, remDistText, speedText, arcTrack, arcFill
  }
  setHudMode(hmUI, hud, mode)
  return hud
}

export function setHudMode(hmUI, hud, nextMode) {
  const mode = nextMode === 'hud' ? 'hud' : 'map'
  hud.mode = mode
  const isMap = mode === 'map'
  for (let i = 0; i < hud.mapWidgets.length; i++) {
    const w = hud.mapWidgets[i]
    const vis = w === hud.mapBgImg ? isMap && hud.hasMapSrc : isMap
    hud.setProp(`mvis_${i}`, w, hmUI.prop.VISIBLE, vis)
  }
  for (let i = 0; i < hud.hudWidgets.length; i++) {
    hud.setProp(`hvis_${i}`, hud.hudWidgets[i], hmUI.prop.VISIBLE, !isMap)
  }
}

export function setHudMapSrc(hmUI, hud, src) {
  if (!src) return
  hud.hasMapSrc = true
  hud.mapSrc = src
  hud.setProp('mapBgSrc', hud.mapBgImg, hmUI.prop.SRC, src)
  hud.setProp('mvis_0', hud.mapBgImg, hmUI.prop.VISIBLE, hud.mode === 'map')
}

export function renderNavHud(hmUI, hud, state, topMetaStr) {
  const { setProp, idleSub } = hud
  setProp('topMeta', hud.topMetaText, hmUI.prop.TEXT, topMetaStr)
  setProp('mapTopMeta', hud.mapTopText, hmUI.prop.TEXT, topMetaStr)

  const live = state.live
  const active = Boolean(live && live.active)
  const maneuver = (live && live.maneuver) || 'straight'
  const meters = active ? parseDistMeters(live.distNext) : null
  const theme = getUrgencyTheme(active, maneuver, meters, live && live.alertThresholds)
  const iconSrc = getManeuverIconSrc(active, maneuver)

  setProp('iconSrc', hud.heroIcon, hmUI.prop.SRC, iconSrc)
  setProp('shieldCol', hud.heroShield, hmUI.prop.COLOR, theme.ring)
  setProp('mapIconSrc', hud.mapTurnIcon, hmUI.prop.SRC, iconSrc)
  setProp('mapShieldCol', hud.mapShield, hmUI.prop.COLOR, theme.ring)

  if (!active) {
    const dotCol = state.bridgeConnected ? 0x34a853 : 0x5f6368
    setProp('arcVis', hud.arcFill, hmUI.prop.VISIBLE, false)
    setProp('dotCol', hud.statusDot, hmUI.prop.COLOR, dotCol)
    setProp('mapDotCol', hud.mapDot, hmUI.prop.COLOR, dotCol)

    setProp('distSize', hud.distText, hmUI.prop.TEXT_SIZE, 40)
    setProp('distCol', hud.distText, hmUI.prop.COLOR, 0xffffff)
    setProp('distText', hud.distText, hmUI.prop.TEXT, 'WearMap')
    setProp('subText', hud.actionSubText, hmUI.prop.TEXT, state.bridgeConnected ? 'Sẵn sàng' : 'Chờ Bridge')
    setProp('streetSize', hud.streetText, hmUI.prop.TEXT_SIZE, 26)
    setProp('streetText', hud.streetText, hmUI.prop.TEXT, 'Mở Google Maps trên ĐT và bấm Bắt đầu')
    setProp('etaCol', hud.etaText, hmUI.prop.COLOR, state.bridgeConnected ? 0x34a853 : 0x9aa0a6)
    setProp('etaText', hud.etaText, hmUI.prop.TEXT, state.bridgeConnected ? 'Đã nối' : 'Offline')
    setProp('arrText', hud.arrivalText, hmUI.prop.TEXT, 'Bridge')
    setProp('remText', hud.remDistText, hmUI.prop.TEXT, '-- km')
    setProp('spdText', hud.speedText, hmUI.prop.TEXT, idleSub)

    setProp('mapSpdVal', hud.mapSpeedVal, hmUI.prop.TEXT, '--')
    setProp('mapDistSize', hud.mapDistText, hmUI.prop.TEXT_SIZE, 36)
    setProp('mapDistCol', hud.mapDistText, hmUI.prop.COLOR, 0xffffff)
    setProp('mapDistTxt', hud.mapDistText, hmUI.prop.TEXT, 'WearMap')
    setProp('mapActTxt', hud.mapActionText, hmUI.prop.TEXT, state.bridgeConnected ? 'Sẵn sàng dẫn đường' : 'Chờ Bridge')
    setProp('mapStrTxt', hud.mapStreetText, hmUI.prop.TEXT, 'Bật Google Maps trên ĐT')
    setProp('mapTripCol', hud.mapTripText, hmUI.prop.COLOR, state.bridgeConnected ? 0x4ade80 : 0x9aa0a6)
    setProp('mapTripTxt', hud.mapTripText, hmUI.prop.TEXT, state.bridgeConnected ? 'Đã kết nối • ' + idleSub : 'Offline')
    return
  }

  const isArrive = String(maneuver).toLowerCase().includes('arrive')
  const progress = isArrive
    ? 1
    : meters !== null
    ? Math.max(0.06, Math.min(1, 1 - meters / Math.max(200, state.turnMaxMeters)))
    : 0.15
  // Quantize progress ring to 8-degree steps to minimize full-screen ARC repaints
  const arcEnd = -90 + Math.round((progress * 360) / 8) * 8
  setProp('arcVis', hud.arcFill, hmUI.prop.VISIBLE, true)
  setProp('arcEnd', hud.arcFill, hmUI.prop.END_ANGLE, arcEnd)
  setProp('arcCol', hud.arcFill, hmUI.prop.COLOR, theme.ring)

  const actionLabel = maneuverFallbackLabel(maneuver)
  const hasDist = Boolean(live.distNext)
  const primaryVal = hasDist ? live.distNext : actionLabel
  const actionSubVal = hasDist ? actionLabel : 'Tiếp tục'

  const rawStreet = (live.street || '').trim()
  const streetVal =
    !rawStreet ||
    rawStreet.toLowerCase() === primaryVal.toLowerCase() ||
    rawStreet.toLowerCase() === actionSubVal.toLowerCase()
      ? 'Theo tuyến đường Google Maps'
      : rawStreet

  setProp('dotCol', hud.statusDot, hmUI.prop.COLOR, theme.ring)
  setProp('mapDotCol', hud.mapDot, hmUI.prop.COLOR, theme.ring)

  const distSz = !hasDist ? 44 : primaryVal.length <= 4 ? 66 : primaryVal.length <= 6 ? 58 : 44
  setProp('distSize', hud.distText, hmUI.prop.TEXT_SIZE, distSz)
  setProp('distCol', hud.distText, hmUI.prop.COLOR, theme.distColor)
  setProp('distText', hud.distText, hmUI.prop.TEXT, primaryVal)
  setProp('subText', hud.actionSubText, hmUI.prop.TEXT, actionSubVal)
  setProp('streetSize', hud.streetText, hmUI.prop.TEXT_SIZE, streetVal.length > 22 ? 27 : 32)
  setProp('streetText', hud.streetText, hmUI.prop.TEXT, streetVal)

  setProp('etaCol', hud.etaText, hmUI.prop.COLOR, 0x34a853)
  setProp('etaText', hud.etaText, hmUI.prop.TEXT, live.eta || 'Đang đi')
  const defaultSourceLabel = live.source === 'INTERNAL_OSM' ? 'WristNav OSM' : 'Google Maps'
  setProp('arrText', hud.arrivalText, hmUI.prop.TEXT, live.arrival ? `Đến ${live.arrival}` : defaultSourceLabel)
  setProp('remText', hud.remDistText, hmUI.prop.TEXT, live.remDist || '-- km')

  const speedKmh = live && typeof live.speedKmh === 'number' ? live.speedKmh : 0
  setProp('spdText', hud.speedText, hmUI.prop.TEXT, speedKmh >= 2 ? `${speedKmh} km/h` : 'Đang dẫn')

  // Map mode widgets
  setProp('mapSpdVal', hud.mapSpeedVal, hmUI.prop.TEXT, speedKmh >= 2 ? String(speedKmh) : '--')
  const mapDistSz = !hasDist ? 34 : primaryVal.length <= 6 ? 44 : 34
  setProp('mapDistSize', hud.mapDistText, hmUI.prop.TEXT_SIZE, mapDistSz)
  setProp('mapDistCol', hud.mapDistText, hmUI.prop.COLOR, theme.distColor)
  setProp('mapDistTxt', hud.mapDistText, hmUI.prop.TEXT, primaryVal)
  setProp('mapActTxt', hud.mapActionText, hmUI.prop.TEXT, actionSubVal)
  setProp('mapStrTxt', hud.mapStreetText, hmUI.prop.TEXT, streetVal)

  const tripParts = []
  if (live.eta) tripParts.push(live.eta)
  if (live.arrival) tripParts.push(`Đến ${live.arrival}`)
  if (live.remDist) tripParts.push(live.remDist)
  setProp('mapTripCol', hud.mapTripText, hmUI.prop.COLOR, 0x4ade80)
  setProp('mapTripTxt', hud.mapTripText, hmUI.prop.TEXT, tripParts.join(' · ') || 'Google Maps')
}
