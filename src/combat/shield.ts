import { AdditiveBlending, Mesh, ShaderMaterial, SphereGeometry } from 'three'
import type { Fighter } from './actors'
import type { Object3D } from 'three'

const vertex = /* glsl */`
varying vec3 vNormal;
varying vec3 vPoint;
varying vec2 vUV;
void main() {
  vec4 p = modelViewMatrix * vec4(position,1.);
  vNormal = normalize(normalMatrix * normal);
  vPoint = -p.xyz;
  vUV = uv;
  gl_Position = projectionMatrix * p;
}
`
const fragment = /* glsl */`
varying vec3 vNormal;
varying vec3 vPoint;
varying vec2 vUV;
uniform float clock;
uniform float strength;
uniform float flash;
float hex(vec2 p) {
  p = abs(p);
  return max(dot(p, vec2(.8660254,.5)), p.y);
}
void main() {
  float rim = pow(1. - max(0.,dot(normalize(vNormal),normalize(vPoint))), 2.9);
  vec2 uv = vec2(vUV.x * 34.641, vUV.y * 10.);
  uv.y += clock * .29;
  vec2 cell = vec2(1.73205,1.);
  vec2 p = mod(uv,cell) - cell*.5;
  vec2 q = mod(uv+cell*.5,cell)-cell*.5;
  float d = min(hex(p),hex(q));
  float line = smoothstep(.472,.494,d);
  float scan = .5 + .5 * sin(vUV.y*28.-clock*3.2+vUV.x*6.283);
  float alpha = .016 + .285*rim + line*(.029+.206*rim+.051*scan) + flash * (.08 + .39*line);
  vec3 tint = mix(vec3(.035,.66,.19),vec3(.22,1.44,.7),scan);
  gl_FragColor = vec4(tint,alpha*(.27+.73*strength));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** One translucent front shell. A moving wire pattern indicates barrier integrity. */
export class Barrier {
  private readonly uniforms = { clock: { value: 0 }, strength: { value: 1 }, flash: { value: 0 } }
  private readonly mesh = new Mesh(new SphereGeometry(1, 48, 32), new ShaderMaterial({
    vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  }))

  constructor(parent: Object3D) {
    this.mesh.name = 'Spell barrier'
    this.mesh.renderOrder = 23
    this.mesh.position.y = -.174
    parent.add(this.mesh)
  }

  update(e: Fighter) {
    this.mesh.visible = e.shield > 0
    this.uniforms.clock.value = e.elapsed
    this.uniforms.strength.value = e.shield
    this.uniforms.flash.value = e.recoil
    const pulse = .027 * Math.sin(e.elapsed * 3.51)
    this.mesh.scale.set(1.16 + pulse, 1.47 + pulse, 1.16 + pulse)
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
