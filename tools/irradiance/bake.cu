// Highwire. Survey-driven directional irradiance probes.
// GPU: nvcc -std=c++17 -O3 -arch=sm_90 bake.cu -o bake
// CPU: g++ -x c++ -std=c++17 -O3 -fopenmp bake.cu -o bake_cpu
// Usage: ./bake midtown.bin midtown.raw [--quick]
#include <cmath>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <fstream>
#include <stdexcept>
#include <string>
#include <vector>

#ifdef __CUDACC__
# include <cuda_runtime.h>
# define BOTH __host__ __device__ __forceinline__
# define GPU(call) do { cudaError_t status=(call); if(status!=cudaSuccess) throw std::runtime_error(std::string(#call)+": "+cudaGetErrorString(status)); } while(0)
#else
# define BOTH inline
#endif

using U32=std::uint32_t;
using U8=std::uint8_t;
constexpr float PI_F=3.14159265358979323846f;

struct Survey {
    char magic[8]; U32 width,height;
    float x0,z0,pixel; U32 guard;
    float sx,sy,sz; U32 features;
    U32 pad[4];
};
struct Result {
    char magic[8]; U32 size,layers,directions,steps,backend,groups;
    float x0,z0,extent,y0,dy,quadratic,sx,sy,sz;
    U32 features,pad[6];
};
struct Step {int offset;float inverse;};
struct Ray {float x,z,cos2,sin2;};
struct RGB {float r,g,b;};
struct Packed {U8 r,g,b,a;};
static_assert(sizeof(Survey)==64 && sizeof(Result)==96 && sizeof(Packed)==4,"Binary schema");

struct Field {
    const U32* cells;
    const Step* steps;
    const Ray* rays;
    const RGB* material;
    const float* cosine;
    float* shade;
    Packed* output;
    int width,guard,stride,size,layers,samples,directions;
    float y0,dy,quadratic,sx,sz,slope,sy,ceiling,shadowPitch;
};
BOTH float roof(U32 p) { return float(p&65535u)*.05f-64.f; }
BOTH float saturate01(float a) {return fmaxf(0.f,fminf(1.f,a));}
BOTH U8 byte01(float a) {return U8(255.f*saturate01(a)+.5f);}
BOTH float invLength(float a) {
#ifdef __CUDA_ARCH__
    return rsqrtf(a);
#else
    return 1.f/sqrtf(a);
#endif
}

// A sun-aligned height test at every measured ground position. Store the
// minimum directly sunlit absolute Y. A visible wall interval can then be
// split analytically between shaded and sunlit portions in the main pass.
BOTH void sunPass(const Field& f,int i) {
    const int x=i%f.width,z=i/f.width;
    float envelope=-65.f;
    for(float d=1.f;d<502.f;d+=f.shadowPitch) {
        const int a=int(float(x)+.5f+d*f.sx);
        const int b=int(float(z)+.5f+d*f.sz);
        if(a<0||a>=f.width||b<0||b>=f.width)break;
        const float h=roof(f.cells[b*f.width+a]);
        envelope=fmaxf(envelope,h-d*f.slope);
        if(envelope>f.ceiling-d*f.slope)break;
    }
    f.shade[i]=envelope;
}

