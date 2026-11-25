import { ACCENTS } from "@/data/sample"
import { readableOn } from "@/data/theme"

/** Names for the accent swatches, for screen readers and tooltips. */
const ACCENT_NAMES = {
  "#34d399": "Mint", "#0f8a5f": "Green", "#7c9cff": "Periwinkle", "#c2410c": "Rust",
  "#e11d48": "Rose", "#f59e0b": "Amber", "#0ea5e9": "Sky", "#09090b": "Black", "#10b981": "Emerald",
}

export const accentName = (hex) => ACCENT_NAMES[hex?.toLowerCase()] || hex || ""

/** The accents to offer in the form: the standard set, plus the card's own if it is not one of them. */
export function accentChoices(current) {
  return current && !ACCENTS.includes(current) ? [current, ...ACCENTS] : ACCENTS
}

/** The accent a new card starts with: the next of the standard set, so cards differ at a glance. */
export const nextAccent = (cardCount) => ACCENTS[cardCount % ACCENTS.length]

const HEX = /^#[0-9a-f]{6}$/i

/** A card's accent as a safe #rrggbb, and the text colour that reads on it. */
export function accentOf(card) {
  const accent = HEX.test(card?.accent || "") ? card.accent : ACCENTS[0]
  return { accent, ink: readableOn(accent) }
}
