# KHAEFLOW POS — Multi-Tenant Coffee Shop Point of Sale & Workforce SaaS

KHAEFLOW POS adalah aplikasi SaaS Point of Sale (POS) multi-tenant untuk operasional coffee shop modern dengan dukungan **offline-first POS**, kontrol transaksi & audit trail, manajemen bahan baku/resep, shift kasir, absensi, jadwal, payroll, serta billing langganan Midtrans.

Dibangun menggunakan **React 19 + Vite + Tailwind CSS v4 + Dexie (IndexedDB)** di frontend dan **Express + TypeScript (Strict) + Drizzle ORM + Neon Serverless PostgreSQL** di backend, siap untuk deployment produksi di **Railway**.

---

## 1. Prasyarat & Setup Pengembangan Lokal

### Prasyarat
- **Node.js >= 22.0.0** (`npm` sebagai satu-satunya package manager resmi — gunakan `package-lock.json`).
- **PostgreSQL 16+** atau instance **Neon Serverless PostgreSQL**.

### Langkah Setup Cepat
```bash
# 1. Clone repositori & install dependensi dari lockfile
npm ci

# 2. Salin template environment variables
cp .env.example .env

# 3. Isi DATABASE_URL, JWT_SECRET, dan SUPER_ADMIN_BOOTSTRAP_SECRET di file .env
#    Generate secret acak aman:
openssl rand -base64 48

# 4. Jalankan seluruh migrasi Drizzle (0000 - 0010) & verifikasi skema
npm run db:migrate
npm run db:check

# 5. Jalankan server pengembangan (Express API + Vite middleware di port 3000)
npm run dev
```

Aplikasi akan berjalan di `http://localhost:3000`.

---

## 2. Arsitektur Modular Kode

Struktur aplikasi dipisahkan secara tegas untuk menjaga keterbacaan, pengujian, dan keamanan finansial:

- **Shared Domain & Integer Money (`src/shared/`)**:
  - `money.ts`: Perhitungan uang berbasis **integer Rupiah murni** (basis points untuk persentase pajak/service/diskon, milli-units untuk kuantitas bahan baku pecahan) agar bebas kesalahan pembulatan IEEE-754 float.
  - `contracts.ts`: Skema validasi **Zod** dan tipe request/response bersama.
- **Backend Berlapis (`src/server/`)**:
  - `routes/`: Layer HTTP tipis (validasi Zod, auth/RBAC middleware, pemetaan status HTTP).
  - `services/`: Logika bisnis (`authService`, `tokenService`, `subscriptionService`, `midtransService`, `transactionService`, `syncService`, `userSanitizer`).
  - `repositories/`: Akses PostgreSQL/Drizzle terisolasi tenant (`forTenant`, `withTenantTransaction`, `withSystemTransaction`) dengan submodul khusus untuk `auth`, `subscription`, `transactions`, dan `sync`.
  - `middleware/`: Autentikasi JWT/refresh-token, RBAC, rate limiter persisten DB (`rate_limit_buckets`), dan security headers.
- **Frontend Offline-First Store (`src/services/store.ts` & `src/services/store/`)**:
  - Orkes repositori client (`KhaeflowRepository`) yang didelegasikan ke 13 modul domain terfokus (`storage`, `outboxQueue`, `cloudSync`, `authSession`, `outletEmployeeActions`, `catalogActions`, `starterPack`, `assetActions`, `posShiftActions`, `attendanceIncidentActions`, `payrollScheduleActions`, `cfdAuditActions`, `types`).

---

## 3. Variabel Lingkungan Wajib (Environment Variables)

Jangan pernah menuliskan nilai secret asli ke repositori Git atau file `.env.example`. Hasilkan secret kriptografis menggunakan `openssl rand -base64 48`.

