import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadTile,type Building} from '../../src/geo'
import {elevateTile,loadTerrain} from '../../src/terrain'
import {loadRoofs,applySurveys} from '../../src/world/roofs'
import {build} from '../../src/city/kernel'
import {PanelRuns} from '../../src/city/profiles'

const job={id:1,tx:1,tz:0,quality:'high' as const,detail:true}

test('Murray Hill curved office front keeps continuous floors across short survey chords',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const [tile,cell]=await Promise.all([loadTile(1,0),loadRoofs(0,0),loadTerrain(512,0)])
  const buildings=applySurveys(elevateTile(tile),cell).buildings.filter(b=>b.id===2155877036)
  assert.ok(buildings.length>1)
  const runs=new PanelRuns()
  assert.equal(build({...job,buildings},undefined,undefined,runs).error,undefined)
  // Inspect the same bays the renderer uses to place frames on the glass.
  const {runs:a}=runs.finish()
  let width=0,pitch=0
  for(let i=0;i<a.length;i+=13){
    if(a[i]<806||a[i]>868||a[i+1]<178||a[i+1]>190||a[i+2]>-.62||a[i+5]>9)continue
    assert.equal(a[i+9],16)
    assert.equal(a[i+7],1)
    assert.ok(a[i+8]>=11)
    pitch ||= a[i+6]
    assert.ok(Math.abs(a[i+6]-pitch)<.001)
    width+=a[i+4]
  }
  assert.ok(width>51)
})

test('an isolated narrow return between right angles is still opaque',()=>{
  const b:Building={id:1,kind:'office',material:'glass',roof:'flat',height:40,base:0,
    points:[0,0,18,0,18,.56,0,.56]}
  for(const points of [b.points,[0,.56,18,.56,18,0,0,0]]){
    const {normal,panel}=build({...job,buildings:[{...b,points}]}).batches[0]
    let ends=0
    for(let i=0;i<normal.length/3;i++)if(Math.abs(normal[i*3])===127){
      assert.equal(panel[i*4],57)
      ends++
    }
    assert.ok(ends>=8)
  }
})
