import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // GitHub Pages project site: https://originsoflate.xyz/sandworm/
  base: '/sandworm/',
  plugins: [react(), tailwindcss()],
  build: {
    // three.js alone is ~540 kB minified; that chunk is expected to be large
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // three.js is ~700 kB and changes far less often than the game code;
        // a separate chunk keeps it cached across deploys.
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }],
        },
      },
    },
  },
})
