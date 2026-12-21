import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {Mesh,Scene,Vector3,type BufferGeometry,type ShaderMaterial} from 'three'
import {PanelRuns,trim} from '../../src/city/profiles'
import {Relief} from '../../src/city/relief'
import {Strands} from '../../src/engine/strands'
import type {Hero} from '../../src/hero'
import {Motion,raycast,type MotionAnchor,type MotionBuilding} from '../../src/motion'
import {block,city} from '../motion/fixtures'

type Cable=Mesh<BufferGeometry,ShaderMaterial>
function rig(t:TestContext,point:Vector3,decorate:(patch:Relief)=>void,extra:MotionBuilding[]=[]){
  const world=city([block(31,-12,-6,24,6,20),...extra])
  const patch=new Relief(),scene=new Scene(),lines=new Strands(scene)
  t.after(()=>lines.dispose())
  let reads=0
  world.relief=(pos,normal,gap)=>{
    reads++
    patch.begin(pos,normal,gap)
    decorate(patch)
    return patch.maximum?patch:undefined
  }
  const motion=new Motion(world)
  motion.pos.set(0,0,12)
  motion.mode='swing'
  const arm={wrist:(side:number,out:Vector3)=>out.copy(motion.pos).add(new Vector3(.26*side,1.3,0))} as Hero
  const line:MotionAnchor={side:1,point,buildingId:31,age:.4,flight:.1,tension:.95,length:point.distanceTo(motion.pos)}
  motion.anchors.push(line)
  const draw=()=>{
    for(const a of motion.anchors)a.age+=1/60
    lines.update(1/60,motion,arm,900)
  }
  const cable=(side:string)=>scene.getObjectByName(side+' web') as Cable
  return {motion,line,draw,left:cable('Left'),right:cable('Right'),reads:()=>reads}
}

function tip(mesh:Cable) {
  const p=mesh.geometry.getAttribute('position')
  const end=new Vector3().fromBufferAttribute(p,p.count-1)
  assert.ok(mesh.visible&&end.distanceTo(mesh.material.uniforms.hook.value)<.00001)
  return end.add(mesh.position)
}

test('The web glues to a narrow pilaster without moving its physical pivot through a wrap and release',t=>{
  const fin=new Float64Array([0,0,1,0,.056,3,19,.27])
  const {motion,line,draw,right,reads}=rig(t,new Vector3(0,9,0),p=>p.courses(fin))
  const physical=line.point.clone(),face=new Vector3(0,9,.27)
  for(let i=0;i<120;i++){
    motion.pos.x=.1*Math.sin(i/12)
    draw()
    assert.ok(line.point.equals(physical))
    assert.ok(tip(right).distanceTo(face)<.00001)
  }
  assert.ok(reads()<=11)
  const u=right.material.uniforms
  assert.ok(u.pinX.value.length()>.05&&u.pinX.value.length()<=.056)
  assert.ok(u.pinY.value.length()>.23)
  line.bends=[line.point]
  line.point=new Vector3(1,8,3)
  draw()
  assert.ok(tip(right).distanceTo(face)<.00001&&line.bends[0].equals(physical))
  motion.anchors.length=0
  draw()
  assert.ok(tip(right).distanceTo(face)<.00001)
  motion.anchors.push({...line,point:new Vector3(.06,9,0),bends:undefined})
  draw()
  assert.ok(tip(right).distanceTo(motion.anchors[0].point)<.00001)
  assert.ok(u.pinX.value.length()>.2)
})

test('An approaching and receding web follows the rendered sash through its complete depth fade',t=>{
  const panel=new PanelRuns(),eye=new Vector3(0,2,0)
  panel.add(-1.8,0,3.6,0,3.6,0,4,4,1,1,0,1,0xffffff,0)
  const result=trim({kind:'trim',serial:1,x:0,y:2,z:3,quality:'high'},[panel.finish()])
  const radii=new Vector3().fromArray(result.ranges)
  const decorate=(p:Relief)=>{
    for(const g of result.groups)p.windows(g.matrix,g.attributes,g.count,eye,radii)
  }
  const base=new Vector3(-1.19,1.03,0),normal=new Vector3(0,0,1)
  const {motion,draw,right}=rig(t,base,decorate)
  const surface=new Relief()
  let max=0,last=0
  for(let i=-200;i<=200;i++){
    eye.z=motion.pos.z=3+.4*Math.abs(i)
    surface.begin(base,normal,0)
    decorate(surface)
    draw()
    const at=tip(right),depth=surface.at(0,0)
    assert.ok(Math.abs(at.z-depth)<.014)
    assert.ok(Math.abs(at.z-last)<.02)
    assert.ok(Math.hypot(at.x-base.x,at.y-base.y)<.00001)
    max=Math.max(max,at.z)
    last=at.z
  }
  assert.ok(Math.abs(max-.178)<.001&&Math.abs(last)<.00001)
})

