import { chromium } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
const [name='pose',opts='{}',mode=''] = process.argv.slice(2)
const target=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../work/hero',name+'.png')
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,
 args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try {
 const page=await browser.newPage({viewport:{width:1800,height:1200}})
 page.on('console', m=>{if(!['debug','log'].includes(m.type()))console.log(m.type(),m.text())})
 page.on('pageerror', error=>console.log(error.message,error.stack))
 await page.goto('http://127.0.0.1:3137/tools/hero/lab.html?capture'+(mode==='raw'?'&raw':''))
 await page.waitForSelector('body[data-ready]',{timeout:18000})
 const result=await page.evaluate(o=>window.draw(o),JSON.parse(opts))
 console.log(result)
 fs.writeFileSync(target, Buffer.from(await page.evaluate(()=>document.querySelector('canvas').toDataURL().split(',')[1]), 'base64'))
 console.log(target)
} finally {await browser.close()}
