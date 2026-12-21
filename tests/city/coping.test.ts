import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from '../../src/city/kernel'
import {dress,type CachedParcel} from '../../src/city/detail'
import type {Building} from '../../src/geo/types'

// Two measured patches of one high-rise. The lower shelf has a split,
// half-metre edge and meets a taller wall along x=2.
function crown():Building[] {
  const shared={id:3131,base:0,kind:'office' as const,year:1931}
  return [
    {...shared,points:[0,0,2,0,2,2,.5,2,0,2],roofY:Array(5).fill(100),height:100},
    {...shared,points:[2,0,4,0,4,2,2,2],roofY:Array(4).fill(110),height:110},
  ]
}
const job={id:1,tx:0,tz:0,detail:true,quality:'high' as const}
const eye={kind:'dress' as const,x:1,z:1,quality:'high' as const}

test('a close, measured tower setback has continuous coping only along exposed edges',()=>{
  const parcels:CachedParcel[]=[]
  const base=build({...job,buildings:crown()},parcels)
  assert.equal(base.error,undefined)
  assert.equal(parcels.length,2)
  const {batches}=dress(eye,[[parcels[0]]])
  assert.equal(batches.length,1)
  const {position:p,normal:n,triangles,forms}=batches[0]
  assert.equal(forms,undefined)
  assert.ok(triangles.length/3<=64)
  const corners=new Map<string,number>()
  for(let i=0;i<p.length;i+=3) {
    const [x,h,z]=p.subarray(i,i+3)
    assert.ok(h>=99.56 && h<=100.03)
    assert.ok(x<=2.001,'coping cannot protrude into the taller neighbour')
    if (n[i]>0 || Math.abs(n[i+1])>1 || Math.abs(h-99.8)>.001) continue
    const key=x.toFixed(3)+'/'+z.toFixed(3)
    corners.set(key,(corners.get(key)??0)+1)
  }
  // Two perpendicular mitres and the short collinear split share endpoints.
  assert.deepEqual([...corners.values()].sort(),[1,1,2,2,2])
})

test('coping stays out of distant geometry and reduced detail budgets',()=>{
  for(const quality of ['medium','low'] as const) {
    const parcels:CachedParcel[]=[]
    build({...job,quality,buildings:crown()},parcels)
    assert.equal(parcels.length,0)
  }
  const parcels:CachedParcel[]=[]
  build({...job,buildings:crown()},parcels)
  assert.equal(dress({...eye,x:200},[parcels]).batches.length,0)
  assert.equal(dress({...eye,quality:'medium'},[parcels]).batches.length,0)
  const coarse:CachedParcel[]=[]
  build({...job,detail:false,buildings:crown()},coarse)
  assert.equal(coarse.length,0)
})
