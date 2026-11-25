import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { contentSecurityPolicy } from './csp.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    // Production builds only: adds the Content-Security-Policy <meta> to index.html (csp.js).
    // VITE_CSP=off skips it.
    contentSecurityPolicy(loadEnv(mode, import.meta.dirname, 'VITE_')),
  ],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    // The three local addresses of the product (src/config/surfaces.js): localhost is the site,
    // app.localhost the app, admin.localhost the admin panel, all on this one dev server.
    // The ngrok hosts let the dev site be opened through a tunnel (the address changes every run).
    allowedHosts: ['.localhost', '.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app'],
    // Sends /api calls to the local backend from whichever of those addresses the page is on,
    // so one tunnel serves both the site and the API. The browser's Origin header is passed
    // on untouched: the backend uses it to tell the three addresses apart.
    proxy: { '/api': { target: 'http://localhost:5001', changeOrigin: true } },
  },
}))
