import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { repo } from '../../services/store';
import { Monitor, KeyRound, ArrowRight, AlertTriangle, CheckCircle2 } from 'lucide-react';

export const CFDPairingPage: React.FC = () => {
  const navigate = useNavigate();
  const [pairingCode, setPairingCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handlePair = (e: React.FormEvent) => {
    e.preventDefault();
    if (pairingCode.trim().length !== 6) {
      setError('Masukkan 6 digit kode pairing yang valid.');
      return;
    }

    setIsLoading(true);
    setError(null);

    setTimeout(() => {
      const res = repo.pairCFDDevice(pairingCode.trim());
      setIsLoading(false);
      if (res.success && res.token) {
        navigate(`/display/customer/${res.token}`);
      } else {
        setError(res.message);
      }
    }, 400);
  };

  return (
    <div className="min-h-screen bg-panel text-on-panel flex flex-col justify-between p-6 select-none">
      <header className="flex items-center gap-2.5">
        <div className="w-11 h-11 rounded-2xl bg-surface flex items-center justify-center p-1.5 shadow-md overflow-hidden">
          <img
            src="/khaeflow-mark.png"
            alt="Logo Resmi KHAEFLOW"
            className="w-full h-full object-contain"
          />
        </div>
        <span className="font-black text-xl tracking-wider text-on-panel">KHAEFLOW CFD</span>
      </header>

      <main className="max-w-md w-full mx-auto my-auto text-center">
        <div className="w-16 h-16 rounded-3xl bg-canvas/10 border border-line/20 flex items-center justify-center text-accent-ink mx-auto mb-4">
          <Monitor className="w-8 h-8" />
        </div>

        <h1 className="text-2xl font-black mb-2 text-white">Hubungkan Layar Pelanggan</h1>
        <p className="text-xs text-muted max-w-xs mx-auto leading-relaxed mb-6">
          Masukkan 6 digit kode pairing yang tertera pada menu Pengaturan POS / CFD kasir.
        </p>

        {error && (
          <div className="mb-4 p-3 rounded-2xl bg-red-900/40 border border-red-700/50 text-red-200 text-xs flex items-center gap-2 text-left">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handlePair} className="space-y-4">
          <div>
            <input
              type="text"
              maxLength={6}
              value={pairingCode}
              onChange={(e) => setPairingCode(e.target.value.replace(/\D/g, ''))}
              placeholder="Contoh: 742195"
              className="w-full text-center tracking-[0.4em] font-mono font-black text-3xl py-4 rounded-2xl bg-white/10 border-2 border-accent/50 text-white placeholder-gray-500 focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/20 transition"
              autoFocus
            />
          </div>

          <button
            type="submit"
            disabled={isLoading || pairingCode.length < 6}
            className="w-full py-3.5 rounded-2xl bg-accent text-ink font-black text-sm hover:bg-accent active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#D6A35D]/10"
          >
            <span>{isLoading ? 'Menghubungkan...' : 'Pasangkan Layar CFD'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-8 p-4 rounded-2xl bg-white/5 border border-white/10 text-[11px] text-muted text-left">
          💡 <strong>Petunjuk untuk Kasir:</strong>
          <br />
          Buka akun Owner/Admin atau Kasir &gt; Pilih tombol <strong>"Layar Pelanggan (CFD)"</strong> &gt; Buat Token / Lihat Kode Pairing.
        </div>
      </main>

      <footer className="text-center text-[11px] text-muted">
        KHAEFLOW SaaS • Dedicated Customer Facing Display Bridge
      </footer>
    </div>
  );
};
