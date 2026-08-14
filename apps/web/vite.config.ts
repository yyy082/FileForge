import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// dev 模式下把 /api 代理到本地 server,前端无需处理跨域
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
})
