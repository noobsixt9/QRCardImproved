const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizeDesign, DEFAULT_DESIGN } = require('./qr.design')

test('an empty or missing design is the default style', () => {
  assert.deepEqual(normalizeDesign(null, 'u1'), DEFAULT_DESIGN)
  assert.deepEqual(normalizeDesign(undefined, 'u1'), DEFAULT_DESIGN)
  assert.deepEqual(normalizeDesign('not an object', 'u1'), DEFAULT_DESIGN)
  assert.deepEqual(normalizeDesign({}, 'u1'), DEFAULT_DESIGN)
})

test('an unknown preset, dot or eye type falls back to the default', () => {
  const d = normalizeDesign({ preset: 'evil', dotType: 'spikes', eyeType: 'star' }, 'u1')
  assert.equal(d.preset, DEFAULT_DESIGN.preset)
  assert.equal(d.dotType, DEFAULT_DESIGN.dotType)
  assert.equal(d.eyeType, DEFAULT_DESIGN.eyeType)
})

test('known presets and shapes are kept', () => {
  const d = normalizeDesign({ preset: 'dots', dotType: 'classy-rounded', eyeType: 'extra-rounded' }, 'u1')
  assert.equal(d.preset, 'dots')
  assert.equal(d.dotType, 'classy-rounded')
  assert.equal(d.eyeType, 'extra-rounded')
})

test('colours must be plain hex, otherwise the default colour is used', () => {
  assert.equal(normalizeDesign({ fg: 'red' }, 'u1').fg, DEFAULT_DESIGN.fg)
  assert.equal(normalizeDesign({ fg: 'javascript:alert(1)' }, 'u1').fg, DEFAULT_DESIGN.fg)
  assert.equal(normalizeDesign({ fg: '#ABC' }, 'u1').fg, '#abc')
  assert.equal(normalizeDesign({ bg: '#A1B2C3' }, 'u1').bg, '#a1b2c3')
})

test('logo size and margin are clamped to a safe range', () => {
  assert.equal(normalizeDesign({ logoSize: 9 }, 'u1').logoSize, 0.4)
  assert.equal(normalizeDesign({ logoSize: -1 }, 'u1').logoSize, 0.1)
  assert.equal(normalizeDesign({ margin: 99 }, 'u1').margin, 8)
  assert.equal(normalizeDesign({ margin: -5 }, 'u1').margin, 0)
  assert.equal(normalizeDesign({ margin: 3.7 }, 'u1').margin, 4)
})

test('a gradient is cleaned field by field, or dropped when not an object', () => {
  assert.equal(normalizeDesign({ gradient: 'linear' }, 'u1').gradient, null)
  const g = normalizeDesign({ gradient: { type: 'radial', from: '#111111', to: 'nope', rotation: 999 } }, 'u1').gradient
  assert.deepEqual(g, { type: 'radial', from: '#111111', to: DEFAULT_DESIGN.fg, rotation: 360 })
})

test('a logo URL is kept only when it is one of this owner\'s qr-logos uploads', () => {
  // Not one of our files at all.
  assert.equal(normalizeDesign({ logo_url: 'https://evil.example/x.png' }, 'u1').logo_url, null)
  // Our folder, but another owner's file.
  assert.equal(normalizeDesign({ logo_url: 'https://cdn.test/qr-logos/u2-1-a.png' }, 'u1').logo_url, null)
  // Our folder, this owner's file.
  assert.equal(normalizeDesign({ logo_url: 'https://cdn.test/qr-logos/u1-1-a.png' }, 'u1').logo_url, 'https://cdn.test/qr-logos/u1-1-a.png')
  // A different upload folder is not a logo.
  assert.equal(normalizeDesign({ logo_url: 'https://cdn.test/avatars/u1-1-a.png' }, 'u1').logo_url, null)
})
