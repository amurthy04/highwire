#version 300 es
#define varying in
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
#define gl_FragDepthEXT gl_FragDepth
#define texture2D texture
#define textureCube texture
#define texture2DProj textureProj
#define texture2DLodEXT textureLod
#define texture2DProjLodEXT textureProjLod
#define textureCubeLodEXT textureLod
#define texture2DGradEXT textureGrad
#define texture2DProjGradEXT textureProjGrad
#define textureCubeGradEXT textureGrad
precision highp float;
	precision highp int;
	precision highp sampler2D;
	precision highp samplerCube;
	precision highp sampler3D;
	precision highp sampler2DArray;
	precision highp sampler2DShadow;
	precision highp samplerCubeShadow;
	precision highp sampler2DArrayShadow;
	precision highp isampler2D;
	precision highp isampler3D;
	precision highp isamplerCube;
	precision highp isampler2DArray;
	precision highp usampler2D;
	precision highp usampler3D;
	precision highp usamplerCube;
	precision highp usampler2DArray;
	
#define HIGH_PRECISION
#define SHADER_TYPE MeshLambertMaterial
#define SHADER_NAME motor
#define USE_FOG
#define FOG_EXP2
#define CUBEUV_TEXEL_WIDTH NaN
#define CUBEUV_TEXEL_HEIGHT NaN
#define CUBEUV_MAX_MIP NaN.0
#define USE_COLOR
#define USE_SHADOWMAP
#define SHADOWMAP_TYPE_PCF_SOFT
uniform mat4 viewMatrix;
uniform vec3 cameraPosition;
uniform bool isOrthographic;
#define TONE_MAPPING

#ifndef saturate
// <common> may have defined saturate() already
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif

uniform float toneMappingExposure;

// exposure only
vec3 LinearToneMapping( vec3 color ) {

	return saturate( toneMappingExposure * color );

}

// source: https://www.cs.utah.edu/docs/techreports/2002/pdf/UUCS-02-001.pdf
vec3 ReinhardToneMapping( vec3 color ) {

	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );

}

// source: http://filmicworlds.com/blog/filmic-tonemapping-operators/
vec3 CineonToneMapping( vec3 color ) {

	// filmic operator by Jim Hejl and Richard Burgess-Dawson
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );

}

// source: https://github.com/selfshadow/ltc_code/blob/master/webgl/shaders/ltc/ltc_blit.fs
vec3 RRTAndODTFit( vec3 v ) {

	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;

}

// this implementation of ACES is modified to accommodate a brighter viewing environment.
// the scale factor of 1/0.6 is subjective. see discussion in #19621.

vec3 ACESFilmicToneMapping( vec3 color ) {

	// sRGB => XYZ => D65_2_D60 => AP1 => RRT_SAT
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ), // transposed from source
		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);

	// ODT_SAT => XYZ => D60_2_D65 => sRGB
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ), // transposed from source
		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);

	color *= toneMappingExposure / 0.6;

	color = ACESInputMat * color;

	// Apply RRT and ODT
	color = RRTAndODTFit( color );

	color = ACESOutputMat * color;

	// Clamp to [0, 1]
	return saturate( color );

}

// Matrices for rec 2020 <> rec 709 color space conversion
// matrix provided in row-major order so it has been transposed
// https://www.itu.int/pub/R-REP-BT.2407-2017
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);

const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);

// https://iolite-engine.com/blog_posts/minimal_agx_implementation
// Mean error^2: 3.6705141e-06
vec3 agxDefaultContrastApprox( vec3 x ) {

	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;

	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;

}

// AgX Tone Mapping implementation based on Filament, which in turn is based
// on Blender's implementation using rec 2020 primaries
// https://github.com/google/filament/pull/7236
// Inputs and outputs are encoded as Linear-sRGB.

vec3 AgXToneMapping( vec3 color ) {

	// AgX constants
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);

	// explicit AgXOutsetMatrix generated from Filaments AgXOutsetMatrixInv
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);

	// LOG2_MIN      = -10.0
	// LOG2_MAX      =  +6.5
	// MIDDLE_GRAY   =  0.18
	const float AgxMinEv = - 12.47393;  // log2( pow( 2, LOG2_MIN ) * MIDDLE_GRAY )
	const float AgxMaxEv = 4.026069;    // log2( pow( 2, LOG2_MAX ) * MIDDLE_GRAY )

	color *= toneMappingExposure;

	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;

	color = AgXInsetMatrix * color;

	// Log2 encoding
	color = max( color, 1e-10 ); // avoid 0 or negative numbers for log2
	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );

	color = clamp( color, 0.0, 1.0 );

	// Apply sigmoid
	color = agxDefaultContrastApprox( color );

	// Apply AgX look
	// v = agxLook(v, look);

	color = AgXOutsetMatrix * color;

	// Linearize
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );

	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;

	// Gamut mapping. Simple clamp for now.
	color = clamp( color, 0.0, 1.0 );

	return color;

}

// https://modelviewer.dev/examples/tone-mapping

vec3 NeutralToneMapping( vec3 color ) {

	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;

	color *= toneMappingExposure;

	float x = min( color.r, min( color.g, color.b ) );

	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;

	color -= offset;

	float peak = max( color.r, max( color.g, color.b ) );

	if ( peak < StartCompression ) return color;

	float d = 1. - StartCompression;

	float newPeak = 1. - d * d / ( peak + d - StartCompression );

	color *= newPeak / peak;

	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );

	return mix( color, vec3( newPeak ), g );

}

vec3 CustomToneMapping( vec3 color ) { return color; }

vec3 toneMapping( vec3 color ) { return ACESFilmicToneMapping( color ); }


vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}

vec4 sRGBTransferEOTF( in vec4 value ) {
	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );
}

vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}


vec4 linearToOutputTexel( vec4 value ) {
	return sRGBTransferOETF( vec4( value.rgb * mat3( 1.0000,-0.0000,-0.0000,-0.0000,1.0000,0.0000,0.0000,0.0000,1.0000 ), value.a ) );
}
float luminance( const in vec3 rgb ) {
	const vec3 weights = vec3( 0.2126, 0.7152, 0.0722 );
	return dot( weights, rgb );
}


uniform sampler2D streetPanorama;
uniform float streetNight;
uniform float streetStorm;
uniform vec3 streetSun;
vec3 streetReflection(vec3 r,float roughness) {
  vec2 uv=vec2(atan(r.z,r.x)*.15915494,asin(clamp(r.y,-1.,1.))*.318309886)+.5;
  vec3 env=textureLod(streetPanorama,uv,roughness).rgb;
  float sun=max(0.,dot(r,streetSun));
  vec3 atmosphere=mix(vec3(.74,.85,1.11),vec3(1.24,.91,.62),sun*sun);
  vec3 day=env*mix(atmosphere,vec3(.48,.59,.78),streetStorm);
  vec3 night=env*vec3(.066,.091,.19)+vec3(.25,.18,.11)*smoothstep(.50,.74,env.g)*.28;
  return mix(day,night,streetNight);
}

      #define FITTED_CAR
varying vec3 vFit;
      #define FITTED_GLASS
      varying vec4 vBody;
      varying vec4 vLights;
      varying vec2 vLabel;
      varying vec3 vCarSpace;
      varying vec4 vLocalEye;
    
      uniform sampler2D trafficSigns;
    varying vec3 vStreetWorld;
uniform float uStreetDusk;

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

uniform highp sampler3D uTransport;
uniform vec4 uGrid;
uniform vec3 uLevels;
uniform float uGIWeight;
uniform highp sampler3D uScatter;
uniform float uScatterDay,uScatterRain;
// Average incident radiance from paths with at least one diffuse interaction.
// This separate field excludes both unscattered sky and first-hit sunlight.
vec3 indirectAt(vec3 p,vec3 normal){
  if(uGIWeight<.001||uScatterDay>=.999)return vec3(0.);
  vec2 uv=(p.xz+normal.xz*2.8-uGrid.xy)*uGrid.z;
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  if(edge>.5)return vec3(0.);
  float h=max(0.,p.y+.85-uLevels.x);
  float layer=2.*h/(uLevels.y+sqrt(uLevels.y*uLevels.y+4.*uLevels.z*h));
  if(layer>23.)return vec3(0.);
  vec4 v=textureLod(uScatter,vec3(uv,(layer+.5)/24.),0.);
  vec3 enc=v.rgb/max(.16,v.a);
  float visibility=uGIWeight*smoothstep(.15,.68,v.a)*(1.-smoothstep(.452,.5,edge))*(1.-smoothstep(20.,23.,layer));
  return .26*enc*enc*visibility*(1.-uScatterDay)*(1.-.40*uScatterRain)*(1.-.38*max(0.,normal.y));
}

