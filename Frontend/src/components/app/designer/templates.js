import { CARD_H, CARD_W, DEVANAGARI_FONT, SAFE } from "./constants"

/*
 * Starter layouts. Each returns plain descriptions of the elements on the front
 * and back; the engine turns them into canvas objects. Everything stays editable.
 */

const SANS = "Geist Variable"
const MONO = "Geist Mono Variable"
/* Devanagari stands taller than Latin (marks above the headline and below the baseline), so it gets more room between lines. */
const NEPALI = { fontFamily: DEVANAGARI_FONT, lineHeight: 1.3 }

const text = (bind, left, top, width, fontSize, more = {}) => ({ kind: "text", bind, left, top, width, fontSize, fontFamily: SANS, ...more })
const free = (value, left, top, width, fontSize, more = {}) => ({ kind: "text", text: value, left, top, width, fontSize, fontFamily: SANS, ...more })
const rect = (left, top, width, height, fill, more = {}) => ({ kind: "rect", left, top, width, height, fill, ...more })
const circle = (left, top, radius, fill, more = {}) => ({ kind: "circle", left, top, radius, fill, ...more })
const qr = (code, left, top, size) => ({ kind: "qr", qr: code, left, top, size })

const backSide = (background, ink, accent) => ({
  background,
  items: [
    qr("offline", (CARD_W - 300) / 2, 96, 300),
    free("SCAN TO SAVE MY CONTACT", SAFE, 428, CARD_W - SAFE * 2, 22, { fontFamily: MONO, fill: ink, textAlign: "center", charSpacing: 220 }),
    text("url", SAFE, 474, CARD_W - SAFE * 2, 24, { fontFamily: MONO, fill: accent, textAlign: "center" }),
  ],
})