| Nama Variabel | Status | Deskripsi & Aturan Keamanan |
| :--- | :--- | :--- |
| `NODE_ENV` | **Wajib** | `development`, `test`, atau `production`. Wajib `production` saat deploy live. |
| `DATABASE_URL` | **Wajib** | Connection string PostgreSQL (`postgresql://user:pass@host/db?sslmode=require`). |
| `JWT_SECRET` | **Wajib** | Kunci penandatanganan access JWT. **Minimal 32 karakter acak**. Server menerapkan fail-fast jika kosong atau masih memakai placeholder. |
| `SUPER_ADMIN_BOOTSTRAP_SECRET` | **Wajib** | Kunci one-time lock untuk inisialisasi Super Admin pertama. **Minimal 16 karakter acak**. |
| `APP_URL` | **Wajib** | URL publik aplikasi produksi (contoh: `https://khaeflow.up.railway.app`), dipakai untuk CORS & callback URL. |
| `CORS_ALLOWED_ORIGINS` | Opsional | Daftar origin tambahan dipisahkan koma (jangan pernah memakai wildcard `*`). |
| `MIDTRANS_IS_PRODUCTION` | **Wajib (Billing)** | `false` untuk Sandbox, `true` untuk Production live. |
| `MIDTRANS_SERVER_KEY` | **Wajib (Billing)** | Server Key Midtrans (`Settings -> Access Keys`). Hanya diakses di backend. |
| `MIDTRANS_CLIENT_KEY` | **Wajib (Billing)** | Client Key Midtrans untuk popup Snap Checkout di frontend. |
| `MIDTRANS_SIGNATURE_SECRET_KEY` | Opsional | Signature Secret Key khusus verifikasi SHA-512 webhook Midtrans (jika berbeda dari Server Key). |
| `SENTRY_DSN` / `VITE_SENTRY_DSN` | Opsional | DSN Sentry untuk pemantauan error backend & frontend. |
| `SENTRY_ENVIRONMENT` / `VITE_SENTRY_ENVIRONMENT` | Opsional | Nama environment pelaporan Sentry (mis. `production`, `staging`). |
| `ALLOW_DB_RESET` | **Wajib `false` di Prod** | Safety gate untuk endpoint reset DB Super Admin. Wajib `"false"` di produksi. |

---

## 4. Migrasi Database & Verifikasi Skema (30 Tabel + FORCE RLS + Append-Only Audit)

Skema PostgreSQL dikelola melalui migrasi SQL berurutan di `drizzle/migrations/` (`0000` hingga `0010`):
- `0000`–`0004`: Skema inti POS multi-tenant, stok resep, workforce/payroll/jadwal, transaction history control, token version & kontrol pembayaran.
- `0005` & `0009`: Hardening `subscription_invoices` (unique index `invoice_number` & penyelarasan kolom warisan).
- `0006`: Tabel `refresh_tokens`, `token_version`, dan ekstensi `pgcrypto` untuk hashing `operational_pin`.
- `0007`: Tabel `rate_limit_buckets` untuk rate limiter persisten lintas restart.
- `0008`: Tabel `suspended_emails`, partial unique index anti-double-open-shift (`idx_cash_shifts_one_open_per_employee_outlet`), serta **PostgreSQL Row-Level Security (`ENABLE` + `FORCE RLS`) pada 28 tabel tenant**.
- `0010`: Konsolidasi DDL produksi (zero runtime `CREATE TABLE` di produksi) dan **trigger append-only (`trg_audit_logs_append_only`, `trg_transaction_audit_trails_append_only`)** yang memblokir `UPDATE`/`DELETE` pada tabel audit.

Total skema mencakup **30 tabel** (28 tabel tenant-scoped ber-`FORCE RLS` + 2 tabel sistem: `rate_limit_buckets`, `suspended_emails`).

```bash
# Menjalankan seluruh migrasi Drizzle (dengan PostgreSQL advisory lock)
npm run db:migrate

# Versi produksi tanpa tsx devDependency (menjalankan dist/migrate.js)
npm run db:migrate:prod

# Memverifikasi koneksi, role DB (wajib rolsuper=false & rolbypassrls=false), 30 tabel, dan kesiapan DB
npm run db:check

# Audit read-only menyeluruh (30 tabel, 28 FORCE RLS, trigger append-only, pgcrypto, PIN)
npm run db:audit
```

