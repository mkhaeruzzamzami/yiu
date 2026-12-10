# KHAEFLOW POS — Checklist Go-Live Produksi

Gunakan daftar periksa ini sebelum menerima trafik produksi dan pembayaran sungguhan. Seluruh item bertanda **[WAJIB]** harus berstatus selesai dan terverifikasi bukti aktualnya.

---

## 1. Konfigurasi Environment Variables & Rotasi Secret [WAJIB]

- [ ] `NODE_ENV=production` dikonfigurasi di Railway Variables.
- [ ] `ALLOW_DB_RESET=false` (atau tidak disetel sama sekali) dikonfigurasi di Railway Variables agar endpoint reset DB terkunci di produksi.
- [ ] `JWT_SECRET` digenerate baru khusus produksi (`openssl rand -base64 48`, minimal 32 karakter, berbeda dari staging/dev/CI).
- [ ] `SUPER_ADMIN_BOOTSTRAP_SECRET` digenerate baru khusus produksi (`openssl rand -base64 32`, minimal 16 karakter) dan akun Super Admin pertama telah di-bootstrap.
- [ ] `DATABASE_URL` mengarah ke instance **Neon Production** dengan `sslmode=require` (bukan branch dev/staging).
- [ ] `APP_URL` disetel ke domain HTTPS produksi final (contoh: `https://pos.domainanda.com`) tanpa trailing slash.
- [ ] `CORS_ALLOWED_ORIGINS` hanya mencantumkan origin produksi resmi (tidak ada `localhost` dan tidak ada wildcard `*`).
- [ ] Tidak ada file `.env` atau kredensial asli di repositori Git (workflow **Gitleaks Secret Scanning** hijau).

## 2. Integrasi Pembayaran Midtrans Produksi [WAJIB]

- [ ] `MIDTRANS_IS_PRODUCTION=true` di Railway Variables.
- [ ] `MIDTRANS_SERVER_KEY` dan `MIDTRANS_CLIENT_KEY` menggunakan **Production Access Keys** (bukan kunci Sandbox `SB-Mid-...`).
- [ ] `MIDTRANS_SIGNATURE_SECRET_KEY` disetel (atau konsisten dengan Production Server Key) untuk verifikasi tanda tangan SHA-512 webhook.
- [ ] **Payment Notification URL** di Midtrans Production Dashboard telah didaftarkan ke:
  `https://<domain-produksi-anda>/api/auth/subscription/webhook/midtrans`
- [ ] Uji transaksi nominal kecil (Rp 10.000 / paket uji) telah dilakukan end-to-end hingga status invoice berubah `PAID` dan tier tenant ter-upgrade secara idempoten.

## 3. Domain HTTPS, Keamanan Jaringan & Header [WAJIB]

- [ ] Custom domain aktif dengan sertifikat **TLS/HTTPS valid** dan redirect otomatis HTTP → HTTPS.
- [ ] Respons header produksi terverifikasi memuat `Strict-Transport-Security` (HSTS), `Content-Security-Policy` (CSP), `X-Content-Type-Options: nosniff`, dan `X-Frame-Options`.
- [ ] Cookie refresh token diverifikasi memiliki atribut `HttpOnly`, `Secure`, dan `SameSite=Lax` (atau `Strict`) pada domain HTTPS produksi.
- [ ] `GET /health` dan `GET /api/health/ready` mengembalikan HTTP `200`.

## 4. Database, Migrasi & Pemeriksaan Akhir `npm run db:audit` [WAJIB]

- [ ] Deploy Railway menggunakan start command `npm run db:migrate:prod && npm start` (advisory lock aktif, tidak ada runtime DDL di produksi).
- [ ] Jalankan pemeriksaan akhir terhadap database produksi (read-only):
  ```bash
  npm run db:check
  npm run db:audit
  ```
- [ ] Hasil `npm run db:audit` menunjukkan:
  - `connectionStatus: "VERIFIED"` & `overallStatus: "PASS"`
  - `foundCount: 30` dari 30 tabel wajib
  - `pgcryptoInstalled: true`
  - `forceRlsTableCount >= 28`
  - `shiftPartialUniqueIndexExists: true`
  - `appendOnlyTriggersFound` memuat `trg_audit_logs_append_only` dan `trg_transaction_audit_trails_append_only`
  - `plaintextOperationalPinCount: 0`
  - `totalOrphans: 0` dan `isUpToDate: true`

## 5. Observabilitas, Logging & Monitoring [WAJIB]

- [ ] `SENTRY_DSN` (backend) dan `VITE_SENTRY_DSN` (frontend) aktif mengarah ke project Sentry produksi dengan `SENTRY_ENVIRONMENT=production`.
- [ ] Uji error terkontrol mengonfirmasi event muncul di Sentry **tanpa** password, token, PIN, atau nomor HP pelanggan/pemilik (`[REDACTED]`).
- [ ] Log Railway menampilkan JSON terstruktur Pino berisi `requestId`, `tenantId`, dan `userId` tanpa kebocoran data sensitif.
- [ ] Alerting aktif untuk: lonjakan error 5xx (Sentry), kegagalan healthcheck (Railway/Uptime monitor), dan temuan keamanan mingguan (GitHub Actions `scheduled-audit.yml` & Dependabot).

## 6. Backup, PITR & Kesiapan Insiden [WAJIB]

- [ ] Neon PITR retention diverifikasi sesuai kebutuhan bisnis (rekomendasi minimal 7–14 hari pada paket Neon berbayar untuk POS finansial).
- [ ] Restore drill non-destruktif pada branch Neon (`docs/RUNBOOK_OPERATIONAL.md` §1.2) telah dilakukan minimal 1x dan lulus `npm run db:audit`.
- [ ] Tim operasional memiliki akses ke [docs/RUNBOOK_OPERATIONAL.md](./RUNBOOK_OPERATIONAL.md) dan daftar kontak eskalasi.

## 7. Gerbang Penilaian Manusia Sebelum Skala Besar [REKOMENDASI KERAS]

- [ ] **Penetration Test Eksternal (Independen)**: Lakukan uji penetrasi black-box & grey-box terhadap autentikasi, isolasi multi-tenant, manipulasi harga/stok/refund, dan webhook Midtrans sebelum menerima volume transaksi & pembayaran sungguhan dalam skala besar.
- [ ] **Kepatuhan Privasi & Retensi Data**: Pastikan kebijakan privasi pelanggan/merchant dan retensi arsip keuangan sesuai regulasi yang berlaku (UU PDP Indonesia & ketentuan perpajakan).
- [ ] **Uji Beban (Load Testing)**: Simulasikan jam sibuk (*peak hours*) multi-outlet bersamaan terhadap Neon connection pool & Railway instance untuk memastikan ukuran compute memadai.
