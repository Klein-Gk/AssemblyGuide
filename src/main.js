import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import * as F from './files.js'
import * as M from './model.js'
import * as V from './scene.js'
import * as Film from './film.js'
import { build, itemsHTML, pageName, styleVars, PAPER } from './pages.js'

const { S } = M, $ = id => document.getElementById(id), native = window.webkit?.messageHandlers?.app || window.nativeApp
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag)
  for (const k in props) k.startsWith('on') ? e.addEventListener(k.slice(2), props[k]) : k in e && k !== 'list' ? e[k] = props[k] : e.setAttribute(k, props[k])
  e.append(...kids.flat().filter(k => k != null && k !== false)); return e
}
const ui = { tab: 'arrange', step: 0, sel: [], tool: null, faces: [], joined: null, gizmo: 'translate', snap: true, t: 1, frame: null, sec: null, mv: null, playing: 0, draft: null, look: null, pick: null, on: null, home: true, ft: 0, at: null, reel: null }
const canvas = $('view'), over = $('over')
V.start(canvas)

// ---------- messages
let toastT
function toast(t, ms = 4200) { $('toast').textContent = t; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), ms) }
async function busy(text, fn) {
  $('busy').hidden = false; $('busy').querySelector('p').textContent = text
  await new Promise(r => setTimeout(r, 40))
  try { return await fn() } catch (e) { console.error(e); toast(e?.message || String(e), 7000) } finally { $('busy').hidden = true }
}
const say = t => { $('busy').querySelector('p').textContent = t }

// ---------- undo and saving
const past = [], future = []; let pending = null, dirty = false
const snapNow = () => JSON.stringify(S.doc)
function pushUndo(s) { past.push(s); if (past.length > 150) past.shift(); future.length = 0 }
let known = null      // where every part stood before the change
function changed() { ui.reel = null; if (S.doc.sections.length) { if (known && ui.tab === 'arrange') M.follow(known); known = M.poses() } dirty = true; $('undo').disabled = !past.length; $('redo').disabled = !future.length; autosave() }
/** Every change goes through here: remembers the old state, applies, redraws. */
function edit(fn) { const was = snapNow(); fn(); M.settle(); pushUndo(was); changed(); render() }
function restore(json) { S.doc = { ...M.blank(), ...JSON.parse(json) }; known = null; ui.sel = ui.sel.filter(M.part); ui.step = Math.min(ui.step, Math.max(0, S.doc.steps.length - 1)); ui.faces = []; ui.joined = null; changed(); render() }
function undo() { document.activeElement?.blur?.(); if (ui.draft && past.length <= ui.draft.depth) return cancelDraft(); if (past.length) { future.push(snapNow()); restore(past.pop()) } }
function redo() { if (future.length) { past.push(snapNow()); restore(future.pop()) } }
/** Text fields and sliders update as you type; one undo step per visit to the field. */
function field(el, set, after = () => {}) {
  el.addEventListener('focus', () => { pending = snapNow() })
  el.addEventListener('pointerdown', () => { pending = snapNow() })
  el.addEventListener('input', () => { if (pending) { pushUndo(pending); pending = null } set(el.value); changed(); after() })
  return el
}

// Every project saves itself. <id>.asmguide holds everything; <id>.json, written on each change, holds the newest state without the heavy parts.
const mem = new Map()      // tests in a plain browser: nothing is written to disk
const store = native ? {
  list: async () => (await native.postMessage({ op: 'projects' })).filter(id => id !== 'folders'), remove: id => native.postMessage({ op: 'remove', id }),
  read: async (id, ext) => { const r = await fetch(`projects/${id}.${ext}?${Date.now()}`, { cache: 'no-store' }).catch(() => null); return r?.ok ? r.arrayBuffer() : null },
  write: async (id, ext, u8) => native.postMessage({ op: 'autosave', file: `${id}.${ext}`, b64: await b64(u8) })
} : {
  list: async () => [...mem.keys()].filter(k => k.endsWith('.json')).map(k => k.slice(0, -5)).filter(id => id !== 'folders'), remove: async id => { mem.delete(id + '.json'); mem.delete(id + '.asmguide') },
  read: async (id, ext) => mem.get(`${id}.${ext}`)?.slice().buffer || null, write: async (id, ext, u8) => { mem.set(`${id}.${ext}`, u8) }
}
const readJSON = async id => { const b = await store.read(id, 'json'); return b && JSON.parse(new TextDecoder().decode(b)) }
let proj = null, autoT, savedGeo = '', pic = null, picKey = '', writing = Promise.resolve()
const geoKey = () => [...S.doc.parts.flatMap(p => p.meshes.map(m => m.geo)), ...M.imagesIn(S.doc)].sort().join()
function pack() {
  const ids = new Set(S.doc.parts.flatMap(p => p.meshes.map(m => m.geo)))
  return F.pack(snapNow(), [...ids].map(id => [id, M.geos.get(id).pos]), [...new Set(M.imagesIn(S.doc))].filter(n => M.images.has(n)).map(n => [n, M.images.get(n)]))
}
const b64 = u8 => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = bad; r.readAsDataURL(new Blob([u8])) })
function autosave() { clearTimeout(autoT); autoT = setTimeout(flush, 1500) }
/** Writes the open project. Everything is captured before the first wait, so switching projects right after is safe. */
function flush() {
  clearTimeout(autoT); if (!dirty || (!proj && !S.doc.parts.length)) return writing
  dirty = false; const first = !proj, id = proj ||= M.uid(), k = geoKey(), whole = k !== savedGeo ? pack() : null, look = JSON.stringify([S.doc.parts, S.doc.look])      // geometry and pictures are heavy, so they are only written when they changed
  if (look !== picKey) { picKey = look; try { pic = S.doc.parts.length ? V.shotAll(184, 140) : null } catch (e) { pic = null; console.error(e) } draw() }
  const small = new TextEncoder().encode(JSON.stringify({ k, at: Date.now(), pic, doc: S.doc })); savedGeo = k
  return writing = writing.then(async () => {
    try { if (whole) await store.write(id, 'asmguide', whole); await store.write(id, 'json', small); if (first && lib.folders.some(f => f.id === into)) { lib.in[id] = into; await keepLib() } }
    catch (e) { console.error(e); if (proj === id) { dirty = true; savedGeo = '' } toast('This project couldn’t be saved. Is the disk full?', 8000) }
  })
}
window.flushSave = flush
async function saveFile(name, u8, type) {
  if (native) return native.postMessage({ op: 'save', name, b64: await b64(u8) })
  const a = h('a', { href: URL.createObjectURL(new Blob([u8], { type })), download: name }); a.click(); return true
}
const fileName = () => (S.doc.title || 'Assembly guide').replace(/[<>:"/\\|?*]/g, '-')
async function save() { if (!S.doc.parts.length) return; document.activeElement?.blur?.(); leaveDraft(); const path = await busy('Saving…', () => saveFile(fileName() + '.asmguide', pack(), 'application/zip')); if (path) toast('Project file saved.') }

function load(doc, geos, images = []) {
  const have = new Map(geos); if (doc.parts.some(p => p.meshes.some(m => !have.has(m.geo)))) throw new Error('That project is missing some of its parts.')
  clearTimeout(autoT); ui.playing++; job++; ui.draft = null; $('busy').hidden = true
  M.images.clear(); for (const [n, url] of images) M.images.set(n, url)
  M.geos.clear(); V.forget(); gizmo.detach()
  for (const [id, pos] of geos) M.addGeo(id, pos)
  S.doc = { ...M.blank(), ...doc }; past.length = future.length = 0
  Object.assign(ui, { ft: 0, at: null, reel: null, sel: [], step: 0, sec: null, faces: [], tool: null, joined: null, frame: null, pick: null, on: null, tab: S.doc.steps.length ? 'steps' : 'arrange' }); thumbs.clear()
  dirty = false; $('title').value = S.doc.title; $('undo').disabled = $('redo').disabled = true; render()
}

// ---------- opening files
/** asSection: the files become a section of their own. That's also what happens to files dropped while making steps. */
async function openFiles(list, asSection = !ui.home && ui.tab === 'steps') {
  leaveDraft()
  const pics = [...list].filter(isPic); if (pics.length) { await addImages(pics); list = [...list].filter(f => !isPic(f)); if (!list.length) return }
  const files = [...list], project = files.find(f => /\.asmguide$/i.test(f.name))
  if (project) return busy('Opening…', async () => openBytes(await project.arrayBuffer()))
  if (ui.home) newProject()
  await busy('Reading files…', async () => {
    const got = [], bad = []
    for (const f of files) {
      say(`Reading ${f.name}…`); await new Promise(r => setTimeout(r, 20))
      try { got.push({ ...(await F.readModel(f.name, await f.arrayBuffer())), ext: f.name.split('.').pop().toLowerCase() }) } catch (e) { console.error(e); bad.push(e.message || `${f.name} couldn't be read.`) }
    }
    if (got.length) { say('Preparing parts…'); await new Promise(r => setTimeout(r, 20)); addParts(got, asSection) }
    if (bad.length) toast(bad.join(' '), 8000)
  })
}
function addParts(got, asSection) {
  asSection = asSection && S.doc.parts.length > 0
  edit(() => {
    const first = !S.doc.parts.length, all = got.flatMap(g => g.parts), old = [...S.doc.parts]
    if (asSection) { const id = M.addSection(got.length === 1 ? got[0].title : ''); Object.assign(ui, { sec: id, step: -1, sel: [], tab: 'arrange', tool: null, faces: [], joined: null }) }
    for (const p of all) S.doc.parts.push(M.inSec(M.makePart(p, p.color || F.paletteColor(S.doc.parts.length)), ui.sec))
    if (asSection) M.putBeside(S.doc.parts.slice(old.length), old)
    if (!S.doc.title) S.doc.title = got[0].title
    if (first) {
      if (new Set(S.doc.parts.map(p => p.color)).size === 1 && S.doc.parts.length > 1) S.doc.look = 'highlight'
      ui.tab = 'arrange'
    }
    ui.frame = null
  })
  if (asSection) toast(`“${M.section(ui.sec).name}” is a new section, with its own parts and steps.`)
}
/** Puts the sample box into the open project, with its steps if asked. */
function sample(steps) {
  const solid = g => { g = g.index ? g.toNonIndexed() : g; return new Float32Array(g.attributes.position.array) }
  const rr = (w, d, r) => { const s = new THREE.Shape(), x = -w / 2, y = -d / 2; s.moveTo(x + r, y); s.lineTo(-x - r, y); s.absarc(-x - r, y + r, r, -Math.PI / 2, 0); s.lineTo(-x, -y - r); s.absarc(-x - r, -y - r, r, 0, Math.PI / 2); s.lineTo(x + r, -y); s.absarc(x + r, -y - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s }
  const ex = (s, depth) => new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 14 })
  const join = gs => { const a = gs.map(solid), o = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o }
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z), ring = rr(80, 56, 8); ring.holes.push(rr(74, 50, 5))
  const lid = rr(80, 56, 8); for (const x of [-30, 30]) { const c = new THREE.Path(); c.absarc(x, 0, 3, 0, Math.PI * 2); lid.holes.push(c) }
  const pin = join([new THREE.CylinderGeometry(2.8, 2.8, 12, 32).rotateX(Math.PI / 2), new THREE.CylinderGeometry(5, 5, 3, 32).rotateX(Math.PI / 2).translate(0, 0, 7.5)])
  addParts([{ title: 'Sample box', parts: [
    { name: 'Box', color: '#4f86c6', positions: join([ex(rr(80, 56, 8), 3), ex(ring, 32).translate(0, 0, 3)]), matrix: at(0, 0, 0) },
    { name: 'Divider', color: '#e8a33d', positions: solid(new THREE.BoxGeometry(3, 49.4, 26)), matrix: at(0, 0, 16.2) },
    { name: 'Lid', color: '#f0f0ec', positions: solid(ex(lid, 3)), matrix: at(0, 0, 35.1) },
    { name: 'Pin', color: '#d0604f', positions: pin, matrix: at(-30, 0, 32.2) }, { name: 'Pin', color: '#d0604f', positions: pin.slice(), matrix: at(30, 0, 32.2) }
  ] }])
  if (steps) edit(() => { const [box, divider, lid, ...pins] = S.doc.parts.map(p => p.id); S.doc.steps = [[box], [divider], [lid], pins].map(M.newStep); ui.step = 0; ui.tab = 'steps' })
}

let job = 0, made = null
// ---------- moving parts
const gizmo = new TransformControls(V.camera, canvas), handle = new THREE.Object3D(), hl = new THREE.Group()
V.extras.add(handle, gizmo.getHelper(), hl); gizmo.setSize(0.85)
let drag0 = null
/** What the handles move: everything checked for a new move, otherwise the part and its group. */
const together = () => ui.draft ? ui.draft.ids : M.matesIn(ui.mv.id, ui.step)
const entry = (id, i = ui.step) => S.doc.steps[i]?.parts.find(x => x.id === id)
const isBase = (id, i = ui.step) => M.stepState(i).base.some(p => p.id === id)
const startSpot = (id, i = ui.step) => ({ id, spot: isBase(id, i) ? 'end' : 'start' })
const V3 = v => new THREE.Vector3(...v), Q4 = v => new THREE.Quaternion(...v)
gizmo.addEventListener('mouseDown', () => {
  if (ui.tab !== 'steps') return
  const { spot } = ui.mv, s = S.doc.steps[ui.step], ms = M.stepState(ui.step).moves
  drag0 = { json: snapNow(), at: handle.position.clone(), q: handle.quaternion.clone(), frame: ui.last, spot, list: together().map(id => {
    const end = M.endOf(entry(id)), m = ms.find(m => m.p.id === id), x = entry(id)
    return { id, end: V3(end.pos), endQ: [...end.quat], start: V3(end.pos).add(m?.off || V3([0, 0, 0])), startQ: [...(m?.quat || end.quat)], fixed: !!(m && (x.start || m.again)) }
  }) }
  s.view = { ...theView() }      // hold the view still from here on
  if (spot === 'start') s.apart = true
})
gizmo.addEventListener('mouseDown', () => { if (ui.tab !== 'steps') drag0 = { json: snapNow(), at: handle.position.clone(), q: handle.quaternion.clone(), parts: ui.sel.map(id => structuredClone(M.part(id))) } })
gizmo.addEventListener('objectChange', () => {
  if (!drag0) return
  const q = handle.quaternion.clone().multiply(drag0.q.clone().invert()), mv = handle.position.clone().sub(drag0.at)
  if (drag0.spot) {      // the other spot stays where it was put
    for (const o of drag0.list) {
      const x = entry(o.id), go = (pos, quat) => ({ pos: pos.clone().sub(drag0.at).applyQuaternion(q).add(drag0.at).add(mv), quat: q.clone().multiply(Q4(quat)).normalize().toArray() })
      let start = o.start, startQ = o.startQ, end = o.end
      if (drag0.spot === 'start') { const g = go(o.start, o.startQ); start = g.pos; startQ = g.quat }
      else { const g = go(o.end, o.endQ), e = x.end || M.part(o.id); end = g.pos; e.pos = end.toArray(); e.quat = g.quat; if (!o.fixed) continue }
      x.start = start.clone().sub(end).toArray()
      if (Q4(startQ).angleTo(Q4(M.endOf(x).quat)) > 0.0005) x.quat = startQ; else delete x.quat
    }
    return draw()
  }
  for (const o of drag0.parts) { const p = M.part(o.id); p.pos = o.pos; p.quat = o.quat; M.rotateAbout(p, q, drag0.at); p.pos = p.pos.map((v, i) => v + mv.getComponent(i)) }
  draw()
})
gizmo.addEventListener('mouseUp', () => { if (drag0) { if (drag0.json !== snapNow()) { pushUndo(drag0.json); changed() } drag0 = null; ui.joined = null; render() } })
gizmo.addEventListener('change', () => draw())
function placeGizmo() {
  if (ui.tab === 'steps') {
    const ids = ui.mv && ui.t === 1 && !ui.tool ? together() : [], ms = ids.length ? M.stepState(ui.step).moves.filter(m => ids.includes(m.p.id)) : []
    if (!ids.length || (ui.mv.spot === 'start' && !ms.length)) return gizmo.detach()
    if (!drag0) { handle.position.set(0, 0, 0); for (const id of ids) { handle.position.add(V3(M.endOf(entry(id)).pos)); const m = ms.find(m => m.p.id === id); if (ui.mv.spot === 'start' && m) handle.position.add(m.off) }; handle.position.divideScalar(ids.length); handle.quaternion.identity(); handle.updateMatrixWorld() }
  } else if (!(ui.tab === 'arrange' && ui.sel.length && ui.tool !== 'join')) return gizmo.detach()
  else if (!drag0) { M.box(ui.sel.map(M.part)).getCenter(handle.position); handle.quaternion.identity(); handle.updateMatrixWorld() }
  gizmo.setMode(ui.gizmo); gizmo.setTranslationSnap(ui.snap ? 0.5 : null); gizmo.setRotationSnap(ui.snap ? Math.PI / 12 : null)
  if (gizmo.object !== handle) gizmo.attach(handle)
}
function highlight() {
  hl.clear()
  for (const f of ui.faces) {
    const g = new THREE.BufferGeometry().setFromPoints(f.pts)
    hl.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#1f6fd6', transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthTest: false })))
  }
}

