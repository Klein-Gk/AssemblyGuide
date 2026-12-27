// Draws parts as clean technical illustrations: flat light plus ink outlines, always without perspective.
import * as THREE from 'three'
import { acceleratedRaycast } from 'three-mesh-bvh'
import { S, geos, corners, meshMatrix, stepState, kinds, kindOf, box, VIEW, part } from './model.js'
THREE.Mesh.prototype.raycast = acceleratedRaycast

const scene = new THREE.Scene(), root = new THREE.Group(), sun = new THREE.DirectionalLight(0xffffff, 1.7)
scene.add(root, new THREE.HemisphereLight(0xffffff, 0xb9bcc4, 2.1), sun, sun.target)
export const extras = new THREE.Scene()     // handles and highlights: never outlined, never exported
export const camera = new THREE.OrthographicCamera()
camera.up.set(0, 0, 1)

const gmat = new THREE.ShaderMaterial({
  uniforms: { id: { value: 0 } }, side: THREE.DoubleSide, blending: THREE.NoBlending,
  vertexShader: 'varying vec3 n; void main(){ n = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'uniform float id; varying vec3 n; void main(){ gl_FragColor = vec4(normalize(n) * .5 + .5, id); }'
})
const ink = new THREE.ShaderMaterial({
  uniforms: { g: { value: null }, d: { value: null }, px: { value: new THREE.Vector2() }, w: { value: 1 }, depth: { value: 1 } },
  transparent: true, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D g, d; uniform vec2 px; uniform float w, depth; varying vec2 u;
    float e(vec2 o, inout float strong){
      vec4 c = texture2D(g, u), a = texture2D(g, u + o), b = texture2D(g, u - o);
      for (int i = 0; i < 1; i++) { if (a.a > 0. && a.a < .5) strong = 1.; if (b.a > 0. && b.a < .5) strong = 1.; if (c.a > 0. && c.a < .5) strong = 1.; }
      float id = step(.002, abs(a.a - b.a));
      float n = smoothstep(.35, .6, length(a.rgb - b.rgb) * 2.) * step(.001, min(a.a, b.a));
      float z = texture2D(d, u).r, l = abs(texture2D(d, u + o).r + texture2D(d, u - o).r - 2. * z) * depth;
      return max(max(id, n), smoothstep(5., 9., l));
    }
    void main(){ float s = 0., k = max(e(vec2(px.x * w, 0.), s), e(vec2(0., px.y * w), s));
      gl_FragColor = vec4(vec3(.1), k * mix(.38, .95, s)); }`
})
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ink), flat = new THREE.Scene(); flat.add(quad); quad.frustumCulled = false

function make(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
  r.setClearColor(0xffffff); r.autoClear = false
  const t = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) })
  return { r, t }
}
let live, off
const VIEW_BG = 0x2f2f32      // the dark viewer; the PDF is always drawn on white
export function start(canvas) { live = make(canvas); live.r.setClearColor(VIEW_BG); off = make(document.createElement('canvas')) }

function draw({ r, t }, w, h, line, withExtras) {     // w and h in device pixels
  w = Math.round(w); h = Math.round(h)
  if (r.domElement.width !== w || r.domElement.height !== h) { r.setPixelRatio(1); r.setSize(w, h, false); t.setSize(w, h) }
  r.setRenderTarget(null); r.clear(); r.render(scene, camera)
  const color = r.getClearColor(new THREE.Color()).clone()
  scene.overrideMaterial = gmat
  r.setRenderTarget(t); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, camera); r.setRenderTarget(null); r.setClearColor(color, 1)
  scene.overrideMaterial = null
  ink.uniforms.g.value = t.texture; ink.uniforms.d.value = t.depthTexture
  ink.uniforms.px.value.set(1 / w, 1 / h); ink.uniforms.w.value = line
  ink.uniforms.depth.value = (camera.far - camera.near) / ((camera.right - camera.left) / w * line)   // depth step measured in pixels
  r.render(flat, camera)
  if (withExtras) { r.clearDepth(); r.render(extras, camera) }
}

// ---------- parts on stage
const stage = new Map()
const mats = new Map()
const material = c => { if (!mats.has(c)) mats.set(c, new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })); return mats.get(c) }
function paint(c, mode, hot) {      // mode: new, old, plain, or film with hot from 0 (already there) to 1 (new)
  const look = S.doc.look, k = new THREE.Color(c), h = {}
  if (mode === 'film') { if (look === 'line') k.set('#ffffff'); else if (look === 'highlight') k.set('#dcdcd8').lerp(new THREE.Color(S.doc.accent), Math.round(hot * 12) / 12) }
  else if (mode === 'plain' && look !== 'line') {}
  else if (look === 'line') k.set(mode !== 'old' ? '#ffffff' : '#f1f1ef')
  else if (look === 'highlight') k.set(mode === 'new' ? S.doc.accent : '#dcdcd8')
  k.getHSL(h, THREE.SRGBColorSpace); if (h.l < 0.3) k.setHSL(h.h, h.s, 0.3, THREE.SRGBColorSpace)   // keep black parts readable against the ink
  if (look === 'real' && mode === 'old') k.lerp(new THREE.Color('#e9e9e6'), 0.62)
  return material('#' + k.getHexString())
}
export function object(p) {
  let g = stage.get(p.id)
  const key = p.meshes.map(m => m.geo).join()
  if (g && g.userData.key !== key) { root.remove(g); g = null }
  if (!g) {
    g = new THREE.Group(); g.userData = { key, id: p.id }
    p.meshes.forEach((m, i) => {
      const o = new THREE.Mesh(geos.get(m.geo).geo); o.position.set(...m.pos); o.quaternion.set(...m.quat); o.userData = { part: p.id, i }
      o.onBeforeRender = (a, b, c, d, mat) => { if (mat === gmat) { gmat.uniforms.id.value = o.userData.gid; gmat.uniformsNeedUpdate = true } }
      g.add(o)
    })
    root.add(g); stage.set(p.id, g)
  }
  return g
}
/** items: [{ p, off?, mode }]. Anything not listed is hidden. */
function pose(items) {
  for (const g of stage.values()) g.visible = false
  items.forEach(({ p, off, mode, hot, scale = 1 }, i) => {
    const g = object(p); g.visible = scale > 0.001; g.scale.setScalar(Math.max(scale, 0.001))
    g.position.set(...p.pos); g.quaternion.set(...p.quat); if (off) g.position.add(off)
    g.children.forEach((o, j) => { o.material = paint(p.meshes[j].color, mode, hot); o.userData.gid = ((mode === 'old' ? 130 : 1) + (i % 120)) / 255 })
    g.updateMatrixWorld(true)
  })
}

// ---------- camera
export const viewDir = v => new THREE.Vector3(Math.cos(v.el) * Math.sin(v.az), -Math.cos(v.el) * Math.cos(v.az), Math.sin(v.el))
export function measure(items, v, points = []) {
  const d = viewDir(v), right = new THREE.Vector3(Math.cos(v.az), Math.sin(v.az), 0), up = d.clone().cross(right), b = new THREE.Box3()
  for (const { p, off } of items) for (const c of corners(p)) { if (off) c.add(off); b.expandByPoint(new THREE.Vector3(c.dot(right), c.dot(up), c.dot(d))) }
  for (const c of points) b.expandByPoint(new THREE.Vector3(c.dot(right), c.dot(up), c.dot(d)))
  if (b.isEmpty()) b.set(new THREE.Vector3(-50, -50, -50), new THREE.Vector3(50, 50, 50))
  return { b, right, up, d }
}
/** Like measure, but follows the real outline of every part instead of its box, so pictures can fill their space. */
function outline(items, v, points) {
  const m = measure([], v), b = new THREE.Box3(), ax = [m.right, m.up, m.d], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const { p, off } of items) for (const g of p.meshes) {
    const { pos } = geos.get(g.geo), e = meshMatrix(p, g).elements
    // each axis as a plain dot product in the mesh's own space: quick even for big scans
    const k = ax.map(a => [a.x * e[0] + a.y * e[1] + a.z * e[2], a.x * e[4] + a.y * e[5] + a.z * e[6], a.x * e[8] + a.y * e[9] + a.z * e[10], a.x * (e[12] + (off?.x || 0)) + a.y * (e[13] + (off?.y || 0)) + a.z * (e[14] + (off?.z || 0))])
    for (let i = 0; i < pos.length; i += 3) for (let j = 0; j < 3; j++) { const c = k[j], s = pos[i] * c[0] + pos[i + 1] * c[1] + pos[i + 2] * c[2] + c[3]; if (s < lo[j]) lo[j] = s; if (s > hi[j]) hi[j] = s }
  }
  if (lo[0] === Infinity) return m
  b.min.fromArray(lo); b.max.fromArray(hi)
  for (const c of points) b.expandByPoint(new THREE.Vector3(c.dot(m.right), c.dot(m.up), c.dot(m.d)))
  return { ...m, b }
}
/** pad: space to leave at the sides and at top and bottom, in pixels. Without it, a margin is used. */
export function aim(m, v, w, h, margin = 1.14, pad) {
  const c = m.b.getCenter(new THREE.Vector3()), s = m.b.getSize(new THREE.Vector3())
  const hh = pad ? Math.max(s.y / 2 * h / (h - 2 * pad[1]), s.x / 2 * h / (w - 2 * pad[0]), 0.01) / v.zoom : Math.max(s.y / 2, s.x / 2 * h / w, 0.5) * margin / v.zoom
  c.x += v.px * hh; c.y += v.py * hh
  from(m, c, hh, w / h, s.length() * 2 + 100)
}
/** Points the camera. c is what it looks at, measured along the view's own three directions; hh is half the height it takes in. */
function from(m, c, hh, wide, far) {
  camera.left = -hh * wide; camera.right = hh * wide; camera.top = hh; camera.bottom = -hh; camera.near = 0; camera.far = far * 2
  camera.position.set(0, 0, 0).addScaledVector(m.right, c.x).addScaledVector(m.up, c.y).addScaledVector(m.d, c.z + far)
  camera.up.copy(m.up); camera.lookAt(camera.position.clone().sub(m.d)); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true)
  sun.position.copy(m.d).addScaledVector(m.right, -0.55).addScaledVector(m.up, 0.75); sun.target.position.set(0, 0, 0)
}

// ---------- arrows and letters, drawn on top in 2D
function overlay(ctx, st, w, h, k, t, dark) {
  const P = v => { const q = v.clone().project(camera); return [(q.x + 1) / 2 * w, (1 - q.y) / 2 * h] }
  ctx.lineCap = ctx.lineJoin = 'round'
  if (t > 0.98) for (const m of st.moves) if (m.arrow) {
    const [a, b] = m.arrow.map(P), len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 6 * k) continue
    const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], hd = Math.min(11 * k, len * 0.5)
    const body = () => {
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(b[0] - u[0] * hd * 0.8, b[1] - u[1] * hd * 0.8); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(...b); ctx.lineTo(b[0] - u[0] * hd - u[1] * hd * 0.6, b[1] - u[1] * hd + u[0] * hd * 0.6); ctx.lineTo(b[0] - u[0] * hd + u[1] * hd * 0.6, b[1] - u[1] * hd - u[0] * hd * 0.6); ctx.closePath(); ctx.stroke(); ctx.fill()
    }
    ctx.strokeStyle = ctx.fillStyle = '#fff'; ctx.lineWidth = 7 * k; body()
    ctx.strokeStyle = ctx.fillStyle = S.doc.accent; ctx.lineWidth = 3 * k; body()
  }
  if (!S.doc.labels) return
  const ks = kinds(), done = new Set(), r = 11 * k
  for (const p of st.news) {
    const kind = kindOf(ks, p.id); if (done.has(kind)) continue; done.add(kind)
    const mv = st.moves.find(m => m.p.id === p.id), off = mv?.off, pts = corners(mv ? turned(mv, t) : p).map(c => P(off ? c.add(off.clone().multiplyScalar(t)) : c)), xs = pts.map(q => q[0]), ys = pts.map(q => q[1])
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
    const x = cx < w * 0.42 ? Math.max(r * 1.4, Math.min(...xs) - r * 1.5) : Math.min(w - r * 1.4, Math.max(...xs) + r * 1.5), y = Math.max(r * 1.4, cy - (Math.max(...ys) - Math.min(...ys)) * 0.25)
    if (dark) { ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 3.4 * k; ctx.beginPath(); ctx.moveTo(cx + (x - cx) * 0.35, cy + (y - cy) * 0.35); ctx.lineTo(x, y); ctx.stroke() }
    ctx.strokeStyle = dark ? '#f2f2f2' : '#1a1a1a'; ctx.lineWidth = 1.3 * k; ctx.beginPath(); ctx.moveTo(cx + (x - cx) * 0.35, cy + (y - cy) * 0.35); ctx.lineTo(x, y); ctx.stroke()
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke()
    ctx.fillStyle = '#1a1a1a'; ctx.font = `700 ${13 * k}px "Avenir Next", "Segoe UI", Helvetica, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(kind.label, x, y + 0.7 * k)
  }
}

