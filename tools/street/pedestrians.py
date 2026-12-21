"""Build a small skinned commuter library. All characters are clothed adults.

Python dependencies: NumPy, SciPy and fast-simplification 0.1.13. MakeHuman's
CC0 hm08 clothing scaffold, head, hand and rig data are sourced via rig_source.
The game receives only the fitted, clothed and level-of-detail meshes.
"""
from pathlib import Path
from hashlib import sha256
from urllib.request import urlopen
import struct, gzip, io, sys, json
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / 'work/street/people'
OUT = ROOT / 'public/street'
sys.path[:0]=[str(ROOT/'tools/hero'),str(ROOT/'work/street/py')]
import rig_source as rig
import fast_simplification as decimator

EXTRA = {
    'asian-female-young':'095fe79694fa19e1fe98d93009ec116199bd524e081c640351a10eccf2cca1eb',
    'caucasian-female-young':'118379f6e8ba9266247fdb8788a20e1df40a239f97ced0b9905bcbcc74f6e820',
    'african-female-young':'92d61eeb3c164b421fd5a7c3537ee45e7e1a51de4d49bf312e19c3df2be1d8fc',
    'universal-female-young-averagemuscle-maxweight':'3648e7f9b34d947726161b563b90ba92b29860bac4c4f82aea3cec37bad2bb4e',
    'universal-male-young-averagemuscle-maxweight':'3e77ff5a07a9b870db5226507e1cf8a295f0e09c109fb72142770f5f50427b5e',
    'caucasian-male-old':'b0d2b1d58cba0358af59833740e70229265f7da1c20a11240f4123b7192cfd6d',
    'african-male-old':'59ec94956b3525dbb30238d1239b2bce52adc3bfae091f12cd85d2570aa1933c',
    'asian-male-old':'36dc5a3a135ded33885e814806b0e3668ca5bf44bddcebdee48ae75ae68bc3d3',
}
N_BONES=16
SKIN,HAIR,SHOE,PANT,COAT,TOP,WHITE,ACC,PHONE=range(9)
BONES = ['spine05','spine03','neck01','head',
         'upperleg01.R','lowerleg01.R','foot.R','upperleg01.L','lowerleg01.L','foot.L',
         'upperarm01.R','lowerarm01.R','wrist.R','upperarm01.L','lowerarm01.L','wrist.L']
# Adult presets. Sex, source proportions, ageing, build, jacket volume, style.
STYLES = [
    ('male',(.53,.13,.34),0,.08,.023,0),
    ('female',(.14,.53,.33),0,.08,.035,1),
    ('male',(.13,.13,.74),.58,.46,.025,2),
    ('female',(.65,.19,.16),0,.28,.021,3),
]


def source(name):
    path = (WORK if name in EXTRA else rig.CACHE) / (name+'.target')
    if name in EXTRA and (not path.exists() or sha256(path.read_bytes()).hexdigest()!=EXTRA[name]):
        blob = urlopen(f'{rig.UPSTREAM}/{rig.REV}/makehuman/data/{rig.MACRO}{name}.target',timeout=35).read()
        if sha256(blob).hexdigest()!=EXTRA[name]:
            raise ValueError('Invalid data for '+name)
        path.write_bytes(blob)
    return np.loadtxt(path)


def unit(v):
    return v/np.maximum(1e-12,np.linalg.norm(v,axis=-1,keepdims=True))


def rotate(src,dst):
    u,v=unit(src),unit(dst)
    x,y,z=np.cross(u,v)
    c=np.array([[0,-z,y],[z,0,-x],[-y,x,0]])
    return np.eye(3)+c+c@c/(1+np.dot(u,v))


def frame(x,y):
    x=unit(x)
    z=unit(np.cross(x,y))
    return np.stack([x,np.cross(z,x),z],axis=1)


def unit_weight(b):
    v=np.zeros(N_BONES)
    v[b]=1
    return v


def smooth(a,b,x):
    t=np.clip((x-a)/(b-a),0,1)
    return t*t*(3.-2.*t)


def norm(p,f):
    a,b,c=p[f].transpose(1,0,2)
    n=np.zeros_like(p)
    fn=unit(np.cross(b-a,c-a))
    for j in range(3):
        np.add.at(n,f[:,j],fn)
    return unit(n)


