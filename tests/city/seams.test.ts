import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {readFileSync} from 'node:fs'
import {loadTile,type Building,type GeoTile} from '../../src/geo'
import {elevateTile,loadTerrain} from '../../src/terrain'
import {City} from '../../src/city'
import {build,type Job} from '../../src/city/kernel'
import {PanelRuns} from '../../src/city/profiles'
import {Batch,emitBuilding} from '../../src/city/geometry'
import {facades,resolveSeams,sharedFacades,wings,type Seams} from '../../src/city/seams'

const base={id:1,tx:0,tz:0,quality:'high' as const,detail:true}
function block(id:number,x:number,w:number,height:number,z=0):Building {
  return {id,parentId:id+1000,part:true,base:0,height,ground:0,minGround:0,kind:'office',
    roof:'flat',points:[x,z,x+w,z,x+w,z+9,x,z+9],ownerX:0,ownerZ:0}
}

function front(b:Building,seams:Seams) {
  const cuts:number[][]=[]
  facades(b,seams.get(b),(i,j,_,x,z,ex,ez,lower)=>{
    if(i===1&&j===0)cuts.push([x,ex,lower??b.base])
  })
  return cuts.sort((a,b)=>a[0]-b[0])
}

test('the Lower Manhattan podium retains its own shopfront below a single brick facade',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const [tile]=await Promise.all([loadTile(-5,7),loadTerrain(-2560,3584)])
  const parcels=elevateTile(tile).buildings
  const podium=parcels.find(b=>b.id===2139095505)!
  const tower=parcels.find(b=>b.id===2139096070)!
  assert.notEqual(tower.parentId,podium.parentId)
  const pair=[tower,podium],seams=resolveSeams(pair)
  assert.equal(seams.get(tower)?.size,24)
  assert.equal(seams.has(podium),false)
  for(const cut of seams.get(tower)!.values())assert.equal(cut,podium.height)
  const runs=new PanelRuns()
  const result=build({...base,buildings:pair},undefined,undefined,runs)
  assert.equal(result.error,undefined)
  const {position:p,normal:n,panel,span,uv}=result.batches[0]
  let count=0
  for(let k=0;k<p.length/3;k++){
    if(n[3*k+1]!==0||panel[k*4]!==11)continue
    const x=p[3*k],z=p[3*k+2]
    if(x< -2444.69||x> -2438.87||z<3900.18||z>3919.26)continue
    assert.ok(p[3*k+1]>=podium.height-.001)
    assert.ok(Number.isInteger(uv[2*k+1]))
    assert.equal(span[2*k+1],7)
    count++
  }
  assert.ok(count>=4)
  const {runs:a}=runs.finish()
  let upper=0
  for(let i=0;i<a.length;i+=13){
    if(a[i+9]!==11||Math.abs(a[i]+2444.6875)>.01||Math.abs(a[i+1]-3919.25)>.01)continue
    assert.ok(Math.abs(a[i+5]-podium.height)<.001)
    assert.equal(a[i+8],7)
    upper++
  }
  assert.equal(upper,1)
})

test('coincident, partially overlapping and nearly aligned wings keep all exposed storeys in either order',()=>{
  const a=block(1,0,18,15),b=block(2,5,18,30),c=block(3,8,10,45,.03125)
  for(const list of [[a,b,c],[b,c,a],[c,b,a]]){
    const seams=resolveSeams(list)
    assert.deepEqual(front(a,seams),[[18,0,0]])
    assert.deepEqual(front(b,seams),[[18,5,15],[23,18,0]])
    assert.deepEqual(front(c,seams),[[18,8,30]])
  }
  const returnWall=block(4,6,7,40,.25)
  assert.deepEqual(front(returnWall,resolveSeams([a,returnWall])),[[13,6,0]])
  const floating={...a,id:5,base:17,height:28}
  assert.equal(resolveSeams([floating,a]).size,0)
  const custom={...a,id:7,style:8}
  assert.equal(resolveSeams([custom,a]).size,0)
})

