// Gathers the license texts of the open-source code inside the app into one file.
// node scripts/licenses.cjs <output file>
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '../node_modules')
const used = [
  ['occt-import-js', 'reads STEP files', 'https://github.com/kovacsv/occt-import-js', ['dist/license.occt-import-js.txt']],
  ['occt-import-js', 'Open CASCADE Technology, the geometry library inside occt-import-js', 'https://dev.opencascade.org', ['dist/license.occt.txt']],
  ['three', 'draws the 3D models', 'https://github.com/mrdoob/three.js', ['LICENSE']],
  ['three-mesh-bvh', 'works out how parts fit', 'https://github.com/gkjohnson/three-mesh-bvh', ['LICENSE']],
  ['fflate', 'opens 3MF and project files', 'https://github.com/101arrowz/fflate', ['LICENSE']],
  ['mp4-muxer', 'writes the video files', 'https://github.com/Vanilagy/mp4-muxer', ['LICENSE']]
]
const line = '='.repeat(78)
const out = ['Assembly Guide includes the open-source software below, unmodified. Thank you to its authors.',
  'The STEP reader is a separate, replaceable file: ui/occt-import-js.wasm (with occt-import-js.js) in the app\'s resources.', '']
for (const [name, what, url, files] of used) {
  const v = JSON.parse(fs.readFileSync(path.join(root, name, 'package.json'))).version
  out.push(line, `${name} ${v}: ${what}`, url, line, '', ...files.map(f => fs.readFileSync(path.join(root, name, f), 'utf8').trim()), '')
}
fs.writeFileSync(process.argv[2], out.join('\n'))
