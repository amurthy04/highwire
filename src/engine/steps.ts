import type {Control} from './input'

/** Choose one action per press of E / Y. An encounter can begin or end
 * between two substeps while the button is still held. Only a fresh press
 * can redirect the free hand or spend energy on a snare. */
export class WebButton {
  private target?:'rope'|'combat'
  switch(input:Pick<Control,'snare'|'swing'>,inCombat:boolean){
    if(!input.snare)this.target=undefined
    else this.target??=input.swing&&!inCombat?'rope':'combat'
    return this.target==='rope'
  }
  reset(){this.target=undefined}
}

/** Steering and constraint solving need the same clock. In particular the
 * press that crosses an apex must not receive an entire 30 Hz camera turn
 * before the web gets its first 120 Hz physics step. Keep short input edges
 * latched until the controller has seen them. Fractional slices consume
 * actual elapsed time, including high-refresh displays and late frames. */
export function controlsAtPhysicsRate(dt:number,input:Control,advance:(seconds:number)=>boolean|void){
  if(!Number.isFinite(dt)||dt<=0)return
  const n=Math.max(1,Math.ceil(dt*120-1e-9))
  const step=dt/n
  const {yaw,pitch,zoom}=input
  // Analog/cursor movement is a delta. Actions and directions are states.
  input.yaw=yaw/n
  input.pitch=pitch/n
  input.zoom=zoom/n
  try{
    for(let i=0;i<n;i++)if(advance(step)===false)break
  }finally{
    input.yaw=yaw
    input.pitch=pitch
    input.zoom=zoom
  }
}
