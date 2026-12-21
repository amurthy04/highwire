import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { Cues, type Cue, type Play } from '../../src/audio/cues'
import type { Mixer, Shot } from '../../src/audio/mixer'
import { SceneAudio } from '../../src/audio/scene'
import { StrandAudio } from '../../src/audio/strand'
import { Motion, type MotionAnchor } from '../../src/motion'
import { avenue, block, city, north, still } from '../motion/fixtures'

function rig(){
  const shots:{name:Cue,options:Shot}[]=[]
  const play:Play=(name,options={})=>shots.push({name,options})
  const loops=new Map<string,{gain:number,rate:number,hz:number,pan:number}>()
  const mixer={
    field:{proximity:0,pan:0,ceiling:{strength:0},surfaces:[]},ctx:{currentTime:0},
    loop(name:string,_bus:string,gain:number,rate:number,hz:number,pan:number,_fade:number,voice=name){
      loops.set(voice,{gain,rate,hz,pan})
    },
    handPan:1,panAt:(v:Vector3)=>Math.sign(v.x)*.7*mixer.handPan,
    listen(){},update(){},track(){},contact:play,
  } as unknown as Mixer
  const camera=new PerspectiveCamera()
  const motion={...new Motion(city()),reelSpeed:0}
  const line:MotionAnchor={side:1,point:new Vector3(14,32,-40),flight:.1,length:52,
    tension:0,stretch:0,age:0,buildingId:49}
  motion.anchors.push(line)
  motion.mode='swing'
  const cable=new StrandAudio(mixer,play)
  const step=(age:number,load:number)=>{
    line.age=age
    line.tension=load
    cable.update(motion,.62)
  }
  return {shots,play,cues:new Cues(play),loops,camera,motion,line,step,mixer,cable}
}

test('the air roll sweeps the wind across the ear and leaves the nearby wall in place',()=>{
  for(const side of [-1,1] as const)for(const view of [-1,1]){
    const {motion,camera,mixer,play,loops}=rig()
    const scene=new SceneAudio(mixer,play)
    const clock=mixer.ctx as {currentTime:number}
    mixer.handPan=view
    mixer.field.proximity=.73
    mixer.field.pan=-.42
    motion.anchors.length=0
    motion.mode='evade'
    motion.evadeSide=side
    motion.airRollPitch=0
    motion.vel.set(0,0,-44)
    const sample=(phase:number)=>{
      motion.phase=phase
      clock.currentTime+=1/30
      scene.update(1/30,{motion,camera,ground:0,water:false})
      return loops.get('rush')!
    }
    const start=sample(0),wall=loops.get('facadeWind')
    const a=sample(.25),middle=sample(.5),b=sample(.75)
    assert.ok(a.pan*side*view<-.2&&b.pan*side*view>.2)
    assert.ok(start.gain<a.gain&&a.gain<middle.gain&&middle.gain<start.gain+.18)
    assert.ok(middle.rate>start.rate&&middle.hz>start.hz)
    assert.ok(wall&&wall.gain>0&&wall.pan===-.42)
    assert.deepEqual(loops.get('facadeWind'),wall)
    assert.deepEqual(sample(1),start)
    motion.airRollPitch=undefined
    assert.deepEqual(sample(.5),start,'ordinary dodge')
  }
})

test('a cast leaves the correct wrist and follows the sight line as the camera turns',()=>{
  const {cues,motion,camera,shots,line}=rig()
  const cast=()=>{
    cues.motion({type:'attach',strength:.73},motion,camera)
    const [valve,jet]=shots.splice(0)
    assert.equal(valve.name,'valve')
    assert.match(jet.name,/^cast/)
    assert.equal(jet.options.sweep?.seconds,line.flight)
    assert.equal(jet.options.pan,valve.options.pan)
    return jet.options
  }
  const behind=cast()
  camera.rotateY(Math.PI)
  const front=cast()
  assert.ok(behind.pan!>0&&front.pan!<0)
  assert.ok(behind.sweep!.pan>0&&front.sweep!.pan<0)
  line.age=.92
  line.tension=.72
  motion.anchors.length=0
  cues.motion({type:'release',strength:.94},motion,camera)
  assert.ok(shots.some(s=>s.name==='pluck'))
  assert.ok(shots.every(s=>s.options.pan!<0))
})

