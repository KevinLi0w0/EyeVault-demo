import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// start.sh exports VITE_API_TARGET so BACKEND_PORT can be overridden without
// editing this file. Both dev and preview use the same proxy.
const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:8000'
const proxy = { '/api': apiTarget }

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy,
  },
  preview: {
    port: 4173,
    proxy,
  },
})