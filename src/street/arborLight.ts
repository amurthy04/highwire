import * as THREE from 'three'
import {lightCycle} from '../environment'
import {streetLight} from './light'
import {BRANCH_ROWS,BranchMotion} from './branch'

type Clock={value:number}
const threshold=.35
type Program=Parameters<THREE.Material['onBeforeCompile']>[0]

/** Use the main view even during the light's depth pass. Only the short
 * segment ending at the suit should open up, never distant scenery. */
export class CanopyView {
  readonly branches=new BranchMotion()
  readonly treeEye={value:new THREE.Vector3()}
  readonly treeSight={value:new THREE.Vector4(0,0,0,0)}
  update(eye:THREE.Vector3,feet?:THREE.Vector3) {
    this.treeEye.value.copy(eye)
    const axis=this.treeSight.value
    if(!feet){axis.set(0,0,0,0);return}
    const x=feet.x-eye.x,y=feet.y+1.07-eye.y,z=feet.z-eye.z
    const length=Math.hypot(x,y,z)
    if(length<.05 || length>16)axis.set(0,0,0,0)
    else axis.set(x/length,y/length,z/length,length)
  }
}

const clearSight=/* glsl */`
  #include <alphatest_fragment>
  vec3 toBranch=vTreeDelta.xyz;
  float range2=dot(toBranch,toBranch);
  if(range2<(treeSight.w+1.)*(treeSight.w+1.)) {
    float along=dot(toBranch,treeSight.xyz);
    // Extend the clear area from a small disc around the lens to a
    // taller one around the suit. Preserve the canopy beyond the player.
    float reach=clamp(along/max(treeSight.w,.05),0.,1.);
    vec3 across=toBranch-treeSight.xyz*along;
    across.y*=1.-.33*reach;
    float inner=.27+.41*reach,outer=.83+.49*reach;
    // Wood is thin enough to frame the player from much closer.
    // Keep continuous branches except directly across the torso.
    if(vTreeDelta.w<0.) {
      inner*=.23;
      outer*=.31;
      across.y*=.65;
    }
    float edge=smoothstep(inner*inner,outer*outer,dot(across,across));
    float endFade=smoothstep(treeSight.w-.22,treeSight.w+.04,along);
    float keep=smoothstep(.16,.96,range2);
    float framing=smoothstep(.05,.38,treeSight.w)*(1.-smoothstep(12.,16.,treeSight.w));
    keep*=mix(1.,edge,framing*(1.-endFade));
    // Stagger the fade by whole shoot. Erode the translucent margins
    // of actual leaves first, so magnified UV texels never become a
    // perforated screen between the lens and the suit.
    float threshold=.25+.43*abs(vTreeDelta.w)+.29*(1.-diffuseColor.a);
    if(keep<threshold)discard;
  }
`

function openSight(shader:Program,view:CanopyView,distant=false) {
  Object.assign(shader.uniforms,{treeEye:view.treeEye,treeSight:view.treeSight})
  if(!distant)Object.assign(shader.uniforms,view.branches.uniforms)
  // These batches have identity model transforms. Subtract the lens
  // from the instance root before adding twig-scale detail, including
  // in the shadow pass where cameraPosition is the sun.
  const shoot=distant?'fract(2.*treeProfile)':'sprout.w>0.?fract(.618034*sprout.y+.17):-.5'
  shader.vertexShader='uniform vec3 treeEye;varying vec4 vTreeDelta;\n'+shader.vertexShader
    .replace('#include <project_vertex>',/* glsl */`
      #include <project_vertex>
      vec3 delta=instanceMatrix[3].xyz-treeEye;
      vTreeDelta=vec4(delta+mat3(instanceMatrix)*transformed,${shoot});
    `)
  shader.fragmentShader='varying vec4 vTreeDelta;uniform vec4 treeSight;\n'+shader.fragmentShader
    .replace('#include <alphatest_fragment>',clearSight)
}

