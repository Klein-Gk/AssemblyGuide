// Resizing the panels: drag, limits, reset, small windows, and sizes kept after a reload.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message))
  const wait = ms => p.waitForTimeout(ms), url = `http://localhost:${srv.address().port}/`, shot = n => p.screenshot({ path: path.join(out, n + '.png') })
  const size = () => p.evaluate(() => { const r = i => document.getElementById(i).getBoundingClientRect(), v = r('view'); return { left: r('left').width, right: r('right').width, time: Math.round(r('time').height), view: [Math.round(v.width), Math.round(v.height)], drawn: [document.getElementById('view').width / devicePixelRatio, document.getElementById('view').height / devicePixelRatio] } })
  const pull = async (id, dx, dy) => { const r = await p.locator(id).boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 5 }); await p.mouse.up(); await wait(120) }
  const start = async () => { await p.click('#homenew'); await p.evaluate(() => app.sample(true)); await wait(200); await wait(700) }
  try {
    await p.goto(url); await start(); const a = await size(); assert.deepEqual([a.left, a.right], [250, 290])
    await pull('#sleft', 90, 0); await pull('#sright', -60, 0); await pull('#stime', 0, -80); const c = await size()
    assert.deepEqual([c.left, c.right, c.time], [340, 350, a.time + 80]); assert.deepEqual(c.view, [a.view[0] - 150, a.view[1] - 80]); assert.deepEqual(c.drawn, c.view, 'the drawing follows the new size'); await shot('r1-resized')
    // clicking a part still lands after resizing
    await p.click('#left .step:nth-of-type(3)'); await wait(150); const at = await p.evaluate(() => { const r = document.getElementById('view').getBoundingClientRect(), m = app.M.stepState(2).moves[0], q = app.V.camera.position.clone().set(...m.p.pos).add(m.off); q.z += 1.5; q.x += 20; q.project(app.V.camera); return [r.left + (q.x + 1) / 2 * r.width, r.top + (1 - q.y) / 2 * r.height] })
    await p.mouse.click(...at); await wait(100); assert.equal(await p.evaluate(() => app.M.part(app.ui.mv?.id)?.name), 'Lid')
    // extremes: nothing collapses
    await pull('#sleft', 2000, 0); await pull('#stime', 0, -2000); let z = await size(); assert(z.view[0] >= 339 && z.view[1] >= 150, JSON.stringify(z)); await pull('#sleft', -2000, 0); await pull('#stime', 0, 2000); z = await size(); assert(z.left === 180 && z.time === 90, JSON.stringify(z))
    await p.locator('#sleft').dblclick(); await p.locator('#stime').dblclick(); await wait(100); z = await size(); assert.deepEqual([z.left, z.right, z.time], [250, 350, a.time])
    await p.focus('#sleft'); await p.keyboard.press('ArrowRight'); assert.equal((await size()).left, 266); assert.equal(await p.evaluate(() => app.ui.step), 2, 'arrows on a divider do not change the step')
    // a narrow window squeezes, a wide one gives the size back
    await pull('#sleft', 134, 0); await p.setViewportSize({ width: 960, height: 600 }); await wait(150); z = await size(); assert(z.view[0] >= 339 && z.left < 400, JSON.stringify(z)); assert(await p.evaluate(() => [...document.querySelectorAll('.transport button')].every(b => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= document.getElementById('time').getBoundingClientRect().right)), 'timeline buttons cut off'); await shot('r2-small'); await p.setViewportSize({ width: 1360, height: 860 }); await wait(150); assert.equal((await size()).left, 400)
    await p.click('[data-tab=pages]'); await wait(1500); assert(!(await p.locator('#sright').isVisible()) && !(await p.locator('#stime').isVisible())); await pull('#sleft', -50, 0); assert.equal((await size()).left, 350); await shot('r3-pages')
    await p.reload(); await start(); z = await size(); assert.deepEqual([z.left, z.right], [350, 350], 'remembered')
    console.log('panels: ok')
  } catch (e) { console.error('FAILED', e.message.slice(0, 500), e.stack.match(/panels\.cjs:\d+/)?.[0]); await shot('panels-failed'); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
