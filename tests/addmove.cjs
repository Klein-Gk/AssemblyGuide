// Adding more moves to a step that is already there.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message))
  const wait = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: path.join(out, n + '.png') })
  const at = v => p.evaluate(v => { const c = document.getElementById('view').getBoundingClientRect(), q = app.V.camera.position.clone().set(...v).project(app.V.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height] }, v)
  const drag = async (from, dx, dy) => { await p.mouse.move(...from); await wait(80); await p.mouse.down(); await p.mouse.move(from[0] + dx, from[1] + dy, { steps: 6 }); await p.mouse.up(); await wait(150) }
  const names = () => p.evaluate(() => app.S.doc.steps.map(s => s.parts.map(x => app.M.part(x.id).name).join('+')).join()), json = () => p.evaluate(() => JSON.stringify(app.S.doc))
  const pos = () => p.evaluate(() => app.S.doc.parts.map(q => q.pos.map(v => +v.toFixed(2))))
  const mv = (i, n) => p.evaluate(([i, n]) => { const id = n == null ? app.ui.mv.id : app.S.doc.parts[n].id, m = app.M.stepState(i).moves.find(m => m.p.id === id); return { end: m.p.pos.map(v => +v.toFixed(2)), start: m.p.pos.map((v, k) => +(v + m.off.getComponent(k)).toFixed(2)), arrow: !!m.arrow } }, [i, n])
  // drags the handles' up arrow; they sit in the middle of everything that moves together
  const up = async (i, dy) => { const [spot, ns] = await p.evaluate(() => { const { ui, M, S } = app; return [ui.mv.spot, (ui.draft ? ui.draft.ids : M.matesIn(ui.mv.id, ui.step)).map(id => S.doc.parts.findIndex(q => q.id === id))] }), vs = []; for (const n of ns) vs.push((await mv(i, n))[spot]); const c = await at([0, 1, 2].map(k => vs.reduce((s, v) => s + v[k], 0) / vs.length)); await drag([c[0], c[1] - 76], 0, dy) }
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await p.click('#homenew'); await p.evaluate(() => app.sample(true)); await wait(200); await wait(700)
    assert.equal(await names(), 'Box,Divider,Lid,Pin+Pin')
    const p0 = await pos(), later = await mv(2, 2), other = await mv(1, 1)
    // a part that comes in later also moves in step 2: its new move ends where the later one starts
    await p.click('#left .step:nth-of-type(2)'); await p.click('#tools >> text=Add move to this step'); await wait(150); await shot('a1-empty')
    const row = async n => `#right [data-check="${await p.evaluate(n => app.S.doc.parts[n].id, n)}"]`, check = async n => { await p.locator(await row(n)).check(); await wait(60) }, uncheck = async n => { await p.locator(await row(n)).uncheck(); await wait(60) }
    const pick = async n => { for (const o of await p.evaluate(() => app.ui.draft.ids.map(id => app.S.doc.parts.findIndex(q => q.id === id)))) if (o !== n && await p.locator(await row(o)).isChecked().catch(() => false)) await uncheck(o); await check(n) }
    await pick(2); await wait(200); await shot('a2-draft')
    await p.click('#tools >> text=Save move'); assert(await p.evaluate(() => !!app.ui.draft), 'nothing moved, nothing saved')
    await up(1, -60); await shot('a3-dragged'); await p.click('#tools >> text=Save move'); await wait(200); await shot('a4-saved')
    assert.equal(await names(), 'Box,Divider+Lid,Lid,Pin+Pin'); let m = await mv(1, 2)
    assert(m.arrow && m.start[2] > m.end[2] + 3, JSON.stringify(m)); assert.deepEqual(m.end, later.start); assert.deepEqual(await mv(2, 2), later); assert.deepEqual(await pos(), p0)
    assert.deepEqual((await mv(1, 1)).end, other.end)
    await p.click('#undo'); assert.equal(await names(), 'Box,Divider,Lid,Pin+Pin'); await p.click('#redo'); assert.equal(await names(), 'Box,Divider+Lid,Lid,Pin+Pin'); await p.click('#undo')
    // a part that already came in moves again in a later step, dragging only its end
    await p.click('#left .step:nth-of-type(3)'); await p.click('#tools >> text=Add move to this step'); await pick(1); await p.click('#tools >> text=End spot'); await wait(150); await up(2, -40); await p.click('#tools >> text=Save move'); await wait(200)
    assert.equal(await names(), 'Box,Divider,Lid+Divider,Pin+Pin'); m = await mv(2, 1); assert.deepEqual(m.start, p0[1]); assert(m.end[2] > p0[1][2] + 2); assert.deepEqual((await mv(1, 1)).end, p0[1]); await p.click('#undo'); assert.deepEqual(await pos(), p0)
    // the same part twice: the second move becomes the step right after; choosing another part instead goes back
    await p.click('#left .step:nth-of-type(2)'); const j = await json(); await p.click('#tools >> text=Add move to this step'); await pick(1); await wait(150); await shot('a5-again'); assert.equal(await names(), 'Box,Divider,Divider,Lid,Pin+Pin')
    await pick(0); assert.equal(await names(), 'Box,Divider+Box,Lid,Pin+Pin'); await pick(1); await p.click('#tools >> text=End spot'); await wait(150); await up(2, -40); await p.click('#tools >> text=Save move'); await wait(200)
    assert.equal(await names(), 'Box,Divider,Divider,Lid,Pin+Pin'); assert.equal(await p.evaluate(() => app.ui.step), 2); assert.deepEqual((await mv(2, 1)).start, p0[1]); await p.click('#undo'); assert.equal(await json(), j)
    // cancelling leaves no trace, from either kind
    for (const n of [1, 2]) { await p.click('#left .step:nth-of-type(2)'); await p.click('#tools >> text=Add move to this step'); await pick(n); await p.click('#tools >> text=Cancel'); assert.equal(await json(), j) }
    // clicking a part that isn't moving offers to move it; old projects have no hidden list
    await p.evaluate(() => app.S.doc.steps.forEach(s => { delete s.hidden })); await p.click('#left .step:nth-of-type(4)'); await wait(200)
    const c = await at([0, 0, 38.1]); await p.mouse.click(...c); await wait(150); await shot('a6-clicked'); await p.click('#tools >> text=Move Lid'); await up(3, -50); await p.click('#tools >> text=Save move'); assert.equal(await names(), 'Box,Divider,Lid,Pin+Pin+Lid')
    // a group joins as one
    await p.click('#undo'); await p.evaluate(() => { app.M.makeGroup([app.S.doc.parts[3].id, app.S.doc.parts[4].id]) }); await p.click('#left .step:nth-of-type(2)'); await p.click('#tools >> text=Add move to this step'); await pick(3); await up(1, -40); await p.click('#tools >> text=Save move'); assert.equal(await names(), 'Box,Divider+Pin+Pin,Lid,Pin+Pin'); assert(!(await p.evaluate(() => app.ui.draft)), 'saved')
    // ---- several objects at once, dragged together
    await p.click('#undo'); await p.evaluate(() => { app.S.doc.groups = [] }); await p.click('#left .step:nth-of-type(4)'); const j2 = await json(), q0 = await pos()
    await p.click('#time >> text=New move'); await check(1); await check(3); assert.equal(await names(), 'Box,Divider,Lid,Pin+Pin,Divider+Pin'); await up(4, -50); let A = await mv(4, 1), B = await mv(4, 3)
    assert(A.start[2] > A.end[2] + 3 && Math.abs((A.start[2] - A.end[2]) - (B.start[2] - B.end[2])) < 0.02, JSON.stringify([A, B]))
    await check(4); const C = await mv(4, 4); assert(Math.abs((C.start[2] - C.end[2]) - (A.start[2] - A.end[2])) < 0.02, 'a late one follows along'); assert.deepEqual(await mv(4, 1), A, 'the rest keep their move'); await shot('b1-several')
    await uncheck(3); assert.equal(await names(), 'Box,Divider,Lid,Pin+Pin,Divider+Pin'); await p.click('#tools >> text=End spot'); await wait(120); await up(4, -30); await uncheck(4); assert.deepEqual((await pos())[4], q0[4], 'unchecked after dragging: back where it was')
    await uncheck(1); assert.deepEqual(await pos(), q0); assert(await p.locator('#tools >> text=Save move').isDisabled()); await check(0); await p.click('#tools >> text=Cancel'); assert.equal(await json(), j2)
    // ---- the same checklist on a step that is already there
    await p.click('#left .step:nth-of-type(2)'); await wait(100); assert.deepEqual(await p.locator('#right [data-check]').evaluateAll(es => es.map(e => e.checked)), [false, true, false, false, false])
    await check(3); assert.equal(await names(), 'Box,Divider+Pin,Lid,Pin+Pin'); assert.deepEqual(await pos(), q0); await uncheck(1); assert.equal(await names(), 'Box,Pin,Lid,Pin+Pin'); await p.click('#undo'); await p.click('#undo'); assert.equal(await json(), j2)
    await check(0); assert.match(await p.locator('#right').textContent(), /Not moving yet/); assert.deepEqual(await p.evaluate(() => { const s = app.M.stepState(1); return [s.base.length, s.moves.length, s.moves.every(m => m.off.toArray().every(isFinite))] }), [0, 2, true]); await shot('b2-step'); await up(1, -40); assert(!/Not moving yet/.test(await p.locator('#right').textContent())); assert((await mv(1, 0)).arrow); await p.click('#undo'); await p.click('#undo'); assert.equal(await json(), j2)
    await p.locator(await row(2)).focus(); await p.keyboard.press('Space'); await wait(80); assert.equal(await names(), 'Box,Divider+Lid,Lid,Pin+Pin'); await p.keyboard.press('Space'); await wait(80); assert.equal(await names(), 'Box,Divider,Lid,Pin+Pin', 'keyboard keeps its place')
    // the toolbar still fits
    assert(await p.evaluate(() => { const s = document.getElementById('stage').getBoundingClientRect(); return [...document.querySelectorAll('#tools button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= s.left && r.right <= s.right }) }), 'toolbar cut off')
    console.log('addmove: ok')
  } catch (e) { console.error('FAILED', e.message); await shot('addmove-failed'); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
