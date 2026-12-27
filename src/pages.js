// Lays the guide out as paper pages (plain HTML). The same pages are previewed on screen and turned into the PDF.
import { S, images, kinds, kindOf, stepState, autoNote, soft, ownParts, finished, section } from './model.js'
import { shotStep, shotAll, shotPart } from './scene.js'

export const PAPER = { letter: [816, 1056], a4: [794, 1123] }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const tick = () => new Promise(r => setTimeout(r))
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

export function totals() {
  const m = new Map()
  for (const s of S.doc.steps) for (const h of s.hardware) if (h.name.trim()) { const k = h.name.trim().toLowerCase(), o = m.get(k) || { name: h.name.trim(), qty: 0 }; o.qty += +h.qty || 0; m.set(k, o) }
  return [...m.values()]
}

const has = x => x.kind === 'image' || x.text.trim()
const isEmpty = p => !S.doc.items.some(x => x.on === p.id && has(x))
const num = (v, d) => isFinite(v) && v !== null ? +v : d, color = (c, d) => /^#[0-9a-f]{6}$/i.test(c) ? c : d, side = a => ['center', 'right'].includes(a) ? a : 'left'
/** What the maker put on one area of a sheet. */
export const itemsHTML = (on, mode) => S.doc.items.filter(x => x.on === on && (mode === 'edit' || has(x))).map(x => `<div class="it ${x.kind === 'image' ? 'pi' : 'te'}" data-item="${esc(x.id)}" style="left:${num(x.x, 0) * 100}%;top:${num(x.y, 0) * 100}%;width:${num(x.w, 0.5) * 100}%${x.kind === 'image' ? '' : `;font-size:${num(x.size, 20)}px;font-weight:${x.bold ? 700 : 400};text-align:${side(x.align)};color:${color(x.color, '#1a1a1a')}`}">${x.kind === 'image' ? `<img src="${esc(images.get(x.img) || '')}" draggable="false">` : `<div class="tx" data-ph="Type here">${esc(x.text)}</div>`}</div>`).join('')
/** A blank page goes by the first words on it. */
export const pageName = id => S.doc.items.find(x => x.on === id && x.kind === 'text' && x.text.trim())?.text.trim().slice(0, 40) || 'Blank page'
/** Size, colour and side of the guide's title and of all instructions. */
export function styleVars() {
  const { title: t = {}, note: n = {} } = S.doc.styles
  return `--tk:${num(t.size, 1)};--tc:${color(t.color, '#1a1a1a')};--ta:${side(t.align)};--tw:${t.bold === false ? 400 : 700};--nk:${num(n.size, 1)};--nc:${color(n.color, '#1a1a1a')};--na:${side(n.align)};--nw:${n.bold ? 700 : 400}`
}
/** mode: 'view'; 'edit', where words can be changed in place; or 'final' for the PDF, which leaves out blank pages. */
export async function build(progress = () => {}, mode = 'view') {
  const d = S.doc, [W, H] = PAPER[d.paper], inner = W - 112, ks = kinds(), title = d.title || 'Assembly guide', pages = [], list = [], final = mode === 'final'
  const can = (key, ph) => mode === 'edit' ? ` contenteditable="plaintext-only" spellcheck="false" data-edit="${esc(key)}" data-ph="${ph}"` : ''
  const layer = (on, x = 0, y = 0, w = W, h = H) => `<div class="layer" data-on="${esc(on)}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">${itemsHTML(on, mode)}</div>`
  const add = (name, on, cls, html, layers = layer(on)) => { list.push({ name, on }); pages.push(`<section class="page ${cls}">${html}${layers}</section>`) }
  const steps = d.steps.map((s, i) => ({ s, i })).filter(o => o.s.parts.length || o.s.note || o.s.hardware.length)
  const thumbs = new Map()
  for (const k of ks) { thumbs.set(k, shotPart(k.parts[0], 200, 136)); await tick() }

  const secs = d.sections, ids = new Set([...steps.map(o => o.s.id), ...secs.map(s => s.id)]), own = where => {
    for (const p of d.pages) if ((['cover', 'start'].includes(p.where) || ids.has(p.where) ? p.where : 'end') === where && !(final && isEmpty(p))) add(pageName(p.id), p.id, 'own', '')
  }
  if (d.cover) add('Cover', 'cover', 'cover', `
    <header>${d.logo ? `<img class="logo" src="${esc(d.logo)}">` : ''}<h1${can('title', 'Name your guide')}>${esc(mode === 'edit' ? d.title : title)}</h1>${d.intro || mode === 'edit' ? `<p class="intro"${can('intro', 'Add an introduction')}>${esc(d.intro)}</p>` : ''}</header>
    <img class="hero" src="${shotAll(inner, d.intro || d.logo ? 660 : 740)}">
    <footer><b${can('by', 'Made by')}>${esc(d.by)}</b><span>${d.parts.length} printed part${d.parts.length === 1 ? '' : 's'}, ${steps.length} step${steps.length === 1 ? '' : 's'}</span></footer>`)

  own('cover')
  const card = (k, n) => `<div class="part"><img src="${thumbs.get(k)}"><p><i>${k.label}</i><span>${esc(soft(k.name))}</span><b>${n}×</b></p></div>`
  if (d.partsPage) {
    const cards = secs.length ? [] : ks.map(k => card(k, k.parts.length))      // with sections, each lists its own
    const hw = totals(), need = hw.length ? `<div class="hw"><h3>You also need</h3><ul>${hw.map(h => `<li><b>${h.qty}×</b> ${esc(h.name)}</li>`).join('')}</ul></div>` : ''
    const cs = chunk(cards, 12)
    if (!cs.length && need) cs.push([])
    const room = cs.length && cs.at(-1).length <= 12 - 3 * Math.ceil((hw.length + 3) / 6)
    cs.forEach((c, i) => add('Parts', 'parts' + i, '', `${secs.length ? '' : '<h2>Parts</h2>'}<div class="parts">${c.join('')}</div>${i === cs.length - 1 && room ? need : ''}`))
    if (need && !room) add('Parts', 'parts' + cs.length, '', need)
  }

  const pic = { 1: [inner, H - 290], 2: [inner - 200, (H - 130) / 2 - 28], 4: [(inner - 28) / 2, (H - 148) / 2 - 118] }[d.perPage]
  const cells = []; let from0 = 0
  const slot = { 1: () => [56, 56, inner, H - 130], 2: j => [56, 56 + j * (H - 130) / 2, inner, (H - 130) / 2], 4: j => [56 + j % 2 * (inner + 28) / 2, 56 + (j >> 1) * ((H - 148) / 2 + 18), (inner - 28) / 2, (H - 148) / 2] }[d.perPage]
  const flush = () => {
    for (const c of chunk(cells.slice(from0), d.perPage)) add(c.length > 1 ? `Steps ${c[0].n} to ${c.at(-1).n}` : `Step ${c[0].n}`, c[0].id, `steps n${d.perPage}`, c.map(o => o.html).join(''), c.map((o, j) => layer(o.id, ...slot(j))).join(''))
    from0 = cells.length
  }
  /** A section opens with its name, the finished section and its parts. */
  const open = (sec, at) => {
    const ps = ownParts(sec.id), n = steps.filter(o => o.s.sec === sec.id).length, cards = d.partsPage ? ks.map(k => [k, k.parts.filter(p => p.sec === sec.id).length]).filter(([, n]) => n).map(([k, n]) => card(k, n)) : []
    const first = cards.slice(0, 6), rows = Math.ceil(first.length / 3), tall = Math.min(rows ? 540 : 700, H - 250 - rows * 236), from = sec.uses.map(u => section(u)?.name).filter(Boolean), s = n => n === 1 ? '' : 's'
    add(sec.name || 'Section', sec.id, 'section', `<p class="which">Section ${at + 1} of ${secs.length}</p><h2${can('section:' + sec.id, 'Name this section')}>${esc(sec.name)}</h2><img class="hero" style="height:${tall}px" src="${shotAll(inner, tall, 2, finished(sec.id))}"><p class="about">${[ps.length && `${ps.length} part${s(ps.length)}`, `${n} step${s(n)}`, from.length && `uses ${esc(from.join(', '))}`].filter(Boolean).join(', ')}</p><div class="parts">${first.join('')}</div>`)
    chunk(cards.slice(6), 12).forEach((c, i) => add((sec.name || 'Section') + ', more parts', `${sec.id}:${i}`, '', `<h2>${esc(sec.name)}, more parts</h2><div class="parts">${c.join('')}</div>`))
    own(sec.id)
  }
  const shown = secs.filter(x => ownParts(x.id).length || steps.some(o => o.s.sec === x.id)); let next = 0
  const upTo = id => { while (next < shown.length) { flush(); const x = shown[next++]; open(x, secs.indexOf(x)); if (x.id === id) return } }
  own('start')
  for (const { s, i } of steps) {
    if (s.sec && shown[next - 1]?.id !== s.sec) upTo(s.sec)
    progress(cells.length + 1, steps.length)
    const st = stepState(i), count = new Map()
    for (const p of st.news) { const k = kindOf(ks, p.id); count.set(k, (count.get(k) || 0) + 1) }
    const need = [...count].map(([k, n]) => `<li><img src="${thumbs.get(k)}"><b>${n}×</b> ${k.label}</li>`).join('')
    const hw = s.hardware.filter(h => h.name.trim()).map(h => `<li class="t"><b>${esc(h.qty)}×</b> ${esc(h.name)}</li>`).join('')
    const note = s.note ?? autoNote(i)
    cells.push({ id: s.id, n: cells.length + 1, html: `<article data-step="${cells.length + 1}"><img class="pic" style="width:${pic[0]}px;height:${pic[1]}px" src="${shotStep(i, ...pic)}">
      <div class="text"><strong>${cells.length + 1}</strong><ul class="need">${need}${st.guests.map(g => `<li class="t"><b>${esc(soft(g))}</b></li>`).join('')}${hw}</ul><p class="note"${can('note:' + s.id, 'Type an instruction')}>${esc(note)}</p>${s.tip ? `<p class="tip"${can('tip:' + s.id, 'Type a tip')}>${esc(s.tip)}</p>` : ''}</div></article>` })
    if (d.pages.some(p => p.where === s.id && !(final && isEmpty(p)))) { flush(); own(s.id) }
    await tick()
  }
  flush(); upTo(null); own('end')
  const from = d.cover ? 1 : 0
  const html = pages.map((p, i) => i < from ? p : p.replace(/<\/section>$/, `<div class="num"><span>${esc(title)}</span><span>${i + 1}</span></div></section>`)).join('')
  const accent = /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : '#d9472b'
  return { count: pages.length, list, w: W, h: H, title, html: `<!DOCTYPE html><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS(W, H, accent, d.paper)}</style>${html}` }
}

