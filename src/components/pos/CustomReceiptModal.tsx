import React, { useEffect, useRef, useState } from 'react';
import { repo } from '../../services/store';
import { printerService, resolveReceiptSettings, type PaperWidthMm } from '../../services/printerService';
import type { ReceiptLogoSize, ReceiptLogoSource, ReceiptLogoTone, ReceiptSettings } from '../../types';
import { formatIDR, formatDateTime } from '../../utils/formatters';
import { getBrandingEntitlements } from '../../shared/brandingEntitlements';
import {
  getOutletLogoUrl,
  isValidRasterLogoDataUrl,
  normalizeExternalLogoUrl,
  processReceiptLogoFile,
  resolveReceiptLogoDisplay
} from '../../utils/receiptLogo';
import { Button, Input } from '../common';
import {
  X,
  Receipt,
  Printer,
  RotateCcw,
  Save,
  CheckCircle2,
  AlertCircle,
  Lock,
  Upload,
  Link2,
  Type,
  Trash2,
  Image as ImageIcon,
  Eye,
  SlidersHorizontal,
  Store,
  Crown,
  Sparkles,
  Copy
} from 'lucide-react';

interface CustomReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPrinterSettings?: () => void;
  onOpenOutletLogo?: () => void;
  onNavigateToSubscription?: () => void;
}

const SAMPLE_ITEMS = [
  {
    name: 'Kopi Susu Gula Aren',
    variant: 'Iced · Regular',
    modifiers: [{ name: 'Extra Espresso Shot', price: 6000 }],
    notes: 'Es sedikit, gula normal',
    qty: 2,
    total: 62000
  },
  {
    name: 'Butter Croissant',
    variant: 'Warmed',
    modifiers: [],
    notes: '',
    qty: 1,
    total: 24000
  }
];

