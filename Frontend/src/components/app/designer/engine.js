import {
  ActiveSelection, cache, Canvas, Circle, FabricImage, Group, Line, Rect, StaticCanvas, Textbox, Triangle,
} from "fabric"
import { uploadProblemEnglish } from "@/i18n/use-upload-text"
import { checkFile, FILE_RULES } from "@/lib/file-check"
import {
  bindingLabel, bindingValue, BLEED, CARD_H, CARD_W, cornerRadius, DEVANAGARI_FONT, DEVANAGARI_SAMPLE, EXTRA_PROPS,
  isDevanagariBinding, PRINT_H, PRINT_W, QR_MIN, SAFE, STORAGE_KEY,
} from "./constants"
import { TEMPLATES } from "./templates"

/*
 * The card editor, independent of React. It owns one Fabric canvas, the saved
 * design for both sides, undo history, and a snapshot that the interface reads.
 *
 * A design is { v, front, back }, each side being Fabric's own JSON for a
 * 1050 x 600 canvas. Three kinds of element carry extra meaning:
 *   role "qr"    an image of the user's online or offline code (`qr`)
 *   bind         a text box that follows a profile detail
 *   locked       cannot be moved or resized until unlocked
 */

const HANDLE = {
  borderColor: "#059669",
  cornerColor: "#ffffff",
  cornerStrokeColor: "#059669",
  cornerStyle: "circle",
  cornerSize: 11,
  transparentCorners: false,
  borderScaleFactor: 1.5,
  padding: 2,
}
const ORIGIN = { originX: "left", originY: "top" }
const SNAP = 9
const HISTORY_LIMIT = 60

let counter = 0
const uid = () => `s${Date.now().toString(36)}${counter++}`

const round = (n) => Math.round(n)

/*
 * Bundled faces and the weights the editor offers. A web font is only downloaded
 * when some text asks for it, and each script sits in its own file, so every face
 * is requested with the kind of text it will draw.
 */
const BUNDLED_FONTS = [
  { family: "Geist Variable", weights: [400, 600, 700] },
  { family: "Geist Mono Variable", weights: [400, 600, 700] },
  { family: "Noto Sans Devanagari Variable", weights: [400, 500, 600, 700], sample: `${DEVANAGARI_SAMPLE} Aa 0` },
  { family: "Mukta", weights: [400, 600, 700], sample: `${DEVANAGARI_SAMPLE} Aa 0` },
]

function loadBundledFonts() {
  return Promise.all(BUNDLED_FONTS.flatMap(({ family, weights, sample }) =>
    // One face failing to download must not stop the others from being used.
    weights.map((weight) => document.fonts.load(`${weight} 24px "${family}"`, sample).catch(() => []))))
}

/** Every face, weight and style the text of one saved side asks for, with the text it draws. */
function fontsIn(json) {
  const found = new Map()
  const visit = (obj) => {
    if (Array.isArray(obj?.objects)) obj.objects.forEach(visit)
    if (!obj?.fontFamily || typeof obj.text !== "string") return
    const spec = `${obj.fontStyle === "italic" ? "italic " : ""}${obj.fontWeight || 400} 24px "${obj.fontFamily}"`
    found.set(spec, `${found.get(spec) || ""}${obj.text}`)
  }
  visit(json)
  return [...found].map(([spec, text]) => ({ spec, text: text || "a" }))
}

function describe(obj) {
  if (obj.role === "qr") return obj.qr === "offline" ? "vCard Code" : "Online Code"
  if (obj.isType("Group")) return "Group"
  if (obj.bind) return bindingLabel(obj.bind)
  if (obj.isType("Textbox")) return (obj.text || "Text").replace(/\s+/g, " ").slice(0, 28) || "Text"
  if (obj.isType("Image")) return obj.label || "Image"
  if (obj.isType("Rect")) return "Rectangle"
  if (obj.isType("Circle")) return "Circle"
  if (obj.isType("Triangle")) return "Triangle"
  if (obj.isType("Line")) return "Line"
  return "Element"
}

function kindOf(obj) {
  if (obj.role === "qr") return "qr"
  if (obj.isType("Group")) return "group"
  if (obj.isType("Textbox")) return "text"
  if (obj.isType("Image")) return "image"
  if (obj.isType("Line")) return "line"
  return "shape"
}

/* An imported logo or picture, for checkFile() in lib/file-check.js. */
export const DESIGN_IMAGE_FILE = { rule: FILE_RULES.designImage, maxBytes: 10 * 1024 * 1024 }

/** Read an image file and shrink it so a saved design stays small. */
function readImage(file, max = 1400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error("That file could not be read."))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error("That file is not an image the browser can open."))
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height))
        if (scale === 1 && file.size < 400_000) return resolve(reader.result)
        const el = document.createElement("canvas")
        el.width = round(img.width * scale)
        el.height = round(img.height * scale)
        el.getContext("2d").drawImage(img, 0, 0, el.width, el.height)
        resolve(el.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.9))
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

