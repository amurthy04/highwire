"""Synthesize seamless masonry, tile, copper and glazing for campus architecture."""
from __future__ import annotations

from pathlib import Path
import math

import cv2 as cv
import numpy as np

cv.setNumThreads(1)
OUT = Path(__file__).resolve().parents[2] / 'public/campus'
OUT.mkdir(exist_ok=True)
rng = np.random.default_rng(1756)


def write(name, data, quality=88):
    arr = np.clip(data,0,255).astype(np.uint8)
    if arr.ndim==3:
        arr = cv.cvtColor(arr,cv.COLOR_RGB2BGR)
    if not cv.imwrite(str(OUT/(name+'.webp')), arr, [cv.IMWRITE_WEBP_QUALITY,quality]):
        raise ValueError(name)


def field(width,height,period,vertical=1):
    nx,ny = round(width/period),round(height/period/vertical)
    nx,ny = max(nx,2),max(ny,2)
    vals = rng.normal(0,1,(ny,nx)).astype('f')
    y,x = np.mgrid[:height,:width].astype('f')
    return cv.remap(vals,x*nx/width,y*ny/height,cv.INTER_CUBIC,borderMode=cv.BORDER_WRAP)


def course_grid(n, style):
    # A periodic displaced sampling lattice softens quarried edges and chips
    # the faces. Distances below are expressed in pixels on the source tile.
    y,x = np.mgrid[:n,:n].astype('f')
    slate = style=='slate'
    brick = style=='brick'
    def meander():
        return field(n,n,19)*1.05 + field(n,n,4)*.86 + field(n,n,58)*1.83
    k = 1. if style=='fieldstone' else .22 if brick else .075
    ys = np.mod(y+k*meander(),n)
    xs = np.mod(x+k*meander(),n)
    rows = 21 if brick else 14 if slate else 19
    step = rng.uniform(.58,1.52,rows) if style=='fieldstone' else np.ones(rows)
    starts = np.r_[0,np.cumsum(step)]*n/step.sum()
    v = np.zeros((n,n),np.float32)
    u = np.zeros_like(v)
    tone = np.zeros((n,n,3),np.float32)
    brightness = np.zeros_like(v)
    for j,(a,b) in enumerate(zip(starts,starts[1:])):
        if brick:
            count = 8
        elif slate:
            count = 11
        else:
            count = rng.integers(6,12)
        stride = rng.uniform(.5,1.8,count) if style=='fieldstone' else np.ones(count)
        splits = np.r_[0,np.cumsum(stride)]*n/stride.sum()
        mask = (ys>=a)&(ys<b)
        xx = np.mod(xs[mask]+(.5*(j%2) * n/count if brick or slate else rng.uniform(0,n)),n)
        yy = ys[mask]-a
        col = np.searchsorted(splits,xx,side='right')-1
        col = np.minimum(col,count-1)
        u[mask] = np.minimum(xx-splits[col],splits[col+1]-xx)
        v[mask] = b-a-yy if slate else np.minimum(yy,b-a-yy)
        if brick:
            pigments = np.array([145,68,45])+rng.normal(0,[12,8,6],(count,3))
            pigments += rng.normal(0,13,(count,1))
        elif slate:
            pigments = np.array([79,84,92])+rng.normal(0,[4,3,4],(count,3))+rng.normal(0,8,(count,1))
        else:
            base = rng.choice([[166,154,134],[156,148,131],[139,132,126],[189,176,157],
                               [152,150,147],[147,138,130],[168,159,141]],size=count,axis=0)
            pigments = base+rng.normal(0,13,(count,1))
        tone[mask] = pigments[col]
        tilt = (yy / (b-a)-.5)*rng.uniform(-1,1,count)[col]
        brightness[mask] = tilt*12
    return u,v,tone,brightness


def rough(name, value, height, scale, quality=87):
    h = np.clip(height, -20, 20)
    h = cv.GaussianBlur(h,(3,3),.57)
    nx = (np.roll(h,1,1)-np.roll(h,-1,1))*scale
    ny = (np.roll(h,-1,0)-np.roll(h,1,0))*scale
    normal = np.stack([nx,ny,np.ones_like(nx)],axis=2)
    normal /= np.linalg.norm(normal,axis=2,keepdims=True)
    write(name+'-normal',(normal*.5+.5)*255,quality)
    write(name+'-rough',cv.resize(value,(256,256),interpolation=cv.INTER_AREA),83)


