/* Names for the accent choices, so they are not announced as hex codes. */
const ACCENT_NAMES = {
  "#34d399": "Emerald", "#0f8a5f": "Forest", "#7c9cff": "Periwinkle", "#c2410c": "Rust",
  "#e11d48": "Crimson", "#f59e0b": "Amber", "#0ea5e9": "Sky", "#09090b": "Ink",
}

export const accentName = (hex) => ACCENT_NAMES[hex] || hex

/** The dictionary key (profile namespace) for an accent's name: "accent.emerald". Undefined for a colour with no name. */
export const accentKey = (hex) => (ACCENT_NAMES[hex] ? `accent.${ACCENT_NAMES[hex].toLowerCase()}` : undefined)

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two #rrggbb colours, 1 to 21. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
