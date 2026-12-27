// The guide being edited, plus the geometry reasoning: identical parts, which way parts go in, automatic steps, joining faces.
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export const uid = () => Math.random().toString(36).slice(2, 10)
export const blank = () => ({
  v: 1, title: '', by: '', intro: '', logo: null, paper: 'letter', perPage: 2, accent: '#d9472b', look: 'real',
  labels: true, cover: true, partsPage: true, parts: [], groups: [], sections: [], steps: [], pages: [], items: [], styles: { title: {}, note: {} }, view: { ...VIEW }, film: {}, plate: false
})
export const VIEW = { az: 0.6, el: 0.5, zoom: 1, px: 0, py: 0 }
export const DIRS = {
  up: ['From above', [0, 0, 1]], down: ['From below', [0, 0, -1]], left: ['From the left', [-1, 0, 0]],
  right: ['From the right', [1, 0, 0]], front: ['From the front', [0, -1, 0]], back: ['From the back', [0, 1, 0]]
}
export const S = { doc: blank() }
export const images = new Map()   // name -> data URL, for pictures on the guide's own pages
export const geos = new Map()   // id -> { geo, pos (Float32Array), sig }

/** Lets long run-together names wrap between words. */
export const soft = n => n.replace(/([a-z])([A-Z0-9])/g, '$1\u200b$2')

// ---------- geometry store
export function addGeo(id, pos) {
  let geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  if (pos.length < 9 * 600000) geo = toCreasedNormals(geo, 0.5)
  else geo.computeVertexNormals()
  geo.computeBoundingBox()
  geo.boundsTree = new MeshBVH(geo)
  // Fingerprint for spotting identical parts. The centre of area is signed, so mirrored parts stay different.
  let area = 0; const c = [0, 0, 0], a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3()
  for (let i = 0; i < pos.length; i += 9) {
    a.fromArray(pos, i); b.fromArray(pos, i + 3); d.fromArray(pos, i + 6)
    const mid = [(a.x + b.x + d.x) / 3, (a.y + b.y + d.y) / 3, (a.z + b.z + d.z) / 3]
    const w = b.sub(a).cross(d.sub(a)).length() / 2
    area += w; for (let j = 0; j < 3; j++) c[j] += mid[j] * w
  }
  const s = geo.boundingBox.getSize(new THREE.Vector3()), r = x => Math.round(x * 10) / 10 + 0
  geos.set(id, { geo, pos, sig: [pos.length / 9, r(s.x), r(s.y), r(s.z), ...c.map(x => r(x / (area || 1)))].join() })
}

/** Turn an imported part into a stored one: geometry centred on itself, position and rotation kept separately. */
export function makePart(p, color) {
  const place = matrix => {
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3()
    matrix.decompose(pos, q, s)
    return { pos, q, s }
  }
  const { pos, q, s } = place(p.matrix), out = new Float32Array(p.positions.length)
  const flip = s.x * s.y * s.z < 0
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], sc = [s.x, s.y, s.z]
  for (let i = 0; i < out.length; i++) { const v = p.positions[i] * sc[i % 3]; out[i] = v; if (v < lo[i % 3]) lo[i % 3] = v; if (v > hi[i % 3]) hi[i % 3] = v }
  const c = new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), ca = c.toArray()
  for (let i = 0; i < out.length; i++) out[i] -= ca[i % 3]
  if (flip) for (let i = 0; i < out.length; i += 9) for (let j = 0; j < 3; j++) { const t = out[i + 3 + j]; out[i + 3 + j] = out[i + 6 + j]; out[i + 6 + j] = t }
  const gid = uid()
  addGeo(gid, out)
  const part = { id: uid(), name: p.name, color, pos: c.clone().applyQuaternion(q).add(pos).toArray(), quat: q.toArray(), meshes: [{ geo: gid, pos: [0, 0, 0], quat: [0, 0, 0, 1], color }] }
  if (p.assembled) { const a = place(p.assembled); part.asm = { pos: c.clone().applyQuaternion(a.q).add(a.pos).toArray(), quat: a.q.toArray() } }
  return part
}

