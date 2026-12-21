"""Riverlight, an original adaptive score in four synchronized parts.

The harmony repeats after sixteen measures. A longer, two-part melodic line
reaches its high point on the second pass. Each stem has independent room
reflections and a wraparound tail, so gaining a layer never interrupts a beat.
"""
from dsp import *
import argparse

TEMPO=112.5
BEAT=60/TEMPO
MEASURE=BEAT*4

def hz(note): return 440*2**((note-69)/12)

# Bass, inner voice, support, high voice, upper colour. MIDI note numbers.
# The falling D / C / Bb line returns on a G pedal. The penultimate phrase
# briefly borrows Eb major before the suspended dominant returns to D.
CHORDS=[
    (38,45,53,57,64),(36,45,50,53,64),
    (34,41,50,57,60),(31,43,50,58,65),
    (33,41,48,55,60),(40,43,48,55,62),
    (34,41,50,57,64),(36,43,53,55,62),
    (31,43,50,58,65),(29,41,46,50,60),
    (33,45,53,57,64),(36,45,50,53,60),
    (39,46,51,55,62),(38,46,53,58,65),
    (31,43,50,58,65),(33,45,52,57,62),
]

@lru_cache(maxsize=200)
def wave_table(instrument,key,bright):
    # Spectral envelopes for bowed, wind and electronic voices. Smoothly
    # varying harmonic weights keep a moving section from sounding like brass.
    freq=hz(key)
    spectrum=np.zeros(2049,dtype=np.complex128)
    harmonics=range(1,min(140,int(15500/freq))+1)
    for n in harmonics:
        f=freq*n
        if instrument=='pad':
            weight=(1 if n&1 else .53)*n**(-1.42)
            weight*=np.exp(-f/(1120+950*bright))
        elif instrument=='bass':
            weight=(1 if n==1 else .61)*n**(-1.7)
            weight*=np.exp(-f/(430+275*bright))
        elif instrument=='horn':
            weight=(.34+1.2*np.exp(-((f-540)/374)**2)+.26*np.exp(-((f-1640)/590)**2))
            weight*=n**(-.64)*np.exp(-f/(860+860*bright))
            if n==1:weight*=.75
        else:
            formants=(.49+1.43*np.exp(-((f-479)/188)**2)
                     +.58*np.exp(-((f-1030)/330)**2)+.81*np.exp(-((f-2510)/766)**2))
            weight=formants*n**(-1.02)*np.exp(-f/(2250+1870*bright))
            weight*=.92+.20*np.sin(n*2.71+.74)
        spectrum[n]=np.exp(1j*(n*.73+.66*math.sin(.71*n)))*weight
    x=np.fft.irfft(spectrum)
    x/=rms(x)
    return np.r_[x,x[0]].astype(np.float32)

@lru_cache(maxsize=320)
def section(instrument,key,eighths,accent=0):
    sec=eighths*BEAT/2
    short=instrument=='spic'
    release=.12 if short else .39 if instrument=='horn' else .52 if instrument=='string' else .68
    attack=.018 if short else .095 if instrument=='horn' else .158 if instrument=='string' else .31
    people={'pad':5,'bass':2,'horn':3,'string':6,'spic':4}[instrument]
    rng=np.random.default_rng(7511+key*311+int(eighths*2)+accent*538)
    width={'pad':.74,'bass':.1,'horn':.41,'string':.63,'spic':.51}[instrument]
    t=timeline(sec+release)
    y=np.zeros((len(t),2),np.float32)
    f=hz(key)
    for n in range(people):
        at=attack*rng.uniform(.71,1.31)
        cents=(n-(people-1)*.5)*3.67+rng.normal(0,1.14)
        base=f*2**(cents/1200)
        vibrato=(.0036 if instrument=='string' else .0016 if instrument=='horn' else .00081)
        vibration=np.sin((4.5+rng.random()*1.8)*math.tau*t+rng.random()*6.28)
        freq=base*(1+vibrato*vibration*(1-np.exp(-t*4.1))
                   +.00074*np.sin((.4+rng.random())*math.tau*t+n)
                   -.011*np.exp(-t*54))
        phase=(np.cumsum(freq/FS)+rng.random())%1
        table=wave_table(instrument,key,(n+accent)%2)
        a=phase*4096
        i=a.astype(np.int32)
        x=table[i]+(a-i)*(table[i+1]-table[i])
        if short:
            x*=np.exp(-t*10.9)*(1-np.exp(-t*214))
        else:
            start=np.clip(t/at,0,1)
            x*=start*start*(3-2*start)*(.91-.12*np.cos(4.7*t/seconds(sec)+n))
            x*=.86+.17*np.sin(math.pi*np.minimum(1,t/sec))
        x*=np.where(t>sec,np.exp(-(t-sec)*5.3/release),1.)
        if instrument in ('string','spic'):
            bow=noise(len(t)/FS,rng,max(140,f),5700)
            x+=bow*(.09+.88*np.exp(-t*14))*np.exp(-t*.75)
        y+=pan(x,width*(2*n/(people-1)-1))
    return fade(norm(y,.11,.61,.09),.004 if short else .015,.046)

