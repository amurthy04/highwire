import assert from 'node:assert/strict'
import {approach} from './photo-study.mjs'
export default async function checkFlow(p,shot) {
 const name=process.env.PFX||'actor'
 await approach(p)
 await p.keyboard.down('Shift')
 const output=[]
 for(const n of [0,0,1,6,2,4]){
   const state=await p.evaluate(async([n,cut])=>{
     const g=window.highwire,f=g.film,a=f.actors
     if(cut){
       // Isolate the player's velocity from foreground traffic.
       if(a)for(const s of [...a.sources])if(s.object.name!=='Suit motion'){
         a.sources.delete(s)
         s.object.visible=false
       }
       f.reset()
     }
     const camera=g.chase.lens
     const position=camera.position.clone(),rotation=camera.quaternion.clone()
     for(let j=0;j<n;j++)g.tick(1/60,false)
     if(n===4){
       // Lock the lens to isolate the character's displacement from the
       // tracking camera, which otherwise keeps the pelvis centred.
       camera.position.copy(position);camera.quaternion.copy(rotation)
       camera.updateMatrixWorld(true)
     }
     g.draw(1/60)
     if(!a)return {active:-1}
     const t=a.target,r=f.renderer
     const report={active:a.uniforms.flowLive.value,sources:a.sources.size,mode:g.motion.mode,
       pixels:0,invalid:0,peak:0,mean:0,view:[t.width,t.height],draws:r.info.render.calls}
     if(!report.active)return report
     const values=new Uint16Array(t.width*t.height*4)
     r.readRenderTargetPixels(t,0,0,t.width,t.height,values)
     const half=v=>{
       const e=(v>>10)&31
       return (v&32768?-1:1)*((e===0?0:1)+(v&1023)/1024)*2**(Math.max(e,1)-15)
     }
     for(let i=0;i<values.length;i+=4) {
       if((values[i]&31744)===31744||(values[i+1]&31744)===31744||
        (values[i+2]&31744)===31744||(values[i+3]&31744)===31744)report.invalid++
       if(!values[i+3]||values[i+2]===0)continue
       const len=Math.hypot(half(values[i])*t.width,half(values[i+1])*t.height)
       report.peak=Math.max(len,report.peak)
       report.mean+=len;report.pixels++
     }
     report.mean/=Math.max(1,report.pixels)
     return report
   },[n,output.length===0])
   console.log('VECTORS',n,JSON.stringify(state))
   output.push(state)
 }
 await shot(name+'-motion')
 await p.keyboard.up('Shift')
 assert.equal(output[0].active,0)
 assert.ok(output.slice(1).every(x=>x.active===1&&x.pixels>340&&x.invalid===0))
 assert.ok(output[1].peak<1.9,'frozen subject should only move by the sample jitter')
 assert.ok(output[5].mean>output[1].mean+1,'subject must move through a stationary view')
 assert.ok(output[3].peak>output[3].mean*1.5&&output[3].peak>output[1].peak+1,'limb velocities should vary across a tracked gesture')
 const reset=await p.evaluate(()=>{
   const g=window.highwire,f=g.film
   f.reset();g.draw(1/60)
   return f.actors.uniforms.flowLive.value
 })
 assert.equal(reset,0)
}
