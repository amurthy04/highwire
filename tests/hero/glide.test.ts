import assert from 'node:assert/strict'
import {test} from 'node:test'
import {BufferAttribute,BufferGeometry,Group,Mesh,MeshBasicMaterial,MeshStandardMaterial,SkinnedMesh,Triangle,Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {Player} from '../../src/hero'
import {BodyDynamics} from '../../src/hero/dynamics'
import {movement} from '../../src/hero/movement'
import {SIDES,resetScratch} from '../../src/hero/pose'
import {Wings} from '../../src/hero/wings'
import {Motion} from '../../src/motion'
import {model,motion,suit} from './fixture'

function actor(){
  const {root,skeleton}=suit()
  // The fixture has already fitted the neck once. Give the production
  // animator the unmodified bind positions on its first update.
  skeleton.bones.forEach((b,i)=>b.position.fromArray(model.nodes[model.skins[0].joints[i]].translation))
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(new Float32Array([0,0,0]),3))
  const mesh=new SkinnedMesh(geometry,new MeshStandardMaterial())
  mesh.name='SpiderSuit'
  mesh.bind(skeleton)
  const player=new Player(new Group().add(root,mesh))
  const wings=player.root.getObjectByName('Silk membranes') as Mesh<BufferGeometry,MeshBasicMaterial>
  const joint=(name:string)=>new Vector3().setFromMatrixPosition(skeleton.getBoneByName(name)!.matrixWorld)
    .applyMatrix4(mesh.matrixWorld)
  const span=()=>joint('wrist_R').distanceTo(joint('wrist_L'))
  const angle=(name:string)=>{
    const axis=joint(name+'_L').sub(joint(name+'_R')).normalize()
    return Math.asin(axis.y)
  }
  return {player,wings,joint,span,angle}
}

test('Glide releases the tight grip or recovers from a dive before the silk takes full load',()=>{
  for(const hz of [24,60,144])for(const mode of ['swing','dive'] as const){
    const {player,joint,span,wings}=actor()
    const line={point:new Vector3(-13,28,25),length:38,age:1.5,tension:1,side:-1 as const,buildingId:42}
    const s=motion({mode,grounded:false,age:1.5,anchors:mode==='swing'?[line]:[],
      vel:mode==='swing'?new Vector3(0,12,-28):new Vector3(0,-24,-16)})
    const dt=1/hz,height=()=>joint('head').y-joint('pelvis').y
    try {
      player.update(dt,s)
      const swinging=mode==='swing'
      assert.ok(swinging?span()<.23:height()<-.45)
      s.anchors=[]
      s.mode='glide'
      let early=0,middle=0
      for(let k=1;k<=Math.ceil(.45*hz);k++){
        s.age=(k-1)*dt
        player.update(dt,s)
        if(k===Math.round(.125*hz)){
          early=span()
          assert.ok(swinging?early<1&&height()>.42:height()<-.29,'instant change of posture at '+hz)
          assert.ok(wings.material.opacity<.43)
        }
        if(k===Math.round(.25*hz)){
          middle=span()
          assert.ok(wings.visible&&wings.material.opacity>.75)
        }
      }
      assert.ok(early+.055<middle&&middle+.047<span(),'wrists must finish extending after the elbows')
      assert.ok(span()>1.42&&wings.material.opacity===1)
      s.mode='fall'
      for(let k=1;k<=Math.round(.215*hz);k++){
        s.age=(k-1)*dt
        player.update(dt,s)
        if(k===Math.round(.104*hz))assert.ok(wings.visible&&wings.material.opacity>.18&&wings.material.opacity<.86)
      }
      assert.ok(!wings.visible&&span()<1.22,'unload each wing into the fall')
    }finally{player.dispose()}
  }
})

test('Both directions of glide steering drop the inside shoulder before the hips and feet follow',()=>{
  const world={floor:()=>0,query:()=>[],water:()=>false}
  for(const hz of [24,60,144])for(const side of SIDES){
    const {player,angle,span}=actor()
    const motion=new Motion(world),camera=new ChaseCamera(world)
    motion.teleport(new Vector3(0,200,0),new Vector3(0,0,-1))
    motion.setVelocity(new Vector3(0,-8,-30))
    camera.resize(1024,576)
    camera.reset(motion)
    const f={forward:new Vector3(0,0,-1),move:new Vector3(),yaw:0,pitch:0,zoom:0,vertical:1,horizontal:0,
      strike:false,snare:false,surge:false,glide:true}
    const advance=(duration:number,steer:number)=>{
      f.horizontal=steer
      for(let k=0;k<Math.round(hz*duration);k++){
        controlsAtPhysicsRate(1/hz,f,d=>{camera.steer(d,motion,f);motion.update(d,f)})
        camera.update(1/hz,motion)
        player.update(1/hz,motion)
      }
    }
    try{
      advance(.9,0)
      assert.ok(Math.abs(angle('wrist'))<.07)
      advance(.18,side)
      const shoulder=side*angle('upperarm')
      assert.ok(shoulder>.19&&shoulder>side*angle('upperleg')+.08)
      advance(.22,side)
      const bank=side*angle('wrist')
      assert.ok(bank>.31&&bank<.72&&span()>1.35,'rolled about the flight axis at '+hz)
      assert.ok(side*angle('upperleg')>.15&&side*angle('foot')>.22)
      advance(.83,0)
      assert.ok(Math.abs(angle('wrist'))<.096)
    }finally{player.dispose()}
  }
})

test('A faster airstream raises the wrists a few centimetres at the same heading and pitch',()=>{
  const {rig}=suit()
  const wrists=(speed:number)=>{
    const response=new BodyDynamics(),s=motion({mode:'glide',grounded:false,vel:new Vector3(0,0,-speed)})
    resetScratch()
    response.advance(s,0,1/60,true)
    movement(rig,s,{time:2.03,stride:0,heading:0,previousSide:1,bank:0,response})
    return SIDES.map(side=>rig.arms.get(side)!.end.position.z)
  }
  const slow=wrists(12),fast=wrists(56)
  for(let i=0;i<2;i++)assert.ok(fast[i]-slow[i]>.009&&fast[i]-slow[i]<.084)
})

test('Gathering one wrist toward the ribs leaves only the other membrane stretched',()=>{
  const {rig,root}=suit(),wings=new Wings()
  const area=()=>{
    rig.apply(1)
    root.updateMatrixWorld(true)
    wings.update(rig,true,.4,1,34,0)
    const {index,attributes}=wings.mesh.geometry
    const tri=new Triangle(),areas=[0,0]
    for(let k=0;k<index!.count;k+=3){
      tri.a.fromBufferAttribute(attributes.position,index!.getX(k))
      tri.b.fromBufferAttribute(attributes.position,index!.getX(k+1))
      tri.c.fromBufferAttribute(attributes.position,index!.getX(k+2))
      areas[k<index!.count/2?0:1]+=tri.getArea()
    }
    return areas
  }
  try{
    resetScratch()
    movement(rig,motion({mode:'glide',grounded:false}),{time:1,stride:0,heading:0,previousSide:1,bank:0})
    const [left,right]=area()
    assert.ok(left>.12&&right>.12)
    rig.arm(1,new Vector3(.17,.27,-.206),new Vector3(.91,-.08,.35))
    const [loaded,tucked]=area()
    assert.ok(tucked<.001&&Math.abs(loaded-left)<.001)
  }finally{wings.dispose()}
})
