#!/usr/bin/env python3
"""Generate original Broadway display creatives and street signage for Highwire."""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.ndimage import gaussian_filter

from sources import OUT, CACHE
from rooms import tonemap, radiance

rng = np.random.default_rng(7285)
CELL, EDGE = 384, 8
BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf'
ITALIC = '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-BoldOblique.ttf'
SERIF = '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf'
SANS = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'
MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'


def color(h):
    return np.array([int(h[i:i+2],16) for i in (1,3,5)],'f')


def img(a):
    return Image.fromarray(np.uint8(np.clip(a,0,255)))


def gradient(t, c1, c2):
    t=np.clip(t,0,1)[:,:,None]
    return (1.-t)*color(c1)+t*color(c2)


def spot(x,y,a,b,w,h=None):
    return np.exp(-((x-a)/w)**2-((y-b)/(h or w))**2)


def text(canvas, content, x,y,w,h, col='white', face=BOLD, anchor='mm', outline=False):
    f=ImageFont.truetype(face,190)
    bb=f.getbbox(content,stroke_width=3)
    mask=Image.new('L',(bb[2]-bb[0]+3,bb[3]-bb[1]+4))
    d=ImageDraw.Draw(mask)
    d.text((-bb[0]+1,-bb[1]),content,font=f,fill=0 if outline else 255,
           stroke_width=3 if outline else 0, stroke_fill=255)
    mask=mask.crop(mask.getbbox())
    W,H=canvas.size
    mask=mask.resize((round(W*w),round(H*h)),Image.Resampling.LANCZOS)
    u,v=round(W*x),round(H*y)
    if anchor[0]=='m':
        u-=mask.width//2
    elif anchor[0]=='r':
        u-=mask.width
    if anchor[1]=='m':
        v-=mask.height//2
    elif anchor[1]=='b':
        v-=mask.height
    canvas.paste(col,(u,v,u+mask.width,v+mask.height),mask)