// Integrate a 360-degree horizon. Visible sky is continuous in elevation
// for a height field, so its Lambert-weighted integral can be solved exactly.
// The first two azimuthal harmonics reconstruct the irradiance on a wall of
// arbitrary orientation. Direct reflected sunlight also uses the negative
// elevation range, for terraces or pavement seen from high above.
BOTH void transport(const Field& f,int layer,int pixel) {
    const int col=pixel%f.size,row=pixel/f.size;
    const int cx=f.guard+col*f.stride+f.stride/2;
    const int cz=f.guard+row*f.stride+f.stride/2;
    const int origin=cz*f.width+cx;
    const float eye=f.y0+float(layer)*(f.dy+float(layer)*f.quadratic);
    const int plane=f.size*f.size, volume=plane*f.layers;
    const int out=layer*plane+pixel;
    const float ground=roof(f.cells[origin]);
    if(eye<=ground+.015f) {
        f.output[out]=Packed{0,0,0,0};
        f.output[out+volume]=Packed{0,0,0,0};
        f.output[out+volume*2]=Packed{0,0,0,0};
        return;
    }
    float sky=0.f,sx=0.f,sz=0.f,cos2=0.f,sin2=0.f,up=0.f;
    float red=0.f,green=0.f,blue=0.f,bx=0.f,bz=0.f;
    for(int j=0;j<f.directions;j++) {
        const Ray ray=f.rays[j];
        const Step* path=f.steps+j*f.samples;
        float slope=-1.e8f;
        float previous=ground;
        int last=origin;
        float r=0.f,g=0.f,b=0.f;
        for(int k=0;k<f.samples;k++) {
            const Step p=path[k];
            if(slope>(f.ceiling-eye)*p.inverse)break;
            const int index=origin+p.offset;
            const U32 cell=f.cells[index];
            const float h=roof(cell), s=(h-eye)*p.inverse;
            if(s>slope) {
                const U32 type=(cell>>16)&255u;
                const bool wall=h>previous+1.2f && type<32u;
                const float ndl=wall?f.cosine[cell>>24]:f.sy;
                if(ndl>.005f) {
                    float bottom=slope;
                    if(wall) {
                        // Sample the shadow just in front of the wall, not
                        // under the height-field roof of the same object.
                        bottom=fmaxf(bottom,(fmaxf(previous,f.shade[last])-eye)*p.inverse);
                    } else if(f.shade[index]>h+.39f)bottom=s;
                    if(bottom<s) {
                        // Solid angle measure d(mu), mu=sin(elevation).
                        const float lo=bottom*invLength(1.f+bottom*bottom);
                        const float hi=s*invLength(1.f+s*s);
                        const float center=.5f*(lo+hi);
                        const float projected=(hi-lo)*sqrtf(fmaxf(0.f,1.f-center*center));
                        const RGB color=f.material[wall?type:(type==32u?32:33)];
                        const float energy=ndl*projected;
                        r+=color.r*energy;
                        g+=color.g*energy;
                        b+=color.b*energy;
                    }
                }
                slope=s;
            }
            previous=h;
            last=index;
        }
        const float horizon=fmaxf(0.f,slope);
        const float vertical=1.f/(1.f+horizon*horizon);
        // Integral of cos(elevation)^2 from the skyline to the zenith,
        // divided by the unoccluded integral pi/4.
        const float side=1.f-(2.f/PI_F)*(atanf(horizon)+horizon*vertical);
        sky+=side;
        sx+=side*ray.x; sz+=side*ray.z;
        cos2+=side*ray.cos2; sin2+=side*ray.sin2;
        up+=vertical;
        red+=r; green+=g; blue+=b;
        const float power=.24f*r+.65f*g+.11f*b;
        bx+=power*ray.x; bz+=power*ray.z;
    }
    const float inv=1.f/float(f.directions);
    const float normalization=inv*(2.f/PI_F);
    const float reflected=.24f*red+.65f*green+.11f*blue;
    const float direct=.5f/fmaxf(.0001f,reflected);
    // Three contiguous RGBA8 volumes, all channels premultiplied by probe
    // validity. Empty probes interpolate through the alpha of the first one.
    f.output[out]=Packed{
        byte01(sky*inv),byte01(.5f+sx*inv*(PI_F*.5f)),
        byte01(.5f+sz*inv*(PI_F*.5f)),255};
    f.output[out+volume]=Packed{
        byte01(.5f+cos2*inv*(4.f/3.f)),byte01(.5f+sin2*inv*(4.f/3.f)),
        byte01(up*inv),byte01(.5f+bx*direct)};
    f.output[out+2*volume]=Packed{
        byte01(sqrtf(fmaxf(0.f,red*normalization*2.5f))),
        byte01(sqrtf(fmaxf(0.f,green*normalization*2.5f))),
        byte01(sqrtf(fmaxf(0.f,blue*normalization*2.5f))),
        byte01(.5f+bz*direct)};
}

