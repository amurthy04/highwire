import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Mesh,Quaternion,Triangle,Vector3} from 'three'
import {Motion} from '../../src/motion'
import {Skim} from '../../src/hero/skim'
import {resetScratch,SIDES,smooth,turn} from '../../src/hero/pose'
import {avenue,block,city,north} from '../motion/fixtures'
import {motion} from './fixture'
import {probe} from './player'

test('On a late cast the free side fills with air before contact and furls as load reaches the glove',()=>{
  const world=avenue(42,300,20)
  for(const hz of [24,60,144])for(const side of SIDES){
    const {player,joint,mesh}=probe()
    const m=new Motion(world)
    m.teleport(new Vector3(0,21,0),north)
    m.setVelocity(new Vector3(0,-50,-11))
    const move=new Vector3(side,0,-1).normalize()
    const panel=mesh.parent!.getObjectByName('Silk membranes')
    assert.ok(panel instanceof Mesh)
    const {index,attributes}=panel.geometry,tri=new Triangle()
    let peak=0,prior=0,grip=1,spread=false,early=false,collapsed=false
    try{
      player.update(1/hz,m)
      for(let k=0;k<.8*hz;k++){
        m.update(1/hz,{forward:north,move,swing:true,dive:true,horizontal:side})
        player.update(1/hz,m)
        if(!panel.visible){
          if(peak)collapsed=true
          continue
        }
        const line=m.anchors[0]
        assert.equal(line?.side,side)
        assert.ok(!collapsed,'the membrane re-opened after the catch')
        const area=[0,0]
        for(let i=0;i<index.count;i+=3){
          tri.a.fromBufferAttribute(attributes.position,index.getX(i))
          tri.b.fromBufferAttribute(attributes.position,index.getX(i+1))
          tri.c.fromBufferAttribute(attributes.position,index.getX(i+2))
          area[i<index.count/2?0:1]+=tri.getArea()
        }
        const free=area[side===1?0:1],shooting=area[side===1?1:0]
        assert.ok(Math.abs(free-prior)*hz<4,'a whole panel appeared in one frame')
        prior=free
        if(free>peak){peak=free;grip=shooting}
        if(line.age<line.flight!&&free>.172){
          assert.equal(line.tension,0)
          early=true
        }
        if(m.flare>.86){
          assert.ok(joint('wrist_R').distanceTo(joint('wrist_L'))>1.14)
          spread=true
        }
      }
      assert.ok(early&&collapsed&&spread&&peak>.22&&grip<.066)
    }finally{player.dispose()}
  }
})

test('A glancing pass pre-folds the near leg regardless of casting side and yields smoothly after clearance',()=>{
  for(const hz of [24,60,144])for(const side of SIDES){
    const world=city([block(9,side===1?0:-30,-120,30,180,64)])
    for(const hand of SIDES){
      const skim=new Skim()
      const point=new Vector3(15*hand,38,-12)
      const s={...motion({mode:'swing',grounded:false,anchors:[{age:.41,point,side:hand,tension:.8,length:39,buildingId:9}]}),world}
      const drop=new Vector3(.38*side,-.21,-.57)
      let near=0,prior=0,before=0,done=0,turnRate=0
      for(let k=0;k<=hz;k++){
        resetScratch()
        const t=k/hz-.4, gap=.406+45*t*t
        s.pos.set(-side*gap,14+3*t,-29*t)
        s.vel.set(-side*90*t,3,-29)
        skim.advance(s,0,k?1/hz:0)
        const bank=turn(-.37,0,.12*side)
        const result=(i:1|-1)=>{
          const ankle=drop.clone()
          ankle.x=Math.abs(ankle.x)*i
          const p=ankle.clone()
          skim.gather(i,bank,p,new Vector3(.4*i,.1,-1),new Quaternion(),1)
          return p.distanceTo(ankle)
        }
        const a=result(side)
        assert.equal(result(side===1?-1:1),0)
        if(t<0&&gap>.86)before=Math.max(before,a)
        turnRate=Math.max(turnRate,Math.abs(prior-a)*hz)
        near=Math.max(near,a)
        prior=done=a
      }
      assert.ok(near>.33&&done<.015&&before>.085&&turnRate<9,
        JSON.stringify({side,hz,near,before,done,turnRate}))
    }
  }
})

test('A street bank carries the near shoulder and boot clear, then gives the line its original stance',()=>{
  for(const hz of [24,60,144])for(const side of SIDES)for(const direction of SIDES){
    const run=probe(),rest=probe(),near=direction===1?'_L':'_R'
    const line={point:new Vector3(8*side,45,-24),length:42,age:.56,tension:.91,side,buildingId:3,flight:.18,carried:true}
    const base=motion({anchors:[line],mode:'swing',age:.56,vel:new Vector3(0,-8,-35),grounded:false})
    const delta=(id:string)=>run.joint(id).sub(rest.joint(id))
    const joint=(id:string)=>direction*delta(id).x
    let elbow=0,knee=0,head=0,hip=0,foot=0,wrist=0,speed=0,quiet=0,mask=1
    const prev=new Vector3()
    try{
      for(let i=0;i<1.1*hz;i++){
        const t=i/hz
        base.pos.set(0,7-8*t,-35*t)
        base.age=line.age=.56+t
        const streetBank=direction*.85*smooth(.14,.26,t)*smooth(.55,.37,t)
        run.player.update(1/hz,{...base,streetBank})
        rest.player.update(1/hz,base)
        elbow=Math.max(elbow,joint('lowerarm'+near))
        knee=Math.max(knee,joint('lowerleg'+near))
        foot=Math.max(foot,joint('foot'+near))
        wrist=Math.max(wrist,joint('wrist'+near))
        head=Math.max(head,joint('head'))
        mask=Math.min(mask,run.sleeveGap(side))
        hip=Math.max(hip,joint('pelvis'))
        const shift=delta('foot'+near)
        speed=Math.max(speed,shift.distanceTo(prev)*hz)
        prev.copy(shift)
        quiet=Math.max(delta('head').length(),shift.length())
      }
      const note=JSON.stringify({hz,side,direction,head,hip,elbow,wrist,knee,foot,speed,mask,quiet})
      assert.ok(hip>.04&&head>hip+.01&&elbow>.08&&wrist>.08,note)
      assert.ok(knee>.08&&foot>.05&&speed<1.3,note)
      assert.ok(mask>.14&&quiet<.004,note)
    }finally{run.player.dispose();rest.player.dispose()}
  }
})
