#!/usr/bin/env python3
"""Highwire modular masonry, glazing, roofs and architectural hardware.

Builds one mip-safe material atlas and one relief atlas. A cell is one full
storey/bay for facades. Coordinates here are thousandths of a bay, origin
at the upper left. Physical displacement is modelled in millimetres.
"""
from __future__ import annotations

from functools import lru_cache
from math import cos, sin, tau
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter

from sources import OUT, CACHE, SOURCES

import os
ultra = os.environ.get('HW_ARCH') == 'fine'
CELL = 576 if ultra else 384
BORDER = CELL // 24
N = CELL - 2*BORDER
rng = np.random.default_rng(51877)
X, Y = np.meshgrid(np.linspace(0, 1000, N, endpoint=False),
                   np.linspace(0, 1000, N, endpoint=False))
X = X.astype('f')
Y = Y.astype('f')


def tx(key, color, repeat=1, contrast=1., chroma=.3):
    return (key, color, repeat, contrast, chroma)


def rgb(color):
    return np.array([(color >> 16) & 255, (color >> 8) & 255, color & 255], 'f')


@lru_cache(maxsize=60)
def surface(key, color, repeat, contrast, chroma):
    ob = Image.open(CACHE / (SOURCES[key]+'.jpg')).convert('RGB')
    n = N//repeat
    ob = ob.resize((n, n), Image.Resampling.LANCZOS)
    pix = np.asarray(ob, dtype='f')
    pix = pix - np.mean(pix, axis=(0, 1), keepdims=True)
    lightness = np.mean(pix, axis=-1, keepdims=True)
    adjust = lightness * (1 - chroma) + pix * chroma
    tex = np.tile(rgb(color) + adjust*contrast, (repeat, repeat, 1))
    return tex


def color_of(spec):
    return surface(*spec) if isinstance(spec, tuple) else rgb(spec)


def integer(x):
    return max(0, min(N, round(x*N*.001)))


def combine(col, ao):
    return np.uint8(np.clip(col * ao[:, :, None], 0, 255))


def dirty(sigma_x, sigma_y):
    f = gaussian_filter(rng.standard_normal((N, N), dtype='f'),
                        (sigma_y, sigma_x), mode='wrap')
    return f / max(0.0001, np.std(f))


