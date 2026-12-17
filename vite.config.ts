import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [
        { name: 'vue', test: /node_modules[\\/](?:@vue|vue)[\\/]/ },
        { name: 'naive', test: /node_modules[\\/]naive-ui[\\/]/ },
      ] } }
    }
  }
})
