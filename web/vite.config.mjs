import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  server: {
    host: '127.0.0.1',
    proxy: mode === 'demo' ? undefined : {
      '/api': { target: 'http://127.0.0.1:' + (process.env.API_PORT || 3001) }
    }
  }
}))
