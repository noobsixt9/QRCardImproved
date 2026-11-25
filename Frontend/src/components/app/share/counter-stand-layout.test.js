// Run with: node --test src/components/app/share/counter-stand-layout.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  PAPERS, PRINT_DPI, QR_QUIET_MODULES, QUIET_MARGIN_MM, fitText, layoutStand, paperPixels, qrPlacement, truncateToWidth,
} from "./counter-stand-layout.js"

/*
 * A stand-in for the canvas: every letter is a fixed share of the font size, wider when bold.
 * It is deliberately generous (real Geist and Noto Sans Devanagari set narrower), so a layout
 * that holds here holds on the canvas.
 */
function measure(text, { size, weight }) {
  let units = 0
  for (const char of text) {
    if (/\p{M}/u.test(char)) units += 0.15
    else if (char === " ") units += 0.3
    else if (/\p{Script=Devanagari}/u.test(char)) units += 0.72
    else units += 0.6
  }
  return units * size * (weight >= 700 ? 1.06 : 1)
}

const ALL_BADGES = [
  { id: "items", label: "Price List", labelNe: "मूल्य सूची" },
  { id: "hours", label: "Opening Hours", labelNe: "खुल्ने समय" },
  { id: "whatsapp", label: "WhatsApp", labelNe: "" },
  { id: "location", label: "Location", labelNe: "ठेगाना" },
  { id: "pay", label: "Pay by QR", labelNe: "QR बाट भुक्तानी" },
]

const CASES = {
  typical: {
    name: "Himalayan Java Coffee",
    nameNe: "हिमालयन जाभा कफी",
    headline: "Scan to Open Our Page",
    headlineNe: "हाम्रो पेज खोल्न स्क्यान गर्नुहोस्",
    badges: ALL_BADGES,
    address: "qrcard.com.np/u/himalayanjava",
  },
  bare: { name: "Sita", address: "localhost:5173/u/sita" },
  noNepali: { name: "Bhatbhateni Salon", headline: "Scan to Open Our Page", badges: ALL_BADGES.slice(0, 2), address: "qrcard.com.np/u/salon" },
  long: {
    name: "Shree Pashupatinath Ayurvedic Polyclinic and Diagnostic Research Centre Private Limited Kathmandu",
    nameNe: "श्री पशुपतिनाथ आयुर्वेदिक पोलिक्लिनिक तथा डायग्नोस्टिक अनुसन्धान केन्द्र प्राइभेट लिमिटेड काठमाडौं",
    headline: "Scan This Code With Your Phone Camera to Open Our Page Today",
    headlineNe: "हाम्रो पेज खोल्न आफ्नो फोनको क्यामेराले यो कोड स्क्यान गर्नुहोस् धन्यवाद",
    badges: ALL_BADGES.map((badge) => ({ ...badge, label: `${badge.label} and Much More Besides` })),
    address: "a-very-long-preview-host-name.example.com.np/u/shreepashupatinathpolyclinic-kathmandu",
  },
  oneWord: { name: "Supercalifragilisticexpialidocious-Pasal-Kathmandu-Nepal", headline: "Scan", address: "x.np/u/a" },
}

const inside = (box, area, slack = 0.5) =>
  box.x >= area.x - slack && box.y >= area.y - slack
  && box.x + box.w <= area.x + area.w + slack && box.y + box.h <= area.y + area.h + slack

test("paper sizes at print resolution", () => {
  assert.equal(PRINT_DPI, 300)
  assert.deepEqual(paperPixels(PAPERS[0]), { width: 1748, height: 2480 })
  assert.deepEqual(paperPixels(PAPERS[1]), { width: 1240, height: 1748 })
})

