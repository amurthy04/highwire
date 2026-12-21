import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Mesh,Vector3} from 'three'
import {loadTile} from '../../src/geo'
import {loadTerrain,elevateTile} from '../../src/terrain'
import {applySurveys,loadRoofs} from '../../src/world/roofs'
import {SpatialIndex} from '../../src/world/spatial'
import {Motion,raycast,surfaceHeight} from '../../src/motion'
import {directionFor,landing} from '../../src/game/patrol'
import {PICKS} from '../../src/game/places'
import {CHAPTERS} from '../../src/game/story'
import {surveyedTowers,chrysler,empire,oneWorldTrade} from '../../src/world/landmarks/manhattan'
import {CHRYSLER,CHRYSLER_SHIFT,EMPIRE,TRADE} from '../../src/world/landmarks/manhattan/profiles'

const monuments=[
  {tower:EMPIRE,build:empire,doitt:778052,patches:75,tip:443.7},
  {tower:CHRYSLER,build:chrysler,doitt:464793,patches:56,tip:1046*.3048},
  {tower:TRADE,build:oneWorldTrade,doitt:1114961,patches:47,tip:1776*.3048}
]
async function survey(m:typeof monuments[number]){
  const {x,z}=m.tower
  const previous=globalThis.fetch
  try {
    globalThis.fetch=async url=>new Response(new Uint8Array(await readFile('public'+url)))
    const a=Math.floor(x/2048),b=Math.floor(z/2048)
    const [detail,skyline,roofs]=await Promise.all([
      loadTile(Math.floor(x/512),Math.floor(z/512)),loadTile(a,b,'distant'),loadRoofs(a,b),loadTerrain(x,z)
    ])
    assert(roofs)
    const offset=roofs.records.get(m.doitt)
    assert(offset!==undefined)
    assert.equal(roofs.view.getUint16(offset,true),m.patches)
    return [applySurveys(elevateTile(detail),roofs),elevateTile(skyline)]
  } finally {globalThis.fetch=previous}
}
function near(actual:number,expected:number,tolerance=.003){
  assert(Math.abs(actual-expected)<tolerance,actual+' != '+expected)
}

test('Measured Manhattan tower envelopes replace exactly their grouped map parts in both tile levels',async()=>{
  for(const m of monuments) {
    const {tower}=m
    const shells=(await survey(m)).map(tile=>{
      const source=tile.buildings.filter(b=>(b.parentId??b.id)===tower.id)
      assert(source.length>1)
      const adjusted=surveyedTowers(tile)
      assert(!adjusted.buildings.some(b=>(b.parentId??b.id)===tower.id))
      const parts=adjusted.buildings.filter(b=>b.id<=tower.start&&b.id>tower.start-tower.parts.length)
      assert.equal(parts.length,tower.parts.length)
      // Midtown's skyline tile owns both skyscrapers at once.
      const ordinary=tile.buildings.filter(b=>!monuments.some(({tower:t})=>(b.parentId??b.id)===t.id))
      const unaffected=adjusted.buildings.filter(b=>!monuments.some(({tower:t})=>b.id<=t.start&&b.id>t.start-t.parts.length))
      assert.deepEqual(unaffected.map(b=>b.id),ordinary.map(b=>b.id))
      for(const [i,p] of parts.entries()){
        assert('customTrim' in p&&p.customTrim===true&&'style' in p&&'floorHeight' in p&&'bayWidth' in p)
        near(p.height-p.ground!,tower.parts[i].hi)
        if(i)near(p.base,parts[i-1].height)
        let area=0
        for(let k=0,l=p.points.length-2;k<p.points.length;l=k,k+=2)
          area+=p.points[l]*p.points[k+1]-p.points[l+1]*p.points[k]
        assert(area>0)
      }
      return parts
    })
    assert.deepEqual(shells[0],shells[1])
  }
})

