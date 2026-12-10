import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { repo } from '../../services/store';
import type { CFDState, CustomerDisplayDevice } from '../../types';
import { formatIDR } from '../../utils/formatters';
import {
  CheckCircle2,
  QrCode,
  ShieldAlert,
  Wifi,
  WifiOff,
  ShoppingBag,
  Clock,
  CreditCard,
  Banknote,
  ArrowLeft
} from 'lucide-react';

export const CustomerFacingDisplay: React.FC = () => {
  const { displayToken } = useParams<{ displayToken: string }>();
  const navigate = useNavigate();

  const [deviceInfo, setDeviceInfo] = useState<CustomerDisplayDevice | null>(null);
  const [cfdState, setCfdState] = useState<CFDState | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'CONNECTED' | 'RECONNECTING' | 'STALE'>('CONNECTED');
  const lastReceivedTimeRef = useRef<number>(Date.now());

  // Real-time synchronization
  useEffect(() => {
    if (!displayToken) {
      setErrorReason('Token display tidak disediakan.');
      return;
    }

    const checkAndLoad = () => {
      const res = repo.getCFDStateByToken(displayToken);
      if (!res.valid) {
        setErrorReason(res.reason || 'Display Token tidak valid atau telah dicabut.');
        setDeviceInfo(null);
        setCfdState(null);
        return;
      }
      setDeviceInfo(res.device || null);
      if (res.state) {
        setCfdState(res.state);
        lastReceivedTimeRef.current = Date.now();
        setConnectionStatus('CONNECTED');
      }
      setErrorReason(null);
    };

    // Initial check
    checkAndLoad();

    // 1. Repository subscription
    const unsub = repo.subscribe(() => {
      checkAndLoad();
    });

    // 2. BroadcastChannel for instant same-browser extended display sync
    let bc: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      bc = new BroadcastChannel('khaeflow_cfd_sync');
      bc.onmessage = (event) => {
        if (event.data?.token === displayToken) {
          if (event.data.type === 'CFD_STATE_UPDATE') {
            setCfdState(event.data.state);
            lastReceivedTimeRef.current = Date.now();
            setConnectionStatus('CONNECTED');
          } else if (event.data.type === 'CFD_REVOKED') {
            setErrorReason('Akses layar pelanggan ini telah dicabut oleh Owner/Admin.');
          }
        }
      };
    }

    // 3. Adaptive polling fallback (every 2 seconds) to guarantee sync across separate devices/networks
    const pollInterval = setInterval(() => {
      checkAndLoad();

      // Check staleness (if no ping or update for > 20s)
      if (Date.now() - lastReceivedTimeRef.current > 20000) {
        setConnectionStatus('STALE');
      }
    }, 2000);

    return () => {
      unsub();
      if (bc) bc.close();
      clearInterval(pollInterval);
    };
  }, [displayToken]);

  // Auto-reset from SUCCESS back to IDLE after 7 seconds
  useEffect(() => {
    if (cfdState?.orderStatus === 'SUCCESS') {
      const timer = setTimeout(() => {
        if (displayToken) {
          repo.broadcastCFDState(displayToken, {
            orderStatus: 'IDLE',
            items: [],
            subtotal: 0,
            discountAmount: 0,
            taxAmount: 0,
            serviceChargeAmount: 0,
            totalAmount: 0
          });
        }
      }, 7000);
      return () => clearTimeout(timer);
    }
  }, [cfdState?.orderStatus, displayToken]);

  // Error / Revoked Token View
  if (errorReason) {
    return (
      <div className="min-h-screen bg-panel text-on-panel flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="w-16 h-16 rounded-3xl bg-danger/20 border border-danger-ink flex items-center justify-center text-danger-ink mb-4">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-black mb-2">Layar Pelanggan Tidak Aktif</h1>
        <p className="text-sm text-gray-300 max-w-md leading-relaxed mb-6">{errorReason}</p>
        <div className="flex gap-3">
          <button
            onClick={() => navigate('/display/pair')}
            className="px-5 py-2.5 rounded-xl bg-accent text-ink font-black text-xs hover:bg-accent transition"
          >
            Hubungkan Ulang dengan Kode Pairing
          </button>
        </div>
      </div>
    );
  }

  if (!cfdState) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center gap-4 p-6">
        <img
          src="/khaeflow-logo-full.png"
          alt="Logo Resmi KHAEFLOW"
          className="h-20 sm:h-24 w-auto object-contain animate-pulse"
        />
        <div className="text-xs font-bold text-brand">Menghubungkan ke Kasir...</div>
      </div>
    );
  }

  const isIdle = cfdState.orderStatus === 'IDLE' || cfdState.items.length === 0;
  const isPaying = cfdState.orderStatus === 'PAYING';
  const isSuccess = cfdState.orderStatus === 'SUCCESS';

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col justify-between selection:bg-transparent overflow-hidden select-none">
      {/* Top Header Bar */}
      <header className="px-6 py-4 bg-surface border-b border-line/80 shadow-xs flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-surface border border-accent/60 flex items-center justify-center p-1 shadow-sm overflow-hidden shrink-0">
            <img
              src={cfdState.outletLogoDataUrl || '/khaeflow-mark.png'}
              alt={cfdState.outletLogoDataUrl ? `Logo ${cfdState.outletName}` : 'Logo Resmi KHAEFLOW'}
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <h1 className="font-black text-lg text-ink tracking-wide leading-tight">
              {cfdState.tenantName}
            </h1>
            <div className="text-xs text-muted font-semibold">
              {cfdState.outletName} • Meja Kasir
            </div>
          </div>
        </div>

        {/* Live Status Indicator */}
        <div className="flex items-center gap-3">
          {connectionStatus === 'CONNECTED' ? (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-ok/10 text-ok-ink text-xs font-bold border border-ok-ink/20">
              <span className="w-2 h-2 rounded-full bg-ok animate-pulse" />
              <span>Terhubung Real-Time</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-100 text-red-700 text-xs font-bold border border-red-200">
              <WifiOff className="w-3.5 h-3.5" />
              <span>Memeriksa Sinyal...</span>
            </div>
          )}
        </div>
      </header>

      {/* Main Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* LEFT COLUMN (Items Cart or Welcome Screen) */}
        <div className="lg:col-span-7 flex flex-col bg-surface rounded-3xl p-6 shadow-sm border border-line/80 justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-line mb-4">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-brand" />
                <h2 className="font-black text-base text-ink">Rincian Pesanan Anda</h2>
              </div>
              <div className="text-xs font-bold text-muted">
                {cfdState.orderType === 'DINE_IN' ? 'Dine In' : 'Take Away'}
                {cfdState.tableNumber ? ` • Meja ${cfdState.tableNumber}` : ''}
                {cfdState.customerName ? ` • ${cfdState.customerName}` : ''}
              </div>
            </div>

            {/* Cart Items List */}
            {isIdle ? (
              <div className="py-16 text-center flex flex-col items-center justify-center">
                <div className="w-24 h-24 rounded-3xl bg-surface border border-accent/40 shadow-xs flex items-center justify-center p-3 mb-4 overflow-hidden">
                  <img
                    src={cfdState.outletLogoDataUrl || '/khaeflow-mark.png'}
                    alt={cfdState.outletLogoDataUrl ? `Logo ${cfdState.outletName}` : 'Logo Resmi KHAEFLOW'}
                    className="w-full h-full object-contain"
                  />
                </div>
                <h3 className="text-xl font-black text-ink">Selamat Datang!</h3>
                <p className="text-xs text-muted max-w-xs mt-1.5 leading-relaxed">
                  Pesanan Anda akan muncul di layar ini secara otomatis saat diinput oleh staf kasir.
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {cfdState.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-2xl bg-canvas border border-line flex items-center justify-between text-xs"
                  >
                    <div className="flex-1 pr-3">
                      <div className="flex items-baseline gap-2">
                        <span className="font-extrabold text-brand text-sm">{item.quantity}x</span>
                        <span className="font-extrabold text-sm text-ink">{item.name}</span>
                      </div>

                      {item.variantName && (
                        <div className="text-[11px] text-muted pl-6 mt-0.5">
                          Ukuran: {item.variantName}
                        </div>
                      )}

                      {item.modifiers && item.modifiers.length > 0 && (
                        <div className="text-[10px] text-amber-800 pl-6">
                          + {item.modifiers.join(', ')}
                        </div>
                      )}

                      {item.notes && (
                        <div className="text-[10px] text-muted italic pl-6">
                          "{item.notes}"
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-black text-sm text-ink">
                        {formatIDR(item.total)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Subtotals & Total Summary */}
          {!isIdle && (
            <div className="pt-4 border-t border-line space-y-1.5 text-xs mt-4">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span>{formatIDR(cfdState.subtotal)}</span>
              </div>

              {cfdState.discountAmount > 0 && (
                <div className="flex justify-between text-red-600 font-bold">
                  <span>Diskon Promo</span>
                  <span>-{formatIDR(cfdState.discountAmount)}</span>
                </div>
              )}

              {cfdState.taxAmount > 0 && (
                <div className="flex justify-between text-muted">
                  <span>Pajak Restoran</span>
                  <span>{formatIDR(cfdState.taxAmount)}</span>
                </div>
              )}

              {cfdState.serviceChargeAmount > 0 && (
                <div className="flex justify-between text-muted">
                  <span>Biaya Layanan</span>
                  <span>{formatIDR(cfdState.serviceChargeAmount)}</span>
                </div>
              )}

              <div className="flex justify-between items-center pt-2 border-t border-line text-base font-black text-ink">
                <span>TOTAL AKHIR</span>
                <span className="text-2xl font-black text-ink">
                  {formatIDR(cfdState.totalAmount)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (Status, QRIS, or Promotional Welcome Banner) */}
        <div className="lg:col-span-5 flex flex-col justify-between">
          {/* STATE A: TRANSACTION SUCCESS */}
          {isSuccess ? (
            <div className="h-full bg-surface rounded-3xl p-8 border-2 border-ok-ink/40 shadow-md flex flex-col items-center justify-center text-center animate-in zoom-in-95">
              <div className="w-20 h-20 rounded-full bg-ok/15 text-ok-ink flex items-center justify-center mb-4">
                <CheckCircle2 className="w-12 h-12" />
              </div>
              <h2 className="text-2xl font-black text-ink">Pembayaran Berhasil!</h2>
              <p className="text-xs text-muted mt-2 max-w-xs">
                Terima kasih atas pesanan Anda di {cfdState.tenantName}. Struk belanja Anda telah dicetak oleh kasir.
              </p>
              <div className="mt-6 p-4 rounded-2xl bg-canvas border border-line w-full text-xs">
                <div className="flex justify-between font-bold text-ink">
                  <span>Total Pembayaran:</span>
                  <span className="text-ok-ink font-black text-sm">{formatIDR(cfdState.totalAmount)}</span>
                </div>
                {cfdState.paymentMethod && (
                  <div className="flex justify-between text-muted mt-1">
                    <span>Metode:</span>
                    <span className="font-bold">{cfdState.paymentMethod}</span>
                  </div>
                )}
                {cfdState.cashChange !== undefined && cfdState.cashChange > 0 && (
                  <div className="flex justify-between text-ink font-bold mt-1 pt-1 border-t">
                    <span>Uang Kembalian:</span>
                    <span className="text-ok-ink">{formatIDR(cfdState.cashChange)}</span>
                  </div>
                )}
              </div>
              <div className="text-[10px] text-muted mt-4">
                Layar akan kembali otomatis dalam beberapa detik...
              </div>
            </div>
          ) : isPaying && cfdState.paymentMethod === 'QRIS' ? (
            /* STATE B: QRIS PAYMENT SCANNER */
            <div className="h-full bg-surface rounded-3xl p-6 border border-line/80 shadow-sm flex flex-col items-center justify-center text-center">
              <span className="px-3 py-1 rounded-full bg-panel text-accent-ink text-[10px] font-black uppercase tracking-wider mb-3">
                Pembayaran Non-Tunai QRIS Outlet
              </span>
              <h3 className="text-lg font-black text-ink">Scan QRIS {cfdState.outletName}</h3>
              <p className="text-xs text-muted max-w-xs mt-0.5 mb-4">
                Buka aplikasi perbankan atau e-wallet Anda (BCA, Mandiri, BRI, GoPay, OVO, Dana, ShopeePay).
              </p>

              <div className="p-4 rounded-3xl bg-surface shadow-xl border-2 border-dashed border-accent inline-block mb-3">
                {(() => {
                  let customQris = cfdState.qrisPayload || '';
                  if (!customQris && cfdState.outletId) {
                    try {
                      customQris = localStorage.getItem(`khaeflow_outlet_qris_${cfdState.outletId}`) || '';
                    } catch {
                      // Ignore storage error
                    }
                  }
                  if (customQris) {
                    return (
                      <img
                        src={customQris}
                        alt="QRIS Outlet"
                        className="w-48 h-48 object-contain mx-auto rounded-lg"
                      />
                    );
                  }
                  return (
                    <div className="w-48 h-48 flex flex-col items-center justify-center text-xs text-muted font-bold px-4">
                      <span>Menunggu Kasir Upload QRIS Outlet...</span>
                    </div>
                  );
                })()}
                <div className="text-[10px] font-extrabold text-muted mt-2 uppercase tracking-widest">
                  QRIS Resmi Outlet
                </div>
              </div>

              <div className="text-lg font-black text-ink">
                {formatIDR(cfdState.totalAmount)}
              </div>
              <div className="text-[11px] text-muted mt-1">
                Tunjukkan bukti pembayaran kepada kasir setelah berhasil.
              </div>
            </div>
          ) : isPaying ? (
            /* STATE C: CASH / CARD PAYMENT */
            <div className="h-full bg-surface rounded-3xl p-6 border border-line/80 shadow-sm flex flex-col items-center justify-center text-center">
              <div className="w-16 h-16 rounded-3xl bg-accent/20 text-brand flex items-center justify-center mb-4">
                {cfdState.paymentMethod === 'CASH' ? (
                  <Banknote className="w-8 h-8" />
                ) : (
                  <CreditCard className="w-8 h-8" />
                )}
              </div>
              <h3 className="text-xl font-black text-ink">
                {cfdState.paymentMethod === 'CASH' ? 'Pembayaran Tunai' : 'Pembayaran Kartu / EDC'}
              </h3>
              <p className="text-xs text-muted max-w-xs mt-1 mb-6">
                {cfdState.paymentMethod === 'CASH'
                  ? 'Silakan serahkan uang tunai kepada kasir.'
                  : 'Silakan tap atau masukkan kartu debit/kredit pada mesin EDC.'}
              </p>

              <div className="w-full p-4 rounded-2xl bg-canvas border border-line space-y-2 text-xs">
                <div className="flex justify-between font-bold text-ink">
                  <span>Total Tagihan:</span>
                  <span className="text-base font-black text-ink">
                    {formatIDR(cfdState.totalAmount)}
                  </span>
                </div>
                {cfdState.cashGiven !== undefined && cfdState.cashGiven > 0 && (
                  <div className="flex justify-between text-muted">
                    <span>Uang Diterima:</span>
                    <span className="font-bold">{formatIDR(cfdState.cashGiven)}</span>
                  </div>
                )}
                {cfdState.cashChange !== undefined && (
                  <div className="flex justify-between font-bold text-ok-ink pt-1 border-t">
                    <span>Uang Kembalian:</span>
                    <span className="text-sm font-black">{formatIDR(cfdState.cashChange)}</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* STATE D: BRANDING & WELCOME BANNER (IDLE / ORDER IN PROGRESS) */
            <div className="h-full bg-gradient-to-br from-panel to-[#432918] text-on-panel rounded-3xl p-8 shadow-md flex flex-col justify-between">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent/20 text-accent-ink text-[10px] font-black uppercase tracking-wider mb-4">
                  <span>{cfdState.tenantName || 'Layanan Pelanggan Resmi'}</span>
                </div>
                <h3 className="text-2xl font-black tracking-tight leading-snug">
                  Kualitas Terbaik & Pelayanan Cepat untuk Anda
                </h3>
                <p className="text-xs text-on-panel/70 mt-3 leading-relaxed">
                  Silakan periksa kembali rincian pesanan dan total pembayaran Anda pada layar ini sebelum menyelesaikan transaksi.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-white/10 backdrop-blur-xs border border-white/10 text-xs">
                <div className="font-bold text-accent-ink mb-0.5">Informasi Pelanggan:</div>
                <p className="text-[11px] text-on-panel/80 leading-relaxed">
                  Tersedia pembayaran Tunai, QRIS, maupun Transfer. Hubungi staf kasir kami jika ada catatan khusus pada pesanan Anda.
                </p>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Footer Info */}
      <footer className="px-6 py-3 bg-surface border-t border-line/80 text-center text-[10px] text-muted font-semibold flex items-center justify-between">
        <div>KHAEFLOW Customer Facing Display (CFD) • Layar Pelanggan Resmi</div>
        <div>Device ID: {deviceInfo?.id || 'cfd_live'} • Read-Only Mode</div>
      </footer>
    </div>
  );
};
