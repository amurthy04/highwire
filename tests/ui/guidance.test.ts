import {test} from 'node:test'
import {Vector3} from 'three'
import assert from 'node:assert/strict'
import {indicatedSpeed,AnchorSignal,ClimbSignal,combatGuidance,GlideSignal,InversionSignal,LaunchSignal,SwitchSignal,kickCue,launchWaitHint,pointLesson,rearBearing,
  rescueLabel,showingTrick,splitlineHint,swingLesson,trickScore,warningCue,zipLesson} from '../../src/ui/guidance'
import {freshSettings} from '../../src/game/records'
import {Motion} from '../../src/motion'
import {city,north,still} from '../motion/fixtures'

const perch={mode:'perch',age:600} as const
const arc={mode:'swing',age:.25} as const
const options=freshSettings()

test('one launch action stays visible on the roof until the player moves',()=>{
  assert.equal(swingLesson(perch,'keyboard',options,0),'Hold <kbd>Shift</kbd> to swing')
  assert.equal(swingLesson(perch,'gamepad',options,0),'Hold <kbd>RT</kbd> to swing')
  assert.equal(swingLesson(perch,'touch',options,0),'Hold Swing to launch')
  assert.equal(swingLesson(perch,'touch',options,2),'')
})

test('first swings teach steering, release, then the winch for the current device',()=>{
  assert.match(swingLesson(arc,'keyboard',options,1),/Steer.*mouse/)
  assert.match(swingLesson(arc,'gamepad',options,1),/Left stick.*Right stick/)
  assert.match(swingLesson(arc,'gamepad',options,2),/Release.*RT.*coast/)
  assert.match(swingLesson(arc,'keyboard',options,3),/Reel in.*Let out/)
  assert.match(swingLesson(arc,'keyboard',options,4),/Hold.*C.*Shift.*auto-catch/)
  assert.match(swingLesson(arc,'keyboard',options,5),/Backflip.*W.*T.*Frontflip/)
  assert.match(swingLesson(arc,'keyboard',options,6),/Hold.*chain.*Roll.*twist/)
  assert.equal(swingLesson(arc,'keyboard',options,7),'')
  assert.equal(swingLesson(arc,'keyboard',options,999),'')
})

test('tap-to-swing players get matching release instructions and no flash between casts',()=>{
  const s={...options,swingToggle:true,manualSwing:true}
  assert.match(swingLesson(perch,'keyboard',s,0),/^Tap/)
  assert.match(swingLesson(arc,'gamepad',s,2),/^Tap.*RT/)
  assert.equal(swingLesson({mode:'fall',age:.09},'keyboard',s,1),'')
  assert.match(swingLesson({mode:'fall',age:.6},'keyboard',s,1),/^Tap.*Shift.*catch/)
})

test('telegraph first, then give a timed dodge cue for each controller',()=>{
  for(const mode of ['keyboard','gamepad','touch'] as const) {
    assert.equal(warningCue(2,mode),'Incoming')
    assert.equal(warningCue(.401,mode),'Incoming')
    assert.match(warningCue(.4,mode),/Dodge/)
  }
  assert.match(warningCue(.2,'keyboard'),/^X/)
  assert.match(warningCue(.15,'gamepad'),/^B/)
  assert.equal(warningCue(.2,'touch'),'Dodge')
})

test('held and toggled swings clear the old line lesson as soon as the player coasts',()=>{
  for(const mode of ['fall','jump'] as const)for(const age of [0,.06,1.1,2.4]){
    const flight={mode,age,swingHeld:true,anchors:[]}
    for(let casts=0;casts<=7;casts++){
      assert.equal(swingLesson(flight,'keyboard',options,casts,true),'')
      assert.equal(swingLesson(flight,'gamepad',{...options,swingToggle:true},casts,false,4),'')
      assert.equal(swingLesson(flight,'keyboard',{...options,manualSwing:true},casts,true,4),'')
    }
  }
  const recovery={mode:'fall',age:1,swingHeld:true,lowCatch:true} as const
  assert.match(swingLesson(recovery,'keyboard',options,3),/Release.*C/)
  assert.equal(swingLesson({...recovery,lowCatch:false},'keyboard',options,3),'')
  assert.match(swingLesson({mode:'fall',age:1},'keyboard',options,1),/Hold.*Shift.*chain webs/)
})

test('a quick handoff stays clear through windup and shows only the new lesson at contact',()=>{
  const line={age:0,windup:.12,flight:.22,side:1,point:new Vector3(),tension:0,length:35,buildingId:42} as const
  const swing={...arc,swingHeld:true}
  const toggle={...options,swingToggle:true}
  assert.equal(swingLesson({...swing,anchors:[],extended:true},'keyboard',options,3),'')
  for(const age of [0,.09,.12,.21]){
    const cast={...swing,anchors:[{...line,age}]}
    assert.equal(swingLesson(cast,'gamepad',toggle,age<line.windup?2:3),'')
    assert.equal(swingLesson({...cast,feeding:true},'keyboard',options,6,true,5),'')
  }
  const ready={...swing,anchors:[{...line,age:line.flight}]}
  assert.match(swingLesson(ready,'gamepad',toggle,3),/LB.*Reel in.*Stick.*Let out/)
  assert.match(swingLesson(ready,'gamepad',toggle,2),/Tap.*RT.*coast/)
  assert.match(swingLesson(ready,'keyboard',options,6,true,5),/G.*Reel in.*S.*Let out/)
})

const hook={age:1.7,windup:.12,flight:.22,side:1,point:new Vector3(),tension:.5,length:35,buildingId:42} as const
const connected={...arc,swingHeld:true,anchors:[hook]} as const