> **Catatan:** Jangan mengubah file migrasi historis `0000`–`0010` yang sudah diterapkan. Perubahan skema baru harus dibuat melalui migrasi aditif baru (`npm run db:generate`).

### Pembuatan Role Database Aplikasi Tanpa `BYPASSRLS` / `SUPERUSER` (Wajib untuk Produksi)

Di PostgreSQL (termasuk Neon), role owner bawaan (seperti `neondb_owner` atau `postgres`) sering memiliki atribut `BYPASSRLS` (`rolbypassrls = true`) atau `SUPERUSER` (`rolsuper = true`). Sekalipun tabel menggunakan `FORCE ROW LEVEL SECURITY`, PostgreSQL **tetap melewati RLS** apabila role koneksi memiliki `BYPASSRLS` atau `SUPERUSER`.

Oleh karena itu, startup produksi (`verifyDatabaseConnectivity`) dan `npm run db:check` akan **menolak/gagal (`exit 1`)** jika `current_user` memiliki `rolbypassrls = true` atau `rolsuper = true`.

Jalankan perintah SQL berikut sebagai database owner (`neondb_owner` / admin) setelah menjalankan `npm run db:migrate` untuk membuat role runtime aplikasi khusus (`khaeflow_app`):

```sql
-- 1. Buat role aplikasi khusus TANPA hak SUPERUSER maupun BYPASSRLS
CREATE ROLE khaeflow_app WITH
  LOGIN
  PASSWORD 'GANTI_DENGAN_PASSWORD_ACAK_KUAT'
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOBYPASSRLS;

-- 2. Berikan hak koneksi ke database dan penggunaan schema public
GRANT CONNECT ON DATABASE neondb TO khaeflow_app;
GRANT USAGE ON SCHEMA public TO khaeflow_app;

-- 3. Berikan hak DML (SELECT, INSERT, UPDATE, DELETE) pada seluruh tabel & sequence di schema public
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO khaeflow_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO khaeflow_app;

-- 4. Pastikan tabel baru dari migrasi berikutnya juga otomatis dapat diakses oleh khaeflow_app
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO khaeflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO khaeflow_app;

-- 5. Verifikasi bahwa rolsuper = false dan rolbypassrls = false
SELECT rolname, rolsuper, rolbypassrls
FROM pg_roles
WHERE rolname = 'khaeflow_app';
```

Gunakan connection string `khaeflow_app` pada variabel `DATABASE_URL` aplikasi runtime, dan gunakan role owner hanya saat menjalankan DDL migrasi (`npm run db:migrate`).

---

## 5. Panduan Deployment ke Railway

