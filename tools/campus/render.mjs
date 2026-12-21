import { chromium } from 'playwright'
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const place=process.argv[2]||'nassau'
const settings=JSON.parse(process.argv[3]||'[[35,19,-76,0,9,0,0,-0.7]]')
const base=process.env.TEST_URL??'http://127.0.0.1:3301'
const out=resolve(process.env.OUT??'work/campus')
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',
  headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist','--use-gl=angle','--use-angle=swiftshader','--enable-webgl']})
try {
  const page=await browser.newPage({viewport:{width:+process.env.W||1024,height:+process.env.H||650}})
  page.on('console',m=>{if(m.type()==='error')console.log(m.text())})
  page.on('pageerror',e=>{console.error(e.stack);page.close().catch(()=>{})})
  await page.route('**/@vite/client',r=>r.fulfill({status:200,contentType:'application/javascript',
    body:'export const createHotContext=()=>({}),updateStyle=()=>{},removeStyle=()=>{}'}))
  await page.goto(base+'/tools/campus/render.html?place='+place+(process.env.MODE??''),{timeout:120000})
  await page.waitForFunction(()=>window.ready,null,{timeout:110000})
  for(const [index,values] of settings.entries()){
    const {image,...stats}=await page.evaluate(v=>window.shot(v),values)
    const file=resolve(out,place+'-'+index+'.png')
    writeFileSync(file,Buffer.from(image.split(',')[1],'base64'))
    console.log(file,stats)
  }
} finally {await browser.close()}