const CSS = (W, H, accent, paper) => `
@page{size:${paper === 'a4' ? 'A4' : 'letter'};margin:0}
*{box-sizing:border-box;margin:0;padding:0}
@media print{.page{height:${H - 1}px!important}}
html{${styleVars()}}
html,body{width:${W}px;background:#fff;color:#1a1a1a;font:15px/1.45 "Avenir Next","Segoe UI","Helvetica Neue",Helvetica,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{position:relative;width:${W}px;height:${H}px;padding:56px;overflow:hidden;break-after:page;background:#fff}
.page:last-of-type{break-after:auto}
img{display:block}
h1{font-size:calc(50px*var(--tk));line-height:1.05;font-weight:var(--tw);color:var(--tc);text-align:var(--ta);letter-spacing:-.015em;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
h2{font-size:32px;line-height:1.1;margin-bottom:26px}
.cover{display:flex;flex-direction:column;justify-content:space-between}
.logo{max-width:190px;max-height:72px;margin-bottom:22px}
.intro,.note,.tip,.tx{white-space:pre-wrap}.note{font-size:calc(1em*var(--nk));color:var(--nc);text-align:var(--na);font-weight:var(--nw)}
.layer{position:absolute;z-index:2;pointer-events:none}.it{position:absolute;pointer-events:auto;line-height:1.3;overflow-wrap:anywhere}.it img{width:100%}
.intro{font-size:18px;margin-top:14px;max-width:560px}
.hero{width:100%;min-height:0;object-fit:contain;flex:0 1 auto}
.cover footer{display:flex;justify-content:space-between;border-top:3px solid ${accent};padding-top:14px;font-size:16px}
.parts{display:grid;grid-template-columns:repeat(3,1fr);gap:22px 26px}
.part img{width:200px;height:136px;margin:0 auto 8px}
.part p{display:flex;gap:8px;align-items:flex-start;border-top:1.5px solid #1a1a1a;padding-top:8px;height:52px;overflow:hidden}
.part span{flex:1;min-width:0;line-height:1.25;overflow-wrap:anywhere}
.part i{font-style:normal;font-weight:700;width:22px;height:22px;border:1.5px solid #1a1a1a;border-radius:50%;text-align:center;line-height:20px;font-size:12px;flex:none}
.section h2{margin-bottom:16px;overflow-wrap:anywhere;max-height:71px;overflow:hidden}.section .hero{object-fit:contain}.which{color:${accent};font-weight:700;font-size:16px;margin-bottom:4px}.about{margin:12px 0 22px;font-size:16px;color:#444}
.hw{margin-top:30px}.hw h3{font-size:20px;margin-bottom:8px}.hw ul{columns:2;list-style:none}.hw li{padding:4px 0;break-inside:avoid}
.num{position:absolute;left:56px;right:56px;bottom:26px;display:flex;justify-content:space-between;font-size:12px;color:#666}
.steps article{display:flex;overflow:hidden}.pic{flex:0 1 auto;min-height:150px;object-fit:contain}.text{flex:none}
strong{display:block;font-size:54px;line-height:1;font-weight:700;color:${accent}}
.need{list-style:none;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:flex-end}
.need li{font-size:14px}.need img{width:76px;height:59px}.need .t{align-self:flex-end}
.tip{border:1.5px solid #1a1a1a;border-radius:6px;padding:8px 11px;font-size:14px}
.text{display:flex;flex-direction:column;gap:12px;overflow-wrap:anywhere}
.n1 article{flex-direction:column;gap:18px;height:${H - 130}px}
.n1 .text{display:grid;grid-template-columns:74px 1fr;gap:12px 14px;font-size:18px}.n1 strong{grid-row:1/9}.n1 .text>:not(strong){grid-column:2}
.n2 article{flex-direction:row-reverse;gap:18px;height:${(H - 130) / 2}px;padding-top:22px;border-top:1.5px solid #1a1a1a}
.n2 article:first-child{padding-top:0;border-top:0}
.n2 .text{width:182px;flex:none}.n2 .pic{flex:none}
.n4{display:grid;grid-template-columns:1fr 1fr;gap:18px 28px;align-content:start}
.n4 article{flex-direction:column;gap:8px;height:${(H - 148) / 2}px;position:relative}
.n4 .text{gap:7px;font-size:14px;line-height:1.35}.n4 strong{font-size:38px;position:absolute;top:0;left:0}.n4 .need img{width:52px;height:40px}.n4 .need li{font-size:13px}`
