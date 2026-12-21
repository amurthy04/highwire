import {chromium} from 'playwright'
import {createServer} from 'vite'
import {mkdir} from 'node:fs/promises'
const query=process.argv[2]||'quality=high'
const shots=process.argv[3]?JSON.parse(process.argv[3]):{
  view:[-207,155,242,22,48,-40],
  skyline:[-224,232,297,51,119,-92],
  detail:[-130,74,149,-69,68,26]
}
const server=await createServer({configFile:'tools/city/test.config.ts'})
await server.listen()
const browser=await chromium.launch({
  executablePath:'/usr/bin/chromium',args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']
})
try {
 const width=Number(process.env.VIEW||1280)
 const page=await browser.newPage({viewport:{width,height:Math.round(width*9/16)}})
 page.on('pageerror',e=>console.log('ERROR',e))
 page.on('console',m=>{if(m.type()!=='debug') console.log(m.text().slice(0,3000))})
 page.on('requestfailed',r=>console.log('request failure',r.url(),r.failure()))
 await page.goto('http://localhost:3198/tools/city/visual.html?'+query)
 await page.waitForFunction(()=>window.ready,null,{timeout:90000})
 await mkdir('work/city',{recursive:true})
 for(const [name,view] of Object.entries(shots)) {
   const t=Date.now()
   const stats=await page.evaluate(view=>window.shoot(view),view)
   await page.screenshot({path:'work/city/'+name+'.png',timeout:90000})
   console.log(name,Date.now()-t,stats)
 }
} finally {
 await browser.close()
 await server.close()
}