// ---------- drawing the stage
let queued = false
function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; drawNow() }) } }
const theView = () => filming() ? Film.filmView(nowSeg().i, nowSeg().kind === 'end') : ui.tab === 'steps' ? V.viewOf(ui.step) : S.doc.view
function drawNow() {
  if (!S.doc.parts.length || onPaper()) return
  if (filming()) return drawReel()
  if (ui.tab === 'steps' && S.doc.steps[ui.step]) { ui.last = V.show({ step: ui.step, t: ui.t }, canvas, over, theView(), drag0?.frame); return }
  const ps = M.partsIn(ui.sec); ui.frame ||= M.box(ps)
  const v = theView(), b = new THREE.Box3(), m = V.measure([], v), f = ui.frame
  for (let i = 0; i < 8; i++) { const c = new THREE.Vector3(i & 1 ? f.max.x : f.min.x, i & 2 ? f.max.y : f.min.y, i & 4 ? f.max.z : f.min.z); b.expandByPoint(new THREE.Vector3(c.dot(m.right), c.dot(m.up), c.dot(m.d))) }
  V.show({ arrange: true, parts: ps }, canvas, over, v, { ...m, b })
}
new ResizeObserver(() => { gizmo.setSize(0.85 * 771 / Math.max(200, canvas.clientHeight)); draw(); if (onPaper()) fitPages() }).observe($('stage'))

function setView(v) {      // a turned step keeps its own view; Put together turns the shared one
  if (filming()) return turnFilm(v)
  if (ui.tab === 'steps' && S.doc.steps[ui.step]) S.doc.steps[ui.step].view = v; else S.doc.view = v
  draw()
}
/** The same view as a true isometric one, from above the nearest corner. */
const isometric = v => ({ ...v, az: Math.PI / 4 + Math.round((v.az - Math.PI / 4) / (Math.PI / 2)) * Math.PI / 2, el: Math.atan(Math.SQRT1_2) })
$('iso').onclick = () => { ui.frame = null; edit(() => setView({ ...isometric(theView()), zoom: 1, px: 0, py: 0 })) }
// Steps seen from underneath stay that way, so a part coming in from below isn't hidden.
const allIsometric = () => edit(() => { S.doc.steps.forEach((s, i) => { const v = V.viewOf(i), o = isometric(v); s.view = v.el < 0 ? { ...o, el: -o.el } : o }); S.doc.view = isometric(S.doc.view) })
let ptr = null
canvas.addEventListener('pointerdown', e => {
  if (filming()) pause()
  document.activeElement?.blur?.()
  if (gizmo.object && gizmo.axis) return
  ptr = { x: e.clientX, y: e.clientY, v: { ...theView() }, was: snapNow(), pan: e.button === 2 || e.shiftKey, moved: false }; canvas.setPointerCapture(e.pointerId)
})
canvas.addEventListener('pointermove', e => {
  if (!ptr) return
  const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y
  if (!ptr.moved && Math.hypot(dx, dy) < 4) return
  ptr.moved = true
  const v = { ...ptr.v }, hh = canvas.clientHeight / 2
  if (ptr.pan) { v.px -= dx / hh; v.py += dy / hh } else { v.az -= dx * 0.008; v.el = Math.max(-1.55, Math.min(1.55, v.el + dy * 0.008)) }
  setView(v)
})
canvas.addEventListener('pointerup', e => {
  if (!ptr) return
  const p = ptr; ptr = null
  if (p.moved) { pushUndo(p.was); changed(); renderSide(); return }
  const r = canvas.getBoundingClientRect(), hit = V.pick(e.clientX - r.left, e.clientY - r.top, r.width, r.height); click(hit, e)
})
canvas.addEventListener('pointercancel', () => { ptr = null })
canvas.addEventListener('contextmenu', e => e.preventDefault())
let wheelT
canvas.addEventListener('wheel', e => {
  e.preventDefault(); const v = { ...theView() }
  if (!wheelT) pushUndo(snapNow())
  clearTimeout(wheelT); wheelT = setTimeout(() => { wheelT = null; changed(); renderSide() }, 350)
  v.zoom = Math.max(0.3, Math.min(12, v.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)))); setView(v)
}, { passive: false })

const toggleSel = ids => { ui.sel = ids.every(i => ui.sel.includes(i)) ? ui.sel.filter(i => !ids.includes(i)) : [...new Set([...ui.sel, ...ids])] }
function click(hit, e) {
  if (ui.tab === 'arrange') {
    if (hit && ui.sec && hit.part.sec !== ui.sec) return toast(`“${M.section(hit.part.sec).name}” is finished in its own section. To move it here, use New move in Steps.`)
    if (ui.tool === 'join') {
      if (!hit) return
      const f = M.flatFace(hit.part, hit.mesh, hit.face)
      if (ui.faces.length && M.mates(ui.faces[0].part).includes(f.part)) ui.faces = []
      ui.faces.push(f)
      if (ui.faces.length === 2) { const [a, b] = ui.faces; ui.faces = []; ui.tool = null; ui.sel = [...M.mates(a.part)]; edit(() => M.joinFaces(a, b, ui.sel)); ui.joined = b; }
      return render()
    }
    if (!hit) ui.sel = []
    else if (e.shiftKey || e.metaKey) toggleSel(M.mates(hit.part.id))
    else ui.sel = [...M.mates(hit.part.id)]
    ui.joined = null; render()
  } else if (ui.tool?.dir && hit) {
    const f = M.flatFace(hit.part, hit.mesh, hit.face), id = ui.tool.dir; ui.tool = null
    edit(() => { for (const m of M.matesIn(id, ui.step)) { const x = entry(m); x.dir = 'custom'; x.vec = f.normal.toArray(); delete x.start; delete x.quat } })
  } else if (ui.tab === 'steps') {
    const r = canvas.getBoundingClientRect(), end = V.pickEnd(e.clientX - r.left, e.clientY - r.top, r.width, r.height)
    if (ui.draft && hit && !ui.draft.ids.includes(hit.part.id) && !draftMoved()) return e.shiftKey || e.metaKey || e.ctrlKey ? setDraft([...ui.draft.ids, hit.part.id]) : draftPart(hit.part.id)
    if (ui.draft && ![hit?.part.id, end].some(id => ui.draft.ids.includes(id)) && hit && entry(hit.part.id)) return      // the step's other moves stay as they are
    ui.look = null
    if (hit && entry(hit.part.id)) ui.mv = startSpot(hit.part.id)
    else if (end && (!ui.draft || ui.draft.ids.includes(end))) ui.mv = { id: end, spot: 'end' }
    else { if (!ui.draft) ui.mv = null; ui.look = hit ? hit.part.id : null }      // a part that isn't moving: offer to hide it
    render()
  }
}

// ---------- panels
const thumbs = new Map()
function thumb(p) { const k = M.sig(p) + S.doc.look + S.doc.accent; if (!thumbs.has(k)) thumbs.set(k, V.shotPart(p, 58, 45, 2, true)); return thumbs.get(k) }
/** A finished section is shown whole. */
function unitThumb(u) {
  if (!u.group || !M.section(u.group.id)) return thumb(M.part(u.ids[0]))
  const ps = M.finished(u.group.id).filter(p => u.ids.includes(p.id)), v = S.doc.view, k = 'sec' + S.doc.look + S.doc.accent + v.az + v.el + ps.map(p => M.sig(p) + p.pos + p.quat).join('|')
  if (!thumbs.has(k)) thumbs.set(k, V.shotAll(58, 45, 2, ps, true)); return thumbs.get(k)
}
const check = (label, on, set) => h('label', { className: 'c' }, h('input', { type: 'checkbox', checked: on, onchange: e => edit(() => set(e.target.checked)) }), label)
const choose = (label, value, opts, set) => h('label', { className: 'f' }, h('span', {}, label), h('select', { onchange: e => edit(() => set(e.target.value)) }, opts.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t))))
const textField = (label, value, set, props = {}, after) => h('label', { className: 'f' }, h('span', {}, label), field(h(props.rows ? 'textarea' : 'input', { value, ...props }), set, after))
const btn = (t, onclick, props = {}) => h('button', { onclick, ...props }, t)

/** Keeps the open section and the step in step with each other. */
function sync() {
  const ss = S.doc.sections, s = S.doc.steps[ui.step]
  if (!ss.length) { ui.sec = null; ui.step = Math.max(0, ui.step); return }
  const want = s ? s.sec : M.section(ui.sec) ? ui.sec : ss[0].id
  if (want !== ui.sec) { ui.sec = want; ui.frame = null; ui.sel = ui.sel.filter(id => M.part(id)?.sec === want) }
  if (!s) { const [o, n] = M.stepsOf(ui.sec); ui.step = n ? o : -1 }
}
const newStep = () => M.inSec(M.newStep(), ui.sec), stepCount = () => M.stepsOf(ui.sec)[1]
function openSection(id) { const [o, n] = M.stepsOf(id); Object.assign(ui, { sec: id, step: n ? o : -1, sel: [], tool: null, faces: [], joined: null, frame: null, t: 1, look: null }); ui.playing++; render() }
/** New section: from files, or a place to put finished sections together. */
const pickSection = () => { asSec = true; $('file').click() }
const joinSections = () => { const uses = S.doc.sections.map(s => s.id); edit(() => { const id = M.addSection('Put it all together', uses); Object.assign(ui, { sec: id, step: -1, sel: [], tab: 'steps', frame: null }) }) }
const sectionBtn = () => { const b = btn('New section', () => S.doc.sections.length > 1 ? popup(b, ['Start with', ['New files…', pickSection], ['The sections made so far', joinSections]]) : pickSection(), { id: 'newsection', title: 'Another group of parts, with its own steps' }); return b }
function sectionMenu(s) {
  const ss = S.doc.sections, i = ss.indexOf(s), swap = d => () => { const at = S.doc.steps[ui.step]?.id, was = snapNow(); if (!M.swapSections(i, i + d)) return toast('One of these sections is used in the other, so they have to stay in this order.'); pushUndo(was); ui.step = S.doc.steps.findIndex(o => o.id === at); changed(); render() }
  const use = o => () => { const on = s.uses.includes(o.id); if (on && M.usesPart(s.id, o.id)) return toast(`“${o.name}” moves in this section. Remove those moves first.`); edit(() => { const q = M.section(s.id); q.uses = on ? q.uses.filter(u => u !== o.id) : [...q.uses, o.id]; ui.frame = null }) }
  return [['Rename', () => { ui.naming = s.id; render() }], i > 0 && ['Move up', swap(-1)], i < ss.length - 1 && ['Move down', swap(1)], ...(i ? ['-', 'Finished sections shown here', ...ss.slice(0, i).map(o => [(s.uses.includes(o.id) ? '✓ ' : '') + o.name, use(o)])] : []), '-', ['Delete section', () => { edit(() => { M.removeSection(s.id); Object.assign(ui, { sec: null, step: -1, sel: [], frame: null }); if (!S.doc.parts.length) { S.doc.steps = []; S.doc.sections = []; ui.tab = 'arrange' } }); toast('Section deleted. Undo brings it back.') }, 'red']].filter(Boolean)
}
/** Lists the sections, with the contents of the open one under its name. */
function sectioned(L, inside, count) {
  if (!S.doc.sections.length) return inside()
  for (const s of S.doc.sections) {
    if (ui.naming === s.id) {
      let over = false; const done = keep => { if (over) return; over = true; ui.naming = null; const v = i.value.trim(); keep && v && v !== s.name ? edit(() => { M.section(s.id).name = v }) : render() }
      const i = h('input', { value: s.name, maxLength: 80, className: 'sect-name', 'aria-label': 'Section name', onblur: () => done(true), onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false) } }); queueMicrotask(() => { i.focus(); i.select() }); L.append(i)
    } else L.append(h('div', { className: 'sect' + (s.id === ui.sec ? ' on' : ''), 'data-section': s.id }, h('button', { className: 'place', 'aria-expanded': String(s.id === ui.sec), onclick: () => openSection(s.id) }, h('span', {}, M.soft(s.name)), h('span', { className: 'soft' }, count(s.id))), dots(`More for ${s.name}`, () => sectionMenu(M.section(s.id)))))
    if (s.id === ui.sec) inside()
  }
}

