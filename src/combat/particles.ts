import {
  AdditiveBlending, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, ShaderMaterial, Vector3,
} from 'three'
import type { Object3D } from 'three'
import { lightCycle, SUN } from '../environment'

const vertexShader = /* glsl */`
attribute vec4 endpointA;
attribute vec4 endpointB;
attribute vec4 tint;
varying vec2 vCoord;
varying vec4 vColor;
varying float vKind;
uniform float invHeight;
uniform vec3 sun;
varying vec4 vLobe;
varying vec3 vFiber;
void main() {
  vec3 a = (modelViewMatrix * vec4(endpointA.xyz, 1.)).xyz;
  vec3 b = (modelViewMatrix * vec4(endpointB.xyz, 1.)).xyz;
  vCoord = position.xy;
  vColor = tint;
  bool silk = endpointB.w < 0.;
  vKind = silk ? 5. : endpointB.w;
  vLobe = vec4(0.);
  vFiber = vec3(0.);
  float radius = max(endpointA.w, -a.z * .00063);
  vec3 p = a;
  if (silk) {
    float t = .5 + vCoord.x*.5;
    p = mix(a,b,t);
    float pixel = 2.*max(.1,-p.z)*invHeight/projectionMatrix[1][1];
    float r = mix(endpointA.w,-endpointB.w,t)/pixel;
    vec3 axis = b-a;
    axis *= inversesqrt(max(1.e-12,dot(axis,axis)));
    vec3 eye = -p * inversesqrt(max(1.e-8,dot(p,p)));
    vec3 side = cross(eye,axis);
    if(dot(side,side)<1.e-8) side = vec3(1.,0.,0.);
    side = normalize(side);
    vec3 front = cross(axis,side);
    vec3 light = mat3(viewMatrix)*sun;
    vec3 halfway = light+eye;
    halfway *= inversesqrt(max(1.e-7,dot(halfway,halfway)));
    vLobe = vec4(dot(side,light),dot(front,light),dot(side,halfway),dot(front,halfway));
    // Slight overlap at joins keeps the inner edges of tight bends continuous.
    p += side*(r+.66)*pixel*vCoord.y + axis*pixel*(.083*r+.13)*vCoord.x;
    vCoord = vec2(r, (r+.66)*vCoord.y);
    vFiber = p;
  } else if (vKind < .5 || vKind == 3.) {
    vec2 delta = b.xy - a.xy;
    vec2 axis = length(delta) < .00001 ? vec2(1.,0.) : normalize(delta);
    p = mix(a, b, vCoord.x * .5 + .5);
    vec2 normal = vec2(-axis.y, axis.x);
    p.xy += (normal * vCoord.y + axis * vCoord.x * .22) * radius;
  } else {
    vec2 span = vKind == 4. ? vec2(2.9, .32) : vec2(1.);
    p.xy += vCoord * span * radius;
  }
  gl_Position = projectionMatrix * vec4(p, 1.);
}
`
const fragmentShader = /* glsl */`
varying vec2 vCoord;
varying vec4 vColor;
varying float vKind;
varying vec4 vLobe;
varying vec3 vFiber;
uniform float night,storm,wet;
float hash(vec2 uv) {
  vec3 a = fract(vec3(uv.xyx) * vec3(.1031,.11369,.13787));
  a += dot(a, a.yzx + 19.19);
  return fract((a.x + a.y) * a.z);
}
float noise(vec2 v) {
  vec2 i=floor(v), f=fract(v);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main() {
  float mode = floor(vKind + .5);
  vec3 c = vColor.rgb;
  float m = 1.;
  if (mode < .5 || mode == 3.) {
    float edge = 1. - abs(vCoord.y);
    m = .31 * edge * edge + smoothstep(.61, 1., edge);
    if (mode == 3.) m *= 1. - smoothstep(-.93, 1., vCoord.x);
    c += .24 * pow(edge, 10.);
  } else if (mode == 5.) {
    // Integrate the tapered strand over one pixel, including its fine tips.
    float r=vCoord.x;
    m=clamp(min(2.*r,r+.55-abs(vCoord.y)),0.,1.);
    float u=clamp(vCoord.y/max(.83,r),-1.,1.);
    vec2 n=vec2(u,sqrt(max(0.,1.-u*u)));
    float sunlight=max(0.,dot(n,vLobe.xy));
    float glint=pow(clamp(dot(n,vLobe.zw),0.,1.),21.+17.*wet);
    float along=dot(vFiber,vec3(17.0,53.0,37.0));
    float thread=along+u*15.;
    float detail=1.-smoothstep(.55,2.65,fwidth(thread));
    float fine=detail*(.16*cos(thread)+.055*cos(thread*1.59+along));
    float grazing=.7+.3*cos(along*.73+u*2.);
    c *= vec3(.326,.347,.383)*(.38+.74*n.y+fine)+vec3(.31,.258,.19)*sunlight;
    c += vec3(.41,.37,.294)*glint*(.83+.38*wet)*grazing;
    c *= mix(vec3(1.),vec3(.39,.54,.72),night)*(1.-storm*.16);
  } else {
    float rr = dot(vCoord, vCoord);
    if (rr > 1.) discard;
    if (mode == 2.) {
      vec2 u = vCoord * 3.3;
      float cloud = noise(u) * .62 + noise(u*2.2) * .25 + noise(u*5.)*.13;
      m = smoothstep(.1, .76, cloud) * (1.-smoothstep(.02,1.,rr));
    } else if (mode == 4.) {
      m = exp(-4.6 * vCoord.x * vCoord.x - 17. * vCoord.y * vCoord.y) * (1. - rr);
    } else {
      m = .56 * exp(-6.4 * rr) + .81 * exp(-46. * rr) + .19 * (1. - rr) * (1. - rr);
    }
  }
  gl_FragColor = vec4(c, clamp(m * vColor.a, 0., 1.));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const scratch = new Color()
const colorLut = new Map<number, Color>()
function tint(color: number) {
  let c = colorLut.get(color)
  if (!c) {
    c = scratch.setHex(color).clone()
    colorLut.set(color, c)
  }
  return c
}

/**
 * One instanced draw for all luminous particles, one for the smoke and web silk.
 * Coordinates are rebased around the hero before conversion to float32.
 */
export class ParticleLayer {
  private readonly geometry = new InstancedBufferGeometry()
  private readonly a: InstancedBufferAttribute
  private readonly b: InstancedBufferAttribute
  private readonly tint: InstancedBufferAttribute
  private readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private count = 0
  private drawn = false

  constructor(parent: Object3D, readonly capacity: number, emissive = true) {
    this.geometry.setAttribute('position', new Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3))
    this.geometry.setIndex([0,1,2,0,2,3])
    const create = (name: string) => {
      const attr = new InstancedBufferAttribute(new Float32Array(4 * capacity), 4)
      attr.setUsage(DynamicDrawUsage)
      this.geometry.setAttribute(name, attr)
      return attr
    }
    this.a = create('endpointA')
    this.b = create('endpointB')
    this.tint = create('tint')
    this.geometry.instanceCount = 0
    const mat = new ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      uniforms: { ...lightCycle, sun: {value:SUN}, invHeight: {value:1/800} },
      side: DoubleSide, blending: emissive ? AdditiveBlending : NormalBlending,
    })
    mat.forceSinglePass = true
    this.mesh = new Mesh(this.geometry, mat)
    this.mesh.name = emissive ? 'Light and electricity' : 'Silk and vapor'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = emissive ? 24 : 22
    this.mesh.visible = false
    if (!emissive) this.mesh.onBeforeRender = renderer => {
      const h = renderer.getRenderTarget()?.height ?? renderer.domElement.height
      mat.uniforms.invHeight.value = 1 / Math.max(1,h)
    }
    this.mesh.onAfterRender = () => { this.drawn = true }
    parent.add(this.mesh)
  }

  begin(origin: Vector3) {
    this.mesh.position.copy(origin)
    this.count = 0
  }

  private add(start: Vector3, end: Vector3, color: number, radius: number, alpha: number, strength: number, mode: number, tipRadius = radius) {
    if (this.count >= this.capacity || alpha <= .001 || radius <= 0) return
    const i = this.count++
    const o = this.mesh.position
    const c = tint(color)
    this.a.setXYZW(i, start.x-o.x, start.y-o.y, start.z-o.z, radius)
    // Negative values are reserved for the far radius of a silk filament.
    this.b.setXYZW(i, end.x-o.x, end.y-o.y, end.z-o.z, mode===5 ? -Math.max(.00001,tipRadius) : mode)
    this.tint.setXYZW(i, c.r*strength, c.g*strength, c.b*strength, alpha)
  }

  line(start: Vector3, end: Vector3, color: number, width: number, alpha = 1, strength = 1, kind = 0, tipWidth = width) {
    this.add(start, end, color, width, alpha, strength, kind, tipWidth)
  }
  glow(p: Vector3, color: number, radius: number, alpha = 1, strength = 1, kind = 1) {
    this.add(p, p, color, radius, alpha, strength, kind)
  }

  finish(warm = false) {
    // compileAsync prepares programs, but the renderer sets up instancing
    // and blend state on first submission. Prime during the loading frame
    // with one transparent, depth-write-disabled point at the player.
    if (warm && !this.drawn && !this.count) {
      this.a.setXYZW(0,0,0,0,0)
      this.b.setXYZW(0,0,0,0,0)
      this.tint.setXYZW(0,0,0,0,0)
      this.count = 1
    }
    this.geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
    if (!this.count) return
    for (const attr of [this.a,this.b,this.tint]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, this.count * 4)
      attr.needsUpdate = true
    }
  }

  dispose() {
    this.mesh.removeFromParent()
    this.geometry.dispose()
    this.mesh.material.dispose()
  }
}
