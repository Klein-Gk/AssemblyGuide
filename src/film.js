// The animation: the same steps, played as one film. Every part simply travels from its start spot to its end spot.
import * as THREE from 'three'
import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import { S, stepState, standing, units, unitName, partsIn, stepsOf, autoNote, section, corners } from './model.js'
import { viewOf, measure, drawFilm } from './scene.js'

export const SHAPES = { wide: ['Wide (16:9)', 1920, 1080], square: ['Square', 1080, 1080], tall: ['Tall, for phones (9:16)', 1080, 1920] }
/** Choices for the whole film. A step can have its own `film`: { secs, pause, together, order, view }. */
export const settings = () => ({ secs: 1.6, captions: true, titles: true, spin: true, still: false, dark: false, shape: 'wide', view: null, ...S.doc.film })
export const told = () => S.doc.steps.map((s, i) => ({ s, i })).filter(o => o.s.parts.length || o.s.note || o.s.hardware.length)

const Q = q => new THREE.Quaternion(...q), ease = x => { x = Math.max(0, Math.min(1, x)); return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2 }, mix = (a, b, k) => a + (b - a) * k
const spot = (p, hot, off, quat) => ({ p, hot, pos: new THREE.Vector3(...p.pos).add(off || new THREE.Vector3()), quat: Q(quat || p.quat) })
const spots = list => new Map(list.map(o => [o.p.id, o]))

/** The moves of a step in the order they play. Parts that were set to move together stay together. */
export function movesOf(i, st = stepState(i, true)) {
  const s = S.doc.steps[i], f = s.film || {}, out = new Map()
  for (const u of units(st.moves.map(m => m.p.id), s.sec)) {
    const ms = st.moves.filter(m => u.ids.includes(m.p.id)); if (!ms.some(m => m.off.length() > 0.01 || (m.quat && Q(m.quat).angleTo(Q(m.p.quat)) > 0.001))) continue
    const x = s.parts.find(x => x.id === u.ids[0]), k = x.mv || [...ms[0].off.toArray(), ...(ms[0].quat || [])].map(n => n.toFixed(1)).join()
    if (!out.has(k)) out.set(k, { ids: [], names: [] }); out.get(k).ids.push(...u.ids); out.get(k).names.push(unitName(u))
  }
  const at = m => { const n = (f.order || []).findIndex(id => m.ids.includes(id)); return n < 0 ? Infinity : n }, list = [...out.values()]
  return list.map((m, n) => [m, at(m), n]).sort((a, b) => a[1] === b[1] ? a[2] - b[2] : a[1] - b[1]).map(([m]) => m)
}

