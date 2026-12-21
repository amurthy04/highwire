import {PICKS} from './places'
import type {Point2} from '../world/spatial'

export interface ArrivalView {
  /** Footpath search centre. The map pin stays at the actual POI. */
  path:Point2
  /** Architectural focus and starting elevation for the player's own camera. */
  look:Point2
  pitch:number
}

const approach=(x:number,z:number,aimX:number,aimZ:number,pitch:number):ArrivalView=>({
  path:{x,z},look:{x:aimX,z:aimZ},pitch
})

// Pick a trail with enough setback to see each tower from the ground. These
// points never move an objective, create a path or override collision tests.
const views:[Point2,ArrivalView][]=[
 [PICKS[8],approach(-56872.55,44354.8,-56854,44409.4,.095)], // Nassau Hall, College Walk
 [PICKS[9],approach(-210944.8,-188716.2,-210944.5,-188796.5,.166)], // Ho Plaza
 [PICKS[10],approach(1983.92,-6593.62,2014.275,-6648.325,.184)], // Low Plaza
 [PICKS[11],approach(-983.1,1939,-962.031,1906.813,.113)], // Washington Square
 [PICKS[12],approach(-4912.6,6654.6,-4965.5,6572,.373)], // Fort Wood
 [PICKS[13],approach(-4483.4,5423.5,-4542.8,5476.45,.068)], // Ellis Island
]
export function arrivalView(pin:Point2) {
  for(const [key,view] of views)if((key.x-pin.x)**2+(key.z-pin.z)**2<.35**2)return view
  return undefined
}