// Returns irradiance from the sunlit environment, the fraction of
// unoccluded sky and the confidence. Direct light remains fully dynamic.
void transportAt(vec3 point,vec3 normal,out vec3 bounce,out float sky,out float confidence){
  bounce=vec3(0.);sky=1.;confidence=0.;
  if(uGIWeight<=.0001)return;
  vec3 origin=point+normal*min(1.8,.34*uGrid.w);
  vec2 uv=(origin.xz-uGrid.xy)*uGrid.z;
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  if(edge>=.5)return;
  float h=max(.0,origin.y+.62-uLevels.x);
  float layer=2.*h/(uLevels.y+sqrt(uLevels.y*uLevels.y+4.*uLevels.z*h));
  if(layer>=31.)return;
  // Linear interpolation on premultiplied coefficients excludes solid probes.
  // Never interpolate across a stack boundary.
  vec3 uvw=vec3(uv,(clamp(layer,0.,31.)+.5)/96.);
  vec4 a=textureLod(uTransport,uvw,0.);
  if(a.a<.105)return;
  confidence=uGIWeight*smoothstep(.105,.68,a.a)*(1.-smoothstep(.454,.5,edge))*(1.-smoothstep(28.,31.,layer));
  vec4 b=textureLod(uTransport,uvw+vec3(0.,0.,32./96.),0.)/a.a;
  vec4 c=textureLod(uTransport,uvw+vec3(0.,0.,64./96.),0.)/a.a;
  a.rgb/=a.a;
  vec2 q=normal.xz;
  vec2 q2=vec2(q.x*q.x-q.y*q.y,2.*q.x*q.y);
  // Fourier weights of max(0,cos(theta)). bake.cu packs pi/2 and 4/3
  // times the first and second moments, respectively.
  float side=a.r+dot(a.gb-vec2(128./255.),q)+.50*dot(b.rg-vec2(128./255.),q2);
  sky=clamp(mix(side,b.b,max(.0,normal.y)),.0,1.);
  vec2 first=2.*(vec2(b.a,c.a)-vec2(128./255.));
  bounce=.4*c.rgb*c.rgb*clamp(1.+1.35*dot(first,q),.08,2.35);
}

  uniform sampler2D uLampMap;
  uniform vec4 uLampArea;
  uniform float uLampNight;
  uniform float uLampRain;
  vec4 lampAt(vec3 p) {
    float power=clamp(uLampNight+uLampRain*.18,0.,1.);
    if (power<.005||uLampArea.w==0.) return vec4(0.);
    vec2 uv=(p.xz-uLampArea.xy)*uLampArea.w;
    float edge=max(abs(uv.x-.5),abs(uv.y-.5));
    if (edge>.50) return vec4(0.);
    vec4 lightField=texture2D(uLampMap,uv);
    vec3 dir=(lightField.gab-.5)*vec3(40.,192.,40.);
    dir.y+=uLampArea.z-p.y;
    float coverage=smoothstep(-.3,2.,dir.y)*(1.-smoothstep(12.,18.,dir.y));
    float energy=lightField.r*coverage*power*(1.-smoothstep(.414,.5,edge));
    return vec4(dir*inversesqrt(max(dot(dir,dir),.01)),energy);
  }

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

uniform int uBoardCount;
uniform vec4 uBoardCenter[12];
uniform vec4 uBoardFrame[12];
uniform vec4 uBoardLumen[12];
uniform vec4 uBoardBlend[12];
// Bounded solid-angle approximation to one-sided rectangular area lights.
// Use a soft receiver for diffuse bounce and preserve the surface direction
// on the direct illumination. Night and dusk use different camera exposures.
vec3 plazaIrradiance(vec3 point,vec3 facing,float night,float dusk) {
  if(uBoardCount==0 || point.z> -682. || point.z< -1440. || abs(point.x)>308.)return vec3(0.);
  vec3 result=vec3(0.);
  for(int i=0;i<12;i++){
    if(i>=uBoardCount)break;
    vec4 source=uBoardCenter[i];
    vec4 frame=uBoardFrame[i];
    vec3 offset=source.xyz-point;
    float r2=dot(offset,offset);
    vec3 L=offset*inversesqrt(max(r2,.001));
    float outward=max(0.,L.x*frame.y-L.z*frame.x);
    float omega=source.w/(3.141593*r2+source.w);
    float incidence=max(0.,dot(facing,L));
    float bounced=.068+.032*max(0.,-facing.y);
    result+=uBoardLumen[i].rgb*(omega*outward*(incidence+bounced)*(1.-smoothstep(6500.,32000.,r2)));
  }
  return min(vec3(.88),result*(1.66+2.91*dusk+6.69*night));
}
#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;

#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6

#ifndef saturate
// <tonemapping_pars_fragment> may have defined saturate() already
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )

float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }

// expects values in the range of [0,1]x[0,1], returns values in the [0,1] range.
// do not collapse into a single function per: http://byteblacksmith.com/improvements-to-the-canonical-one-liner-glsl-rand-for-opengl-es-2-0/
highp float rand( const in vec2 uv ) {

	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );

	return fract( sin( sn ) * c );

}

#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif

struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};

struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};

#ifdef USE_ALPHAHASH

	varying vec3 vPosition;

#endif

vec3 transformDirection( in vec3 dir, in mat4 matrix ) {

	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );

}

vec3 inverseTransformDirection( in vec3 dir, in mat4 matrix ) {

	// dir can be either a direction vector or a normal vector
	// upper-left 3x3 of matrix is assumed to be orthogonal

	return normalize( ( vec4( dir, 0.0 ) * matrix ).xyz );

}

mat3 transposeMat3( const in mat3 m ) {

	mat3 tmp;

	tmp[ 0 ] = vec3( m[ 0 ].x, m[ 1 ].x, m[ 2 ].x );
	tmp[ 1 ] = vec3( m[ 0 ].y, m[ 1 ].y, m[ 2 ].y );
	tmp[ 2 ] = vec3( m[ 0 ].z, m[ 1 ].z, m[ 2 ].z );

	return tmp;

}

bool isPerspectiveMatrix( mat4 m ) {

	return m[ 2 ][ 3 ] == - 1.0;

}

vec2 equirectUv( in vec3 dir ) {

	// dir is assumed to be unit length

	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;

	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;

	return vec2( u, v );

}

vec3 BRDF_Lambert( const in vec3 diffuseColor ) {

	return RECIPROCAL_PI * diffuseColor;

} // validated

vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {

	// Original approximation by Christophe Schlick '94
	// float fresnel = pow( 1.0 - dotVH, 5.0 );

	// Optimized variant (presented by Epic at SIGGRAPH '13)
	// https://cdn2.unrealengine.com/Resources/files/2013SiggraphPresentationsNotes-26915738.pdf
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );

	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );

} // validated

float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {

	// Original approximation by Christophe Schlick '94
	// float fresnel = pow( 1.0 - dotVH, 5.0 );

	// Optimized variant (presented by Epic at SIGGRAPH '13)
	// https://cdn2.unrealengine.com/Resources/files/2013SiggraphPresentationsNotes-26915738.pdf
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );

	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );

} // validated


vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}

vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}

const float PackUpscale = 256. / 255.; // fraction -> 0..1 (including 1)
const float UnpackDownscale = 255. / 256.; // 0..1 -> fraction (excluding 1)
const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;

const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );

const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );

vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}

vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	// the 0.9999 tweak is unimportant, very tiny empirical improvement
	// return vec3( vuf * Inv255, gf * PackUpscale, bf * 0.9999 );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}

vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}

float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}

float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}

float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}

vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}

vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}

// NOTE: viewZ, the z-coordinate in camera space, is negative for points in front of the camera

float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	// -near maps to 0; -far maps to 1
	return ( viewZ + near ) / ( near - far );
}

float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	// maps orthographic depth in [ 0, 1 ] to viewZ
	return depth * ( near - far ) - near;
}

// NOTE: https://twitter.com/gonnavis/status/1377183786949959682

float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	// -near maps to 0; -far maps to 1
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}

float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	// maps perspective depth in [ 0, 1 ] to viewZ
	return ( near * far ) / ( ( far - near ) * depth - far );
}


#ifdef DITHERING

	// based on https://www.shadertoy.com/view/MslGR8
	vec3 dithering( vec3 color ) {
		//Calculate grid position
		float grid_position = rand( gl_FragCoord.xy );

		//Shift the individual colors differently, thus making it even harder to see the dithering pattern
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );

		//modify shift according to grid position.
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );

		//shift the color by dither_shift
		return color + dither_shift_RGB;
	}

#endif


#if defined( USE_COLOR_ALPHA )

	varying vec4 vColor;

#elif defined( USE_COLOR )

	varying vec3 vColor;

#endif


#if defined( USE_UV ) || defined( USE_ANISOTROPY )

	varying vec2 vUv;

#endif
#ifdef USE_MAP

	varying vec2 vMapUv;

#endif
#ifdef USE_ALPHAMAP

	varying vec2 vAlphaMapUv;

#endif
#ifdef USE_LIGHTMAP

	varying vec2 vLightMapUv;

#endif
#ifdef USE_AOMAP

	varying vec2 vAoMapUv;

#endif
#ifdef USE_BUMPMAP

	varying vec2 vBumpMapUv;

#endif
#ifdef USE_NORMALMAP

	varying vec2 vNormalMapUv;

#endif
#ifdef USE_EMISSIVEMAP

	varying vec2 vEmissiveMapUv;

#endif
#ifdef USE_METALNESSMAP

	varying vec2 vMetalnessMapUv;

#endif
#ifdef USE_ROUGHNESSMAP

	varying vec2 vRoughnessMapUv;

#endif
#ifdef USE_ANISOTROPYMAP

	varying vec2 vAnisotropyMapUv;

#endif
#ifdef USE_CLEARCOATMAP

	varying vec2 vClearcoatMapUv;

#endif
#ifdef USE_CLEARCOAT_NORMALMAP

	varying vec2 vClearcoatNormalMapUv;

#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP

	varying vec2 vClearcoatRoughnessMapUv;

#endif
#ifdef USE_IRIDESCENCEMAP

	varying vec2 vIridescenceMapUv;

#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP

	varying vec2 vIridescenceThicknessMapUv;

#endif
#ifdef USE_SHEEN_COLORMAP

	varying vec2 vSheenColorMapUv;

#endif
#ifdef USE_SHEEN_ROUGHNESSMAP

	varying vec2 vSheenRoughnessMapUv;

#endif
#ifdef USE_SPECULARMAP

	varying vec2 vSpecularMapUv;

#endif
#ifdef USE_SPECULAR_COLORMAP

	varying vec2 vSpecularColorMapUv;

#endif
#ifdef USE_SPECULAR_INTENSITYMAP

	varying vec2 vSpecularIntensityMapUv;

#endif
#ifdef USE_TRANSMISSIONMAP

	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;

#endif
#ifdef USE_THICKNESSMAP

	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;

#endif


#ifdef USE_MAP

	uniform sampler2D map;

#endif


#ifdef USE_ALPHAMAP

	uniform sampler2D alphaMap;

#endif


#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif


