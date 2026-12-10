import React, { useState, useRef, useEffect } from 'react';
import {
  Download,
  FileText,
  FileSpreadsheet,
  Table,
  FileCode,
  Check,
  ChevronDown,
  Lock,
  Crown
} from 'lucide-react';
import { repo } from '../../services/store';
import {
  exportToPDF,
  exportToExcel,
  exportToCSV,
  exportToJSON,
  type ExportDocumentOptions
} from '../../utils/exportDocuments';

interface ExportMenuProps {
  label?: string;
  options: ExportDocumentOptions | (() => ExportDocumentOptions);
  compact?: boolean;
  className?: string;
}

export const ExportMenu: React.FC<ExportMenuProps> = ({
  label = 'Download Laporan',
  options,
  compact = false,
  className = ''
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [lastExported, setLastExported] = useState<string | null>(null);
  const [upgradeHint, setUpgradeHint] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const currentUser = repo.getCurrentUser();
  const currentTenant = repo.getCurrentTenant();
  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';
  const currentTier = isSuperAdmin
    ? 'ENTERPRISE'
    : currentTenant?.subscription?.tier || 'FREE_TRIAL';

  // Tier-based Export Permissions:
  // - FREE_TRIAL (Paket Free Rp 0): Locked (Upgrade to Starter Trial 7 Days / Paid)
  // - STARTER (Rp 129.000/bln or 7-day Trial): PDF + CSV unlocked
  // - BUSINESS (Rp 249.000/bln): PDF + EXCEL (.XLS) + CSV unlocked
  // - ENTERPRISE (Rp 479.000/bln): PDF + EXCEL (.XLS) + CSV + JSON Backup unlocked
  const canExportPDF = isSuperAdmin || currentTier === 'STARTER' || currentTier === 'BUSINESS' || currentTier === 'ENTERPRISE';
  const canExportCSV = isSuperAdmin || currentTier === 'STARTER' || currentTier === 'BUSINESS' || currentTier === 'ENTERPRISE';
  const canExportExcel = isSuperAdmin || currentTier === 'BUSINESS' || currentTier === 'ENTERPRISE';
  const canExportJSON = isSuperAdmin || currentTier === 'ENTERPRISE';

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setUpgradeHint(null);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const resolveOptions = (): ExportDocumentOptions => {
    return typeof options === 'function' ? options() : options;
  };

  const handleExport = (format: 'PDF' | 'EXCEL' | 'CSV' | 'JSON') => {
    if (format === 'PDF' && !canExportPDF) {
      setUpgradeHint('Export PDF tersedia mulai paket Starter Bisnis (Tersedia Free Trial 1 Minggu).');
      return;
    }
    if (format === 'CSV' && !canExportCSV) {
      setUpgradeHint('Export CSV tersedia mulai paket Starter Bisnis (Tersedia Free Trial 1 Minggu).');
      return;
    }
    if (format === 'EXCEL' && !canExportExcel) {
      setUpgradeHint('Export Microsoft Excel (.XLS) tersedia pada paket Business Multi-Outlet & Enterprise.');
      return;
    }
    if (format === 'JSON' && !canExportJSON) {
      setUpgradeHint('Export Data Backup & Audit (.JSON) khusus untuk paket Enterprise Franchise.');
      return;
    }

    const resolved = resolveOptions();
    if (format === 'PDF') {
      exportToPDF(resolved);
    } else if (format === 'EXCEL') {
      exportToExcel(resolved);
    } else if (format === 'CSV') {
      exportToCSV(resolved);
    } else if (format === 'JSON') {
      exportToJSON(resolved);
    }

    setLastExported(format);
    setUpgradeHint(null);
    setIsOpen(false);
    setTimeout(() => setLastExported(null), 2500);
  };

  return (
    <div ref={containerRef} className={`relative inline-block text-left ${className}`}>
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          setUpgradeHint(null);
        }}
        className={`inline-flex items-center justify-center gap-2 rounded-2xl border border-accent/50 bg-canvas hover:bg-subtle active:scale-[0.98] text-ink font-bold transition-all duration-150 shadow-2xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 ${
          compact ? 'px-3 py-1.5 text-xs min-h-[38px]' : 'px-3.5 py-2 text-xs min-h-[42px]'
        }`}
      >
        {lastExported ? (
          <>
            <Check className="w-4 h-4 text-ok-ink shrink-0" />
            <span className="text-ok-ink">{lastExported} Terunduh!</span>
          </>
        ) : (
          <>
            <Download className="w-3.5 h-3.5 text-brand shrink-0" />
            <span className="whitespace-nowrap">{label}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-brand transition-transform ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          </>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-72 rounded-2xl bg-surface shadow-xl border border-line/90 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          <div className="px-3.5 py-2.5 bg-panel text-on-panel border-b border-line flex items-center justify-between">
            <div>
              <div className="text-[11px] font-black uppercase tracking-wider text-accent-ink">
                Pilih Format Dokumen
              </div>
              <div className="text-[10px] text-gray-300 mt-0.5">
                Paket Aktif: <strong>{currentTier === 'FREE_TRIAL' ? 'FREE' : currentTier}</strong>
              </div>
            </div>
            {currentTier === 'BUSINESS' || currentTier === 'ENTERPRISE' ? (
              <Crown className="w-4 h-4 text-accent-ink shrink-0" />
            ) : null}
          </div>

          {upgradeHint && (
            <div className="px-3.5 py-2.5 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 font-semibold leading-snug">
              🔒 {upgradeHint} Buka menu <strong>Paket SaaS</strong> untuk mengaktifkan.
            </div>
          )}

          <div className="p-1.5 space-y-1">
            {/* 1. PDF */}
            <button
              type="button"
              onClick={() => handleExport('PDF')}
              className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl text-left transition cursor-pointer group ${
                canExportPDF ? 'hover:bg-canvas' : 'opacity-70 bg-subtle/70 hover:bg-amber-50/50'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-red-50 text-red-700 border border-red-200 flex items-center justify-center shrink-0 group-hover:bg-red-600 group-hover:text-white transition">
                <FileText className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-extrabold text-ink flex items-center justify-between gap-1.5">
                  <span>Dokumen PDF Resmi</span>
                  {canExportPDF ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-red-100 text-red-800">
                      .PDF
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                      <Lock className="w-2.5 h-2.5" /> Starter+
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-muted leading-snug mt-0.5">
                  Laporan siap cetak A4 dengan kop & ringkasan KPI
                </div>
              </div>
            </button>

            {/* 2. EXCEL */}
            <button
              type="button"
              onClick={() => handleExport('EXCEL')}
              className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl text-left transition cursor-pointer group ${
                canExportExcel ? 'hover:bg-canvas' : 'opacity-70 bg-subtle/70 hover:bg-amber-50/50'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0 group-hover:bg-emerald-600 group-hover:text-white transition">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-extrabold text-ink flex items-center justify-between gap-1.5">
                  <span>Microsoft Excel</span>
                  {canExportExcel ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      .XLS
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-panel text-accent-ink">
                      <Crown className="w-2.5 h-2.5" /> Business+
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-muted leading-snug mt-0.5">
                  Tabel rapi berwarna untuk pembukuan & rumus Excel
                </div>
              </div>
            </button>

            {/* 3. CSV */}
            <button
              type="button"
              onClick={() => handleExport('CSV')}
              className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl text-left transition cursor-pointer group ${
                canExportCSV ? 'hover:bg-canvas' : 'opacity-70 bg-subtle/70 hover:bg-amber-50/50'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center shrink-0 group-hover:bg-blue-600 group-hover:text-white transition">
                <Table className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-extrabold text-ink flex items-center justify-between gap-1.5">
                  <span>Spreadsheet CSV</span>
                  {canExportCSV ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                      .CSV
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                      <Lock className="w-2.5 h-2.5" /> Starter+
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-muted leading-snug mt-0.5">
                  Kompatibel Google Sheets, Accurate & Jurnal.id
                </div>
              </div>
            </button>

            {/* 4. JSON */}
            <button
              type="button"
              onClick={() => handleExport('JSON')}
              className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl text-left transition cursor-pointer group ${
                canExportJSON ? 'hover:bg-canvas' : 'opacity-70 bg-subtle/70 hover:bg-amber-50/50'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 flex items-center justify-center shrink-0 group-hover:bg-amber-600 group-hover:text-white transition">
                <FileCode className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-extrabold text-ink flex items-center justify-between gap-1.5">
                  <span>Data Backup & Audit</span>
                  {canExportJSON ? (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                      .JSON
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-gray-900 text-amber-300">
                      <Lock className="w-2.5 h-2.5" /> Enterprise
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-muted leading-snug mt-0.5">
                  Cadangan struktur data mentah untuk arsip IT
                </div>
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
