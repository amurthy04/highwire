#!/usr/bin/env python3
"""Pack tileable surface wear from licensed material scans.

R is light/dark aggregate and discolouration. G is softened vertical runoff.
B contains rough pits, cracks and oxidised patches on painted surfaces.
"""
from __future__ import annotations
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from sources import CACHE,OUT,SOURCES

N=1024
RNG=np.random.default_rng(181985)
Y,X=np.meshgrid(np.arange(N,dtype='f'),np.arange(N,dtype='f'),indexing='ij')

def zscore(data):
    return (data-data.mean())/max(.00001,data.std())

def grey(name):
    rgb=np.asarray(Image.open(CACHE/(SOURCES[name]+'.jpg')).convert('RGB').resize((N,N)),dtype='f')
    return zscore(rgb@np.array([.35,.52,.13],'f'))

def smooth(image,radius):
    return gaussian_filter(image,radius,mode='wrap')

def noise(height,width):
    knots=RNG.normal(size=(height,width)).astype('f')
    return zscore(map_coordinates(knots,(Y*(height/N),X*(width/N)),mode='grid-wrap'))

def runoff():
    streaks=noise(3,95)*.44+noise(5,280)*.28+noise(6,810)*.21+noise(8,70)*.18+noise(2,14)*.37
    wet=noise(9,23)*.17+noise(11,40)*.18+noise(4,6)*.58
    return zscore(streaks*(.93+.42*wet)+wet*.45)

def main():
    rough=grey('cement2')
    worn=grey('cement')
    stains=grey('stains')
    moss=grey('moss')
    oxide=grey('oxide')
    cracks=grey('cracks')
    paint=grey('metal')
    tar=grey('tar')
    large=zscore(smooth(oxide,4)*.56+smooth(stains,3.3)*.49+smooth(moss,8)*.44
                 +smooth(paint,10)*.29+smooth(worn,5)*.28+noise(9,7)*.18+noise(16,13)*.16)
    cloud=zscore(large*.86+rough*.37+paint*.24+worn*.38)
    crack=zscore(tar*.25+paint*.16+rough*.32+np.minimum(0.,cracks+.61)*.88
                 +np.minimum(0.,smooth(tar,1.8)+.21)*1.52)
    run=zscore(runoff()+.29*smooth(stains,(12,1.2))+.14*smooth(moss,(19,1.5)))
    # A compressed texture is sufficient because these masks get read at
    # several different scales and are combined after sampling.
    rgb=np.uint8(np.clip(np.stack([cloud*40+134,run*41+120,crack*44+132],axis=-1),0,255))
    Image.fromarray(rgb).save(OUT/'wear.webp',quality=89,method=5)
    preview=Image.new('L',(3*320,320))
    for i in range(3):
        preview.paste(Image.fromarray(rgb[:,:,i]).resize((320,320)),(320*i,0))
    preview.save(CACHE.parent/'wear-preview.png')

if __name__=='__main__':
    main()