function render() {
  ui.reel = null; sync(); if (ui.tab !== 'arrange') known = S.doc.sections.length ? M.poses() : null
  $('home').hidden = !ui.home; $('empty').hidden = S.doc.parts.length > 0
  $('pdf').hidden = ui.tab === 'film'; $('video').hidden = !$('pdf').hidden; for (const e of [$('save'), $('pdf'), $('video'), ...document.querySelectorAll('#tabs button')]) e.disabled = !S.doc.parts.length
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab))
  if (document.activeElement !== $('title')) $('title').value = S.doc.title
  document.title = S.doc.title || 'Assembly Guide'; document.documentElement.style.setProperty('--accent', S.doc.accent)
  if (!S.doc.parts.length) { if (onPaper()) ui.tab = 'arrange'; gizmo.detach(); return }
  $('pages').hidden = !onPaper(); if (!onPaper()) made = null
  canvas.classList.toggle('picking', !!ui.tool); document.body.classList.toggle('film', filming()); if (!filming()) for (const c of [canvas, over]) c.style.cssText = ''
  if (ui.tab === 'steps') {      // always have one part of this step ready to place
    if (ui.mvStep !== S.doc.steps[ui.step]?.id || (ui.mv && !entry(ui.mv.id))) { const m = S.doc.steps[ui.step] && M.stepState(ui.step).moves[0]; ui.look = null; ui.mv = m ? { id: m.p.id, spot: 'start' } : null; ui.mvStep = S.doc.steps[ui.step]?.id }
  }
  document.body.dataset.drop = ui.tab === 'steps' && S.doc.parts.length && !ui.home ? 'Drop to add a new section' : 'Drop to add'
  $('time').hidden = !filming() && (ui.tab !== 'steps' || !stepCount())
  $('stime').hidden = $('time').hidden
  for (const id of ['left', 'time', 'tabs']) $(id).inert = !!ui.draft; for (const id of ['open', 'save', 'pdf']) $(id).disabled = !!ui.draft
  highlight(); placeGizmo(); renderLeft(); renderSide(); renderTools(); renderTime()
  if (onPaper()) paginate(); else draw()
}
function renderLeft() {
  const L = $('left'), y = L.scrollTop; L.replaceChildren()
  if (ui.tab === 'steps') {
    L.append(h('h2', {}, 'Steps'))
    sectioned(L, () => { S.doc.steps.forEach((s, i) => (!ui.sec || s.sec === ui.sec) && L.append(h('button', {
      className: 'item step' + (i === ui.step ? ' on' : ''), draggable: true, onclick: () => { ui.playing++; ui.step = i; ui.tool = null; ui.t = 1; render() },
      ondragstart: e => { e.dataTransfer.setData('text/plain', 'step'); ui.dragging = i }, ondragover: e => { if (ui.dragging != null) { e.preventDefault(); e.currentTarget.classList.add('over') } }, ondragleave: e => e.currentTarget.classList.remove('over'),
      ondragend: () => { ui.dragging = null }, ondrop: e => { const from = ui.dragging; ui.dragging = null; if (from == null || from === i) return; e.preventDefault(); e.stopPropagation(); edit(() => { const [m] = S.doc.steps.splice(from, 1); const to = from < i ? i - 1 : i; S.doc.steps.splice(to, 0, m); ui.step = to }) }
    }, h('b', {}, String(i + 1)), s.parts.length ? h('img', { src: V.shotStep(i, 144, 109, 2, true), alt: '', draggable: false }) : h('span', { className: 'soft' }, 'No parts yet'))))
    L.append(h('div', { className: 'row wrap' }, btn('New move', newMove, { className: 'go' }), btn('Add empty step', () => edit(() => { const at = S.doc.steps[ui.step] ? ui.step + 1 : M.stepsOf(ui.sec)[0]; S.doc.steps.splice(at, 0, newStep()); ui.step = at })))) }, id => count(M.stepsOf(id)[1], 'step'))
    L.append(h('div', { className: 'more' }, sectionBtn(), h('p', { className: 'soft' }, 'For another group of parts. You can also drop its files here.')))
  } else if (ui.tab === 'arrange') {
    const ks = M.kinds()
    const own = M.ownParts(ui.sec), groups = S.doc.groups.filter(g => !ui.sec || M.part(g.parts[0]).sec === ui.sec), uses = ui.sec ? M.section(ui.sec).uses.map(M.section) : []
    L.append(h('h2', {}, `${S.doc.parts.length} part${S.doc.parts.length === 1 ? '' : 's'}`))
    const row = p => h('button', { className: 'item' + (ui.sel.includes(p.id) ? ' on' : ''), onclick: e => { if (e.shiftKey || e.metaKey) toggleSel([p.id]); else ui.sel = [p.id]; ui.joined = null; render() } },
      h('img', { src: thumb(p), alt: '' }), h('span', {}, M.soft(p.name)), h('i', { className: 'badge', style: 'font-style:normal' }, M.kindOf(ks, p.id).label))
    sectioned(L, () => {
    for (const g of groups) L.append(h('div', { className: 'group' }, h('button', { className: 'item' + (g.parts.every(i => ui.sel.includes(i)) ? ' on' : ''), onclick: e => { if (e.shiftKey || e.metaKey) toggleSel(g.parts); else ui.sel = [...g.parts]; ui.joined = null; render() } }, h('b', {}, g.name), h('span', { className: 'soft' }, `${g.parts.length} parts`)), g.parts.map(i => row(M.part(i)))))
    for (const p of own) if (!M.groupOf(p.id)) L.append(row(p))
    if (uses.length) L.append(h('p', { className: 'soft' }, `Also shown here: ${uses.map(s => s.name).join(', ')}. To move a finished section, use New move in Steps.`))
    if (own.length > 1 && !groups.length) L.append(h('p', { className: 'soft' }, 'Shift-click several parts to group them.'))
    L.append(btn('Add files', () => { asSec = false; $('file').click() }, { title: ui.sec ? 'Add parts to this section' : 'Add parts' }))
    }, id => count(M.ownParts(id).length, 'part'))
    L.append(h('div', { className: 'more' }, sectionBtn()))
  } else if (ui.tab === 'film') filmSetup(L)
  else if (ui.tab === 'words') {
    const here = firstOn(layerOf(ui.on)?.closest('.page')) || inView()
    L.append(h('h2', {}, 'Add to the page'), h('div', { className: 'row wrap' }, btn('Add text', addText, { className: 'go' }), btn('Add picture', () => $('picfile').click(), { className: 'go' }), btn('Add blank page', () => addBlank())), h('h3', {}, 'Pages'),
      ...(made?.list || []).map((o, i) => h('button', { className: 'item' + (o.on === here ? ' on' : ''), 'data-sheet': o.on, onclick: () => { ui.on = o.on; choosePick(ownPage(o.on) ? { kind: 'page', id: o.on } : null); toSheet(o.on) } }, h('span', { className: 'soft', style: 'flex:none;width:16px' }, String(i + 1)), h('span', {}, ownPage(o.on) ? pageName(o.on) : o.name))))
  } else {
    const d = S.doc, page = () => { clearTimeout(ui.pt); ui.pt = setTimeout(paginate, 500) }
    L.append(h('h2', {}, 'Page setup'),
      choose('Steps on each page', d.perPage, [[1, '1, large'], [2, '2'], [4, '4, compact']], v => { d.perPage = +v }),
      choose('Paper', d.paper, [['letter', 'US Letter'], ['a4', 'A4']], v => { d.paper = v }),
      choose('Drawing style', d.look, [['real', 'Your part colours'], ['highlight', 'Highlight new parts'], ['line', 'Line drawing']], v => { d.look = v }),
      h('label', { className: 'f' }, h('span', {}, 'Accent colour'), field(h('input', { type: 'color', value: d.accent }), v => { S.doc.accent = v }, page)),
      check('Cover page', d.cover, v => { d.cover = v }), check('Parts list page', d.partsPage, v => { d.partsPage = v }), check('Letters on parts', d.labels, v => { d.labels = v }),
      btn('Make all isometric', allIsometric, { title: 'Turn every picture to an isometric view' }),
      h('h3', {}, 'Cover'), textField('Made by', d.by, v => { S.doc.by = v }, {}, page), textField('Introduction', d.intro, v => { S.doc.intro = v }, { rows: 3 }, page),
      h('div', { className: 'row' }, btn(d.logo ? 'Change logo' : 'Add logo', () => $('logofile').click()), d.logo && btn('Remove', () => edit(() => { S.doc.logo = null }))))
  }
  L.scrollTop = y
}
function renderSide() {
  const R = $('right'), wide = ui.tab === 'pages', y = R.scrollTop; R.hidden = wide; $('app').classList.toggle('wide', wide); $('sright').hidden = wide
  ui.list = { top: R.querySelector('.parts')?.scrollTop || 0, back: document.activeElement?.dataset?.check }      // the checklist keeps its place
  R.replaceChildren(); if (ui.tab === 'words') wordsPanel(R); else if (ui.tab === 'steps') stepPanel(R); else if (ui.tab === 'film') filmPanel(R); else if (ui.tab === 'arrange') partPanel(R)
  R.scrollTop = y
  $('undo').disabled = !past.length; $('redo').disabled = !future.length
}
function partPanel(R) {
  const ps = ui.sel.map(M.part)
  if (!ps.length) {
    R.append(h('h2', {}, 'Put the parts together'), h('p', {}, 'Arrange the parts the way they sit when the model is finished. The steps and arrows are worked out from this.'),
      h('p', {}, 'Click a part to move or turn it, or use Join faces to snap two parts together.'), h('p', { className: 'soft' }, 'Drag the background to look around, Shift-drag to pan, scroll to zoom.'),
      h('h3', {}, ui.sec ? 'Whole section' : 'Whole model'), h('div', { className: 'row wrap' }, btn('Tip forward', () => turnAll([1, 0, 0])), btn('Tip sideways', () => turnAll([0, 1, 0]))))
    if (M.ownParts(ui.sec).some(p => p.asm)) R.append(h('h3', {}, 'From Bambu Studio'), h('p', { className: 'soft' }, 'This file also stores positions from the Assembly view.'), btn('Use Assembly view positions', useAsm))
    return
  }
  if (ps.length > 1) {
    const g = S.doc.groups.find(g => g.parts.length === ui.sel.length && g.parts.every(i => ui.sel.includes(i))), mid = M.box(ps).getCenter(new THREE.Vector3())
    if (g) R.append(h('h2', {}, 'Group'), textField('Name', g.name, v => { S.doc.groups.find(o => o.id === g.id).name = v }, {}, renderLeft), h('p', { className: 'soft' }, `${ps.length} parts that move as one. To adjust one of them, click it in the list on the left.`), h('div', { className: 'row', style: 'margin-bottom:12px' }, btn('Ungroup', () => edit(() => M.ungroup(g.id)))))
    else R.append(h('h2', {}, `${ps.length} parts selected`), h('div', { className: 'row', style: 'margin-bottom:12px' }, btn('Group', () => edit(() => M.makeGroup(ui.sel)), { className: 'go' })), h('p', { className: 'soft' }, 'A group moves as one and gets a single arrow. Its parts stay separate in the parts list.'))
    R.append(h('h3', {}, 'Turn 90°'), h('div', { className: 'row' }, [['X', [1, 0, 0]], ['Y', [0, 1, 0]], ['Z', [0, 0, 1]]].map(([t, a]) => btn('Around ' + t, () => spin(a, Math.PI / 2, mid)))), h('h3', {}, 'More'), h('div', { className: 'row wrap' }, btn('Combine into one', () => edit(() => { M.combine(ui.sel); ui.sel = [ui.sel[0]] })), btn('Delete', del)), h('p', { className: 'soft', style: 'margin-top:10px' }, 'Combine turns them into one part for good. Use it for pieces printed as one, such as coloured lettering set into a lid.')); return
  }
  const p = ps[0]
  R.append(h('h2', {}, 'Part'), textField('Name', p.name, v => { const ks = M.kindOf(M.kinds(), p.id).parts; for (const q of ks) M.part(q.id).name = v }, {}, renderLeft),
    h('label', { className: 'f' }, h('span', {}, 'Colour'), field(h('input', { type: 'color', value: p.color }), v => { const q = M.part(p.id); q.color = v; q.meshes.forEach(m => { m.color = v }) }, () => { renderLeft(); draw() })),
    h('h3', {}, 'Centre position, mm'), h('div', { className: 'row' }, ['X', 'Y', 'Z'].map((a, i) => h('label', { className: 'grow' }, a, field(h('input', { type: 'number', step: 0.1, value: +p.pos[i].toFixed(2) }), v => { if (v !== '' && isFinite(v)) M.part(p.id).pos[i] = +v }, () => { placeGizmo(); draw() })))),
    h('h3', {}, 'Turn 90°'), h('div', { className: 'row' }, [['X', [1, 0, 0]], ['Y', [0, 1, 0]], ['Z', [0, 0, 1]]].map(([t, a]) => btn('Around ' + t, () => spin(a, Math.PI / 2)))),
    h('h3', {}, 'More'), h('div', { className: 'row wrap' }, btn('Duplicate', () => edit(() => { const c = structuredClone(M.part(p.id)); c.id = M.uid(); delete c.asm; c.pos[0] += M.box([p]).getSize(new THREE.Vector3()).x * 1.1; S.doc.parts.push(c); ui.sel = [c.id] })), p.meshes.length > 1 && btn('Separate', () => edit(() => M.separate(p.id))), btn('Delete', del)))
}
const del = () => edit(() => { M.removeParts(ui.sel); ui.sel = []; ui.frame = null; if (!S.doc.parts.length) { S.doc.steps = []; S.doc.sections = []; ui.tab = 'arrange' } })
const spin = (axis, ang, about) => edit(() => { const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), ang); for (const id of ui.sel) M.rotateAbout(M.part(id), q, about || new THREE.Vector3(...M.part(id).pos)) })
const turnAll = axis => edit(() => { const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), Math.PI / 2), ps = M.ownParts(ui.sec); if (!ps.length) return; const c = M.box(ps).getCenter(new THREE.Vector3()); for (const p of ps) M.rotateAbout(p, q, c); M.turnStarts(q, c, ui.sec); ui.frame = null })
const useAsm = () => edit(() => { for (const p of M.ownParts(ui.sec)) if (p.asm) { p.pos = [...p.asm.pos]; p.quat = [...p.asm.quat] } ui.frame = null })

