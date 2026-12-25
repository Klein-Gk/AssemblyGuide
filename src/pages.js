// Lays the guide out as paper pages (plain HTML). The same pages are previewed on screen and turned into the PDF.
import { S, kinds, kindOf, stepState, autoNote, soft } from './model.js'
import { shotStep, shotAll, shotPart } from './scene.js'

export const PAPER = { letter: [816, 1056], a4: [794, 1123] }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const br = s => esc(s).replace(/\n/g, '<br>')
const tick = () => new Promise(r => setTimeout(r))
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

export function totals() {
  const m = new Map()
  for (const s of S.doc.steps) for (const h of s.hardware) if (h.name.trim()) { const k = h.name.trim().toLowerCase(), o = m.get(k) || { name: h.name.trim(), qty: 0 }; o.qty += +h.qty || 0; m.set(k, o) }
  return [...m.values()]
}

export async function build(progress = () => {}) {
  const d = S.doc, [W, H] = PAPER[d.paper], inner = W - 112, ks = kinds(), title = d.title || 'Assembly guide', pages = []
  const steps = d.steps.map((s, i) => ({ s, i })).filter(o => o.s.parts.length || o.s.note || o.s.hardware.length)
  const thumbs = new Map()
  for (const k of ks) { thumbs.set(k, shotPart(k.parts[0], 200, 136)); await tick() }

  if (d.cover) pages.push(`<section class="page cover">
    <header>${d.logo ? `<img class="logo" src="${esc(d.logo)}">` : ''}<h1>${esc(title)}</h1>${d.intro ? `<p class="intro">${br(d.intro)}</p>` : ''}</header>
    <img class="hero" src="${shotAll(inner, d.intro || d.logo ? 660 : 740)}">
    <footer><b>${d.by ? esc(d.by) : ''}</b><span>${d.parts.length} printed part${d.parts.length === 1 ? '' : 's'}, ${steps.length} step${steps.length === 1 ? '' : 's'}</span></footer></section>`)

  if (d.partsPage) {
    const cards = ks.map(k => ({ k, n: k.parts.length }))
      .map(({ k, n }) => `<div class="part"><img src="${thumbs.get(k)}"><p><i>${k.label}</i><span>${esc(soft(k.name))}</span><b>${n}×</b></p></div>`)
    const hw = totals(), list = hw.length ? `<div class="hw"><h3>You also need</h3><ul>${hw.map(h => `<li><b>${h.qty}×</b> ${esc(h.name)}</li>`).join('')}</ul></div>` : ''
    const cs = chunk(cards, 12)
    if (!cs.length && list) cs.push([])
    const room = cs.length && cs.at(-1).length <= 12 - 3 * Math.ceil((hw.length + 3) / 6)
    cs.forEach((c, i) => pages.push(`<section class="page"><h2>Parts</h2><div class="parts">${c.join('')}</div>${i === cs.length - 1 && room ? list : ''}</section>`))
    if (list && !room) pages.push(`<section class="page">${list}</section>`)
  }

  const pic = { 1: [inner, H - 290], 2: [inner - 200, (H - 130) / 2 - 28], 4: [(inner - 28) / 2, (H - 148) / 2 - 118] }[d.perPage]
  const cells = []
  for (const { s, i } of steps) {
    progress(cells.length + 1, steps.length)
    const st = stepState(i), count = new Map()
    for (const p of st.news) { const k = kindOf(ks, p.id); count.set(k, (count.get(k) || 0) + 1) }
    const need = [...count].map(([k, n]) => `<li><img src="${thumbs.get(k)}"><b>${n}×</b> ${k.label}</li>`).join('')
    const hw = s.hardware.filter(h => h.name.trim()).map(h => `<li class="t"><b>${esc(h.qty)}×</b> ${esc(h.name)}</li>`).join('')
    const note = s.note ?? autoNote(i)
    cells.push(`<article data-step="${cells.length + 1}"><img class="pic" style="width:${pic[0]}px;height:${pic[1]}px" src="${shotStep(i, ...pic)}">
      <div class="text"><strong>${cells.length + 1}</strong><ul class="need">${need}${hw}</ul><p>${br(note)}</p>${s.tip ? `<p class="tip">${br(s.tip)}</p>` : ''}</div></article>`)
    await tick()
  }
  for (const c of chunk(cells, d.perPage)) pages.push(`<section class="page steps n${d.perPage}">${c.join('')}</section>`)
  const from = d.cover ? 1 : 0
  const html = pages.map((p, i) => i < from ? p : p.replace(/<\/section>$/, `<div class="num"><span>${esc(title)}</span><span>${i + 1}</span></div></section>`)).join('')
  const accent = /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : '#d9472b'
  return { count: pages.length, w: W, h: H, title, html: `<!DOCTYPE html><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS(W, H, accent, d.paper)}</style>${html}` }
}

const CSS = (W, H, accent, paper) => `
@page{size:${paper === 'a4' ? 'A4' : 'letter'};margin:0}
*{box-sizing:border-box;margin:0;padding:0}
@media print{.page{height:${H - 1}px!important}}
html,body{width:${W}px;background:#fff;color:#1a1a1a;font:15px/1.45 "Avenir Next","Segoe UI","Helvetica Neue",Helvetica,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{position:relative;width:${W}px;height:${H}px;padding:56px;overflow:hidden;break-after:page;background:#fff}
.page:last-of-type{break-after:auto}
img{display:block}
h1{font-size:50px;line-height:1.05;font-weight:700;letter-spacing:-.015em;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
h2{font-size:32px;line-height:1.1;margin-bottom:26px}
.cover{display:flex;flex-direction:column;justify-content:space-between}
.logo{max-width:190px;max-height:72px;margin-bottom:22px}
.intro{font-size:18px;margin-top:14px;max-width:560px}
.hero{width:100%;min-height:0;object-fit:contain;flex:0 1 auto}
.cover footer{display:flex;justify-content:space-between;border-top:3px solid ${accent};padding-top:14px;font-size:16px}
.parts{display:grid;grid-template-columns:repeat(3,1fr);gap:22px 26px}
.part img{width:200px;height:136px;margin:0 auto 8px}
.part p{display:flex;gap:8px;align-items:flex-start;border-top:1.5px solid #1a1a1a;padding-top:8px;height:52px;overflow:hidden}
.part span{flex:1;min-width:0;line-height:1.25;overflow-wrap:anywhere}
.part i{font-style:normal;font-weight:700;width:22px;height:22px;border:1.5px solid #1a1a1a;border-radius:50%;text-align:center;line-height:20px;font-size:12px;flex:none}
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
