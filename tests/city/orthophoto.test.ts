import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import test from 'node:test'
import photos from '../../src/city/rooftops/photos.json'
import {RoofSurvey} from '../../src/city/rooftops/survey'
import {PICKS} from '../../src/game/places'
import selection from '../../tools/city/roof-pages.json'

const root='public/city/orthos/'
const catalog=JSON.parse(readFileSync(root+'manifest.json','utf8'))

test('the complete NYC selection and both raster sizes agree with the published roof catalog',()=>{
  assert.deepEqual(Object.keys(catalog.sha256).sort(),photos)
  assert.deepEqual(readdirSync(root).filter(p=>p.endsWith('.webp')).sort(),photos.map(id=>id+'.webp').sort())
  assert.equal(new Set(Object.values(catalog.sha256)).size,photos.length)
  assert.equal(catalog.gutterFraction,1/32)
  assert.equal(catalog.defaultPagePixels,1024)
  assert.equal(catalog.gridAreaKm2,Number((photos.length*256**2/1e6).toFixed(5)))
  const planned=new Set<string>()
  for(const [group,cells] of Object.entries(selection)){
    assert.equal(catalog.districtCounts[group],cells.length,group)
    for(const [x,z,zoom] of cells){
      const id=x+'_'+z
      assert.ok(!planned.has(id)&&catalog.sha256[id],id)
      planned.add(id)
      assert.equal(catalog.pagePixelsOverride[id]??catalog.defaultPagePixels,zoom===19?1024:512,id)
    }
  }
  for(const id of Object.keys(catalog.pagePixelsOverride))assert.ok(catalog.sha256[id],id)
  assert.equal(planned.size+(catalog.districtCounts.additional??0),photos.length)
})

test('travel across the four covered boroughs activates the right signed page coordinates',async t=>{
  const pixels=new Uint8ClampedArray(4*512*512)
  const requests=new Set<string>()
  const survey=new RoofSurvey('medium',async url=>{
    requests.add(url)
    return pixels
  })
  t.after(()=>survey.dispose())
  for(const [name,x,z] of [
    ['Columbia University',7,-26],['New York University',-4,7],
    ['DUMBO',-2,19],['Long Island City',13,-1],['Yankee Stadium',19,-36]
  ] as const){
    const pin=PICKS.find(place=>place.name===name)!
    assert.deepEqual([Math.floor(pin.x/256),Math.floor(pin.z/256)],[x,z],name)
    requests.clear()
    await survey.focus(pin,true)
    assert.ok(requests.has('/city/orthos/'+x+'_'+z+'.webp'),name)
    const i=4*((x&3)+4*(z&3))
    assert.deepEqual([...survey.uniforms.uRoofIndex.value.slice(i,i+3)],[x,z,1],name)
  }
})