/** The part as it is turned at its starting spot (t = 1), at its end spot (t = 0), or between. */
const turned = (m, t) => m.quat ? { ...m.p, quat: new THREE.Quaternion(...m.p.quat).slerp(new THREE.Quaternion(...m.quat), t).toArray() } : m.p
const tips = st => st.moves.flatMap(m => m.arrow ? [m.arrow[1]] : [])
const items = (st, t = 1) => [
  ...st.before.map(p => ({ p, mode: 'old' })), ...st.base.map(p => ({ p, mode: 'new' })),
  ...st.moves.map(m => ({ p: turned(m, t), off: m.off.clone().multiplyScalar(t), mode: 'new' }))
]
export const allItems = (ps = S.doc.parts) => ps.map(p => ({ p, mode: 'plain' }))
/** A step's own view if it was turned by hand; otherwise the shared one, swung round when the part would come in from behind. */
export function viewOf(i) {
  const s = S.doc.steps[i], v = S.doc.view
  if (s?.view) return s.view
  if (!s || S.doc.fixedView) return v
  const d = new THREE.Vector3(); for (const m of stepState(i).moves) if (m.off.lengthSq()) d.add(m.off.clone().normalize())
  if (d.lengthSq() < 0.01 || d.normalize().dot(viewDir(v)) > -0.15) return v
  return Math.abs(d.z) > 0.7 ? { ...v, el: -v.el } : { ...v, az: v.az + Math.PI }
}

