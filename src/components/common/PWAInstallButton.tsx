import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { usePWAInstall } from '../../hooks/usePWA';
import {
  Download,
  CheckCircle2,
  Smartphone,
  Monitor,
  ExternalLink,
  ShieldCheck,
  WifiOff,
  Sparkles,
  X
} from 'lucide-react';

/**
 * Custom crisp Android Robot + APK Icon SVG
 */
export const AndroidApkIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    {/* Android Head & Antennas */}
    <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85-.29-.15-.65-.06-.83.22l-1.88 3.24a11.463 11.463 0 00-8.94 0L5.65 5.67c-.19-.28-.54-.37-.83-.22-.3.16-.42.54-.26.85L6.4 9.48C3.3 11.25 1.28 14.44 1 18h22c-.28-3.56-2.3-6.75-5.4-8.52zM7 15.25a1.25 1.25 0 110-2.5 1.25 1.25 0 010 2.5zm10 0a1.25 1.25 0 110-2.5 1.25 1.25 0 010 2.5z" />
  </svg>
);

export interface PWAInstallButtonProps {
  variant?: 'header' | 'menu-item';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [activeGuideTab, setActiveGuideTab] = useState<'ANDROID' | 'IOS' | 'DESKTOP'>(
    isIOS ? 'IOS' : 'ANDROID'
  );
  const [installTriggeredMsg, setInstallTriggeredMsg] = useState<string | null>(null);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/';