def seconds(t):return max(.2,t)

@lru_cache(maxsize=100)
def pluck(key,colour=0):
    rng=np.random.default_rng(712+key+colour*127)
    f=hz(key)
    t=timeline(2.04 if colour<2 else 3.1)
    y=np.zeros((len(t),2),np.float32)
    # Independent partial decays and a second, slightly detuned string.
    for channel in range(2):
        for n in range(1,15):
            r=f*n*math.sqrt(1+.00015*n*n)
            if colour==2:r=f*[1,2.005,2.97,4.21,5.45,7.21,8.78,9.15,10,11,12,12.5,13,14][n-1]
            if r>14200:continue
            amp=(1 if n&1 else .75)*n**(-1.58 if colour==0 else -1.21)
            amp*=.86+.27*rng.random()
            pitch=1+(-.00054 if channel==0 else .00054)
            life=(1.7+f*.0009+n*.65)*(.52 if colour==2 else 1)
            y[:,channel]+=amp*np.sin(t*math.tau*pitch*r+n*.18)*np.exp(-life*t)
    y+=gain(noise(len(t)/FS,rng,630,6510,True),np.exp(-t*68)*.37)
    return fade(norm(y,.128,.65,.11),.004,.12)

@lru_cache(maxsize=30)
def drum(kind,variation):
    rng=np.random.default_rng(520+variation)
    def skin(root,decay):
        t=timeline(1.5)
        a=0
        for n,r in enumerate([1,1.52,2.08,2.51,3.15,3.64,4.04,4.66,6.1]):
            f=root*r*(1+.003*variation)
            phase=math.tau*f*(t+.0034*(1-np.exp(-t*145)))
            a=a+np.sin(phase+n*.41)*np.exp(-t*(decay+n*1.7))/(1+n*.48)
        stick=noise(1.5,rng,130,3400)*np.exp(-t*51)
        return fade(norm(a+stick*4.3),.001,.065)
    if kind=='sub':
        t=timeline(1.24)
        x=np.sin(2*np.pi*43*t+2*np.pi*2.75*(1-np.exp(-t*66)))*np.exp(-5.7*t)
        y=mix((0,x,1),(0,skin(87,11),.53),(.006,noise(.19,rng,70,900)*np.exp(-timeline(.19)*30),.7))
    elif kind=='tom':y=skin([91.8,109.75,82.4][variation%3],6.9)
    elif kind=='drum':
        y=mix((0,skin(62,5.46),1),(.01,skin(74,6.1),.68),(.008,skin(149,16.9),.65))
    elif kind=='snap':
        t=timeline(.68)
        snap=noise(.68,rng,410,9600)*np.exp(-t*17)
        top=noise(.68,rng,2600,12400)*np.exp(-t*23)
        y=mix((0,skin(176,15),.81),(.003,snap,1.1),(.018,top,.7))
    elif kind=='shaker':
        t=timeline(.234)
        env=(1-np.exp(-t*65))*np.exp(-t*(26+variation*4))
        y=noise(.234,rng,5700,15500)*env
    else:
        t=timeline(1.84)
        y=noise(1.84,rng,1300,12500)*np.exp(-t*3.08)
    return norm(fade(y,.0013,.045),.162,.82,.08)

