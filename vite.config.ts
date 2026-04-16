import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/echarts/') || id.includes('/node_modules/vue-echarts/')) {
            return 'charts'
          }
          return undefined
        }
      }
    }
  },
  worker: {
    format: 'es'
  }
})
