// Run with npx tsx tools/geo/sample.ts tx tz radius output.json
import { readFile, writeFile } from 'node:fs/promises'
import { loadTile } from '../../src/geo'
const [, , sx, sz, sr, output] = process.argv
const x = Number(sx), z = Number(sz), r = Number(sr)
if (![x, z, r].every(Number.isSafeInteger) || !output) throw Error('Expected: tx tz radius output.json')
globalThis.fetch = async path => new Response(await readFile('public' + path))
const tiles = []
for (let i = x-r; i <= x+r; i++) {
  for (let j = z-r; j <= z+r; j++) {
    const t = await loadTile(i, j)
    tiles.push(t)
    console.log(t.tx, t.tz, 'buildings', t.buildings.length, 'roads', t.roads.length, 'trees', t.trees.length / 2, 'areas', t.areas.length)
  }
}
await writeFile(output, JSON.stringify(tiles))
