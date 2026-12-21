import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
export default async function check(page,shot){
 const errors=[],result=[]
 page.on('pageerror',e=>errors.push(e.stack))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,700))})
 const name=process.env.PFX||'light'
 const n=+(process.env.SAMPLES||4)
 const choices=process.env.VIEWS?JSON.parse(process.env.VIEWS):[[-1,'afternoon'],[-1,'sunset'],[2,'rain'],[24,'afternoon'],[10,'afternoon'],[11,'night'],[9,'sunset']]
 for(const [location,weather] of choices){
   const start=Date.now()
   const obs=await page.evaluate(async({location,weather,n})=>{
     const g=window.highwire,{PICKS}=await import('/src/game/places.ts')
     const DataUtils=null
     if(location>=0){
       g.patrol.free()
       await g.travel({...PICKS[location],street:true})
     }
     g.sky.set(weather,true)
     g.settings.weather=weather
     g.film.reset()
     const r=g.film.renderer
     const gl=r.getContext(),driver=gl.getExtension('WEBGL_debug_renderer_info')
     for(let i=0;i<n;i++)g.tick(1/60,true)
     const decode=val=>!val?0:((val&0x8000)?-1:1)*(1+(val&1023)/1024)*2**(((val>>10)&31)-15)
     let stats
     if(g.film.previousLight){
       const data=new Uint16Array(4)
       r.readRenderTargetPixels(g.film.previousLight,0,0,1,1,data)
       stats=Array.from(data).map(v=>+decode(v).toFixed(5))
     }
     return {location,weather,mode:g.motion.mode,renderer:driver?gl.getParameter(driver.UNMASKED_RENDERER_WEBGL):null,
       stats,gl:gl.getError(),quality:g.preset,focus:g.film.focusDistance,iris:g.film.aperture,shutter:g.film.resolve.uniforms.shutter.value,
       vol:g.film.column?.width,tri:r.info.render.triangles,draw:r.info.render.calls,actor:g.motion.pos.toArray()}
   },{location,weather,n})
   obs.duration=(Date.now()-start)*.001
   console.log('OPTICS',JSON.stringify(obs))
   result.push(obs)
   await shot(name+'-'+(location===-1?'roof':location)+'-'+weather)
   await writeFile('work/'+name+'.json',JSON.stringify({result,errors},null,2))
   assert.deepEqual(errors,[])
   assert.equal(obs.gl,0)
   if(obs.quality==='cinematic'){
     assert.ok(obs.focus>0&&obs.iris>0)
     assert.ok(obs.stats?.[0]>=-.32&&obs.stats?.[0]<.65)
     assert.ok(obs.stats?.[1]<.55&&obs.stats[1]>=-6.28&&Math.abs(obs.stats[1])>.001)
   }
 }
}