test('a caught line snaps toward the nearest bend while a canceled jet gathers into the wrist',()=>{
  for(const view of [-1,1])for(const caught of [true,false]){
    const {motion,line,camera,cues,shots}=rig()
    line.windup=.12
    line.flight=.24
    if(view<0)camera.rotateY(Math.PI)
    const near=new Vector3(-18,14,-6)
    if(!caught)line.point=near
    cues.motion({type:'attach',strength:.75},motion,camera)
    const jet=shots[1].options
    assert.equal(Math.sign(jet.sweep!.pan*view),caught?1:-1)
    if(caught){
      line.age=.72
      line.tension=.85
      line.bends=[line.point]
      line.point=near
    }else line.age=.21
    motion.anchors.length=0
    cues.motion({type:'release',strength:.67},motion,camera)
    const snap=shots[2].options
    assert.ok((caught?snap.pan!:snap.sweep!.pan)*view>.3,'glove')
    assert.ok((caught?snap.sweep!.pan:snap.pan!)*view<-.3,'free span')
    assert.equal(shots.some(s=>s.name==='pluck'),caught)
  }
})

function switching(view=1){
  const r=rig()
  const {cues,motion,camera,mixer,shots,line,step}=r
  if(view<0)camera.rotateY(Math.PI)
  mixer.handPan=view
  cues.motion({type:'attach',strength:.58},motion,camera)
  step(.12,.57)
  const next:MotionAnchor={side:-1,point:new Vector3(-24,39,-51),windup:.337,flight:.449,
    age:0,tension:0,length:68,stretch:0,buildingId:17}
  motion.anchors.push(next)
  const sample=(age:number,tension=0,old=.57)=>{
    next.age=age
    next.tension=tension
    step(.6+age,old)
  }
  const fire=()=>{
    sample(next.windup!)
    cues.motion({type:'attach',strength:.67,side:next.side},motion,camera)
  }
  const release=(out?:MotionAnchor)=>{
    if(out)motion.anchors.splice(motion.anchors.indexOf(out),1)
    else motion.anchors.length=0
    cues.motion({type:'release',strength:.8,side:out?.side},motion,camera)
  }
  const hits=(prefix:string)=>shots.filter(s=>s.name.startsWith(prefix))
  return {...r,sample,fire,release,hits,next}
}

test('a web switch follows the second wrist from valve to load before the original snaps',()=>{
  for(const view of [-1,1]){
    const {shots,line,next,loops,hits,sample,release,fire}=switching(view)
    const before=shots.length
    const friction=()=>loops.get('fray')!.pan*view
    const first=friction()
    sample(.33)
    assert.equal(before,shots.length)
    assert.ok(Math.abs(friction()-first)<1e-6)
    fire()
    const jets=hits('cast')
    assert.equal(jets.length,2)
    assert.notEqual(jets[0].name,jets[1].name)
    const cast=jets[1].options
    assert.equal(cast.delay,0)
    assert.equal(cast.pan,hits('valve')[1].options.pan)
    assert.ok(cast.pan!*view<0&&cast.sweep!.pan*view<0)
    assert.ok(Math.abs(cast.sweep!.seconds-.112)<1e-6)
    sample(.448)
    assert.equal(hits('latch').length,1)
    sample(.46,.09)
    const latch=hits('latch')[1].options
    assert.equal(latch.at,next.point)
    assert.ok(Math.abs(latch.elapsed!-.011)<1e-6)
    assert.ok(hits('grip')[1].options.pan!*view<0)
    assert.equal(hits('load').length,1,'slack contact')
    assert.ok(friction()>0&&friction()<first)
    sample(.51,.83,.25)
    assert.ok(friction()<0)
    const load=hits('load')[1].options
    assert.notEqual(load.key,hits('load')[0].options.key)
    assert.ok(load.pan!*view<0)
    sample(.66,.89,.25)
    release(line)
    sample(.68,.89)
    assert.equal(hits('retract').length,1)
    assert.ok(hits('retract')[0].options.pan!*view>0)
    assert.ok(hits('pluck')[0].options.pan!*view>0)
    assert.equal(hits('latch').length,2)
    assert.equal(hits('load').length,2,'promotion keeps the new tension history')
    release()
    for(const name of ['retract','pluck']){
      const [old,fresh]=hits(name).map(s=>s.options)
      assert.notEqual(old.key,fresh.key)
      assert.ok(fresh.pan!*view<0&&fresh.gain!>old.gain!)
    }
    assert.ok(shots.every(s=>!s.options.group||s.options.group==='effects'))
  }
})

