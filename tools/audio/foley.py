"""Edit and layer the traversal, combat and interface one-shots."""
from dsp import *
from score import pluck,drum

rng=np.random.default_rng(312376)
bank=Bank('action')
def source(path,ratio=1,lo=70,hi=14000,trim_db=-37):
    x=trim(load(path),trim_db)
    return norm(fade(filter_audio(rate(x,ratio),lo,hi),.0015,.018),.2)

def shot(name,*parts,length=None,attack=.0016,release=.042,lo=39,hi=16100):
    y=mix(*parts,seconds=length)
    y=fade(filter_audio(mono(y),lo,hi),attack,release)
    y=norm(y,.211,1.07,.073)
    y=np.tanh(y*1.18)*.93
    bank.add(name,y)

def exp_noise(sec,lo,hi,decay,attack=.004):
    t=timeline(sec)
    return fade(noise(sec,rng,lo,hi)*np.exp(-t*decay),attack,.03)

def string(sec,key,rate_end,release):
    t=timeline(sec)
    total=np.zeros_like(t)
    for i,a in enumerate([1,.39,.27,.175,.081,.05,.039]):
        f=(i+1)**1.013
        total+=oscillator(sec,key*f,rate_end*f,release+3.1*i,.002,i*.31)*a
    return norm(total,.128,.84,.067)

def swoosh(i,ratio=1):return source('swishes/swish-%d.wav'%i,ratio,69,5400)
def wet(i,ratio=1):return source('ezwa-water_splash/water_splash-0%d.flac'%i,ratio,135,9900)
def body(i,ratio=1):
    y=source('independent_nu_ljudbank-hits_and_punches/hit%02d.mp3.flac'%i,ratio,68,7600)
    power=uniform_filter1d(y.astype(float)**2,count(.011),mode='constant')
    first=np.flatnonzero(power>max(power)*.29)[0]
    return fade(y[max(0,first-count(.012)):],.002,.031)

clasp=source('small_metal_clasp.mp3',.97,330)
spark=source('spark.wav',.78,430)
zaps=source('continuousspark.wav',.74,230)
press=source('metal_interactions/metal_button_press1.wav',1.35,170,7800)
lowpress=source('metal_interactions/metal_button_press2.wav',.71,95,3700)
ring=source('metal_interactions/metal_interaction1.wav',.85,460,10100)
metal=source('metal_interactions/metal_interaction2.wav',.74,119,6800)
whoosh=source('metal_interactions/metal_swing1.wav',1.35,71,4700)
cloth=[source('footsteps/step_cloth%d.ogg'%i,1,100) for i in range(1,5)]
leather=[source('footsteps/step_lth%d.ogg'%i,.95,68) for i in (1,2,33,4)]
stones=[source('Fantozzi-footsteps/Fantozzi-Stone%s%d.flac'%(side,i),.95,72,12500)
        for i in (1,2,3) for side in 'LR']

# Laminar air becomes turbulent as the strand leaves the nozzle. A moving
# noise band travels up and then down the spectrum during the first 130 ms.
def strand(index,back=False):
    sec=.325
    t=timeline(sec)
    rng=np.random.default_rng(192+index)
    body=np.array([670,830,740])[index]
    pitch=np.interp(t,[0,.041,.067,.103,.163,.325],[680,body,body*2.21,body*1.14,body*.53,body*.31])
    if back:pitch=800+pitch*.54+1100*t/sec
    phase=math.tau*np.cumsum(pitch)/FS
    whine=np.sin(phase+.63*np.sin(phase*.39))+.28*np.sin(2.02*phase+.13)
    band=noise(sec,rng,950,2250)
    mist=noise(sec,rng,3300,12500)
    drop=noise(sec,rng,312,1140)
    tension=np.sin(phase*1.016+.13*index)*.68+np.sin(phase*.984)*.43
    flutter=1+.125*np.sin(phase*.125)+.077*np.sin(phase*.168)
    jet=(curve(mist,(0,0),(.024,.78),(.06,1),(.16,.12),(.26,0))+
         curve(band,(0,0),(.058,.44),(.087,1),(.13,.51),(.28,0))+
         curve(drop,(0,0),(.053,.29),(.099,.71),(.135,.54),(.325,0)))
    buzz=curve(whine+tension,(0,0),(.039,.28),(.079,1),(.16,.24),(.24,0))
    return fade(norm(jet*flutter+.129*buzz,.19),.004,.07)

