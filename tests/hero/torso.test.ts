import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Quaternion,ShaderLib,Vector3,Vector4} from 'three'
import type {WebGLProgramParametersWithUniforms,WebGLRenderer} from 'three'
import {fitSuit} from '../../src/hero/fit'
import {movement,type Clock} from '../../src/hero/movement'
import {resetScratch,SIDES,smooth,type Side} from '../../src/hero/pose'
import {Torso,torsoFields} from '../../src/hero/torso'
import {attribute,primitive,motion} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'

const anchor=(side:Side)=>({side,age:.375,tension:.99,point:new Vector3(8*side,31,-16),length:40,buildingId:1})
const clock=():Clock=>({time:0,heading:0,bank:0,stride:0,previousSide:1})
const xyz=Float32Array.from(attribute(primitive.attributes.POSITION))
fitSuit(xyz,Float32Array.from(attribute(primitive.attributes.NORMAL)))

function offset(p:Vector3,activity:Vector4,out=new Vector3()){
  const side=p.x<0?-1:1
  out.set(0,0,0)
  for(const [c,r,key,v] of torsoFields){
    const x=(1000*side*p.x-c[0])/r[0],y=(1000*p.y-c[1])/r[1],z=(1000*p.z-c[2])/r[2]
    const w=Math.max(0,1-x*x-y*y-z*z)**3*activity[key]*.001
    out.x+=w*side*v[0];out.y+=w*v[1];out.z+=w*v[2]
  }
  return out
}

test('A single catch raises one shoulder blade. A loaded draw brings it down and fills both lats and pecs',t=>{
  const {palette,rig,transform,update}=makeProbe()
  t.after(()=>palette.depth.dispose())
  const code={...ShaderLib.standard,uniforms:{}} as WebGLProgramParametersWithUniforms
  palette.setup(code)
  const u=code.uniforms
  const ids=attribute(primitive.attributes.JOINTS_0),weights=attribute(primitive.attributes.WEIGHTS_0)
  // Follow the nearest fitted vertex. Displacement vectors pass through
  // both rotations of the shoulder blend, without the translations.
  function marker(x:number,y:number,z:number){
    const target=new Vector3(x,y,z),p=new Vector3()
    let i=0,near=Infinity
    for(let j=0;j<xyz.length/3;j++){
      const dist=p.fromArray(xyz,3*j).distanceToSquared(target)
      if(dist<near){near=dist;i=j}
    }
    assert.ok(near<.012**2)
    p.fromArray(xyz,3*i)
    const side=x<0?0:1
    const effort=(side?u.hRightTorso:u.hLeftTorso).value.clone()
    effort.w=0 // Compare against the same breath with the line slack.
    const d=offset(p,effort),q=new Quaternion()
    transform(i,q)
    const shift=d.clone().applyQuaternion(q)
    const a=Math.abs(p.x)
    const lift=u.hLift.value.getComponent(side)*smooth(.104,.209,a)*smooth(.389,.264,a)*smooth(1.212,1.402,p.y)
    if(lift>.0001&&weights[4*i]<255){
      const linear=new Vector3()
      for(let j=i*4;j<i*4+4;j++){
        q.fromArray(u.hReal.value,4*ids[j])
        linear.addScaledVector(d.clone().applyQuaternion(q),weights[j]/255)
      }
      shift.lerp(linear,lift)
    }
    return {lift:d.y,mm:1000*shift.applyQuaternion(rig.orientation).length()}
  }
  for(const side of SIDES){
    const line=anchor(side)
    const s=motion({mode:'swing',grounded:false,vel:new Vector3(0,-9,-26),anchors:[line]})
    const c=clock()
    const read=()=>{
      s.age=line.age
      resetScratch()
      movement(rig,s,c)
      update()
      palette.update(0,s,c,true)
      return {
        blade:marker(.111*side,1.43,.137),lat:marker(.169*side,1.297,.079),
        pec:marker(.112*side,1.393,-.138),other:marker(-.169*side,1.297,.079)
      }
    }
    const catchPose=read()
    assert.ok(catchPose.blade.mm>4&&catchPose.blade.mm<7&&catchPose.blade.lift>.002)
    assert.equal(catchPose.other.mm,0)
    line.tension=.2
    assert.ok(read().lat.mm<.4*catchPose.lat.mm)
    line.tension=.99;line.age=1.56
    const shared=read()
    assert.ok(shared.other.mm>1.2)
    c.pullIntent=1;c.stroke=Math.PI;c.curl=1
    const drawn=read()
    assert.ok(drawn.blade.lift<0)
    assert.ok(drawn.lat.mm>1.4*shared.lat.mm&&drawn.other.mm>1.4*shared.other.mm)
    assert.ok(drawn.pec.mm>1.5*shared.pec.mm)
  }
})