// ---------- lookups
export const part = id => S.doc.parts.find(p => p.id === id)
const M = (o, m = new THREE.Matrix4()) => m.compose(new THREE.Vector3(...o.pos), new THREE.Quaternion(...o.quat), new THREE.Vector3(1, 1, 1))
export const partMatrix = p => M(p)
export const meshMatrix = (p, m) => M(p).multiply(M(m))
export function corners(p) {
  const out = []
  for (const m of p.meshes) {
    const b = geos.get(m.geo).geo.boundingBox, x = meshMatrix(p, m)
    for (let i = 0; i < 8; i++) out.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(x))
  }
  return out
}
export const box = ps => new THREE.Box3().setFromPoints(ps.flatMap(corners))
const span = (ps, d) => { let lo = Infinity, hi = -Infinity; for (const c of ps.flatMap(corners)) { const v = c.dot(d); lo = Math.min(lo, v); hi = Math.max(hi, v) } return [lo, hi] }
export const sig = p => p.meshes.map(m => geos.get(m.geo).sig + m.color + m.pos.map(x => x.toFixed(1))).join('|')

/** Identical parts share one letter: [{ label, name, color, parts }] */
export function kinds() {
  const m = new Map()
  for (const p of S.doc.parts) { const k = sig(p); m.has(k) ? m.get(k).parts.push(p) : m.set(k, { parts: [p] }) }
  const letter = i => (i >= 26 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26)
  return [...m.values()].map((k, i) => ({ ...k, label: letter(i), name: k.parts[0].name, color: k.parts[0].color }))
}
export const kindOf = (ks, id) => ks.find(k => k.parts.some(p => p.id === id))

// ---------- which way does a part go in?
/** Share of sample points on the part that would hit another part when pulled out along d. */
function blocked(p, d, others) {
  let hits = 0, n = 0
  const mid = new THREE.Vector3(...p.pos), v = new THREE.Vector3(), ray = new THREE.Ray(), inv = others.flatMap(o => o.meshes.map(m => [geos.get(m.geo).geo.boundsTree, meshMatrix(o, m).invert()]))
  for (const m of p.meshes) {
    const pos = geos.get(m.geo).pos, x = meshMatrix(p, m), count = pos.length / 3, step = Math.max(1, Math.floor(count / 90))
    for (let i = 0; i < count; i += step) {
      v.fromArray(pos, i * 3).applyMatrix4(x).lerp(mid, 0.03); n++
      if (inv.some(([tree, im]) => { ray.origin.copy(v); ray.direction.copy(d); ray.applyMatrix4(im); return tree.raycastFirst(ray, THREE.DoubleSide, 0.3, Infinity) })) hits++
    }
  }
  return hits / (n || 1)
}
const PREF = { up: 0, front: 0.01, right: 0.011, left: 0.012, back: 0.013, down: 0.02 }
function best(p, others) {
  let r = null
  const away = others.length ? new THREE.Vector3(...p.pos).sub(box(others).getCenter(new THREE.Vector3())).normalize() : new THREE.Vector3()
  for (const k in DIRS) {
    const d = new THREE.Vector3(...DIRS[k][1]), b = blocked(p, d, others), score = b + PREF[k] - 0.03 * away.dot(d)
    if (!r || score < r.score) r = { dir: k, score, blocked: b }
  }
  return r
}
const memo = new Map()
export function autoDir(p, others) {
  if (!others.length) return 'up'
  const k = [p, ...others].map(o => o.id + o.pos + o.quat + o.meshes.length).join('|')
  if (!memo.has(k)) { if (memo.size > 500) memo.clear(); memo.set(k, best(p, others).dir) }
  return memo.get(k)
}

