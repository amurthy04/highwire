// Smoke-test a built Apple silicon copy. The browser profile is disposable.
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
const [path='.',target='work/release',fixture]=process.argv.slice(2)
const out=resolve(target)
mkdirSync(out,{recursive:true})
// Verify the exact extracted static assets on Linux using a native build
// of the same launcher. Neither its Finder integration nor Metal runs here.
const linux=process.platform==='linux'
const app=linux?spawn(resolve('work/mac/highwire-verify'),['--no-open','--test-port','--root',resolve(path,'Highwire.app','Contents','Resources')],{stdio:['ignore','pipe','inherit']}):spawn(resolve(path,'Highwire.app','Contents','MacOS','Highwire'),['--no-open'],{cwd:resolve(path),stdio:['ignore','pipe','inherit']})
let browser
const report={errors:[],external:[],checked:[]}
try{
 const start=await Promise.race([once(app.stdout,'data').then(([data])=>data.toString()),once(app,'exit').then(([code])=>String(code))])
 assert.match(start,linux?/127\.0\.0\.1:\d+/:/127\.0\.0\.1:49271/)
 browser=await chromium.launch(linux?{executablePath:process.env.CHROME??'/usr/bin/chromium',headless:true,
  env:{...process.env,EGL_PLATFORM:'surfaceless',MESA_LOADER_DRIVER_OVERRIDE:'llvmpipe',LIBGL_ALWAYS_SOFTWARE:'1',LP_NUM_THREADS:'3',MESA_SHADER_CACHE_DIR:resolve('work/mesa')},
  args:['--no-sandbox','--disable-dev-shm-usage','--ignore-gpu-blocklist','--use-gl=angle','--enable-webgl','--use-angle=gl-egl','--ozone-platform=headless']}:{executablePath:process.env.CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--enable-gpu','--enable-webgl','--ignore-gpu-blocklist']})
 const p=await browser.newPage({viewport:linux?{width:960,height:540}:{width:1600,height:900},acceptDownloads:true})
 if(linux)p.setDefaultTimeout(180000)
 const origin=start.match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/'
 p.on('console',m=>{if(/shader error|WebGLProgram|GL_INVALID/i.test(m.text()))report.errors.push(m.text().slice(0,700))})
 p.on('pageerror',e=>report.errors.push(e.message))
 p.on('response',r=>{if(r.status()>=400)report.errors.push([r.status(),r.url()])})
 p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin))report.external.push(r.url())})
 const ready=async()=>{
   await p.waitForFunction(()=>document.getElementById('loader')?.hidden===true&&document.getElementById('hud')?.hidden===false,null,{timeout:linux?240000:45000})
   await p.waitForTimeout(200)
   assert.equal(await p.evaluate(()=>!!window.highwire),false)
 }
 const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('highwire.nynj.save.1')))
 const shot=name=>{console.log('Checking',name);return p.screenshot({path:out+'/'+name+'.png'})}
 const act=action=>p.locator('[data-act="'+action+'"]:visible').first().click()
 const settings=async()=>{await p.keyboard.press('Escape');await act('open/settings')}
 const init=Date.now()
 await p.goto(origin)
 await ready()
 report.visibleMS=Date.now()-init
 report.checked.push('Initial load without development tools')
 await shot('launch')
 await p.keyboard.down('w');await p.keyboard.down('Shift')
 await p.waitForTimeout(linux?19000:1900);await shot('flight')
 await p.keyboard.up('Shift');await p.keyboard.up('w')
 await settings()
 await p.locator('select[data-setting=weather]').selectOption('cycle')
 const swap=p.locator('input[data-setting=swapMouse]')
 await swap.check()
 await p.locator('input[data-setting=manualSwing]').check()
 await shot('settings')
 const pending=p.waitForEvent('download')
 await act('export-save')
 const saved=await pending
 await saved.saveAs(out+'/local-save.json')
 const progress=await read()
 assert.ok(progress.swingCount>0)
 report.swings=progress.swingCount
 report.checked.push('Real-time flight','Save export')
 await p.keyboard.press('Escape')
 await p.reload()
 await ready()
 await settings()
 assert.equal(await p.locator('select[data-setting=weather]').inputValue(),'cycle')
 assert.equal(await swap.isChecked(),true)
 assert.ok((await read()).swingCount>=progress.swingCount)
 report.checked.push('Settings and progress after reload')
 const picker=p.waitForEvent('filechooser')
 await act('import-save')
 const chooser=await picker
 p.once('dialog',d=>d.accept())
 const reloaded=p.waitForEvent('domcontentloaded')
 await chooser.setFiles(resolve(fixture||out+'/local-save.json'))
 await reloaded
 await ready()
 const restored=await read()
 if(fixture)assert.equal(restored.chapter,1)
 assert.equal(restored.settings.swapMouse,true)
 assert.equal(restored.settings.manualSwing,true)
 assert.equal(restored.settings.weather,'cycle')
 report.restored={chapter:restored.chapter,xp:restored.xp,swings:restored.swingCount,task:await p.locator('#task-name').textContent()}
 report.checked.push('Save import without altering device preferences')
 await shot('restored')
 await p.keyboard.press('m')
 await p.waitForTimeout(900)
 await shot('atlas')
 await p.keyboard.press('Escape')
 report.checked.push('Map')
 await p.keyboard.press('y')
 await p.waitForFunction(()=>/Fifth Avenue|Runaway/i.test(document.querySelector('#task-name').textContent),null,{timeout:linux?180000:15500})
 await shot('pursuit')
 report.checked.push('Fifth Avenue dispatch')
 assert.deepEqual(report.errors,[])
 assert.deepEqual(report.external,[])
 report.passed=true
}finally{
 writeFileSync(out+'/results.json',JSON.stringify(report,null,2))
 console.log(report)
 await browser?.close()
 if(app.exitCode===null)app.kill('SIGTERM')
}