/** Every object with a checkbox. A group is one row. */
function partList(on, set, hint = () => '') {
  const ks = M.kinds(), { top, back } = ui.list
  const L = h('div', { className: 'parts', role: 'group', 'aria-label': 'Objects that move' }, M.units(M.partsIn(ui.sec).map(p => p.id), ui.sec).map(u => { const yes = u.ids.some(id => on.includes(id)); return h('label', { className: 'item' + (yes ? ' on' : ''), 'data-part': u.ids[0] },
    h('input', { type: 'checkbox', checked: yes, 'data-check': u.ids[0], onchange: e => set(u.ids, e.target.checked) }), h('img', { src: unitThumb(u), alt: '' }), h('span', {}, M.soft(M.unitName(u)), hint(u) && h('small', {}, hint(u))), u.group ? h('span', { className: 'soft', style: 'flex:none' }, `${u.ids.length} parts`) : h('i', { className: 'badge', style: 'font-style:normal' }, M.kindOf(ks, u.ids[0]).label)) }))
  queueMicrotask(() => { L.scrollTop = top; if (back) L.querySelector(`[data-check="${back}"]`)?.focus({ preventScroll: true }) }); return L
}
/** Checking an object gives it a move in this step; unchecking takes the move away. */
function setMoves(ids, on) {
  ui.playing++; ui.t = 1; ui.tool = null; ui.look = null
  edit(() => {
    const s = S.doc.steps[ui.step]
    if (!on) { s.parts = s.parts.filter(x => !ids.includes(x.id)); return }
    const xs = ids.filter(id => !entry(id)).map(id => ({ id, dir: 'auto', end: spotAt(id, ui.step) }))
    s.parts.push(...xs); s.hidden = (s.hidden || []).filter(id => !ids.includes(id)); M.settle(); ui.mv = startSpot(ids[0]); ui.mvStep = s.id
  })
}
function stepPanel(R) {
  if (ui.draft) return draftPanel(R)
  const s = S.doc.steps[ui.step], i = ui.step
  if (!s) { R.append(h('h2', {}, ui.sec ? 'No steps in this section yet' : 'No steps yet'), h('p', {}, 'Click New move, check the parts that move, and set where they start and end. Each move you save becomes a step.'), h('div', { className: 'row wrap' }, btn('New move', newMove, { className: 'go' }))); return }
  const cur = () => S.doc.steps[i], ks = M.kinds(), auto = M.autoNote(i), state = M.stepState(i)
  R.append(h('div', { className: 'row' }, h('h2', { className: 'grow', style: 'margin:0' }, `Step ${i + 1}`), btn('Duplicate', () => edit(() => { const c = structuredClone(cur()); c.id = M.uid(); c.parts = []; S.doc.steps.splice(i + 1, 0, c); ui.step = i + 1 }), { className: 'mini', title: 'New step with the same view, note and hardware' }), btn('Delete', () => edit(() => { S.doc.steps.splice(i, 1); const st = S.doc.steps, mine = k => st[k] && (!ui.sec || st[k].sec === ui.sec); ui.step = mine(i - 1) ? i - 1 : mine(i) ? i : -1 }), { className: 'mini' })))
  R.append(h('h3', {}, 'Check what moves in this step'), partList(s.parts.map(x => x.id), setMoves))
  for (const u of M.units(s.parts.map(x => x.id), ui.sec)) {
    const x = entry(u.ids[0], i), p = M.part(x.id), base = state.base.some(b => b.id === p.id), k = M.kindOf(ks, p.id), each = f => u.ids.forEach(id => f(entry(id, i)))
    const sel = u.ids.includes(ui.mv?.id), spot = (t, k) => btn(t, () => { ui.mv = { id: x.id, spot: k }; ui.t = 1; ui.playing++; if (k === 'start' && s.apart === false) edit(() => { cur().apart = true }); else render() }, { className: 'mini' + (sel && ui.mv.spot === k ? ' on' : '') })
    R.append(h('div', { className: 'box' + (sel ? ' sel' : '') }, h('div', { className: 'row' }, !u.group && h('i', { className: 'badge', style: 'font-style:normal' }, k.label), h('span', { className: 'grow' }, u.group ? `${u.group.name}, ${u.ids.length} parts` : p.name), btn('Remove', () => edit(() => { cur().parts = cur().parts.filter(o => !u.ids.includes(o.id)) }), { className: 'mini' })),
      base ? h('div', { className: 'soft' }, 'The starting part, already in place') : h('select', { 'aria-label': 'Direction', onchange: e => { const v = e.target.value; if (v === 'face') { ui.tool = { dir: x.id }; render() } else edit(() => each(o => { o.dir = v; delete o.start; delete o.quat })) } },
        x.start && h('option', { value: 'hand', selected: true }, 'Start placed by hand'),
        h('option', { value: 'auto', selected: !x.start && x.dir === 'auto' }, x.start ? 'Automatic' : M.standing(p, i) && M.unused().indexOf(p) < 0 ? 'From where it was' : `Automatic (${(M.DIRS[state.moves.find(m => m.p.id === p.id)?.dir] || ['best fit'])[0].toLowerCase()})`), Object.entries(M.DIRS).map(([v, [t]]) => h('option', { value: v, selected: !x.start && x.dir === v }, t)), x.dir === 'custom' && !x.start && h('option', { value: 'custom', selected: true }, 'Square to the face you picked'), h('option', { value: 'face' }, 'Pick a face…')),
      !base && s.apart !== false && u.ids.every(id => { const m = state.moves.find(m => m.p.id === id); return m && m.off.length() < 0.01 && (!m.quat || Q4(m.quat).angleTo(Q4(m.p.quat)) < 0.001) }) && h('div', { className: 'soft' }, 'Not moving yet. Drag its start spot or its end spot.'),
      !base && h('div', { className: 'row' }, spot('Start spot', 'start'), spot('End spot', 'end'))))
  }
  if (state.moves.length) R.append(h('p', { className: 'soft' }, 'Drag the handles to place a part. The see-through blue shape is its end spot, and it isn’t printed in the PDF.'))
  showList(R, state)
  R.append(h('h3', {}, 'Instruction'), field(h('textarea', { value: s.note ?? auto, 'aria-label': 'Instruction' }), v => { cur().note = v }), s.note != null ? btn('Use automatic text', () => edit(() => { cur().note = null }), { className: 'mini' }) : '',
    h('div', { style: 'height:10px' }), textField('Tip or warning', s.tip, v => { cur().tip = v }, { placeholder: 'e.g. Don’t overtighten' }),
    h('h3', {}, 'Screws, magnets, glue'))
  s.hardware.forEach((x, j) => R.append(h('div', { className: 'row', style: 'margin-bottom:6px' }, field(h('input', { type: 'number', min: 1, value: x.qty, style: 'width:62px;flex:none', 'aria-label': 'Quantity' }), v => { cur().hardware[j].qty = v }), field(h('input', { value: x.name, placeholder: 'M3 × 8 screw', 'aria-label': 'Hardware' }), v => { cur().hardware[j].name = v }), btn('×', () => edit(() => cur().hardware.splice(j, 1)), { className: 'mini', title: 'Remove' }))))
  R.append(btn('Add hardware', () => edit(() => cur().hardware.push({ qty: 1, name: '' })), { className: 'mini' }), h('h3', {}, 'Picture'),
    h('label', { className: 'c' }, h('input', { type: 'checkbox', checked: s.apart !== false, onchange: e => edit(() => { cur().apart = e.target.checked }) }), 'Show parts pulled apart'),
    s.apart === false ? '' : h('label', { className: 'f' }, h('span', {}, 'Distance, for automatic starts'), field(h('input', { type: 'range', min: 0.3, max: 4, step: 0.05, value: s.gap }), v => { cur().gap = +v }, draw)),
    h('label', { className: 'c', title: 'Otherwise the picture always fits everything in' }, h('input', { type: 'checkbox', checked: !!s.closeup, onchange: e => edit(() => { cur().closeup = e.target.checked; cur().view ||= { ...V.viewOf(i) } }) }), 'Close-up: print my zoom'),
    h('div', { className: 'row wrap' }, btn('Use this view for all', () => edit(() => { S.doc.view = { ...V.viewOf(i) }; S.doc.fixedView = true; S.doc.steps.forEach(o => { o.view = null }) }), { className: 'mini' }), (s.view || S.doc.fixedView) && btn('Reset view', () => edit(() => { cur().view = null; S.doc.fixedView = false }), { className: 'mini' })))
}
/** Which of the parts already there are drawn in this step. */
function showList(R, state) {
  const i = ui.step, us = M.units(state.there.map(p => p.id), ui.sec), hid = id => S.doc.steps[i].hidden?.includes(id); if (!us.length) return
  const n = us.filter(u => u.ids.every(hid)).length
  R.append(h('details', { className: 'show', open: ui.showOpen ?? n > 0, ontoggle: e => { ui.showOpen = e.target.open } }, h('summary', {}, 'Other parts shown' + (n ? ` (${n} hidden)` : '')),
    us.map(u => h('label', { className: 'c' }, h('input', { type: 'checkbox', checked: !u.ids.every(hid), onchange: e => hide(u.ids, !e.target.checked) }), M.unitName(u))),
    h('div', { className: 'row wrap' }, btn('Hide all', () => hide(us.flatMap(u => u.ids), true), { className: 'mini' }), btn('Show all', () => hide(us.flatMap(u => u.ids), false), { className: 'mini', disabled: !n }),
      !ui.draft && i < S.doc.steps.length - 1 && btn('Same for later steps', () => edit(() => { S.doc.steps.slice(i + 1).forEach(s => { s.hidden = [...(S.doc.steps[i].hidden || [])] }) }), { className: 'mini', title: 'Hide the same parts in every step after this one' }))))
}
const hide = (ids, on) => { ui.look = null; ui.playing++; ui.t = 1; edit(() => { const s = S.doc.steps[ui.step], rest = (s.hidden || []).filter(x => !ids.includes(x)); s.hidden = on ? [...rest, ...ids] : rest }) }
/** Toolbar button for the part that was clicked but isn't moving. */
const hideBtn = () => { const s = S.doc.steps[ui.step]; if (!ui.look || !M.part(ui.look) || s?.hidden?.includes(ui.look) || entry(ui.look)) return []; const u = { ids: M.mates(ui.look, ui.sec).filter(m => !entry(m)), group: M.clusterOf(ui.look, ui.sec) }; return [btn(`Hide ${M.unitName(u)}`, () => hide(u.ids, true))] }
/** Beside it: give that part a move in this step. */
const moveBtn = () => { const id = ui.look; return !id || !M.part(id) || entry(id) ? [] : [btn(`Move ${M.clusterOf(id, ui.sec)?.name || M.part(id).name}`, () => { newMove(ui.step); draftPart(id) }, { title: 'Add a move for this part to this step' })] }
function renderTools() {
  const T = $('tools'), B = $('banner'); T.replaceChildren(); B.replaceChildren(); B.hidden = true
  const ban = (...k) => { B.hidden = false; B.append(...k) }
  if (ui.tab === 'arrange') {
    const mode = (t, m) => btn(t, () => { ui.tool = null; ui.faces = []; ui.gizmo = m; render() }, { className: !ui.tool && ui.gizmo === m ? 'on' : '' })
    T.append(mode('Move', 'translate'), mode('Turn', 'rotate'), btn('Join faces', () => { ui.tool = ui.tool === 'join' ? null : 'join'; ui.faces = []; ui.joined = null; render() }, { className: ui.tool === 'join' ? 'on' : '', disabled: M.ownParts(ui.sec).length < 2 }),
      btn(ui.snap ? 'Snap: on' : 'Snap: off', () => { ui.snap = !ui.snap; render() }, { title: 'Move in 0.5 mm and turn in 15° increments' }), btn('Fit', () => { ui.frame = null; Object.assign(S.doc.view, { zoom: 1, px: 0, py: 0 }); draw() }),
      stepCount() ? btn('Go to steps', () => setTab('steps'), { className: 'go' }) : btn('New move', () => { setTab('steps'); newMove() }, { className: 'go' }))
    if (ui.tool === 'join') ban(ui.faces.length ? 'Now click the flat face it should sit against, on another part.' : 'Click a flat face on the part you want to move.')
    else if (ui.joined && ui.sel.length) {
      const n = ui.joined.normal.toArray(), c = ui.joined.center
      ban('Joined at the centre of both faces. Adjust it if needed:', h('div', { className: 'row' }, btn('Turn 90°', () => spin(n, Math.PI / 2, c)), btn('Turn 15°', () => spin(n, Math.PI / 12, c)), btn('Done', () => { ui.joined = null; render() })))
    } else if (!ui.sel.length && M.looksLaidOut(M.ownParts(ui.sec))) ban('These parts are still spread out, as they are for printing. Put them together first so the pictures show how they fit.', M.ownParts(ui.sec).some(p => p.asm) ? h('div', { className: 'row' }, btn('Try Assembly view positions', useAsm)) : '')
  } else if (ui.tab === 'film') {
    if (!filming()) return ban('Save at least one move in Steps first. The animation is made from your steps.', h('div', { className: 'row' }, btn('Go to steps', () => setTab('steps'))))
    T.append(h('span', { className: 'soft' }, 'Drag the picture to look at this step from another side. Scroll to zoom.'))
  } else if (ui.tab === 'steps' && ui.draft) {
    draftTools(T, ban)
  } else if (ui.tab === 'steps' && S.doc.steps[ui.step]) {
    const mode = (t, m) => btn(t, () => { ui.gizmo = m; ui.t = 1; ui.playing++; render() }, { className: ui.gizmo === m ? 'on' : '', disabled: !ui.mv })
    T.append(mode('Move', 'translate'), mode('Turn', 'rotate'), btn(ui.snap ? 'Snap: on' : 'Snap: off', () => { ui.snap = !ui.snap; render() }, { title: 'Move in 0.5 mm and turn in 15° increments' }), btn('Add move to this step', () => newMove(ui.step)), ...moveBtn(), ...hideBtn(), btn('See pages', () => setTab('pages'), { className: 'go' }))
    if (ui.tool?.dir) ban('Click a flat face. The part will come in from the side that face points to.')
  }
}

// ---------- new moves: a real step that is only kept when saved
/** With a step number the move joins that step; otherwise it becomes a new step at the end. */
function newMove(into) {
  leaveDraft(); ui.playing++
  const json = snapNow(), joins = Number.isInteger(into) && !!S.doc.steps[into]
  ui.draft = { json, depth: past.length, back: ui.step, into: joins ? into : null, ids: [], extra: false }
  const [o, n] = M.stepsOf(ui.sec), step = joins ? into : o + n
  if (!joins) { const s = newStep(); s.view = { ...theView() }; S.doc.steps.splice(step, 0, s) }
  Object.assign(ui, { step, t: 1, tool: null, mv: null, mvStep: S.doc.steps[step].id, look: null, gizmo: 'translate' }); render()
}
const draftPart = id => setDraft(M.mates(id, ui.sec))
/** The objects that move together. New ones start and end where they are now, or follow the move already set for the others. */
function setDraft(want) {
  const d = ui.draft, ids = [...new Set(want.flatMap(id => M.mates(id, ui.sec)))], was = S.doc.steps[ui.step], title = S.doc.title, spot = ui.mv?.spot || 'start', lead = drafted()[0]
  const kept = new Map(drafted().map(x => [x.id, { ...structuredClone(x), end: structuredClone(M.endOf(x)) }])), view = { ...theView() }
  S.doc = JSON.parse(d.json); S.doc.title = title      // back to before the move, then put it in again
  const again = d.into != null && ids.some(id => entry(id, d.into)), same = again === d.extra; let s
  if (d.into == null) { s = { ...newStep(), id: was.id }; const [o, n] = M.stepsOf(ui.sec); ui.step = o + n; S.doc.steps.splice(ui.step, 0, s) }
  else if (again) { s = newStep(); S.doc.steps.splice(d.into + 1, 0, s); ui.step = d.into + 1 }      // one of them already moves in this step, so this move comes right after
  else { s = S.doc.steps[d.into]; ui.step = d.into }
  if (same) s.note = was.note
  s.view = view; s.hidden = (was.hidden || []).filter(x => !ids.includes(x)); if (ids.length) s.apart = true
  const xs = ids.map(id => kept.get(id) || { id, dir: 'auto', start: [...(lead?.start || [0, 0, 0])], end: spotAt(id, ui.step) })
  s.parts.push(...xs); d.ids = ids; d.extra = again; M.settle(); past.length = Math.min(past.length, d.depth)
  ui.mv = ids.length ? { id: ids.includes(ui.mv?.id) ? ui.mv.id : ids[0], spot } : null; ui.mvStep = s.id; ui.look = null; render()
}
/** Where a part is at step i. If it only comes in later: where that later move starts, so the two follow on. */
function spotAt(id, i) {
  const p = M.part(id), was = M.standing(p, i); if (was) return { pos: [...was.pos], quat: [...was.quat] }
  const k = S.doc.steps.findIndex((s, j) => j >= i && s.parts.some(x => x.id === id)), m = M.stepState(k).moves.find(m => m.p.id === id)
  return m ? { pos: m.p.pos.map((v, n) => v + m.off.getComponent(n)), quat: [...(m.quat || m.p.quat)] } : { ...M.endOf(entry(id, k)) }
}
const drafted = () => (S.doc.steps[ui.step]?.parts || []).filter(x => ui.draft.ids.includes(x.id))
const draftMoved = () => drafted().some(x => Math.hypot(...x.start) > 0.01 || (x.quat && new THREE.Quaternion(...x.quat).angleTo(new THREE.Quaternion(...M.endOf(x).quat)) > 0.001))
function saveMove() {
  const xs = drafted(), added = ui.draft.into != null && !ui.draft.extra
  if (!xs.length) return toast('Check what moves first.')
  if (!draftMoved()) return toast('Drag the start spot or the end spot first, so there’s a move to save.')
  const follows = x => {      // starts exactly where an earlier move left it
    const was = M.standing(M.part(x.id), ui.step), end = M.endOf(x)
    return S.doc.steps.slice(0, ui.step).some(o => o.parts.some(y => y.id === x.id)) && was.pos.every((v, i) => Math.abs(v - end.pos[i] - x.start[i]) < 0.01) && Q4(was.quat).angleTo(Q4(x.quat || end.quat)) < 0.001
  }
  const mv = M.uid(); for (const x of xs) x.mv = mv      // what was set together also moves together in the animation
  if (xs.every(follows)) for (const o of xs) { delete o.start; delete o.quat }      // keep following wherever it was left
  past.length = ui.draft.depth; pushUndo(ui.draft.json); ui.draft = null; M.settle(); changed(); render(); toast(added ? `Added to step ${ui.step + 1}.` : `Saved as step ${ui.step + 1}.`)
}
function cancelDraft() { const d = ui.draft; ui.draft = null; past.length = d.depth; S.doc = JSON.parse(d.json); Object.assign(ui, { step: Math.min(d.back, Math.max(0, S.doc.steps.length - 1)), mv: null, mvStep: null, t: 1 }); render() }
function leaveDraft() { if (ui.draft) draftMoved() ? saveMove() : cancelDraft() }
const spotBtn = (t, spot) => btn(t, () => { ui.mv = { id: ui.draft.ids[0], spot }; render() }, { className: ui.mv?.spot === spot ? 'on' : '', disabled: !ui.draft.ids.length })
function draftTools(T, ban) {
  const none = !ui.draft.ids.length, mode = (t, m) => btn(t, () => { ui.gizmo = m; render() }, { className: ui.gizmo === m ? 'on' : '', disabled: none })
  T.append(spotBtn('1. Start spot', 'start'), spotBtn('2. End spot', 'end'), h('span', { style: 'width:14px' }), mode('Move', 'translate'), mode('Turn', 'rotate'), h('span', { style: 'width:14px' }), ...hideBtn(), btn('Cancel', cancelDraft), btn('Save move', saveMove, { className: 'go', disabled: none }))
  ban(none ? (ui.draft.into != null ? `Check the objects to move in step ${ui.step + 1}, or click one here.` : 'Check the objects that move, or click one here.') : ui.mv?.spot === 'end' ? 'Drag the part to where it ends up. The arrow points here, and the blue shape isn’t printed.' : 'Drag the part to where it starts. Then choose End spot, or save if the end is already right.')
}
function draftPanel(R) {
  const s = S.doc.steps[ui.step], d = ui.draft, x = drafted()[0], busyIds = d.into == null ? [] : S.doc.steps[d.into].parts.map(o => o.id).filter(id => d.extra || !d.ids.includes(id))
  R.append(h('h2', {}, d.into == null ? 'New move' : d.extra ? `New step ${ui.step + 1}` : `Add a move to step ${ui.step + 1}`), d.extra ? h('p', { className: 'soft' }, `Something you checked already moves in step ${d.into + 1}, so this move gets its own step right after.`) : '', h('p', { className: 'soft', style: 'margin-bottom:6px' }, 'Check everything that moves. Checked objects move together.'), partList(d.ids, (ids, on) => setDraft(on ? [...d.ids, ...ids] : d.ids.filter(id => !ids.includes(id))), u => u.ids.some(id => busyIds.includes(id)) ? 'Again, as the next step' : ''))
  if (!x) return showList(R, M.stepState(ui.step))
  showList(R, M.stepState(ui.step))
  R.append(h('label', { className: 'f' }, h('span', {}, 'Instruction'), field(h('textarea', { value: s.note ?? '', placeholder: 'Leave empty for automatic text' }), v => { S.doc.steps[ui.step].note = v || null })),
    h('div', { className: 'row' }, btn('Save move', saveMove, { className: 'go' }), btn('Cancel', cancelDraft)), h('p', { className: 'soft', style: 'margin-top:10px' }, 'You can add tips and hardware to the step after saving.'))
}