test('a canceled reach leaves no strand, and an aborted shot only retracts the fired wrists',()=>{
  for(const cancel of ['windup','incoming','outgoing','both']){
    const {line,next,sample,fire,hits,release}=switching()
    sample(.29)
    if(cancel==='windup'){
      release()
      assert.equal(hits('cast').length,1)
      assert.equal(hits('retract').length,1)
      assert.ok(hits('retract')[0].options.pan!>0)
      continue
    }
    fire()
    sample(.397)
    if(cancel==='incoming')release(next)
    if(cancel==='outgoing')release(line)
    release()
    const snaps=hits('retract').map(s=>s.options)
    assert.equal(snaps.length,2)
    assert.ok(snaps[0].pan!*snaps[1].pan!<0)
    assert.notEqual(snaps[0].key,snaps[1].key)
    assert.equal(snaps.find(s=>s.pan!<0)!.hz,4600)
    assert.equal(hits('latch').length,1)
    assert.equal(hits('load').length,1)
    assert.equal(hits('pluck').length,1)
    assert.ok(hits('pluck')[0].options.pan!>0)
  }
})

test('a real switch winds in the free strand between grip and release at every frame rate',()=>{
  for(const hz of [24,30,60,120,144])for(const vy of [-21,-39]){
    const {cues,camera,shots,play,mixer,loops}=rig()
    const scene=new SceneAudio(mixer,play)
    const world=avenue(48,285,22)
    const motion=new Motion(world,e=>cues.motion(e,motion,camera))
    motion.teleport(new Vector3(0,42,0),north)
    motion.setVelocity(new Vector3(0,vy,-32))
    const frame={motion,camera,world,ground:0,water:false}
    const clock=mixer.ctx as {currentTime:number}
    let incoming:MotionAnchor|undefined
    let wound=false
    for(let i=0;i<2*hz&&!motion.switchWindow;i++){
      clock.currentTime+=1/hz
      motion.update(1/hz,{forward:north,move:north,swing:true,switchWeb:i===Math.ceil(.6*hz)})
      scene.update(1/hz,frame)
      const line=motion.anchors[1],spool=loops.get('spool')
      if(!line)continue
      incoming=line
      if(spool&&spool.gain>0){
        assert.ok(line.age>=line.flight!&&spool.pan*line.side>0)
        wound=true
      }
    }
    assert.ok(incoming&&motion.switchWindow>0&&wound)
    assert.equal(motion.anchors[0],incoming)
    assert.equal(shots.filter(s=>s.name==='valve').length,2)
    const latches=shots.filter(s=>s.name==='latch')
    assert.equal(latches.length,2)
    assert.equal(latches[1].options.at,incoming.point)
    const steps=shots.filter(s=>s.options.key?.startsWith('grip')||
      s.options.key?.startsWith('takeUp')||s.name.startsWith('retract'))
    assert.deepEqual(steps.map(s=>s.name.replace(/\d+$/,'')),['grip','grip','clutch','retract'])
    assert.deepEqual(steps.map(s=>Math.sign(s.options.pan!)*incoming.side),[-1,1,1,-1])
  }
})

