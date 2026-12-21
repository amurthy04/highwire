import fs from 'node:fs'
import * as T from 'three'
import {WebGLProgram} from 'three/src/renderers/webgl/WebGLProgram.js'
import {carMaterial} from '../../../src/street/motorFinish.ts'
import {motorDepth} from '../../../src/street/motorDynamics.ts'
const mode=process.argv[2]??'edit'
for(const q of ['high','medium','low']){
 for(const lod of q==='low'?['road']:['road','coach','glass','depth'])for(const lighting of [0,1,2]){
  const material=lod==='depth'?motorDepth():carMaterial(new T.Texture(),new T.Texture(),q,lod)
  const m={...T.ShaderLib[lod==='depth'?'depth':'lambert'],uniforms:{},defines:{}}
  material.onBeforeCompile(m)
  const lights=lighting>0
  const shadow=lighting>1&&q!=='low'
  const params={defines:m.defines,vertexShader:m.vertexShader,fragmentShader:m.fragmentShader,shaderType:material.type,shaderName:'motor',precision:'highp',fog:true,useFog:true,fogExp2:true,outputColorSpace:T.SRGBColorSpace,toneMapping:T.ACESFilmicToneMapping,numDirLights:lights?1:0,numPointLights:0,numSpotLights:0,numSpotLightMaps:0,numSpotLightShadowsWithMaps:0,numRectAreaLights:0,numHemiLights:lights?1:0,numDirLightShadows:shadow?1:0,numSpotLightShadows:0,numPointLightShadows:0,numClippingPlanes:0,numClipIntersection:0,shadowMapEnabled:shadow,shadowMapType:T.PCFSoftShadowMap,opaque:!material.transparent,instancing:true,instancingColor:true}
  if(lod==='depth'){Object.assign(params,{useDepthPacking:true,depthPacking:T.RGBADepthPacking,fog:false,useFog:false,numDirLights:0,numDirLightShadows:0,numHemiLights:0,shadowMapEnabled:false,outputColorSpace:T.LinearSRGBColorSpace,toneMapping:T.NoToneMapping})}
  const gl={VERTEX_SHADER:'vert',FRAGMENT_SHADER:'frag',createProgram(){return {}},createShader:k=>k,shaderSource(k,src){fs.writeFileSync('tests/street/.motor-lab/'+mode+'-'+q+'-'+lod+'-'+lighting+'.'+k,src)},compileShader(){},attachShader(){},linkProgram(){}}
  new WebGLProgram({getContext:()=>gl},'motor',params,{})
 }
}
