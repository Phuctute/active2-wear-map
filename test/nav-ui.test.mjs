import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDistMeters, getUrgencyTheme, getManeuverIconSrc } from '../utils/nav-ui.js'

test('parseDistMeters parses metric and imperial strings', () => {
  assert.equal(parseDistMeters('150 m'), 150)
  assert.equal(parseDistMeters('1,5 km'), 1500)
  assert.equal(Math.round(parseDistMeters('1 mi')), 1609)
  assert.equal(parseDistMeters(''), null)
})

test('getUrgencyTheme respects custom thresholds [200, 50, 20]', () => {
  const th = [200, 50, 20]
  assert.equal(getUrgencyTheme(false, 'straight', 100, th).tier, 'idle')
  assert.equal(getUrgencyTheme(true, 'left', 350, th).tier, 'far')
  assert.equal(getUrgencyTheme(true, 'left', 180, th).tier, 'soon')
  assert.equal(getUrgencyTheme(true, 'left', 50, th).tier, 'imminent')
  assert.equal(getUrgencyTheme(true, 'arrive', 500, th).tier, 'imminent')
})

test('getManeuverIconSrc maps all Android ManeuverType names', () => {
  const types = [
    'straight',
    'left',
    'right',
    'slight_left',
    'slight_right',
    'sharp_left',
    'sharp_right',
    'uturn',
    'roundabout',
    'arrive'
  ]
  for (const t of types) {
    const src = getManeuverIconSrc(true, t)
    assert.ok(src.startsWith('nav_') && src.endsWith('.png'), `Unexpected src for ${t}: ${src}`)
  }
})
