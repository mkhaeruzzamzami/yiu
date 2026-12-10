import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Copy, CheckCircle2, ShieldAlert } from 'lucide-react';
import { capturePosError } from '../../utils/monitoring';

interface PosErrorBoundaryProps {
  children: ReactNode;
}

interface PosErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  eventId: string | null;
  copied: boolean;
}

/**
 * Production Error Boundary for KHAEFLOW Cashier POS terminals.
 * Captures rendering crashes, automatically dispatches real-time error logs to developers
 * via Sentry + backend telemetry relay, and provides non-destructive recovery for baristas/cashiers.
 */
export class PosErrorBoundary extends Component<PosErrorBoundaryProps, PosErrorBoundaryState> {
  public state: PosErrorBoundaryState = {
    hasError: false,
    error: null,
    eventId: null,
    copied: false
  };

  public static getDerivedStateFromError(error: Error): Partial<PosErrorBoundaryState> {
    return {
      hasError: true,
      error
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    const eventId = capturePosError(error, {
      category: 'react_error_boundary',
      severity: 'fatal',
      componentStack: errorInfo.componentStack || undefined
    });
    this.setState({ eventId });
  }

  private handleResetBoundary = (): void => {
    this.setState({
      hasError: false,
      error: null,
      eventId: null,
      copied: false
    });
  };

  private handleReloadApp = (): void => {
    window.location.reload();
  };

  private handleCopyDiagnostics = (): void => {
    const diagnosticText = JSON.stringify(
      {
        referenceId: this.state.eventId || 'N/A',
        error: this.state.error?.message || 'Unknown UI crash',
        path: typeof window !== 'undefined' ? window.location.pathname : '/',
        timestamp: new Date().toISOString(),
        online: typeof navigator !== 'undefined' ? navigator.onLine : true
      },
      null,
      2
    );

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(diagnosticText).then(() => {
        this.setState({ copied: true });
        setTimeout(() => this.setState({ copied: false }), 2500);
      });
    }
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-stone-950 text-stone-100 flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-stone-900 border border-amber-500/30 rounded-2xl p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <span className="text-xs font-mono uppercase tracking-wider text-amber-400">
                KHAEFLOW POS • Real-Time Error Guard
              </span>
              <h1 className="text-xl font-bold text-white">
                Terjadi Kendala Tampilan pada Perangkat Kasir
              </h1>
            </div>
          </div>

          <p className="text-sm text-stone-300 leading-relaxed mb-4">
            Sistem mendeteksi gangguan tak terduga pada antarmuka ini. Laporan diagnostik telah dikirim
            secara otomatis ke tim pengembang untuk segera ditindaklanjuti.
          </p>

          <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-3.5 mb-5 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-200 leading-relaxed">
              <strong className="text-emerald-300 block mb-0.5">
                Data Transaksi Offline Anda Tetap Aman
              </strong>
              Seluruh antrean transaksi kasir di penyimpanan lokal (IndexedDB) tidak hilang dan akan
              otomatis tersinkronisasi kembali setelah layar dimuat ulang.
            </div>
          </div>

          <div className="bg-stone-950 border border-stone-800 rounded-xl p-3.5 mb-6 font-mono text-xs">
            <div className="flex items-center justify-between text-stone-400 mb-1">
              <span>Kode Referensi Insiden:</span>
              <span className="text-amber-400 font-semibold">
                {this.state.eventId || 'MENGIRIM_LOG...'}
              </span>
            </div>
            <div className="text-stone-500 truncate">
              Detail: {this.state.error?.message || 'Unhandled rendering exception'}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={this.handleReloadApp}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold text-sm transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Muat Ulang Kasir
            </button>

            <button
              type="button"
              onClick={this.handleResetBoundary}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 font-medium text-sm transition-colors cursor-pointer"
            >
              Coba Lagi
            </button>

            <button
              type="button"
              onClick={this.handleCopyDiagnostics}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-stone-700 hover:bg-stone-800 text-stone-300 text-sm transition-colors cursor-pointer"
              title="Salin kode diagnostik untuk tim teknis"
            >
              {this.state.copied ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span className="text-emerald-400">Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Salin Log</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
