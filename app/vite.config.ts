import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // göreli yollar: GitHub Pages alt dizininde (/tupras-stadium-3d/) ve yerelde aynı derleme çalışır
  base: './',
  plugins: [react()],
})
