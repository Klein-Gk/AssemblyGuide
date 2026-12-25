// Pictures in the PDF must fill their space, whatever the zoom on screen, and never cut anything off.
// node tests/fill.cjs [output folder] [model files...]
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), files = process.argv.slice(3), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(8000); p.on('pageerror', e => errs.push(e.message))
  const idle = async () => { await p.waitForTimeout(300); await p.waitForFunction(() => document.getElementById('busy').hidden) }
  try {
    for (const [n, f] of [null, ...files].entries()) {
      await p.goto(`http://localhost:${srv.address().port}/`); f ? await p.setInputFiles('#file', f) : (await p.click('#homenew'), await p.evaluate(() => app.sample())); await idle(); await p.evaluate(() => { app.S.doc.steps = app.M.kinds().map(k => app.M.newStep(k.parts.map(q => q.id))) }); await p.click('#tools >> text=Go to steps').catch(() => p.click('[data-tab=steps]')); await idle()
      for (const per of [1, 2, 4]) for (const paper of ['letter', 'a4']) {
        const r = await p.evaluate(async ([per, paper]) => {
          const d = app.S.doc; d.perPage = per; d.paper = paper; d.view.zoom = 0.4; d.steps.forEach(s => { s.view = { ...d.view, px: 0.5 } }); const { html } = await app.build(), dom = new DOMParser().parseFromString(html, 'text/html'), res = []
          for (const im of dom.querySelectorAll('.pic, .hero, .part img')) {
            const i = new Image(); i.src = im.getAttribute('src'); await i.decode(); const c = document.createElement('canvas'), w = c.width = i.width, h = c.height = i.height, x = c.getContext('2d'); x.drawImage(i, 0, 0); const px = x.getImageData(0, 0, w, h).data
            let a = w, b = 0, t = h, u = 0; for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) { const k = (y * w + q) * 4; if (px[k] + px[k + 1] + px[k + 2] < 690) { if (q < a) a = q; if (q > b) b = q; if (y < t) t = y; if (y > u) u = y } }
            res.push([im.className || 'part', +Math.max((b - a) / w, (u - t) / h).toFixed(2), Math.min(a, w - 1 - b, t, h - 1 - u)])
          }
          return { res, html }
        }, [per, paper])
        for (const [kind, fill, edge] of r.res) { assert(fill >= (kind === 'pic' ? 0.78 : 0.9), `${kind} fills only ${fill} (${per} per page, ${f || 'sample'})`); assert(edge >= 1, `${kind} is cut off (${per} per page, ${f || 'sample'})`) }
        // nothing may overflow its cell or page
        const q = await b.newPage({ viewport: { width: 820, height: 1130 } }); await q.setContent(r.html); const bad = await q.evaluate(() => [...document.querySelectorAll('article,.page')].filter(e => e.scrollHeight > e.clientHeight + 2).length); if (paper === 'letter') await q.screenshot({ path: path.join(out, `fill${n}-${per}.png`), fullPage: true }); const count = () => [...document.querySelectorAll('article,.page')].filter(e => e.scrollHeight > e.clientHeight + 2).length
        await q.setContent(r.html.replace('"Avenir Next","Segoe UI","Helvetica Neue",', '')); const other = await q.evaluate(count); await q.close(); assert.equal(bad, 0, `text cut off (${per} per page, ${paper})`); assert.equal(other, 0, `text cut off with other fonts (${per} per page, ${paper})`)
        if (paper === 'letter') console.log(f ? path.basename(f) : 'sample', per + '/page', r.res.filter(x => x[0] === 'pic').map(x => x[1]).join(' '))
      }
    }
    console.log('fill: ok')
  } catch (e) { console.error('FAILED', e.message.slice(0, 500)); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
