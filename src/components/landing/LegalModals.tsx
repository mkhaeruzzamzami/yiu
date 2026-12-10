import React, { useEffect } from 'react';
import {
  X,
  FileText,
  ShieldCheck,
  RotateCcw,
  Info,
  Mail,
  MessageCircle,
  CheckCircle2
} from 'lucide-react';
import {
  KHAEFLOW_SUPPORT_EMAIL,
  KHAEFLOW_WHATSAPP_DISPLAY,
  KHAEFLOW_WHATSAPP_URL
} from './WhatsAppFloatingButton';

export type LegalModalTab = 'about' | 'terms' | 'privacy' | 'refund';

interface LegalModalsProps {
  activeTab: LegalModalTab | null;
  onSelectTab?: (tab: LegalModalTab) => void;
  onClose: () => void;
}

const MODAL_META: Record<
  LegalModalTab,
  {
    badge: string;
    title: string;
    subtitle: string;
    closeLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  about: {
    badge: 'Profil Perusahaan & Layanan',
    title: 'Tentang Kami — KHAEFLOW POS',
    subtitle: 'Profil Platform SaaS POS & Manajemen Operasional Kedai Kopi',
    closeLabel: 'Tutup Tentang Kami',
    icon: Info
  },
  terms: {
    badge: 'Dokumen Legal Resmi',
    title: 'Syarat & Ketentuan — KHAEFLOW POS',
    subtitle: 'Ketentuan Penggunaan Layanan, Keamanan Akun, & Aturan Berlangganan',
    closeLabel: 'Tutup Syarat & Ketentuan',
    icon: FileText
  },
  privacy: {
    badge: 'Dokumen Legal Resmi',
    title: 'Kebijakan Privasi — KHAEFLOW POS',
    subtitle: 'Perlindungan Data Tenant, Penyimpanan Offline, & Integrasi Pembayaran',
    closeLabel: 'Tutup Kebijakan Privasi',
    icon: ShieldCheck
  },
  refund: {
    badge: 'Kepatuhan Transaksi & Pembayaran',
    title: 'Kebijakan Refund — KHAEFLOW POS',
    subtitle: 'Ketentuan Pembatalan Langganan & Pengembalian Dana (Standar Midtrans)',
    closeLabel: 'Tutup Kebijakan Refund',
    icon: RotateCcw
  }
};

