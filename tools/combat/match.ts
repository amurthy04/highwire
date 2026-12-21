// Integration fixture for the shipped player, movement, combat assets, sky and film pass.
import * as T from 'three'
import { Sky } from '../../src/engine/sky'
import { Cinema } from '../../src/engine/cinema'
import { Combat } from '../../src/combat'
import { Motion } from '../../src/motion'
import { createHero } from '../../src/hero'

const area = { floor: () => 0, water: () => false, query: () => [] }
const canvas = document.createElement('canvas')
document.body.appendChild(canvas)
const scene = new T.Scene()
const sky = new Sky(scene,'high')
const cinema = new Cinema(canvas,'high')
cinema.renderer.shadowMap.enabled = false
cinema.motionBlur = false
cinema.resize(innerWidth,innerHeight,1)
const hero = await createHero()
await sky.ready
const camera = new T.PerspectiveCamera(40,innerWidth/innerHeight,.08,6200)
const motion = new Motion(area)
const events = []
let energy = 100
const combat = new Combat(scene,motion,area,e=>{
  events.push(e.type)
  if(e.type==='energy') energy=T.MathUtils.clamp(energy+e.delta,0,100)
})
scene.add(hero.root)
const aim = new T.Vector3(0,0,-1)
const down = new T.Vector3()
const wrist = (side,out)=>hero.wrist(side,out)
const load = ['sentry','switchback','murmuration','tempest','doom'].map(kind=>combat.preload(kind))
await Promise.all(load)
window.draw = async (o={}) => {
  const {kind='doom', range=4, distance=6.4, pitch=.1, theta=.65, y=-.12, charge=.5,
    threat='hex', age=.41, t=3, weather='night', background='#253747', fov=39, view=0.34,
    behavior='charge', shield=1, ticks=0, strike=false, snare=false, surge=false,
    hp=0, showHero=true, action=null, phase=.4, level=5, fx=null, web=0, lock=true,
    x=0, z=0, cameraY=0, move=0, recharge=false} = o
  sky.set(weather,true)
  if(background) {
    scene.getObjectByName('High clouds').visible=false
    scene.background=new T.Color(background)
  } else {
    scene.getObjectByName('High clouds').visible=true
    scene.background=null
  }
  events.length=0
  energy=100
  combat.clear()
  const center=new T.Vector3(x,9,z)
  motion.teleport(center.clone().add(new T.Vector3(0,-1.05,range)),aim)
  const e=combat.spawn({id:kind,kind,position:center,level})
  if(hp)e.hp=hp
  hero.root.visible=showHero
  if(ticks>0){
    const dt=1/120
    for(let i=0;i<ticks;i++){
      const evade=(combat.state.warning?.seconds??5)<.176&&motion.evadeCooldown<=0
      motion.update(dt,{move:down,forward:aim,evade})
      combat.step(dt,{strike,snare,surge,aim,level,energy,alive:true})
      if(recharge)energy=100
      if(i%3===0 || i===ticks-1) {
        hero.update(3*dt,motion,combat.state.hero)
        combat.render(3*dt,wrist)
      }
    }
  } else {
    combat.step(.00833,{strike:false,snare:false,surge:false,aim,level,energy,alive:true})
    Object.assign(e,{elapsed:t,behavior,threat,age,charge,shield,web,visible:lock})
    e.aim.copy(combat.player)
    if(fx)combat.effect(fx,e.position,e.spec.color,1.07)
    for(let i=0;i<15;i++){
      hero.update(1/60,motion,{action,actionPhase:phase,aim})
      combat.render(1/60,wrist)
    }
  }
  const focus=e.position.clone().lerp(combat.player,view)
  focus.y += y + cameraY
  camera.fov=fov
  camera.updateProjectionMatrix()
  camera.position.set(Math.sin(theta)*Math.cos(pitch)*distance,Math.sin(pitch)*distance,Math.cos(theta)*Math.cos(pitch)*distance).add(focus)
  camera.lookAt(focus)
  cinema.reset()
  cinema.draw(scene,camera,1/60)
  return {draws:cinema.renderer.info.render.calls,tris:cinema.renderer.info.render.triangles,
    programs:cinema.renderer.info.programs?.length, relative:combat.player.clone().sub(e.position).toArray(),
    action:combat.state.hero.action,phase:Math.round(combat.state.hero.actionPhase*100),
    state:e.behavior, hp:e.hp, wrists:[-1,1].map(side=>wrist(side,new T.Vector3()).sub(e.position).toArray().map(v=>+v.toFixed(3))), events:events.slice(-8)}
}
document.body.dataset.ready='true'