test('teach web switching on a loaded swing, respecting touch, toggle and other actions',()=>{
  for(const mode of ['keyboard','gamepad','touch'] as const){
    const signal=new SwitchSignal()
    const cue=(m:Parameters<typeof signal.update>[0],casts=2,toggle=false,combat=false)=>{
      signal.update(m,combat)
      return signal.lesson(m,mode,toggle,casts,swingLesson(m,mode,options,casts),.25)
    }
    assert.equal(cue({...connected,anchors:[{...hook,age:.21}]},10),'')
    assert.equal(signal.ready,false)
    assert.equal(cue({...connected,anchors:[{...hook,age:.23}]}),'')
    assert.equal(signal.ready,true)
    for(const casts of [3,4,5,6])assert.equal(cue(connected,casts),'')
    for(const state of [{feeding:true},{reeling:true},{extended:true},{lowCatch:true},{lineExit:.2},{invertReel:true}])
      assert.equal(cue({...connected,...state}),'')
    assert.equal(cue(connected,2,false,true),'')
    if(mode==='touch'){
      assert.equal(cue(connected),'')
      assert.equal(signal.update(connected,false).tap,'Switch')
      continue
    }
    const first=cue(connected,1)
    assert.match(first,mode==='keyboard'?/Steer.*mouse.*<kbd>E.*Switch webs/:/Steer.*Look.*<kbd>Y.*Switch webs/)
    assert.equal(first.match(/class="move-hint"/g)?.length,3)
    assert.match(cue(connected),mode==='keyboard'?/Hold.*Shift.*tap.*E.*switch webs/:/Hold.*RT.*tap.*Y.*switch webs/)
    assert.match(cue(connected,42,true),mode==='keyboard'?/^Tap.*E.*switch webs/:/^Tap.*Y.*switch webs/)
    for(let i=0;i<12;i++)cue(connected,42)
    assert.equal(cue(connected,42),'')
  }
})

test('a switch lesson stays steady through release and avoids a split-second replay next arc',()=>{
  const signal=new SwitchSignal()
  const cue=(casts:number,lineExit:number)=>{
    const state={...connected,lineExit}
    signal.update(state,false)
    return signal.lesson(state,'keyboard',false,casts,'',.1)
  }
  assert.equal(cue(7,.2),'')
  const full=cue(8,2)
  assert.match(full,/switch webs/)
  for(let i=0;i<24;i++)assert.equal(cue(8,Math.max(0,2-.1*i)),full)
  assert.equal(cue(9,2),'')
})

test('a web switch only confirms after transfer, leaving combat and split launches alone',()=>{
  const signal=new SwitchSignal()
  for(const age of [0,.13,.35,.48,.60]){
    const second={...hook,side:-1,age,windup:.337,flight:.46} as const
    const casting={...connected,anchors:[hook,second]}
    assert.equal(signal.update(casting,false).tap,'Casting')
    assert.equal(signal.feedback,'Switching webs')
    assert.equal(signal.update({...casting,mode:'charge'},false).tap,'Snare')
    assert.equal(signal.feedback,'')
  }
  const success={...connected,switchWindow:.65}
  assert.equal(signal.update(success,true).tap,'Snare')
  assert.equal(signal.feedback,'')
  for(const age of [.18,.22,.25]){
    assert.equal(signal.update({...connected,switchPending:true,anchors:[{...hook,age,tension:0}]},false).tap,'Casting')
    assert.equal(signal.ready,false)
  }
  assert.equal(signal.update({...success,anchors:[{...hook,age:.18}]},false).tap,'Casting')
  assert.equal(signal.update(success,false).tap,'Switched')
  assert.match(signal.feedback,/Switched webs/)
  signal.update(connected,false)
  assert.equal(signal.feedback,'')
  assert.equal(signal.lesson(connected,'keyboard',false,10,'',.1),'')
})

test('a failed switch explains the miss even on automatic release and clears on a new action',()=>{
  const signal=new SwitchSignal(),failed={...connected,switchMiss:.86}
  assert.equal(signal.update(failed,false).tap,'No second anchor')
  assert.equal(signal.feedback,'No second anchor')
  const coast={...failed,mode:'fall',anchors:[]} as const
  assert.equal(signal.update(coast,false).tap,'No second anchor')
  for(const state of [{...coast,swingHeld:false},{...failed,invertReel:true},{...failed,mode:'zip'},
    {...failed,mode:'wallrun'},{...failed,mode:'plant'}] as const){
    assert.equal(signal.update(state,false).tap,'Snare')
    assert.equal(signal.feedback,'')
  }
  assert.equal(signal.update(failed,true).tap,'Snare')
  assert.equal(signal.update(connected,false).tap,'Switch')
  assert.equal(signal.lesson(connected,'keyboard',false,7,'',.05),'')
})

test('a missed web suggests the free side, including a coast, or the obstacle to clear first',()=>{
  const signal=new SwitchSignal()
  for(const side of [-1,1] as const){
    const failed={...connected,switchMiss:.86,switchBlocked:false,anchors:[{...hook,side}],forward:new Vector3(0,0,-1)}
    const help=side===1?'Aim left':'Aim right'
    assert.equal(signal.update(failed,false,0).tap,help)
    assert.match(signal.feedback,side===1?/wall on the left/:/wall on the right/)
    assert.equal(signal.update({...failed,mode:'fall',switchMiss:.53,anchors:[]},false,Math.PI).tap,help)
    assert.equal(signal.update({...failed,switchBlocked:true},false,0).tap,'Clear wall')
    assert.match(signal.feedback,/Clear the wall/)
    assert.equal(signal.update(connected,false).tap,'Switch')
    assert.equal(signal.update(failed,false,Math.PI).tap,'Look ahead')
    assert.equal(signal.update(failed,true).tap,'Snare')
    assert.equal(signal.feedback,'')
  }
})

test('dive and recovery reflect the actual swing mode and device',()=>{
  const dive={mode:'dive',age:.32} as const,armed={...dive,swingHeld:true}
  assert.match(swingLesson(dive,'keyboard',options,90),/Hold.*Shift.*low catch/)
  assert.match(swingLesson(armed,'keyboard',options,90),/Release.*C.*early/)
  assert.match(swingLesson(armed,'gamepad',options,90),/Release.*LT.*early/)
  assert.match(swingLesson(arc,'gamepad',options,4),/LT.*RT.*auto-catch/)
  assert.doesNotMatch(swingLesson(armed,'keyboard',{...options,manualSwing:true},1),/early|auto-catch/i)
  assert.match(swingLesson({...arc,lowCatch:true},'keyboard',options,3),/Next dive armed.*Release.*C.*regular swings/)
  assert.match(swingLesson({...arc,extended:true,vel:new Vector3(0,15,-27)},'gamepad',{...options,swingToggle:true},3),/Tap.*RT.*climb/)
})

