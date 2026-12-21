import { defineConfig } from 'vite';

export default defineConfig({
  base: '/sonogram/',
  worker: { format: 'es' },
  build: { target: 'es2022' },
});
