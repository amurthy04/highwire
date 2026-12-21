import {createServer} from 'vite'
import {chromium} from 'playwright'
import {mkdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
const root = resolve('.')
const tag = process.argv[2] || 'test'
const query = process.argv[3] || ''
const server = await createServer({
  root,configFile:false,cacheDir:'work/street/vite',
  plugins:[{
    name:'qa-street-imports',
    resolveId(id,importer){
      if(id==='../bridges' && importer?.includes('/street/bridge.ts')&&!existsSync('src/bridges.ts')) return '\0qa-bridge'
    },
    load(id){if(id==='\0qa-bridge') return 'export function mainBridge(){return 0}'}
  }],
  server:{host:'127.0.0.1',port:4296,strictPort:true,hmr:false,watch:null},
  logLevel:'error',
})
await server.listen()
const browser = await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,
  args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling']})
try {
const page=await browser.newPage({viewport:{width:Number(process.env.W || 1152),height:Number(process.env.H || 688)}})
let failed=false
page.on('response',r=>{if(!r.ok()) console.log(r.status(),r.url())})
page.on('requestfailed',r=>console.log(r.url(),r.failure()))
page.on('pageerror',e=>{console.error('PAGE ERROR', e);failed=true})
page.on('console',m=>{if(true)console.log(m.type(),m.text())})
await page.goto('http://127.0.0.1:4296/tools/street/qa/'+(query.includes('cast')?'cast':query.includes('motors')?'motors':'index')+'.html?'+query)
await page.waitForFunction(()=>window.ready,undefined,{timeout:30000})
console.log('Scene ready')
await page.evaluate(async()=>{ await document.fonts.ready })
mkdirSync('work/street/qa',{recursive:true})
if(query.includes('interact'))await (await import('./interact.mjs')).interactionChecks(page,tag)
const shots=process.env.SHOTS?JSON.parse(process.env.SHOTS):query.includes('motors')?[
  [[-6,1.65,-5.5],[-3.3,.9,-.46],2],
  [[-1,2.79,-11.3],[.5,.67,.6],2],
  [[-6,1.76,6],[-3,1.11,.22],2],
  [[9,2.8,-9],[3,1,-.5],2],
  [[-7,3.4,-9],[-2,.8,.12],58],
  [[-6,1.65,-5.5],[-3.3,.9,-.46],2,1],
]:query.includes('cast')?[
  [[0,1.3,-3.1],[0,1.0,0],'none',0],
  [[0,1.3,-3.1],[0,1.0,0],'wave',1.0],
  [[0,1.3,-3.1],[0,1.0,0],'selfie',1.0],
  [[-1,1.4,-3.6],[0,1.,0],'walk',.165],
  [[-.55,1.66,-.81],[-.56,1.6,0],'none',.5],
  [[0,1.3,-3.1],[0,1.0,0],'walk',1.0,41],
]:[
  [[258,5.5,299],[258,2.1,214],6],
  [[233,39,317],[273,-3,240],3],
  [[273,1.72,245],[215,1.69,244],3],
  [[280,7,221],[312,3,185],3],
]
for (let i=0;i<shots.length;i++) {
  const vals=await page.evaluate(args=>window.render(...args),shots[i])
  if(i) delete vals.objects
  console.log(i,JSON.stringify(vals).slice(0,2000))
  await page.screenshot({path:'work/street/qa/'+tag+'-'+i+'.png',timeout:60000})
}
if(failed) process.exitCode=1
}finally {await browser.close();await server.close()}
