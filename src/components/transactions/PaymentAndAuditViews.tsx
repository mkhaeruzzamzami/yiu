import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CreditCard,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck
} from 'lucide-react';
import { Button } from '../common';
import {
  transactionsApi,
  type PaginationMeta,
  type UnifiedPaymentEntry
} from '../../services/transactionsApi';
import { formatDateTime, formatIDR } from '../../utils/formatters';
import { AuditActivityLabel } from './statusHelpers';
import type { Outlet, TransactionAuditActivityType, TransactionAuditTrail } from '../../types';

// =========================================================================
// 1. RIWAYAT PEMBAYARAN (PENJUALAN & SUPPLIER)
// =========================================================================
export const PaymentHistoryView: React.FC<{ outlets: Outlet[] }> = ({ outlets }) => {
  const [payments, setPayments] = useState<UnifiedPaymentEntry[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    totalCount: 0,
    totalPages: 1
  });
  const [type, setType] = useState<'ALL' | 'SALE' | 'PURCHASE'>('ALL');
  const [outletId, setOutletId] = useState('ALL');
  const [method, setMethod] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await transactionsApi.getPayments({
        type,
        outletId,
        method,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        page,
        limit: 25
      });
      setPayments(res.payments);
      setPagination(res.pagination);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat riwayat pembayaran.');
    } finally {
      setLoading(false);
    }
  }, [type, outletId, method, startDate, endDate, page]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs items-end">
        <div>
          <label className="block text-[10px] font-bold uppercase text-muted mb-1">Jenis Arus</label>
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as any);
              setPage(1);
            }}
            className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface font-semibold"
          >
            <option value="ALL">Semua Transaksi</option>
            <option value="SALE">Penjualan / Refund</option>
            <option value="PURCHASE">Pembayaran Supplier</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-muted mb-1">Outlet</label>
          <select
            value={outletId}
            onChange={(e) => {
              setOutletId(e.target.value);
              setPage(1);
            }}
            className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface font-semibold"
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
          <label className="block text-[10px] font-bold uppercase text-muted mb-1">Metode</label>
          <select
            value={method}
            onChange={(e) => {
              setMethod(e.target.value);
              setPage(1);
            }}
            className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface font-semibold"
          >
            <option value="ALL">Semua Metode</option>
            <option value="CASH">CASH</option>
            <option value="QRIS">QRIS</option>
            <option value="TRANSFER">TRANSFER</option>
            <option value="DEBIT">DEBIT</option>
            <option value="E_WALLET">E_WALLET</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-muted mb-1">Dari Tanggal</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface"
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
            className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface"
          />
        </div>
        <Button
          variant="secondary"
          size="md"
          onClick={fetchPayments}
          leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
          className="h-10"
        >
          Refresh
        </Button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-danger/10 border border-danger-ink/25 text-xs font-semibold text-danger-ink">
          {error}
        </div>
      )}

      {loading && (
        <div className="bg-surface border border-line rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-brand">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="text-xs font-semibold">Memuat riwayat pembayaran...</span>
        </div>
      )}

      {!loading && !error && payments.length === 0 && (
        <div className="bg-surface border border-line rounded-2xl p-10 text-center space-y-2">
          <CreditCard className="w-8 h-8 text-gray-300 mx-auto" />
          <div className="font-extrabold text-sm text-ink">Belum Ada Catatan Pembayaran</div>
        </div>
      )}

      {!loading && !error && payments.length > 0 && (
        <>
          <div className="bg-surface border border-line rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas text-muted font-bold uppercase tracking-wider text-[10px] border-b border-line">
                  <tr>
                    <th className="px-4 py-3">Waktu</th>
                    <th className="px-4 py-3">No. Transaksi</th>
                    <th className="px-4 py-3">Pihak / Outlet</th>
                    <th className="px-4 py-3">Metode & Referensi</th>
                    <th className="px-4 py-3 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {payments.map((p) => {
                    const isInflow = p.direction === 'INFLOW';
                    return (
                      <tr key={p.id} className="hover:bg-canvas/60">
                        <td className="px-4 py-3 font-mono text-[11px] text-muted whitespace-nowrap tabular-nums">
                          {formatDateTime(p.paymentDate)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-ink">{p.transactionNumber}</div>
                          <div className="text-[10px] font-bold text-muted">
                            {p.transactionType === 'SALE' ? 'PENJUALAN' : 'PEMBELIAN SUPPLIER'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-ink">{p.counterparty}</div>
                          <div className="text-[11px] text-muted">{p.outletName}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-ink">
                            {p.method} · <span className="text-muted">{p.status}</span>
                          </div>
                          {p.reference && <div className="text-[11px] text-muted truncate max-w-[220px]">{p.reference}</div>}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-mono font-black tabular-nums ${
                              isInflow ? 'text-ok-ink' : 'text-danger-ink'
                            }`}
                          >
                            {isInflow ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                            {isInflow ? `+${formatIDR(Math.abs(p.amount))}` : `-${formatIDR(Math.abs(p.amount))}`}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 bg-surface border border-line rounded-2xl px-4 py-3 text-xs">
            <div className="text-muted tabular-nums">
              Halaman <strong className="text-ink">{pagination.page}</strong> dari{' '}
              <strong className="text-ink">{pagination.totalPages}</strong> ({pagination.totalCount} catatan)
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                leftIcon={<ChevronLeft className="w-4 h-4" />}
              >
                Sebelumnya
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                rightIcon={<ChevronRight className="w-4 h-4" />}
              >
                Berikutnya
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

// =========================================================================
// 2. IMMUTABLE AUDIT TRAIL (OWNER-ONLY, READ-ONLY)
// =========================================================================
export const AuditTrailView: React.FC<{ outlets: Outlet[] }> = ({ outlets }) => {
  const [trails, setTrails] = useState<TransactionAuditTrail[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 30,
    totalCount: 0,
    totalPages: 1
  });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [transactionType, setTransactionType] = useState<'ALL' | 'SALE' | 'PURCHASE'>('ALL');
  const [activityType, setActivityType] = useState<TransactionAuditActivityType | 'ALL'>('ALL');
  const [outletId, setOutletId] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchTrails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await transactionsApi.getAuditTrails({
        search: debouncedSearch,
        transactionType,
        activityType,
        outletId,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        page,
        limit: 30
      });
      setTrails(res.auditTrails);
      setPagination(res.pagination);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat Audit Trail.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, transactionType, activityType, outletId, startDate, endDate, page]);

  useEffect(() => {
    fetchTrails();
  }, [fetchTrails]);

  return (
    <div className="space-y-4">
      <div className="bg-canvas border border-accent/50 rounded-2xl p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-ok-ink shrink-0 mt-0.5" />
        <div className="text-xs">
          <div className="font-black text-ink">Catatan Audit Trail Permanen (Immutable — Khusus Owner)</div>
          <p className="text-muted mt-0.5">
            Seluruh koreksi, void, refund, pembayaran supplier, dan penyesuaian stok dicatat otomatis dengan snapshot sebelum/sesudah dan tidak dapat diubah atau dihapus. Password akun tidak pernah disimpan dalam log ini.
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface border border-line rounded-2xl p-4 space-y-3 text-xs">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor transaksi, nama pelaksana, alasan, atau Request ID..."
              className="w-full h-11 pl-9 pr-3 rounded-xl border border-line bg-canvas text-xs focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <Button
            variant="secondary"
            size="md"
            onClick={fetchTrails}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            className="min-h-[44px]"
          >
            Muat Ulang
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Modul</label>
            <select
              value={transactionType}
              onChange={(e) => {
                setTransactionType(e.target.value as any);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface font-semibold"
            >
              <option value="ALL">Penjualan & Pembelian</option>
              <option value="SALE">Penjualan</option>
              <option value="PURCHASE">Pembelian Bahan Baku</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Aktivitas</label>
            <select
              value={activityType}
              onChange={(e) => {
                setActivityType(e.target.value as any);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface font-semibold"
            >
              <option value="ALL">Semua Aktivitas</option>
              <option value="CREATE">CREATE</option>
              <option value="EDIT">EDIT (Koreksi)</option>
              <option value="VOID">VOID</option>
              <option value="REFUND">REFUND</option>
              <option value="PAYMENT">PAYMENT</option>
              <option value="STOCK_ADJUSTMENT">STOCK_ADJUSTMENT</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Outlet</label>
            <select
              value={outletId}
              onChange={(e) => {
                setOutletId(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface font-semibold"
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
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Dari Tanggal</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface"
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
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-danger/10 border border-danger-ink/25 text-xs font-semibold text-danger-ink">
          {error}
        </div>
      )}

      {loading && (
        <div className="bg-surface border border-line rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-brand">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="text-xs font-semibold">Memuat catatan Audit Trail...</span>
        </div>
      )}

      {!loading && !error && trails.length === 0 && (
        <div className="bg-surface border border-line rounded-2xl p-10 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-gray-300 mx-auto" />
          <div className="font-extrabold text-sm text-ink">Belum Ada Log Audit Transaksi</div>
        </div>
      )}

      {!loading && !error && trails.length > 0 && (
        <>
          <div className="space-y-2.5">
            {trails.map((a) => {
              const isOpen = expandedId === a.id;
              return (
                <div key={a.id} className="bg-surface border border-line rounded-2xl overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : a.id)}
                    className="w-full p-4 text-left hover:bg-canvas/60 transition flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <AuditActivityLabel activity={a.activityType} />
                        <span className="text-gray-300">·</span>
                        <span className="font-mono font-black text-ink">
                          {a.transactionNumber || a.transactionId}
                        </span>
                        <span className="text-[11px] font-semibold text-muted">
                          ({a.transactionType === 'SALE' ? 'Penjualan' : 'Pembelian'})
                        </span>
                      </div>
                      <div className="text-ink">
                        <span className="font-bold text-ink">{a.userName}</span> ({a.userRole}) ·{' '}
                        {a.outletName || a.outletId}
                      </div>
                      {a.reason && <div className="text-muted">Alasan: {a.reason}</div>}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="font-mono text-[11px] text-muted tabular-nums">
                          {formatDateTime(a.createdAt)}
                        </div>
                        <div className="font-mono text-[10px] text-muted">{a.requestId}</div>
                      </div>
                      {isOpen ? <ChevronUp className="w-4 h-4 text-muted" /> : <ChevronDown className="w-4 h-4 text-muted" />}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="p-4 pt-0 border-t border-line bg-canvas grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="pt-3">
                        <div className="text-[10px] font-black uppercase text-muted mb-1.5">
                          Data Sebelum Perubahan (Before Snapshot)
                        </div>
                        <pre className="p-3 rounded-xl bg-surface border border-line text-[11px] font-mono overflow-x-auto max-h-60 text-ink">
                          {a.beforeData ? JSON.stringify(a.beforeData, null, 2) : 'null (Entri baru)'}
                        </pre>
                      </div>
                      <div className="pt-3">
                        <div className="text-[10px] font-black uppercase text-muted mb-1.5">
                          Data Sesudah Perubahan (After Snapshot)
                        </div>
                        <pre className="p-3 rounded-xl bg-surface border border-line text-[11px] font-mono overflow-x-auto max-h-60 text-ink">
                          {a.afterData ? JSON.stringify(a.afterData, null, 2) : 'null'}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 bg-surface border border-line rounded-2xl px-4 py-3 text-xs">
            <div className="text-muted tabular-nums">
              Halaman <strong className="text-ink">{pagination.page}</strong> dari{' '}
              <strong className="text-ink">{pagination.totalPages}</strong> ({pagination.totalCount} entri audit)
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                leftIcon={<ChevronLeft className="w-4 h-4" />}
              >
                Sebelumnya
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                rightIcon={<ChevronRight className="w-4 h-4" />}
              >
                Berikutnya
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
