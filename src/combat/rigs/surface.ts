import {
  Color, DataTexture, DoubleSide, MeshPhysicalMaterial, RepeatWrapping, TextureLoader, Vector3, Vector4,
} from 'three'
import type { Texture } from 'three'
import {radianceUniforms,radianceGLSL} from '../../hero/radiance'

export function materialMap(): Texture {
  // The greyscale fallback keeps renderer-independent geometry tests deterministic.
  if (typeof document === 'undefined') {
    const map = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
    map.needsUpdate = true
    return map
  }
  const map = new TextureLoader().load('/combat/finishes.jpg')
  map.wrapS = map.wrapT = RepeatWrapping
  map.anisotropy = 4
  return map
}

/** One standard PBR pass per bone, using per-vertex material parameters. */
export function bodyMaterial(texture: Texture, color: number, sovereign=false) {
  const state = new Vector3()
  const impact = new Vector3()
  const fade = { value: 0 }
  const lights = [new Vector4(0,0,0,0), new Vector4(0,0,0,0)]
  const material = new MeshPhysicalMaterial({
    vertexColors:true, side:DoubleSide, anisotropy:.29,
    sheen:.22, sheenColor:0x536958, sheenRoughness:.76,
  })
  material.name = 'Engraved armor and cloth'
  material.customProgramCacheKey = () => 'armor-v8'
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,radianceUniforms)
    shader.uniforms.uFinish = { value: texture }
    shader.uniforms.uState = { value: state }
    shader.uniforms.uRoyal = { value: sovereign }
    shader.uniforms.uImpact = { value: impact }
    shader.uniforms.uAura = { value: new Color(color) }
    shader.uniforms.uFade = fade
    shader.uniforms.uLights = { value: lights }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `
        #include <common>
        attribute vec4 finish;
        uniform vec3 uState;
        varying vec4 vFinish;
        varying vec3 vSurface;
        varying vec3 vBasis;
        varying vec3 vBrush;
        varying float vDissolve;
      `)
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vFinish = finish;
        // The signed fit of each lid vertex was measured against one
        // closed contour. Move the rim forward over the wet cornea and
        // keep the eye in the socket, even at the peak of a blink.
        if(finish.w<-.5){
          float t=mod(uState.x,8.21);
          float dt=min(abs(t-2.116),abs(t-6.893));
          if(finish.w>-1.5) {
            float blink=1.-smoothstep(.009,.089,dt);
            float travel=(finish.w+1.)*.019;
            transformed.y+=travel*blink;
            transformed.z+=min(.0015,abs(travel)*.68)*blink;
          } else if(finish.w<-2.5) {
            float focus=.54*tanh(5.*sin(4.14*t))+.46*sin(9.61*t);
            transformed.xy+=vec2(.00048*focus,.00021*sin(5.91*t));
          }
        }
        vDissolve=position.y;
        vBrush=normalize(mat3(modelViewMatrix)*vec3(0.,1.,0.));
        vSurface = abs(finish.w-3.) < .25 ? vec3(uv, 0.) : position;
        vBasis = abs(finish.w-3.) < .25 ? vec3(0., 0., 1.) : normal;
      `)
    shader.fragmentShader = radianceGLSL+shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        varying vec4 vFinish;
        varying vec3 vSurface;
        varying vec3 vBasis;
        varying vec3 vBrush;
        varying float vDissolve;
        uniform sampler2D uFinish;
        uniform vec3 uState;
        uniform bool uRoyal;
        uniform vec3 uImpact;
        uniform vec3 uAura;
        uniform float uFade;
        uniform vec4 uLights[2];
      `)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        // Local triplanar projections keep the grain aligned on forged bevels.
        vec3 blended = pow(abs(vBasis), vec3(4.));
        blended /= max(dot(blended, vec3(1.)), .0001);
        vec3 p = vSurface * (vFinish.w < .5 ? 1.32 : vFinish.w < 1.5 ? 3.0 : 1.8);
        vec3 detail = texture2D(uFinish, p.yz).rgb * blended.x
                    + texture2D(uFinish, p.xz).rgb * blended.y
                    + texture2D(uFinish, p.xy).rgb * blended.z;
        float grain = (vFinish.w < .5 ? detail.x : vFinish.w < 1.5 ? detail.y : detail.z) - .5;
        float occlusion = max(0.,-vFinish.z)*mix(1.,.62,step(1.5,vFinish.w));
        // Work in the object's rest frame. Mip filtering automatically fades the
        // brushed streaks and the small jacquard rib when viewed at a distance.
        float metalMask = smoothstep(.45,.80,vFinish.y);
        float mail=1.-step(.25,abs(vFinish.w-5.));
        float clothMask = smoothstep(1.5,1.99,vFinish.w)*(1.-mail);
        vec2 cut = vec2(vSurface.x + vSurface.z*.57, vSurface.y);
        float brush = texture2D(uFinish,cut*vec2(1.45,17.4)).r-.5;
        float weave = texture2D(uFinish,cut*vec2(6.9,6.9)).b-.5;
        grain = mix(grain, grain*.66 + brush*.42,metalMask);
        grain = mix(grain, grain*.33 + weave*.88,clothMask);
        // Oxide trapped in undercuts and a less mirror-like roughness there.
        diffuseColor.rgb *= mix(vec3(1.),vec3(.62,.42,.27),occlusion*metalMask);
        // A bias-cut, double-stitched ribbon follows the moving cape perimeter.
        if(abs(vFinish.w-3.)<.25) {
          vec2 dist = min(vSurface.xy,vec2(1.64,1.90)-vSurface.xy);
          float edge=min(dist.x,dist.y);
          float aa=max(.0002,fwidth(edge));
          float selvedge=1.-smoothstep(.027-aa,.027+aa,edge);
          float piping=1.-smoothstep(.0005,.0017+aa,abs(edge-.018));
          float thread=1.-smoothstep(.0008,.0014+aa,abs(edge-.009));
          float stitch=.5+.5*cos(740.*(dist.x<dist.y?vSurface.y:vSurface.x));
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.38,selvedge);
          diffuseColor.rgb+=vec3(.14,.098,.038)*(piping+thread*stitch)*min(1.,.0024/aa);
        }
        float organic=1.-step(-.5,vFinish.w);
        float enamel=1.-step(-1.5,vFinish.w);
        float steel=step(-.5,vFinish.w)*(1.-step(.5,vFinish.w));
        // The existing scan provides large pits and roughness. A finer,
        // rotated sampling supplies the smaller cross-grain. Do not emboss
        // the visor's skin and cornea with the plate's industrial texture.
        vec2 grainPlane=vec2(dot(p,vec3(.84,.41,.31)),dot(p,vec3(.2,-.77,.57)));
        float micro=texture2D(uFinish,grainPlane*3.94).r-.5;
        grain=mix(grain,grain*.35+micro*.48,steel);
        grain=mix(grain,micro*.33,organic)*(1.-enamel);
        float plate=metalMask*(1.-mail);
        float patina=0.;
        if(uRoyal){
          // Decouple the long rolled grain from the shorter abrasions.
          // Recesses retain a warm oxide stain, the exposed metal cools.
          vec2 lay=vec2(cut.x-.33*cut.y,.46*cut.x+cut.y);
          float pore=texture2D(uFinish,lay*13.23).r-.5;
          float streak=texture2D(uFinish,lay*vec2(2.67,34.)).r-.5;
          patina=smoothstep(.12,.77,occlusion+.41*(.5-detail.x)+.68*max(0.,-micro));
          float lines=smoothstep(.17,.41,streak+.21*micro);
          float pits=smoothstep(.22,.44,-pore-.21*micro);
          grain+=plate*(pore*.33+lines*.127-pits*.24);
          diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.81,.86,.89),vec3(.59,.425,.28),patina),plate);
          diffuseColor.rgb+=vec3(.066,.069,.07)*plate*lines;
          // Filaments disappear continuously as they approach a pixel.
          vec2 loom=vec2(cut.x*.82+cut.y*.57,cut.y*.82-cut.x*.57)*vec2(542.,701.);
          float fiber=1.-smoothstep(.16,.54,max(fwidth(loom.x),fwidth(loom.y)));
          grain+=clothMask*fiber*(.09*cos(6.283*loom.x)+.057*cos(6.283*loom.y+sin(3.1416*loom.x)));
          if(mail>.5){
            // Two rows of interlocking wire. Offset by half a link, and
            // alternate tilt so one wire passes under the adjacent one.
            vec2 st=vec2(atan(vSurface.x,vSurface.z)*9.5493,vSurface.y*108.);
            float visibility=1.-smoothstep(.23,.87,max(fwidth(st.x),fwidth(st.y)));
            float rings=0.;
            for(int r=0;r<2;r++){
              vec2 q=fract(st+vec2(.5*float(r)))-.5;
              float line=length(vec2(q.x+(r==0?.33:-.33)*q.y,q.y*1.56));
              rings+=1.-smoothstep(.037,.111,abs(line-.344));
            }
            grain=(micro*.23+visibility*(min(1.,rings)-.36)*.43);
            diffuseColor.rgb*=.66+.58*visibility*min(1.,rings);
          }
        }
        diffuseColor.rgb *= 1.0 + (vFinish.w > 1.5 ? 1.25 : .75) * grain;
        // Inlaid woven diamonds and paired saddle seams on the chest only.
        if(abs(vFinish.w-4.)<.25){
          vec2 panel=vec2(vSurface.x*20.,(vSurface.y+.012-vSurface.x*vSurface.x*.42)*19.);
          vec2 q=abs(fract(panel+.5)-.5);
          float soft=max(.015,max(fwidth(panel.x),fwidth(panel.y)));
          float edge=max(q.x,q.y);
          float frame=1.-smoothstep(.01,.025+soft,abs(edge-.423));
          float inner=1.-smoothstep(.008,.018+soft,abs(edge-.33));
          float diamond=1.-smoothstep(.007,.016+soft,abs(q.x+q.y-.283));
          float fading=1.-smoothstep(.065,.43,soft);
          grain+=fading*(diamond*.19-frame*.26+.147*inner);
          diffuseColor.rgb+=vec3(.014,.013,.006)*fading*(frame+.48*diamond+.51*inner);
          diffuseColor.rgb*=1.-fading*.36*smoothstep(.438,.5,edge);
        }
        float dissolve = clamp(.52+vDissolve*.33+.13*(detail.y-.5),.01,.99);
        if (uFade > 0. && dissolve < uFade) discard;
      `)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = clamp(vFinish.x - grain * .27 + occlusion * .12+.071*plate*patina, .14, .93);
      `)
      .replace('#include <metalnessmap_fragment>', `
        float metalnessFactor = vFinish.y;
      `)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        // Surface-space bump, filtered by the same mip chain as the finish.
        vec3 dx = dFdx(-vViewPosition);
        vec3 dy = dFdy(-vViewPosition);
        vec3 r1 = cross(dy, normal);
        vec3 r2 = cross(normal, dx);
        float det = dot(dx, r1);
        float height = grain * (vFinish.w < .5 ? .00034 : .00091);
        if(uRoyal)height*=1.-.73*plate-.51*mail-.4*enamel;
        vec2 derivative=vec2(dFdx(height),dFdy(height));
        if(uRoyal){
          // Screen derivatives alone quantise a sharp reflected highlight in
          // two-pixel tiles. Take a centred gradient in the actual relief map
          // for nearby forged pieces and filter it at the projected footprint.
          vec2 uv=grainPlane*2.57;
          vec2 du=dFdx(uv),dv=dFdy(uv);
          float pixel=max(length(du),length(dv));
          if(plate>.5 && pixel<.016){
            float h=max(1./768.,.61*pixel);
            vec2 u=vec2(h,0.),v=vec2(0.,h);
            float left=textureGrad(uFinish,uv-u,du,dv).r;
            float right=textureGrad(uFinish,uv+u,du,dv).r;
            float down=textureGrad(uFinish,uv-v,du,dv).r;
            float up=textureGrad(uFinish,uv+v,du,dv).r;
            vec2 slope=(.000055/h)*vec2(right-left,up-down);
            derivative+=vec2(dot(slope,du),dot(slope,dv))*(1.-smoothstep(.006,.016,pixel));
          }
        }
        vec3 gradient = sign(det) * (derivative.x * r1 + derivative.y * r2);
        normal = normalize(normal - clamp(gradient / max(1.e-8, abs(det)), -.22, .22));
      `)
      .replace('#include <lights_physical_fragment>', `
        #include <lights_physical_fragment>
        // The authored forging axis lives in the local frame of each plate,
        // independent of the camera, UV seams and mirrored limb transforms.
        vec3 tangent = cross(vBrush,normal);
        float strength = dot(tangent,tangent);
        if(strength<.0001)tangent=cross(abs(normal.x)>.8?vec3(0,1,0):vec3(1,0,0),normal);
        material.anisotropyT=normalize(tangent);
        material.anisotropyB=cross(normal,material.anisotropyT);
        material.anisotropy*=metalMask*smoothstep(.0,.15,strength);
        material.alphaT=mix(pow2(material.roughness),1.,pow2(material.anisotropy));
        material.sheenColor*=clothMask;
      `)
      .replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        float intensity = 1.0 + .09 * sin(uState.x * 14.) + uState.z * 2.6;
        totalEmissiveRadiance += vColor.rgb * max(0.,vFinish.z) * mix(intensity,1.,organic);
        // A contact flash scatters across nearby faces of the cuirass.
        // Recoil damps in seconds. Keep the cloak, hood and eyes in shadow.
        if(uState.y>.001){
          vec3 delta = (viewMatrix*vec4(uImpact,1.)).xyz+vViewPosition;
          float gap = dot(delta,delta);
          float irradiance = uState.y*uState.y*exp(-9.7*gap);
          float receiver = .19+.81*max(0.,dot(normal,delta)*inversesqrt(.008+gap));
          float edgeLight=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
          vec3 tint=mix(vec3(1.,.77,.47),uAura,.39);
          totalEmissiveRadiance += tint*irradiance*(.43+1.72*receiver)*(.35+metalMask+.22*edgeLight);
        }
        if (uFade > 0.) totalEmissiveRadiance += uAura * 1.38 * (1.0 - smoothstep(uFade, uFade + .049, dissolve));
      `)
      .replace('#include <opaque_fragment>', `
        // Cool horizon sheen along the polished edge. Cloth gets only a soft velvet rim.
        float fresnel = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.7);
        vec3 ref = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
        float horizon = exp(-pow(abs(ref.y - .16) * 4., 2.));
        // Broad sky cutout and a narrow secondary reflection along rolled metal.
        vec3 skyRay=normalize(vec3(-.49,.47,.79));
        float broad=pow(max(0.,dot(skyRay,ref)),6.+9.*(1.-roughnessFactor));
        float band=exp(-pow(abs(dot(ref,normalize(vec3(.56,.74,-.32)))-.51)*11.,2.));
        // Recover world range from camera-space position, keeping the
        // plate normals and the probe directions in the same frame.
        float reach=0.;
        if(hCityWeight>.001){
          vec3 world=cameraPosition-inverseTransformDirection(normalize(vViewPosition),viewMatrix)*length(vViewPosition);
          reach=hCityWeight*(1.-smoothstep(5.,30.,distance(world,hCityCenter)));
          vec3 axis=inverseTransformDirection(normal,viewMatrix);
          vec3 bounced=cityReturn(axis,0.);
          vec3 polished=cityReturn(ref,1.);
          vec3 conductor=mix(polished,bounced,.61*roughnessFactor);
          vec3 reflected=conductor*mix(vec3(.034),diffuseColor.rgb,metalnessFactor);
          outgoingLight+=reach*(reflected+.81*(1.-metalnessFactor)*diffuseColor.rgb*bounced);
        }
        float coolFill=1.-.46*min(1.,reach);
        outgoingLight+=coolFill*metalnessFactor*(diffuseColor.rgb+.075)*vec3(.76,.9,1.)*(.40*broad+.155*band);
        outgoingLight+=organic*diffuseColor.rgb*mix(.19,.24,enamel);
        outgoingLight += coolFill * metalnessFactor * (.142 + fresnel * .243) * horizon * (.22 + diffuseColor.rgb);
        outgoingLight += fresnel * (vFinish.w > 1.5 ? .07 : .028) * vec3(.78, .87, 1.);
        // Bake contains unoccluded sky fraction integrated over the vertex hemisphere.
        // Never attenuate the radiance emitted by the eyes or open vents.
        // Grazing light comes from the open side of the visor. Retain it
        // on exposed steel while the cavities and undercuts stay dark.
        float contactVisibility=mix(1.,.78,metalMask);
        outgoingLight = totalEmissiveRadiance + (outgoingLight-totalEmissiveRadiance)*pow(max(.135,1.-occlusion*.9*contactVisibility),1.22);
        outgoingLight+=organic*(1.-enamel)*diffuseColor.rgb*vec3(.18,.13,.11);
        outgoingLight+=(1.-step(-2.5,vFinish.w))*diffuseColor.rgb*.113;
        outgoingLight += uAura * fresnel * uState.z * .125;
        // Two attached emitters affect only this suit, avoiding a light-count
        // change and shader recompilations across the surrounding city.
        for(int i=0; i<2; ++i) {
          vec3 lightPos = (viewMatrix * vec4(uLights[i].xyz,1.)).xyz;
          vec3 offset = lightPos + vViewPosition;
          float falloff = uLights[i].w / (.069 + dot(offset,offset));
          vec3 L = normalize(offset);
          vec3 H = normalize(L + normalize(vViewPosition));
          float NoL = clamp(dot(normal,L),0.,1.);
          float NoH = clamp(dot(normal,H),0.,1.);
          vec3 fill = diffuseColor.rgb*.6 + vec3(.14);
          float gloss = pow(NoH, 9.0 + 52.0*(1.-roughnessFactor));
          outgoingLight += uAura * falloff * NoL*(1.-occlusion*.75) * (fill + gloss * (.38+metalnessFactor));
        }
        #include <opaque_fragment>
      `)
  }
  return { material, state, fade, lights, impact }
}