for (const paper of PAPERS) {
  for (const [label, input] of Object.entries(CASES)) {
    test(`${paper.name} / ${label}: inside the safe area, nothing overlaps, nothing overflows`, () => {
      const layout = layoutStand({ paper, measure, ...input })
      const pxPerMm = PRINT_DPI / 25.4
      const { safe } = layout

      // The safe area keeps clear of the 3 mm a printer may lose.
      assert.ok(safe.x >= QUIET_MARGIN_MM * pxPerMm && safe.y >= QUIET_MARGIN_MM * pxPerMm)
      assert.ok(safe.x + safe.w <= layout.width - QUIET_MARGIN_MM * pxPerMm)
      assert.ok(safe.y + safe.h <= layout.height - QUIET_MARGIN_MM * pxPerMm)

      for (const box of layout.boxes) assert.ok(inside(box, safe), `${box.id} is inside the safe area`)

      // Parts come top to bottom with space between them.
      for (let i = 1; i < layout.boxes.length; i++) {
        const above = layout.boxes[i - 1]
        const below = layout.boxes[i]
        assert.ok(below.y >= above.y + above.h - 0.5, `${below.id} starts below ${above.id}`)
      }
      const qrIndex = layout.boxes.findIndex((box) => box.id === "qr")
      const beforeQr = layout.boxes[qrIndex - 1]
      const afterQr = layout.boxes[qrIndex + 1]
      assert.ok(layout.qr.y - (beforeQr.y + beforeQr.h) >= 4.9 * layout.unit, "space above the QR")
      assert.ok(afterQr.y - (layout.qr.y + layout.qr.size) >= 4.9 * layout.unit, "space below the QR")

      // Every line of text is no wider than the safe area.
      for (const block of [layout.name, layout.nameNe, layout.headline, layout.headlineNe]) {
        if (!block) continue
        assert.ok(block.lines.length <= 2)
        for (const line of block.lines) {
          assert.ok(measure(line, block) <= safe.w + 0.5, `"${line}" fits the width`)
        }
      }

      // The QR stays large: at least 40 mm even on A6 with the longest text.
      const qrMm = layout.qr.size / pxPerMm
      assert.ok(qrMm >= 40, `QR is ${qrMm.toFixed(1)} mm`)
      assert.ok(layout.qr.size <= safe.w)

      // Badges: equal cells in a centred row, each label inside its own cell.
      if (layout.badges) {
        const row = layout.badges
        row.items.forEach((item, index) => {
          assert.ok(measure(item.label, { size: row.labelSize, weight: 600 }) <= row.cellW + 0.5)
          if (item.labelNe) assert.ok(measure(item.labelNe, { size: row.labelNeSize, weight: 500 }) <= row.cellW + 0.5)
          if (index > 0) assert.ok(item.cx - row.items[index - 1].cx >= row.cellW)
          assert.ok(item.cx - row.cellW / 2 >= safe.x - 0.5 && item.cx + row.cellW / 2 <= safe.x + safe.w + 0.5)
        })
        assert.ok(row.icon <= row.cellW)
      }

      // Footer: the address and the brand word do not meet.
      const { footer } = layout
      const addressW = footer.address ? measure(footer.address.text, footer.address) : 0
      const markW = measure(footer.mark.text, footer.mark)
      assert.ok(addressW + markW + 3.9 * layout.unit <= safe.w)
      assert.equal(Math.round(footer.ruleY + 7 * layout.unit), Math.round(safe.y + safe.h))
    })
  }
}

test("a long name shrinks, then wraps, then is cut short", () => {
  const options = { maxWidth: 1000, max: 100, min: 60, maxLines: 2, weight: 700, measure }
  const short = fitText("Sita Cafe", options)
  assert.deepEqual([short.lines.length, short.size, short.truncated], [1, 100, false])

  const medium = fitText("Himalayan Java Cafe", options)
  assert.equal(medium.lines.length, 1)
  assert.ok(medium.size < 100 && medium.size >= 80)

  const wrapped = fitText("Himalayan Java Coffee House Thamel", options)
  assert.equal(wrapped.lines.length, 2)
  assert.equal(wrapped.truncated, false)
  assert.equal(wrapped.lines.join(" "), "Himalayan Java Coffee House Thamel")

  const cut = fitText(CASES.long.name, options)
  assert.equal(cut.size, 60)
  assert.equal(cut.truncated, true)
  assert.ok(cut.lines[1].endsWith("…"))
  for (const line of cut.lines) assert.ok(measure(line, { size: 60, weight: 700 }) <= 1000)

  assert.equal(fitText("   ", options), null)
})

test("cutting text short keeps Devanagari clusters whole", () => {
  const width = (text) => measure(text, { size: 10, weight: 500 })
  const cut = truncateToWidth("स्क्यान गर्नुहोस्", 60, width)
  assert.ok(cut.endsWith("…") && width(cut) <= 60)
  // No cut may leave a joining sign (virama) or a vowel sign hanging before the dots.
  assert.ok(!/[्ा-ौ]…$/.test(cut) || /\P{M}[ा-ौ]…$/u.test(cut))
  assert.ok(!/्…$/.test(cut))
})

test("QR modules are whole pixels with the full quiet zone", () => {
  for (const box of [472, 767, 1086]) {
    for (const modules of [25, 29, 33, 37, 41]) {
      const place = qrPlacement(box, modules)
      assert.ok(Number.isInteger(place.module) && place.module >= 8, "a module is at least 8 px (0.68 mm)")
      assert.ok(place.offset >= QR_QUIET_MODULES * place.module, "quiet zone on the near side")
      assert.ok(box - place.offset - place.size >= QR_QUIET_MODULES * place.module, "quiet zone on the far side")
    }
  }
})
