"""Generate branch skeletons, foliage cards and four-angle canopy impostors.

All shapes and leaves are generated here from deterministic branching rules.
No downloaded tree sprites or remote model dependencies are needed.
"""
from pathlib import Path
from PIL import Image,ImageDraw,ImageChops
from random import Random
from math import cos,sin,sqrt,tau,pi
import json

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'public/street'
WORK=ROOT/'work/street'


def tint(c,v):
    return tuple(max(0,min(255,round(x*v))) for x in c)


def draw_leaf(draw, x, y, length, width, theta, color):
    dx=cos(theta)*length
    dy=sin(theta)*length
    ux=cos(theta+pi/2)*width
    uy=sin(theta+pi/2)*width
    draw.polygon([(x,y),(x+dx*.38+ux,y+dy*.38+uy),
                  (x+dx*.78+ux*.61,y+dy*.78+uy*.61),(x+dx,y+dy),
                  (x+dx*.64-ux*.9,y+dy*.64-uy*.9),
                  (x+dx*.25-ux*.83,y+dy*.25-uy*.83)],color)
    if width>3:
        draw.line((x,y,x+dx*.87,y+dy*.87),tint(color,1.14),1)


def leaf_cluster(style):
    rnd=Random(5131+713*style)
    im=Image.new('RGBA',(768,768))
    draw=ImageDraw.Draw(im)
    anchors=[]
    for k in range(17):
        t=(k+rnd.random())*tau/17
        length=rnd.uniform(.46,.90)*343
        x=384+cos(t)*length
        y=389+sin(t)*length
        joints=[(387,550),(388+cos(t)*84,392),(.69*x+.31*384+rnd.uniform(-35,35),.69*y+.31*385),(x,y)]
        for j in range(3):
            draw.line((joints[j],joints[j+1]),(92,75,47),max(1,6-j*2))
        for j in range(11):
            a=t+rnd.uniform(-.52,.52)
            d=length*(.40+.61*rnd.random()**.68)
            tx=384+cos(a)*d
            ty=384+sin(a)*d
            draw.line((joints[2],(tx,ty)),(84,79,48),1)
            anchors.append((rnd.random()*.65+.35*(1-d/343),tx,ty,rnd.uniform(25,62)))
    for k in range(54):
        a=rnd.random()*tau
        d=rnd.random()**.5*203
        anchors.append((rnd.random()*.84+.16,384+cos(a)*d,379+sin(a)*d,rnd.uniform(30,59)))
    for h,x,y,r in sorted(anchors):
        v=rnd.uniform(.69,1.15)*(.76+h*.43)*(1.+.12*(384-y)/384)
        for j in range(rnd.randint(18,43)):
            a=rnd.random()*tau
            d=rnd.random()**.62
            tx=x+cos(a)*r*d
            ty=y+sin(a)*r*d
            col=(rnd.uniform(115,150),rnd.uniform(144,171),rnd.uniform(83,117))
            b=v*rnd.uniform(.67,1.16)*(1+.085*(y-ty)/r)
            size=rnd.uniform(10,26)
            if style==2:size*=.83
            if style==3: size*=1.34
            draw_leaf(draw,tx,ty,size,size*rnd.uniform(.13,.31),a+rnd.uniform(-.7,.7),tint(col,b))
    return im.resize((512,512),Image.Resampling.LANCZOS)


