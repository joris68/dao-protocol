import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

const prefix = (process.env.VITE_API_BASE || "/api").replace(/\/+$/, "")
if (!/^\/[a-zA-Z0-9_/-]+$/.test(prefix)) throw Error("VITE_API_BASE must be a URL path")

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/github/': { target: process.env.ACCESS_URL ?? 'http://127.0.0.1:8787' },
      ['^' + prefix + '/(profile|prove|compress-web-proof|encrypt|contributions|chain)$']: {
        target: process.env.ACCESS_URL ?? 'http://127.0.0.1:8787',
        rewrite: path => path.slice(prefix.length),
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