test('an extended catch teaches holding through the drop, releasing on the climb and coasting after the web lets go',()=>{
  // A recorded dive in Midtown. The rider starts reeling just before
  // the low point and is still holding Swing at the assisted release.
  const full={...arc,extended:true,swingHeld:true,anchors:[{...hook,carried:true,age:.54}]}
  const signal=new ClimbSignal()
  for(const y of [-34.4,-17.3,-8.1,.7]){
    const drop={...full,vel:new Vector3(14,y,35),reeling:y>-10}
    assert.equal(signal.update(drop,3),'')
    assert.match(swingLesson(drop,'keyboard',options,3),/Hold.*Shift.*upswing/)
    assert.doesNotMatch(swingLesson(drop,'gamepad',{...options,swingToggle:true},3),/Release|Tap|Hold/)
  }
  const rise={...full,reeling:true,vel:new Vector3(4,21.5,28)}
  for(const y of [21.5,41,43.1]){
    rise.vel.y=y
    assert.equal(signal.update(rise,3),'')
    assert.match(swingLesson(rise,'keyboard',options,3),/Reeling in.*Release.*Shift.*climb/)
    assert.match(swingLesson(rise,'gamepad',{...options,swingToggle:true},3),/Reeling in.*Tap.*RT.*climb/)
  }
  const coast={mode:'fall',age:.03,swingHeld:true,vel:rise.vel,trickRoom:true} as const
  assert.match(signal.update(coast,3),/Web released.*Coasting/)
  assert.match(signal.update({...coast,age:.6,swingHeld:false},3),/Coasting/)
  assert.equal(signal.update({...coast,age:.82},3),'')
  assert.match(swingLesson({...coast,age:.82},'keyboard',options,3),/Air trick/)
  for(const next of [{...coast,mode:'glide'},{...coast,mode:'trick'},{...coast,braced:true},{...coast,vel:new Vector3(0,-4,18)}] as const){
    signal.update(rise,3)
    assert.equal(signal.update(next,3),'')
    assert.equal(signal.update(coast,3),'')
  }
  assert.doesNotMatch(swingLesson({...rise,feeding:true},'keyboard',options,3),/climb/)
  assert.doesNotMatch(swingLesson({...rise,invertReel:true},'keyboard',options,3),/climb/)
  assert.doesNotMatch(swingLesson({...rise,anchors:[{...hook,carried:false}]},'keyboard',options,3),/climb/)
  assert.doesNotMatch(swingLesson(rise,'keyboard',options,10),/climb/)
})

test('trick feedback names the actual move and follows the active chain',()=>{
  const trick={mode:'trick',age:.4,trickName:'Left barrel roll',trickChain:1} as const
  assert.match(swingLesson(trick,'gamepad',options,40),/Left barrel roll.*L3.*chain/)
  assert.match(swingLesson({...trick,trickChain:3},'keyboard',options,40),/Left barrel roll.*×3/)
  assert.equal(swingLesson({...trick,trickChain:0},'keyboard',options,40),'')
})

test('a dodge warning keeps each airborne score, without a competing trick instruction',()=>{
  const trick={mode:'trick',age:.15,trickName:'Backflip'} as const
  for(let trickChain=1;trickChain<=5;trickChain++){
    const score=trickScore({...trick,trickChain})
    assert.match(score,/Backflip/)
    if(trickChain>1)assert.ok(score.endsWith('×'+trickChain))
    assert.doesNotMatch(score,/Hold|kbd/)
  }
  assert.equal(trickScore({...trick,trickChain:0}),'')
})

test('a new action replaces the airborne score even during the link window',()=>{
  const previous={trickName:'Twist',trickChain:3}
  for(const mode of ['swing','dive','glide','zip','plant','spring','charge','wallrun'] as const){
    const state={...arc,...previous,mode}
    assert.equal(showingTrick(state),false)
    assert.equal(trickScore(state),'')
  }
  const line={...arc,...previous,swingHeld:true}
  assert.match(swingLesson(line,'keyboard',options,5,true,1),/G.*Reel in.*S.*Let out/)
  assert.match(swingLesson(line,'keyboard',options,6,true,3),/G.*Reel in.*S.*Let out/)
  assert.match(swingLesson(line,'keyboard',options,6,true,1),/Hold.*T.*chain/)
  assert.match(swingLesson({...line,reelSpeed:-7},'gamepad',options,6,true,3),/Stick.*Letting out.*LB/)
  assert.doesNotMatch(swingLesson({...arc,mode:'trick',trickName:'Roll',trickChain:1},'keyboard',options,6,true,3),/chain/)
})

test('inversion requires a held reel and the forecast leaves unsafe swings clear',()=>{
  const line={...arc,swingHeld:true,reelSpeed:8}
  for(const mode of ['keyboard','gamepad'] as const){
    const tip=swingLesson({...line,canInvert:true},mode,options,32)
    assert.match(tip,mode==='keyboard'?/Hold.*G.*tap.*T.*invert.*S.*Let out/:/Hold.*LB.*tap.*L3.*invert.*Stick.*Let out/)
    assert.doesNotMatch(swingLesson({...line,canInvert:false},mode,options,32),/invert/i)
    assert.doesNotMatch(swingLesson({...line,canInvert:true,feeding:true},mode,options,32),/invert/i)
  }
})

