// PORT=0 RUN=traffic OUT=../traffic-qa W=1280 H=720 node tools/quality/bench.mjs
// Start on the centreline of the 5-lane southbound avenue (way 438385431).
// W throughout, release Shift early on each upswing and recast at the apex.
// The only motion inputs are standard key events through the game's listeners.
export default async function({p,log,shot,settle}){
 const setup=await p.evaluate(async()=>{
   const g=window.highwire
   const start={x:323.375,z:-415.9375,name:'Fifth Avenue',area:'Manhattan',street:true,dx:-27.5,dz:50}
   await g.travel(start)
   if(g.paused||g.busy)throw Error('Avenue arrival failed')
   const tile=g.world.tileAt(start.x,start.z)
   if(!tile?.roads.some(r=>r.id===438385431&&r.lanes===5))throw Error('Missing avenue data')
   return {start,serial:g.loadNumber}
 })
 await settle()
 if(process.env.HIDE==='1')await p.keyboard.press('KeyI')
 await shot('avenue')
 const frames=[],actions=[]
 const capture=async(end)=>p.evaluate(async({end,offset,serial,active})=>{
   const g=window.highwire,m=g.motion,street=g.world.street,s=g.world.spatial
   const {VEHICLES}=await import('/src/street/vehicleMesh.ts')
   const {unproject}=await import('/src/geo/types.ts')
   const {raycast}=await import('/src/motion/index.ts')
   const frames=[],actions=[]
   const round=v=>Math.round(v*1000)/1000
   const event=(code,down)=>g.canvas.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,key:code,bubbles:true,cancelable:true}))
   let held=active?.held??false,last=active?.at??-100,prev
   if(!offset){
     if(!m.grounded||m.pos.distanceTo(m.pos.clone().set(323.375,m.pos.y,-415.9375))>.2)throw Error('Not at avenue start')
     event('KeyW',true)
     actions.push({at:0,code:'KeyW',held:true})
   }
   for(let i=offset;i<end;i++){
     if(g.paused||g.stop||g.loadNumber!==serial||!g.patrol.alive)throw Error('Interrupted at '+i)
     const now=await window.benchFrame()
     // Glance down as the first intersecting traffic enters the frame.
     if(i===114||i===147){
       event('ArrowDown',i===114)
       actions.push({at:i,code:'ArrowDown',held:i===114})
     }
     const release=held&&i-last>12&&m.anchors[0]?.tension>.22&&m.vel.y>4
     const grab=!held&&m.vel.y<=0
     if(release||grab){
       held=!!grab;last=i
       event('ShiftLeft',held)
       actions.push({at:i,code:'ShiftLeft',held})
     }
     const t=performance.now()
     g.tick(1/60)
     const submitMS=performance.now()-t
     const {x,y,z}=m.pos, {lon,lat}=unproject(x,z)
     const h=y-s.floor(x,z),v=m.vel.length(),a=m.anchors[0]
     let nearest=Infinity,traffic=0,moving=0,visible=0,under=null
     for(const car of street.traffic.cars){
       const dx=x-car.x,dz=z-car.z,d2=dx*dx+dz*dz
       if(d2>45*45||Math.abs(car.y-y)>20||car.parked)continue
       if(car.speed>1){
         nearest=Math.min(nearest,d2)
         if(d2<18*18)moving++
       }
       if(d2<18*18)traffic++
       if(d2>45)continue
       // Oriented car footprints in map space. Clearance is the motion
       // origin minus the profile roof height, not a skinned contact test.
       const c=Math.cos(car.yaw),sine=Math.sin(car.yaw)
       if(Math.abs(dx*c-dz*sine)>car.width/2||Math.abs(dx*sine+dz*c)>car.length/2)continue
       under={id:car.id,kind:car.kind,speed:round(car.speed),clearance:round(y-car.y-VEHICLES[car.kind].height)}
     }
     for(const c of street.traffic.cameraCars)if(!c.parked&&c.camera<45)visible++
     const blocked=a?raycast(s,m.pos.clone().setY(y+1.32),a.point):null
     const low=m.mode==='swing'&&h>=2.5&&h<=8&&v>=20
     const r=g.film.renderer.info
     frames.push({i,seconds:round((i+1)/60),x:round(x),y:round(y),z:round(z),lon,lat,
       height:round(h),mode:m.mode,speed:round(v),vertical:round(m.vel.y),ground:m.grounded,
       anchor:a?.buildingId,age:a&&round(a.age),tension:a&&round(a.tension),bendCount:a?.bends?.length??0,
       obstructed:!!(blocked&&blocked.t<.998),low,under,traffic,moving,visible,
       nearestMoving:nearest<Infinity?round(Math.sqrt(nearest)):null,
       cars:street.traffic.cars.length,people:street.people.people.length,
       detail:!!g.world.tileAt(x,z),pending:g.world.pending,warnings:g.world.warnings,
       draws:r.render.calls,triangles:r.render.triangles,rafMS:prev==null?null:round(now-prev),submitMS:round(submitMS)})
     prev=now
   }
   if(end===540){
     if(held){
       event('ShiftLeft',false)
       actions.push({at:end,code:'ShiftLeft',held:false})
     }
     event('KeyW',false)
     actions.push({at:end,code:'KeyW',held:false})
   }
   return {frames,actions}
 },{offset:frames.length,end,serial:setup.serial,active:actions.findLast(a=>a.code==='ShiftLeft')})
 const shots=(process.env.TRAFFIC_SHOTS||'90,154,169,178,280,300,370,455,520').split(',').map(Number)
 for(const end of [...new Set([...shots,540])].sort((a,b)=>a-b)){
   if(!Number.isInteger(end)||end<1||end>540)throw Error('Invalid capture tick '+end)
   const chunk=await capture(end)
   frames.push(...chunk.frames);actions.push(...chunk.actions)
   await shot('traffic-'+end)
 }
 const stats=values=>{
   const a=values.filter(v=>v!=null).sort((a,b)=>a-b)
   const q=p=>a[Math.ceil(p*a.length)-1]
   return {n:a.length,min:a[0],mean:a.reduce((s,v)=>s+v,0)/a.length,p50:q(.5),p95:q(.95),p99:q(.99),max:a.at(-1)}
 }
 const low=frames.filter(f=>f.low)
 const passes=low.filter(f=>f.under)
 const moving=passes.filter(f=>f.under.speed>1)
 const distinct=a=>new Set(a.map(f=>f.under.id)).size
 const end=frames.at(-1),raf=stats(frames.map(f=>f.rafMS))
 const report={simHz:60,seconds:end.seconds,distanceM:Math.hypot(end.x-setup.start.x,end.z-setup.start.z),
   lowSwingFrames:low.length,lowWithMovingWithin18m:low.filter(f=>f.moving).length,
   overVehicles:distinct(passes),overMovingVehicles:distinct(moving),
   clearanceM:stats(passes.map(f=>f.under.clearance)),speed:stats(low.map(f=>f.speed)),
   airborneHeight:stats(frames.map(f=>f.height)),groundFrames:frames.filter(f=>f.ground).length,
   lineObstructions:frames.filter(f=>f.obstructed).length,missingDetail:frames.filter(f=>!f.detail).length,
   warnings:end.warnings,renderHz:1000/raf.mean,rafMS:raf,submitMS:stats(frames.map(f=>f.submitMS)),
   over33ms:frames.filter(f=>f.rafMS>33.5).length,setup,actions,passes:passes.map(f=>[f.i+1,f.under,f.tension,f.visible]),
   phases:frames.filter((f,i)=>!i||f.mode!==frames[i-1].mode),end}
 log('traffic',report);log('trace',frames)
 if(report.warnings||report.missingDetail||report.lineObstructions||report.groundFrames||
    low.length<240||report.lowWithMovingWithin18m<30||report.distanceM<250)
   throw Error('Incomplete low swing. See traffic.json')
}
