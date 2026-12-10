import React, { useState, useEffect, useCallback, useRef } from 'react';
import { repo } from '../../services/store';
import { authApi } from '../../services/authApi';
import { formatIDR, formatDate } from '../../utils/formatters';
import { calculatePercentageRupiah } from '../../shared/money';
import type { SubscriptionTier, SubscriptionInvoice } from '../../types';
import { loadMidtransSnapScript } from '../../utils/midtransSnap';
import {
  Crown,
  Check,
  Building2,
  Users,
  ArrowRight,
  CheckCircle2,
  Receipt,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  FileText,
  FileSpreadsheet,
  X,
  ExternalLink,
  CreditCard
} from 'lucide-react';
import { ExportMenu } from '../common/ExportMenu';
import { exportToPDF, exportToExcel } from '../../utils/exportDocuments';

interface PlanDefinition {
  tier: SubscriptionTier;
  name: string;
  price: number;
  annualMonthlyPrice: number;
  annualTotal: number;
  period: string;
  tagline: string;
  quotaBadge: string;
  highlightText?: string;
  trialNote?: string;
  maxOutlets: number;
  maxEmployees: number;
  features: string[];
  recommended?: boolean;
  isFreePlan?: boolean;
  hasWeeklyTrial?: boolean;
}

const PLANS: PlanDefinition[] = [
  {
    tier: 'FREE_TRIAL',
    name: 'Free',
    price: 0,
    annualMonthlyPrice: 0,
    annualTotal: 0,
    period: 'Selamanya',
    tagline: 'Cocok untuk bisnis rintisan baru yang membutuhkan aplikasi kasir POS dasar tanpa biaya langganan.',
    quotaBadge: '1 Outlet • 1 Akun Kasir',
    maxOutlets: 1,
    maxEmployees: 1,
    features: [
      '1 Outlet Aktif, 1 Akun Owner + 1 Akun Kasir',
      'Kasir POS multi-pembayaran (Tunai, QRIS, Transfer/Debit)',
      'Mode Offline-First: Tetap bisa transaksi & cetak struk saat internet mati (Aplikasi Web & Android)',
      'Cetak struk thermal Bluetooth/USB standar (Logo Default KHAEFLOW)',
      'Layar Pelanggan (CFD) Dasar dengan branding KHAEFLOW',
      'Kontrol Buka/Tutup Shift Kasir & rekonsiliasi kas fisik',
      'Katalog hingga 50 menu aktif, kategori, dan varian ukuran/harga',
      'Ringkasan laporan penjualan di layar (View-Only, riwayat 30 hari terakhir)'
    ],
    isFreePlan: true
  },
  {
    tier: 'STARTER',
    name: 'Starter Bisnis',
    price: 129000,
    annualMonthlyPrice: 99000,
    annualTotal: 1188000,
    period: 'bln',
    tagline: 'Cocok untuk bisnis satu cabang yang ingin menampilkan identitas brand pada struk serta mengelola stok bahan baku.',
    quotaBadge: '1 Outlet • 3 Akun Staf',
    trialNote: 'Gratis Uji Coba 7 Hari (Otomatis kembali ke Paket Free jika tidak diperpanjang, tanpa kehilangan data).',
    maxOutlets: 1,
    maxEmployees: 3,
    features: [
      '1 Outlet Aktif, hingga 3 Akun Staf (Kasir / Admin Outlet)',
      'Katalog menu & riwayat transaksi tanpa batas (Unlimited)',
      'Custom Struk Thermal (58mm/80mm) & Struk Digital: Ganti Logo di Struk, Nama Usaha, Tagline, Alamat, Info Wi-Fi, Sosmed, & Footer (Logo Header POS & CFD masih default KHAEFLOW)',
      'Manajemen stok bahan baku, Purchase Order (PO), utang supplier, Stock Opname & Waste',
      'Modul Inventaris Aset & Perlengkapan Operasional',
      'Absensi kehadiran mandiri staf (Clock-In / Clock-Out)',
      'Export laporan ke Dokumen PDF (.pdf) dan CSV (.csv)'
    ],
    hasWeeklyTrial: true
  },
  {
    tier: 'BUSINESS',
    name: 'Business Multi-Outlet',
    price: 249000,
    annualMonthlyPrice: 199000,
    annualTotal: 2388000,
    period: 'bln',
    tagline: 'Solusi lengkap untuk bisnis bertumbuh yang memiliki cabang dan membutuhkan perhitungan HPP otomatis, penggajian, serta branding penuh per outlet.',
    quotaBadge: '2 Outlet • 7 Akun Staf',
    highlightText: 'Sudah termasuk 2 cabang — bukan bayar per outlet',
    maxOutlets: 2,
    maxEmployees: 7,
    features: [
      'Hingga 2 Cabang Outlet & hingga 7 Akun Staf (Hak Akses Bertingkat: Owner, Admin Outlet, Kasir dengan PIN 4 digit)',
      'Full Custom Branding per Cabang: Custom Logo Aplikasi di Header POS, Pilih Outlet, Layar Pelanggan (CFD), Dashboard Owner, serta Custom Struk independen per cabang',
      'Resep Takaran & Kalkulator HPP Otomatis (auto-deduct stok bahan baku & hitung margin real-time)',
      'HR & Payroll Otomatis (Payroll Run, uang makan/transport, lembur, & Slip Gaji Digital Resmi)',
      'Modul Berita Acara Insiden & Kerusakan dengan alur persetujuan Owner',
      'Pantau Cabang Jarak Jauh (Real-Time) untuk omzet, arus kas, dan shift aktif',
      'Export laporan lengkap ke PDF (.pdf), Microsoft Excel (.xlsx), dan CSV (.csv)'
    ],
    recommended: true
  },
  {
    tier: 'ENTERPRISE',
    name: 'Enterprise Franchise',
    price: 479000,
    annualMonthlyPrice: 399000,
    annualTotal: 4788000,
    period: 'bln',
    tagline: 'Solusi skala penuh untuk jaringan waralaba (franchise), grup F&B/ritel multi-cabang, dan tata kelola audit tingkat korporasi.',
    quotaBadge: '5 Cabang Outlet • 30 Akun Staf',
    maxOutlets: 5,
    maxEmployees: 30,
    features: [
      'Termasuk hingga 5 Cabang Outlet (Ekspansi cabang tambahan +Rp 65.000 / cabang / bulan)',
      'Hingga 30 Akun Staf (Dapat disesuaikan untuk skala jaringan besar)',
      'Seluruh fitur Business Multi-Outlet (Full Custom Branding, HPP Otomatis, Payroll Kolektif, Monitoring Lintas Wilayah)',
      'Export Lengkap: PDF (.pdf), Excel (.xlsx), CSV (.csv), plus Data Backup & Audit (.json)',
      'Audit Trail Terpusat (rekam jejak aktivitas pengguna untuk cegah fraud)',
      'Dukungan Multi-Kasir Paralel Tinggi & konsolidasi laba-rugi seluruh jaringan',
      'Manajemen Multi-Gudang (Multi-Warehouse) & Prioritas Layanan SLA 99.9%'
    ]
  }
];

// Midtrans Snap menampilkan otomatis seluruh metode pembayaran yang aktif di akun Midtrans merchant
// (QRIS, Virtual Account, GoPay/ShopeePay, Kartu) tanpa membatasi enabled_payments dari sisi aplikasi.

