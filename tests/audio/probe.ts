import { PerspectiveCamera, Vector3 } from 'three'
import { GameAudio } from '../../src/audio'
import type { SoundFrame } from '../../src/audio'
import { Motion } from '../../src/motion'
import { avenue, north, still } from '../motion/fixtures'
import type { CombatState, Enemy } from '../../src/combat/types'

type ProbeMixer={
  ctx:AudioContext
  master:GainNode
  sources:Map<string,{data:AudioBuffer}>
  loops:Map<string,{source:AudioBufferSourceNode}>
  active:Set<unknown>
  limiter:DynamicsCompressorNode
}
type Report={
  pcm:string
  rate:number
  cues:number
  loops:string[]
  error?:string
  decodedIn:number
  events:string[]
  compression:number
  voices:number
  muted:number
  disposed:boolean
  memoryMiB:number
}
declare global {interface Window {report?:Report;fault?:string}}

const params=new URLSearchParams(location.search)
const quick=params.has('quick')
const sound=new GameAudio()
const camera=new PerspectiveCamera()
const events:string[]=[]
const world=avenue()
const motion=new Motion(world,e=>{
  events.push(e.type)
  sound.motion(e)
})
motion.level=3
motion.teleport(new Vector3(),north)
const frame:SoundFrame={motion,camera,world,ground:0,water:false,urban:1}
sound.update(0,frame)
const mix=()=> (sound as unknown as {mixer:ProbeMixer}).mixer

async function recorder(m:ProbeMixer) {
  const source=[
    'class Recorder extends AudioWorkletProcessor {',
    '  constructor() { super(); this.k=0; this.block=new Int16Array(8192); }',
    '  process(inputs){',
    '    const l=inputs[0][0],r=inputs[0][1]||l;',
    '    if(!l)return true;',
    '    for(let i=0;i<l.length;i++){',
    '      this.block[this.k++]=Math.round(32767*Math.min(1,Math.max(-1,l[i])));',
    '      this.block[this.k++]=Math.round(32767*Math.min(1,Math.max(-1,r[i])));',
    '      if(this.k===this.block.length) {',
    '        this.port.postMessage(this.block,[this.block.buffer]);',
    '        this.k=0;this.block=new Int16Array(8192);',
    '      }',
    '    }return true;',
    '  }',
    '}',
    'registerProcessor("recorder",Recorder)',
  ].join('\n')
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
  await m.ctx.audioWorklet.addModule(url)
  URL.revokeObjectURL(url)
  const tap=new AudioWorkletNode(m.ctx,'recorder')
  const chunks:string[]=[]
  tap.port.onmessage=e=>chunks.push(String.fromCharCode(...new Uint8Array(e.data.buffer)))
  m.master.connect(tap).connect(m.ctx.destination)
  return ()=>{tap.disconnect();return btoa(chunks.join(''))}
}

