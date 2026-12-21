import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {attribute,primitive,motion} from './fixture'
import {makeProbe} from './skin'
import {fitSuit} from '../../src/hero/fit'
import {movement,trackThreat} from '../../src/hero/movement'
import {resetScratch,SIDES} from '../../src/hero/pose'

test('Tailoring keeps every face oriented, leaves the eye frames and soles fixed, and joins the collar',()=>{
  const bind=attribute(primitive.attributes.POSITION)
  const fitted=Float32Array.from(bind)
  const normals=Float32Array.from(attribute(primitive.attributes.NORMAL))
  const uv=attribute(primitive.attributes.TEXCOORD_0)
  const index=attribute(primitive.indices)
  fitSuit(fitted,normals)
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),before=new Vector3(),after=new Vector3()
  function face(points:ArrayLike<number>,i:number,n:Vector3){
    a.fromArray(points,index[i]*3)
    b.fromArray(points,index[i+1]*3)
    c.fromArray(points,index[i+2]*3)
    n.crossVectors(b.sub(a),c.sub(a))
  }
  for(let i=0;i<index.length;i+=3){
    face(bind,i,before)
    face(fitted,i,after)
    if(before.lengthSq()<1e-15)continue
    const ratio=after.length()/before.length()
    assert.ok(ratio>.64&&ratio<1.20)
    assert.ok(before.normalize().dot(after.normalize())>.9)
  }
  const collar=new Map<string,number>()
  let joined=0
  for(let i=0;i<fitted.length;i+=3){
    const p=a.fromArray(fitted,i),n=b.fromArray(normals,i)
    const distance=p.distanceTo(c.fromArray(bind,i))
    assert.ok(distance<.019&&Math.abs(n.lengthSq()-1)<1e-5)
    if(p.y<.21||p.y>1.65&&uv[i/3*2+1]>.70)assert.equal(distance,0)
    if(p.y<1.55||p.y>1.64||Math.abs(p.x)>.10)continue
    const key=p.toArray().join(','),other=collar.get(key)
    if(other===undefined)collar.set(key,i)
    else{
      assert.ok(n.distanceTo(c.fromArray(normals,other))<1e-5)
      joined++
    }
  }
  assert.ok(joined>90)
})

test('Idle weight transfer keeps both soles planted and both gloves clear of the thighs',()=>{
  const {rig,update,transform,groups,palette}=makeProbe()
  const xyz=attribute(primitive.attributes.POSITION)
  const legs=groups[7].filter(i=>Math.abs(xyz[3*i])<.263&&xyz[3*i+1]<1.02)
  const state=motion()
  // Conservative 5 mm depth and height bins, expanded by 10 mm in each
  // direction to cover the triangles between the sampled leg vertices.
  const edge=new Float32Array(96*96*2)
  const offset=(y:number,z:number,s:number)=>Math.round((y-.6)*200)+96*Math.round((z+.24)*200)+96*96*s
  const high=[0,0],low=[1,1]
  try{
    for(const time of [0,1.22,2.36,3.1,4.29,6.09,8.08,9.06,11.2,15.73,22.91,31.14]){
      resetScratch()
      movement(rig,state,{time,heading:0,bank:0,stride:0,previousSide:1})
      update()
      edge.fill(0)
      for(const i of legs){
        const {x,y,z}=transform(i)
        const bin=offset(y,z,x<0?0:1)
        for(let dy=-2;dy<=2;dy++)for(let dz=-2;dz<=2;dz++){
          const k=bin+dy+96*dz
          edge[k]=Math.max(edge[k],Math.abs(x))
        }
      }
      for(const [s,side] of SIDES.entries()){
        const sole=groups[s].reduce((m,i)=>Math.min(m,transform(i).y),2)
        assert.ok(Math.abs(sole)<.001)
        const wrist=rig.arms.get(side)!.end.position.y+rig.base.y
        low[s]=Math.min(low[s],wrist)
        high[s]=Math.max(high[s],wrist)
        for(const i of groups[4+s]){
          const {x,y,z}=transform(i)
          if(y<.62||y>.97||Math.abs(z)>.21)continue
          assert.ok(Math.abs(x)-edge[offset(y,z,s)]>.004)
        }
      }
    }
    for(let i=0;i<2;i++)assert.ok(low[i]>.86&&high[i]<.95&&high[i]-low[i]>.012)
  }finally{palette.depth.dispose()}
})

test('Guard steps keep a planted sole, follow elevated threats and recover without drifting',()=>{
  const {rig,update,transform,groups,palette}=makeProbe()
  const s=motion({mode:'idle',age:0,grounded:true,vel:new Vector3()})
  const c={time:0,heading:0,bank:0,stride:0,previousSide:1 as const,guard:0}
  const threat=new Vector3(2,4,-4)
  const maximum=[0,0],initial=[new Vector3(),new Vector3()]
  const before=new Map(Array.from(rig.joints,([name,j])=>[name,j.local.clone()]))
  try{
    for(let k=0;k<=94;k++){
      resetScratch()
      c.time=s.age=k/60
      trackThreat(c,s,k>0&&k<55?threat:undefined,1/60,k===0)
      movement(rig,s,c)
      update()
      const feet=SIDES.map((i,index)=>{
        const ankle=rig.legs.get(i)!.end.position.clone().add(rig.base)
        if(!k)initial[index].copy(ankle)
        if(k===94)assert.ok(initial[index].distanceTo(ankle)<.001)
        const depth=groups[index].reduce((a,j)=>Math.min(a,transform(j).y),2)
        maximum[index]=Math.max(maximum[index],depth)
        return depth
      })
      assert.ok(Math.abs(Math.min(...feet))<.001)
      if(k===40){
        assert.ok(rig.base.y<.84)
        const toward=new Vector3(0,0,-1).applyQuaternion(rig.head.rotation)
        assert.ok(toward.y>.26&&toward.x>.2)
      }
      for(const [key,j] of rig.joints){
        const last=before.get(key)!
        if(k)assert.ok(last.angleTo(j.local)<.148,'motion discontinuity '+key)
        last.copy(j.local)
      }
    }
    assert.ok(maximum[0]>.032&&maximum[1]>.042)
  }finally{palette.depth.dispose()}
})
