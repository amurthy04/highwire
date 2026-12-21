import { chromium } from 'playwright'
import { mkdirSync,writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const {PORT='5176',OUT='work/bench',Q='high',W='1920',H='1080',N='150',RUN='tour',SCENES=''}=process.env
const out=resolve(OUT)
mkdirSync(out,{recursive:true})
const server=PORT==='0'?await (await import('vite')).createServer({cacheDir:'work/qa-vite',server:{host:'127.0.0.1',port:5198,watch:null,hmr:false}}):null
if(server)await server.listen()
const base=server?server.resolvedUrls.local[0]:'http://127.0.0.1:'+PORT+'/'
const browser=await chromium.launch({executablePath:process.env.CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--enable-gpu','--enable-webgl','--ignore-gpu-blocklist','--enable-precise-memory-info','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
const p=await browser.newPage({viewport:{width:+W,height:+H},deviceScaleFactor:1})
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
p.on('console',m=>{if(m.type()==='error'||m.type()==='warning'&&!/readpixels|slow gpu/i.test(m.text())){console.log(m.type(),m.text().slice(0,700));if(m.type()==='error')errors.push(m.text().slice(0,400))}})
p.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url().slice(0,128))})
const log=(name,data)=>{console.log(name,JSON.stringify(data).slice(0,760));writeFileSync(out+'/'+name+'.json',JSON.stringify(data,null,2))}
try{
const begin=Date.now()
await p.goto(base+'?inspect=1&quality='+Q,{waitUntil:'domcontentloaded'})
await p.waitForFunction(()=>window.highwire?.ready&&!window.highwire.busy||!document.querySelector('#retry')?.hidden,null,{timeout:100000})
if(!await p.evaluate(()=>window.highwire?.ready))throw Error(await p.locator('#load-status').innerText())
const loadMS=Date.now()-begin
log('environment',await p.evaluate(loadMS=>{
 const g=window.highwire,gl=g.film.renderer.getContext(),gpu=gl.getExtension('WEBGL_debug_renderer_info')
 window.benchFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
 return {loadMS,device:gpu?gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL):'unknown',res:[gl.drawingBufferWidth,gl.drawingBufferHeight],q:g.quality,webgl:gl.getParameter(gl.VERSION),timer:!!gl.getExtension('EXT_disjoint_timer_query_webgl2'),maxTextures:gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),memory:performance.memory?.usedJSHeapSize,ua:navigator.userAgent}
},loadMS))
const settle=async()=>p.evaluate(async()=>{
 const g=window.highwire
 for(let i=0;i<70;i++){
   await window.benchFrame()
   g.tick(1/60,i<2||i%5===0)
   if(i>=12&&g.world.pending===0)break
 }
 for(let j=0;j<9;j++){await window.benchFrame();g.tick(1/60)}
})
const shot=async(name)=>{
 const info=await p.evaluate(()=>{
  const g=window.highwire,r=g.film.renderer
  return {pos:g.motion.pos.toArray(),camera:g.chase.lens.position.toArray(),draws:r.info.render.calls,triangles:r.info.render.triangles,activeGeometries:r.info.memory.geometries,textures:r.info.memory.textures,pending:g.world.pending,warnings:g.world.warnings,mode:g.motion.mode,weather:g.sky.weather,heap:performance.memory?.usedJSHeapSize,gi:g.world.city.materials?.probes?.state}
 })
 await p.screenshot({path:out+'/'+name+'.png',timeout:60000})
 log(name,info)
}
await p.evaluate(()=>{const g=window.highwire;g.settings.weather='afternoon';g.sky.set('afternoon',true)})
await settle()
await shot('rooftop')
if(RUN==='tour'){
 const points=[['street',-73.9826,40.7504],['night',-73.9826,40.7504],['rain',-73.9826,40.7504],['princeton',0],['cornell',1],['columbia',2],['nyu',3],['residential',-74.2158,40.8138],['rural',-74.4439,42.1708]]
 for(const [name,a,b] of points){
  if(SCENES&&!SCENES.split(',').includes(name))continue
  const t=Date.now()
  await p.evaluate(async({name,a,b})=>{
   const g=window.highwire,{CAMPUS}=await import('/src/game/places.ts'),{project}=await import('/src/geo/types.ts')
   const w=name==='night'?'night':name==='rain'?'rain':'afternoon'
   g.settings.weather=w
   const base=b?{...project(a,b),name,area:name}:CAMPUS[a]
   // Pick the nearest mapped and traversable street segment. Face along it.
   await g.travel({...base,street:true})
   if(g.busy)throw Error('Travel failed '+name)
   let best=Infinity,candidate
   for(const tile of g.world.detailTiles())for(const road of tile.roads){
    if(road.tunnel||road.bridge||['motorway','service','rail','trunk'].includes(road.kind)) continue
    const v=road.points
    for(let i=2;i<v.length;i+=2){
     let dx=v[i]-v[i-2],dz=v[i+1]-v[i-1],len=Math.hypot(dx,dz)
     if(len<5)continue
     dx/=len;dz/=len
     const f=Math.max(1,Math.min(len-1,(base.x-v[i-2])*dx+(base.z-v[i-1])*dz))
     const x=v[i-2]+dx*f,z=v[i-1]+dz*f
     const d=Math.hypot(base.x-x,base.z-z)+(road.kind==='trail'?18:0)
     if(d>=best)continue
     const sign=(base.x-x)*dx+(base.z-z)*dz>0?1:-1
     candidate={...base,x,z,dx:dx*sign,dz:dz*sign,street:true};best=d
    }
   }
   if(candidate)await g.travel(candidate)
   if(g.busy)throw Error('Street travel failed '+name)
  },{name,a,b})
  await settle();await shot(name);console.log('travel and settle ms',Date.now()-t)
 }
}else if(RUN!=='still'){
 const fn=(await import('./'+RUN+'.mjs')).default
 await fn({p,out,log,shot,N:+N,settle})
}
if(errors.length)throw Error(JSON.stringify(errors.slice(0,4)))
}finally{log('errors',errors);await browser.close();await server?.close()}
