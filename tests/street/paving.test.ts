import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,InterleavedBuffer,InterleavedBufferAttribute,Mesh,MeshBasicMaterial,Raycaster,Vector3,DoubleSide} from 'three'
import {Paving} from '../../src/street/paving'
import {streets} from '../../src/street/surfaces'
import {apronMesh,roadFrontage} from '../../src/street/frontage'
import {makeCell} from '../../src/street/network'
import type {GeoTile} from '../../src/geo'
import {terrain} from '../../src/terrain'
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<.00005,`${a} expected ${b}`)
function patch(index:Paving,vertices:Float32Array){
  const geo=new BufferGeometry()
  geo.setAttribute('position',new InterleavedBufferAttribute(new InterleavedBuffer(vertices,14),3,0))
  index.add(geo,vertices)
  return new Mesh(geo,new MeshBasicMaterial({side:DoubleSide}))
}
function tri(y:number,slope=0){
  const a=new Float32Array(3*14)
  a.set([-29,y,-8],0)
  a.set([22,y,23],14)
  a.set([22,y+slope,-8],28)
  return a
}
test('A curb ramp follows the mesh, respects the upper surface and unloads independently',()=>{
  const idx=new Paving()
  const sample=()=>idx.height(-12,-1.8,0)
  close(sample(),-.018)
  const dirt=patch(idx,tri(.014))
  close(sample(),.014)
  const ramp=patch(idx,tri(.025,.095))
  const expected=.025+.095*(17/51-.2)
  close(sample(),expected)
  const deck=patch(idx,tri(7.54))
  close(sample(),expected)
  dirt.geometry.dispose()
  close(sample(),expected)
  ramp.geometry.dispose()
  close(sample(),-.018)
  deck.geometry.dispose()
  for(const m of [dirt,ramp,deck])m.material.dispose()
})
test('Visible Midtown-style paths, aprons and crossings match the direct downward ray to submillimetre precision',()=>{
  const paving=new Paving()
  const road={kind:'residential' as const,width:6,lanes:2,bridge:false,tunnel:false,oneWay:false}
  const tile:GeoTile={tx:0,tz:0,lod:'detail',size:512,trees:[],areas:[],
    buildings:[{id:67,base:0,height:28,kind:'commercial',points:[108,100,162,100,162,148,108,148]}],
    roads:[{...road,id:1,points:[86,75,86,160]},{...road,id:2,points:[60,97,86,97,120,97]}]}
  const cell=makeCell(tile,1)
  roadFrontage(cell)
  const meshes=[patch(paving,streets(cell,'high')),patch(paving,apronMesh([tile],0,0,256))]
  const caster=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,6)
  let unpaved=0,raised=0,roadbed=0
  for(let i=0;i<47;i++)for(let j=0;j<52;j++){
    const x=70.105+i*.882,z=83.293+j*.941,y=terrain(x,z)
    caster.ray.origin.set(x,y+2,z)
    const hits=caster.intersectObjects(meshes,false)
    const top=hits.find(h=>h.point.y<=y+.205)?.point.y
    const wanted=Math.max(y-.018,top??-Infinity)
    close(paving.height(x,z,y),wanted)
    if(top==null)unpaved++
    else if(top-y>.09)raised++
    else roadbed++
  }
  assert.ok(unpaved>500&&raised>150&&roadbed>150)
  for(const m of meshes){m.geometry.dispose();m.material.dispose()}
})
