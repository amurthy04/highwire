import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {loadTile,type Building,type GeoTile} from '../../src/geo'
import {elevateTile,loadTerrain} from '../../src/terrain'
import {applySurveys,loadRoofs} from '../../src/world/roofs'
import {SpatialIndex} from '../../src/world/spatial'
import {Motion,raycast,surfaceHeight,type MotionBuilding} from '../../src/motion'
import {roofAt} from '../../src/motion/geometry'
import {Batch,emitBuilding} from '../../src/city/geometry'
import {plan} from '../../src/city/style'
import {roofSupport} from '../../src/city/pitched'

const near=(a:number,b:number,eps=.001)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b)
async function tile(x:number,z:number){
  const [raw,cell]=await Promise.all([
    loadTile(x,z),loadRoofs(Math.floor(x/4),Math.floor(z/4)),loadTerrain(x*512,z*512)
  ])
  return applySurveys(elevateTile(raw),cell)
}

// Read the final indexed mesh, not an intermediate list of roof samples.
function compareMesh(b:Building,body:MotionBuilding,eps=.001){
  const batch=new Batch()
  const s=emitBuilding(batch,b,true)!
  assert.ok(s.pitch>0)
  const g=batch.build(),p=g.getAttribute('position'),n=g.getAttribute('normal'),index=g.index!
  let area=0,peak=-Infinity
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),u=index.getX(i+1),v=index.getX(i+2)
    if(n.getY(a)<=0)continue
    const x=(p.getX(a)+p.getX(u)+p.getX(v))/3,z=(p.getZ(a)+p.getZ(u)+p.getZ(v))/3
    const y=(p.getY(a)+p.getY(u)+p.getY(v))/3
    near(roofAt(body,x,z),y,eps)
    peak=Math.max(peak,p.getY(a),p.getY(u),p.getY(v))
    area+=Math.abs((p.getX(u)-p.getX(a))*(p.getZ(v)-p.getZ(a))-
      (p.getX(v)-p.getX(a))*(p.getZ(u)-p.getZ(a)))/2
  }
  near(area,s.area,eps*Math.max(1,s.extent))
  near(peak,b.height)
  g.dispose()
}

test('the mapped Midtown turret has four sloping sides meeting its recorded peak',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const full=await tile(1,-1)
  const source=full.buildings.find(b=>b.id===2155809357)!
  assert.equal(source.roof,'pyramidal')
  const s=plan(source),world=new SpatialIndex()
  world.add(full)
  const matches=world.query(s.cx,s.cz,2).filter(b=>b.id===source.id)
  assert.equal(matches.length,1)
  const body=matches[0]
  near(s.pitch,.305)
  near(surfaceHeight(world,s.cx,s.cz),source.height)
  for(let i=0;i<source.points.length;i+=2){
    const x=source.points[i],z=source.points[i+1]
    near(roofAt(body,x,z),s.eave)
    near(roofAt(body,(x+s.cx)/2,(z+s.cz)/2),s.eave+s.pitch/2)
  }
  // Axis of the real wall approach with the player's capsule radius.
  near(roofAt(body,537.61523,-366.6741,.41),s.eave)
  compareMesh(source,body)
  assert.equal(source.roofY,undefined)
  world.remove(full)
  assert.equal(world.query(s.cx,s.cz,2).length,0)
})

test('walkable ridges match the rendered triangles across gables, hips and concave returns',()=>{
  const b:Building={id:22,base:0,height:15,kind:'residential',roof:'gabled',points:[0,0,24,0,24,12,0,12]}
  for(const source of [b,{...b,roof:'hipped' as const},{...b,roof:'pyramidal' as const},
    {...b,points:[0,0,24,0,24,6,24,12,0,12,0,6]},
    {...b,points:[0,0,29,0,29,10,21,10,21,17,13,17,13,10,0,10]}]){
    compareMesh(source,roofSupport(source))
  }
  const full:GeoTile={tx:0,tz:0,size:512,lod:'detail',buildings:[b],trees:[],roads:[],areas:[]}
  const world=new SpatialIndex()
  world.floor=()=>0
  world.add(full)
  const h=(x:number,z:number)=>surfaceHeight(world,x,z)
  const s=plan(b)
  for(let i=0;i<=24;i++)near(h(i,6),b.height)
  near(h(12,3),s.eave+s.pitch/2)
  near(h(12,9),s.eave+s.pitch/2)
  const hit=raycast(world,new Vector3(12,20,3),new Vector3(12,10,3))
  assert.ok(hit&&hit.normal.z<0)
  near(hit.point.y,h(12,3))
  const runner=new Motion(world),forward=new Vector3(0,0,1)
  runner.teleport(new Vector3(12,h(12,1),1),forward)
  for(let i=0;i<120&&runner.pos.z<11;i++){
    runner.update(1/60,{move:forward,forward})
    assert.notEqual(runner.mode,'wallrun')
    near(runner.pos.y,h(runner.pos.x,runner.pos.z),.03)
  }
  assert.ok(runner.pos.z>=11)
})

test('suburban and rural roofs retain their pitch without duplicating buildings or changing surveys',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  for(const [x,z,min] of [[-33,-37,200],[-110,240,2]]){
    const full=await tile(x,z)
    const world=new SpatialIndex()
    world.add(full)
    const bodies=world.query((x+.5)*512,(z+.5)*512,512)
    let changed=0
    for(const b of full.buildings){
      if(!plan(b).pitch)continue
      const matches=bodies.filter(other=>other.id===b.id)
      assert.equal(matches.length,1)
      assert.ok(matches[0].roofY)
      if(changed<4)compareMesh(b,matches[0],.012)
      changed++
    }
    assert.ok(changed>=min)
  }
  const home:Building={id:47,height:18,base:10,kind:'residential',roof:'gabled',
    points:[0,0,16,0,16,12,0,12]}
  const measured={...home,roofY:[15,16,18,17]}
  const authored={...home,style:4}
  const flat={...home,roof:'flat' as const}
  for(const b of [measured,authored,flat])assert.equal(roofSupport(b),b)
})
