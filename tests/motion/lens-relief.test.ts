import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Relief} from '../../src/city/relief'
import {ChaseCamera} from '../../src/engine/camera'
import {Motion,raycast} from '../../src/motion'
import {block,city,north} from './fixtures'

test('An isolated stone pier passes outside the shot on both shoulders, including in a narrow alley',()=>{
  for(const hz of [24,30,60,120,144])for(const speed of [12,33,67])
    for(const side of [-1,1])for(const alley of [false,true]){
      const face=.5*side,opposite=-.65*side
      const wall=block(1,side>0?face:face-15,-100,15,300,80)
      const back=block(2,side>0?opposite-10:opposite,-100,10,300,80)
      const pier=block(3,side>0?face-.27:face,-.33,.27,.66,79)
      const trim=block(4,side>0?opposite:opposite-.24,-100,.24,300,77)
      // Motion sees the surveyed prism. Check the sight lines against the
      // actual stone, including a second raised surface in the alley.
      const world=city(alley?[wall,back]:[wall])
      const stone=city(alley?[wall,back,pier,trim]:[wall,pier])
      const patch=new Relief(),courses=new Float64Array([
        face,0,0,side,.33,0,79,.27,
        ...(alley?[opposite,0,0,-side,105,0,77,.24]:[])
      ])
      world.relief=(p,n,gap)=>{
        patch.begin(p,n,gap)
        patch.courses(courses)
        return patch.maximum?patch:undefined
      }
      const m=new Motion(world),c=new ChaseCamera(world),dt=1/hz,lens=c.lens
      m.teleport(new Vector3(0,25,4.1),north)
      m.mode='swing'
      m.vel.z=-speed
      c.resize(1152,648)
      c.tiltEnabled=false
      c.reset(m,-.15)
      for(let i=0;i<hz*(17/speed+.45);i++){
        const orientation=lens.quaternion.clone()
        m.pos.addScaledVector(m.vel,dt)
        c.update(dt,m)
        assert.equal(c.yaw,0)
        assert.equal(lens.rotation.z,0)
        assert.ok(orientation.angleTo(lens.quaternion)<2*dt)
        const chest=m.pos.clone().add(new Vector3(0,1.18,0))
        assert.equal(raycast(stone,chest,lens.position,.02),null)
        assert.ok(Math.abs(chest.project(lens).x)<.13)
        if(Math.abs(lens.position.z)<.5)assert.ok(side*(face-lens.position.x)>.46)
        if(m.pos.z< -1.28&&lens.position.z>.46){
          const boot=m.pos.clone().add(new Vector3(side*.31,.35,0))
          assert.equal(raycast(stone,boot,lens.position,.002),null)
        }
      }
      if(!alley)assert.ok(Math.abs(lens.rotation.y)<.005)
    }
})

test('A fading shoulder offset cannot carry the lens or the sight line through a new corner',()=>{
  const wall=block(1,.5,-30,20,60,80),world=city([wall])
  const patch=new Relief()
  world.relief=(p,n,gap)=>{
    patch.begin(p,n,gap)
    patch.courses(new Float64Array([.5,0,0,1,25,0,79,.27]))
    return patch
  }
  const m=new Motion(world),c=new ChaseCamera(world)
  m.teleport(new Vector3(0,25,0),north)
  m.vel.z=-33
  m.mode='swing'
  c.resize(1152,648)
  c.reset(m,-.15)
  assert.ok(c.lens.position.x<-.2)
  const corner=block(2,-6,2.1,5.98,.4,60)
  world.query=city([wall,corner]).query
  world.relief=()=>undefined
  for(let i=0;i<40;i++){
    c.update(1/60,m)
    const chest=m.pos.clone().add(new Vector3(0,1.18,0))
    assert.equal(raycast(world,chest,c.lens.position,.112),null)
  }
  assert.ok(Math.abs(c.lens.rotation.y)<.005)
})
