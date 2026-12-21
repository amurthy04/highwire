import * as THREE from 'three'
import {REFLECTION_WIDTH,REFLECTION_HEIGHT} from './reflections'
import {SUN, type Quality} from '../environment'
import type {HorizonJob,HorizonResult} from './horizon'

/**
 * Coarse, sun-aligned elevation/occlusion field shared by buildings and streets.
 * Keep these uniform objects by reference when using onBeforeCompile. The
 * textured area follows the player, with unoccluded lighting outside it.
 */
const neutral = new THREE.DataTexture(new Uint8Array(4), 1, 1)
neutral.needsUpdate = true
export const districtUniforms = {
  uDistrictMap: { value: neutral as THREE.Texture },
  uDistrictPlanes: { value: neutral as THREE.Texture },
  uDistrictOrigin: { value: new THREE.Vector4() },
  uDistrictFloor: { value: 0 }
}

export const districtGLSL = /* glsl */ `
uniform sampler2D uDistrictMap;
uniform sampler2D uDistrictPlanes;
uniform vec4 uDistrictOrigin;
uniform float uDistrictFloor;

// The first axis runs down-sun. zw is a direction divided by world extent.
vec2 districtUV(vec2 worldXZ) {
    vec2 p = worldXZ - uDistrictOrigin.xy;
    return vec2(dot(p, uDistrictOrigin.zw),
                dot(p, vec2(-uDistrictOrigin.w, uDistrictOrigin.z))) + 0.5;
}

// Returns [ambient, direct] multipliers. r = elevation, g = directional
// horizon height, b = mean surrounding height, a = parcel variation.
vec2 districtLight(vec3 worldPosition) {
    vec2 uv = districtUV(worldPosition.xz);
    vec2 edge = abs(uv - 0.5);
    float weight = 1.0 - smoothstep(0.395, 0.5, max(edge.x, edge.y));
    vec3 f = texture2D(uDistrictMap, uv).rgb;
    float level = max(0.0, worldPosition.y - uDistrictFloor);
    float enclosure = max(0.0, f.b * 255.0 - level - 1.5);
    float blocked = smoothstep(1.0, 5.0, f.g * 510.0 - level);
    return vec2(1.0) - weight * vec2(0.56 * enclosure / (20.0 + enclosure), 0.96 * blocked);
}
`

export class District {
  private texture?:THREE.DataTexture
  private planes?:THREE.DataTexture
  private field?:HorizonJob
  private cameraX?:number
  private cameraZ?:number
  private dirty=false
  pending=false

  position(x:number,z:number) {
    this.cameraX=x
    this.cameraZ=z
    if (!this.field || (x-this.field.x)**2+(z-this.field.z)**2>205**2) this.dirty=true
  }

  changed(x?:number,z?:number) {
    this.dirty=true
    this.cameraX??=x
    this.cameraZ??=z
  }

  request(worker:Worker, quality:Quality) {
    if (!this.dirty || this.pending || this.cameraX==null || this.cameraZ==null) return
    const length=Math.sqrt(SUN.x**2+SUN.z**2)
    const ux=-SUN.x/length, uz=-SUN.z/length
    const resolution=quality==='high'?1536:quality==='medium'?1024:640
    const size=quality==='high'?2688:quality==='medium'?2304:1600
    // Snap along the sunlight axes to keep every texel stationary between
    // refreshes, even while the hero travels at high speed.
    const step=size/resolution*64
    const sx=Math.round((this.cameraX*ux+this.cameraZ*uz)/step)*step
    const sz=Math.round((this.cameraZ*ux-this.cameraX*uz)/step)*step
    const x=sx*ux-sz*uz,z=sx*uz+sz*ux
    this.field={kind:'horizon',x,z,ux,uz,resolution,size,slope:SUN.y/length}
    this.dirty=false
    this.pending=true
    worker.postMessage(this.field)
  }

  accept(result:HorizonResult) {
    const {x,z,ux,uz,size,floor,pixels,resolution:n}=result
    let t=this.texture
    if (!t) {
      this.texture=t=new THREE.DataTexture(pixels,n,n)
      t.magFilter=t.minFilter=THREE.LinearFilter
    } else t.image.data=pixels
    t.needsUpdate=true
    if(result.planes) {
      const q=this.planes??(this.planes=new THREE.DataTexture(result.planes,REFLECTION_WIDTH,REFLECTION_HEIGHT,THREE.RGBAFormat,THREE.FloatType))
      q.image.data=result.planes
      q.needsUpdate=true
      districtUniforms.uDistrictPlanes.value=q
    }
    districtUniforms.uDistrictMap.value=t
    districtUniforms.uDistrictOrigin.value.set(x,z,ux/size,uz/size)
    districtUniforms.uDistrictFloor.value=floor
    this.pending=false
  }

  dispose() {
    if (this.texture===districtUniforms.uDistrictMap.value) {
      districtUniforms.uDistrictMap.value=neutral
      districtUniforms.uDistrictPlanes.value=neutral
      districtUniforms.uDistrictOrigin.value.set(0,0,0,0)
      districtUniforms.uDistrictFloor.value=0
    }
    this.planes?.dispose()
    this.planes=undefined
    this.texture?.dispose()
    this.texture=undefined
    this.pending=false
  }
}