def poster(n):
    portrait = n<8
    W,H=(512,832) if portrait else (992,528)
    x,y=np.meshgrid(np.linspace(0,1,W,dtype='f'),np.linspace(0,1,H,dtype='f'))
    def label(*args,**kwargs):
        text(out,*args,**kwargs)
    if n==0:
        # Metallic vinyl record with a fluorescent label.
        a=(x-.56)*W/H; b=y-.44
        phi=np.arctan2(b,a)
        d=np.sqrt(a*a+b*b)
        base=gradient(x+.3*y,'#ef085a','#ff6f3d')
        spec=np.exp(-np.sin(phi+.76)**2*11)*73
        spec+=np.exp(-np.sin(phi+.85)**2*680)*83
        surface=color('#06031d')+(spec+5*np.sin(1609*d)+6*np.sin(402*d))[:,:,None]
        base[d<.31]=surface[d<.31]
        base[d<.119]=color('#e760b4')
        base[d<.092]=color('#ff144a')
        base[d<.007]=color('#161127')
        out=img(base)
        label('S I D E   A',.5,.075,.48,.025,face=MONO)
        label('98.2',.56,.44,.19,.037,'#ffeec1',ITALIC)
        label('PULSE',.50,.785,.88,.15,face=ITALIC)
        label('LIVE  IN  THE  CITY',.5,.918,.66,.032)
    elif n==1:
        base=gradient(np.hypot(x-.31,y-.41), '#f8d3bd','#7d1d4e')
        base+=spot(x,y,.55,.78,.31,.01)[:,:,None]*65
        out=img(base)
        # Jewel-like fragrance bottle.
        d=ImageDraw.Draw(out,'RGBA')
        for i in range(16):
            d.rounded_rectangle((121+i,292+i,391-i,649-i),radius=20-i,outline=(254,224,208,145-i*6))
        cap=np.abs(x-.5)/.233
        pct=np.clip(1.8*cap-1,0,1)
        glass=gradient(.1+.3*cap+.92*pct+.1*np.sin(cap*28),'#f7aa9f','#721743')
        glass+=spot(x,y,.324,.56,.015,.154)[:,:,None]*112
        glass+=spot(x,y,.69,.62,.034,.27)[:,:,None]*73
        box=(x>.264)&(x<.736)&(y>.37)&(y<.755)
        pixels=np.array(out)
        pixels[box]=np.uint8(np.clip(glass[box],0,255))
        out=Image.fromarray(pixels)
        d=ImageDraw.Draw(out)
        for i in range(148):
            a=.5+.5*math.sin(i*.061)
            c=tuple(int(v)for v in color('#fcd9a7')*(.36+.64*a))
            d.line((183+i,209,183+i,286),fill=c,width=1)
        d.rectangle((187,405,326,530),fill='#edd3bb',outline='#5b2638',width=2)
        label('C I E L',.5,.12,.78,.096,'#ffeccf',SERIF)
        label('Ciel',.5,.547,.20,.041,'#89264f',SERIF)
        label('N° 6',.5,.598,.086,.014,'#89264f',SERIF)
        label('E A U   D E   P A R F U M',.5,.899,.73,.019,'#ffdfcd',SANS)
    elif n==2:
        # Procedural cratered lunar sphere.
        u,v=(x-.46)*W/H,y-.55
        radius=.315
        r=np.hypot(u,v)
        z=np.sqrt(np.maximum(0,radius**2-r*r))
        field=1+0*x
        for size,amount in ((1,.12),(3,.1),(10,.09),(23,.12),(61,.09)):
            noise=gaussian_filter(rng.standard_normal(x.shape,dtype='f'),size)
            field+=noise/max(float(noise.std()),1.e-6)*amount
        strength=np.clip((-u-.65*v+.35*z)/radius,.024,1.)
        planet=field*strength
        base=gradient(np.clip(r*.95,0,1),'#183460','#020417')
        base[r<radius]=(planet[:,:,None]*color('#f8efe5'))[r<radius]
        out=img(base)
        d=ImageDraw.Draw(out)
        for _ in range(1180):
            i,j=rng.integers(0,[W,H])
            if r[j,i]>radius:
                c=int(rng.integers(30,230));d.point((int(i),int(j)),fill=(c,c,c))
        label('LUNAR',.5,.116,.82,.101,face=SANS)
        label('THE  NIGHT  EXHIBITION',.5,.209,.68,.024,'#a3caec')
        label('O C T   2 0    —    J A N   1 2',.5,.938,.74,.019,'#b7dcec',MONO)
    elif n==3:
        base=gradient(.9*y+.12*x,'#ffd705','#ff4505')
        for j in range(12):
            base+=spot(x,y,rng.random(),rng.random(),.011,.048)[:,:,None]*60
        out=img(base)
        # Condensation and reflected strip lights on an aluminium drinks can.
        can=Image.new('RGBA',(276,560))
        d=ImageDraw.Draw(can)
        for i in range(276):
            theta=(i-138)/138
            light=.65+.2*math.cos(theta*4)+.27*math.cos(theta*2.3+.45)
            shine=125*math.exp(-((theta+.69)/.11)**2)+85*math.exp(-((theta-.85)/.084)**2)
            c=tuple(np.uint8(np.clip(color('#f02812')*light+shine,0,255)))
            v=int(14+22*abs(theta)**10)
            d.line((i,v,i,560-v),fill=c)
            if abs(theta)<.9:
                c=tuple(3*[int(174+54*math.cos(6*theta))])
                d.line((i,9,i,17),fill=c)
                d.line((i,542,i,551),fill=c)
        text(can,'XR',.5,.462,.888,.296,'#fff5bc',ITALIC)
        text(can,'C I T R U S',.5,.688,.65,.05,'#fff5bc',ITALIC)
        for i in range(74):
            x0=int(rng.integers(8,263));y0=int(rng.integers(56,503))
            d.ellipse((x0,y0,x0+5,y0+6),outline='#ae250f')
            d.line((x0+3,y0+1,x0+4,y0+1),fill='#ffca95')
        can=can.rotate(-13,expand=True,resample=Image.Resampling.BICUBIC)
        out.paste(can,((W-can.width)//2,119),can)
        label('RUSH',.5,.096,.81,.111,face=ITALIC)
        label('COLD  CITRUS',.5,.921,.66,.049,'#ffefc1',ITALIC)
    elif n==4:
        base=gradient(y+.17*np.sin(27*x),'#651126','#110619')
        out=img(base)
        d=ImageDraw.Draw(out)
        for j in range(2):
            d.rectangle((31+j*10,29+j*10,W-31-j*10,H-29-j*10),outline='#fab164',width=2)
        for u in range(42,W-42,31):
            for v in (62,H-62):d.ellipse((u,v,u+6,v+6),fill='#ffe191')
        for angle in np.linspace(-.72,.72,23):
            d.line((W/2,H*.76,W*(.5+.45*math.sin(angle)),H*(.76-.48*math.cos(angle))),fill='#ca6a31',width=2)
        d.ellipse((104,395,408,699),fill='#2e0d1c',outline='#ffc166',width=3)
        label('ON  BROADWAY',.5,.146,.63,.029,'#ffe8a2')
        label('AFTER',.5,.308,.70,.095,'#ffefcb',SERIF)
        label('MIDNIGHT',.5,.425,.82,.124,'#ffe797',SERIF)
        label('12',.5,.627,.255,.151,'#fdb45c',SERIF)
        label('T H E   M U S I C A L',.5,.847,.65,.023,'#ffefcb')
    elif n==5:
        base=gradient(y,'#0e258c','#0ccada')
        d=np.hypot(x-.53,(y-.49)*H/W)
        base+=np.exp(-(d-.35)**2*170)[:,:,None]*98
        out=img(base)
        p=ImageDraw.Draw(out)
        for i in range(28):
            a=260-i*4
            u=W*.5+38*math.sin(i*.13)
            v=H*.52+2*i
            p.ellipse((u-a,v-a,u+a,v+a),outline='#e2fcff',width=2)
        label('A E R O',.5,.109,.82,.079,face=SANS)
        label('01',.5,.514,.420,.197,face=ITALIC)
        label('AIR   IN   MOTION',.5,.917,.649,.028)
    elif n==6:
        base=gradient(np.hypot(x-.33,y-.45),'#544b40','#07090a')
        out=img(base)
        d=ImageDraw.Draw(out)
        d.rectangle((166,0,347,H),fill='#151b1a',outline='#827763',width=3)
        for yy in range(0,H,38):
            d.line((166,yy,347,yy),fill='#070908',width=8)
            d.line((177,yy+6,336,yy+6),fill='#4b4741',width=2)
        for i in range(233,0,-1):
            s=math.cos(i*.37)*55+math.sin(i*.08)*40
            c=tuple(np.uint8(np.clip(color('#988472')+s,0,255))) if i>201 else '#191d1d'
            d.ellipse((256-i,398-i,256+i,398+i),fill=c)
        for i in range(60):
            t=i*math.pi/30
            a,b=math.sin(t),-math.cos(t)
            deep=159 if i%5==0 else 178
            d.line((256+188*a,398+188*b,256+deep*a,398+deep*b),fill='#f5c997',width=8 if i%5==0 else 3)
        d.line((164,309,256,398,395,323),fill='#fff3db',width=10)
        d.line((256,398,316,561),fill='#f64c22',width=3)
        d.ellipse((246,388,266,408),fill='#f5d5a5')
        label('CHRON',.5,.411,.246,.022,'#fff0de',SERIF)
        label('C H R O N',.5,.084,.8,.058,'#fcdfb1',SERIF)
        label('SERIES   07',.5,.883,.54,.035,'#fcdfb1',SANS)
    elif n==7:
        # Long-exposure bands of spectral light.
        u=x-.5; v=(y-.5)*H/W
        d=np.hypot(u,v)
        phi=np.arctan2(v,u)
        base=gradient(x*.83+y*.37,'#15153c','#600797')
        for i in range(7):
            r=.29+.045*i+.045*np.sin(4*phi+.4*i)
            f=np.exp(-((d-r)/.012)**2)
            base+=f[:,:,None]*color('#22bbe6' if i<4 else '#bb378c')
        out=img(base)
        label('ECHO',.5,.474,.604,.106,face=ITALIC)
        label('F E S T',.5,.583,.52,.052)
        label('FRIDAY    09    OCT',.5,.907,.65,.031)
    elif n==8:
        base=gradient(x+y*.4,'#141d33','#32ceca')
        phi=y+.28*np.sin(6*x)
        base+=(.5+.5*np.sin(38*phi))[:,:,None]*color('#076869')
        out=img(base)
        label('RIVER  LINE',.5,.425,.87,.285,face=ITALIC)
        label('H U D S O N    C R O S S I N G    •    D A I L Y',.5,.724,.74,.054)
    elif n==9:
        base=gradient(np.hypot(x-.66,y-.49),'#ffbb50','#e4205a')
        out=img(base)
        label('RISE',.49,.488,.91,.626,'#fff9dd',ITALIC)
        label('A  NEW  SOUND  FROM  BROOKLYN',.5,.9,.67,.051,'#441028',BOLD)
    elif n==10:
        out=Image.new('RGB',(W,H),'#161530')
        d=ImageDraw.Draw(out)
        for i in range(14):
            d.arc((90-i*17,80-i*15,920+i*15,1154+i*8),165,357,fill=('#f4659d','#8551e9','#36bff8')[i%3],width=6)
        label('NIGHT',.48,.468,.74,.317,face=BOLD)
        label('M A R K E T',.5,.778,.646,.103)
    elif n==11:
        base=gradient(y,'#6b3e2a','#180b16')
        p=Image.fromarray(tonemap(radiance(CACHE/'sunset_jhbcentral.hdr')))
        p=p.crop((1124,287,1960,732)).resize((W,H))
        out=img(base*.8+np.asarray(p,dtype='f')*.73)
        label('THE  CITY',.5,.361,.853,.249,'#faf0e4',SERIF)
        label('A   N E W   M O T I O N   P I C T U R E',.5,.635,.726,.062,'#f4d9bc')
    elif n==12:
        base=gradient(np.abs(y-.4),'#0f3263','#090c17')
        out=img(base)
        d=ImageDraw.Draw(out)
        for i in range(17):
            d.line((0,443-i*35,1000,832-i*37),fill='#6881af',width=2)
        label('MONDAY',.49,.392,.913,.346)
        label('NIGHT    LIVE',.5,.759,.813,.196,'#ffe553',ITALIC)
    elif n==13:
        base=gradient(np.sin(x*7+y*3)*.44+.5,'#fad880','#e43b22')
        out=img(base)
        label('MANGO',.5,.413,.88,.386,'#19274a',ITALIC)
        label('I C E D   T E A',.5,.739,.558,.099,'#4a2217')
    elif n==14:
        out=Image.new('RGB',(W,H),'#f2e9d7')
        d=ImageDraw.Draw(out)
        for j in range(2):
            d.rectangle((22+9*j,24+9*j,W-22-9*j,H-24-9*j),outline='#0e1a20',width=3)
        label('The Ledger',.5,.43,.84,.336,'#142023',SERIF)
        label('NEW    YORK    •    EST.   1907',.5,.714,.543,.054,'#1d272a',MONO)
    else:
        base=gradient(x+y*.22,'#183e29','#6ed973')
        out=img(base)
        label('E V E R',.5,.43,.866,.367,'#fff8df',SERIF)
        label('P A R K   A V E N U E',.5,.746,.547,.066,'#e3fcbe',SANS)
    return out


def street(n):
    board=[
        ('COFFEE','#173634','#fbe7c1'),('MARKET','#1c344c','#f6efe0'),
        ('BOOKS','#782e27','#fad77b'),('BAKERY','#4b342f','#f5ddab'),
        ('DELI • GRILL','#1b3924','#f7dfb6'),('PIZZA','#73251f','#ffe9ad'),
        ('PHARMACY','#f0efe0','#127042'),('NOODLES','#392329','#f0ae51'),
        ('HOTEL','#172e56','#ffe48c'),('PARK','#215d91','#fffdf6'),
        ('JAZZ','#491230','#ff6995'),('DELI','#2e422c','#ffc44d'),
        ('GAMES','#96241e','#ffe3be'),('GRILL','#232936','#ff734c'),
        ('CAFE','#295857','#fcecc7'),('BAR','#243259','#dbbbff')
    ]
    word,bg,fg=board[n-16]
    vertical=n>=24
    W,H=(242,886) if vertical else (984,219)
    out=Image.new('RGB',(W,H),color=bg)
    d=ImageDraw.Draw(out)
    d.rectangle((11,11,W-12,H-12),outline=fg,width=3)
    if vertical:
        step=.79/len(word)
        for k,c in enumerate(word):
            text(out,c,.5,.105+(k+.5)*step,.60,.76*step,fg,BOLD)
        if n==25:
            d.polygon([(63,50),(124,50),(124,35),(181,67),(124,92),(124,79),(63,79)],fill=fg)
    else:
        text(out,word,.5,.49,.854,.53,fg,SERIF if n in (16,18,19,23) else BOLD)
    return out


def main():
    atlas=Image.new('RGB',(4*CELL,8*CELL))
    preview=Image.new('RGB',(4*218,2*286+2*136+2*65+2*201),'#272933')
    for i in range(32):
        original=poster(i) if i<16 else street(i)
        j=i%4
        w,h=(174,278) if i<8 else (210,129) if i<16 else (210,54) if i<24 else (56,190)
        x=218*j+(218-w)//2
        top=[0,572,844,974][i//8]+[286,136,65,201][i//8]*((i//4)%2)
        view=original.resize((w,h),Image.Resampling.LANCZOS)
        preview.paste(view,(x,top))
        inner=original.resize((CELL-2*EDGE,CELL-2*EDGE),Image.Resampling.LANCZOS)
        data=np.asarray(inner,dtype='f')
        noise=rng.normal(0,.96,data.shape[:2])[:,:,None]
        atlas.paste(img(np.pad(data+noise,((EDGE,EDGE),(EDGE,EDGE),(0,0)),mode='edge')),
                    (j*CELL,(i//4)*CELL))
    preview.save(CACHE.parent/'signage.jpg',quality=93)
    atlas.save(OUT/'signs.webp',quality=93,method=5)
    atlas.resize((768,1536),Image.Resampling.LANCZOS).save(OUT/'signs-low.webp',quality=90,method=5)


if __name__=='__main__':
    main()
