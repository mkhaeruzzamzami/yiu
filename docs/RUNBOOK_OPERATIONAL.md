# KHAEFLOW POS — Operational Runbook, Backup/PITR & Incident Response

Dokumen ini menjadi panduan operasional harian, pengujian pemulihan backup (**Neon PostgreSQL PITR**), dan respons insiden cepat untuk **KHAEFLOW POS** di Railway + Neon.

---

## 1. Strategi Backup & Neon Point-in-Time Restore (PITR)

### 1.1 Mekanisme Backup
- **Continuous WAL / PITR (Neon Cloud)**: Neon menyimpan riwayat perubahan halaman (*history retention*) secara otomatis sesuai paket Neon Anda (default 24 jam pada Free, 7–30 hari pada Launch/Scale).
- **Logical Snapshot Berkala (`pg_dump`)**: Disarankan menjadwalkan snapshot harian/mingguan terenkripsi di luar Neon (misalnya ke S3/R2/GCS dengan enkripsi AES-256) sebelum rilis besar atau akhir tutup buku bulanan.

```bash
# Backup logical terkompresi (format custom)
pg_dump "$DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="khaeflow_backup_$(date -u +%Y%m%dT%H%M%SZ).dump"

# Verifikasi integritas arsip backup tanpa memodifikasi DB
pg_restore --list khaeflow_backup_YYYYMMDDTHHMMSSZ.dump | head -n 40
```

### 1.2 Prosedur Uji Restore Berkala (Non-Destructive Restore Drill)
Lakukan **minimal 1x per bulan** dan **wajib 1x sebelum Go-Live** menggunakan Neon Branching agar produksi tidak pernah terganggu:

1. **Buat Recovery Branch di Neon Console**:
   - Buka **Neon Console → Project → Branches → Create Branch**.
   - Pilih sumber `main` (production) dengan opsi **Time / LSN (PITR)** misalnya 15 menit yang lalu.
   - Beri nama branch: `drill-restore-YYYYMMDD`.
2. **Salin Connection String Branch Uji**:
   - Pastikan hanya memakai connection string `drill-restore-YYYYMMDD` (bukan `main`!).
3. **Verifikasi Skema, Data & Keamanan Read-Only**:
   ```bash
   DATABASE_URL="<CONNECTION_STRING_BRANCH_DRILL>" npm run db:check
   DATABASE_URL="<CONNECTION_STRING_BRANCH_DRILL>" npm run db:audit
   ```
   - Kriteria lulus:
     - `overallStatus: "PASS"`
     - `foundCount: 30` tabel wajib, `forceRlsTableCount >= 28`
     - `appendOnlyTriggersFound` berisi `trg_audit_logs_append_only` dan `trg_transaction_audit_trails_append_only`
     - `plaintextOperationalPinCount: 0` dan `totalOrphans: 0`
4. **Verifikasi Uji Sampel Bisnis**:
   - Cek jumlah tenant, transaksi hari ini (`orders`), dan entri `audit_logs` terbaru cocok dengan ekspektasi pada timestamp PITR.
5. **Catat Hasil Drill & Hapus Branch Uji**:
   - Dokumentasikan **RTO aktual** (waktu dari klik *Create Branch* hingga `db:audit` PASS) dan **RPO aktual**.
   - Hapus branch `drill-restore-YYYYMMDD` di Neon Console setelah selesai.

### 1.3 Restore Produksi Darurat (Data Corruption / Accidental Deletion)
1. **Aktifkan Maintenance / Hentikan Write Sementara** (scale Railway replica ke 0 atau hentikan deployment sementara agar tidak ada transaksi baru selama pemulihan).
2. Di **Neon Console → Branches → `main` → Restore**, pilih timestamp tepat sebelum insiden terjadi. Neon otomatis menyimpan backup branch dari state sebelum restore (*backup branch*).
3. Verifikasi dengan `npm run db:audit` terhadap database hasil restore.
4. Nyalakan kembali service Railway dan pantau endpoint `/health` serta log Pino & Sentry.
5. Informasikan ke tenant terdampak terkait rentang waktu (*RPO window*) jika ada transaksi kasir offline yang perlu di-sync ulang dari perangkat POS (Dexie Outbox).

---

## 2. Siklus Migrasi Database Produksi

- Railway menjalankan start command:
  ```bash
  npm run db:migrate:prod && npm start
  ```
- `dist/migrate.js` (hasil bundle `src/server/db/migrate.ts`) otomatis mengambil **PostgreSQL Session Advisory Lock** (`pg_try_advisory_lock(88992211)`) sehingga beberapa replica/container yang boot bersamaan tidak akan pernah mengeksekusi migrasi paralel secara bentrok.
- **Zero Runtime DDL di Produksi**: `ensureWorkforceTables()` tidak menjalankan `CREATE TABLE`/`CREATE INDEX` saat `NODE_ENV=production` atau `RAILWAY_ENVIRONMENT=production`. Seluruh perubahan skema wajib melalui file migrasi resmi di `drizzle/migrations/`.
- Setiap file migrasi (`0000`–`0010`) memiliki file pendamping `*_rollback.sql` sebagai referensi mitigasi darurat.

---

## 3. Observabilitas, Structured Logging & Privasi Data

