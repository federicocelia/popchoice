import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  devtools: {
    apply: 'serve',
  },

  plugins: [react()],

  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