def adjacency(p,f):
    a,b=f.ravel(),np.roll(f,1,axis=1).ravel()
    z=np.zeros_like(p)
    count=np.zeros(len(p))
    for x,y in [(a,b),(b,a)]:
        np.add.at(z,x,p[y])
        np.add.at(count,x,1)
    return z/np.maximum(1,count[:,None])


def refine_shoulders(p,f,w):
    """Round long coat edges with curved midpoints at conversation distance.

    Split both neighbours of a marked edge, including the transition to the
    unrefined lower body. A shared midpoint also shares bone influences.
    """
    pairs=np.stack((f.ravel(),np.roll(f,-1,axis=1).ravel()),axis=1)
    edges,inverse=np.unique(np.sort(pairs,axis=1),axis=0,return_inverse=True)
    a,b=edges.T
    normals=norm(p,f)
    center=(p[a]+p[b])*.5
    span=np.linalg.norm(p[a]-p[b],axis=1)
    bend=(normals[a]*normals[b]).sum(1)
    region=(center[:,1]>1.225)|((center[:,1]>.944)&(abs(center[:,0])>.174))
    refine=region&((span>.033)|((bend<.73)&(span>.020)))
    splits=np.full(len(edges),-1)
    splits[refine]=len(p)+np.arange(refine.sum())
    a,b=edges[refine].T
    direction=p[b]-p[a]
    def projection(ids):
        n=normals[ids]
        return n*(n*direction).sum(1)[:,None]
    lift=.125*(projection(b)-projection(a))
    midpoint=center[refine]+np.clip(lift,-.0025,.0025)
    positions=np.concatenate((p,midpoint))
    weights=np.concatenate((w,(w[a]+w[b])*.5))
    triangles=[]
    for tri,split in zip(f,splits[inverse].reshape(f.shape)):
        mask=split>=0
        count=mask.sum()
        if count==0:
            triangles.append(tri)
        elif count==3:
            x,y,z=tri
            u,v,r=split
            triangles.extend(((x,u,r),(y,v,u),(z,r,v),(u,v,r)))
        else:
            j=int(mask.argmax()) if count==1 else (int(mask.argmin())+2)%3
            x,y,z=tri[j],tri[(j+1)%3],tri[(j+2)%3]
            u,r=split[j],split[(j+2)%3]
            if count==1: triangles.extend(((x,u,z),(u,y,z)))
            else: triangles.extend(((x,u,r),(u,y,z),(u,z,r)))
    faces=np.asarray(triangles,dtype=np.int32)
    assert len(faces)<=len(f)+2*len(midpoint)
    # Distribute the deltoid's rotation over connected rows of cloth. The
    # weights on the original underarm cut are too abrupt when waving and
    # opening the shoulders. Do not bleed across the gap from arm to chest.
    x,y=np.abs(positions[:,0]),positions[:,1]
    shoulder=smooth(.092,.151,x)*(1.-smooth(.221,.28,x))*smooth(1.226,1.35,y)*(1.-smooth(1.5,1.56,y))
    # Keep the entire jacket on the spine. Otherwise the exported two
    # influences switch from neck to upper arm across a single triangle at
    # the clavicle, lifting a pointed flap when a hand reaches for a photo.
    weights[:,1]+=weights[:,2]+weights[:,3]
    weights[:,2:4]=0
    for _ in range(4):
        weights+=.63*shoulder[:,None]*(adjacency(weights,faces)-weights)
    # Relax the bunched fabric under the arm while retaining the creases
    # at the elbow and on the shoulder cap.
    seam=shoulder*smooth(.13,.163,x)*(1.-smooth(.171,.199,x))*(1.-smooth(1.39,1.449,y))
    for _ in range(3):
        positions+=.35*seam[:,None]*(adjacency(positions,faces)-positions)
    return positions,faces,weights


