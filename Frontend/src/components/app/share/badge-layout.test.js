// Run with: node --test src/components/app/share/badge-layout.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  BADGE_INSET_MM, BADGE_SIZES, MAX_BADGES, QR_MIN_MM, SHEET, SHEET_MARGIN_MM, badgeSizeById, layoutBadge, paginate, qrBoxSize, sheetGrid,
} from "./badge-layout.js"
import { PRINT_DPI, QR_QUIET_MODULES, qrPlacement } from "./counter-stand-layout.js"

/* The same generous stand-in for the canvas that the counter stand's checks use. */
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

const PX = PRINT_DPI / 25.4
const overlap = (a, b, slack = 0.5) =>
  a.x < b.x + b.w - slack && b.x < a.x + a.w - slack && a.y < b.y + b.h - slack && b.y < a.y + a.h - slack
const inside = (box, area, slack = 0.5) =>
  box.x >= area.x - slack && box.y >= area.y - slack
  && box.x + box.w <= area.x + area.w + slack && box.y + box.h <= area.y + area.h + slack

test("the two badge sizes", () => {
  assert.deepEqual(BADGE_SIZES.map((s) => [s.id, s.perPage, s.widthMm, s.heightMm]), [["8", 8, 90, 65], ["6", 6, 95, 85]])
  assert.equal(badgeSizeById("6").perPage, 6)
  assert.equal(badgeSizeById("nonsense").perPage, 8)
  assert.equal(MAX_BADGES, 200)
})

for (const size of BADGE_SIZES) {
  test(`${size.perPage} per page: the grid fits A4 with margins and no badge overlaps another`, () => {
    const grid = sheetGrid(size)
    // A4 at 300 dots per inch.
    assert.deepEqual([grid.width, grid.height], [2480, 3508])
    assert.equal(grid.cells.length, size.perPage)
    assert.equal(size.cols * size.rows, size.perPage)

    const margin = SHEET_MARGIN_MM * PX
    for (const cell of grid.cells) {
      assert.ok(Number.isInteger(cell.x) && Number.isInteger(cell.y) && Number.isInteger(cell.w) && Number.isInteger(cell.h))
      assert.ok(cell.x >= margin && cell.y >= margin, "clear of the left and top edge")
      assert.ok(cell.x + cell.w <= grid.width - margin && cell.y + cell.h <= grid.height - margin, "clear of the right and bottom edge")
      // The printed badge is the size it claims, to within a pixel.
      assert.ok(Math.abs(cell.w - size.widthMm * PX) <= 1 && Math.abs(cell.h - size.heightMm * PX) <= 1)
    }
    assert.ok(grid.marginMm.x >= SHEET_MARGIN_MM && grid.marginMm.y >= SHEET_MARGIN_MM)
    assert.ok(size.cols * size.widthMm <= SHEET.widthMm - 2 * SHEET_MARGIN_MM)
    assert.ok(size.rows * size.heightMm <= SHEET.heightMm - 2 * SHEET_MARGIN_MM)

    for (let i = 0; i < grid.cells.length; i++) {
      for (let j = i + 1; j < grid.cells.length; j++) assert.ok(!overlap(grid.cells[i], grid.cells[j], 0), `badges ${i} and ${j}`)
    }
    // Neighbours share an edge exactly, so one cut separates them.
    assert.equal(grid.cells[0].x + grid.cells[0].w, grid.cells[1].x)
    assert.equal(grid.cells[0].y + grid.cells[0].h, grid.cells[size.cols].y)

    // Cut guides: every grid line, outer edge included, none outside the grid.
    assert.equal(grid.guides.length, size.cols + 1 + size.rows + 1)
    const last = grid.cells.at(-1)
    for (const line of grid.guides) {
      assert.ok(line.x1 >= grid.cells[0].x && line.x2 <= last.x + last.w)
      assert.ok(line.y1 >= grid.cells[0].y && line.y2 <= last.y + last.h)
      assert.ok(line.x1 === line.x2 || line.y1 === line.y2)
    }
  })
}

test("pages hold the size's number of badges, and 200 badges make 25 or 34 sheets", () => {
  const people = Array.from({ length: MAX_BADGES }, (_, i) => ({ name: `Person ${i}` }))
  const eight = paginate(people, badgeSizeById("8"))
  assert.equal(eight.length, 25)
  assert.ok(eight.every((page) => page.length === 8))
  const six = paginate(people, badgeSizeById("6"))
  assert.equal(six.length, 34)
  assert.equal(six.at(-1).length, 2)
  assert.deepEqual(paginate([], badgeSizeById("8")), [])
  assert.deepEqual(six.flat(), people)
})

// QR versions 1 to 40 have 21 to 177 modules a side.
const ALL_MODULES = Array.from({ length: 40 }, (_, i) => 21 + i * 4)

test("the code is at least 25 mm with whole-pixel modules and its full quiet zone", () => {
  for (const dpi of [PRINT_DPI, 110]) {
    for (const modules of ALL_MODULES) {
      for (const preferred of [0, 200, 400, 500]) {
        const box = qrBoxSize(modules, preferred, dpi)
        const placed = qrPlacement(box, modules)
        assert.ok(Number.isInteger(placed.module) && placed.module >= 1)
        assert.ok(placed.size >= (QR_MIN_MM * dpi) / 25.4, `${modules} modules at ${dpi} dpi: ${(placed.size / dpi * 25.4).toFixed(1)} mm`)
        assert.ok(placed.offset >= QR_QUIET_MODULES * placed.module, "quiet zone on the near side")
        assert.ok(box - placed.offset - placed.size >= QR_QUIET_MODULES * placed.module, "quiet zone on the far side")
      }
    }
  }
  assert.equal(QR_MIN_MM, 25)
})

