import { defineConfig } from '../apps/web/node_modules/vite/dist/node/index.js';
import react from '../apps/web/node_modules/@vitejs/plugin-react/dist/index.js';
import tailwindcss from '../apps/web/node_modules/@tailwindcss/vite/dist/index.mjs';
import path from 'node:path';

export default defineConfig({
  root: __dirname,
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': path.resolve(__dirname, '../apps/web/src'),
      '@lab': path.resolve(__dirname, './src'),
      // Ensure packages resolved from design-lab/ use apps/web/node_modules
      'react': path.resolve(__dirname, '../apps/web/node_modules/react'),
      'react-dom': path.resolve(__dirname, '../apps/web/node_modules/react-dom'),
      '@tanstack/react-query': path.resolve(__dirname, '../apps/web/node_modules/@tanstack/react-query'),
      'lucide-react': path.resolve(__dirname, '../apps/web/node_modules/lucide-react'),
      'echarts': path.resolve(__dirname, '../apps/web/node_modules/echarts'),
      '@base-ui/react': path.resolve(__dirname, '../apps/web/node_modules/@base-ui/react'),
      'class-variance-authority': path.resolve(__dirname, '../apps/web/node_modules/class-variance-authority'),
      'clsx': path.resolve(__dirname, '../apps/web/node_modules/clsx'),
      'tailwind-merge': path.resolve(__dirname, '../apps/web/node_modules/tailwind-merge'),
    },
  },
  server: {
    port: 5178,
    fs: {
      allow: [path.resolve(__dirname, '..')],
    },
  },
});