class Bay:
    def __init__(self, bg, z=158):
        self.tex = np.zeros((N, N, 3), 'f')
        self.tex[:] = color_of(bg)
        self.h = np.full((N,N), z, 'f')
        self.a = np.zeros((N,N), np.uint8)

    def rect(self, x, y, right, bottom, col, z, glass=False):
        sel = np.s_[integer(y):integer(bottom), integer(x):integer(right)]
        mat = color_of(col)
        self.tex[sel] = mat[sel] if mat.ndim > 1 else mat
        self.h[sel] = z
        self.a[sel] = 255 if glass else 0

    def mask(self, mask, col, z, glass=False):
        mat = color_of(col)
        self.tex[mask] = mat[mask] if mat.ndim > 1 else mat
        self.h[mask] = z
        self.a[mask] = 255 if glass else 0

    def circle(self, x, y, r, col, z):
        self.mask((X-x)**2 + (Y-y)**2 < r*r, col, z)

    def frame(self, x, y, right, bottom, thickness, col, z):
        self.rect(x, y, right, y+thickness, col, z)
        self.rect(x, bottom-thickness, right, bottom, col, z)
        self.rect(x, y+thickness, x+thickness, bottom-thickness, col, z)
        self.rect(right-thickness, y+thickness, right, bottom-thickness, col, z)

    def text(self, text, x, y, max_width, size, col, z, serif=False):
        face = 'DejaVuSerif-Bold.ttf' if serif else 'DejaVuSans-Bold.ttf'
        bitmap = Image.new('L', (N*3, N))
        size = int(size * N * .001)
        dim = int(max_width * N * .001)
        draw = ImageDraw.Draw(bitmap)
        local = CACHE.parent / 'fonts' / face
        font = ImageFont.truetype(str(local) if local.exists() else '/usr/share/fonts/truetype/dejavu/' + face, size)
        draw.text((0, 0), text, font=font, fill=255, anchor='lt')
        bitmap = bitmap.crop(bitmap.getbbox())
        if bitmap.width > dim:
            bitmap = bitmap.resize((dim, bitmap.height), Image.Resampling.LANCZOS)
        out = Image.new('L', (N, N))
        out.paste(bitmap, (round(integer(x)-bitmap.width/2), round(integer(y)-bitmap.height/2)))
        a = np.asarray(out, dtype='f')[:, :, None] / 255
        self.tex = self.tex * (1-a) + rgb(col) * a
        self.h = self.h * (1-a[..., 0]) + a[..., 0]*z

    def glass(self, x, y, right, bottom, tx=0xacc6ce, z=55):
        self.rect(x, y, right, bottom, tx, z, True)

    def sash(self, x, y, right, bottom, cols=1, rows=2, frame=0x392f2b,
             tint=0xb1bfc7, t=18, bar=10, insert=0x69655c):
        r = self.rect
        r(x-7, y-7, right+7, bottom+7, 0x211f1b, 106)
        r(x, y, right, bottom, insert, 120)
        r(x+5, y+5, right-5, bottom-5, frame, 125)
        self.glass(x+t, y+t, right-t, bottom-t, tint)
        for i in range(1, cols):
            u = x + (right-x)*i/cols
            r(u-bar/2, y+t, u+bar/2, bottom-t, frame, 94)
        for i in range(1, rows):
            v = y + (bottom-y)*i/rows
            r(x+t, v-bar/2, right-t, v+bar/2, frame, 92)

    def stone_course(self, y, height, color, z=200):
        r = self.rect
        for offset in (0, -1000):
            r(offset, y, offset+1000, y+height, color, z)
        r(0, y, 1000, y+4, 0xa29887, z+10)
        r(0, y+height*.82, 1000, y+height*.82+4, 0x827464, z-35)

    def lintel(self, x, right, y, col):
        r = self.rect
        r(x-16, y-44, right+16, y+4, col, 195)
        r(x-25, y-53, right+25, y-43, col, 217)
        r(x-31, y-58, right+31, y-52, col, 232)
        self.mask((abs(X-(x+right)/2) < 37 - (Y-y)*.18) & (Y<y+10) & (Y>y-63), col, 220)

    def sill(self, x, right, y, col):
        r = self.rect
        r(x-23, y, right+23, y+35, col, 210)
        r(x-27, y, right+27, y+10, col, 237)
        for t in (x+8, right-8):
            r(t-20, y+35, t+20, y+60, col, 205)
            r(t-16, y+60, t+16, y+78, col, 178)

    def arch(self, x, right, apex, bottom, col, depth=150, tint=0xbec7c8):
        mid = (x+right)/2
        radius = (right-x)/2
        centre = apex + depth
        ax, ay = X-mid, (Y-centre)/depth
        def arch_mask(side, height):
            return ((ax/(radius+side))**2 + (np.minimum(ay, 0)/(1+height/depth))**2 <= 1) & (Y<bottom)
        self.mask(arch_mask(40, 40), col, 185)
        radial = np.arctan2(ay*radius, ax)
        self.mask((np.sin(14*radial)>.98) & (Y < centre) & arch_mask(40,40), 0x928676, 151)
        self.mask(arch_mask(9, 9), col, 205)
        self.mask(arch_mask(0, 0), 0x473a32, 133)
        self.mask(arch_mask(-17, -17), tint, 61, True)
        self.mask((abs(np.sin(4*radial))<.041) & (Y < centre) & arch_mask(0,0), 0x544841, 99)
        self.rect(x, centre-8, right, centre+11, 0x453a30, 132)
        self.rect(mid-9, centre, mid+9, bottom, 0x453a30, 132)
        self.rect(x, centre+(bottom-centre)*.48, right, centre+(bottom-centre)*.48+10, 0x58493d, 108)
        self.mask((abs(X-mid) < 31 - (Y-apex)*.18) & (Y<apex+9) & (Y>apex-53), col, 227)
        self.sill(x, right, bottom, col)

    def finish(self, index):
        # Cavity occlusion and atmospheric streaking. All filters wrap, as
        # adjacent windows sample the same bay at each horizontal seam.
        field = self.h
        rel = gaussian_filter(field, .84, mode='wrap')
        dx, dy = np.gradient(rel, axis=1), np.gradient(rel, axis=0)
        n = np.stack((-dx, dy, np.full_like(dx, 14.5 * 352 / N)), axis=-1)
        n = n / np.linalg.norm(n, axis=-1, keepdims=True)
        rough = gaussian_filter(np.mean(self.tex, -1), .52, mode='wrap')
        micro = np.stack((-np.gradient(rough, axis=1), np.gradient(rough, axis=0)), -1)
        n[:, :, :2] += np.clip(micro * .008, -.19, .19)
        n[:, :, :2] *= np.where(self.a[..., None] > 0, .2, .97)
        n[:, :, 2] = np.clip(rel / 251., 0, 1)
        n[:, :, :2] = n[:, :, :2]*.5 + .5
        relief = np.uint8(np.clip(n * 255, 0, 255))
        occlusion = np.ones_like(field)
        for radius, factor in ((2,.008), (8,.0045), (18,.0036), (38,.0019)):
            cavity = np.maximum(0., gaussian_filter(rel, radius, mode='wrap')-rel)
            occlusion *= np.maximum(.44, 1-cavity*factor)
        if ultra: occlusion = .63 + .37*occlusion
        occlusion = np.where(self.a>0, .5+.5*occlusion, occlusion)
        # Lightly uneven rain marks and soiling just underneath ledges.
        streak = -.028 * np.abs(dirty(1.2, 38)) + .013 * dirty(.22, 8)
        weather = np.clip(gaussian_filter(np.maximum(0, -dy), 15, mode='wrap')*.55, 0, 1)
        vertical = .035*dirty(12, 80) + .014*dirty(.55, .55) + streak*(.65+weather*2.)
        occlusion *= 1 + (vertical if index<40 else .025*dirty(8, 8))
        color = np.dstack((combine(self.tex, occlusion), 255-self.a//2))
        def pad(a):
            return Image.fromarray(np.pad(a, ((BORDER,BORDER),(BORDER,BORDER),(0,0)), mode='wrap'))
        return pad(color), pad(relief)


LIME = tx('cement', 0xd6c6ac, 1, .87)
STONE = tx('cement2', 0xb5aaa0, 2, .8)
PALE = tx('cement2', 0xe1d9c8, 2, .58)
RED = tx('brick', 0xa8654c, 2, .89, .8)
BROWN = tx('brown', 0x8d5946, 2, 1.08, .78)
IRON = tx('metal', 0x585351, 1, .36)
PINE = tx('siding', 0xd9dedf, 2, .58)
BRONZE = tx('metal', 0x987355, 1, .64)
MASONRY = tx('stone', 0xaa9985, 1, .92)
GLAZE = 0xacbfce


def stone_bay(i):
    col = [LIME,LIME,PALE,STONE,LIME,tx('slab',0xcbc1ae),PALE,LIME][i]
    b = Bay(col)
    r = b.rect
    if i < 4:
        # Faience panels and fluted piers. Unit widths 2.2-3.1 m.
        c = [0x75685a,0x524b47,0x727475,0x3c4141][i]
        metal = [0x86795f,0x716457,0x939696,0x766f63][i]
        w = [220,120,284,130][i]
        for off in (0,500,997):
            r(0,off-2,1000,off+3,0x968c7c,133)
        r(w-23,0,1023-w,1000,IRON,97)
        r(w-6,0,1006-w,1000,c,108)
        r(w,16,1000-w,304,metal,122)
        b.frame(w+19,36,981-w,288,9,c,100)
        count = [11,13,9,7][i]
        for j in range(count):
            u = w+40+(920-2*w)*j/(count-1)
            r(u-7, 54, u+7,270, c, 140)
            if i == 1:
                r(u-2, 76, u+3,247, 0xa99472,142)
        b.sash(w+3,314,997-w,972,[1,2,1,2][i],2,c,GLAZE,18,14,metal)
        r(w-27,300,1027-w,312,metal,151)
        r(w-20,971,1020-w,995,col,162)
        for j in range(1 + (i==0) + (i==2)):
            offset = (w-45)*j/3
            r(offset,0,w-35,1000,col,233-j*28)
            r(1035-w,0,1000-offset,1000,col,233-j*28)
        for j in (0,500):
            r(0,j,w-36,j+4,0x948a7d,170)
            r(1036-w,j,1000,j+4,0x948a7d,170)
        if i==3:
            b.stone_course(6, 118, col)
            b.stone_course(144, 70, col)
    elif i==4:
        b.arch(222,778,116,846,PALE,198)
        b.stone_course(946, 39, LIME, 185)
    elif i==5:
        b.sash(139,152,861,828,3,1,0x635348,0x8bafbb,25,13)
        b.frame(104,118,896,865,24,STONE,180)
        r(95,841,905,892,col,223)
    elif i==6:
        for x in (119,530):
            b.sash(x,173,x+352,828,2,3,0x7b6b5d,GLAZE,19,8)
            b.frame(x-24,138,x+376,860,21,col,202)
        b.lintel(112,888,142,LIME)
        r(60,77,940,95,LIME,241)
        b.sill(93,907,859,LIME)
    else:
        b.arch(96,457,164,857,PALE,149)
        b.arch(543,904,164,857,PALE,149)
        b.stone_course(20,37,col,216)
    return b


def brick_bay(i):
    col = [RED, BROWN, tx('white',0xd7bd92,2,.72), tx('brick2',0x7d4637,2,.88),
           tx('brick2',0x844e3e,2,.91), RED, tx('white',0xd4ceb9,2,.59), BROWN][i-8]
    b = Bay(col)
    r = b.rect
    if i in (8,10,11,15):
        x = {8:254, 10:235, 11:276, 15:173}[i]
        c = {8:0x4e392e,10:0xfcf0d3,11:0x2f2824,15:0xb1ada0}[i]
        b.sash(x,179,1000-x,816,2 if i in (10,15) else 1, 2,c,GLAZE,26,15)
        if i in (8,10):
            b.lintel(x,1000-x,175, LIME if i==8 else PALE)
            b.sill(x,1000-x,815, LIME if i==8 else PALE)
        else:
            r(x-32,126,1032-x,173,STONE,168)
            r(x-20,815,1020-x,850,LIME,194)
        if i==11:
            # Pipe with painted joint and mounting brackets.
            r(66,0,95,1000,0x3b3936,201)
            r(67,0,73,1000,0x64605d,212)
            for v in (193,788):
                r(52,v,110,v+18,0x595149,211)
        if i==15:
            r(173,529,827,546,0x9d9488,137)
            r(492,181,508,798,0xb5b1ab,135)
            r(174,549,482,800,IRON,125)
            for v in range(562,784,20):
                r(192,v,464,v+11,0x342e2b,114)
            for u in (202,456):
                for v in (558,790):
                    b.circle(u,v,5,0xbfbcb2,137)
    elif i == 9:
        b.arch(251,749,122,844,LIME,66)
        b.stone_course(950,34,col,179)
    elif i == 12:
        b.sash(98,149,902,881,5,4,0x2e2826,0x81999a,15,8)
        r(44,115,956,143,IRON,182)
        r(72,884,928,928,STONE,222)
        for u in (118,176,824,882):
            b.circle(u,130,8,0x756f66,204)
        r(0,0,75,1000,col,225)
        r(925,0,1000,1000,col,225)
    elif i == 13:
        for x in (112, 545):
            b.sash(x,218,x+343,801,1,2,0x563c2a,0x939aa6,18,15)
        b.lintel(105,895,205,tx('cement',0xae836d))
        b.sill(109,891,805,tx('cement',0xae836d))
    else:
        b.sash(99,196,901,869,3,2,0xb4ada4,0x809baa,21,16)
        r(83,872,917,901,0xc0b6a4,191)
        b.stone_course(40,70,PALE,211)
    return b


def curtain_bay(i):
    j = i-16
    frame = [0x344047,0x908d86,0x363631,0xacb3b2,0x202831,0x484548,0x776451,0x777f82][j]
    glass = [0x9ecfdf,0xcedeeb,0x92b0b0,0xc3d6dc,0x85aec4,0x81a2ac,0xc3b6a5,0x9db8c3][j]
    b = Bay(frame, 186)
    r = b.rect
    if j in (0,1,4,6):
        # Slim fins over glass and slightly darker laminated spandrels.
        t = [13,27,0,0,9,0,19][j]
        h = [204,311,0,0,112,0,370][j]
        b.glass(t,13,1000-t,h,0x577680 if j!=6 else 0x655246)
        b.glass(t,h+15,1000-t,987,glass,75)
        if j in (1,6):
            r(487,0,513,1000,frame,167)
            r(495,0,504,1000,0xd8d7d2 if j==1 else 0xaa8b60,190)
        if j==4:
            r(0,722,1000,733,frame,120)
        if j==0:
            r(0,0,7,1000,0x7f8990,208)
            r(992,0,1000,1000,0x566369,198)
    if j in (2,3,5,7):
        b.sash(-10,247,1010,982,2 if j!=3 else 3,1,frame,glass,16,14)
        r(0,0,1000,213, [STONE,LIME,IRON,PALE][(2,3,5,7).index(j)],190)
        if j==2:
            r(0,0,1000,187,0x423f3a,195)
            r(0,0,49,1000,frame,221)
            r(951,0,1000,1000,frame,221)
            r(0,615,1000,629,frame,121)
            for u in (142,341,639,838):
                r(u,22,u+20,159,0x393732,179)
        elif j==3:
            r(0,0,1000,86,PALE,234)
            r(0,179,1000,194,0x8e8376,173)
            for u in (80,920):
                b.circle(u,124,5,0x696256,171)
        elif j==5:
            r(0,0,1000,260,IRON,206)
            for v in range(9,258,25):
                r(0,v,1000,v+9,0x35363b,182)
            r(0,0,29,1000,frame,226)
            r(971,0,1000,1000,frame,226)
        else:
            r(0,0,1000,306,0xb0b4ab,201)
            r(0,0,83,1000,PALE,239)
            r(917,0,1000,1000,PALE,239)
            r(0,706,1000,728,frame,131)
            r(27,98,972,115,0x868e89,180)
    return b


def outlying_bay(i):
    col = [PINE, RED, MASONRY, tx('metal',0xb9bcbd,1,.67),
           BROWN, tx('cement',0xb8b5a6), STONE, RED][i-24]
    b = Bay(col)
    r = b.rect
    if i in (24, 25):
        shutter = 0x21383f if i==24 else 0x38362e
        for x in (82,728):
            r(x,190,x+190,780,shutter,190)
            for u in (216,500):
                b.frame(x+19,u,x+171,u+246,10,0x161f24,173)
                for v in range(230,460,19):
                    r(x+25,u+v-216,x+165,u+v-207,0x1a2224,187)
        b.frame(273,139,727,824,41,PALE,204)
        b.sash(308,185,692,795,2,4,0xf4ebdc,0xbfc9ce,23,7)
        r(308,477,692,495,0xd8cab5,141)
        b.sill(273,727,818,PALE)
    elif i==26:
        for u in (180,408,636):
            b.arch(u,u+184,162,800,PALE,90)
            for x in range(u+18,u+182,31):
                for y in range(271,768,62):
                    p = y + ((x//31)%2)*31
                    r(x-3,p-8,x+3,p+6,0x524b45,90)
            r(u+9,420,u+174,441,0xb8ac98,149)
        r(80,912,920,944,LIME,196)
        for x in (51,873):
            r(x,0,x+76,1000,MASONRY,227)
    elif i==27:
        for x in range(0,1000,50):
            r(x,0,x+17,1000,0x898e8b,138)
            r(x+2,0,x+7,1000,0x646966,131)
        for y in (85,913):
            for x in range(33,1000,100):
                b.circle(x,y,6,0x656663,165)
        b.sash(153,123,847,433,3,2,0x54595b,0x688390,17,9)
        r(135,434,865,463,0x878984,225)
    elif i==28:
        b.sash(78,180,922,676,6,3,0x625d58,0x88949a,14,9)
        r(65,676,935,710,STONE,200)
        r(0,95,1000,124,IRON,190)
    elif i==29:
        b.frame(88,133,912,1000,24,IRON,189)
        r(103,147,897,1000,0x85847d,115)
        for y in range(160,990,17):
            r(110,y,890,y+7,0x686863,109)
        r(109,941,891,967,0x938978,123)
        b.text('SERVICE',500,79,308,53,0x3b3530,163)
        for x in (46,938):
            r(x,535,x+16,1000,0xebac3e,195)
            for y in (573,687,801,915):
                r(x,y,x+16,y+42,0x272833,196)
    elif i==30:
        r(0,119,1000,676,0x181c1d,36)
        r(0,205,1000,213,0x4a4c43,64)
        r(0,300,1000,312,0x434540,70)
        r(266,159,322,168,0x9d9271,52)
        r(0,658,1000,712,PALE,204)
        r(0,916,1000,996,tx('cement',0x665f55),130)
        r(0,0,85,1000,STONE,214)
        r(915,0,1000,1000,STONE,214)
    return b


def storefront(i):
    b = Bay([STONE,IRON,LIME,PALE,IRON,tx('cement',0x807464),BROWN,PINE][i-32])
    r = b.rect
    brass = 0xc1a06e
    if i in (32, 33):
        accent = 0x79634b if i==32 else 0xb6bdc0
        b.sash(46,90,954,979,4,1,0x353638,0x94a3ad,23,15)
        r(58,331,942,348,accent,145)
        r(52,937,948,962,accent,144)
        for x in (453,536):
            r(x,523,x+10,772,brass,172)
            r(x-3,528,x+13,539,brass,187)
            r(x-3,758,x+13,769,brass,187)
        r(286,950,716,962,0x161819,103)
        r(260,355,740,375,accent,159)
        b.stone_course(28,54,IRON if i==33 else LIME,218)
    elif i in (34,35,36,37):
        title = ('C O F F E E','M A R K E T','B O O K S','BAKERY')[i-34]
        color = (0x273b37,0x283244,0x6f3324,0x43362f)[i-34]
        r(36,69,964,982,color,184)
        b.frame(48,77,952,277,6,brass,206)
        b.text(title,500,176,684,99,0xf1eadc,216,i!=35)
        b.sash(64,326,658,874,2,1,0x353636,0xacb4ae,17,17)
        b.sash(681,326,925,973,1,1,0x3c382f,0xb4bab2,19)
        r(706,566,718,795,brass,155)
        r(52,896,660,977,color,186)
        for x in (76,271,466):
            b.frame(x,905,x+172,960,7,0x28261f,152)
        r(47,312,953,325,0x463c30,160)
        r(42,283,958,299,color,231)
        r(715,495,885,541,0xf3e7cf,113)
        b.text('OPEN',798,519,132,33,color,126)
        r(78,812,641,839,0x706550,141)
        if i in (35,37):
            for j in range(14):
                x=90+38*j
                col = (0xd7a968,0x9c4c39,0x878043,0xaa7548)[j%4]
                h = 38+39*rng.random()
                r(x,812-h,x+33,812,col,104)
                r(x,822-h,x+33,830-h,0xe9d7af,106)
        if i==36:
            r(116,684,305,768,0xb99879,108)
            b.text('NOVELS',209,725,145,38,0x4c2c24,115,True)
    elif i==38:
        b.sash(86,195,558,833,2,2,0x392d24,GLAZE,21,9)
        b.lintel(83,559,193,LIME)
        b.sill(83,559,834,LIME)
        r(608,126,943,984,LIME,186)
        r(634,155,917,976,0x302927,103)
        r(653,292,898,980,0x3f4b48,121)
        b.sash(650,164,902,276,2,1,0x574a39,GLAZE,9,8)
        for x in (669,782):
            for y,h in ((309,324),(658,281)):
                b.frame(x,y,x+98,y+h,12,0x313c36,107)
                r(x+19,y+23,x+79,y+h-24,0x364740,127)
        b.circle(676,652,12,brass,154)
        r(934,447,974,586,0x545751,182)
        for y in (469,495,521,547):
            r(941,y,967,y+12,0xb7b19d,190)
        b.lintel(607,944,130,LIME)
    else:
        b.sash(116,225,456,782,2,4,0xf4ebdc,GLAZE,21,8)
        b.sill(115,456,786,PALE)
        r(533,143,901,978,PALE,177)
        r(572,174,862,988,0x522a25,132)
        for x in (590,726):
            b.sash(x,212,x+116,528,2,3,0x753729,GLAZE,9,6)
            b.frame(x,568,x+116,920,12,0x4a2921,111)
        b.circle(598,610,12,brass,166)
        r(476,105,949,136,PALE,228)
    return b


def roof(i):
    surface = [
        tx('tar',0x676963,2,.68), tx('cement',0xc1beba), tx('tar',0x89887e,2,.71),
        tx('cement',0x75746b), tx('shingles',0x525153), tx('roof',0x8f5445,2,.74,.9),
        tx('shingles',0x65625a), tx('metal',0x73827d,1,.6)
    ][i-40]
    b = Bay(surface)
    r = b.rect
    if i in (40,41,43):
        color = (0x494843,0x979894,0x565750,0x595651)[i-40]
        for x in range(0,1000,250):
            r(x,0,x+4,1000,color,143)
            r(x+4,0,x+8,1000,surface,174)
            if i==41:
                r(0,x,1000,x+4,color,144)
            else:
                y = 125 + (x*3)%780
                r(x,y,x+250,y+4,color,140)
        if i==43:
            for x,y in ((584,730),(107,87),(689,535)):
                r(x,y,x+135,y+101,tx('tar',0x605e59,2,.55),164)
                b.frame(x,y,x+135,y+101,5,color,174)
    if i==47:
        for x in range(0,1000,125):
            r(x,0,x+11,1000,0x526663,177)
            r(x,0,x+4,1000,0xaeaf9d,196)
        for v in range(0,1000,500):
            r(0,v,1000,v+7,0x515f5b,165)
    return b


def mechanical(i):
    col = [
        tx('metal',0xa3a6a3,1,.5), tx('metal',0x8d908c,1,.5),
        tx('siding',0x76513a,2,1.25), tx('cement',0xa29b8d),
        tx('metal',0x606769,1,.45), STONE, IRON, MASONRY
    ][i-48]
    b = Bay(col)
    r = b.rect
    if i==48:
        # Cooling fan, centre hub and wire grille.
        b.frame(6,6,994,994,13,0x797c76,151)
        for x in (55,945):
            for y in (55,945):
                b.circle(x,y,13,0x515452,175)
        b.circle(500,500,443,0x646b6c,201)
        b.circle(500,500,426,0x989d98,221)
        b.circle(500,500,410,0x212729,45)
        d = np.hypot(X-500,Y-500)
        rot = np.arctan2(Y-500,X-500)
        b.mask((np.sin(rot*7 + d*.007)>.18) & (d<385),0x43474a,83)
        for u in range(106,414,38):
            b.mask((d>u)&(d<u+7),0x7e8281,193)
        b.mask((np.sin(12*rot)>.969)&(d<416),0x969c97,195)
        b.circle(500,500,98,0x606865,179)
        b.circle(500,500,86,0x404648,158)
    elif i==49:
        b.frame(13,22,988,973,17,0x63645f,147)
        r(62,108,744,847,0x35393a,108)
        for v in range(120,836,37):
            r(65,v,741,v+13,0x6d7372,152)
        r(361,90,394,862,col,183)
        r(801,153,946,374,0xede0cd,175)
        b.text('DANGER',873,216,137,39,0x9d513c,179)
        for v in (263,280,296,327):
            r(813,v,938,v+5,0x494b49,180)
        for x in (40,961):
            for y in (65,939):
                b.circle(x,y,8,0x4e5454,166)
    elif i==50:
        b.tex = b.tex.transpose((1,0,2)).copy()
        for v in (94,463,826,965):
            r(0,v,1000,v+17,0x373636,189)
            r(0,v,1000,v+6,0x636263,203)
            r(424,v-12,495,v+29,0x413f3f,207)
            b.circle(447,v+8,10,0x706960,215)
    elif i==51:
        r(137,188,738,1000,0x4c4a49,86)
        r(167,214,711,1000,0x757572,106)
        r(230,314,654,593,0x4d4946,93)
        for y in range(318,595,29):
            r(236,y,649,y+12,0x696962,124)
        r(625,719,682,738,0x302e2c,134)
        r(853,0,906,1000,0x5f625f,190)
        r(866,0,879,1000,0x81827e,196)
        for y in (221,714):
            r(841,y,919,y+31,0x434447,210)
    elif i==52:
        for u in (0,500):
            b.frame(u+11,12,u+489,988,21,0x515657,177)
            b.glass(u+34,32,u+465,965,0x71939e)
            r(u+32,489,u+466,511,0x4f5556,176)
    elif i==53:
        b.stone_course(112,72,LIME)
        b.stone_course(716,107,LIME)
        r(0,235,1000,644,0x494b45,127)
        for x in range(0,1000,62):
            r(x,222,x+45,664,col,182)
    elif i==54:
        b.frame(33,17,967,982,19,0x272727,139)
        for u in range(109,901,75):
            r(u,123,u+35,891,0x2f3231,120)
            r(u,114,u+8,890,0x717670,169)
    return b


def finish_bay(i):
    col = [
        tx('cement',0xe6d9bf), tx('metal',0x45474b,1,.52), tx('cement',0xa6a39d),
        tx('metal',0xc8c8c3,1,.37), tx('metal',0xaf7958,1,.6), BROWN,
        tx('siding',0xe8e7dd,2,.57), tx('cement2',0xdec7a0,2,.73)
    ][i-56]
    b = Bay(col)
    if i==63:
        for u in (0,500):
            b.rect(u,0,u+8,1000,0x8b8374,136)
        for y in (0,250,500,750):
            b.rect(0,y,1000,y+7,0x867f77,142)
    return b



def averages(atlas):
    """Energy-preserving independent mips for subpixel masonry and glass."""
    colors = np.zeros((16, 8, 4), np.uint8)
    for i in range(64):
        x, y = i % 8, i // 8
        u, v = x * CELL + BORDER, y * CELL + BORDER
        data = np.asarray(atlas.crop((u, v, u + N, v + N)), dtype='f')
        linear = (data[..., :3] / 255) ** 2.2
        glass = np.clip((255 - data[..., 3]) / 127, 0, 1)
        for j, mask in enumerate([1-glass, glass]):
            average = (mask[..., None] * linear).sum((0, 1)) / max(.0001, mask.sum())
            colors[y+j*8, x, :3] = np.uint8(np.clip(average ** (1/2.2)*255, 0, 255))
            colors[y+j*8, x, 3] = 255 - int(127 * glass.mean())
    Image.fromarray(colors).save(OUT / 'means.png')


def main():
    atlas = Image.new('RGBA',(8*CELL,8*CELL))
    relief = Image.new('RGB',(8*CELL,8*CELL))
    sheet = Image.new('RGB',(8*172,8*193))
    for i in range(64):
        bay = [stone_bay, brick_bay, curtain_bay, outlying_bay, storefront, roof,
               mechanical, finish_bay][i//8](i)
        color, normal = bay.finish(i)
        if ultra: print(i, flush=True)
        x, y = i%8, i//8
        atlas.paste(color,(x*CELL,y*CELL))
        relief.paste(normal,(x*CELL,y*CELL))
        view = color.convert('RGB').crop((BORDER,BORDER,CELL-BORDER,CELL-BORDER))
        sheet.paste(view.resize((172,172)),(x*172,y*193))
        ImageDraw.Draw(sheet).text((x*172+4,y*193+174),f'{i:02}')
    sheet.save(CACHE.parent / 'facades.jpg',quality=95)
    # Alpha is inverse half-opacity, so no data can be lost due to WebP
    # transparent pixel optimisations or browser-side pre-multiplication.
    if ultra:
        dst=CACHE.parent/'precision'
        dst.mkdir(exist_ok=True)
        relief.save(dst/'relief.png')
        (dst/'height.bin').write_bytes(relief.getchannel('B').tobytes())
        atlas.save(OUT / 'masonry.webp', quality=95, method=5, exact=True)
        return
    averages(atlas)
    atlas.save(OUT / 'facades.webp', quality=92, method=5, exact=True)
    atlas.resize((1536,1536),Image.Resampling.LANCZOS).save(OUT / 'facades-low.webp',
                quality=88, method=5, exact=True)
    relief.resize((2048,2048),Image.Resampling.LANCZOS).save(OUT / 'relief.webp',
                 quality=91,method=5)


if __name__ == '__main__':
    main()