# Separate tactile contact at the actual surface.
for i in range(3):
    shot('cast'+str(i),
        (0,rate(clasp,[1.22,1.09,1.17][i]),.22),
        (.042,swoosh(i+4,.59),.22),(.012,strand(i),1.2),
        (.038,oscillator(.168,177,84,19,.026),.19),
        (.09,rate(spark,1.16),.08),release=.047)
    shot('retract'+str(i),
        (0,rate(clasp,.89+.09*i),.37),
        (.005,leather[i],.31),(.023,swoosh(i+5,1.12),.32),
        (.012,rate(strand(i,True),1.51),.94),
        (.01,string(.193,370+60*i,750+60*i,18),.34),length=.24)
    shot('load'+str(i),(.002,rate(leather[i],.65),.56),(.015,rate(press,.64),.23),
        (.016,string(.53,117+19*i,184+17*i,7),.71),
        (.011,oscillator(.31,116,46,10,.016),.29),(.014,exp_noise(.43,240,890,7,.049),.64),
        (.051,rate(ring,.73),.085),length=.45)
    shot('strike'+str(i),(0,swoosh(i+1,.88),1),(.032,cloth[i],.28),
        (.004,exp_noise(.18,450,3200,14,.024),1.28),length=.203)
shot('latch',(0,press,.21),(.006,spark,.13),(.01,wet(2,1.68),.58),
    (.004,oscillator(.25,167,48,21),.23),(.021,rate(ring,1.2),.085),length=.39)

# Running stride, wall contact, spring takeoff and a two-footed landing.
for i,x in enumerate(stones):
    heel=rate(leather[i%4],[1.03,1.09,.97,.94,1.14,.94][i])
    toe=rate(cloth[(i+1)%4],1+i*.015)
    shot('step'+str(i),(0,heel,.69),(.032,toe,.41),(.013,x,.128),
        (.003,oscillator(.185,155+i*3,64,19,.008),.151),
        (.007,exp_noise(.18,185,457,21,.014),.49),hi=6300,length=.29)
    shot('wall'+str(i),(0,rate(heel,.84),.69),(.013,rate(x,1.14),.21),
        (.011,rate(press,1.17),.14),(.009,exp_noise(.19,80,610,16),.78),
        (.041,toe,.41),length=.28)
shot('spring',(0,leather[1],.82),(.027,stones[2],.21),(.049,swoosh(4,.55),.51),
    (.02,exp_noise(.43,74,2100,6.4,.095),.95),(.038,oscillator(.24,117,52,13),.19))
shot('land',(0,stones[3],.29),(.05,stones[0],.18),(.036,cloth[1],.65),
    (.005,rate(leather[2],.69),.77),
    (.003,drum('tom',1),.61),(.002,oscillator(.49,113,43,9),.45),
    (.041,exp_noise(.54,67,570,8),.86),length=.74)
shot('water',(0,wet(4),1),(.07,wet(1,.73),.86),(.026,oscillator(.42,132,53,12),.32),length=1.32)
shot('deploy',(0,cloth[3],.71),(.013,cloth[1],.62),(.068,rate(press,.82),.27),
    (.029,whoosh,.84),(.024,exp_noise(.65,180,2800,4,.096),.93))
shot('flip',(0,swoosh(9,.63),1),(.01,rate(cloth[2],.66),.42),
    (.076,exp_noise(.43,430,4200,8,.059),.84))
shot('evade',(0,swoosh(2,.55),1),(.036,cloth[0],.61),(.109,swoosh(5,.73),.63),
    (.027,exp_noise(.36,57,1250,8,.039),1.4),(.053,exp_noise(.48,1300,6400,9,.062),.49))

# Electric and mechanical enemy interactions.
for i,original in enumerate([3,12,22,27,31]):
    shot('hit'+str(i),(0,body(original,.78+.045*i),1.21),(.008,metal,.21),
        (.024,spark,.15),(.004,oscillator(.33,141+i*4,51,15),.32),
        (.023,exp_noise(.32,170,1870,14),.65),length=.42)
for i,original in enumerate([1,21,32]):
    shot('slam'+str(i),(0,body(original,.63),1),(.012,body(i+8,.81),.5),
        (.011,rate(metal,.6),.55),(.003,drum('drum',i),.57),
        (.021,exp_noise(.52,80,1300,8.2),1.17),(.045,rate(ring,.72),.18),
        (.113,zaps,.14),length=.72)
shot('hurt',(0,body(34,.72),1.2),(.019,rate(leather[1],.71),.44),
    (.004,oscillator(.65,96,34,6.5),.34),(.008,exp_noise(.56,125,1270,8),.93),hi=5700)
shot('block',(0,press,.74),(.009,metal,.75),(.016,ring,.83),
    (.013,string(.58,774,635,6),.62),(.01,oscillator(.34,160,65,13),.19),length=.59)
shot('shatter',(0,metal,.89),(.007,exp_noise(.61,220,2350,7.7),1.48),
    (.027,rate(ring,1.23),.57),(.091,spark,.73),(.12,rate(zaps,1.47),.48),
    (.183,rate(ring,.66),.5),(.037,drum('drum',1),.63),length=.96)
shot('coilUp',(0,rate(press,1.32),.65),(.069,clasp,.53),
    (.011,exp_noise(.35,100,6230,8,.041),1.16),(.09,zaps,.34))
