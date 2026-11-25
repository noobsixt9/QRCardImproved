// Run with: node --test src/components/app/share/table-qr-layout.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import { QR_MIN_MM } from "./badge-layout.js"
import { PRINT_DPI, QR_QUIET_MODULES, qrPlacement } from "./counter-stand-layout.js"
import {
  MAX_TABLES, SCAN_LINE, SHEET, SHEET_MARGIN_MM, TABLE_LABEL_MAX, TENT_INSET_MM, TENT_SIZES, addTableRange, cleanTables, layoutTent,
  newTableId, paginate, readTables, sameTables, sheetGrid, tableProblems, tableScanUrl, tentSheetCount, tentSizeById,
} from "./table-qr-layout.js"

/* The same generous stand-in for the canvas that the badge and counter stand checks use. */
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

/** A random source that walks through fixed values, so the ids in a test are known. */
const counter = () => { let n = 0; return () => ((n++ * 7919) % 961) / 961 }

test("the two sheet layouts: 6 or 12 to an A4 page", () => {
  assert.deepEqual(TENT_SIZES.map((s) => [s.id, s.perPage, s.cols * s.rows]), [["6", 6, 6], ["12", 12, 12]])
  assert.equal(tentSizeById("12").perPage, 12)
  assert.equal(tentSizeById("nonsense").perPage, 6)
  assert.deepEqual([tentSheetCount(0, "6"), tentSheetCount(6, "6"), tentSheetCount(7, "6"), tentSheetCount(60, "12"), tentSheetCount(60, "6")], [0, 1, 2, 5, 10])
})

for (const size of TENT_SIZES) {
  test(`${size.perPage} per page: the grid fits A4 with margins, cells share edges and never overlap`, () => {
    const grid = sheetGrid(size)
    assert.deepEqual([grid.width, grid.height], [2480, 3508])
    assert.equal(grid.cells.length, size.perPage)
    assert.ok(size.cols * size.widthMm <= SHEET.widthMm - 2 * SHEET_MARGIN_MM)
    assert.ok(size.rows * size.heightMm <= SHEET.heightMm - 2 * SHEET_MARGIN_MM)
    const margin = SHEET_MARGIN_MM * PX
    for (const cell of grid.cells) {
      assert.ok(cell.x >= margin && cell.y >= margin && cell.x + cell.w <= grid.width - margin && cell.y + cell.h <= grid.height - margin)
      assert.ok(Math.abs(cell.w - size.widthMm * PX) <= 1 && Math.abs(cell.h - size.heightMm * PX) <= 1)
    }
    for (let i = 0; i < grid.cells.length; i++) {
      for (let j = i + 1; j < grid.cells.length; j++) assert.ok(!overlap(grid.cells[i], grid.cells[j], 0), `tents ${i} and ${j}`)
    }
    assert.equal(grid.cells[0].x + grid.cells[0].w, grid.cells[1].x)
    assert.equal(grid.cells[0].y + grid.cells[0].h, grid.cells[size.cols].y)
    // Cut guides: every grid line, outer edge included.
    assert.equal(grid.guides.length, size.cols + 1 + size.rows + 1)
  })

  const cases = [
    ["a short label", "Himalayan Café", "Table 4"],
    ["the longest label", "The Very Long Named Restaurant & Bar of Thamel", "W".repeat(TABLE_LABEL_MAX)],
    ["a Nepali name and label", "हिमालयन क्याफे एन्ड रेस्टुरेन्ट", "टेबल नम्बर १२"],
    ["no business name", "", "Rooftop 2"],
    ["a single digit", "Momo Hut", "7"],
  ]
  // 25 to 45 modules: a short local address up to a long production one.
  for (const modules of [25, 29, 33, 37, 41, 45]) {
    for (const [what, businessName, label] of cases) {
      test(`${size.perPage} per page, ${modules} modules, ${what}: nothing overlaps, leaves the tent or nears a cut`, () => {
        const grid = sheetGrid(size)
        for (const cell of [grid.cells[0], grid.cells.at(-1)]) {
          const layout = layoutTent({ cell, businessName, label, modules, measure })
          assert.equal(layout.fits, true, "everything fits the height")
          for (const box of layout.boxes) assert.ok(inside(box, layout.safe), `${box.id} stays inside the safe area`)
          assert.ok(inside(layout.safe, cell, 0))
          assert.ok(Math.abs(layout.safe.x - cell.x - TENT_INSET_MM * PX) < 0.01)
          for (let i = 0; i < layout.boxes.length; i++) {
            for (let j = i + 1; j < layout.boxes.length; j++) {
              assert.ok(!overlap(layout.boxes[i], layout.boxes[j]), `${layout.boxes[i].id} and ${layout.boxes[j].id}`)
            }
          }
          // Top to bottom: name, label, code, English line, Nepali line.
          const order = layout.boxes.map((box) => box.id)
          assert.deepEqual(order, [...(businessName ? ["name"] : []), "label", "qr", "captionEn", "captionNe"])
          for (let i = 1; i < layout.boxes.length; i++) assert.ok(layout.boxes[i].y >= layout.boxes[i - 1].y + layout.boxes[i - 1].h - 0.5)

          // The code: whole-pixel modules, the full quiet zone, at least 25 mm across.
          const placed = qrPlacement(layout.qr.size, modules)
          assert.ok(Number.isInteger(placed.module) && placed.module >= 1)
          assert.ok(placed.offset >= placed.module * QR_QUIET_MODULES)
          assert.ok(placed.size >= QR_MIN_MM * PX - 0.5, `the code is ${(placed.size / PX).toFixed(1)} mm`)
          assert.ok(Number.isInteger(layout.qr.x) && Number.isInteger(layout.qr.y))

          // The table label is the largest text on the tent by a wide margin.
          assert.ok(layout.label.size >= 4.2 * PX - 0.01, "the label never drops under 4.2 mm")
          assert.ok(layout.label.size > layout.captionEn.size * 1.6)
          if (layout.name) assert.ok(layout.label.size > layout.name.size * 1.3)
          // No line is ever wider than the safe area.
          for (const block of [layout.name, layout.label, layout.captionEn, layout.captionNe].filter(Boolean)) {
            for (const line of block.lines) assert.ok(measure(line, block) <= layout.safe.w + 0.5)
          }
          assert.equal(layout.captionEn.lines.join(" "), SCAN_LINE.en)
          assert.equal(layout.captionNe.lines.join(" "), SCAN_LINE.ne)
        }
      })
    }
  }
}

