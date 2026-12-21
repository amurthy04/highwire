import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {loadTile} from '../../src/geo'
import {loadTerrain,elevateTile} from '../../src/terrain'
import {applySurveys,loadRoofs} from '../../src/world/roofs'
import {prepareCityLandmarks} from '../../src/city/theatre'
import {plan} from '../../src/city/style'
import {Batch,type DisplaySurface} from '../../src/city/geometry'
import {billboardCases} from '../../src/city/signage'
import {BoardLights,plazaField} from '../../src/city/emitter'
import {PLACARD,RATE} from '../../src/city/marquee'
import {skyCycle} from '../../src/environment'

test('the surveyed square keeps distinct campaigns on nearby sightlines across tile boundaries',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const batch=new Batch(),owners:number[]=[]
  for(const tx of [-1,0])for(const tz of [-3,-2]){
    const [raw,cell]=await Promise.all([loadTile(tx,tz),loadRoofs(Math.floor(tx/4),Math.floor(tz/4)),loadTerrain(tx*512,tz*512)])
    const tile=prepareCityLandmarks(applySurveys(elevateTile(raw),cell),cell)
    for(const b of tile.buildings){
      billboardCases(batch,b,plan(b))
      while(owners.length<batch.displays.length)owners.push(b.id)
    }
  }
  const mesh=batch.build()
  t.after(()=>mesh.dispose())
  const faces=batch.displays.map((b,index)=>{
    const p=b.points
    const center=new Vector3((p[4]+p[6])/2,(b.base+b.height)/2,(p[5]+p[7])/2)
    const front=new Vector3(p[7]-p[5],0,p[4]-p[6]).normalize()
    return {center,front,scene:b.style-64,owner:owners[index]}
  })
  assert.equal(faces.length,89)
  assert.equal(faces.filter(f=>f.scene===PLACARD).length,1)
  assert.equal(faces.filter(f=>f.scene>=24&&f.scene<32).length,4)
  // The full tower is visible at street level from Seventh Avenue. The
  // opposing banks fill the entire frame on the approach to 42nd St.
  const approach=faces.filter(f=>f.scene<8&&(f.owner===2139029568||
    (f.owner===2139029508||f.owner===2139029509)&&f.front.z<-.8))
  const banks=faces.filter(f=>[2139029579,2139031327,2139031334].includes(f.owner))
  assert.equal(new Set(approach.map(f=>f.scene)).size,7)
  assert.equal(new Set(banks.map(f=>f.scene)).size,6)
  const attr=mesh.getAttribute('panel')
  let index=0
  for(let i=0;i<attr.count;i+=4){
    const style=attr.getX(i)
    if(style<64||style>=96&&style!==64+PLACARD)continue
    const surface=batch.displays[index++]
    assert.equal(surface.style,style)
    assert.equal(surface.displaySeed,attr.getY(i))
  }
  assert.equal(index,faces.length)
  for(const [i,a] of faces.entries())for(const b of faces.slice(0,i)){
    if(a.scene!==b.scene||a.center.distanceTo(b.center)>=65)continue
    // The tower can carry the same campaign on returns facing away
    // from one another, with a solid building between the screens.
    const delta=a.center.clone().sub(b.center)
    assert.ok(a.owner===b.owner&&a.front.dot(b.front)<-.9&&delta.dot(a.front)>0&&delta.dot(b.front)<0,
      'repeated campaign '+a.scene+' at '+a.center.toArray()+' and '+b.center.toArray())
  }
})

function surface(x:number,advert:number,displaySeed:number):DisplaySurface {
  return {id:x,kind:'commercial',base:0,height:7,points:[x-3,0,x+3,0,x+3,1,x-3,1],
    style:64+advert,displaySeed}
}

test('a complete loop keeps both decks distinct through every wipe and freezes under a stopped clock',t=>{
  const boards=new BoardLights(),before=skyCycle.clock.value,eye=new Vector3(0,4,12)
  t.after(()=>{boards.dispose();skyCycle.clock.value=before})
  for(const group of [0,8]){
    const displays=Array.from({length:8},(_,i)=>surface(i*7,group+i,42+i))
    boards.add(1,[...displays,surface(56,PLACARD,0),surface(63,24,0)])
    const seen=new Set<number>()
    for(let k=0;k<8*256;k++){
      skyCycle.clock.value=k/(256*RATE)
      boards.update(eye)
      assert.equal(plazaField.uBoardCount.value,10)
      const led=plazaField.uBoardLumen.value,blend=plazaField.uBoardBlend.value
      seen.add(led[0].w)
      const active=new Set<number>()
      let changing=0
      for(let i=0;i<8;i++){
        const ad=led[i].w
        assert.ok(ad>=group&&ad<group+8)
        active.add(ad)
        if(blend[i].y>0){
          const partner=led.findIndex(col=>col.w===blend[i].x)
          assert.ok(partner>=0&&partner!==i)
          assert.equal(blend[partner].x,ad)
          assert.equal(blend[partner].y,blend[i].y)
          changing++
        }
      }
      assert.equal(active.size,8)
      assert.ok(changing===0||changing===2)
      assert.equal(led[8].w,PLACARD)
      assert.equal(led[9].w,24)
      assert.equal(blend[8].y+blend[9].y,0)
    }
    assert.equal(seen.size,8)
    const still=plazaField.uBoardLumen.value.map(col=>col.toArray())
    boards.update(eye)
    assert.deepEqual(plazaField.uBoardLumen.value.map(col=>col.toArray()),still)
  }
})
