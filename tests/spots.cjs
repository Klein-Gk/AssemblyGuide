// Start and end spots plus the timeline, by mouse. Checks that end spots never reach the PDF pictures.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message))
  const wait = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: path.join(out, n + '.png') })
  const at = v => p.evaluate(v => { const c = document.getElementById('view').getBoundingClientRect(), q = app.V.camera.position.clone().set(...v).project(app.V.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height] }, v)
  const spots = () => p.evaluate(() => { const d = app.S.doc, x = d.steps[2].parts[0], q = d.parts[2]; return { start: x.start && x.start.map((v, i) => +(v + q.pos[i]).toFixed(2)), end: q.pos.map(v => +v.toFixed(2)) } })
  const drag = async (from, dx, dy) => { await p.mouse.move(...from); await wait(80); await p.mouse.down(); await p.mouse.move(from[0] + dx, from[1] + dy, { steps: 6 }); await p.mouse.up(); await wait(150) }
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await p.click('#homenew'); await p.evaluate(() => app.sample(true)); await wait(200); await wait(700)
    await p.click('#left .step:nth-of-type(3)'); await wait(250); await shot('t1-step')
    // drag the start by its up arrow
    const s0 = await p.evaluate(() => { const m = app.M.stepState(2).moves[0]; return m.p.pos.map((v, i) => v + m.off.getComponent(i)) }), c = await at(s0)
    await drag([c[0], c[1] - 76], 0, -50); let a = await spots(); assert(a.start && a.start[2] > s0[2] + 3 && a.end[2] === 36.6, JSON.stringify(a))
    // then the end; the start must not move
    await p.click('text=End spot'); await wait(150); const e = await at(a.end); await drag([e[0], e[1] - 76], 0, -30); let z = await spots(); await shot('t2-end')
    assert(z.end[2] > 37 && Math.abs(z.start[2] - a.start[2]) < 0.02, JSON.stringify([a, z]))
    await p.click('#undo'); assert.deepEqual(await spots(), a)
    // arrow runs to the end spot
    assert.deepEqual(await p.evaluate(() => app.M.stepState(2).moves[0].arrow[1].toArray().map(v => +v.toFixed(1))), [0, 0, 36.6])
    // turning the start leaves the end alone
    await p.evaluate(() => { app.S.doc.steps[2].parts[0].quat = [0.2, 0, 0, 0.98] })
    // no ghost blue in the exported picture; plenty on screen
    const blue = await p.evaluate(async () => {
      app.S.doc.parts.forEach(p => { p.color = '#bbbbbb'; p.meshes.forEach(m => { m.color = '#bbbbbb' }) }); app.ui.mv = null
      const count = async src => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k + 2] - d[k] > 25) n++; return n }
      const pdf = await count(app.V.shotStep(2, 470, 404)); app.V.show({ step: 2, t: 1 }, document.getElementById('view'), document.getElementById('over'), app.V.viewOf(2)); return [pdf, await count(document.getElementById('view').toDataURL())]
    })
    assert(blue[0] === 0 && blue[1] > 500, 'ghost pixels, pdf and screen: ' + blue)
    // timeline: drag the divider's block two columns right; the step it leaves empty goes away
    const order = () => p.evaluate(() => app.S.doc.steps.map(s => s.parts.map(x => app.M.part(x.id).name).join('+')).join())
    const chip = await p.locator('.chip').nth(1).boundingBox(); await drag([chip.x + 40, chip.y + 10], 2 * (chip.width + 6), 0); assert.equal(await order(), 'Box,Lid,Pin+Pin+Divider'); await p.click('#undo'); assert.equal(await order(), 'Box,Divider,Lid,Pin+Pin')
    // scrub and play
    const g = await p.locator('.nums').boundingBox(); await p.mouse.click(g.x + 168 + (g.width - 168) / 4 * 2.5, g.y + 12); await wait(150); assert.deepEqual(await p.evaluate(() => [app.ui.step, +app.ui.t.toFixed(1)]), [2, 0.5]); await shot('t3-scrub')
    await p.click('text=Play all'); await wait(600); assert.equal(await p.evaluate(() => app.ui.step), 0); await wait(8000); assert.deepEqual(await p.evaluate(() => [app.ui.step, app.ui.t]), [3, 1])
    await p.keyboard.press('ArrowLeft'); assert.equal(await p.evaluate(() => app.ui.step), 2); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Space'); await wait(700); assert(await p.evaluate(() => app.ui.t < 1)); await p.keyboard.press('Space'); assert.equal(await p.evaluate(() => app.ui.t), 1)
    // ---- saving moves by hand, starting from nothing
    await p.evaluate(() => { app.S.doc.steps = []; app.ui.mv = null; app.ui.step = 0; app.fresh = 0 }); await p.click('[data-tab=arrange]'); await wait(150)
    await p.click('#tools >> text=New move'); await wait(200); await shot('t4-draft')
    const L = () => p.evaluate(() => app.S.doc.parts[2].pos.slice()), l0 = await L(); await p.mouse.click(...await at([l0[0], l0[1], l0[2] + 1.5])); await wait(150); assert.equal(await p.evaluate(() => app.M.part(app.ui.mv?.id)?.name), 'Lid')
    await p.click('#tools >> text=Save move'); assert.equal(await p.evaluate(() => !!app.ui.draft), true, 'nothing moved yet, so nothing saved')
    let g1 = await at(l0); await drag([g1[0], g1[1] - 76], 0, -70); await shot('t5-start'); await p.click('#tools >> text=Save move'); await wait(200)
    assert.deepEqual(await p.evaluate(() => [app.S.doc.steps.length, app.M.stepState(0).before.length, !!app.M.stepState(0).moves[0].arrow]), [1, 4, true]); assert.deepEqual(await L(), l0)
    // the same part moves again: this time only its end is dragged
    await p.click('#time >> text=New move'); await wait(150); await p.click('#right .parts .item:nth-child(3)'); await p.click('#tools >> text=End spot'); await wait(150); g1 = await at(l0); await drag([g1[0], g1[1] - 76], 0, -50); await p.click('#tools >> text=Save move'); await wait(200); await shot('t6-two')
    const two = await p.evaluate(() => { const { M, S } = app, id = S.doc.parts[2].id, m = M.stepState(1).moves[0]; return { ends: [M.endOf(S.doc.steps[0].parts[0]).pos[2], S.doc.parts[2].pos[2]], start: m.p.pos[2] + m.off.z, chips: document.querySelectorAll('.chip').length, rows: document.querySelectorAll('.line').length } })
    assert(Math.abs(two.ends[0] - l0[2]) < 0.01 && two.ends[1] > l0[2] + 3 && Math.abs(two.start - l0[2]) < 0.01 && two.chips === 2 && two.rows === 2, JSON.stringify(two))
    // undo takes back the whole saved move; cancel leaves no trace
    await p.click('#undo'); assert.equal(await p.evaluate(() => app.S.doc.steps.length), 1); assert.deepEqual(await L(), l0); await p.click('#redo')
    const j = await p.evaluate(() => JSON.stringify(app.S.doc)); await p.click('#time >> text=New move'); await p.click('#right .parts .item:nth-child(1)'); await p.click('#tools >> text=Cancel'); assert.equal(await p.evaluate(() => JSON.stringify(app.S.doc)), j)
    // deleting the second move puts the part back at the end of the first
    await p.click('#left .step:nth-of-type(2)'); await p.click('#right >> text=Delete'); assert.deepEqual(await L(), l0)
    fs.writeFileSync(path.join(out, 'spot.jpg'), Buffer.from((await p.evaluate(() => app.V.shotStep(0, 470, 404))).split(',')[1], 'base64'))
    console.log('spots: ok')
  } catch (e) { console.error('FAILED', e.message); await shot('spots-failed'); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