test('a brief clearance over a roof cannot flash a late inversion invitation',()=>{
  for(const hz of [24,30,60,120,144]){
    const signal=new InversionSignal()
    const tip=(canInvert:boolean,reeling=true)=>{
      const m={...connected,reeling,canInvert}
      signal.update(m,0,1/hz,'keyboard')
      return swingLesson(m,'keyboard',options,3,true,0,signal.ready)
    }
    for(let i=0;i<Math.floor(.12*hz);i++)assert.doesNotMatch(tip(true),/invert/)
    assert.doesNotMatch(tip(false),/invert/)
    assert.doesNotMatch(tip(true),/invert/)
    for(let i=0;i<Math.ceil(.14*hz);i++)tip(true)
    assert.match(tip(true),/tap.*T.*to invert/)
    assert.doesNotMatch(tip(false),/invert/)
    for(let i=0;i<Math.ceil(.14*hz);i++)tip(true)
    assert.doesNotMatch(tip(true,false),/invert/)
    assert.doesNotMatch(tip(true),/invert/)
  }
})

test('an incomplete inversion gets one short retry cue after assisted release only',()=>{
  const line={...arc,swingHeld:true,invertReel:true}
  const coast={mode:'fall',swingHeld:true} as const
  const signal=new InversionSignal()
  assert.match(signal.update(line,0,.01,'gamepad'),/queued.*Hold.*LB/)
  // A rising Midtown web cleared the forecast when the cue appeared.
  // The body was already turning at 180 ms, then the web let go.
  assert.match(signal.update(line,.34,.18,'gamepad',false),/^Inverting.*Hold.*LB/)
  assert.match(signal.update(coast,0,.11,'gamepad'),/Web released.*next swing/)
  assert.match(signal.update({...coast,mode:'glide'},0,.3,'gamepad'),/Web released.*next swing/)
  assert.equal(signal.update(coast,0,.75,'gamepad'),'')
  for(const cancel of [{...line,invertReel:false},{...coast,swingHeld:false},{mode:'zip'}] as const){
    assert.match(signal.update(line,0,.02,'keyboard'),/queued.*Hold.*G/)
    assert.equal(signal.update(cancel,0,.02,'keyboard'),'')
    assert.equal(signal.update(coast,0,.02,'keyboard'),'')
  }
  assert.match(signal.update(line,.7,.02,'keyboard'),/Inverted pull/)
  assert.equal(signal.update(line,0,.3,'keyboard'),'')
  assert.equal(signal.update(coast,0,.02,'keyboard'),'')
})

test('a buffered inversion waits for the web, then the load and the visible turn',()=>{
  for(const mode of ['keyboard','gamepad','touch'] as const){
    const signal=new InversionSignal(),dt=1/60
    const waiting={mode:'glide',swingHeld:true,invertReel:true} as const
    const line={...waiting,mode:'swing'} as const
    const key=mode==='touch'?'Glide':mode==='gamepad'?'LB':'G'
    const hold=new RegExp('Waiting for a web.*Hold.*'+key+'.*to invert')
    for(const flight of ['fall','jump','glide'] as const){
      assert.match(signal.update({...waiting,mode:flight},0,dt,mode),hold)
      // Releasing the reel during the search cannot release a web.
      assert.equal(signal.update({...waiting,invertReel:false},0,dt,mode),'')
    }
    assert.match(signal.update(waiting,0,dt,mode),hold)
    assert.match(signal.update(line,0,dt,mode),/^Invert queued/)
    assert.match(signal.update(line,.7,dt,mode,false),/^Inverting/)
    assert.match(signal.update(line,.8,dt,mode,true),/Inverted pull/)
    assert.equal(signal.update(line,.25,dt,mode,false),'')
    assert.equal(signal.update({...waiting,invertReel:false},0,dt,mode),'')
  }
})

test('a confirmed inversion survives an immediate assisted coast until the next action',()=>{
  const pull={...arc,swingHeld:true,invertReel:true}
  const coast={mode:'fall',swingHeld:true} as const
  const signal=new InversionSignal()
  for(const next of [{...coast,swingHeld:false},{...coast,invertReel:true},{mode:'glide'},{mode:'trick'},{mode:'zip'}] as const){
    assert.match(signal.update(pull,.8,.02,'keyboard',true),/Inverted pull/)
    assert.match(signal.update(coast,0,.36,'keyboard',false),/Inverted pull/)
    assert.doesNotMatch(signal.update(next,0,.02,'keyboard'),/Inverted pull/)
    assert.equal(signal.update(coast,0,.02,'keyboard'),'')
  }
  signal.update(pull,.8,.02,'keyboard',true)
  assert.equal(signal.update(coast,0,.52,'keyboard',false),'')
})

test('a queued inversion above the skyline returns to glide guidance when the request expires',()=>{
  for(const hz of [24,60,144]){
    const m=new Motion(city()),signal=new InversionSignal()
    m.teleport(new Vector3(0,150,0),north)
    m.setVelocity(new Vector3(0,-2,-20))
    m.mode='glide';m.age=.3
    const prompts:string[]=[]
    for(let i=0;i<2.2*hz;i++){
      m.update(1/hz,{move:still,forward:north,glide:true,swing:true,trick:i/hz<.18})
      const tip=signal.update(m,0,1/hz,'keyboard')||swingLesson(m,'keyboard',options,3,m.canSwing,1,signal.ready)
      if(prompts.at(-1)!==tip)prompts.push(tip)
    }
    assert.deepEqual(prompts,['Waiting for a web · Hold <kbd>G</kbd> to invert','Gliding · Looking for an anchor'])
  }
})

test('launch readiness rounds up until the next charge, and stays quiet without a retry',()=>{
  assert.equal(launchWaitHint(undefined,'keyboard'),'')
  assert.equal(launchWaitHint(0,'gamepad'),'')
  assert.match(launchWaitHint(2.94,'keyboard'),/<kbd>R<.*ready in 3\.0 s/)
  assert.match(launchWaitHint(.001,'gamepad'),/<kbd>RB<.*ready in 0\.1 s/)
  assert.equal(launchWaitHint(1.2,'touch'),'1.2 s')
  const idle={mode:'idle',age:4} as const
  assert.equal(swingLesson({...idle,boostCooldown:1},'keyboard',options,0,false),'')
  assert.match(swingLesson({...idle,boostCooldown:0},'keyboard',options,0,false),/Hold.*R.*release to launch/)
})