#ifdef USE_ALPHAHASH

	/**
	 * See: https://casual-effects.com/research/Wyman2017Hashed/index.html
	 */

	const float ALPHA_HASH_SCALE = 0.05; // Derived from trials only, and may be changed.

	float hash2D( vec2 value ) {

		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );

	}

	float hash3D( vec3 value ) {

		return hash2D( vec2( hash2D( value.xy ), value.z ) );

	}

	float getAlphaHashThreshold( vec3 position ) {

		// Find the discretized derivatives of our coordinates
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );

		// Find two nearest log-discretized noise scales
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);

		// Compute alpha thresholds at our two noise scales
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);

		// Factor to interpolate lerp with
		float lerpFactor = fract( log2( pixScale ) );

		// Interpolate alpha threshold from noise at two scales
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;

		// Pass into CDF to compute uniformly distrib threshold
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);

		// Find our final, uniformly distributed alpha threshold (ατ)
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;

		// Avoids ατ == 0. Could also do ατ =1-ατ
		return clamp( threshold , 1.0e-6, 1.0 );

	}

#endif


#ifdef USE_AOMAP

	uniform sampler2D aoMap;
	uniform float aoMapIntensity;

#endif


#ifdef USE_LIGHTMAP

	uniform sampler2D lightMap;
	uniform float lightMapIntensity;

#endif


#ifdef USE_EMISSIVEMAP

	uniform sampler2D emissiveMap;

#endif


#ifdef USE_ENVMAP

	uniform float envMapIntensity;
	uniform float flipEnvMap;
	uniform mat3 envMapRotation;

	#ifdef ENVMAP_TYPE_CUBE
		uniform samplerCube envMap;
	#else
		uniform sampler2D envMap;
	#endif
	
#endif


#ifdef USE_ENVMAP

	uniform float reflectivity;

	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )

		#define ENV_WORLDPOS

	#endif

	#ifdef ENV_WORLDPOS

		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif

#endif


#ifdef USE_FOG

	uniform vec3 fogColor;
	varying float vFogDepth;

	#ifdef FOG_EXP2

		uniform float fogDensity;

	#else

		uniform float fogNear;
		uniform float fogFar;

	#endif

#endif



float G_BlinnPhong_Implicit( /* const in float dotNL, const in float dotNV */ ) {

	// geometry term is (n dot l)(n dot v) / 4(n dot l)(n dot v)
	return 0.25;

}

float D_BlinnPhong( const in float shininess, const in float dotNH ) {

	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );

}

vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {

	vec3 halfDir = normalize( lightDir + viewDir );

	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );

	vec3 F = F_Schlick( specularColor, 1.0, dotVH );

	float G = G_BlinnPhong_Implicit( /* dotNL, dotNV */ );

	float D = D_BlinnPhong( shininess, dotNH );

	return F * ( G * D );

} // validated



uniform bool receiveShadow;
uniform vec3 ambientLightColor;

#if defined( USE_LIGHT_PROBES )

	uniform vec3 lightProbe[ 9 ];

#endif

// get the irradiance (radiance convolved with cosine lobe) at the point 'normal' on the unit sphere
// source: https://graphics.stanford.edu/papers/envmap/envmap.pdf
vec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {

	// normal is assumed to have unit length

	float x = normal.x, y = normal.y, z = normal.z;

	// band 0
	vec3 result = shCoefficients[ 0 ] * 0.886227;

	// band 1
	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;
	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;
	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;

	// band 2
	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;
	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;
	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;
	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );

	return result;

}

vec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {

	vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );

	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );

	return irradiance;

}

vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {

	vec3 irradiance = ambientLightColor;

	return irradiance;

}

float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {

	// based upon Frostbite 3 Moving to Physically-based Rendering
	// page 32, equation 26: E[window1]
	// https://seblagarde.files.wordpress.com/2015/07/course_notes_moving_frostbite_to_pbr_v32.pdf
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );

	if ( cutoffDistance > 0.0 ) {

		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );

	}

	return distanceFalloff;

}

float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {

	return smoothstep( coneCosine, penumbraCosine, angleCosine );

}

#if 1 > 0

	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};

	uniform DirectionalLight directionalLights[ 1 ];

	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {

		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;

	}

#endif


#if 0 > 0

	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};

	uniform PointLight pointLights[ 0 ];

	// light is an out parameter as having it as a return value caused compiler errors on some devices
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {

		vec3 lVector = pointLight.position - geometryPosition;

		light.direction = normalize( lVector );

		float lightDistance = length( lVector );

		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );

	}

#endif


#if 0 > 0

	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};

	uniform SpotLight spotLights[ 0 ];

	// light is an out parameter as having it as a return value caused compiler errors on some devices
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {

		vec3 lVector = spotLight.position - geometryPosition;

		light.direction = normalize( lVector );

		float angleCos = dot( light.direction, spotLight.direction );

		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );

		if ( spotAttenuation > 0.0 ) {

			float lightDistance = length( lVector );

			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );

		} else {

			light.color = vec3( 0.0 );
			light.visible = false;

		}

	}

#endif


#if 0 > 0

	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};

	// Pre-computed values of LinearTransformedCosine approximation of BRDF
	// BRDF approximation Texture is 64x64
	uniform sampler2D ltc_1; // RGBA Float
	uniform sampler2D ltc_2; // RGBA Float

	uniform RectAreaLight rectAreaLights[ 0 ];

#endif


#if 1 > 0

	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};

	uniform HemisphereLight hemisphereLights[ 1 ];

	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {

		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;

		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );

		return irradiance;

	}

#endif


#ifndef FLAT_SHADED

	varying vec3 vNormal;

	#ifdef USE_TANGENT

		varying vec3 vTangent;
		varying vec3 vBitangent;

	#endif

#endif


varying vec3 vViewPosition;

struct LambertMaterial {

	vec3 diffuseColor;
	float specularStrength;

};

void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {

	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;

	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );

}

void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {

	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );

}

#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert


#if 0 > 0

	varying vec4 vSpotLightCoord[ 0 ];

#endif

#if 0 > 0

	uniform sampler2D spotLightMap[ 0 ];

#endif

#ifdef USE_SHADOWMAP

	#if 1 > 0

		uniform sampler2D directionalShadowMap[ 1 ];
		varying vec4 vDirectionalShadowCoord[ 1 ];

		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};

		uniform DirectionalLightShadow directionalLightShadows[ 1 ];

	#endif

	#if 0 > 0

		uniform sampler2D spotShadowMap[ 0 ];

		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};

		uniform SpotLightShadow spotLightShadows[ 0 ];

	#endif

	#if 0 > 0

		uniform sampler2D pointShadowMap[ 0 ];
		varying vec4 vPointShadowCoord[ 0 ];

		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};

		uniform PointLightShadow pointLightShadows[ 0 ];

	#endif

	float texture2DCompare( sampler2D depths, vec2 uv, float compare ) {

		float depth = unpackRGBAToDepth( texture2D( depths, uv ) );

		#ifdef USE_REVERSED_DEPTH_BUFFER

			return step( depth, compare );

		#else

			return step( compare, depth );

		#endif

	}

	vec2 texture2DDistribution( sampler2D shadow, vec2 uv ) {

		return unpackRGBATo2Half( texture2D( shadow, uv ) );

	}

	float VSMShadow( sampler2D shadow, vec2 uv, float compare ) {

		float occlusion = 1.0;

		vec2 distribution = texture2DDistribution( shadow, uv );

		#ifdef USE_REVERSED_DEPTH_BUFFER

			float hard_shadow = step( distribution.x, compare );

		#else

			float hard_shadow = step( compare, distribution.x );

		#endif

		if ( hard_shadow != 1.0 ) {

			float distance = compare - distribution.x;
			float variance = max( 0.00000, distribution.y * distribution.y );
			float softness_probability = variance / (variance + distance * distance ); // Chebeyshevs inequality
			softness_probability = clamp( ( softness_probability - 0.3 ) / ( 0.95 - 0.3 ), 0.0, 1.0 ); // 0.3 reduces light bleed
			occlusion = clamp( max( hard_shadow, softness_probability ), 0.0, 1.0 );

		}
		return occlusion;

	}

	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {

		float shadow = 1.0;

		shadowCoord.xyz /= shadowCoord.w;
		shadowCoord.z += shadowBias;

		bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
		bool frustumTest = inFrustum && shadowCoord.z <= 1.0;

		if ( frustumTest ) {

		#if defined( SHADOWMAP_TYPE_PCF )

			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;

			float dx0 = - texelSize.x * shadowRadius;
			float dy0 = - texelSize.y * shadowRadius;
			float dx1 = + texelSize.x * shadowRadius;
			float dy1 = + texelSize.y * shadowRadius;
			float dx2 = dx0 / 2.0;
			float dy2 = dy0 / 2.0;
			float dx3 = dx1 / 2.0;
			float dy3 = dy1 / 2.0;

			shadow = (
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy1 ), shadowCoord.z )
			) * ( 1.0 / 17.0 );

		#elif defined( SHADOWMAP_TYPE_PCF_SOFT )

			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx = texelSize.x;
			float dy = texelSize.y;

			vec2 uv = shadowCoord.xy;
			vec2 f = fract( uv * shadowMapSize + 0.5 );
			uv -= f * texelSize;

			shadow = (
				texture2DCompare( shadowMap, uv, shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( dx, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( 0.0, dy ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, 0.0 ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 0.0 ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, dy ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( 0.0, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 0.0, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( texture2DCompare( shadowMap, uv + vec2( dx, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( dx, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( mix( texture2DCompare( shadowMap, uv + vec2( -dx, -dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, -dy ), shadowCoord.z ),
						  f.x ),
					 mix( texture2DCompare( shadowMap, uv + vec2( -dx, 2.0 * dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 2.0 * dy ), shadowCoord.z ),
						  f.x ),
					 f.y )
			) * ( 1.0 / 9.0 );

		#elif defined( SHADOWMAP_TYPE_VSM )

			shadow = VSMShadow( shadowMap, shadowCoord.xy, shadowCoord.z );

		#else // no percentage-closer filtering:

			shadow = texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );

		#endif

		}

		return mix( 1.0, shadow, shadowIntensity );

	}

	// cubeToUV() maps a 3D direction vector suitable for cube texture mapping to a 2D
	// vector suitable for 2D texture mapping. This code uses the following layout for the
	// 2D texture:
	//
	// xzXZ
	//  y Y
	//
	// Y - Positive y direction
	// y - Negative y direction
	// X - Positive x direction
	// x - Negative x direction
	// Z - Positive z direction
	// z - Negative z direction
	//
	// Source and test bed:
	// https://gist.github.com/tschw/da10c43c467ce8afd0c4

	vec2 cubeToUV( vec3 v, float texelSizeY ) {

		// Number of texels to avoid at the edge of each square

		vec3 absV = abs( v );

		// Intersect unit cube

		float scaleToCube = 1.0 / max( absV.x, max( absV.y, absV.z ) );
		absV *= scaleToCube;

		// Apply scale to avoid seams

		// two texels less per square (one texel will do for NEAREST)
		v *= scaleToCube * ( 1.0 - 2.0 * texelSizeY );

		// Unwrap

		// space: -1 ... 1 range for each square
		//
		// #X##		dim    := ( 4 , 2 )
		//  # #		center := ( 1 , 1 )

		vec2 planar = v.xy;

		float almostATexel = 1.5 * texelSizeY;
		float almostOne = 1.0 - almostATexel;

		if ( absV.z >= almostOne ) {

			if ( v.z > 0.0 )
				planar.x = 4.0 - v.x;

		} else if ( absV.x >= almostOne ) {

			float signX = sign( v.x );
			planar.x = v.z * signX + 2.0 * signX;

		} else if ( absV.y >= almostOne ) {

			float signY = sign( v.y );
			planar.x = v.x + 2.0 * signY + 2.0;
			planar.y = v.z * signY - 2.0;

		}

		// Transform to UV space

		// scale := 0.5 / dim
		// translate := ( center + 0.5 ) / dim
		return vec2( 0.125, 0.25 ) * planar + vec2( 0.375, 0.75 );

	}

	float getPointShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {

		float shadow = 1.0;

		// for point lights, the uniform @vShadowCoord is re-purposed to hold
		// the vector from the light to the world-space position of the fragment.
		vec3 lightToPosition = shadowCoord.xyz;
		
		float lightToPositionLength = length( lightToPosition );

		if ( lightToPositionLength - shadowCameraFar <= 0.0 && lightToPositionLength - shadowCameraNear >= 0.0 ) {

			// dp = normalized distance from light to fragment position
			float dp = ( lightToPositionLength - shadowCameraNear ) / ( shadowCameraFar - shadowCameraNear ); // need to clamp?
			dp += shadowBias;

			// bd3D = base direction 3D
			vec3 bd3D = normalize( lightToPosition );

			vec2 texelSize = vec2( 1.0 ) / ( shadowMapSize * vec2( 4.0, 2.0 ) );

			#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT ) || defined( SHADOWMAP_TYPE_VSM )

				vec2 offset = vec2( - 1, 1 ) * shadowRadius * texelSize.y;

				shadow = (
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxx, texelSize.y ), dp )
				) * ( 1.0 / 9.0 );

			#else // no percentage-closer filtering

				shadow = texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp );

			#endif

		}

		return mix( 1.0, shadow, shadowIntensity );

	}

#endif


#ifdef USE_BUMPMAP

	uniform sampler2D bumpMap;
	uniform float bumpScale;

	// Bump Mapping Unparametrized Surfaces on the GPU by Morten S. Mikkelsen
	// https://mmikk.github.io/papers3d/mm_sfgrad_bump.pdf

	// Evaluate the derivative of the height w.r.t. screen-space using forward differencing (listing 2)

	vec2 dHdxy_fwd() {

		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );

		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;

		return vec2( dBx, dBy );

	}

	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {

		// normalize is done to ensure that the bump map looks the same regardless of the texture's scale
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm; // normalized

		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );

		float fDet = dot( vSigmaX, R1 ) * faceDirection;

		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );

	}

