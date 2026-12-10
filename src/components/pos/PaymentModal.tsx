import React, { useState, useEffect, useRef } from 'react';
import type { PaymentMethod, OrderType } from '../../types';
import { repo } from '../../services/store';
import { edcService } from '../../services/edcService';
import { formatIDR } from '../../utils/formatters';
import { Button, Input } from '../common';
import { EDCSettingsModal } from './EDCSettingsModal';
import {
  Banknote,
  QrCode,
  CreditCard,
  Building2,
  CheckCircle2,
  ArrowRight,
  Upload,
  Trash2,
  X,
  ShieldCheck,
  Settings,
  Send,
  AlertCircle
} from 'lucide-react';

interface PaymentModalProps {
  totalAmount: number;
  subtotal: number;
  taxAmount: number;
  serviceChargeAmount: number;
  discountAmount: number;
  orderType: OrderType;
  tableNumber?: string;
  customerName?: string;
  onConfirm: (paymentMethod: PaymentMethod, cashGiven?: number, cashChange?: number, reference?: string) => void;
  onClose: () => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  totalAmount,
  subtotal,
  taxAmount,
  serviceChargeAmount,
  discountAmount,
  orderType,
  tableNumber,
  customerName,
  onConfirm,
  onClose
}) => {
  const currentOutlet = repo.getCurrentOutlet();
  const currentUser = repo.getCurrentUser();
  const canManageQris =
    currentUser?.role === 'OWNER' ||
    currentUser?.role === 'ADMIN' ||
    currentUser?.role === 'SUPER_ADMIN';

  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [cashInput, setCashInput] = useState<number>(totalAmount);
  const [outletQrisImage, setOutletQrisImage] = useState<string>(
    () => currentOutlet?.qrisImageDataUrl || ''
  );
  const [isUpdatingQris, setIsUpdatingQris] = useState<boolean>(false);
  const [qrisPaidConfirmed, setQrisPaidConfirmed] = useState<boolean>(false);
  const [qrisUploadError, setQrisUploadError] = useState<string | null>(null);
  const [referenceCode, setReferenceCode] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [showEdcSettingsModal, setShowEdcSettingsModal] = useState<boolean>(false);
  const [edcConfig, setEdcConfig] = useState(() => edcService.getConfig());
  const [edcStatus, setEdcStatus] = useState(() => edcService.getStatus());
  const [isSendingToEdc, setIsSendingToEdc] = useState<boolean>(false);
  const [edcFeedback, setEdcFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setOutletQrisImage(currentOutlet?.qrisImageDataUrl || '');
  }, [currentOutlet?.id, currentOutlet?.qrisImageDataUrl]);

  useEffect(() => {
    const unsub = edcService.subscribe(() => {
      setEdcConfig(edcService.getConfig());
      setEdcStatus(edcService.getStatus());
    });
    return unsub;
  }, []);

  const handleSendToEdcTerminal = async () => {
    setEdcFeedback(null);
    setIsSendingToEdc(true);
    try {
      const result = await edcService.sendSaleToTerminal({
        amountRupiah: totalAmount,
        invoiceRef: `POS-${Date.now().toString().slice(-6)}`,
        cashierName: currentUser?.name,
        outletName: currentOutlet?.name
      });
      if (result.approved && result.referenceText) {
        setReferenceCode(result.referenceText);
        setEdcFeedback({ type: 'success', text: result.message });
      } else {
        setEdcFeedback({ type: 'error', text: result.message });
      }
    } finally {
      setIsSendingToEdc(false);
    }
  };

  const cashChange = Math.max(0, cashInput - totalAmount);
  const isCashSufficient = cashInput >= totalAmount;
  const trimmedReference = referenceCode.trim();
  const isReferenceValidForMethod =
    method === 'TRANSFER' || method === 'CARD' ? trimmedReference.length >= 4 : true;

  const persistQrisToOutlet = async (dataUrl: string | null) => {
    if (!currentOutlet) return;
    if (!canManageQris) {
      setQrisUploadError('Hanya Owner atau Admin yang dapat mengubah QRIS outlet.');
      return;
    }
    setIsUpdatingQris(true);
    setQrisUploadError(null);
    try {
      const updated = await repo.updateOutletQris(currentOutlet.id, dataUrl);
      setOutletQrisImage(updated.qrisImageDataUrl || '');
      if (!dataUrl) {
        setQrisPaidConfirmed(false);
      }
    } catch (err: any) {
      setQrisUploadError(err?.message || 'Gagal menyimpan gambar QRIS outlet ke database.');
    } finally {
      setIsUpdatingQris(false);
    }
  };

  const handleUploadQrisFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!canManageQris) {
      setQrisUploadError('Hanya Owner atau Admin yang dapat mengubah QRIS outlet.');
      return;
    }

    if (!file.type.startsWith('image/')) {
      setQrisUploadError('Format file harus berupa gambar (PNG, JPG, JPEG, atau WEBP).');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setQrisUploadError('Ukuran gambar maksimal 5 MB.');
      return;
    }

    setQrisUploadError(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = String(ev.target?.result || '');
      if (!dataUrl) return;

      // Kompresi ringan menggunakan canvas agar ukuran hemat di database (<320KB) & cepat dikirim ke CFD
      const img = new Image();
      img.onload = () => {
        const maxDim = 600;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
          void persistQrisToOutlet(compressedDataUrl);
        } else {
          void persistQrisToOutlet(dataUrl);
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRemoveQrisImage = () => {
    void persistQrisToOutlet(null);
  };

  // Sync payment state to Customer Facing Display (CFD) in real-time
  useEffect(() => {
    if (!currentOutlet) return;
    const token = repo.getActiveCashierDeviceToken(currentOutlet.id);
    if (!token) return;

    repo.broadcastCFDState(token, {
      orderStatus: 'PAYING',
      paymentMethod: method,
      qrisPayload: method === 'QRIS' && outletQrisImage ? outletQrisImage : undefined,
      cashGiven: method === 'CASH' ? cashInput : undefined,
      cashChange: method === 'CASH' ? cashChange : undefined
    });
  }, [method, cashInput, cashChange, outletQrisImage, currentOutlet]);

  const handleCancel = () => {
    if (currentOutlet) {
      const token = repo.getActiveCashierDeviceToken(currentOutlet.id);
      if (token) {
        repo.broadcastCFDState(token, {
          orderStatus: 'BUILDING',
          paymentMethod: undefined,
          qrisPayload: undefined,
          cashGiven: undefined,
          cashChange: undefined
        });
      }
    }
    onClose();
  };

  // Quick cash amounts based on total
  const quickAmounts = [
    totalAmount,
    Math.ceil(totalAmount / 10000) * 10000,
    Math.ceil(totalAmount / 50000) * 50000,
    100000,
    200000
  ].filter((v, i, a) => v >= totalAmount && a.indexOf(v) === i).slice(0, 4);

  const handleSubmit = () => {
    if (isSubmitting) return;

    if (method === 'CASH') {
      if (!isCashSufficient) return;
      setIsSubmitting(true);
      onConfirm('CASH', cashInput, cashChange);
    } else if (method === 'QRIS') {
      if (!outletQrisImage || !qrisPaidConfirmed) return;
      setIsSubmitting(true);
      onConfirm('QRIS', totalAmount, 0, trimmedReference || undefined);
    } else if (method === 'TRANSFER') {
      if (trimmedReference.length < 4) return;
      setIsSubmitting(true);
      onConfirm('TRANSFER', totalAmount, 0, trimmedReference);
    } else if (method === 'CARD') {
      if (trimmedReference.length < 4) return;
      setIsSubmitting(true);
      onConfirm('CARD', totalAmount, 0, trimmedReference);
    }
  };

  const isConfirmDisabled =
    isSubmitting ||
    isUpdatingQris ||
    (method === 'CASH' && !isCashSufficient) ||
    (method === 'QRIS' && (!outletQrisImage || !qrisPaidConfirmed)) ||
    ((method === 'TRANSFER' || method === 'CARD') && !isReferenceValidForMethod);

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        handleCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSubmitting]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-panel-2/65 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      {/* Backdrop Dismiss */}
      <div
        className="fixed inset-0"
        onClick={handleCancel}
        aria-hidden="true"
      />

      {/* Modal Dialog Card (Max 90dvh with Scrollable Content & Fixed Footer) */}
      <div className="relative w-full max-w-lg rounded-2xl sm:rounded-3xl bg-surface shadow-2xl border border-accent/30 max-h-[90dvh] flex flex-col text-ink z-10 animate-in zoom-in-95 duration-150 overflow-hidden">
        {/* Top Brand Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-primary shrink-0" />

        {/* Fixed Header */}
        <div className="p-4 sm:p-5 border-b border-line flex items-center justify-between shrink-0 bg-surface">
          <div>
            <span className="text-[11px] font-black uppercase tracking-wider text-accent-ink">
              Pembayaran Pesanan
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-ink tabular-nums mt-0.5">
              {formatIDR(totalAmount)}
            </h2>
            <div className="text-xs text-brand font-semibold mt-0.5">
              {orderType === 'DINE_IN' ? 'Dine In' : 'Take Away'}
              {tableNumber ? ` • Meja ${tableNumber}` : ''}
              {customerName ? ` • ${customerName}` : ''}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="hidden sm:inline-block px-1.5 py-0.5 rounded-md bg-subtle text-[10px] font-mono font-bold text-muted">
              ESC
            </span>
            <button
              type="button"
              onClick={handleCancel}
              className="w-10 h-10 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer"
              title="Tutup pembayaran (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 sm:space-y-5 flex-1">
          {/* Payment Method Selector Grid (2 cols on mobile 360px, 4 cols on tablet/desktop) */}
          <div>
            <label className="block text-xs font-bold text-ink mb-2">
              Pilih Metode Pembayaran:
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setMethod('CASH')}
                className={`flex flex-col items-center justify-center p-3 sm:p-3.5 rounded-2xl border text-xs font-bold transition min-h-[64px] cursor-pointer select-none active:scale-98 ${
                  method === 'CASH'
                    ? 'bg-panel text-on-panel border-strong shadow-xs ring-2 ring-accent'
                    : 'bg-canvas border-line/90 text-ink hover:bg-subtle/60'
                }`}
              >
                <Banknote className="w-5 h-5 mb-1 text-accent-ink" />
                <span>Tunai (Cash)</span>
              </button>

              <button
                type="button"
                onClick={() => setMethod('QRIS')}
                className={`flex flex-col items-center justify-center p-3 sm:p-3.5 rounded-2xl border text-xs font-bold transition min-h-[64px] cursor-pointer select-none active:scale-98 ${
                  method === 'QRIS'
                    ? 'bg-panel text-on-panel border-strong shadow-xs ring-2 ring-accent'
                    : 'bg-canvas border-line/90 text-ink hover:bg-subtle/60'
                }`}
              >
                <QrCode className="w-5 h-5 mb-1 text-accent-ink" />
                <span>QRIS Outlet</span>
              </button>

              <button
                type="button"
                onClick={() => setMethod('TRANSFER')}
                className={`flex flex-col items-center justify-center p-3 sm:p-3.5 rounded-2xl border text-xs font-bold transition min-h-[64px] cursor-pointer select-none active:scale-98 ${
                  method === 'TRANSFER'
                    ? 'bg-panel text-on-panel border-strong shadow-xs ring-2 ring-accent'
                    : 'bg-canvas border-line/90 text-ink hover:bg-subtle/60'
                }`}
              >
                <Building2 className="w-5 h-5 mb-1 text-accent-ink" />
                <span>Transfer Bank</span>
              </button>

              <button
                type="button"
                onClick={() => setMethod('CARD')}
                className={`flex flex-col items-center justify-center p-3 sm:p-3.5 rounded-2xl border text-xs font-bold transition min-h-[64px] cursor-pointer select-none active:scale-98 ${
                  method === 'CARD'
                    ? 'bg-panel text-on-panel border-strong shadow-xs ring-2 ring-accent'
                    : 'bg-canvas border-line/90 text-ink hover:bg-subtle/60'
                }`}
              >
                <CreditCard className="w-5 h-5 mb-1 text-accent-ink" />
                <span>Kartu EDC</span>
              </button>
            </div>
          </div>

          {/* METHOD: CASH */}
          {method === 'CASH' && (
            <div className="space-y-4 bg-canvas p-4 sm:p-5 rounded-2xl border border-line/80">
              <div>
                <label className="block text-xs font-bold text-ink mb-1.5">
                  Uang Tunai Diterima (Rp)
                </label>
                <input
                  type="number"
                  value={cashInput || ''}
                  onChange={(e) => setCashInput(Number(e.target.value))}
                  className="w-full text-lg sm:text-xl font-black px-4 py-3 rounded-xl border border-line bg-surface text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-accent min-h-[48px]"
                  placeholder="Masukkan nominal uang"
                  autoFocus
                />
              </div>

              {/* Quick Cash Buttons */}
              <div>
                <span className="block text-[11px] font-bold text-muted mb-1.5">Pilihan Cepat Nominal:</span>
                <div className="flex flex-wrap gap-2">
                  {quickAmounts.map((amt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCashInput(amt)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer min-h-[44px] tabular-nums flex items-center justify-center ${
                        cashInput === amt
                          ? 'bg-accent text-ink border-accent shadow-xs font-black'
                          : 'bg-surface text-ink border-line hover:bg-subtle'
                      }`}
                    >
                      {amt === totalAmount ? 'Uang Pas' : formatIDR(amt)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Change Calculation Display */}
              <div className="flex items-center justify-between pt-3 border-t border-line/90">
                <span className="text-xs font-bold text-muted">Kembalian:</span>
                <span
                  className={`text-lg sm:text-xl font-black tabular-nums ${
                    isCashSufficient ? 'text-ok-ink' : 'text-danger-ink'
                  }`}
                >
                  {isCashSufficient
                    ? formatIDR(cashChange)
                    : `Kurang ${formatIDR(totalAmount - cashInput)}`}
                </span>
              </div>
            </div>
          )}

          {/* METHOD: QRIS OUTLET (UPLOAD QRIS SENDIRI) */}
          {method === 'QRIS' && (
            <div className="text-center p-4 sm:p-5 rounded-2xl bg-canvas border border-line/80 space-y-3.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                onChange={handleUploadQrisFile}
                className="hidden"
              />

              {qrisUploadError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
                  {qrisUploadError}
                </div>
              )}

              {!outletQrisImage ? (
                <div className="p-6 rounded-2xl bg-surface border-2 border-dashed border-accent/60 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-canvas text-brand flex items-center justify-center mx-auto border border-accent/30">
                    <QrCode className="w-6 h-6 text-accent-ink" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-ink">
                      {canManageQris
                        ? 'Silahkan Upload QRIS Outlet Anda'
                        : 'QRIS Outlet Belum Diatur oleh Owner/Admin'}
                    </h4>
                    <p className="text-xs text-muted mt-1 max-w-xs mx-auto leading-relaxed">
                      {canManageQris
                        ? `Unggah foto atau gambar barcode QRIS resmi milik outlet (${currentOutlet?.name || 'Outlet'}) agar tersimpan di database dan dapat di-scan oleh pelanggan.`
                        : `Hubungi Owner atau Admin outlet (${currentOutlet?.name || 'Outlet'}) untuk mengunggah gambar QRIS resmi outlet.`}
                    </p>
                  </div>
                  {canManageQris && (
                    <Button
                      type="button"
                      variant="primary"
                      size="md"
                      isLoading={isUpdatingQris}
                      leftIcon={<Upload className="w-4 h-4 text-accent-ink" />}
                      onClick={() => fileInputRef.current?.click()}
                      className="mx-auto"
                    >
                      Upload Gambar QRIS Outlet
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-[11px] bg-surface px-3 py-2 rounded-xl border border-line/80">
                    <span className="font-bold text-muted">
                      QRIS Outlet:{' '}
                      <strong className="text-ink">{currentOutlet?.name || 'Outlet Aktif'}</strong>
                    </span>
                    {canManageQris ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isUpdatingQris}
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2 py-1 rounded-lg bg-canvas hover:bg-subtle text-brand font-bold text-[10px] flex items-center gap-1 cursor-pointer transition disabled:opacity-50"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Ganti QRIS</span>
                        </button>
                        <button
                          type="button"
                          disabled={isUpdatingQris}
                          onClick={handleRemoveQrisImage}
                          className="p-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer transition disabled:opacity-50"
                          title="Hapus QRIS Outlet"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] font-bold text-ok-ink bg-ok/10 px-2 py-0.5 rounded-md">
                        Terverifikasi Outlet
                      </span>
                    )}
                  </div>

                  <div className="inline-block p-3.5 rounded-2xl bg-surface shadow-sm border border-line">
                    <img
                      src={outletQrisImage}
                      alt="QRIS Outlet"
                      className="w-48 h-48 sm:w-56 sm:h-56 object-contain mx-auto rounded-lg"
                    />
                    <div className="text-[10px] font-black text-brand mt-2 uppercase tracking-widest">
                      Nominal Bayar: {formatIDR(totalAmount)}
                    </div>
                  </div>

                  <div className="text-xs text-muted max-w-sm mx-auto leading-relaxed">
                    Arahkan pelanggan scan QRIS outlet di atas dan masukkan nominal{' '}
                    <strong>{formatIDR(totalAmount)}</strong> pada aplikasi m-Banking / E-Wallet.
                  </div>

                  <div className="text-left">
                    <Input
                      label="Catatan / Referensi Bukti Bayar QRIS (Opsional)"
                      type="text"
                      value={referenceCode}
                      onChange={(e) => setReferenceCode(e.target.value)}
                      placeholder="Contoh: GoPay / BCA a.n. Budi"
                    />
                  </div>

                  <div className="pt-1">
                    {!qrisPaidConfirmed ? (
                      <Button
                        type="button"
                        variant="success"
                        size="md"
                        onClick={() => setQrisPaidConfirmed(true)}
                        leftIcon={<CheckCircle2 className="w-4 h-4" />}
                        className="w-full"
                      >
                        Konfirmasi Pembayaran QRIS Diterima
                      </Button>
                    ) : (
                      <div className="flex items-center justify-center gap-2 text-xs font-bold text-ok-ink bg-ok/10 border border-ok-ink/20 py-2.5 px-4 rounded-xl w-full">
                        <ShieldCheck className="w-5 h-5 shrink-0" />
                        <span>
                          Pembayaran QRIS Outlet telah dikonfirmasi kasir. Klik Selesaikan Transaksi.
                        </span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* METHOD: TRANSFER & CARD */}
          {(method === 'TRANSFER' || method === 'CARD') && (
            <div className="space-y-3 bg-canvas p-4 sm:p-5 rounded-2xl border border-line/80">
              {method === 'CARD' && (
                <div className="p-3.5 rounded-xl bg-surface border border-line/90 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-black text-ink">
                          Alat Mesin EDC ({edcConfig.acquirer})
                        </span>
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                            edcStatus.isConnected
                              ? 'bg-emerald-100 text-emerald-800'
                              : edcConfig.mode === 'MANUAL'
                              ? 'bg-subtle text-muted'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {edcStatus.isConnected
                            ? 'Terhubung'
                            : edcConfig.mode === 'MANUAL'
                            ? 'Mode Manual'
                            : 'Belum Terhubung'}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted truncate mt-0.5">
                        {edcStatus.deviceName}
                        {edcConfig.terminalId ? ` · TID: ${edcConfig.terminalId}` : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowEdcSettingsModal(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-canvas hover:bg-subtle border border-accent/60 text-ink text-[11px] font-bold transition cursor-pointer shrink-0"
                    >
                      <Settings className="w-3.5 h-3.5 text-brand" />
                      <span>Atur / Hubungkan Alat</span>
                    </button>
                  </div>

                  {edcConfig.mode !== 'MANUAL' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        isLoading={isSendingToEdc}
                        disabled={isSendingToEdc}
                        onClick={handleSendToEdcTerminal}
                        leftIcon={<Send className="w-3.5 h-3.5 text-accent-ink" />}
                        className="flex-1"
                      >
                        {isSendingToEdc
                          ? 'Menunggu Tap / PIN di Mesin EDC...'
                          : `Kirim ${formatIDR(totalAmount)} ke Mesin EDC`}
                      </Button>

                      {isSendingToEdc && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => edcService.cancelActiveTransaction()}
                        >
                          Batalkan
                        </Button>
                      )}
                    </div>
                  )}

                  {edcFeedback && (
                    <div
                      className={`p-2.5 rounded-xl border text-[11px] font-semibold flex items-start gap-2 ${
                        edcFeedback.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}
                    >
                      {edcFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                      )}
                      <span>{edcFeedback.text}</span>
                    </div>
                  )}
                </div>
              )}

              <Input
                label={
                  method === 'TRANSFER'
                    ? 'Nomor Referensi Bank / Bukti Transfer (Wajib min. 4 karakter)'
                    : 'Nomor Trace / Approval EDC (Wajib min. 4 karakter)'
                }
                type="text"
                value={referenceCode}
                onChange={(e) => setReferenceCode(e.target.value)}
                placeholder={method === 'TRANSFER' ? 'Contoh: BCA-99482710' : 'Contoh: TRC-40912 atau otomatis dari alat EDC'}
                className="font-mono"
                required
                autoFocus
              />
              {!isReferenceValidForMethod && (
                <p className="text-[11px] font-bold text-danger-ink">
                  Wajib diisi minimal 4 karakter sebelum transaksi dapat diselesaikan.
                </p>
              )}
              <p className="text-[11px] text-muted leading-relaxed">
                {method === 'TRANSFER'
                  ? 'Pastikan mutasi rekening outlet telah diperiksa sebelum menyelesaikan pesanan.'
                  : edcConfig.mode === 'MANUAL'
                  ? 'Gesek/tap kartu pada mesin EDC fisik outlet, lalu masukkan nomor otorisasi/trace. Atau klik "Atur / Hubungkan Alat" untuk koneksi USB/Bluetooth/LAN.'
                  : 'Nominal dapat dikirim langsung ke alat EDC terhubung, atau input nomor approval secara manual jika diperlukan.'}
              </p>
            </div>
          )}
        </div>

        {/* Sticky Fixed Footer */}
        <div className="p-4 sm:p-5 border-t border-line flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0 bg-surface">
          <div className="w-full sm:w-auto flex flex-wrap sm:flex-col justify-between sm:justify-start items-center sm:items-start gap-x-3 text-xs text-muted">
            <div>
              <span>Subtotal: </span>
              <span className="font-bold tabular-nums text-ink">{formatIDR(subtotal)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="sm:mt-0.5 text-ok-ink">
                <span>Diskon: </span>
                <span className="font-bold tabular-nums">-{formatIDR(discountAmount)}</span>
              </div>
            )}
            {taxAmount > 0 && (
              <div className="sm:mt-0.5">
                <span>Pajak: </span>
                <span className="font-bold tabular-nums text-ink">{formatIDR(taxAmount)}</span>
              </div>
            )}
          </div>

          <div className="w-full sm:w-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleCancel}
              disabled={isSubmitting}
              className="flex-1 sm:flex-none"
            >
              Batal
            </Button>

            <Button
              type="button"
              variant="primary"
              onClick={handleSubmit}
              isLoading={isSubmitting}
              disabled={isConfirmDisabled}
              rightIcon={!isSubmitting ? <ArrowRight className="w-4 h-4 text-accent-ink" /> : undefined}
              className="flex-1 sm:flex-none"
            >
              Selesaikan Transaksi
            </Button>
          </div>
        </div>
      </div>

      {/* Physical EDC Terminal Settings Modal */}
      {showEdcSettingsModal && (
        <EDCSettingsModal
          isOpen={showEdcSettingsModal}
          onClose={() => setShowEdcSettingsModal(false)}
          outletName={currentOutlet?.name}
        />
      )}
    </div>
  );
};
