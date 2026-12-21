import {chromium} from 'playwright'
import {createServer} from 'vite'
import {resolve} from 'node:path'
import {mkdir} from 'node:fs/promises'
const [name='test',options='{}',width=920,height=1100]=process.argv.slice(2)
const server=await createServer({
  configFile:false,cacheDir:'work/monuments/.vite',logLevel:'error',
  server:{host:'127.0.0.1',port:3442,strictPort:false,hmr:false,watch:null},
  optimizeDeps:{entries:['tools/monuments/lab.html']},
})
await server.listen()
const browser=await chromium.launch({headless:true,executablePath:'/usr/bin/chromium',args:[
  '--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader',
]})
try{
  const page=await browser.newPage({viewport:{width:+width,height:+height}})
  let errors=0
  page.on('console',m=>{if(m.type()!=='debug')console.log(m.type(),m.text());if(m.type()==='error')errors++})
  page.on('pageerror',e=>{console.error(e.stack);errors++})
  await page.goto(server.resolvedUrls.local[0]+'tools/monuments/lab.html')
  await page.waitForSelector('body[data-ready]',{timeout:45000})
  const entries=JSON.parse(options),list=Array.isArray(entries)?entries:[entries]
  await mkdir('work/monuments',{recursive:true})
  for(let i=0;i<list.length;i++){
    const result=await page.evaluate(o=>window.draw(o),list[i])
    const path=resolve('work/monuments',name+(list.length>1?i:'')+'.png')
    await page.locator('canvas').screenshot({path})
    console.log(path,result)
  }
  if(errors>0)process.exitCode=1
}finally{await browser.close();await server.close()}
