"""Offline sound design utilities. All times are seconds and amplitudes linear."""
from __future__ import annotations
from functools import lru_cache
from pathlib import Path
import json, math, os, subprocess

for key in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS'):
    os.environ[key]='1'
import numpy as np
from scipy import signal
from scipy.ndimage import uniform_filter1d

ROOT=Path(__file__).parent.resolve()
APP=ROOT.parents[1]
CACHE=APP/'work/audio-cache'
BANKS=APP/'public/audio'
SOURCE=APP/'src/audio'
for folder in (BANKS,SOURCE,CACHE):folder.mkdir(parents=True,exist_ok=True)
FS=44100

def count(seconds):return int(round(seconds*FS))
def timeline(seconds):return np.arange(count(seconds),dtype=np.float64)/FS
def db(x):return 10.**(x/20)
def peak(x):return np.max(np.abs(x),initial=1e-9)
def rms(x):return np.sqrt(np.mean(x*x)+1e-15)

@lru_cache(maxsize=9)
def load(name,stereo=False):
    args=['ffmpeg','-nostdin','-loglevel','error','-threads','1','-i',str(CACHE/name),
          '-ac',str(2 if stereo else 1),'-ar',str(FS),'-f','f32le','pipe:1']
    x=np.frombuffer(subprocess.check_output(args),dtype='<f4')
    return x.reshape(-1,2) if stereo else x

def clip(name,start=0,seconds=None,stereo=False):
    if seconds and (CACHE/name).stat().st_size>23_000_000:
        args=['ffmpeg','-nostdin','-loglevel','error','-threads','1','-ss',str(start),
              '-t',str(seconds),'-i',str(CACHE/name),'-ac',str(2 if stereo else 1),
              '-ar',str(FS),'-f','f32le','pipe:1']
        raw=np.frombuffer(subprocess.check_output(args),dtype='<f4').copy()
        return raw.reshape(-1,2) if stereo else raw
    x=load(name,stereo)
    a=count(start)
    return x[a:a+count(seconds) if seconds is not None else None].copy()

def filter_audio(x,lo=0,hi=0,slope=2):
    for freq,band in ((lo,'highpass'),(hi,'lowpass')):
        if freq:
            sos=signal.butter(slope,freq,btype=band,output='sos',fs=FS)
            x=signal.sosfilt(sos,x,axis=0).astype(np.float32)
    return x

def mono(x):return x if x.ndim==1 else np.mean(x,axis=1)
def stereo(x):return np.repeat(x[:,None],2,axis=1) if x.ndim==1 else x
def gain(x,amount):
    amount=np.asarray(amount)
    return x*(amount[:,None] if x.ndim>1 and amount.ndim==1 else amount)
def pan(x,balance):
    y=stereo(x)
    theta=math.pi*(balance+1)/4
    return y*np.array([math.cos(theta),math.sin(theta)],dtype=np.float32)*math.sqrt(2)

def fade(x,attack=.006,release=.02):
    y=x.copy()
    a=min(len(y),count(attack)); r=min(len(y),count(release))
    if a:y[:a]=gain(y[:a],np.sin(np.linspace(0,np.pi/2,a))**2)
    if r:y[-r:]=gain(y[-r:],np.cos(np.linspace(0,np.pi/2,r))**2)
    return y

def trim(x,threshold=-32,pre=.009,tail=.025):
    power=uniform_filter1d(mono(x).astype(np.float64)**2,count(.005),mode='constant')
    hits=np.flatnonzero(power>np.max(power)*db(2*threshold))
    if not hits.size:return x.copy()
    return x[max(0,hits[0]-count(pre)):hits[-1]+count(tail)].copy()

def rate(x,mult):
    if abs(mult-1)<.0001:return x.copy()
    if mult>1.06:x=filter_audio(x,hi=FS*.46/mult,slope=4)
    t=np.arange(0,len(x)-1,mult)
    i=t.astype(np.int64)
    return gain(x[i],1-t+i)+gain(x[i+1],t-i)

def norm(x,target=.17,ceiling=.87,window=.11):
    if not len(x):raise ValueError('Empty signal')
    power=x.astype(np.float64)**2
    if x.ndim>1:power=power.mean(axis=1)
    hot=math.sqrt(np.maximum(0,np.max(uniform_filter1d(power,max(1,count(window)),mode='constant'))))
    return (x*min(ceiling/peak(x),target/max(hot,1e-8))).astype(np.float32)

def bed(x,target=.15,max_peak=.82):
    if not len(x):raise ValueError('Empty bed')
    return (x*min(max_peak/peak(x),target/rms(x))).astype(np.float32)