def surface(style, n):
    u,v,tone,brightness = course_grid(n,style)
    dust = field(n,n,2)
    grit = field(n,n,6)
    bedding = field(n,n,14,.25)
    weather = field(n,n,21,2.5)
    streaks = field(n,n,8,6)
    regional = field(n,n,97)
    pores = np.maximum(0,dust-1.14)
    d = np.minimum(u,v)
    slate = style=='slate'
    brick = style=='brick'
    edge = np.clip((d-(.65 if slate else 1.45 if brick else 1.75))/(1.75 if slate else 3.7),0,1)
    bevel = edge*edge*(3-2*edge)
    relief = grit*.24 + dust*.22 + bedding*.16 + weather*.26 - pores*.67
    h = bevel*(2.4 if slate else 4.8)+relief*(.64+bevel*.42)
    if slate:
        h += np.minimum(1,v/9)*2
        mortar = np.array([23,26,29])
        tone -= (19*np.exp(-v/8))[...,None]
    elif brick:
        mortar = np.array([122,112,96])
    else:
        mortar = np.array([116,112,103])
        h += regional*.65 + np.clip(bedding*.42,-1,1)
    rough(style,208+dust*13+weather*16+grit*13+regional*7,h,.27 if slate else .29,84)
    lit = brightness+4.1*grit+5.1*dust+4.3*weather+3.7*streaks+4.5*regional+4.1*bedding-18*pores
    cavity = 1 - (.32 if slate else .21)*np.exp(-d/6)
    base = tone*bevel[...,None]+mortar*(1-bevel[...,None])
    base += lit[...,None]
    base *= cavity[...,None]
    write(style,base,90)


def ashlar():
    """Light tooled limestone, multiplied by the colour of each trim piece."""
    n = 512
    y,x = np.mgrid[:n,:n].astype('f')
    grit = field(n,n,3)
    pore = np.maximum(0,grit-1.3)
    stain = field(n,n,31,2.5)
    tool = field(n,n,7,.35)
    grain = field(n,n,28,.13)
    xx = x+.44*grit+.46*grain+ .21*tool
    yy = y+.54*grit+ .42*tool
    j = np.floor(yy/64)
    a = np.abs(np.mod(xx+j*64+64,128)-64)
    b = np.abs(np.mod(yy+32,64)-32)
    edge = np.clip(np.minimum(a,b)*.72,0,1.)
    seam = (1-edge)**2
    value = 235+grain*5.4 + stain*6.8 + grit*4 + tool*4.7 - pore*26 - 69*seam
    write('ashlar',value[...,None] * np.array([1.,.996,.982]))
    h = grain*.082 + grit*.22 + tool*.094 - pore*.41 - 1.31*seam
    rough('ashlar',208+grain*9+stain*16+grit*19,h,.48)


def copper():
    n = 512
    y,x = np.mgrid[:n,:n].astype('f')
    grain = field(n,n,3)
    stain = field(n,n,31,3)
    patina = field(n,n,8,4)
    grade = np.clip(.64+grain*.03+stain*.23+patina*.13,0,1)[...,None]
    color = grade*np.array([99,151,136]) + (1-grade)*np.array([52,71,66])
    dist = np.abs(np.mod(x+32,64)-32)
    seam = np.clip(1.4-dist*.76,0.,1.)
    low = np.abs(np.mod(y+128,256)-128)
    value = grain*4 + patina*5 + stain*9 + seam*12 - (dist<3)*20 - (low<1)*19
    write('copper',color + value[...,None])
    rough('copper',135+stain*24+grain*21,seam*2.4+patina*.137+grain*.09-(low<1),.42)


W,H = 256,384