export class DesignerEngine {
  constructor(host, data) {
    this.host = host
    this.data = data
    this.listeners = new Set()
    this.side = "front"
    this.doc = { v: 1, corner: "rounded", front: null, back: null }
    this.history = { front: [], back: [] }
    this.future = { front: [], back: [] }
    this.busy = true
    this.scale = 1
    this.userZoom = 1
    this.fitBox = { width: CARD_W, height: undefined, max: 1 }
    this.guides = { v: false, h: false, x: null, y: null, kindX: null, kindY: null }
    this.message = null
    this.snapshot = this.buildSnapshot()

    this.el = document.createElement("canvas")
    host.appendChild(this.el)
    this.canvas = new Canvas(this.el, {
      width: CARD_W,
      height: CARD_H,
      backgroundColor: "#ffffff",
      preserveObjectStacking: true,
      selectionColor: "rgba(5,150,105,0.08)",
      selectionBorderColor: "#059669",
    })

    const c = this.canvas
    const refresh = () => this.emit()
    c.on("selection:created", refresh)
    c.on("selection:updated", refresh)
    c.on("selection:cleared", refresh)
    c.on("object:modified", () => this.commit())
    c.on("object:moving", (e) => this.snap(e.target))
    c.on("object:scaling", (e) => this.limitScale(e.target))
    c.on("mouse:up", () => {
      if (this.guides.v || this.guides.h || this.guides.x !== null || this.guides.y !== null) {
        this.guides = { v: false, h: false, x: null, y: null, kindX: null, kindY: null }
        this.emit()
      }
    })
    c.on("text:changed", refresh)

    this.onKey = (event) => this.handleKey(event)
    window.addEventListener("keydown", this.onKey)
    // Clicking anywhere off the card finishes typing in a text box.
    this.onPointer = (event) => {
      const obj = this.canvas.getActiveObject()
      if (obj?.isEditing && !this.canvas.wrapperEl?.contains(event.target)) { obj.exitEditing(); this.commit() }
    }
    document.addEventListener("pointerdown", this.onPointer, true)
  }

  /* ---------- store ---------- */

  subscribe = (listener) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = () => this.snapshot

  emit() {
    this.snapshot = this.buildSnapshot()
    this.listeners.forEach((listener) => listener())
  }

  buildSnapshot() {
    const c = this.canvas
    const objects = c ? c.getObjects() : []
    const active = c ? c.getActiveObject() : null
    const many = active && active.isType("ActiveSelection")
    return {
      ready: !this.busy,
      side: this.side,
      corner: this.doc?.corner || "rounded",
      scale: this.scale,
      userZoom: this.userZoom || 1,
      guides: this.guides,
      background: c ? c.backgroundColor : "#ffffff",
      canUndo: (this.history?.[this.side]?.length || 0) > 1,
      canRedo: (this.future?.[this.side]?.length || 0) > 0,
      layers: objects.map((obj) => ({
        id: obj.id, name: describe(obj), kind: kindOf(obj), locked: !!obj.locked,
        visible: obj.visible !== false,
        selected: active === obj || (many && active.getObjects().includes(obj)),
      })).reverse(),
      selection: !active ? null : many ? { kind: "many", count: active.getObjects().length, hasCode: active.getObjects().some((o) => o.role === "qr") } : this.read(active),
      codes: {
        online: objects.some((o) => o.role === "qr" && o.qr !== "offline"),
        offline: objects.some((o) => o.role === "qr" && o.qr === "offline"),
      },
      outside: objects.filter((o) => o.visible !== false && (o.role === "qr" || o.isType("Textbox")) && this.outsideSafe(o)).length,
    }
  }

  read(obj) {
    const base = {
      id: obj.id, kind: kindOf(obj), name: describe(obj), locked: !!obj.locked,
      left: round(obj.left), top: round(obj.top),
      width: round(obj.getScaledWidth()), height: round(obj.getScaledHeight()),
      angle: round(obj.angle || 0), opacity: obj.opacity ?? 1,
    }
    if (base.kind === "text") {
      return {
        ...base, bind: obj.bind || null, text: obj.text,
        fontFamily: obj.fontFamily, fontSize: round(obj.fontSize * (obj.scaleY || 1)),
        fontWeight: Number(obj.fontWeight) || 400, italic: obj.fontStyle === "italic", underline: !!obj.underline,
        textAlign: obj.textAlign, fill: obj.fill, charSpacing: obj.charSpacing || 0, lineHeight: obj.lineHeight || 1.16,
      }
    }
    if (base.kind === "qr") return { ...base, qr: obj.qr || "online", tooSmall: obj.getScaledWidth() < QR_MIN + 1 }
    if (base.kind === "line") return { ...base, stroke: obj.stroke, strokeWidth: obj.strokeWidth }
    if (base.kind === "shape") {
      return {
        ...base, fill: obj.fill, stroke: obj.stroke || "", strokeWidth: obj.stroke ? obj.strokeWidth || 0 : 0,
        radius: obj.isType("Rect") ? round(obj.rx || 0) : null,
      }
    }
    return base
  }

  outsideSafe(obj) {
    const box = obj.getBoundingRect()
    return box.left < SAFE - 1 || box.top < SAFE - 1 || box.left + box.width > CARD_W - SAFE + 1 || box.top + box.height > CARD_H - SAFE + 1
  }

  /* ---------- loading and saving ---------- */

  /** Open the saved design, or start from a template when there is none. */
  async start(accent) {
    // Text is measured when it is first drawn, so the bundled faces must be loaded before anything is built.
    try {
      await loadBundledFonts()
      await document.fonts.ready
      cache.clearFontCache()
    } catch { /* fonts are a nicety */ }
    let saved = null
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") } catch { /* start fresh */ }
    if (saved?.front && saved?.back) {
      this.doc = { v: 1, corner: saved.corner || "rounded", front: saved.front, back: saved.back }
      await this.show("front")
    } else {
      await this.applyTemplate("classic", accent, { silent: true })
    }
    this.busy = false
    this.applyCorner()
    this.emit()
    return !!saved
  }

  async show(side) {
    this.busy = true
    this.side = side
    const c = this.canvas
    c.discardActiveObject()
    await c.loadFromJSON(this.doc[side] || { objects: [], background: "#ffffff" })
    await this.refreshLinked(c)
    c.getObjects().forEach((obj) => this.dress(obj))
    c.requestRenderAll()
    if (!this.history[side].length) this.history[side] = [JSON.stringify(this.serialize())]
    this.busy = false
    this.emit()
  }

  async setSide(side) {
    if (side === this.side || this.busy) return
    this.doc[this.side] = this.serialize()
    await this.show(side)
  }

  serialize() {
    return this.canvas.toObject(["id", ...EXTRA_PROPS])
  }

