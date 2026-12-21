// Geometric sky aperture per masonry texel. 64 wrapped bays in millimetres.
// 528 useful texels per 3.25 m module. Integrate cosine-weighted sky fraction.
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>
#include <fstream>
#ifdef __CUDACC__
#include <cuda_runtime.h>
#define BOTH __host__ __device__
#define CK(expr) do{cudaError_t err=(expr);if(err!=cudaSuccess){puts(cudaGetErrorString(err));return 1;}}while(0)
#else
#define BOTH
#endif
using Byte=unsigned char;
constexpr int CELL=576,SIDE=CELL*8,N=SIDE*SIDE,ANGLES=192;
constexpr int BORDER=24,TILE=CELL-2*BORDER;
struct Tap{int dx,dy;float inv;};
BOTH int wrapCell(int i){
    if(i>=TILE)return i-TILE;
    return i<0?i+TILE:i;
}
BOTH Byte visibility(const Byte* relief,const Tap* taps,int count,int pixel){
    int x=pixel%SIDE,y=pixel/SIDE;
    int x0=(x/CELL)*CELL+BORDER,y0=(y/CELL)*CELL+BORDER;
    int a=wrapCell(x-x0),b=wrapCell(y-y0);
    float center=relief[pixel]+1.75f;
    float sum=0;
    for(int i=0;i<ANGLES;i++){
        float slope=0;
        for(int t=0;t<count;t++){
            const Tap q=taps[i*count+t];
            if(slope>(255.f-center)*q.inv)break;
            int xx=x0+wrapCell(a+q.dx),yy=y0+wrapCell(b+q.dy);
            slope=fmaxf(slope,(relief[yy*SIDE+xx]-center)*q.inv);
        }
        sum+=1.f/(1.f+slope*slope);
    }
    return Byte(96.5f+159.f*fminf(1,sum/ANGLES));
}
#ifdef __CUDACC__
__global__ void cast(const Byte* h,const Tap* samples,int n,Byte* out){
    int idx=blockIdx.x*blockDim.x+threadIdx.x;
    if(idx<N)out[idx]=visibility(h,samples,n,idx);
}
#endif
int main(int argc,char** argv){
    if(argc<3)return 2;
    std::vector<Byte> heights(N),area(N);
    if(!std::ifstream(argv[1],std::ios::binary).read((char*)heights.data(),N))return 3;
    std::vector<Tap> rays;
    for(int i=0;i<ANGLES;i++){
        double phi=6.283185307179586*(i+.5)/ANGLES;
        for(float t=1;t<=152;t+=t<22?1.f:t<58?1.6f:3.4f){
            int dx=int(round(t*cos(phi))),dy=int(round(t*sin(phi)));
            rays.push_back(Tap{dx,dy,float((TILE/3250.)/(hypot(dx,dy)*255./251.))});
        }
    }
    int n=rays.size()/ANGLES;
#ifdef __CUDACC__
    cudaDeviceProp props{};CK(cudaGetDeviceProperties(&props,0));
    printf("%s, %d texels, %d azimuths, %d range samples, %d samples per cell edge\n",props.name,N,ANGLES,n,TILE);
    Byte *h=nullptr,*o=nullptr;Tap* t=nullptr;
    CK(cudaMalloc((void**)&h,N));CK(cudaMalloc((void**)&o,N));CK(cudaMalloc((void**)&t,rays.size()*sizeof(Tap)));
    CK(cudaMemcpy(h,heights.data(),N,cudaMemcpyHostToDevice));
    CK(cudaMemcpy(t,rays.data(),rays.size()*sizeof(Tap),cudaMemcpyHostToDevice));
    cast<<<(N+127)/128,128>>>(h,t,n,o);
    CK(cudaGetLastError());CK(cudaDeviceSynchronize());
    CK(cudaMemcpy(area.data(),o,N,cudaMemcpyDeviceToHost));
    if(!std::ofstream(argv[2],std::ios::binary).write((char*)area.data(),N))return 4;
#else
    for(int i=3;i<argc;++i){
        int p=atoi(argv[i]);if(p<0||p>=N)return 1;
        printf("%d %d\n",p,visibility(heights.data(),rays.data(),n,p));
    }
#endif
    return 0;
}
