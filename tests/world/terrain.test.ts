import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { clipTerrainTriangle, decodeHeight, terrain, loadTerrain } from '../../src/terrain'
import { project } from '../../src/geo/types'

const diskFetch = (async (url: string) => new Response(await readFile('public'+url))) as typeof fetch

test('terrain can be sampled on both sides of boundaries and beside four real campuses', async () => {
  const tmp = global.fetch
  global.fetch=diskFetch
  try {
    for(const [loc,lat,lon,min,max] of [
      ['Fifth Ave',40.7484,-73.9857,3,55],
      ['Princeton',40.3487,-74.6592,40,100],
      ['Cornell',42.448,-76.485,180,360],
      ['NYU',40.7298,-73.9974,0,50],
      ['Columbia',40.8076,-73.9626,20,80],
      ['Hudson',40.7357,-74.0202,0,1],
      ['Marcy',44.1127,-73.9237,1400,1660],
      ['Niagara',43.083,-79.071,60,200],
      ['Montauk',41.071,-71.858,0,40],
      ['Cape May',38.934,-74.91,0,12],
    ] as const) {
      const {x,z}=project(lon,lat)
      await loadTerrain(x,z)
      const y=terrain(x,z)
      assert.ok(y>=min && y<=max,loc+' altitude '+y+' m')
    }
    const y=terrain(-.01,-4)
    await loadTerrain(-2,-4)
    assert.equal(terrain(-.01,-4),y)
  } finally {global.fetch=tmp}
})
test('terrain partition preserves winding, planar heights, and area', () => {
  let seed=333
  const uniform=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  for(let i=0;i<180;i++) {
    const [ax,az,bx,bz,cx,cz]=Array.from({length:6},()=>i%2 ? (uniform()-.5)*1024:64*(Math.floor(uniform()*12)-6))
    const twiceArea=(bx-ax)*(cz-az)-(bz-az)*(cx-ax)
    let sum=0
    clipTerrainTriangle(ax,az,bx,bz,cx,cz,(x,z,y,u,v,w,q,r,s)=>{
      const area=(u-x)*(r-z)-(v-z)*(q-x)
      assert.ok(area*twiceArea>=0)
      assert.ok(Math.abs((y+w+s)/3-terrain((x+u+q)/3,(z+v+r)/3))<1e-5)
      sum+=area
    })
    assert.ok(Math.abs(twiceArea-sum)<1e-4)
  }
})
test('a corrupted terrain patch cannot be used as a valid mesh',()=>{
  assert.throws(()=>decodeHeight(new ArrayBuffer(13)))
})
test('index contains both states and neighboring elevation patches agree within their shared aprons',async()=>{
  const keys=JSON.parse(await readFile('public/elevation/index.json','utf8')) as string[]
  assert.ok(keys.length>600)
  const patch=async (name:string)=>decodeHeight(gunzipSync(await readFile('public/elevation/'+name+'.ewt')).buffer as ArrayBuffer)
  const left=await patch('-1_0')
  const right=await patch('0_0')
  for(let z=0;z<289;z++) for(let x=0;x<33;x++) assert.equal(left[z*289+256+x],right[z*289+x])
})