test('a visible ledge teaches the zip before the timed jump on every device',()=>{
  assert.match(zipLesson('keyboard'),/Tap.*Z.*then.*Space.*contact/)
  assert.match(zipLesson('gamepad'),/Tap.*LB \+ RB.*then.*<kbd>A.*contact/)
  assert.match(zipLesson('touch'),/Tap.*Zip.*then.*Jump.*contact/)
  const miss={mode:'perch',pointMiss:.35} as const
  assert.equal(pointLesson(miss,'keyboard',true),zipLesson('keyboard'))
  assert.doesNotMatch(pointLesson(miss,'keyboard',false),/Space/)
})

test('rear navigation stays fixed while pitch and the lateral bearing oscillate',()=>{
  for(const width of [320,880,1512]){
    const height=width===320?568:width*.5625
    for(const x of [0,width*.7,width])for(const y of [0,height])for(const side of [-22,0,22]){
      const q={x,y}
      assert.ok(rearBearing(q,width,height,side,150))
      assert.equal(q.x,width*.5)
      assert.equal(q.y,Math.max(74,height*.155))
    }
    const front={x:width-65,y:height*.5}
    assert.equal(rearBearing(front,width,height,-20,-300),false)
    assert.deepEqual(front,{x:width-65,y:height*.5})
  }
})

test('rear waypoint returns to the nearest edge without jumping over the player',()=>{
  let previous=65
  for(let n=-85;n<=85;n++){
    const angle=n*Math.PI/180
    const q={x:n<0?65:815,y:248}
    rearBearing(q,880,495,Math.sin(angle),Math.cos(angle))
    assert.ok(q.x>=previous-.00001&&q.x-previous<12)
    previous=q.x
  }
  assert.equal(previous,815)
})

test('an incidental lock below the camera does not issue strike instructions',()=>{
  assert.equal(combatGuidance(54,false,false,19,false),false)
  assert.equal(combatGuidance(53,false,true,15,false),false)
  assert.equal(combatGuidance(27,false,true,15,false),true)
  assert.equal(combatGuidance(7,false,false,50,false),false)
  assert.equal(combatGuidance(6,true,true,33,false),true)
  assert.equal(combatGuidance(53,false,false,40,true),true)
})

test('wall and repeated dive lessons respect held inputs and the active device',()=>{
  const wall={mode:'wallrun',clinging:true,age:.2} as const
  assert.match(swingLesson(wall,'keyboard',options,32),/W A S D.*Climb.*Space.*Leap.*<kbd>T.*Trick/)
  assert.match(swingLesson(wall,'gamepad',options,32),/Left stick.*Climb.*<kbd>A.*Leap.*L3.*Trick/)
  const running={...wall,clinging:false}
  assert.match(swingLesson(running,'keyboard',options,32),/<kbd>G.*Grip.*Space.*Leap.*<kbd>T.*Trick/)
  assert.match(swingLesson(running,'gamepad',options,32),/LB.*Grip.*<kbd>A.*Leap.*L3.*Trick/)
  assert.equal(swingLesson(running,'touch',options,32),'')
  const recovery={mode:'fall',age:.3,swingHeld:true,lowCatch:true} as const
  assert.match(swingLesson(recovery,'gamepad',options,38),/Next dive armed.*Release.*LT/)
  assert.match(swingLesson({...recovery,trickName:'Frontflip',trickChain:4},'keyboard',options,38),/Frontflip.*×4/)
  assert.match(splitlineHint('keyboard'),/Hold <kbd>R<.*release/)
  assert.match(splitlineHint('gamepad'),/Hold <kbd>RB<.*release/)
  assert.match(splitlineHint('touch'),/Hold <kbd>Launch<.*release/)
})

test('point launch cues follow solver timing, including buffered and late launches',()=>{
  const zip={mode:'zip'} as const
  assert.match(pointLesson(zip,'keyboard'),/Space.*contact/)
  assert.match(pointLesson({...zip,pointWindow:true},'keyboard'),/Space.*Launch now/)
  assert.match(pointLesson({...zip,pointWindow:true,pointPrimed:true},'keyboard'),/Launch queued/)
  assert.match(pointLesson({mode:'plant',pointWindow:true},'gamepad'),/<kbd>A.*Launch now/)
  const nextPoint={pos:new Vector3(0,12,-22),edge:new Vector3(1,0,0),kind:'ledge' as const,id:4,distance:21}
  assert.match(pointLesson({mode:'plant',nextPoint},'gamepad'),/LB \+ RB.*Next point/)
  assert.doesNotMatch(pointLesson({mode:'plant'},'keyboard'),/Next point/)
  assert.doesNotMatch(pointLesson({mode:'plant',nextPoint},'keyboard',false),/Next point/)
  assert.match(pointLesson({mode:'plant',pointMiss:.8},'keyboard'),/Space.*Aim at another ledge/)
  assert.doesNotMatch(pointLesson({mode:'plant',pointMiss:.8},'keyboard'),/Next point/)
  assert.match(pointLesson({mode:'spring',pointPerfect:true},'keyboard'),/Perfect launch/)
  assert.doesNotMatch(pointLesson({mode:'spring'},'keyboard'),/Perfect/)
  assert.match(pointLesson({mode:'fall',pointMiss:.3},'keyboard'),/ledge.*<kbd>Z/)
  assert.equal(pointLesson({mode:'fall',pointMiss:0},'keyboard'),'')
  assert.match(pointLesson({mode:'fall',pointMiss:.8},'gamepad'),/lamp or wall.*LB/)
  assert.equal(pointLesson({mode:'wallrun',pointMiss:.8},'keyboard'),'')
  const wall={pointTarget:{...nextPoint,kind:'wall' as const}}
  assert.match(pointLesson({...wall,mode:'zip',pointPrimed:true},'keyboard'),/Rebound queued/)
  assert.match(pointLesson({...wall,mode:'plant',pointWindow:true},'gamepad'),/<kbd>A.*Push now/)
  assert.match(pointLesson({...wall,mode:'plant'},'keyboard'),/Space.*Rebound.*W.*Wall run/)
  assert.match(pointLesson({...wall,mode:'spring',pointPerfect:true},'keyboard'),/Perfect rebound/)
})

