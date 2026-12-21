/** Live menu and HUD checks. Start Vite first and set URL to its origin.
 * Optional UI_FRAME supplies a clean local gameplay still beneath the UI.
 * CAPTURE=1 writes screenshots. Restrict runs with DEVICES or PANELS. */
import {chromium} from 'playwright'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const env=process.env
const origin=env.URL||'http://127.0.0.1:3312'
const out=env.OUT||'work/ui-check'
const devices={
  laptop:[1280,720,1,'keyboard'],
  retina:[1512,982,2,'keyboard'],
  pad:[1280,720,1,'gamepad'],
  phone:[390,844,2,'touch'],
  landscape:[844,390,2,'touch'],
  compact:[320,568,1,'touch']
}
const views=['pause','journal','campaign','trials','patrols','profile','controls','controller',
  'settings','reset','credits','photo','manual','map','campus','victory','trial','down',
  'opening','duel','pursuit','cruise']
const names=env.DEVICES?.split(',')||Object.keys(devices)
const panels=env.PANELS?.split(',')||views
const html=readFileSync('index.html','utf8').replace('<script type="module" src="/src/main.ts"></script>','')
const errors=[],results={}
mkdirSync(out,{recursive:true})

// Use the production data, menu, patrol and HUD. Only the rendering and
// input hardware are substituted so dozens of sizes need no GPU context.
async function setup({mode,frame}){
  const [{Menu},{Hud},{Patrol},{fresh},{HOME},{CHAPTERS,TRIALS},{Vector3,PerspectiveCamera}]=await Promise.all([
    import('/src/ui/menu.ts'),import('/src/ui/hud.ts'),import('/src/game/patrol.ts'),import('/src/game/records.ts'),
    import('/src/game/places.ts'),import('/src/game/story.ts'),import('/node_modules/three/build/three.module.js')
  ])
  document.getElementById('loader').hidden=true
  document.body.dataset.input=mode
  const game=document.getElementById('game')
  if(frame){
    const img=new Image()
    img.src='/ui-frame.png'
    await img.decode()
    game.style.background='url(/ui-frame.png) center / cover'
  }else game.style.background='linear-gradient(#e6f5ff,#a1c2d3 45%,#526073 60%,#182838)'
  const book=fresh()
  const motion={mode:'perch',age:2.1,pos:new Vector3(HOME.x,181,HOME.z),forward:new Vector3(0,0,-1),vel:new Vector3()}
  const state={enemies:[],combo:0,surgeCooldown:0,snareCooldown:0,active:false}
  const world={spatial:{query:()=>[],floor:()=>5},street:{},revision:1,detailTiles:()=>[]}
  const patrol=new Patrol(book,motion,{state},world,{})
  const camera=new PerspectiveCamera(62,innerWidth/innerHeight,.1,3000)
  camera.position.copy(motion.pos).add(new Vector3(0,3,6))
  camera.lookAt(motion.pos)
  camera.updateMatrixWorld(true)
  const g={
    motion,book,patrol,world,settings:book.settings,input:{mode,gamepad:0},sound:{ui(){}},
    film:{display:{description:'HDR · Display P3'},useHDR:true,reset(){}},chase:{yaw:0,photoFov:52,lens:camera},
    quality:'high',preset:'cinematic',photoMode:'print',photoAperture:.009,photoExposure:1,
    apply(){},resize(){},close(){this.menu.hide()},open(panel){this.panel=panel;this.menu.show(panel)}
  }
  const pad={buttons:Array.from({length:16},()=>({pressed:false})),axes:[0,0]}
  Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]})
  const menu=g.menu=new Menu(g),hud=g.hud=new Hud(world)
  const click=selector=>document.querySelector(selector).click()
  window.padEdge=i=>{
    pad.buttons[i].pressed=true
    menu.pad(.25)
    pad.buttons[i].pressed=false
    menu.pad(.25)
  }
  window.showUI=async name=>{
    menu.hide()
    hud.clear()
    hud.enabled=false
    patrol.trial=-1
    book.xp=1435
    book.distance=275804
    book.highestSpeed=88.34
    book.swingCount=1014
    book.combo=32
    book.chapter=0
    book.settings.quality='cinematic'
    book.settings.sound.muted=false
    motion.mode='perch'
    motion.vel.set(0,0,0)
    patrol.health=patrol.maxHealth
    Object.assign(state,{enemies:[],target:null,active:false,warning:null,combo:0})
    world.street.pursuit=null
    if(name==='campaign')book.chapter=CHAPTERS.length-1
    if(name==='victory')book.chapter=CHAPTERS.length
    if(name==='trial'){
      patrol.trial=0
      patrol.lapTime=72.32
      book.times[TRIALS[0].title]=patrol.lapTime
    }
    const aliases={campaign:'journal',trials:'journal',patrols:'journal',controller:'controls',
      manual:'photo',campus:'map',reset:'settings'}
    if(['opening','duel','pursuit','cruise'].includes(name)){
      hud.enabled=true
      if(name==='duel'){
        const enemy={id:'doom',kind:'doom',position:motion.pos.clone().add(new Vector3(0,1,-5)),
          engaged:true,distance:5,hp:70,maxHp:200,shield:.3,radius:1}
        Object.assign(state,{enemies:[enemy],target:enemy,active:true,warning:{},combo:15})
        book.chapter=CHAPTERS.length-1
        hud.report('Street level','Stay down. The lights on the waterfront just went out.')
      }
      if(name==='pursuit'){
        world.street.pursuit={phase:'chase',ready:true,inReach:true,speed:12.1,range:12,
          x:motion.pos.x,y:motion.pos.y,z:motion.pos.z-12,catches:1,required:3,remaining:14.3,window:.7}
        motion.vel.set(0,0,-38)
      }
      if(name==='cruise'){motion.mode='swing';motion.vel.set(0,-10,-38)}
      hud.update(.016,patrol,g.chase,mode,true)
      if(name==='cruise')hud.update(3.5,patrol,g.chase,mode)
    }else{
      g.photo=name==='manual'||name==='photo'
      g.open(aliases[name]||name)
      if(name==='trials')click('[data-act="list/trial"]')
      if(name==='patrols')click('[data-act="list/patrol"]')
      if(name==='controller')click('[data-act=controller]')
      if(name==='reset')click('[data-act=confirm]')
      if(name==='manual'){
        const sel=document.querySelector('[data-setting=subject]')
        sel.value='manual';sel.dispatchEvent(new Event('input',{bubbles:true}))
      }
      if(name==='campus'){click('#schools');click('[data-pick]')}
      if(name==='campus'||name==='map')await new Promise(resolve=>setTimeout(resolve,180))
    }
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
  }
}

