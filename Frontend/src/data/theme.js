import { THEMES } from "./sample"

/**
 * Turns the saved appearance settings into the colours to draw with:
 * the chosen theme, with the accent and button style overridden if set.
 */
export function resolveTheme(appearance) {
  const theme = THEMES.find((t) => t.id === appearance?.themeId) || THEMES[0]
  return { ...theme, accent: appearance?.accent || theme.accent, button: appearance?.button || theme.button }
}

/** Black or white, whichever reads better on the given #rrggbb colour. */
export function readableOn(hex) {
  // Anything that is not a six-digit hex colour is treated as a dark background.
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return "#ffffff"
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? "#0b0f0d" : "#ffffff"
}
