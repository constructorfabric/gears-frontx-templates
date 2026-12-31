import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Browser chart spec only: builds and serves browser/index.html. Not part of the template.
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { host: '127.0.0.1', port: 5298, strictPort: true },
  preview: { host: '127.0.0.1', port: 5298, strictPort: true },
  build: { outDir: 'dist' },
});