#ifdef __CUDACC__
__global__ void sunKernel(Field f) {
    const int i=blockIdx.x*blockDim.x+threadIdx.x;
    if(i<f.width*f.width)sunPass(f,i);
}
__global__ void transportKernel(Field f,int layer) {
    const int i=blockIdx.x*blockDim.x+threadIdx.x;
    if(i<f.size*f.size)transport(f,layer,i);
}
template<class T> T* deviceCopy(const std::vector<T>& v) {
    T* dst=nullptr;
    GPU(cudaMalloc(reinterpret_cast<void**>(&dst),sizeof(T)*v.size()));
    GPU(cudaMemcpy(dst,v.data(),sizeof(T)*v.size(),cudaMemcpyHostToDevice));
    return dst;
}
#endif

int main(int argc,char** argv) {
 try {
    if(argc<3)throw std::runtime_error("Usage: bake midtown.bin midtown.raw [--quick]");
    const auto start=std::chrono::steady_clock::now();
    const auto elapsed=[&]() {
        return std::chrono::duration<double>(std::chrono::steady_clock::now()-start).count();
    };
    const bool quick=argc>3 && std::strcmp(argv[3],"--quick")==0;
    // Double azimuthal density and sample more of the far skyline in the regional pass.
    const bool region=argc==5 && std::strcmp(argv[3],"--region")==0;
    const float datum=region?std::stof(argv[4]):0.f;
    if(!std::isfinite(datum)||datum<0||datum>512)throw std::runtime_error("Invalid region height");
    std::ifstream input(argv[1],std::ios::binary);
    Survey header{};
    if(!input.read(reinterpret_cast<char*>(&header),sizeof(header)))throw std::runtime_error("No input");
    if(std::memcmp(header.magic,"HWGIMAP1",8)||header.width!=3072||header.height!=3072||
       header.guard!=512||header.pixel!=1.f||header.sy<.001f)throw std::runtime_error("Invalid survey");
    std::vector<U32> cells(header.width*header.height);
    if(!input.read(reinterpret_cast<char*>(cells.data()),cells.size()*sizeof(U32)))
        throw std::runtime_error("Incomplete survey");
    float ceiling=0.f;
    for(U32 p:cells)ceiling=std::fmax(ceiling,roof(p));
#ifdef __CUDACC__
    const bool gpu=true;
    cudaDeviceProp properties{}; GPU(cudaGetDeviceProperties(&properties,0));
    std::printf("CUDA %s (compute %d.%d)\n",properties.name,properties.major,properties.minor);
#else
    const bool gpu=false;
    std::puts("CPU reference integrator");
#endif
    const int n=quick?64:(gpu?512:256), levels=quick?8:32, directions=quick?8:(gpu?(region?512:256):32);
    const bool coarse=!gpu || quick;
    std::vector<float> rings;
    for(float d=1.f;d<498.f;) {
        rings.push_back(d);
        const float step=d<32.f?1.f:d<96.f?1.36f:d<205.f?2.75f:4.66f;
        d+=step*(coarse?2.05f:region && d>=32.f?.7f:1.f);
    }
    std::vector<Ray> rays;
    std::vector<Step> steps;
    for(int j=0;j<directions;j++) {
        const float theta=2.f*PI_F*(float(j)+.5f)/float(directions);
        const float x=std::cos(theta),z=std::sin(theta);
        rays.push_back(Ray{x,z,x*x-z*z,2.f*x*z});
        for(float d:rings) {
            const int dx=int(std::round(x*d)),dz=int(std::round(z*d));
            const float dist=std::sqrt(float(dx*dx+dz*dz));
            steps.push_back(Step{dx+dz*int(header.width),1.f/dist});
        }
    }
    // Linear diffuse reflectances grouped by cladding type. Glass has
    // little diffuse return, since its directional component is traced live.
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
    std::vector<float> cosine(256);
    for(int i=0;i<256;i++) {
        const float a=i*PI_F/128.f;
        cosine[i]=std::fmax(0.f,header.sx*std::cos(a)+header.sz*std::sin(a));
    }
    const int span=int(header.width-2*header.guard);
    const float horizontal=std::sqrt(header.sx*header.sx+header.sz*header.sz);
    Field f{};
    f.width=int(header.width); f.guard=int(header.guard);
    f.stride=span/n; f.size=n; f.layers=levels; f.samples=int(rings.size());f.directions=directions;
    f.y0=1.15f+datum; f.dy=4.15f; f.quadratic=.21f;
    f.sx=header.sx/horizontal; f.sz=header.sz/horizontal;
    f.slope=header.sy/horizontal; f.sy=header.sy;
    f.ceiling=ceiling+.25f; f.shadowPitch=quick?9.f:coarse?3.f:1.f;
    std::vector<Packed> light(size_t(n)*n*levels*3);
    std::printf("%u roof patches, %.2fm peak. %d x %d x %d probes, %d directions x %d rings.\n",
        header.features,ceiling,n,n,levels,directions,f.samples);
    std::fflush(stdout);
#ifdef __CUDACC__
    f.cells=deviceCopy(cells); f.rays=deviceCopy(rays);f.steps=deviceCopy(steps);
    f.material=deviceCopy(material); f.cosine=deviceCopy(cosine);
    GPU(cudaMalloc(reinterpret_cast<void**>(&f.shade),cells.size()*sizeof(float)));
    GPU(cudaMalloc(reinterpret_cast<void**>(&f.output),light.size()*sizeof(Packed)));
    sunKernel<<<(int(cells.size())+127)/128,128>>>(f);
    GPU(cudaGetLastError()); GPU(cudaDeviceSynchronize());
#else
    std::vector<float> shadow(cells.size());
    f.cells=cells.data(); f.rays=rays.data();f.steps=steps.data();
    f.material=material.data();f.cosine=cosine.data();
    f.shade=shadow.data();f.output=light.data();
    #pragma omp parallel for schedule(static)
    for(int i=0;i<int(cells.size());i++)sunPass(f,i);
#endif
    std::printf("Sun visibility complete at %.3f s.\n",elapsed());
    for(int layer=0;layer<levels;layer++) {
#ifdef __CUDACC__
        transportKernel<<<(n*n+127)/128,128>>>(f,layer);
        GPU(cudaGetLastError()); GPU(cudaDeviceSynchronize());
#else
        #pragma omp parallel for schedule(dynamic,256)
        for(int i=0;i<n*n;i++)transport(f,layer,i);
#endif
        std::printf("Layer %2d/%d at %6.2f m complete at %.3f s.\n",
          layer+1,levels,double(f.y0+layer*(f.dy+layer*f.quadratic)),elapsed());
        std::fflush(stdout);
    }
#ifdef __CUDACC__
    GPU(cudaMemcpy(light.data(),f.output,light.size()*sizeof(Packed),cudaMemcpyDeviceToHost));
    GPU(cudaFree(f.output)); GPU(cudaFree(f.shade));GPU(cudaFree((void*)f.cells));
    GPU(cudaFree((void*)f.rays)); GPU(cudaFree((void*)f.steps));
    GPU(cudaFree((void*)f.material)); GPU(cudaFree((void*)f.cosine));
#endif
    Result result{};
    std::memcpy(result.magic,"HWGIRAW1",8);
    result.size=n;result.layers=levels;result.directions=directions;result.steps=f.samples;
    result.backend=gpu?1:0;result.groups=3;
    result.x0=header.x0+header.guard+.5f;result.z0=header.z0+header.guard+.5f;result.extent=float(span);
    result.y0=f.y0; result.dy=f.dy; result.quadratic=f.quadratic;
    result.sx=header.sx; result.sy=header.sy; result.sz=header.sz; result.features=header.features;
    std::ofstream output(argv[2],std::ios::binary);
    if(!output.write(reinterpret_cast<const char*>(&result),sizeof(result)) ||
       !output.write(reinterpret_cast<const char*>(light.data()),light.size()*sizeof(Packed)))
        throw std::runtime_error("Output write failed");
    output.close();
    if(!output)throw std::runtime_error("Output close failed");
    std::printf("Saved %zu bytes in %.3f s.\n",sizeof(result)+light.size()*sizeof(Packed),elapsed());
    return 0;
 } catch(const std::exception& e) {
    std::fprintf(stderr,"Bake failed: %s\n",e.what());
    return 1;
 }
}
