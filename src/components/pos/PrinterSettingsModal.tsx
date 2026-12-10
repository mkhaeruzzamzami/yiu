import React, { useEffect, useState } from 'react';
import { printerService } from '../../services/printerService';
import { repo } from '../../services/store';
import {
  Printer,
  Bluetooth,
  Usb,
  Cable,
  Monitor,
  CheckCircle2,
  AlertCircle,
  X,
  Scissors,
  Archive,
  Zap,
  Unplug,
  RefreshCw,
  Info,
  SlidersHorizontal
} from 'lucide-react';

interface PrinterSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  outletName?: string;
  onOpenCustomReceipt?: () => void;
}

export const PrinterSettingsModal: React.FC<PrinterSettingsModalProps> = ({
  isOpen,
  onClose,
  outletName = 'Outlet Pusat',
  onOpenCustomReceipt
}) => {
  const [config, setConfig] = useState(printerService.getConfig());
  const [status, setStatus] = useState(printerService.getStatus());
  const [isConnecting, setIsConnecting] = useState<'BLUETOOTH' | 'USB' | 'SERIAL' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const unsub = printerService.subscribe(() => {
      setConfig(printerService.getConfig());
      setStatus(printerService.getStatus());
    });
    return unsub;
  }, []);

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

  if (!isOpen) return null;

  const handleConnectBluetooth = async () => {
    setFeedback(null);
    setIsConnecting('BLUETOOTH');
    const res = await printerService.connectBluetooth();
    setIsConnecting(null);
    setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
  };

  const handleConnectUSB = async () => {
    setFeedback(null);
    setIsConnecting('USB');
    const res = await printerService.connectUSB();
    setIsConnecting(null);
    setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
  };

  const handleConnectSerial = async () => {
    setFeedback(null);
    setIsConnecting('SERIAL');
    const res = await printerService.connectSerial(config.baudRate);
    setIsConnecting(null);
    setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
  };

  const handleSelectSystemMode = async () => {
    setFeedback(null);
    await printerService.disconnect();
    printerService.updateConfig({ connectionType: 'SYSTEM' });
    setFeedback({
      type: 'success',
      text: 'Mode cetak diatur ke Dialog Sistem Browser (Mendukung driver OS, Wi-Fi/LAN, & RawBT).'
    });
  };

  const handleTestPrint = async () => {
    setFeedback(null);
    const currentOutlet = repo.getCurrentOutlet();
    const receiptSettings = currentOutlet ? repo.getReceiptSettings(currentOutlet.id) : undefined;
    const res = await printerService.printTestPage(outletName, receiptSettings);
    setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
  };

  const handleTestDrawer = async () => {
    setFeedback(null);
    const res = await printerService.triggerCashDrawer();
    setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-panel-2/70 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="printer-modal-title"
        className="relative w-full max-w-xl rounded-2xl sm:rounded-3xl bg-surface shadow-2xl border border-accent/40 text-ink z-10 max-h-[92dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
      >
        {/* Top Brand Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-ok shrink-0" />

        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-line bg-surface flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-canvas border border-line flex items-center justify-center text-brand shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-wider text-accent-ink">
                Perangkat Keras POS · ESC/POS
              </div>
              <h3 id="printer-modal-title" className="text-base sm:text-lg font-black text-ink truncate">
                Sambungkan Mesin Printer Struk
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            aria-label="Tutup pengaturan printer"
            title="Tutup (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5 text-xs">
          {/* Live Status Banner */}
          <div
            className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              status.isConnected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-canvas border-line text-ink'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  status.isConnected
                    ? 'bg-emerald-600 text-white'
                    : 'bg-panel text-accent-ink'
                }`}
              >
                {status.isConnected ? (
                  <CheckCircle2 className="w-5 h-5" />
                ) : (
                  <Printer className="w-5 h-5" />
                )}
              </div>
              <div>
                <div className="font-black text-sm">
                  {status.isConnected
                    ? `Terhubung: ${status.deviceName}`
                    : config.connectionType === 'SYSTEM'
                    ? 'Mode Cetak Sistem Browser Aktif'
                    : 'Mesin Printer Belum Tersambung'}
                </div>
                <p className="text-[11px] opacity-85 mt-0.5 leading-snug">
                  {status.isConnected
                    ? `Jalur ${status.connectionType} · Kertas ${config.paperWidth} · Siap cetak langsung tanpa dialog.`
                    : config.lastDeviceName
                    ? `Perangkat terakhir: ${config.lastDeviceName}. Klik tombol sambung di bawah untuk menghubungkan ulang.`
                    : 'Pilih koneksi Bluetooth BLE, Kabel USB/OTG, Port Serial, atau Browser Print di bawah.'}
                </p>
              </div>
            </div>

            {status.isConnected && (
              <button
                type="button"
                onClick={async () => {
                  await printerService.disconnect();
                  setFeedback({ type: 'success', text: 'Koneksi mesin printer berhasil diputus.' });
                }}
                className="px-3 py-2 min-h-[38px] rounded-xl bg-surface border border-red-200 text-red-700 font-extrabold text-[11px] hover:bg-red-50 flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Unplug className="w-3.5 h-3.5" />
                <span>Putuskan</span>
              </button>
            )}
          </div>

          {/* Feedback Alert */}
          {(feedback || status.lastError) && (
            <div
              className={`p-3.5 rounded-2xl border flex items-start gap-2.5 text-xs font-semibold leading-relaxed ${
                (feedback?.type || 'error') === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {(feedback?.type || 'error') === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              )}
              <span>{feedback?.text || status.lastError}</span>
            </div>
          )}

          {/* Connection Channels */}
          <div className="space-y-2.5">
            <div className="font-black text-xs uppercase tracking-wider text-muted">
              1. Pilih Metode Penyambungan Mesin Printer
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Bluetooth BLE */}
              <div
                className={`p-4 rounded-2xl border transition flex flex-col justify-between gap-3 ${
                  status.isConnected && status.connectionType === 'BLUETOOTH'
                    ? 'border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500'
                    : 'border-line bg-surface hover:border-accent/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 font-black text-sm text-ink">
                      <Bluetooth className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>Bluetooth (BLE)</span>
                    </div>
                    <span
                      className={`text-[10px] font-bold ${
                        status.capabilities.bluetoothSupported ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {status.capabilities.bluetoothSupported ? 'Didukung' : 'Tidak Tersedia'}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">
                    Untuk printer thermal portabel Bluetooth 58mm/80mm (RPP02N, Blueprint, Eppos, Panda, Zjiang) tanpa kabel di Chrome Android / Laptop.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isConnecting !== null}
                  onClick={handleConnectBluetooth}
                  className="w-full py-2.5 px-3 min-h-[40px] rounded-xl bg-panel hover:bg-panel-2 disabled:opacity-50 text-on-panel font-extrabold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
                >
                  {isConnecting === 'BLUETOOTH' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Bluetooth className="w-3.5 h-3.5 text-accent-ink" />
                  )}
                  <span>
                    {isConnecting === 'BLUETOOTH' ? 'Memindai...' : 'Scan & Hubungkan Bluetooth'}
                  </span>
                </button>
              </div>

              {/* USB Direct / OTG */}
              <div
                className={`p-4 rounded-2xl border transition flex flex-col justify-between gap-3 ${
                  status.isConnected && status.connectionType === 'USB'
                    ? 'border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500'
                    : 'border-line bg-surface hover:border-accent/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 font-black text-sm text-ink">
                      <Usb className="w-4 h-4 text-brand shrink-0" />
                      <span>Kabel USB / OTG</span>
                    </div>
                    <span
                      className={`text-[10px] font-bold ${
                        status.capabilities.usbSupported ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {status.capabilities.usbSupported ? 'Didukung' : 'Tidak Tersedia'}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">
                    Sambung langsung lewat kabel USB ke PC/Laptop atau adaptor USB-OTG ke HP/Tablet Android dengan perintah ESC/POS instan.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isConnecting !== null}
                  onClick={handleConnectUSB}
                  className="w-full py-2.5 px-3 min-h-[40px] rounded-xl bg-panel hover:bg-panel-2 disabled:opacity-50 text-on-panel font-extrabold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
                >
                  {isConnecting === 'USB' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Usb className="w-3.5 h-3.5 text-accent-ink" />
                  )}
                  <span>{isConnecting === 'USB' ? 'Menghubungkan...' : 'Pilih & Hubungkan USB'}</span>
                </button>
              </div>

              {/* Serial / COM Port */}
              <div
                className={`p-4 rounded-2xl border transition flex flex-col justify-between gap-3 ${
                  status.isConnected && status.connectionType === 'SERIAL'
                    ? 'border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500'
                    : 'border-line bg-surface hover:border-accent/70'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-black text-sm text-ink">
                      <Cable className="w-4 h-4 text-brand shrink-0" />
                      <span>Serial / COM Port</span>
                    </div>
                    <span
                      className={`text-[10px] font-bold ${
                        status.capabilities.serialSupported ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {status.capabilities.serialSupported ? 'Desktop' : 'Desktop Only'}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">
                    Untuk printer kasir meja berbasis USB-to-Serial / COM port atau Bluetooth Classic yang dipetakan ke COM port Windows/Mac.
                  </p>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] font-bold text-muted whitespace-nowrap">
                      Baud Rate:
                    </label>
                    <select
                      value={config.baudRate}
                      onChange={(e) => printerService.updateConfig({ baudRate: Number(e.target.value) })}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-line bg-canvas font-mono font-bold text-[11px]"
                    >
                      <option value={9600}>9600 bps (Standar)</option>
                      <option value={19200}>19200 bps</option>
                      <option value={38400}>38400 bps</option>
                      <option value={115200}>115200 bps</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isConnecting !== null}
                  onClick={handleConnectSerial}
                  className="w-full py-2.5 px-3 min-h-[40px] rounded-xl border border-strong bg-surface hover:bg-canvas disabled:opacity-50 text-ink font-extrabold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
                >
                  <Cable className="w-3.5 h-3.5 text-brand" />
                  <span>{isConnecting === 'SERIAL' ? 'Membuka Port...' : 'Hubungkan COM / Serial'}</span>
                </button>
              </div>

              {/* System / OS Driver Fallback */}
              <div
                className={`p-4 rounded-2xl border transition flex flex-col justify-between gap-3 ${
                  config.connectionType === 'SYSTEM' && !status.isConnected
                    ? 'border-accent bg-canvas ring-1 ring-accent'
                    : 'border-line bg-surface hover:border-accent/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 font-black text-sm text-ink">
                      <Monitor className="w-4 h-4 text-brand shrink-0" />
                      <span>Driver OS / Wi-Fi / LAN</span>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-700">Universal</span>
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">
                    Gunakan dialog cetak bawaan Windows/Mac/iOS atau aplikasi Print Service Android (RawBT) untuk printer LAN/Wi-Fi maupun Bluetooth Classic.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSelectSystemMode}
                  className="w-full py-2.5 px-3 min-h-[40px] rounded-xl border border-line bg-surface hover:bg-subtle text-ink font-extrabold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
                >
                  <Monitor className="w-3.5 h-3.5 text-brand" />
                  <span>Aktifkan Mode Browser Print</span>
                </button>
              </div>
            </div>
          </div>

          {/* Paper Size & Hardware Preferences */}
          <div className="p-4 rounded-2xl bg-canvas border border-line space-y-3.5">
            <div className="font-black text-xs uppercase tracking-wider text-brand">
              2. Konfigurasi Kertas & Otomatisasi Mesin
            </div>

            <div>
              <label className="block font-bold text-ink mb-1.5">Ukuran Lebar Kertas Thermal:</label>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { id: '58mm' as const, title: '58mm (32 Karakter)', sub: 'Printer portabel / kasir standar' },
                  { id: '80mm' as const, title: '80mm (48 Karakter)', sub: 'Printer meja besar / auto-cutter' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => printerService.updateConfig({ paperWidth: opt.id })}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      config.paperWidth === opt.id
                        ? 'bg-panel text-on-panel border-strong shadow-xs'
                        : 'bg-surface text-ink border-line hover:border-accent'
                    }`}
                  >
                    <div className="font-black text-xs">{opt.title}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">{opt.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-surface border border-line cursor-pointer hover:border-accent/70 transition">
                <input
                  type="checkbox"
                  checked={config.autoPrintOnCheckout}
                  onChange={(e) => printerService.updateConfig({ autoPrintOnCheckout: e.target.checked })}
                  className="mt-0.5 accent-strong"
                />
                <div>
                  <div className="font-bold text-ink flex items-center gap-1">
                    <Zap className="w-3 h-3 text-accent-ink" />
                    <span>Auto-Print</span>
                  </div>
                  <div className="text-[10px] text-muted leading-snug">
                    Cetak otomatis saat transaksi selesai
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-surface border border-line cursor-pointer hover:border-accent/70 transition">
                <input
                  type="checkbox"
                  checked={config.autoCut}
                  onChange={(e) => printerService.updateConfig({ autoCut: e.target.checked })}
                  className="mt-0.5 accent-strong"
                />
                <div>
                  <div className="font-bold text-ink flex items-center gap-1">
                    <Scissors className="w-3 h-3 text-brand" />
                    <span>Auto-Cut</span>
                  </div>
                  <div className="text-[10px] text-muted leading-snug">
                    Potong kertas otomatis (ESC/POS)
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-surface border border-line cursor-pointer hover:border-accent/70 transition">
                <input
                  type="checkbox"
                  checked={config.openCashDrawer}
                  onChange={(e) => printerService.updateConfig({ openCashDrawer: e.target.checked })}
                  className="mt-0.5 accent-strong"
                />
                <div>
                  <div className="font-bold text-ink flex items-center gap-1">
                    <Archive className="w-3 h-3 text-brand" />
                    <span>Buka Laci Kas</span>
                  </div>
                  <div className="text-[10px] text-muted leading-snug">
                    Pulsa RJ11 otomatis saat bayar tunai
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Hardware Test Tools */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={status.isPrinting}
              onClick={handleTestPrint}
              className="flex-1 py-2.5 px-4 min-h-[42px] rounded-xl bg-ok hover:bg-ok disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98]"
            >
              <Printer className="w-4 h-4" />
              <span>{status.isPrinting ? 'Mengirim ke Printer...' : 'Test Print Struk Sekarang'}</span>
            </button>

            <button
              type="button"
              disabled={!status.isConnected || status.isPrinting}
              onClick={handleTestDrawer}
              className="py-2.5 px-4 min-h-[42px] rounded-xl border border-line bg-surface hover:bg-subtle disabled:opacity-50 text-ink font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              title="Uji pulsa buka laci kasir RJ11 yang terhubung ke printer"
            >
              <Archive className="w-4 h-4 text-brand" />
              <span>Tes Laci Kasir (RJ11)</span>
            </button>
          </div>

          {/* Helpful Compatibility Info */}
          <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200 text-blue-900 text-[11px] flex items-start gap-2.5 leading-relaxed">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <strong>Tips Penyambungan:</strong> Jika printer Anda memakai <em>Bluetooth Classic (SPP)</em> lama yang tidak muncul di pemindaian BLE browser, pasangkan Bluetooth di pengaturan HP/Windows lalu pilih aplikasi jembatan seperti <strong>RawBT</strong> (Android) atau install driver resminya dan gunakan <strong>Mode Browser Print</strong>. Untuk printer BLE/USB modern, langsung klik Scan/Pilih di atas.
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-canvas/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {onOpenCustomReceipt ? (
            <button
              type="button"
              onClick={onOpenCustomReceipt}
              className="px-4 py-2.5 min-h-[40px] rounded-xl border border-accent/60 bg-surface hover:bg-canvas text-ink font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-brand" />
              <span>Custom Tampilan Struk</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 min-h-[40px] rounded-xl bg-panel text-on-panel font-extrabold text-xs hover:bg-panel-2 transition cursor-pointer ml-auto"
          >
            Selesai & Simpan Pengaturan
          </button>
        </div>
      </div>
    </div>
  );
};