test("a short label is printed large", () => {
  const big = layoutTent({ cell: sheetGrid(TENT_SIZES[0]).cells[0], businessName: "Momo Hut", label: "Table 4", modules: 33, measure })
  const small = layoutTent({ cell: sheetGrid(TENT_SIZES[1]).cells[0], businessName: "Momo Hut", label: "Table 4", modules: 33, measure })
  assert.ok(big.label.size >= 12 * PX, `6 per page: ${(big.label.size / PX).toFixed(1)} mm`)
  assert.ok(small.label.size >= 7 * PX, `12 per page: ${(small.label.size / PX).toFixed(1)} mm`)
  assert.equal(big.label.truncated, false)
  assert.equal(big.large, true)
  assert.equal(small.large, false)
})

test("pages: 60 tables are 10 sheets of 6 or 5 sheets of 12, in order", () => {
  const tables = Array.from({ length: 60 }, (_, i) => ({ id: `t${i + 1}`, label: `Table ${i + 1}` }))
  const six = paginate(tables, tentSizeById("6"))
  const twelve = paginate(tables, tentSizeById("12"))
  assert.deepEqual([six.length, twelve.length], [10, 5])
  assert.deepEqual(six.flat().map((t) => t.id), tables.map((t) => t.id))
  assert.equal(paginate(tables.slice(0, 13), tentSizeById("12")).at(-1).length, 1)
})

test("a table's code holds the short scan address with the table attached", () => {
  assert.equal(tableScanUrl("https://qrcard.dev/s/momohut", "k4x9"), "https://qrcard.dev/s/momohut?t=k4x9")
  assert.equal(tableScanUrl("https://qrcard.dev/s/momohut?x=1", "a b"), "https://qrcard.dev/s/momohut?x=1&t=a%20b")
})

