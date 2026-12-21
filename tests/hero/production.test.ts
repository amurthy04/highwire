import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry,Vector3} from 'three'
import {attribute,motion,primitive,suit} from './fixture'
import {makeProbe} from './skin'
import {detailRanges} from '../../src/hero/detail'
import {installVisibility} from '../../src/hero/cavity'
import {fitSuit} from '../../src/hero/fit'
import {readLift,installLift} from '../../src/hero/lift'
import {readCrouch,installCrouch} from '../../src/hero/crouch'
import {movement} from '../../src/hero/movement'
import {resetScratch,SIDES,gripContact} from '../../src/hero/pose'

test('AO and both reduced index tables attach to the packaged suit before the fit',()=>{
  const positions=Float32Array.from(attribute(primitive.attributes.POSITION))
  const normals=Float32Array.from(attribute(primitive.attributes.NORMAL))
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(positions,3))
  g.setIndex(new BufferAttribute(attribute(primitive.indices),1))
  const sidecar=(suffix:string)=>Uint8Array.from(readFileSync(new URL('../../public/hero/suit.'+suffix,import.meta.url))).buffer
  const ao=sidecar('ao'),lod=sidecar('lod')
  assert.ok(installVisibility(g,ao))
  const ranges=detailRanges(g,lod)
  assert.ok(ranges)
  fitSuit(positions,normals)
  const visibility=g.getAttribute('hVisibility')
  assert.equal(visibility.count,positions.length/3)
  assert.ok(visibility.normalized&&visibility.array.some(v=>v<230))
  assert.deepEqual(visibility.array,new Uint8Array(ao,16))
  assert.ok(g.index!.array.every(index=>index<visibility.count))
  // A reordered or changed bind pose must reject both older bakes.
  assert.equal(installVisibility(g,ao),false)
  assert.equal(detailRanges(g,lod),undefined)
  g.dispose()
})

test('Crouch correction matches the bind revision, changes deep folds and leaves contact surfaces fixed',()=>{
  const bytes=readFileSync(new URL('../../src/hero/crouch.bin',import.meta.url))
  const data=Uint8Array.from(bytes).buffer
  const xyz=Float32Array.from(attribute(primitive.attributes.POSITION))
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(xyz,3))
  assert.ok(installCrouch(geometry,data))
  const delta=geometry.getAttribute('hCrouchOffset')
  const normal=geometry.getAttribute('hCrouchNormal')
  let knees=0,hip=0,upper=0
  for(let i=0;i<delta.count;i++){
    const y=xyz[i*3+1]
    const length=Math.hypot(delta.getX(i),delta.getY(i),delta.getZ(i))
    if(y<.4||y>1.65||Math.abs(xyz[i*3])>.39)assert.equal(length,0)
    if(normal.getW(i)<=0)continue
    const n=Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))
    assert.ok(length<1.01&&Math.abs(1-n)<.01)
    if(length>.06){
      if(y<.75)knees++
      else if(y<1.10)hip++
      else upper++
    }
  }
  assert.ok(knees>100&&hip>100&&upper>100)
  assert.equal(readCrouch(xyz,data.slice(0,-1)),undefined)
  xyz[2]+=.01
  assert.equal(readCrouch(xyz,data),undefined)
  geometry.dispose()
})

test('Skinned LODs match the uploaded rig revision and reject stale sidecars',()=>{
  const make=()=>{
    const geometry=new BufferGeometry()
    geometry.setAttribute('position',new BufferAttribute(attribute(primitive.attributes.POSITION),3))
    geometry.setIndex(new BufferAttribute(attribute(primitive.indices),1))
    return geometry
  }
  const data=readFileSync(new URL('../../public/hero/suit.lod',import.meta.url))
  const file=Uint8Array.from(data).buffer
  const g=make(),ranges=detailRanges(g,file)
  assert.ok(ranges)
  assert.equal(ranges[0][1],attribute(primitive.indices).length)
  assert.ok(ranges[2][1]<ranges[1][1] && ranges[1][1]<ranges[0][1])
  assert.equal(ranges[2][0]+ranges[2][1],g.index!.count)
  assert.equal(detailRanges(make(),file.slice(0,22)),undefined)
  new Uint8Array(file)[5]^=1
  assert.equal(detailRanges(make(),file),undefined)
})

