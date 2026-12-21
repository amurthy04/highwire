import * as THREE from 'three'
/**
 * Lighting reference for all renderers. World-space direction TO sun.
 * Golden hour facing down the avenues. All RGB constants are sRGB.
 */
export const SUN = new THREE.Vector3(-.77,.22,.42).normalize()
export const SUN_COLOR = 0xffd9ab
export const SUN_POWER = 3.5
export const SKY_COLOR = 0xc2dcff
export const GROUND_COLOR = 0x99837b
export const HEMI_POWER = 1.62
export const FOG_COLOR = 0xc0d2e3
export const FOG_DENSITY = 0.000265
export const EXPOSURE = 0.96
export type Quality = 'low'|'medium'|'high'
export function createLights(scene:THREE.Scene) {
  const key=new THREE.DirectionalLight(SUN_COLOR,SUN_POWER)
  const hemi=new THREE.HemisphereLight(SKY_COLOR,GROUND_COLOR,HEMI_POWER)
  key.position.copy(SUN).multiplyScalar(400)
  key.castShadow=true
  Object.assign(key.shadow.camera, { left:-188, right:188, top:188, bottom:-188, near:1,far:840 })
  key.shadow.mapSize.set(2048,2048)
  key.shadow.bias=-0.00015
  key.shadow.normalBias=0.22
  key.shadow.camera.updateProjectionMatrix()
  scene.add(key,key.target,hemi)
  scene.fog=new THREE.FogExp2(FOG_COLOR,FOG_DENSITY)
  scene.background=new THREE.Color(FOG_COLOR)
  scene.environmentIntensity=.42
  return {key,hemi}
}
/** Shared by the sky, roads, building interiors, rivers and weather. */
export const lightCycle = { night:{value:0}, storm:{value:0}, wet:{value:0} }
/** Radiance maps and time are shared by the dome and the window shaders. */
export const skyCycle = {
  dusk:{value:0},
  uCloud:{value:null as THREE.Texture|null},
  uGold:{value:null as THREE.Texture|null},
  uStorm:{value:null as THREE.Texture|null},
  clock:{value:0}
}