class Stem:
    def __init__(self,bars,seed):
        self.bars=bars
        self.rng=np.random.default_rng(seed)
        self.y=np.zeros((count(bars*MEASURE),2),dtype=np.float32)
    def put(self,beat,x,level=1,balance=0,scatter=.009):
        offset=count(beat*BEAT+self.rng.normal(0,scatter))
        offset%=len(self.y)
        z=pan(x,balance)*(level*self.rng.uniform(.91,1.07))
        n=min(len(self.y)-offset,len(z))
        self.y[offset:offset+n]+=z[:n]
        if n<len(z):self.y[:len(z)-n]+=z[n:]
    def note(self,beat,instrument,note,duration,level,balance=0,accent=0):
        if instrument=='harp':clip=pluck(note,accent)
        else:clip=section(instrument,note,int(round(duration*2)),accent)
        self.put(beat,clip,level,balance)
    def hit(self,beat,kind,level,balance=0,variation=0):
        self.put(beat,drum(kind,variation),level,balance,.0035)
    def compose(self,room,wet,lower=36,upper=13900,seed=116):
        y=filter_audio(self.y,lower,upper)
        reflected=tail(y,room,seed,170,6550)
        reflected[:len(reflected)-len(y)]+=reflected[len(y):]
        y=y+reflected[:len(y)]*wet
        # Keep low frequencies centered for small speakers and headphones.
        side=(y[:,0]-y[:,1])*.5
        side=filter_audio(side,hi=130)
        y[:,0]-=side*.72
        y[:,1]+=side*.72
        y=bed(y,.126,1.55)
        return (np.tanh(y*1.06)*.94).astype(np.float32)

