import colours from './averages.json'

/** Each 2×4 sample is the linear-light area average of opaque cladding
 * and glazing for one atlas bay. A WebGL2 implementation guarantees only
 * 16 fragment samplers, all already in use on the shadowed city material.
 * Store the former 8×16 lookup in 64 uvec4s and reserve its sampler for
 * aerial imagery. A pair has 16 bits per channel, including coverage. */
const average=new Uint32Array(64*4)
for(let j=0;j<128;j++){
  const offset=(j%64)*4+(j>=64?2:0)
  for(let channel=0;channel<4;channel++){
    const sample=colours[4*j+channel]/255
    const linear=channel===3?sample:sample<=.04045?sample/12.92:((sample+.055)/1.055)**2.4
    average[offset+(channel>>1)]|=Math.round(65535*linear)<<((channel&1)*16)
  }
}
export const panelAverages={value:average}
