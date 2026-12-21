import assert from 'node:assert/strict'
export default async function checkRain(page,shot) {
 const name=process.env.PFX||'raincheck'
 const passes=+(process.env.NF||2)
 const warnings=[]
 page.on('console',m=>{if(m.type()==='error')warnings.push(m.text().slice(0,600))})
 await page.evaluate(async()=>{
  const g=window.highwire, {PICKS}=await import('/src/game/places.ts')
  g.patrol.free()
  g.settings.weather='thunder'
  await g.travel({...PICKS[2],street:true})
  g.sky.set('thunder',true)
  if(g.hud.enabled)g.command('hud')
 })
 const pose=async n=>page.evaluate(([n,passes])=>{
  const g=window.highwire,c=g.chase.lens,film=g.film
  const player=g.motion.pos
  if(n===0){
   for(let j=0;j<6;j++)g.tick(1/60,false)
  }else{
   g.settings.focus=false;g.settings.blur=false
   // Reverse the plaza view to include traffic, reflections and crosswalks.
   const forward=g.motion.forward.clone()
   const lateral=forward.clone().set(-forward.z,0,forward.x).normalize()
   c.position.copy(player).addScaledVector(forward,11.5).addScaledVector(lateral,6.7)
   c.position.y+=1.03
   const at=player.clone().addScaledVector(forward,-1.8)
   at.y+=1.8
   c.lookAt(at);c.updateProjectionMatrix();c.updateMatrixWorld(true)
   g.sky.update(0,player,c)
  }
  film.reset()
  for(let i=0;i<passes;i++)g.draw(1/60)
  // Sample the lower half of the ungraded HDR buffer to check surface tags.
  const t=film.master,rows=Math.floor(t.height/2)
  const pixels=new Uint16Array(4*t.width*rows)
  film.renderer.readRenderTargetPixels(t,0,0,t.width,rows,pixels)
  let pixelsMarked=0,range=[65535,0]
  for(let i=3;i<pixels.length;i+=4) {
    const alpha=pixels[i]
    if((alpha&0x8000)===0||alpha===32768)continue
    pixelsMarked++
    range[0]=Math.min(range[0],alpha)
    range[1]=Math.max(range[1],alpha)
  }
  return {camera:c.position.toArray(),pixelsMarked,range,coverage:pixelsMarked/(t.width*rows)}
 },[n,passes])
 for(let i=0;i<+(process.env.COUNT||2);i++){
   const data=await pose(i)
   console.log('Reflection mask',i,data)
   await shot(name+'-'+(i?'plaza':'rain'))
   assert.deepEqual(warnings,[])
   if(!i)assert.ok(data.coverage>.02&&data.range[1]>data.range[0])
 }
}