  useEffect(() => {
    if (!showInstallModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowInstallModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showInstallModal]);

  const handleInstallClick = async () => {
    setInstallTriggeredMsg(null);
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setShowInstallModal(false);
        return;
      }
    }
    setShowInstallModal(true);
  };

  const handleDirectPromptInsideModal = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setShowInstallModal(false);
      }
    } else {
      setInstallTriggeredMsg(
        isInIframe
          ? 'Anda sedang membuka di dalam jendela pratinjau (iframe). Klik tombol "Buka di Tab Penuh" di sebelah kanan lalu ketuk Install APK pada Chrome.'
          : 'Gunakan menu pojok kanan atas browser (⋮) lalu pilih "Instal aplikasi" atau "Tambahkan ke Layar Utama" untuk memasang APK KHAEFLOW.'
      );
    }
  };

  return (
    <>
      {variant === 'menu-item' ? (
        <button
          type="button"
          onClick={isInstalled ? () => setShowInstallModal(true) : handleInstallClick}
          className={`w-full flex items-center justify-between p-3 rounded-2xl transition min-h-[44px] cursor-pointer ${
            isInstalled
              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200'
              : 'bg-gradient-to-r from-panel to-panel-2 text-on-panel border border-accent/50 hover:border-accent shadow-xs'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            {isInstalled ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AndroidApkIcon className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span className="truncate font-extrabold text-xs">
              {isInstalled ? 'Aplikasi KHAEFLOW Terpasang' : 'Download / Install APK & PWA'}
            </span>
          </div>
          <span
            className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase shrink-0 ${
              isInstalled
                ? 'bg-emerald-200/70 text-emerald-900'
                : 'bg-accent text-ink'
            }`}
          >
            {isInstalled ? 'Aktif' : 'Install'}
          </span>
        </button>
      ) : isInstalled ? (
        <button
          type="button"
          onClick={() => setShowInstallModal(true)}
          className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 min-h-[36px] sm:min-h-[40px] rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] sm:text-xs font-extrabold hover:bg-emerald-100 active:scale-[0.98] transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          title="Aplikasi KHAEFLOW sudah terpasang di perangkat ini"
        >
          <img
            src="/khaeflow-mark.png"
            alt="Logo Resmi KHAEFLOW"
            className="hidden sm:block w-5 h-5 rounded-md bg-surface object-contain p-0.5 shrink-0"
          />
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span className="hidden sm:inline">APK Terpasang</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          className="group flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-1.5 sm:py-2 min-h-[36px] sm:min-h-[40px] rounded-xl bg-gradient-to-r from-panel to-panel-2 text-on-panel border border-accent/50 hover:border-accent shadow-sm hover:shadow-md active:scale-[0.98] transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          title="Download & Install Aplikasi APK KHAEFLOW (Android / iOS / PC)"
        >
          {/* Mini App Logo + Android APK Icon */}
          <div className="hidden sm:flex relative items-center justify-center w-6 h-6 rounded-md bg-surface border border-accent/50 overflow-hidden shrink-0 p-0.5">
            <img
              src="/khaeflow-mark.png"
              alt="KHAEFLOW APK"
              className="w-full h-full object-contain"
            />
          </div>
          <AndroidApkIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0 transition-transform duration-150 group-hover:scale-110" />
          <span className="font-extrabold text-[11px] sm:text-xs tracking-tight text-on-panel sm:hidden">
            APK
          </span>
          <span className="hidden sm:inline font-extrabold text-xs tracking-tight text-on-panel">
            Install APK
          </span>
          <span className="hidden lg:inline-block px-1.5 py-0.5 rounded bg-accent text-ink font-black text-[9px] uppercase leading-none">
            Android / PWA
          </span>
        </button>
      )}

      {/* Modal Pusat Instalasi APK & PWA KHAEFLOW (Portaled to document.body to escape header backdrop-filter containing block) */}
      {showInstallModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-panel-2/70 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
            <div
              className="fixed inset-0"
              onClick={() => setShowInstallModal(false)}
              aria-hidden="true"
            />

            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-install-title"
              className="relative my-auto w-full max-w-lg max-h-[92dvh] flex flex-col rounded-2xl sm:rounded-3xl bg-surface shadow-2xl border border-accent/40 text-left text-ink z-10 overflow-hidden animate-in zoom-in-95 duration-150"
            >
              {/* Top Brand Accent Bar */}
              <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-emerald-600 shrink-0" />

            {/* Modal Header with Official KHAEFLOW APK Logo */}
            <div className="px-5 sm:px-6 py-4 border-b border-line flex items-center justify-between gap-3 bg-canvas/60 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-surface p-1.5 shadow-md border border-accent/50 shrink-0">
                  <img
                    src="/khaeflow-mark.png"
                    alt="Logo Resmi APK KHAEFLOW"
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow ring-2 ring-white">
                    <AndroidApkIcon className="w-3 h-3" />
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-emerald-700">
                    <span className="uppercase tracking-wider font-extrabold">Official WebAPK & PWA</span>
                    <span className="text-gray-300" aria-hidden="true">·</span>
                    <span className="text-muted tabular-nums">v2.4 · 1.8 MB</span>
                  </div>
                  <h3 id="pwa-install-title" className="text-base sm:text-lg font-black text-ink mt-0.5 truncate">
                    Install Aplikasi KHAEFLOW POS
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="w-9 h-9 rounded-xl text-muted hover:text-ink hover:bg-subtle flex items-center justify-center cursor-pointer transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label="Tutup panduan instalasi"
                title="Tutup (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 space-y-4 text-xs flex-1 overflow-y-auto">
              {/* App Identity Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-panel to-panel-2 text-on-panel flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-md">
                <div className="flex items-center gap-3.5">
                  <div className="w-16 h-16 rounded-2xl bg-surface p-1.5 border-2 border-accent shadow-lg flex items-center justify-center shrink-0">
                    <img
                      src="/khaeflow-logo-full.png"
                      alt="KHAEFLOW App Icon"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-black text-sm text-white">KHAEFLOW.apk</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 font-extrabold text-[9px]">
                        VERIFIED
                      </span>
                    </div>
                    <p className="text-[11px] text-on-panel/80 mt-0.5">
                      Aplikasi Kasir POS Multi-Bisnis • Offline-First & Cetak Struk
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] text-accent-ink font-bold">
                      <span className="inline-flex items-center gap-1">
                        <WifiOff className="w-3 h-3" /> Jalan Tanpa Internet
                      </span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" /> Tanpa Play Store
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:items-end gap-2 w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={handleDirectPromptInsideModal}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-ink font-black text-xs flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isInstallable ? 'Install APK Sekarang' : 'Pasang ke Perangkat'}</span>
                  </button>
                  {isInIframe && (
                    <a
                      href={currentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full sm:w-auto px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-on-panel font-bold text-[11px] flex items-center justify-center gap-1 transition"
                    >
                      <ExternalLink className="w-3 h-3 text-accent-ink" />
                      <span>Buka di Tab Penuh</span>
                    </a>
                  )}
                </div>
              </div>

              {installTriggeredMsg && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold leading-relaxed">
                  {installTriggeredMsg}
                </div>
              )}

              {/* Platform Selector Tabs */}
              <div>
                <div className="text-[11px] font-extrabold text-muted uppercase tracking-wider mb-2">
                  Pilih Perangkat Anda untuk Panduan Cepat:
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveGuideTab('ANDROID')}
                    className={`py-2.5 px-2 sm:px-3 min-h-[42px] rounded-xl border font-extrabold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      activeGuideTab === 'ANDROID'
                        ? 'bg-panel text-on-panel border-strong shadow-xs'
                        : 'bg-canvas text-ink border-line hover:border-accent'
                    }`}
                  >
                    <AndroidApkIcon className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="sm:hidden">Android</span>
                    <span className="hidden sm:inline">Android APK</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveGuideTab('IOS')}
                    className={`py-2.5 px-2 sm:px-3 min-h-[42px] rounded-xl border font-extrabold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      activeGuideTab === 'IOS'
                        ? 'bg-panel text-on-panel border-strong shadow-xs'
                        : 'bg-canvas text-ink border-line hover:border-accent'
                    }`}
                  >
                    <Smartphone className="w-4 h-4 text-accent-ink shrink-0" />
                    <span className="sm:hidden">iOS</span>
                    <span className="hidden sm:inline">iPhone / iPad</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveGuideTab('DESKTOP')}
                    className={`py-2.5 px-2 sm:px-3 min-h-[42px] rounded-xl border font-extrabold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      activeGuideTab === 'DESKTOP'
                        ? 'bg-panel text-on-panel border-strong shadow-xs'
                        : 'bg-canvas text-ink border-line hover:border-accent'
                    }`}
                  >
                    <Monitor className="w-4 h-4 text-accent-ink shrink-0" />
                    <span className="sm:hidden">PC / Mac</span>
                    <span className="hidden sm:inline">PC / Laptop</span>
                  </button>
                </div>
              </div>

              {/* Tab Content */}
              {activeGuideTab === 'ANDROID' && (
                <div className="p-4 rounded-2xl bg-canvas border border-line space-y-2.5">
                  <div className="flex items-center gap-2 font-black text-ink">
                    <AndroidApkIcon className="w-4 h-4 text-emerald-600" />
                    <span>Cara Install APK KHAEFLOW di HP / Tablet Android:</span>
                  </div>
                  <ol className="list-decimal pl-4 space-y-1.5 text-ink leading-relaxed">
                    <li>
                      Buka website ini langsung di aplikasi <strong>Google Chrome Android</strong> (jika sedang di dalam preview, ketuk tombol <strong>Buka di Tab Penuh</strong> di atas).
                    </li>
                    <li>
                      Ketuk tombol hijau <strong>Install APK Sekarang</strong> di atas, atau ketuk ikon titik tiga <strong>(⋮)</strong> di pojok kanan atas Chrome.
                    </li>
                    <li>
                      Pilih menu <strong>&ldquo;Instal aplikasi&rdquo; (Install App)</strong> atau <strong>&ldquo;Tambahkan ke Layar Utama&rdquo;</strong>.
                    </li>
                    <li>
                      Selesai! Ikon resmi <strong>KHAEFLOW</strong> akan muncul di daftar aplikasi HP Android Anda layaknya APK asli.
                    </li>
                  </ol>
                </div>
              )}

              {activeGuideTab === 'IOS' && (
                <div className="p-4 rounded-2xl bg-canvas border border-line space-y-2.5">
                  <div className="flex items-center gap-2 font-black text-ink">
                    <Smartphone className="w-4 h-4 text-brand" />
                    <span>Cara Pasang KHAEFLOW di iPhone / iPad (iOS):</span>
                  </div>
                  <ol className="list-decimal pl-4 space-y-1.5 text-ink leading-relaxed">
                    <li>Buka halaman KHAEFLOW menggunakan browser <strong>Safari</strong> di iPhone atau iPad.</li>
                    <li>
                      Ketuk tombol <strong>Bagikan (Share)</strong> di bar navigasi bawah Safari.
                    </li>
                    <li>
                      Gulir ke bawah dan pilih <strong>&ldquo;Tambahkan ke Layar Utama&rdquo; (Add to Home Screen)</strong>.
                    </li>
                    <li>
                      Ketuk <strong>Tambah (Add)</strong> di pojok kanan atas. Aplikasi siap dijalankan layar penuh dengan logo KHAEFLOW.
                    </li>
                  </ol>
                </div>
              )}

              {activeGuideTab === 'DESKTOP' && (
                <div className="p-4 rounded-2xl bg-canvas border border-line space-y-2.5">
                  <div className="flex items-center gap-2 font-black text-ink">
                    <Monitor className="w-4 h-4 text-brand" />
                    <span>Cara Pasang Aplikasi Kasir di Windows / Mac:</span>
                  </div>
                  <ol className="list-decimal pl-4 space-y-1.5 text-ink leading-relaxed">
                    <li>Buka di Google Chrome atau Microsoft Edge pada komputer/laptop kasir.</li>
                    <li>
                      Klik tombol <strong>Install APK Sekarang</strong> di atas, atau klik ikon <strong>Install KHAEFLOW</strong> (ikon monitor dengan panah unduh) di sisi kanan kolom alamat URL browser.
                    </li>
                    <li>
                      Klik <strong>Instal</strong>. Aplikasi KHAEFLOW akan membuat shortcut di Desktop & Start Menu serta berjalan mandiri tanpa tab browser.
                    </li>
                  </ol>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-line">
                <div className="flex items-center gap-1.5 text-[11px] text-muted font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-accent-ink shrink-0" />
                  <span>Mendukung sinkronisasi Offline-First IndexedDB otomatis</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInstallModal(false)}
                  className="w-full sm:w-auto px-5 py-2.5 min-h-[40px] rounded-xl bg-panel text-on-panel font-extrabold text-xs hover:bg-panel-2 active:scale-[0.98] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
          </div>,
          document.body
        )}
    </>
  );
};
