import { defineConfig } from 'vite';

// Relative base so the built site works at any URL (GitHub Pages user or project site).
// es2022 so main.js can wait for the terminal font with a top-level await.
export default defineConfig({ base: './', build: { target: 'es2022' } });