  /** Bring linked text and code images up to date with the profile. */
  async refreshLinked(canvas) {
    const jobs = []
    const visit = (obj, parent) => {
      if (!obj.id) obj.id = uid()
      if (obj.isType("Group")) {
        obj.getObjects().forEach((child) => visit(child, obj))
        obj.triggerLayout?.()
        obj.setCoords()
        return
      }
      if (obj.bind) {
        const value = bindingValue(obj.bind, this.data)
        if (obj.text !== value) { obj.set({ text: value }); if (parent) obj.initDimensions?.() }
      }
      if (obj.role === "qr") {
        const url = this.data.qr?.[obj.qr === "offline" ? "offline" : "online"]
        if (url && obj.getSrc() !== url) {
          const size = obj.getScaledWidth()
          jobs.push(obj.setSrc(url).then(() => { obj.scaleToWidth(size); obj.setCoords() }).catch(() => {}))
        }
      }
    }
    canvas.getObjects().forEach((obj) => visit(obj, null))
    await Promise.all(jobs)
  }

  /** Give an element its handles and the limits that belong to its kind. */
  dress(obj) {
    obj.set({ ...HANDLE, lockScalingFlip: true })
    if (obj.role === "qr") {
      // A code must stay square, upright and unstretched, or phones may not read it.
      obj.set({ lockRotation: true, lockSkewingX: true, lockSkewingY: true })
      obj.setControlsVisibility({ mt: false, mb: false, ml: false, mr: false, mtr: false })
    }
    if (obj.isType("Textbox")) obj.set({ editable: !obj.bind, lockScalingY: false })
    if (obj.isType("Group")) obj.set({ subTargetCheck: false, interactive: false })
    if (obj.isType("Line")) obj.setControlsVisibility({ mt: false, mb: false, tl: false, tr: false, bl: false, br: false })
    const locked = !!obj.locked
    obj.set({
      lockMovementX: locked, lockMovementY: locked, lockScalingX: locked, lockScalingY: locked,
      hasControls: !locked, hoverCursor: locked ? "default" : "move",
      ...(obj.role === "qr" ? {} : { lockRotation: locked }),
    })
    obj.setCoords()
  }

  commit() {
    if (this.busy) return
    // Scaling a text box by its corners changes its type size, not its proportions.
    this.canvas.getObjects().forEach((obj) => {
      if (obj.isType("Textbox") && (obj.scaleX !== 1 || obj.scaleY !== 1)) {
        obj.set({ fontSize: Math.max(8, round(obj.fontSize * obj.scaleY)), width: obj.width * obj.scaleX, scaleX: 1, scaleY: 1 })
        obj.setCoords()
      }
    })
    const state = this.serialize()
    this.doc[this.side] = state
    const stack = this.history[this.side]
    const text = JSON.stringify(state)
    if (stack[stack.length - 1] !== text) {
      stack.push(text)
      if (stack.length > HISTORY_LIMIT) stack.shift()
      this.future[this.side] = []
    }
    this.canvas.requestRenderAll()
    this.save()
    this.emit()
  }

