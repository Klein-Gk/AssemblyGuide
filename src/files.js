// Reads STL, 3MF and STEP files into a flat list of parts, and packs/unpacks project files.
import * as THREE from 'three'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'

const UNIT = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 }
const PALETTE = ['#e8a33d', '#4f86c6', '#6aa86a', '#d0604f', '#8d77b8', '#4fa8a3', '#c98aa6', '#9a9488']
const nice = n => n.replace(/\.(stl|3mf|step|stp|obj)$/i, '').replace(/[_+]+/g, ' ').trim() || 'Part'

/** @returns {Promise<{parts:{name,color,positions:Float32Array,matrix:THREE.Matrix4,assembled?:THREE.Matrix4}[], title:string}>} */
export async function readModel(name, buf) {
  const ext = name.split('.').pop().toLowerCase()
  let parts
  if (ext === 'stl') parts = [{ name: nice(name), color: null, positions: readSTL(buf), matrix: new THREE.Matrix4() }]
  else if (ext === '3mf') parts = read3MF(buf, nice(name))
  else if (ext === 'step' || ext === 'stp') parts = await readSTEP(buf, nice(name))
  else throw new Error(`${name} isn't a 3MF, STL or STEP file.`)
  parts = parts.filter(p => p.positions.length >= 9)
  if (!parts.length) throw new Error(`No solid parts found in ${name}.`)
  return { parts, title: nice(name) }
}
export const paletteColor = i => PALETTE[i % PALETTE.length]

function readSTL(buf) {
  const v = new DataView(buf), n = buf.byteLength >= 84 ? v.getUint32(80, true) : -1
  if (n >= 0 && 84 + n * 50 <= buf.byteLength && (84 + n * 50 === buf.byteLength || !/^\s*solid/.test(strFromU8(new Uint8Array(buf, 0, 80), true)))) {
    const out = new Float32Array(n * 9)
    for (let i = 0; i < n; i++) for (let j = 0; j < 9; j++) out[i * 9 + j] = v.getFloat32(84 + i * 50 + 12 + j * 4, true)
    return out
  }
  const out = [], re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g, text = new TextDecoder().decode(buf)
  for (let m; (m = re.exec(text));) out.push(+m[1], +m[2], +m[3])
  return new Float32Array(out.slice(0, out.length - out.length % 9))
}

// 3MF transforms are row vectors: m00 m01 m02 m10 ... m30 m31 m32
function mat(s) {
  const m = new THREE.Matrix4(), a = (s || '').trim().split(/\s+/).map(Number)
  if (a.length === 12 && a.every(Number.isFinite))
    m.set(a[0], a[3], a[6], a[9], a[1], a[4], a[7], a[10], a[2], a[5], a[8], a[11], 0, 0, 0, 1)
  return m
}
const els = (n, tag) => [...n.getElementsByTagNameNS('*', tag)]
const attr = (e, local) => [...e.attributes].find(a => a.localName === local)?.value
const xml = t => new DOMParser().parseFromString(t, 'application/xml')

function readMesh(text) {
  const verts = [], tris = [], num = (s, k) => +(new RegExp(`(?:^|\\s)${k}=["']([^"']+)`).exec(s)?.[1])
  const fastV = /^\s*x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"/, fastT = /^\s*v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"/
  let first = null
  for (const m of text.matchAll(/<(?:\w+:)?(vertex|triangle)\s([^>]*)>/g)) {
    const s = m[2]
    if (m[1] === 'vertex') {
      const f = fastV.exec(s)
      f ? verts.push(+f[1], +f[2], +f[3]) : verts.push(num(s, 'x'), num(s, 'y'), num(s, 'z'))
    } else {
      const f = fastT.exec(s)
      f ? tris.push(+f[1], +f[2], +f[3]) : tris.push(num(s, 'v1'), num(s, 'v2'), num(s, 'v3'))
      if (first === null) first = s
    }
  }
  const out = new Float32Array(tris.length * 3)
  tris.forEach((t, i) => { out[i * 3] = verts[t * 3]; out[i * 3 + 1] = verts[t * 3 + 1]; out[i * 3 + 2] = verts[t * 3 + 2] })
  const pid = /\bpid="(\d+)"/.exec(first || '')?.[1], p1 = /\bp1="(\d+)"/.exec(first || '')?.[1]
  return { positions: out, pid, p1 }
}

