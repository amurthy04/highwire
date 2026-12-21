import {chromium} from 'playwright'
import {readFileSync,writeFileSync} from 'node:fs'
const b=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--use-gl=angle','--use-angle=swiftshader','--enable-webgl']})
const p=await b.newPage({viewport:{width:+process.env.W||1280,height:+process.env.H||720}})
p.on('pageerror',e=>console.error(e))
p.on('console',e=>{if(!['debug'].includes(e.type()))console.log(e.type(),e.text())})
p.on('requestfailed',r=>console.log('failed',r.url().slice(0,100)))
await p.route('**/@vite/client',r=>r.fulfill({status:200,contentType:'application/javascript',body:'export const createHotContext=()=>({}), updateStyle=()=>{},removeStyle=()=>{}'}))
try{
await p.goto('http://127.0.0.1:3301/work/focus.html?quality='+(process.env.Q||'high')+'&frames='+(process.env.F||2),{timeout:120000})
await p.waitForFunction(()=>window.ready,null,{timeout:90000})
const starts=[
 {x:457.086,y:96.357,z:-289.708,dx:-.55241,dz:.833572},
 {x:379.773,y:168.007,z:-329.854,dx:-.448649,dz:.893708},
 {x:-414.697,y:102.2,z:244.655,dx:.518634,dz:-.854996},
 {x:-24.202,y:126,z:616.493,dx:.314807,dz:-.949156},
 {x:-236.293,y:95.38,z:-386.228,dx:.833572,dz:.552410},
 {x:-377.563,y:97.338,z:-471.082,dx:.833572,dz:.552410},
 {x:-444.16,y:143.703,z:-381.889,dx:.930415,dz:.366508}
]
for(const [index,setting] of JSON.parse(process.argv[2]||'[{"id":0}]').entries()){
 const d=await p.evaluate(async input=>window.shot(input),{...starts[setting.id??0],...setting})
 const file='work/'+(process.env.OUT||'angle')+index+'.png'
 writeFileSync(file,Buffer.from(d.split(',')[1],'base64'))
 console.log('saved',file)
}
} finally{await b.close()}