// ---------- moves
// A part can move in several steps. Its last move always ends at the part's own position (the finished model);
// earlier moves carry their own `end`.
export const endOf = x => { const o = x.end || part(x.id); return { pos: o.pos, quat: o.quat } }
const moved = (id, i) => S.doc.steps.slice(0, i).some(s => s.parts.some(x => x.id === id))
/** Where a part stands just before step i, or null if it hasn't come in yet. */
export function standing(p, i) {
  let at = null, later = false
  S.doc.steps.forEach((s, j) => { const x = s.parts.find(x => x.id === p.id); if (x) j < i ? at = x : later = true })
  if (at) return { ...p, ...endOf(at) }
  if (!later) return p
  const s = S.doc.steps.slice(i).find(s => s.parts.some(x => x.id === p.id)); if (s.sec === p.sec) return null
  const x = s.parts.find(x => x.id === p.id), e = endOf(x); return { ...p, pos: x.start ? e.pos.map((v, k) => v + x.start[k]) : e.pos, quat: x.quat || e.quat }      // built in its own section without a move there: it waits where the later move picks it up
}
/** Keeps the rule above true after moves are added, removed or reordered. */
export function settle() {
  for (const p of S.doc.parts) {
    const xs = S.doc.steps.flatMap(s => s.parts.filter(x => x.id === p.id)), last = xs.pop(); if (!last) continue
    for (const x of xs) x.end ||= { pos: [...p.pos], quat: [...p.quat] }
    if (last.end) { p.pos = [...last.end.pos]; p.quat = [...last.end.quat]; delete last.end }
  }
}
/** Moves a part's (or group's) move from step a to step b (b may be one past the end). Returns its new step, or -1 if that part already moves there. */
export function shiftMove(ids, a, b) {
  const st = S.doc.steps, from = st[a], past = b >= st.length || st[b].sec !== from.sec; if (!past && st[b].parts.some(x => ids.includes(x.id))) return -1
  const xs = from.parts.filter(x => ids.includes(x.id)); from.parts = from.parts.filter(x => !ids.includes(x.id))
  if (past) st.splice(b, 0, inSec(newStep(), from.sec))
  st[b].parts.push(...xs)
  if (!from.parts.length && !from.hardware.length && from.note == null && !from.tip) { st.splice(a, 1); if (a < b) b-- }
  return b
}

// ---------- sections: each has its own parts and a run of steps. `uses` lists finished sections that are shown in it too.
export const section = id => S.doc.sections.find(s => s.id === id)
export const inSec = (o, sec) => sec ? Object.assign(o, { sec }) : o
export const ownParts = sec => sec ? S.doc.parts.filter(p => p.sec === sec) : S.doc.parts
/** The section's own parts, then those of the finished sections it uses. */
export const partsIn = sec => sec ? [...ownParts(sec), ...(section(sec)?.uses || []).flatMap(ownParts)] : S.doc.parts
/** Its run of steps: [index of the first, how many]. An empty section sits right after the sections before it. */
export function stepsOf(sec) {
  const st = S.doc.steps; if (!sec) return [0, st.length]
  const n = st.filter(s => s.sec === sec).length; if (n) return [st.findIndex(s => s.sec === sec), n]
  const before = S.doc.sections.slice(0, S.doc.sections.findIndex(s => s.id === sec)).map(s => s.id); return [st.filter(s => before.includes(s.sec)).length, 0]
}
/** Everything in a section where it stands once the section is finished. */
export const finished = sec => { const [o, n] = stepsOf(sec); return partsIn(sec).map(p => standing(p, o + n)).filter(Boolean) }
/** Makes a section. The first time, what is already there becomes section 1. */
export function addSection(name, uses = []) {
  const ss = S.doc.sections
  if (!ss.length && S.doc.parts.length) { const s = { id: uid(), name: 'Section 1', uses: [] }; ss.push(s); for (const o of [...S.doc.parts, ...S.doc.steps]) o.sec = s.id }
  const s = { id: uid(), name: name || `Section ${ss.length + 1}`, uses }; ss.push(s); return s.id
}
/** Sets new parts down next to everything else, so sections don't sit inside each other. */
export function putBeside(ps, others) {
  if (!ps.length || !others.length) return
  const a = box(others), b = box(ps), gap = Math.max(10, a.getSize(new THREE.Vector3()).x * 0.15), d = [a.max.x + gap - b.min.x, (a.min.y + a.max.y - b.min.y - b.max.y) / 2, 0]
  for (const p of ps) for (const o of [p, p.asm]) if (o) o.pos = o.pos.map((v, i) => v + d[i])
}
export function removeSection(id) {
  removeParts(ownParts(id).map(p => p.id)); S.doc.steps = S.doc.steps.filter(s => s.sec !== id); S.doc.sections = S.doc.sections.filter(s => s.id !== id)
  for (const s of S.doc.sections) s.uses = s.uses.filter(u => u !== id)
  S.doc.items = S.doc.items.filter(x => x.on !== id)
}
export const usesPart = (sec, other) => S.doc.steps.some(s => s.sec === sec && s.parts.some(x => part(x.id)?.sec === other))
/** Swaps two neighbours. Not possible when one is built from the other. */
export function swapSections(i, j) {
  const ss = S.doc.sections, [a, b] = [ss[i], ss[j]]; if (!a || !b || a.uses.includes(b.id) || b.uses.includes(a.id)) return false
  ss[i] = b; ss[j] = a; S.doc.steps = ss.flatMap(s => S.doc.steps.filter(o => o.sec === s.id)); return true
}
export const poses = () => new Map(S.doc.parts.map(p => [p.id, { pos: [...p.pos], quat: [...p.quat] }]))
/** After arranging a part whose section was already used in a later one: its earlier and later spots change along with it. */
export function follow(old) {
  const mat = o => M(o), put = (m, o) => { const pos = new THREE.Vector3(), q = new THREE.Quaternion(); m.decompose(pos, q, new THREE.Vector3()); o.pos = pos.toArray(); o.quat = q.toArray(); return o }
  for (const p of S.doc.parts) {
    const was = old.get(p.id); if (!was || (was.pos.every((v, i) => v === p.pos[i]) && was.quat.every((v, i) => v === p.quat[i]))) continue
    const xs = S.doc.steps.flatMap(s => s.parts.filter(x => x.id === p.id).map(x => ({ x, out: s.sec !== p.sec }))), k = xs.findIndex(o => o.out); if (k < 0) continue
    const by = mat(was).invert().multiply(mat(p))
    for (const { x, out } of xs.slice(Math.max(0, k - 1))) {
      const e = x.end || was, to = put(mat(e).multiply(by), {})
      if (out && (x.start || x.quat)) { const s = put(mat({ pos: e.pos.map((v, i) => v + (x.start?.[i] || 0)), quat: x.quat || e.quat }).multiply(by), {}); if (x.start) x.start = s.pos.map((v, i) => v - to.pos[i]); if (x.quat) x.quat = s.quat }
      if (x.end) x.end = to
    }
  }
}