// Stable variation in crown spread and leader height. All passes derive
// the same pair from the untransformed root, including the distant atlas.
const growth = /* glsl */`
  vec2 crownForm(vec2 root,float size) {
    vec2 trait=fract(root.x*vec2(.371,.183)+root.y*vec2(.292,.439));
    float mature=smoothstep(.67,1.18,size);
    vec2 form=vec2(.89,.90)+vec2(.36,.23)*trait+vec2(.19,.18)*mature;
    return mix(vec2(1.),form,smoothstep(.30,.58,size));
  }
`

// A root's packed coordinates match its instance matrix at both tiers.
// Resolve the few moving crowns by root, independent of the draw order.
const flexure=/* glsl */`
  uniform highp sampler2D branchPose;
  uniform vec4 branchRoots[${BRANCH_ROWS}];
  uniform int branchCount;
  attribute vec4 hinge;
  vec4 branchResponse(){
    if(branchCount>0&&hinge.w>0.){
      for(int i=0;i<${BRANCH_ROWS};i++){
        if(i>=branchCount)break;
        vec4 site=branchRoots[i];
        if(all(equal(site.xyz,instanceMatrix[3].xyz)))
          return texelFetch(branchPose,ivec2(int(hinge.w)-1,int(site.w)),0);
      }
    }
    return vec4(0.);
  }
  vec3 branchRotate(vec3 p,vec4 q){
    return p+2.*cross(q.xyz,cross(q.xyz,p)+q.w*p);
  }
  vec3 grownPoint(vec3 p,vec2 form){
    float branch=smoothstep(1.8,4.7,p.y);
    p.xz*=mix(1.,form.x,branch);
    p.y+=branch*(p.y-1.8)*(form.y-1.)*1.22;
    return p;
  }
`

// Compute wind in world space before returning to each rotated instance.
// The woody base stays fixed. A broad gust moves connected branch ends in
// lockstep, while the newest growth responds at a second, faster frequency.
// The shadow pass applies the identical deformation to identical vertices.
const sway = /* glsl */`
  #include <begin_vertex>
  vec2 root=instanceMatrix[3].xz;
  vec2 wind=normalize(vec2(.88*instanceMatrix[0].x+.47*instanceMatrix[0].z,
                           .88*instanceMatrix[2].x+.47*instanceMatrix[2].z));
  float gust=dot(root,vec2(.072,.038))-tWind*1.18;
  float height=smoothstep(.27,10.4,position.y);
  vec2 form=crownForm(root,length(instanceMatrix[1].xyz));
  // Preserve the first two metres and the buried root flare. The rest
  // of the change happens along the primary forks and upper leader.
  transformed=grownPoint(position,form);
  if(response.w>0.){
    vec3 pivot=grownPoint(hinge.xyz,form);
    transformed=pivot+branchRotate(transformed-pivot,rotor);
  }
  float swing=sin(gust+.52*height)+.34*sin(2.18*gust+position.y*.22);
  transformed.xz+=wind*(.066+.31*treeStorm)*height*swing;
  if(sprout.w>0.){
    float blade=sin(sprout.y+tWind*3.84+dot(position.xz,vec2(1.76,-.84)));
    float flutter=sprout.x*sprout.x*(.022+.074*treeStorm)*blade;
    transformed.y+=flutter;
    transformed.xz+=wind*sprout.x*(.036+.14*treeStorm)*sin(gust+sprout.y);
    // Keep the base of a spray and its middle offshoot attached.
    // The newest leaflets flutter faster than the wooden fork.
    if(response.w>0.){
      float tip=smoothstep(.5,1.,sprout.x)*response.w;
      transformed.y+=.086*tip*sin(sprout.y+tWind*29.);
      transformed.xz+=wind*(.071*tip*cos(sprout.y*1.7+tWind*24.));
    }
    vGrowth=vec4(sprout.z,sprout.x,blade,1.);
  }else{
    vGrowth=vec4(normalize(mat3(modelViewMatrix)*mat3(instanceMatrix)*branchRotate(sprout.xyz,rotor)),sprout.w);
  }
`
const treeInputs = growth+flexure+/* glsl */`
  attribute vec4 sprout;
  varying vec4 vGrowth;
  uniform float tWind,treeStorm;
`

