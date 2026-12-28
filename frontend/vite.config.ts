import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true } },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        // Split heavy 3D/animation libraries into cacheable chunks (<500 kB each).
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-motion': ['motion/react', 'gsap', 'lenis'],
          'vendor-three': ['three'],
          'vendor-vanta': ['vanta/dist/vanta.fog.min'],
        },
      },
    },
    chunkSizeWarningLimit: 800,
  },
})
