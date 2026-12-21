"""Fetch only the CC0 field recordings used to build the game's audio banks.
Freesound provides shareable MP3s. The host game never contacts any of these
services at runtime. The .7z files contain audio, decoded with libarchive.
"""
from __future__ import annotations
from pathlib import Path
from urllib.request import urlopen
from urllib.parse import quote
import ctypes as c
from ctypes.util import find_library
from zipfile import ZipFile
import hashlib
import time

ROOT=Path(__file__).parent.resolve()
CACHE=ROOT.parents[1]/'work/audio-cache'
CACHE.mkdir(parents=True,exist_ok=True)
STREET={
    '759088':('eyesplice','1985646','New York City W 41 St. at 8th Ave'),
    '424404':('G_M_D_THREE','7005313','Canal Street New York'),
    '451082':('kyles','612689','Traffic medium light slick haze wet close tires NY MS'),
    '393665':('chripei','1617412','Siren blips'),
    '212197':('blaukreuz','623488','120308 Manhattan 59th'),
    '260192':('SpliceSound','1480854','Myrtle-Broadway exterior with elevated trains'),
}
ARCHIVE={
    'fantozzis-footsteps-grasssand-stone':('Fantozzi',['Fantozzi-footsteps.7z']),
    'air-whoosh':('pyranostudios',['whoosh2_0.wav']),
    'rain-long-thunder':('WuxiaScrub',['rain-thunder.ogg']),
    'park-ambiences':('Thimras',['park_ambience_birds.wav','park_ambience_wind.wav']),
    'water-waves':('transitking',['wave_01_cc0-11505__transitking__wavesound.flac','wave_02_cc0-11505__transitking__wavesound.flac']),
    '37-hitspunches':('Independent.nu',['independent_nu_ljudbank-hits_and_punches.7z']),
    'footsteps-leather-cloth-armor':('HaelDB',['footsteps.zip']),
    'small-metal-clasp-open-close-switching':('sinny',['small_metal_clasp.mp3']),
    'electricity-sound-effects-0':('BMacZero',['continuousspark.wav','spark.wav']),
    'camera':('themightyglider',['photo.ogg']),
    'crowd-shoutingspeaking-ambience':('StarNinjas',['crowd_shouting_0.ogg']),
    'metal-interactions':('qubodup',['metal_interactions.7z']),
    'swishes-sound-pack':('artisticdude',['swishes.zip']),
    '6-short-water-splashes':('ezwa',['ezwa-water_splash.7z']),
}

def extract(path:Path):
    folder=path.parent/path.stem
    folder.mkdir(exist_ok=True)
    def save(name,data):
        stem=Path(name).name
        if not stem.startswith('.') and Path(stem).suffix.lower() in {'.wav','.ogg','.flac','.mp3'}:
            (folder/stem).write_bytes(data)
    if path.suffix=='.zip':
        with ZipFile(path) as bundle:
            for info in bundle.infolist():
                if info.file_size<8_000_000:save(info.filename,bundle.read(info))
        return
    lib=c.CDLL(find_library('archive'))
    ptr=c.c_void_p
    def call(name,result,*args):
        f=getattr(lib,name)
        f.argtypes=args
        f.restype=result
        return f
    handle=call('archive_read_new',ptr)()
    call('archive_read_support_filter_all',c.c_int,ptr)(handle)
    call('archive_read_support_format_7zip',c.c_int,ptr)(handle)
    opener=call('archive_read_open_filename',c.c_int,ptr,c.c_char_p,c.c_size_t)
    header=call('archive_read_next_header',c.c_int,ptr,c.POINTER(ptr))
    filename=call('archive_entry_pathname',c.c_char_p,ptr)
    size=call('archive_entry_size',c.c_longlong,ptr)
    read=call('archive_read_data',c.c_ssize_t,ptr,ptr,c.c_size_t)
    if opener(handle,bytes(path),16384):raise ValueError(path)
    item=ptr()
    try:
        while header(handle,c.byref(item))==0:
            name=filename(item)
            n=size(item)
            if not name or n<=0 or n>8_000_000:continue
            buf=c.create_string_buffer(n)
            if read(handle,buf,n)==n:save(name.decode('utf8','replace'),buf.raw)
    finally:
        call('archive_read_free',c.c_int,ptr)(handle)

def collect():
    queue=[]
    for sound,(_,user,_) in STREET.items():
        url=f'https://cdn.freesound.org/previews/{int(sound)//1000}/{sound}_{user}-hq.mp3'
        queue.append((CACHE/(sound+'.mp3'),url))
    for _,filenames in ARCHIVE.values():
        for name in filenames:
            queue.append((CACHE/name,'https://opengameart.org/sites/default/files/'+quote(name)))
    checks={name:checksum for checksum,name in (line.split('  ',1) for line in (ROOT/'recordings.sha256').read_text().splitlines())}
    next_request=0
    errors=[]
    for dest,url in queue:
        if not dest.exists():
            if next_request>time.monotonic():time.sleep(next_request-time.monotonic())
            next_request=time.monotonic()+10.2
            try:
                data=urlopen(url,timeout=50).read()
                if len(data)<250 or data[:5].lower()==b'<html':raise ValueError('Unexpected response')
                if hashlib.sha256(data).hexdigest()!=checks[dest.name]:raise ValueError('Source checksum mismatch')
                dest.write_bytes(data)
                print(dest.name,len(data),flush=True)
            except Exception as err:
                print(url,err,flush=True)
                errors.append(dest.name)
                continue
        if hashlib.sha256(dest.read_bytes()).hexdigest()!=checks[dest.name]:raise ValueError('Cached checksum mismatch '+dest.name)
        if dest.suffix in ('.7z','.zip'):extract(dest)
    if errors:raise RuntimeError('Missing files '+', '.join(errors))

if __name__=='__main__':collect()
