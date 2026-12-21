import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Input,type Control} from '../../src/engine/input'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {Motion} from '../../src/motion'
import {avenue,block,city,north,still} from '../motion/fixtures'

const LB=4,RB=5
const both=[LB,RB]

// Feed the browser's polling and event interfaces to the real Input sampler.
function controls(t:TestContext){
  const buttons=Array.from({length:16},()=>({pressed:false}))
  const pad={buttons,axes:[0,0,0,0],index:0}
  const win=new EventTarget()
  const canvas=Object.assign(new EventTarget(),{setPointerCapture(_id:number){}})
  const touch=Object.assign(new EventTarget(),{dataset:{hold:'glide'},setPointerCapture(){}})
  const web=Object.assign(new EventTarget(),{dataset:{hold:'swing'},setPointerCapture(){}})
  const globals={
    window:win,Element:class {},matchMedia:()=>({matches:false}),
    navigator:{getGamepads:()=>[pad]},
    document:{body:{dataset:{}},querySelector:()=>null,querySelectorAll:()=>[touch,web]},
  }
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>{
      if(old)Object.defineProperty(globalThis,key,old)
      else Reflect.deleteProperty(globalThis,key)
    })
  }
  const input=new Input(canvas as HTMLCanvasElement)
  t.after(()=>input.dispose())
  const send=(type:string,props:object,target:EventTarget=win)=>
    target.dispatchEvent(Object.assign(new Event(type),props))
  send('gamepadconnected',{gamepad:pad})
  const read=(down:number[]=[],dt=1/60)=>{
    buttons.forEach((b,i)=>b.pressed=down.includes(i))
    return input.read(dt)
  }
  return {input,read,send,pad,canvas,touch,web}
}
function expectBumper(f:Control,action?:'zip'|'boost'|'glide'){
  assert.equal(f.zip,action==='zip')
  assert.equal(f.glide,action==='glide')
  assert.equal(f.boost,action==='boost')
}

test('A staggered zip with no point stays idle in either press and release order',t=>{
  const {read}=controls(t)
  for(const fps of [24,30,60,120])for(const first of both)for(const last of both){
    for(let gap=0;gap<=3;gap++){
      const events:string[]=[]
      const m=new Motion(city(),e=>events.push(e.type))
      m.teleport(still,north)
      const step=(buttons:number[],action?:'zip')=>{
        const f=read(buttons,1/fps)
        expectBumper(f,action)
        m.update(1/fps,f)
      }
      for(let i=0;i<gap;i++)step([first])
      step(both,'zip')
      assert.ok(m.pointMiss>0)
      step(both,'zip')
      for(let i=0;i<12;i++)step([last])
      step([])
      assert.deepEqual(events,[])
      assert.equal(m.mode,'idle')
      assert.equal(m.boostCooldown,0)
    }
  }
})

test('A staggered zip pulls immediately and a trailing bumper does not interrupt the plant',t=>{
  const {read}=controls(t)
  const yard=city([block(71,-15,-64,30,16,27),block(80,-9,-4,18,12,31)])
  for(const first of both){
    const events:string[]=[]
    const m=new Motion(yard,e=>events.push(e.type))
    m.teleport(new Vector3(0,31,0),north,true)
    const step=(buttons:number[])=>m.update(1/60,read(buttons))
    for(let i=0;i<3;i++)step([first])
    step(both)
    assert.equal(m.mode,'zip')
    for(let i=0;i<110;i++)step([first])
    assert.equal(String(m.mode),'plant')
    step([0,first])
    step([])
    assert.deepEqual(events,['zip','plant','spring'])
  }
})

test('Solo quick taps pulse once and continuous holds respond within 50 ms at 60 Hz',t=>{
  const {read}=controls(t)
  for(const button of both){
    const action=button===LB?'glide':'boost'
    for(let n=1;n<=3;n++){
      for(let i=0;i<n;i++)expectBumper(read([button]))
      expectBumper(read(),action)
      expectBumper(read())
    }
    for(let i=0;i<3;i++)expectBumper(read([button]))
    for(let i=0;i<12;i++)expectBumper(read([button]),action)
    expectBumper(read())
  }
  // Sequential, non-overlapping taps are separate actions.
  expectBumper(read([LB]))
  expectBumper(read([RB]),'glide')
  expectBumper(read(),'boost')
  expectBumper(read())
})