- **Structured JSON Logs (`pino`)**:
  - Setiap request HTTP mencatat `requestId`, `tenantId`, `userId`, `userRole`, `method`, `path`, `statusCode`, `durationMs`, dan `ip`.
  - Seluruh field sensitif (`password`, `operationalPin`, `pin`, `token`, `authorization`, `cookie`, `phone`, `ownerPhone`, `whatsapp`, nomor HP Indonesia, serta raw JWT) di-redact otomatis menjadi `[REDACTED]` baik di Pino maupun di **Sentry** (`beforeSend`, `sendDefaultPii: false`).
- **Append-Only Audit Trail**:
  - Tabel `audit_logs` dan `transaction_audit_trails` dilindungi trigger PostgreSQL (`trg_audit_logs_append_only`, `trg_transaction_audit_trails_append_only`) yang menolak `UPDATE` secara mutlak (`ERRCODE 42501`) dan menolak `DELETE` tanpa izin pemeliharaan transaksi lokal.
  - Aksi sensitif yang tercatat otomatis: `REPEATED_FAILED_LOGIN` (>=3x), `REPEATED_FAILED_PIN` (>=3x), `EMPLOYEE_ROLE_CHANGED`, `EMPLOYEE_DEACTIVATED`, `EMPLOYEE_REACTIVATED`, `EMPLOYEE_PASSWORD_CHANGED`, `USER_PASSWORD_CHANGED`, `OUTLET_QRIS_IMAGE_UPDATED`, `VOID`/`REFUND`/`EDIT`, `SUPERADMIN_UPDATE_PLAN`, `SUSPEND`/`UNSUSPEND`, `FAILED_DATABASE_RESET_ATTEMPT`, dan `SYSTEM_DATABASE_RESET`.

---

## 4. Runbook Insiden Singkat (P0 / P1)

### Insiden A — Aplikasi Down / Healthcheck Gagal (503 / DB Unreachable)
1. Cek `GET https://<domain>/health` dan `GET https://<domain>/api/health/ready`.
2. Periksa Railway Deploy Logs (cari `requestId`, `DATABASE_URL`, atau kegagalan `db:migrate:prod`).
3. Periksa status **Neon Console** (compute suspended, kuota habis, atau connection limit).
4. Jika kegagalan muncul tepat setelah rilis baru: lakukan **Railway Rollback** ke deployment sebelumnya yang sehat.

### Insiden B — Dugaan Kebocoran Secret (`JWT_SECRET`, `MIDTRANS_SERVER_KEY`, `DATABASE_URL`)
1. **Segera rotasi kredensial terdampak**:
   - `JWT_SECRET`: jalankan `openssl rand -base64 48`, perbarui di **Railway → Variables**, redeploy (seluruh JWT & sesi lama otomatis tidak valid).
   - `DATABASE_URL`: rotasi password role Neon di **Neon Console → Roles**, perbarui di Railway, redeploy.
   - `MIDTRANS_SERVER_KEY` / `MIDTRANS_SIGNATURE_SECRET_KEY`: regenerate di Midtrans Dashboard, perbarui di Railway, redeploy.
   - `SUPER_ADMIN_BOOTSTRAP_SECRET`: ganti ke nilai acak baru atau hapus setelah Super Admin ter-bootstrap.
2. Periksa `audit_logs` untuk aktivitas mencurigakan dalam 24–72 jam terakhir.
3. Jalankan `gitleaks` / cek workflow `Secret Scanning` di GitHub Actions untuk memastikan tidak ada secret yang masuk ke commit Git.

### Insiden C — Serangan Brute-Force Login / PIN atau Pengambilalihan Akun
1. Cari log Pino dengan `event: "REPEATED_FAILED_LOGIN"` atau `event: "REPEATED_FAILED_PIN"` dan periksa tabel `audit_logs`.
2. Untuk akun terdampak: nonaktifkan akun atau reset password di **Manajemen Tim** (sistem otomatis menaikkan `token_version` dan mencabut semua `refresh_tokens` aktif).
3. Verifikasi `rate_limit_buckets` berjalan normal; jika serangan terdistribusi (DDoS/credential stuffing), aktifkan WAF/rate-limit di Cloudflare/CDN di depan Railway.

### Insiden D — Webhook Pembayaran Midtrans Gagal / Tertunda
1. Periksa Midtrans Dashboard → *Transactions* dan *Notification History* (cek status HTTP 200 vs 401/500).
2. Cari log Railway berdasarkan `order_id` / `invoice_number` untuk melihat alasan penolakan (mis. mismatch `signature_key` atau `MIDTRANS_IS_PRODUCTION` salah set).
3. Setelah konfigurasi diperbaiki, gunakan fitur **Resend Notification** di Midtrans Dashboard atau gunakan endpoint verifikasi status pembayaran di menu Langganan (webhook dan verifikasi bersifat idempoten).

### Insiden E — Kerentanan Dependensi Kritis (Dependabot / Scheduled Audit Alert)
1. Tinjau PR Dependabot atau log workflow `KHAEFLOW POS — Weekly Security & Dependency Audit`.
2. Jalankan lokal: `npm audit --omit=dev --audit-level=high`, perbarui paket terkait, jalankan `npm run lint && npm run test:ci && npm run build`.
3. Merge ke `main` setelah seluruh job CI hijau dan verifikasi deploy Railway.
