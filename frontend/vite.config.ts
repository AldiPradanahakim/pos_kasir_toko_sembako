import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/icon-192.png',
        'icons/icon-512.png',
        'logo-toko-hakim.svg',
        'logo-toko-hakim-hitam.svg',
        'favicon.svg',
        'favicon.png',
        'favicon.ico',
        'apple-touch-icon.png',
        'fonts/plus-jakarta-sans-latin.woff2',
      ],
      manifest: {
        name: 'Toko Hakim POS',
        short_name: 'Toko Hakim',
        description: 'Kasir grosir sembako Toko Hakim',
        lang: 'id',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#17603F',
        background_color: '#F4F5F3',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff,woff2}'],
        // Aset OCR (worker + dua varian wasm ~8 MB + data bahasa) TIDAK di-precache:
        // memasang PWA tidak boleh mengunduh 9 MB untuk fitur yang mungkin tidak dipakai.
        // Diambil saat Scan Nota pertama dipakai, lalu disimpan di cache terpisah.
        globIgnores: ['ocr/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Master data pull: always try the network, fall back to the last copy.
            urlPattern: ({ url, request }) => request.method === 'GET' && url.pathname === '/api/sync/pull',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-sync-pull',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 2, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Aset OCR dari origin sendiri: cukup diunduh sekali per perangkat.
            urlPattern: ({ url, request }) => request.method === 'GET' && url.pathname.startsWith('/ocr/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'ocr-assets',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    // Jangan diam-diam pindah ke 5174/5175: kalau 5173 dipakai proses lain (pernah terjadi —
    // Vite proyek Laravel lain dari Laragon), browser tetap membuka 5173 dan menampilkan
    // aplikasi yang salah. Lebih baik gagal terang-terangan saat start.
    strictPort: true,
    proxy: {
      // Backend Express (127.0.0.1:3000, IPv4) mendengarkan di 0.0.0.0:3000. Pakai 127.0.0.1,
      // bukan "localhost", karena Node di mesin ini me-resolve localhost ke ::1 dan proxy gagal.
      // Aplikasi selalu memanggil path relatif /api, jadi origin tetap sama di dev & produksi.
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
    },
  },
});