// ---------- groups: named sets of parts that move as one
export const groupOf = id => S.doc.groups.find(g => g.parts.includes(id))
/** In a section, a finished section brought in from before counts as one group. */
export const clusterOf = (id, sec) => { const p = sec && part(id), s = p && p.sec !== sec && section(p.sec); return s ? { id: s.id, name: s.name, parts: ownParts(s.id).map(o => o.id) } : groupOf(id) }
/** The part's group, or just the part itself. */
export const mates = (id, sec) => clusterOf(id, sec)?.parts || [id]
/** Those of its group that move in step i. */
export const matesIn = (id, i) => mates(id, S.doc.steps[i]?.sec).filter(m => S.doc.steps[i]?.parts.some(x => x.id === m))
/** ids gathered so each group counts once: [{ ids, group? }] */
export function units(ids, sec) {
  const seen = new Set(), out = []
  for (const id of ids) if (!seen.has(id)) { const u = mates(id, sec).filter(m => ids.includes(m)), g = clusterOf(id, sec); u.forEach(m => seen.add(m)); out.push({ ids: u, group: u.length > 1 || (g && g.id !== groupOf(id)?.id) ? g : null }) }
  return out
}
export const unitName = u => u.group ? u.group.name : part(u.ids[0]).name
const tidyGroups = () => { S.doc.groups = S.doc.groups.filter(g => g.parts.length > 1) }
export function makeGroup(ids) {
  for (const g of S.doc.groups) g.parts = g.parts.filter(p => !ids.includes(p))
  tidyGroups()
  let n = 1; while (S.doc.groups.some(g => g.name === 'Group ' + n)) n++
  S.doc.groups.push({ id: uid(), name: 'Group ' + n, parts: S.doc.parts.filter(p => ids.includes(p.id)).map(p => p.id) })
}
export const ungroup = id => { S.doc.groups = S.doc.groups.filter(g => g.id !== id) }
/** Several parts treated as one solid, for working out directions and order. */
function fuse(ps) {
  if (ps.length === 1) return ps[0]
  const c = box(ps).getCenter(new THREE.Vector3())
  return { id: ps.map(p => p.id).join('+'), pos: c.toArray(), quat: [0, 0, 0, 1], meshes: ps.flatMap(p => p.meshes.map(m => {
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(); meshMatrix(p, m).decompose(pos, q, new THREE.Vector3())
    return { geo: m.geo, color: m.color, pos: pos.sub(c).toArray(), quat: q.toArray() }
  })) }
}

