// Surveyed perimeter walk, way 113722990. The local axes follow the
// Midtown street grid. Keep the stage apron at the west end clear too.
const x0=180.64,z0=-595.61,c=.876,s=.482
const width=46.0,depth=29.0

export function bryantLawn(x:number,z:number) {
  x-=x0;z-=z0
  return Math.abs(x)<60&&Math.abs(z)<51&&
    Math.abs(c*x+s*z)<width&&Math.abs(c*z-s*x)<depth
}

// A broad variation in growth rate links the near blades to the distant
// turf. This is a visual estimate, independent of the photographed terrain.
export function parkGrowth(x:number,z:number) {
  return .5+.26*Math.sin(.143*x-.074*z)+.24*Math.sin(.043*x+.096*z)
}

export const parkTurf=/* glsl */`
vec3 parkGrass(vec2 p,vec3 grass) {
  float growth=.5+.26*sin(dot(p,vec2(.143,-.074)))+.24*sin(dot(p,vec2(.043,.096)));
  float fleck=texture2D(aggregate,surfaceUV(123.7)).r-.5;
  float lush=clamp(growth+2.4*fleck,0.,1.);
  vec3 lawn=grass*mix(vec3(1.14,1.06,.95),vec3(.88,1.035,1.125),lush);
  lawn*=1.+.72*fleck;
  vec2 q=p-vec2(${x0},${z0});
  if(abs(q.x)>60.||abs(q.y)>51.)return lawn;
  q=mat2(${c},-${s},${s},${c})*q;
  vec2 sides=vec2(${width.toFixed(1)},${depth.toFixed(1)})-abs(q);
  // The semicircular return in the west follows the stage apron.
  float margin=min(min(sides.x,sides.y),length(q+vec2(51.,0.))-17.3);
  float edge=margin+fleck*.61;
  float bed=smoothstep(.84,1.7,edge);
  // Opposing passes of a mower bend the blades in different directions.
  // The contrast reverses with the view and softens in the turning margin.
  float row=q.y+.32*fleck;
  float pass=1.-abs(2.*fract(row/4.18)-1.);
  float cut=smoothstep(.22,.78,pass)*2.-1.;
  float along=dot(normalize(cameraPosition-vStreetWorld).xz,vec2(${c},${s}));
  float fade=1.-smoothstep(.46,2.6,fwidth(q.y));
  float stripe=.036*along*cut*fade*smoothstep(1.8,4.2,edge);
  vec3 kept=grass*vec3(1.026,1.129,1.094)*(1.+stripe+.54*fleck);
  float worn=1.-smoothstep(.78,1.73,abs(edge));
  return mix(lawn,kept,bed)*mix(vec3(1.),vec3(1.12,.949,.86),worn);
}
`
