import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
const html=readFileSync(resolve('artifacts/render-review.html'),'utf8')
const b=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
try{
 for(const [width,height] of [[1440,920],[390,844]]){
  const p=await b.newPage({viewport:{width,height}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(r.url().startsWith('http'))errors.push('external network request')})
  await p.setContent(html,{timeout:90000})
  for(const button of await p.locator('nav button').all()){
    await button.click({timeout:40000})
    await p.waitForFunction(()=>[...document.images].every(e=>e.complete&&e.naturalWidth>=800&&Math.abs(e.naturalWidth/e.naturalHeight-16/9)<.003))
    assert.equal(await p.locator('.downloads a[download]').count(),2)
    await p.keyboard.press('c')
    assert.equal(await p.inputValue('#split'),'0')
    await p.keyboard.press('c')
    assert.equal(await p.inputValue('#split'),'100')
    await p.click('#a')
    assert.equal(await p.inputValue('#split'),'100')
    await p.click('#b')
    assert.equal(await p.inputValue('#split'),'0')
    await p.click('#both')
    assert.equal(await p.inputValue('#split'),'50')
    const {x,y,width:w,height:h}=await p.locator('#screen').boundingBox()
    await p.mouse.click(x+w*.3,y+h*.4)
    const ratio=Number(await p.inputValue('#split'))
    assert.ok(ratio>=28&&ratio<=32)
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
  }
  await p.locator('nav button').first().click()
  await p.screenshot({path:'work/viewer-'+width+'.jpg',quality:86})
  assert.deepEqual(errors,[])
  console.log('passed',width,height,await p.locator('nav button').count(),'scenes')
  await p.close()
 }
}finally{await b.close()}