shot('burn',(0,rate(lowpress,.91),.44),(.02,drum('sub',0),.82),
    (.028,rate(clip('whoosh2_0.wav',.83,.78),.81),.53),
    (.021,exp_noise(1.52,52,1140,3.37,.036),2.24),
    (.049,exp_noise(.85,780,7740,4,.059),.76),
    (.083,string(.61,365,91,6),.51),(.122,zaps,.22),release=.18,lo=32)
shot('arc',(0,rate(spark,1.25),.74),(.009,zaps,.49),(.04,rate(zaps,.65),.47),
    (.005,oscillator(.41,193,44,9),.32),(.042,exp_noise(.35,225,4510,9),.97),length=.48)
shot('surge',(0,drum('sub',1),.72),(.006,rate(spark,.74),.66),(.012,rate(zaps,.49),.74),
    (.24,rate(zaps,1.22),.34),(.005,exp_noise(1.07,190,4230,4.1,.028),1.71),
    (.052,string(.55,424,92,6),.75),(.163,rate(metal,.49),.41),length=1.2)
shot('blast',(0,drum('drum',1),1),(.004,lowpress,.61),(.023,body(12,.53),.75),
    (.009,exp_noise(1.14,35,1340,4.03,.006),2.23),(.036,exp_noise(.62,1860,8900,7),.69),
    (.053,ring,.34),(.155,rate(zaps,.47),.38),(.367,rate(spark,.56),.35),length=1.4,lo=29)
shot('danger',(0,rate(press,.54),.69),(.002,drum('tom',2),.64),(.024,rate(zaps,.47),.23),
    (.042,string(.79,174,115,3.88),.56),(.047,exp_noise(.68,215,920,5),1.21),length=.81)
shot('perfect',(0,rate(metal,1.59),.5),(.021,rate(ring,1.54),.46),
    (.031,string(.53,881,764,6.54),.47),(.038,exp_noise(.5,290,2840,6.49),1))
shot('finisher',(0,drum('sub',1),.92),(.05,rate(whoosh,.62),.51),
    (.124,exp_noise(1.19,158,2300,3.7,.19),.95),(.05,string(.87,207,74,4),.67),
    (.128,rate(press,.58),.26),(.29,rate(spark,.68),.31))

# Refracted strings and a close button action for navigation. Keep these
# softer than the foreground effects when menu and game overlap.
shot('tick',(0,rate(clasp,1.33),.41),(.007,rate(cloth[1],1.1),.36),
    (.006,string(.13,337,205,34),.29),length=.126,hi=6300)
shot('open',(0,rate(clasp,.85),.23),(.005,swoosh(5,.66),.23),
    (.015,exp_noise(.324,370,1780,8,.049),.44),(.021,pluck(57,1),.56),length=.51,release=.21)
shot('close',(0,rate(cloth[2],.91),.4),(.008,rate(press,1.41),.19),
    (.028,exp_noise(.211,165,2140,15,.029),.42),length=.239)
shot('checkpoint',(0,rate(clasp,1.1),.18),(.009,pluck(57,1),.62),
    (.11,pluck(76,2),.31),(.032,exp_noise(.37,870,2600,8,.046),.18),length=1.27,release=.41)
shot('start',(0,drum('sub',1),.52),(.022,pluck(50,1),.68),
    (.136,pluck(69,1),.38),(.278,pluck(76,2),.26),
    (.053,exp_noise(1.58,120,2400,3.76,.123),.3),length=1.76,release=.55)
shot('travel',(0,exp_noise(.68,370,3950,6,.061)[::-1],.67),
    (.47,rate(whoosh,.74),.59),(.52,drum('sub',2),.83),
    (.58,exp_noise(1.12,124,2340,3.76,.072),.73),
    (.55,pluck(57,1),.47),(.716,pluck(74,1),.31),length=1.77,release=.43)

# Sustained layers. Playback pitch and distance filters follow the simulation.
t=timeline(2.92)
fray=noise(2.92,rng,670,3720)+.27*noise(2.92,rng,3300,11900)
fray*=.68+.13*np.cos(t*math.tau*72)+.15*np.sin(12.5*t)
fray+=.038*np.sin(t*math.tau*482+.8*np.sin(9*t))
bank.add('fray',bed(loop(fray,.37),.136),True)
for key,freq in [('coil',75),('threat',48)]:
    t=timeline(3.89)
    x=sum(np.sin(t*math.tau*freq*harm+np.sin(t*math.tau*freq*.52)*.24+harm)*
          np.cos(t*math.tau*(2.4+harm*.11))/(1+harm*.45) for harm in [1,2,3,4.02,6,8.15])
    x=x*(.81+.31*np.sin(t*math.tau*6))+.59*noise(3.89,rng,88,1140)
    bank.add(key,bed(loop(x,.37),.141),True)
bank.finish(2)