class Template:
    def __init__(self):
        rig.CACHE.mkdir(parents=True,exist_ok=True)
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(rig.fetch,rig.MANIFEST.items()))
        verts=[]
        self.vertex_uv={}
        uv=[]
        groups={n:[] for n in ('body','helper-tights','helper-r-eye','helper-l-eye')}
        group=''
        for line in (rig.CACHE/'base.obj').read_text().splitlines():
            row=line.split()
            if not row: continue
            if row[0]=='v': verts.append([float(k) for k in row[1:4]])
            if row[0]=='g': group=row[1]
            if row[0]=='vt': uv.append([float(v) for v in row[1:3]])
            if row[0]=='f' and group in groups:
                ids=[int(k.split('/')[0])-1 for k in row[1:]]
                tex=[int(k.split('/')[1])-1 for k in row[1:]]
                for i in range(1,len(ids)-1):
                    triangle=(ids[0],ids[i],ids[i+1])
                    groups[group].append(triangle)
                    if group=='body': self.vertex_uv[triangle]=[tex[0],tex[i],tex[i+1]]
        self.uv=np.asarray(uv)
        self.groups={k:np.asarray(v) for k,v in groups.items()}
        self.p=np.asarray(verts)
        self.w=np.zeros((len(self.p),N_BONES))
        self.finger=np.zeros((len(self.p),5))
        weights=json.load((rig.CACHE/'default_weights.mhw').open())['weights']
        self.skel=json.load((rig.CACHE/'default.mhskel').open())
        self.scale_weights(weights)

    def scale_weights(self,weights):
        for k,entries in weights.items():
            if not entries: continue
            side=3 if k.endswith('.L') else 0
            if k.startswith('upperleg'): b=4+side
            elif k.startswith('lowerleg'): b=5+side
            elif k.startswith(('foot','toe')): b=6+side
            elif k.startswith('upperarm'): b=10+side
            elif k.startswith('lowerarm'): b=11+side
            elif k.startswith(('wrist','metacarpal','finger')): b=12+side
            elif k.startswith(('neck01','neck02')): b=2
            elif k.startswith(('pelvis','root','spine04','spine05')): b=0
            elif k.startswith(('spine','breast','shoulder','clavicle')): b=1
            else: b=3
            idx,v=np.asarray(entries).T
            self.w[idx.astype(int),b]+=v
            if k.startswith('finger'):
                digit=int(k[6])-1
                self.finger[idx.astype(int),digit]+=v
        self.w/=np.maximum(1e-9,self.w.sum(1,keepdims=True))

    def clothes(self,sex,ancestry,age,build,volume,style):
        p=self.p.copy()
        def morph(weight,name):
            if not weight:return
            d=source(name)
            p[d[:,0].astype(int)]+=weight*d[:,1:4]
        for f,amount in zip(('african','asian','caucasian'),ancestry):
            morph(amount*(1-age),f'{f}-{sex}-young')
            morph(amount*age,f'{f}-{sex}-old')
        morph(build,'universal-'+sex+'-young-averagemuscle-maxweight')
        body,shell=self.groups['body'],self.groups['helper-tights']
        p[:,1]-=p[shell,1].min()
        p*=1.787/p[body,1].max()
        p[:,[0,2]]*=-1
        p[:,1]+=.013
        joints={k:p[v].mean(0) for k,v in self.skel['joints'].items()}
        pivots={k:joints[bone['head']] for k,bone in self.skel['bones'].items()}
        offset=np.array([0,0,pivots['foot.R'][2]])
        p-=offset
        pivots={k:v-offset for k,v in pivots.items()}

        # Tailor the outer shell to a loose autumn coat and straight-leg trousers.
        verts=np.unique(shell)
        q=p[verts]
        x,y,z=q.T
        x=np.abs(x)
        shoulder=pivots['upperarm01.R'][1]
        waist=pivots['spine05'][1]
        leg=smooth(waist+.10,waist-.08,y)
        sleeve=smooth(.14,.27,x)*smooth(.75,1.06,y)
        radius=np.interp(y,[0,.08,.13,.19,.34,.51,.67,.9,waist,waist+.28,shoulder,1.6],
                               [.009,.013,.016,.021,.013,.018,.017,.013,.016,volume,.018,.009])
        radius=radius*(1-sleeve)+sleeve*(volume*.69)
        radius+=.008*np.exp(-((y-waist)/.028)**2)
        radius+=.003*np.sin(y*144+x*43+z*8)*(np.exp(-((y-.19)/.07)**2)+np.exp(-((y-.53)/.08)**2))
        radius+=.0027*np.sin(y*73-z*9)*np.exp(-((y-waist-.1)/.12)**2)
        p[verts]+=norm(p,shell)[verts]*radius[:,None]
        for _ in range(3):
            d=adjacency(p,shell)[verts]-p[verts]
            p[verts]+=d*.28
        p[verts,1]=np.maximum(p[verts,1],.007)
        p[verts,1]-=.011*smooth(.050,.012,p[verts,1])
        collar = smooth(1.51,1.62,p[verts,1])
        p[verts,0]*=(1.-collar*.28)
        p[verts,2]*=(1.-collar*.30)
        p[verts,1]-=.018*collar
        torso=(np.abs(p[verts,0])<.22)&(p[verts,1]>waist-.035)&(p[verts,1]<shoulder)
        # The jacket drapes from the chest rather than following the waist.
        u=p[verts[torso]]
        fb=np.abs(u[:,2]+.015)
        u[:,2]+=np.sign(u[:,2]+.015)*smooth(.01,.095,fb)*(.022+volume)*np.exp(-((u[:,1]-waist-.075)/.16)**2)
        p[verts[torso]]=u

        pivot=np.stack([pivots[n] for n in BONES])
        target=pivot.copy()
        rotation=np.tile(np.eye(3),(N_BONES,1,1))
        for i,s in ((4,1),(7,-1)):
            for a,b in ((i,i+1),(i+1,i+2)):
                direction=np.array([.013*s,-1.,0.])
                d=pivot[b]-pivot[a]
                rotation[a]=rotate(d,direction)
                target[b]=target[a]+rotation[a]@d
        for i,s,side in ((10,1,'R'),(13,-1,'L')):
            for a,b,direction in ((i,i+1,[s*.201,-1,0]),(i+1,i+2,[s*.046,-1,0])):
                d=pivot[b]-pivot[a]
                rotation[a]=rotate(d,np.array(direction))
                target[b]=target[a]+rotation[a]@d
            d0 = pivots['finger3-1.'+side]-pivot[i+2]
            d1 = pivots['finger2-1.'+side]-pivots['finger5-1.'+side]
            rotation[i+2]=frame(np.array([0,-1,0]),np.array([0,0,-1])) @ frame(d0,d1).T

        # Bake A-pose to a neutral orthogonal rest, keeping skin weights.
        neutral=np.zeros_like(p)
        for i in range(N_BONES):
            neutral+=((p-pivot[i])@rotation[i].T+target[i])*self.w[:,i:i+1]
        base=neutral[np.unique(shell),1].min()
        neutral[:,1]-=base
        target[:,1]-=base
        for v in pivots.values():
            v[1]-=base

        builder=Commuter(neutral,self.w,target,style)
        builder.suit(shell)
        face=body[(p[body,1].mean(1)>1.54)&(np.abs(p[body,0].mean(1))<.129)]
        fingers=body[(np.abs(p[body,0].mean(1))>.466)&(p[body,1].mean(1)<1.29)]
        builder.face(face,pivots)
        builder.hands(fingers)
        # The coarse A-pose crop can cut through the thumb. Preserve the
        # complete hand and wrist at portrait distance using rig membership.
        wrist=self.w[:,12]+self.w[:,15]
        builder.full_hands=body[wrist[body].mean(1)>.1]
        builder.hair(pivots)
        builder.prop()
        return builder


