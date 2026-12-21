import { Vector4 } from 'three'
import type { Rig } from './rigs'

/** Two small, moving area sources at the gauntlets. Do not rebuild
 * every streamed material's lighting program as the fight starts. */
export const gauntletField={uGauntlet:{value:[new Vector4(0,0,0,0),new Vector4(0,0,0,0)]}}
export function lightGloves(rig?:Rig){
 const pair=gauntletField.uGauntlet.value
 pair[0].w=pair[1].w=0
 if(!rig)return
 const e=rig.fighter
 const fade=e.behavior==='finisher'?Math.min(1,Math.max(0,(2.05-e.age)*2.4)):1
 const energy=(5.6+10.3*e.charge+2.74*e.shield+.48*Math.sin(e.elapsed*4.2))*fade
 let j=0
 for(const emitter of rig.emitters){
   if(emitter.role!=='palm'||j===2)continue
   const p=emitter.at
   pair[j++].set(p.x,p.y,p.z,energy)
 }
}
export const gauntletGLSL=/* glsl */`
uniform vec4 uGauntlet[2];
vec3 gloveLight(vec3 p,vec3 N){
 if(uGauntlet[0].w<=.001)return vec3(0.);
 float power=0.;
 for(int i=0;i<2;i++){
   vec3 v=uGauntlet[i].xyz-p;
   float d2=dot(v,v);
   float NoL=max(0.,dot(N,v)*inversesqrt(d2+.036));
   power+=(.064+.936*NoL)*(1.-smoothstep(90.,264.,d2))*uGauntlet[i].w/(1.42+d2);
 }
 return vec3(.139,1.,.536)*power;
}
`
