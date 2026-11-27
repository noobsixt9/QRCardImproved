const { extractKeyFromUrl } = require('../../utils/storageService')

/*
 * The account-wide QR style. It is stored on the profile and rendered in the browser
 * (qr-code-styling). Everything here is a safe, bounded subset: unknown presets, colours
 * that are not plain hex, out-of-range numbers and logo URLs that are not one of our own
 * uploads are all dropped back to a default, so a crafted value can never reach the page.
 */

const PRESETS = ['classic', 'rounded', 'dots', 'branded', 'custom']
const DOT_TYPES = ['square', 'rounded', 'dots', 'classy', 'classy-rounded', 'extra-rounded']
const EYE_TYPES = ['square', 'rounded', 'dot', 'extra-rounded']
const GRADIENT_TYPES = ['linear', 'radial']

const DEFAULT_DESIGN = {
  preset: 'classic',
  fg: '#000000',
  bg: '#ffffff',
  gradient: null,
  dotType: 'square',
  eyeType: 'square',
  logo_url: null,
  logoSize: 0.22,
  margin: 2,
}

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

function cleanHex(value, fallback) {
  return typeof value === 'string' && HEX.test(value.trim()) ? value.trim().toLowerCase() : fallback
}

function clamp(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function oneOf(list, value, fallback) {
  return list.includes(value) ? value : fallback
}

function cleanGradient(gradient) {
  if (!gradient || typeof gradient !== 'object') return null
  return {
    type: oneOf(GRADIENT_TYPES, gradient.type, 'linear'),
    from: cleanHex(gradient.from, DEFAULT_DESIGN.fg),
    to: cleanHex(gradient.to, DEFAULT_DESIGN.fg),
    rotation: clamp(gradient.rotation, 0, 360, 0),
  }
}

// A logo URL is kept only when it is one of this user's own qr-logos uploads.
function cleanLogo(url, userId) {
  if (typeof url !== 'string' || !url) return null
  const key = extractKeyFromUrl(url)
  if (!key || !key.startsWith('qr-logos/')) return null
  // The upload names the file "<userId>-<time>-<rand>.<ext>"; keep only this owner's files.
  const name = key.slice('qr-logos/'.length)
  return userId && !name.startsWith(`${userId}-`) ? null : url
}

/** Turns any stored or incoming value into a safe design. `userId` scopes the logo URL. */
function normalizeDesign(input, userId) {
  const d = input && typeof input === 'object' ? input : {}
  return {
    preset: oneOf(PRESETS, d.preset, DEFAULT_DESIGN.preset),
    fg: cleanHex(d.fg, DEFAULT_DESIGN.fg),
    bg: cleanHex(d.bg, DEFAULT_DESIGN.bg),
    gradient: cleanGradient(d.gradient),
    dotType: oneOf(DOT_TYPES, d.dotType, DEFAULT_DESIGN.dotType),
    eyeType: oneOf(EYE_TYPES, d.eyeType, DEFAULT_DESIGN.eyeType),
    logo_url: cleanLogo(d.logo_url, userId),
    logoSize: clamp(d.logoSize, 0.1, 0.4, DEFAULT_DESIGN.logoSize),
    margin: Math.round(clamp(d.margin, 0, 8, DEFAULT_DESIGN.margin)),
  }
}

module.exports = { DEFAULT_DESIGN, normalizeDesign, PRESETS, DOT_TYPES, EYE_TYPES }