export const CustomReceiptModal: React.FC<CustomReceiptModalProps> = ({
  isOpen,
  onClose,
  onOpenPrinterSettings,
  onOpenOutletLogo,
  onNavigateToSubscription
}) => {
  const [, setStoreVersion] = useState(0);
  useEffect(() => {
    if (!isOpen) return;
    return repo.subscribe(() => setStoreVersion((v) => v + 1));
  }, [isOpen]);

  const currentUser = repo.getCurrentUser();
  const currentTenant = repo.getCurrentTenant();
  const outlets = repo.getOutlets();
  const activeHeaderOutlet = repo.getCurrentOutlet();
  const isRoleAllowed =
    currentUser?.role === 'OWNER' ||
    currentUser?.role === 'ADMIN' ||
    currentUser?.role === 'SUPER_ADMIN';
  const entitlements = getBrandingEntitlements(
    currentTenant?.subscription.tier,
    currentTenant?.subscription.status,
    currentUser?.role
  );
  const canEdit = isRoleAllowed && entitlements.canCustomReceipt;

  const [selectedOutletId, setSelectedOutletId] = useState<string>(
    () => activeHeaderOutlet?.id || outlets[0]?.id || ''
  );

  const targetOutlet =
    outlets.find((o) => o.id === selectedOutletId) || activeHeaderOutlet || outlets[0] || null;

  const [form, setForm] = useState<ReceiptSettings>(() =>
    resolveReceiptSettings(targetOutlet, currentTenant)
  );
  const [paperWidth, setPaperWidth] = useState<PaperWidthMm>(
    printerService.getConfig().paperWidth
  );
  const [mobileView, setMobileView] = useState<'EDITOR' | 'PREVIEW'>('EDITOR');
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [logoMetaInfo, setLogoMetaInfo] = useState<string | null>(null);
  const [previewImgError, setPreviewImgError] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (activeHeaderOutlet?.id) {
      setSelectedOutletId(activeHeaderOutlet.id);
    }
  }, [isOpen, activeHeaderOutlet?.id]);

  useEffect(() => {
    if (!isOpen || !targetOutlet) return;
    const loaded = repo.getReceiptSettings(targetOutlet.id);
    setForm(loaded);
    setPaperWidth(printerService.getConfig().paperWidth);
    setFeedback(null);
    setPreviewImgError(false);
    setLogoMetaInfo(
      loaded.logoImageDataUrl
        ? `Logo struk aktif · ${Math.max(1, Math.round((loaded.logoImageDataUrl.length * 3) / 4 / 1024))} KB`
        : null
    );
  }, [isOpen, targetOutlet?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !targetOutlet || !currentTenant) return null;

  const activeSource: ReceiptLogoSource = form.logoSource || (form.logoImageDataUrl ? 'IMAGE_UPLOAD' : 'MONOGRAM');
  const activeSize: ReceiptLogoSize = form.logoSize || 'md';
  const activeTone: ReceiptLogoTone = form.logoTone || 'original';
  const urlAnalysis = normalizeExternalLogoUrl(form.logoImageUrl || '');
  const logoVisual = resolveReceiptLogoDisplay(form);
  const outletLogoAvailable = entitlements.canCustomOutletLogo
    ? getOutletLogoUrl(targetOutlet)
    : null;

  const handleCopyFromOutletLogo = () => {
    if (!canEdit || !outletLogoAvailable) return;
    setPreviewImgError(false);
    setForm({
      ...form,
      showLogoBadge: true,
      logoSource: 'IMAGE_UPLOAD',
      logoImageDataUrl: outletLogoAvailable
    });
    setLogoMetaInfo(
      `Disalin dari Logo Outlet · ${Math.max(1, Math.round((outletLogoAvailable.length * 3) / 4 / 1024))} KB (klik Simpan)`
    );
    setFeedback({
      type: 'success',
      text: 'Logo Outlet disalin ke editor Custom Struk. Klik "Simpan Desain Struk" untuk menerapkan pada struk cetak & PDF.'
    });
  };

  const handleFileSelected = async (file?: File | null) => {
    if (!file || !canEdit) return;
    setFeedback(null);
    setIsProcessingLogo(true);
    setPreviewImgError(false);
    try {
      const processed = await processReceiptLogoFile(file, {
        maxDimension: 320,
        monochrome: false // Keep crisp full-color logo for PDF & original mode; B/W Thermal toggle & ESC/POS auto-dither handle monochrome
      });
      const nextForm: ReceiptSettings = {
        ...form,
        showLogoBadge: true,
        logoSource: 'IMAGE_UPLOAD',
        logoImageDataUrl: processed.dataUrl
      };
      setForm(nextForm);
      setLogoMetaInfo(
        `${processed.width}×${processed.height} px · ${Math.max(1, Math.round(processed.byteSize / 1024))} KB · Tersimpan`
      );
      await repo.saveReceiptSettings(targetOutlet.id, nextForm);
      setFeedback({
        type: 'success',
        text: `Logo Struk untuk ${targetOutlet.name} berhasil diunggah & aktif pada struk cetak thermal dan PDF (Logo Outlet tetap terpisah).`
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal memproses atau menyimpan file Logo Struk.'
      });
    } finally {
      setIsProcessingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveUploadedLogo = async () => {
    if (!canEdit || isProcessingLogo || isSaving) return;
    const nextForm: ReceiptSettings = {
      ...form,
      logoImageDataUrl: '',
      logoSource: form.logoImageUrl?.trim() ? 'IMAGE_URL' : 'MONOGRAM'
    };
    setForm(nextForm);
    setLogoMetaInfo(null);
    setPreviewImgError(false);
    try {
      await repo.saveReceiptSettings(targetOutlet.id, nextForm);
      setFeedback({
        type: 'success',
        text: `Logo Struk untuk ${targetOutlet.name} telah dihapus (Logo Outlet tidak terpengaruh).`
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal menghapus Logo Struk.'
      });
    }
  };

  const handleResetDefault = () => {
    const fallbackName = (currentTenant.name || targetOutlet.name || 'KHAEFLOW').trim();
    const initials =
      fallbackName
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('') || 'KF';

    setForm({
      businessTitle: currentTenant.name,
      tagline: '',
      addressOverride: '',
      phoneOverride: '',
      showLogoBadge: false,
      logoSource: 'MONOGRAM',
      logoMonogram: initials,
      logoImageDataUrl: '',
      logoImageUrl: '',
      logoSize: 'md',
      logoTone: 'original',
      headerNote: '',
      footerMessage: `Terima kasih telah berkunjung di ${targetOutlet.name}!`,
      socialMedia: '',
      wifiInfo: '',
      showOutletInfo: true,
      showCashierName: true,
      showOrderTypeAndTable: true,
      showCustomerName: true,
      showItemVariant: true,
      showItemModifiers: true,
      showItemNotes: true,
      showTaxAndServiceBreakdown: true,
      showPaymentDetails: true,
      showPoweredBy: true
    });
    setLogoMetaInfo(null);
    setPreviewImgError(false);
    setFeedback(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || isSaving) return;
    setFeedback(null);

    if (form.showLogoBadge && activeSource === 'IMAGE_URL' && form.logoImageUrl?.trim()) {
      if (!urlAnalysis.isValid) {
        setFeedback({
          type: 'error',
          text: urlAnalysis.warning || 'URL gambar logo tidak valid.'
        });
        return;
      }
    }

    setIsSaving(true);
    try {
      const normalizedPayload: ReceiptSettings = {
        ...form,
        logoSource: activeSource,
        logoImageUrl:
          activeSource === 'IMAGE_URL' && urlAnalysis.isValid
            ? urlAnalysis.normalizedUrl
            : form.logoImageUrl || ''
      };
      await repo.saveReceiptSettings(targetOutlet.id, normalizedPayload);
      printerService.updateConfig({ paperWidth });
      setForm(normalizedPayload);
      setFeedback({
        type: 'success',
        text: `Desain Custom Struk ${targetOutlet.name} (${paperWidth}) berhasil disimpan ke server.`
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal menyimpan pengaturan Custom Struk ke server.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const displayBrand = (form.businessTitle || currentTenant.name).trim();
  const displayAddress = (form.addressOverride || targetOutlet.address).trim();
  const displayPhone = (form.phoneOverride || targetOutlet.phone).trim();
  const sampleSubtotal = 86000;
  const sampleTax = targetOutlet.isTaxEnabled
    ? Math.round((sampleSubtotal * (targetOutlet.taxPercentage || 10)) / 100)
    : 0;
  const sampleService = targetOutlet.isServiceChargeEnabled
    ? Math.round((sampleSubtotal * (targetOutlet.serviceChargePercentage || 0)) / 100)
    : 0;
  const sampleTotal = sampleSubtotal + sampleTax + sampleService;

  const toggleItems: Array<{ key: keyof ReceiptSettings; label: string; desc: string }> = [
    { key: 'showOutletInfo', label: 'Nama Outlet & Alamat', desc: 'Cabang, alamat & nomor telepon' },
    { key: 'showCashierName', label: 'Nama Kasir / Barista', desc: 'Petugas yang memproses transaksi' },
    { key: 'showOrderTypeAndTable', label: 'Tipe Pesanan & Meja', desc: 'Dine In / Take Away & nomor meja' },
    { key: 'showCustomerName', label: 'Nama Pelanggan', desc: 'Nama pemesan panggilan antrean' },
    { key: 'showItemVariant', label: 'Varian Menu', desc: 'Ukuran/suhu seperti Hot atau Iced' },
    { key: 'showItemModifiers', label: 'Tambahan / Modifier', desc: 'Extra shot, oat milk & topping' },
    { key: 'showItemNotes', label: 'Catatan Barista', desc: 'Permintaan khusus per item menu' },
    { key: 'showTaxAndServiceBreakdown', label: 'Rincian Pajak & Service', desc: 'Baris PB1/PPN dan biaya layanan' },
    { key: 'showPaymentDetails', label: 'Rincian Pembayaran', desc: 'Metode bayar, tunai & kembalian' },
    { key: 'showPoweredBy', label: 'Label Sistem KHAEFLOW', desc: 'Baris keterangan sistem di footer' }
  ];

  const activeToggleCount = toggleItems.filter((t) => Boolean(form[t.key])).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-panel-2/70 backdrop-blur-xs p-2.5 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-receipt-modal-title"
        className="relative w-full max-w-5xl rounded-2xl sm:rounded-3xl bg-surface shadow-2xl border border-accent/35 text-ink z-10 max-h-[94dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
      >
        <div className="h-1 w-full bg-gradient-to-r from-panel via-accent to-ok shrink-0" />

        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-line bg-surface flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-canvas border border-line flex items-center justify-center text-brand shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-warn truncate">
                Custom Struk Thermal & PDF · {targetOutlet.name}
              </div>
              <h3 id="custom-receipt-modal-title" className="text-base sm:text-lg font-black text-ink tracking-tight truncate">
                Custom Tampilan Struk
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenOutletLogo && (
              <button
                type="button"
                onClick={onOpenOutletLogo}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 min-h-[40px] rounded-xl border border-line bg-canvas hover:bg-subtle hover:border-accent active:scale-[0.98] text-ink text-xs font-bold transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                title="Atur Logo Outlet (Header POS, Pilih Outlet & Layar Pelanggan)"
              >
                <Store className="w-4 h-4 text-brand shrink-0" />
                <span className="hidden sm:inline">Logo Outlet</span>
              </button>
            )}
            {onOpenPrinterSettings && (
              <button
                type="button"
                onClick={onOpenPrinterSettings}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 min-h-[40px] rounded-xl border border-line bg-canvas hover:bg-subtle hover:border-accent active:scale-[0.98] text-ink text-xs font-bold transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                title="Pengaturan Mesin Printer Thermal"
              >
                <Printer className="w-4 h-4 text-brand shrink-0" />
                <span className="hidden sm:inline">Mesin Printer</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl text-muted hover:text-ink hover:bg-canvas active:scale-[0.96] flex items-center justify-center transition-all duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-label="Tutup custom struk"
              title="Tutup (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mobile/Tablet View Switcher (Prevents tedious scroll back-and-forth on < lg) */}
        <div className="lg:hidden px-4 py-2.5 border-b border-line bg-canvas/70 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-surface border border-line">
            <button
              type="button"
              onClick={() => setMobileView('EDITOR')}
              className={`flex items-center justify-center gap-1.5 py-2 min-h-[38px] rounded-lg text-xs font-extrabold transition-all duration-150 cursor-pointer ${
                mobileView === 'EDITOR'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Editor Konten</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileView('PREVIEW')}
              className={`flex items-center justify-center gap-1.5 py-2 min-h-[38px] rounded-lg text-xs font-extrabold transition-all duration-150 cursor-pointer ${
                mobileView === 'PREVIEW'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Pratinjau ({paperWidth})</span>
            </button>
          </div>
        </div>

        {/* Body: 2-Column Builder + Live Preview */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto flex flex-col">
          <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 flex-1">
            {/* LEFT: Configuration Controls */}
            <div className={`lg:col-span-7 space-y-5 ${mobileView === 'PREVIEW' ? 'hidden lg:block' : 'block'}`}>
              {!isRoleAllowed && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Anda login sebagai Staf/Kasir. Pratinjau struk dapat dilihat, namun perubahan desain hanya dapat disimpan oleh Owner atau Admin.
                  </span>
                </div>
              )}

              {isRoleAllowed && !entitlements.canCustomReceipt && (
                <div className="p-4 rounded-2xl bg-gradient-to-br from-panel to-panel text-on-panel border border-accent/50 space-y-3 shadow-sm">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-accent/20 text-accent-ink flex items-center justify-center shrink-0">
                      <Crown className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-black uppercase tracking-wider text-accent-ink">
                        Paket Free (Rp 0) · Struk Thermal Standar
                      </div>
                      <h4 className="text-sm font-black text-white mt-0.5">
                        Custom Tampilan & Logo Struk Tersedia Mulai Starter Bisnis
                      </h4>
                      <p className="text-xs text-on-panel/80 mt-1 leading-relaxed">
                        Aktifkan <strong>Starter Bisnis (Rp 129.000/bln — Free Trial 1 Minggu, habis trial otomatis ke paket Free)</strong> untuk mengatur Logo Struk, Header, Tagline, Footer, Wi-Fi, dan Sosmed di cetakan thermal & PDF.
                      </p>
                    </div>
                  </div>
                  {onNavigateToSubscription && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={onNavigateToSubscription}
                        className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-xl bg-accent hover:bg-accent text-ink font-extrabold text-xs transition cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Upgrade / Coba Free Trial 1 Minggu</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {feedback && (
                <div
                  role="status"
                  className={`p-3.5 rounded-2xl border flex items-start gap-2.5 text-xs font-semibold ${
                    feedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {outlets.length > 1 && (
                <section className="p-3.5 rounded-2xl bg-canvas border border-accent/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-brand">
                      <Receipt className="w-3.5 h-3.5" />
                      <span>Pilih Cabang / Outlet</span>
                    </div>
                    <span className="text-[11px] font-semibold text-muted">
                      Desain struk terpisah per cabang
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {outlets.map((o) => {
                      const oReceiptLogo = isValidRasterLogoDataUrl(o.receiptSettings?.logoImageDataUrl)
                        ? o.receiptSettings!.logoImageDataUrl!
                        : null;
                      const isSelected = o.id === targetOutlet.id;
                      return (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => setSelectedOutletId(o.id)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                            isSelected
                              ? 'bg-panel text-on-panel border-strong shadow-xs'
                              : 'bg-surface text-ink border-line hover:border-accent'
                          }`}
                        >
                          <div className="w-6 h-6 rounded-lg bg-surface border border-line flex items-center justify-center p-0.5 shrink-0 overflow-hidden">
                            {oReceiptLogo ? (
                              <img
                                src={oReceiptLogo}
                                alt={`Logo Struk ${o.name}`}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <Receipt className="w-3.5 h-3.5 text-brand" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold leading-tight truncate max-w-[140px]">
                              {o.name}
                            </div>
                            <div
                              className={`text-[10px] font-semibold ${
                                isSelected ? 'text-accent-ink' : 'text-muted'
                              }`}
                            >
                              {oReceiptLogo ? 'Logo struk kustom' : 'Monogram / standar'}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Section 1: Identitas & Brand Mark Logo Multi-Sumber */}
              <section className="p-4 rounded-2xl bg-canvas border border-line space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand">
                    1. Identitas Bisnis & Logo Struk
                  </h4>
                  <span className="text-[11px] font-semibold text-muted">
                    Header cetak & PDF
                  </span>
                </div>

                {/* Logo Toggle & Multi-Source Selector */}
                <div className="p-3 rounded-xl bg-surface border border-line/90 space-y-3.5 transition-all duration-150">
                  <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[40px]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-canvas border border-line flex items-center justify-center text-brand shrink-0">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="font-bold text-xs text-ink block leading-tight">
                          Tampilkan Logo / Monogram di Puncak Struk
                        </span>
                        <span className="text-[11px] text-muted block leading-snug mt-0.5">
                          Unggah logo dari perangkat, tempel tautan gambar/Drive publik, atau pakai monogram inisial
                        </span>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={form.showLogoBadge}
                      disabled={!canEdit}
                      onChange={(e) => setForm({ ...form, showLogoBadge: e.target.checked })}
                      className="w-4 h-4 accent-strong shrink-0 cursor-pointer"
                    />
                  </label>

                  {form.showLogoBadge && (
                    <div className="pt-3 border-t border-line space-y-3.5">
                      {/* Segmented Source Picker */}
                      <div>
                        <div className="text-[11px] font-bold text-brand mb-1.5">
                          Sumber Logo Struk
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-canvas border border-line">
                          {(
                            [
                              { id: 'IMAGE_UPLOAD', label: 'File Perangkat', icon: Upload },
                              { id: 'IMAGE_URL', label: 'Link / Drive', icon: Link2 },
                              { id: 'MONOGRAM', label: 'Monogram Teks', icon: Type }
                            ] as const
                          ).map((tab) => {
                            const Icon = tab.icon;
                            const isActive = activeSource === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                disabled={!canEdit}
                                onClick={() => {
                                  setPreviewImgError(false);
                                  setForm({ ...form, logoSource: tab.id });
                                }}
                                className={`flex items-center justify-center gap-1.5 px-2 py-2 min-h-[38px] rounded-lg text-[11px] font-extrabold transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                                  isActive
                                    ? 'bg-panel text-on-panel shadow-xs'
                                    : 'text-muted hover:text-ink hover:bg-white/70'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{tab.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Source Panel A: Device File Upload (Recommended - 100% Offline) */}
                      {activeSource === 'IMAGE_UPLOAD' && (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                            <span>
                              Logo Struk terpisah dari Logo Outlet — hanya tampil pada struk cetak & PDF.
                            </span>
                            {canEdit &&
                              outletLogoAvailable &&
                              form.logoImageDataUrl !== outletLogoAvailable && (
                                <button
                                  type="button"
                                  onClick={handleCopyFromOutletLogo}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-canvas hover:bg-subtle border border-accent/70 text-ink font-bold text-[11px] transition cursor-pointer shrink-0"
                                >
                                  <Copy className="w-3 h-3 text-brand" />
                                  <span>Salin dari Logo Outlet</span>
                                </button>
                              )}
                          </div>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            disabled={!canEdit || isProcessingLogo}
                            onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                            className="hidden"
                          />

                          {!form.logoImageDataUrl ? (
                            <div
                              onDragOver={(e) => {
                                e.preventDefault();
                                if (canEdit) setIsDraggingFile(true);
                              }}
                              onDragLeave={() => setIsDraggingFile(false)}
                              onDrop={(e) => {
                                e.preventDefault();
                                setIsDraggingFile(false);
                                handleFileSelected(e.dataTransfer.files?.[0]);
                              }}
                              onClick={() => canEdit && fileInputRef.current?.click()}
                              role="button"
                              tabIndex={canEdit ? 0 : -1}
                              onKeyDown={(e) => {
                                if ((e.key === 'Enter' || e.key === ' ') && canEdit) {
                                  e.preventDefault();
                                  fileInputRef.current?.click();
                                }
                              }}
                              className={`p-4 rounded-xl border-2 border-dashed text-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                                !canEdit
                                  ? 'border-line bg-subtle opacity-60 cursor-not-allowed'
                                  : isDraggingFile
                                    ? 'border-strong bg-subtle/60 cursor-pointer'
                                    : 'border-accent/70 bg-canvas/60 hover:bg-canvas hover:border-primary cursor-pointer'
                              }`}
                            >
                              <Upload className="w-5 h-5 text-brand mx-auto mb-1.5" />
                              <div className="text-xs font-extrabold text-ink">
                                {isProcessingLogo
                                  ? 'Mengoptimasi ukuran Logo Struk...'
                                  : 'Klik untuk pilih file atau tarik Logo Struk ke sini'}
                              </div>
                              <div className="text-[11px] text-muted mt-0.5">
                                PNG transparan, JPG, atau WebP (maks. 5 MB) · Khusus cetakan thermal & PDF
                              </div>
                            </div>
                          ) : (
                            <div className="p-3 rounded-xl bg-canvas border border-line flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-14 h-14 rounded-lg bg-surface border border-line flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                                  <img
                                    src={form.logoImageDataUrl}
                                    alt="Preview Logo Struk Terupload"
                                    className={`max-w-full max-h-full object-contain ${
                                      activeTone === 'monochrome' ? 'grayscale contrast-125' : ''
                                    }`}
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-extrabold text-ink truncate">
                                    Logo Struk Aktif
                                  </div>
                                  <div className="text-[11px] text-ok-ink font-semibold tabular-nums mt-0.5">
                                    {logoMetaInfo || 'Tersimpan di server & sinkron cloud'}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={!canEdit || isProcessingLogo}
                                  onClick={() => fileInputRef.current?.click()}
                                  className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-surface border border-line hover:border-primary text-xs font-bold text-ink transition cursor-pointer disabled:opacity-50"
                                >
                                  Ganti
                                </button>
                                <button
                                  type="button"
                                  disabled={!canEdit || isProcessingLogo || isSaving}
                                  onClick={() => void handleRemoveUploadedLogo()}
                                  className="p-2 min-h-[36px] rounded-lg bg-red-50 border border-red-200 hover:bg-red-100 text-red-700 transition cursor-pointer disabled:opacity-50"
                                  title="Hapus Logo Struk"
                                  aria-label="Hapus Logo Struk"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Source Panel B: Public HTTPS Link / Google Drive Share Link */}
                      {activeSource === 'IMAGE_URL' && (
                        <div className="space-y-2.5">
                          <Input
                            label="Tautan Gambar Publik / Link Share Google Drive"
                            placeholder="https://drive.google.com/file/d/.../view atau https://kedaianda.com/logo.png"
                            disabled={!canEdit}
                            value={form.logoImageUrl || ''}
                            onChange={(e) => {
                              setPreviewImgError(false);
                              setForm({ ...form, logoImageUrl: e.target.value });
                            }}
                          />
                          <div className="p-2.5 rounded-xl bg-canvas border border-line text-[11px] text-muted leading-relaxed">
                            {form.logoImageUrl?.trim() ? (
                              urlAnalysis.isValid ? (
                                <div className="space-y-1">
                                  <div className="font-bold text-ink flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-ok-ink shrink-0" />
                                    <span>Terdeteksi: {urlAnalysis.sourceLabel}</span>
                                  </div>
                                  {urlAnalysis.warning && (
                                    <p className="text-warn font-medium">{urlAnalysis.warning}</p>
                                  )}
                                  {previewImgError && (
                                    <p className="text-red-700 font-semibold">
                                      Gambar gagal dimuat dari tautan ini (kemungkinan link masih privat atau diblokir). Pratinjau & cetak akan otomatis memakai Monogram fallback.
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <div className="text-red-700 font-semibold flex items-start gap-1.5">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>{urlAnalysis.warning}</span>
                                </div>
                              )
                            ) : (
                              <span>
                                Mendukung URL gambar langsung (<span className="font-mono">https://...</span>), tautan bagikan publik Google Drive (<span className="font-mono">Siapa saja yang memiliki link</span>), atau Dropbox.
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Shared Visual Sizing & Thermal Style + Monogram Fallback */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-1">
                        <div className={activeSource === 'MONOGRAM' ? 'sm:col-span-4' : 'sm:col-span-4'}>
                          <Input
                            label={
                              activeSource === 'MONOGRAM'
                                ? 'Teks Monogram (Maks. 4)'
                                : 'Monogram Fallback ESC/POS'
                            }
                            maxLength={4}
                            placeholder="KF"
                            disabled={!canEdit}
                            value={form.logoMonogram || ''}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                logoMonogram: e.target.value.toUpperCase().slice(0, 4)
                              })
                            }
                            className="font-mono font-black uppercase text-center tracking-widest"
                          />
                        </div>

                        {activeSource !== 'MONOGRAM' && (
                          <>
                            <div className="sm:col-span-4">
                              <span className="block text-[11px] font-bold text-brand mb-1.5">
                                Ukuran Logo
                              </span>
                              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-canvas border border-line">
                                {(
                                  [
                                    { id: 'sm', label: 'Kecil' },
                                    { id: 'md', label: 'Sedang' },
                                    { id: 'lg', label: 'Besar' }
                                  ] as const
                                ).map((sz) => (
                                  <button
                                    key={sz.id}
                                    type="button"
                                    disabled={!canEdit}
                                    onClick={() => setForm({ ...form, logoSize: sz.id })}
                                    className={`py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                      activeSize === sz.id
                                        ? 'bg-panel text-on-panel'
                                        : 'text-muted hover:text-ink'
                                    }`}
                                  >
                                    {sz.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="sm:col-span-4">
                              <span className="block text-[11px] font-bold text-brand mb-1.5">
                                Gaya Warna Struk
                              </span>
                              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-canvas border border-line">
                                <button
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() => setForm({ ...form, logoTone: 'monochrome' })}
                                  className={`py-1.5 px-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                    activeTone === 'monochrome'
                                      ? 'bg-panel text-on-panel'
                                      : 'text-muted hover:text-ink'
                                  }`}
                                >
                                  B/W Thermal
                                </button>
                                <button
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() => setForm({ ...form, logoTone: 'original' })}
                                  className={`py-1.5 px-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                    activeTone === 'original'
                                      ? 'bg-panel text-on-panel'
                                      : 'text-muted hover:text-ink'
                                  }`}
                                >
                                  Warna Asli
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Store Name, Tagline, Address, Phone, Header Note */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Judul Nama Bisnis di Struk"
                    placeholder={currentTenant.name}
                    value={form.businessTitle || ''}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, businessTitle: e.target.value })}
                  />
                  <Input
                    label="Tagline / Slogan (Opsional)"
                    placeholder="Kualitas Terbaik untuk Pelanggan"
                    value={form.tagline || ''}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Alamat Khusus Struk (Kosongkan = Outlet)"
                    placeholder={targetOutlet.address}
                    disabled={!canEdit}
                    value={form.addressOverride || ''}
                    onChange={(e) => setForm({ ...form, addressOverride: e.target.value })}
                  />
                  <Input
                    label="Telepon / WhatsApp Struk"
                    placeholder={targetOutlet.phone}
                    disabled={!canEdit}
                    value={form.phoneOverride || ''}
                    onChange={(e) => setForm({ ...form, phoneOverride: e.target.value })}
                  />
                </div>

                <Input
                  label="Catatan Pengumuman Header (Opsional)"
                  placeholder="Contoh: Promo Happy Hour 14:00 - 17:00 Diskon 15%"
                  disabled={!canEdit}
                  value={form.headerNote || ''}
                  onChange={(e) => setForm({ ...form, headerNote: e.target.value })}
                />
              </section>

              {/* Section 2: Toggle Visibilitas Baris Struk */}
              <section className="p-4 rounded-2xl bg-canvas border border-line space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand">
                    2. Komponen Informasi yang Ditampilkan
                  </h4>
                  <span className="text-[11px] font-bold text-brand tabular-nums">
                    {activeToggleCount}/{toggleItems.length} aktif
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {toggleItems.map((item) => {
                    const isChecked = Boolean(form[item.key]);
                    return (
                      <label
                        key={item.key}
                        className={`flex items-start gap-2.5 p-3 rounded-xl border min-h-[44px] transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer focus-within:ring-2 focus-within:ring-accent ${
                          isChecked
                            ? 'bg-surface border-accent/70 shadow-2xs'
                            : 'bg-white/75 border-line hover:border-accent/50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!canEdit}
                          onChange={(e) =>
                            setForm({ ...form, [item.key]: e.target.checked })
                          }
                          className="mt-0.5 w-4 h-4 accent-strong shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-ink leading-tight">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-muted leading-snug mt-0.5">
                            {item.desc}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </section>

              {/* Section 3: Footer, Wi-Fi & Sosial Media */}
              <section className="p-4 rounded-2xl bg-canvas border border-line space-y-3.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-brand">
                  3. Pesan Penutup, Wi-Fi & Sosial Media
                </h4>

                <div>
                  <label
                    htmlFor="receipt-footer-msg"
                    className="block text-xs font-bold text-ink mb-1.5"
                  >
                    Pesan Footer Struk
                  </label>
                  <textarea
                    id="receipt-footer-msg"
                    rows={2}
                    disabled={!canEdit}
                    placeholder="Terima kasih telah berkunjung! Semoga hari Anda menyenangkan."
                    value={form.footerMessage}
                    onChange={(e) => setForm({ ...form, footerMessage: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-line bg-surface text-xs font-medium text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent resize-none transition"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Info Wi-Fi Pelanggan (Opsional)"
                    placeholder="SSID: KopiSenja / Pass: kopienak123"
                    disabled={!canEdit}
                    value={form.wifiInfo || ''}
                    onChange={(e) => setForm({ ...form, wifiInfo: e.target.value })}
                  />
                  <Input
                    label="Sosial Media / Website (Opsional)"
                    placeholder="IG: @kopisenja.id · tiktok.com/@kopisenja"
                    disabled={!canEdit}
                    value={form.socialMedia || ''}
                    onChange={(e) => setForm({ ...form, socialMedia: e.target.value })}
                  />
                </div>
              </section>
            </div>

            {/* RIGHT: Live Sticky Thermal Paper Preview (DRY: Paper width control lives directly here!) */}
            <div className={`lg:col-span-5 ${mobileView === 'EDITOR' ? 'hidden lg:block' : 'block'}`}>
              <div className="lg:sticky lg:top-0 p-4 rounded-2xl bg-panel border border-accent/35 space-y-3.5 shadow-md">
                <div className="flex flex-wrap items-center justify-between gap-2 text-on-panel">
                  <div>
                    <div className="text-xs font-extrabold tracking-tight">
                      Pratinjau Langsung Struk
                    </div>
                    <div className="text-[11px] text-accent-ink font-mono tabular-nums">
                      {paperWidth} · {paperWidth === '80mm' ? '48 kolom' : '32 kolom'}
                    </div>
                  </div>

                  {/* Single Paper Width Switcher placed right above live thermal paper */}
                  <div className="flex items-center gap-1 bg-[#140D09] p-1 rounded-xl border border-accent/30 text-[11px] font-bold">
                    {(['58mm', '80mm'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setPaperWidth(w)}
                        className={`px-2.5 py-1 rounded-lg transition-all duration-150 cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                          paperWidth === w
                            ? 'bg-accent text-ink font-black shadow-xs'
                            : 'text-on-panel/75 hover:text-on-panel'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-center py-1">
                  <div
                    className={`bg-canvas text-ink rounded-xl p-4 font-mono border border-dashed border-accent shadow-lg transition-all duration-200 tabular-nums ${
                      paperWidth === '80mm' ? 'w-full max-w-[340px] text-[11px]' : 'w-full max-w-[270px] text-[10px]'
                    }`}
                  >
                    {/* Header */}
                    <div className="text-center pb-2.5 border-b border-dashed border-line space-y-0.5">
                      {logoVisual.enabled && (
                        logoVisual.imageUrl && !previewImgError ? (
                          <div className="flex justify-center mb-1.5">
                            <img
                              src={logoVisual.imageUrl}
                              alt={`Pratinjau logo ${displayBrand}`}
                              referrerPolicy={logoVisual.imageUrl.startsWith('data:') ? undefined : 'no-referrer'}
                              onError={() => setPreviewImgError(true)}
                              className={`w-auto object-contain mx-auto rounded transition-all duration-150 ${logoVisual.sizeClass} ${logoVisual.toneClass}`}
                            />
                          </div>
                        ) : (
                          logoVisual.monogram && (
                            <div className="inline-flex items-center justify-center px-2.5 py-0.5 mb-1 rounded border-2 border-strong bg-panel text-on-panel font-black text-xs tracking-widest">
                              {logoVisual.monogram}
                            </div>
                          )
                        )
                      )}
                      <div className="font-extrabold text-sm tracking-wider text-ink">
                        {displayBrand.toUpperCase()}
                      </div>
                      {form.tagline?.trim() && (
                        <div className="text-[9px] text-brand font-sans font-bold">
                          {form.tagline.trim()}
                        </div>
                      )}
                      {form.showOutletInfo && (
                        <>
                          <div className="text-[10px] text-ink font-sans font-bold">
                            {targetOutlet.name} · {targetOutlet.code}
                          </div>
                          {displayAddress && (
                            <div className="text-[9px] text-muted font-sans">{displayAddress}</div>
                          )}
                          {displayPhone && (
                            <div className="text-[9px] text-muted font-sans">Telp: {displayPhone}</div>
                          )}
                        </>
                      )}
                      {form.headerNote?.trim() && (
                        <div className="mt-1 pt-1 border-t border-dotted border-line text-[9px] font-sans font-semibold text-brand">
                          {form.headerNote.trim()}
                        </div>
                      )}
                    </div>

                    {/* Metadata */}
                    <div className="py-2 border-b border-dashed border-line space-y-0.5 text-[10px]">
                      <div className="flex justify-between">
                        <span>No:</span>
                        <span className="font-bold">KHF-SAMPLE-0042</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Waktu:</span>
                        <span>{formatDateTime(new Date().toISOString())}</span>
                      </div>
                      {form.showCashierName && (
                        <div className="flex justify-between">
                          <span>Kasir:</span>
                          <span>{currentUser?.name || 'Raka Barista'}</span>
                        </div>
                      )}
                      {form.showOrderTypeAndTable && (
                        <div className="flex justify-between">
                          <span>Pesanan:</span>
                          <span>Dine In (Meja 04)</span>
                        </div>
                      )}
                      {form.showCustomerName && (
                        <div className="flex justify-between">
                          <span>Pelanggan:</span>
                          <span>Nadya</span>
                        </div>
                      )}
                    </div>

                    {/* Sample Items */}
                    <div className="py-2 border-b border-dashed border-line space-y-1.5">
                      {SAMPLE_ITEMS.map((item, i) => (
                        <div key={i} className="space-y-0.5">
                          <div className="flex justify-between font-bold text-ink">
                            <span>
                              {item.qty}x {item.name}
                            </span>
                            <span>{formatIDR(item.total)}</span>
                          </div>
                          {form.showItemVariant && item.variant && (
                            <div className="text-[9px] text-muted pl-2.5">
                              Varian: {item.variant}
                            </div>
                          )}
                          {form.showItemModifiers &&
                            item.modifiers.map((m, mi) => (
                              <div key={mi} className="text-[9px] text-muted pl-2.5">
                                + {m.name} ({formatIDR(m.price)})
                              </div>
                            ))}
                          {form.showItemNotes && item.notes && (
                            <div className="text-[9px] text-amber-800 italic pl-2.5">
                              Catatan: {item.notes}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Totals */}
                    <div className="py-2 border-b border-dashed border-line space-y-0.5 text-[10px]">
                      <div className="flex justify-between">
                        <span>Subtotal</span>
                        <span>{formatIDR(sampleSubtotal)}</span>
                      </div>
                      {form.showTaxAndServiceBreakdown && sampleTax > 0 && (
                        <div className="flex justify-between">
                          <span>Pajak ({targetOutlet.taxPercentage}%)</span>
                          <span>{formatIDR(sampleTax)}</span>
                        </div>
                      )}
                      {form.showTaxAndServiceBreakdown && sampleService > 0 && (
                        <div className="flex justify-between">
                          <span>Service ({targetOutlet.serviceChargePercentage}%)</span>
                          <span>{formatIDR(sampleService)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-black text-xs pt-1 border-t border-line text-ink">
                        <span>TOTAL</span>
                        <span>{formatIDR(sampleTotal)}</span>
                      </div>
                    </div>

                    {/* Payment */}
                    {form.showPaymentDetails && (
                      <div className="py-2 border-b border-dashed border-line space-y-0.5 text-[10px]">
                        <div className="flex justify-between">
                          <span>Metode:</span>
                          <span className="font-bold">CASH</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Tunai Diterima:</span>
                          <span>{formatIDR(100000)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-ok-ink">
                          <span>Kembalian:</span>
                          <span>{formatIDR(100000 - sampleTotal)}</span>
                        </div>
                      </div>
                    )}

                    {/* Footer */}
                    <div className="text-center pt-2 text-[9px] text-muted space-y-0.5 font-sans">
                      <div className="font-semibold text-ink">
                        {form.footerMessage || targetOutlet.receiptFooterMessage}
                      </div>
                      {form.wifiInfo?.trim() && (
                        <div className="text-[9px] text-muted font-mono">
                          Wi-Fi: {form.wifiInfo.trim()}
                        </div>
                      )}
                      {form.socialMedia?.trim() && (
                        <div className="text-[9px] text-muted">{form.socialMedia.trim()}</div>
                      )}
                      {form.showPoweredBy && (
                        <div className="text-[8px] text-muted pt-0.5">
                          Powered by KHAEFLOW POS
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="px-4 sm:px-6 py-3.5 border-t border-line bg-canvas/90 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={!canEdit}
              onClick={handleResetDefault}
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Reset Standar
            </Button>

            <div className="flex items-center gap-2 ml-auto">
              <Button type="button" variant="secondary" size="md" onClick={onClose}>
                Tutup
              </Button>
              {canEdit && (
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={isSaving || isProcessingLogo}
                  leftIcon={<Save className="w-4 h-4 text-accent-ink" />}
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Desain Struk'}
                </Button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