/** Everything needed to draw step i: where each part is, how far it is pulled out, and its arrow. The film always starts from the start spots, even when the picture shows the step finished. */
export function stepState(i, film) {
  const st = S.doc.steps[i], joined = st.apart === false && !film, here = new Set(st.parts.map(x => x.id)), hidden = new Set(st.hidden)
  // Every other part, where it stands by now. Parts that never move are simply there from the start.
  const guest = p => !!st.sec && p.sec !== st.sec, movesHere = (p, a, b) => S.doc.steps.slice(a, b).some(s => s.sec === st.sec && s.parts.some(x => x.id === p.id))
  // A finished section that joins in a later step stays out of the picture until then.
  const there = partsIn(st.sec).filter(p => !here.has(p.id) && !(guest(p) && !movesHere(p, 0, i) && movesHere(p, i + 1))).map(p => standing(p, i)).filter(Boolean), before = there.filter(p => !hidden.has(p.id))
  let items = st.parts.map(x => ({ x, p: part(x.id) })).filter(o => o.p).map(({ x, p }) => ({ x, p: { ...p, ...endOf(x) }, was: moved(x.id, i) && standing(p, i) }))
  let base = []
  const still = o => guest(o.p) && !movesHere(o.p, 0, i) && o.was.pos.every((v, k) => Math.abs(v - o.p.pos[k]) < 0.01)      // a finished section that just stands there to begin with
  const again = there.length ? [] : items.filter(o => o.was && !still(o)).map(o => o.p)      // all that is there so far moves in this very step
  if (!there.length && !again.length && items.length && !items[0].x.start) { const first = mates(items[0].x.id, st.sec); base = items.filter(o => first.includes(o.x.id)).map(o => o.p); items = items.filter(o => !first.includes(o.x.id)) }
  const placed = [...before, ...base, ...again], solid = [...there, ...base, ...again], moves = [], groups = new Map()
  // Arrow: from the edge of what moves, at its starting spot, to the middle of its end spot. A group gets one.
  const arrows = ms => {
    const end = box(ms.map(m => m.p)).getCenter(new THREE.Vector3()), at = ms.map(m => ({ ...m.p, quat: m.quat || m.p.quat, pos: m.off.toArray().map((v, k) => v + m.p.pos[k]) })), start = box(at).getCenter(new THREE.Vector3())
    const d = start.clone().sub(end), len = d.length(); if (len < 0.01) return
    d.divideScalar(len); const half = start.dot(d) - span(at, d)[0]
    ms[0].arrow = [len - half > len * 0.35 ? start.clone().addScaledVector(d, -half) : start, end]
  }
  for (const u of units(items.map(o => o.x.id), st.sec)) {
    const os = items.filter(o => u.ids.includes(o.x.id))
    const onward = o => o.was && !o.x.start && o.x.dir === 'auto'      // moves again: starts from where it was left
    if (os.some(o => o.x.start || onward(o)) && !joined) {
      const lead = os.find(o => o.x.start)?.x.start
      const ms = os.map(o => {
        const off = new THREE.Vector3(...(o.x.start || (onward(o) ? o.was.pos.map((v, k) => v - o.p.pos[k]) : lead || [0, 0, 0]))), z = off.z / (off.length() || 1)
        return { p: o.p, again: !!o.was, dir: z > 0.9 ? 'up' : 'start', off, quat: onward(o) ? o.was.quat : o.x.quat, arrow: null }
      })
      arrows(ms); moves.push(...ms); continue
    }
    const x = os[0].x, name = x.dir === 'auto' ? autoDir(fuse(os.map(o => o.p)), solid) : x.dir, v = new THREE.Vector3(...(name === 'custom' ? x.vec : DIRS[name][1])).normalize()
    const k = v.toArray().map(n => n.toFixed(3)).join()
    if (!groups.has(k)) groups.set(k, { name, v, us: [] })
    groups.get(k).us.push(os.map(o => o.p))
  }
  const size = box([...placed, ...items.map(o => o.p)]).getSize(new THREE.Vector3()).length() || 1
  for (const g of groups.values()) {
    const gap = size * 0.16 * (st.gap ?? 1), [, top] = span(placed, g.v), [low] = span(g.us.flat(), g.v)
    const dist = joined ? 0 : Math.max(0, top - low) + gap
    for (const ps of g.us) { const ms = ps.map(p => ({ p, dir: g.name, off: g.v.clone().multiplyScalar(dist), arrow: null })); arrows(ms); moves.push(...ms) }
  }
  const news = st.parts.map(x => part(x.id)).filter(Boolean)
  return { before, base, moves, there, news: news.filter(p => !guest(p)), guests: [...new Set(news.filter(guest).map(p => section(p.sec).name))] }
}

