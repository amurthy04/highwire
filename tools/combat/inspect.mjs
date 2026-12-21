import {chromium} from 'playwright'
import {mkdirSync} from 'node:fs'
const {W=1024,H=680,PFX='study',LIGHT='night,afternoon',F=4,A=0,LEVEL=.615,ZOOM=.85,URL='http://127.0.0.1:3312'}=process.env
const b=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--use-gl=angle','--use-angle=swiftshader','--enable-webgl']})
try{
const p=await b.newPage({viewport:{width:+W,height:+H}})
p.on('pageerror',e=>console.error(e.message))
p.on('console',m=>{if(m.type()==='error')console.log('ER',m.text().slice(0,1200))})
await p.route('**/@vite/client',r=>r.fulfill({status:200,contentType:'application/javascript',body:'export const createHotContext=()=>({}), updateStyle=()=>{},removeStyle=()=>{}'}))
await p.goto(URL+'/work/model-screen.html')
console.log('model info',await p.evaluate(async ({a,h,d})=>{
 const T=await import('/node_modules/three/build/three.module.js')
 const {Cinema}=await import('/src/engine/cinema.ts')
 const {Sky}=await import('/src/engine/sky.ts')
 const {Rig,RigLibrary,BUILDERS}=await import('/src/combat/rigs/index.ts')
 const {Fighter}=await import('/src/combat/actors.ts')
 const w=innerWidth,y=innerHeight
 const scene=new T.Scene(),film=new Cinema(document.querySelector('canvas'),'high')
 film.resize(w,y)
 const camera=new T.PerspectiveCamera(32,w/y,.04,3000)
 const sky=new Sky(scene,'high')
 const lib=new RigLibrary()
 await lib.preload('doom')
 const pt=new T.Vector3(0.,1.9,0.)
 const enemy=new Fighter({kind:'doom',position:pt,id:'royal'},pt)
 enemy.elapsed=4.3;enemy.shield=0
 const rig=new Rig(lib,enemy)
 BUILDERS.doom(rig)
 scene.add(rig.root)
 for(let i=0;i<45;i++)rig.update(1/60)
 camera.position.set(Math.sin(a)*d,h+pt.y-.055,Math.cos(a)*d)
 camera.lookAt(0,pt.y+h,.109)
 camera.updateMatrixWorld(true)
 await sky.ready
 window.testRig={scene,sky,pt,film,camera}
 return [lib.parts.get('doom/Mask').index.count/3,lib.parts.get('doom/Hood').index.count/3]
},{a:+A,h:+LEVEL,d:+ZOOM}))
mkdirSync('work/studies',{recursive:true})
for(const weather of LIGHT.split(',')){
 await p.evaluate(async([weather,f])=>{
  const {sky,film,pt,camera,scene}=window.testRig
  sky.darken=weather==='night'?1:0
  sky.set(weather==='night'?'afternoon':weather,true);sky.update(.016,pt,camera)
  film.reset();film.motionBlur=false
  for(let i=0;i<f;i++)film.draw(scene,camera,1/60)
 },[weather,+F])
 await p.screenshot({path:'work/studies/'+PFX+'-'+weather+'.png',timeout:120000})
 console.log(weather,'done')
}
}finally{await b.close()}