test('trick keys stay beside the launch cue from approach through contact and plant',()=>{
  for(const kind of ['wall','ledge','fixture','rail'] as const){
    const pointTarget={kind,pos:new Vector3(),edge:new Vector3(1,0,0),id:4,distance:21}
    const plant={mode:'plant' as const,pointTarget}
    for(const mode of ['zip','plant'] as const)for(const pointWindow of [false,true]){
      const state={mode,pointTarget,pointWindow}
      const keys=pointLesson(state,'keyboard'),pad=pointLesson(state,'gamepad')
      assert.match(keys,/<kbd>Space<.*<kbd>T<.*Trick/)
      assert.match(pad,/<kbd>A<.*<kbd>L3<.*Trick/)
      assert.doesNotMatch(pointLesson(state,'touch'),/Trick|<kbd>T<|L3/)
      for(const cue of [keys,pad]){
        assert.equal(cue.match(/class="point-text"/g)?.length??0,pointWindow?1:0)
        if(pointWindow)assert.match(cue,kind==='wall'?/Push now/:/Launch now/)
        else if(mode==='zip')assert.match(cue,kind==='wall'?/Push off wall/:/Launch at contact/)
      }
    }
    if(kind!=='wall'){
      const nextPoint={...pointTarget,id:5}
      assert.match(pointLesson({...plant,nextPoint},'keyboard'),/Space.*Launch.*Z.*Next point.*T.*Trick/)
      assert.doesNotMatch(pointLesson({...plant,pointMiss:.8},'gamepad'),/Trick/)
    }
  }
})

test('an armed trick names the actual move instead of prompting a second launch',()=>{
  const point={pos:new Vector3(),edge:new Vector3(1,0,0),id:4,distance:21}
  for(const mode of ['zip','plant'] as const)for(const pointWindow of [false,true]){
    const state={mode,pointWindow,pointPrimed:true}
    for(const kind of ['wall','fixture'] as const){
      const pointTarget={...point,kind}
      const pointTrick=kind==='wall'?'Left wall aerial':'Right barrel roll'
      const cue=pointLesson({...state,pointTarget,pointTrick},'keyboard')
      assert.ok(cue.includes(pointTrick+' queued'))
      assert.doesNotMatch(cue,/kbd|Launch|Rebound| now/)
      assert.match(pointLesson({...state,pointTarget},'gamepad'),kind==='wall'?/Rebound queued/:/Launch queued/)
    }
  }
})

test('a buffered zip is acknowledged only while it has a target and is waiting',()=>{
  const pointTarget={kind:'ledge' as const,pos:new Vector3(),edge:new Vector3(1,0,0),id:4,distance:21}
  const waiting={mode:'fall' as const,pointBusy:.24,pointTarget}
  assert.match(pointLesson(waiting,'keyboard'),/Zip queued/)
  assert.match(pointLesson(waiting,'gamepad'),/Zip queued/)
  assert.equal(pointLesson({...waiting,pointTarget:undefined},'keyboard'),'')
  assert.equal(pointLesson({...waiting,pointBusy:0},'keyboard'),'')
  assert.match(pointLesson({...waiting,pointTarget:undefined,pointMiss:.5},'keyboard'),/Aim at a ledge/)
  assert.match(pointLesson({...waiting,mode:'zip'},'keyboard'),/Launch at contact/)
  const spin={...waiting,age:.2,mode:'trick' as const,trickChain:1,trickName:'Right barrel roll'}
  const cue=swingLesson(spin,'keyboard',options,0)
  assert.match(cue,/Right barrel roll.*Zip queued/)
  assert.doesNotMatch(cue,/Hold|chain/)
  assert.match(swingLesson({...spin,trickChain:3},'gamepad',options,0),/Right barrel roll.*×3.*Zip queued/)
  assert.doesNotMatch(trickScore(spin),/queued/)
  assert.doesNotMatch(swingLesson({...spin,pointTarget:undefined},'gamepad',options,0),/queued/)
})

test('a timed wall rebound retains its name as the next swing finds a ledge',()=>{
  const signal=new LaunchSignal()
  const wall={kind:'wall' as const,id:7,pos:new Vector3(0,8,-10),edge:new Vector3(1,0,0),distance:12}
  const ledge={...wall,kind:'ledge' as const,id:8}
  const rebound=signal.update({mode:'spring',pointTarget:wall,pointPerfect:true},'keyboard',.02)
  assert.match(rebound,/Perfect rebound/)
  for(const pointTarget of [undefined,ledge,wall]){
    assert.equal(signal.update({mode:'swing',pointTarget},'keyboard',.21),'')
    assert.equal(signal.praise,rebound)
  }
  signal.update({mode:'swing',pointTarget:ledge},'keyboard',.08)
  assert.equal(signal.praise,'')
})

test('a new move, a failed zip or a reset dismisses the previous launch message',()=>{
  const signal=new LaunchSignal()
  const launch=()=>{
    const cue=signal.update({mode:'spring',pointPerfect:true},'gamepad',.02)
    assert.match(cue,/Perfect launch/)
    signal.update({mode:'fall'},'gamepad',.07)
    assert.equal(signal.praise,cue)
  }
  for(const mode of ['zip','plant','spring','dive','land','trick','wallrun'] as const){
    launch()
    signal.update({mode},'gamepad',.02)
    signal.update({mode:'fall'},'gamepad',.02)
    assert.equal(signal.praise,'')
  }
  launch()
  assert.match(signal.update({mode:'fall',pointMiss:.4},'gamepad',.02),/LB/)
  assert.equal(signal.praise,'')
  launch()
  signal.clear()
  assert.equal(signal.praise,'')
})