test("ids are short, unique and safe in an address", () => {
  const taken = []
  const random = counter()
  for (let i = 0; i < MAX_TABLES; i += 1) {
    const id = newTableId(taken, random)
    assert.match(id, /^[a-z0-9]{4}$/)
    assert.ok(!taken.includes(id))
    taken.push(id)
  }
  // A random source that always answers the same still ends.
  assert.equal(newTableId(["aaaa"], () => 0), "t1")
  assert.equal(newTableId(["aaaa", "t1"], () => 0), "t2")
})

test("quick add: a numbered range, without repeats and never past the limit", () => {
  let result = addTableRange([], { prefix: "Table", from: 1, to: 12 }, counter())
  assert.deepEqual([result.added, result.skipped, result.full], [12, 0, false])
  assert.deepEqual(result.tables.map((t) => t.label), Array.from({ length: 12 }, (_, i) => `Table ${i + 1}`))
  assert.equal(new Set(result.tables.map((t) => t.id)).size, 12)

  // Overlapping range, typed backwards, different case: only the new numbers are added.
  result = addTableRange(result.tables, { prefix: "table", from: 15, to: 10 }, counter())
  assert.deepEqual([result.added, result.skipped, result.tables.length], [3, 3, 15])
  assert.deepEqual(result.tables.slice(-3).map((t) => t.label), ["table 13", "table 14", "table 15"])

  // No prefix: the bare number. A long prefix is cut to the label limit.
  assert.deepEqual(addTableRange([], { prefix: "", from: 3, to: 4 }, counter()).tables.map((t) => t.label), ["3", "4"])
  assert.ok(addTableRange([], { prefix: "x".repeat(40), from: 1, to: 1 }, counter()).tables[0].label.length <= TABLE_LABEL_MAX)

  // The limit holds, and says so.
  const many = addTableRange([], { prefix: "T", from: 1, to: 200 }, counter())
  assert.deepEqual([many.tables.length, many.added, many.full], [MAX_TABLES, MAX_TABLES, true])
  // Nonsense changes nothing.
  for (const bad of [{ from: "a", to: 3 }, { from: -1, to: 3 }, { from: 1, to: 5000 }, { from: undefined, to: undefined }]) {
    assert.deepEqual(addTableRange([{ id: "a", label: "A" }], bad).tables, [{ id: "a", label: "A" }])
  }
})

test("reading, checking and cleaning the list", () => {
  const stored = { tables: [{ id: "a1", label: " Table  1 " }, { id: "a1", label: "Twice" }, { id: "bad id", label: "X" }, { id: "b2", label: "" }, null, { id: "c3", label: "y".repeat(30) }] }
  assert.deepEqual(readTables(stored), [{ id: "a1", label: "Table 1" }, { id: "c3", label: "y".repeat(TABLE_LABEL_MAX) }])
  assert.deepEqual(readTables(null), [])
  assert.deepEqual(readTables({ tables: "x" }), [])
  assert.equal(readTables({ tables: Array.from({ length: 80 }, (_, i) => ({ id: `t${i}`, label: `T ${i}` })) }).length, MAX_TABLES)

  assert.deepEqual(
    tableProblems([{ id: "a", label: "Table 1" }, { id: "b", label: " " }, { id: "c", label: "table 1" }, { id: "d", label: "z".repeat(21) }]),
    { b: "empty", c: "duplicate", d: "long" },
  )
  assert.deepEqual(tableProblems([{ id: "a", label: "Table 1" }, { id: "b", label: "Table 2" }]), {})
  assert.deepEqual(cleanTables([{ id: "a", label: "  Rooftop   2 ", extra: 1 }]), [{ id: "a", label: "Rooftop 2" }])
  assert.equal(sameTables([{ id: "a", label: "A " }], [{ id: "a", label: "A" }]), true)
  assert.equal(sameTables([{ id: "a", label: "A" }], [{ id: "a", label: "B" }]), false)
})