test('Pause preserves a held charge, cancels pending taps and masks partial chord releases',t=>{
  const {input,read,send,pad}=controls(t)
  const events:string[]=[]
  const m=new Motion(city(),e=>events.push(e.type))
  m.teleport(still,north)
  for(let i=0;i<6;i++)m.update(1/60,read([RB]))
  input.clear()
  m.update(1/60,read([RB]))
  assert.deepEqual(events,['charge'])
  m.update(1/60,read())
  assert.deepEqual(events,['charge','burst'])
  read([LB])
  input.clear()
  expectBumper(read())
  read(both)
  input.clear()
  for(let i=0;i<8;i++)expectBumper(read([RB]))
  expectBumper(read())
  read([RB])
  input.beginTravel()
  input.finishTravel()
  expectBumper(read())
  read([RB])
  send('gamepaddisconnected',{gamepad:pad})
  send('gamepadconnected',{gamepad:pad})
  expectBumper(read())
})

test('A dive held through the map stays armed without another keydown',t=>{
  const {input,read,send}=controls(t)
  input.onCommand=cmd=>{
    if(cmd!=='map')return
    if(input.enabled)input.suspend()
    else input.resume()
    input.enabled=!input.enabled
  }
  for(const code of ['KeyW','KeyC','ShiftLeft'])send('keydown',{code})
  const chord=()=>{
    const f=read()
    assert.equal(f.vertical,1)
    assert.ok(f.dive&&f.swing)
  }
  chord()
  send('keydown',{code:'KeyM'})
  assert.equal(input.enabled,false)
  send('keyup',{code:'KeyM'})
  send('keydown',{code:'KeyM'})
  assert.equal(input.enabled,true)
  for(let i=0;i<210;i++)chord()
  send('keyup',{code:'KeyC'})
  send('keyup',{code:'KeyW'})
  assert.ok(read().swing)
  assert.equal(read().vertical,0)
  assert.ok(!read().dive)
  send('keyup',{code:'ShiftLeft'})
  assert.ok(!read().swing)
})

test('Only uninterrupted traversal holds survive menu and photo changes',t=>{
  const {input,read,send}=controls(t)
  for(const code of ['KeyS','KeyW','ShiftRight','KeyG','KeyB','Space','KeyF','KeyE','KeyQ','KeyX'])send('keydown',{code})
  send('keydown',{code:'KeyT'})
  send('keyup',{code:'KeyT'})
  input.suspend()
  input.enabled=false
  send('keyup',{code:'KeyW'})
  for(const code of ['KeyW','KeyA','KeyC','KeyZ','ArrowLeft','Space'])send('keydown',{code})
  input.suspend()
  input.enabled=input.photo=true
  send('keydown',{code:'KeyD'})
  send('keydown',{code:'ArrowDown'})
  send('keyup',{code:'KeyG'})
  assert.equal(read().horizontal,1)
  input.suspend()
  input.enabled=input.photo=false
  input.resume()
  input.enabled=true
  send('keydown',{code:'KeyW',repeat:true})
  const f=read()
  assert.equal(f.vertical,-1)
  assert.ok(!f.horizontal&&!f.yaw&&!f.pitch)
  assert.ok(f.swing&&!f.glide&&!f.dive&&!f.zip&&!f.trick)
  assert.ok(!input.helping&&!f.jump&&!f.strike&&!f.snare&&!f.surge&&!f.evade)
})

test('Focus loss and fast travel discard suspended controls and stale repeats',t=>{
  const {input,read,send}=controls(t)
  for(const code of ['KeyC','ShiftLeft'])send('keydown',{code})
  input.suspend()
  input.enabled=false
  send('blur',{})
  input.resume()
  input.enabled=true
  assert.ok(!read().swing&&!read().dive)
  send('keydown',{code:'KeyW'})
  input.suspend()
  input.photo=true
  send('keydown',{code:'KeyD'})
  input.beginTravel()
  send('keydown',{code:'KeyW',repeat:true})
  send('keydown',{code:'KeyG'})
  send('keyup',{code:'KeyG'})
  send('keydown',{code:'KeyA'})
  input.finishTravel()
  const f=read()
  assert.deepEqual([f.horizontal,f.vertical],[-1,0])
  assert.ok(!f.swing&&!f.glide)
  input.beginTravel()
  input.finishTravel()
  assert.equal(read().horizontal,-1)
})

