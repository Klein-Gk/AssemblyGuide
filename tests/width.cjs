// Every page fills the window from side to side, whatever the size of the window and the panels.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(8000); p.on('pageerror', e => errs.push(e.message))
  const wait = ms => p.waitForTimeout(ms), box = s => p.locator(s).first().boundingBox(), end = r => r.x + r.width, near = (a, b, d, m) => assert(Math.abs(a - b) <= d, `${m}: ${a} and ${b}`)
  const tab = async t => { await p.click(`[data-tab=${t}]`); await wait(200); await p.waitForFunction(() => document.getElementById('busy').hidden); await wait(200) }
  const sizes = [[1920, 1000], [2560, 1300], [1360, 860], [960, 600]], each = async (name, f) => { for (const [w, h] of sizes) { await p.setViewportSize({ width: w, height: h }); await wait(250); await p.screenshot({ path: path.join(out, `w-${name}-${w}.png`) }); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' wider than the window'); await f(w, `${name} at ${w}`) } }
  const paper = async (w, m) => { const s = await box('#stage'), f = await box('#pages iframe'); near(f.x, s.x + 16, 1, m + ' left'); assert(end(s) - end(f) >= 15 && end(s) - end(f) <= 33, `${m} right: ${end(s) - end(f)}`) }
  const line = async (w, m) => { const t = await box('#time'), n = await box('.nums'); assert(end(n) >= end(t) - 17, `${m}: ${end(n)} of ${end(t)}`); const c = await p.locator('.nums .cell').nth(1).boundingBox(), k = await p.locator('.chip').nth(1).boundingBox(); near(k.x, c.x + 3, 1, m + ' chip'); near(k.width, c.width - 6, 1, m + ' chip width'); assert(c.width >= 119); await p.locator('.chip').nth(1).click(); await wait(80); near((await box('#head')).x, c.x, 1.5, m + ' playhead') }
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForSelector('.proj')
    await each('home', async (w, m) => { const r = await box('.proj'), s = await box('#shelf'); near(r.x, end(s) + 24, 1, m + ' left'); assert(w - end(r) <= 41, m + ' right') })
    await p.click('.openp'); await wait(300)
    for (const t of ['arrange', 'steps']) { await tab(t); await each(t, async (w, m) => { const a = await box('#left'), s = await box('#view'), r = await box('#right'); near(s.x, end(a), 1, m); near(end(s), r.x, 1, m); near(end(r), w, 1, m); if (t === 'steps') await line(w, m) }) }
    // many steps: columns keep a readable width and scroll
    await p.evaluate(() => { for (let i = 0; i < 20; i++) app.S.doc.steps.push(app.M.newStep()) }); await tab('steps'); assert.equal(await p.locator('.nums .cell').nth(1).evaluate(e => e.offsetWidth), 120); await p.evaluate(() => { app.S.doc.steps.length = 4 }); await tab('steps')
    for (const t of ['words', 'pages']) { await tab(t); await each(t, paper) }
    // resizing keeps the same place on screen, and a panel being dragged resizes the paper with it
    await p.setViewportSize({ width: 1360, height: 860 }); await tab('words'); const at = () => p.evaluate(() => { const P = document.getElementById('pages'); return (P.scrollTop - 22) / (P.scrollHeight - 44) })
    await p.click('#left [data-sheet]:nth-of-type(3)'); await wait(150); const a0 = await at(); await p.setViewportSize({ width: 1800, height: 860 }); await wait(300); near(await at(), a0, 0.01, 'place kept')
    const d = await box('#sleft'); await p.mouse.move(d.x + 4, 400); await p.mouse.down(); await p.mouse.move(d.x + 154, 400, { steps: 4 }); await p.mouse.up(); await wait(300); await paper(1800, 'after dragging a panel'); near(await at(), a0, 0.01, 'place kept after dragging')
    console.log('width: ok')
  } catch (e) { console.error('FAILED', e.message, e.stack.match(/width\.cjs:\d+/)?.[0]); await p.screenshot({ path: path.join(out, 'width-failed.png') }); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