function bendBranches(shader:Program){
  shader.vertexShader=treeInputs+shader.vertexShader
    .replace('#include <uv_vertex>',/* glsl */`
      #include <uv_vertex>
      vec4 response=branchResponse();
      vec4 rotor=normalize(vec4(.5*response.xyz,1.));
    `)
    .replace('#include <beginnormal_vertex>',/* glsl */`
      #include <beginnormal_vertex>
      objectNormal=branchRotate(objectNormal,rotor);
    `)
    .replace('#include <begin_vertex>',sway)
}

export function arborDepth(map:THREE.Texture,clock:Clock,view:CanopyView) {
  const mat=new THREE.MeshDepthMaterial({
    map,side:THREE.DoubleSide,depthPacking:THREE.RGBADepthPacking,alphaTest:threshold,
  })
  mat.customProgramCacheKey=()=>'arbor-shadow'
  mat.onBeforeCompile=shader=>{
    openSight(shader,view)
    Object.assign(shader.uniforms,{tWind:clock,treeStorm:lightCycle.storm})
    bendBranches(shader)
    shader.fragmentShader='varying vec4 vGrowth;\n'+shader.fragmentShader
      .replace('#include <map_fragment>', /* glsl */`
        if(vGrowth.w>0.)diffuseColor.a*=texture2D(map,vMapUv).a;
      `)
  }
  return mat
}