#endif


#ifdef USE_NORMALMAP

	uniform sampler2D normalMap;
	uniform vec2 normalScale;

#endif

#ifdef USE_NORMALMAP_OBJECTSPACE

	uniform mat3 normalMatrix;

#endif

#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )

	// Normal Mapping Without Precomputed Tangents
	// http://www.thetenthplanet.de/archives/1180

	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {

		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );

		vec3 N = surf_norm; // normalized

		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );

		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;

		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );

		return mat3( T * scale, B * scale, N );

	}

#endif


#ifdef USE_SPECULARMAP

	uniform sampler2D specularMap;

#endif


#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )

	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;

#endif


#if 0 > 0

	varying vec3 vClipPosition;

	uniform vec4 clippingPlanes[ 0 ];

#endif


  uniform float clock;
  uniform sampler2D uBays;
  #define vWorld vStreetWorld
  #define uDirection streetSun
  #define uSun vec3(1.09,.84,.65)
  #define night streetNight
  #define storm streetStorm
  #define dusk uStreetDusk
  // Select only the lightweight sky fallback and the full intersection path.
  #define CITY_LOW
  #define CITY_FULL
  
vec3 roomRand(vec3 p) {
  p = fract(p * vec3(.14389,.09167,.12113));
  p += dot(p, p.yzx + 17.43);
  return fract((p.xxy + p.yzz) * p.zyx);
}

// On a thin projected mullion one texture gradient can become singular.
// Some anisotropic texture units then return NaN even from an 8-bit map.
// Recover the *same texel* at a bounded mip before tracing the next step.
// This prevents even a single invalid channel from entering HDR history.
vec4 baySample(highp sampler2D imageMap,vec2 st,vec2 dx,vec2 dy){
  vec4 sampleColor=textureGrad(imageMap,st,dx,dy);
  if(any(isnan(sampleColor))||any(isinf(sampleColor))){
    vec2 px=vec2(textureSize(imageMap,0));
    float lod=log2(max(max(length(px*dx),length(px*dy)),1.));
    sampleColor=textureLod(imageMap,st,clamp(lod,0.,4.));
  }
  return sampleColor;
}

vec2 bayUV(vec2 base, vec2 uv, float width) {
  // Large guard texels wrap each panel independently. Limit the footprint
  // at oblique angles to protect from adjacent cells in very coarse mips.
  float m = min(.27, max(0.0, width*.83-.02));
  return base + clamp(fract(uv), vec2(m), vec2(1.0-m)) * (11.0/96.0);
}


  
uniform sampler2D uSigns;

vec3 creative(float n, vec2 uv, float lod) {
  vec2 tile=vec2(mod(n,4.),7.-floor(n*.25));
  float edge=max(0.,exp2(ceil(min(5.28,lod)))*.68-8.)/368.;
  vec2 st=tile+clamp(uv,vec2(edge),vec2(1.-edge))*(368./384.)+(8./384.);
  return textureLod(uSigns,st*vec2(.25,.125),min(lod,5.28)).rgb;
}

vec3 signRadiance(float style,vec2 uv,float seed,float lod) {
  if(style>=102.) {
    float edge=min(fract(uv.x),1.-fract(uv.x));
    float joint=.43+.57*smoothstep(.003,.019,edge);
    vec3 red=style==102.?vec3(.926,.009,.027):vec3(.49,.011,.018);
    return red*joint*(.79+.49*night);
  }
  if(style>=96.) {
    vec3 neon=style==96.?vec3(1.,.056,.022):style==97.?vec3(1.,.53,.18):
      style==98.?vec3(.21,.66,1.):style==99.?vec3(.92,.96,1.):
      style==100.?vec3(.84,.093,.31):vec3(.05,.21,.45);
    float level=style==101.?.62:style==99.?1.67:2.58;
    if(style==96.)level*=.78+.18*sin(clock*1.8+seed);
    return level*neon*(.32+.68*night+.34*dusk);
  }
  float n=style-64.;
  bool animated=n<16.;
  float phase=clock*(.059+.023*fract(seed*.416))+.75*fract(seed*.519);
  float slide=floor(phase);
  float group=8.*floor(n*.125);
  float current=animated?group+mod(n+slide*3.,8.):n;
  vec3 board=creative(current,uv,lod);
  if(animated) {
    float fade=smoothstep(.927,.995,fract(phase));
    if(fade>.001)board=mix(board,creative(group+mod(current+3.,8.),uv,lod),fade);
    // Slow, broad glints move across the housing. The micro LED structure
    // is visible at close range and integrated away at distance.
    float sweep=fract(.127*clock+seed*.41)*1.82-.4;
    board*=1.+.079*exp(-63.*pow(abs(uv.x+.22*uv.y-sweep),2.));
    float stripe=.92+.08*abs(sin(304.*uv.y));
    board*=mix(stripe,1.,smoothstep(.1,1.2,lod));
    board*=1.34+.58*night+.28*dusk;
  } else {
    float lettering=smoothstep(.21,.57,dot(board,vec3(.24,.67,.09)));
    board*=mix(.67-.24*night,1.29+night*.71,lettering);
  }
  float edge=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
  return board*(.73+.27*smoothstep(.0,.013,edge));
}


  
vec3 reflection(vec3 ray, float elevation, float lod) {
  float up=saturate(ray.y);
  float toward=saturate(dot(ray,uDirection));
  float warm=toward*toward;
  #if defined(CITY_LOW)
    vec3 rgb=mix(vec3(.97,1.03,1.11),vec3(.14,.39,.77),sqrt(up));
    rgb=mix(rgb,vec3(1.85,1.0,.39),warm*warm*(.53+.31*dusk));
    vec3 ground=mix(vec3(.079,.104,.13),vec3(.33,.29,.26),warm);
    vec3 env=mix(ground,rgb,smoothstep(-.21,.35,ray.y+.001*elevation));
    env*=mix(vec3(1.),vec3(.11,.19,.36),night);
    return mix(env,vec3(.67,.82,1.)*dot(env,vec3(.17,.32,.11)),.78*storm);
  #else
    vec2 uv=vec2(atan(ray.z,ray.x)/(2.*PI),asin(clamp(ray.y,-1.,1.))/PI)+.5;
    float h=smoothstep(15.,138.,elevation);
    uv.y=clamp(uv.y+(h-.5)*.104,.04,.96)*.5;
    vec3 high=textureLod(uReflection,uv,lod).rgb;
    vec3 low=textureLod(uReflection,uv+vec2(0.,.5),lod).rgb;
    vec3 photo=mix(low*.77,high*1.04,h);
    photo*=mix(vec3(.88,.95,1.08),vec3(1.35,1.03,.85),warm);
    photo*=mix(vec3(1.),vec3(.81,.669,.605)+warm*vec3(.63,.26,.04),dusk);
    photo*=mix(vec3(1.),vec3(.13,.21,.33),night);
    photo=mix(photo,vec3(.71,.84,1.)*dot(photo,vec3(.17,.32,.11)),.72*storm);
    // Rays below sky level still catch a broad warm band reflected off
    // sunlit parapets. Follow the sun azimuth and fade through cloud cover.
    float sunsetBand=warm*warm*exp(-abs(ray.y+.035)*7.);
    photo+=vec3(.27,.116,.042)*sunsetBand*dusk*(1.-night)*(1.-storm);
    float horizon=mix(.31,.03,h);
    float openSky=smoothstep(horizon-.106,horizon+.196,ray.y);
    if (openSky<.01) return photo;
    #ifdef USE_FOG
      vec3 haze=fogColor;
    #else
      vec3 haze=vec3(.73,.81,.93);
    #endif
    vec3 sky=reflectedSky(ray,uDirection,haze,max(.83,lod-.52));
    return mix(photo,sky,openSky);
  #endif
}

