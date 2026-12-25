// The Isometric button in every view.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message))
  const wait = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: path.join(out, n + '.png') }), ev = (f, a) => p.evaluate(f, a)
  // isometric: the three axes look equally long
  const iso = v => { const s = [Math.cos(v.el) * Math.sin(v.az), Math.cos(v.el) * Math.cos(v.az), Math.sin(v.el)].map(Math.abs); return s.every(x => Math.abs(x - 1 / Math.sqrt(3)) < 1e-6) }
  const shared = () => ev(() => app.S.doc.view), step = i => ev(i => app.V.viewOf(i), i), spin = async () => { await p.mouse.move(500, 130); await p.mouse.down(); await p.mouse.move(590, 175, { steps: 4 }); await p.mouse.up(); await wait(100) }
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await p.click('.proj .openp'); await wait(300)
    await p.click('[data-tab=arrange]'); await wait(150); await spin(); const v0 = await shared(); assert(!iso(v0)); await p.click('#iso'); await wait(150); const v1 = await shared(); assert(iso(v1) && v1.el > 0 && v1.zoom === 1); assert(Math.abs(v1.az - v0.az) <= Math.PI / 4 + 1e-6, 'nearest corner'); await shot('i1-arrange')
    await p.click('#undo'); assert.deepEqual(await shared(), v0); await p.click('#redo'); assert.deepEqual(await shared(), v1); await p.click('#iso'); assert.deepEqual(await shared(), v1, 'pressing again changes nothing')
    // a step: only that step turns
    await p.click('[data-tab=steps]'); await p.click('#left .step:nth-of-type(3)'); await wait(150); await spin(); assert(!iso(await step(2))); await p.click('#iso'); await wait(100); assert(iso(await step(2))); assert.equal(await ev(() => app.S.doc.steps.filter(s => s.view).length), 1); await shot('i2-step')
    // in the middle of a new move
    await p.click('#left >> text=New move'); await wait(120); await p.click('#right .parts >> text=Lid'); await wait(120); await spin(); assert(!iso(await step(4))); await p.click('#iso'); await wait(120); assert(iso(await step(4))); assert(await ev(() => !!app.ui.draft)); await shot('i3-move'); await ev(() => { app.S.doc.steps[4].parts[0].start = [0, 0, 30] }); await p.click('#tools >> text=Save move'); await wait(120); assert(iso(await step(4)))
    // all at once, from Pages. A step seen from below stays below
    await ev(() => { app.S.doc.view = { az: 1.9, el: 0.2, zoom: 1, px: 0, py: 0 }; app.S.doc.steps.forEach(s => { s.view = null }); app.S.doc.steps[1].view = { az: 0.2, el: -0.4, zoom: 2, px: 0, py: 0 } }); await p.click('[data-tab=pages]'); await wait(200); const idle = async () => { await p.waitForFunction(() => document.getElementById('busy').hidden); await wait(200) }; await idle(); assert(await p.locator('#iso').isVisible() === false || await ev(() => { const r = document.getElementById('iso').getBoundingClientRect(); return document.elementFromPoint(r.left + 5, r.top + 5)?.id !== 'iso' }), 'the paper covers the viewer')
    await p.click('text=Make all isometric'); await wait(200); await idle(); for (let i = 0; i < 5; i++) assert(iso(await step(i)), 'step ' + i); const s1 = await step(1); assert(s1.el < 0 && s1.zoom === 2); assert(iso(await shared())); await shot('i4-pages'); await p.click('#undo'); await wait(100); await idle(); assert.equal((await shared()).az, 1.9)
    // reachable in the smallest window
    await p.setViewportSize({ width: 960, height: 600 }); for (const t of ['arrange', 'steps']) { await p.click(`[data-tab=${t}]`); await wait(200); await p.click('#iso'); const [a, s] = [await p.locator('#iso').boundingBox(), await p.locator('#tools').boundingBox()]; assert(a.y + a.height < s.y) }; await shot('i5-small')
    console.log('iso: ok')
  } catch (e) { console.error('FAILED', e.message, e.stack.match(/iso\.cjs:\d+/)?.[0]); await shot('iso-failed'); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