function audit(){
  const root=document.querySelector('#menu:not([hidden]),#hud:not([hidden])')
  const overflow=[],below=[],overlap=[],scroll=[]
  const visible=el=>el.getClientRects().length>0
  const id=el=>el.id||el.dataset.act||el.dataset.setting||el.className||el.tagName
  const box=el=>el.getBoundingClientRect()
  for(const el of root.querySelectorAll('button,select,input,h1,h2,p,label,.stats,.binding,.digits,.kicker')){
    if(!visible(el))continue
    const rect=box(el)
    if(rect.left< -1||rect.right>innerWidth+1)overflow.push(id(el))
    if(el.matches('button,select,input')&&!el.closest('#destinations,#missions')&&
        (rect.bottom>innerHeight+1||rect.top< -1))below.push(id(el))
    if(el.matches('button,h1,h2,p,label')&&el.scrollWidth>el.clientWidth+2&&!el.matches('.place'))overflow.push(id(el)+'-text')
  }
  for(const el of root.querySelectorAll('#screen,.brief,#camera-controls,#map-selection,.levels,.tabs nav')){
    if(el.scrollHeight>el.clientHeight+2||el.scrollWidth>el.clientWidth+2)scroll.push([id(el),el.scrollHeight-el.clientHeight,el.scrollWidth-el.clientWidth])
  }
  const regions=[...root.querySelectorAll('#vitals,#boss,#tools,#banner,#warning,#caption,#powers,#pursuit,#streak,#help-box,#touch-controls,#bottom-left,#speed,#map-selection,#map-tools,#map-top,#map-metrics')].filter(visible)
  for(const [i,a] of regions.entries())for(const b of regions.slice(i+1)){
    const x=box(a),y=box(b)
    const w=Math.min(x.right,y.right)-Math.max(x.left,y.left),h=Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)
    if(w>3&&h>3)overlap.push([id(a),id(b),Math.round(w),Math.round(h)])
  }
  return {overflow:[...new Set(overflow)],below,overlap,scroll}
}

const browser=await chromium.launch({executablePath:env.CHROMIUM||'/usr/bin/chromium',headless:true,
  args:['--disable-dev-shm-usage','--disable-gpu']})
try{
  for(const name of names){
    const [width,height,dpr,mode]=devices[name]
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr,isMobile:mode==='touch',
      hasTouch:mode==='touch',reducedMotion:'reduce'})
    page.on('pageerror',e=>errors.push(name+' '+e.message))
    await page.route('**/ui-check.html',r=>r.fulfill({status:200,contentType:'text/html',body:html}))
    if(env.UI_FRAME)await page.route('**/ui-frame.png',r=>r.fulfill({path:env.UI_FRAME}))
    await page.goto(origin+'/ui-check.html')
    await page.evaluate(setup,{mode,frame:!!env.UI_FRAME})
    results[name]={}
    for(const panel of panels){
      await page.evaluate(name=>window.showUI(name),panel)
      const report=results[name][panel]=await page.evaluate(audit)
      if(Object.values(report).some(r=>r.length))console.log(name,panel,JSON.stringify(report))
      if(env.CAPTURE==='1')await page.screenshot({path:join(out,name+'-'+panel+'.jpg'),quality:86,scale:env.SCALE||'css'})
    }
    await page.close()
  }
}finally{await browser.close()}
writeFileSync(join(out,'results.json'),JSON.stringify(results,null,2))
assert.deepEqual(errors,[])
console.log('Checked',names.length*panels.length,'views')