def horizon():
    s=Stem(16,251)
    for i,(root,low,mid,top,colour) in enumerate(CHORDS):
        b=i*4
        s.note(b-.06,'bass',root,4,.46)
        s.note(b-.02,'pad',low,4,.52,-.18)
        s.note(b+.03,'string',mid,4,.33,.25)
        s.note(b+.16,'pad',top,4,.29,.32)
        if i%4==0:
            s.note(b+.02,'harp',mid+12,2,.32,-.29)
            s.note(b+1.52,'harp',colour,2,.25,.19)
        elif i%4==1:
            s.note(b+.5,'harp',top+12,2,.21,-.48)
        elif i%4==2:
            s.note(b-.125,'harp',low,2,.39,.17)
            s.note(b+.07,'harp',mid,2,.235,.17)
            s.note(b+.235,'harp',colour,2,.17,.2)
        else:
            s.note(b+2.55,'harp',low+12,2,.25,-.41)
            s.note(b+3.5,'harp',top+12,2,.18,.4)
        if i in (0,4,8,12):
            s.put(b-.31,drum('air',i//4)[::-1],.062,(-.5 if i%8 else .5))
    return s.compose(3.7,.93,29,10100)

# (Time in beats, pitch, duration) in a 16-measure phrase.
THEME=[
    (.25,62,1.5),(1.75,69,2),(4,65,1.5),(5.55,64,1.5),(7,60,.5),
    (8,62,3.5),(12.45,58,1),(13.5,60,.5),(14,62,2.5),
    (17,65,2),(19,69,1.5),(20.5,67,3),(24,64,2),
    (26,65,1.5),(27.45,62,1.5),(29,60,3),
    (32.55,62,1),(33.5,69,1.5),(35,70,1),(36,69,2.5),
    (38.45,65,1),(40,64,2),(42,62,2),(45,60,2),
    (48.08,67,2.5),(50.55,65,1.5),(52,62,2.5),(54.5,58,1.5),
    (56,57,3),(60,64,2),(62,62,1.5),
]

def rise():
    s=Stem(32,527)
    for turn in (0,64):
        for k,(at,key,length) in enumerate(THEME):
            if turn==0 and (at<4 or 23<at<32 or at>55):continue
            if turn==64 and 34<at<40:continue
            s.note(turn+at,'horn',key-12,length,.56,-.14,k%2)
            if turn or 8<=at<18 or 38<at<55:
                s.note(turn+at+.06,'string',key,length,.49 if turn else .35,.28,k%2)
            if turn and k%4==1:s.note(turn+at+.13,'harp',key+12,1,.125,.17,2)
        for i,(root,low,mid,top,colour) in enumerate(CHORDS):
            b=turn+i*4
            if i in (1,3,6,7,9,10,14,15):
                s.note(b,'string',top+12,3.5,.19,-.41)
            for step,note in enumerate([low,mid,top,colour,mid,top,colour,top]):
                if (step+i)%4==2:continue
                s.note(b+.5*step,'harp',note+12,.5,.13 if turn==0 else .17,(-1)**step*.46,1)
            if i%4 in (1,2):
                s.note(b+1.5,'string',low,2.5,.19,-.12)
    return s.compose(3.12,.77,107,12700)

def pressure():
    s=Stem(16,739)
    for i,(root,low,mid,top,colour) in enumerate(CHORDS):
        b=i*4
        hits=[(0,1),(.75,.64),(1.5,.85),(2,.81),(2.75,.56),(3.5,.8)]
        if i%4==3:hits=[(0,1),(.5,.63),(1,.72),(1.5,.89),(2,.88),(3,.78),(3.5,.94)]
        for k,(at,v) in enumerate(hits):
            note=[root,low,root+12,root,low,root+12,low][k]
            s.note(b+at,'spic',note,.5,.61*v,-.18,k%2)
            s.note(b+at,'spic',note+12,.5,.29*v,.23,(k+1)%2)
        if i%4!=3:
            for k,note in enumerate([mid,top,mid,colour,top,mid,top,low]):
                s.note(b+k*.5,'spic',note+12,.5,.19*(1 if k%2==0 else .72),.41,k%2)
        if i%2==0:
            s.note(b,'horn',low,1.5,.42,-.25)
            s.note(b+1.5,'horn',mid,1,.31,.17)
        if i>=8 and i%2==1:
            s.note(b+.48,'string',top,3,.35,.36)
    return s.compose(1.58,.37,51,8800)

def percussion():
    s=Stem(8,312)
    for i in range(8):
        b=i*4
        s.hit(b,'sub',.87,0,i%3)
        s.hit(b,'drum',.75,0,i%2)
        if i%2==0:s.hit(b+1.5,'tom',.55,-.31,i%3)
        else:s.hit(b+.75,'sub',.59,0,i%2)
        s.hit(b+2,'snap',.56,.12,i%3)
        s.hit(b+2.02,'drum',.63,-.09,(i+1)%2)
        if i%4==3:
            for j in range(4):s.hit(b+3+j*.25,'tom',.33+.081*j,-.34+j*.23,j%3)
        else:
            s.hit(b+2.73,'tom',.41,.32,1)
            s.hit(b+3.5,'sub',.42,0,2)
        for j in range(8):
            s.hit(b+j*.5,'shaker',[.077,.123,.064,.144][j%4],(-1)**j*.32,j%3)
        if i%4==0:s.hit(b,'air',.22,-.52,i//4)
    return s.compose(1.83,.28,29,14400)

def sting(bank,name,notes,root,lowpass=14000):
    layers=[(0,section('bass',root,4),.62),(0,stereo(drum('sub',1)),.32)]
    for i,key in enumerate(notes):
        layers.append((i*.113,pan(pluck(key,1),(-1)**i*.31),.43))
        layers.append((i*.113,pan(section('string',key-12,5),(-1)**i*.16),.38))
    dry=mix(*layers)
    result=mix((0,dry,1),(0,tail(dry,1.55),.68))
    bank.add(name,fade(norm(filter_audio(result,38,lowpass),.138,.85,.2),.008,.31))

def main():
    bank=Bank('music',True)
    for name,render in [('horizon',horizon),('rise',rise),('pressure',pressure),('percussion',percussion)]:
        data=render()
        print(name,'rms',rms(data),'peak',peak(data),flush=True)
        bank.add(name,data,True)
        encode(data,CACHE/(name+'.wav'))
    sting(bank,'levelUp',[62,69,74,76],38)
    sting(bank,'won',[58,65,69,72,77],34)
    sting(bank,'lost',[65,63,58],31,5300)
    bank.finish(3)

if __name__=='__main__':main()