export function arborMaterial(sprigs:THREE.Texture,bark:THREE.Texture,clock:Clock,view:CanopyView) {
  const mat=new THREE.MeshLambertMaterial({
    map:sprigs,alphaTest:threshold,vertexColors:true,side:THREE.DoubleSide,
  })
  mat.name='Wind in street trees'
  mat.customProgramCacheKey=()=>'arbor-shoots'
  mat.onBeforeCompile=shader=>{
    streetLight(shader)
    openSight(shader,view)
    Object.assign(shader.uniforms,{tWind:clock,treeStorm:lightCycle.storm,cambium:{value:bark}})
    bendBranches(shader)
    shader.vertexShader=shader.vertexShader
      .replace('#include <color_vertex>', /* glsl */`
        #include <color_vertex>
        // Seasonal and site-specific tints affect leaves only.
        if(sprout.w<0.)vColor.rgb=color;
      `)
    shader.fragmentShader=/* glsl */`
      varying vec4 vGrowth;
      uniform sampler2D cambium;
      uniform float treeStorm;
    `+shader.fragmentShader
      .replace('#include <map_fragment>', /* glsl */`
        vec2 ux=dFdx(vMapUv),uy=dFdy(vMapUv);
        vec3 face=cross(dFdx(vViewPosition),dFdy(vViewPosition));
        vec3 eye=normalize(vViewPosition);
        vec2 relief=vec2(0.);
        if(vGrowth.w<0.) {
          // The four repeatable albedos and their OpenGL normals share a
          // sampler. Take gradients ahead of fract() to hide the wrap seam.
          float id=floor(-.5-vGrowth.w);
          vec2 tile=vec2(mod(id,2.),floor(id*.5));
          vec2 st=(tile+fract(vMapUv)*.96875+.015625)*vec2(.5,.25);
          vec2 scale=vec2(.484375,.2421875);
          vec4 base=textureGrad(cambium,st,ux*scale,uy*scale);
          diffuseColor.rgb*=sRGBTransferEOTF(base).rgb;
          relief=textureGrad(cambium,st+vec2(0.,.5),ux*scale,uy*scale).rg*2.-1.;
        } else {
          vec4 leaf=textureGrad(map,vMapUv,ux,uy);
          // Prevent grazing-angle mipmaps from stretching an entire spray
          // into a straight opaque stripe across the crown.
          float incidence=abs(dot(face,eye))*inversesqrt(max(dot(face,face),1.e-22));
          leaf.a*=smoothstep(.105,.455,incidence);
          relief.x=clamp(leaf.g-.27,-.20,.27);
          diffuseColor*=leaf;
        }
      `)
      .replace('#include <normal_fragment_begin>', /* glsl */`
        #include <normal_fragment_begin>
        // Sprays carry a smooth outward canopy normal on both sides.
        normal=normalize(vNormal);
        if(vGrowth.w<0.) {
          vec3 up=normalize(vGrowth.xyz-normal*dot(vGrowth.xyz,normal));
          normal=normalize(normal+.78*(cross(up,normal)*relief.x+up*relief.y));
        }else{
          vec3 skyward=viewMatrix[1].xyz;
          float curl=.89*relief.x+.12*vGrowth.y*vGrowth.z;
          normal=normalize(normal+skyward*curl+cross(normal,skyward)*(.054*vGrowth.z));
        }
      `)
      .replace('#include <envmap_fragment>', /* glsl */`
        if(vGrowth.w>0.){
          // Thin leaves scatter warm sunlight toward a backlit viewer.
          // Suppress the lobe in the interior and behind skyline occluders.
          float sky=.23+.60*vGrowth.x+.17*vGrowth.y;
          outgoingLight+=diffuseColor.rgb*vec3(.095,.112,.136)*sky*(1.-uLampNight);
          #if NUM_DIR_LIGHTS > 0
            vec3 ray=directionalLights[0].direction;
            float alignment=max(0.,dot(eye,-ray));
            float rear=clamp(.34-.75*dot(normal,ray),0.,1.);
            float forward=alignment*alignment*alignment;
            float pass=sky*streetShadow.y*rear*(.058+forward*.29)*(1.-uLampNight);
            outgoingLight+=diffuseColor.rgb*directionalLights[0].color*vec3(1.31,1.02,.61)*pass;
          #endif
        }else outgoingLight+=diffuseColor.rgb*vec3(.053,.052,.056)*(1.-uLampNight);
        outgoingLight*=1.-treeStorm*.17;
      `)
  }
  return mat
}

/** One distant draw. Sixteen views per shape cover both bearing and
 * elevation. Blend the triangle surrounding the current pair of angles
 * so the silhouette follows a swing with three samples and one sampler. */
