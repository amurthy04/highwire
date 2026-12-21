from test import *
import numpy as np
from PIL import Image
base='tests/street/.motor-lab/'
def uni(name): return fn('glGetUniformLocation',I,U,C)(p,name.encode())
def uniform(name,*xs):
 index=uni(name)
 if index<0:return
 fn('glUniform'+str(len(xs))+'f',None,I,*([F]*len(xs)))(index,*xs)
def matrix(name,m):
 k=len(m)
 data=np.ascontiguousarray(m.T,dtype='f')
 fn('glUniformMatrix'+str(k)+'fv',None,I,I,U,P)(uni(name),1,0,data.ctypes.data)
def textures():
 for i,(name,file) in enumerate([('streetPanorama','street/chrome'),('trafficSigns','street/decals'),('uBays','city/masonry'),('uSigns','city/signs'),('uTransport',None),('uScatter',None),('uDistrictMap','neutral'),('uDistrictPlanes','neutral'),('uLampMap','neutral')]):
  idx=uni(name)
  if idx<0: continue
  tex=U()
  fn('glGenTextures',None,I,P)(1,byref(tex))
  fn('glActiveTexture',None,U)(0x84c0+i)
  kind=0x0de1 if file else 0x806f
  fn('glBindTexture',None,U,U)(kind,tex.value)
  fn('glUniform1i',None,I,I)(idx,i)
  if file:
   path='public/'+file+('.png' if name=='uMeans' else '.webp')
   image=np.zeros((4,4,4),dtype=np.uint8) if file=='neutral' else np.ascontiguousarray(np.asarray(Image.open(path).convert('RGBA'))[::-1])
   rows,cols=image.shape[:2]
   fn('glTexImage2D',None,U,I,I,I,I,I,U,U,P)(kind,0,0x8c43 if i<4 else 0x8058,cols,rows,0,0x1908,0x1401,image.ctypes.data)
   fn('glGenerateMipmap',None,U)(kind)
   if name=='uMeans':
    for z in [0x2800,0x2801]:fn('glTexParameteri',None,U,U,I)(kind,z,0x2600)
   else:fn('glTexParameteri',None,U,U,I)(kind,0x2801,0x2703)
  else:fn('glTexImage3D',None,U,I,I,I,I,I,I,U,U,P)(kind,0,0x8058,1,1,1,0,0x1908,0x1401,None)
import gzip,struct
def pack(close):
 raw=gzip.open('public/street/'+('motor-detail' if close else 'motors')+'.hwc','rb').read()
 off=4
 models=[]
 for j in range(3):
  for level in range(1 if close else 2):
   nx,ni=struct.unpack_from('<II',raw,off)
   count=struct.unpack_from('<I',raw,off+8)[0] if close else ni
   off+=12 if close else 8
   attrs={}
   for attr,n in [('position',3),('normal',3),('trim',4),('axle',2)]:
    attrs[attr]=np.frombuffer(raw,dtype='<f',count=nx*n,offset=off).reshape(nx,n)
    off+=4*nx*n
   ix=np.frombuffer(raw,dtype='<H',count=ni,offset=off)
   if level==0:models.append((attrs,ix,count))
   off+=2*(ni+ni%2)
 return models
modes=[pack(False),pack(True)]
mode=sys.argv[1]
shaders={}
for lod in ['road','coach','glass']:
 p=program(base+mode+'-high-'+lod+'-1')
 shaders[lod]=p
 fn('glUseProgram',None,U)(p)
 textures()
 fn('glUniform1i',None,I,I)(uni('uWetBillboards'),3)
fn('glEnable',None,U)(0x0b71);fn('glEnable',None,U)(0x0b44)
fn('glViewport',None,I,I,I,I)(0,0,W,H)
fn('glBlendFunc',None,U,U)(0x0302,0x0303)
def normal(x):return np.array(x)/np.linalg.norm(x)
def camera(eye,target,fov):
 z=normal(np.subtract(eye,target));x=normal(np.cross([0,1,0],z));y=np.cross(z,x)
 v=np.eye(4);v[:3,:3]=[x,y,z];v[:3,3]=-v[:3,:3]@np.array(eye)
 p=np.zeros((4,4));p[1,1]=1./np.tan(fov*np.pi/360);p[0,0]=p[1,1]*H/W
 p[2,2]=-1.;p[2,3]=-.15;p[3,2]=-1.
 return p,v
def render(data,idx):
 vao=U()
 fn('glGenVertexArrays',None,I,P)(1,byref(vao))
 fn('glBindVertexArray',None,U)(vao.value)
 for key,a in data.items():
  ix=fn('glGetAttribLocation',I,U,C)(p,key.encode())
  if ix<0:continue
  array=np.ascontiguousarray(a,dtype='f')
  n=array.shape[-1]
  buf=U();fn('glGenBuffers',None,I,P)(1,byref(buf))
  fn('glBindBuffer',None,U,U)(0x8892,buf.value)
  fn('glBufferData',None,U,I,P,U)(0x8892,array.nbytes,array.ctypes.data,0x88e4)
  for j in range(4 if key=='instanceMatrix' else 1):
   fn('glVertexAttribPointer',None,U,I,U,U,I,P)(ix+j,min(4,n),0x1406,0,n*4,16*j)
   fn('glEnableVertexAttribArray',None,U)(ix+j)
   if array.ndim==1:fn('glVertexAttribDivisor',None,U,U)(ix+j,1)
 buf=U();fn('glGenBuffers',None,I,P)(1,byref(buf))
 fn('glBindBuffer',None,U,U)(0x8893,buf.value)
 fn('glBufferData',None,U,I,P,U)(0x8893,idx.nbytes,idx.ctypes.data,0x88e4)
 fn('glDrawElementsInstanced',None,U,I,U,P,I)(4,idx.shape[0],0x1403,None,1)
 err=fn('glGetError',U)()
 if err:raise RuntimeError(hex(err))