test('A projecting contact cannot pull the visible strand through a nearer corner',t=>{
  const fin=new Float64Array([0,0,1,0,.056,3,19,.27])
  const post=block(32,-4.03,3.07,.06,.13,18)
  const {motion,line,draw,right}=rig(t,new Vector3(0,9,0),p=>p.courses(fin),[post])
  motion.pos.set(-8.26,7.7,6)
  line.length=10
  draw()
  const hand=right.position
  assert.equal(raycast(city([post]),hand,line.point),null)
  assert.equal(raycast(motion.world,hand,tip(right))?.building.id,post.id)
  const p=right.geometry.getAttribute('position'),from=hand.clone(),to=new Vector3()
  for(let i=2;i<p.count;i+=2){
    to.fromBufferAttribute(p,i).add(hand)
    assert.equal(raycast(motion.world,from,to),null)
    from.copy(to)
  }
  assert.equal(line.bends,undefined)
})

test('Late detail emerges smoothly and leaves no detached hook when the projection disappears',t=>{
  const fin=new Float64Array([0,0,1,0,.056,3,19,.27])
  let present=false
  const {motion,draw,right}=rig(t,new Vector3(0,9,0),p=>{if(present)p.courses(fin)})
  draw()
  let depth=tip(right).z
  assert.ok(Math.abs(depth)<.00001)
  present=true
  for(let i=0;i<30;i++){
    draw()
    const next=tip(right).z
    assert.ok(next>=depth&&next-depth<.026)
    depth=next
  }
  assert.ok(Math.abs(depth-.27)<.00001)
  present=false
  motion.pos.z+=2
  draw()
  assert.ok(Math.abs(tip(right).z)<.00001)
})

test('Twin pulls reach the outer coping while rails keep their authored contacts',t=>{
  const bands=new Float64Array([0,0,1,0,12,19.61,20.17,.037,.21,0,1,0,.22,19.99,20.21,.072])
  const {motion,line,draw,left,right,reads}=rig(t,new Vector3(.21,20.026,.014),p=>p.courses(bands))
  motion.mode='zip'
  motion.pointTarget={id:31,kind:'ledge',pos:new Vector3(0,20,-.68),pin:new Vector3(0,20.026,.014),
    edge:new Vector3(1,0,0),distance:23}
  motion.anchors.push({...line,side:-1,point:new Vector3(-.21,20.026,.014)})
  draw()
  assert.equal(reads(),2)
  for(const a of motion.anchors){
    const mesh=a.side===1?right:left
    const on=a.side===1?new Vector3(.21,20.21,.072):new Vector3(-.21,20.17,.037)
    assert.ok(tip(mesh).distanceTo(on)<.004)
    assert.ok(a.point.equals(new Vector3(.21*a.side,20.026,.014)))
  }
  motion.pointTarget.kind='rail'
  motion.anchors.splice(0,2,{...line})
  draw()
  assert.equal(reads(),2)
  assert.ok(tip(right).distanceTo(line.point)<.00001)
})

test('A wall pull seats both fans outside the glass and raised trim without moving the collision pins',t=>{
  const panel=new Float64Array([.21,0,1,0,.17,3,19,.27])
  const {motion,line,draw,left,right}=rig(t,new Vector3(.21,9,.012),p=>p.courses(panel))
  motion.mode='zip'
  const normal=new Vector3(0,0,1)
  motion.pointTarget={id:31,kind:'wall',pos:new Vector3(0,7.39,.407),pin:new Vector3(0,9,.012),
    edge:new Vector3(1,0,0),normal,distance:14}
  motion.anchors.push({...line,side:-1,point:new Vector3(-.21,9,.012)})
  draw()
  for(const a of motion.anchors){
    const mesh=a.side>0?right:left,u=mesh.material.uniforms
    // The shader offsets every glued strand along pinY cross pinX.
    const facing=new Vector3().crossVectors(u.pinY.value,u.pinX.value).normalize()
    assert.ok(facing.dot(normal)>.999)
    assert.ok(Math.abs(tip(mesh).z-(a.side>0?.27:0))<.00001)
    assert.equal(a.point.z,.012)
  }
})
