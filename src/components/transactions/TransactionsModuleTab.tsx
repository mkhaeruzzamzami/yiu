import React, { useState } from 'react';
import { ReceiptText, Truck, CreditCard, ShieldCheck } from 'lucide-react';
import { repo } from '../../services/store';
import { SalesHistoryView } from './SalesHistoryView';
import { PurchaseHistoryView } from './PurchaseHistoryView';
import { PaymentHistoryView, AuditTrailView } from './PaymentAndAuditViews';
import type { Order } from '../../types';

interface TransactionsModuleTabProps {
  onReprintOrder: (order: Order) => void;
}

type SubModule = 'sales' | 'purchases' | 'payments' | 'audit';

export const TransactionsModuleTab: React.FC<TransactionsModuleTabProps> = ({ onReprintOrder }) => {
  const currentUser = repo.getCurrentUser();
  const currentTenant = repo.getCurrentTenant();
  const currentOutlet = repo.getCurrentOutlet();
  const outlets = repo.getOutlets();
  const ingredients = repo.getIngredients();

  const [activeSub, setActiveSub] = useState<SubModule>('sales');

  if (!currentUser || !currentTenant) return null;

  const isOwner = currentUser.role === 'OWNER';
  const isOwnerOrAdmin = currentUser.role === 'OWNER' || currentUser.role === 'ADMIN';

  const handleSyncAfterMutation = () => {
    repo.syncWithCloud({ minIntervalMs: 0 }).catch((err) => {
      console.warn('[TransactionsModuleTab sync warn]', err);
    });
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Module Header & Clean Segmented Navigation */}
      <div className="bg-surface border border-line rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-ink tracking-tight">
            Riwayat & Kontrol Transaksi
          </h2>
          <p className="text-xs text-brand mt-0.5">
            {isOwner
              ? 'Kelola penjualan POS, pengadaan bahan baku, koreksi transaksi, dan log audit.'
              : isOwnerOrAdmin
              ? 'Pantau penjualan POS, catat pengadaan bahan baku, dan kelola penerimaan barang.'
              : 'Pantau riwayat penjualan outlet dan cetak ulang struk pelanggan.'}
          </p>
        </div>

        {/* Segmented Sub-Module Bar */}
        <div
          className="flex flex-wrap items-center gap-1.5 p-1 bg-canvas rounded-xl border border-line"
          role="tablist"
          aria-label="Sub-modul Riwayat Transaksi"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSub === 'sales'}
            onClick={() => setActiveSub('sales')}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer min-h-[40px] ${
              activeSub === 'sales'
                ? 'bg-panel text-on-panel shadow-xs'
                : 'text-brand hover:bg-surface hover:text-ink'
            }`}
          >
            <ReceiptText className="w-3.5 h-3.5 shrink-0" />
            <span>Riwayat Penjualan</span>
          </button>

          {isOwnerOrAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSub === 'purchases'}
              onClick={() => setActiveSub('purchases')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer min-h-[40px] ${
                activeSub === 'purchases'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-brand hover:bg-surface hover:text-ink'
              }`}
            >
              <Truck className="w-3.5 h-3.5 shrink-0" />
              <span>Pembelian Bahan Baku</span>
            </button>
          )}

          {isOwnerOrAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSub === 'payments'}
              onClick={() => setActiveSub('payments')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer min-h-[40px] ${
                activeSub === 'payments'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-brand hover:bg-surface hover:text-ink'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5 shrink-0" />
              <span>Riwayat Pembayaran</span>
            </button>
          )}

          {isOwner && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSub === 'audit'}
              onClick={() => setActiveSub('audit')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer min-h-[40px] ${
                activeSub === 'audit'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-brand hover:bg-surface hover:text-ink'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Audit Trail</span>
            </button>
          )}
        </div>
      </div>

      {/* Active Sub-Module Content */}
      {activeSub === 'sales' && (
        <SalesHistoryView
          outlets={outlets}
          currentOutletId={currentOutlet?.id}
          userRole={currentUser.role}
          tenantName={currentTenant.name}
          currentUserName={currentUser.name}
          onReprintOrder={onReprintOrder}
          onSyncAfterMutation={handleSyncAfterMutation}
        />
      )}

      {activeSub === 'purchases' && isOwnerOrAdmin && (
        <PurchaseHistoryView
          outlets={outlets}
          currentOutletId={currentOutlet?.id}
          ingredients={ingredients}
          userRole={currentUser.role}
          tenantName={currentTenant.name}
          currentUserName={currentUser.name}
          onSyncAfterMutation={handleSyncAfterMutation}
        />
      )}

      {activeSub === 'payments' && isOwnerOrAdmin && <PaymentHistoryView outlets={outlets} />}

      {activeSub === 'audit' && isOwner && <AuditTrailView outlets={outlets} />}
    </div>
  );
};
