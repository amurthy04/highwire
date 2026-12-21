"""Rasterize type, wayfinding marks and original fictional vehicle decals."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/street'
CANVAS = Image.new('RGB', (1024, 1280))
WHITE = '#eeede1'
BLACK = '#121516'
NAVY = '#142c49'
RED = '#b71b26'
GREEN = '#0d603e'
FONTS = Path('/usr/share/fonts/truetype')
BOLD = FONTS/'dejavu/DejaVuSansCondensed-Bold.ttf'
SERIF = FONTS/'liberation/LiberationSerif-Bold.ttf'
NARROW = FONTS/'liberation/LiberationSansNarrow-Bold.ttf'
MONO = FONTS/'dejavu/DejaVuSansMono-Bold.ttf'
if not NARROW.exists(): NARROW = BOLD

def label(canvas, msg, rect, fill, font=BOLD):
    x,y,w,h = map(int,rect)
    f = ImageFont.truetype(str(font),192)
    a,b,c,d = f.getbbox(msg)
    text = Image.new('L',(c-a+4,d-b+4))
    ImageDraw.Draw(text).text((2-a,2-b),msg,fill=255,font=f)
    canvas.paste(fill,(x,y,x+w,y+h),text.resize((w,h),Image.Resampling.LANCZOS))

def cell(k,img):
    patch = np.asarray(img.resize((240,240),Image.Resampling.LANCZOS))
    patch = np.pad(patch, [(8,8),(8,8),(0,0)], 'edge')
    CANVAS.paste(Image.fromarray(patch),((k%4)*256,(k//4)*256))

def base(bg=WHITE,w=768,h=320):
    img = Image.new('RGB',(w,h),bg)
    return img,ImageDraw.Draw(img)

img,d=base(BLACK)
d.polygon([(24,70),(498,70),(498,9),(750,160),(498,311),(498,250),(24,250)],WHITE)
reverse=ImageOps.mirror(img)
label(img,'ONE WAY',(51,95,490,128),BLACK)
cell(0,img)
label(reverse,'ONE WAY',(227,95,490,128),BLACK)
cell(3,reverse)

img,d=base(WHITE,432,768)
d.rounded_rectangle((7,7,424,759),22,None,RED,9)
d.rounded_rectangle((12,12,419,230),19,RED)
d.rectangle((12,185,419,248),RED)
label(img,'NO',(135,31,162,77),WHITE)
label(img,'STANDING',(28,128,376,89),WHITE)
for j,(txt,x,y,w,h) in enumerate([
    ('COMMERCIAL',37,283,358,53),('VEHICLES',75,354,282,51),('ONLY',141,422,150,54),
    ('7 AM – 6 PM',64,502,304,51),('EXCEPT SUN',67,577,298,46)]):
    label(img,txt,(x,y,w,h),RED)
d.polygon([(35,687),(110,639),(110,673),(318,673),(318,639),(394,687),(318,733),(318,702),(110,702),(110,733)],RED)
cell(1,img)

img,d=base(WHITE,432,756)
d.rounded_rectangle((6,6,425,749),28,None,GREEN,10)
d.ellipse((69,33,359,323),fill='#2669a2')
label(img,'P',(148,82,153,189),WHITE)
label(img,'2 HOUR',(55,365,324,92),GREEN)
label(img,'METERED',(47,490,339,57),GREEN)
label(img,'PARKING',(55,572,322,58),GREEN)
label(img,'8 AM – 7 PM',(61,670,302,46),GREEN)
cell(2,img)
for k in range(4):
    img,d=base(WHITE,1024,512)
    top = NAVY if k<2 else '#1a4a76'
    bg = '#f2ad37' if k==1 else WHITE
    d.rounded_rectangle((1,1,1022,510),29,fill=bg,outline='#a79874',width=11)
    d.rounded_rectangle((8,8,1014,504),26,outline=top,width=5)
    d.rectangle((13,14,1010,100),top)
    label(img,('NEW YORK' if k<2 else 'NEW JERSEY'),(292,22,440,62),WHITE,SERIF)
    label(img,['HWR-7105','9T72-RC','R09-LSC','VST-X23'][k],(50,135,919,241),top,MONO)
    label(img,'EXCELSIOR' if k<2 else 'Garden State',(328,419,360,49),top,SERIF)
    for x in [190,820]:
        for y in [52,457]:
            d.ellipse((x-18,y-18,x+18,y+18),fill='#9d9da1',outline=BLACK,width=2)
            d.line((x-13,y,x+13,y),BLACK,width=2)
    cell(4+k,img)

img,d=base('#fff2b1',1024,288)
for x in range(0,1024,63):
    for y in [3,254]:
        d.rectangle((x,y,x+31,y+31),BLACK)
label(img,'TAXI',(126,50,772,184),BLACK)
cell(8,img)

img,d=base(BLACK,1224,184)
label(img,'LOCAL SERVICE',(45,21,1130,141),'#ffb134',MONO)
for y in range(0,184,9):
    d.line((0,y,1224,y),BLACK,width=2)
for x in range(0,1224,9):
    d.line((x,0,x,184),BLACK,width=2)
cell(9,img)

img,d=base('#0c2f36',700,900)
d.rectangle((20,20,680,878),outline='#b7d2cd',width=9)
label(img,'LITTER',(76,90,548,108),WHITE)
label(img,'HERE',(143,241,415,113),WHITE)
d.polygon([(180,490),(524,490),(491,792),(214,792)],WHITE)
for x in [257,336,417]:
    d.rectangle((x,526,x+30,750),'#0c2f36')
d.rectangle((150,440,544,473),WHITE)
cell(10,img)

img,d=base('#dfdac8',576,720)
label(img,'The Borough',(14,16,548,91),'#2a2c2e',SERIF)
d.line((14,123,557,123),NAVY,5)
label(img,'ON THE MOVE',(28,146,516,107),NAVY,SERIF)
d.rectangle((21,283,367,484),'#839aab')
rand=np.random.default_rng(541)
for x in range(26,331,34):
    top=int(rand.uniform(306,439))
    d.rectangle((x,top,x+32,484),rand.choice(['#373738','#535556','#6f503e']))
    for y in range(top+8,478,10):
        for i in range(3):
            if rand.random()>.49: d.rectangle((x+5+i*8,y,x+9+i*8,y+5),'#ded6a2')
for x in [20,206,393]:
    for y in range(290 if x>210 else 508,684,13):
        d.line((x,y,x+int(rand.uniform(130,161)),y),'#4e5152',6)
cell(11,img)

img,d=base(BLACK,512,512)
d.ellipse((205,27,317,140),'white')
d.line((84,288,183,176,288,176,372,236,429,227),'white',45,joint='curve')
d.line((228,186,231,310),'white',86)
d.line((96,452,221,311,282,315,414,451),'white',50,joint='curve')
for y in range(0,512,17):
    d.line((0,y,512,y),BLACK,width=3)
cell(12,img)

img,d=base(BLACK,512,512)
fire='#ff5e22'
for k in range(4):
    y0=[89,48,82,116][k]
    x=142+63*k
    d.rounded_rectangle((x,y0,x+48,350),22,fire)
d.line((51,236,145,346),fire,width=54)
d.rounded_rectangle((142,245,379,429),45,fire)
d.rectangle((161,367,357,465),fire)
for y in range(0,512,17):
    d.line((0,y,512,y),BLACK,width=3)
cell(13,img)
img,d=base(WHITE,548,768)
d.rounded_rectangle((8,8,540,760),22,None,BLACK,10)
label(img,'SPEED',(60,46,428,104),BLACK)
label(img,'LIMIT',(76,177,396,103),BLACK)
label(img,'25',(47,326,454,363),BLACK,NARROW)
cell(14,img)
img,d=base('#165093',512,768)
d.rounded_rectangle((30,40,488,728),31,None,WHITE,11)
label(img,'BUS',(93,117,321,123),WHITE)
d.rounded_rectangle((116,296,396,553),24,WHITE)
d.rounded_rectangle((140,318,372,424),18,'#165093')
for x in [170,341]:
    d.ellipse((x-23,466,x+23,512),'#165093')
label(img,'LOCAL',(77,599,359,73),WHITE)
cell(15,img)


img,d=base('#a51e1b',1088,284)
d.rectangle((7,7,1080,277),outline='#f9c046',width=9)
label(img,'STREET GRILL',(41,45,1004,158),'#ffedc5',BOLD)
label(img,'GYROS   •   FALAFEL   •   RICE BOWLS',(174,211,754,37),'#fdc340')
cell(16,img)

img,d=base('#272c29',768,624)
d.rectangle((3,3,764,619),outline='#d3873f',width=15)
label(img,'TODAY’S MENU',(65,37,634,96),'#f7d578')
d.line((41,155,725,155),'#f1d6a1',4)
for j,(title,price) in enumerate([('Chicken over rice','$9'),('Lamb gyro','$8'),('Falafel bowl','$7'),('Hot dog','$3'),('Iced tea','$2')]):
    y=192+j*84
    label(img,title,(54,y,len(title)*25,48),'#efebdf',BOLD)
    label(img,price,(624,y,82,49),'#f3be56')
cell(17,img)

img,d=base('#f1efe6',496,702)
d.rectangle((0,0,495,84),fill='#234f84')
label(img,'BUS TIMES',(33,13,437,58),WHITE)
for y in range(107,660,52):
    for x in [21,165,311]:
        label(img,f'{7+(y-107)//52:02d}  {8+(x//144)*15:02d}',(x,y,120,31),NAVY,MONO)
    d.line((12,y+43,470,y+43),'#77879a',2)
cell(18,img)
img,d=base('#235056',786,437)
d.rectangle((7,7,779,430),outline='#fbf1d0',width=9)
label(img,'FRESH',(48,47,684,147),'#ffe699')
label(img,'LEMONADE',(49,236,686,137),'#fff9de')
cell(19,img)

OUT.mkdir(exist_ok=True,parents=True)
CANVAS.save(OUT/'decals.webp',lossless=True,method=6)