// ---------- timeline: every move that happens. One row per moving part, one column per step
const NAME = 168; let COL = 120      // a step's column: never narrower than this, wider when there is room
/** The columns share out the full width of the timeline. */
function fitTime() {
  const g = $('time').querySelector('.grid'), n = stepCount(); if (ui.tab !== 'steps' || !g || !g.clientWidth || !n) return
  COL = Math.max(120, (g.clientWidth - NAME) / n); $('time').style.setProperty('--col', COL + 'px'); playhead()
}
new ResizeObserver(fitTime).observe($('time'))
function playhead() { const e = $('head'); if (e) e.style.left = NAME + (ui.step - M.stepsOf(ui.sec)[0] + (1 - ui.t)) * COL + 'px'; const o = $('count'); if (o) o.textContent = `Step ${ui.step + 1} of ${S.doc.steps.length}` }
function renderTime() {
  const T = $('time'), old = T.querySelector('.grid'), sx = old?.scrollLeft || 0, sy = old?.scrollTop || 0
  T.replaceChildren(); if (T.hidden) return
  if (filming()) return renderReel(T, sx)
  const [o, n] = M.stepsOf(ui.sec), steps = S.doc.steps.slice(o, o + n), ks = M.kinds(), bases = steps.map((_, i) => M.stepState(o + i).base.map(p => p.id))      // the open section's steps; o is the first one's place in the guide
  const seek = e => { const g = T.querySelector('.grid'), v = Math.max(0, Math.min(n - 0.001, (e.clientX - g.getBoundingClientRect().left + g.scrollLeft - NAME) / COL)), i = o + Math.floor(v); ui.playing++; ui.t = Math.min(0.999, 1 - (v % 1)); if (i !== ui.step) { ui.step = i; ui.tool = null; render() } else { placeGizmo(); playhead(); draw() } }
  const nums = h('div', { className: 'line nums', style: `width:calc(${NAME}px + ${n} * var(--col))`,
    onpointerdown: e => { if (e.clientX < T.getBoundingClientRect().left + NAME) return; const up = () => { removeEventListener('pointermove', seek); removeEventListener('pointerup', up) }; addEventListener('pointermove', seek); addEventListener('pointerup', up); seek(e) }
  }, h('div', { className: 'name' }, 'Part'), steps.map((_, i) => h('div', { className: 'cell' + (o + i === ui.step ? ' now' : '') }, `Step ${o + i + 1}`)), h('i', { id: 'head' }))
  const first = u => steps.findIndex(s => s.parts.some(x => u.ids.includes(x.id)))
  const rows = M.units(M.partsIn(ui.sec).map(p => p.id), ui.sec).filter(u => first(u) >= 0).sort((a, b) => first(a) - first(b)).map(u => {
    const name = M.unitName(u), on = u.ids.includes(ui.mv?.id)
    const row = h('div', { className: 'line' + (on ? ' sel' : ''), style: `width:calc(${NAME}px + ${n} * var(--col))` },
      h('div', { className: 'name', title: name }, !u.group && h('i', { className: 'badge', style: 'font-style:normal' }, M.kindOf(ks, u.ids[0]).label), h('span', {}, name)), steps.map((_, i) => h('div', { className: 'cell' + (o + i === ui.step ? ' now' : '') })),
      h('div', { className: 'stay', style: `left:calc(${NAME}px + ${first(u) + 0.5} * var(--col));width:calc(${n - first(u) - 0.5} * var(--col))` }))
    steps.forEach((s, at) => {
      const ids = u.ids.filter(id => entry(id, o + at)); if (!ids.length) return
      const p = M.part(ids[0])
      const chip = h('button', { className: 'chip' + (on && o + at === ui.step ? ' on' : ''), style: `left:calc(${NAME + 3}px + ${at} * var(--col));width:calc(var(--col) - 6px)`, title: (bases[at].includes(p.id) ? 'The starting part' : 'Moves from start to end') + '. Drag to another step', 'aria-label': `${name}, in step ${o + at + 1}` }, h('img', { src: unitThumb(u), alt: '', draggable: false }), h('span', {}, name))
      if (u.group) chip.classList.add('set')
      let x0 = null, dx = 0
      chip.onpointerdown = e => { x0 = e.clientX; dx = 0; chip.setPointerCapture(e.pointerId) }
      chip.onpointermove = e => { if (x0 != null) { dx = e.clientX - x0; chip.style.transform = `translateX(${dx}px)` } }
      chip.onpointercancel = () => { x0 = null; chip.style.transform = '' }
      chip.onpointerup = () => { x0 = null; const to = Math.max(0, Math.min(n, at + Math.round(dx / COL))); chip.style.transform = ''; to !== at ? shift(ids, o + at, o + to) : focusPart(p.id, o + at) }
      chip.onclick = e => { if (e.detail === 0) focusPart(p.id, o + at) }      // keyboard
      row.append(chip)
    })
    return row
  })
  T.append(h('div', { className: 'transport' }, h('b', {}, 'Timeline'), h('div', { className: 'keys' }, key('Previous step (←)', 'M3 2h2v12H3zM14 2v12L6 8z', () => go(-1)), key(ui.run === ui.playing ? 'Stop (Space)' : 'Play this step (Space)', ui.run === ui.playing ? 'M3 3h10v10H3z' : 'M3 1.5v13L14 8z', toggle), key('Next step (→)', 'M11 2h2v12h-2zM2 2v12l8-6z', () => go(1)), h('output', { id: 'count' })), h('div', { className: 'row' }, btn('Play all', () => play(true), { className: 'mini' }), btn('New move', newMove, { className: 'mini' }))), h('div', { className: 'grid' }, nums, rows))
  const g = T.querySelector('.grid'); fitTime(); g.scrollLeft = sx; g.scrollTop = sy; playhead()
}
function focusPart(id, i) { ui.playing++; ui.step = i; ui.t = 1; ui.tool = null; ui.mvStep = S.doc.steps[i].id; ui.mv = startSpot(id, i); render() }
function shift(ids, a, b) {
  if (S.doc.steps[b]?.sec === S.doc.steps[a].sec && ids.some(id => entry(id, b))) return toast('That part already moves in that step.')
  ui.playing++; ui.t = 1; edit(() => { const i = M.shiftMove(ids, a, b); ui.step = i; ui.tool = null; ui.mvStep = null })
}
const key = (title, d, onclick) => { const b = btn('', onclick, { title, 'aria-label': title }); b.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`; return b }
const go = n => { const i = ui.step + n; if (i < 0 || i >= S.doc.steps.length) return; ui.playing++; ui.step = i; ui.t = 1; ui.tool = null; render() }
const toggle = () => { if (ui.run === ui.playing) { ui.playing++; ui.t = 1; render() } else play(false) }
function play(all) {
  const my = ui.run = ++ui.playing, last = all ? S.doc.steps.length - 1 : ui.step
  const run = i => {
    if (ui.playing !== my) return
    ui.step = i; ui.t = 0.9999; ui.tool = null; render(); const t0 = performance.now() + 350
    const f = now => {
      if (ui.playing !== my || ui.tab !== 'steps') return
      const x = Math.max(0, Math.min(1, (now - t0) / 1200)); ui.t = Math.min(0.9999, 1 - (x < 0.5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2)); drawNow(); playhead()
      if (x < 1) requestAnimationFrame(f); else setTimeout(() => { if (ui.playing !== my) return; if (i < last) run(i + 1); else { ui.playing++; ui.t = 1; render() } }, all && i < last ? 250 : 700)
    }
    requestAnimationFrame(f)
  }
  run(all ? 0 : ui.step)
}

// ---------- animation: the steps played as one film
const reel = () => {
  if (!ui.reel) {      // after a change, stay in the same place of the same step
    ui.reel = Film.plan(); const g = ui.at && ui.reel.segs.find(g => g.key === ui.at.key); ui.ft = g ? g.t0 + Math.min(ui.at.u, g.dur - 0.001) : Math.min(ui.ft, ui.reel.total)
  }
  return ui.reel
}
const filming = () => ui.tab === 'film' && Film.told().length > 0, nowSeg = () => Film.segAt(reel(), ui.ft)
const running = () => ui.run === ui.playing, clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
/** Fits the film's frame into the viewer and draws the moment under the playhead. */
function drawReel() {
  const r = reel(), W = $('stage').clientWidth - 28, H = $('stage').clientHeight - 42 - 28; if (W < 10 || H < 10) return
  const k = Math.min(W / r.w, H / r.h), w = Math.round(r.w * k), hh = Math.round(r.h * k), dpr = devicePixelRatio || 1
  for (const c of [canvas, over]) Object.assign(c.style, { width: w + 'px', height: hh + 'px', left: 14 + (W - w) / 2 + 'px', top: 14 + (H - hh) / 2 + 'px' })
  over.width = Math.round(w * dpr); over.height = Math.round(hh * dpr); V.drawFilm(Film.frameAt(r, ui.ft), over.getContext('2d'), over.width, over.height)
}
function seek(t) {
  const r = reel(); ui.ft = Math.max(0, Math.min(r.total - 0.001, t)); const g = nowSeg(); ui.at = { key: g.key, u: ui.ft - g.t0 }
  if (g.key !== ui.shown) { ui.step = g.i; sync(); renderSide(); marks() }
  reelHead(); draw()
}
const marks = () => { for (const e of $('time').querySelectorAll('.clip')) { const on = e.dataset.seg === nowSeg().key; e.classList.toggle('on', on); if (on) { const g = e.closest('.grid'), a = e.offsetLeft, b = a + e.offsetWidth; if (a < g.scrollLeft) g.scrollLeft = a - 8; else if (b > g.scrollLeft + g.clientWidth) g.scrollLeft = Math.min(a - 8, b - g.clientWidth + 8) } } }
function reelHead() { const r = reel(); if ($('head')) $('head').style.left = ui.ft / r.total * 100 + '%'; if ($('count')) $('count').textContent = `${clock(ui.ft)} / ${clock(r.total)}` }
const pause = () => { if (running()) { ui.playing++; renderTime() } }
function playReel(start) {
  const my = ui.run = ++ui.playing; if (start || ui.ft > reel().total - 0.05) seek(0)
  renderTime(); let last = performance.now()
  const f = now => {
    if (ui.playing !== my || !filming()) return
    const t = ui.ft + Math.min(0.25, Math.max(0, now - last) / 1000); last = now; seek(t); if (t >= reel().total) return pause()
    requestAnimationFrame(f)
  }
  requestAnimationFrame(f)
}
const toggleReel = () => running() ? pause() : playReel()
/** Goes to a clip, just after its parts have come in. */
const toSeg = g => { pause(); seek(g.t0 + (g.trans || 0.9)) }
const goSeg = n => { const r = reel(), g = r.segs[r.segs.indexOf(nowSeg()) + n]; if (g) toSeg(g) }
/** Turning the picture. It belongs to the animation only, so the pages stay as they are. */
function turnFilm(v) {
  pause(); const g = nowSeg(), step = g.kind !== 'end' && !Film.settings().still
  if (step) { const s = S.doc.steps[g.i]; s.film = { ...s.film, view: v } } else S.doc.film = { ...S.doc.film, view: v }
  const r = reel(), at = step ? r.segs.find(o => o.kind === 'step' && o.i === g.i) : g
  Film.aim(r); if (at.trans && (at !== g || ui.ft < at.t0 + at.trans || at.kind === 'end')) seek(at.t0 + at.trans); else draw()
}
const slider = (label, value, min, max, set) => { const o = h('output', {}, value.toFixed(1) + ' s'); return h('label', { className: 'f' }, h('span', {}, label, o), field(h('input', { type: 'range', min, max, step: 0.1, value }), v => { o.textContent = (+v).toFixed(1) + ' s'; set(+v) }, () => { renderTime(); draw() })) }
function filmSetup(L) {
  const f = Film.settings(), set = o => { S.doc.film = { ...S.doc.film, ...o } }
  L.append(h('h2', {}, 'Video'), choose('Shape', f.shape, Object.entries(Film.SHAPES).map(([k, [t]]) => [k, t]), v => set({ shape: v })), choose('Background', f.dark ? 'dark' : 'white', [['white', 'White'], ['dark', 'Dark']], v => set({ dark: v === 'dark' })),
    choose('Colours', S.doc.look, [['real', 'Your part colours'], ['highlight', 'Highlight new parts'], ['line', 'Line drawing']], v => { S.doc.look = v }),
    slider('Time for each move', f.secs, 0.4, 6, v => set({ secs: v })),
    check('Show instructions', f.captions, v => set({ captions: v })), check(S.doc.sections.length ? 'Title and section names' : 'Title at the start', f.titles, v => set({ titles: v })), check('Turn the finished model at the end', f.spin, v => set({ spin: v })), check('Keep the camera still', f.still, v => set({ still: v })),
    h('p', { className: 'soft', style: 'margin-top:12px' }, 'Every part moves from its start spot to its end spot. Change the spots in Steps and the animation follows.'))
}
function filmPanel(R) {
  if (!filming()) return R.append(h('h2', {}, 'No steps yet'), h('p', {}, 'The animation is made from your steps.'))
  const g = nowSeg(), i = g.i, s = S.doc.steps[i], cur = () => S.doc.steps[i], f = s.film || {}, set = o => { cur().film = { ...cur().film, ...o } }; ui.shown = g.key
  if (g.kind === 'card') return R.append(h('h2', {}, g.key === 'title' ? 'Title' : 'Section name'), g.key === 'title' ? textField('Title', S.doc.title, v => { S.doc.title = v; $('title').value = v }, {}, draw) : textField('Name', M.section(s.sec).name, v => { M.section(s.sec).name = v }, {}, draw), g.key === 'title' ? textField('Made by', S.doc.by, v => { S.doc.by = v }, {}, draw) : '')
  if (g.kind === 'end') return R.append(h('h2', {}, 'Finished model'), h('p', {}, 'The end of the animation shows everything in place.'), Film.settings().view ? btn('Reset view', () => edit(() => { S.doc.film = { ...S.doc.film, view: null } }), { className: 'mini' }) : '')
  R.append(h('div', { className: 'row', style: 'margin-bottom:10px' }, h('h2', { className: 'grow', style: 'margin:0' }, `Step ${i + 1}`), btn('Edit moves', () => setTab('steps'), { className: 'mini' })))
  if (g.moves.length > 1) R.append(h('h3', {}, 'Order of the moves'), ...g.moves.map((m, n) => h('div', { className: 'order' }, !f.together && h('b', {}, String(n + 1)), h('span', {}, M.soft(m.names.join(', '))), !f.together && n > 0 && btn('Earlier', () => edit(() => { const o = g.moves.map(m => m.ids[0]); [o[n - 1], o[n]] = [o[n], o[n - 1]]; set({ order: o }) }), { className: 'mini' }))), h('div', { style: 'height:6px' }), check('All at the same time', !!f.together, v => set({ together: v })))
  if (g.moves.length) R.append(h('h3', {}, 'Speed'), slider('Time for each move in this step', g.moves[0].secs, 0.4, 6, v => set({ secs: v })))
  R.append(slider('Wait after this step', f.pause || 0, 0, 6, v => set({ pause: v })), btn('Use the usual timing', () => edit(() => set({ secs: 0, pause: 0 })), { className: 'mini' }),
    h('h3', {}, 'Instruction'), field(h('textarea', { value: g.text.note, 'aria-label': 'Instruction' }), v => { cur().note = v }, draw), h('p', { className: 'soft', style: 'margin-top:6px' }, 'The same text is used in the PDF.'),
    f.view && !Film.settings().still ? btn('Reset view', () => edit(() => set({ view: null })), { className: 'mini', title: 'Back to the view of the picture in the PDF' }) : '')
}
function renderReel(T, sx) {
  const r = reel(), pc = t => t / r.total * 100 + '%', every = [1, 2, 5, 10, 20, 30, 60, 120, 300].find(n => r.total / n <= 24) || 600
  const go = e => { const b = T.querySelector('.film').getBoundingClientRect(); seek((e.clientX - b.left) / b.width * r.total) }
  const ruler = h('div', { className: 'ruler', onpointerdown: e => { pause(); const el = $('time').querySelector('.ruler'); el.onpointermove = go; el.onpointerup = el.onpointercancel = () => { el.onpointermove = null }; el.setPointerCapture(e.pointerId); go(e) } }, Array.from({ length: Math.ceil(r.total / every) }, (_, n) => h('span', { style: `left:${pc(n * every)}` }, clock(n * every))))
  const small = Math.round(52 * r.w / r.h), clip = g => h('button', { className: 'clip' + (g.kind === 'card' ? ' card' : '') + (g.key === nowSeg().key ? ' on' : ''), 'data-seg': g.key, style: `left:${pc(g.t0)};width:calc(${pc(g.dur)} - 2px)`, title: g.kind === 'step' ? `Step ${g.i + 1}` : g.kind === 'end' ? 'Finished model' : g.title, onclick: () => toSeg(g) }, g.kind === 'step' && h('b', {}, String(g.i + 1)), g.kind !== 'card' && h('img', { src: g.pic ||= V.filmThumb({ ...Film.frameAt(r, g.t0 + g.trans), text: null }, small * 2, 104), alt: '', draggable: false, style: `width:${small}px` }), g.kind !== 'step' && h('span', {}, g.kind === 'end' ? 'Finished' : g.title))
  const bars = r.segs.flatMap(g => (S.doc.steps[g.i].film?.together && g.moves?.length ? [{ ...g.moves[0], names: g.moves.flatMap(m => m.names) }] : g.moves || []).map(m => h('div', { className: 'bar', title: m.names.join(', '), style: `left:${pc(g.t0 + m.at)};width:${pc(m.secs)}` }, m.names.join(', '))))
  T.append(h('div', { className: 'transport' }, h('b', {}, 'Animation'), h('div', { className: 'keys' }, key('Previous (←)', 'M3 2h2v12H3zM14 2v12L6 8z', () => goSeg(-1)), key(running() ? 'Pause (Space)' : 'Play (Space)', running() ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M3 1.5v13L14 8z', toggleReel), key('Next (→)', 'M11 2h2v12h-2zM2 2v12l8-6z', () => goSeg(1)), h('output', { id: 'count' })), h('div', { className: 'row' }, btn('Play from start', () => playReel(true), { className: 'mini' }))),
    h('div', { className: 'grid reel' }, h('div', { className: 'film', style: `width:max(100%, ${Math.round(r.total * 20)}px)` }, ruler, r.segs.map(clip), bars, h('i', { id: 'head' }))))
  T.querySelector('.grid').scrollLeft = sx; reelHead()
}
async function exportVideo() {
  document.activeElement?.blur?.(); leaveDraft(); if (!S.doc.parts.length) return
  if (!Film.told().length) { toast('Save at least one move first, then export.'); return setTab('steps') }
  if (!Film.canMake()) return toast('Making videos needs a newer version of macOS. Install the latest update and try again.', 7000)
  ui.playing++; ui.halt = false; render()
  await busy('Making your video…', async () => {
    $('halt').hidden = false
    try {
      const u8 = await Film.makeVideo(x => { say(`Making your video… ${Math.round(x * 100)}%`); return !ui.halt }); $('halt').hidden = true
      if (!u8) return toast('Video cancelled.')
      say('Saving…'); if (await saveFile(fileName() + '.mp4', u8, 'video/mp4')) toast('Video saved.')
    } finally { $('halt').hidden = true }
  })
  draw()
}

// ---------- the guide's own pages: words and images
const onPaper = () => ui.tab === 'words' || ui.tab === 'pages'      // the paper preview takes the viewer's place
const ownPage = id => S.doc.pages.find(p => p.id === id)
const printed = () => S.doc.steps.map((s, i) => ({ s, i })).filter(o => o.s.parts.length || o.s.note || o.s.hardware.length)
const places = () => [['cover', 'After the cover'], ['start', 'Before step 1'], ...S.doc.sections.map(s => [s.id, `After the start of ${s.name || 'a section'}`]), ...printed().map(({ s, i }) => [s.id, `After step ${i + 1}`]), ['end', 'At the end']]

// Words and pictures: the real pages are the workspace. Words are typed straight onto them; extra words and pictures are dragged around.
const paper = () => $('pages').querySelector('iframe')?.contentDocument, itemOf = id => S.doc.items.find(x => x.id === id), elOf = id => paper()?.querySelector(`[data-item="${id}"]`)
const layers = () => [...(paper()?.querySelectorAll('.layer') || [])], layerOf = on => layers().find(l => l.dataset.on === on)
const picked = () => ui.pick?.kind === 'item' && itemOf(ui.pick.id)
function toSheet(on) {
  const f = $('pages').querySelector('iframe'), e = layerOf(on)?.closest('.page'); if (!e) return
  const was = $('pages').scrollTop; $('pages').scrollTop = e.offsetTop * f.getBoundingClientRect().width / f.offsetWidth
  ui.goto = $('pages').scrollTop === was ? null : $('pages').scrollTop
}
const firstOn = sheet => sheet?.querySelector('.layer').dataset.on
/** The sheet that takes up most of the screen. */
function inView() {
  const f = $('pages').querySelector('iframe'), sheets = [...(paper()?.querySelectorAll('.page') || [])]; if (!sheets.length) return null
  const k = f.getBoundingClientRect().width / f.offsetWidth, top = $('pages').getBoundingClientRect().top - f.getBoundingClientRect().top, end = top + $('pages').clientHeight
  const shown = s => Math.min(end, (s.offsetTop + s.offsetHeight) * k) - Math.max(top, s.offsetTop * k)
  return firstOn(sheets.reduce((a, b) => shown(b) > shown(a) + 1 ? b : a))
}
/** The page list follows along while scrolling. */
let follow = 0
$('pages').addEventListener('scroll', () => {
  if (ui.tab !== 'words' || follow) return
  follow = requestAnimationFrame(() => {
    follow = 0; if (ui.tab !== 'words') return
    if (ui.goto != null) { const same = Math.abs($('pages').scrollTop - ui.goto) < 2; ui.goto = null; if (same) return }      // got here by clicking the list
    const on = inView(); if (!on) return
    if (firstOn(layerOf(ui.on)?.closest('.page')) !== on) ui.on = null      // new things go on the page in view
    for (const b of $('left').querySelectorAll('[data-sheet]')) { const yes = b.dataset.sheet === on; if (yes && !b.classList.contains('on')) b.scrollIntoView({ block: 'nearest' }); b.classList.toggle('on', yes) }
  })
})
/** Where new things go: the area last clicked, or else the one in the middle of the screen. */
function target() {
  const f = $('pages').querySelector('iframe'), k = f.getBoundingClientRect().width / f.offsetWidth, box = $('pages').getBoundingClientRect(), mid = (box.top + box.height / 2 - f.getBoundingClientRect().top) / k
  const seen = l => { const r = l.closest('.page').getBoundingClientRect(); return r.bottom > (box.top - f.getBoundingClientRect().top) / k && r.top < (box.bottom - f.getBoundingClientRect().top) / k }
  const at = ui.on && layerOf(ui.on); if (at && seen(at)) return at
  const far = l => { const r = l.getBoundingClientRect(); return Math.max(r.top - mid, mid - r.bottom, 0) }
  return layers().sort((a, b) => far(a) - far(b))[0]
}
/** Shows the outline and handle on what is selected. */
function mark() {
  const d = paper(); if (!d) return
  d.querySelectorAll('.size').forEach(e => e.remove()); d.querySelectorAll('.sel').forEach(e => e.classList.remove('sel'))
  const e = picked() && elOf(ui.pick.id); if (e) { e.classList.add('sel'); const s = d.createElement('i'); s.className = 'size'; e.append(s) }
}
function choosePick(pick) { ui.pick = pick; mark(); renderLeft(); renderSide(); checkFit($('pages').querySelector('iframe')) }
function drawItems() { for (const l of layers()) l.innerHTML = itemsHTML(l.dataset.on, 'edit'); mark(); checkFit($('pages').querySelector('iframe')) }
const itemEdit = fn => { const was = snapNow(); fn(); pushUndo(was); changed(); drawItems(); renderLeft(); renderSide(); checkFit($('pages').querySelector('iframe')) }
function typeIn(id) {
  const t = elOf(id)?.querySelector('.tx'); if (!t) return
  $('pages').querySelector('iframe').contentWindow.focus(); t.contentEditable = 'plaintext-only'; t.focus(); const s = paper().getSelection(); s.selectAllChildren(t); s.collapseToEnd()
}
function addText() {
  const l = target(); if (!l) return
  const n = S.doc.items.filter(x => x.on === l.dataset.on).length, x = M.newText(l.dataset.on, 0.25, 0.35 + n % 5 * 0.08, 0.5); ui.on = x.on
  ui.pick = { kind: 'item', id: x.id }; itemEdit(() => S.doc.items.push(x)); typeIn(x.id)
}
function placePics(got, l) {
  const on = l.dataset.on, w = l.offsetWidth, hh = l.offsetHeight; ui.on = on
  itemEdit(() => { got.forEach((g, i) => { const k = Math.min(0.5, 0.6 * hh / g.ratio / w); S.doc.items.push({ id: g.id, on, kind: 'image', img: g.img, ratio: g.ratio, w: k, x: Math.min(1 - k, 0.25 + i * 0.05), y: Math.min(1 - k * w * g.ratio / hh, 0.2 + i * 0.05) }) }); ui.pick = { kind: 'item', id: got.at(-1).id } })
}
/** A blank page after the one in view, with room for a heading and text. */
function addBlank(pics = []) {
  const at = ui.tab === 'words' && layers().length ? [...target().closest('.page').querySelectorAll('.layer')].at(-1).dataset.on : 'end'
  const p = M.newPage(at.startsWith('parts') ? 'start' : S.doc.pages.find(o => o.id === at)?.where || at.split(':')[0]); ui.on = ui.jump = p.id; ui.pick = { kind: 'page', id: p.id }; ui.tab = 'words'; ui.tool = null
  edit(() => {
    const k = S.doc.pages.findIndex(o => o.id === at); k < 0 ? S.doc.pages.unshift(p) : S.doc.pages.splice(k + 1, 0, p)
    if (!pics.length) S.doc.items.push(M.newText(p.id, 0.07, 0.055, 0.86, { size: 34, bold: true }), M.newText(p.id, 0.07, 0.12, 0.86, { size: 17 }))
    pics.forEach((g, i) => S.doc.items.push({ id: g.id, on: p.id, kind: 'image', img: g.img, ratio: g.ratio, w: Math.min(0.5, 0.35 / g.ratio), x: 0.07 + i % 5 * 0.05, y: 0.06 + i % 5 * 0.12 }))
  })
}
const removePick = () => { const x = picked(); if (x) { ui.pick = null; itemEdit(() => { S.doc.items = S.doc.items.filter(o => o.id !== x.id) }) } }
/** What typing on the page changes. */
function setWords(key, v) {
  const [k, id] = key.split(':'), s = id && S.doc.steps.find(s => s.id === id)
  if (k === 'title') { S.doc.title = v; $('title').value = v; document.title = v || 'Assembly Guide'; paper().querySelectorAll('.num span:first-child').forEach(e => { e.textContent = v || 'Assembly guide' }) }
  else if (k === 'intro' || k === 'by') S.doc[k] = v
  else if (k === 'item') itemOf(id).text = v
  else if (k === 'section') M.section(id).name = v
  else if (s) s[k] = v
}
const keyOf = e => { const t = e.target.closest?.('[data-edit]'), i = e.target.closest?.('.tx'); return t ? t.dataset.edit : i ? 'item:' + i.parentNode.dataset.item : null }
function wire(f) {
  const d = f.contentDocument; let drag = null
  d.addEventListener('focusin', e => { const key = keyOf(e); if (!key) return; pending = snapNow(); const [k, id] = key.split(':'); ui.on = e.target.closest('.layer')?.dataset.on || id || 'cover'; choosePick(k === 'item' ? { kind: 'item', id } : { kind: 'text', key }) })
  d.addEventListener('focusout', e => { if (e.target.classList?.contains('tx')) { e.target.contentEditable = 'false'; renderLeft() } })
  d.addEventListener('input', e => {
    const key = keyOf(e); if (!key) return
    const v = e.target.innerText.replace(/\n$/, ''); if (!v.trim()) e.target.textContent = ''
    if (pending) { pushUndo(pending); pending = null } setWords(key, v.trim() ? v : ''); changed(); $('undo').disabled = false; checkFit(f)
  })
  d.addEventListener('pointerdown', e => {
    if (e.button) return
    const it = e.target.closest('.it'), x = it && itemOf(it.dataset.item)
    if (!x) {
      if (e.target.closest('[data-edit]')) return
      d.activeElement?.blur(); const s = e.target.closest('.page'); if (!s) return
      ui.on = nearest(s, e.clientX, e.clientY).dataset.on; return choosePick(ownPage(ui.on) ? { kind: 'page', id: ui.on } : null)
    }
    const size = !!e.target.closest('.size'); if (!size && it.contains(d.activeElement)) return      // typing in it
    e.preventDefault(); f.contentWindow.focus(); d.activeElement?.blur(); it.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, it, item: x, from: { ...x }, was: snapNow(), size, moved: false }
    ui.on = x.on; if (picked() !== x) choosePick({ kind: 'item', id: x.id })
  })
  d.addEventListener('pointermove', e => {
    if (!drag) return
    const { it, item: x, from } = drag, l = it.parentNode, dx = e.clientX - drag.x, dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true; d.body.classList.add('moving'); it.closest('.page').classList.add('top')
    if (drag.size) x.w = Math.max(24, Math.min(d.body.clientWidth - l.offsetLeft - from.x * l.offsetWidth, from.w * l.offsetWidth + dx)) / l.offsetWidth
    else { x.x = from.x + dx / l.offsetWidth; x.y = from.y + dy / l.offsetHeight }
    it.style.left = x.x * 100 + '%'; it.style.top = x.y * 100 + '%'; it.style.width = x.w * 100 + '%'
  })
  const done = e => {
    if (!drag) return
    const g = drag; drag = null; d.body.classList.remove('moving'); d.querySelectorAll('.top').forEach(s => s.classList.remove('top'))
    if (!g.moved) { if (e.type === 'pointerup' && g.item.kind === 'text' && !g.size) typeIn(g.item.id); return }
    if (e.type === 'pointercancel') { Object.assign(g.item, g.from); return drawItems() }
    if (!g.size) settleItem(g.it, g.item)
    ui.on = g.item.on; pushUndo(g.was); changed(); drawItems(); renderLeft(); renderSide(); checkFit(f)
  }
  d.addEventListener('pointerup', done); d.addEventListener('pointercancel', done)
  d.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !native) return shortcuts(e)
    const typing = keyOf({ target: d.activeElement })
    if (e.key === 'Escape') { d.activeElement?.blur(); if (!typing) choosePick(null) }
    if ((e.key === 'Backspace' || e.key === 'Delete') && !typing && picked()) { e.preventDefault(); removePick() }
  })
}
/** The area of a sheet at a point: with several steps on a sheet, the step it is over. */
function nearest(sheet, x, y) {
  const far = l => { const r = l.getBoundingClientRect(); return Math.hypot(Math.max(r.left - x, x - r.right, 0), Math.max(r.top - y, y - r.bottom, 0)) }
  return [...sheet.querySelectorAll('.layer')].sort((a, b) => far(a) - far(b))[0]
}
/** After a drag: belongs to whatever sheet or step it was dropped on, and stays on the paper. */
function settleItem(el, x) {
  const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, off = s => { const q = s.getBoundingClientRect(); return Math.max(q.top - cy, cy - q.bottom, 0) }
  const sheet = [...paper().querySelectorAll('.page')].sort((a, b) => off(a) - off(b))[0], s = sheet.getBoundingClientRect(), q = nearest(sheet, cx, cy), l = q.getBoundingClientRect(), w = Math.min(r.width, s.width)
  const px = Math.max(s.left, Math.min(s.right - w, r.left)), py = Math.max(s.top, Math.min(Math.max(s.top, s.bottom - r.height), r.top))
  x.on = q.dataset.on; x.x = (px - l.left) / l.width; x.y = (py - l.top) / l.height; x.w = w / l.width
}
const isPic = f => /^image\//.test(f.type) || /\.(jpe?g|png|gif|webp|heic|svg)$/i.test(f.name)
async function readPic(f) {      // big photos are brought down to what a printed page can show
  const i = new Image(), url = URL.createObjectURL(f); i.src = url
  try {
    await i.decode(); if (!i.width || !i.height) throw 0
    const k = Math.min(1, 2000 / Math.max(i.width, i.height)), w = Math.max(1, Math.round(i.width * k)), hh = Math.max(1, Math.round(i.height * k)), c = h('canvas', { width: w, height: hh }), x = c.getContext('2d', { willReadFrequently: true })
    x.drawImage(i, 0, 0, w, hh); const d = x.getImageData(0, 0, w, hh).data; let clear = false; for (let n = 3; n < d.length; n += 4) if (d[n] < 250) { clear = true; break }
    const name = M.uid() + (clear ? '.png' : '.jpg'); M.images.set(name, clear ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9)); return { id: M.uid(), img: name, ratio: hh / w }
  } finally { URL.revokeObjectURL(url) }
}
async function addImages(files, at) {
  if (!S.doc.parts.length) return toast('Add your 3D parts first. Then pictures can go on the pages.')
  leaveDraft()
  await busy('Adding images…', async () => {
    const got = [], bad = []; for (const f of files) try { got.push(await readPic(f)) } catch { bad.push(f.name) }
    if (bad.length) toast(`Couldn’t read ${bad.join(', ')}. Try a JPG or PNG.`, 7000)
    if (!got.length) return
    ui.tab === 'words' && layers().length ? placePics(got, at || target()) : addBlank(got)
  })
}
const SIZES_T = [[0.7, 'Small'], [1, 'Normal'], [1.25, 'Large'], [1.6, 'Extra large']], SIDES = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]
function wordsPanel(R) {
  const x = picked(), p = ui.pick?.kind === 'page' && ownPage(ui.pick.id), [key, id] = ui.pick?.kind === 'text' ? ui.pick.key.split(':') : []
  const drop = (label, value, opts, set) => h('label', { className: 'f' }, h('span', {}, label), h('select', { onchange: e => set(e.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t))))
  const tick = (label, on, set) => h('label', { className: 'c' }, h('input', { type: 'checkbox', checked: on, onchange: e => set(e.target.checked) }), label)
  if (x) {
    const now = () => itemOf(x.id), live = () => { const e = elOf(x.id); if (e) { const n = now(); e.style.fontSize = n.size + 'px'; e.style.color = n.color; checkFit($('pages').querySelector('iframe')) } }
    if (x.kind === 'image') R.append(h('h2', {}, 'Picture'), h('img', { className: 'shot', src: M.images.get(x.img) || '', alt: '' }), h('p', { className: 'soft' }, 'Drag it anywhere, even onto another page. Drag the blue dot to resize.'))
    else R.append(h('h2', {}, 'Text'), h('label', { className: 'f' }, h('span', {}, 'Size'), field(h('input', { type: 'number', min: 8, max: 120, value: x.size }), v => { if (v >= 6 && v <= 200) now().size = +v }, live)),
      drop('Line up', x.align, SIDES, v => itemEdit(() => { now().align = v })), h('label', { className: 'f' }, h('span', {}, 'Colour'), field(h('input', { type: 'color', value: x.color }), v => { now().color = v }, live)), tick('Bold', x.bold, v => itemEdit(() => { now().bold = v })),
      h('p', { className: 'soft' }, 'Click the words to type. Drag them to move, or drag the blue dot to change the width.'))
    return R.append(btn('Delete', removePick))
  }
  if (key === 'title' || key === 'note') {
    const st = () => S.doc.styles[key] ||= {}, now = st(), s = id && S.doc.steps.find(s => s.id === id), set = fn => { const was = snapNow(); fn(st()); pushUndo(was); changed(); paint() }
    const paint = () => { paper().documentElement.style.cssText = styleVars(); checkFit($('pages').querySelector('iframe')) }
    R.append(h('h2', {}, key === 'title' ? 'Title' : 'Instruction'), h('p', { className: 'soft' }, key === 'title' ? 'Type on the page to change it.' : 'Type on the page to change it. The look below is shared by every step.'),
      drop('Size', now.size ?? 1, SIZES_T, v => set(o => { o.size = +v })), drop('Line up', now.align || 'left', SIDES, v => set(o => { o.align = v })), h('label', { className: 'f' }, h('span', {}, 'Colour'), field(h('input', { type: 'color', value: now.color || '#1a1a1a' }), v => { st().color = v }, paint)), tick('Bold', key === 'title' ? now.bold !== false : !!now.bold, v => set(o => { o.bold = v })))
    if (s) R.append(h('div', { className: 'row wrap' }, !s.tip && btn('Add a tip', () => { const n = paper().querySelector(`[data-edit="note:${id}"]`), t = paper().createElement('p'); t.className = 'tip'; t.contentEditable = 'plaintext-only'; t.dataset.edit = 'tip:' + id; t.dataset.ph = 'Type a tip'; n.after(t); $('pages').querySelector('iframe').contentWindow.focus(); t.focus() }), s.note != null && btn('Use automatic text', () => { ui.jump = id; edit(() => { S.doc.steps.find(s => s.id === id).note = null }) })))
    return
  }
  if (p) return R.append(h('h2', {}, 'Blank page'), choose('Where it goes', places().some(([v]) => v === p.where) ? p.where : 'end', places(), v => { ownPage(p.id).where = v; ui.jump = p.id }),
    h('div', { className: 'row wrap' }, btn('Add text', addText), btn('Add picture', () => $('picfile').click()), btn('Delete page', () => { ui.pick = null; edit(() => { S.doc.pages = S.doc.pages.filter(o => o.id !== p.id); S.doc.items = S.doc.items.filter(o => o.on !== p.id) }) })))
  R.append(h('h2', {}, key ? { intro: 'Introduction', by: 'Made by', tip: 'Tip', section: 'Section name' }[key] : 'Words & pictures'), h('p', {}, key ? 'Type on the page to change it. Clear it to leave it out.' : 'Click the title or any instruction on the page and type.'))
  if (!key) R.append(h('p', {}, 'Use Add text and Add picture to put something extra on a page, then drag it where you want it. You can also drop pictures onto a page.'))
}

// ---------- pages
const EDIT = `*{-webkit-user-select:none;user-select:none}[contenteditable]:not([contenteditable=false]){-webkit-user-select:text;user-select:text;cursor:text}
h1{display:block!important;overflow:visible!important}[data-edit],.tx{border-radius:3px;min-height:1.3em;outline-offset:4px}footer b{min-width:90px}[data-edit]:hover,.it:hover{outline:1.5px dashed #3d7fd9}[data-edit]:focus,.it.sel{outline:2px solid #3d7fd9!important}.tx{outline:0!important}
[data-edit]:empty::before,.tx:empty::before{content:attr(data-ph);color:#8a8a8a}.it{cursor:move;touch-action:none;outline-offset:4px}.it img{pointer-events:none}.size{position:absolute;right:-11px;bottom:-11px;width:16px;height:16px;border-radius:50%;background:#3d7fd9;border:2px solid #fff;box-shadow:0 1px 4px #0006;cursor:nwse-resize}.te .size{cursor:ew-resize}
.page{overflow:clip!important}.moving .page{overflow:visible!important}.top{z-index:9}`
async function paginate() {
  const my = ++job, words = ui.tab === 'words'; clearTimeout(ui.pt)
  $('busy').hidden = false; say('Drawing pages…')
  try {
    const r = await build((n, of) => say(`Drawing step ${n} of ${of}…`), words ? 'edit' : 'view'); if (my !== job) return
    made = r
    const f = h('iframe', { title: 'Pages' }); f.srcdoc = r.html.replace('</style>', '.page{margin-bottom:22px}html,body{background:#1b1b1d!important}' + (words ? EDIT : '') + '</style>')
    f.style.width = r.w + 'px'; f.style.height = r.count * (r.h + 22) + 'px'
    $('pages').replaceChildren(h('div', { className: 'sheet' }, f)); fitPages(); if (words) renderLeft()
    f.onload = () => {
      if (words) { wire(f); mark(); if (ui.jump) { toSheet(ui.jump); ui.jump = null } renderLeft(); renderSide() }
      checkFit(f)
      const over = e => { if (hasFiles(e)) e.preventDefault() }; f.contentDocument.addEventListener('dragover', over)
      f.contentDocument.addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); depth = 0; document.body.classList.remove('drag'); const s = words && e.target.closest?.('.page'); if (s) { ui.on = nearest(s, e.clientX, e.clientY).dataset.on } openFiles(e.dataTransfer.files) } })
      window.pagesReady = my
    }
  } catch (e) { console.error(e); toast(e.message) } finally { if (my === job) $('busy').hidden = true }
}
function checkFit(f) {
  const doc = f.contentDocument, long = [...doc.querySelectorAll('article')].filter(a => a.scrollHeight > a.clientHeight + 2 || a.querySelector('.text').getBoundingClientRect().bottom > a.getBoundingClientRect().bottom + 2).map(a => a.dataset.step)
  const off = [...doc.querySelectorAll('.it')].filter(e => e.getBoundingClientRect().bottom > e.closest('.page').getBoundingClientRect().bottom + 2).map(e => [...doc.querySelectorAll('.page')].indexOf(e.closest('.page')) + 1), L = $('left')
  L.querySelectorAll('.warn').forEach(w => w.remove())
  if (off.length) L.prepend(h('div', { className: 'warn' }, `Something runs off the bottom of page ${[...new Set(off)].join(', ')}. Move it up or make it smaller.`))
  if (long.length) L.prepend(h('div', { className: 'warn' }, `The text is too long for the space in step ${long.join(', ')}. Shorten it or put fewer steps on each page.`))
}
function fitPages() {
  const s = $('pages').firstElementChild; if (!s || !made) return
  const P = $('pages'), was = s.offsetWidth, top = P.scrollTop, k = Math.max(0.1, (P.clientWidth - 32) / made.w); s.style.width = made.w * k + 'px'; s.style.height = made.count * (made.h + 22) * k + 'px'; s.firstElementChild.style.transform = `scale(${k})`
  if (was && s.isConnected && ui.fit === s) P.scrollTop = 22 + (top - 22) * made.w * k / was      // resizing keeps the same spot in view
  ui.fit = s
}
async function exportPDF() {
  document.activeElement?.blur?.(); leaveDraft()
  if (!S.doc.parts.length) return
  if (!S.doc.steps.some(s => s.parts.length)) { toast('Save at least one move first, then export.'); return setTab('steps') }
  await busy('Making your PDF…', async () => {
    const r = await build((n, of) => say(`Drawing step ${n} of ${of}…`), 'final'); say('Making your PDF…')
    if (native) { const ok = await native.postMessage({ op: 'pdf', html: r.html, count: r.count, w: r.w, h: r.h, name: fileName() + '.pdf' }); if (ok) toast('PDF saved.') }
    else { const f = h('iframe', { style: 'position:fixed;width:0;height:0;border:0' }); f.srcdoc = r.html; f.onload = () => f.contentWindow.print(); document.body.append(f) }
  })
  draw()
}

// ---------- panel sizes: dragged by the dividers and remembered on this Mac
const SIZES = 'panel-sizes', VIEWER = [340, 200]      // the viewer never gets smaller than this
let sizes = {}; try { sizes = JSON.parse(localStorage.getItem(SIZES)) || {} } catch {}
const usual = () => innerWidth <= 1080 ? { left: 210, right: 250 } : { left: 250, right: 290 }
function layout() {      // what was asked for, held to what fits in the window right now
  const A = $('app'), clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v))), d = usual(), room = A.clientWidth - VIEWER[0]
  const right = clamp(sizes.right ?? d.right, 210, Math.max(210, room - 180)), left = clamp(sizes.left ?? d.left, 180, Math.max(180, room - right))
  A.style.setProperty('--lw', left + 'px'); A.style.setProperty('--rw', right + 'px')
  $('time').classList.toggle('sized', sizes.time != null); $('time').style.height = sizes.time == null ? '' : clamp(sizes.time, 90, Math.max(90, A.clientHeight - VIEWER[1])) + 'px'
}
const keep = () => { try { localStorage.setItem(SIZES, JSON.stringify(sizes)) } catch {} }
for (const [id, k, panel, way] of [['sleft', 'left', 'left', 1], ['sright', 'right', 'right', -1], ['stime', 'time', 'time', -1]]) {
  const e = $(id), flat = k === 'time', now = () => { const r = $(panel).getBoundingClientRect(); return flat ? r.height : r.width }
  let from = null
  const set = v => { sizes[k] = v; layout(); sizes[k] = now() }
  e.onpointerdown = ev => { if (ev.button) return; ev.preventDefault(); from = { at: flat ? ev.clientY : ev.clientX, size: now() }; e.setPointerCapture(ev.pointerId); e.classList.add('drag') }
  e.onpointermove = ev => { if (from) { const moved = (flat ? ev.clientY : ev.clientX) - from.at; if (moved || sizes[k] != null) set(from.size + moved * way) } }
  e.onpointerup = e.onpointercancel = () => { from = null; e.classList.remove('drag'); keep() }
  e.ondblclick = () => { delete sizes[k]; layout(); keep() }
  e.onkeydown = ev => { const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[ev.key]; if (!n || flat !== /Up|Down/.test(ev.key)) return; ev.preventDefault(); ev.stopPropagation(); set(now() + n * 16 * way); keep() }
}
addEventListener('resize', layout); layout()

// ---------- wiring
function setTab(t) { if (t === 'film' && ui.tab !== t) { const s = S.doc.steps[ui.step]; ui.at = s && { key: 'step:' + s.id, u: 0.8 } }; ui.tab = t; ui.tool = null; ui.faces = []; ui.joined = null; ui.t = 1; ui.playing++; job++; render() }
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab))
field($('title'), v => { S.doc.title = v }, () => { if (onPaper()) { clearTimeout(ui.pt); ui.pt = setTimeout(paginate, 500) } })
$('gohome').onclick = goHome; $('archive').onclick = () => goPlace('archive'); $('homenew').onclick = newProject; $('undo').onclick = undo; $('redo').onclick = redo; $('save').onclick = save; $('pdf').onclick = exportPDF; $('video').onclick = exportVideo; $('halt').onclick = () => { ui.halt = true }
let asSec = false      // what the file window was opened for
$('open').onclick = $('choose').onclick = () => { asSec = false; $('file').click() }
$('file').onchange = e => { const f = [...e.target.files], as = asSec; asSec = false; e.target.value = ''; if (f.length) openFiles(f, as) }
$('file').addEventListener('cancel', () => { asSec = false })
$('logofile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return
  try { const i = new Image(); i.src = URL.createObjectURL(f); await i.decode(); const k = Math.min(1, 600 / Math.max(i.width, i.height)), c = h('canvas', { width: i.width * k, height: i.height * k }); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); edit(() => { S.doc.logo = c.toDataURL('image/png') }) } catch { toast("That picture couldn't be read.") }
}
$('picfile').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addImages(f) }
let depth = 0
const hasFiles = e => e.dataTransfer?.types.includes('Files')
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; document.body.classList.add('drag') } })
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('drag') } })
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault() })
addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); depth = 0; document.body.classList.remove('drag'); openFiles(e.dataTransfer.files) } })
function shortcuts(e) { const k = e.key.toLowerCase(); if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() } else if (k === 's') { e.preventDefault(); save() } else if (k === 'o') { e.preventDefault(); $('open').click() } }
addEventListener('keydown', e => {
  const cmd = e.metaKey || e.ctrlKey, typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)
  if (cmd && !native) shortcuts(e)
  if (cmd || typing) return
  if (e.key === 'Escape') { if (ui.draft) return cancelDraft(); ui.tool = null; ui.faces = []; ui.joined = null; ui.sel = []; render() }
  if (ui.tab === 'steps' && !ui.draft && S.doc.steps[ui.step]) {
    if (e.key === ' ' && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); toggle() }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); go(e.key === 'ArrowLeft' ? -1 : 1) }
  }
  if (filming()) {
    if (e.key === ' ' && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); toggleReel() }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); goSeg(e.key === 'ArrowLeft' ? -1 : 1) }
  }
  if ((e.key === 'Backspace' || e.key === 'Delete') && ui.tab === 'words' && picked()) { e.preventDefault(); removePick() }
  if ((e.key === 'Backspace' || e.key === 'Delete') && ui.tab === 'arrange' && ui.sel.length) { e.preventDefault(); del() }
})
// ---------- home: the list of projects
const when = at => {
  const d = new Date(at), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return days === 0 ? `Today, ${time}` : days === 1 ? `Yesterday, ${time}` : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })
}
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
// Folders and the archive are kept in one small file next to the projects, so filing a project never changes its date.
let lib = { folders: [], in: {}, archived: {} }, place = 'all', into = null, naming = null      // place: 'all', 'archive' or a folder's id
async function readLib() { try { const j = await readJSON('folders'); if (j) lib = { folders: j.folders || [], in: j.in || {}, archived: j.archived || {}, sampled: !!j.sampled }; return true } catch (e) { console.error(e) } }
const keepLib = () => store.write('folders', 'json', new TextEncoder().encode(JSON.stringify(lib)))
async function file(fn) { fn(); try { await keepLib() } catch (e) { console.error(e); toast('That change couldn’t be saved.') } await listProjects() }
const folderOf = id => lib.folders.find(f => f.id === lib.in[id])
const dots = (label, items) => { const b = btn('', e => { e.stopPropagation(); popup(b, items()) }, { className: 'dots', title: 'More', 'aria-label': label, 'aria-haspopup': 'menu' }); b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="13" cy="8" r="1.6"/></svg>'; return b }
/** A small menu under a button. items: [label, action, 'red'?], '-' for a line, or a plain string as a heading. */
let closeMenu = () => {}
function popup(at, items) {
  const was = at.getAttribute('aria-expanded') === 'true'; closeMenu(); if (was) return
  const m = $('menu'), r = at.getBoundingClientRect(); at.setAttribute('aria-expanded', 'true')
  m.replaceChildren(...items.map(i => i === '-' ? h('hr') : typeof i === 'string' ? h('small', {}, i) : h('button', { role: 'menuitem', className: i[2] || '', onclick: () => { closeMenu(); i[1]() } }, i[0]))); m.hidden = false
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth < 8 ? r.left : r.right - m.offsetWidth)) + 'px'; m.style.top = (r.bottom + 4 + m.offsetHeight > innerHeight - 8 ? Math.max(8, r.top - 4 - m.offsetHeight) : r.bottom + 4) + 'px'
  const all = [...m.querySelectorAll('button')], away = e => { if (!m.contains(e.target) && !at.contains(e.target)) closeMenu() }
  const keys = e => { const n = all.indexOf(document.activeElement); if (e.key === 'Escape') { e.preventDefault(); closeMenu(); at.focus() } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(n + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus() } else if (e.key === 'Tab') closeMenu() }
  addEventListener('pointerdown', away, true); addEventListener('keydown', keys, true); addEventListener('resize', closeMenu); all[0].focus()
  closeMenu = () => { m.hidden = true; at.removeAttribute('aria-expanded'); removeEventListener('pointerdown', away, true); removeEventListener('keydown', keys, true); removeEventListener('resize', closeMenu); closeMenu = () => {} }
}
async function sure(title, text, yes) {
  $('askt').textContent = title; $('ask').querySelector('p').textContent = text; $('ask').querySelector('.bad').textContent = yes; $('ask').returnValue = ''; $('ask').showModal()
  await new Promise(ok => $('ask').addEventListener('close', ok, { once: true })); return $('ask').returnValue === 'yes'
}
/** Makes a folder and lets its name be typed right away; a project can go straight into it. */
const newFolder = id => { const f = { id: M.uid(), name: 'New folder' }; naming = f.id; return file(() => { lib.folders.push(f); if (id) lib.in[id] = f.id }) }
const moveTo = (id, folder) => file(() => { if (folder) lib.in[id] = folder; else delete lib.in[id] })
const goPlace = p => { place = p; listProjects() }
const projectMenu = o => lib.archived[o.id] ? [['Put back', () => file(() => { delete lib.archived[o.id] })], '-', ['Delete project', () => deleteProject(o), 'red']]
  : ['Move to folder', ...lib.folders.map(f => [(lib.in[o.id] === f.id ? '✓ ' : '') + f.name, () => moveTo(o.id, f.id)]), ['New folder…', () => newFolder(o.id)], folderOf(o.id) && ['Take out of folder', () => moveTo(o.id)], '-', ['Archive project', async () => { await file(() => { lib.archived[o.id] = true }); toast('Archived. You’ll find it under Archive, at the bottom left.') }], ['Delete project', () => deleteProject(o), 'red']].filter(Boolean)
function shelf(all) {
  const live = all.filter(o => !lib.archived[o.id]), n = f => live.filter(o => lib.in[o.id] === f).length
  const drop = folder => ({ ondragover: e => { if (dragged) { e.preventDefault(); e.currentTarget.classList.add('over') } }, ondragleave: e => e.currentTarget.classList.remove('over'), ondrop: e => { if (!dragged) return; e.preventDefault(); e.stopPropagation(); const id = dragged; dragged = null; file(() => { delete lib.archived[id]; if (folder) lib.in[id] = folder; else delete lib.in[id] }) } })
  const tab = (id, name, count, more = {}) => h('button', { className: 'place' + (place === id ? ' on' : ''), 'aria-current': place === id ? 'page' : 'false', onclick: () => goPlace(id), ...more }, h('span', {}, name), h('span', { className: 'soft' }, String(count)))
  const row = f => {
    if (naming !== f.id) return h('div', { className: 'fold', 'data-folder': f.id, ...drop(f.id) }, tab(f.id, f.name, n(f.id)), dots(`More for ${f.name}`, () => [['Rename', () => { naming = f.id; listProjects() }], ['Delete folder', async () => { if (n(f.id) && !(await sure(`Delete the folder “${f.name}”?`, 'The projects in it are kept. You’ll find them in All projects.', 'Delete folder'))) return; if (place === f.id) place = 'all'; file(() => { lib.folders = lib.folders.filter(o => o.id !== f.id); for (const k in lib.in) if (lib.in[k] === f.id) delete lib.in[k] }) }, 'red']]))
    let over = false; const done = keep => { if (over) return; over = true; naming = null; const v = i.value.trim(); keep && v && v !== f.name ? file(() => { f.name = v }) : listProjects() }
    const i = h('input', { value: f.name, maxLength: 60, 'aria-label': 'Folder name', onblur: () => done(true), onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false) } }); queueMicrotask(() => { i.focus(); i.select() }); return i
  }
  const add = btn('New folder', () => newFolder(), { className: 'mini', id: 'newfolder' })
  $('folders').replaceChildren(tab('all', 'All projects', live.length, drop(null)), h('h2', {}, h('span', {}, 'Folders'), add), ...lib.folders.map(row))
  const a = all.length - live.length; $('archive').textContent = a ? `Archive (${a})` : 'Archive'; $('archive').classList.toggle('on', place === 'archive'); $('archive').setAttribute('aria-current', place === 'archive' ? 'page' : 'false')
}
let dragged = null
async function listProjects() {
  const all = await Promise.all((await store.list()).map(async id => { try { const j = await readJSON(id); return { id, at: j.at || 0, pic: j.pic, title: j.doc.title, about: `${count(j.doc.parts.length, 'part')}, ${count(j.doc.steps.length, 'step')}` } } catch (e) { console.error(e); return { id, at: 0, title: 'Unreadable project', about: '' } } }))
  all.sort((a, b) => b.at - a.at); if (!ui.home) return
  if (place !== 'all' && place !== 'archive' && !lib.folders.some(f => f.id === place)) place = 'all'
  closeMenu(); shelf(all); $('shown').querySelector('h1').textContent = place === 'all' ? 'All projects' : place === 'archive' ? 'Archive' : lib.folders.find(f => f.id === place).name
  const now = all.filter(o => place === 'archive' ? lib.archived[o.id] : !lib.archived[o.id] && (place === 'all' || lib.in[o.id] === place))
  $('projects').replaceChildren(...now.map(o => h('div', { className: 'proj', 'data-project': o.id, draggable: true, ondragstart: e => { dragged = o.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o.title || 'Project') }, ondragend: () => { dragged = null } }, h('button', { className: 'openp', onclick: () => openProject(o.id) }, o.pic ? h('img', { src: o.pic, alt: '', draggable: false }) : h('span', { className: 'nopic' }), h('span', {}, h('b', {}, o.title.trim() || 'Untitled project'), h('span', { className: 'soft' }, [o.about, place === 'all' && folderOf(o.id)?.name].filter(Boolean).join(' · '))), o.at ? h('time', { dateTime: new Date(o.at).toISOString(), title: `Last changed ${new Date(o.at).toLocaleString()}` }, when(o.at)) : ''),
    dots(`More for ${o.title.trim() || 'Untitled project'}`, () => projectMenu(o)))))
  if (!now.length) $('projects').append(h('div', { className: 'none' }, place === 'archive' ? 'Nothing archived. To put a project here, click its three dots and choose Archive project.' : place !== 'all' ? 'This folder is empty. Drag a project onto it, or click a project’s three dots.' : all.length ? 'Everything is in the archive.' : 'No projects yet. Click New project, or drop your 3D files here.'))
}
/** Saves what is open and shows the list. */
async function goHome() {
  if (ui.home) return true
  document.activeElement?.blur?.(); leaveDraft(); await flush(); if (dirty && S.doc.parts.length) return false      // it couldn't be saved, so stay
  proj = null; savedGeo = ''; ui.home = true; load(M.blank(), []); await listProjects(); return true
}
function newProject() { into = place; proj = null; savedGeo = picKey = ''; pic = null; ui.home = false; load(M.blank(), []) }
async function openProject(id) {
  await busy('Opening…', async () => {
    const [a, j] = [await store.read(id, 'asmguide'), await readJSON(id).catch(() => null)]; if (!a) throw new Error('That project couldn’t be found.')
    const x = F.unpack(a), newer = j && j.doc.parts.every(p => p.meshes.every(m => x.geos.has(m.geo))) && M.imagesIn(j.doc).every(n => x.images.has(n)), was = ui.home
    ui.home = false; try { load(newer ? j.doc : x.doc, x.geos, x.images) } catch (e) { ui.home = was; throw e }
    proj = id; savedGeo = newer ? j.k : ''; pic = j?.pic || null; picKey = pic && newer ? JSON.stringify([S.doc.parts, S.doc.look]) : ''
  })
}
/** A project file from outside joins the list. If the very same project is already there, that one opens. */
async function openBytes(buf) {
  const r = F.unpack(buf), same = JSON.stringify({ ...M.blank(), ...r.doc }); leaveDraft(); await flush()
  for (const id of await store.list()) if (JSON.stringify({ ...M.blank(), ...(await readJSON(id).catch(() => null))?.doc }) === same) return openProject(id)
  const was = ui.home; ui.home = false; try { load(r.doc, r.geos, r.images) } catch (e) { ui.home = was; throw e }
  into = was ? place : null; proj = null; savedGeo = picKey = ''; changed(); await flush()
}
async function deleteProject(o) {
  if (!(await sure(`Delete “${o.title.trim() || 'Untitled project'}”?`, 'To keep it out of the way instead, archive it.', 'Delete'))) return
  try { await store.remove(o.id) } catch (e) { console.error(e); toast('That project couldn’t be deleted.'); return listProjects() }
  file(() => { delete lib.in[o.id]; delete lib.archived[o.id] })
}
const fresh = async () => { if (await goHome()) newProject() }
window.app = { sample, goHome, store, flush, newMove, saveMove,  undo, redo, save, open: () => $('open').click(), pdf: exportPDF, video: exportVideo, Film, reel, seek, fresh, openPending, S, ui, M, V, build, pack, openFiles }

async function openPending() {      // a project double-clicked in Finder
  const r = await fetch('pending/project').catch(() => null); if (!r?.ok) return false
  await busy('Opening…', async () => openBytes(await r.arrayBuffer())); return true
}
if (!/Mac/.test(navigator.platform)) for (const b of document.querySelectorAll('[title*="⌘"]')) b.title = b.title.replace('⇧⌘Z', 'Ctrl+Y').replace('⌘', 'Ctrl+')
render(); $('undo').disabled = $('redo').disabled = true
/** Before there was a list, the app kept one unnamed session. It becomes the first project. */
async function adopt() {
  const [a, b] = await Promise.all(['session/session.asmguide', 'session/session.json'].map(u => fetch(u).catch(() => null))); if (!a?.ok) return
  const x = F.unpack(await a.arrayBuffer()), j = b?.ok ? await b.json().catch(() => null) : null
  const doc = j && j.doc.parts.every(p => p.meshes.every(m => x.geos.has(m.geo))) && M.imagesIn(j.doc).every(n => x.images.has(n)) ? j.doc : x.doc
  if (doc.parts.length) { load(doc, x.geos, x.images); proj = null; savedGeo = picKey = ''; changed(); await flush(); const id = proj; if (dirty || !(await store.read(id, 'json')) || !(await store.read(id, 'asmguide'))) return; proj = null; savedGeo = ''; load(M.blank(), []) }
  await native.postMessage({ op: 'retire' })
}
/** The sample box is put in the list once. Deleting it is final. */
async function addSample() {
  if (lib.sampled) return
  const all = await Promise.all((await store.list()).map(id => readJSON(id).catch(() => null)))
  if (!ui.home || S.doc.parts.length) return      // something was opened meanwhile: next time
  if (!all.some(j => j?.doc.title === 'Sample box')) {
    sample(true); const saved = flush(), id = proj; proj = null; savedGeo = picKey = ''; pic = null; load(M.blank(), [])      // no waiting before this point, so a quick click can't land in the sample
    await saved; if (!(await store.read(id, 'json')) || !(await store.read(id, 'asmguide'))) return
  }
  lib.sampled = true; await keepLib()
}
;(async () => {
  if (native) try { await adopt() } catch (e) { console.error(e) }
  if (await readLib()) try { await addSample() } catch (e) { console.error(e) }
  if (!(native && await openPending())) await listProjects()
})()
