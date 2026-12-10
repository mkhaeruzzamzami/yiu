import React, { useState, useEffect } from 'react';
import { repo } from '../../services/store';
import {
  Monitor,
  ExternalLink,
  Plus,
  Trash2,
  Copy,
  Check,
  X,
  AlertTriangle
} from 'lucide-react';

interface CFDManagerModalProps {
  onClose: () => void;
}

export const CFDManagerModal: React.FC<CFDManagerModalProps> = ({ onClose }) => {
  const currentOutlet = repo.getCurrentOutlet();
  const currentUser = repo.getCurrentUser();
  const [devices, setDevices] = useState(() => repo.getCFDDevices(currentOutlet?.id));

  const [newDeviceName, setNewDeviceName] = useState('');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const primaryToken = currentOutlet ? repo.getActiveCashierDeviceToken(currentOutlet.id) : '';

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const refreshDevices = () => {
    setDevices([...repo.getCFDDevices(currentOutlet?.id)]);
  };

  const handleOpenExtendedDisplay = (tokenToOpen?: string) => {
    const targetToken = tokenToOpen || primaryToken;
    if (!targetToken) return;

    const url = `/display/customer/${targetToken}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCreateNewDevice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOutlet) return;
    repo.createCFDDevice(newDeviceName.trim() || 'Monitor Pelanggan Meja 1', currentOutlet.id);
    setNewDeviceName('');
    refreshDevices();
  };

  const handleExecuteRevoke = (deviceId: string) => {
    repo.revokeCFDDevice(deviceId);
    setConfirmRevokeId(null);
    refreshDevices();
  };

  const handleCopyLink = (token: string) => {
    const fullUrl = `${window.location.origin}/display/customer/${token}`;
    navigator.clipboard.writeText(fullUrl).then(() => {
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 2500);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-panel-2/65 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      {/* Backdrop click dismiss */}
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-2xl rounded-3xl bg-surface shadow-2xl border border-accent/30 text-ink z-10 max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Top Brand Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-primary shrink-0" />

        {/* Sticky Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-surface shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-panel text-accent-ink flex items-center justify-center shrink-0">
              <Monitor className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] font-black uppercase tracking-wider text-accent-ink">
                Layar Kedua Real-Time
              </div>
              <h3 className="font-black text-base sm:text-lg text-ink">Customer Facing Display (CFD)</h3>
              <p className="text-xs text-muted">Kelola monitor kedua atau tablet menghadap pelanggan</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="hidden sm:inline-block px-1.5 py-0.5 rounded-md bg-subtle text-[10px] font-mono font-bold text-muted">
              ESC
            </span>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer"
              title="Tutup (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {/* Primary Action: Extended Display Button */}
          <div className="p-5 rounded-2xl bg-canvas border border-line flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-sm text-ink">Extended Monitor / Dual Screen</span>
                <span className="text-[11px] font-bold text-ok-ink">• Direkomendasikan</span>
              </div>
              <p className="text-xs text-muted mt-1 max-w-md leading-relaxed">
                Jika komputer kasir Anda terhubung ke 2 monitor (extended desktop), buka tab CFD dan geser ke layar kedua yang menghadap pelanggan.
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleOpenExtendedDisplay()}
              className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-panel text-on-panel font-black text-xs hover:bg-panel-2 active:scale-95 transition flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-md"
            >
              <ExternalLink className="w-4 h-4 text-accent-ink" />
              <span>Buka di Layar Kedua</span>
            </button>
          </div>

          {/* Device List & Pairing Codes */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-xs uppercase tracking-wider text-muted">
                Perangkat Terdaftar ({devices.length})
              </h4>
              <span className="text-[11px] text-muted">Kode Pairing berlaku 15 menit</span>
            </div>

            {devices.length === 0 ? (
              <div className="text-center py-8 text-muted text-xs bg-canvas rounded-2xl border border-dashed border-line">
                Belum ada perangkat CFD. Buat token pertama di bawah.
              </div>
            ) : (
              <div className="space-y-3">
                {devices.map((dev) => {
                  const isRevoked = dev.status === 'REVOKED';
                  const isConfirming = confirmRevokeId === dev.id;
                  return (
                    <div
                      key={dev.id}
                      className={`p-4 rounded-2xl border text-xs space-y-3 transition ${
                        isRevoked ? 'bg-subtle border-line opacity-60' : 'bg-surface border-line shadow-xs'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-sm text-ink">{dev.name}</span>
                            <span
                              className={`text-[10px] font-black ${
                                isRevoked ? 'text-red-600' : 'text-emerald-700'
                              }`}
                            >
                              • {dev.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted font-mono mt-0.5">
                            Token: {dev.token.slice(0, 18)}...
                          </div>
                          {!isRevoked && (
                            <div className="text-[11px] font-bold text-brand mt-1.5 flex items-center gap-1.5">
                              <span>Kode Pairing Tablet:</span>
                              <span className="px-2 py-0.5 rounded-md bg-canvas border border-line font-mono font-black text-sm text-ink tabular-nums">
                                {dev.pairingCode}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                          {!isRevoked && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCopyLink(dev.token)}
                                className="px-3 py-2 min-h-[38px] rounded-xl border border-line hover:bg-subtle text-ink font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                                title="Salin tautan URL layar"
                              >
                                {copiedToken === dev.token ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>{copiedToken === dev.token ? 'Tersalin' : 'Salin URL'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenExtendedDisplay(dev.token)}
                                className="px-3 py-2 min-h-[38px] rounded-xl bg-panel text-on-panel hover:bg-panel-2 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                                title="Buka tampilan"
                              >
                                <ExternalLink className="w-3.5 h-3.5 text-accent-ink" />
                                <span>Buka</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setConfirmRevokeId(isConfirming ? null : dev.id)}
                                className="p-2 min-h-[38px] min-w-[38px] rounded-xl border border-red-200 hover:bg-red-50 text-red-600 font-bold text-xs flex items-center justify-center cursor-pointer"
                                title="Cabut akses display"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {isConfirming && !isRevoked && (
                        <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 animate-in fade-in">
                          <div className="flex items-center gap-2 text-red-800 text-[11px] font-bold">
                            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                            <span>Cabut akses layar "{dev.name}"? Perangkat ini akan langsung terputus.</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(null)}
                              className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-ink font-bold text-[11px] cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExecuteRevoke(dev.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-bold text-[11px] hover:bg-red-700 cursor-pointer"
                            >
                              Ya, Cabut Akses
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer: Add New Device Form (Owner/Admin) */}
        {(currentUser?.role === 'OWNER' || currentUser?.role === 'ADMIN') && (
          <form
            onSubmit={handleCreateNewDevice}
            className="px-6 py-4 border-t border-line bg-canvas/60 flex gap-2 shrink-0"
          >
            <input
              type="text"
              placeholder="Nama display baru (contoh: Tablet iPad Bar Depan)..."
              value={newDeviceName}
              onChange={(e) => setNewDeviceName(e.target.value)}
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-surface border border-line text-xs font-medium focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-panel text-on-panel font-bold text-xs hover:bg-panel-2 transition cursor-pointer flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-accent-ink" />
              <span>Tambah Display</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