// ---------- live view
/** what: { step, t } or { arrange: true, frame } */
export function show(what, canvas, over, view, frame) {
  const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return
  const dpr = window.devicePixelRatio || 1, ctx = over.getContext('2d'); live.r.setClearColor(VIEW_BG)
  over.width = w * dpr; over.height = h * dpr
  if (what.step != null) {
    const st = stepState(what.step), it = items(st, what.t ?? 1)
    frame ||= measure(items(st), view, tips(st)); ghosts(what.t === 1 ? st.moves : [])
    pose(it); aim(frame, view, w, h, 1.36); draw(live, w * dpr, h * dpr, dpr * 0.75, true)
    ctx.scale(dpr, dpr); overlay(ctx, st, w, h, 1.15, what.t ?? 1, true)
  } else { ghosts([]); pose(allItems(what.parts)); aim(frame, view, w, h, 1.3); draw(live, w * dpr, h * dpr, dpr * 0.75, true) }
  return frame
}

// ---------- pictures for the PDF
function snap(it, v, w, h, k, st, pad, dark) {      // always fills the picture, whatever the zoom on screen
  off.r.setClearColor(dark ? VIEW_BG : 0xffffff)
  pose(it); aim(outline(it, v, st ? tips(st) : []), v, w, h, 1, pad); draw(off, w * k * 2, h * k * 2, k * 1.5, false)
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = w * k; c.height = h * k
  x.imageSmoothingQuality = 'high'; x.drawImage(off.r.domElement, 0, 0, c.width, c.height)
  if (st) { x.scale(k, k); overlay(x, st, w, h, Math.max(0.85, Math.min(1.25, w / 420)), 1, dark) }
  return c.toDataURL('image/jpeg', 0.92)
}
export const shotStep = (i, w, h, k = 2, dark) => { const st = stepState(i), v = viewOf(i), r = Math.max(0.85, Math.min(1.25, w / 420)) * 11; return snap(items(st), S.doc.steps[i].closeup ? v : { ...v, zoom: 1, px: 0, py: 0 }, Math.round(w), Math.round(h), k, k > 1 || w > 200 ? st : null, S.doc.labels ? [r * 2.6, r * 0.7] : [6, 6], dark) }
export const shotAll = (w, h, k = 2, ps, dark) => snap(allItems(ps), { ...S.doc.view, zoom: 1, px: 0, py: 0 }, Math.round(w), Math.round(h), k, null, [3, 3], dark)
export const shotPart = (p, w, h, k = 2, dark) => {
  return snap([{ p: { ...p, pos: [0, 0, 0] }, mode: 'plain' }], VIEW, w, h, k, null, [3, 3], dark)
}