test('Sloping vaults, observation terraces, communications galleries and the open roof agree with player contact',async()=>{
  for(const m of monuments) {
    const [tile]=await survey(m)
    const scene=m.build(),s=scene.site,world=new SpatialIndex()
    const p=(u:number,v:number,y:number)=>{
      const [x,z]=s.point(u,v)
      return new Vector3(x,s.y+y,z)
    }
    const height=(u:number,v:number,ceiling=Infinity)=>{
      const [x,z]=s.point(u,v)
      return surfaceHeight(world,x,z,s.y+ceiling)-s.y
    }
    world.add(surveyedTowers(tile))
    world.register(s,s.forms)
    try {
      near(height(0,0),m.tip)
      const forms=s.forms.length
      for(const b of s.forms){
        assert(b.points.length>=6&&b.points.every(Number.isFinite)&&b.height>b.base)
        assert(!b.roofY||b.roofY.length*2===b.points.length)
      }
      assert.equal(new Set(s.forms.map(b=>b.id)).size,forms)
      if(m.tower===EMPIRE){
        near(height(0,17),95.5)
        near(height(20,17),299.2)
        near(height(0,11.23),322.7)
        near(height(0,12.986),325.773)
        near(height(0,5.035,380),377.22)
        const clear=raycast(world,p(-8,11.32,324.13),p(8,11.32,324.13),.36)
        assert.equal(clear,null)
      }
      if(m.tower===CHRYSLER){
        near(height(0,12.9),242.2-CHRYSLER_SHIFT)
        near(height(9.87,0),248.75-CHRYSLER_SHIFT)
        near(height(-9.87,0),248.75-CHRYSLER_SHIFT)
        near(height(8.74,0),255.65-CHRYSLER_SHIFT)
        near(height(7.11,0),264.55-CHRYSLER_SHIFT)
        near(height(5.14,0),272.25-CHRYSLER_SHIFT)
        for(let i=1;i<9;i++)assert(height(9.87,i)<height(9.87,i-1))
        const hit=raycast(world,p(9.87,0,260),p(9.87,0,230))
        assert(hit)
        near(hit.distance,260-248.75+CHRYSLER_SHIFT)
        assert(height(9.37,17.03)>206)
      }
      if(m.tower===TRADE){
        const lip=1368*.3048,deck=lip-10.2
        near(height(7,7),deck)
        near(height(18,0),deck+20.5)
        near(height(18,0,deck+18),deck+13.54)
        near(height(10,0),deck+13.54)
        near(height(15.91,15.91),lip)
        assert.equal(raycast(world,p(6,6,436),p(6,6,408),.27),null)
        const ring=raycast(world,p(18,0,436),p(18,0,408))
        assert(ring)
        near(ring.distance,436-deck-20.5)
        // At half-height, the tangent and diagonal glass approach the
        // same octagon. The narrow collision slices follow both faces.
        const y=(lip+185*.3048)/2
        const glass=raycast(world,p(44,0,y),p(0,0,y))
        assert(glass)
        near(44-glass.distance,(30.48+Math.SQRT2*22.86)*.5,.18)
      }
      await scene.prepare?.(4)
      assert.equal(s.forms.length,forms)
    } finally {world.unregister(s);s.dispose();scene.dispose?.()}
  }
})

test('One World Trade Center keeps the plaza, revolving doors and canopy separate during a climb',async()=>{
  const [tile]=await survey(monuments[2])
  const model=oneWorldTrade(),s=model.site,world=new SpatialIndex()
  world.add(surveyedTowers(tile))
  world.register(s,s.forms)
  try{
    for(let side=0;side<4;side++){
      const a=s.angle+side*Math.PI/2,c=Math.cos(a),t=Math.sin(a)
      const point=(u:number,y:number,d:number)=>new Vector3(
        s.x+c*(30.48+d)-t*u,s.y+y,s.z+t*(30.48+d)+c*u)
      const front=(u:number,y:number)=>{
        const hit=raycast(world,point(u,y,6),point(u,y,0))
        assert(hit)
        return 6-hit.distance
      }
      for(let j=-2;j<=2;j++)near(front(j*4.242,2.6),.79+1.381)
      near(front(2.121,2.6),.726) // Between doors.
      near(front(0,5.6),.726) // Beneath canopy.
      near(front(0,6.8),4.7)
      near(front(0,8),.726) // Projecting letters.
      near(front(0,32),.6675) // Upper podium fins.
      const up=raycast(world,point(0,2,3),point(0,8,3))
      assert(up)
      near(up.point.y-s.y,6.5175)
      near(surfaceHeight(world,up.point.x,up.point.z)-s.y,7.0315)
    }

    const pin=PICKS.find(p=>p.name==='Lower Manhattan')!
    const {base,forward}=landing(world,pin,directionFor(pin,CHAPTERS[0]))
    near(base.y,world.floor(base.x,base.z))
    const player=new Motion(world)
    player.teleport(base,forward)
    for(let i=0;i<180;i++){
      player.update(1/60,{move:forward,forward,swing:i>=60})
      const p=player.pos,y=p.y-s.y,d=(p.z-s.z)*Math.cos(s.angle)-(p.x-s.x)*Math.sin(s.angle)-30.48
      if(y>6.518-1.85&&y<7.031)assert(d>=4.7)
      if(y>17&&y<55)assert(d>.92)
    }
    assert(player.pos.y-s.y>20)
    assert.equal(player.mode,'wallrun')
  }finally{world.unregister(s);s.dispose();model.dispose?.()}
})

test('The tower models are finite, stay batched and drop close geometry with hysteresis',async()=>{
  for(const m of monuments){
    const model=m.build(),site=model.site
    const at=(d:number)=>{
      model.update?.(0,new Vector3(site.x+d,site.y+265,site.z))
      let calls=0,triangles=0
      site.root.traverseVisible(object=>{
        if(!(object instanceof Mesh))return
        const g=object.geometry,p=g.getAttribute('position')
        for(const name of ['position','normal','color','elevation']) {
          const a=g.getAttribute(name)
          assert.equal(a.count,p.count)
          assert(a.array.every(Number.isFinite))
        }
        const index=g.getIndex()
        assert(index&&index.array.every((n:number)=>n<p.count))
        triangles+=index.count/3
        calls++
      })
      return {calls,triangles}
    }
    try{
      const far=at(2400),mid=at(850),close=at(75)
      assert(far.calls===1&&far.triangles<6000)
      assert(mid.calls<=2&&mid.triangles<42000&&mid.triangles>far.triangles)
      assert(close.calls<=4&&close.triangles<79000&&close.triangles>mid.triangles)
      assert.deepEqual(at(241),close)
      assert.deepEqual(at(295),mid)
      assert.deepEqual(at(1580),mid)
      assert.deepEqual(at(1840),far)
    }finally{site.dispose();model.dispose?.()}
  }
})
