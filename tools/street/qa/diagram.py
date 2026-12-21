import cv2,numpy as np,sys,math
from pathlib import Path
root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/'tools/geo'))
from wire import read_cells
def draw(name,x,z,scale,w=700,h=800):
    out=np.full((h,w,3),(201,205,204),np.uint8)
    off=np.array([x,z])
    def p(v):return np.rint((v-off)*scale+[w/2,h/2]).astype(np.int32)
    for ix in range(math.floor((x-w/2/scale)/4096),math.floor((x+w/2/scale)/4096)+1):
        for iz in range(math.floor((z-h/2/scale)/4096),math.floor((z+h/2/scale)/4096)+1):
            for tile in read_cells(root/'public/geo',ix,iz):
                if abs(tile.x+256-x)>256+w/scale/2 or abs(tile.z+256-z)>256+h/scale/2:continue
                for b in tile.buildings:
                    if b.base>1.4:continue
                    pts=p(b.points)
                    cv2.fillPoly(out,[pts],(89,94,104))
                    cv2.polylines(out,[pts],True,(54,61,67),1)
                for f,rw,pts in tile.roads:
                    k=f&15
                    clr=(81,121,173) if k==7 else (153,124,92)
                    ink=p(pts)
                    cv2.polylines(out,[ink],False,clr,max(1,round(rw*scale)),cv2.LINE_AA)
                    cv2.polylines(out,[ink],False,(22,40,66),1,cv2.LINE_AA)
                    if scale>3 and k==7:
                        for pt in ink: cv2.circle(out,pt,2,(12,33,44),1)
    for i in range(-10,11):
        a,b=p(np.array([x+i*10,z+i*10]))
        cv2.line(out,(a,0),(a,h),(128,151,131),1)
        cv2.line(out,(0,b),(w,b),(128,151,131),1)
        cv2.putText(out,str(x+i*10),(a+2,24),cv2.FONT_HERSHEY_SIMPLEX,.42,(11,15,15),1)
        cv2.putText(out,str(z+i*10),(2,b+14),cv2.FONT_HERSHEY_SIMPLEX,.42,(11,15,15),1)
    cv2.imwrite(str(root/'work/street/qa'/f'{name}.png'),out)
draw('duffy',30,-1130,5)
draw('southplaza',-56,-930,5)
draw('nassau',-56854,44409,2.5)
