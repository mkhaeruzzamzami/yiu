# Security Summary

Proyek **KHAEFLOW POS** telah diperkuat dari Fase 1 hingga Fase 7 untuk kelayakan produksi di Railway dan perlindungan berlapis terhadap celah HTTP headers, autentikasi/autorisasi, manajemen secret, pembayaran Midtrans, konsistensi data, dan observabilitas:

1. **Fase 1 — Security Headers & HTTP Hardening (`server.ts`)**:
   - Memasang `helmet` sebelum seluruh route dengan `Strict-Transport-Security` (`max-age=31536000; includeSubDomains`), `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, dan menyembunyikan `X-Powered-By`.
   - Menerapkan `Content-Security-Policy` ketat yang mengizinkan origin tepercaya (Google Fonts, Midtrans Snap Sandbox & Production, Sentry ingest, `blob:`/`data:` untuk struk & service worker PWA) serta endpoint pelaporan `/api/csp-report`.
   - Menambahkan middleware `Permissions-Policy` yang mematikan `camera=(), microphone=(), geolocation=()` namun tetap mengizinkan `bluetooth=(self), usb=(self), serial=(self)` untuk printer thermal kasir (`printerService.ts`).
   - Mengaktifkan `app.set('trust proxy', 1)` untuk akurasi IP di balik reverse proxy Railway, memasang `express-rate-limit` global (`/api`) dan ketat pada endpoint login, registrasi, bootstrap Super Admin, serta webhook Midtrans, dan menurunkan batas body JSON global dari `10mb` menjadi `512kb` (`5mb` khusus `/api/sync`).
   - Mengubah handler `uncaughtException` agar mem-flush event ke Sentry (`await flushServerMonitoring(2000)`) lalu melakukan `process.exit(1)` agar container di-restart bersih oleh Railway.

2. **Fase 2 — Konfigurasi & Secret (`server.ts`, `src/server/middleware/auth.ts`, `src/server/routes/superadmin.ts`, `.env.example`)**:
   - `validateEnvironment()` kini **fail-fast** di mode produksi jika `NODE_ENV !== 'production'`, `JWT_SECRET` kosong / `< 32` karakter / memakai nilai default `.env.example`, `SUPER_ADMIN_BOOTSTRAP_SECRET` kosong / `< 16` karakter, atau `DATABASE_URL` belum dikonfigurasi.
   - Menghapus fallback statis `'khaeflow-saas-secure-jwt-secret-key-32chars'` dari runtime produksi & development (menggunakan secret acak ephemeral per-proses 48-byte di development).
   - Membandingkan `SUPER_ADMIN_BOOTSTRAP_SECRET` secara *constant-time* menggunakan `crypto.timingSafeEqual` di `src/server/routes/superadmin.ts`.
   - Mengganti seluruh nilai contoh di `.env.example` dengan placeholder `CHANGE_ME_...` dan petunjuk `openssl rand -base64 48`.

3. **Fase 3 — Auth & Autorisasi (`src/server/middleware/auth.ts`, `src/server/routes/auth.ts`, `src/server/db/schema.ts`)**:
   - **Verifikasi Token Berbasis DB + Cache TTL 30 Detik**: `authenticateToken` kini mengecek user secara otoritatif ke tabel `users` di PostgreSQL (dengan cache 30 detik yang di-invalidate otomatis saat deaktivasi/ubah role/logout), menolak user yang `isActive === false` atau `tokenVersion` usang, dan selalu mengisi `req.user` (`role`, `tenantId`, `assignedOutletIds`) dari database.
   - **Masa Berlaku Token & Pencabutan Sesi**: Memangkas masa berlaku JWT dari `7d` menjadi `8h`, menambahkan kolom `token_version` pada tabel `users`, mengirim cookie `HttpOnly; SameSite=Strict; Secure`, dan menyediakan endpoint `POST /api/auth/logout`.
   - **Hashing PIN Operasional**: `operationalPin` kini di-hash dengan bcrypt sebelum disimpan, **tidak pernah** dikirim kembali ke client pada payload user (`sanitizeUserForCaller`), dan diverifikasi di server melalui `POST /api/auth/verify-pin` (dengan migrasi otomatis untuk PIN lama).
   - **Rate Limit Login IP + Akun & UUID Kriptografis**: Rate limiter login menggabungkan `clientIp + emailOrPhone` sehingga penyerang dari IP lain tidak dapat mengunci akun korban, mencatat kegagalan login ke `audit_logs`, menolak password lemah umum (`12345678`, `password`, dll.), serta mengganti `Math.random().toString(36)` dengan `crypto.randomUUID()`.

4. **Fase 4 — Pembayaran Midtrans (`src/server/routes/subscription.ts`, `src/server/db/schema.ts`, `src/server/db/index.ts`)**:
   - **Fail-Closed Webhook**: Endpoint `POST /api/auth/subscription/webhook/midtrans` menolak request dengan `503` jika `MIDTRANS_SERVER_KEY`/`MIDTRANS_SIGNATURE_SECRET_KEY` tidak terkonfigurasi dan `401` jika `signature_key` tidak valid.
   - **Verifikasi Silang & Validasi Nominal**: Memverifikasi kecocokan `gross_amount` dengan harga resmi paket/invoice serta melakukan pengecekan status ke Midtrans Core API (`/v2/{order_id}/status`) sebelum mengaktifkan paket.
   - **Persistensi Database & Idempotensi**: Memindahkan penyimpanan invoice langganan dari array memori ke tabel PostgreSQL `subscription_invoices` dengan constraint unik pada `invoice_number`, serta mengekstrak seluruh route langganan & Midtrans ke modul terpisah `src/server/routes/subscription.ts`.

5. **Fase 5, 6 & 7 — Konsistensi Data, Kualitas Kode, Logging Terstruktur & Operasional**:
   - Mengaktifkan `"noImplicitAny": true` di `tsconfig.json`, mengganti nama paket menjadi `"khaeflow-pos"`, dan menambahkan konfigurasi `.github/dependabot.yml`.
   - Menambahkan logger terstruktur `pino` (`src/server/utils/logger.ts`) dengan redaksi otomatis pada header otorisasi, cookie, password, PIN, dan token.
   - Menyembunyikan detail skema internal (`driver`, `missingTables`, `latencyMs`) dari endpoint publik `/api/health`.

## PoC Verification

Seluruh perbaikan keamanan diverifikasi secara otomatis melalui suite pengujian `src/server/__tests__/ci_pipeline.test.ts` dan `src/server/__tests__/transactions.test.ts`:
- **PoC 1 (Security Headers & Sanitized Health Check)**: Memverifikasi keberadaan `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, ketiadaan `X-Powered-By`, serta ketiadaan kebocoran nama driver/tabel pada `/api/health`.
- **PoC 2 (Fail-Closed Midtrans Webhook)**: Mengirim payload `settlement` palsu tanpa kunci server (`503`) dan dengan signature palsu (`401`) — keduanya ditolak tanpa mengubah tier langganan tenant.
- **PoC 3 (Hashed Operational PIN & Zero Client Exposure)**: Membuat staf dengan `operationalPin: '7531'`, memastikan field `operationalPin` tidak pernah dikembalikan pada response `/api/auth/add-employee` maupun `/api/auth/login`, dan memverifikasi PIN via `POST /api/auth/verify-pin` (`401` untuk PIN salah, `200` untuk PIN benar).
- **PoC 4 (Immediate Token Revocation on Deactivation & Logout)**: Menonaktifkan staf via `/api/auth/employees/:id/deactivate` dan memanggil `/api/auth/logout`, lalu memastikan token JWT yang masih belum expired langsung ditolak (`403` / `401`) pada `/api/auth/me`.
