import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { "/api": { target: process.env.ACCESS_URL ?? "http://127.0.0.1:8787", rewrite: p => p.slice(4) } } },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