/** An extra blank page. where: 'cover', 'start', 'end' or the id of the step it follows. */
export const newPage = where => ({ id: uid(), where })
/** Words or a picture placed on a sheet. on: 'cover', 'parts0', a page's id or a step's id. x, y and w are shares of that area. */
export const newText = (on, x, y, w, more) => ({ id: uid(), on, kind: 'text', x, y, w, text: '', size: 20, bold: false, align: 'left', color: '#1a1a1a', ...more })
export const imagesIn = doc => (doc.items || []).filter(b => b.kind === 'image').map(b => b.img)
export const newStep = (parts = []) => ({ id: uid(), parts: parts.map(id => ({ id, dir: 'auto' })), gap: 1, note: null, tip: '', hardware: [], hidden: [], view: null, apart: true })

/** True when nothing touches anything else, i.e. the parts are still spread out for printing. */
export function looksLaidOut(ps = S.doc.parts) {
  const b = ps.map(p => box([p]).expandByScalar(0.3))
  return b.length > 1 && !b.some((x, i) => b.some((y, j) => j > i && x.intersectsBox(y)))
}

/** film: without the letters and arrows that only the pages have. */
export function autoNote(i, film) {
  const st = S.doc.steps[i], ks = kinds(), s = stepState(i, film), list = ps => {
    const us = units(ps.map(p => p.id), st.sec), named = us.filter(u => u.group).map(u => u.group.name)
    const m = new Map(); for (const p of us.filter(u => !u.group).map(u => part(u.ids[0]))) { const k = kindOf(ks, p.id); m.set(k, (m.get(k) || 0) + 1) }
    const t = [...named, ...[...m].map(([k, n]) => `${n > 1 ? n + ' × ' : ''}${k.name}${film ? '' : ` (${k.label})`}`)]
    return t.length > 1 ? t.slice(0, -1).join(', ') + ' and ' + t.at(-1) : t[0]
  }
  if (!st.parts.length) return ''
  const out = []
  if (s.base.length) out.push(`Start with ${list(s.base)}.`)
  const by = new Map(); for (const m of s.moves) { const k = m.again ? 'again' : m.dir === 'up' || m.dir === 'down' ? m.dir : 'side'; by.set(k, [...(by.get(k) || []), m.p]) }
  for (const [k, ps] of by) out.push(film ? (k === 'again' ? `Move ${list(ps)}.` : k === 'up' ? `Lower ${list(ps)} into place.` : k === 'down' ? `Fit ${list(ps)} from underneath.` : `Fit ${list(ps)} into place.`) : k === 'again' ? `Move ${list(ps)} in the direction of the arrow.` : k === 'up' ? `Lower ${list(ps)} into place from above.` : k === 'down' ? `Fit ${list(ps)} from underneath.` : `Fit ${list(ps)} in the direction of the arrow.`)
  return out.join(' ')
}