function read3MF(buf, fallback) {
  const zip = unzipSync(new Uint8Array(buf))
  const find = p => { p = p.replace(/^\//, '').toLowerCase(); const k = Object.keys(zip).find(k => k.toLowerCase() === p); return k && strFromU8(zip[k]) }
  const root = /Target="([^"]+\.model)"/i.exec(find('_rels/.rels') || '')?.[1] || '3D/3dmodel.model'

  const models = new Map()
  const model = path => {
    path = path.replace(/^\//, '')
    if (models.has(path)) return models.get(path)
    const text = find(path)
    if (!text) throw new Error('This 3MF is missing its model data.')
    // pull the big mesh blocks out first, so only a small skeleton goes through the XML parser
    const meshes = []
    const d = xml(text.replace(/<((?:\w+:)?)mesh\b[^>]*>[\s\S]*?<\/\1mesh>/g, m => { meshes.push(m); return `<mesh i="${meshes.length - 1}"/>` }))
    const r = { unit: UNIT[d.documentElement.getAttribute('unit')] || 1, objects: new Map(), colors: new Map(), doc: d }
    for (const g of els(d, 'colorgroup')) r.colors.set(g.getAttribute('id'), els(g, 'color').map(c => c.getAttribute('color')))
    for (const g of els(d, 'basematerials')) r.colors.set(g.getAttribute('id'), els(g, 'base').map(c => c.getAttribute('displaycolor')))
    for (const o of els(d, 'object')) {
      const mi = els(o, 'mesh')[0]?.getAttribute('i')
      r.objects.set(o.getAttribute('id'), { el: o, raw: mi == null ? null : meshes[mi], comps: els(o, 'component') })
    }
    models.set(path, r)
    return r
  }

  // Bambu Studio / Orca extras: names, filament numbers, modifiers, assembly-view positions
  const names = new Map(), slots = new Map(), skip = new Set(), assembled = new Map()
  let filament = []
  try { filament = JSON.parse(find('Metadata/project_settings.config') || '{}').filament_colour || [] } catch {}
  const cfg = find('Metadata/model_settings.config')
  if (cfg) {
    const d = xml(cfg), meta = (e, k) => [...e.children].find(c => c.tagName === 'metadata' && c.getAttribute('key') === k)?.getAttribute('value')
    for (const o of d.querySelectorAll('object')) {
      const oid = o.getAttribute('id'), ps = [...o.children].filter(c => c.tagName === 'part')
      names.set(oid, meta(o, 'name')); slots.set(oid, meta(o, 'extruder'))
      for (const p of ps) {
        const k = oid + '/' + p.getAttribute('id')
        names.set(k, ps.length === 1 ? meta(o, 'name') || meta(p, 'name') : meta(p, 'name'))
        slots.set(k, meta(p, 'extruder') || meta(o, 'extruder'))
        if ((p.getAttribute('subtype') || 'normal_part') !== 'normal_part') skip.add(k)
      }
    }
    for (const a of d.querySelectorAll('assemble_item')) {
      const k = a.getAttribute('object_id')
      if (!assembled.has(k)) assembled.set(k, [])
      assembled.get(k)[+a.getAttribute('instance_id') || 0] = mat(a.getAttribute('transform'))
    }
  }

  const main = model(root), scale = new THREE.Matrix4().makeScale(main.unit, main.unit, main.unit), parts = [], cache = new Map()
  const walk = (path, id, m, top, name, asm) => {
    const src = model(path), o = src.objects.get(id)
    if (!o) return
    const t = o.el.getAttribute('type')
    if (t && t !== 'model' && t !== 'solidsupport' && t !== 'other' || t === 'support') return
    const key = top + '/' + id
    if (skip.has(key)) return
    name = names.get(key) || o.el.getAttribute('name') || name
    if (o.raw) {
      const ck = path + '#' + id
      if (!cache.has(ck)) cache.set(ck, readMesh(o.raw))
      const g = cache.get(ck)
      const fil = filament[(+(slots.get(key) || slots.get(top)) || 1) - 1]
      const own = src.colors.get(o.el.getAttribute('pid') ?? g.pid)?.[+(o.el.getAttribute('pindex') ?? g.p1 ?? 0)]
      const color = /^#[0-9a-f]{6}/i.exec(own || (cfg ? fil : '') || '')?.[0] || null
      parts.push({ name: nice(name || fallback), color, positions: g.positions, matrix: scale.clone().multiply(m), assembled: asm && scale.clone().multiply(asm) })
    }
    for (const c of o.comps) {
      const cm = mat(c.getAttribute('transform'))
      walk(attr(c, 'path') || path, c.getAttribute('objectid'), m.clone().multiply(cm), top, name, asm && asm.clone().multiply(cm))
    }
  }
  const seen = {}
  for (const it of els(main.doc, 'item')) {
    const id = it.getAttribute('objectid'), n = seen[id] = (seen[id] ?? -1) + 1
    walk(attr(it, 'path') || root, id, mat(it.getAttribute('transform')), id, names.get(id), assembled.get(id)?.[n])
  }
  return parts
}

let occt
function loadOcct() {
  return occt ||= new Promise((ok, bad) => {
    const s = document.createElement('script')
    s.src = 'occt-import-js.js'
    s.onload = () => window.occtimportjs({ locateFile: f => f }).then(ok, bad)
    s.onerror = () => bad(new Error("The STEP reader didn't load."))
    document.head.append(s)
  }).catch(e => { occt = null; throw e })
}
async function readSTEP(buf, fallback) {
  const r = (await loadOcct()).ReadStepFile(new Uint8Array(buf), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0005, angularDeflection: 0.25 })
  if (!r.success) throw new Error("That STEP file couldn't be read.")
  const names = new Map(), walk = (n, up) => { for (const i of n.meshes) names.set(i, n.name || up); n.children.forEach(c => walk(c, n.name || up)) }
  walk(r.root, '')
  return r.meshes.map((m, i) => {
    const p = m.attributes.position.array, ix = m.index.array, out = new Float32Array(ix.length * 3)
    for (let k = 0; k < ix.length; k++) for (let j = 0; j < 3; j++) out[k * 3 + j] = p[ix[k] * 3 + j]
    // the reader reports colour as 0-1 linear values
    const color = m.color ? '#' + new THREE.Color().setRGB(...m.color).getHexString() : null
    return { name: nice(m.name || names.get(i) || (r.meshes.length > 1 ? `${fallback} ${i + 1}` : fallback)), color, positions: out, matrix: new THREE.Matrix4() }
  })
}

