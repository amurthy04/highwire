/** Capture exact simulation frames and the original stereo mix when the host
 * cannot render in real time. Run under tools/play.mjs with inspect enabled. */
import {encoder} from './quality/encoder.mjs'
import {recipe} from './quality/route.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
export default async function record(page) {
 const count=+(process.env.FRAMES??240),fps=+(process.env.FPS??30),rate=44100
 const step=60/fps
 const jpeg=process.env.JPEG==='1'
 const startAt=Number(process.env.START_AT||0)
 if(!Number.isInteger(startAt)||startAt<0)throw Error('START_AT must be 60 Hz ticks')
 if(!Number.isInteger(step)||step<1)throw Error('Choose an integer divisor of 60')
 const audio=process.env.AUDIO!=='0', video=process.env.VIDEO!=='0'
 const buffered=process.env.MEMORY==='1'
 const prefix=process.env.PFX||'reel'
 if(buffered&&(!video||!audio||process.env.STREAM!=='1'||!/^[a-zA-Z0-9_-]+$/.test(prefix)))
   throw Error('Buffered recording needs STREAM=1, audio, video and a valid prefix')
 const dir='work/'+prefix
 mkdirSync(dir,{recursive:true})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error') errors.push(m.text().slice(0,240))})
 const weather=process.env.WEATHER, take=process.env.TAKE||'flight'
 const defaultKeys=take==='orbit'
    ? [[30,'Shift',1],[100,'g',1],[190,'g',0],[214,'Shift',0],[222,'t',1],[260,'t',0],[278,'Shift',1],[335,'Shift',0]]
    : [[30,'Shift',1],[304,'Shift',0],[304,'f',1],[304,'e',1],[304,'q',1]]
 const keys=process.env.ROUTE?recipe(process.env.ROUTE).keys:
   process.env.KEYS?JSON.parse(process.env.KEYS):defaultKeys
 if(weather)await page.evaluate(w=>{const g=window.highwire;g.settings.weather=w;g.sky.set(w,true)},weather)
 const destination=process.env.DESTINATION
 if(destination){
   console.log('DESTINATION',await page.evaluate(async({index,street,weather,free})=>{
     const g=window.highwire
     const {PICKS}=await import('/src/game/places.ts')
     if(free)g.patrol.free()
     if(index==='boss'){
       g.book.chapter=7;g.patrol.addXP(1380)
       await g.travel(g.patrol.choose(7),true)
     }else await g.travel({...PICKS[Number(index)],street})
     if(weather){g.settings.weather=weather;g.sky.set(weather,true)}
     return {name:index==='boss'?'Doom':PICKS[Number(index)].name,position:g.motion.pos.toArray(),near:g.world.street.nearby?.name}
   },{index:destination,street:process.env.STREET==='1',weather,free:process.env.PATROL!=='1'}))
 }
 if(process.env.HUD==='0')await page.evaluate(()=>{const g=window.highwire;if(g.hud.enabled)g.command('hud')})
 // Let an input-only route start before the recorded segment. Keep the
 // same keyboard event order and physics ticks when pre-rolling.
 const events=new Map()
 for(const [t,key,on] of keys){
   if(!Number.isInteger(t)||t<0)throw Error('Input time must be a 60 Hz tick')
   if(!events.has(t))events.set(t,[])
   events.get(t).push([key,on])
 }
 const press=async tick=>{
   for(const [key,on] of events.get(tick)||[]){
     if(on===2)await page.keyboard.press(key)
     else if(on)await page.keyboard.down(key)
     else await page.keyboard.up(key)
   }
 }
 for(let tick=0;tick<startAt;){
   await press(tick)
   let amount=1
   while(tick+amount<startAt&&!events.has(tick+amount)&&amount<24)amount++
   await page.evaluate(ticks=>{
     for(let i=0;i<ticks;i++)window.highwire.tick(1/60,false)
   },amount)
   tick+=amount
 }
 const start=Date.now()
 const state=await page.evaluate(async({audio,rate,count,fps})=>{
   const g=window.highwire, snd=g.sound
   snd.unlock=async()=>{}
   if(audio){
     const {Mixer}=await import('/src/audio/mixer.ts')
     const {SceneAudio}=await import('/src/audio/scene.ts')
     const ctx=new OfflineAudioContext(2,Math.ceil((count/fps+.05)*rate),rate)
     const mixer=new Mixer(ctx,snd.settings)
     const {actionBank}=await import('/src/audio/actionBank.ts')
     const {worldBank}=await import('/src/audio/worldBank.ts')
     const {musicBank}=await import('/src/audio/musicBank.ts')
     await Promise.all(Object.entries({action:actionBank,world:worldBank,music:musicBank}).map(async([k,map])=>{
       const buffer=await (await fetch('/audio/'+k+'.mp3')).arrayBuffer()
       const data=await ctx.decodeAudioData(buffer)
       mixer.add(map,data)
     }))
     snd.mixer=mixer;snd.scene=new SceneAudio(mixer,snd.play)
     window.simCtx=ctx
     g.updateAudio(1/60,false)
   }
   g.film.reset()
   const probes=g.world.city.probes
   return {audio:!!snd.mixer,region:probes?.region,grid:probes?.uniforms?.uTransport?.value?.image?.width,
     energy:probes?.uniforms?.uGIWeight?.value,lighting:probes?.state,
     preset:g.preset,quality:g.film.quality,heroTriangles:g.hero.mesh.geometry.drawRange.count/3,motionSources:g.film.actors?.sources.size,volume:g.film.column?.width,canvas:[g.canvas.width,g.canvas.height]}
 },{audio,rate,count,fps})
 console.log('RECORDING',JSON.stringify(state))
 const frames=[]
 const track=video&&process.env.STREAM==='1'?encoder(dir,fps,jpeg,buffered):null
 const sample=Math.max(1,Number(process.env.SAMPLE??fps))
 try{
 for(let i=0;i<count;i++){
   for(let j=0;j<step;){
     const tick=startAt+i*step+j
     if(events.has(tick))await press(tick)
     let n=1
     while(j+n<step&&!events.has(tick+n))n++
     await page.evaluate(async({begin,n,audio})=>{
       for(let k=0;k<n;k++){
         window.highwire.tick(1/60,false)
         if(audio){
           const ctx=window.simCtx
           const boundary=ctx.suspend((begin+k+1)/60)
           if(!window.mixdown)window.mixdown=ctx.startRendering()
           else await ctx.resume()
           await boundary
         }
       }
     },{begin:i*step+j,n,audio})
     j+=n
   }
   const meta=await page.evaluate(async({i,step,video})=>{
     const g=window.highwire
     if(video)g.draw(step/60)
     return [i,g.motion.mode,...g.motion.pos.toArray().map(v=>Number(v.toFixed(3))),g.book.chapter,g.book.defeats,g.patrol.health,g.motion.anchors.length,+g.motion.vel.length().toFixed(2),+(g.hero.clock.curl??0).toFixed(2),g.chase.lens.position.toArray().map(v=>+v.toFixed(2)),g.world.street.nearby?.name,g.companion?.name,g.social?.action,g.motion.trickName,g.motion.trickChain,g.motion.anchors.map(a=>[a.buildingId,...a.point.toArray().map(v=>+v.toFixed(2)),+a.age.toFixed(2),+a.length.toFixed(2),+a.tension.toFixed(2)]),g.motion.vel.toArray().map(v=>+v.toFixed(2)),g.motion.forward.toArray().map(v=>+v.toFixed(2)),g.motion.pointTarget?[g.motion.pointTarget.kind,...g.motion.pointTarget.pos.toArray().map(v=>+v.toFixed(1)),g.motion.pointPrimed,g.motion.pointWindow,g.motion.pointPerfect]:null,g.motion.canSwing,+g.motion.phase.toFixed(3),+g.motion.reelSpeed.toFixed(1)]
   },{i,step,video,audio})
   frames.push(meta)
   if(video){
     const path=dir+'/frame-'+String(i).padStart(4,'0')+(jpeg?'.jpg':'.png')
     const save=!track||!(i%sample)||i===count-1
     const bytes=await page.screenshot({path:save?path:undefined,timeout:120000,...(jpeg?{type:'jpeg',quality:98}:{})})
     if(track)await track.write(bytes)
   }
   if(i%12===0||i+1===count)console.log('FRAME',JSON.stringify(meta),((Date.now()-start)/1000).toFixed(1)+'s')
   if(errors.length)throw Error(JSON.stringify(errors.slice(0,3)))
 }
 await track?.finish()
 }finally{
   track?.abort()
 }
 if(audio){
   const b64=await page.evaluate(async()=>{
     await window.simCtx.resume()
     const result=await window.mixdown
     const a=result.getChannelData(0),b=result.getChannelData(1)
     const pcm=new Int16Array(a.length*2)
     const sample=x=>Math.min(32767,Math.max(-32768,Math.round(32767*x)))
     for(let i=0;i<a.length;++i){pcm[i*2]=sample(a[i]);pcm[i*2+1]=sample(b[i])}
     const raw=new Uint8Array(pcm.buffer)
     let str=''
     for(let i=0;i<raw.length;i+=16384)str+=String.fromCharCode(...raw.subarray(i,i+16384))
     return btoa(str)
   })
   const pcm=Buffer.from(b64,'base64')
   if(buffered)await track.mux(pcm.subarray(0,4*Math.round(count*rate/fps)),'artifacts/'+prefix+'.mp4')
   else writeFileSync(dir+'/mix.pcm',pcm)
 }
 writeFileSync(dir+'/timeline.json',JSON.stringify({state,count,fps,rate,weather,take,keys,frames,startAt,destination},null,2))
 console.log('REPLAY COMPLETE',count,frames.at(-1))
}
