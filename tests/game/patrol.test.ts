import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Arena} from '../../src/combat/arena'
import {Motion} from '../../src/motion'
import {Patrol,seconds} from '../../src/game/patrol'
import {CHAPTERS,TRIALS} from '../../src/game/story'
import {fresh,restore,store} from '../../src/game/records'
import {HOME} from '../../src/game/places'

function setup(){
  const data=fresh()
  const world={floor:()=>0,water:()=>false,query:()=>[]}
  const panels:string[]=[],cues:string[]=[]
  const actor=new Motion(world)
  const arena=new Arena(actor,world,e=>patrol.event(e))
  const patrol=new Patrol(data,actor,arena,world,{
    banner:()=>{},cue:s=>cues.push(s),report:()=>{},result:r=>panels.push(r),save:()=>{}
  })
  const move=new Vector3(),forward=new Vector3(0,0,-1)
  const at=(mission=patrol.task!)=>{
    const h=Math.max((mission.altitude??5)-5,0)
    actor.teleport(new Vector3(mission.x,h,mission.z+20),forward)
    patrol.arrive(mission)
  }
  function tick(active=false){
    const dt=1/120
    const evade=(arena.state.warning?.seconds??10)<.171&&actor.evadeCooldown<=0
    actor.update(dt,{move,forward,evade:active&&evade})
    arena.step(dt,{strike:active,snare:active,surge:active,level:patrol.level,energy:patrol.energy,alive:patrol.alive,aim:forward})
    patrol.update(dt)
    assert.ok(Number.isFinite(actor.pos.x+actor.pos.y+actor.pos.z))
  }
  return {data,world,panels,cues,actor,arena,patrol,at,tick}
}
test('campaign checkpoint sequence, combat, trail detection and final victory',()=>{
  const f=setup()
  for(let j=0;j<CHAPTERS.length;j++){
    const m=CHAPTERS[j]
    assert.equal(f.patrol.task?.title,m.title)
    f.at()
    if(m.foes){
      assert.equal(f.arena.enemies.length,m.foes.length)
      for(let frame=0;frame<120*95&&f.data.chapter===j&&f.patrol.alive;frame++)f.tick(true)
    }else {
      for(const gate of [m,...m.trail!]){
        f.actor.pos.set(gate.x,5,gate.z)
        f.patrol.update(1/60)
      }
    }
    assert.equal(f.patrol.alive,true,m.title+' player died')
    assert.equal(f.data.chapter,j+1,m.title+' did not advance')
    assert.equal(f.data.chapterStep,0)
  }
  assert.ok(f.patrol.level>1)
  assert.equal(f.patrol.task,null)
  for(let i=0;i<300;i++)f.tick()
  assert.deepEqual(f.panels,['victory'])
  assert.equal(f.arena.enemies.length,0)
  const mission=f.patrol.choose(0)
  assert.equal(mission.name,CHAPTERS[0].name)
  assert.equal(f.data.chapter,CHAPTERS.length)
})
test('death, retry and free roam clear combat and leave the current checkpoint intact',()=>{
  const f=setup()
  f.at()
  f.patrol.event({type:'damage',amount:400,enemy:f.arena.enemies[0]})
  for(let i=0;i<220;i++)f.tick()
  assert.deepEqual(f.panels,['down'])
  assert.equal(f.data.chapter,0)
  f.at()
  assert.equal(f.patrol.health,f.patrol.maxHealth)
  assert.equal(f.arena.enemies.length,2)
  f.patrol.free()
  f.tick()
  assert.equal(f.arena.enemies.length,0)
  assert.equal(f.patrol.objective,null)
})
test('all time trials award their first medal and keep the best time on replay',()=>{
  const f=setup()
  for(const [i,trial] of TRIALS.entries()){
    for(const dt of [.1,.3,.06]){
      f.patrol.race(i)
      f.at()
      for(const gate of [trial,...trial.trail!]){
        f.actor.pos.set(gate.x,9,gate.z)
        f.patrol.update(dt)
      }
      assert.equal(f.panels.pop(),'trial')
      assert.ok(Math.abs(f.data.times[trial.title]-(Math.min(dt,.1)*trial.trail!.length))<1e-5)
      f.patrol.choose()
      assert.equal(f.data.chapterStep,0)
    }
  }
})
test('rounding hundredths carries to the next minute',()=>{
  assert.equal(seconds(59.999),'01:00.00')
  assert.equal(seconds(61.998),'01:02.00')
  assert.equal(seconds(0),'00:00.00')
})
test('save and resume retain an active waypoint and the last legitimate checkpoint',()=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const bag=new Map<string,string>()
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(key:string)=>bag.get(key),setItem:(key:string,v:string)=>bag.set(key,v)
  }})
  try{
    const data=fresh()
    data.chapter=2;data.chapterStep=3;data.tracked=HOME
    data.settings.sound.music=.16
    assert.ok(store(data))
    assert.deepEqual(restore(),data)
    data.chapterStep=482
    assert.ok(store(data))
    assert.equal(restore().chapterStep,0)
  }finally{
    if(old)Object.defineProperty(globalThis,'localStorage',old)
    else Reflect.deleteProperty(globalThis,'localStorage')
  }
})