export function distantArbors(map:THREE.Texture,clock:Clock,view:CanopyView) {
  const mat=new THREE.MeshLambertMaterial({map,alphaTest:.27})
  mat.name='Distant tree crowns'
  mat.customProgramCacheKey=()=>'arbor-distance'
  mat.onBeforeCompile=shader=>{
    streetLight(shader)
    openSight(shader,view,true)
    Object.assign(shader.uniforms,{treeStorm:lightCycle.storm,tWind:clock})
    shader.vertexShader=growth+/* glsl */`
      attribute float treeProfile;
      // Keep atlas indices exact. Rounding a wrapped 4.0 to 3.99999
      // would send adjacent fragments to opposite ends of the texture.
      flat varying vec4 vAspect;
      varying vec4 vHeading;
      uniform float tWind,treeStorm;
    `+shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
      #include <begin_vertex>
      vec3 origin=instanceMatrix[3].xyz;
      vec3 along=normalize(cameraPosition-origin);
      vec3 right=dot(along.xz,along.xz)<.0000001?vec3(1.,0.,0.):normalize(vec3(along.z,0.,-along.x));
      vec3 vertical=cross(along,right);
      // Project the stretched tree onto the view plane. Compensate for
      // the atlas pivot five metres above the root, then select the
      // equivalent elevation in the original unstretched atlas.
      vec2 form=crownForm(origin.xz,instanceMatrix[1].y);
      float horizontal=length(along.xz);
      vec2 profile=vec2(horizontal,along.y)*form.yx;
      float scale=length(profile);
      transformed=right*(position.x*form.x)+vertical*(position.y*scale+5.*horizontal*(form.y-1.));
      float gust=dot(origin.xz,vec2(.072,.038))-tWind*1.18;
      transformed.xz+=vec2(.88,.47)*uv.y*uv.y*(.066+.31*treeStorm)*sin(gust+.52);
      float altitude=asin(clamp(profile.y/scale,0.,1.))*1.909859;
      float yaw=atan(-right.z,right.x)-fract(treeProfile)*12.5663706;
      float bearing=mod(yaw*.636619772,4.);
      vec2 frame=vec2(floor(bearing),min(2.,floor(altitude)));
      vAspect=vec4(frame,floor(treeProfile),profile.x/scale);
      vMapUv=vec2(uv.x,1.-uv.y);
      vec2 weight=smoothstep(.14,.86,vec2(bearing,altitude)-frame);
      // Preserve a fixed bearing on the ground when flying directly overhead.
      float c=cos(yaw),s=sin(yaw);
      vec2 top=mat2(c,-s,s,c)*(vMapUv-.5)+.5;
      vHeading=vec4(weight,top);
      vNormal=mat3(viewMatrix)*(right*(uv.x-.5)*2.1+vertical*(uv.y-.55)*2.4+along*.68+vec3(0.,.51,0.));
    `)
    shader.fragmentShader=/* glsl */`
      flat varying vec4 vAspect;
      varying vec4 vHeading;
      uniform float treeStorm;
      vec2 crownUV(vec2 p,vec2 offset){
        vec2 frame=vAspect.xy+offset;
        // Fit the bottom of the trunk to its projected ground point.
        float scale=frame.y<.5?1.:(frame.y<1.5?.8660254:.5);
        p.y+=(scale-vAspect.w)*.416667*smoothstep(.56,.87,p.y);
        if(frame.y>2.5){p=vHeading.zw;frame.x=0.;}
        float column=mod(frame.x,4.)*4.+frame.y;
        return (vec2(column,vAspect.z)+clamp(p,.009,.991))*vec2(.0625,.2);
      }
    `+shader.fragmentShader
      .replace('#include <map_fragment>', /* glsl */`
        vec2 weight=vHeading.xy;
        float corner=step(1.,weight.x+weight.y);
        vec2 bary=mix(weight,1.-weight.yx,corner);
        vec4 a=texture2D(map,crownUV(vMapUv,vec2(corner)),-.34);
        vec4 b=texture2D(map,crownUV(vMapUv,vec2(1.,0.)),-.34);
        vec4 c=texture2D(map,crownUV(vMapUv,vec2(0.,1.)),-.34);
        vec4 crown=a*(1.-bary.x-bary.y)+b*bary.x+c*bary.y;
        float foliage=smoothstep(.005,.061,crown.g-crown.r);
        // Retain holes between the boughs when the three silhouettes
        // overlap. Keep thin trunks legible at the edge of the view.
        crown.a*=1.-foliage*.27;
        float ridge=clamp((crown.g-.28)*1.9,-.34,.39)*foliage;
        // Preserve the cooler, sheltered undersides of the live clumps.
        float lower=smoothstep(.25,.74,vMapUv.y)*vAspect.w;
        crown.rgb*=1.+ridge-foliage*(.074+.24*lower);
        diffuseColor*=crown;
      `)
      .replace('#include <normal_fragment_begin>', /* glsl */`
        #include <normal_fragment_begin>
        normal=normalize(normal+viewMatrix[1].xyz*ridge);
      `)
      .replace('#include <envmap_fragment>', /* glsl */`
        outgoingLight+=diffuseColor.rgb*vec3(.081,.096,.108)*(1.-uLampNight);
        outgoingLight*=1.-treeStorm*.17;
      `)
  }
  return mat
}
