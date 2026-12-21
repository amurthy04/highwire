/** Measure the actual projected motion field before the temporal resolve.
 * A pan of a frozen world gives a known pixel shift independent of eye depth.
 * Render pedestrian and vehicle batches independently, then advance live time. */
import assert from 'node:assert/strict'
export default async function streetFlow(page,shot){
 const key=process.env.PFX||'transit'
 const lines=await page.evaluate(async()=>{
   const {PICKS}=await import('/src/game/places.ts')
   const g=window.highwire
   g.patrol.free()
   await g.travel({...PICKS[2],street:true})
   if(g.hud.enabled)g.command('hud')
   for(let i=0;i<6;i++)g.tick(1/60,false)
   const f=g.film,a=f.actors,r=f.renderer,c=g.chase.lens,t=a.target
   if(!a)throw Error('Run this test with Q=cinematic')
   const w=f.w,h=f.h
   const full=a.sources
   const sort=s=>s.object.name==='Pedestrian motion'?'walk':s.keys?'drive':'other'
   const half=new Float32Array(65536)
   for(let v=0;v<65536;v++){
     const e=(v>>10)&31
     half[v]=e===31?NaN:(v&32768?-1:1)*((e===0?0:1)+(v&1023)/1024)*2**(Math.max(e,1)-15)
   }
   const raw=new Uint16Array(w*h*4)
   const report=[]
   function field(cut,phase){
     a.capture(r,c,w,h,cut,true)
     const out={phase,live:a.uniforms.flowLive.value,invalid:0,count:0,mean:0,peak:0,error:0}
     if(!out.live)return out
     r.readRenderTargetPixels(t,0,0,w,h,raw)
     for(let i=0;i<raw.length;i+=4){
       if(!raw[i+3])continue
       const dx=half[raw[i]]*w,dy=half[raw[i+1]]*h
       if(!Number.isFinite(dx+dy+half[raw[i+2]]+half[raw[i+3]])||half[raw[i+2]]<=0||half[raw[i+3]]<=0){
         out.invalid++;continue
       }
       out.count++
       const length=Math.hypot(dx,dy)
       out.peak=Math.max(out.peak,length)
       out.mean+=length
       if(phase==='pan')out.error=Math.max(out.error,Math.hypot(dx-3.25,dy+2.15))
     }
     out.mean/=Math.max(1,out.count)
     return out
   }
   const original=c.projectionMatrix.clone()
   for(const category of ['walk','drive']){
     for(const s of full)s.object.visible=false
     a.sources=new Set([...full].filter(s=>sort(s)===category))
     g.scene.updateMatrixWorld(true)
     c.updateMatrixWorld(true)
     const cut=field(true,'cut')
     const staticFrame=field(false,'static')
     c.projectionMatrix.elements[8]+=6.5/w
     c.projectionMatrix.elements[9]-=4.3/h
     const pan=field(false,'pan')
     c.projectionMatrix.copy(original)
     const pos=c.position.clone(),q=c.quaternion.clone()
     field(true,'return')
     for(let i=0;i<12;i++)g.tick(1/60,false)
     g.scene.updateMatrixWorld(true)
     c.position.copy(pos);c.quaternion.copy(q);c.updateMatrixWorld(true)
     c.projectionMatrix.copy(original)
     const moved=field(false,'movement')
     report.push({category,sources:a.sources.size,cut:cut.live,staticFrame,pan,moved})
   }
   a.sources=full
   f.reset();g.draw(1/60)
   return report
 })
 await shot(key+'-street')
 for(const state of lines)console.log('VECTORS',JSON.stringify(state))
 for(const s of lines){
   assert.equal(s.cut,0)
   assert.ok(s.sources>0)
   for(const field of [s.staticFrame,s.pan,s.moved]){
     assert.equal(field.live,1)
     assert.ok(field.count>80,s.category+' '+field.phase+' should have enough samples')
     assert.equal(field.invalid,0)
   }
   assert.ok(s.staticFrame.peak<.12,s.category+' jitter on a motionless surface')
   assert.ok(s.pan.error<.19,s.category+' previous projection error')
   assert.ok(s.moved.peak>s.staticFrame.peak+.5,s.category+' should move in a fixed view')
 }
}