test('a short contact between mix ticks is heard once at its original wall, even around a bend',()=>{
  const {motion,line,camera,mixer,play,shots,loops}=rig()
  const scene=new SceneAudio(mixer,play)
  const end=line.point
  line.bends=[end]
  line.point=new Vector3(8,23,-21)
  const roof={...block(49,14,-49,14,15,55),material:'glass' as const,roof:'dome' as const}
  const frame={motion,camera,world:city([roof]),ground:0,water:false}
  const clock=mixer.ctx as {currentTime:number}
  line.age=.096
  scene.update(0,frame)
  const loop=loops.get('spool')
  line.age=.105
  clock.currentTime=.009
  scene.update(.009,frame)
  assert.equal(loops.get('spool'),loop,'continuous audio remains rate limited')
  motion.anchors.length=0
  clock.currentTime=.034
  scene.update(.025,frame)
  const contacts=shots.filter(s=>s.name==='latch')
  assert.equal(contacts.length,1)
  assert.equal(contacts[0].options.at,end)
  assert.equal(contacts[0].options.hz,14900)
  assert.ok(Math.abs(contacts[0].options.elapsed!-.005)<1e-6)
})

test('the second hand and hips follow the rendered grip and inversion, independent of motor intent',()=>{
  const {motion,line,camera,cable,shots}=rig()
  const pose={stride:0,handover:0,curl:0}
  const frame={motion,camera,pose,ground:0,water:false}
  const sample=(age:number,join:number,curl:number)=>{
    line.age=age
    line.tension=age<1.21?.09:.77
    pose.handover=join
    pose.curl=curl
    cable.update(motion,.63,frame)
  }
  const count=(key:string)=>shots.filter(s=>s.options.key===key).length
  motion.reelSpeed=11
  motion.invertReel=true
  sample(.116,0,0)
  sample(.4,.21,0)
  sample(.77,.61,0)
  sample(1.1,.82,0)
  assert.equal(count('brace')+count('reelTuck'),0)
  sample(1.16,.9,.04)
  assert.equal(count('brace'),1)
  sample(1.25,.97,.21)
  assert.equal(count('reelTuck'),1)
  sample(1.57,1,.87)
  sample(1.89,1,.98)
  assert.equal(count('reelOpen'),0)
  sample(2.17,1,.61)
  sample(2.36,1,.27)
  sample(2.61,1,0)
  assert.equal(count('reelOpen'),1)
  assert.equal(count('reelTuck'),1)
})

test('opening sound during an inversion restores the loops without replaying the cast or tuck',()=>{
  const {motion,line,camera,play,mixer,shots,loops}=rig()
  const scene=new SceneAudio(mixer,play)
  const pose={stride:.37,handover:1,curl:.91}
  const frame={motion,camera,pose,ground:0,water:false}
  line.age=1.8
  line.tension=.83
  motion.reelSpeed=11
  scene.update(0,frame)
  assert.ok(loops.get('spool')!.gain>0)
  assert.equal(shots.length,0)
  const clock=mixer.ctx as {currentTime:number}
  for(let i=0;i<45;i++){
    clock.currentTime+=1/60
    scene.update(1/60,{...frame,paused:true})
  }
  assert.equal(shots.length,0)
  scene.update(1/60,frame)
  assert.equal(shots.length,0)
  line.age+=.14
  pose.curl=.64
  clock.currentTime+=.14
  scene.update(.14,frame)
  assert.deepEqual(shots.map(s=>s.options.key),['reelOpen'])
})

test('a loaded low point needs a new descent before a second leg drive',()=>{
  const {motion,shots,step}=rig()
  for(const [i,vy] of [-13,-7,-1,0,-2,.8,-12,-1].entries()){
    motion.vel.y=vy
    step(.15+i*.19,.72)
  }
  assert.equal(shots.filter(s=>s.options.key==='arcDrive').length,2)
})

test('sprint and climbing contacts follow pose phases and leave the loaded kick to its own shoe',()=>{
  const {motion,camera,mixer,play,shots}=rig()
  const pose={stride:.32,wallPhase:.33}
  const scene=new SceneAudio(mixer,play)
  motion.anchors.length=0
  motion.mode='wallrun'
  motion.vel.set(0,19,0)
  const sample=()=>{
    ;(mixer.ctx as {currentTime:number}).currentTime+=1/60
    scene.update(1/60,{motion,camera,pose,ground:0,water:false})
  }
  sample()
  pose.stride=.496
  sample()
  assert.equal(shots.length,1)
  assert.ok(shots[0].options.pan!>0)
  motion.clinging=true
  motion.vel.y=2.7
  sample()
  pose.wallPhase=.505
  sample()
  assert.equal(shots.length,2)
  assert.ok(shots[1].options.gain!<shots[0].options.gain!)
  motion.clinging=false
  motion.wallKick={} as NonNullable<typeof motion.wallKick>
  pose.stride=.015
  sample()
  assert.equal(shots.length,2)
})

