import assert from 'node:assert/strict'
import {approach,profile} from './photo-study.mjs'
export default async function inspect(p,shot) {
  await approach(p)
  await p.keyboard.press('p')
  await p.waitForSelector('#camera-controls')
  await profile(p,JSON.parse(process.env.VIEW||'{"orbit":3.57,"pitch":0.115,"distance":3.01,"fov":39,"roll":-12,"pan":-0.14,"side":-0.08,"aperture":0.016,"exposure":1.29}'))
  const passes=+(process.env.PASSES||6)
  const size=+(process.env.DIM||1920)
  const any=[]
  for(let i=0;i<passes;i++){
    const status=await p.evaluate(([i,size,script])=>{
      const g=window.highwire,f=g.film
      if(i===0){
        f.reset()
        f.resize(size,Math.round(size*9/16))
        window.failures=0
        window.targets=['master','last','gi','column','bloom']
        if(script)for(const key of script.split(',')){
          const material=g.world.city.material?.[key]
          if(material)material.visible=false
        }
      }
      const camera=g.chase.lens
      f.draw(g.scene,camera,1/60,{index:i,count:32})
      const r=f.renderer
      const results={}
      for(const key of window.targets){
        const t=f[key],N=t.width*t.height
        if(!t)continue
        if(!window.floats||window.floats.length<N*4)window.floats=new Uint16Array(4*N)
        const pixels=window.floats
        r.readRenderTargetPixels(t,0,0,t.width,t.height,pixels)
        let invalid=0,high=0,black=0,first=[]
        for(let k=0;k<N*4;k+=4){
          if((pixels[k]&31744)===31744||(pixels[k+1]&31744)===31744||(pixels[k+2]&31744)===31744) {
            if(!invalid)first=[(k/4)%t.width,t.height-1-Math.floor(k/(4*t.width)),...pixels.slice(k,k+4)]
            invalid++
          }else{
            if((pixels[k]|pixels[k+1]|pixels[k+2])===0)black++
            high=Math.max(high,pixels[k]&32767,pixels[k+1]&32767,pixels[k+2]&32767)
          }
        }
        if(invalid>0)window.failures++
        const report=[invalid,black,Math.round((1+(high%1024)/1024)*2**((high>>10)-15)*100)/100]
        results[key]=first.length?[...report,first]:report
      }
      return results
    },[i,size,process.env.SKIP])
    console.log('FRAME',i,'[invalid,black,peak,first]',JSON.stringify(status))
    for(const [k,r] of Object.entries(status))if(r[0]>0)any.push(k)
  }
  await shot(process.env.PFX||'audit')
  assert.deepEqual([...new Set(any)],[])
}