test('Climbing plants a diagonal glove and sole and carries both through a stationary stance',()=>{
  const {rig,groups,update,palette,transform}=makeProbe()
  const state=motion({mode:'wallrun',grounded:false,clinging:true,vel:new Vector3(0,1,0)})
  try{
    for(const side of SIDES) {
      const hand=side>0?5:4,foot=side>0?0:1
      for(let i=0;i<=15;i++){
        resetScratch()
        const phase=i/30
        movement(rig,state,{time:i*.1,stride:i/30,heading:0,bank:0,previousSide:1,
          wallPhase:(phase+(side>0?0:.5))%1,wallX:0,wallY:1})
        update()
        for(const group of [hand,foot]){
          const minimum=groups[group].reduce((d,k)=>Math.min(d,transform(k).z),1)
          assert.ok(Math.abs(.4+minimum)<.004)
        }
        const wrist=rig.arms.get(side)!.end.position
        assert.ok(Math.abs(wrist.y+.944*phase-(.614+.944*.2825))<.001)
      }
    }
  } finally {palette.depth.dispose()}
})

test('Loaded grips align along the strand and leave space for both gloves',()=>{
  const {rig}=suit()
  for(const side of SIDES){
    const line={side,age:1.1,tension:1,length:39,point:new Vector3(10*side,37,8),buildingId:1}
    resetScratch()
    const state=motion({mode:'swing',grounded:false,anchors:[line],age:1.1,vel:new Vector3(0,16,-32)})
    movement(rig,state,{time:1.1,stride:0,heading:0,bank:0,previousSide:side})
    const hands=SIDES.map(s=>{
      const fingers=rig.hands.get(s)!.digits[2].bones
      return fingers[0].position.clone().lerp(fingers[1].position,.39).applyQuaternion(rig.orientation).add(rig.base)
    })
    const delta=hands[1].clone().sub(hands[0])
    const axis=line.point.clone().sub(hands[0]).normalize()
    assert.ok(delta.length()>.09 && delta.length()<.16)
    assert.ok(delta.cross(axis).length()<.029)
  }
})

test('A long forward cast keeps both palms on the web before the line sweeps overhead',()=>{
  const {rig}=suit()
  const state=motion({mode:'swing',grounded:false})
  const origin=new Vector3(),axis=new Vector3(),offset=new Vector3()
  for(const side of SIDES){
    const line={point:new Vector3(),side,age:0,buildingId:1,length:58,tension:.23}
    state.anchors=[line]
    for(let k=0;k<=144;k++){
      resetScratch()
      state.age=line.age=k/60
      state.vel.set(.25,-15+.13*k,-28)
      line.point.set(19*side,36,-75+.304*k)
      movement(rig,state,{time:state.age,stride:0,heading:0,bank:.07*side,previousSide:side})
      if(line.age<1.33)continue
      const lead=rig.hands.get(side)!.digits[2].bones
      origin.lerpVectors(lead[0].position,lead[1].position,gripContact)
      axis.copy(line.point).sub(rig.base).applyQuaternion(rig.orientation.clone().invert()).sub(origin).normalize()
      for(const handSide of SIDES){
        const hand=rig.hands.get(handSide)!,arm=rig.arms.get(handSide)!
        const fingers=hand.digits[2].bones
        offset.lerpVectors(fingers[0].position,fingers[1].position,gripContact).sub(origin)
        const along=offset.dot(axis)
        assert.ok(offset.addScaledVector(axis,-along).length()<.001)
        if(handSide!==side)assert.ok(along>.10&&along<.12)
        const forearm=offset.subVectors(arm.end.position,arm.lower.position)
        assert.ok(forearm.angleTo(hand.forward.clone().applyQuaternion(arm.end.rotation))<.81)
      }
    }
  }
})

test('Reeling a forward cast brings the free glove all the way to the line before inversion',()=>{
  const {rig}=suit()
  for(const side of SIDES) {
    resetScratch()
    const line={side,age:1.08,tension:.33,length:63,point:new Vector3(25*side,22,-54),buildingId:2}
    const state=motion({mode:'swing',grounded:false,anchors:[line],age:line.age,vel:new Vector3(0,-11,-25)})
    movement(rig,state,{time:line.age,stride:0,heading:0,bank:0,previousSide:side,pullIntent:1,curl:0})
    const [one,two]=SIDES.map(s=>{
      const fingers=rig.hands.get(s)!.digits[2].bones
      return fingers[0].position.clone().lerp(fingers[1].position,.39).applyQuaternion(rig.orientation).add(rig.base)
    })
    const offset=one.clone().sub(two)
    assert.ok(offset.length()>.08&&offset.length()<.17,'glove spacing '+offset.length())
    const error=offset.cross(line.point.clone().sub(two).normalize()).length()
    assert.ok(error<.042,'glove displacement from line '+error)
  }
})

