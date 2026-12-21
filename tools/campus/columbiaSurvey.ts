/**
 * Generate the Low Library profile from the packaged 2014 NYC OTI survey.
 * npx tsx tools/campus/columbiaSurvey.ts [--check]
 *
 * The contemporary map uses an OSM building part group. Because the parts
 * do not carry DoITT IDs, automatic matching skips the surviving 3D roof.
 * Verify the association against the exterior and the two source centres.
 */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {loadTile} from '../../src/geo'
import {loadRoofs} from '../../src/world/roofs'

const path='src/world/landmarks/campus/columbiaSurvey.json'
const x=2014.275,z=-6648.325,angle=28.9
const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180)
function local(u:number,v:number) {
  return [c*(u-x)+s*(v-z),-s*(u-x)+c*(v-z)]
}
globalThis.fetch=async url=>{
  const file=String(url)
  assert(/^\/(geo|roofs)\//.test(file))
  return new Response(new Uint8Array(await readFile('public'+file)))
}
const tile=await loadTile(3,-13)
const group=tile.buildings.filter(b=>b.parentId===549991514)
const house=group.find(b=>b.id===2155741493)
const ids=group.map(b=>b.id)
assert.deepEqual(ids,[2155741491,2155741492,2155741493])
assert(house)
const doittId=551695
const parts=(await loadRoofs(0,-4))?.read({...house,doittId})
assert.equal(parts?.length,62)
const raw=parts!.map(b=>b.roofY!.map((h,i)=>[...local(b.points[i*2],b.points[i*2+1]),h]))
const roof=raw.filter(surface=>surface[0][2]<25)
const drum=raw.find(surface=>surface.length===18&&Math.abs(surface[0][2]-30.65)<.01)
assert(drum)
assert.equal(roof.length,29)
for(let i=0;i<house.points.length;i+=2){
  const [a,b]=local(house.points[i],house.points[i+1])
  assert(Math.min(...roof.flat().map(([u,v])=>Math.hypot(u-a,v-b)))<.52,'Map corners and survey no longer align')
}
// Fit a common axis to the surveyed 36-sided dome at the widest course.
const spring=raw[0]
assert.equal(spring.length,36)
// x²+z² = 2*x*cx + 2*z*cz + constant. Subtract the means before
// solving, since the sampled angles are unequal.
const mx=spring.reduce((sum,[u])=>sum+u,0)/spring.length
const mz=spring.reduce((sum,[,v])=>sum+v,0)/spring.length
let xx=0,xz=0,zz=0,qx=0,qz=0
for(const [u,v] of spring){
  const a=u-mx,b=v-mz,q=(u*u+v*v)*.5
  xx+=a*a
  xz+=a*b
  zz+=b*b
  qx+=a*q
  qz+=b*q
}
const det=xx*zz-xz*xz
const cx=(qx*zz-qz*xz)/det
const cz=(qz*xx-qx*xz)/det
assert(Math.hypot(cx,cz)<1.25)
const rings=new Map<number,number[]>()
for(const patch of raw) {
  if(patch===drum||patch[0][2]<30)continue
  for(const [u,v,h] of patch){
    const values=rings.get(h)??[]
    values.push(Math.hypot(u-cx,v-cz))
    rings.set(h,values)
  }
}
const profile=[...rings].sort(([a],[b])=>a-b).map(([h,values])=>{
  // The lower terraces have a coplanar pair of circles. Use the outside
  // radius at each height to retain the tread widths instead of averaging.
  const course=values.filter(r=>r>=Math.max(...values)-.22)
  const inner=values.filter(r=>r<Math.max(...values)-.22)
  const avg=(list:number[])=>list.reduce((sum,r)=>sum+r,0)/list.length
  const residual=(list:number[])=>Math.max(...list)-Math.min(...list)
  assert(residual(course)<.23&&(!inner.length||residual(inner)<.23))
  return inner.length?[h,avg(course),avg(inner)]:[h,avg(course)]
})
assert.equal(profile.length,16)
assert(Math.abs(profile.at(-1)![0]-41.2)<.05)
assert(profile.every(([,r],i)=>!i||r<=profile[i-1][1]+.06))
const south=tile.buildings.filter(b=>b.id===2155752099||b.id===2155752141)
for(const b of south) {
  assert(!b.doittId&&!b.part)
  for(let i=0;i<b.points.length;i+=2){
    const [u,v]=local(b.points[i],b.points[i+1])
    assert(Math.abs(u)<36&&v>55&&v<81)
  }
}
// LP-0304 describes an open esplanade south of Low. Do not place the
// unmatched low-rise generic boxes across that walk in either level of detail.
assert.equal(south.length,2)
ids.push(...south.map(b=>b.id))
const survey={x,z,angle,ids,doittId,roofs:roof.map(q=>({p:q.flat()})),walls:[],drum:drum.flatMap(([u,v])=>[u,v]),cx,cz,profile}
const json=JSON.stringify(survey,(_,v)=>typeof v==='number'?Number(v.toFixed(3)):v)+'\n'
if(process.argv.includes('--check'))assert.equal(await readFile(path,'utf8'),json)
else await writeFile(path,json)
console.log('Low Library, NYC OTI',doittId,parts!.length,'source patches',profile.length,'dome levels',json.length,'bytes')
