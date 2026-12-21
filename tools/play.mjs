import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
const path='work/captures'
mkdirSync(path,{recursive:true})
const {W=1440,H=810,Q='high',URL:baseUrl='http://127.0.0.1:3312',MODE='desktop',F=1}=process.env
const mesa=process.env.GL==='mesa'
const headlessGL=mesa?['--use-angle=gl-egl','--ozone-platform=headless']:['--enable-unsafe-swiftshader','--use-angle=swiftshader']
const env=mesa?{...process.env,EGL_PLATFORM:'surfaceless',MESA_LOADER_DRIVER_OVERRIDE:'llvmpipe',LIBGL_ALWAYS_SOFTWARE:'1',
   LP_NUM_THREADS:process.env.LP_NUM_THREADS||'3',MESA_SHADER_CACHE_DIR:process.cwd()+'/work/mesa'}:process.env
const b=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,env,args:['--no-sandbox','--disable-dev-shm-usage','--ignore-gpu-blocklist','--use-gl=angle','--enable-webgl',...headlessGL]})
const p=await b.newPage({viewport:{width:+W,height:+H},isMobile:MODE==='mobile',hasTouch:MODE==='mobile'})
const faults=[]
p.on('pageerror',e=>{faults.push(e.message); console.error('error',e.stack)})
p.on('console',m=>{if(m.type()==='error'&&/WebGLProgram|shader error|GL_INVALID_|Could not start game/i.test(m.text()))faults.push(m.text().slice(0,660))})
const validate=()=>{if(faults.length)throw Error('Page or shader failure: '+faults[0])}
p.on('console',m=>{if(!['debug'].includes(m.type()))console.log(m.type(),m.text().slice(0,1600))})
p.on('requestfailed',r=>{if(r.url().startsWith(baseUrl))console.warn('Failed request',r.url().slice(baseUrl.length,baseUrl.length+150),r.failure()?.errorText)})
p.on('response',r=>{
 if(r.status()>=400)console.warn('HTTP',r.status(),r.url().slice(0,120))
 if(r.status()>=500&&r.request().resourceType()==='script'){
   faults.push('Module '+r.status()+' '+r.url().slice(0,200))
   void p.evaluate(()=>window.captureError=true).catch(()=>{})
 }
})
await p.route('**/@vite/client',r=>r.fulfill({status:200,contentType:'application/javascript',body:'export const createHotContext=()=>({}), updateStyle=(id,css)=>{let el=document.createElement("style"); el.textContent=css;document.head.appendChild(el)},removeStyle=()=>{}'}))
const shot=async(name,count=0)=>{
 const t=Date.now()
 const summary=await p.evaluate(k=>{
   const g=window.highwire
   if(!g)return {}
   for(let i=0;i<k;i++)g.tick(1/60,true)
   return {pos:g.motion.pos.toArray().map(Math.round),mode:g.motion.mode,camera:g.chase.lens.position.toArray().map(v=>v.toFixed(2)),triangles:g.film.renderer.info.render.triangles,lighting:g.world.city.probes.state,grid:g.world.city.probes.uniforms.uTransport.value.image.width,draws:g.film.renderer.info.render.calls,pending:g.world.pending,hp:g.patrol.health,mission:g.book.chapter}
 },count)
 await p.screenshot({path:path+'/'+name+'.png',timeout:240000})
 console.log(name,Date.now()-t,summary)
}
try {
 const start=Date.now()
 await p.goto(baseUrl+'/?inspect=1&quality='+Q,{waitUntil:'domcontentloaded',timeout:230000})
 await p.waitForFunction(()=>window.captureError||window.highwire?.ready&&!window.highwire.busy||!document.querySelector('#retry')?.hidden,null,{timeout:290000})
 validate()
 console.log('ready ms',Date.now()-start,await p.evaluate(()=>document.querySelector('#load-status')?.textContent))
 if(!await p.evaluate(()=>!!window.highwire?.ready)){await shot('failed');throw Error('launch')}
 if(process.argv[2]){
  await (await import(new URL('../'+process.argv[2],import.meta.url))).default(p,shot)
 }else{
  await shot(process.env.OUT||'first',+F-1)
 }
 validate()
}finally {await b.close()}
