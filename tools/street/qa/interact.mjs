import assert from 'node:assert/strict'

export async function interactionChecks(page,tag) {
  const capture=async stage=>page.screenshot({path:'work/street/qa/'+tag+'-'+stage+'.png',timeout:60000})
  const setup=await page.evaluate(()=>{
    const {street,render,pos,camera,log}=window
    const people=street.people.people
    const p=people.filter(q=>q.route.walk>2&&q.attention>.32).sort((a,b)=>a.dist-b.dist)[0]??people[0]
    if(!p)throw Error('No pedestrians')
    const x=p.x,z=p.z,y=p.y
    const fx=-Math.sin(p.yaw),fz=-Math.cos(p.yaw)
    const cam=[x+fx*3.1-fz*.73,y+1.37,z+fz*3.1+fx*.73]
    const target=[x,y+1.02,z]
    const hero=[x+fx*1.33,y+.1,z+fz*1.33]
    log.length=0
    render(cam,target,2,hero)
    const nearby=street.nearby
    const hello=street.greet(false)
    const who=people.find(q=>q.id===hello?.id)
    window.before={x:who?.x,y:who?.y,z:who?.z}
    window.actor=who
    window.sight=[cam,target]
    render(cam,target,56)
    return {nearby,hello,count:people.length,cars:street.traffic.vehicles.length,gesture:who?.gesture,
      intensity:who?.intensity,hero,voices:people.every(q=>q.voice>=q.model%2*.5&&q.voice<(q.model%2+1)*.5)}
  })
  console.log('Interaction smoke test',JSON.stringify(setup))
  assert(setup.hello&&setup.nearby)
  assert.equal(setup.hello.id,setup.nearby.id)
  assert.equal(setup.hello.gesture,setup.gesture)
  assert(setup.intensity>.93)
  assert(setup.voices)
  await capture('wave')
  const photo=await page.evaluate(()=>{
    const {street,render,log,sight,actor}=window
    log.length=0
    const contact=street.greet(true)
    render(...sight,107)
    return {contact,pose:actor.gesture,events:log.slice()}
  })
  console.log('Photo response',JSON.stringify(photo))
  assert.equal(photo.contact.gesture,'selfie')
  assert.equal(photo.pose,'selfie')
  assert.equal(photo.events.filter(e=>e.kind==='shutter').length,1)
  await capture('photo')
  const evacuation=await page.evaluate(()=>{
    const {street,render,log,sight,actor,before,pos}=window
    log.length=0
    street.react(pos.x,pos.y,pos.z,1.46)
    render(...sight,26)
    return {pose:actor.gesture,stress:actor.stress,events:log.slice()}
  })
  console.log('Alarm',JSON.stringify(evacuation))
  assert(evacuation.stress>1)
  assert.equal(evacuation.pose,'flinch')
  await capture('react')
  const motion=await page.evaluate(()=>{
    const {street,actor,before,pos,camera}=window
    const advance=(n,dt)=>{for(let i=0;i<n;i++)street.update(dt,pos,camera)}
    advance(90,1/60)
    const displacement=Math.hypot(actor.x-before.x,actor.z-before.z)
    const speed=actor.speed
    const tracked=new Map(street.traffic.vehicles.filter(v=>!v.parked).map(v=>[v.id,[v.x,v.z]]))
    let maxPed=0,maxCar=0,invalid=false
    const t=performance.now()
    for(let i=0;i<900;i++) {
      street.update(1/30,pos,camera)
      for(const p of street.people.people) {
        if(![p.x,p.y,p.z,p.yaw,p.look,p.speed,p.pitch].every(Number.isFinite))invalid=true
        maxPed=Math.max(maxPed,p.speed)
      }
      for(const v of street.traffic.vehicles) {
        if(![v.x,v.y,v.z,v.yaw,v.speed,v.pitch,v.roll].every(Number.isFinite))invalid=true
        maxCar=Math.max(maxCar,v.speed)
      }
    }
    const ms=(performance.now()-t)/900
    let moved=0
    for(const car of street.traffic.vehicles) {
      const start=tracked.get(car.id)
      if(start&&Math.hypot(start[0]-car.x,start[1]-car.z)>9)moved++
    }
    return {displacement,speed,ms,maxPed,maxCar,invalid,moved,pop:street.people.people.length,traffic:street.traffic.vehicles.length}
  })
  console.log('31 s simulation',JSON.stringify(motion))
  assert(motion.displacement>1)
  assert(!motion.invalid)
  assert(motion.moved>1)
  assert(motion.maxPed<5&&motion.maxCar<38)
}
