import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {BufferGeometry} from 'three'
import {loadTile,type GeoTile,type Road} from '../../src/geo'
import {elevateTile,loadTerrain,terrain} from '../../src/terrain'
import {makeCell,roadEnds,VERGE} from '../../src/street/network'
import {streets} from '../../src/street/surfaces'
import {pack,unpack} from '../../src/street/transfer'
import {Paving} from '../../src/street/paving'

const road=(kind:Road['kind'],points:number[],id=1):Road=>({
  kind,points,id,width:kind==='trail'?2:kind==='service'?3.3:6.7,
  lanes:kind==='residential'?2:1,oneWay:false,bridge:false,tunnel:false,
})
const tile=(...roads:Road[]):GeoTile=>({tx:0,tz:0,size:512,lod:'detail',roads,trees:[],areas:[],buildings:[]})
const qualities=['high','medium','low'] as const

test('The Princeton service drive rounds off into gravel at its grass end alone',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(await readFile('public'+url)))
  await loadTerrain(-56442,44558)
  const cell=makeCell(elevateTile(await loadTile(-111,87)))
  const drive=cell.routes.find(r=>r.road.id===940227221)!
  const n=drive.nodes.at(-1)!
  assert.equal(roadEnds(cell).has(drive.nodes[0]),false)
  assert.ok(roadEnds(cell).has(n))
  for(const quality of qualities){
    const v=streets(cell,quality)
    const worker=unpack(pack(cell.tile,cell,quality))
    assert.deepEqual(streets(makeCell(worker,cell.urban),quality),v)
    let reach=0
    for(let i=0;i<v.length;i+=14){
      const x=v[i]-n.x,z=v[i+2]-n.z,d=Math.hypot(x,z)
      if(d>3||v[i+6]!==8.25||v[i+12]!==-1)continue
      assert.ok(Math.abs(d-v[i+10])<.006)
      assert.ok(Math.abs(v[i+1]-terrain(v[i],v[i+2])-.04)<.001)
      reach=Math.max(reach,x*n.dx+z*n.dz)
    }
    assert.ok(Math.abs(reach-drive.curb-VERGE)<.006)
  }
})

test('Tile seams remain flush on both sides of roads and paths',()=>{
  for(const tx of [-1,0]){
    const rows=['service','trail','residential'] as const
    const t=tile(...rows.map((kind,i)=>road(kind,[tx*512,80*i+40,(tx+1)*512,80*i+40],i)))
    t.tx=tx
    const c=makeCell(t,.8)
    assert.equal(roadEnds(c).size,0)
    for(const q of qualities){
      const v=streets(c,q)
      for(let i=0;i<v.length;i+=14)assert.ok(v[i]>=tx*512&&v[i]<=(tx+1)*512)
    }
  }
})

test('An isolated trail keeps rounded tips and its brick alignment even at low detail',()=>{
  const c=makeCell(tile(road('trail',[80,120,135,120])),.8)
  for(const q of qualities){
    const v=streets(c,q)
    let left=Infinity,right=-Infinity
    for(let i=0;i<v.length;i+=14){
      assert.equal(v[i+6],6)
      assert.ok(Math.abs(v[i]-80-v[i+11])<.00002)
      assert.ok(Math.abs(v[i+2]-120-v[i+10])<.00002)
      left=Math.min(left,v[i])
      right=Math.max(right,v[i])
    }
    assert.equal(left,79)
    assert.equal(right,136)
  }
})

test('Shared ways, portals, parking, water, ground floors and existing loops stay open',()=>{
  const drive=road('service',[40,100,100,100])
  const next=road('service',[100,100,200,100],2)
  const lot=[101,65,140,65,140,140,101,140]
  const cases:GeoTile[]=[
    tile(drive,next),tile(drive,{...next,bridge:true}),tile(drive,{...next,tunnel:true}),
    tile(drive,road('residential',[100,50,100,170],2)),
    tile(drive,road('trail',[100,100,155,96],2)),
    tile(road('service',[80,100,100,100,100,130,80,130,80,100])),
    {...tile(drive),areas:[{kind:'parking',points:lot}]},
    {...tile(drive),areas:[{kind:'water',points:lot}]},
    {...tile(drive),buildings:[{id:1,base:0,height:8,kind:'garage',points:lot}]},
  ]
  for(const t of cases){
    const c=makeCell(t,.8)
    assert.ok(!roadEnds(c).has(c.routes[0].nodes.at(-1)!))
  }
  // A clipped area may have dry ground in an inner ring.
  const c=makeCell({...tile(drive),areas:[{kind:'water',holes:[4],
    points:[90,80,130,80,130,120,90,120,96,96,96,104,104,104,104,96]}]},.8)
  assert.ok(roadEnds(c).has(c.routes[0].nodes[1]))
})

test('A residential dead end carries its paved walk and upright curb around both tips',()=>{
  const c=makeCell(tile(road('residential',[65,120,191,120])),.8)
  const {curb,walk,nodes}=c.routes[0]
  for(const q of qualities){
    const v=streets(c,q),paving=new Paving(),geo=new BufferGeometry()
    paving.add(geo,v)
    for(const n of nodes){
      const sign=n.s?1:-1
      const height=(d:number)=>paving.height(n.x+sign*d,n.z,0)
      assert.ok(Math.abs(height(curb-.5)-.04)<1e-5)
      assert.ok(Math.abs(height(curb+walk*.5)-.12)<1e-5)
      assert.ok(height(curb+walk+.1)<0)
      let vertical=0
      for(let i=0;i<v.length;i+=14){
        if(v[i+6]!==10||(v[i]-n.x)*sign<.5)continue
        vertical++
        assert.ok(v[i+3]*(v[i]-n.x)+v[i+5]*(v[i+2]-n.z)<0)
      }
      assert.equal(vertical>0,q!=='low')
    }
    geo.dispose()
  }
})
