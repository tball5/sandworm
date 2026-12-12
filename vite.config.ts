import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // GitHub Pages project site: https://originsoflate.xyz/sandworm/
  base: '/sandworm/',
  plugins: [react(), tailwindcss()],
})
