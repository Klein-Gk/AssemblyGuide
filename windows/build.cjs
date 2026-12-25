// Builds the Windows app (works from a Mac too): node windows/build.cjs  ->  windows/out/Assembly Guide-win32-x64
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), root = path.join(__dirname, '..'), stage = path.join(__dirname, 'stage')
;(async () => {
  const { packager } = await import('@electron/packager')
  require(path.join(root, 'node_modules/esbuild')).buildSync({ entryPoints: [path.join(root, 'src/main.js')], bundle: true, minify: true, format: 'iife', outfile: path.join(root, 'ui/app.js') })
  for (const f of ['occt-import-js.js', 'occt-import-js.wasm']) fs.copyFileSync(path.join(root, 'node_modules/occt-import-js/dist', f), path.join(root, 'ui', f))
  fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage)
  for (const f of ['main.cjs', 'preload.cjs', 'icon.ico']) fs.copyFileSync(path.join(__dirname, f), path.join(stage, f))
  const { name, productName, version, main } = require('./package.json')
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name, productName, version, main }))
  fs.cpSync(path.join(root, 'ui'), path.join(stage, 'ui'), { recursive: true, filter: f => !f.endsWith('.DS_Store') })
  execFileSync(process.execPath, [path.join(root, 'scripts/licenses.cjs'), path.join(stage, 'Open Source Licenses.txt')])
  const out = await packager({ dir: stage, out: path.join(__dirname, 'out'), overwrite: true, platform: 'win32', arch: 'x64', name: 'Assembly Guide', icon: path.join(__dirname, 'icon.ico'), electronVersion: require('electron/package.json').version, prune: false, asar: false, win32metadata: { ProductName: 'Assembly Guide', FileDescription: 'Assembly Guide', CompanyName: '' } })
  // only English interface texts are needed
  const loc = path.join(out[0], 'locales'); for (const f of fs.readdirSync(loc)) if (f !== 'en-US.pak') fs.rmSync(path.join(loc, f))
  console.log('Built:', out[0])
})().catch(e => { console.error(e); process.exit(1) })
