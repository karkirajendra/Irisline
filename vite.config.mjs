import { copyFileSync, mkdirSync } from 'node:fs'
import { defineConfig } from 'vite'
mkdirSync('public/ort', { recursive: true })
for (const file of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'])
  copyFileSync('node_modules/onnxruntime-web/dist/' + file, 'public/ort/' + file)
export default defineConfig({ base: './', server: { host: '127.0.0.1' }, build: { sourcemap: false } })
