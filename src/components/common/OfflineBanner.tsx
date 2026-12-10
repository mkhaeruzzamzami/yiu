import React from 'react';
import { useOnlineStatus } from '../../hooks/usePWA';
import { WifiOff, Database, Check } from 'lucide-react';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="bg-danger text-white px-3 sm:px-4 py-2 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1.5 sm:gap-4 shadow-md transition-all animate-in slide-in-from-top sticky top-0 z-50">
      <div className="flex items-center gap-2 font-medium">
        <WifiOff className="w-4 h-4 animate-pulse shrink-0" />
        <span className="leading-tight">Mode Offline Aktif — Transaksi POS tetap berjalan & tersimpan di IndexedDB.</span>
      </div>
      <div className="flex items-center gap-1.5 bg-black/20 px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 self-end sm:self-auto">
        <Database className="w-3 h-3" />
        <span>Outbox Siap Auto-Sync</span>
      </div>
    </div>
  );
};
