// Home: the list of projects.
const webkit = require('../../fidget-generator/node_modules/playwright')[process.env.BROWSER || 'webkit'], path = require('path'), assert = require('assert'), http = require('http'), fs = require('fs')
const out = process.argv[2] || require('os').tmpdir(), ui = path.join(__dirname, '../ui'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(ui, path.basename(q.url === '/' ? 'index.html' : q.url)); fs.existsSync(f) ? r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)) : r.writeHead(404).end() })
srv.listen(0, async () => {
  const b = await webkit.launch(), p = await b.newPage({ viewport: { width: 1360, height: 860 } }), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message))
  const wait = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: path.join(out, n + '.png') })
  const ev = (f, a) => p.evaluate(f, a), start = () => ev(() => !document.getElementById('empty').hidden && !app.S.doc.parts.length)
  const make = async name => { await p.click('#homenew'); await p.evaluate(() => app.sample()); await wait(200); await p.fill('#title', name) }
  const names = () => p.locator('.proj b').allTextContents(), home = async () => { await p.click('#gohome'); await p.waitForFunction(() => !document.getElementById('home').hidden); await wait(120) }
  const more = async (name, what) => { await p.locator('.proj', { hasText: name }).locator('.dots').click(); await p.click(`#menu >> text=${what}`); await wait(150) }
  const heading = () => p.locator('#shown h1').textContent(), folders = () => p.locator('.fold .place').allTextContents()
  try {
    // nothing yet
    await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForSelector('.proj')
    // the sample box is there as a finished project, once, and is not offered for a new one
    assert.deepEqual(await names(), ['Sample box']); assert.match(await p.locator('.proj').textContent(), /5 parts, 4 steps/); assert(await p.locator('.proj img').evaluate(e => e.naturalWidth > 100)); await shot('h-sample')
    await p.click('.openp'); await wait(300); assert.deepEqual(await ev(() => app.S.doc.steps.map(s => s.parts.map(x => app.M.part(x.id).name).join('+'))), ['Box', 'Divider', 'Lid', 'Pin+Pin']); await home(); await p.click('#homenew'); assert.equal(await p.locator('text=/sample/i >> visible=true').count(), 0); await home()
    await more('Sample box', 'Delete project'); await p.click('#ask .bad'); await wait(200); assert.match(await p.locator('#projects').textContent(), /No projects yet/); assert(await ev(async () => JSON.parse(new TextDecoder().decode(await app.store.read('folders', 'json'))).sampled)); await shot('h0-none')
    await p.click('#homenew'); await wait(100); assert(await start()); assert(await p.locator('#gohome').isVisible()); assert(await p.locator('#save').isDisabled()); await shot('h1-new'); await home(); assert.deepEqual(await names(), [], 'a project with nothing in it is not kept')
    // two projects: newest change first, left without waiting for the autosave
    await make('First'); await home(); await p.click('#homenew'); await p.evaluate(() => app.sample(true)); await p.fill('#title', 'Second'); await wait(600); await home(); assert.deepEqual(await names(), ['Second', 'First'])
    assert.match(await p.locator('.proj').first().textContent(), /5 parts, 4 steps.*Today, \d/); assert(await p.locator('.proj img').evaluateAll(es => es.length === 2 && es.every(e => e.naturalWidth > 100)))
    // looking at a project doesn't change its date; changing it does
    const at = () => ev(async () => { const o = {}; for (const id of await app.store.list()) { const j = JSON.parse(new TextDecoder().decode(await app.store.read(id, 'json'))); o[j.doc.title] = j.at } return o }), t0 = await at()
    await p.click('.proj:nth-child(2) .openp'); await wait(300); assert.deepEqual(await ev(() => [app.S.doc.title, app.S.doc.parts.length, app.S.doc.steps.length, document.title]), ['First', 5, 0, 'First']); assert.equal(await p.inputValue('#title'), 'First'); assert(await p.locator('#undo').isDisabled()); await wait(1800); await home(); assert.deepEqual(await at(), t0); assert.deepEqual(await names(), ['Second', 'First'])
    await p.click('.proj:nth-child(2) .openp'); await wait(300); await p.fill('#title', 'First again'); await home(); assert.deepEqual(await names(), ['First again', 'Second'])
    // Home from every tab, and in the middle of making a move
    for (const t of ['arrange', 'steps', 'words', 'pages']) { await p.click('.proj:has-text("Second") .openp'); await wait(250); await p.click(`[data-tab=${t}]`); await wait(60); await home(); assert(await ev(() => document.getElementById('busy').hidden), t) }
    await p.click('.proj:has-text("Second") .openp'); await wait(250); await p.click('#left >> text=New move'); await home(); await p.click('.proj:has-text("Second") .openp'); await wait(250); assert.equal(await ev(() => app.S.doc.steps.length), 4); await home()
    // quick changes land in the right project
    for (const n of ['A', 'B', 'C']) { await p.click('.proj:has-text("First again") .openp'); await wait(200); await ev(n => { app.S.doc.by = n }, n); await p.fill('#title', 'First again ' + n); await home() }
    assert.deepEqual((await names()).sort(), ['First again C', 'Second']); await shot('h2-list')
    // dates further back
    await ev(async () => { const day = 864e5, ids = await app.store.list(); for (const [i, id] of ids.entries()) { const j = JSON.parse(new TextDecoder().decode(await app.store.read(id, 'json'))); j.at = i ? new Date(2025, 2, 9, 12).getTime() : new Date().setHours(12) - day; await app.store.write(id, 'json', new TextEncoder().encode(JSON.stringify(j))) } })
    await p.click('#homenew'); await home(); const when = await p.locator('.proj time').allTextContents(); assert.match(when[0], /^Yesterday, /); assert.match(when[1], /2025/)
    // a project file: joins the list once, however often it is opened
    await p.click('.proj .openp >> nth=0'); await wait(250); const title = await ev(() => app.S.doc.title), [d] = await Promise.all([p.waitForEvent('download'), p.click('#save')]), file = path.join(out, 'saved.asmguide'); await d.saveAs(file); await home()
    await p.setInputFiles('#file', file); await wait(500); assert.equal(await ev(() => app.S.doc.title), title); await home(); assert.equal((await names()).length, 2)
    await more(title, 'Delete project'); await wait(100); await shot('h3-delete'); await p.click('#ask >> text=Cancel'); await wait(100); assert.equal((await names()).length, 2); await more(title, 'Delete project'); await p.click('#ask .bad'); await wait(150); assert.equal((await names()).length, 1); assert(!(await names()).includes(title))
    await p.setInputFiles('#file', file); await wait(500); await home(); assert.equal((await names())[0], title); assert.equal((await names()).length, 2)
    // buttons sit in the upper left corner, the small Archive tab at the bottom left
    const B = async s => p.locator(s).boundingBox(), nb = await B('#homenew'), ab = await B('#archive'); assert.equal(await p.locator('#shelf .top button').count(), 1); assert(nb.x < 20 && nb.y < 20, 'top left'); assert(ab.x < 20 && ab.y + ab.height > 840 && ab.width < 110, 'bottom left ' + JSON.stringify(ab))
    // folders: made and named, filled by menu and by dragging
    const t1 = await at(), other = (await names()).find(n => n !== title)
    await p.click('#newfolder'); await wait(120); await p.keyboard.type('Boxes'); await p.keyboard.press('Enter'); await wait(150); assert.deepEqual(await folders(), ['Boxes0'])
    await more(title, 'Boxes'); assert.deepEqual(await folders(), ['Boxes1']); await p.click('.fold .place'); await wait(120); assert.equal(await heading(), 'Boxes'); assert.deepEqual(await names(), [title])
    await p.click('#folders > .place'); await wait(120); assert.equal((await names()).length, 2); assert.match(await p.locator('.proj', { hasText: title }).textContent(), /· Boxes/)
    await p.locator('.proj', { hasText: other }).dragTo(p.locator('.fold')); await wait(200); assert.deepEqual(await folders(), ['Boxes2'], 'dragged in'); await more(other, 'Take out of folder'); assert.deepEqual(await folders(), ['Boxes1'])
    await p.locator('.proj', { hasText: other }).locator('.dots').click(); await shot('h5-menu'); await p.keyboard.press('Escape'); assert(await p.locator('#menu').isHidden()); await p.locator('.proj', { hasText: other }).locator('.dots').click(); await p.mouse.click(700, 700); assert(await p.locator('#menu').isHidden())
    await more(other, 'New folder…'); await p.keyboard.type('Lids'); await p.keyboard.press('Enter'); await wait(150); assert.deepEqual(await folders(), ['Boxes1', 'Lids1'])
    // a new project started inside a folder lands there
    await p.click('.fold >> nth=1'); await wait(100); await make('In lids'); await home(); assert.equal(await heading(), 'Lids'); assert.deepEqual(await names(), ['In lids', other]); await shot('h6-folder')
    // archive: out of the lists, still there, and back to the same folder. Dates don't change
    await more('In lids', 'Archive project'); assert.deepEqual(await names(), [other]); assert.equal(await p.locator('#archive').textContent(), 'Archive (1)'); await p.click('#archive'); await wait(120); assert.equal(await heading(), 'Archive'); assert.deepEqual(await names(), ['In lids']); await shot('h7-archive')
    await p.click('.proj .openp'); await wait(250); assert.equal(await ev(() => app.S.doc.title), 'In lids'); await home(); await more('In lids', 'Put back'); assert.deepEqual(await names(), []); assert.deepEqual(await folders(), ['Boxes1', 'Lids2'])
    const t2 = await at(); for (const n of [title, other]) assert.equal(t2[n], t1[n])
    // rename, and delete a folder: its projects stay
    const fold = async (n, what) => { await p.locator('.fold').nth(n).hover(); await p.locator('.fold').nth(n).locator('.dots').click(); await p.click(`#menu >> text=${what}`); await wait(120) }
    await fold(1, 'Rename'); await p.keyboard.type('Covers'); await p.keyboard.press('Enter'); await wait(150); assert.deepEqual(await folders(), ['Boxes1', 'Covers2']); await fold(1, 'Rename'); await p.keyboard.type('zzz'); await p.keyboard.press('Escape'); await wait(150); assert.deepEqual(await folders(), ['Boxes1', 'Covers2'])
    await fold(1, 'Delete folder'); await p.click('#ask .bad'); await wait(150); assert.deepEqual(await folders(), ['Boxes1']); await p.click('#folders > .place'); await wait(120); assert.equal((await names()).length, 3)
    await more('In lids', 'Delete project'); await p.click('#ask .bad'); await wait(200); assert.equal((await names()).length, 2); assert.deepEqual(await ev(async () => { const l = JSON.parse(new TextDecoder().decode(await app.store.read('folders', 'json'))); return [l.folders.length, Object.keys(l.in).length, Object.keys(l.archived).length] }), [1, 1, 0])
    // a broken file or a broken entry harms nothing
    await p.setInputFiles('#file', [{ name: 'bad.asmguide', mimeType: 'application/zip', buffer: Buffer.from('nope') }]); await wait(300); assert(await p.locator('#home').isVisible()); await ev(() => app.store.write('broken1', 'json', new Uint8Array([1, 2]))); await p.click('#homenew'); await home(); assert.equal((await names()).length, 3); await p.click('.proj:has-text("Unreadable") .openp'); await wait(300); assert(await p.locator('#home').isVisible())
    await p.click('.proj .openp >> nth=0'); await wait(250); await p.setViewportSize({ width: 960, height: 600 }); await wait(200); await shot('h4-small'); assert(await ev(() => { const r = [...document.querySelectorAll('#bar>*')].map(e => e.getBoundingClientRect()), b = [...document.querySelectorAll('#bar button')].map(e => e.getBoundingClientRect()); return b.every(x => x.right <= innerWidth && x.left >= 0) && r.every((a, i) => !i || a.left >= r[i - 1].right) && b[0].left < 20 && document.querySelector('#bar button').textContent === 'Home' && document.getElementById('title').offsetWidth > 70 }), 'top bar fits, Home first')
    console.log('home: ok')
  } catch (e) { console.error('FAILED', e.message, e.stack.match(/home\.cjs:\d+/)?.[0]); await shot('home-failed'); process.exitCode = 1 }
  if (errs.length) { console.error(errs); process.exitCode = 1 }
  await b.close(); srv.close()
})
