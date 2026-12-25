// node scripts/make-ico.cjs <iconset folder> <out.ico>: wraps the PNG icons in a Windows .ico
const fs = require('fs'), [, , dir, out] = process.argv, pics = [[16, '16x16'], [32, '32x32'], [64, '32x32@2x'], [128, '128x128'], [256, '256x256']].map(([n, f]) => [n, fs.readFileSync(`${dir}/icon_${f}.png`)])
const head = Buffer.alloc(6 + 16 * pics.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(pics.length, 4); let at = head.length
pics.forEach(([n, b], i) => { const o = 6 + i * 16; head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12); at += b.length })
fs.writeFileSync(out, Buffer.concat([head, ...pics.map(p => p[1])]))