test('Controller menu confirmation, back and navigation wait for release after resume or travel',t=>{
  const {input,read,pad}=controls(t)
  const commands:string[]=[]
  input.onCommand=c=>commands.push(c)
  const buttons=[0,1,8,9,12,13,14,15]
  for(const travel of [false,true]){
    input.suspend()
    input.enabled=false
    if(travel)input.clear()
    for(const n of buttons)pad.buttons[n].pressed=true
    if(travel){input.beginTravel();input.finishTravel()}
    else {input.resume();input.enabled=true}
    for(let j=0;j<3;j++){
      const f=read([...buttons,6,7])
      assert.ok(f.dive&&f.swing)
      assert.ok(!f.jump&&!f.evade&&!f.surge&&!input.helping)
      assert.deepEqual(commands,[])
    }
    read()
    const f=read(buttons)
    assert.ok(f.jump&&f.evade&&f.surge&&input.helping)
    assert.deepEqual(commands,['pause','map','photo','follow','greet'])
    commands.length=0
    read()
  }
})

test('Changing the swing setting while paused respects the current trigger',t=>{
  const {input,read,send}=controls(t)
  send('keydown',{code:'ShiftRight'})
  assert.ok(read().swing)
  input.suspend()
  input.swingToggle=true
  input.resume()
  assert.ok(read().swing)
  send('keyup',{code:'ShiftRight'})
  assert.ok(read().swing)
  input.suspend()
  input.swingToggle=false
  input.resume()
  assert.ok(!read().swing)
})

test('Controller exit from photo uses gameplay controls on the very first live frame',t=>{
  const {input,read,send}=controls(t)
  input.onCommand=c=>{
    if(c!=='photo')return
    if(input.photo)input.resume()
    else input.suspend()
    input.photo=!input.photo
  }
  send('keydown',{code:'KeyW'})
  send('keydown',{code:'KeyC'})
  read([7])
  read([7,14])
  assert.ok(input.photo)
  send('keydown',{code:'KeyA'})
  assert.equal(read([7]).horizontal,-1)
  const f=read([7,14])
  assert.ok(!input.photo)
  assert.ok(f.swing&&f.dive)
  assert.deepEqual([f.horizontal,f.vertical],[0,1])
})

test('Keyboard, mouse, touch, triggers and face buttons bypass the bumper wait',t=>{
  const {read,send,canvas,touch}=controls(t)
  send('keydown',{code:'KeyG'})
  send('keydown',{code:'ShiftLeft'})
  const f=read([RB,0])
  expectBumper(f,'glide')
  assert.ok(f.swing&&f.jump)
  send('keyup',{code:'KeyG'})
  send('keyup',{code:'ShiftLeft'})
  expectBumper(read(both),'zip')
  send('keydown',{code:'KeyR'})
  expectBumper(read([LB]),'boost')
  send('keyup',{code:'KeyR'})
  send('pointerdown',{pointerType:'mouse',pointerId:1,button:0},canvas)
  assert.ok(read([],.05).swing)
  send('pointerup',{pointerId:1})
  send('pointerdown',{pointerType:'touch',pointerId:2},touch)
  send('pointerup',{pointerId:2})
  expectBumper(read(),'glide')
  expectBumper(read())
  assert.ok(read([7,LB]).swing)
  assert.ok(read([6,RB,LB]).dive)
})

