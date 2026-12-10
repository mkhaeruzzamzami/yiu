import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Printer,
  FileDown,
  Eye,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Filter,
  Loader2,
  Receipt,
  AlertTriangle,
  CloudUpload
} from 'lucide-react';
import { Button } from '../common';
import { repo } from '../../services/store';
import {
  transactionsApi,
  type PaginationMeta,
  type SalesListSummary
} from '../../services/transactionsApi';
import { formatDateTime, formatIDR } from '../../utils/formatters';
import { SaleStatusLabel, downloadSaleReceiptPDF } from './statusHelpers';
import { SaleDetailModal } from './SaleDetailModal';
import type { Order, Outlet, SaleTransactionStatus, UserRole } from '../../types';

interface SalesHistoryViewProps {
  outlets: Outlet[];
  currentOutletId?: string;
  userRole: UserRole;
  tenantName?: string;
  currentUserName?: string;
  onReprintOrder: (order: Order) => void;
  onSyncAfterMutation?: () => void;
}

export const SalesHistoryView: React.FC<SalesHistoryViewProps> = ({
  outlets,
  currentOutletId,
  userRole,
  tenantName,
  currentUserName,
  onReprintOrder,
  onSyncAfterMutation
}) => {
  const [sales, setSales] = useState<Order[]>([]);
  const [summary, setSummary] = useState<SalesListSummary>({
    totalTransactions: 0,
    activeTransactions: 0,
    voidedTransactions: 0,
    netRevenue: 0,
    totalRefunded: 0
  });
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    totalCount: 0,
    totalPages: 1
  });
  const [cashiers, setCashiers] = useState<{ id: string; name: string }[]>([]);

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [outletId, setOutletId] = useState<string>(userRole === 'KARYAWAN' ? currentOutletId || 'ALL' : 'ALL');
  const [cashierId, setCashierId] = useState<string>('ALL');
  const [paymentMethod, setPaymentMethod] = useState<string>('ALL');
  const [status, setStatus] = useState<SaleTransactionStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [syncState, setSyncState] = useState(() => ({
    pendingCount: repo.getUnsyncedOutboxCount(),
    syncInfo: repo.getSyncStatus()
  }));
  const [manualSyncing, setManualSyncing] = useState(false);

  useEffect(() => {
    const unsub = repo.subscribe(() => {
      setSyncState({
        pendingCount: repo.getUnsyncedOutboxCount(),
        syncInfo: repo.getSyncStatus()
      });
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchSales = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (repo.getUnsyncedOutboxCount() > 0) {
        await repo.syncOutbox().catch(() => {});
      }
      const res = await transactionsApi.getSales({
        search: debouncedSearch,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        outletId,
        cashierId,
        paymentMethod,
        status,
        page,
        limit: 20
      });
      setSales(res.sales);
      setSummary(res.summary);
      setPagination(res.pagination);
      setCashiers(res.cashiers);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat riwayat penjualan.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, startDate, endDate, outletId, cashierId, paymentMethod, status, page]);

  useEffect(() => {
    fetchSales();
  }, [fetchSales]);

  const handleManualSync = async () => {
    setManualSyncing(true);
    try {
      await repo.syncOutbox();
      await fetchSales();
    } finally {
      setManualSyncing(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setStartDate('');
    setEndDate('');
    setOutletId(userRole === 'KARYAWAN' ? currentOutletId || 'ALL' : 'ALL');
    setCashierId('ALL');
    setPaymentMethod('ALL');
    setStatus('ALL');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted truncate">Omzet Bersih</div>
          <div className="text-base sm:text-lg lg:text-xl font-black text-ink font-mono tabular-nums mt-1 leading-tight break-words">
            {formatIDR(summary.netRevenue)}
          </div>
          <div className="text-[11px] text-muted mt-0.5 truncate">Setelah Void & Refund</div>
        </div>
        <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted truncate">Transaksi Aktif</div>
          <div className="text-base sm:text-lg lg:text-xl font-black text-ok-ink font-mono tabular-nums mt-1 leading-tight break-words">
            {summary.activeTransactions}
          </div>
          <div className="text-[11px] text-muted mt-0.5 truncate">Total {summary.totalTransactions} transaksi</div>
        </div>
        <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted truncate">Total Refund</div>
          <div className="text-base sm:text-lg lg:text-xl font-black text-danger-ink font-mono tabular-nums mt-1 leading-tight break-words">
            {formatIDR(summary.totalRefunded)}
          </div>
          <div className="text-[11px] text-muted mt-0.5 truncate">Dana dikembalikan</div>
        </div>
        <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted truncate">Transaksi Void</div>
          <div className="text-base sm:text-lg lg:text-xl font-black text-ink font-mono tabular-nums mt-1 leading-tight break-words">
            {summary.voidedTransactions}
          </div>
          <div className="text-[11px] text-muted mt-0.5 truncate">Transaksi dibatalkan</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari no. invoice, produk, pelanggan, atau kasir..."
              className="w-full h-11 pl-9 pr-3 rounded-xl border border-line bg-canvas text-xs font-medium focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              onClick={resetFilters}
              leftIcon={<Filter className="w-3.5 h-3.5" />}
              className="min-h-[44px]"
            >
              Reset
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={fetchSales}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
              className="min-h-[44px]"
            >
              Muat Ulang
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Dari Tanggal</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Sampai Tanggal</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Outlet</label>
            <select
              value={outletId}
              onChange={(e) => {
                setOutletId(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface text-xs font-semibold"
            >
              <option value="ALL">Semua Outlet</option>
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Kasir</label>
            <select
              value={cashierId}
              onChange={(e) => {
                setCashierId(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface text-xs font-semibold"
            >
              <option value="ALL">Semua Kasir</option>
              {cashiers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Pembayaran</label>
            <select
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface text-xs font-semibold"
            >
              <option value="ALL">Semua Metode</option>
              <option value="CASH">Tunai (CASH)</option>
              <option value="QRIS">QRIS</option>
              <option value="CARD">Kartu (CARD)</option>
              <option value="DEBIT">Debit</option>
              <option value="E_WALLET">E-Wallet</option>
              <option value="TRANSFER">Transfer</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Status Transaksi</label>
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as SaleTransactionStatus | 'ALL');
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface text-xs font-semibold"
            >
              <option value="ALL">Semua Status</option>
              <option value="COMPLETED">Selesai</option>
              <option value="CORRECTED">Dikoreksi</option>
              <option value="PARTIALLY_REFUNDED">Refund Sebagian</option>
              <option value="REFUNDED">Refund Penuh</option>
              <option value="VOIDED">Void / Batal</option>
            </select>
          </div>
        </div>
      </div>

      {/* Pending / Failed Outbox Sync Banner */}
      {(syncState.pendingCount > 0 || syncState.syncInfo.status === 'ERROR') && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-extrabold">
                {syncState.pendingCount > 0
                  ? `${syncState.pendingCount} transaksi lokal menunggu sinkronisasi ke server`
                  : 'Sinkronisasi transaksi terakhir gagal'}
              </div>
              {syncState.syncInfo.lastError && (
                <div className="text-[11px] text-amber-900/90 mt-0.5">{syncState.syncInfo.lastError}</div>
              )}
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleManualSync}
            disabled={manualSyncing}
            leftIcon={<CloudUpload className={`w-3.5 h-3.5 ${manualSyncing ? 'animate-pulse' : ''}`} />}
            className="shrink-0 bg-surface border-amber-300 text-amber-950 hover:bg-amber-100"
          >
            {manualSyncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
          </Button>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="p-4 rounded-2xl bg-danger/10 border border-danger-ink/25 text-xs font-semibold text-danger-ink">
          {error}
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="bg-surface border border-line rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-brand">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="text-xs font-semibold">Memuat daftar transaksi penjualan...</span>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && sales.length === 0 && (
        <div className="bg-surface border border-line rounded-2xl p-10 text-center space-y-2">
          <Receipt className="w-8 h-8 text-gray-300 mx-auto" />
          <div className="font-extrabold text-sm text-ink">Tidak Ada Transaksi Penjualan</div>
          <p className="text-xs text-muted max-w-md mx-auto">
            Belum ada transaksi penjualan POS yang sesuai dengan filter yang dipilih.
          </p>
        </div>
      )}

      {/* Desktop / Tablet Data Table */}
      {!loading && !error && sales.length > 0 && (
        <>
          <div className="hidden md:block bg-surface border border-line rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas text-muted font-bold uppercase tracking-wider text-[10px] border-b border-line">
                  <tr>
                    <th className="px-4 py-3">Invoice & Waktu</th>
                    <th className="px-4 py-3">Outlet & Kasir</th>
                    <th className="px-4 py-3">Produk</th>
                    <th className="px-4 py-3 text-right">Total & Refund</th>
                    <th className="px-4 py-3">Pembayaran</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {sales.map((order) => {
                    const itemCount = (order.items || []).reduce((s, i) => s + i.quantity, 0);
                    const firstItem = order.items?.[0];
                    return (
                      <tr key={order.id} className="hover:bg-canvas/70 transition-colors">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono font-black text-ink">{order.orderNumber}</div>
                          <div className="text-[11px] text-muted font-mono tabular-nums mt-0.5">
                            {formatDateTime(order.createdAt)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-ink">{order.outletName || order.outletId}</div>
                          <div className="text-[11px] text-muted">Kasir: {order.employeeName}</div>
                        </td>
                        <td className="px-4 py-3 max-w-[220px]">
                          <div className="font-semibold text-ink truncate">
                            {firstItem ? `${firstItem.quantity}x ${firstItem.productName}` : '-'}
                          </div>
                          <div className="text-[11px] text-muted">
                            {order.items.length > 1
                              ? `+${order.items.length - 1} menu lain (${itemCount} item)`
                              : `${itemCount} item`}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="font-mono font-black text-ink tabular-nums">
                            {formatIDR(order.totalAmount)}
                          </div>
                          {(order.discountAmount || 0) > 0 && (
                            <div className="text-[10px] text-muted font-mono tabular-nums">
                              Diskon {formatIDR(order.discountAmount)}
                            </div>
                          )}
                          {(order.refundedAmount || 0) > 0 && (
                            <div className="text-[10px] text-danger-ink font-mono font-bold tabular-nums">
                              Refund -{formatIDR(order.refundedAmount || 0)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-bold text-ink">{order.paymentMethod}</div>
                          <div className="text-[11px] text-muted">{order.paymentStatus}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <SaleStatusLabel status={order.transactionStatus} />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedSaleId(order.id)}
                              className="p-2 rounded-lg text-ink hover:bg-canvas border border-transparent hover:border-line cursor-pointer"
                              title="Lihat Detail / Koreksi / Void / Refund"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onReprintOrder(order)}
                              className="p-2 rounded-lg text-brand hover:bg-canvas border border-transparent hover:border-line cursor-pointer"
                              title="Cetak Ulang Struk"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadSaleReceiptPDF(order, tenantName, currentUserName)}
                              className="p-2 rounded-lg text-ok-ink hover:bg-canvas border border-transparent hover:border-line cursor-pointer"
                              title="Unduh Struk PDF"
                            >
                              <FileDown className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Transaction Cards (< md) */}
          <div className="md:hidden space-y-3">
            {sales.map((order) => (
              <div key={order.id} className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 space-y-3 min-w-0 overflow-hidden">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono font-black text-sm text-ink truncate">{order.orderNumber}</div>
                    <div className="text-[11px] text-muted font-mono tabular-nums mt-0.5">
                      {formatDateTime(order.createdAt)}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <SaleStatusLabel status={order.transactionStatus} />
                  </div>
                </div>

                <div className="text-xs text-muted space-y-1 min-w-0">
                  <div className="truncate">
                    <span className="font-bold text-ink">{order.outletName || order.outletId}</span> · Kasir:{' '}
                    {order.employeeName}
                  </div>
                  <div className="truncate">
                    {(order.items || []).map((it) => `${it.quantity}x ${it.productName}`).join(', ')}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-line min-w-0">
                  <div className="text-xs font-bold text-muted truncate min-w-0">
                    {order.paymentMethod} · {order.paymentStatus}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-black text-base text-ink tabular-nums">
                      {formatIDR(order.totalAmount)}
                    </div>
                    {(order.refundedAmount || 0) > 0 && (
                      <div className="text-[11px] font-mono font-bold text-danger-ink">
                        Refund -{formatIDR(order.refundedAmount || 0)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setSelectedSaleId(order.id)}
                    className="min-h-[44px] flex-1 min-w-[92px]"
                    leftIcon={<Eye className="w-3.5 h-3.5" />}
                  >
                    Detail
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onReprintOrder(order)}
                    className="min-h-[44px] flex-1 min-w-[92px]"
                    leftIcon={<Printer className="w-3.5 h-3.5" />}
                  >
                    Struk
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => downloadSaleReceiptPDF(order, tenantName, currentUserName)}
                    className="min-h-[44px] flex-1 min-w-[92px]"
                    leftIcon={<FileDown className="w-3.5 h-3.5" />}
                  >
                    PDF
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 bg-surface border border-line rounded-2xl px-4 py-3 text-xs">
            <div className="text-muted font-medium tabular-nums">
              Menampilkan halaman <strong className="text-ink">{pagination.page}</strong> dari{' '}
              <strong className="text-ink">{pagination.totalPages}</strong> ({pagination.totalCount} transaksi)
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                leftIcon={<ChevronLeft className="w-4 h-4" />}
                className="min-h-[40px]"
              >
                Sebelumnya
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                rightIcon={<ChevronRight className="w-4 h-4" />}
                className="min-h-[40px]"
              >
                Berikutnya
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Sale Detail / Correction / Void / Refund Modal */}
      <SaleDetailModal
        saleId={selectedSaleId}
        userRole={userRole}
        tenantName={tenantName}
        currentUserName={currentUserName}
        onClose={() => setSelectedSaleId(null)}
        onReprintOrder={onReprintOrder}
        onMutated={() => {
          fetchSales();
          onSyncAfterMutation?.();
        }}
      />
    </div>
  );
};
