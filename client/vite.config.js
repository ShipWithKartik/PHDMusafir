import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Large third-party libraries get their own long-cached chunks, so the app
// code can change without forcing visitors to re-download them.
const VENDOR_CHUNKS = {
  'vendor-react': ['react', 'react-dom', 'react-router', 'react-router-dom', 'scheduler'],
  'vendor-motion': ['framer-motion', 'motion-dom', 'motion-utils'],
  'vendor-maps': ['react-simple-maps', 'd3-geo', 'd3-zoom', 'd3-selection', 'd3-array', 'topojson-client'],
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          for (const [chunk, pkgs] of Object.entries(VENDOR_CHUNKS)) {
            if (pkgs.some((p) => id.includes(`/node_modules/${p}/`))) return chunk
          }
          return undefined
        },
      },
    },
  },
})
