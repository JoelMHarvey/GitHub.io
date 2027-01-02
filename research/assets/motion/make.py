"""Makes the sprites that let the front page's Tokyo picture move a little:
the clouds across the sun (and moon), and the pine in the foreground, each
with a "plate" of what lies behind it. Run from anywhere:
    python3 research/assets/motion/make.py
Needs Pillow and NumPy. Writes the .webp files beside this script."""
import numpy as np, os, json
from PIL import Image, ImageFilter, ImageDraw
A=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','')
OUT=A+'motion/'; os.makedirs(OUT, exist_ok=True)
def load(n): return np.asarray(Image.open(A+n).convert('RGB')).astype(np.float32)
def med(m,k): return np.asarray(Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.MedianFilter(k)))>127
def grow(m,k): return np.asarray(Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(k)))>127
def shrink(m,k): return np.asarray(Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.MinFilter(k)))>127
def save(rgb,alpha,path,lossy=False):
    a=np.clip(alpha,0,255).astype(np.uint8)
    im=Image.fromarray(np.dstack([rgb.astype(np.uint8),a]),'RGBA')
    bb=im.getbbox()
    if lossy: im.save(path,'WEBP',quality=90,alpha_quality=100,method=6)
    else: im.save(path,'WEBP',lossless=True,quality=100,method=6)
    return bb
# Tower's left edge beside the sun, by row (clouds pass behind it).
def tower_x(y): return 1072 if y<315 else (1062 if y<358 else 1067)
SX0,SY0,SX1,SY1=836,160,1080,448   # sun region
PX0,PY0,PX1,PY1=860,700,1536,1024  # pine region
meta={}
for name,fn in [('day','tokyo.webp'),('night','tokyo-night.webp')]:
    img=load(fn)
    # ---- sun / moon and its clouds
    sub=img[SY0:SY1,SX0:SX1]; R,G,B=sub[...,0],sub[...,1],sub[...,2]
    col=(R>170)&(G<150)&(R-G>80) if name=='day' else (R>170)&(G>150)&(B<205)&(R>B+20)
    raw=col.copy()
    col=med(col,7)
    # disc fit from outer edge points
    pts=[]
    for y in range(col.shape[0]):
        xs=np.nonzero(col[y])[0]
        if len(xs)>20: pts.append((xs[0],y))
    for x in range(col.shape[1]-70):
        ys=np.nonzero(col[:,x])[0]
        if len(ys)>20: pts+= [(x,ys[0]),(x,ys[-1])]
    p=np.array(pts,float)
    def fit(xs,ys):
        M=np.c_[2*xs,2*ys,np.ones_like(xs)]; c=np.linalg.lstsq(M,xs**2+ys**2,rcond=None)[0]; return c[0],c[1],np.sqrt(c[2]+c[0]**2+c[1]**2)
    cx,cy,r=fit(p[:,0],p[:,1]); k=np.abs(np.hypot(p[:,0]-cx,p[:,1]-cy)-r)<3; cx,cy,r=fit(p[k,0],p[k,1])
    yy,xx=np.mgrid[0:sub.shape[0],0:sub.shape[1]]
    inside=np.hypot(xx-cx,yy-cy)<r-2
    left=np.array([[SX0+x<tower_x(SY0+y) for x in range(sub.shape[1])] for y in range(sub.shape[0])])
    # Cloud: runs of non-sun colour at least 8 px long (the print's grain is dots).
    cand=inside&left&~raw
    cloud=np.zeros_like(cand)
    for y in range(cand.shape[0]):
        row=cand[y]; x=0
        while x<len(row):
            if not row[x]: x+=1; continue
            x1=x
            while x1<len(row) and row[x1]: x1+=1
            if x1-x>=8: cloud[y,x:x1]=True
            x=x1
    cloud=grow(cloud,5)&(np.hypot(xx-cx,yy-cy)<r+3)
    cloud&=left
    # plate: copy disc texture from just above (or below) each masked run
    plate=sub.copy()
    for x in range(sub.shape[1]):
        m=cloud[:,x]; y=0
        while y<len(m):
            if not m[y]: y+=1; continue
            y1=y
            while y1<len(m) and m[y1]: y1+=1
            L=y1-y
            for yy_ in range(y,y1):
                ok=lambda s: 0<=s<len(m) and not cloud[s,x] and inside[s,x] and raw[s,x]
                src=yy_-L-2
                if not ok(src): src=yy_+L+2
                d_=L+3
                while not ok(src) and d_<120:   # search further out for plain disc
                    src=yy_-d_ if ok(yy_-d_) else yy_+d_; d_+=1
                plate[yy_,x]=sub[src,x] if ok(src) else sub[y-1,x]
            y=y1
    bbp=save(plate, cloud*255, OUT+f'sun-{name}-plate.webp')
    calpha=np.asarray(Image.fromarray((cloud*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))).astype(float)
    calpha[~grow(cloud,3)]=0
    for y in range(sub.shape[0]):   # a soft end where a cloud meets the tower
        tx=tower_x(SY0+y)-SX0
        for x in range(max(0,tx-16),min(sub.shape[1],tx)): calpha[y,x]*=(tx-x)/16
    bbc=save(sub, calpha, OUT+f'clouds-{name}.webp')
    meta[name+'_sun']=dict(cx=round(cx+SX0,1),cy=round(cy+SY0,1),r=round(r,1),plate=bbp,clouds=bbc)
    # ---- pine
    sub=img[PY0:PY1,PX0:PX1]; R,G,B=sub[...,0],sub[...,1],sub[...,2]; L=sub.mean(2)
    tree=(L<110)&(B-R>20) if name=='day' else (L<50)
    tree=med(tree,3)
    tree[:758-PY0]=False  # the bridge deck above is not the tree
    tree[:860-PY0,:1110-PX0]=False  # nor is the pier on the left
    tree[:925-PY0,:1090-PX0]=False  # or its reflection
    im=Image.fromarray((tree*255).astype(np.uint8)).copy(); seed=(PX1-PX0-20, PY1-PY0-15)
    assert tree[seed[1],seed[0]], 'seed not on trunk'
    im=Image.fromarray((grow(tree,11)*255).astype(np.uint8)).copy()  # join the tufts to their branches
    ImageDraw.floodfill(im, seed, 128)
    tree=(np.asarray(im)==128)&grow(tree,5)  # the tree, with the needles' soft edges
    # plate: each hidden pixel takes the nearest visible pixel to its left in the row
    plate=sub.copy()
    for y in range(sub.shape[0]):
        last=None
        for x in range(sub.shape[1]):
            if tree[y,x]:
                if last is not None: plate[y,x]=sub[y,last]
            else: last=x
    bpp=save(plate, tree*255, OUT+f'pine-{name}-plate.webp', lossy=True)
    bps=save(sub, tree*255, OUT+f'pine-{name}.webp', lossy=True)
    ys,xs=np.nonzero(tree)
    meta[name+'_pine']=dict(plate=bpp,sprite=bps,top=int(ys.min()+PY0),left=int(xs.min()+PX0))
print(json.dumps(meta,indent=1))
for f in sorted(os.listdir(OUT)): print(f, os.path.getsize(OUT+f))
