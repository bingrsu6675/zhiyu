import {defineConfig} from 'vite'

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: {deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.venv/**', '**/data/**', '**/*.sqlite*', '**/*.log']},
    proxy: {
      '/api': {target: 'http://127.0.0.1:' + (process.env.ZHIYU_PORT || '8877'), changeOrigin: false}
    }
  }
})