test('aborting a cast in flight leaves no load, wall impact or elastic recoil',()=>{
  const {motion,cues,line,step,shots,loops}=rig()
  cues.motion({type:'attach',strength:.45},motion)
  step(.056,.8)
  assert.equal(loops.get('fray')?.gain,0)
  assert.equal(loops.get('spool')?.gain,0)
  motion.anchors.length=0
  cues.motion({type:'release',strength:.7},motion)
  step(.45,0)
  assert.ok(line.age>line.flight!)
  assert.deepEqual(shots.map(s=>s.name.replace(/\d+$/,'')),['valve','cast','retract'])
})

test('glove closure follows contact, slack is silent and a later catch reloads the strand',()=>{
  const {step,shots,line}=rig()
  step(.07,0)
  step(.12,.04)
  assert.equal(shots[0].name,'latch')
  assert.equal(shots[0].options.at,line.point)
  assert.ok(Math.abs(shots[0].options.elapsed!-.02)<1e-6)
  assert.equal(shots[1].name,'grip')
  step(.4,.05)
  assert.equal(shots.length,2)
  step(.42,.43)
  step(.45,.91)
  step(.93,.85)
  step(1.12,.12)
  step(1.34,.62)
  assert.equal(shots.filter(s=>s.name==='latch').length,1)
  assert.equal(shots.filter(s=>s.name.startsWith('load')).length,2)
  assert.equal(shots.filter(s=>s.options.key==='brace').length,1)
})

test('winch responds to real take-up and payout, ignoring extension and changes in pivot',()=>{
  const {motion,line,step,loops,shots}=rig()
  const spool=()=>loops.get('spool')!
  step(.12,.55)
  const still=spool().rate
  line.length+=.87
  line.stretch=.87
  step(.17,.55)
  assert.equal(spool().rate,still)
  line.bends=[line.point]
  line.point=new Vector3(9,22,-21)
  line.length-=22
  step(.22,.58)
  assert.equal(spool().rate,still)
  assert.equal(spool().gain,0)
  const corner=line.point
  line.point=line.bends.pop()!
  line.length+=22
  step(.23,.58)
  assert.equal(shots.find(s=>s.options.key==='clearEdge')?.options.at,corner)
  assert.equal(spool().rate,still)
  motion.reelSpeed=11
  line.length-=.59
  step(.28,.64)
  const pull=spool()
  assert.equal(shots.filter(s=>s.name==='clutch').length,1)
  motion.reelSpeed=-8
  line.length+=.4
  step(.33,.5)
  const feed=spool()
  assert.ok(feed.gain>0&&pull.gain>feed.gain)
  assert.ok(pull.rate>feed.rate&&pull.hz>feed.hz)
  step(.37,.51)
  assert.equal(spool().gain,0,'payout blocked by clearance')
  motion.anchors.length=0
  step(.4,0)
  assert.equal(loops.get('fray')?.gain,0)
  assert.equal(spool().gain,0)
})

test('a slipping clutch rubs the fibres without accelerating the reel against the motor',()=>{
  const {motion,line,step,loops}=rig()
  motion.reelSpeed=11
  step(.12,.8)
  const stopped=loops.get('spool')!
  const quiet=loops.get('fray')!.gain
  line.length+=.66
  step(.18,.8)
  assert.deepEqual(loops.get('spool'),stopped)
  assert.ok(loops.get('fray')!.gain>quiet)
  line.length-=.66
  step(.24,.8)
  const hauling=loops.get('spool')!
  assert.ok(hauling.rate>stopped.rate&&hauling.hz>stopped.hz&&hauling.gain>stopped.gain)
  const draw=(age:number,speed:number)=>{
    motion.reelSpeed=speed
    line.length-=speed*.06
    step(age,.8)
    return loops.get('spool')!
  }
  const pulling=draw(.30,18),peak=draw(.36,27)
  assert.ok(peak.rate>pulling.rate&&peak.hz>pulling.hz&&pulling.rate>hauling.rate)
})

