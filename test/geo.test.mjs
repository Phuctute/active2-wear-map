import assert from 'node:assert/strict'
import {
  latLonToPixel,
  pixelToLatLon,
  haversineMeters,
  bearingDegrees,
  formatDist,
  formatEta,
  formatEtaShort,
  maneuverInfo
} from '../utils/geo.js'

const lat = 21.0285
const lon = 105.8542
const px = latLonToPixel(lat, lon, 16)
const back = pixelToLatLon(px.x, px.y, 16)
assert.ok(Math.abs(back.lat - lat) < 1e-6, 'lat roundtrip')
assert.ok(Math.abs(back.lon - lon) < 1e-6, 'lon roundtrip')

const dist = haversineMeters(21.0285, 105.8542, 21.0385, 105.8542)
assert.ok(dist > 1050 && dist < 1150, `expected ~1.11km, got ${dist}`)

const brgNorth = bearingDegrees(21.0, 105.0, 21.1, 105.0)
assert.ok(brgNorth < 1 || brgNorth > 359, `expected ~0 deg north, got ${brgNorth}`)
const brgEast = bearingDegrees(21.0, 105.0, 21.0, 105.1)
assert.ok(Math.abs(brgEast - 90) < 1, `expected ~90 deg east, got ${brgEast}`)

assert.equal(formatDist(234), '230 m')
assert.equal(formatDist(1460), '1.5 km')
assert.equal(formatEta(540), '9 phut')
assert.equal(formatEtaShort(1380), '23 min')
assert.equal(formatEtaShort(3900), '1h 05m')
assert.equal(maneuverInfo('turn', 'sharp right').text, 'Re ngoat phai')
assert.equal(maneuverInfo('arrive', '').text, 'Den noi')

console.log('geo.test.mjs passed')