1. **Hubungkan Repositori GitHub** di Railway Dashboard dan buat service aplikasi Node.js.
2. **Konfigurasi Environment Variables** di **Railway → Service → Variables**:
   - Atur seluruh variabel **Wajib** dari tabel Bagian 3 (`NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `SUPER_ADMIN_BOOTSTRAP_SECRET`, `APP_URL`, kunci Midtrans, dan `ALLOW_DB_RESET=false`).
3. **Build & Start Command** (juga telah terdefinisi di `railway.json` & `Procfile`):
   - **Build Command**: `npm ci && npm run build` (menghasilkan `dist/index.html`, `dist/server.js`, dan `dist/migrate.js`).
   - **Start Command**: `npm run db:migrate:prod && npm start` (otomatis menjalankan migrasi ber-advisory-lock sebelum server Express menyala pada `PORT` Railway; runtime DDL dinonaktifkan total di produksi).
4. **Verifikasi Pasca-Deploy**:
   - Jalankan `npm run db:audit` terhadap database produksi untuk memastikan seluruh 30 tabel, 28 `FORCE RLS`, trigger append-only, dan migrasi lengkap.
5. **Konfigurasi Webhook Midtrans**:
   - Di Midtrans Dashboard → *Settings → Configuration → Payment Notification URL*, arahkan ke:
     `https://<domain-railway-anda>/api/auth/subscription/webhook/midtrans`
6. **Health Check**:
   - Verifikasi endpoint `GET /health` (sesuai `healthcheckPath` di `railway.json`) mengembalikan HTTP `200`.

---

## 6. Prosedur Backup, Restore & Rotasi Secret

### Backup & Restore (Neon PostgreSQL)
- **Point-in-Time Restore (PITR)**: Buka **Neon Console → Branches → Restore**, pilih timestamp sebelum insiden.
- **Backup Manual (`pg_dump`)**:
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file=khaeflow_backup_$(date +%Y%m%d).dump
  ```
- **Restore Manual (`pg_restore`)**:
  ```bash
  pg_restore --clean --if-exists --no-owner --no-acl --dbname="$DATABASE_URL" khaeflow_backup_YYYYMMDD.dump
  ```

### Rotasi Secret & Pencabutan Sesi
- **Rotasi `JWT_SECRET`**: Generate secret baru (`openssl rand -base64 48`), perbarui di **Railway → Variables**, lalu redeploy. Seluruh token lama otomatis tidak valid.
- **Pencabutan Sesi Akun Tertentu**: Nonaktifkan akun karyawan melalui **Manajemen Tim** atau panggil `POST /api/auth/logout`; server menaikkan `token_version`, mencabut `refresh_tokens`, dan menginvalidasi cache autentikasi.
- **Rotasi Kunci Midtrans**: Regenerate kunci di Midtrans Dashboard lalu segera perbarui `MIDTRANS_SERVER_KEY`, `MIDTRANS_CLIENT_KEY`, dan `MIDTRANS_SIGNATURE_SECRET_KEY` di Railway.

---

## 7. Pengujian, Keamanan, Operasional & CI/CD

Pipeline CI (`.github/workflows/ci.yml`), audit terjadwal (`.github/workflows/scheduled-audit.yml`), dan Dependabot (`.github/dependabot.yml`) secara otomatis menjalankan:
1. **Secret Scanning**: Gitleaks (`gitleaks/gitleaks-action@v2`).
2. **Audit Dependensi Produksi**: `npm audit --omit=dev --audit-level=high` (tiap PR/push & terjadwal mingguan).
3. **Typecheck Ketat**: `tsc --noEmit` dengan `strict`, `noImplicitAny`, dan `noUncheckedIndexedAccess`.
4. **Automated Tests + Coverage**: `npm run test:ci` (unit + integrasi PGlite).
5. **Live PostgreSQL 16 Verification**: Eksekusi migrasi `0000`–`0010` + verifikasi `pgcrypto`, 30 tabel, index anti-double-shift, 28 tabel `FORCE RLS`, dan 2 trigger append-only audit.
6. **Production Build Verification**: `npm run build` (`dist/index.html`, `dist/server.js`, dan `dist/migrate.js`).

Perintah lokal:
```bash
# Typecheck ketat TypeScript
npm run lint

# Audit kerentanan dependensi produksi (gagal pada high/critical)
npm audit --omit=dev --audit-level=high

# Jalankan seluruh test suite
npm test

# Jalankan seluruh test suite beserta laporan cakupan (coverage)
npm run test:ci

# Build bundle produksi (frontend + server + migrator)
npm run build
```

### Dokumen Operasional & Keamanan
- [SECURITY.md](./SECURITY.md) — Model ancaman dan prosedur pelaporan kerentanan.
- [docs/RUNBOOK_OPERATIONAL.md](./docs/RUNBOOK_OPERATIONAL.md) — Prosedur backup Neon PITR, uji restore berkala, observabilitas Pino/Sentry, dan runbook insiden P0/P1.
- [docs/GO_LIVE_CHECKLIST.md](./docs/GO_LIVE_CHECKLIST.md) — Daftar periksa wajib sebelum peluncuran produksi dan pembayaran live.