#ifdef CITY_FULL
ivec2 boxRecord(int i) { return ivec2((i&63)*4,i>>6); }
vec3 safeInverse(vec3 r) {
  return mix(vec3(-1.),vec3(1.),step(vec3(0.),r))/max(vec3(.00001),abs(r));
}
vec3 localReflection(vec3 env, vec3 normal, vec3 ray, float dist, float weight) {
  vec3 origin=vWorld+normal*.45;
  vec3 p=vec3(origin.xz-uDistrictOrigin.xy,origin.y);
  vec3 dir=ray.xzy;
  vec3 inv=safeInverse(dir);
  int end=int(texelFetch(uDistrictPlanes,ivec2(3,0),0).a+.5);
  int index=0;
  float best=242.;
  vec3 hit=vec3(0.);
  vec3 n=vec3(0.);
  vec4 metric=vec4(0.);
  float style=-1.,boardSeed=0.;
  for(int k=0;k<78;k++) {
    if(index>=end) break;
    ivec2 loc=boxRecord(index);
    vec4 bounds=texelFetch(uDistrictPlanes,loc,0);
    vec4 limits=texelFetch(uDistrictPlanes,loc+ivec2(1,0),0);
    ++index;
    if (limits.z>.5) {
      vec3 a=(vec3(bounds.xy,limits.x)-p)*inv;
      vec3 b=(vec3(bounds.zw,limits.y)-p)*inv;
      vec3 enter=min(a,b),exitT=max(a,b);
      float from=max(max(enter.x,enter.y),max(.06,enter.z));
      float to=min(min(exitT.x,exitT.y),min(best,exitT.z));
      if(from>=to) index=int(limits.z+.5);
      continue;
    }
    vec4 shape=texelFetch(uDistrictPlanes,loc+ivec2(2,0),0);
    vec2 u=shape.xy,v=vec2(-u.y,u.x);
    vec2 delta=p.xy-bounds.xy;
    vec3 localPos=vec3(dot(delta,u),dot(delta,v),p.z);
    vec3 localDir=vec3(dot(dir.xy,u),dot(dir.xy,v),dir.z);
    vec3 inLocal=safeInverse(localDir);
    vec3 a=(vec3(-bounds.zw,limits.x)-localPos)*inLocal;
    vec3 b=(vec3(bounds.zw,limits.y)-localPos)*inLocal;
    vec3 enter=min(a,b),exitT=max(a,b);
    float t=max(max(enter.x,enter.y),enter.z);
    float outT=min(min(exitT.x,exitT.y),exitT.z);
    // Ignore a ray starting inside its own broad-phase volume.
    if(t<.96 || t>=min(best,outT)) continue;
    best=t;
    style=limits.w;
    vec3 q=localPos+t*localDir;
    float roof=step(max(enter.x,enter.y),enter.z);
    bool side=enter.x>enter.y;
    vec2 facing=side?-sign(localDir.x)*u:-sign(localDir.y)*v;
    n=vec3(facing.x,roof,facing.y);
    hit=vec3(side?q.y:-sign(localDir.y)*q.x,q.z-limits.x,limits.y-q.z);
    if(style>=64.) {
      if(side || roof>.5) style=57.;
      else boardSeed=texelFetch(uDistrictPlanes,loc+ivec2(3,0),0).x;
    }
    metric=vec4(shape.zw,side?bounds.w:bounds.z,limits.y-limits.x);
  }
  if(style<0.) return env;
  if(style>=64.) {
    vec2 coord=vec2(hit.x/metric.z*.5+.5,hit.y/metric.w);
    vec3 display=signRadiance(style,coord,boardSeed,clamp(log2(.061*(dist+best)),1.,4.3));
    return mix(env,.68*display,weight*(1.-smoothstep(89.,244.,best))*(1.-smoothstep(103.,270.,dist)));
  }
  float roof=n.y;
  n=mix(n,vec3(0.,1.,0.),roof);
  float bays=max(1.,floor(2.*metric.z/metric.x+.5));
  vec2 uv=vec2((hit.x/metric.z*.5+.5)*bays,hit.y/metric.y);
  vec2 atlas=(vec2(mod(style,8.),7.-floor(style/8.))+.0416667)*.125;
  float blur=clamp(2.68+log2(.017*(dist+best)+.71),2.43,5.89);
  vec4 panel=textureLod(uBays,bayUV(atlas,uv,.085),blur);
  vec3 point=origin+ray*best;
  vec2 visible=districtLight(point+n*1.93);
  #if 1 > 0
    vec3 beam=directionalLights[0].color*RECIPROCAL_PI;
  #else
    vec3 beam=uSun*(1.-night);
  #endif
  vec3 light=vec3(.204,.25,.31)*visible.x*(1.-.72*night)+beam*visible.y*saturate(dot(n,uDirection));
  vec3 base=mix(panel.rgb,vec3(.212,.209,.198),roof);
  // The second bounce carries the orientation of the reflected tower.
  // Reuse the local hits rather than recursing through the box tree.
  vec3 second=reflect(ray,n);
  float sunFacing=saturate(dot(second,uDirection));
  float glow=sunFacing*sunFacing*smoothstep(-.51,.13,second.y);
  vec3 reflected=mix(vec3(.049,.078,.105),vec3(.183,.252,.336),smoothstep(-.25,.37,second.y));
  reflected+=vec3(.29,.143,.054)*glow*glow*dusk*(1.-storm);
  vec3 schedule=roomRand(vec3(floor(uv.x*.265),floor(uv.y),style+.64));
  vec3 glazed=mix(reflected,vec3(.012,.024,.045),night);
  glazed*=.84+.30*schedule.x;
  glazed+=vec3(.29,.164,.077)*(.37*dusk+.87*night)*smoothstep(.71,.935,schedule.y);
  vec3 nearby=mix(base*light,glazed,saturate(1.95*(1.-panel.a))*(1.-roof));
  float attenuation=(1.-smoothstep(97.,242.,best))*(1.-smoothstep(103.,270.,dist));
  return mix(env,nearby,weight*attenuation);
}
#endif

  
uniform sampler2D uWetBillboards;
vec3 boardSample(float n,vec2 uv,float mip){
  vec2 tile=vec2(mod(n,4.),7.-floor(n*.25));
  float edge=max(0.,exp2(ceil(mip))*.68-8.)/368.;
  vec2 st=tile+clamp(uv,vec2(edge),vec2(1.-edge))*(368./384.)+(8./384.);
  return textureLod(uWetBillboards,st*vec2(.25,.125),mip).rgb;
}
// Intersect a reflected view ray with the real display rectangles. Glass
// and film of rain use the same animated advertising atlas as the facade.
vec3 boardInPuddle(vec3 point,vec3 ray,float pool,float night){
  if(uBoardCount==0 || ray.y<.01)return vec3(0.);
  float nearest=181.,coverage=0.;
  // A rough wet surface reflects an angular lobe, not a delta function.
  // Project that lobe onto each rectangular emitter. At grazing angles the
  // upper and lower edges spread into the pavement by different amounts.
  vec2 footprint=vec2(.001);
  int which=-1;
  vec2 uv=vec2(0.);
  for(int i=0;i<12;++i){
    if(i>=uBoardCount)break;
    vec4 frame=uBoardFrame[i];
    vec3 center=uBoardCenter[i].xyz;
    vec2 N=vec2(-frame.y,frame.x);
    float d=dot(ray.xz,N);
    if(d>=-.024)continue;
    float t=dot(center.xz-point.xz,N)/d;
    if(t<=.05||t>=nearest)continue;
    vec3 hit=point+t*ray-center;
    vec2 st=vec2(dot(hit.xz,frame.xy),hit.y)/frame.zw;
    float cone=.012+.068*(1.-pool)*(1.-pool)+.013*(1.-pool);
    float blur=t*cone*inversesqrt(max(.038,abs(d)));
    vec2 halfCone=clamp(blur*vec2(.72,1.38)/max(vec2(.15),frame.zw),vec2(.009),vec2(.62));
    if(any(greaterThan(abs(st),.5+halfCone)))continue;
    vec2 spread=smoothstep(-halfCone,halfCone,vec2(.5)-abs(st))*
       smoothstep(-halfCone,halfCone,vec2(.5)+abs(st));
    float score=spread.x*spread.y;
    if(score<.018)continue;
    nearest=t;
    which=i;
    uv=st+.5;
    footprint=halfCone;
    coverage=score;
  }
  if(which<0)return vec3(0.);
  float mip=clamp(log2(240.*max(.001,min(footprint.x,footprint.y))),1.25,4.75);
  vec4 style=uBoardBlend[which];
  vec3 col=boardSample(uBoardLumen[which].w,uv,mip);
  if(style.y>.002)col=mix(col,boardSample(style.x,uv,mip),style.y);
  if(max(footprint.x,footprint.y)>.024) {
    vec2 v=vec2(.13,.58)*footprint;
    vec2 h=vec2(.63,-.19)*footprint;
    float tile=uBoardLumen[which].w;
    vec3 spread=boardSample(tile,uv-v,mip)+boardSample(tile,uv+v,mip)
      +boardSample(tile,uv-h,mip)+boardSample(tile,uv+h,mip);
    col=mix(col,.25*spread,.68*(1.-style.y));
  }
  return col*coverage*(1.46+.61*night)*(1.-smoothstep(96.,181.,nearest));
}

  #undef CITY_FULL
  #undef CITY_LOW
  #undef vWorld
  #undef uDirection
  #undef uSun
  #undef night
  #undef storm
  #undef dusk
  #define CAR_REFLECTIONS

