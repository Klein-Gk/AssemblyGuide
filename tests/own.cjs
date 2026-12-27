// Words & pictures: typing on the real pages, extra words and pictures dragged around them, blank pages, saving and reopening.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message))
  const wait = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: path.join(out, n + '.png') })
  const ev = (f, a) => p.evaluate(f, a), idle = async () => { await wait(80); await p.waitForFunction(() => document.getElementById('busy').hidden && ['words', 'pages'].includes(app.ui.tab)); await wait(250) }
  const order = mode => ev(async mode => (await app.build(() => {}, mode)).list.map(o => o.name).join(), mode)
  const printed = () => ev(async () => new DOMParser().parseFromString((await app.build(() => {}, 'final')).html, 'text/html').body.innerHTML)
  // screen position of something on the page
  const spot = async (sel, fx = 0.5, fy = 0.5, n = 0) => { const r = await inPage(sel).nth(n).boundingBox(); return [r.x + r.width * fx, r.y + r.height * fy] }
  const drag = async (from, to) => { await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 3 }); await p.mouse.move(...to, { steps: 3 }); await p.mouse.up(); await wait(120) }
  const inPage = f => p.frameLocator('#pages iframe').locator(f)
  const pic = (name, w, h, color, clear) => ev(([w, h, color, clear]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color; if (clear) x.arc(w / 2, h / 2, h / 3, 0, 7); else x.rect(0, 0, w, h); x.fill(); x.fillStyle = '#fff'; x.fillRect(w * .1, h * .1, w * .2, h * .2); return c.toDataURL('image/png').split(',')[1] }, [w, h, color, clear]).then(b => ({ name, mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }))
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await p.click('#homenew'); await p.evaluate(() => app.sample(true)); await wait(200); await wait(700)
    await p.click('[data-tab=words]'); await idle(); assert.equal(await order(), 'Cover,Parts,Steps 1 to 2,Steps 3 to 4'); assert.equal(await inPage('.page').count(), 4, 'the real pages'); await shot('o1-pages')
    assert.deepEqual(await p.locator('#tabs button').allTextContents(), ['Put together', 'Steps', 'Words & pictures', 'Pages', 'Animation'])
    await p.setViewportSize({ width: 960, height: 600 }); await wait(200); assert(await ev(() => { const r = [...document.querySelectorAll('#bar>*')].map(e => e.getBoundingClientRect()); return r.every((a, i) => a.right <= innerWidth && (!i || a.left >= r[i - 1].right)) }), 'top bar fits'); await p.setViewportSize({ width: 1360, height: 860 }); await wait(200)
    // the page list follows scrolling, by wheel, both ways; clicking it goes to the page
    const lit = () => p.locator('#left [data-sheet].on').allTextContents(), roll = async dy => { await p.mouse.move(660, 450); await p.mouse.wheel(0, dy); await wait(200) }
    assert.deepEqual(await lit(), ['1Cover']); await roll(1050); assert.deepEqual(await lit(), ['2Parts']); await roll(1000); assert.deepEqual(await lit(), ['3Steps 1 to 2']); await roll(5000); assert.deepEqual(await lit(), ['4Steps 3 to 4']); await shot('o1-scrolled')
    await p.click('#left >> text=Add text'); await wait(80); assert(await ev(() => app.S.doc.steps.slice(2).some(s => s.id === app.S.doc.items[0].on)), 'goes on the page in view'); await p.click('#undo'); await idle(); assert.deepEqual(await lit(), ['4Steps 3 to 4'])
    await roll(-9000); assert.deepEqual(await lit(), ['1Cover']); for (const n of [3, 4, 2, 1]) { await p.click(`#left [data-sheet]:nth-of-type(${n})`); await wait(150); assert.equal((await lit()).join()[0], String(n)); assert.equal((await lit()).length, 1) }
    // the title, typed on the cover
    await inPage('h1').click(); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('My <b>box</b>'); await wait(80)
    assert.equal(await ev(() => app.S.doc.title), 'My <b>box</b>'); assert.equal(await p.inputValue('#title'), 'My <b>box</b>'); assert.equal(await inPage('.num span').first().textContent(), 'My <b>box</b>')
    await p.locator('#right select').first().selectOption({ label: 'Extra large' }); await p.locator('#right select').nth(1).selectOption({ label: 'Centre' }); await wait(80)
    assert.deepEqual(await inPage('h1').evaluate(e => { const s = getComputedStyle(e); return [s.fontSize, s.textAlign] }), ['80px', 'center']); await shot('o2-title')
    await inPage('.intro').click(); await p.keyboard.type('Print in PETG.'); await p.keyboard.press('Enter'); await p.keyboard.type('Use 4 walls.'); assert.equal(await ev(() => app.S.doc.intro), 'Print in PETG.\nUse 4 walls.')
    // an instruction, typed on its page; the same words show in Steps. The look is shared by all steps
    await p.click('#left [data-sheet]:nth-of-type(3)'); await wait(100); await inPage('.note').nth(1).click(); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('Slide it in.'); await p.locator('#right select').first().selectOption({ label: 'Large' }); await wait(80)
    assert.deepEqual(await ev(() => app.S.doc.steps.map(s => s.note)), [null, 'Slide it in.', null, null]); assert(await inPage('.note').evaluateAll(es => es.every(e => parseFloat(getComputedStyle(e).fontSize) > 18))); await shot('o3-note')
    await p.click('#right >> text=Add a tip'); await p.keyboard.type('Mind the gap'); assert.equal(await ev(() => app.S.doc.steps[1].tip), 'Mind the gap')
    await inPage('.note').nth(1).click(); await p.click('#right >> text=Use automatic text'); await idle(); assert.equal(await ev(() => app.S.doc.steps[1].note), null); await p.click('#undo'); await idle(); assert.equal(await inPage('.note').nth(1).innerText(), 'Slide it in.')
    // extra words: typed, dragged within the step, resized, undone
    await inPage('article').nth(1).click({ position: { x: 400, y: 30 } }); await p.click('#left >> text=Add text'); await wait(80); await p.keyboard.type('Push until it clicks'); await wait(50)
    let it = await ev(() => ({ ...app.S.doc.items[0], step: app.S.doc.steps.findIndex(s => s.id === app.S.doc.items[0].on) })); assert(it.text === 'Push until it clicks' && it.step === 1, JSON.stringify(it))
    await p.keyboard.press('Escape'); await wait(50); let c = await spot('.it'); await drag(c, [c[0] + 60, c[1] + 40]); let q = await ev(() => app.S.doc.items[0]); assert(q.x > it.x + 0.05 && q.y > it.y + 0.05 && q.on === it.on, JSON.stringify(q))
    c = await spot('.size'); await drag(c, [c[0] - 80, c[1]]); assert(await ev(w => app.S.doc.items[0].w < w - 0.05, q.w)); await shot('o4-text')
    // dropped on the other step of the same sheet, then on another sheet: it belongs there, in the same place on the paper
    c = await spot('.it'); const up = await spot('article', 0.6, 0.5, 0); await drag(c, up); assert.equal(await ev(() => app.S.doc.steps.findIndex(s => s.id === app.S.doc.items[0].on)), 0); const c2 = await spot('.it'); assert(Math.hypot(c2[0] - up[0], c2[1] - up[1]) < 3, 'stays where it was dropped')
    await p.click('#undo'); await idle(); assert.equal(await ev(() => app.S.doc.steps.findIndex(s => s.id === app.S.doc.items[0].on)), 1)
    // dragged off the edge: kept on the paper
    c = await spot('.it'); await drag(c, [c[0] + 900 > 1060 ? 1055 : c[0] + 900, c[1]]); assert(await inPage('.it').evaluate(e => { const a = e.getBoundingClientRect(), b = e.closest('.page').getBoundingClientRect(); return a.right <= b.right + 1 && a.left >= b.left - 1 }))
    // pictures
    await p.setInputFiles('#picfile', [await pic('photo.png', 3000, 1500, '#3a7'), await pic('badge.png', 600, 600, '#c33', true)]); await wait(700)
    assert.deepEqual(await ev(() => app.S.doc.items.slice(1).map(x => [x.kind, x.ratio, x.img.slice(-3)])), [['image', 0.5, 'jpg'], ['image', 1, 'png']]); assert(!(await ev(() => JSON.stringify(app.S.doc).includes('data:image')))); await shot('o5-pics')
    await p.keyboard.press('Delete'); await wait(80); assert.equal(await ev(() => app.S.doc.items.length), 2); await p.click('#undo'); await idle(); assert.equal(await ev(() => app.S.doc.items.length), 3)
    const j = await ev(() => JSON.stringify(app.S.doc)); await p.setInputFiles('#picfile', [{ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('nope') }]); await wait(300); assert.match(await p.locator('#toast').textContent(), /bad\.png/); assert.equal(await ev(() => JSON.stringify(app.S.doc)), j)
    // a blank page comes after the one in view, and is not printed until something is on it
    await p.click('#left [data-sheet]:nth-of-type(1)'); await wait(80); await p.click('#left >> text=Add blank page'); await idle(); assert.equal(await order(), 'Cover,Blank page,Parts,Steps 1 to 2,Steps 3 to 4'); assert.equal(await order('final'), 'Cover,Parts,Steps 1 to 2,Steps 3 to 4')
    await inPage('.own .tx').first().click(); await p.keyboard.type('Before you start'); await inPage('.own .tx').nth(1).click(); await p.keyboard.type('Read this.'); await wait(80); assert.equal(await order('final'), 'Cover,Before you start,Parts,Steps 1 to 2,Steps 3 to 4'); assert.match(await p.locator('#left [data-sheet]').nth(1).textContent(), /Before you start/); await shot('o6-blank')
    await inPage('.own').click({ position: { x: 400, y: 700 } }); await wait(60); const where = p.locator('#right select').first()
    for (const [label, want] of [['Before step 1', 'Cover,Parts,Before you start,Steps 1 to 2,Steps 3 to 4'], ['After step 1', 'Cover,Parts,Step 1,Before you start,Steps 2 to 3,Step 4'], ['At the end', 'Cover,Parts,Steps 1 to 2,Steps 3 to 4,Before you start']]) { await where.selectOption({ label }); await idle(); assert.equal(await order(), want) }
    // things on a step stay with it when the number of steps per page changes
    for (const n of [1, 4, 2]) { await ev(n => { app.S.doc.perPage = n }, n); const h = await printed(); assert(await ev(([h, id]) => { const d = new DOMParser().parseFromString(h, 'text/html'); return d.querySelector(`[data-on="${id}"] .it`).textContent === 'Push until it clicks' }, [h, it.on]), 'per page ' + n) }
    // the PDF has the words, and none of the editing bits
    const h = await printed(); for (const s of ['My &lt;b&gt;box&lt;/b&gt;', 'Slide it in.', 'Mind the gap', 'Push until it clicks', 'Read this.']) assert(h.includes(s), s); assert(!/contenteditable|class="size"|Add an introduction/.test(h))
    // running off the bottom is pointed out
    await inPage('.own .tx').nth(1).click(); await p.keyboard.insertText('A long line of words. '.repeat(400)); await wait(150); assert.match(await p.locator('#left .warn').textContent(), /runs off the bottom of page 5/); await p.click('#undo'); await idle(); assert.equal(await p.locator('#left .warn').count(), 0)
    // delete the blank page and what is on it
    await inPage('.own').click({ position: { x: 400, y: 900 } }); await wait(60); await p.click('#right >> text=Delete page'); await idle(); assert.deepEqual(await ev(() => [app.S.doc.pages.length, app.S.doc.items.length]), [0, 3])
    // pictures dropped from another tab get a page of their own
    await p.click('[data-tab=steps]'); await wait(100); await ev(async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const b = await new Promise(r => c.toBlob(r)); await app.openFiles([new File([b], 'x.png', { type: 'image/png' })]) }); await idle(); assert.deepEqual(await ev(() => [app.ui.tab, app.S.doc.pages.length, app.S.doc.items.length]), ['words', 1, 4])
    // Pages shows the same thing, not editable
    await p.click('[data-tab=pages]'); await idle(); assert.equal(await inPage('[contenteditable]').count(), 0); assert.equal(await inPage('.it').count(), 4); assert(!(await p.locator('#right').isVisible())); await shot('o7-view')
    // save, start over, reopen: everything comes back exactly
    const back = await ev(async () => { const imgs = () => app.M.imagesIn(app.S.doc).map(n => app.M.images.get(n)), a = imgs(), doc = JSON.stringify(app.S.doc), z = app.pack(); await app.goHome(); for (const id of await app.store.list()) await app.store.remove(id); app.M.images.clear(); await app.openFiles([new File([z], 'a.asmguide')]); const b = imgs(); return [a.length, a.every((x, i) => x && x === b[i]), doc === JSON.stringify(app.S.doc)] }); assert.deepEqual(back, [3, true, true])
    // projects from before all this still open
    await ev(async () => { for (const k of ['pages', 'items', 'styles']) app.S.doc[k] = undefined; await app.openFiles([new File([app.pack()], 'old.asmguide')]) }); assert.deepEqual(await ev(() => [app.S.doc.pages, app.S.doc.items]), [[], []]); await p.click('[data-tab=words]'); await idle(); assert.equal(await inPage('.page').count(), 4)
    console.log('own: ok')
  } catch (e) { console.error('FAILED', e.message, e.stack.match(/own\.cjs:\d+/)?.[0]); await shot('own-failed'); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
