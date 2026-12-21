"""Directional short-wave slope map. Stored as a repeating linear texture."""
import numpy as np
import subprocess
rng=np.random.default_rng(278309)
n=512
f=np.fft.fftfreq(n,1/n)
u,v=np.meshgrid(f,f,indexing='xy')
k=np.maximum(.1,np.hypot(u,v))
# Band-limited Phillips spectrum for choppy Hudson water.
power=np.exp(-(5./k)**2-(k/147.)**2)/k**4*(.14+((u*.93+v*.365)/k)**2)
phase=np.fft.fft2(rng.normal(size=(n,n)))
surface=np.sqrt(power)*phase
slope=[np.fft.ifft2(surface*d*1j).real for d in (u,v)]
scale=max(x.std() for x in slope)
d=np.stack([x/scale*.171 for x in slope]+[np.fft.ifft2(surface).real/.05],axis=2)
d[:,:,2]/=d[:,:,2].std()*7
pixels=np.clip(255*(.5+d),0,255).astype('uint8')
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','512x512','-i','pipe:0','-q:v','92','public/world/hudson.webp'],input=pixels.tobytes(),check=True)
