import type {Weather} from './sky'
const ramp=(x:number,a:number,b:number)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
/** A compressed 24-minute lighting sequence. One azimuth keeps the
 * offline visibility solution consistent with the direct-light shadows. */
export function weatherAt(w:Weather,seconds:number){
  if(w!=='cycle')return {night:+(w==='night'||w==='thunder'),rain:+(w==='rain'||w==='thunder'),gold:w==='fog'?.33:+(w==='sunset')}
  const t=((seconds%1440)+1440)%1440/60
  const night=ramp(t,8.4,10.5)*(1-ramp(t,18,20.4))
  const gold=ramp(t,6,8)*(1-ramp(t,9,10.4))+ramp(t,18.3,20.3)*(1-ramp(t,20.3,22.4))
  const rain=ramp(t,3.4,4.1)*(1-ramp(t,4.5,5.8))*.82+ramp(t,12,13.8)*(1-ramp(t,15.1,16.7))
  return {night,rain,gold}
}
export function wetRoad(wet:number,rain:number,night:number,dt:number){
  const tau=rain>wet?6:52+54*night
  return wet+(rain-wet)*(-Math.expm1(-dt/tau))
}