export const LegalModals: React.FC<LegalModalsProps> = ({
  activeTab,
  onClose
}) => {
  useEffect(() => {
    if (!activeTab) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, onClose]);

  if (!activeTab) return null;

  const currentMeta = MODAL_META[activeTab];
  const HeaderIcon = currentMeta.icon;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-panel-2/65 backdrop-blur-xs p-0 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      {/* Backdrop click dismiss */}
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-modal-title"
        className="relative w-full max-w-2xl rounded-t-3xl sm:rounded-3xl bg-surface shadow-2xl border border-accent/30 text-ink z-10 max-h-[90dvh] flex flex-col overflow-hidden animate-in slide-up sm:zoom-in-95 duration-150"
      >
        {/* Top Brand Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-primary shrink-0" />

        {/* Dedicated Popup Header (Single Document Only) */}
        <div className="px-5 sm:px-6 py-4 border-b border-line bg-surface shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-canvas border border-line flex items-center justify-center text-ink shrink-0">
                <HeaderIcon className="w-5 h-5 text-brand" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-black uppercase tracking-wider text-brand">
                  {currentMeta.badge}
                </div>
                <h3
                  id="legal-modal-title"
                  className="text-base sm:text-lg font-black text-ink truncate"
                >
                  {currentMeta.title}
                </h3>
                <p className="text-[11px] text-muted truncate">{currentMeta.subtitle}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-label={currentMeta.closeLabel}
              title="Tutup (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5 text-xs sm:text-sm text-ink leading-relaxed">
          {activeTab === 'about' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-canvas border border-line">
                <h4 className="text-sm sm:text-base font-black text-ink mb-1.5">
                  Tentang KHAEFLOW POS
                </h4>
                <p className="text-xs sm:text-sm text-ink leading-relaxed">
                  <strong>KHAEFLOW</strong> adalah platform perangkat lunak <em>Point of Sale</em> (POS) dan manajemen operasional berbasis cloud (<em>Software-as-a-Service</em>) yang dirancang khusus untuk kedai kopi (<em>coffee shop</em>), kafe, roastery, dan bisnis F&amp;B modern di Indonesia.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-line bg-surface space-y-1">
                  <div className="font-extrabold text-ink flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Arsitektur Offline-First Tangguh</span>
                  </div>
                  <p className="text-xs text-muted">
                    Kasir tetap dapat mencatat pesanan, membuka/menutup shift, dan memverifikasi PIN layar kunci saat koneksi internet terputus. Seluruh antrean transaksi disinkronkan otomatis ke server begitu koneksi pulih.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-line bg-surface space-y-1">
                  <div className="font-extrabold text-ink flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Resep Barista &amp; HPP Otomatis</span>
                  </div>
                  <p className="text-xs text-muted">
                    Setiap penjualan minuman memotong stok bahan baku (gram kopi, ml susu, cup, sirup) secara akurat sesuai takaran resep dan menghitung Harga Pokok Penjualan (HPP) serta laba bersih secara real-time.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-line bg-surface space-y-1">
                  <div className="font-extrabold text-ink flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Kontrol Multi-Outlet &amp; Hak Akses Staf</span>
                  </div>
                  <p className="text-xs text-muted">
                    Kelola beberapa cabang kedai kopi dalam satu akun Owner dengan pembagian wewenang berjenjang (Owner, Admin Cabang, dan Kasir/Barista) serta audit trail transaksi yang tidak dapat dimanipulasi.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-line bg-surface space-y-1">
                  <div className="font-extrabold text-ink flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Aktivasi Langganan Resmi via Midtrans</span>
                  </div>
                  <p className="text-xs text-muted">
                    Mendukung pembayaran berlangganan instan dan terverifikasi otomatis melalui QRIS, Virtual Account Bank (BCA, Mandiri, BNI, BRI), serta E-Wallet yang diproses secara aman oleh payment gateway Midtrans.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-line bg-subtle/70 space-y-2 text-xs">
                <div className="font-black text-ink">Identitas Layanan &amp; Kontak Dukungan Resmi</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-ink">
                  <div>
                    <span className="font-semibold text-muted">Nama Layanan:</span> KHAEFLOW POS (Coffee Shop &amp; F&amp;B SaaS)
                  </div>
                  <div>
                    <span className="font-semibold text-muted">Wilayah Operasional:</span> Republik Indonesia (IDR)
                  </div>
                  <div>
                    <span className="font-semibold text-muted">Email Resmi:</span>{' '}
                    <a
                      href={`mailto:${KHAEFLOW_SUPPORT_EMAIL}`}
                      className="font-bold text-brand underline"
                    >
                      {KHAEFLOW_SUPPORT_EMAIL}
                    </a>
                  </div>
                  <div>
                    <span className="font-semibold text-muted">WhatsApp CS:</span>{' '}
                    <a
                      href={KHAEFLOW_WHATSAPP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-emerald-700 underline"
                    >
                      {KHAEFLOW_WHATSAPP_DISPLAY}
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'terms' && (
            <div className="space-y-4 text-xs sm:text-sm">
              <div className="text-[11px] text-muted font-semibold">
                Pembaruan Terakhir: Desember 2026 · Berlaku untuk seluruh pengguna dan tenant KHAEFLOW POS
              </div>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">1. Cakupan Layanan SaaS POS</h4>
                <p>
                  KHAEFLOW menyediakan layanan aplikasi kasir (<em>Point of Sale</em>), manajemen bahan baku/resep, pencatatan shift kas, pengelolaan staf, dan pelaporan keuangan berbasis cloud serta <em>Progressive Web App</em> (PWA). Dengan mendaftarkan bisnis pada KHAEFLOW, Pemilik Usaha (<em>Owner</em>) menyetujui seluruh ketentuan operasional yang berlaku pada dokumen ini.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">2. Tanggung Jawab Keamanan Akun &amp; PIN Operasional Kasir</h4>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong>Kerahasiaan Akun Owner:</strong> Pemilik usaha bertanggung jawab penuh atas keamanan kata sandi (<em>password</em>) akun Owner yang memiliki wewenang otorisasi tertinggi (termasuk persetujuan koreksi transaksi, <em>void</em>, <em>refund</em>, dan perubahan hak akses staf).
                  </li>
                  <li>
                    <strong>Pengelolaan Staf &amp; PIN Kasir:</strong> Pemilik usaha wajib memastikan setiap karyawan (Admin/Kasir/Barista) menggunakan akun masing-masing dan menjaga kerahasiaan PIN operasional layar kunci kasir. Segala aktivitas transaksi yang dicatat menggunakan kredensial atau PIN staf yang sah diatribusikan ke akun staf bersangkutan di dalam <em>Audit Log</em>.
                  </li>
                  <li>
                    <strong>Verifikasi PIN Offline:</strong> Untuk mendukung kelancaran operasional saat internet padam, PIN operasional diverifikasi secara lokal menggunakan derivasi kriptografis <code>PBKDF2-SHA256</code> yang berlaku selama 12 jam sejak shift dibuka secara online dan otomatis mengunci sesi setelah 5 kali kesalahan input berturut-turut.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">3. Aturan Paket Berlangganan, Siklus Tagihan, &amp; Masa Trial</h4>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong>Paket Free (Rp 0):</strong> Tersedia gratis untuk penggunaan dasar 1 outlet dan 1 staf dengan fitur kasir inti.
                  </li>
                  <li>
                    <strong>Trial Starter 7 Hari:</strong> Setiap bisnis/tenant baru berhak mendapatkan masa uji coba gratis (<em>Free Trial</em>) Paket Starter selama 7 hari sebanyak <strong>1 (satu) kali per tenant</strong>. Apabila masa trial 7 hari berakhir tanpa aktivasi berbayar, akun secara otomatis beralih ke Paket Free tanpa menghapus data historis.
                  </li>
                  <li>
                    <strong>Paket Berbayar (Starter, Business, Enterprise):</strong> Tersedia dalam pilihan durasi 1 bulan, 6 bulan (diskon 10%), atau 12 bulan/tahunan (diskon ~20%). Seluruh harga berlangganan yang ditagihkan melalui Midtrans telah mencakup PPN 11% sesuai ketentuan perpajakan yang berlaku.
                  </li>
                  <li>
                    <strong>Masa Berlaku &amp; Perpanjangan:</strong> Paket berbayar bersifat prabayar (<em>prepaid</em>) untuk durasi yang dipilih dan tidak memotong saldo pelanggan secara otomatis di luar persetujuan transaksi baru.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">4. Sinkronisasi Transaksi Offline &amp; Status Tinjauan (NEEDS_REVIEW)</h4>
                <p>
                  Pesanan yang dibuat saat perangkat kasir sedang offline akan diberi penanda perangkat (<code>deviceId</code>) dan nomor urut transaksi. Apabila terjadi perbedaan harga katalog antara perangkat offline dengan server pusat saat sinkronisasi berlangsung, sistem tetap menerima pesanan tersebut dengan status <code>NEEDS_REVIEW</code> agar tidak ada pencatatan penjualan kasir yang hilang, dan Owner dapat melakukan verifikasi pada menu Riwayat Penjualan.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">5. Batasan Tanggung Jawab</h4>
                <p>
                  KHAEFLOW berupaya menjaga ketersediaan sistem cloud secara optimal dan menyediakan mode offline sebagai mitigasi gangguan jaringan internet lokal di lokasi kafe. KHAEFLOW tidak bertanggung jawab atas kerugian tidak langsung yang timbul akibat kelalaian pembagian kata sandi/PIN oleh pengguna, kerusakan perangkat keras milik pelanggan, atau kesalahan input nominal uang tunai fisik oleh staf kasir.
                </p>
              </section>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-4 text-xs sm:text-sm">
              <div className="text-[11px] text-muted font-semibold">
                Pembaruan Terakhir: Desember 2026 · Komitmen Perlindungan Data &amp; Isolasi Multi-Tenant
              </div>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">1. Jenis Data yang Dikumpulkan</h4>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong>Data Akun &amp; Identitas Bisnis:</strong> Nama pemilik usaha, nama bisnis/kafe, alamat email, nomor telepon/WhatsApp aktif (dinormalisasi ke format standar <code>628...</code>), serta alamat dan profil outlet.
                  </li>
                  <li>
                    <strong>Data Katalog &amp; Operasional:</strong> Daftar menu produk, varian, modifier, bahan baku, resep HPP, mutasi stok, data aset inventaris outlet, serta jadwal shift dan presensi karyawan.
                  </li>
                  <li>
                    <strong>Data Transaksi &amp; Audit:</strong> Riwayat pesanan penjualan POS, rekapitulasi kas shift, pembukuan pembelian supplier, dan catatan koreksi/void/refund.
                  </li>
                  <li>
                    <strong>Penyimpanan Lokal Perangkat (IndexedDB / Offline Storage):</strong> Untuk mendukung fitur <em>Offline-First</em>, browser pada perangkat kasir menyimpan salinan data katalog outlet, antrean sinkronisasi transaksi (<em>outbox</em>), dan hash PIN operasional sementara (<code>PBKDF2</code> dengan <em>salt</em> unik per perangkat).
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">2. Penggunaan Data &amp; Integrasi Pembayaran (Midtrans)</h4>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    Data yang dikumpulkan digunakan secara eksklusif untuk menyediakan layanan POS, menyinkronkan data antar perangkat pada bisnis Anda, menyajikan laporan laba-rugi internal, dan memelihara keamanan audit.
                  </li>
                  <li>
                    Untuk pembayaran biaya langganan paket KHAEFLOW, informasi tagihan dasar (nama pemilik/bisnis, email, nomor telepon, dan nominal invoice) diteruskan secara terenkripsi ke mitra pemrosesan pembayaran resmi kami, <strong>Midtrans</strong>. KHAEFLOW tidak pernah menyimpan nomor kartu kredit/debit atau kredensial perbankan pribadi Anda di server kami.
                  </li>
                  <li>
                    KHAEFLOW <strong>tidak menjual, menyewakan, atau membagikan</strong> data penjualan maupun resep kedai kopi Anda kepada pihak ketiga untuk kepentingan iklan atau kompetitor.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">3. Keamanan &amp; Isolasi Data Multi-Tenant</h4>
                <p>
                  Setiap bisnis (<em>tenant</em>) dipisahkan secara ketat pada tingkat aplikasi dan database menggunakan kebijakan <em>PostgreSQL Row-Level Security</em> (RLS). Kata sandi dienkripsi dengan algoritma <code>bcrypt</code>, log sensitif disamarkan secara otomatis (<em>PII scrubbing</em>), dan jejak audit transaksi dilindungi dengan trigger database <em>append-only</em>.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">4. Hak Akses, Koreksi, &amp; Penghapusan Data</h4>
                <p>
                  Pemilik bisnis (<em>Owner</em>) memegang kendali penuh atas data miliknya dan berhak memperbarui profil bisnis, mengekspor riwayat laporan keuangan, atau mengajukan permohonan penutupan akun beserta penghapusan permanen seluruh data tenant dengan menghubungi email resmi kami di{' '}
                  <a
                    href={`mailto:${KHAEFLOW_SUPPORT_EMAIL}`}
                    className="font-bold text-brand underline"
                  >
                    {KHAEFLOW_SUPPORT_EMAIL}
                  </a>
                  .
                </p>
              </section>
            </div>
          )}

          {activeTab === 'refund' && (
            <div className="space-y-4 text-xs sm:text-sm">
              <div className="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-950 text-xs leading-relaxed">
                <strong>Standar Transparansi Transaksi Midtrans:</strong> Kebijakan Pembatalan dan Pengembalian Dana (<em>Refund Policy</em>) ini mengatur seluruh transaksi pembayaran paket berlangganan SaaS KHAEFLOW POS yang diproses melalui payment gateway Midtrans.
              </div>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">1. Masa Uji Coba Gratis (Free Trial) Sebelum Membayar</h4>
                <p>
                  Kami menyediakan <strong>Paket Free (Rp 0)</strong> serta <strong>Free Trial 7 Hari untuk Paket Starter</strong> tanpa kewajiban memasukkan kartu kredit atau membayar di muka. Kami sangat menyarankan pemilik kedai kopi untuk menguji kesesuaian fitur selama masa trial sebelum melakukan pembayaran paket berbayar.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">2. Kebijakan Pembatalan Berlangganan (Cancellation)</h4>
                <p>
                  Pelanggan dapat menghentikan perpanjangan paket berbayar kapan saja tanpa biaya penalti. Saat masa aktif langganan berbayar (1, 6, atau 12 bulan) berakhir, akun tidak akan dikenakan tagihan paksa dan akan otomatis kembali ke Paket Free dengan data transaksi historis yang tetap tersimpan aman.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">3. Ketentuan Pengembalian Dana (Refund Policy)</h4>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    Karena layanan KHAEFLOW adalah produk perangkat lunak berlangganan digital (<em>SaaS</em>) yang kuota outlet dan fitur premiumnya langsung diaktifkan seketika setelah pembayaran dikonfirmasi oleh Midtrans, maka <strong>pembayaran langganan yang telah berhasil (<em>settled</em>) pada prinsipnya bersifat final dan tidak dapat dikembalikan (<em>non-refundable</em>)</strong> atas alasan perubahan keputusan sepihak di tengah periode aktif.
                  </li>
                  <li>
                    <strong>Kondisi yang Berhak Mendapatkan Refund 100%:</strong> Pengembalian dana penuh diberikan apabila terjadi:
                    <ol className="list-decimal pl-5 mt-1 space-y-1">
                      <li>
                        <strong>Penagihan Ganda (<em>Double Charge / Duplicate Payment</em>):</strong> Pelanggan terdebit lebih dari satu kali untuk perpanjangan paket dan periode yang sama akibat gangguan jaringan atau sistem pembayaran.
                      </li>
                      <li>
                        <strong>Kegagalan Sistem Aktivasi (<em>System Provisioning Failure</em>):</strong> Pembayaran pelanggan telah berstatus berhasil (<em>settlement</em>), namun sistem gagal mengaktifkan paket berbayar dan kendala tersebut tidak dapat diselesaikan oleh tim teknis KHAEFLOW dalam waktu maksimal 2 &times; 24 jam.
                      </li>
                    </ol>
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h4 className="font-black text-ink">4. Prosedur &amp; Waktu Pemrosesan Klaim Refund</h4>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    Permohonan klaim refund wajib diajukan paling lambat <strong>7 (tujuh) hari kerja</strong> sejak tanggal transaksi pembayaran melalui email resmi{' '}
                    <a
                      href={`mailto:${KHAEFLOW_SUPPORT_EMAIL}?subject=Klaim%20Refund%20Langganan%20Khaeflow`}
                      className="font-bold text-brand underline"
                    >
                      {KHAEFLOW_SUPPORT_EMAIL}
                    </a>{' '}
                    atau WhatsApp CS resmi{' '}
                    <a
                      href={KHAEFLOW_WHATSAPP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-emerald-700 underline"
                    >
                      {KHAEFLOW_WHATSAPP_DISPLAY}
                    </a>
                    .
                  </li>
                  <li>
                    Sertakan informasi berikut dalam pengajuan klaim: (a) Nama Bisnis &amp; Email Akun Owner, (b) Nomor Order ID / Invoice Midtrans (contoh: <code>KHF-SUB-...</code>), (c) Bukti tangkapan layar pembayaran, dan (d) Kronologi kendala.
                  </li>
                  <li>
                    Tim verifikasi KHAEFLOW akan meninjau dan memberikan keputusan dalam waktu maksimal <strong>3 hari kerja</strong>. Untuk klaim yang disetujui, pengembalian dana akan diproses ke metode pembayaran asal atau rekening bank resmi pemilik bisnis dalam waktu <strong>5–7 hari kerja</strong> tanpa potongan biaya admin.
                  </li>
                </ul>
              </section>
            </div>
          )}
        </div>

        {/* Sticky Footer inside Modal */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-canvas flex flex-col sm:flex-row items-center justify-between gap-2.5 shrink-0 text-xs">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-[11px] text-muted">
            <a
              href={`mailto:${KHAEFLOW_SUPPORT_EMAIL}`}
              className="inline-flex items-center gap-1 font-bold text-ink hover:text-brand transition"
            >
              <Mail className="w-3.5 h-3.5 text-brand" />
              <span>{KHAEFLOW_SUPPORT_EMAIL}</span>
            </a>
            <span aria-hidden="true">·</span>
            <a
              href={KHAEFLOW_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold text-emerald-700 hover:text-emerald-800 transition"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WA CS: {KHAEFLOW_WHATSAPP_DISPLAY}</span>
            </a>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2 min-h-[40px] rounded-xl bg-panel text-on-panel font-extrabold text-xs hover:bg-panel-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {currentMeta.closeLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

interface LandingLegalFooterLinksProps {
  onOpenLegalTab: (tab: LegalModalTab) => void;
}

export const LandingLegalFooterLinks: React.FC<LandingLegalFooterLinksProps> = ({
  onOpenLegalTab
}) => {
  return (
    <div className="w-full flex flex-col lg:flex-row items-center justify-between gap-4 text-xs text-muted">
      {/* Brand Logo & Legal Links */}
      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
        <img
          src="/khaeflow-logo-full.png"
          alt="Logo Resmi KHAEFLOW"
          className="h-9 sm:h-10 w-auto object-contain shrink-0"
        />

        <span aria-hidden="true" className="hidden sm:inline-block h-5 w-px bg-subtle" />

        <nav
          aria-label="Informasi Legal dan Tentang Kami"
          className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3.5 gap-y-2"
        >
          <button
            type="button"
            onClick={() => onOpenLegalTab('about')}
            className="font-bold text-ink hover:text-ink hover:underline cursor-pointer transition"
          >
            Tentang Kami
          </button>
          <span aria-hidden="true" className="text-gray-300">
            ·
          </span>
          <button
            type="button"
            onClick={() => onOpenLegalTab('terms')}
            className="font-bold text-ink hover:text-ink hover:underline cursor-pointer transition"
          >
            Syarat &amp; Ketentuan
          </button>
          <span aria-hidden="true" className="text-gray-300">
            ·
          </span>
          <button
            type="button"
            onClick={() => onOpenLegalTab('privacy')}
            className="font-bold text-ink hover:text-ink hover:underline cursor-pointer transition"
          >
            Kebijakan Privasi
          </button>
          <span aria-hidden="true" className="text-gray-300">
            ·
          </span>
          <button
            type="button"
            onClick={() => onOpenLegalTab('refund')}
            className="font-bold text-ink hover:text-ink hover:underline cursor-pointer transition"
          >
            Kebijakan Refund
          </button>
        </nav>
      </div>

      {/* Official Support Contact (Email & WhatsApp CS) */}
      <div className="flex flex-wrap items-center justify-center lg:justify-end gap-x-4 gap-y-1.5 text-xs">
        <a
          href={`mailto:${KHAEFLOW_SUPPORT_EMAIL}`}
          className="inline-flex items-center gap-1.5 font-bold text-ink hover:text-ink transition"
        >
          <Mail className="w-3.5 h-3.5 text-brand shrink-0" />
          <span>{KHAEFLOW_SUPPORT_EMAIL}</span>
        </a>
        <span aria-hidden="true" className="text-gray-300">
          ·
        </span>
        <a
          href={KHAEFLOW_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-bold text-emerald-700 hover:text-emerald-800 transition"
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span>CS WhatsApp: {KHAEFLOW_WHATSAPP_DISPLAY}</span>
        </a>
      </div>
    </div>
  );
};
