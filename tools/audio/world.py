"""The five boroughs, the river, weather and responsive street sounds."""
from dsp import *

bank=Bank('world',True)
rng=np.random.default_rng(34103)

def bed_loop(name,x,lo,hi,cross,level=.118):
    x=filter_audio(x,lo,hi)
    peak_level=uniform_filter1d(np.maximum(x[:,0]**2,x[:,1]**2),count(.69))
    # Mild long-window compression leaves the original spatial image intact.
    avg=rms(x)
    factor=np.clip((avg/np.maximum(.000001,np.sqrt(np.maximum(0,peak_level))))**.48,.37,1.47)
    bank.add(name,bed(loop(gain(x,factor),cross),level,.86),True)

# Day and night share a low traffic layer. Individual Manhattan events retain
# their original stereo image until they receive a spatial position in the game.
bed_loop('traffic',clip('451082.mp3',4.2,27.8,True),39,7400,1.77)
market=clip('260192.mp3',10.1,17.5,True)
extra=clip('759088.mp3',9.6,7.6,True)
market=mix((0,bed(market),1),(6,fade(bed(extra),1.5,1.6),.37))
bed_loop('market',market,138,7400,1.4)
bed_loop('songbirds',clip('park_ambience_birds.wav',59.5,23.08,True),347,10400,1.43,.103)

# A low outdoor wind bed remains when the player is perched. High-speed airflow
# is an independently pitch-shifted source in the action bank.
wind=bed(filter_audio(clip('park_ambience_wind.wav',43.3,16.25,True),48,1410,4))
wind+=.28*noise(16.25,rng,203,4710,True)
bed_loop('breeze',wind,48,5800,1.21)
rain=clip('rain-thunder.ogg',.42,18.9,True)
rain[:,1]=np.roll(rain[:,1],count(.126))
rain=bed(rain)+.33*noise(18.9,rng,370,10870,True)
bed_loop('rain',rain,111,11900,1.32)
water=noise(17.32,rng,83,1180,True)*.25
for i in range(15):
    key=1+i%2
    wave=clip(f'wave_0{key}_cc0-11505__transitking__wavesound.flac',0,None,True)
    wave=fade(pan(rate(bed(wave),rng.uniform(.7,1.17)),rng.uniform(-.76,.76)),.087,.31)
    start=count(rng.uniform(.26,14))
    count_wave=min(len(water)-start,len(wave))
    water[start:start+count_wave]+=wave[:count_wave]*rng.uniform(.41,.96)
bed_loop('river',water,68,9700,1.6)

def slice_take(key,file,start,duration,lo=92,hi=10300,ratio=1.0,attack=.08,release=.145,level=.147):
    x=rate(clip(file,start,duration,True),ratio)
    x=fade(filter_audio(x,lo,hi),attack,release)
    bank.add(key,norm(x,level,.81,.18))

thunder=clip('rain-thunder.ogg',20.73,8.2,True)
dry=filter_audio(thunder,30,10300)
wet=tail(dry,1.9,seed=43821,lo=45,hi=3200)
roll=mix((0,dry,1),(.081,wet,.42),(.145,stereo(oscillator(.98,69,36,4.5,.061)),.107))
bank.add('thunder',norm(fade(roll,.022,.85),.19,.9,.23))
slice_take('hornA','424404.mp3',9.62,2.21,205,4300,1.0,.17,.22)
slice_take('hornB','424404.mp3',7.41,.74,1580,5300,.78,.086,.16)
slice_take('pass','212197.mp3',3.89,3.26,65,8640,1.17,.23,.47)
slice_take('brake','424404.mp3',37.95,1.04,350,10600,.93,.15,.21)
slice_take('skid','759088.mp3',29.46,.972,591,6800,.73,.18,.29)
slice_take('farSiren','393665.mp3',1.3,4.86,260,5300,.92,.37,.48,.12)
slice_take('shoutA','424404.mp3',37.09,.75,195,4500,1.03,.092,.15)
slice_take('shoutB','424404.mp3',39.16,1.06,240,6000,1.04,.105,.17)
slice_take('crowd','260192.mp3',11.4,3.42,240,5760,1.0,.46,.61)
slice_take('cheer','crowd_shouting_0.ogg',3.51,1.17,293,6400,1.05,.14,.24)
slice_take('surprise','crowd_shouting_0.ogg',.04,1.1,350,5100,.86,.11,.22)
slice_take('shutter','photo.ogg',0,.88,119,10200,1.05,.004,.09)
# Wind at speed. Turbulent, low-frequency gusts are shared by both ears.
# Faster, irregular flutter on each side moves independently.
t=timeline(7.14)
headwind=noise(7.14,rng,51,334)
wind=clip('park_ambience_wind.wav',120,7.14,True)
rush=bed(filter_audio(wind,82,1450))*.79+stereo(headwind)*.82
rush+=noise(7.14,rng,159,820,True)*.61+noise(7.14,rng,1230,7200,True)*.31
for side in range(2):
    phase=side*2.7
    flutter=np.sin(t*math.tau*11.74+np.sin(t*7.29)+phase)
    rush[:,side]*=.78+.117*np.sin(t*4.03+phase)+.13*np.sin(t*8.2)+.076*flutter
bank.add('rush',bed(loop(rush,.78),.126),True)
bank.finish(4)
