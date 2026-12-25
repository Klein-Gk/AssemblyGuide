// Drives the interface in WebKit. Uses Playwright from ../fidget-generator.
// node tests/ui.cjs [output folder] [model files...]
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert')
const out = process.argv[2] || require('os').tmpdir(), files = process.argv.slice(3), ui = path.join(__dirname, '../ui')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 830 }, deviceScaleFactor: 1 }), errs = []
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && !/favicon/.test(m.location().url) && errs.push(m.text()))
  const shot = n => p.screenshot({ path: path.join(out, n + '.png') }), wait = ms => p.waitForTimeout(ms)
  const idle = () => p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 180000 })
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await shot('0-empty')
    await p.click('#homenew'); await p.evaluate(() => app.sample()); await wait(300); await shot('1-arrange')
    await p.click('#left .item:nth-of-type(3)'); await wait(200); await shot('2-selected')
    await p.keyboard.press('Escape')
    assert.equal(await p.locator('text=/make steps/i').count(), 0); await p.click('[data-tab=steps]'); assert.deepEqual(await p.locator('#right button').allTextContents(), ['New move']); await shot('2-nosteps')
    await p.click('#gohome'); await p.click('.proj:has-text("4 steps") .openp'); await wait(300); await idle(); await wait(200)
    const order = await p.evaluate(() => app.S.doc.steps.map(s => s.parts.map(x => app.M.part(x.id).name).join('+')))
    assert.deepEqual(order, ['Box', 'Divider', 'Lid', 'Pin+Pin'])
    assert.deepEqual(await p.evaluate(() => app.S.doc.steps.flatMap((_, i) => app.M.stepState(i).moves.map(m => m.dir))), ['up', 'up', 'up', 'up'])
    await p.click('#left .step:nth-of-type(4)'); await wait(200)
    await p.fill('[aria-label=Instruction]', 'Push both pins in until they click.'); await p.click('text=Add hardware'); await p.fill('[aria-label=Hardware]', 'M3 × 8 screw'); await p.fill('[aria-label=Quantity]', '4'); await shot('3-step')
    await p.click('#undo'); await p.click('#undo'); await p.click('#undo'); await p.click('#undo')
    assert.equal(await p.evaluate(() => app.S.doc.steps[3].note), null); for (let i = 0; i < 4; i++) await p.click('#redo')
    assert.deepEqual(await p.evaluate(() => [app.S.doc.steps[3].note, app.S.doc.steps[3].hardware]), ['Push both pins in until they click.', [{ qty: '4', name: 'M3 × 8 screw' }]])
    await p.click('[data-tab=pages]'); await wait(300); await idle(); await wait(400); await shot('4-pages')
    for (const n of [1, 2, 4]) { const r = await p.evaluate(async n => { app.S.doc.perPage = n; return app.build() }, n); fs.writeFileSync(path.join(out, `pages-${n}.html`), r.html) }

    // join faces: knock the lid away and tilted, then put its underside back on the box rim
    const gap = await p.evaluate(() => {
      const { M, S } = app, [box, , lid] = S.doc.parts; lid.pos = [150, 30, 90]; lid.quat = [0.5, 0.5, 0.5, 0.5]
      const tri = (p, want) => { const m = p.meshes[0], g = M.geos.get(m.geo).geo, n = g.index.count / 3; let best = null; for (let f = 0; f < n; f += 1) { const x = M.flatFace(p, m, f); if (want(x) && (!best || x.pts.length > best.pts.length)) best = x } return best }
      const top = tri(box, f => f.normal.z > 0.99 && f.center.z > 34), under = tri(lid, f => f.pts.length > 60)
      M.joinFaces(under, top); const b = M.box([lid]); return [b.min.z, b.max.z, (b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2]
    })
    ;[35, 38, 0, 0].forEach((v, i) => assert(Math.abs(gap[i] - v) < 0.05, 'join: ' + gap))
    // save and reopen
    const same = await p.evaluate(async () => { const before = JSON.stringify(app.S.doc), z = app.pack(); await app.openFiles([new File([z], 'x.asmguide')]); return before === JSON.stringify(app.S.doc) && app.M.geos.size })
    assert.equal(same, 5)
    console.log('sample: ok')

    for (const [i, f] of files.entries()) {
      await p.reload(); const t = Date.now(); await p.setInputFiles('#file', f.split('+++')); await wait(300); await idle(); await wait(300); const t1 = Date.now() - t
      const info = await p.evaluate(() => ({ parts: app.S.doc.parts.map(p => [p.name, p.color, app.M.box([p]).getSize(app.V.camera.position.clone()).toArray().map(x => +x.toFixed(1)).join('x')].join(' ')).slice(0, 12), n: app.S.doc.parts.length, laid: app.M.looksLaidOut(), asm: app.S.doc.parts.filter(p => p.asm).length, toast: document.getElementById('toast').textContent }))
      await shot(`m${i}-arrange`)
      console.log(path.basename(f), t1 + 'ms', JSON.stringify(info))
      if (!info.n) continue
      const t2 = Date.now(); await p.evaluate(() => { app.S.doc.steps = app.M.kinds().map(k => app.M.newStep(k.parts.map(q => q.id))) }); await p.click('[data-tab=steps]'); await wait(100); await idle(); await wait(200); const steps = await p.evaluate(() => app.S.doc.steps.map((s, i) => s.parts.map(x => app.M.part(x.id).name).join('+') + ':' + app.M.stepState(i).moves.map(m => m.dir)))
      console.log('  steps', Date.now() - t2 + 'ms', JSON.stringify(steps).slice(0, 400)); await p.click('#left .step:last-of-type'); await wait(300); await shot(`m${i}-step`)
    }
  } catch (e) { console.error('FAILED', e); await shot('failed'); process.exitCode = 1 }
  if (errs.length) { console.error('page errors:', errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
