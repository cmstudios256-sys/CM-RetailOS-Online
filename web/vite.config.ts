import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import fs from 'fs'
import path from 'path'

const appVersion = (JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as { version: string }).version

function stampServiceWorkerVersion() {
  return {
    name: 'stamp-service-worker-version',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist')
      const swPath = path.join(distDir, 'service-worker.js')
      if (!fs.existsSync(swPath)) return
      const assetsDir = path.join(distDir, 'assets')
      const precacheAssets = fs.existsSync(assetsDir)
        ? fs.readdirSync(assetsDir)
          .filter(name => name.endsWith('.js') || name.endsWith('.css'))
          .sort()
          .map(name => `/assets/${name}`)
        : []
      const buildStamp = Date.now().toString(36)
      const content = fs.readFileSync(swPath, 'utf8')
      const updated = content
        .replace(
          /const CACHE_NAME = ['"][^'"]+['"]/,
          `const CACHE_NAME = 'cm-retailos-shell-${buildStamp}'`,
        )
        .replace(
          /const PRECACHE_ASSETS = \[\]/,
          `const PRECACHE_ASSETS = ${JSON.stringify(precacheAssets)}`,
        )
      fs.writeFileSync(swPath, updated, 'utf8')
    },
  }
}

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'stamp-app-version-in-html',
      transformIndexHtml(html) {
        return html.replaceAll('__APP_VERSION__', appVersion)
      },
    },
    stampServiceWorkerVersion(),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-vue': ['vue'],
          'vendor-charts': ['chart.js', 'vue-chartjs'],
          'vendor-icons': ['@lucide/vue'],
        },
      },
    },
  },
  server: {
    port: 5180,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
})