def tree(style):
    rnd=Random(937+style*211)
    branches=[]
    clusters=[]
    spread=(1.,1.17,.67,.86)[style]
    drop=(0.,-.26,.67,-.45)[style]
    def branch(a,b,base,tip):
        branches.append([*a,*b,base,tip])
    def leaf(p,radius,shade=1):
        ratio=(.97,.89,1.26,.92)[style]
        clusters.append([*p,radius*spread,radius*ratio,rnd.random()*tau,
                         rnd.randint(0,3),shade*rnd.uniform(.93,1.08)])
    trunk=[(0,0,0),(.015,.43,.016),(-.05,2.05,.018),(.024,3.45,.09),
           (.18,4.72,-.02),(.15,6.,.18),(.015,7.22,.29),(-.135,8.69,.15)]
    sizes=[.281,.17,.14,.116,.092,.062,.032,.009]
    for j in range(7):
        branch(trunk[j],trunk[j+1],sizes[j],sizes[j+1])
    for j in range(12):
        a=j*2.39996+rnd.uniform(-.19,.19)
        origin=trunk[2+j//3]
        height=4.78+.311*j+drop+rnd.uniform(-.25,.4)
        reach=spread*rnd.uniform(1.97,2.95)*(1.-max(0,j-6)*.061)
        x=cos(a)*reach; z=sin(a)*reach
        elbow=(x*.44+rnd.uniform(-.3,.3),origin[1]+(height-origin[1])*.41,z*.46)
        tip=(x,height,z)
        branch(origin,elbow,.073,.048)
        branch(elbow,tip,.048,.017)
        leaf(tip,rnd.uniform(1.26,1.74),.71+.023*j)
        fork=((.66*x+.94*cos(a+pi*.5))*spread,height+rnd.uniform(.35,.87),.67*z+.71*sin(a+pi*.5))
        branch(elbow,fork,.029,.011)
        leaf(fork,rnd.uniform(1.,1.62),.81+.017*j)
    for j in range(6):
        a=j*tau/6+rnd.uniform(-.37,.37)
        x=cos(a)*1.32*spread
        z=sin(a)*1.32*spread
        y=rnd.uniform(7.6,8.44)+drop*.68
        tip=(x,y,z)
        branch(trunk[6],tip,.029,.009)
        leaf(tip,rnd.uniform(1.17,1.68),1.03)
    leaf((-.035,8.43+drop*.57,.07),1.7,1.02)
    leaf((.1,6.85,.07),1.95,.78)
    leaf((.05,5.13,.15),1.8,.68)
    return {'wood':[[round(x,4) for x in line] for line in branches],
            'crown':[[round(x,4) for x in line] for line in clusters]}


def photo(recipe,style,angle,tufts):
    im=Image.new('RGBA',(768,768))
    draw=ImageDraw.Draw(im)
    px=64
    theta=angle*pi/6
    yaw=.77+style*.58
    def view(x,y,z):
        v=x*cos(yaw)-z*sin(yaw)
        u=x*sin(yaw)+z*cos(yaw)
        h=(y-5)*cos(theta)-u*sin(theta)
        d=(y-5)*sin(theta)+u*cos(theta)
        return 384+v*px,384-h*px,d
    for line in recipe['wood']:
        a=view(*line[:3]); b=view(*line[3:6])
        draw.line((*a[:2],*b[:2]),(96,80,61),max(1,round((line[6]+line[7])*px)))
    stack=[]
    for x,y,z,rx,ry,yaw0,idx,k in recipe['crown']:
        u,v,d=view(x,y,z)
        w=round(rx*2*px)
        h=round(sqrt((ry*cos(theta))**2+(rx*sin(theta))**2)*2*px)
        layer=tufts[idx].resize((w,h),Image.Resampling.LANCZOS)
        value=k*(.96+.16*(384-u)/256+.12*(384-v)/256)
        f=layer.split()
        layer=Image.merge('RGBA',tuple(q.point(lambda c:round(c*value)) for q in f[:3])+(f[3],))
        stack.append((d,u-w/2,v-h/2,layer))
    for d,x,y,layer in sorted(stack,key=lambda p:p[0]):
        im.alpha_composite(layer,(round(x),round(y)))
    return im.resize((256,256),Image.Resampling.LANCZOS)


def main():
    WORK.mkdir(parents=True,exist_ok=True)
    OUT.mkdir(parents=True,exist_ok=True)
    leaves=Image.new('RGBA',(1024,1024))
    tufts=[leaf_cluster(j) for j in range(4)]
    for j,img in enumerate(tufts):
        leaves.paste(img,(j%2*512,j//2*512))
    ImageDraw.Draw(leaves).rectangle((0,0,26,26),(255,255,255,255))
    leaves.save(OUT/'leaves.webp',quality=80,method=5)
    shots=Image.new('RGBA',(1024,1024))
    recipes=[tree(j) for j in range(4)]
    for style,r in enumerate(recipes):
        for angle in range(4):
            shots.paste(photo(r,style,angle,tufts),(angle*256,style*256))
    shots.save(OUT/'trees.webp',quality=81,method=5)
    thumb=Image.new('RGB',(1024,1024),(154,184,201))
    thumb.paste(shots,(0,0),shots)
    thumb.resize((768,768),Image.Resampling.LANCZOS).save(WORK/'tree-sample.jpg',quality=88)
    (ROOT/'src/street/canopyData.ts').write_text(
        '// Generated by tools/street/canopy.py\nexport const treeProfiles: {wood:number[][],crown:number[][]}[]='
        +json.dumps(recipes,separators=(',',':'))+'\n')


if __name__=='__main__': main()