float cabinShape(vec2 p,vec2 size) {
  vec2 q=abs(p)/size;
  float d=dot(q*q,q*q);
  return 1.-smoothstep(.78,1.18,d);
}
vec3 cabinLight(vec3 panel,vec3 view,float occupied,float sunlit) {
  vec2 uv=panel.xy;
  float t=uv.y;
  bool side=panel.z>2.5;
  bool front=panel.z<1.5;
  vec2 offset=vec2(side?view.z:view.x,view.y);
  vec2 farPane=uv-offset*vec2(.82,.75);
  float fill=cabinShape(farPane-vec2(0.,.49),vec2(side?1.22:.68,.35));
  vec2 seat=uv-offset*vec2(.48,.42);
  float x=side?abs(seat.x-.36)-.58:abs(seat.x)-.46;
  float cushion=cabinShape(vec2(x,seat.y-.13),vec2(.284,.197));
  float rest=cabinShape(vec2(x,seat.y-.422),vec2(.144,.147));
  float silhouette=max(cushion,rest);
  if(front) {
    vec2 driver=uv-offset*vec2(.36,.34)+vec2(.46,0.);
    float head=cabinShape(driver-vec2(0.,.565),vec2(.142,.19));
    float coat=cabinShape(driver-vec2(0.,.234),vec2(.274,.191));
    silhouette=max(silhouette,occupied*max(head,coat));
  }
  vec3 light=vec3(.032,.043,.057)*(.7+.6*sunlit);
  vec3 cabin=light*(.23+fill*.74)*(1.-.78*silhouette);
  if(front){
    float mirror=cabinShape(uv-offset*.09-vec2(0.,.812),vec2(.158,.048));
    float stalk=cabinShape(uv-vec2(0.,.92),vec2(.018,.102));
    float dash=1.-smoothstep(.118,.143,t+.08*uv.x*uv.x);
    float wheel=1.-smoothstep(.012,.031,abs(length((uv+vec2(.46,-.107)-offset*.23)*vec2(1.,1.14))-.23));
    cabin*=1.-.89*max(max(stalk,mirror),max(wheel,dash));
  }
  return cabin*(1.-.8*streetNight);
}

  float oblong(vec3 p,vec3 d,vec3 center,vec3 invR) {
    vec3 x=(p-center)*invR;
    vec3 v=d*invR;
    float t=clamp(-dot(v,x)/max(dot(v,v),.001),0.,3.03);
    vec3 nearest=x+v*t;
    return 1.-smoothstep(.83,1.14,dot(nearest,nearest));
  }
  // First-hit silhouettes through tinted panes keep the headrests, wheel
  // and dashboard in perspective without transparent sorting or extra draws.
  vec3 upholstery(vec3 p,vec3 dir,float kind,float occupied) {
    p.y-=kind<.5?.0:kind<1.5?.066:.18;
    float occlusion=0.;
    float driver=0.;
    for(int i=0;i<2;i++) {
      float side=i==0?-.414:.414;
      for(int j=0;j<2;j++){
        float row=j==0?.018:.981;
        float head=oblong(p,dir,vec3(side,1.166,row),vec3(7.08,9.3,11.8));
        float rest=oblong(p,dir,vec3(side,.814,row-.022),vec3(3.85,3.24,8.4));
        occlusion=max(occlusion,max(head,rest));
      }
    }
    if(occupied>.5){
      driver=oblong(p,dir,vec3(-.414,1.194,-.139),vec3(9.55,7.48,8.83));
      driver=max(driver,oblong(p,dir,vec3(-.416,.901,-.142),vec3(4.62,3.56,6.51)));
    }
    float dashboard=oblong(p,dir,vec3(0.,.852,-1.082),vec3(1.16,7.47,2.67));
    // The hub and rim share a tilted plane in front of the driver. The
    // overhead mirror sits farther back than the inner face of the glass.
    vec3 hub=vec3(-.414,.954,-.556);
    vec3 wheelN=vec3(.0,.38,.925);
    float denom=dot(dir,wheelN);
    float t=dot(hub-p,wheelN)/(abs(denom)<.0001?.0001:denom);
    if(t>.0&&t<3.){
      float radius=length(p+t*dir-hub);
      float rim=1.-smoothstep(.011,.023,abs(radius-.176));
      dashboard=max(dashboard,max(rim,1.-smoothstep(.041,.052,radius)));
    }
    float mirror=oblong(p,dir,vec3(.0,1.327,-.598),vec3(7.16,24.7,36.5));
    mirror=max(mirror,oblong(p,dir,vec3(.0,1.374,-.603),vec3(66.,15.7,68.)));
    occlusion=max(occlusion,mirror);
    float exitT=min(min((.774-sign(dir.x)*p.x)/max(.002,abs(dir.x)),
      (1.31-sign(dir.z)*(p.z-.14))/max(.002,abs(dir.z))),2.7);
    float exitY=p.y+dir.y*max(.13,exitT);
    float transmission=smoothstep(.84,.99,exitY)*(1.-smoothstep(1.288,1.373,exitY));
    vec3 trim=mix(vec3(.014,.017,.021),vec3(.068,.096,.115),transmission);
    trim=mix(trim,vec3(.009,.013,.017),max(occlusion,dashboard));
    return mix(trim,vec3(.006,.007,.009),driver);
  }

  #ifdef FITTED_CAR
  vec3 scatterSeed(vec3 cell){
    vec3 p=fract(cell*vec3(.1031,.11369,.13787));
    p+=dot(p,p.yzx+19.19);
    return fract((p.xxy+p.yzz)*p.zyx);
  }
  // A millimetric meniscus changes the reflected ray. Filter each field
  // before it becomes smaller than a screen pixel. The windshield wipers
  // clear a pair of overlapping arcs above the bottom seal.
  vec3 beadNormal(vec3 n,vec3 p,float tag,float wet,float width){
    vec2 uv=abs(n.y)>.69?p.xz:abs(n.z)>.68?p.xy:p.zy;
    if(tag>1.5&&tag<2.5) {
      vec2 a=vec2(p.x+.39,(p.y-.89)*1.54);
      float clear=1.-smoothstep(.478,.492,min(length(a),length(a-vec2(.65,0.))));
      wet*=1.-.93*clear;
    }
    vec2 q=uv*vec2(77.,69.);
    vec3 seed=scatterSeed(vec3(floor(q),24.));
    vec2 r=fract(q)-.5-(seed.xy-.5)*.59;
    float radius=.045+.133*seed.z;
    float blur=min(.23,39.*width);
    float a=1.-smoothstep(max(.0,radius-blur),radius+.011+blur,length(r));
    vec3 tangent=abs(n.y)<.79?normalize(cross(n,vec3(0.,1.,0.))):normalize(cross(n,vec3(0.,0.,1.)));
    return normalize(n+wet*a*(r.x*tangent+r.y*cross(n,tangent))*2.1);
  }
  #endif

void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );

#if 0 > 0

	vec4 plane;

	#ifdef ALPHA_TO_COVERAGE

		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;

		

		#if 0 < 0

			float unionClipOpacity = 1.0;

			

			clipOpacity *= 1.0 - unionClipOpacity;

		#endif

		diffuseColor.a *= clipOpacity;

		if ( diffuseColor.a == 0.0 ) discard;

	#else

		

		#if 0 < 0

			bool clipped = true;

			

			if ( clipped ) discard;

		#endif

	#endif

#endif

	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;

#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )

	// Doing a strict comparison with == 1.0 can cause noise artifacts
	// on some platforms. See issue #17623.
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;

#endif


#ifdef USE_MAP

	vec4 sampledDiffuseColor = texture2D( map, vMapUv );

	#ifdef DECODE_VIDEO_TEXTURE

		// use inline sRGB decode until browsers properly support SRGB8_ALPHA8 with video textures (#26516)

		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );

	#endif

	diffuseColor *= sampledDiffuseColor;

#endif

	
        float tag=vBody.w;
        #ifdef FITTED_CAR
          // Keep the view clear only if the lens itself enters the hull.
          if(vLocalEye.w<.999&&vLocalEye.w<=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))))discard;
        #endif
        bool packedPane=vLights.w>2.5&&tag>1.5&&tag<2.5;
        diffuseColor.rgb*=packedPane?vec3(.004,.008,.011):vBody.rgb;
        float power=clamp(streetNight+.85*streetStorm,0.,1.);
        if(tag>3.5&&tag<4.5)totalEmissiveRadiance+=vec3(.71,.84,1.)*(.207+power*3.47)*vLights.z;
        if(tag>4.5&&tag<5.5)totalEmissiveRadiance+=vec3(1.,.014,.004)*(.082+1.75*vLights.x+.45*power)*vLights.z;
        if(tag>5.5&&tag<6.5)totalEmissiveRadiance+=vec3(1.,.70,.26)*(.14+.98*power)*vLights.z;
        if(tag>6.5&&tag<7.5)totalEmissiveRadiance+=vec3(1.,.36,.022)*vLights.y;
        if(tag>7.5&&tag<8.5)totalEmissiveRadiance+=vec3(1.,.01,.004)*(.04+.47*vLights.x+.102*power)*vLights.z;
        if(tag>19.5) {
          vec3 print=texture2D(trafficSigns,vLabel,tag>27.5&&tag<28.5?.12:-.72).rgb;
          diffuseColor.rgb*=print;
          if(tag>27.5)totalEmissiveRadiance+=print*(tag>28.5?2.2:.38+1.3*power)*vLights.z;
        }
      