export const TEMPLATES = [
  {
    id: "classic",
    name: "Classic",
    build: (accent) => ({
      front: {
        background: "#ffffff",
        items: [
          circle(690, 330, 300, accent),
          circle(760, -160, 150, accent, { opacity: 0.18 }),
          text("full_name", 72, 208, 560, 62, { fontWeight: 600, fill: "#0b0f0d" }),
          text("job_title", 72, 290, 560, 28, { fill: "#4b5563" }),
          text("phone", 72, 408, 520, 24, { fontFamily: MONO, fill: "#1f2937" }),
          text("public_email", 72, 448, 520, 24, { fontFamily: MONO, fill: "#1f2937" }),
          text("url", 72, 488, 520, 24, { fontFamily: MONO, fill: "#1f2937" }),
          qr("online", 716, 178, 250),
        ],
      },
      back: backSide("#ffffff", "#4b5563", accent),
    }),
  },
  {
    id: "graphite",
    name: "Graphite",
    build: (accent) => ({
      front: {
        background: "#111715",
        items: [
          rect(72, 84, 56, 8, accent, { rx: 4, ry: 4 }),
          text("full_name", 72, 122, 600, 64, { fontWeight: 600, fill: "#f4f1ea" }),
          text("job_title", 72, 206, 600, 28, { fill: "#9ca3af" }),
          text("company", 72, 246, 600, 24, { fill: "#6b7280" }),
          text("phone", 72, 432, 520, 24, { fontFamily: MONO, fill: "#d1d5db" }),
          text("public_email", 72, 472, 520, 24, { fontFamily: MONO, fill: "#d1d5db" }),
          qr("online", 730, 268, 248),
        ],
      },
      back: backSide("#111715", "#9ca3af", accent),
    }),
  },
  {
    id: "split",
    name: "Split",
    build: (accent) => ({
      front: {
        background: "#f4f1ea",
        items: [
          rect(0, 0, 380, CARD_H, accent),
          qr("online", 65, 175, 250),
          text("full_name", 440, 150, 560, 58, { fontWeight: 700, fill: "#0b0f0d" }),
          text("job_title", 440, 228, 560, 28, { fill: "#4b5563" }),
          rect(440, 296, 64, 4, accent),
          text("phone", 440, 340, 560, 24, { fontFamily: MONO, fill: "#1f2937" }),
          text("public_email", 440, 380, 560, 24, { fontFamily: MONO, fill: "#1f2937" }),
          text("website", 440, 420, 560, 24, { fontFamily: MONO, fill: "#1f2937" }),
        ],
      },
      back: backSide("#f4f1ea", "#4b5563", accent),
    }),
  },
  {
    id: "minimal",
    name: "Minimal",
    build: (accent) => ({
      front: {
        background: "#ffffff",
        items: [
          text("full_name", SAFE, 190, CARD_W - SAFE * 2, 66, { fontWeight: 500, fill: "#0b0f0d", textAlign: "center" }),
          rect((CARD_W - 72) / 2, 290, 72, 4, accent),
          text("job_title", SAFE, 324, CARD_W - SAFE * 2, 28, { fill: "#4b5563", textAlign: "center" }),
          text("public_email", SAFE, 486, CARD_W - SAFE * 2, 22, { fontFamily: MONO, fill: "#6b7280", textAlign: "center", charSpacing: 60 }),
        ],
      },
      back: {
        background: "#ffffff",
        items: [
          qr("online", (CARD_W - 320) / 2, 84, 320),
          text("url", SAFE, 446, CARD_W - SAFE * 2, 24, { fontFamily: MONO, fill: accent, textAlign: "center" }),
        ],
      },
    }),
  },
  {
    id: "editorial",
    name: "Editorial",
    build: (accent) => ({
      front: {
        background: accent,
        items: [
          text("full_name", 72, 72, 620, 78, { fontFamily: "Georgia", fontWeight: 700, fill: "#ffffff", lineHeight: 1 }),
          text("job_title", 72, 258, 620, 28, { fontFamily: "Georgia", fontStyle: "italic", fill: "#ffffff", opacity: 0.85 }),
          rect(72, 420, 906, 2, "#ffffff", { opacity: 0.4 }),
          text("phone", 72, 452, 440, 24, { fontFamily: MONO, fill: "#ffffff" }),
          text("public_email", 72, 492, 440, 24, { fontFamily: MONO, fill: "#ffffff" }),
          qr("online", 748, 150, 230),
        ],
      },
      back: backSide("#ffffff", "#4b5563", accent),
    }),
  },
  {
    id: "bilingual",
    name: "Bilingual",
    build: (accent) => ({
      front: {
        background: "#ffffff",
        items: [
          rect(72, 84, 56, 8, accent, { rx: 4, ry: 4 }),
          text("full_name", 72, 118, 600, 54, { fontWeight: 600, fill: "#0b0f0d" }),
          text("full_name_ne", 72, 190, 600, 44, { ...NEPALI, fontWeight: 600, fill: "#0b0f0d" }),
          text("job_title", 72, 274, 600, 26, { fill: "#4b5563" }),
          text("job_title_ne", 72, 312, 600, 25, { ...NEPALI, fill: "#4b5563" }),
          text("phone", 72, 448, 560, 24, { fontFamily: MONO, fill: "#1f2937" }),
          text("public_email", 72, 488, 560, 24, { fontFamily: MONO, fill: "#1f2937" }),
          qr("online", 730, 176, 248),
        ],
      },
      back: backSide("#ffffff", "#4b5563", accent),
    }),
  },
  {
    id: "nepali",
    name: "Nepali",
    build: (accent) => ({
      front: {
        background: "#fbfaf7",
        items: [
          rect(670, 0, 380, CARD_H, accent),
          rect(717, 157, 286, 286, "#ffffff", { rx: 20, ry: 20 }),
          qr("online", 735, 175, 250),
          text("full_name_ne", 72, 112, 560, 64, { ...NEPALI, fontWeight: 700, fill: "#1c1917" }),
          text("job_title_ne", 72, 204, 560, 30, { ...NEPALI, fontWeight: 500, fill: "#44403c" }),
          text("company_ne", 72, 252, 560, 24, { ...NEPALI, fill: "#78716c" }),
          rect(72, 318, 64, 4, accent),
          text("full_name", 72, 350, 560, 24, { fontWeight: 600, fill: "#1c1917" }),
          text("job_title", 72, 384, 560, 20, { fill: "#57534e" }),
          text("phone", 72, 456, 560, 21, { fontFamily: MONO, fill: "#44403c" }),
          text("public_email", 72, 490, 560, 21, { fontFamily: MONO, fill: "#44403c" }),
        ],
      },
      back: {
        background: "#fbfaf7",
        items: [
          qr("offline", (CARD_W - 300) / 2, 96, 300),
          free("सम्पर्क सेभ गर्न स्क्यान गर्नुहोस्", SAFE, 420, CARD_W - SAFE * 2, 26, { ...NEPALI, fill: "#44403c", textAlign: "center" }),
          text("url", SAFE, 474, CARD_W - SAFE * 2, 24, { fontFamily: MONO, fill: "#1c1917", textAlign: "center" }),
        ],
      },
    }),
  },
  {
    id: "code",
    name: "Code Only",
    build: () => ({
      front: { background: "#ffffff", items: [qr("online", (CARD_W - 360) / 2, (CARD_H - 360) / 2, 360)] },
      back: { background: "#ffffff", items: [qr("offline", (CARD_W - 360) / 2, (CARD_H - 360) / 2, 360)] },
    }),
  },
  {
    id: "monogram",
    name: "Monogram",
    build: (accent) => ({
      front: {
        background: "#111715",
        items: [
          circle(84, 180, 120, accent),
          text("initials", 84, 238, 240, 104, { fontWeight: 600, fill: "#ffffff", textAlign: "center" }),
          text("full_name", 400, 176, 580, 56, { fontWeight: 600, fill: "#f4f1ea" }),
          text("job_title", 400, 250, 580, 26, { fill: "#9ca3af" }),
          rect(400, 312, 56, 4, accent),
          text("phone", 400, 344, 560, 23, { fontFamily: MONO, fill: "#d1d5db" }),
          text("public_email", 400, 382, 560, 23, { fontFamily: MONO, fill: "#d1d5db" }),
        ],
      },
      back: {
        background: "#f4f1ea",
        items: [
          qr("online", (CARD_W - 300) / 2, 96, 300),
          free("SCAN TO OPEN MY PROFILE", SAFE, 428, CARD_W - SAFE * 2, 22, { fontFamily: MONO, fill: "#4b5563", textAlign: "center", charSpacing: 220 }),
          text("url", SAFE, 474, CARD_W - SAFE * 2, 24, { fontFamily: MONO, fill: "#111715", textAlign: "center" }),
        ],
      },
    }),
  },
  {
    id: "frame",
    name: "Frame",
    build: (accent) => ({
      front: {
        background: "#fbfaf7",
        items: [
          rect(SAFE, SAFE, CARD_W - SAFE * 2 - 3, CARD_H - SAFE * 2 - 3, "transparent", { stroke: accent, strokeWidth: 3 }),
          text("full_name", 90, 168, CARD_W - 180, 60, { fontFamily: "Georgia", fill: "#1c1917", textAlign: "center" }),
          rect((CARD_W - 48) / 2, 262, 48, 3, accent),
          text("job_title", 90, 292, CARD_W - 180, 24, { fontFamily: MONO, fill: "#57534e", textAlign: "center", charSpacing: 160 }),
          text("phone", 90, 416, CARD_W - 180, 22, { fontFamily: MONO, fill: "#44403c", textAlign: "center" }),
          text("public_email", 90, 452, CARD_W - 180, 22, { fontFamily: MONO, fill: "#44403c", textAlign: "center" }),
        ],
      },
      back: {
        background: "#fbfaf7",
        items: [
          rect(SAFE, SAFE, CARD_W - SAFE * 2 - 3, CARD_H - SAFE * 2 - 3, "transparent", { stroke: accent, strokeWidth: 3 }),
          qr("online", (CARD_W - 290) / 2, 110, 290),
          text("url", 90, 440, CARD_W - 180, 23, { fontFamily: MONO, fill: "#44403c", textAlign: "center" }),
        ],
      },
    }),
  },
  {
    id: "band",
    name: "Band",
    build: (accent) => ({
      front: {
        background: "#ffffff",
        items: [
          rect(0, 452, CARD_W, 148, accent),
          text("full_name", 72, 108, 600, 62, { fontWeight: 700, fill: "#0b0f0d" }),
          text("job_title", 72, 188, 600, 28, { fill: "#4b5563" }),
          text("company", 72, 230, 600, 24, { fill: "#9ca3af" }),
          qr("online", 742, 84, 236),
          text("phone", 72, 496, 330, 23, { fontFamily: MONO, fill: "#ffffff" }),
          text("public_email", 420, 496, 420, 23, { fontFamily: MONO, fill: "#ffffff" }),
        ],
      },
      back: backSide(accent, "#ffffff", "#ffffff"),
    }),
  },
  {
    id: "duotone",
    name: "Duotone",
    build: (accent) => ({
      front: {
        background: "#ffffff",
        items: [
          rect(0, 0, CARD_W, 300, accent),
          text("full_name", 72, 104, 620, 62, { fontWeight: 600, fill: "#ffffff" }),
          text("job_title", 72, 186, 620, 28, { fill: "#ffffff", opacity: 0.85 }),
          text("phone", 72, 368, 560, 24, { fontFamily: MONO, fill: "#1f2937" }),
          text("public_email", 72, 408, 560, 24, { fontFamily: MONO, fill: "#1f2937" }),
          text("website", 72, 448, 560, 24, { fontFamily: MONO, fill: "#1f2937" }),
          rect(722, 162, 276, 276, "#ffffff", { rx: 20, ry: 20 }),
          qr("online", 740, 180, 240),
        ],
      },
      back: backSide("#ffffff", "#4b5563", accent),
    }),
  },
  {
    id: "ledger",
    name: "Ledger",
    build: (accent) => ({
      front: {
        background: "#f4f1ea",
        items: [
          rect(0, 0, 22, CARD_H, accent),
          text("company", 84, 72, 600, 22, { fontFamily: MONO, fill: "#57534e", charSpacing: 200 }),
          text("full_name", 84, 196, 600, 64, { fontFamily: "Georgia", fontWeight: 700, fill: "#1c1917" }),
          text("job_title", 84, 282, 600, 26, { fontFamily: "Georgia", fontStyle: "italic", fill: "#57534e" }),
          rect(84, 438, 600, 2, "#1c1917", { opacity: 0.2 }),
          text("phone", 84, 462, 290, 22, { fontFamily: MONO, fill: "#1c1917" }),
          text("public_email", 384, 462, 330, 22, { fontFamily: MONO, fill: "#1c1917" }),
          qr("online", 760, 180, 232),
        ],
      },
      back: backSide("#f4f1ea", "#57534e", "#1c1917"),
    }),
  },
  {
    id: "blank",
    name: "Blank",
    build: () => ({
      front: { background: "#ffffff", items: [] },
      back: { background: "#ffffff", items: [] },
    }),
  },
]