const devices=['keyboard','mouse','touch','gamepad'] as const
function flight(t:TestContext,device:typeof devices[number],{fps=60,toggle=false,manual=false}={}){
  const {input,read,send,canvas,touch,web}=controls(t)
  const m=new Motion(avenue())
  m.teleport(new Vector3(0,70,0),north)
  m.setVelocity(new Vector3(0,-21,-34))
  m.manualSwing=manual
  input.swingToggle=toggle
  const buttons=new Set<number>()
  const press=(swing:boolean,down:boolean)=>{
    if(device==='gamepad'){
      const button=swing?7:LB
      if(down)buttons.add(button)
      else buttons.delete(button)
    }else if(device==='touch'||device==='mouse'&&swing){
      const props={pointerType:device,pointerId:swing?1:2,button:0}
      if(down)send('pointerdown',props,device==='mouse'?canvas:swing?web:touch)
      else send('pointerup',props)
    }else send(down?'keydown':'keyup',{code:swing?'ShiftLeft':'KeyG'})
  }
  const run=(frames=1)=>{
    for(let i=0;i<frames;i++){
      const f=read([...buttons],1/fps)
      controlsAtPhysicsRate(1/fps,f,dt=>m.update(dt,f))
    }
  }
  const reel=(down:boolean)=>press(false,down)
  const swing=(down:boolean)=>press(true,down)
  swing(true)
  run()
  if(toggle)swing(false)
  run(Math.round(fps*.5))
  assert.equal(m.mode,'swing')
  return {input,m,run,reel,swing,send}
}

for(const device of ['keyboard','gamepad'] as const){
  test(device+' preserves a manual swing and reel through a menu without inverting',t=>{
    const {input,m,run,reel,swing}=flight(t,device,{manual:true})
    const line=m.anchors[0]
    reel(true)
    run(9)
    input.suspend()
    input.resume()
    run(4)
    assert.equal(m.anchors[0],line)
    assert.ok(m.reelSpeed>0&&!m.invertReel)
    swing(false)
    run()
    assert.equal(m.anchors.length,0)
  })
  test(device+' keeps tap-to-swing on or off without treating a held trigger as a new tap',t=>{
    const {input,m,run,swing}=flight(t,device,{toggle:true})
    const line=m.anchors[0]
    input.suspend()
    input.resume()
    run()
    assert.equal(m.anchors[0],line)
    swing(true)
    run()
    assert.ok(!m.swingHeld)
    input.suspend()
    input.resume()
    run()
    assert.ok(!m.swingHeld)
    swing(false)
    run()
    swing(true)
    run()
    assert.ok(m.swingHeld)
    input.suspend()
    input.resume()
    run()
    assert.ok(m.swingHeld)
  })
}

for(const device of devices){
  test(device+' reels on one hold and inverts only on a second press on the same swing',t=>{
    const {m,run,reel,swing}=flight(t,device,{manual:true})
    const line=m.anchors[0],start=line.length
    reel(true)
    run(30)
    assert.ok(m.reelSpeed>9&&line.length<start-1)
    assert.equal(m.invertReel,false)
    reel(false)
    run(3)
    for(let i=0;i<2;i++){
      reel(true)
      run(2)
      reel(false)
      run(3)
      assert.equal(m.invertReel,false)
      reel(true)
      run(20)
      assert.ok(m.invertReel&&m.reelSpeed>9)
      assert.equal(m.anchors[0],line)
      reel(false)
      run()
      assert.equal(m.invertReel,false)
    }
    swing(false)
    run()
    assert.ok(!m.grounded&&!m.anchors.length)
    for(let i=0;i<2;i++){
      reel(true)
      run(6)
      assert.equal(m.invertReel,false)
      reel(false)
      run()
    }
  })
  test(device+' keeps rapid reel taps distinct when swing toggle is on',t=>{
    const {m,run,reel,swing}=flight(t,device,{toggle:true})
    reel(true)
    if(device==='gamepad')run()
    reel(false)
    if(device==='gamepad')run()
    reel(true)
    run(10)
    assert.equal(m.invertReel,true)
    reel(false)
    run()
    assert.equal(m.invertReel,false)
    reel(true)
    run(5)
    reel(false)
    if(device==='gamepad')run()
    reel(true)
    run(10)
    assert.equal(m.invertReel,true)
    swing(true)
    // The mouse waits up to 45 ms for a free-look drag to begin.
    run(device==='mouse'?3:1)
    assert.ok(!m.invertReel&&!m.anchors.length)
  })
}