#ifdef USE_ALPHAMAP

	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;

#endif


#ifdef USE_ALPHATEST

	#ifdef ALPHA_TO_COVERAGE

	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;

	#else

	if ( diffuseColor.a < alphaTest ) discard;

	#endif

#endif


#ifdef USE_ALPHAHASH

	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;

#endif


float specularStrength;

#ifdef USE_SPECULARMAP

	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;

#else

	specularStrength = 1.0;

#endif


float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;

#ifdef FLAT_SHADED

	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );

#else

	vec3 normal = normalize( vNormal );

	#ifdef DOUBLE_SIDED

		normal *= faceDirection;

	#endif

#endif

#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )

	#ifdef USE_TANGENT

		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );

	#else

		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);

	#endif

	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )

		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;

	#endif

#endif

#ifdef USE_CLEARCOAT_NORMALMAP

	#ifdef USE_TANGENT

		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );

	#else

		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );

	#endif

	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )

		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;

	#endif

#endif

// non perturbed normal for clearcoat among others

vec3 nonPerturbedNormal = normal;




#ifdef USE_NORMALMAP_OBJECTSPACE

	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0; // overrides both flatShading and attribute normals

	#ifdef FLIP_SIDED

		normal = - normal;

	#endif

	#ifdef DOUBLE_SIDED

		normal = normal * faceDirection;

	#endif

	normal = normalize( normalMatrix * normal );

#elif defined( USE_NORMALMAP_TANGENTSPACE )

	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	mapN.xy *= normalScale;

	normal = normalize( tbn * mapN );

#elif defined( USE_BUMPMAP )

	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );

#endif


#ifdef USE_EMISSIVEMAP

	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );

	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE

		// use inline sRGB decode until browsers properly support SRGB8_ALPHA8 with video textures (#26516)

		emissiveColor = sRGBTransferEOTF( emissiveColor );

	#endif

	totalEmissiveRadiance *= emissiveColor.rgb;

#endif


LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;


/**
 * This is a template that can be used to light a material, it uses pluggable
 * RenderEquations (RE)for specific lighting scenarios.
 *
 * Instructions for use:
 * - Ensure that both RE_Direct, RE_IndirectDiffuse and RE_IndirectSpecular are defined
 * - Create a material parameter that is to be passed as the third parameter to your lighting functions.
 *
 * TODO:
 * - Add area light support.
 * - Add sphere light support.
 * - Add diffuse light probe (irradiance cubemap) support.
 */

vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );

vec3 geometryClearcoatNormal = vec3( 0.0 );

#ifdef USE_CLEARCOAT

	geometryClearcoatNormal = clearcoatNormal;

#endif

#ifdef USE_IRIDESCENCE

	float dotNVi = saturate( dot( normal, geometryViewDir ) );

	if ( material.iridescenceThickness == 0.0 ) {

		material.iridescence = 0.0;

	} else {

		material.iridescence = saturate( material.iridescence );

	}

	if ( material.iridescence > 0.0 ) {

		material.iridescenceFresnel = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );

		// Iridescence F0 approximation
		material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, dotNVi );

	}

#endif

IncidentLight directLight;

#if ( 0 > 0 ) && defined( RE_Direct )

	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && 0 > 0
	PointLightShadow pointLightShadow;
	#endif

	

#endif

#if ( 0 > 0 ) && defined( RE_Direct )

	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;

	#if defined( USE_SHADOWMAP ) && 0 > 0
	SpotLightShadow spotLightShadow;
	#endif

	

#endif

#if ( 1 > 0 ) && defined( RE_Direct )

	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && 1 > 0
	DirectionalLightShadow directionalLightShadow;
	#endif

	

		directionalLight = directionalLights[ 0 ];

		getDirectionalLightInfo( directionalLight, directLight );

		#if defined( USE_SHADOWMAP ) && ( 0 < 1 )
		directionalLightShadow = directionalLightShadows[ 0 ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ 0 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
		#endif

		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

	

#endif

#if ( 0 > 0 ) && defined( RE_Direct_RectArea )

	RectAreaLight rectAreaLight;

	

#endif

#if defined( RE_IndirectDiffuse )

	vec3 iblIrradiance = vec3( 0.0 );

	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );

	#if defined( USE_LIGHT_PROBES )

		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );

	#endif

	#if ( 1 > 0 )

		

			irradiance += getHemisphereLightIrradiance( hemisphereLights[ 0 ], geometryNormal );

		

	#endif

#endif

#if defined( RE_IndirectSpecular )

	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );

#endif


#if defined( RE_IndirectDiffuse )

	#ifdef USE_LIGHTMAP

		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;

		irradiance += lightMapIrradiance;

	#endif

	#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )

		iblIrradiance += getIBLIrradiance( geometryNormal );

	#endif

#endif

#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )

	#ifdef USE_ANISOTROPY

		radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );

	#else

		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );

	#endif

	#ifdef USE_CLEARCOAT

		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );

	#endif

#endif

	

#if defined( RE_IndirectDiffuse )

	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

#endif

#if defined( RE_IndirectSpecular )

	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

#endif

      vec2 streetShadow = districtLight(vStreetWorld);
      vec3 streetNormal=inverseTransformDirection(normal,viewMatrix);
      vec3 returnedLight;
      float opening,reliability;
      transportAt(vStreetWorld,streetNormal,returnedLight,opening,reliability);
      float openness=mix(streetShadow.x,.34+.66*sqrt(max(0.,opening)),reliability);
      reflectedLight.indirectDiffuse*=openness;
      reflectedLight.indirectSpecular*=mix(1.,openness,.65);
      #if 1 > 0
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*directionalLights[0].color*RECIPROCAL_PI*returnedLight*reliability*(1.-uLampNight);
      #endif
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*indirectAt(vStreetWorld,streetNormal);
      reflectedLight.directDiffuse *= streetShadow.y;
      reflectedLight.directSpecular *= streetShadow.y;
      vec4 roadLamp=lampAt(vStreetWorld);
      if(roadLamp.w>.001) {
        vec3 litNormal=inverseTransformDirection(normal,viewMatrix);
        float incidence=.14+.62*max(0.,dot(roadLamp.xyz,litNormal));
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.18,.89,.59)*incidence*roadLamp.w;
      }
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.040,.053,.085)*uLampNight;
      vec3 plazaLight=plazaIrradiance(vStreetWorld,streetNormal,uLampNight,uStreetDusk);
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*(plazaLight*1.57+gloveLight(vStreetWorld,streetNormal));
    

#ifdef USE_AOMAP

	// reads channel R, compatible with a combined OcclusionRoughnessMetallic (RGB) texture
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;

	reflectedLight.indirectDiffuse *= ambientOcclusion;

	#if defined( USE_CLEARCOAT ) 
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif

	#if defined( USE_SHEEN ) 
		sheenSpecularIndirect *= ambientOcclusion;
	#endif

	#if defined( USE_ENVMAP ) && defined( STANDARD )

		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );

		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );

	#endif