test('A loaded reel keeps the gloves on the same strand through inversion and recovery',()=>{
  const {rig}=suit()
  for(const side of SIDES){
    const line={side,age:1.52,tension:.88,length:55,point:new Vector3(18*side,50,-18),buildingId:1}
    const state=motion({mode:'swing',grounded:false,anchors:[line],vel:new Vector3(0,-14,-28)})
    const prior=new Map(Array.from(rig.joints,([name,j])=>[name,j.local.clone()]))
    const palm=(i:1|-1)=>{
      const fingers=rig.hands.get(i)!.digits[2].bones
      return fingers[0].position.clone().lerp(fingers[1].position,gripContact)
        .applyQuaternion(rig.orientation).add(rig.base)
    }
    for(let k=0;k<=64;k++){
      resetScratch()
      state.age=line.age=1.52+k/60
      movement(rig,state,{time:state.age,stride:0,heading:0,bank:0,previousSide:side,
        pullIntent:Math.min(1,k/24,(64-k)/18),curl:Math.min(1,k/32.4,(64-k)/23.64)})
      const lower=palm(side),upper=palm(side===1?-1:1)
      const axis=line.point.clone().sub(lower).normalize()
      const span=upper.sub(lower)
      assert.ok(Math.abs(span.dot(axis)-.111)<.002)
      assert.ok(span.cross(axis).length()<.002)
      for(const [name,j] of rig.joints){
        const previous=prior.get(name)!
        if(k)assert.ok(previous.angleTo(j.local)<.6,'joint jump at '+name+' frame '+k)
        previous.copy(j.local)
      }
    }
  }
})

test('The opening perch preserves the outer thigh under the belt as weight shifts',()=>{
  const data=Uint8Array.from(readFileSync(new URL('../../src/hero/crouch.bin',import.meta.url))).buffer
  const {rig,transform,update,palette,groups}=makeProbe(data)
  const xyz=attribute(primitive.attributes.POSITION)
  const thigh=groups[7].filter(i=>xyz[3*i]>.07&&xyz[3*i]<.25&&xyz[3*i+1]>.82&&xyz[3*i+1]<1.07)
  const state=motion({mode:'perch'})
  try{
    for(const time of [0,1.6,2.4,4.7,6.2,8.3,9.5]){
      resetScratch()
      movement(rig,state,{time,stride:0,heading:0,bank:0,previousSide:1})
      update()
      const leg=rig.legs.get(1)!
      const hip=leg.upper.position.clone().applyQuaternion(rig.orientation).add(rig.base)
      const along=leg.lower.position.clone().sub(leg.upper.position).applyQuaternion(rig.orientation).normalize()
      const rear=along.clone().cross(new Vector3(0,1,0)).normalize()
      const above=rear.clone().cross(along)
      const heights=[0,0,0,0]
      for(const index of thigh){
        const point=transform(index).sub(hip)
        if(Math.abs(point.dot(rear))>.028)continue
        const slice=Math.floor((point.dot(along)-.030)/.013)
        if(slice>=0&&slice<heights.length)heights[slice]=Math.max(heights[slice],point.dot(above))
      }
      for(const height of heights)assert.ok(height>.043&&height<.090,'thigh contour '+height+' at '+time)
    }
  } finally {palette.depth.dispose()}
})

