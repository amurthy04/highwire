import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry} from 'three'
import {attribute,primitive} from './fixture'
import {installCrouch} from '../../src/hero/crouch'
import {installVisibility} from '../../src/hero/cavity'
import {installLift} from '../../src/hero/lift'
import {fitSuit} from '../../src/hero/fit'
import {refineSuit} from '../../src/hero/refine'

const read=(file:string)=>Uint8Array.from(readFileSync(new URL('../../'+file,import.meta.url))).buffer

function garment(){
  const g=new BufferGeometry()
  for(const [name,key,width,norm] of [
    ['skinIndex','JOINTS_0',4,false],['skinWeight','WEIGHTS_0',4,true],['position','POSITION',3,false],
    ['normal','NORMAL',3,false],['uv','TEXCOORD_0',2,false],['_gather','_GATHER',4,true]] as const){
    g.setAttribute(name,new BufferAttribute(attribute(primitive.attributes[key]).slice(),width,norm))
  }
  g.setIndex(new BufferAttribute(attribute(primitive.indices),1))
  assert.ok(installVisibility(g,read('public/hero/suit.ao')))
  assert.ok(installLift(g,read('src/hero/lift.bin')))
  assert.ok(installCrouch(g,read('src/hero/crouch.bin')))
  fitSuit(g.attributes.position.array as Float32Array,g.attributes.normal.array as Float32Array)
  return g
}

test('Curved suit subdivides the production mesh without breaking the original bake or pose correctives',t=>{
  const g=garment()
  const original={...g.attributes},source=g.index!,count=original.position.count
  const start=performance.now()
  const result=refineSuit(g)!
  t.diagnostic(JSON.stringify({...result,ms:Math.round(performance.now()-start)}))
  assert.equal(result.faces*3,source.count*4)
  assert.equal(g.drawRange.count,source.count*4)
  assert.equal(g.index!.array.length,source.count*5)
  assert.ok(g.index!.array.every(i=>i<result.vertices))
  assert.ok(source.array.every((v,i)=>g.index!.array[i+4*source.count]===v))
  for(const [name,old] of Object.entries(original)){
    const now=g.attributes[name]
    assert.equal(now.count,result.vertices)
    assert.equal(now.normalized,old.normalized)
    for(let i=0;i<count;i++){
      if(now.getX(i)!==old.getX(i)||now.getY(i)!==old.getY(i)||(old.itemSize>=3&&now.getZ(i)!==old.getZ(i))||
        (old.itemSize===4&&now.getW(i)!==old.getW(i)))assert.fail('changed source '+name+' at '+i)
    }
  }
  const {skinIndex:j,skinWeight:w,normal:n,position:p}=g.attributes
  const maxJoint=original.skinIndex.array.reduce<number>((a,b)=>Math.max(a,b),0)
  assert.ok(j.array.every(v=>v<=maxJoint))
  for(let i=count;i<result.vertices;i++){
    const k=4*i,a=w.array
    if(a[k]+a[k+1]+a[k+2]+a[k+3]!==255||a[k]<a[k+1]||a[k+1]<a[k+2]||a[k+2]<a[k+3])assert.fail('invalid blend '+i)
    const norm=Math.hypot(n.getX(i),n.getY(i),n.getZ(i))
    if(!(Math.abs(1-norm)<.0001))assert.fail('degenerate direction '+i)
  }
  const index=g.index!.array
  let changed=0,max=0
  // Every corner appears in exactly one corner triangle of its former
  // parent. Compare the first new sample with its planar midpoint.
  for(let i=0;i<source.count;i+=3){
    const a=source.array[i],b=source.array[i+1],v=index[i*4+1]
    if(index[i*4]!==a||index[i*4+4]!==b||index[i*4+8]!==source.array[i+2])assert.fail('winding')
    const offset=Math.hypot(p.getX(v)-(p.getX(a)+p.getX(b))*.5,
      p.getY(v)-(p.getY(a)+p.getY(b))*.5,p.getZ(v)-(p.getZ(a)+p.getZ(b))*.5)
    if(offset>1e-5)changed++
    max=Math.max(max,offset)
  }
  assert.ok(max<=.002501)
  assert.ok(changed>10000)
  t.diagnostic(JSON.stringify({changed,max}))
  assert.equal(refineSuit(g),undefined)
})

test('Shared joint keys retain the strongest four influences even when their columns differ',()=>{
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(new Float32Array([0,0,0,2,0,0,0,1,0,0,-1,0]),3))
  g.setAttribute('normal',new BufferAttribute(new Float32Array([-.28,0,.96,.28,0,.96,0,0,1,0,0,1]),3))
  g.setAttribute('skinIndex',new BufferAttribute(new Uint8Array([2,3,6,7,3,2,4,5,3,0,0,0,2,0,0,0]),4))
  g.setAttribute('skinWeight',new BufferAttribute(new Uint8Array([110,103,38,4,120,95,31,9,255,0,0,0,255,0,0,0]),4,true))
  g.setIndex([0,1,2,1,0,3])
  const r=refineSuit(g)!
  assert.equal(r.vertices,9)
  const v=g.index!.array[1]
  assert.equal(v,g.index!.array[13])
  assert.deepEqual(Array.from(g.attributes.skinIndex.array.slice(v*4,v*4+4)),[3,2,6,4])
  assert.ok(g.attributes.position.getZ(v)>0)
  assert.equal(g.attributes.position.getZ(g.index!.array[2]),0)
})
