const TILE_SIZE = 256
const MAX_LAT = 85.05112878

export function clampLat(lat) {
  return Math.max(-MAX_LAT, Math.min(MAX_LAT, lat))
}

export function latLonToPixel(lat, lon, zoom) {
  const n = Math.pow(2, zoom)
  const world = TILE_SIZE * n
  const sinLat = Math.sin((clampLat(lat) * Math.PI) / 180)
  const x = ((lon + 180) / 360) * world
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * world
  return { x, y }
}

export function pixelToLatLon(px, py, zoom) {
  const n = Math.pow(2, zoom)
  const world = TILE_SIZE * n
  const lon = (px / world) * 360 - 180
  const n2 = Math.PI - (2 * Math.PI * py) / world
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n2) - Math.exp(-n2)))
  return { lat: clampLat(lat), lon }
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000
  const toRad = Math.PI / 180
  const dLat = (lat2 - lat1) * toRad
  const dLon = (lon2 - lon1) * toRad
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function bearingDegrees(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180
  const phi1 = lat1 * toRad
  const phi2 = lat2 * toRad
  const dLon = (lon2 - lon1) * toRad
  const y = Math.sin(dLon) * Math.cos(phi2)
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon)
  const brng = (Math.atan2(y, x) * 180) / Math.PI
  return (brng + 360) % 360
}

export function formatDist(meters) {
  if (meters == null || isNaN(meters)) return '--'
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`
  const km = meters / 1000
  return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`
}

export function formatEta(seconds) {
  if (seconds == null || isNaN(seconds)) return '--'
  const mins = Math.max(1, Math.round(seconds / 60))
  if (mins < 60) return `${mins} phut`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m > 0 ? `${h}g ${m}p` : `${h} gio`
}

export function formatEtaShort(seconds) {
  if (seconds == null || isNaN(seconds)) return '--'
  const mins = Math.max(1, Math.round(seconds / 60))
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m > 0 ? `${h}h ${m < 10 ? '0' : ''}${m}m` : `${h}h`
}

export function maneuverInfo(type, modifier) {
  if (type === 'arrive') return { icon: '●', text: 'Den noi' }
  if (type === 'depart') return { icon: '↑', text: 'Xuat phat' }
  if (type === 'roundabout' || type === 'rotary') return { icon: '⟳', text: 'Vong xuyen' }
  const mod = (modifier || '').toLowerCase()
  if (mod.includes('sharp right')) return { icon: '↱', text: 'Re ngoat phai' }
  if (mod.includes('slight right')) return { icon: '↗', text: 'Chech phai' }
  if (mod.includes('right')) return { icon: '→', text: 'Re phai' }
  if (mod.includes('sharp left')) return { icon: '↰', text: 'Re ngoat trai' }
  if (mod.includes('slight left')) return { icon: '↖', text: 'Chech trai' }
  if (mod.includes('left')) return { icon: '←', text: 'Re trai' }
  if (mod.includes('uturn')) return { icon: '↺', text: 'Quay dau' }
  return { icon: '↑', text: 'Di thang' }
}