test('Even at peak effort the fitted suit stretches smoothly and leaves the mask, sleeves and boots fixed',()=>{
  const index=attribute(primitive.indices),p=new Vector3(),d=new Vector3()
  const effort=new Vector4(1,1,1,1.85),quiet=new Vector4(0,0,0,1.85)
  const deformed=new Float64Array(xyz.length)
  let moved=0
  for(let i=0;i<xyz.length;i+=3){
    p.fromArray(xyz,i)
    offset(p,p.x<0?quiet:effort,d)
    if(Math.abs(p.x)>.248||p.y<1.055||p.y>1.565)assert.equal(d.lengthSq(),0)
    if(d.lengthSq()>.001**2)moved++
    assert.ok(d.length()<.009)
    p.add(d).toArray(deformed,i)
  }
  assert.ok(moved>3000)
  function length(v:ArrayLike<number>,a:number,b:number){
    return Math.hypot(v[a]-v[b],v[a+1]-v[b+1],v[a+2]-v[b+2])
  }
  for(let k=0;k<index.length;k++){
    const a=3*index[k],b=3*index[k%3===2?k-2:k+1]
    const before=length(xyz,a,b),after=length(deformed,a,b)
    assert.ok(Math.abs(after-before)<=.16*before+1e-9)
  }
})

test('Breathing quickens and deepens under load, then recovers at the same rate across frame rates',()=>{
  const run=(hz:number)=>{
    const torso=new Torso(),c=clock(),line=anchor(1),s=motion({mode:'idle'})
    const arm={compression:new Vector4(0,0,.24,0),height:.85,elevation:.68,protraction:.4}
    const samples:number[]=[]
    for(let i=0;i<28*hz;i++){
      const loaded=i>=6*hz&&i<14*hz
      s.mode=loaded?'swing':'idle'
      s.anchors=loaded?[line]:[]
      c.time=(i+1)/hz
      torso.update(1/hz,s,c,!i,arm,arm)
      assert.equal(torso.left.w,torso.right.w)
      if(i%(hz/30)===hz/30-1)samples.push(torso.right.w)
    }
    return samples
  }
  const fine=run(120),coarse=run(30)
  for(let i=1;i<fine.length;i++){
    assert.ok(Math.abs(fine[i]-coarse[i])<.015)
    assert.ok(Math.abs(fine[i]-fine[i-1])<.27)
  }
  const rest=fine.slice(0,180),active=fine.slice(240,420),recovery=fine.slice(660)
  const crossings=(a:number[])=>a.filter((v,i)=>v>0&&a[i-1]<=0).length
  assert.ok(crossings(active)>crossings(rest))
  assert.ok(Math.max(...active)>1.3*Math.max(...rest))
  assert.ok(Math.max(...fine.slice(420,505))>1.19*Math.max(...recovery))
  assert.ok(Math.abs(Math.max(...rest)-Math.max(...recovery))<.05)
})

test('A release unwinds through the displayed history and the shadow sees the same live chest',t=>{
  const {player,mesh}=probe(),flow=player.flow(),camera=new PerspectiveCamera()
  t.after(()=>{flow.dispose();player.dispose()})
  const line={...anchor(-1),flight:.42}
  const s=motion({mode:'swing',age:line.age,grounded:false,anchors:[line]})
  const u=flow.object.material.uniforms
  const shadow={...ShaderLib.depth,uniforms:{}} as WebGLProgramParametersWithUniforms
  mesh.customDepthMaterial!.onBeforeCompile(shadow,{} as WebGLRenderer)
  assert.equal(shadow.uniforms.hLeftTorso.value,u.hLeftTorso.value)
  assert.ok(flow.object.material.vertexShader.includes('prior?flowLeftTorso:hLeftTorso'))
  player.update(.016,s)
  assert.equal(u.hLeftTorso.value.x,0)
  line.age=s.age=.56
  for(let i=0;i<15;i++)player.update(1/60,s)
  flow.save(camera)
  const caught=u.flowLeftTorso.value.clone()
  assert.ok(caught.x>.5)
  s.mode='fall';s.anchors=[]
  player.update(1/60,s)
  assert.ok(u.hLeftTorso.value.x>caught.x*.7&&u.hLeftTorso.value.x<caught.x)
  for(let i=0;i<30;i++)player.update(1/60,s)
  assert.ok(u.hLeftTorso.value.y<.012)
  assert.deepEqual(u.flowLeftTorso.value,caught)
  flow.save(camera)
  assert.deepEqual(u.flowLeftTorso.value,u.hLeftTorso.value)
})
