import { distanceSq } from './math'

/** Pedestrianized Broadway, Washington Square and the Princeton campus have
 * very different street use to residential paths with the same OSM tag. */
export function footTraffic(x:number,z:number) {
  if(z< -760&&z> -1320&&Math.abs(x+.42*(z+1050)+7)<67)return 1
  if(distanceSq(x,z,-990,1961)<145**2)return .72
  if(distanceSq(x,z,-56854,44409)<236**2)return .73
  if(distanceSq(x,z,-714,4820)<181**2)return .61
  return 0
}

/** Tentative cart positions along actual plaza edges. The same obstruction
 * checks apply here as for other placements. The third value faces customers. */
export const carts=[
  [33.1,-1126.4,-1.08], [18.4,-1102.1,-1.22], [47.6,-1164.2,1.94],
  [-20.9,-954.5,-1.15], [-47.9,-890.3,1.82], [-28.3,-928.2,1.87],
  [-56894.8,44311.3,2.84],[-56810.2,44289.2,-.37],
  [-917,1931,-1.36],[-1040,2010,1.8],
]
