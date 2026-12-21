// Highwire. Local visibility integral for fine creases. Ray lengths in metres.
// The motion-dependent body occlusion stays in the runtime skin shader.
#include <cuda_runtime.h>
#include <cstdio>
#include <cmath>
#include <cstdint>
#include <vector>
#include <fstream>
#include <stdexcept>
#include <algorithm>
using U=uint32_t;
using V=float3;
struct Tri{V a,e,f,lo,hi;};
#define GPU(x) do{cudaError_t e=(x);if(e!=cudaSuccess)throw std::runtime_error(cudaGetErrorString(e));}while(0)
#define HD __host__ __device__ __forceinline__
HD V sub(V a,V b){return {a.x-b.x,a.y-b.y,a.z-b.z};}
HD V add(V a,V b){return {a.x+b.x,a.y+b.y,a.z+b.z};}
HD V mul(V a,float s){return {a.x*s,a.y*s,a.z*s};}
HD V cross3(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
HD float dp(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
HD V unit(V a){return mul(a,1.f/sqrtf(fmaxf(dp(a,a),1e-18f)));}
HD V lower(V a,V b){return {fminf(a.x,b.x),fminf(a.y,b.y),fminf(a.z,b.z)};}
HD V upper(V a,V b){return {fmaxf(a.x,b.x),fmaxf(a.y,b.y),fmaxf(a.z,b.z)};}
constexpr float radius=.036f;
constexpr int threads=256, samples=4096;
__device__ float trace(const Tri &t,V o,V d,float best){
 V p=cross3(d,t.f);float det=dp(t.e,p);
 if(fabsf(det)<1e-11f)return best;
 float inv=1.f/det;V w=sub(o,t.a);
 float u=dp(w,p)*inv;if(u<0||u>1)return best;
 V q=cross3(w,t.e);float v=dp(d,q)*inv;
 if(v<0||u+v>1)return best;
 float r=dp(t.f,q)*inv;
 return r>.000035f?fminf(best,r):best;
}
// Bounded shared chunks avoid truncating crowded regions such as the lens rims.
__global__ void visibility(const V* pos,const V* norm,const Tri* tri,U count,uchar2* out){
 const U i=blockIdx.x,j=threadIdx.x;
 V n=unit(norm[i]),o=add(pos[i],mul(n,.00024f));
 V t=unit(cross3(n,fabsf(n.y)>.95f?V{1,0,0}:V{0,1,0})),b=cross3(n,t);
 __shared__ U ids[1024],total;
 __shared__ float sums[2][threads];
 float nearV=0,wideV=0;
 V rays[samples/threads];float hit[samples/threads];
 for(U k=0;k<samples/threads;k++){
   U m=k*threads+j;
   float r=(m+.5f)/samples,theta=2.39996322973f*m;
   rays[k]=add(mul(n,sqrtf(1-r)),mul(add(mul(t,cosf(theta)),mul(b,sinf(theta))),sqrtf(r)));
   hit[k]=radius;
 }
 for(U start=0;start<count;start+=1024){
   if(j==0)total=0;
   __syncthreads();
   for(U id=start+j;id<count&&id<start+1024;id+=threads){
     V v=sub(o,upper(tri[id].lo,lower(tri[id].hi,o)));
     if(dp(v,v)<=radius*radius)ids[atomicAdd(&total,1u)]=id;
   }
   __syncthreads();
   for(U h=0;h<total;h++){
     const Tri &a=tri[ids[h]];
     for(int k=0;k<samples/threads;k++)hit[k]=trace(a,o,rays[k],hit[k]);
   }
   __syncthreads();
 }
 for(int k=0;k<samples/threads;k++){
   float w=fminf(1,hit[k]/.006f),z=hit[k]/radius;
   nearV+=w*(2-w);wideV+=z*(2-z);
 }
 sums[0][j]=nearV;sums[1][j]=wideV;
 __syncthreads();
 for(U s=threads/2;s;s/=2){
   if(j<s){sums[0][j]+=sums[0][j+s];sums[1][j]+=sums[1][j+s];}
   __syncthreads();
 }
 if(j==0)out[i]=make_uchar2((unsigned char)(255*sums[0][0]/samples+.5f),(unsigned char)(255*sums[1][0]/samples+.5f));
}
template<typename T>T* upload(std::vector<T>& v){
 T* ptr=nullptr;GPU(cudaMalloc((void**)&ptr,v.size()*sizeof(T)));
 GPU(cudaMemcpy(ptr,v.data(),v.size()*sizeof(T),cudaMemcpyHostToDevice));return ptr;
}
int main(){
 try{
   std::ifstream in("bind.dat",std::ios::binary);
   U header[4];if(!in.read((char*)header,16)||header[0]!=0x314f4148||!header[2]||header[2]>65535||header[3]!=112396)throw std::runtime_error("mesh");
   U count=header[2],nt=header[3];std::vector<V> p(count),n(count);
   std::vector<uint16_t> indices(nt*3);std::vector<Tri> tri;
   if(!in.read((char*)p.data(),12*count)||!in.read((char*)n.data(),12*count)||!in.read((char*)indices.data(),6*nt))throw std::runtime_error("data");
   for(U j=0;j<nt;j++){
     V a=p.at(indices[3*j]),b=p.at(indices[3*j+1]),c=p.at(indices[3*j+2]);
     tri.push_back({a,sub(b,a),sub(c,a),lower(a,lower(b,c)),upper(a,upper(b,c))});
   }
   std::vector<uchar2> result(count);
   auto dp0=upload(p),dn=upload(n);auto dt=upload(tri);auto dst=upload(result);
   visibility<<<count,threads>>>(dp0,dn,dt,nt,dst);
   GPU(cudaGetLastError());GPU(cudaDeviceSynchronize());
   GPU(cudaMemcpy(result.data(),dst,count*2,cudaMemcpyDeviceToHost));
   U cavities=0;for(auto v:result){if(v.x<v.y)throw std::runtime_error("support");cavities+=v.y<242;}
   if(!cavities||cavities==count)throw std::runtime_error("range");
   std::printf("%u vertices, %u triangles, %d samples per vertex, %u creases\n",count,nt,samples,cavities);
   header[3]=samples;
   std::ofstream file("suit.ao",std::ios::binary);file.write((char*)header,16);file.write((char*)result.data(),2*count);file.close();
   return !file;
 }catch(const std::exception& e){std::fprintf(stderr,"%s\n",e.what());return 1;}
}
