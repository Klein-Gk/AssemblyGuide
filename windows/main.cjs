// Windows shell: window, menus, saving and PDF. The screens are the same ones the Mac app uses (../ui).
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell } = require('electron')
const fs = require('fs'), path = require('path')

const env = process.env, testing = !!env.GUIDE_DATA      // tests only: own data folder, no save dialogs
if (testing) app.setPath('userData', path.join(env.GUIDE_DATA, 'profile'))
const data = testing ? env.GUIDE_DATA : path.join(app.getPath('appData'), 'Assembly Guide')
const projects = path.join(data, 'projects')
const ui = fs.existsSync(path.join(__dirname, 'ui')) ? path.join(__dirname, 'ui') : path.join(__dirname, '../ui')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json' }
let win, pending = null, printing = '', leaving = false

const projectIn = argv => argv.slice(1).find(a => /\.asmguide$/i.test(a) && fs.existsSync(a)) || null
if (!testing && !app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', (e, argv) => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus(); pending = projectIn(argv); if (pending) js('app.openPending()')
})
protocol.registerSchemesAsPrivileged([{ scheme: 'guide', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const js = s => win.webContents.executeJavaScript(s + '; 0', true).catch(() => {})
const send = (body, type, status = 200) => new Response(body, { status, headers: { 'content-type': type } })
async function serve(req) {
  const u = new URL(req.url), name = path.basename(decodeURIComponent(u.pathname))
  if (u.pathname === '/print') return send(printing, TYPES['.html'])
  let file = path.join(ui, name)
  if (u.pathname.startsWith('/session/')) file = path.join(data, name)
  if (u.pathname.startsWith('/projects/')) file = path.join(projects, name)
  if (u.pathname.startsWith('/pending/')) { file = pending; pending = null }
  try { return send(await fs.promises.readFile(file), TYPES[path.extname(file)] || 'application/octet-stream') } catch { return send('', 'text/plain', 404) }
}

async function save(buf, name) {
  if (testing) { const f = path.join(data, name); fs.writeFileSync(f, buf); return f }
  const ext = path.extname(name).slice(1), kind = ext === 'pdf' ? 'PDF' : ext === 'mp4' ? 'MP4 video' : 'Assembly Guide project'
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: kind, extensions: [ext] }] })
  if (r.canceled || !r.filePath) return false
  await fs.promises.writeFile(r.filePath, buf)
  if (ext === 'pdf' || ext === 'mp4') shell.openPath(r.filePath)
  return r.filePath
}
async function pdf(m) {
  printing = m.html
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: true } })
  try {
    await w.loadURL('guide://app/print')
    await w.webContents.executeJavaScript('Promise.all([...document.images].map(i => i.decode().catch(() => {}))).then(() => document.fonts.ready).then(() => 0)')
    return await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } })
  } finally { w.destroy(); printing = '' }
}
ipcMain.handle('app', async (e, m) => {
  if (e.sender !== win.webContents) throw new Error('Unknown request')
  const name = path.basename(String(m.name || 'Assembly guide'))
  if (m.op === 'autosave') {
    if (!/^[a-z0-9]{1,16}\.(asmguide|json)$/.test(m.file)) throw new Error('Bad request')
    const f = path.join(projects, m.file); await fs.promises.writeFile(f + '.new', Buffer.from(m.b64, 'base64')); await fs.promises.rename(f + '.new', f); return true
  }
  if (m.op === 'projects') return (await fs.promises.readdir(projects)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))
  if (m.op === 'remove') {
    if (!/^[a-z0-9]{1,16}$/.test(m.id)) throw new Error('Bad request')
    for (const ext of ['json', 'asmguide']) { const f = path.join(projects, m.id + '.' + ext); if (fs.existsSync(f)) await (testing ? fs.promises.rm(f) : shell.trashItem(f)) }
    return true
  }
  if (m.op === 'retire') {      // the single session of older versions, now in the project list
    for (const ext of ['json', 'asmguide']) { const f = path.join(data, 'session.' + ext); if (fs.existsSync(f)) await fs.promises.rename(f, path.join(data, 'session-old.' + ext)) }
    return true
  }
  if (m.op === 'save') return save(Buffer.from(m.b64, 'base64'), name)
  if (m.op === 'pdf') return save(await pdf(m), name)
  throw new Error('Unknown request')
})

function menu() {
  const item = (label, accelerator, code) => ({ label, accelerator, click: () => js(code) })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '&File', submenu: [item('New Project', 'CmdOrCtrl+N', 'app.fresh()'), item('Open or Add Files…', 'CmdOrCtrl+O', 'app.open()'), { type: 'separator' }, item('Save Project…', 'CmdOrCtrl+S', 'app.save()'), item('Export PDF…', 'CmdOrCtrl+E', 'app.pdf()'), item('Export Video…', 'CmdOrCtrl+Shift+E', 'app.video()'), { type: 'separator' }, { role: 'quit', label: 'Exit' }] },
    { label: '&Edit', submenu: [item('Undo', 'CmdOrCtrl+Z', 'app.undo()'), item('Redo', 'CmdOrCtrl+Y', 'app.redo()'), { ...item('Redo', 'CmdOrCtrl+Shift+Z', 'app.redo()'), visible: false, acceleratorWorksWhenHidden: true }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: '&View', submenu: [{ role: 'togglefullscreen', label: 'Full Screen' }] },
    { label: '&Help', submenu: [{ label: 'Open Source Licenses', click: () => shell.openPath(path.join(__dirname, 'Open Source Licenses.txt')) }, { label: 'About Assembly Guide', click: () => dialog.showMessageBox(win, { title: 'About', message: 'Assembly Guide', detail: `Version ${require('./package.json').version}` }) }] }
  ]))
}

app.whenReady().then(async () => {
  fs.mkdirSync(projects, { recursive: true }); protocol.handle('guide', serve); pending = projectIn(process.argv)
  win = new BrowserWindow({ width: 1360, height: 860, minWidth: 960, minHeight: 600, backgroundColor: '#1b1b1d', title: 'Assembly Guide', icon: path.join(__dirname, 'icon.ico'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } })
  menu()
  win.webContents.on('will-navigate', e => e.preventDefault()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // write any change from the last moment before closing
  win.on('close', e => { if (leaving) return; e.preventDefault(); leaving = true; Promise.race([win.webContents.executeJavaScript('window.flushSave?.()').catch(() => {}), new Promise(r => setTimeout(r, 4000))]).finally(() => win.close()) })
  await win.loadURL('guide://app/index.html')
  if (testing && env.GUIDE_TEST_JS) {
    const r = await win.webContents.executeJavaScript(`(async () => { ${fs.readFileSync(env.GUIDE_TEST_JS, 'utf8')} })()`).catch(e => 'ERROR ' + e.message)
    console.log('test script:', r); win.close()
  }
})
app.on('window-all-closed', () => app.quit())