async function run() {
  await sound.unlock()
  const m=mix()
  const finish=await recorder(m)
  const start=m.ctx.currentTime
  await sound.unlock()
  if(m!==mix())throw new Error('Audio context duplicated')
  let decodedIn=-1,compression=0,voices=0
  const end=quick?4.7:33.2
  const enemy={kind:'doom',position:new Vector3(),threat:'hex'} as Enemy
  const dt=1/120
  let t=0
  let step=0
  const sample=()=>{
    const test=(time:number)=>step===Math.round(time/dt)
    const move=t>=0.85&&t<4.7 ? north : still
    if(test(0.06))sound.ui('start')
    if(test(0.86))sound.street({kind:'pass',x:5,z:-15,y:0.83,vz:9,voice:0.67,energy:0.9})
    if(test(2.44))sound.street({kind:'honk',x:-9,z:-22,y:0.83,voice:0.22,energy:0.83})
    if(test(3.65))sound.street({kind:'wave',x:4,z:-25,y:1.67,voice:0.61,energy:0.86})
    if(test(15.6))frame.water=true
    if(test(17.1)) {
      frame.water=false
      frame.storm=0.88
      motion.teleport(new Vector3(0,12,0),north)
    }
    if(test(18.1))sound.thunder(-0.41,0.96)
    if(test(19.4)) {
      frame.combat={active:true,hero:{action:null}} as CombatState
      enemy.position.copy(motion.pos).add(new Vector3(6,2,-7))
      sound.combat({type:'engage',enemy})
    }
    if(test(20))sound.combat({type:'charge',enemy})
    if(frame.combat) {
      frame.combat.warning=t>=20.1&&t<=21.4 ? {seconds:21.4-t,enemy,threat:'hex'} : null
      if(t>=21.7&&t<=22.45)enemy.position.lerp(new Vector3(0.2,1.5,-2),0.17)
    }
    if(test(20.97))sound.combat({type:'fire',enemy})
    if(test(21.32))sound.combat({type:'perfect'})
    if(test(21.76))sound.combat({type:'snare'})
    if(test(21.93))sound.combat({type:'break',enemy})
    if(test(22.44)||test(22.88)||test(23.21)||test(23.54))sound.combat({type:'swing'})
    if(test(22.61)||test(23.01)||test(23.36)||test(23.78))sound.combat({type:'hit',enemy,amount:19,heavy:t>23.6,combo:3})
    if(test(24.36))sound.combat({type:'damage',amount:19,enemy})
    if(test(25.12))sound.combat({type:'surge'})
    if(test(25.68)) {
      frame.storm=0
      enemy.behavior='finisher'
      sound.combat({type:'finisher',enemy})
    }
    if(frame.combat && t>=25.68 && t<27.58)frame.combat.finisher={phase:(t-25.68)/1.9,enemy}
    if(test(26.9))sound.combat({type:'hit',amount:1,enemy,combo:7,heavy:true})
    if(test(27.58)) {
      frame.combat=null
      sound.combat({type:'defeat',enemy,xp:100})
    }
    if(test(28.06))sound.ui('victory')
    if(test(31.15)) {frame.paused=true;sound.ui('open')}
    if(test(end-0.74))sound.set({muted:true})
    motion.update(dt,{move,forward:north,
      swing:t>=4.31&&t<12.38,
      trick:test(9.58),boost:t>=12.68&&t<13.61,
      glide:(t>=5.1&&t<5.78&&motion.anchors.length===1)||(t>=14.71&&t<17.1),
      dive:t>=17.12&&t<18.1,evade:test(21.29),
    })
    sound.update(dt,frame)
    t=++step*dt
  }
  await new Promise<void>((resolve,reject)=>{
    const tick=()=>{
      try {
        const elapsed=m.ctx.currentTime-start
        while(t+dt<=elapsed)sample()
        if(decodedIn<0 && m.sources.size===86)decodedIn=elapsed
        compression=Math.min(compression,m.limiter.reduction)
        voices=Math.max(voices,m.active.size)
        if(elapsed>=end)resolve()
        else requestAnimationFrame(tick)
      } catch(e) { reject(e) }
    }
    tick()
  })
  const buffers=[...new Set([...m.sources.values()].map(s=>s.data))]
  const memoryMiB=buffers.reduce((s,b)=>s+b.numberOfChannels*b.length*4,0)/1048576
  const muted=m.master.gain.value
  const pcm=finish()
  const rate=m.ctx.sampleRate
  const cues=m.sources.size
  const loops=Array.from(m.loops.keys())
  sound.dispose()
  sound.dispose()
  await sound.unlock()
  const disposed=m.ctx.state==='closed'&&m.active.size===0
  window.report={pcm,rate,cues,loops,events,compression,voices,muted,disposed,decodedIn,memoryMiB}
}

const button=document.querySelector('button')!
button.onclick=()=>void run().catch(e=>{window.fault=String(e?.stack??e)})
button.disabled=false
