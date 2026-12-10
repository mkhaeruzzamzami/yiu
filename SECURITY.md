# Kebijakan Keamanan (Security Policy) — KHAEFLOW POS

Dokumen ini menjelaskan model ancaman singkat, lapisan pertahanan yang diterapkan di **KHAEFLOW POS**, serta prosedur pelaporan kerentanan keamanan secara bertanggung jawab.

---

## 1. Model Ancaman Singkat (Threat Model)

KHAEFLOW POS adalah aplikasi SaaS Point of Sale (POS) multi-tenant yang menangani data transaksi penjualan, kas shift, stok bahan baku, data karyawan & penggajian, serta pembayaran langganan SaaS. Ancaman utama yang dimitigasi:

| Kategori Ancaman | Risiko Utama | Kontrol Mitigasi yang Diterapkan |
| :--- | :--- | :--- |
| **Kebocoran Lintas Tenant (IDOR / Multi-Tenant Bypass)** | Pengguna dari Tenant A membaca atau mengubah data milik Tenant B. | **Pertahanan 2 Lapis**: (1) Scope `tenant_id` wajib di setiap repository (`forTenant`), (2) PostgreSQL **Row-Level Security (`ENABLE` + `FORCE RLS`)** pada 28 tabel tenant menggunakan session GUC `app.current_tenant_id` dan `app.bypass_rls` dalam transaksi. |
| **Eskalasi Hak Akses (RBAC & Outlet Scope)** | Kasir/Admin mengakses fitur khusus Owner (gaji, void/refund/edit transaksi, billing, outlet lain). | Middleware `requireRole(...)`, validasi `assignedOutletIds` ketat (array kosong = tolak akses), dan re-autentikasi password Owner dengan rate-limit untuk koreksi transaksi finansial. |
| **Pembajakan Sesi & Token Replay** | Pencurian access token atau penyalahgunaan refresh token yang sudah dicabut. | Access JWT berumur pendek (`15m`) + Refresh token dalam cookie `HttpOnly; SameSite=Lax; Secure` (di production), rotasi token satu kali pakai dengan deteksi reuse (pencabutan seluruh keluarga token), serta `token_version` di DB + invalidasi cache. |
| **Brute-Force Login, PIN & Webhook Abuse** | Percobaan tebak password/PIN operasional berulang atau banjir request sync/webhook. | Hashing `bcryptjs` (cost 12) untuk password & operational PIN (migrasi otomatis PIN plaintext via `pgcrypto` & startup sweep), serta rate limiter persisten berbasis tabel `rate_limit_buckets` yang tahan restart server. |
| **Pemalsuan Webhook Pembayaran & Manipulasi Nominal** | Penyerang mengirim payload webhook palsu atau memanfaatkan pembulatan float untuk memanipulasi harga/refund. | Verifikasi tanda tangan **SHA-512 Midtrans fail-closed** dengan `crypto.timingSafeEqual`, validasi nominal exact integer Rupiah (`src/shared/money.ts` + basis points & milli-units), idempotency key unik, dan validasi input skema **Zod**. |
| **Race Condition Finansial & Stok** | Double open-shift, stok minus karena order paralel, atau double refund/sync. | Partial unique index `idx_cash_shifts_one_open_per_employee_outlet`, transaksi atomik dengan row-level locking (`SELECT ... FOR UPDATE`), optimistic locking (`version`), dan `processed_idempotency_keys`. |
| **XSS, Clickjacking & Secret Exposure** | Injeksi skrip, CORS wildcard, atau kebocoran kunci rahasia ke repositori/log. | Header keamanan `helmet` (CSP, HSTS, X-Frame-Options), CORS explicit allowlist (`APP_URL` / `CORS_ALLOWED_ORIGINS`), redaksi otomatis kunci rahasia di logger `pino`/Sentry (`src/server/monitoring.ts`), `npm audit --omit=dev --audit-level=high`, dan secret scanning **Gitleaks** di CI. |

---

## 2. Praktik Operasional Wajib di Produksi

1. **Jangan pernah commit file `.env`** atau menuliskan nilai secret nyata di kode/dokumentasi.
2. Seluruh secret (`JWT_SECRET` minimal 32 byte, `SUPER_ADMIN_BOOTSTRAP_SECRET` minimal 16 byte, `MIDTRANS_SERVER_KEY`) wajib diisi melalui environment variables aman (mis. **Railway Variables**) hasil `openssl rand -base64 48`.
3. Pastikan `ALLOW_DB_RESET="false"` di lingkungan produksi.
4. Jalankan `npm run db:migrate && npm run db:check` setelah setiap perubahan skema untuk memastikan indeks unik dan 28 kebijakan `FORCE RLS` aktif.
5. Gunakan koneksi PostgreSQL dengan TLS (`?sslmode=require`).

---

## 3. Cara Melaporkan Kerentanan Keamanan

Jika Anda menemukan celah keamanan pada KHAEFLOW POS, **jangan** membuat GitHub Issue publik yang memuat detail eksploitasi.

### Saluran Pelaporan
- Gunakan fitur **GitHub Security Advisories** (*Repository → Security → Advisories → Report a vulnerability*), atau
- Kirim laporan terenkripsi/privat langsung ke maintainer repositori melalui kontak email keamanan organisasi pengelola proyek.

### Informasi yang Perlu Disertakan
1. Deskripsi singkat kerentanan dan dampaknya (mis. kebocoran lintas tenant, bypass autentikasi, manipulasi nominal).
2. Langkah reproduksi yang jelas (endpoint, role pengguna, payload minimal, dan respons aktual vs ekspektasi).
3. Versi / commit hash yang terpengaruh.
4. Bukti konsep (*Proof of Concept*) non-destruktif jika tersedia.

### Target Waktu Respons
- **Konfirmasi penerimaan laporan**: Maksimal **2×24 jam kerja**.
- **Triase & penilaian tingkat keparahan**: Maksimal **5 hari kerja**.
- **Perbaikan & rilis patch**:
  - *Critical / High*: Diprioritaskan segera (target ≤ 7 hari).
  - *Medium / Low*: Dijadwalkan pada rilis pemeliharaan berikutnya.
- **Pengungkapan terkoordinasi**: Detail kerentanan hanya dipublikasikan setelah patch tersedia dan diterapkan pada deployment produksi.

---

## 4. Lingkup di Luar Cakupan (Out of Scope)

- Serangan Denial-of-Service (DoS/DDoS) pada infrastruktur pihak ketiga (Railway, Neon, Midtrans).
- Laporan otomatis dari scanner tanpa bukti dampak nyata atau konfigurasi lokal `NODE_ENV=development`.
- Kerentanan pada perangkat klien yang telah dikompromi secara fisik (mis. malware pada perangkat kasir).