// ---------- frames of the film
/** Draws one frame. On screen the parts go to the viewer and the words to the canvas above it; for the file, both go into ctx. */
export function drawFilm(f, ctx, W, H, file) {
  const to = file ? off : live, k = file ? 2 : 1; to.r.setClearColor(f.dark ? VIEW_BG : 0xffffff)
  if (f.cam) {
    const d = viewDir(f.cam), right = new THREE.Vector3(Math.cos(f.cam.az), Math.sin(f.cam.az), 0), m = { d, right, up: d.clone().cross(right) }, c = f.cam.c
    from(m, new THREE.Vector3(c.dot(m.right), c.dot(m.up), c.dot(d)), f.cam.hh, W / H, f.cam.far)
  }
  pose(f.items.map(o => ({ p: { ...o.p, pos: o.pos.toArray(), quat: o.quat.toArray() }, mode: 'film', hot: o.hot, scale: o.scale }))); draw(to, W * k, H * k, Math.max(1, Math.min(W, H) * k / 720), false)
  if (file) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(off.r.domElement, 0, 0, W, H) } else ctx.clearRect(0, 0, W, H)
  words(ctx, f, W, H)
}
/** A small picture of a frame, for the timeline. */
export function filmThumb(f, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; drawFilm(f, c.getContext('2d'), w, h, true); return c.toDataURL('image/jpeg', 0.85)
}
const FONT = '"Avenir Next", "Segoe UI", Helvetica, sans-serif'
/** Breaks text into lines that fit, making it smaller if it would need more than `most` lines. */
function lines(ctx, text, weight, size, wide, most) {
  for (let s = size; ; s *= 0.92) {
    ctx.font = `${weight} ${s}px ${FONT}`; const out = []
    for (const par of text.split('\n')) { let l = ''; for (const w of par.trim().split(/\s+/)) { const n = l ? l + ' ' + w : w; if (l && ctx.measureText(n).width > wide) { out.push(l); l = w } else l = n } if (l) out.push(l) }
    if ((out.length <= most && out.every(l => ctx.measureText(l).width <= wide)) || s < size * 0.35) return { out: out.slice(0, Math.floor(most * size / s)), s, font: ctx.font }
  }
}
function words(ctx, f, W, H) {
  const k = Math.min(W, H) / 1080, main = f.dark ? '#f4f4f4' : '#1a1a1a', soft = f.dark ? '#b9b9be' : '#5c5c62'; if (!(f.alpha > 0) || !(f.card || f.text)) return
  ctx.save(); ctx.globalAlpha = Math.min(1, f.alpha); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  const put = (t, y) => { ctx.font = t.font; for (const l of t.out) { ctx.fillText(l, W / 2, y + t.s * 0.62); y += t.s * 1.25 } return y }
  if (f.card) {
    const t = lines(ctx, f.card.title, 700, 92 * k, W * 0.82, 4), sub = f.card.sub && lines(ctx, f.card.sub, 500, 40 * k, W * 0.82, 2), tall = t.out.length * t.s * 1.25 + (sub ? 34 * k + sub.out.length * sub.s * 1.25 : 0)
    ctx.fillStyle = main; const y = put(t, (H - tall) / 2); if (sub) { ctx.fillStyle = soft; put(sub, y + 34 * k) }
  } else if (f.text.note || f.text.more) {
    const top = H * 0.785, r = 25 * k, note = lines(ctx, f.text.note || '', 600, 37 * k, W * 0.86, 2), more = f.text.more && lines(ctx, f.text.more, 500, 27 * k, W * 0.86, 1)
    ctx.fillStyle = S.doc.accent; ctx.beginPath(); ctx.roundRect(W / 2 - r * (f.text.n > 99 ? 1.5 : 1.15), top, r * (f.text.n > 99 ? 3 : 2.3), r * 1.9, r * 0.95); ctx.fill()
    const c = new THREE.Color(S.doc.accent).getHSL({}, THREE.SRGBColorSpace); ctx.fillStyle = c.l > 0.7 ? '#1a1a1a' : '#fff'; ctx.font = `700 ${29 * k}px ${FONT}`; ctx.fillText(f.text.n, W / 2, top + r * 0.99)
    ctx.fillStyle = main; const y = put(note, top + r * 1.9 + 10 * k); if (more) { ctx.fillStyle = soft; put(more, y + 3 * k) }
  }
  ctx.restore()
}

