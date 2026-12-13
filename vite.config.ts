import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves project sites under /<repo>/, so the build accepts an
// explicit base; local development keeps the site at the root.
export default defineConfig({
  base: process.env.JSA_BASE ?? '/',
  plugins: [react()],
});
