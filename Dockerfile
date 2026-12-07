# Image aplikasi POS Toko Hakim: API Express + hasil build frontend dalam satu origin.
#
# Context build HARUS root repo (bukan backend/), karena tahap build butuh folder frontend/:
#   docker build -t pos-hakim-app .
#
# Tata letak di image mengikuti kode, bukan selera:
#   backend/src/app.js:29  root = folder backend
#   backend/src/app.js:111 dist = root/../frontend/dist
# Jadi di image wajib ada /app/backend/src/app.js dan /app/frontend/dist.

# ---------- stage 1: bangun frontend ----------
# Stage ini hanya menghasilkan frontend/dist lalu dibuang seluruhnya (node_modules, source, cache).
FROM node:22-alpine AS build
WORKDIR /build/frontend

# Jaring pengaman: playwright ada di devDependencies frontend. Versi ini belum punya postinstall,
# tapi bila suatu saat ditambahkan, build tidak boleh tiba-tiba mengunduh ~400 MB browser.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# Manifest dulu, source belakangan: layer `npm ci` hanya diulang bila dependensi berubah.
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

# public/ocr (8,8 MB) ikut: Vite menyalinnya ke dist dan app.js menyajikan /ocr/* dari sana.
COPY frontend/ ./
RUN npm run build

# ---------- stage 2: runtime ----------
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./
# --omit=dev: express, pg, bcryptjs, dotenv (semuanya JS murni, aman di Alpine/musl).
# cache clean di RUN yang sama supaya cache npm tidak tertinggal di layer.
RUN npm ci --omit=dev && npm cache clean --force

COPY backend/src ./src
# scripts + migrations wajib ada agar container sekali pakai bisa menjalankan
# `npm run migrate` / `npm run seed` dengan image yang sama.
COPY backend/scripts ./scripts
COPY backend/migrations ./migrations

# Satu-satunya artefak dari stage 1. Tujuan harus /app/frontend/dist, bukan /app/backend/dist.
COPY --from=build /build/frontend/dist /app/frontend/dist

# Bukan root. Aplikasi tidak menulis ke disk, jadi kepemilikan file oleh root tidak menghalangi.
USER node

EXPOSE 3000

# Endpoint /api/health ada di app.js:88 dan tidak menyentuh database.
# wget tersedia di Alpine (busybox), jadi tidak perlu memasang curl.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

# Exec form: Node jadi PID 1 dan menerima SIGTERM yang ditangani server.js:14-16.
# `npm start` akan menyisipkan npm sebagai PID 1 yang tidak meneruskan sinyal dengan andal.
CMD ["node", "src/server.js"]
