import { defineConfig } from 'vite'
export default defineConfig({
  server:{
    watch:{ignored:['**/public/geo/**','**/public/roofs/**','**/public/elevation/**','**/public/street/air/**',process.cwd()+'/work/**','**/artifacts/**']},
    fs: { strict:true, deny:['.env','.env.*','**/*.{crt,pem}','**/.git/**','**/work/npm-cache/**'] }
  },
  worker:{format:'es'},
  build:{target:'es2022',copyPublicDir:false,assetsInlineLimit:8192,chunkSizeWarningLimit:1000},
  optimizeDeps:{include:['three','three/addons/loaders/GLTFLoader.js']}
})