// ---------- arranging
export function rotateAbout(p, q, about) {
  p.pos = new THREE.Vector3(...p.pos).sub(about).applyQuaternion(q).add(about).toArray()
  p.quat = q.clone().multiply(new THREE.Quaternion(...p.quat)).normalize().toArray()
}
/** Starting spots and picked directions turn along with the whole model. */
export function turnStarts(q, c, sec) {
  const turn = v => new THREE.Vector3(...v).applyQuaternion(q).toArray()
  for (const s of S.doc.steps) if (!sec || s.sec === sec) for (const x of s.parts) { if (sec && part(x.id).sec !== sec) continue; if (x.start) x.start = turn(x.start); if (x.vec) x.vec = turn(x.vec); if (x.end && !(sec && S.doc.steps.slice(S.doc.steps.indexOf(s) + 1).find(o => o.parts.some(y => y.id === x.id))?.sec !== sec)) rotateAbout(x.end, q, c); if (x.quat) x.quat = q.clone().multiply(new THREE.Quaternion(...x.quat)).toArray() }
}
/** The whole flat face around one triangle: centre, normal and outline triangles, in world space. */
export function flatFace(p, m, face) {
  const { geo } = geos.get(m.geo), pos = geo.attributes.position, ix = geo.index, n = ix.count / 3
  const V = (t, k, o) => o.fromBufferAttribute(pos, ix.getX(t * 3 + k)), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const normal = t => { V(t, 0, a); V(t, 1, b); V(t, 2, c); return b.clone().sub(a).cross(c.clone().sub(a)) }
  const nn = normal(face).normalize(), w = nn.dot(V(face, 0, a)), at = new Map(), key = v => `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`, tris = new Map()
  for (let t = 0; t < n; t++) {
    const tn = normal(t), area = tn.length()
    if (t !== face && (area < 1e-9 || tn.dot(nn) / area < 0.9995 || Math.abs(nn.dot(a) - w) > 0.05)) continue
    const ks = [a, b, c].map(key)
    tris.set(t, { area, ks, mid: a.clone().add(b).add(c).divideScalar(3), pts: [a.clone(), b.clone(), c.clone()] })
    ks.forEach(k => at.has(k) ? at.get(k).push(t) : at.set(k, [t]))
  }
  const seen = new Set([face]), q = [face], mid = new THREE.Vector3(), pts = []; let sum = 0
  while (q.length) {
    const t = tris.get(q.pop()); mid.addScaledVector(t.mid, t.area); sum += t.area; pts.push(...t.pts)
    for (const k of t.ks) for (const o of at.get(k)) if (!seen.has(o)) { seen.add(o); q.push(o) }
  }
  const x = meshMatrix(p, m)
  return { part: p.id, center: mid.divideScalar(sum || 1).applyMatrix4(x), normal: nn.clone().transformDirection(x), pts: pts.map(v => v.applyMatrix4(x)) }
}
export function joinFaces(a, b, ids = [a.part]) {
  const q = new THREE.Quaternion().setFromUnitVectors(a.normal, b.normal.clone().negate())
  for (const p of ids.map(part)) { rotateAbout(p, q, a.center); p.pos = new THREE.Vector3(...p.pos).add(b.center).sub(a.center).toArray() }
}
export function combine(ids) {
  const [p, ...rest] = ids.map(part), inv = partMatrix(p).invert()
  for (const o of rest) for (const m of o.meshes) {
    const pos = new THREE.Vector3(), q = new THREE.Quaternion()
    inv.clone().multiply(meshMatrix(o, m)).decompose(pos, q, new THREE.Vector3())
    p.meshes.push({ geo: m.geo, color: m.color, pos: pos.toArray(), quat: q.toArray() })
  }
  removeParts(rest.map(o => o.id))
}
export function separate(id) {
  const p = part(id), at = S.doc.parts.indexOf(p)
  const made = p.meshes.map((m, i) => {
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(); meshMatrix(p, m).decompose(pos, q, new THREE.Vector3())
    return { ...(p.sec && { sec: p.sec }), id: i ? uid() : p.id, name: i ? `${p.name} ${i + 1}` : p.name, color: m.color, pos: pos.toArray(), quat: q.toArray(), meshes: [{ geo: m.geo, color: m.color, pos: [0, 0, 0], quat: [0, 0, 0, 1] }] }
  })
  S.doc.parts.splice(at, 1, ...made); groupOf(id)?.parts.push(...made.slice(1).map(m => m.id))
}
export function removeParts(ids) {
  S.doc.parts = S.doc.parts.filter(p => !ids.includes(p.id))
  for (const s of S.doc.steps) { s.parts = s.parts.filter(x => !ids.includes(x.id)); s.hidden = (s.hidden || []).filter(x => !ids.includes(x)) }
  for (const g of S.doc.groups) g.parts = g.parts.filter(x => !ids.includes(x))
  tidyGroups()
}
export const unused = () => { const u = new Set(S.doc.steps.flatMap(s => s.parts.map(x => x.id))); return S.doc.parts.filter(p => !u.has(p.id)) }