def loop(x,overlap=.6):
    """Match end to beginning with a constant-power overlap."""
    n=min(len(x)//3,count(overlap))
    if n<4:raise ValueError('Loop too short')
    theta=np.linspace(0,math.pi/2,n)
    blend=gain(x[-n:],np.cos(theta))+gain(x[:n],np.sin(theta))
    return np.concatenate((x[n:-n],blend),axis=0)

def noise(seconds,rng,lo=0,hi=0,stereo=False):
    x=rng.normal(0,1,(count(seconds),2) if stereo else count(seconds)).astype(np.float32)
    return bed(filter_audio(x,lo,hi),.18,.92)

def curve(x,*points):
    t=np.arange(len(x))/FS
    return gain(x,np.interp(t,[a for a,b in points],[b for a,b in points]))

def mix(*parts,seconds=None):
    """Parts are tuples of delay, data, gain."""
    length=max(count(t)+len(x) for t,x,g in parts) if seconds is None else count(seconds)
    wide=any(x.ndim>1 for _,x,_ in parts)
    dest=np.zeros((length,2) if wide else length,dtype=np.float32)
    for t,x,g in parts:
        if wide:x=stereo(x)
        a=count(t); first=max(0,-a); end=min(len(x),length-a)
        if first<end:dest[a+first:a+end]+=g*x[first:end]
    return dest

def oscillator(sec,start,end,decay,attack=.004,seedphase=0):
    t=timeline(sec)
    if start==end:phase=2*np.pi*t*start
    else:
        k=np.log(end/start)/sec
        phase=2*np.pi*start/k*np.expm1(k*t)
    return fade(np.sin(phase+seedphase)*np.exp(-decay*t),attack,.018).astype(np.float32)

def tail(x,seconds=1.5,seed=7502,lo=150,hi=5700):
    """Diffuse stereo room tail with several distinct early reflections."""
    rng=np.random.default_rng(seed)
    a=timeline(seconds)
    device=noise(seconds,rng,lo,hi,True)
    env=(1-np.exp(-a*38))*np.exp(-a*6/seconds)
    device=gain(device,env)
    device/=np.sqrt(np.mean(np.sum(device**2,axis=0)))
    for i,delay in enumerate([.018,.029,.035,.052,.071,.09,.127]):
        device[count(delay),i%2]+=.38/(1+i*.25)*(-1 if i%3 else 1)
    x=stereo(x)
    return np.column_stack([signal.oaconvolve(x[:,k],device[:,k]) for k in range(2)]).astype(np.float32)

def encode(x,path,quality=2):
    path=Path(path)
    args=['ffmpeg','-nostdin','-loglevel','error','-y','-threads','1','-ar',str(FS),
        '-ac',str(1 if x.ndim==1 else 2),'-f','f32le','-i','pipe:0']
    if path.suffix=='.mp3':args+=['-codec:a','libmp3lame','-q:a',str(quality),'-write_xing','1']
    subprocess.run([*args,str(path)],input=x.astype('<f4').tobytes(),check=True)

class Bank:
    def __init__(self,name,wide=False):
        self.name=name
        self.wide=wide
        self.offset=0
        self.entries={}
        self.blocks=[]
    def add(self,name,data,cycle=False):
        assert name not in self.entries
        data=stereo(data) if self.wide else mono(data)
        if not np.all(np.isfinite(data)):raise ValueError('Nonfinite '+name)
        if peak(data)>.992:print('Limiting',name,peak(data))
        data=np.clip(data,-.992,.992).astype(np.float32)
        guard=np.zeros((count(.055),2) if self.wide else count(.055),dtype=np.float32)
        before=fade(data[-len(guard):],.012,0) if cycle else guard
        after=fade(data[:len(guard)],0,.012) if cycle else guard
        self.blocks.extend([before,data,after])
        start=self.offset+len(before)
        self.entries[name]=[start,len(data)]
        self.offset=start+len(data)+len(after)
    def finish(self,quality=2):
        path=BANKS/(self.name+'.mp3')
        metadata=SOURCE/(self.name+'Bank.ts')
        encode(np.concatenate(self.blocks),path,quality)
        intro='// Generated by tools/audio. Cue offsets and lengths in 44,100 Hz source frames.\n'
        items=''.join('  '+name+': ['+str(start)+', '+str(length)+'],\n'
                      for name,(start,length) in self.entries.items())
        metadata.write_text(intro+'export const '+self.name+'Bank = {\n'+items+'} as const\n')
        print(self.name,len(self.entries),'cues',round(self.offset/FS,2),'seconds',round(path.stat().st_size/1e6,2),'MB')
