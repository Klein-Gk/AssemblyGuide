// Groups that move as one, and parts hidden in single steps.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message))
  const wait = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: path.join(out, n + '.png') }), ev = f => p.evaluate(f)
  const at = v => p.evaluate(v => { const c = document.getElementById('view').getBoundingClientRect(), q = app.V.camera.position.clone().set(...v).project(app.V.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height] }, v)
  const drag = async (from, dx, dy) => { await p.mouse.move(...from); await wait(80); await p.mouse.down(); await p.mouse.move(from[0] + dx, from[1] + dy, { steps: 6 }); await p.mouse.up(); await wait(150) }
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await p.click('#homenew'); await p.evaluate(() => app.sample()); await wait(250)
    // group the lid and both pins
    const items = p.locator('#left .item'); await items.nth(2).click(); await items.nth(3).click({ modifiers: ['Shift'] }); await items.nth(4).click({ modifiers: ['Shift'] }); await p.click('#right >> text="Group"'); await p.fill('#right input', 'Lid set'); await wait(150); await shot('g1-group')
    assert.deepEqual(await ev(() => app.S.doc.groups.map(g => [g.name, g.parts.length])), [['Lid set', 3]])
    await p.keyboard.press('Tab'); await p.mouse.click(300, 700); await p.mouse.click(...await at([0, 0, 38.1])); await wait(100); assert.equal(await ev(() => app.ui.sel.length), 3, 'clicking one part picks the group')
    // automatic steps treat it as one
    await ev(() => { const [a, b, ...c] = app.S.doc.parts.map(q => q.id); app.S.doc.steps = [[a], [b], c].map(app.M.newStep) }); await p.click('[data-tab=steps]'); await wait(700); assert.deepEqual(await ev(() => app.S.doc.steps.map(s => s.parts.length)), [1, 1, 3])
    assert.deepEqual(await ev(() => { const s = app.M.stepState(2); return [s.moves.length, s.moves.filter(m => m.arrow).length, new Set(s.moves.map(m => m.off.toArray().map(v => v.toFixed(3)).join())).size, app.M.autoNote(2)] }), [3, 1, 1, 'Lower Lid set into place from above.'])
    assert.equal(await p.locator('.chip').count(), 3)
    // drag the group's start: all three keep their spacing
    await p.click('#left .step:nth-of-type(3)'); await wait(200)
    const mid = await ev(() => { const s = app.M.stepState(2).moves; return [0, 1, 2].map(k => s.reduce((n, m) => n + m.p.pos[k] + m.off.getComponent(k), 0) / s.length) }), c = await at(mid), before = await ev(() => app.S.doc.parts.map(p => p.pos))
    await drag([c[0], c[1] - 76], 0, -40); assert.equal(await ev(() => new Set(app.S.doc.steps[2].parts.map(x => x.start?.map(v => v.toFixed(2)).join())).size), 1); assert.deepEqual(await ev(() => app.S.doc.parts.map(p => p.pos)), before)
    // turn it: the shape of the group must hold
    const far = () => ev(() => { const m = app.M.stepState(2).moves, P = m.map(o => o.p.pos.map((v, k) => v + o.off.getComponent(k))), d = (a, b) => +Math.hypot(...a.map((v, k) => v - b[k])).toFixed(2); return [d(P[0], P[1]), d(P[1], P[2])] })
    const f0 = await far(); await p.click('#tools >> text=Turn'); await wait(150); const c2 = await at(await ev(() => { const s = app.M.stepState(2).moves; return [0, 1, 2].map(k => s.reduce((n, m) => n + m.p.pos[k] + m.off.getComponent(k), 0) / s.length) }))
    let turned = false; for (const [dx, dy] of [[0, 38], [38, 0], [-38, 0], [0, -38], [27, 27], [-27, 27]]) { await drag([c2[0] + dx, c2[1] + dy], 45, 18); if (await ev(() => !!app.S.doc.steps[2].parts[0].quat)) { turned = true; break } }
    assert(turned, 'turn handle not found'); assert.deepEqual(await far(), f0); await shot('g2-turned'); await p.click('#tools >> text=Move')
    // hide: click the box, press Hide; only this step changes
    await p.mouse.click(...await at([10, -28, 12])); await wait(150); await p.click('#tools >> text=Hide Box'); await wait(150); await shot('g3-hidden')
    assert.deepEqual(await ev(() => [app.M.stepState(2).before.map(p => p.name), app.M.stepState(1).before.map(p => p.name), app.S.doc.steps.map(s => s.hidden.length)]), [['Divider'], ['Box'], [0, 0, 1]])
    await p.click('text=Show all'); assert.equal(await ev(() => app.M.stepState(2).before.length), 2); await p.click('#undo'); assert.equal(await ev(() => app.M.stepState(2).before.length), 1)
    // timeline moves the group together
    const chip = await p.locator('.chip').nth(2).boundingBox(); await drag([chip.x + 40, chip.y + 10], -chip.width - 6, 0); assert.deepEqual(await ev(() => app.S.doc.steps.map(s => s.parts.length)), [1, 4]); await p.click('#undo')
    // new move by hand with the group, hiding inside it
    await p.click('#time >> text=New move'); await wait(120); await p.click('#right .parts >> text=Lid set'); await wait(120); assert.equal(await ev(() => app.S.doc.steps[3].parts.length), 3)
    await p.click('#tools >> text=End spot'); await wait(120); const c3 = await at(await ev(() => { const s = app.S.doc.steps[3].parts.map(x => app.M.endOf(x).pos); return [0, 1, 2].map(k => s.reduce((n, v) => n + v[k], 0) / 3) })); await drag([c3[0], c3[1] - 76], 0, -40)
    await p.evaluate(() => { document.querySelector('.show').open = true }); await p.click('#right >> text=Hide all'); await wait(100); await shot('g4-draft'); await p.click('#tools >> text=Save move'); await wait(150)
    assert.deepEqual(await ev(() => [app.S.doc.steps.length, app.M.stepState(3).before.length, app.M.stepState(3).moves.filter(m => m.arrow).length, app.M.autoNote(3)]), [4, 0, 1, 'Move Lid set in the direction of the arrow.'])
    await p.click('#undo'); assert.deepEqual(await ev(() => app.S.doc.parts.map(p => p.pos)), before)
    // ungroup, delete, and a project saved before groups existed
    await p.click('[data-tab=arrange]'); await p.locator('.group .item').first().click(); await p.click('#right >> text=Ungroup'); assert.equal(await ev(() => app.S.doc.groups.length), 0); await p.click('#undo')
    await p.locator('.group .item').nth(1).click(); await p.click('#right >> text=Delete'); assert.equal(await ev(() => app.S.doc.groups[0].parts.length), 2)
    assert.equal(await ev(async () => { delete app.S.doc.groups; app.S.doc.steps.forEach(s => delete s.hidden); const z = app.pack(); await app.openFiles([new File([z], 'old.asmguide')]); return app.S.doc.groups.length + app.M.stepState(1).moves.length }), 1)
    console.log('groups: ok')
  } catch (e) { console.error('FAILED', e.message.slice(0, 600), e.stack.match(/groups\.cjs:\d+/)?.[0]); await shot('groups-failed'); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
