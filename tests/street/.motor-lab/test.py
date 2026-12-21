from ctypes import CDLL,CFUNCTYPE,POINTER,byref,c_uint as U,c_int as I,c_char_p as C, c_void_p as P,c_float as F, create_string_buffer
import os,sys
from pathlib import Path
os.environ.update(LIBGL_ALWAYS_SOFTWARE='1',EGL_PLATFORM='surfaceless',LP_NUM_THREADS='1',MESA_SHADER_CACHE_DISABLE='true')
lib=CDLL('libEGL.so.1')
get=lib.eglGetProcAddress
get.argtypes=[C]
get.restype=P
def fn(name,ret,*args):
 return CFUNCTYPE(ret,*args)(get(name.encode()))
d=fn('eglGetDisplay',P,P)(None)
assert d
assert fn('eglInitialize',I,P,P,P)(d,None,None)
assert fn('eglBindAPI',I,U)(0x30a0)
attrs=(I*15)(0x3025,24,0x3024,8,0x3023,8,0x3022,8,0x3021,8,0x3033,1,0x3040,64,0x3038)
cfg=P()
n=I()
assert fn('eglChooseConfig',I,P,P,P,I,P)(d,attrs,byref(cfg),1,byref(n)) and n.value
ctx=fn('eglCreateContext',P,P,P,P,P)(d,cfg,None,(I*3)(0x3098,3,0x3038))
assert ctx
W,H=int(os.getenv("W","600")),int(os.getenv("H","300"))
surf=fn('eglCreatePbufferSurface',P,P,P,P)(d,cfg,(I*5)(0x3057,W,0x3056,H,0x3038))
assert fn('eglMakeCurrent',I,P,P,P,P)(d,surf,surf,ctx)
print(fn('glGetString',C,U)(0x1f02),fn('glGetString',C,U)(0x1f01))
def program(name):
 p=fn('glCreateProgram',U)()
 for file,k in [(name+'.vert',0x8b31),(name+'.frag',0x8b30)]:
  src=C(Path(file).read_bytes())
  shader=fn('glCreateShader',U,U)(k)
  fn('glShaderSource',None,U,I,P,P)(shader,1,byref(src),None)
  fn('glCompileShader',None,U)(shader)
  status=I()
  fn('glGetShaderiv',None,U,U,P)(shader,0x8b81,byref(status))
  log=create_string_buffer(12000)
  fn('glGetShaderInfoLog',None,U,I,P,P)(shader,len(log),None,log)
  if log.value: print(file,log.value.decode())
  assert status.value
  fn('glAttachShader',None,U,U)(p,shader)
  fn('glDeleteShader',None,U)(shader)
 fn('glLinkProgram',None,U)(p)
 fn('glGetProgramiv',None,U,U,P)(p,0x8b82,byref(status))
 fn('glGetProgramInfoLog',None,U,I,P,P)(p,len(log),None,log)
 if log.value: print(name,log.value.decode())
 assert status.value
 return p
if __name__=='__main__':
 names=sorted(Path('tests/street/.motor-lab').glob(sys.argv[1]+'-*.frag'))
 assert names
 for name in names:
  p=program(str(name)[:-5]);fn('glDeleteProgram',None,U)(p)
 print('Linked',len(names),'variants')