const PEOPLE = {
  typical: { name: "Aarav Shrestha", title: "Product Designer · Himalaya Tech Labs", eventName: "Kathmandu Tech Meetup 2026" },
  bare: { name: "Sita" },
  nepali: { name: "आरव श्रेष्ठ", title: "प्रोडक्ट डिजाइनर · हिमालय टेक ल्याब्स", eventName: "काठमाडौं टेक भेला २०८३" },
  long: {
    name: "Dr. Bishnu Prasad Bhattarai-Upadhyaya Chaudhary Kshetri",
    title: "Associate Professor of Computer Science and Information Technology, Tribhuvan University Institute of Engineering",
    eventName: "The Fourteenth Annual National Conference on Information and Communication Technology for Development",
  },
  longNepali: {
    name: "डाक्टर विष्णुप्रसाद भट्टराई उपाध्याय चौधरी क्षेत्री",
    title: "कम्प्युटर विज्ञान तथा सूचना प्रविधिका सहप्राध्यापक, त्रिभुवन विश्वविद्यालय इन्जिनियरिङ अध्ययन संस्थान",
    eventName: "विकासका लागि सूचना तथा सञ्चार प्रविधिसम्बन्धी चौधौं वार्षिक राष्ट्रिय सम्मेलन",
  },
  oneWord: { name: "Supercalifragilisticexpialidocious-Kathmandu-Nepal", title: "Volunteer" },
  noEvent: { name: "Pemba Sherpa", title: "Organiser" },
}

for (const size of BADGE_SIZES) {
  for (const [label, person] of Object.entries(PEOPLE)) {
    test(`${size.perPage} per page / ${label}: inside the badge, nothing overlaps, the code keeps its size`, () => {
      const grid = sheetGrid(size)
      for (const modules of ALL_MODULES) {
        // Checked in a corner cell and a middle one.
        for (const cell of [grid.cells[0], grid.cells.at(-1), grid.cells[size.cols]]) {
          const layout = layoutBadge({ cell, ...person, modules, measure })
          const where = `${modules} modules`

          // Nothing nears a cut line: the band keeps 3 mm, everything else 5 mm.
          const bandArea = { x: cell.x + 3 * PX, y: cell.y + 3 * PX, w: cell.w - 6 * PX, h: cell.h - 6 * PX }
          const contentArea = { x: cell.x + BADGE_INSET_MM * PX, y: cell.y + BADGE_INSET_MM * PX, w: cell.w - 2 * BADGE_INSET_MM * PX, h: cell.h - 2 * BADGE_INSET_MM * PX }
          for (const box of layout.boxes) {
            assert.ok(inside(box, box.id === "band" ? bandArea : contentArea), `${box.id} is inside the badge (${where})`)
            if (box.id !== "band") assert.ok(inside(box, layout.safe), `${box.id} is inside the safe area (${where})`)
          }
          for (let i = 0; i < layout.boxes.length; i++) {
            for (let j = i + 1; j < layout.boxes.length; j++) {
              assert.ok(!overlap(layout.boxes[i], layout.boxes[j]), `${layout.boxes[i].id} and ${layout.boxes[j].id} do not overlap (${where})`)
            }
          }

          // The code: at least 25 mm across, on whole pixels, with its quiet zone inside its white square.
          const placed = qrPlacement(layout.qr.size, modules)
          assert.ok(placed.size >= QR_MIN_MM * PX, `code is ${(placed.size / PX).toFixed(1)} mm (${where})`)
          assert.ok(placed.offset >= QR_QUIET_MODULES * placed.module)
          assert.ok(Number.isInteger(layout.qr.x) && Number.isInteger(layout.qr.y))

          // Text: at most two lines, none wider than the room it was given.
          const room = layout.wide ? layout.safe.w - layout.qr.size - 4 * PX : layout.safe.w
          for (const block of [layout.name, layout.title]) {
            if (!block) continue
            assert.ok(block.lines.length >= 1 && block.lines.length <= 2)
            for (const line of block.lines) assert.ok(measure(line, block) <= room + 0.5, `"${line}" fits (${where})`)
          }
          if (person.eventName) {
            assert.ok(measure(layout.band.text.text, layout.band.text) <= layout.band.w - 6 * PX + 0.5)
          } else {
            assert.equal(layout.band.text, null)
          }
          assert.equal(Boolean(layout.title), Boolean(person.title))
        }
      }
    })
  }
}

test("the wide badge sets text beside the code, the tall one above it", () => {
  const person = PEOPLE.typical
  const wide = layoutBadge({ cell: sheetGrid(badgeSizeById("8")).cells[0], ...person, modules: 33, measure })
  assert.equal(wide.wide, true)
  assert.ok(wide.name.box.x + wide.name.box.w <= wide.qr.x)
  const tall = layoutBadge({ cell: sheetGrid(badgeSizeById("6")).cells[0], ...person, modules: 33, measure })
  assert.equal(tall.wide, false)
  assert.ok(tall.name.box.y + tall.name.box.h <= tall.qr.y)
  // A short name is not shrunk.
  assert.equal(tall.name.lines.length, 1)
  assert.equal(tall.name.truncated, false)
})

test("a smaller preview keeps the same proportions and rules", () => {
  const size = badgeSizeById("8")
  const grid = sheetGrid(size, 110)
  assert.deepEqual([grid.width, grid.height], [909, 1286])
  const layout = layoutBadge({ cell: grid.cells[3], ...PEOPLE.nepali, modules: 33, measure, dpi: 110 })
  for (const box of layout.boxes) assert.ok(inside(box, grid.cells[3]))
  assert.ok(qrPlacement(layout.qr.size, 33).size >= (QR_MIN_MM * 110) / 25.4)
})
