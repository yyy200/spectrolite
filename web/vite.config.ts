import { defineConfig } from 'vite';

export default defineConfig({
  base: '/spectrolite/',
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    rolldownOptions: { input: ['index.html', 'how-it-was-built/index.html'] },
  },
});
