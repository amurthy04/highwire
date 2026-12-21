import assert from 'node:assert/strict'
export default async function run(page,shot){
 const prefix=process.env.PFX||'volume'
 const states=(process.env.SKIES||'afternoon,fog,sunset,night,rain').split(',')
 const info=await page.evaluate(()=>{
  const g=window.highwire,r=g.film.renderer
  return {preset:g.preset,cinematic:g.cinematic,shadow:g.sky.key.shadow.mapSize.width,HDR:g.film.useHDR,
  volume:g.film.column?.width,samplers:r.capabilities.maxTextures,area:g.canvas.width*g.canvas.height}
 })
 console.log('FORMAT',info)
 if(process.env.Q==='cinematic'){
  assert.equal(info.cinematic,true);assert.equal(info.shadow,4096);assert.ok(info.volume);assert.ok(info.HDR)
 }
 for(const weather of states){
  const record=await page.evaluate(w=>{
    const g=window.highwire
    g.settings.weather=w
    g.sky.set(w,true)
    if(g.hud.enabled)g.command('hud')
    g.film.reset()
    g.tick(1/60,true)
    return [w,g.sky.haze,g.film.air?.uniforms.uDensity.value,g.sky.key.shadow.map?.texture?.id,g.film.renderer.getContext().getError()]
  },weather)
  console.log('RENDER',record)
  await shot(prefix+'-'+weather)
 }
}