test('The swinging garment fits the paired suit and clears unrelated joints',()=>{
  const bytes=Uint8Array.from(readFileSync(new URL('../../src/hero/lift.bin',import.meta.url))).buffer
  const xyz=Float32Array.from(attribute(primitive.attributes.POSITION))
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(xyz,3))
  assert.ok(installLift(geometry,bytes))
  for(const name of ['hStride','hTuck']){
    const offset=geometry.getAttribute(name+'Offset'),normal=geometry.getAttribute(name+'Normal')
    let affected=0
    for(let i=0;i<offset.count;i++){
      const length=Math.hypot(offset.getX(i),offset.getY(i),offset.getZ(i))
      if(normal.getW(i)===0){assert.equal(length,0);continue}
      affected++
      const y=xyz[3*i+1],x=Math.abs(xyz[3*i])
      assert.ok(x>.024&&x<.278&&y>.73&&y<1.094)
      assert.ok(length<1.01)
      assert.ok(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<.01)
    }
    assert.ok(affected>3000)
  }
  assert.equal(readLift(xyz,bytes.slice(0,-1)),undefined)
  xyz[9]+=.003
  assert.equal(readLift(xyz,bytes),undefined)
  geometry.dispose()
})

test('A steep lateral catch keeps both wrists near the forearm axis through the reel',()=>{
  const {rig}=suit()
  for(const side of SIDES){
    // Relative line, velocity and loading measured on the initial rooftop arc.
    const line={side,age:1.942,tension:.10,length:129.14,point:new Vector3(115.6*side,42.56,-40.25),buildingId:1}
    const state=motion({mode:'swing',grounded:false,anchors:[line],vel:new Vector3(0,-15.605,-28.3)})
    for(let k=0;k<=32;k++){
      resetScratch()
      const curl=k/32
      state.age=line.age=1.942+k/60
      movement(rig,state,{time:state.age,stride:0,heading:0,bank:0,previousSide:side,
        pullIntent:Math.min(1,1.33*curl),curl})
      for(const i of SIDES){
        const arm=rig.arms.get(i)!,hand=rig.hands.get(i)!
        const axis=arm.end.position.clone().sub(arm.lower.position)
        const bend=axis.angleTo(hand.forward.clone().applyQuaternion(arm.end.rotation))
        assert.ok(bend<.45,'lateral wrist bend '+bend+' at '+curl)
      }
    }
  }
})

test('The lift correction limits peak textile stretch for either leading leg and the inverted reel',()=>{
  const bytes=Uint8Array.from(readFileSync(new URL('../../src/hero/lift.bin',import.meta.url))).buffer
  const {rig,transform,update,palette}=makeProbe(undefined,bytes)
  const xyz=attribute(primitive.attributes.POSITION),index=attribute(primitive.indices)
  const zone=(i:number)=>Math.abs(xyz[3*i])>.065&&Math.abs(xyz[3*i])<.246&&xyz[3*i+1]>.81&&xyz[3*i+1]<1.034
  const faces:{a:number,b:number,c:number,area:number}[]=[]
  const u=new Vector3(),v=new Vector3()
  const area=(a:Vector3,b:Vector3,c:Vector3)=>u.subVectors(b,a).cross(v.subVectors(c,a)).length()
  for(let k=0;k<index.length;k+=3){
    const a=index[k],b=index[k+1],c=index[k+2]
    if(!zone(a)||!zone(b)||!zone(c))continue
    const rest=area(new Vector3().fromArray(xyz,3*a),new Vector3().fromArray(xyz,3*b),new Vector3().fromArray(xyz,3*c))
    if(rest>1e-12)faces.push({a,b,c,area:rest})
  }
  const peak=(weight:number)=>{
    palette.hipFit=weight
    update()
    const points=new Map<number,Vector3>()
    const point=(i:number)=>{
      if(!points.has(i))points.set(i,transform(i).clone())
      return points.get(i)!
    }
    let largest=0
    for(const face of faces){
      const deformed=area(point(face.a),point(face.b),point(face.c))
      largest=Math.max(largest,deformed/face.area)
    }
    return largest
  }
  try{
    for(const side of SIDES)for(const curl of [0,.56,1]){
      resetScratch()
      const line={side,age:1.942,tension:.1,length:129.14,point:new Vector3(115.6*side,42.56,-40.25),buildingId:1}
      const state=motion({mode:'swing',age:line.age,grounded:false,anchors:[line],vel:new Vector3(0,-15.605,-28.3)})
      movement(rig,state,{time:4.733,heading:0,bank:0,stride:0,previousSide:side,curl,pullIntent:Math.min(1,curl*1.33)})
      const before=peak(0),after=peak(1)
      assert.ok(after<.89*before,'maximum area ratio '+before+' to '+after)
    }
  }finally{palette.depth.dispose()}
})