test('a real twin pull reaches the target, plants and springs once with material-specific contact',()=>{
  for(const kind of ['ledge','rail','fixture'] as const){
    const {cues,camera,cable,shots}=rig()
    const world=city([{...block(72,-8,-53,16,11,13),pointKind:kind==='ledge'?undefined:kind}])
    const m=new Motion(world,e=>cues.motion(e,m,camera))
    m.teleport(new Vector3(),north)
    for(let i=0;i<180&&m.mode!=='spring';i++){
      m.update(1/60,{move:still,forward:north,zip:i===0,jump:m.pointWindow})
      cable.update(m,.5)
    }
    assert.equal(m.mode,'spring',kind)
    assert.equal(m.pointPerfect,true)
    const casts=shots.filter(s=>s.name.startsWith('cast'))
    assert.equal(casts.length,2)
    assert.notEqual(casts[0].name,casts[1].name)
    assert.ok(casts[0].options.pan!*casts[1].options.pan!<0)
    assert.ok(casts[1].options.delay!>casts[0].options.delay!)
    assert.equal(shots.filter(s=>s.name==='latch').length,2)
    const grips=shots.filter(s=>s.name==='grip')
    assert.equal(grips.length,2)
    assert.ok(grips[0].options.pan!*grips[1].options.pan!<0)
    assert.equal(shots.filter(s=>s.name.startsWith('load')).length,1)
    assert.equal(shots.filter(s=>s.name==='land').length,1)
    assert.equal(shots.filter(s=>s.name==='spring').length,1)
    assert.equal(shots.filter(s=>s.name==='rim').length,kind==='ledge'?0:1)
  }
})

test('an interrupted twin pull or charge releases each fired wrist with its own recoil',()=>{
  for(const zip of [true,false])for(const loaded of [true,false]){
    const {cues,camera,shots}=rig()
    const world=zip?city([block(72,-8,-53,16,11,13)]):avenue(42,215,32)
    const m=new Motion(world,e=>cues.motion(e,m,camera))
    m.level=3
    m.teleport(new Vector3(),north)
    const ticks=loaded?48:zip?13:17
    for(let i=0;i<ticks;i++)m.update(1/120,{move:still,forward:north,zip:zip&&i===0,boost:!zip})
    assert.equal(m.mode,zip?'zip':'charge')
    m.impulse(new Vector3())
    const snaps=shots.filter(s=>s.name.startsWith('retract'))
    const plucks=shots.filter(s=>s.name==='pluck')
    assert.equal(snaps.length,loaded?2:1)
    assert.equal(plucks.length,loaded?2:0)
    if(loaded){
      assert.ok(plucks[0].options.pan!*plucks[1].options.pan!<0)
      assert.notEqual(plucks[0].options.rate,plucks[1].options.rate)
    }else assert.equal(Math.sign(snaps[0].options.pan!),zip?1:-1)
  }
})

test('water spray alternates during a crawl, grows into a wake and stops while treading',()=>{
  const {motion,camera,mixer,play,shots}=rig()
  const scene=new SceneAudio(mixer,play)
  motion.mode='skim'
  motion.anchors.length=0
  const sample=(speed:number)=>{
    motion.vel.set(0,-.49,-speed)
    for(let i=0;i<60;i++){
      ;(mixer.ctx as {currentTime:number}).currentTime+=1/30
      scene.update(1/30,{motion,camera,ground:0,water:true,urban:0})
    }
    return shots.splice(0).filter(s=>s.name==='spray')
  }
  assert.equal(sample(0).length,0)
  const crawl=sample(2)
  assert.ok(crawl.length>=3&&crawl.length<=5)
  assert.ok(crawl[0].options.pan!*crawl[1].options.pan!<0)
  const wake=sample(14)
  assert.ok(wake.length>=9)
  assert.ok(wake.at(-1)!.options.gain!>crawl[0].options.gain!)
  assert.equal(sample(0).length,0)
})