  save() {
    if (this.dead) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.doc))
        this.saveFailed = false
      } catch {
        if (!this.saveFailed) this.notify("This design is too large to keep in the browser. Remove or shrink an image.")
        this.saveFailed = true
      }
    }, 350)
  }

  notify(text) {
    this.message = { text, at: Date.now() }
    this.onMessage?.(text)
  }

  async travel(from, to) {
    const source = from[this.side]
    if (this.busy || source.length < (from === this.history ? 2 : 1)) return
    this.busy = true
    if (from === this.history) to[this.side].push(source.pop())
    else this.history[this.side].push(source.pop())
    const stack = this.history[this.side]
    const state = JSON.parse(stack[stack.length - 1])
    this.canvas.discardActiveObject()
    await this.canvas.loadFromJSON(state)
    this.canvas.getObjects().forEach((obj) => this.dress(obj))
    this.doc[this.side] = state
    this.canvas.requestRenderAll()
    this.busy = false
    this.save()
    this.emit()
  }

  undo() { return this.travel(this.history, this.future) }
  redo() { return this.travel(this.future, this.history) }

  /* ---------- building elements ---------- */

  async make(spec) {
    const common = { ...ORIGIN, id: uid(), left: spec.left, top: spec.top, opacity: spec.opacity ?? 1 }
    if (spec.kind === "text") {
      return new Textbox(spec.bind ? bindingValue(spec.bind, this.data) : spec.text || "Text", {
        ...common, bind: spec.bind || undefined, width: spec.width,
        fontFamily: spec.fontFamily, fontSize: spec.fontSize, fontWeight: spec.fontWeight || 400,
        fontStyle: spec.fontStyle || "normal", fill: spec.fill || "#0b0f0d", textAlign: spec.textAlign || "left",
        charSpacing: spec.charSpacing || 0, lineHeight: spec.lineHeight || 1.16,
      })
    }
    if (spec.kind === "rect") {
      return new Rect({ ...common, width: spec.width, height: spec.height, fill: spec.fill, rx: spec.rx || 0, ry: spec.ry || 0, stroke: spec.stroke || null, strokeWidth: spec.stroke ? spec.strokeWidth || 2 : 0, strokeUniform: true })
    }
    if (spec.kind === "circle") return new Circle({ ...common, radius: spec.radius, fill: spec.fill, strokeUniform: true })
    if (spec.kind === "triangle") return new Triangle({ ...common, width: spec.width, height: spec.height, fill: spec.fill, strokeUniform: true })
    if (spec.kind === "line") {
      return new Line([0, 0, spec.width, 0], { ...common, stroke: spec.fill, strokeWidth: spec.strokeWidth || 4, strokeUniform: true })
    }
    if (spec.kind === "qr") {
      const url = this.data.qr?.[spec.qr]
      if (!url) return null
      const img = await FabricImage.fromURL(url, {}, { ...common, role: "qr", qr: spec.qr })
      img.scaleToWidth(spec.size)
      return img
    }
    if (spec.kind === "image") {
      const img = await FabricImage.fromURL(spec.src, {}, { ...common, label: spec.label })
      img.scaleToWidth(Math.min(spec.size, img.width))
      return img
    }
    return null
  }

  async buildSide(side) {
    const stage = new StaticCanvas(undefined, { width: CARD_W, height: CARD_H, backgroundColor: side.background })
    for (const spec of side.items) {
      const obj = await this.make(spec)
      if (obj) stage.add(obj)
    }
    const json = stage.toObject(["id", ...EXTRA_PROPS])
    stage.dispose()
    return json
  }

  async applyTemplate(id, accent, { silent = false } = {}) {
    const template = TEMPLATES.find((item) => item.id === id) || TEMPLATES[0]
    const built = template.build(accent || "#059669")
    this.busy = true
    this.doc = { v: 1, corner: this.doc.corner || "rounded", front: await this.buildSide(built.front), back: await this.buildSide(built.back) }
    // Replacing the design can be undone on each side.
    const other = this.side === "front" ? "back" : "front"
    this.history[other].push(JSON.stringify(this.doc[other]))
    this.future = { front: [], back: [] }
    await this.show(this.side)
    const stack = this.history[this.side]
    const text = JSON.stringify(this.serialize())
    if (stack[stack.length - 1] !== text) stack.push(text)
    if (!silent) this.save()
    this.emit()
  }

  async add(spec) {
    if (this.busy) return null
    const obj = await this.make(spec)
    if (!obj) return null
    this.dress(obj)
    this.canvas.add(obj)
    if (spec.left === undefined) {
      // Middle of the card, in print pixels (the canvas itself is zoomed to fit the screen).
      obj.set({ left: (CARD_W - obj.getScaledWidth()) / 2, top: (CARD_H - obj.getScaledHeight()) / 2 })
    }
    obj.setCoords()
    this.canvas.setActiveObject(obj)
    this.commit()
    return obj
  }

  /** A text colour that reads on the current background. */
  ink() {
    const hex = String(this.canvas.backgroundColor || "#ffffff").replace("#", "")
    if (!/^[0-9a-f]{6}$/i.test(hex)) return "#0b0f0d"
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
    return (r * 299 + g * 587 + b * 114) / 1000 < 140 ? "#ffffff" : "#0b0f0d"
  }

  addText(preset) {
    const presets = {
      heading: { text: "Heading", fontSize: 60, fontWeight: 600, width: 520 },
      subheading: { text: "Subheading", fontSize: 34, fontWeight: 500, width: 460 },
      body: { text: "A line of text", fontSize: 24, fontWeight: 400, width: 420 },
    }
    return this.add({ kind: "text", fontFamily: "Geist Variable", fill: this.ink(), ...presets[preset] })
  }

  addLinked(bind) {
    const name = bind === "full_name" || bind === "full_name_ne"
    return this.add({
      kind: "text", bind, fontFamily: isDevanagariBinding(bind) ? DEVANAGARI_FONT : "Geist Variable",
      fontSize: name ? 54 : 26, fontWeight: name ? 600 : 400, width: 520, fill: this.ink(),
    })
  }

  addShape(kind, fill = "#059669") {
    const specs = {
      rect: { kind: "rect", width: 240, height: 150, fill },
      rounded: { kind: "rect", width: 240, height: 150, rx: 28, ry: 28, fill },
      circle: { kind: "circle", radius: 90, fill },
      triangle: { kind: "triangle", width: 190, height: 170, fill },
      line: { kind: "line", width: 320, fill, strokeWidth: 4 },
    }
    return this.add(specs[kind])
  }

  async addCode(code) {
    const obj = await this.add({ kind: "qr", qr: code, size: 250 })
    if (!obj) this.notify("Generate your QR codes first, then add one here.")
    return obj
  }

  async addImageFile(file) {
    // Name, size, declared type and first bytes. An SVG is accepted here only because the file
    // stays in the browser and is drawn through an <img> onto the canvas, never added as markup.
    const checked = await checkFile(file, DESIGN_IMAGE_FILE)
    if (!checked.ok) return this.notify(uploadProblemEnglish(checked))
    try {
      const src = await readImage(file)
      await this.add({ kind: "image", src, size: 320, label: file.name.replace(/\.[^.]+$/, "").slice(0, 24) })
    } catch (error) {
      this.notify(error.message)
    }
  }

  /* ---------- editing the selection ---------- */

  active() {
    const obj = this.canvas.getActiveObject()
    return obj && !obj.isType("ActiveSelection") ? obj : null
  }

  targets() {
    const obj = this.canvas.getActiveObject()
    if (!obj) return []
    return obj.isType("ActiveSelection") ? obj.getObjects() : [obj]
  }

  /** Change properties of the selected element. `live` skips the undo step, for dragging a slider. */
  update(props, { live = false } = {}) {
    const obj = this.active()
    if (!obj) return
    const next = { ...props }
    if ("fontSize" in next) next.fontSize = Math.min(400, Math.max(8, Number(next.fontSize) || 8))
    if ("radius" in next) { next.rx = next.radius; next.ry = next.radius; delete next.radius }
    if ("italic" in next) { next.fontStyle = next.italic ? "italic" : "normal"; delete next.italic }
    if ("strokeWidth" in next && obj.isType("Rect", "Circle", "Triangle")) {
      next.strokeWidth = Number(next.strokeWidth) || 0
      if (next.strokeWidth > 0 && !obj.stroke && !next.stroke) next.stroke = "#0b0f0d"
      if (next.strokeWidth === 0) next.stroke = null
    }
    obj.set(next)
    if (("fontFamily" in next || "fontWeight" in next || "italic" in props) && obj.isType("Textbox") && document.fonts?.load) {
      // Passing the text itself fetches the right script's file; the width is then measured again with the real face.
      document.fonts.load(`${obj.fontStyle === "italic" ? "italic " : ""}${obj.fontWeight} 20px "${obj.fontFamily}"`, obj.text || "a")
        .then(() => {
          if (this.dead) return
          cache.clearFontCache(obj.fontFamily)
          obj.initDimensions?.()
          obj.setCoords()
          this.canvas.requestRenderAll()
          this.emit()
        })
        .catch(() => {})
    }
    obj.setCoords()
    this.canvas.requestRenderAll()
    if (live) this.emit()
    else this.commit()
  }

  /** Stop a text box following the profile so it can be typed over. */
  unlink() {
    const obj = this.active()
    if (!obj?.bind) return
    obj.set({ bind: undefined, editable: true })
    this.commit()
  }

  async setCode(code) {
    const obj = this.active()
    const url = this.data.qr?.[code]
    if (!obj || obj.role !== "qr") return
    if (!url) return this.notify("That code has not been generated yet.")
    const size = obj.getScaledWidth()
    await obj.setSrc(url)
    obj.set({ qr: code })
    obj.scaleToWidth(size)
    obj.setCoords()
    this.commit()
  }

  setSize(size) {
    const obj = this.active()
    if (!obj) return
    obj.scaleToWidth(Math.max(obj.role === "qr" ? QR_MIN : 12, Math.min(CARD_W, Number(size) || 0)))
    obj.setCoords()
    this.commit()
  }

  setBackground(color, options) {
    this.canvas.backgroundColor = color
    this.canvas.requestRenderAll()
    if (options?.live) this.emit()
    else this.commit()
  }

  remove() {
    const list = this.targets().filter((obj) => !obj.isEditing)
    if (!list.length) return
    this.canvas.discardActiveObject()
    list.forEach((obj) => this.canvas.remove(obj))
    this.commit()
  }

  async duplicate() {
    const obj = this.active()
    if (!obj) return
    const copy = await obj.clone(["id", ...EXTRA_PROPS])
    copy.set({ id: uid(), left: obj.left + 24, top: obj.top + 24, locked: false })
    this.dress(copy)
    this.canvas.add(copy)
    this.canvas.setActiveObject(copy)
    this.commit()
  }

  /** Join the selected elements so they move and resize as one. Codes stay out, so they cannot be distorted. */
  group() {
    const selection = this.canvas.getActiveObject()
    if (!selection?.isType("ActiveSelection")) return
    const all = selection.getObjects()
    const members = this.canvas.getObjects().filter((obj) => all.includes(obj) && obj.role !== "qr")
    if (members.length < 2) return this.notify("Select at least two elements that are not QR codes to group them.")
    if (members.length < all.length) this.notify("QR codes were left out of the group so they always stay scannable.")
    this.canvas.discardActiveObject()
    members.forEach((obj) => { if (obj.isEditing) obj.exitEditing(); this.canvas.remove(obj) })
    members.forEach((obj) => obj.set({ locked: false }))
    const group = new Group(members, { id: uid(), ...ORIGIN })
    this.dress(group)
    this.canvas.add(group)
    this.canvas.setActiveObject(group)
    this.commit()
  }

  /** Split a group back into its separate elements, where they stand. */
  ungroup() {
    const group = this.active()
    if (!group?.isType("Group")) return
    this.canvas.discardActiveObject()
    const members = group.removeAll()
    this.canvas.remove(group)
    members.forEach((obj) => { this.dress(obj); this.canvas.add(obj) })
    this.canvas.setActiveObject(members.length === 1 ? members[0] : new ActiveSelection(members, { canvas: this.canvas }))
    this.commit()
  }

  setCorner(value) {
    this.doc.corner = value
    this.applyCorner()
    this.save()
    this.emit()
  }

  /** Round the on-screen card to match how it will be cut. */
  applyCorner() {
    this.host.style.borderRadius = `${cornerRadius(this.doc.corner) * this.scale}px`
  }

  toggleLock(id) {
    const obj = id ? this.canvas.getObjects().find((item) => item.id === id) : this.active()
    if (!obj) return
    obj.set({ locked: !obj.locked })
    this.dress(obj)
    this.commit()
  }

  toggleVisible(id) {
    const obj = id ? this.canvas.getObjects().find((item) => item.id === id) : this.active()
    if (!obj) return
    const next = obj.visible === false
    obj.set({ visible: next })
    if (!next && this.canvas.getActiveObject() === obj) this.canvas.discardActiveObject()
    this.commit()
  }

  moveLayer(id, direction) {
    const obj = id ? this.canvas.getObjects().find((item) => item.id === id) : this.active()
    if (!obj) return
    const c = this.canvas
    if (direction === "up") c.bringObjectForward(obj)
    if (direction === "down") c.sendObjectBackwards(obj)
    if (direction === "front") c.bringObjectToFront(obj)
    if (direction === "back") c.sendObjectToBack(obj)
    this.commit()
  }

  order(direction) {
    const obj = this.active()
    if (!obj) return
    const c = this.canvas
    if (direction === "front") c.bringObjectToFront(obj)
    if (direction === "forward") c.bringObjectForward(obj)
    if (direction === "backward") c.sendObjectBackwards(obj)
    if (direction === "back") c.sendObjectToBack(obj)
    this.commit()
  }

  /** Line the selection up with the card: left, center, right, top, middle or bottom. */
  align(where) {
    const obj = this.canvas.getActiveObject()
    if (!obj) return
    const box = obj.getBoundingRect()
    const dx = { left: SAFE - box.left, center: CARD_W / 2 - (box.left + box.width / 2), right: CARD_W - SAFE - (box.left + box.width) }[where] || 0
    const dy = { top: SAFE - box.top, middle: CARD_H / 2 - (box.top + box.height / 2), bottom: CARD_H - SAFE - (box.top + box.height) }[where] || 0
    obj.set({ left: obj.left + dx, top: obj.top + dy })
    obj.setCoords()
    this.commit()
  }

  /** Evenly space 3 or more selected elements horizontally or vertically. */
  distribute(axis) {
    const selection = this.canvas.getActiveObject()
    if (!selection?.isType("ActiveSelection")) return
    const items = [...selection.getObjects()].filter((o) => !o.locked)
    if (items.length < 3) return
    const entries = items.map((obj) => ({ obj, box: obj.getBoundingRect() }))
    if (axis === "horizontal") {
      entries.sort((a, b) => a.box.left - b.box.left)
      const first = entries[0].box
      const last = entries[entries.length - 1].box
      const span = (last.left + last.width) - first.left
      const totalWidths = entries.reduce((sum, item) => sum + item.box.width, 0)
      const gap = (span - totalWidths) / (entries.length - 1)
      let cursor = first.left + first.width + gap
      for (let i = 1; i < entries.length - 1; i++) {
        const { obj, box } = entries[i]
        obj.set({ left: obj.left + (cursor - box.left) })
        obj.setCoords()
        cursor += box.width + gap
      }
    } else {
      entries.sort((a, b) => a.box.top - b.box.top)
      const first = entries[0].box
      const last = entries[entries.length - 1].box
      const span = (last.top + last.height) - first.top
      const totalHeights = entries.reduce((sum, item) => sum + item.box.height, 0)
      const gap = (span - totalHeights) / (entries.length - 1)
      let cursor = first.top + first.height + gap
      for (let i = 1; i < entries.length - 1; i++) {
        const { obj, box } = entries[i]
        obj.set({ top: obj.top + (cursor - box.top) })
        obj.setCoords()
        cursor += box.height + gap
      }
    }
    selection.setCoords()
    this.commit()
  }

  /** Transform the case of the selected text box (upper, lower, title). */
  transformTextCase(mode) {
    const obj = this.active()
    if (!obj || !obj.isType("Textbox")) return
    const raw = String(obj.text || "")
    let next = raw
    if (mode === "upper") next = raw.toUpperCase()
    else if (mode === "lower") next = raw.toLowerCase()
    else if (mode === "title") {
      next = raw.replace(/\b\p{L}[\p{L}\p{M}]*/gu, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
    }
    if (next === raw) return
    // Unlink if the user explicitly transforms case so their custom casing stays.
    obj.set({ text: next, ...(obj.bind ? { bind: undefined, editable: true } : {}) })
    obj.initDimensions?.()
    obj.setCoords()
    this.commit()
  }

  /** Copy the selected element to the opposite side of the card. */
  async copyToOtherSide() {
    const obj = this.active()
    if (!obj) return false
    const other = this.side === "front" ? "back" : "front"
    const serialized = obj.toObject(["id", ...EXTRA_PROPS])
    serialized.id = uid()
    serialized.locked = false
    const targetSide = this.doc[other] ? JSON.parse(JSON.stringify(this.doc[other])) : { objects: [], background: "#ffffff" }
    if (!Array.isArray(targetSide.objects)) targetSide.objects = []
    targetSide.objects.push(serialized)
    this.doc[other] = targetSide
    this.history[other].push(JSON.stringify(targetSide))
    if (this.history[other].length > HISTORY_LIMIT) this.history[other].shift()
    this.future[other] = []
    this.save()
    this.emit()
    return other
  }

  /** Apply a cohesive print palette (background, primary text, muted text, and accent shapes) to the active side. */
  applyPalette(palette) {
    if (!palette || this.busy) return
    this.canvas.backgroundColor = palette.background
    const applyObj = (obj) => {
      if (obj.isType("Group")) {
        obj.getObjects().forEach(applyObj)
        return
      }
      if (obj.isType("Textbox")) {
        const size = round((obj.fontSize || 24) * (obj.scaleY || 1))
        const weight = Number(obj.fontWeight) || 400
        if (obj.bind === "url") obj.set({ fill: palette.accent })
        else if (size >= 40 || weight >= 600) obj.set({ fill: palette.ink })
        else obj.set({ fill: palette.muted })
        return
      }
      if (obj.isType("Line")) {
        obj.set({ stroke: palette.accent })
        return
      }
      if (obj.isType("Rect") || obj.isType("Circle") || obj.isType("Triangle")) {
        const fill = String(obj.fill || "").toLowerCase()
        // Keep transparent frames or white QR backing squares intact; colorize the frame stroke or accent fills.
        if (fill === "transparent" || !obj.fill) {
          if (obj.stroke) obj.set({ stroke: palette.accent })
        } else if (fill === "#ffffff" && obj.width >= 250 && obj.width <= 320 && obj.height >= 250 && obj.height <= 320) {
          // White quiet-zone card behind a QR code stays white so cameras can scan it on dark stock.
          obj.set({ fill: "#ffffff" })
        } else {
          obj.set({ fill: palette.accent })
        }
      }
    }
    this.canvas.getObjects().forEach(applyObj)
    this.commit()
  }

  select(id) {
    const obj = this.canvas.getObjects().find((item) => item.id === id)
    if (!obj) return
    this.canvas.setActiveObject(obj)
    this.canvas.requestRenderAll()
    this.emit()
  }

  selectAll() {
    const list = this.canvas.getObjects().filter((obj) => !obj.locked)
    if (!list.length) return
    this.canvas.discardActiveObject()
    this.canvas.setActiveObject(list.length === 1 ? list[0] : new ActiveSelection(list, { canvas: this.canvas }))
    this.canvas.requestRenderAll()
    this.emit()
  }

  /* ---------- canvas behaviour ---------- */

  /**
   * Smart magnetic snapping: snaps dragged elements to the card center,
   * safe-area margins, and sibling elements' edges and centers.
   */
  snap(obj) {
    if (!obj) return
    const box = obj.getBoundingRect()
    const myX = [
      { val: box.left, offset: 0 },
      { val: box.left + box.width / 2, offset: box.width / 2 },
      { val: box.left + box.width, offset: box.width },
    ]
    const myY = [
      { val: box.top, offset: 0 },
      { val: box.top + box.height / 2, offset: box.height / 2 },
      { val: box.top + box.height, offset: box.height },
    ]

    const targetsX = [
      { val: CARD_W / 2, kind: "center" },
      { val: SAFE, kind: "safe" },
      { val: CARD_W - SAFE, kind: "safe" },
    ]
    const targetsY = [
      { val: CARD_H / 2, kind: "center" },
      { val: SAFE, kind: "safe" },
      { val: CARD_H - SAFE, kind: "safe" },
    ]

    const selected = obj.isType("ActiveSelection") ? obj.getObjects() : [obj]
    for (const other of this.canvas.getObjects()) {
      if (selected.includes(other) || other.visible === false) continue
      const ob = other.getBoundingRect()
      targetsX.push(
        { val: ob.left, kind: "object" },
        { val: ob.left + ob.width / 2, kind: "object" },
        { val: ob.left + ob.width, kind: "object" },
      )
      targetsY.push(
        { val: ob.top, kind: "object" },
        { val: ob.top + ob.height / 2, kind: "object" },
        { val: ob.top + ob.height, kind: "object" },
      )
    }

    let bestX = null
    let bestY = null
    for (const m of myX) {
      for (const t of targetsX) {
        const dist = Math.abs(m.val - t.val)
        if (dist < SNAP && (!bestX || dist < bestX.dist)) {
          bestX = { dist, target: t.val, kind: t.kind, delta: t.val - m.val }
        }
      }
    }
    for (const m of myY) {
      for (const t of targetsY) {
        const dist = Math.abs(m.val - t.val)
        if (dist < SNAP && (!bestY || dist < bestY.dist)) {
          bestY = { dist, target: t.val, kind: t.kind, delta: t.val - m.val }
        }
      }
    }

    if (bestX || bestY) {
      obj.set({
        left: bestX ? obj.left + bestX.delta : obj.left,
        top: bestY ? obj.top + bestY.delta : obj.top,
      })
      obj.setCoords()
    }

    const nextGuides = {
      v: bestX?.kind === "center",
      h: bestY?.kind === "center",
      x: bestX ? bestX.target : null,
      y: bestY ? bestY.target : null,
      kindX: bestX?.kind || null,
      kindY: bestY?.kind || null,
    }
    if (
      nextGuides.x !== this.guides.x ||
      nextGuides.y !== this.guides.y ||
      nextGuides.kindX !== this.guides.kindX ||
      nextGuides.kindY !== this.guides.kindY
    ) {
      this.guides = nextGuides
      this.emit()
    }
  }

  /** A code cannot be dragged smaller than a phone can read. */
  limitScale(obj) {
    if (!obj || obj.role !== "qr") return
    if (obj.getScaledWidth() < QR_MIN) obj.scaleToWidth(QR_MIN)
  }

  /** Fit the card to the space available, keeping the design in print pixels. */
  fit(width, height, max = 1) {
    this.fitBox = { width, height, max }
    const baseScale = Math.max(0.2, Math.min(max, width / CARD_W, height ? height / CARD_H : Infinity))
    const scale = Math.max(0.2, Math.min(2, baseScale * (this.userZoom || 1)))
    if (Math.abs(scale - this.scale) < 0.002) return
    this.scale = scale
    this.canvas.setDimensions({ width: CARD_W * scale, height: CARD_H * scale })
    this.canvas.setZoom(scale)
    this.applyCorner()
    this.canvas.requestRenderAll()
    this.emit()
  }

  setUserZoom(zoom) {
    const clamped = Math.min(1.75, Math.max(0.75, Math.round(Number(zoom) * 20) / 20))
    if (clamped === this.userZoom) return
    this.userZoom = clamped
    const { width, height, max } = this.fitBox
    this.scale = 0 // force recalculation
    this.fit(width, height, max)
  }

  stepZoom(delta) {
    this.setUserZoom((this.userZoom || 1) + delta)
  }

  resetZoom() {
    this.setUserZoom(1)
  }

  handleKey(event) {
    const tag = document.activeElement?.tagName
    const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable
    const editing = this.canvas.getActiveObject()?.isEditing
    if (document.querySelector("[role=dialog], [role=menu], [role=listbox], [role=alertdialog]")) return
    const mod = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()
    if (mod && key === "z" && !typing && !editing) {
      event.preventDefault()
      if (event.shiftKey) this.redo(); else this.undo()
      return
    }
    if (typing || editing) return
    if (mod && key === "g") {
      event.preventDefault()
      if (event.shiftKey) this.ungroup(); else this.group()
      return
    }
    if (mod && key === "d") { event.preventDefault(); this.duplicate(); return }
    if (mod && key === "a") { event.preventDefault(); this.selectAll(); return }
    if (!this.targets().length) return
    if (key === "delete" || key === "backspace") { event.preventDefault(); this.remove(); return }
    if (key === "escape") { this.canvas.discardActiveObject(); this.canvas.requestRenderAll(); this.emit(); return }
    const step = event.shiftKey ? 10 : 1
    const move = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[key]
    if (move) {
      const obj = this.canvas.getActiveObject()
      if (obj.locked) return
      event.preventDefault()
      obj.set({ left: obj.left + move[0], top: obj.top + move[1] })
      obj.setCoords()
      this.canvas.requestRenderAll()
      clearTimeout(this.nudgeTimer)
      this.nudgeTimer = setTimeout(() => this.commit(), 300)
      this.emit()
    }
  }

  /* ---------- output ---------- */

  /** Draw one side as an image. multiplier 1 is print size: 1050 x 600. */
  async render(side, { multiplier = 1, format = "png", quality = 0.9 } = {}) {
    if (side === this.side) this.doc[side] = this.serialize()
    const stage = new StaticCanvas(undefined, { width: CARD_W, height: CARD_H })
    await stage.loadFromJSON(this.doc[side] || { objects: [], background: "#ffffff" })
    stage.renderAll()
    const url = stage.toDataURL({ format, quality, multiplier })
    stage.dispose()
    return url
  }

  /**
   * Make sure every face a side uses has arrived before it is drawn for print.
   * A face that had to be fetched now was measured with a stand-in earlier, so the
   * saved measurements are dropped and the text is measured again with the real one.
   */
  async readyFonts(json) {
    if (!document.fonts?.load) return
    const wanted = fontsIn(json)
    let fetched = false
    await Promise.all(wanted.map(async ({ spec, text }) => {
      try {
        if (document.fonts.check(spec, text)) return
        await document.fonts.load(spec, text)
        fetched = true
      } catch { /* a face that cannot load falls back, as it does on screen */ }
    }))
    try { await document.fonts.ready } catch { /* nothing to wait for */ }
    if (fetched) cache.clearFontCache()
  }

  /**
   * Draw one side for the printer: full size, with 3 mm of bleed on every edge
   * (1122 x 672), as a PNG.
   *
   * The design ends at the cut line, so the bleed is made here. The outermost row or
   * column of pixels on each edge is stretched outward and each corner takes the
   * colour of its corner pixel: a background or a band that reaches the edge simply
   * carries on, and a cut that lands slightly off never shows unprinted paper.
   *
   * The result is always a plain rectangle. The rounded corners seen in the editor
   * are cut by the printer and are not part of the file, and the safe-area line,
   * snapping guides and selection handles belong to the editor's own canvas and
   * page, which this never draws from.
   */
  async renderPrint(side) {
    if (side === this.side) this.doc[side] = this.serialize()
    const json = this.doc[side] || { objects: [], background: "#ffffff" }
    await this.readyFonts(json)

    const stage = new StaticCanvas(undefined, { width: CARD_W, height: CARD_H, enableRetinaScaling: false })
    let card
    let paper = "#ffffff"
    try {
      await stage.loadFromJSON(json)
      // Nothing may clip or decorate the print: no corner mask, no overlay.
      stage.clipPath = undefined
      stage.overlayColor = ""
      stage.overlayImage = undefined
      stage.setViewportTransform([1, 0, 0, 1, 0, 0])
      if (typeof stage.backgroundColor === "string" && stage.backgroundColor) paper = stage.backgroundColor
      stage.renderAll()
      card = stage.toCanvasElement(1)
    } finally {
      stage.dispose()
    }
    if (card.width !== CARD_W || card.height !== CARD_H) throw new Error("The card was not drawn at print size.")

    const sheet = document.createElement("canvas")
    sheet.width = PRINT_W
    sheet.height = PRINT_H
    const ctx = sheet.getContext("2d")
    // The card colour first, so nothing in the bleed can be left transparent.
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, PRINT_W, PRINT_H)
    try { ctx.fillStyle = paper } catch { /* an unusual colour value: white stays */ }
    ctx.fillRect(0, 0, PRINT_W, PRINT_H)
    ctx.imageSmoothingEnabled = false

    const right = BLEED + CARD_W
    const bottom = BLEED + CARD_H
    // Edges: the first and last row and column, stretched across the bleed.
    ctx.drawImage(card, 0, 0, CARD_W, 1, BLEED, 0, CARD_W, BLEED)
    ctx.drawImage(card, 0, CARD_H - 1, CARD_W, 1, BLEED, bottom, CARD_W, BLEED)
    ctx.drawImage(card, 0, 0, 1, CARD_H, 0, BLEED, BLEED, CARD_H)
    ctx.drawImage(card, CARD_W - 1, 0, 1, CARD_H, right, BLEED, BLEED, CARD_H)
    // Corners: each one filled from its corner pixel.
    ctx.drawImage(card, 0, 0, 1, 1, 0, 0, BLEED, BLEED)
    ctx.drawImage(card, CARD_W - 1, 0, 1, 1, right, 0, BLEED, BLEED)
    ctx.drawImage(card, 0, CARD_H - 1, 1, 1, 0, bottom, BLEED, BLEED)
    ctx.drawImage(card, CARD_W - 1, CARD_H - 1, 1, 1, right, bottom, BLEED, BLEED)
    // The card itself, untouched, in the middle.
    ctx.drawImage(card, BLEED, BLEED)

    return sheet.toDataURL("image/png")
  }

  /** The whole design as plain data, both sides up to date: what an order keeps so it can be reopened. */
  document() {
    this.doc[this.side] = this.serialize()
    return JSON.parse(JSON.stringify(this.doc))
  }

  /** A small picture of a template's front, for the template list. */
  async thumb(id, accent) {
    const template = TEMPLATES.find((item) => item.id === id)
    const stage = new StaticCanvas(undefined, { width: CARD_W, height: CARD_H })
    await stage.loadFromJSON(await this.buildSide(template.build(accent).front))
    stage.renderAll()
    const url = stage.toDataURL({ format: "jpeg", quality: 0.8, multiplier: 0.3 })
    stage.dispose()
    return url
  }

  /** Which codes appear anywhere on the card. */
  codesUsed() {
    this.doc[this.side] = this.serialize()
    const all = [...(this.doc.front?.objects || []), ...(this.doc.back?.objects || [])].filter((o) => o.role === "qr")
    return { online: all.some((o) => o.qr !== "offline"), offline: all.some((o) => o.qr === "offline") }
  }

  destroy() {
    this.dead = true
    window.removeEventListener("keydown", this.onKey)
    document.removeEventListener("pointerdown", this.onPointer, true)
    clearTimeout(this.saveTimer)
    clearTimeout(this.nudgeTimer)
    try { if (!this.busy) localStorage.setItem(STORAGE_KEY, JSON.stringify(this.doc)) } catch { /* nothing to do */ }
    this.listeners.clear()
    const wrapper = this.canvas.wrapperEl
    if (wrapper) wrapper.style.display = "none"
    Promise.resolve(this.canvas.dispose()).finally(() => { wrapper?.remove(); this.el.remove() })
  }
}
