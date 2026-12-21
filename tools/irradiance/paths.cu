// Offline diffuse path integration on the mapped one-metre city height field.
// Reuse the survey layout, sun-shadow envelope and byte conversion routines.
#define main original_bake_unused
#include "bake.cu"
#undef main
#include <algorithm>
constexpr int X=256,Y=24,RAYS=1024,W=3072;
constexpr int BLOCK=128;
struct PathMap{const U32* cell;const float* shadow;const RGB* color;float base,dx,dy,dz,top;};
struct Vec{float x,y,z;};
BOTH Vec plus(Vec a,Vec b,float f){return {a.x+f*b.x,a.y+f*b.y,a.z+f*b.z};}
BOTH float product(Vec a,Vec b){return a.x*b.x+a.y*b.y+a.z*b.z;}
BOTH float rnd(U32& v){
    v=v*747796405u+2891336453u;
    U32 n=((v>>((v>>28u)+4u))^v)*277803737u;
    return float(((n>>22u)^n)>>8)*5.960464477539063e-8f;
}
BOTH Vec sphere(float y,float angle){
    float r=sqrtf(fmaxf(0.f,1.f-y*y));
    return {r*cosf(angle),y,r*sinf(angle)};
}
BOTH Vec origin(int p,float base){
    int j=p/(X*X);
    return {float(516+(p%X)*8)+.5f,base+1.15f+j*(4.15f+.21f*j),float(516+(p/X%X)*8)+.5f};
}
BOTH bool trace(const PathMap& m,Vec& q,Vec d,Vec& n,int& surface,float& threshold){
    int last=int(q.z)*W+int(q.x);
    float prev=roof(m.cell[last]);
    for(float t=.48f;t<492.f;t+=t<32.f?.74f:t<88.f?1.32f:t<198.f?2.8f:4.5f){
        Vec v=plus(q,d,t);
        if(v.x<1||v.z<1||v.x>=W-1||v.z>=W-1||(v.y>m.top&&d.y>=0))return false;
        int i=int(v.z)*W+int(v.x);
        U32 a=m.cell[i];
        float h=roof(a);
        if(v.y<=h) {
            int mat=int((a>>16)&255);
            if(h>prev+1.2f&&mat<32&&v.y<h-.32f){
                float angle=float(a>>24)*PI_F/128.f;
                n={cosf(angle),0,sinf(angle)};
                if(product(n,d)>-.04f){
                    n={float(last%W-i%W),0,float(last/W-i/W)};
                    float l=invLength(fmaxf(.0001f,product(n,n)));
                    n={n.x*l,0,n.z*l};
                }
                surface=mat;
                threshold=m.shadow[last];
                q={float(last%W)+.5f,fmaxf(v.y,prev+.08f),float(last/W)+.5f};
            }else{
                surface=mat==32?32:33; n={0,1,0};
                threshold=m.shadow[i];
                q={v.x,h+.10f,v.z};
            }
            return true;
        }
        prev=h;last=i;
    }
    return false;
}
BOTH RGB path(const PathMap& m,int p,Vec q,int s){
    U32 seed=U32(p)*1800453803u+U32(s)*577u;
    U32 rot=U32(p)*241639u+3127u;
    Vec d=sphere(2.f*((s+rnd(seed))/RAYS)-1.f,2.f*PI_F*(s*.618033989f+rnd(rot)));
    RGB beta{1,1,1},sum{0,0,0};
    for(int k=0;k<5;k++){
        Vec n;int surface;float limit;
        if(!trace(m,q,d,n,surface,limit)){
            // The zeroth-order sky term is already integrated analytically.
            if(k>0){
                float v=.83f+.28f*fmaxf(0.f,d.y);
                sum.r+=v*beta.r*.304f;sum.g+=v*beta.g*.387f;sum.b+=v*beta.b*.510f;
            }
            break;
        }
        if(k==4)break;
        RGB a=m.color[surface];
        beta.r*=a.r;beta.g*=a.g;beta.b*=a.b;
        // Skip the first sun bounce already present in the directional field.
        if(k>=1&&q.y>limit-.13f){
            float c=fmaxf(0.f,n.x*m.dx+n.y*m.dy+n.z*m.dz);
            sum.r+=c*beta.r*1.114f;sum.g+=c*beta.g*.773f;sum.b+=c*beta.b*.453f;
        }
        // Adding a uniform unit vector to the normal and normalizing samples
        // the cosine-weighted diffuse lobe, cancelling the BRDF / pdf ratio.
        float y=2.f*rnd(seed)-1.f,phi=2.f*PI_F*rnd(seed);
        Vec aDir=plus(n,sphere(y,phi),1.f);
        float l=invLength(fmaxf(.000001f,product(aDir,aDir)));
        d={aDir.x*l,aDir.y*l,aDir.z*l};
    }
    return sum;
}
BOTH Packed encodeLight(RGB a){
    const float s=1.f/(RAYS*.26f);
    return {byte01(sqrtf(a.r*s)),byte01(sqrtf(a.g*s)),byte01(sqrtf(a.b*s)),255};
}
#ifdef __CUDACC__
__global__ void scatter(PathMap m,Packed* out,int layer) {
    int p=layer*X*X+blockIdx.x,i=threadIdx.x;
    Vec q=origin(p,m.base);
    if(q.y<=roof(m.cell[int(q.z)*W+int(q.x)])+.015f){
        if(i==0)out[p]=Packed{0,0,0,0};
        return;
    }
    RGB a{0,0,0};
    for(int s=i;s<RAYS;s+=BLOCK){
        RGB b=path(m,p,q,s);a.r+=b.r;a.g+=b.g;a.b+=b.b;
    }
    __shared__ RGB partial[BLOCK];
    partial[i]=a;
    for(int k=BLOCK/2;k>0;k/=2){
        __syncthreads();
        if(i<k){
            RGB b=partial[i+k];
            partial[i].r+=b.r;partial[i].g+=b.g;partial[i].b+=b.b;
        }
    }
    if(i==0)out[p]=encodeLight(partial[0]);
}
#endif
int main(int argc,char** argv){
 try{
    if(argc<4)throw std::runtime_error("paths survey.bin output.path datum [indices...]");
    std::ifstream file(argv[1],std::ios::binary);
    Survey h{};
    std::vector<U32> cells(W*W);
    if(!file.read((char*)&h,64)||memcmp(h.magic,"HWGIMAP1",8)||h.width!=W||h.height!=W||
       !file.read((char*)cells.data(),size_t(W)*W*4))throw std::runtime_error("Invalid height survey");
    float base=std::stof(argv[3]),top=0.f;
    for(U32 p:cells){
        if(((p>>16)&255)>33)throw std::runtime_error("Unknown material");
        top=std::max(top,roof(p));
    }
    const std::vector<RGB> material={

        {.44f,.39f,.32f},{.46f,.40f,.35f},{.57f,.53f,.46f},{.31f,.28f,.25f},
        {.45f,.41f,.34f},{.41f,.38f,.33f},{.54f,.50f,.43f},{.48f,.42f,.35f},
        {.32f,.16f,.10f},{.24f,.12f,.09f},{.56f,.43f,.30f},{.23f,.11f,.08f},
        {.20f,.12f,.10f},{.29f,.17f,.12f},{.38f,.35f,.31f},{.26f,.13f,.09f},
        {.07f,.11f,.14f},{.13f,.15f,.17f},{.10f,.12f,.13f},{.18f,.19f,.20f},
        {.06f,.09f,.13f},{.08f,.12f,.14f},{.15f,.12f,.10f},{.18f,.20f,.22f},
        {.46f,.46f,.45f},{.30f,.17f,.13f},{.35f,.31f,.26f},{.28f,.29f,.30f},
        {.23f,.15f,.11f},{.30f,.31f,.31f},{.20f,.21f,.22f},{.26f,.14f,.11f},
        {.16f,.154f,.146f},{.24f,.235f,.226f}
    };
    Field f{};f.width=W;f.ceiling=top+.25f;f.shadowPitch=.85f;
    float horizontal=std::hypot(h.sx,h.sz);
    f.sx=h.sx/horizontal;f.sz=h.sz/horizontal;f.slope=h.sy/horizontal;
    std::vector<Packed> output(X*X*Y);
    auto start=std::chrono::steady_clock::now();
#ifdef __CUDACC__
    cudaDeviceProp props{};GPU(cudaGetDeviceProperties(&props,0));
    printf("%s, %d rays, 4 diffuse scattering events, %u mapped pieces\n",props.name,RAYS,h.features);
    f.cells=deviceCopy(cells);
    GPU(cudaMalloc((void**)&f.shade,sizeof(float)*W*W));
    sunKernel<<<W*W/128,128>>>(f);GPU(cudaGetLastError());GPU(cudaDeviceSynchronize());
    PathMap m{f.cells,f.shade,deviceCopy(material),base,h.sx,h.sy,h.sz,top};
    Packed* results=deviceCopy(output);
    for(int j=0;j<Y;j++){
        scatter<<<X*X,BLOCK>>>(m,results,j);
        GPU(cudaGetLastError());GPU(cudaDeviceSynchronize());
        if(j%4==3){printf("layer %d of %d in %.2f seconds\n",j+1,Y,std::chrono::duration<double>(std::chrono::steady_clock::now()-start).count());fflush(stdout);}
    }
    GPU(cudaMemcpy(output.data(),results,output.size()*sizeof(Packed),cudaMemcpyDeviceToHost));
    Result report{};memcpy(report.magic,"HWPATH01",8);report.size=X;report.layers=Y;
    report.directions=RAYS;report.steps=4;report.backend=1;report.groups=1;
    report.x0=h.x0+512.5f;report.z0=h.z0+512.5f;report.extent=2048;report.y0=base+1.15f;
    report.dy=4.15f;report.quadratic=.21f;report.sx=h.sx;report.sy=h.sy;report.sz=h.sz;report.features=h.features;
    std::ofstream dst(argv[2],std::ios::binary);
    if(!dst.write((char*)&report,sizeof(report))||!dst.write((char*)output.data(),output.size()*4))throw std::runtime_error("Output failed");
#else
    // CPU spot checks, no full-volume CPU bake.
    std::vector<float> shadow(W*W);
    f.cells=cells.data();f.shade=shadow.data();
    for(int i=0;i<W*W;i++)sunPass(f,i);
    PathMap m{f.cells,f.shade,material.data(),base,h.sx,h.sy,h.sz,top};
    for(int k=4;k<argc;k++){
        int p=std::stoi(argv[k]);if(p<0||p>=X*X*Y)return 2;
        Vec q=origin(p,base);
        if(q.y<=roof(cells[int(q.z)*W+int(q.x)])+.015f){printf("%d 0 0 0 0\n",p);continue;}
        RGB a{0,0,0};
        for(int s=0;s<RAYS;s++){
            RGB b=path(m,p,q,s);a.r+=b.r;a.g+=b.g;a.b+=b.b;
        }
        Packed c=encodeLight(a);printf("%d %d %d %d %d\n",p,c.r,c.g,c.b,c.a);
    }
#endif
    return 0;
 }catch(const std::exception& e){fprintf(stderr,"%s\n",e.what());return 1;}
}