positions={
 'right':(0,[-2.52,.51,-2.80],[-.866,.384,-1.411],29.,.0,.0,.0,-.29),
 'left':(0,[-2.52,.51,-2.80],[-.866,.384,-1.411],29.,.0,.0,.0,.29),
 'straight':(0,[-2.52,.51,-2.80],[-.866,.384,-1.411],29.,.0,.0,.0,0.),
 'still':(0,[-2.52,.51,-2.80],[-.866,.384,-1.411],29.,.0,.0,.0,0.),
 'nose':(0,[-3.8,1.43,-5.3],[0,.721,-.245],19.,.0,.0,.0,.0),
 'port':(1,[-5.1,1.54,-1.58],[0,.77,0],28.,.0,.0,.0,.15),
 'back':(2,[4.4,1.32,5.35],[0,.786,0],23.,.0,.0,.0,.0),
 'rain':(0,[3.9,1.18,-5.56],[0,.69,-.37],21.,.9,1.,.0,-.264),
 'tire':(0,[-1.99,.52,-2.1],[-.882,.385,-1.419],37.,.0,.0,.0,.247),
 'light':(2,[-1.27,.735,-3.17],[-.553,.71,-2.31],29.,.0,.0,.0,.0),
 'glass':(0,[-.86,1.54,-2.27],[-.232,1.154,-.532],20.,0.,0.,0.,0.),
 'driver':(1,[-1.88,1.32,-.76],[-.56,1.154,-.279],24.,.0,.0,.0,.15),
 'parked':(1,[-1.88,1.32,-.76],[-.56,1.154,-.279],24.,.0,.0,1.,.0),
}
for case in sys.argv[2:]:
 kind,eye,target,fov,night,storm,parked,steer=positions[case]
 prog,view=camera(eye,target,fov)
 bg=normal([.47,.52,.618])*(.8-.49*night)
 exposure=1.16+.35*night
 sun=normal([-.56,.69,-.574]);sky=normal([.0,1.,0.])
 fn('glClearColor',None,F,F,F,F)(*bg,1.)
 for level in [0,1]:
  attrs,idx,body=modes[level][kind]
  attrs['instanceMatrix']=np.eye(4).reshape(16)
  attrs['instanceColor']=[[.051,.129,.197],[1.,.447,.023],[.362,.395,.432]][kind]
  attrs['drive']=[.429 if case=='straight' else 0.,.82,.24,kind*8+4*parked]
  attrs['rack']=[steer,[.802,.827,.862][kind]]
  fn('glDepthMask',None,U)(1)
  fn('glClear',None,U)(0x00004000|0x100)
  for lod in ['road'] if not level else ['coach','glass']:
   p=shaders[lod]
   fn('glUseProgram',None,U)(p)
   uniform('ambientLightColor',.014,.019,.03)
   uniform('hemisphereLights[0].direction',*(view[:3,:3]@sky))
   uniform('hemisphereLights[0].skyColor',*(np.array([1.478,1.73,2.156])*(1.-night*.79)))
   uniform('hemisphereLights[0].groundColor',*(np.array([.83,.74,.677])*(1.-night*.659)))
   uniform('directionalLights[0].color',*(np.array([3.03,2.39,1.948])*(1-night*.921)))
   uniform('directionalLights[0].direction',*(view[:3,:3]@sun))
   uniform('cameraPosition',*eye)
   uniform('streetSun',*sun);uniform('streetNight',night);uniform('streetStorm',storm)
   uniform('uLampNight',night);uniform('uLampRain',storm)
   uniform('diffuse',1.,1.,1.);uniform('opacity',1.)
   uniform('fogDensity',0.);uniform('fogColor',.43,.41,.395);uniform('toneMappingExposure',exposure)
   matrix('modelMatrix',np.eye(4));matrix('viewMatrix',view);matrix('modelViewMatrix',view)
   matrix('normalMatrix',view[:3,:3]);matrix('projectionMatrix',prog)
   if lod=='glass':
    fn('glEnable',None,U)(0x0be2)
    fn('glDepthMask',None,U)(0)
   else:fn('glDisable',None,U)(0x0be2)
   render(attrs,idx[body:] if lod=='glass' else idx[:body])
  raw=np.empty((H,W,4),np.uint8)
  fn('glReadPixels',None,I,I,I,I,U,U,P)(0,0,W,H,0x1908,0x1401,raw.ctypes.data)
  Image.fromarray(raw[::-1,:,:3].copy()).save(base+mode+'-'+case+'-'+str(level)+'.png')
 print(case,flush=True)