// Project files: a zip holding doc.json and one raw float32 block per mesh
const TYPE = { jpg: 'image/jpeg', png: 'image/png' }
export function pack(json, geos, images = []) {
  const f = { 'doc.json': strToU8(json) }
  for (const [id, pos] of geos) f[`geo/${id}.bin`] = [new Uint8Array(pos.buffer, pos.byteOffset, pos.byteLength), { level: 1 }]
  for (const [name, url] of images) f[`img/${name}`] = [Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0)), { level: 0 }]
  return zipSync(f)
}
export function unpack(buf) {
  let z
  try { z = unzipSync(new Uint8Array(buf)) } catch {}
  if (!z?.['doc.json']) throw new Error("That isn't an Assembly Guide project.")
  const geos = new Map()
  for (const k in z) if (k.startsWith('geo/')) geos.set(k.slice(4, -4), new Float32Array(z[k].slice().buffer))
  const images = new Map()
  for (const k in z) {
    const name = k.slice(4), type = TYPE[name.split('.').pop()]; if (!k.startsWith('img/') || !type) continue
    let s = ''; for (let i = 0; i < z[k].length; i += 32768) s += String.fromCharCode(...z[k].subarray(i, i + 32768))
    images.set(name, `data:${type};base64,${btoa(s)}`)
  }
  return { doc: JSON.parse(strFromU8(z['doc.json'])), geos, images }
}