#endif

	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	
  float distanceCar=length(vViewPosition);
  bool isWindow=(tag>1.5&&tag<2.5)||(tag>9.5&&tag<11.5);
  bool isMirror=tag>12.5&&tag<13.5;
  bool satin=tag>16.5&&tag<17.5;
  bool isChrome=(tag>2.5&&tag<3.5)||isMirror||satin;
  bool isSeam=tag>11.5&&tag<12.5;
  bool isBody=(tag>.5&&tag<1.5)||isSeam;
  bool optic=tag>17.5&&tag<18.5;
  bool isLens=(tag>3.5&&tag<9.5)||optic;
  float heaterHeight=vCarSpace.y+.102*vCarSpace.x*vCarSpace.x;
  float footprint=fwidth(heaterHeight);
  #ifdef FITTED_CAR
    float widthCar=length(fwidth(vCarSpace));
    float droplets=streetStorm*(1.-smoothstep(.0019,.0069,widthCar));
    // Integrate the actual width of the stamped door and hood reveals
    // over a pixel. A separate 3 mm ribbon aliases along the distant edge.
    float lineD=abs(vFit.x)<abs(vFit.y)?vFit.x:vFit.y;
    if(abs(vFit.z)<abs(lineD))lineD=vFit.z;
    float lineStep=clamp(fwidth(lineD),.00025,.061);
    float openingWidth=.0046;
    float channel=clamp(min(openingWidth,lineD+.5*lineStep)-
      max(-openingWidth,lineD-.5*lineStep),0.,lineStep)/lineStep;
    float edgeDrop=abs(lineD)-openingWidth;
    float lip=(1.-smoothstep(.001,.004+lineStep,abs(edgeDrop-.002)))*
      (1.-smoothstep(.0015,.0065,lineStep));
    float lower=vLights.w>1.5?.321:.262;
    channel*=smoothstep(lower-.01,lower+.01,vCarSpace.y);
  #endif
  if(isWindow || isChrome || isBody || isLens) {
    vec3 n=inverseTransformDirection(normal,viewMatrix);
    #ifdef FITTED_CAR
      if(droplets>.002&&!satin)n=beadNormal(n,vCarSpace,tag,droplets,widthCar);
    #endif
    vec3 eye=normalize(cameraPosition-vStreetWorld);
    vec3 ray=reflect(-eye,n);
    float facing=clamp(dot(eye,n),0.,1.);
    float grazed=pow(1.-facing,5.);
    float wet=streetStorm*.35;
    float mip=((isWindow||isMirror)?.46:isBody?1.62:satin?2.67:1.12)+smoothstep(12.,54.,distanceCar)*2.1;
    vec3 env=streetReflection(ray,mip-wet);
    float clearSky=smoothstep(.43,.91,ray.y);
    env*=mix(vec3(.71,.85,.94),vec3(1.06,1.08,1.15),clearSky);
    env*=mix(.39,1.,sqrt(max(.0,openness)));
    env*=mix(1.,.48,1.-smoothstep(-.78,.05,ray.y));
    env+=plazaLight*(.47+.85*grazed);
    #ifdef CAR_REFLECTIONS
      bool architectural=isWindow||isMirror;
      #ifdef FITTED_CAR
        architectural=architectural||((isChrome||isBody)&&distanceCar<15.);
      #endif
      if(architectural&&distanceCar<21.&&ray.y>-.15&&uDistrictOrigin.z*uDistrictOrigin.z+uDistrictOrigin.w*uDistrictOrigin.w>0.){
        float local=(1.-smoothstep(12.,21.,distanceCar))*smoothstep(-.15,.01,ray.y);
        float coverage=isMirror?.97:isWindow?.81:(1.-smoothstep(9.,15.,distanceCar))*(isBody?.39:.57);
        env=localReflection(env,n,ray,distanceCar,coverage*local);
      }
      if(isBody&&uBoardCount>0&&distanceCar<26.){
        // Paint picks up the same scrolling graphics as the actual sign
        // and the puddles beneath it, broadened by the clearcoat.
        vec3 display=boardInPuddle(vStreetWorld,ray,.60+.19*streetStorm,streetNight);
        env+=display*(.88+.41*power)*(1.-smoothstep(18.,26.,distanceCar));
      }
    #endif
    if(roadLamp.w>.001){
      float bulb=pow(max(0.,dot(roadLamp.xyz,ray)),isWindow?209.:89.);
      env+=vec3(1.36,.92,.55)*bulb*roadLamp.w*5.45;
    }
    float grazing=isWindow?.136:isMirror?.83:satin?.271:isChrome?.57:isBody?.060:optic?.174:.092;
    float F=mix(grazing,.945,grazed);
    float metal=pow(1.-clamp(dot(vBody.rgb,vec3(.229,.65,.121)),0.,1.),1.6);
    float coat=isBody?.038*metal+.022*streetStorm:0.;
    float heightAO=.58+.42*smoothstep(.093,.592,vCarSpace.y);
    #ifdef FITTED_CAR
      if(isBody){
        // The lacquer sits over a diffuse pigment. Broaden the highlight
        // at oblique angles and keep white paint below the display peak.
        float white=dot(vBody.rgb,vec3(.22,.61,.17));
        outgoingLight*=1.-(.08+.22*white)*(.68+.32*streetNight);
        coat+=.035+.048*streetStorm+.038*(1.-facing);
      }
    #endif
    #ifdef FITTED_GLASS
      // Premultiplied radiance of the outer sheet. The body and cabin have
      // already written depth. Their contribution arrives through blending,
      // allowing true disocclusion between the A-pillar, driver and seats.
      float opticalDepth=tag<2.5?.173:tag<10.5?.502:.357;
      float path=exp(-opticalDepth/max(.122,facing))*(1.-F);
      diffuseColor.a=clamp(1.-path,.22,.996);
      outgoingLight=vec3(.011,.017,.022)*(1.-path)*(.46+.61*openness)*(1.-.62*streetNight);
    #else
    if(isWindow && vLights.w>2.5) {
      // The commercial cabin is authored in the windshield coordinate frame
      // of the van and bus. Retain its wheel, rear-view mirror and dash.
      vec2 uv=vBody.xy;
      float edge=vBody.b>2.5?0.:smoothstep(.86,.965,abs(uv.x));
      float film=(1.-.60*smoothstep(.73,.985,uv.y))*(1.-.8*edge);
      vec3 inside=cabinLight(vBody.rgb,normalize(vLocalEye.xyz),vLocalEye.w,openness);
      outgoingLight=inside*film;
      env*=film*(.44+.62*smoothstep(.06,.8,uv.y));
    }else if(isWindow && distanceCar<44.) {
      vec3 inside=upholstery(vCarSpace,-normalize(vLocalEye.xyz),vLights.w,vLocalEye.w);
      inside*=mix(1.,.21,streetNight)*(.43+.57*openness);
      inside*=tag>9.5?.72:1.;
      outgoingLight=mix(inside,outgoingLight,smoothstep(26.,44.,distanceCar));
    }
    #endif
    vec3 layer=isChrome?vec3(1.,1.03,1.055):isWindow?vec3(.88,1.,1.03):vec3(1.);
    outgoingLight*=1.-(isBody?.42:isWindow?.74:isMirror?1.:isChrome?.68:.13)*F;
    outgoingLight+=env*layer*(F+coat);
    // Twin-lobe finish separates clearcoat reflections from a broader
    // pigmented base. The lamp lens retains a bright, narrow specular peak.
    float spec=max(0.,dot(streetSun,ray));
    float flash=pow(spec,isWindow?512.:338.)*(isWindow?3.7:2.25);
    float scatter=pow(spec,56.)*(isBody?.33:.15);
    outgoingLight+=vec3(1.,.868,.692)*(flash+scatter)*streetShadow.y*(1.-power*.966);
    #ifdef FITTED_CAR
      if(isBody||isChrome||optic){
        // Narrow highlights on the curved die edges. Limit the peak by the
        // angular spread over this pixel rather than letting it sparkle at
        // distance. Neither the texture atlas nor a light probe is needed.
        float slope=dot(fwidth(n),fwidth(n));
        float energy=1./(1.+132.*slope);
        float peak=pow(spec,max(18.,energy*(satin?524.:1840.)));
        outgoingLight+=vec3(1.,.92,.78)*peak*energy*streetShadow.y*
          (isChrome?3.65:optic?6.8:1.83)*(1.-power*.98);
      }
      if(isBody){
        vec3 seed=scatterSeed(floor(vCarSpace*255.));
        float grit=(seed.x-.5)*(1.-smoothstep(.0017,.006,widthCar));
        float sill=1.-smoothstep(.115,.584,vCarSpace.y);
        outgoingLight*=1.+grit*(.028+.082*metal)-sill*(.13+.094*streetStorm);
        outgoingLight+=vec3(.024,.021,.018)*sill*(1.-.82*streetNight);
        outgoingLight*=1.-.82*channel;
        outgoingLight+=lip*(.018+.15*env)*(1.-channel);
      }
    #endif
    if(!isLens)outgoingLight*=heightAO;
    if(isSeam)outgoingLight*=mix(.17,.95,smoothstep(1.73,10.0,distanceCar));
    if(tag>9.5&&tag<10.5&&distanceCar<14.){
      // Sample a strip of conductive ink across the curved rear pane. Cover
      // only its fraction of the pixel as it recedes, avoiding dotted lines.
      vec2 limits=vLights.w<.5?vec2(1.148,.0358):vLights.w<1.5?vec2(1.209,.040):vec2(1.293,.054);
      float wire=(heaterHeight-limits.x)/limits.y;
      float blur=max(.02,footprint/limits.y);
      float width=.0011/limits.y;
      float line=1.-smoothstep(max(.0,width-.5*blur),width+.5*blur,abs(fract(wire+.5)-.5));
      line*=min(1.,2.*width/blur)*(1.-smoothstep(.25,.8,blur));
      line*=1.-smoothstep(3.11,3.43,abs(wire-3.));
      line*=1.-smoothstep(.57,.658,abs(vCarSpace.x));
      line*=1.-smoothstep(9.,14.,distanceCar);
      outgoingLight=mix(outgoingLight,vec3(.069,.038,.022)*(1.-.77*streetNight),.64*line);
    }
    #ifdef FITTED_GLASS
      outgoingLight/=diffuseColor.a;
    #endif
  }else if(tag<.5) {
    outgoingLight*=.35+.65*smoothstep(.03,.51,vCarSpace.y);
  }
  #ifdef FITTED_CAR
    else if(tag<14.5){
      // Sidewall moulding stays in tyre space while the spindle rotates.
      float h=length(vFit.xy);
      float tick=atan(vFit.y,vFit.x)*7.63944;
      float bump=(1.-smoothstep(.109,.18,abs(fract(tick)-.5)))*
                 smoothstep(.755,.777,h)*(1.-smoothstep(.805,.823,h));
      float fade=1.-smoothstep(.003,.011,widthCar);
      float facing=abs(dot(streetNormal,normalize(cameraPosition-vStreetWorld)));
      outgoingLight*=.54+.46*smoothstep(.012,.39,vCarSpace.y);
      outgoingLight+=vec3(.037,.039,.041)*(.52+.48*openness)*
        (pow(1.-facing,3.)*(.48+streetStorm)+.17*bump*fade)*(1.-.85*streetNight);
    }else if(tag<16.5){
      float sky=smoothstep(.71,1.32,vCarSpace.y);
      float side=smoothstep(.23,.86,abs(vCarSpace.x));
      // The roof and rear shelf block most of the overhead hemisphere.
      // Light enters at the windshield and the sides of the cabin.
      float port=smoothstep(.75,1.10,vCarSpace.y)*
        (1.-smoothstep(1.24,1.48,vCarSpace.y));
      outgoingLight*=.112+.153*sky+.158*port*(.35+.65*side);
      outgoingLight+=vec3(.003,.005,.007)*sky*(1.-.88*streetNight);
    }else if(tag<19.5){
      outgoingLight+=vec3(.089,.212,.239)*vLights.z*(.084+.21*streetNight);
    }
  #endif


#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif

#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif

gl_FragColor = vec4( outgoingLight, diffuseColor.a );


#if defined( TONE_MAPPING )

	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );

#endif


gl_FragColor = linearToOutputTexel( gl_FragColor );


#ifdef USE_FOG

	#ifdef FOG_EXP2

		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );

	#else

		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );

	#endif

	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );

#endif


#ifdef PREMULTIPLIED_ALPHA

	// Get normal blending with premultipled, use with CustomBlending, OneFactor, OneMinusSrcAlphaFactor, AddEquation.
	gl_FragColor.rgb *= gl_FragColor.a;

#endif


#ifdef DITHERING

	gl_FragColor.rgb = dithering( gl_FragColor.rgb );

#endif

}