test('driver guidance distinguishes altitude, approach, and actual rescue range',()=>{
  assert.match(rescueLabel(20,12,true,12.6,'keyboard'),/Driver below.*24 m.*13 s/)
  assert.match(rescueLabel(2,-3,true,11.3,'touch'),/Driver above/)
  assert.match(rescueLabel(8,0,true,6.2,'keyboard'),/2 m closer.*7 s/)
  assert.match(rescueLabel(6,0,false,12,'keyboard'),/^Land/)
  assert.match(rescueLabel(6,2.35,true,7.2,'keyboard'),/^B.*Rescue driver.*8 s/)
  assert.match(rescueLabel(2,0,true,8,'gamepad'),/^↓.*Rescue driver/)
  assert.match(rescueLabel(1,0,true,4.8,'touch'),/^Help.*Rescue driver/)
})

test('anchor status suppresses momentary dropouts and reacts faster to a catchable line',()=>{
  const signal=new AnchorSignal()
  assert.equal(signal.update(undefined,.04),undefined)
  assert.equal(signal.update(true,.016),true)
  assert.equal(signal.update(false,.12),true)
  assert.equal(signal.update(true,.016),true)
  assert.equal(signal.update(false,.125),true)
  assert.equal(signal.update(false,.04),false)
  assert.equal(signal.update(true,.03),false)
  assert.equal(signal.update(true,.03),true)
  assert.equal(signal.update(undefined,0),undefined)
  assert.equal(signal.update(false,.02),false)
})

test('real anchors guide free flight without repeating held inputs or overriding tricks',()=>{
  const fall={mode:'fall',age:.72} as const
  const open={mode:'glide',age:1.25} as const
  assert.match(swingLesson(fall,'keyboard',options,71,false),/No anchor.*G.*glide/)
  assert.match(swingLesson(fall,'gamepad',options,71,true),/Hold.*RT.*swing/)
  assert.equal(swingLesson({...fall,swingHeld:true},'gamepad',options,71,true),'')
  assert.match(swingLesson(open,'keyboard',{...options,swingToggle:true},37,true),/Tap.*Shift.*swing/)
  assert.match(swingLesson({...open,swingHeld:true},'keyboard',options,37,false),/Looking for an anchor/)
  assert.match(swingLesson({mode:'dive',age:.5},'gamepad',options,37,false),/No anchor.*Release.*LT.*LB/)
  assert.match(swingLesson({...fall,trickChain:3,trickName:'Backflip'},'keyboard',options,37,false),/Backflip.*×3/)
  assert.match(swingLesson(perch,'keyboard',options,0,false),/Shift.*launch/)
})

test('assisted dives wait for an anchor while free dives show a glide recovery',()=>{
  const dive={mode:'dive',age:1.1,swingHeld:true} as const
  assert.equal(swingLesson(dive,'keyboard',options,27,false),'Diving · Auto-catch armed')
  assert.equal(swingLesson(dive,'gamepad',options,27,false),'Diving · Auto-catch armed')
  assert.match(swingLesson(dive,'gamepad',options,27,true),/Release.*LT.*early/)
  assert.match(swingLesson(dive,'keyboard',{...options,manualSwing:true},27,false),/glide/)
  assert.match(swingLesson({...dive,swingHeld:false},'gamepad',options,27,false),/glide/)
})

test('a late dive catch identifies the wings and casting arm until the web arrives',()=>{
  const waiting={age:1.2,swingHeld:true,lowCatch:true,waitingCatch:true,anchors:[]} as const
  const web={windup:.114,flight:.293,side:1,point:new Vector3(),tension:0,length:196,buildingId:42} as const
  for(const mode of ['keyboard','gamepad'] as const){
    for(const anchor of [true,false]){
      for(const phase of ['dive','fall'] as const)
        assert.equal(swingLesson({...waiting,mode:phase},mode,options,4,anchor),'Searching for a catch')
      for(const lowCatch of [true,false]){
        const brake={...waiting,mode:'glide',flare:.86,lowCatch,waitingCatch:lowCatch} as const
        assert.match(swingLesson(brake,mode,options,4,anchor),/Wings slowing your dive.*anchor/)
      }
      assert.match(swingLesson({...waiting,mode:'glide'},mode,options,4,anchor),/Auto-catch.*Gliding/)
    }
    for(const age of [0,.11,.14,.275,.292]){
      const cast={...waiting,mode:'swing',anchors:[{...web,age}],feeding:true,lineRoom:0} as const
      assert.equal(swingLesson(cast,mode,options,4,true),'Casting web')
    }
    assert.equal(swingLesson({...waiting,mode:'swing',anchors:undefined},mode,options,4,true),'Searching for a catch')
    const caught={...waiting,mode:'swing',waitingCatch:false,anchors:[{...web,age:web.flight}]} as const
    assert.match(swingLesson(caught,mode,options,4),mode==='keyboard'?/Next dive armed.*Release.*C/:/Next dive armed.*Release.*LT/)
    assert.match(swingLesson({...caught,mode:'fall',anchors:[]},mode,options,4),/Next dive armed/)
    assert.equal(swingLesson(caught,'touch',options,4),'')
  }
})

test('Glide cues stay off through a wall approach, moving grip and brief exit around a corner',()=>{
  // The two faces of a Midtown corner. With Glide held, the first tick
  // after leaving it can still show both hands in the climbing pose.
  const world=city([{id:1,base:23.478,height:67.478,points:[408.375,-213.25,432.5625,-257,445.1875,-250.0625]}])
  const n=new Vector3(-.97,0,.244).normalize()
  for(const hz of [24,30,60,120,144]){
    const m=new Motion(world),signal=new GlideSignal()
    m.teleport(new Vector3(448.015,63.715,-257.999),n)
    m.setVelocity(new Vector3(-26.899,-2.392,6.755))
    m.mode='glide';m.age=1.6
    signal.update(m,.3)
    assert.ok(signal.active)
    const phases:string[]=[]
    for(let i=0;i<hz*1.2;i++){
      m.update(1/hz,{move:n,forward:n,glide:true,zip:false})
      signal.update(m,1/hz)
      if(m.clinging){
        assert.ok(!signal.active)
        assert.match(swingLesson(m,'keyboard',options,4,false),/Climb.*Leap/)
      }
      const phase=m.clinging?'grip':signal.active?'gliding':'folded'
      if(phases.at(-1)!==phase)phases.push(phase)
    }
    assert.deepEqual(phases,['gliding','folded','grip','folded','gliding'],hz+' Hz')
  }
})