function calculatePlanCheckout(plan: PlanDefinition, months: 1 | 6 | 12, isFreeTrial?: boolean) {
  if (isFreeTrial || plan.price === 0) {
    return { baseAmount: 0, discountAmount: 0, taxAmount: 0, totalAmount: 0 };
  }
  const baseAmount = Math.trunc(plan.price) * months;
  const discountAmount =
    months === 12
      ? Math.max(0, baseAmount - Math.trunc(plan.annualMonthlyPrice) * 12)
      : months === 6
      ? calculatePercentageRupiah(baseAmount, 10)
      : 0;
  const taxable = baseAmount - discountAmount;
  const taxAmount = calculatePercentageRupiah(taxable, 11);
  const totalAmount = taxable + taxAmount;
  return { baseAmount, discountAmount, taxAmount, totalAmount };
}

export const SubscriptionsTab: React.FC = () => {
  const [, setTick] = useState(0);
  const currentTenant = repo.getCurrentTenant();
  const outlets = repo.getOutlets();
  const employees = repo.getUsers().filter((u) => u.role !== 'OWNER' && u.role !== 'SUPER_ADMIN');

  // Default posisi toggle di "Tahunan" (12 bulan / ANNUAL)
  const [selectedPeriod, setSelectedPeriod] = useState<1 | 6 | 12>(12);
  const [checkoutPlan, setCheckoutPlan] = useState<PlanDefinition | null>(null);
  const [checkoutMode, setCheckoutMode] = useState<'PAID' | 'STARTER_TRIAL'>('PAID');
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [upgradedSuccess, setUpgradedSuccess] = useState<string | null>(null);

  const [midtransCfg, setMidtransCfg] = useState<{
    loaded: boolean;
    configured: boolean;
    isProduction: boolean;
    readyForProduction: boolean;
    keyModeMismatch: boolean;
    keyModeMismatchReason: string | null;
    simulationAllowed: boolean;
    clientKey: string | null;
    snapScriptUrl: string;
  }>({
    loaded: false,
    configured: false,
    isProduction: false,
    readyForProduction: false,
    keyModeMismatch: false,
    keyModeMismatchReason: null,
    simulationAllowed: false,
    clientKey: null,
    snapScriptUrl: 'https://app.midtrans.com/snap/snap.js'
  });
  const [activeMidtransSession, setActiveMidtransSession] = useState<{
    orderId: string;
    snapToken: string;
    redirectUrl?: string;
    clientKey: string;
    snapScriptUrl: string;
    isProduction: boolean;
    statusMessage?: string;
  } | null>(null);
  const [isCheckingMidtransOrder, setIsCheckingMidtransOrder] = useState<string | null>(null);

  const [invoices, setInvoices] = useState<SubscriptionInvoice[]>([]);
  const [selectedInvoiceModal, setSelectedInvoiceModal] = useState<SubscriptionInvoice | null>(null);
  const handledRedirectOrderRef = useRef<string | null>(null);

  const handleVerifyMidtransOrder = useCallback(async (orderId: string, silentIfUnpaid = false) => {
    setIsCheckingMidtransOrder(orderId);
    if (!silentIfUnpaid) {
      setPaymentError(null);
    }
    try {
      const statusRes = await repo.checkMidtransSubscriptionStatus(orderId);
      if (statusRes.invoice) {
        setInvoices((prev) => {
          const idx = prev.findIndex((i) => i.invoiceNumber === statusRes.invoice!.invoiceNumber);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = statusRes.invoice!;
            return next;
          }
          return [statusRes.invoice!, ...prev];
        });
      }

      if (statusRes.paid) {
        setActiveMidtransSession(null);
        setCheckoutPlan(null);
        if (statusRes.invoice) {
          setSelectedInvoiceModal(statusRes.invoice);
        }
        setUpgradedSuccess(
          statusRes.message ||
            `Pembayaran (${orderId}) telah lunas! Paket ${
              statusRes.tenant?.subscription.tier || ''
            } langsung aktif.`
        );
        setTimeout(() => setUpgradedSuccess(null), 8000);
        return 'PAID' as const;
      }

      const txStatus = (statusRes.transactionStatus || 'pending').toLowerCase();
      const isTerminalFailure = ['deny', 'cancel', 'expire', 'failure'].includes(txStatus);
      if (isTerminalFailure) {
        setActiveMidtransSession(null);
        setPaymentError(
          statusRes.message ||
            `Transaksi (${orderId}) berstatus "${txStatus}". Silakan buat pembayaran baru.`
        );
        return 'FAILED' as const;
      }

      setActiveMidtransSession((prev) =>
        prev && prev.orderId === orderId
          ? {
              ...prev,
              statusMessage:
                statusRes.message ||
                'Menunggu penyelesaian pembayaran di Midtrans. Status diperiksa otomatis setiap 5 detik.'
            }
          : prev
      );
      if (!silentIfUnpaid) {
        setPaymentError(
          statusRes.message ||
            `Pembayaran masih berstatus "${txStatus}". Selesaikan transfer VA / scan QRIS terlebih dahulu lalu cek kembali.`
        );
      }
      return 'PENDING' as const;
    } catch (err: any) {
      if (!silentIfUnpaid) {
        setPaymentError(err.message || 'Gagal memeriksa status transaksi Midtrans.');
      }
      return 'ERROR' as const;
    } finally {
      setIsCheckingMidtransOrder((curr) => (curr === orderId ? null : curr));
    }
  }, []);

  useEffect(() => {
    const unsub = repo.subscribe(() => setTick((t) => t + 1));
    authApi.fetchSubscriptionInvoices().then((res) => {
      if (res.success) {
        setInvoices(res.invoices);
      }
    });
    authApi.getMidtransConfig().then((cfg) => {
      if (cfg.success) {
        setMidtransCfg({
          loaded: true,
          configured: cfg.configured,
          isProduction: cfg.isProduction,
          readyForProduction: Boolean(cfg.readyForProduction),
          keyModeMismatch: Boolean(cfg.keyModeMismatch),
          keyModeMismatchReason: cfg.keyModeMismatchReason || null,
          simulationAllowed: Boolean(cfg.simulationAllowed),
          clientKey: cfg.clientKey,
          snapScriptUrl: cfg.snapScriptUrl
        });
      } else {
        setMidtransCfg((prev) => ({ ...prev, loaded: true }));
      }
    });
    return () => unsub();
  }, []);

  // Auto-verify payment when redirected back from Midtrans Snap finish URL (?order_id=KHF-SUB-...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const returnedOrderId = params.get('order_id');
    if (
      returnedOrderId &&
      returnedOrderId.startsWith('KHF-SUB-') &&
      handledRedirectOrderRef.current !== returnedOrderId
    ) {
      handledRedirectOrderRef.current = returnedOrderId;
      void handleVerifyMidtransOrder(returnedOrderId, false);

      params.delete('order_id');
      params.delete('status_code');
      params.delete('transaction_status');
      const nextQuery = params.toString();
      const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, [handleVerifyMidtransOrder]);

  // Automatic silent status polling every 5 seconds while waiting for real QRIS / VA settlement
  useEffect(() => {
    if (!activeMidtransSession || !checkoutPlan) return;
    const orderId = activeMidtransSession.orderId;
    const intervalId = window.setInterval(() => {
      void handleVerifyMidtransOrder(orderId, true);
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [activeMidtransSession?.orderId, checkoutPlan, handleVerifyMidtransOrder]);

  useEffect(() => {
    if (!checkoutPlan && !selectedInvoiceModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCheckoutPlan(null);
        setSelectedInvoiceModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [checkoutPlan, selectedInvoiceModal]);

  if (!currentTenant) return null;

  const currentTier = currentTenant.subscription.tier;
  const currentStatus = currentTenant.subscription.status;

  const handleOpenCheckout = (plan: PlanDefinition, mode: 'PAID' | 'STARTER_TRIAL' = 'PAID') => {
    setPaymentError(null);
    setActiveMidtransSession(null);
    setCheckoutPlan(plan);
    setCheckoutMode(mode);
  };

  const launchMidtransSnapPopup = async (session: {
    orderId: string;
    snapToken: string;
    redirectUrl?: string;
    clientKey: string;
    snapScriptUrl: string;
    isProduction: boolean;
  }) => {
    try {
      await loadMidtransSnapScript(session.snapScriptUrl, session.clientKey);
      if (!window.snap) {
        throw new Error('Popup pembayaran Midtrans Snap tidak tersedia.');
      }
      window.snap.pay(session.snapToken, {
        onSuccess: () => {
          void handleVerifyMidtransOrder(session.orderId, false);
        },
        onPending: () => {
          setActiveMidtransSession({
            ...session,
            statusMessage:
              'Instruksi pembayaran (VA / QRIS) telah dibuat. Selesaikan transfer Anda — status diperiksa otomatis.'
          });
          void handleVerifyMidtransOrder(session.orderId, true);
        },
        onError: () => {
          setPaymentError(
            'Pembayaran dibatalkan atau gagal di Midtrans. Anda dapat membuka ulang jendela pembayaran atau memilih metode lain.'
          );
        },
        onClose: () => {
          setActiveMidtransSession((prev) =>
            prev
              ? {
                  ...prev,
                  statusMessage:
                    prev.statusMessage ||
                    'Jendela pembayaran ditutup. Jika Anda sudah transfer VA atau scan QRIS, sistem akan memverifikasi otomatis atau klik "Cek Status Pembayaran".'
                }
              : null
          );
        }
      });
    } catch (scriptErr: any) {
      setPaymentError(
        `${scriptErr?.message || 'Gagal membuka popup pembayaran.'} Gunakan tombol "Buka Halaman Bayar Midtrans" di bawah ini.`
      );
    }
  };

  const handleConfirmCheckout = async (forceInternalSimulation = false) => {
    if (!checkoutPlan) return;
    setPaymentError(null);
    setIsProcessingPayment(true);

    try {
      const isFreeOrTrial = Boolean(checkoutPlan.isFreePlan || checkoutMode === 'STARTER_TRIAL');

      // Free & 7-day Trial go directly via internal activation endpoint
      if (isFreeOrTrial || (forceInternalSimulation && midtransCfg.simulationAllowed)) {
        const idempotencyKey = `sub_${currentTenant.id}_${checkoutPlan.tier}_${checkoutMode}_${selectedPeriod}_${Date.now()}`;
        const res = await repo.checkoutSubscription({
          tier: checkoutPlan.tier,
          billingMonths: isFreeOrTrial ? 1 : selectedPeriod,
          billingCycle: !isFreeOrTrial && selectedPeriod === 12 ? 'ANNUAL' : 'MONTHLY',
          paymentMethod: isFreeOrTrial ? 'FREE_TRIAL' : 'SNAP_ALL',
          idempotencyKey
        });

        if (res.invoice) {
          setInvoices((prev) => [res.invoice!, ...prev.filter((i) => i.id !== res.invoice!.id)]);
          setSelectedInvoiceModal(res.invoice);
        }

        setUpgradedSuccess(
          res.message ||
            `Paket ${checkoutPlan.name} berhasil diaktifkan hingga ${formatDate(
              res.tenant?.subscription.expiresAt || currentTenant.subscription.expiresAt
            )}!`
        );
        setCheckoutPlan(null);
        setActiveMidtransSession(null);
        setTimeout(() => setUpgradedSuccess(null), 6000);
        return;
      }

      if (!midtransCfg.configured || midtransCfg.keyModeMismatch) {
        setPaymentError(
          midtransCfg.keyModeMismatchReason ||
            (midtransCfg.simulationAllowed
              ? 'Kredensial Midtrans belum diatur di server ini. Gunakan tombol "Simulasi Lokal (Dev)" di bawah untuk menguji aktivasi paket berbayar.'
              : 'Layanan pembayaran online Midtrans belum diaktifkan di server. Hubungi administrator platform.')
        );
        return;
      }

      // Paid SaaS Plans use real Midtrans Snap Transaction API with SNAP_ALL
      // (omits enabled_payments so Midtrans shows every payment channel active on merchant account)
      const snapRes = await authApi.createMidtransSnapTransaction({
        tier: checkoutPlan.tier,
        billingMonths: selectedPeriod,
        billingCycle: selectedPeriod === 12 ? 'ANNUAL' : 'MONTHLY',
        paymentMethod: 'SNAP_ALL'
      });

      if (!snapRes.success || !snapRes.snapToken || !snapRes.orderId || !snapRes.clientKey) {
        setPaymentError(
          snapRes.error ||
            'Gateway pembayaran Midtrans belum siap memproses transaksi. Silakan coba lagi atau hubungi dukungan.'
        );
        return;
      }

      if (snapRes.invoice) {
        setInvoices((prev) => [snapRes.invoice!, ...prev.filter((i) => i.id !== snapRes.invoice!.id)]);
      }

      const session = {
        orderId: snapRes.orderId,
        snapToken: snapRes.snapToken,
        redirectUrl: snapRes.redirectUrl,
        clientKey: snapRes.clientKey,
        snapScriptUrl: snapRes.snapScriptUrl || midtransCfg.snapScriptUrl,
        isProduction: Boolean(snapRes.isProduction),
        statusMessage: 'Memuat jendela pembayaran resmi Midtrans...'
      };
      setActiveMidtransSession(session);
      await launchMidtransSnapPopup(session);
    } catch (err: any) {
      setPaymentError(err.message || 'Gagal memproses pembayaran paket langganan.');
    } finally {
      setIsProcessingPayment(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Status Langganan */}
      <div className="bg-surface p-4 sm:p-6 rounded-2xl sm:rounded-3xl shadow-sm border border-line flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="p-1.5 rounded-lg bg-accent/20 text-brand shrink-0">
              <Crown className="w-4 h-4" />
            </span>
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted">
              Manajemen Paket & Pembayaran SaaS
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                currentStatus === 'ACTIVE'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              {currentStatus === 'TRIAL' ? 'FREE TRIAL 1 MINGGU (OTOMATIS KE FREE JIKA HABIS)' : 'AKTIF'}
            </span>
          </div>
          <h2 className="text-lg sm:text-2xl font-black text-ink leading-snug break-words">
            Paket Saat Ini:{' '}
            {currentTier === 'FREE_TRIAL'
              ? 'FREE (Rp 0 • 1 Outlet • 1 Akun Staf)'
              : currentTier === 'STARTER' && currentStatus === 'TRIAL'
              ? 'STARTER BISNIS (Free Trial 1 Minggu)'
              : currentTier}
          </h2>
          <p className="text-xs text-muted mt-1 flex flex-wrap items-center gap-2">
            <span>
              {currentTier === 'FREE_TRIAL'
                ? 'Status: Aktif Selamanya (Rp 0) • 1 Outlet • 1 Akun Staf'
                : currentStatus === 'TRIAL'
                ? `Masa Trial 1 Minggu berakhir pada: ${formatDate(
                    currentTenant.subscription.expiresAt
                  )} (Otomatis kembali ke Paket Free jika tidak diperpanjang)`
                : `Berlaku hingga: ${formatDate(currentTenant.subscription.expiresAt)}`}
            </span>
            {currentTenant.subscription.lastInvoiceNumber && (
              <span className="px-2 py-0.5 rounded-md bg-subtle text-ink font-semibold break-all">
                Invoice Terakhir: {currentTenant.subscription.lastInvoiceNumber}
              </span>
            )}
          </p>
        </div>

        {/* Usage meters */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5 sm:gap-3 w-full lg:w-auto shrink-0">
          <div className="p-3 sm:p-3.5 rounded-2xl bg-canvas border border-line text-xs sm:min-w-[140px] min-w-0">
            <div className="text-muted font-semibold flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-brand shrink-0" />
              <span className="truncate">Kuota Outlet</span>
            </div>
            <div className="text-sm font-black text-ink mt-1 tabular-nums truncate">
              {outlets.length} / {currentTenant.subscription.maxOutlets} Outlet
            </div>
          </div>

          <div className="p-3 sm:p-3.5 rounded-2xl bg-canvas border border-line text-xs sm:min-w-[140px] min-w-0">
            <div className="text-muted font-semibold flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-brand shrink-0" />
              <span className="truncate">Kuota Staf</span>
            </div>
            <div className="text-sm font-black text-ink mt-1 tabular-nums truncate">
              {employees.length} / {currentTenant.subscription.maxEmployees} Staf
            </div>
          </div>
        </div>
      </div>

      {upgradedSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{upgradedSuccess}</span>
          </div>
          {invoices[0] && (
            <button
              onClick={() => {
                const latestInvoice = invoices[0];
                if (latestInvoice) setSelectedInvoiceModal(latestInvoice);
              }}
              className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-[11px] font-extrabold hover:bg-emerald-800 cursor-pointer shrink-0"
            >
              Lihat Invoice
            </button>
          )}
        </div>
      )}

      {/* Billing Cycle Toggle: Bulanan vs Tahunan (Default: Tahunan) */}
      <div className="bg-surface p-3.5 sm:p-4 rounded-2xl border border-line shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-black text-ink">Pilih Siklus Tagihan Berlangganan</h3>
          <p className="text-xs text-muted">Hemat ~20% dengan siklus penagihan Tahunan (12 bulan)</p>
        </div>
        <div className="grid grid-cols-2 sm:inline-flex gap-1 p-1 rounded-2xl bg-canvas border border-line w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setSelectedPeriod(1)}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px] ${
              selectedPeriod === 1
                ? 'bg-panel text-on-panel shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            <span className="whitespace-nowrap">Bulanan</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedPeriod(12)}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px] ${
              selectedPeriod === 12
                ? 'bg-panel text-on-panel shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            <span className="whitespace-nowrap">Tahunan</span>
            <span className="px-1.5 py-0.5 rounded-md bg-accent text-ink text-[9px] font-black leading-none whitespace-nowrap">
              Hemat ~20%
            </span>
          </button>
        </div>
      </div>

      {/* Pricing Cards (4 Tiers including Free) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6 sm:gap-5 pt-2 items-stretch">
        {PLANS.map((p) => {
          const isCurrent = currentTier === p.tier;
          const isAnnual = selectedPeriod === 12;
          const effectiveMonthlyPrice = p.isFreePlan
            ? 0
            : isAnnual
            ? p.annualMonthlyPrice
            : selectedPeriod === 6
            ? Math.round(p.price * 0.9)
            : p.price;

          return (
            <div
              key={p.tier}
              className={`rounded-2xl sm:rounded-3xl p-5 sm:p-6 border flex flex-col justify-between transition-all relative min-w-0 ${
                p.recommended
                  ? 'bg-gradient-to-b from-white to-canvas border-accent shadow-lg ring-1 ring-accent'
                  : p.hasWeeklyTrial
                  ? 'bg-gradient-to-b from-emerald-50/40 to-white border-emerald-300 shadow-sm'
                  : 'bg-surface border-line shadow-sm hover:border-accent/50'
              }`}
            >
              {p.recommended && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-panel text-accent-ink font-extrabold text-[10px] uppercase tracking-wider shadow-sm flex items-center gap-1 whitespace-nowrap">
                  <Crown className="w-3 h-3 text-accent-ink" />
                  <span>Paling Diminati</span>
                </div>
              )}

              {p.hasWeeklyTrial && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-emerald-700 text-white font-extrabold text-[10px] uppercase tracking-wider shadow-sm whitespace-nowrap">
                  Gratis Uji Coba 7 Hari
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-black text-base sm:text-lg text-ink break-words">{p.name}</h3>
                  {isCurrent && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-black text-[10px] shrink-0">
                      AKTIF
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted mt-1.5 leading-relaxed">{p.tagline}</p>

                <div className="my-4">
                  {p.isFreePlan ? (
                    <div className="tabular-nums">
                      <span className="text-xl sm:text-2xl font-black text-ink">Rp 0</span>
                      <span className="text-xs text-muted font-semibold"> / {p.period}</span>
                      <div className="text-[10px] text-emerald-700 font-bold mt-0.5">
                        Gratis selamanya tanpa biaya langganan
                      </div>
                    </div>
                  ) : (
                    <div className="tabular-nums">
                      <span className="text-xl sm:text-2xl font-black text-ink">
                        {formatIDR(effectiveMonthlyPrice)}
                      </span>
                      <span className="text-xs text-muted font-medium"> / {p.period}</span>
                      {isAnnual ? (
                        <div className="text-[10px] text-emerald-700 font-bold mt-0.5">
                          <span className="line-through text-muted mr-1">
                            {formatIDR(p.price)}/bln
                          </span>
                          <span>({formatIDR(p.annualTotal)} / tahun)</span>
                        </div>
                      ) : (
                        <div className="text-[10px] text-muted font-medium mt-0.5">
                          Ditagih bulanan • Hemat ~20% jika Tahunan
                        </div>
                      )}
                    </div>
                  )}
                  <div className="mt-2 inline-block px-2.5 py-1 rounded-lg bg-canvas border border-line text-[11px] font-black text-brand">
                    {p.quotaBadge}
                  </div>

                  {p.highlightText && (
                    <div className="mt-2.5 px-2.5 py-1.5 rounded-xl bg-accent/15 border border-accent/40 text-[11px] font-extrabold text-ink leading-snug">
                      ✓ {p.highlightText}
                    </div>
                  )}

                  {p.trialNote && (
                    <p className="mt-2.5 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-xl px-2.5 py-1.5 font-semibold leading-relaxed">
                      {p.trialNote}
                    </p>
                  )}
                </div>

                <div className="space-y-2.5 pt-3 border-t border-line text-xs">
                  {p.features.map((f, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-ink">
                      <Check className="w-3.5 h-3.5 text-ok-ink shrink-0 mt-0.5" />
                      <span className="leading-snug">{f}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-line space-y-2">
                {isCurrent ? (
                  <>
                    <div className="w-full py-2.5 px-3 rounded-2xl bg-ok/15 text-ok-ink font-extrabold text-xs flex items-center justify-center gap-1.5 text-center">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>
                        {currentStatus === 'TRIAL' ? 'Sedang Gratis Uji Coba 7 Hari' : 'Paket Sedang Aktif'}
                      </span>
                    </div>
                    {!p.isFreePlan && (
                      <button
                        type="button"
                        onClick={() => handleOpenCheckout(p, 'PAID')}
                        className="w-full py-2.5 px-3 min-h-[44px] rounded-xl border border-strong text-ink font-extrabold text-xs hover:bg-canvas transition cursor-pointer flex items-center justify-center gap-1.5 text-center"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {currentStatus === 'TRIAL'
                            ? `Bayar & Aktifkan Penuh (${formatIDR(effectiveMonthlyPrice)}/bln)`
                            : 'Perpanjang Masa Aktif'}
                        </span>
                      </button>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    {p.hasWeeklyTrial && (
                      <button
                        type="button"
                        onClick={() => handleOpenCheckout(p, 'STARTER_TRIAL')}
                        className="w-full py-2.5 px-3 min-h-[44px] rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs active:scale-95 transition cursor-pointer flex items-center justify-center gap-1.5 shadow-xs text-center"
                      >
                        <span>Coba Gratis 7 Hari (Rp 0)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenCheckout(p, 'PAID')}
                      className={`w-full py-3 px-3 min-h-[44px] rounded-2xl font-extrabold text-xs active:scale-95 transition cursor-pointer flex items-center justify-center gap-1.5 shadow-sm text-center ${
                        p.isFreePlan
                          ? 'bg-gray-900 text-white hover:bg-gray-800'
                          : 'bg-panel text-on-panel hover:bg-panel-2'
                      }`}
                    >
                      <span>
                        {p.isFreePlan ? 'Beralih ke Paket Free (Rp 0)' : `Pilih & Bayar ${p.name}`}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-accent-ink shrink-0" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Catatan Bawah (Footer Pricing) */}
      <div className="p-4 rounded-2xl bg-surface border border-line/80 text-center space-y-1 text-xs text-muted shadow-2xs">
        <p className="font-semibold text-ink">
          • Seluruh paket berbayar ditagih sesuai siklus pilihan dan dapat dibatalkan kapan saja tanpa penalti.
        </p>
        <p className="text-muted">
          • Upgrade paket berlaku instan dengan penyesuaian sisa masa aktif secara proporsional (prorata).
        </p>
      </div>

      {/* Billing & Invoice History Section */}
      <div className="bg-surface p-4 sm:p-6 rounded-3xl shadow-sm border border-line">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-brand" />
            <div>
              <h3 className="text-base font-black text-ink">Riwayat Invoice Langganan</h3>
              <p className="text-xs text-muted">Bukti pembayaran resmi langganan KHAEFLOW.</p>
            </div>
          </div>

          <ExportMenu
            compact
            label="Export Riwayat Invoice"
            options={() => ({
              filename: `riwayat-invoice-saas-${currentTenant.name}`,
              title: 'Riwayat Pembayaran & Faktur (Invoice) Langganan SaaS',
              tenantName: currentTenant.name,
              summaryItems: [
                { label: 'Total Invoice Tercatat', value: `${invoices.length} Faktur` },
                { label: 'Paket Aktif Saat Ini', value: currentTier }
              ],
              columns: [
                { header: 'No. Invoice', key: 'invoiceNumber', width: 1.5 },
                { header: 'Tanggal Lunas', key: 'paidAt', width: 1.2 },
                { header: 'Paket Langganan', key: 'tier', width: 1.2 },
                { header: 'Durasi', key: 'duration', width: 1, align: 'center' },
                { header: 'Metode Bayar', key: 'paymentMethod', width: 1.1 },
                { header: 'Total Dibayar', key: 'totalAmount', width: 1.3, align: 'right', isCurrency: true },
                { header: 'Status', key: 'status', width: 0.9, align: 'center' }
              ],
              rows: invoices.map((inv) => ({
                invoiceNumber: inv.invoiceNumber,
                paidAt: formatDate(inv.paidAt),
                tier: inv.tier,
                duration: inv.tier === 'FREE_TRIAL' ? 'Gratis Selamanya' : `${inv.billingMonths} Bulan`,
                paymentMethod: inv.paymentMethod,
                totalAmount: formatIDR(inv.totalAmount),
                status: inv.status
              }))
            })}
          />
        </div>

        {invoices.length === 0 ? (
          <div className="p-8 rounded-2xl bg-canvas border border-dashed border-accent/40 text-center text-xs text-muted">
            Belum ada invoice. Pilih paket di atas untuk mengaktifkan langganan.
          </div>
        ) : (
          <>
            {/* Mobile Invoice Cards */}
            <div className="md:hidden space-y-3">
              {invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="p-4 rounded-2xl bg-canvas border border-line/80 space-y-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-black text-ink truncate">{inv.invoiceNumber}</div>
                      <div className="text-[11px] text-muted tabular-nums mt-0.5">
                        {formatDate(inv.paidAt)} · {inv.paymentMethod}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full border font-extrabold text-[10px] shrink-0 ${
                        inv.status === 'PAID'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : inv.status === 'PENDING'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-red-50 text-red-700 border-red-200'
                      }`}
                    >
                      {inv.status}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-line/70">
                    <span className="font-bold text-brand">
                      {inv.tier} ({inv.tier === 'FREE_TRIAL' ? 'Gratis' : `${inv.billingMonths} Bln`})
                    </span>
                    <span className="font-black text-sm text-ink tabular-nums">
                      {formatIDR(inv.totalAmount)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {inv.status === 'PENDING' && (
                      <button
                        type="button"
                        disabled={isCheckingMidtransOrder === inv.invoiceNumber}
                        onClick={() => handleVerifyMidtransOrder(inv.invoiceNumber)}
                        className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            isCheckingMidtransOrder === inv.invoiceNumber ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Cek Status</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedInvoiceModal(inv)}
                      className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-surface border border-line hover:border-primary text-ink font-bold text-xs cursor-pointer"
                    >
                      Detail Struk
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line text-muted uppercase text-[10px]">
                    <th className="py-3 px-3">No. Invoice</th>
                    <th className="py-3 px-3">Tanggal</th>
                    <th className="py-3 px-3">Paket & Durasi</th>
                    <th className="py-3 px-3">Metode Bayar</th>
                    <th className="py-3 px-3">Total Bayar</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-canvas/60">
                      <td className="py-3 px-3 font-black text-ink">{inv.invoiceNumber}</td>
                      <td className="py-3 px-3 text-muted tabular-nums">{formatDate(inv.paidAt)}</td>
                      <td className="py-3 px-3 font-bold text-brand">
                        {inv.tier} ({inv.tier === 'FREE_TRIAL' ? 'Gratis Selamanya' : `${inv.billingMonths} Bulan`})
                      </td>
                      <td className="py-3 px-3 text-ink font-semibold">{inv.paymentMethod}</td>
                      <td className="py-3 px-3 font-black text-ink tabular-nums">
                        {formatIDR(inv.totalAmount)}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full border font-extrabold text-[10px] ${
                            inv.status === 'PAID'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : inv.status === 'PENDING'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {inv.status === 'PENDING' && (
                            <button
                              type="button"
                              disabled={isCheckingMidtransOrder === inv.invoiceNumber}
                              onClick={() => handleVerifyMidtransOrder(inv.invoiceNumber)}
                              className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 font-extrabold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  isCheckingMidtransOrder === inv.invoiceNumber ? 'animate-spin' : ''
                                }`}
                              />
                              <span>Cek Status</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedInvoiceModal(inv)}
                            className="px-3 py-1.5 rounded-xl border border-line hover:border-primary text-ink font-bold text-[11px] cursor-pointer"
                          >
                            Detail Struk
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Modal Checkout & Pembayaran Paket SaaS */}
      {checkoutPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-panel-2/65 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
          {/* Backdrop click dismiss */}
          <div
            className="fixed inset-0"
            onClick={() => setCheckoutPlan(null)}
            aria-hidden="true"
          />

          <div className="relative w-full max-w-2xl rounded-3xl bg-surface shadow-2xl border border-accent/30 text-ink z-10 max-h-[92dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Top Brand Accent Bar */}
            <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-primary shrink-0" />

            {/* Sticky Header */}
            <div className="px-6 py-4 border-b border-line bg-surface flex items-center justify-between shrink-0">
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-accent-ink">
                  Checkout Langganan SaaS
                </div>
                <h3 className="text-lg sm:text-xl font-black text-ink mt-0.5">
                  {checkoutPlan.isFreePlan
                    ? 'Aktivasi Paket Free (Rp 0 • 1 Outlet • 1 Akun Staf)'
                    : checkoutMode === 'STARTER_TRIAL'
                    ? 'Aktivasi Free Trial 1 Minggu — Starter Bisnis'
                    : `Pembayaran Paket ${checkoutPlan.name}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutPlan(null)}
                className="w-9 h-9 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label="Tutup dialog checkout"
                title="Tutup (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-6 overflow-y-auto flex-1">
              {paymentError && (
                <div className="mb-4 p-3 rounded-xl bg-red-50 text-red-700 text-xs border border-red-200 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{paymentError}</span>
                </div>
              )}

              {checkoutPlan.isFreePlan || checkoutMode === 'STARTER_TRIAL' ? (
                <div className="space-y-4 text-xs">
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2">
                    <div className="font-black text-sm flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      <span>
                        {checkoutPlan.isFreePlan
                          ? 'Paket Free Rp 0 (1 Outlet • 1 Akun Staf)'
                          : 'Free Trial 1 Minggu (7 Hari) Starter Bisnis — Rp 0'}
                      </span>
                    </div>
                    <p className="text-emerald-800 leading-relaxed">
                      {checkoutPlan.isFreePlan
                        ? 'Paket Free memberikan akses 1 Outlet dan 1 akun Staf/Kasir secara gratis tanpa biaya bulanan. Anda dapat meng-upgrade ke Starter, Business, atau Enterprise kapan saja.'
                        : 'Anda mendapatkan akses penuh Starter Bisnis (1 Outlet • 3 Akun Staf + Fitur Download PDF & CSV) gratis selama 1 minggu (7 hari). Ketika masa trial 7 hari habis dan belum diperpanjang, akun akan otomatis berganti ke paket Free (1 Outlet • 1 Akun Staf, Rp 0).'}
                    </p>
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setCheckoutPlan(null)}
                      className="flex-1 py-3 rounded-2xl border border-line font-bold cursor-pointer hover:bg-subtle transition"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={isProcessingPayment}
                      onClick={() => handleConfirmCheckout()}
                      className="flex-1 py-3 rounded-2xl bg-emerald-700 text-white font-black hover:bg-emerald-800 disabled:opacity-50 cursor-pointer transition"
                    >
                      {isProcessingPayment
                        ? 'Mengaktifkan...'
                        : checkoutPlan.isFreePlan
                        ? 'Aktifkan Paket Free (Rp 0)'
                        : 'Mulai Free Trial 1 Minggu (Rp 0)'}
                    </button>
                  </div>
                </div>
              ) : (
                (() => {
                  const pricing = calculatePlanCheckout(
                    checkoutPlan,
                    selectedPeriod,
                    checkoutPlan.isFreePlan
                  );
                  const canPayOnline = midtransCfg.configured && !midtransCfg.keyModeMismatch;

                  return (
                    <div className="space-y-5 text-xs">
                      {/* Status Gateway Pembayaran Midtrans */}
                      <div
                        className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          midtransCfg.keyModeMismatch
                            ? 'bg-red-50 border-red-200 text-red-900'
                            : midtransCfg.readyForProduction
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : midtransCfg.configured
                            ? 'bg-amber-50 border-amber-200 text-amber-950'
                            : 'bg-slate-50 border-slate-200 text-slate-800'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="font-black flex items-center gap-1.5">
                            <CreditCard className="w-4 h-4 shrink-0" />
                            <span>
                              {midtransCfg.keyModeMismatch
                                ? 'Konfigurasi Kunci Midtrans Tidak Cocok'
                                : midtransCfg.readyForProduction
                                ? 'Pembayaran Resmi Midtrans Aktif'
                                : midtransCfg.configured
                                ? 'Mode Sandbox Midtrans (Uji Coba)'
                                : 'Gateway Pembayaran Midtrans Belum Aktif'}
                            </span>
                          </div>
                          <p className="text-[11px] opacity-85 leading-relaxed">
                            {midtransCfg.keyModeMismatch
                              ? midtransCfg.keyModeMismatchReason ||
                                'Pastikan MIDTRANS_IS_PRODUCTION sesuai dengan jenis Server/Client Key Midtrans.'
                              : midtransCfg.readyForProduction
                              ? 'Pembayaran uang asli diproses aman via Midtrans. Paket aktif otomatis setelah lunas.'
                              : midtransCfg.configured
                              ? 'Server masih memakai Midtrans Sandbox (uji coba). Untuk transaksi asli, set MIDTRANS_IS_PRODUCTION=true dengan kunci Production.'
                              : 'Aktifkan MIDTRANS_SERVER_KEY, MIDTRANS_CLIENT_KEY, dan MIDTRANS_IS_PRODUCTION=true pada server untuk menerima pembayaran asli.'}
                          </p>
                        </div>
                        {midtransCfg.configured && !midtransCfg.isProduction && !midtransCfg.keyModeMismatch && (
                          <a
                            href="https://simulator.sandbox.midtrans.com/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-xl bg-surface border border-amber-300 text-amber-900 font-extrabold text-[11px] inline-flex items-center gap-1 shrink-0 hover:bg-amber-100 transition"
                          >
                            <span>Sandbox Simulator</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      {/* Durasi Langganan */}
                      <div>
                        <label className="block font-bold text-ink mb-2">
                          1. Pilih Siklus Tagihan Berlangganan
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {[
                            { m: 1 as const, title: 'Bulanan (1 Bulan)', sub: `${formatIDR(checkoutPlan.price)} / bulan` },
                            {
                              m: 12 as const,
                              title: 'Tahunan (12 Bulan • Hemat ~20%)',
                              sub: `${formatIDR(checkoutPlan.annualMonthlyPrice)} / bln (${formatIDR(checkoutPlan.annualTotal)} / tahun)`
                            }
                          ].map((opt) => (
                            <button
                              key={opt.m}
                              type="button"
                              onClick={() => setSelectedPeriod(opt.m)}
                              className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                                selectedPeriod === opt.m
                                  ? 'bg-panel text-on-panel border-strong font-black shadow-xs ring-2 ring-accent'
                                  : 'bg-canvas text-ink border-line font-semibold hover:bg-subtle/50'
                              }`}
                            >
                              <div className="text-xs">{opt.title}</div>
                              <div className="text-[10px] opacity-80 mt-0.5">{opt.sub}</div>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Metode Pembayaran Otomatis Midtrans Snap */}
                      <div>
                        <label className="block font-bold text-ink mb-2">
                          2. Metode Pembayaran (Midtrans Snap)
                        </label>
                        <div className="p-3.5 rounded-2xl border border-strong/20 bg-canvas flex items-start gap-3">
                          <div className="p-2 rounded-xl bg-panel text-accent-ink shrink-0">
                            <CreditCard className="w-4 h-4" />
                          </div>
                          <div className="space-y-1">
                            <div className="font-black text-ink text-xs">
                              Pilih Langsung di Jendela Pembayaran Midtrans
                            </div>
                            <div className="text-[11px] text-muted leading-snug">
                              QRIS, Virtual Account Bank, GoPay/ShopeePay, dan Kartu ditampilkan otomatis sesuai kanal yang aktif pada akun Midtrans merchant.
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Ringkasan Metode & Rincian Tagihan */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                        {/* Panel Kiri: Info Pembayaran Aman */}
                        <div className="p-4 rounded-2xl bg-canvas border border-line flex flex-col justify-between space-y-3">
                          <div className="space-y-2">
                            <div className="text-[11px] font-black text-ink uppercase tracking-wider">
                              Ringkasan Pembayaran
                            </div>
                            <p className="text-[11px] text-muted leading-relaxed">
                              Tagihan resmi dibuat unik melalui Midtrans Snap dan berlaku 24 jam. Pilih kanal pembayaran yang tersedia langsung pada popup Midtrans.
                            </p>
                          </div>

                          <div className="p-2.5 rounded-xl bg-surface border border-line text-[11px] text-muted flex items-start gap-2">
                            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            <span>
                              Kuota otomatis aktif menjadi{' '}
                              <strong className="text-ink">{checkoutPlan.maxOutlets} Outlet</strong> &{' '}
                              <strong className="text-ink">{checkoutPlan.maxEmployees} Akun Staf</strong>{' '}
                              segera setelah pembayaran diterima.
                            </span>
                          </div>
                        </div>

                        {/* Panel Kanan: Rincian Tagihan */}
                        <div className="p-4 rounded-2xl bg-surface border border-line flex flex-col justify-between space-y-3 tabular-nums">
                          <div className="space-y-2">
                            <div className="font-black text-xs text-ink pb-2 border-b border-line">
                              Rincian Tagihan Langganan
                            </div>
                            <div className="flex justify-between text-muted">
                              <span>
                                {checkoutPlan.name} ({selectedPeriod} Bulan)
                              </span>
                              <span className="font-bold">{formatIDR(pricing.baseAmount)}</span>
                            </div>
                            {pricing.discountAmount > 0 && (
                              <div className="flex justify-between text-emerald-700 font-bold">
                                <span>Diskon Periode ({selectedPeriod === 12 ? '20%' : '10%'})</span>
                                <span>- {formatIDR(pricing.discountAmount)}</span>
                              </div>
                            )}
                            <div className="flex justify-between text-muted">
                              <span>PPN (11%)</span>
                              <span className="font-semibold">{formatIDR(pricing.taxAmount)}</span>
                            </div>
                          </div>

                          <div className="pt-3 border-t border-line flex items-center justify-between">
                            <span className="font-black text-xs text-ink">Total Bayar</span>
                            <span className="text-lg font-black text-ink">
                              {formatIDR(pricing.totalAmount)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Panel Sesi Transaksi Midtrans Snap Aktif (Pending / Siap Diverifikasi) */}
                      {activeMidtransSession && (
                        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-[10px] font-black uppercase tracking-wider text-amber-800">
                                Tagihan Pembayaran Aktif
                                {!activeMidtransSession.isProduction ? ' (Sandbox)' : ''}
                              </div>
                              <div className="font-mono font-black text-xs text-ink mt-0.5">
                                Order ID: {activeMidtransSession.orderId}
                              </div>
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 font-extrabold text-[10px]">
                              MENUNGGU PEMBAYARAN
                            </span>
                          </div>

                          {activeMidtransSession.statusMessage && (
                            <p className="text-[11px] text-amber-950 leading-relaxed">
                              {activeMidtransSession.statusMessage}
                            </p>
                          )}

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => launchMidtransSnapPopup(activeMidtransSession)}
                              className="px-3.5 py-2 rounded-xl bg-panel text-on-panel font-extrabold text-[11px] hover:bg-panel-2 cursor-pointer transition"
                            >
                              Buka Ulang Popup Pembayaran
                            </button>
                            {activeMidtransSession.redirectUrl && (
                              <a
                                href={activeMidtransSession.redirectUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3.5 py-2 rounded-xl bg-surface border border-amber-300 text-ink font-bold text-[11px] inline-flex items-center gap-1 hover:bg-amber-100 transition"
                              >
                                <span>Buka Halaman Bayar Midtrans</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={isCheckingMidtransOrder === activeMidtransSession.orderId}
                              onClick={() => handleVerifyMidtransOrder(activeMidtransSession.orderId, false)}
                              className="px-3.5 py-2 rounded-xl bg-emerald-700 text-white font-extrabold text-[11px] inline-flex items-center gap-1.5 hover:bg-emerald-800 disabled:opacity-50 cursor-pointer transition"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  isCheckingMidtransOrder === activeMidtransSession.orderId
                                    ? 'animate-spin'
                                    : ''
                                }`}
                              />
                              <span>
                                {isCheckingMidtransOrder === activeMidtransSession.orderId
                                  ? 'Memeriksa Status...'
                                  : 'Cek Status Pembayaran'}
                              </span>
                            </button>
                          </div>
                          <p className="text-[10px] text-amber-900/85 leading-relaxed">
                            Jika popup menampilkan <em>&ldquo;No payment channels available&rdquo;</em>, aktifkan kanal pembayaran (QRIS / Virtual Account / GoPay) pada <strong>Midtrans Dashboard ({activeMidtransSession.isProduction ? 'Production' : 'Sandbox'}) → Settings → Snap Preferences → Payment Channels</strong>.
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-3 pt-2">
                        <button
                          type="button"
                          onClick={() => setCheckoutPlan(null)}
                          className="px-5 py-3 rounded-2xl border border-line font-bold cursor-pointer hover:bg-subtle transition"
                        >
                          Batal
                        </button>

                        {!midtransCfg.configured && midtransCfg.simulationAllowed && (
                          <button
                            type="button"
                            disabled={isProcessingPayment}
                            onClick={() => handleConfirmCheckout(true)}
                            className="px-4 py-3 rounded-2xl border border-accent bg-canvas text-ink font-bold hover:bg-subtle disabled:opacity-50 cursor-pointer transition"
                            title="Hanya tersedia di lingkungan pengembangan lokal (non-production)"
                          >
                            Simulasi Lokal (Dev)
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isProcessingPayment || !midtransCfg.loaded || !canPayOnline}
                          onClick={() => handleConfirmCheckout(false)}
                          className="flex-1 py-3 px-4 rounded-2xl bg-panel text-on-panel font-black hover:bg-panel-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 transition"
                        >
                          <CheckCircle2 className="w-4 h-4 text-accent-ink" />
                          <span>
                            {isProcessingPayment
                              ? 'Menghubungkan Midtrans...'
                              : `Bayar Sekarang — ${formatIDR(pricing.totalAmount)}`}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Struk / Invoice Pembayaran SaaS */}
      {selectedInvoiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-panel-2/65 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-150">
          {/* Backdrop click dismiss */}
          <div
            className="fixed inset-0"
            onClick={() => setSelectedInvoiceModal(null)}
            aria-hidden="true"
          />

          <div className="relative w-full max-w-md rounded-3xl bg-surface shadow-2xl border border-accent/30 text-ink z-10 overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Top Brand Accent Bar */}
            <div className="h-1.5 w-full bg-gradient-to-r from-ok via-accent to-panel" />

            <div className="px-6 py-4 border-b border-line flex items-center justify-between bg-surface">
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                  INVOICE LUNAS • {selectedInvoiceModal.status}
                </div>
                <h3 className="text-base font-black text-ink mt-0.5 font-mono">
                  {selectedInvoiceModal.invoiceNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoiceModal(null)}
                className="w-9 h-9 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label="Tutup detail invoice"
                title="Tutup (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-2.5 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted">Nama Bisnis (Tenant)</span>
                <span className="font-bold text-ink">{currentTenant.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Paket Langganan</span>
                <span className="font-black text-brand">{selectedInvoiceModal.tier}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Durasi Aktif</span>
                <span className="font-semibold">
                  {selectedInvoiceModal.tier === 'FREE_TRIAL'
                    ? 'Gratis Selamanya'
                    : `${selectedInvoiceModal.billingMonths} Bulan`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Metode Pembayaran</span>
                <span className="font-semibold">{selectedInvoiceModal.paymentMethod}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Tanggal Pembayaran</span>
                <span className="font-semibold">{formatDate(selectedInvoiceModal.paidAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Berlaku Sampai</span>
                <span className="font-bold text-emerald-700">
                  {formatDate(selectedInvoiceModal.periodEnd)}
                </span>
              </div>

              <div className="pt-3 border-t border-line space-y-1.5">
                <div className="flex justify-between text-muted">
                  <span>Harga Dasar</span>
                  <span>{formatIDR(selectedInvoiceModal.baseAmount)}</span>
                </div>
                {selectedInvoiceModal.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Diskon Periode</span>
                    <span>- {formatIDR(selectedInvoiceModal.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-muted">
                  <span>PPN (11%)</span>
                  <span>{formatIDR(selectedInvoiceModal.taxAmount)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-line font-black text-sm text-ink">
                  <span>Total Dibayar</span>
                  <span>{formatIDR(selectedInvoiceModal.totalAmount)}</span>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-line bg-canvas/60 flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportToPDF({
                      filename: `invoice-${selectedInvoiceModal.invoiceNumber}`,
                      title: `FAKTUR PEMBAYARAN LANGGANAN SAAS — ${selectedInvoiceModal.invoiceNumber}`,
                      subtitle: `Status: ${selectedInvoiceModal.status} • Tanggal Bayar: ${formatDate(
                        selectedInvoiceModal.paidAt
                      )}`,
                      tenantName: currentTenant.name,
                      summaryItems: [
                        { label: 'Nomor Invoice', value: selectedInvoiceModal.invoiceNumber },
                        { label: 'Paket SaaS', value: selectedInvoiceModal.tier },
                        { label: 'Metode Bayar', value: selectedInvoiceModal.paymentMethod },
                        { label: 'Total Lunas', value: formatIDR(selectedInvoiceModal.totalAmount) }
                      ],
                      columns: [
                        { header: 'Deskripsi Tagihan', key: 'desc', width: 2.5 },
                        { header: 'Durasi / Keterangan', key: 'period', width: 1.5 },
                        { header: 'Nominal (IDR)', key: 'amount', width: 1.3, align: 'right', isCurrency: true }
                      ],
                      rows: [
                        {
                          desc: `Paket Langganan ${selectedInvoiceModal.tier}`,
                          period:
                            selectedInvoiceModal.tier === 'FREE_TRIAL'
                              ? 'Gratis Selamanya'
                              : `${selectedInvoiceModal.billingMonths} Bulan`,
                          amount: formatIDR(selectedInvoiceModal.baseAmount)
                        },
                        {
                          desc: 'Potongan Diskon Periode',
                          period: `Berlaku s/d ${formatDate(selectedInvoiceModal.periodEnd)}`,
                          amount: `-${formatIDR(selectedInvoiceModal.discountAmount)}`
                        },
                        {
                          desc: 'PPN (11%)',
                          period: 'Pajak Pertambahan Nilai',
                          amount: formatIDR(selectedInvoiceModal.taxAmount)
                        },
                        {
                          desc: 'TOTAL PEMBAYARAN SAH',
                          period: selectedInvoiceModal.status,
                          amount: formatIDR(selectedInvoiceModal.totalAmount)
                        }
                      ]
                    })
                  }
                  className="flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] rounded-xl bg-red-50 border border-red-200 text-red-800 font-extrabold text-xs hover:bg-red-100 cursor-pointer transition"
                >
                  <FileText className="w-4 h-4" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportToExcel({
                      filename: `invoice-${selectedInvoiceModal.invoiceNumber}`,
                      title: `FAKTUR PEMBAYARAN LANGGANAN SAAS — ${selectedInvoiceModal.invoiceNumber}`,
                      tenantName: currentTenant.name,
                      summaryItems: [
                        { label: 'Nomor Invoice', value: selectedInvoiceModal.invoiceNumber },
                        { label: 'Total Dibayar', value: formatIDR(selectedInvoiceModal.totalAmount) }
                      ],
                      columns: [
                        { header: 'Komponen Tagihan', key: 'desc', width: 2.2 },
                        { header: 'Keterangan', key: 'period', width: 1.5 },
                        { header: 'Nominal (IDR)', key: 'amount', width: 1.3, align: 'right', isCurrency: true }
                      ],
                      rows: [
                        {
                          desc: `Paket ${selectedInvoiceModal.tier}`,
                          period: `${selectedInvoiceModal.billingMonths} Bulan`,
                          amount: formatIDR(selectedInvoiceModal.baseAmount)
                        },
                        {
                          desc: 'Diskon',
                          period: '-',
                          amount: `-${formatIDR(selectedInvoiceModal.discountAmount)}`
                        },
                        {
                          desc: 'PPN (11%)',
                          period: 'Pajak',
                          amount: formatIDR(selectedInvoiceModal.taxAmount)
                        },
                        {
                          desc: 'TOTAL DIBAYAR',
                          period: selectedInvoiceModal.status,
                          amount: formatIDR(selectedInvoiceModal.totalAmount)
                        }
                      ]
                    })
                  }
                  className="flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-extrabold text-xs hover:bg-emerald-100 cursor-pointer transition"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Download Excel</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoiceModal(null)}
                className="w-full py-2.5 min-h-[42px] rounded-xl bg-panel text-on-panel font-black text-xs hover:bg-panel-2 cursor-pointer transition"
              >
                Tutup Invoice
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