for(const fps of [24,30,60,120]){
  test('LB + RT preserves the 370 ms second-press window at '+fps+' Hz',t=>{
    const {m,run,reel}=flight(t,'gamepad',{fps,manual:true})
    for(const delay of [.35,.42]){
      reel(true)
      run()
      reel(false)
      run(Math.floor(fps*delay)-1)
      reel(true)
      run(Math.ceil(fps*.2))
      assert.equal(m.invertReel,delay<.37)
      reel(false)
      run()
    }
  })
}

test('A repeated G keydown does not count as a second press',t=>{
  const {m,run,reel,send}=flight(t,'keyboard')
  reel(true)
  for(let i=0;i<12;i++){
    run()
    send('keydown',{code:'KeyG',repeat:true})
    assert.equal(m.invertReel,false)
  }
  assert.ok(m.reelSpeed>4)
})

test('Zip cancels a pending LB tap during a swing and no reel pulse survives a pause',t=>{
  const {input,read}=controls(t)
  for(const pause of [false,true]){
    read([7,LB])
    expectBumper(read([7]))
    if(pause)input.clear()
    else expectBumper(read([7,LB,RB]),'zip')
    for(let i=0;i<10;i++)expectBumper(read([7]))
  }
})

for(const device of ['keyboard','gamepad'] as const){
  test(device+' trick during an active reel rotates on the line. A fresh trick off the reel detaches',t=>{
    const {input,send,read}=controls(t)
    const m=new Motion(avenue())
    m.manualSwing=true
    m.teleport(new Vector3(0,70,0),north)
    m.setVelocity(new Vector3(0,-21,-34))
    const use=(code:string,down:boolean)=>{
      if(device==='keyboard')send(down?'keydown':'keyup',{code})
    }
    const step=(ticks:number,buttons:number[])=>{
      for(let i=0;i<ticks;i++){
        const f=read(device==='gamepad'?buttons:[])
        controlsAtPhysicsRate(1/60,f,dt=>m.update(dt,f))
      }
    }
    input.swingToggle=false
    use('ShiftLeft',true)
    step(31,[7])
    const cable=m.anchors[0]
    use('KeyG',true)
    step(16,[7,LB])
    assert.ok(m.reelSpeed>5&&!m.invertReel)
    use('KeyT',true)
    use('KeyT',false)
    step(1,[7,LB,10])
    step(38,[7,LB])
    assert.ok(m.invertReel)
    assert.equal(m.anchors[0],cable)
    assert.equal(m.trickChain,0)
    use('KeyG',false)
    step(2,[7])
    assert.ok(!m.invertReel)
    use('KeyT',true)
    step(1,[7,10])
    assert.equal(m.mode,'trick')
    assert.equal(m.anchors.length,0)
  })
}

test('A free-look drag in midair cannot shoot a stray line or toggle swinging',t=>{
  const {input,read,send,canvas}=controls(t)
  for(const toggle of [false,true])for(const swap of [false,true]){
    input.clear()
    input.swingToggle=toggle
    input.swapMouse=swap
    input.stationary=false
    const button=swap?2:0
    const click={pointerType:'mouse',pointerId:1,button,clientX:460,clientY:235}
    send('pointerdown',click,canvas)
    assert.ok(!read().swing)
    send('pointermove',{...click,clientX:452,clientY:242},canvas)
    assert.ok(!read().swing)
    send('pointermove',{...click,clientX:370,clientY:310},canvas)
    const f=read([],.084)
    assert.ok(f.yaw<-.28&&f.pitch<-.21&&!f.swing)
    send('pointerup',click)
    assert.ok(!read().swing)
    send('pointerdown',click,canvas)
    send('pointerup',click)
    assert.ok(read().swing)
    assert.equal(read().swing,toggle)
  }
})
test('A held mouse shot reacts within 45 ms and stays attached as the mouse moves',t=>{
  const {read,send,canvas}=controls(t)
  const click={pointerType:'mouse',pointerId:1,button:0,clientX:330,clientY:280}
  send('pointerdown',click,canvas)
  assert.ok(!read([],.021).swing)
  assert.ok(read([],.024).swing)
  send('pointermove',{...click,clientX:380},canvas)
  assert.ok(read().swing)
  send('pointerup',click)
  assert.ok(!read().swing)
})