test('line direction follows the winch through payout, clearance limit and manual reel',()=>{
  const line={mode:'swing',age:1.2,swingHeld:true} as const
  assert.match(swingLesson({...line,reelSpeed:-8.5},'keyboard',options,24),/S.*Letting out line.*G.*Reel in/)
  assert.match(swingLesson({...line,reelSpeed:11},'gamepad',options,24),/LB.*Reeling in.*Stick.*Let out/)
  assert.match(swingLesson({...line,reelSpeed:6,feeding:true},'keyboard',options,24),/Let out line/)
  assert.match(swingLesson({...line,reelSpeed:0,extended:true,feeding:true,lineRoom:0},'keyboard',options,24),/Line limit.*G.*Reel in/)
  assert.equal(swingLesson({...line,reelSpeed:.5},'keyboard',options,24),'')
  assert.doesNotMatch(swingLesson({...line,mode:'fall',reelSpeed:8.5},'keyboard',options,24),/Reeling/)
})

test('only teach payout when the web has room to lengthen, including during a reel',()=>{
  for(const mode of ['keyboard','gamepad'] as const){
    const arc={mode:'swing',age:1.2,swingHeld:true} as const
    for(const lineRoom of [0,.03,.35,1.2,2.6]){
      const line={...arc,lineRoom}
      for(const cast of [3,5,6]){
        const lesson=swingLesson(line,mode,options,cast,true,4)
        assert.match(lesson,mode==='keyboard'?/G.*Reel in/:/LB.*Reel in/)
        assert.doesNotMatch(lesson,/Let out|limit/)
      }
      const reel={...line,reeling:true,reelSpeed:10}
      assert.match(swingLesson(reel,mode,options,3),/Reeling in$/)
      assert.match(swingLesson({...reel,canInvert:true},mode,options,3),/to invert$/)
    }
    assert.match(swingLesson({...arc,lineRoom:8},mode,options,3),/Let out for a long arc/)
  }
})

test('a stopped or reversing motor does not flash a limit or the previous lesson',()=>{
  const line={mode:'swing',age:1.2,swingHeld:true,lineRoom:8,extended:true} as const
  for(const mode of ['keyboard','gamepad'] as const){
    const feed={...line,feeding:true,reeling:false}
    const reel={...line,feeding:false,reeling:true}
    for(const reelSpeed of [0,-.1,-.4,-1.2,-4,-8.5]){
      assert.match(swingLesson({...feed,reelSpeed},mode,options,3),/Letting out line/)
      assert.match(swingLesson({...feed,reelSpeed,lineRoom:0},mode,options,3),/Line limit/)
      assert.match(swingLesson({...reel,reelSpeed},mode,options,3),/Reeling in/)
    }
    for(const lineRoom of [0,.15,.12,.1,.08,0])
      assert.match(swingLesson({...feed,lineRoom},mode,options,3),/Line limit/)
    assert.doesNotMatch(swingLesson({...feed,reelSpeed:0,lineRoom:undefined},mode,options,3),/limit/)
    assert.match(swingLesson({...reel,reelSpeed:.4},mode,options,3),/Reeling in/)
  }
})

test('A brief plant does not flash zero on the speed readout, but a stop settles to zero',()=>{
  for(const hz of [24,30,60,120]){
    let v=indicatedSpeed(NaN,22,1/hz,true)
    assert.equal(v,22)
    for(let i=0;i<Math.ceil(.08*hz);i++)v=indicatedSpeed(v,0,1/hz,true)
    assert.ok(v>10&&v<15)
    for(let i=0;i<hz;i++)v=indicatedSpeed(v,0,1/hz,true)
    assert.equal(v,0)
    assert.equal(indicatedSpeed(78,0,.51,false),0)
  }
})

test('Kick hints distinguish a live push from a request, missed recast or ordinary coast',()=>{
  const ready={...arc,kickReady:true}
  assert.match(kickCue(ready,'keyboard'),/Space.*Kick now/)
  assert.match(kickCue(ready,'gamepad'),/<kbd>A<\/kbd>.*Kick now/)
  assert.equal(kickCue(ready,'touch'),'')
  for(const busy of ['feeding','reeling','switchPending']){
    assert.equal(kickCue({...ready,[busy]:true},'keyboard'),'')
  }
  assert.equal(kickCue({mode:'jump'},'keyboard'),'')
  assert.match(kickCue({...arc,kickQueued:true},'keyboard'),/Kick queued/)
  assert.match(kickCue({...arc,webDraw:.5},'keyboard'),/Kick queued/)
  assert.match(kickCue({mode:'jump',kickResult:'web'},'keyboard'),/Web kick/)
  assert.match(kickCue({mode:'fall',kickResult:'timed'},'touch'),/Perfect kick/)
  assert.match(kickCue({mode:'fall',kickMiss:true},'gamepad'),/No anchor.*LB.*Glide/)
  assert.equal(kickCue({mode:'wallrun',kickResult:'timed'},'gamepad'),'')
})

test('A first kick offers a follow-up trick only when there is time to complete it',()=>{
  const flight={mode:'jump',age:.12,kickResult:'web',trickRoom:true} as const
  assert.match(kickCue(flight,'keyboard',true),/Web kick.*T.*Air trick/)
  assert.match(kickCue(flight,'gamepad',true),/Web kick.*L3.*Air trick/)
  assert.doesNotMatch(kickCue({...flight,trickRoom:false},'keyboard',true),/Air trick/)
  assert.doesNotMatch(kickCue(flight,'keyboard',false),/Air trick/)
  const coast={mode:'fall',age:.32,swingHeld:true,trickRoom:true} as const
  assert.match(swingLesson(coast,'keyboard',options,1,true,0),/T.*Air trick/)
  assert.equal(swingLesson(coast,'keyboard',options,1,true,1),'')
  const line={...hook,carried:true,tension:.5,age:2}
  assert.match(swingLesson({...arc,feeding:true,anchors:[line]},'gamepad',options,1),/Letting out.*A.*Kick off/)
})