class Commuter:
    def __init__(self,p,w,pivots,style):
        self.p=p
        self.w=w
        self.joints=pivots
        self.style=style
        self.parts=[]
        self.original={}

    def add(self,p,f,weights,colors,targets):
        if np.isscalar(weights): weights=np.broadcast_to(unit_weight(weights),(len(p),N_BONES))
        if not callable(colors):
            base=colors
            def colors(x,n): return np.broadcast_to(base,(len(x),4))
        self.parts.append((p,np.asarray(f,dtype=np.int32),weights,colors,targets))

    def sub(self,faces,colors,targets):
        idx,inv=np.unique(faces,return_inverse=True)
        self.original[len(self.parts)]=faces
        self.add(self.p[idx],inv.reshape(faces.shape),self.w[idx],colors,targets)

    def suit(self,faces):
        waist=self.joints[0,1]
        def colors(p,n):
            x,y,z=p.T; ax=np.abs(x)
            role=np.full(len(p),COAT)
            shade=.93+.08*n[:,1]+.04*np.sin(y*82.+x*27.)*np.sin(y*52.+z*22.)
            shade-=.12*np.exp(-((y-waist+.026)/.017)**2)
            shade-=.11*(1.-smooth(.014,.09,ax))*smooth(.1,.84,y)*smooth(waist+.04,waist-.04,y)
            shade-=.22*np.exp(-((y-.138)/.024)**2)
            return np.stack([role,shade,shade,shade],1)
        self.sub(faces,colors,(5400,852,165))

    def hands(self,faces):
        self.sub(faces,[SKIN,.86,.82,.80],(472,95,36))

    def orb(self,center,size,bone,tint,targets=(160,42,0),rotation=None,nside=16,nheight=9):
        v=np.linspace(-np.pi*.495,np.pi*.495,nheight)
        u=np.arange(nside)*2*np.pi/nside
        vv,uu=np.meshgrid(v,u,indexing='ij')
        coords=np.stack([np.cos(uu)*np.cos(vv),np.sin(vv),-np.sin(uu)*np.cos(vv)],axis=-1).reshape(-1,3)
        coords=coords*np.asarray(size)
        if rotation is not None: coords=coords@rotation.T
        p=coords+center
        a=np.arange(nside*(nheight-1))
        b=a-(a%nside)+(a+1)%nside
        faces=np.concatenate([np.stack([a,b,b+nside],1),np.stack([a,b+nside,a+nside],1)])
        self.add(p,faces,bone,tint,targets)

    def face(self,faces,pivots):
        eye=pivots['eye.R']
        mouth_y=(1.614,1.619,1.606,1.617)[self.style]
        xyz=self.p[np.unique(faces)]
        x,y,z=xyz.T
        profile=np.exp(-((y-mouth_y)/.025)**2) * smooth(.049,.023,abs(x)) * smooth(eye[2]+.018,eye[2]-.006,z)
        y+=(.0042*smooth(.007,.024,abs(x))-.0003)*profile
        self.p[np.unique(faces)]=xyz
        def colors(p,n):
            x,y,z=p.T
            ax=np.abs(x)
            f=smooth(eye[2]+.045,eye[2],z)
            mouth=np.exp(-((y-mouth_y-.004*smooth(.009,.023,ax))/.0085)**2)*smooth(.031,.014,ax)*f
            sockets=np.exp(-((y-eye[1])/.021)**2-((ax-eye[0])/.022)**2)*f
            beard=np.exp(-((y-mouth_y+.035)/.047)**2)*f*(.42 if self.style==2 else .10 if self.style==0 else 0)
            cheeks=np.exp(-((y-eye[1]+.024)/.02)**2-((ax-.042)/.028)**2)*f
            lum=(1.+.095*n[:,1])*(1.-.28*sockets-.13*mouth-beard)
            lum*=.68+.32*smooth(1.56,1.64,y)
            role=np.full(len(p),SKIN)
            return np.stack([role,lum*(1+.06*cheeks+.08*mouth),lum*(1.-.08*cheeks-.18*mouth),lum*(1.-.1*cheeks-.21*mouth)],1)
        self.sub(faces,colors,(3072,235,48))
        for s,side in ((1,'R'),(-1,'L')):
            e=pivots['eye.'+side].copy()
            e[2]-=.001
            self.orb(e,[.0129,.0125,.0129],3,[WHITE,.89,.86,.82],(124,0,0))
            self.orb(e+[0,0,-.0121],[.0055,.0055,.00165],3,[HAIR,.85,.83,.79],(35,0,0))
            self.orb(e+[0,.0004,-.0135],[.0029,.0029,.00085],3,[WHITE,.048,.046,.043],(22,0,0))
            self.orb(e+[-.0018,.002,-.0143],[.0009,.0009,.0003],3,[WHITE,1.,1.,1.],(12,0,0))
            # Thin eyebrows follow the front of the actual face mesh.
            line=[]
            brow=[]
            for j in range(11):
                t=j/10
                ax=e[0]+s*(.041*t-.019)
                cy=e[1]+.015+.004*np.sin(t*np.pi)
                q=xyz[(abs(x-ax)<.011)&(abs(y-cy)<.009)]
                front=q[:,2].min()-.0017 if len(q) else e[2]-.016
                for dy in [-1,1]: line.append([ax,cy+dy*(.00045+.0019*np.sin(t*np.pi)**.4),front])
                if j:
                    i=j*2
                    brow.extend([[i-2,i-1,i+1],[i-2,i+1,i]])
            self.add(np.array(line),np.asarray(brow)[:,::s],3,[HAIR,.9,.9,.9],(20,0,0))

    def hair(self,pivots):
        eye=pivots['eye.R']
        crown=self.p[self.p[:,1]>1.76,1].max()
        n,steps=64,12
        theta=np.arange(n)*2*np.pi/n
        t=np.linspace(.001,1.,steps)
        a,r=np.meshgrid(theta,t,indexing='xy')
        cx=np.sin(a); cz=-np.cos(a)
        center_y=eye[1]+.009
        center_z=eye[2]+.082
        ry=crown-center_y+.013
        fringe=np.power(np.maximum(0.,np.cos(a)),.6)
        hairline=center_y-.041+.081*fringe+.002*np.sin(7*a)
        if self.style==2:hairline+=.02*fringe
        if self.style==1:hairline-=.046*(1-fringe)
        phi=np.arccos(np.clip((hairline-center_y)/ry,-.93,.94))*r
        wave=1.+(.012*np.cos(a*13.)+.007*np.sin(a*8.+r*14.))*r
        q=np.stack([.091*cx*np.sin(phi)*wave,
                     center_y+ry*np.cos(phi)+.004*np.sin(a*7)*r,
                     center_z+.107*cz*np.sin(phi)*wave],-1)
        q[-1,:,0]*=.77
        q[-1,:,2]=center_z+(q[-1,:,2]-center_z)*.76
        a0=np.arange(n*(steps-1))
        b=a0-(a0%n)+(a0+1)%n
        faces=np.concatenate([np.stack([a0,b,b+n],1),np.stack([a0,b+n,a0+n],1)])
        def shade(p,n):
            lum=.95+n[:,1]*.18+.085*np.sin(p[:,0]*370+p[:,1]*240.)
            return np.stack([np.full(len(p),HAIR),lum,lum,lum],1)
        self.add(q.reshape(-1,3),faces,3,shade,(584,94,29))
        if self.style==1:
            self.orb([0,center_y-.012,.052],[.075,.13,.060],3,shade,(140,54,18))
            self.orb([0,center_y+.068,.053],[.049,.052,.041],3,shade,(128,40,15))
        if self.style==3:
            self.orb([0,crown+.019,-.006],[.071,.063,.068],3,shade,(132,45,16))
        if self.style==0:
            # Short curls break up the silhouette of the crown.
            for k in range(13):
                phi=k*2*np.pi/13
                self.orb([.066*np.sin(phi),center_y+.078,-.035+.081*np.cos(phi)],
                         [.023,.021+.004*np.cos(phi*4),.023],3,shade,(52,0,0))

    def prop(self):
        # A handset resting against the inside of the right palm. Its geometry
        # collapses into the wrist when the person has put it away.
        p=self.joints[12]+[-.019,-.089,.025]
        extent=np.array([.038,.075,.0055])
        points=np.array([p+[x*extent[0],y*extent[1],z*extent[2]] for x in [-1,1] for y in [-1,1] for z in [-1,1]])
        faces=[[0,1,3],[0,3,2],[4,6,7],[4,7,5],[0,4,5],[0,5,1],[2,3,7],[2,7,6],[0,2,6],[0,6,4],[1,5,7],[1,7,3]]
        self.add(points,faces,12,[PHONE,.11,.13,.16],(12,12,0))
        self.orb(p+[.025,-.064,.006],[.005,.005,.003],12,[PHONE,.32,.34,.36],(16,0,0))

    def bake(self,lod,stream,template=None):
        """Preserve the original dense surfaces at conversation distance.
        Only the two distant tiers are simplified. The near mesh supplies a
        single cornea per eye. Hair, gear and phone are fitted at load time.
        """
        verts=[]
        triangles=[]
        offset=0
        for part,(source_p,source_f,w,color,targets) in enumerate(self.parts):
            if lod==0 and part not in (0,1,2,7,12): continue
            if lod==0 and part==0:
                source_p,source_f,w=refine_shoulders(source_p,source_f,w)
            if lod==0 and part==12:
                idx,inv=np.unique(self.full_hands,return_inverse=True)
                source_p=self.p[idx]
                source_f=inv.reshape(-1,3)
                w=self.w[idx]
            target=targets[lod] if lod else len(source_f)
            if target==0: continue
            if target>=len(source_f):
                p,f,weights=source_p,source_f,w
            else:
                p,f,collapses=decimator.simplify(source_p,source_f,target_count=target,agg=8,return_collapses=True)
                if not len(f): continue
                # Transfer skinning by topological history. Euclidean nearest
                # neighbours alone attach sleeves to the torso at the armpit.
                mapping=np.arange(len(source_p))
                for i,j in collapses[::-1]: mapping[j]=mapping[i]
                survivors,idx=np.unique(mapping,return_inverse=True)
                if len(survivors)==len(p):
                    weights=np.zeros((len(p),N_BONES))
                    sq=np.square(source_p-p[idx]).sum(1)
                    np.add.at(weights,idx,w/(.00012+sq[:,None]))
                    weights/=np.maximum(weights.sum(1,keepdims=True),1e-8)
                else:
                    d,idx=cKDTree(source_p).query(p,k=2)
                    weights=w[idx[:,0]]
            n=norm(p,f)
            if len(f)>50 and (lod or part==0):
                smoothn=unit(adjacency(n,f))
                n=unit(n*.56+smoothn*.44)
            rgba=color(p,n)
            skin_uv=None
            if lod==0 and part in (1,12):
                # Split UV seams only after computing shared normals. Every
                # original face corner has its own source OBJ texture index.
                source_faces=self.full_hands if part==12 else self.original[part]
                tex=np.array([template.vertex_uv[tuple(face)] for face in source_faces])
                corners=(f.ravel().astype('i8')<<32)|tex.ravel()
                unique,inv=np.unique(corners,return_inverse=True)
                skin_vertices=unique>>32
                skin_uv=template.uv[unique&0xffffffff]
                p,n,weights,rgba=p[skin_vertices],n[skin_vertices],weights[skin_vertices],rgba[skin_vertices]
                f=inv.reshape(-1,3)
            ids=np.argsort(-weights,axis=1)[:,:2]
            blend=np.take_along_axis(weights,ids,axis=1)
            t=blend[:,1]/np.maximum(1e-6,blend.sum(axis=1))
            v=np.zeros((len(p),16),dtype='u1')
            v[:,:6]=np.rint(p*12000).astype('<i2').view('u1').reshape(-1,6)
            v[:,6:9]=np.rint(n*127).astype('i1').view('u1')
            v[:,9]=rgba[:,0].astype('u1')
            v[:,10:13]=np.rint(np.clip(rgba[:,1:]*192,0,255)).astype('u1')
            if skin_uv is not None:
                # Flag 0x80 selects two 12-bit UVs instead of three tint
                # bytes. Preserve the compact 16-byte vertex record.
                uv=np.rint(np.clip(skin_uv,0,1)*4095).astype('<u4')
                bits=(uv[:,0]|(uv[:,1]<<12)).astype('<u4')
                v[:,9]=128
                v[:,10:13]=bits.view('u1').reshape(-1,4)[:,:3]
                if part==12:
                    # A digit's three joints form one chain. Keep the native
                    # finger-to-palm transition weight alongside that chain
                    # in the otherwise unused seven low bits of the UV flag.
                    influence=template.finger[idx[skin_vertices]]
                    digit=1+influence.argmax(axis=1)
                    flex=np.rint(np.minimum(1.,influence.max(axis=1))*15).astype(int)
                    v[:,9]|=np.where(flex,(digit<<4)|flex,0).astype('u1')
            v[:,13:15]=ids.astype('u1')
            v[:,15]=np.rint(t*255).astype('u1')
            verts.append(v)
            triangles.append(f+offset)
            offset+=len(v)
        ids=np.concatenate(triangles).astype('<u2')
        v=np.concatenate(verts)
        print('  LOD',lod,len(v),'verts',len(ids),'triangles')
        stream.write(struct.pack('<II',len(v),ids.size))
        stream.write(v.tobytes())
        stream.write(ids.tobytes())
        if ids.size%2: stream.write(b'\0\0')


def main():
    WORK.mkdir(parents=True,exist_ok=True)
    OUT.mkdir(parents=True,exist_ok=True)
    template=Template()
    stream=io.BytesIO()
    stream.write(struct.pack('<4sHH',b'HWCM',len(STYLES),3))
    for style in STYLES:
        citizen=template.clothes(*style)
        print(style[0],style[-1],citizen.joints[[0,3,6,12]].round(3))
        stream.write(citizen.joints.astype('<f4').tobytes())
        for lod in range(3):
            citizen.bake(lod,stream,template)
    data=gzip.compress(stream.getvalue(),mtime=0)
    print('Asset size',len(data))
    (OUT/'people.hwc').write_bytes(data)

if __name__=='__main__':
    main()
