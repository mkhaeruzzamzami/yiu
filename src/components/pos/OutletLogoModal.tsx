import React, { useEffect, useRef, useState } from 'react';
import { repo } from '../../services/store';
import { getBrandingEntitlements } from '../../shared/brandingEntitlements';
import { getOutletLogoUrl, processReceiptLogoFile } from '../../utils/receiptLogo';
import { Button } from '../common';
import {
  X,
  Store,
  Upload,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Lock,
  Crown,
  Receipt,
  Monitor,
  Sparkles,
  Image as ImageIcon
} from 'lucide-react';

interface OutletLogoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCustomReceipt?: () => void;
  onNavigateToSubscription?: () => void;
}

export const OutletLogoModal: React.FC<OutletLogoModalProps> = ({
  isOpen,
  onClose,
  onOpenCustomReceipt,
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

  const canEditLogo = isRoleAllowed && entitlements.canCustomOutletLogo;

  const [selectedOutletId, setSelectedOutletId] = useState<string>(
    () => activeHeaderOutlet?.id || outlets[0]?.id || ''
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (activeHeaderOutlet?.id) {
      setSelectedOutletId(activeHeaderOutlet.id);
    }
    setFeedback(null);
  }, [isOpen, activeHeaderOutlet?.id]);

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

  if (!isOpen || !currentTenant) return null;

  const targetOutlet =
    outlets.find((o) => o.id === selectedOutletId) || activeHeaderOutlet || outlets[0] || null;

  if (!targetOutlet) return null;

  const currentOutletLogo = entitlements.canCustomOutletLogo
    ? getOutletLogoUrl(targetOutlet)
    : null;
  const previewSrc = currentOutletLogo || '/khaeflow-mark.png';
  const storedKb = currentOutletLogo
    ? Math.max(1, Math.round((currentOutletLogo.length * 3) / 4 / 1024))
    : 0;

  const handleFileSelected = async (file?: File | null) => {
    if (!file || !canEditLogo || isProcessing) return;
    setFeedback(null);
    setIsProcessing(true);
    try {
      const processed = await processReceiptLogoFile(file, {
        maxDimension: 320,
        monochrome: false
      });
      await repo.updateOutletLogo(targetOutlet.id, processed.dataUrl);
      setFeedback({
        type: 'success',
        text: `Logo Outlet ${targetOutlet.name} (${processed.width}×${processed.height} px · ${Math.max(1, Math.round(processed.byteSize / 1024))} KB) berhasil disimpan & langsung tampil di Header POS, Pilih Outlet, dan Layar Pelanggan.`
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah Logo Outlet.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveLogo = async () => {
    if (!canEditLogo || isProcessing || !currentOutletLogo) return;
    setFeedback(null);
    setIsProcessing(true);
    try {
      await repo.updateOutletLogo(targetOutlet.id, null);
      setFeedback({
        type: 'success',
        text: `Logo kustom outlet ${targetOutlet.name} telah dihapus dan kembali ke Logo Default KHAEFLOW.`
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus Logo Outlet.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-panel-2/70 backdrop-blur-xs p-2.5 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="outlet-logo-modal-title"
        className="relative w-full max-w-2xl rounded-2xl sm:rounded-3xl bg-surface shadow-2xl border border-accent/35 text-ink z-10 max-h-[92dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
      >
        <div className="h-1 w-full bg-gradient-to-r from-panel via-accent to-ok shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-line bg-surface flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-canvas border border-line flex items-center justify-center text-brand shrink-0">
              <Store className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-warn truncate">
                Identitas Cabang · {targetOutlet.name}
              </div>
              <h3
                id="outlet-logo-modal-title"
                className="text-base sm:text-lg font-black text-ink tracking-tight truncate"
              >
                Logo Outlet
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenCustomReceipt && (
              <button
                type="button"
                onClick={onOpenCustomReceipt}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-line bg-canvas hover:bg-subtle hover:border-accent text-ink text-xs font-bold transition cursor-pointer"
                title="Buka pengaturan Custom Tampilan Struk (terpisah dari Logo Outlet)"
              >
                <Receipt className="w-4 h-4 text-brand shrink-0" />
                <span className="hidden sm:inline">Custom Struk</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer shrink-0"
              aria-label="Tutup pengaturan Logo Outlet"
              title="Tutup (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Scope explanation */}
          <div className="p-3.5 rounded-2xl bg-canvas border border-line flex items-start gap-2.5 text-xs text-ink leading-relaxed">
            <ImageIcon className="w-4 h-4 text-brand shrink-0 mt-0.5" />
            <div>
              <span className="font-extrabold text-ink">Logo Outlet terpisah dari Custom Struk.</span>{' '}
              Logo yang diatur di sini tampil pada <strong>Header Aplikasi POS</strong>, halaman{' '}
              <strong>Pilih Outlet</strong>, <strong>Layar Pelanggan (CFD)</strong>, dan{' '}
              <strong>Owner Monitoring</strong>. Untuk logo & tata letak struk cetak/PDF, gunakan menu{' '}
              <strong>Custom Tampilan Struk</strong>.
            </div>
          </div>

          {/* Subscription Gate Banner for Paket Free & Starter Bisnis */}
          {!entitlements.canCustomOutletLogo && (
            <div className="p-4 rounded-2xl bg-gradient-to-br from-panel to-panel text-on-panel border border-accent/50 space-y-3 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent/20 text-accent-ink flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-black uppercase tracking-wider text-accent-ink">
                    {entitlements.effectiveTier === 'STARTER'
                      ? 'Paket Starter Bisnis · Logo Outlet Default KHAEFLOW'
                      : 'Paket Free (Rp 0) · Logo Outlet Default KHAEFLOW'}
                  </div>
                  <h4 className="text-sm font-black text-white mt-0.5">
                    Custom Logo Outlet Tersedia di Paket Business Multi-Outlet
                  </h4>
                  <p className="text-xs text-on-panel/80 mt-1 leading-relaxed">
                    Upgrade ke <strong>Business Multi-Outlet (Rp 249.000/bln)</strong> atau{' '}
                    <strong>Enterprise Franchise</strong> untuk mengganti Logo Outlet di Header POS, Pilih Outlet, dan Layar Pelanggan (CFD) per cabang.
                    {entitlements.effectiveTier === 'STARTER'
                      ? ' Pada Paket Starter Bisnis, Anda tetap bisa mengatur Logo & Desain Struk melalui menu Custom Struk.'
                      : ' Untuk kustomisasi Struk Thermal & PDF saja, tersedia mulai Starter Bisnis (Free Trial 1 Minggu).'}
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
                    <span>Upgrade ke Business Multi-Outlet</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {!isRoleAllowed && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>Hanya Owner atau Admin yang dapat mengganti Logo Outlet.</span>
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

          {/* Multi-outlet selector */}
          {outlets.length > 1 && (
            <div className="p-3.5 rounded-2xl bg-canvas border border-accent/50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-brand">
                  <Store className="w-3.5 h-3.5" />
                  <span>Pilih Cabang / Outlet</span>
                </div>
                <span className="text-[11px] font-semibold text-muted">
                  {entitlements.outletLogoLabel}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {outlets.map((o) => {
                  const oLogo = entitlements.canCustomOutletLogo ? getOutletLogoUrl(o) : null;
                  const isSelected = o.id === targetOutlet.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => {
                        setSelectedOutletId(o.id);
                        setFeedback(null);
                      }}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                        isSelected
                          ? 'bg-panel text-on-panel border-strong shadow-xs'
                          : 'bg-surface text-ink border-line hover:border-accent'
                      }`}
                    >
                      <div className="w-7 h-7 rounded-lg bg-surface border border-line flex items-center justify-center p-0.5 shrink-0 overflow-hidden">
                        <img
                          src={oLogo || '/khaeflow-mark.png'}
                          alt={`Logo ${o.name}`}
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold leading-tight truncate max-w-[150px]">
                          {o.name}
                        </div>
                        <div
                          className={`text-[10px] font-semibold ${
                            isSelected ? 'text-accent-ink' : 'text-muted'
                          }`}
                        >
                          {oLogo ? 'Logo kustom aktif' : 'Logo default'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live Preview: App Header + CFD / Outlet Card */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="p-3.5 rounded-2xl bg-panel text-on-panel border border-accent/40 space-y-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-accent-ink">
                Pratinjau Header POS
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-11 h-11 rounded-xl bg-surface border border-accent/70 p-1 flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
                  <img
                    src={previewSrc}
                    alt={`Pratinjau Logo ${targetOutlet.name}`}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-black text-on-panel truncate">
                    {currentTenant.name}
                  </div>
                  <div className="text-[11px] font-semibold text-accent-ink truncate flex items-center gap-1">
                    <Store className="w-3 h-3 shrink-0" />
                    <span>{targetOutlet.name}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-canvas border border-line space-y-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-brand flex items-center gap-1">
                <Monitor className="w-3 h-3" />
                <span>Pratinjau Pilih Outlet & CFD</span>
              </div>
              <div className="p-2.5 rounded-xl bg-surface border border-line flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-surface border border-line p-1 flex items-center justify-center shrink-0 overflow-hidden">
                  <img
                    src={previewSrc}
                    alt={`Kartu Outlet ${targetOutlet.name}`}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black text-ink truncate">
                    {targetOutlet.name}
                  </div>
                  <div className="text-[10px] font-mono text-muted">
                    {targetOutlet.code} · {currentOutletLogo ? `${storedKb} KB` : 'Default KHAEFLOW'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Upload / Manage Dropzone */}
          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              disabled={!canEditLogo || isProcessing}
              onChange={(e) => void handleFileSelected(e.target.files?.[0])}
              className="hidden"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (canEditLogo && !isProcessing) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (canEditLogo && !isProcessing) {
                  void handleFileSelected(e.dataTransfer.files?.[0]);
                }
              }}
              onClick={() => canEditLogo && !isProcessing && fileInputRef.current?.click()}
              role="button"
              tabIndex={canEditLogo ? 0 : -1}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && canEditLogo && !isProcessing) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`p-5 rounded-2xl border-2 border-dashed text-center transition ${
                !canEditLogo
                  ? 'border-line bg-subtle opacity-60 cursor-not-allowed'
                  : isDragging
                    ? 'border-strong bg-subtle/70 cursor-pointer'
                    : 'border-accent/70 bg-canvas/60 hover:bg-canvas hover:border-primary cursor-pointer'
              }`}
            >
              <Upload className="w-6 h-6 text-brand mx-auto mb-2" />
              <div className="text-xs sm:text-sm font-extrabold text-ink">
                {isProcessing
                  ? 'Mengoptimasi & menyimpan Logo Outlet...'
                  : currentOutletLogo
                    ? `Ganti Logo Outlet (${targetOutlet.name})`
                    : `Unggah Logo Outlet (${targetOutlet.name})`}
              </div>
              <div className="text-[11px] text-muted mt-1">
                PNG transparan, JPG, atau WebP (maks. 5 MB) · Otomatis dikompresi & disinkronkan ke server
              </div>
            </div>

            {currentOutletLogo && canEditLogo && (
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div className="text-xs font-bold text-emerald-900">
                  Logo kustom aktif ({storedKb} KB) · Terpisah dari Logo Struk
                </div>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => void handleRemoveLogo()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-red-200 hover:bg-red-50 text-red-700 text-xs font-bold transition cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Logo</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-line bg-canvas/90 flex items-center justify-between gap-2.5 shrink-0">
          <span className="text-[11px] font-semibold text-muted">
            Paket aktif: <strong className="text-ink">{currentTenant.subscription.tier}</strong>
          </span>
          <Button type="button" variant="primary" size="md" onClick={onClose}>
            Selesai
          </Button>
        </div>
      </div>
    </div>
  );
};