// End spots: see-through copies, on screen only. They live with the handles, so they can never reach the PDF.
const ghost = new THREE.Group(), gmatl = new THREE.MeshBasicMaterial({ color: '#4aa3ff', transparent: true, opacity: 0.3, depthWrite: false })
extras.add(ghost)
function ghosts(moves) {
  ghost.clear()
  for (const { p } of moves) for (const m of p.meshes) {
    const o = new THREE.Mesh(geos.get(m.geo).geo, gmatl); o.matrixAutoUpdate = false; o.matrix.copy(meshMatrix(p, m)); o.userData.part = p.id; ghost.add(o)
  }
  ghost.updateMatrixWorld(true)
}
const ray = new THREE.Raycaster()
export function pickEnd(x, y, w, h) {
  ray.setFromCamera(new THREE.Vector2(x / w * 2 - 1, 1 - y / h * 2), camera); ray.firstHitOnly = false
  return ray.intersectObjects(ghost.children, false)[0]?.object.userData.part
}
export function pick(x, y, w, h) {
  ray.setFromCamera(new THREE.Vector2(x / w * 2 - 1, 1 - y / h * 2), camera); ray.firstHitOnly = false
  const hit = ray.intersectObjects(root.children.filter(g => g.visible), true)[0]
  return hit && { part: part(hit.object.userData.part), mesh: part(hit.object.userData.part)?.meshes[hit.object.userData.i], face: hit.faceIndex }
}
export function forget() { for (const g of stage.values()) root.remove(g); stage.clear() }
