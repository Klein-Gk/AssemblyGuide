// Real mouse use: click a part, drag its handle, join two faces by clicking, turn the view, delete, undo.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 830 } }), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message))
  const pos = i => p.evaluate(i => app.S.doc.parts[i].pos.slice(), i)
  const at = v => p.evaluate(v => { const c = document.getElementById('view').getBoundingClientRect(), q = app.V.camera.position.clone().set(...v).project(app.V.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height] }, v)
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await p.click('#homenew'); await p.evaluate(() => app.sample()); await p.waitForTimeout(300)
    await p.mouse.click(...await at([0, 0, 36.6])); await p.waitForTimeout(150)
    assert.equal(await p.evaluate(() => app.M.part(app.ui.sel[0])?.name), 'Lid')
    // drag the blue (up) arrow
    const c = await at([0, 0, 36.6]), up = [c[0], c[1] - 76]; await p.mouse.move(...up); await p.waitForTimeout(80); await p.mouse.down(); await p.mouse.move(up[0], up[1] - 60, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(150)
    const moved = await pos(2); assert(moved[2] > 40 && moved[0] === 0, 'handle drag: ' + moved)
    await p.click('#undo'); assert.deepEqual((await pos(2)).map(x => +x.toFixed(2)), [0, 0, 36.6])
    // move the divider outside, then join its top onto the lid by clicking both faces
    await p.evaluate(() => { const S = app.S.doc; S.parts[1].pos = [75, -20, 20]; app.ui.frame = null; app.ui.sel = [] }); await p.click('text=Join faces'); await p.waitForTimeout(200)
    const d = await pos(1); await p.mouse.click(...await at([d[0] + 1.5, d[1], d[2]])); await p.waitForTimeout(150); await p.screenshot({ path: path.join(out, 'join1.png') })
    assert.equal(await p.evaluate(() => app.ui.faces.length), 1)
    await p.mouse.click(...await at([0, 0, 38.1])); await p.waitForTimeout(200); await p.screenshot({ path: path.join(out, 'join2.png') })
    const j = await pos(1); assert(Math.abs(j[2] - 39.6) < 0.05 && Math.hypot(j[0], j[1]) < 0.1, 'join clicks: ' + j)
    // turn the view
    const az = await p.evaluate(() => app.S.doc.view.az); await p.mouse.move(300, 700); await p.mouse.down(); await p.mouse.move(400, 700, { steps: 4 }); await p.mouse.up(); assert.notEqual(await p.evaluate(() => app.S.doc.view.az), az)
    await p.keyboard.press('Escape'); await p.click('#left .item:nth-of-type(1)'); await p.keyboard.press('Backspace'); assert.equal(await p.evaluate(() => app.S.doc.parts.length), 4); await p.click('#undo'); assert.equal(await p.evaluate(() => app.S.doc.parts.length), 5)
    console.log('mouse: ok')
  } catch (e) { console.error('FAILED', e.message); await p.screenshot({ path: path.join(out, 'mouse-failed.png') }); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
