import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const prefix = (env.VITE_API_BASE || '/api').replace(/\/+$/, '')
  if (!/^\/[a-zA-Z0-9_/-]+$/.test(prefix)) throw Error('VITE_API_BASE must be a URL path')
  const target = process.env.ACCESS_URL ?? 'http://127.0.0.1:8787'

  return {
    plugins: [react(), tailwindcss()],
    define: { 'import.meta.env.VITE_API_BASE': JSON.stringify(prefix) },
    server: {
      proxy: {
        '/github/': { target },
        ['^' + prefix + '/(profile|prove|compress-web-proof|encrypt|contributions|chain)$']: {
          target,
          rewrite: path => path.slice(prefix.length),
        },
      },
    },
    resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  }
})