def pane(kind, variation, alt):
    y,x = np.mgrid[:H,:W].astype('f')
    var = variation + alt*13
    cloud = field(W,H,43)
    grain = field(W,H,4)
    vertical = field(W,H,12,24)
    # The bright upper sky tapers into dark silhouettes of the opposite wing.
    branches = field(W,H,13,3)
    horizon = (.47+.09*field(W,H,56,100)+.024*branches) * H
    contrast = np.clip(.5+(horizon-y)/71.,0.,1.)
    tint = (contrast*.4 + .47 - .145*y/H + cloud*.066 + vertical*.03 + grain*.023)[...,None]
    rgb = np.array([74.,98.,117.])*tint
    if alt:
        rgb *= np.array([.81,.86,.89])
        reveal = np.clip(1.-np.minimum(x,W-x)/48+vertical*.067,0,1)
        rgb = rgb + np.array([37.,31.,26.])*reveal[...,None]
    elif kind in [0,1,7]:
        screen = np.clip((H*(.32+variation*.135)-y)*.26,0,1)*(.73+.19*np.cos(y*.66))
        rgb = rgb + np.array([33.,25.,17.])*screen[...,None]
    emit = np.full_like(rgb,0.)
    shutters = np.mod(x+var*7,64)
    warmth = np.clip(1-y/H*.5+grain*.036 + vertical*.09,0,1)
    room = np.clip(.12+warmth*contrast*.38 + warmth*.31,0.,1.)
    room *= np.where((shutters<5) | (np.mod(y+16,110)<6),.32,1.)
    if alt or kind in [2,6]:
        emit = room[...,None]*np.array([255,176,89])
    def line(a,b,color,stroke=2):
        p,q = tuple(map(round,a)),tuple(map(round,b))
        cv.line(rgb,p,q,color,stroke,cv.LINE_AA)
        cv.line(emit,p,q,(0,0,0),stroke,cv.LINE_AA)
    def outline(x0,y0,x1,y1,color,w=3):
        line((x0,y0),(x1,y0),color,w)
        line((x1,y0),(x1,y1),color,w)
        line((x1,y1),(x0,y1),color,w)
        line((x0,y1),(x0,y0),color,w)
    ivory = (185,178,156)
    dark = (26,28,26)
    if kind==6:
        # Stained panels and rose medallions under a lead lattice.
        uv = np.mod(x/32+y/48,2)
        pigment = np.where(uv[...,None]>1,np.array([94,63,66]),np.array([40,80,130]))
        rgb = rgb*.45+pigment*.58
        emit = pigment*1.26
        for i in [81,192,303]:
            for image in [rgb,emit]:
                cv.circle(image,(128,i),48,(131,68,42),-1)
                cv.circle(image,(128,i),44,(203,154,70),4)
                for a in np.arange(6)*math.pi/3:
                    cv.circle(image,(round(128+24*math.sin(a)),round(i+24*math.cos(a))),15,(66,106,135),-1)
                cv.circle(image,(128,i),15,(201,153,82),-1)
    if kind in [1,2,6]:
        for j in range(-12,20):
            line((32*j,0),(32*j+256,H),(35,38,36),1)
            line((32*j,0),(32*j-256,H),(33,35,33),1)
    if kind in [0,7]:
        mullion = ivory if kind==0 else (97,84,62)
        for j in range(1,3):
            line((W*j/3,0),(W*j/3,H),mullion,4)
        for j in range(1,5):
            line((0,H*j/5),(W,H*j/5),mullion,4)
        line((0,H*.6),(W,H*.6),mullion,10)
    if kind in [1,3,7]:
        for i in [W//2]:
            line((i+4,0),(i+4,H),dark,19)
            line((i,0),(i,H),(155,146,126),14)
        line((0,118),(W,118),dark,21)
        line((0,115),(W,115),ivory,15)
    if kind==4:
        rgb = (np.array([55,41,29])+vertical[...,None]*6+grain[...,None]*3)
        emit *= 0
        for j in range(0,W,16):line((j,0),(j,H),(35,24,16),2)
        for i in [0,W//2]:
            outline(i+8,9,i+119,H-9,(77,50,27),10)
            for j in [83,196,306]:
                line((i,j),(i+111,j),(28,30,30),9)
            cv.circle(rgb,(i+96,219),8,(185,145,70),-1)
    if kind==5:
        rgb *= .19
        emit *= 0
        for j in range(0,H,19):
            line((0,j),(W,j),(77,68,56),9)
            line((0,j+4),(W,j+4),(40,38,32),3)
    inset = np.minimum(np.minimum(x,W-1-x),np.minimum(y,H-1-y))
    shade = np.clip(inset/22,.3,1.)[...,None]
    rgb *= shade
    emit *= shade
    outline(5,5,W-6,H-6,dark,11)
    outline(13,13,W-14,H-14,ivory if kind==0 else (72,68,58),6)
    return rgb,emit


def windows():
    images = np.empty((H*4,W*4,3))
    emissive = np.empty_like(images)
    for i in range(16):
        j,k = divmod(i,4)
        a,b = pane(i%8,i%3,i//8)
        images[j*H:(j+1)*H,k*W:(k+1)*W] = a
        emissive[j*H:(j+1)*H,k*W:(k+1)*W] = b
    write('windows',images,92)
    write('windows-light',emissive,90)


if __name__=='__main__':
    surface('fieldstone',1024)
    surface('slate',768)
    surface('brick',768)
    copper()
    windows()
    ashlar()
