import { defineConfig } from 'vite'
// Development fixture only. Avoid watching large offline survey files.
export default defineConfig({
  server:{host:'127.0.0.1',port:3198,strictPort:true,watch:null,hmr:false},
  cacheDir:'work/city/vite',
  optimizeDeps:{include:['three','three/src/extras/Earcut.js','three/addons/utils/BufferGeometryUtils.js','three/addons/geometries/RoundedBoxGeometry.js']}
})
