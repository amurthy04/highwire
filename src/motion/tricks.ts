import type {MotionInput,MotionState} from './types'

export type TrickForm='tuck'|'layout'|'roll'|'twist'|'pike'|'star'
export type TrickChoice={
  axis:MotionState['trickAxis']
  form:TrickForm
  spin:-1|0|1
  label:string
  duration:number
}

/** Sample intent before steering mixes in a forward component or the
 * web spool consumes the back input. Joystick diagonals are deliberate. */
export function trickChoice(input:MotionInput,repeat:number):TrickChoice {
  const dx=input.forward.x,dz=input.forward.z
  const scale=Math.max(.0001,Math.hypot(dx,dz))
  const lateral=input.horizontal??(dx*input.move.z-dz*input.move.x)/scale
  const along=input.vertical??(dx*input.move.x+dz*input.move.z)/scale
  const side=lateral<0?-1:1
  const right=side>0
  const forward=along>.35
  const alternating=repeat%2===1
  if(Math.abs(lateral)>.39){
    if(Math.abs(along)>.36)return {
      axis:forward?'forward':'back',form:'twist',spin:side,
      label:(right?'Right ':'Left ')+(forward?'corkscrew':'twisting backflip'),duration:.826
    }
    return {
      axis:right?'right':'left',spin:side,form:alternating?'star':'roll',
      label:(right?'Right ':'Left ')+(alternating?'aerial':'barrel roll'),duration:alternating?.738:.58
    }
  }
  if(forward)return {
    axis:'forward',form:alternating?'pike':'tuck',spin:0,
    label:alternating?'Forward pike':'Frontflip',duration:alternating?.727:.641
  }
  const open=along<-.36?!alternating:alternating
  return {axis:'back',form:open?'layout':'tuck',spin:0,
    label:open?'Layout backflip':'Backflip',duration:open?.782:.675}
}