/** Lays the whole film out in time: title cards, steps, and the finished model. All times in seconds. */
export function plan() {
  const o = settings(), segs = [], [, w, h] = SHAPES[o.shape] || SHAPES.wide, add = g => { g.t0 = segs.length ? segs.at(-1).t0 + segs.at(-1).dur : 0; segs.push(g) }, all = told(); let sec
  if (!all.length) return { o, segs, total: 0, w, h }
  if (o.titles && S.doc.title.trim()) add({ kind: 'card', key: 'title', i: all[0].i, dur: 2.6, title: S.doc.title, sub: S.doc.by && `By ${S.doc.by}` })
  for (const { s, i } of all) {
    const st = stepState(i, true), f = s.film || {}, secs = f.secs || o.secs, cut = !segs.some(g => g.kind === 'step') || s.sec !== sec
    if (cut && s.sec && o.titles) add({ kind: 'card', key: 'card:' + s.sec, i, dur: 2, title: section(s.sec).name, sub: /^Section \d+$/.test(section(s.sec).name) ? '' : `Section ${S.doc.sections.findIndex(x => x.id === s.sec) + 1}` })
    sec = s.sec
    const still = [...st.before.map(p => spot(p, 0)), ...st.base.map(p => spot(p, 1))], from = spots([...still, ...st.moves.map(m => spot(m.p, 1, m.off, m.quat))]), to = spots([...still, ...st.moves.map(m => spot(m.p, 1))])
    const text = { n: i + 1, note: s.note ?? autoNote(i, true), more: [s.hardware.filter(x => x.name).map(x => `${x.qty} × ${x.name}`).join(', '), s.tip].filter(Boolean).join('  ·  ') }
    const trans = 0.8, moves = movesOf(i, st); let at = trans + 0.45
    // Long instructions get time to be read before things start to move.
    const n = f.together ? Math.min(1, moves.length) : moves.length, run = n * secs + Math.max(0, n - 1) * 0.3, read = o.captions ? `${text.note} ${text.more}`.split(/\s+/).length / 3 + 1 : 0, spare = Math.max(0, read - at - run - 0.6); at += spare / 2
    for (const m of moves) { m.at = at; m.secs = secs; if (!f.together) at += secs + 0.3 }
    add({ kind: 'step', key: 'step:' + s.id, i, sec, dur: trans + 0.45 + run + 0.6 + spare + (f.pause || 0), cut, trans, from, to, moves, text })
  }
  const [a, n] = stepsOf(sec), done = spots(partsIn(sec).map(p => standing(p, a + n)).filter(Boolean).map(p => spot(p, 0)))
  add({ kind: 'end', key: 'end', i: all.at(-1).i, sec, dur: o.spin ? 7 : 2, trans: 0.9, from: done, to: done, moves: [] })
  const reel = { o, segs, w, h, total: segs.at(-1).t0 + segs.at(-1).dur }
  for (const g of segs) if (g.from) g.pts = [...g.from.values(), ...(g.moves.length ? g.to.values() : [])].flatMap(x => corners({ ...x.p, pos: x.pos.toArray(), quat: x.quat.toArray() }))
  aim(reel); return reel
}
/** The view for a step: turned by hand here, or else the same as its picture in the PDF. */
export function filmView(i, end) {
  const o = settings(), s = S.doc.steps[i], all = o.view || { ...S.doc.view, zoom: 1, px: 0, py: 0 }
  if (end || o.still || !s) return all
  if (s.film?.view) return s.film.view
  const v = viewOf(i); return s.closeup ? v : { ...v, zoom: 1, px: 0, py: 0 }
}
/** Works out where the camera is for each part of the film. */
export function aim(reel) {
  const { o, w, h } = reel, low = o.captions ? 0.23 : 0.09, top = 0.09
  const cam = (v, pts) => {
    const m = measure([], v, pts), c = m.b.getCenter(new THREE.Vector3()), s = m.b.getSize(new THREE.Vector3()), hh = Math.max(s.y / 2 / (1 - low - top), s.x / 2 / 0.86 * h / w, 0.5) / v.zoom
    c.x += v.px * hh; c.y += (v.py - (low - top)) * hh
    return { az: v.az, el: v.el, hh, far: s.length() * 2 + 100, c: new THREE.Vector3().addScaledVector(m.right, c.x).addScaledVector(m.up, c.y).addScaledVector(m.d, c.z) }
  }
  for (const g of reel.segs) if (g.from) {
    const v = filmView(g.i, g.kind === 'end')
    g.cam = cam(v, o.still ? reel.segs.filter(x => x.from && x.sec === g.sec).flatMap(x => x.pts) : g.pts)
    if (g.kind === 'end' && o.spin) {      // room for the model from every side while it turns
      const box = new THREE.Box3().setFromPoints(g.pts), mid = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()); let hh = 0
      for (let k = 0; k < 16; k++) { const m = measure([], { ...v, az: v.az + k * Math.PI / 8 }, g.pts), c = [mid.dot(m.right), mid.dot(m.up)]; hh = Math.max(hh, Math.max(m.b.max.y - c[1], c[1] - m.b.min.y) / 0.82, Math.max(m.b.max.x - c[0], c[0] - m.b.min.x) / 0.86 * h / w) }
      g.cam.c = mid; g.cam.hh = Math.max(hh, 0.5) / v.zoom
    }
  }
}
const between = (a, b, k) => ({ az: a.az + (((b.az - a.az + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * k, el: mix(a.el, b.el, k), hh: a.hh * (b.hh / a.hh) ** k, far: Math.max(a.far, b.far) + a.c.distanceTo(b.c), c: a.c.clone().lerp(b.c, k) })
export const segAt = (reel, t) => reel.segs.findLast(g => t >= g.t0) || reel.segs[0]

/** Everything to draw at time t. */
export function frameAt(reel, t) {
  const g = segAt(reel, t), u = Math.min(g.dur, t - g.t0), dark = reel.o.dark
  if (g.kind === 'card') return { dark, items: [], card: g, alpha: ease(u / 0.5) * ease((g.dur - u) / 0.4) }
  const prev = reel.segs[reel.segs.indexOf(g) - 1], was = !g.cut && prev?.to ? prev : null, k = ease(u / g.trans), items = []
  if (k < 1) {      // from the end of the last step to the start of this one: new parts grow in, parts no longer shown shrink away
    for (const [id, b] of g.from) { const a = was?.to.get(id); items.push(a ? { p: b.p, pos: a.pos.clone().lerp(b.pos, k), quat: a.quat.clone().slerp(b.quat, k), hot: mix(a.hot, b.hot, k), scale: 1 } : { ...b, scale: k }) }
    if (was) for (const [id, a] of was.to) if (!g.from.has(id)) items.push({ ...a, scale: 1 - k })
  } else for (const [id, a] of g.from) {
    const m = g.moves.find(m => m.ids.includes(id)), e = m ? ease((u - m.at) / m.secs) : 0, b = g.to.get(id)
    items.push({ p: a.p, pos: a.pos.clone().lerp(b.pos, e), quat: a.quat.clone().slerp(b.quat, e), hot: a.hot, scale: 1 })
  }
  let cam = was && k < 1 ? between(was.cam, g.cam, k) : g.cam
  if (g.kind === 'end' && reel.o.spin && k === 1) cam = { ...cam, az: cam.az + 2 * Math.PI * ease((u - g.trans) / (g.dur - g.trans - 0.6)) }
  const text = reel.o.captions && g.text, old = reel.o.captions && was?.text      // the words change over during the first half second
  return { dark, items, cam, text: u < 0.25 && old ? old : text, alpha: old && u < 0.25 ? 1 - u / 0.25 : g.kind === 'end' ? 0 : Math.min(1, (u - (old ? 0.25 : 0)) / 0.3) }
}

// ---------- the video file
const FPS = 30
export const canMake = () => typeof VideoEncoder === 'function' && typeof VideoFrame === 'function'
const breathe = () => new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); ok() }; c.port2.postMessage(0) })      // unlike a timer, not slowed down when the window is hidden
/** Draws every frame and packs them into an MP4. progress(share) returns false to stop; then the result is null. */
export async function makeVideo(progress) {
  const reel = plan(), { w, h } = reel, base = { width: w, height: h, bitrate: 8e6, framerate: FPS }; let conf = null, kind
  for (const [codec, k] of [['avc1.640028', 'avc'], ['avc1.4d0028', 'avc'], ['avc1.42e028', 'avc'], ['vp09.00.40.08', 'vp9']]) {
    const c = { ...base, codec, ...(k === 'avc' && { avc: { format: 'avc' } }) }
    if ((await VideoEncoder.isConfigSupported(c).catch(() => null))?.supported) { conf = c; kind = k; break }
  }
  if (!conf) throw new Error('This computer can’t make MP4 videos.')
  const mux = new Muxer({ target: new ArrayBufferTarget(), video: { codec: kind, width: w, height: h, frameRate: FPS }, fastStart: 'in-memory' }); let bad = null
  const enc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: e => { bad = e } }); enc.configure(conf)
  const canvas = document.createElement('canvas'), count = Math.ceil(reel.total * FPS); canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d', { alpha: false })
  try {
    for (let n = 0; n < count; n++) {
      if (bad) throw bad
      drawFilm(frameAt(reel, n / FPS), ctx, w, h, true)
      const f = new VideoFrame(canvas, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); enc.encode(f, { keyFrame: n % (FPS * 2) === 0 }); f.close()
      if (n % 4 === 0 && progress(n / count) === false) return null
      do await breathe(); while (enc.encodeQueueSize > 6 && !bad)
    }
    await enc.flush(); if (bad) throw bad
    mux.finalize(); return new Uint8Array(mux.target.buffer)
  } finally { if (enc.state !== 'closed') enc.close() }
}