test('surveyed wings meet mapped plinths, including a roof that cuts through a gable',()=>{
  const low=block(1,0,18,29)
  const survey={...block(2,2,9,57,.05),roofY:[57,57,57,57]}
  const mixed=resolveSeams([survey,low])
  assert.deepEqual(front(survey,mixed),[[11,2,29]])
  const gable:Building={...block(3,0,18,30),roof:'gabled'}
  const batch=new Batch()
  const plan=emitBuilding(batch,gable,true,resolveSeams([low,gable]).get(gable))!
  assert.ok(plan.eave<29)
  const {position:p,normal:n}=batch.build().attributes
  const tips:number[]=[]
  for(let i=0;i<p.count;i++)if(n.getY(i)===0)tips.push(p.getY(i))
  assert.deepEqual(tips.sort(),[29,29,29,29,30,30])
})

test('party walls end at the lower roof and an overhang keeps the exposed side below it',()=>{
  const low=block(1,0,16,16),tower=block(2,0,16,48,-9)
  const seams=resolveSeams([low,tower])
  assert.equal(seams.get(low)?.get(1),48)
  assert.equal(seams.get(tower)?.get(3),16)
  const raised={...tower,base:7}
  assert.equal(resolveSeams([low,raised]).size,0)
})

test('the base of a rooftop room stays buried while a free-standing stack keeps its lobby',()=>{
  const patch=(b:Building):Building=>({...b,id:8,roofY:Array(4).fill(b.height)})
  const low=patch(block(1,0,8,18)),high=patch(block(1,0,8,28))
  const pair=resolveSeams([low,high])
  assert.equal(pair.has(low),false)
  assert.equal(pair.get(high)?.get(1),18)
  const roof=patch({...block(1,-6,20,18,-5),points:[-6,-5,14,-5,14,16,-6,16]})
  const group=resolveSeams([low,high,roof])
  assert.equal(group.get(low)?.get(1),28)
  assert.equal(group.get(high)?.get(1),18)
})

test('a filtered-out skyline neighbour never cuts a hole in a retained facade',()=>{
  const tower=block(7,0,12,88)
  const podium=block(9,0,12,6)
  const skyline=(buildings:Building[])=>build({...base,detail:false,quality:'low',buildings}).batches[0]
  assert.deepEqual(skyline([tower,podium]).position,skyline([tower]).position)
  const next={...podium,ownerX:1,height:55}
  assert.deepEqual(skyline([tower,next]).position,skyline([tower]).position)
})

test('streaming the two sides of a shared wall in either order restores the facade on release',async t=>{
  t.mock.method(THREE.TextureLoader.prototype,'load',(_:string,done:(map:THREE.Texture)=>void)=>{
    const map=new THREE.Texture()
    done(map)
    return map
  })
  const tower=block(12,504,12,90),wing={...block(13,504,24,32),ownerX:1}
  const [join,other]=sharedFacades(wings([tower]),wings([wing]))
  assert.equal(join.get(tower)?.get(1),32)
  assert.equal(other.size,0)
  const job:Job={...base,buildings:[tower],joins:[join]}
  const original=build({...job,joins:[]}).batches[0]
  const joined=build(structuredClone(job)).batches[0]
  assert.ok(joined.position.length<original.position.length)
  const tile=(b:Building):GeoTile=>({tx:b.ownerX!,tz:0,size:512,lod:'detail',buildings:[b],areas:[],roads:[],trees:[]})
  const a=tile(tower),b=tile(wing)
  for(const order of [[a,b],[b,a]]){
    const scene=new THREE.Scene(),city=new City(scene,'low')
    const position=()=>{
      const meshes=scene.children.filter(o=>o.name==='Architecture detail/0/0')
      assert.equal(meshes.length,1)
      return (meshes[0] as THREE.Mesh).geometry.attributes.position.array
    }
    try{
      for(const t of order){city.add(t);await city.whenSettled()}
      assert.deepEqual(position(),joined.position)
      city.remove(b)
      await city.whenSettled()
      assert.deepEqual(position(),original.position)
      city.add(b);city.remove(b);city.add(b)
      await city.whenSettled()
      assert.deepEqual(position(),joined.position)
      assert.equal(city.pending,0)
    }finally{city.dispose()}
  }
})
