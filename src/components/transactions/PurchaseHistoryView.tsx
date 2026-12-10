import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Plus,
  Eye,
  FileDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Filter,
  Loader2,
  Truck,
  Trash2,
  Info
} from 'lucide-react';
import { Button, Input, Modal } from '../common';
import {
  transactionsApi,
  type PaginationMeta,
  type PurchasesListSummary
} from '../../services/transactionsApi';
import { formatDateTime, formatIDR } from '../../utils/formatters';
import {
  PurchasePaymentStatusLabel,
  PurchaseReceivingStatusLabel,
  PurchaseTxStatusLabel,
  downloadPurchaseInvoicePDF
} from './statusHelpers';
import { PurchaseDetailModal } from './PurchaseDetailModal';
import type {
  Ingredient,
  Outlet,
  PaymentMethod,
  Purchase,
  PurchasePaymentStatus,
  PurchaseReceivingStatus,
  UnitType,
  UserRole
} from '../../types';
import { INGREDIENT_UNIT_GROUPS } from '../../shared/units';

interface PurchaseHistoryViewProps {
  outlets: Outlet[];
  currentOutletId?: string;
  ingredients: Ingredient[];
  userRole: UserRole;
  tenantName?: string;
  currentUserName?: string;
  onSyncAfterMutation?: () => void;
}

interface NewPurchaseLine {
  ingredientId: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
}

export const PurchaseHistoryView: React.FC<PurchaseHistoryViewProps> = ({
  outlets,
  currentOutletId,
  ingredients,
  userRole,
  tenantName,
  currentUserName,
  onSyncAfterMutation
}) => {
  const canCreate = userRole === 'OWNER' || userRole === 'ADMIN';

  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [summary, setSummary] = useState<PurchasesListSummary>({
    totalTransactions: 0,
    totalSpend: 0,
    totalPaid: 0,
    totalRemainingDebt: 0,
    pendingReceivingCount: 0
  });
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    totalCount: 0,
    totalPages: 1
  });

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [outletId, setOutletId] = useState('ALL');
  const [paymentStatus, setPaymentStatus] = useState<PurchasePaymentStatus | 'ALL'>('ALL');
  const [receivingStatus, setReceivingStatus] = useState<PurchaseReceivingStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string | null>(null);

  // Create Purchase Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createOutletId, setCreateOutletId] = useState(currentOutletId || outlets[0]?.id || '');
  const [supplierName, setSupplierName] = useState('');
  const [supplierInvoice, setSupplierInvoice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [discountAmount, setDiscountAmount] = useState('0');
  const [taxAmount, setTaxAmount] = useState('0');
  const [initialPaidAmount, setInitialPaidAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('TRANSFER');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<NewPurchaseLine[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchPurchases = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await transactionsApi.getPurchases({
        search: debouncedSearch,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        outletId,
        paymentStatus,
        receivingStatus,
        page,
        limit: 20
      });
      setPurchases(res.purchases);
      setSummary(res.summary);
      setPagination(res.pagination);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat riwayat pembelian bahan baku.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, startDate, endDate, outletId, paymentStatus, receivingStatus, page]);

  useEffect(() => {
    fetchPurchases();
  }, [fetchPurchases]);

  const outletIngredientsForCreate = ingredients.filter(
    (ing) => !createOutletId || ing.outletId === createOutletId
  );

  const openCreateModal = () => {
    const defaultOutlet = currentOutletId || outlets[0]?.id || '';
    setCreateOutletId(defaultOutlet);
    setSupplierName('');
    setSupplierInvoice('');
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setDiscountAmount('0');
    setTaxAmount('0');
    setInitialPaidAmount('0');
    setPaymentMethod('TRANSFER');
    setNotes('');
    setCreateError(null);

    const firstIng = ingredients.find((i) => i.outletId === defaultOutlet) || ingredients[0];
    setLines(
      firstIng
        ? [
            {
              ingredientId: firstIng.id,
              quantity: 1,
              unit: firstIng.unit,
              unitPrice: firstIng.costPerUnit || 0
            }
          ]
        : []
    );
    setShowCreateModal(true);
  };

  const subtotalPreview = lines.reduce(
    (sum, l) => sum + Math.max(0, Number(l.quantity || 0)) * Math.max(0, Number(l.unitPrice || 0)),
    0
  );
  const totalPreview = Math.max(
    0,
    subtotalPreview - (Number(discountAmount) || 0) + (Number(taxAmount) || 0)
  );

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!createOutletId) {
      setCreateError('Outlet penerima wajib dipilih.');
      return;
    }
    if (!supplierName.trim()) {
      setCreateError('Nama supplier wajib diisi.');
      return;
    }
    if (lines.length === 0) {
      setCreateError('Tambahkan minimal 1 bahan baku. Pastikan bahan baku sudah terdaftar pada outlet ini.');
      return;
    }

    setCreating(true);
    try {
      await transactionsApi.createPurchase({
        outletId: createOutletId,
        supplierName: supplierName.trim(),
        supplierInvoiceNumber: supplierInvoice.trim() || undefined,
        purchaseDate,
        items: lines.map((l) => ({
          ingredientId: l.ingredientId,
          quantity: Number(l.quantity),
          unit: l.unit,
          unitPrice: Number(l.unitPrice)
        })),
        discountAmount: Math.max(0, Number(discountAmount) || 0),
        taxAmount: Math.max(0, Number(taxAmount) || 0),
        initialPaidAmount: Math.max(0, Number(initialPaidAmount) || 0),
        paymentMethod,
        notes: notes.trim() || undefined
      });
      setShowCreateModal(false);
      await fetchPurchases();
      onSyncAfterMutation?.();
    } catch (err: any) {
      setCreateError(err.message || 'Gagal mencatat pembelian bahan baku.');
    } finally {
      setCreating(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setStartDate('');
    setEndDate('');
    setOutletId('ALL');
    setPaymentStatus('ALL');
    setReceivingStatus('ALL');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted truncate">Total Pembelian</div>
          <div className="text-base sm:text-lg lg:text-xl font-black text-ink font-mono tabular-nums mt-1 leading-tight break-words">
            {formatIDR(summary.totalSpend)}
          </div>
          <div className="text-[11px] text-muted mt-0.5 truncate">{summary.totalTransactions} transaksi pembelian</div>
        </div>
        <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted truncate">Sudah Dibayar</div>
          <div className="text-base sm:text-lg lg:text-xl font-black text-ok-ink font-mono tabular-nums mt-1 leading-tight break-words">
            {formatIDR(summary.totalPaid)}
          </div>
          <div className="text-[11px] text-muted mt-0.5 truncate">Akumulasi pembayaran supplier</div>
        </div>
        <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted truncate">Sisa Utang Supplier</div>
          <div className="text-base sm:text-lg lg:text-xl font-black text-danger-ink font-mono tabular-nums mt-1 leading-tight break-words">
            {formatIDR(summary.totalRemainingDebt)}
          </div>
          <div className="text-[11px] text-muted mt-0.5 truncate">Tagihan belum lunas</div>
        </div>
        <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted truncate">Menunggu Barang</div>
          <div className="text-base sm:text-lg lg:text-xl font-black text-warn font-mono tabular-nums mt-1 leading-tight break-words">
            {summary.pendingReceivingCount}
          </div>
          <div className="text-[11px] text-muted mt-0.5 truncate">Belum diterima penuh</div>
        </div>
      </div>

      {/* Filter Bar + Create CTA */}
      <div className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor PO, invoice supplier, nama supplier, atau bahan baku..."
              className="w-full h-11 pl-9 pr-3 rounded-xl border border-line bg-canvas text-xs font-medium focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCreate && (
              <Button
                variant="primary"
                size="md"
                onClick={openCreateModal}
                leftIcon={<Plus className="w-4 h-4 text-accent-ink" />}
                className="min-h-[44px]"
              >
                Catat Pembelian Baru
              </Button>
            )}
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
              onClick={fetchPurchases}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
              className="min-h-[44px]"
            >
              Muat Ulang
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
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
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Outlet Penerima</label>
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
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Status Pembayaran</label>
            <select
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value as PurchasePaymentStatus | 'ALL');
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface text-xs font-semibold"
            >
              <option value="ALL">Semua Status</option>
              <option value="UNPAID">Belum Bayar (UNPAID)</option>
              <option value="PARTIAL">Sebagian (PARTIAL)</option>
              <option value="PAID">Lunas (PAID)</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted mb-1">Status Penerimaan</label>
            <select
              value={receivingStatus}
              onChange={(e) => {
                setReceivingStatus(e.target.value as PurchaseReceivingStatus | 'ALL');
                setPage(1);
              }}
              className="w-full h-10 px-2.5 rounded-xl border border-line bg-surface text-xs font-semibold"
            >
              <option value="ALL">Semua Status</option>
              <option value="PENDING">Menunggu Barang (PENDING)</option>
              <option value="PARTIALLY_RECEIVED">Diterima Sebagian</option>
              <option value="RECEIVED">Diterima Penuh</option>
            </select>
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
          <span className="text-xs font-semibold">Memuat daftar pembelian bahan baku...</span>
        </div>
      )}

      {!loading && !error && purchases.length === 0 && (
        <div className="bg-surface border border-line rounded-2xl p-10 text-center space-y-3">
          <Truck className="w-8 h-8 text-gray-300 mx-auto" />
          <div className="font-extrabold text-sm text-ink">Belum Ada Transaksi Pembelian Bahan Baku</div>
          <p className="text-xs text-muted max-w-md mx-auto">
            Catat pengadaan bahan baku dari supplier di sini. Stok inventaris baru akan bertambah setelah penerimaan barang fisik dicatat.
          </p>
          {canCreate && (
            <Button variant="primary" size="md" onClick={openCreateModal} leftIcon={<Plus className="w-4 h-4 text-accent-ink" />}>
              Catat Pembelian Pertama
            </Button>
          )}
        </div>
      )}

      {!loading && !error && purchases.length > 0 && (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-surface border border-line rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas text-muted font-bold uppercase tracking-wider text-[10px] border-b border-line">
                  <tr>
                    <th className="px-4 py-3">No. PO & Tanggal</th>
                    <th className="px-4 py-3">Supplier & Outlet</th>
                    <th className="px-4 py-3">Bahan Baku</th>
                    <th className="px-4 py-3 text-right">Total & Sisa Utang</th>
                    <th className="px-4 py-3">Pembayaran</th>
                    <th className="px-4 py-3">Penerimaan</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {purchases.map((pur) => {
                    const first = pur.items?.[0];
                    return (
                      <tr key={pur.id} className="hover:bg-canvas/70 transition-colors">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono font-black text-ink">{pur.purchaseNumber}</div>
                          <div className="text-[11px] text-muted font-mono tabular-nums mt-0.5">
                            {formatDateTime(pur.purchaseDate)}
                          </div>
                          <PurchaseTxStatusLabel status={pur.transactionStatus} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-ink">{pur.supplierName}</div>
                          <div className="text-[11px] text-muted">
                            {pur.outletName || pur.outletId}
                            {pur.supplierInvoiceNumber ? ` · Inv: ${pur.supplierInvoiceNumber}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 max-w-[210px]">
                          <div className="font-semibold text-ink truncate">
                            {first ? `${first.quantity} ${first.unit} ${first.ingredientName}` : '-'}
                          </div>
                          {pur.items.length > 1 && (
                            <div className="text-[11px] text-muted">+{pur.items.length - 1} bahan lain</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="font-mono font-black text-ink tabular-nums">
                            {formatIDR(pur.totalAmount)}
                          </div>
                          {pur.remainingDebt > 0 && (
                            <div className="text-[10px] font-mono font-bold text-danger-ink tabular-nums">
                              Sisa {formatIDR(pur.remainingDebt)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <PurchasePaymentStatusLabel status={pur.paymentStatus} />
                          <div className="text-[10px] text-muted font-mono mt-0.5">
                            Bayar: {formatIDR(pur.paidAmount)}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <PurchaseReceivingStatusLabel status={pur.receivingStatus} />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedPurchaseId(pur.id)}
                              className="p-2 rounded-lg text-ink hover:bg-canvas border border-transparent hover:border-line cursor-pointer"
                              title="Detail / Terima Barang / Bayar / Koreksi"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadPurchaseInvoicePDF(pur, tenantName, currentUserName)}
                              className="p-2 rounded-lg text-ok-ink hover:bg-canvas border border-transparent hover:border-line cursor-pointer"
                              title="Unduh Invoice Pembelian PDF"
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

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {purchases.map((pur) => (
              <div key={pur.id} className="bg-surface border border-line rounded-2xl p-3.5 sm:p-4 space-y-3 min-w-0 overflow-hidden">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono font-black text-sm text-ink truncate">{pur.purchaseNumber}</div>
                    <div className="text-xs font-bold text-brand mt-0.5 truncate">{pur.supplierName}</div>
                    <div className="text-[11px] text-muted font-mono tabular-nums">
                      {formatDateTime(pur.purchaseDate)}
                    </div>
                  </div>
                  <div className="text-right space-y-1 shrink-0">
                    <PurchasePaymentStatusLabel status={pur.paymentStatus} />
                    <div>
                      <PurchaseReceivingStatusLabel status={pur.receivingStatus} />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-line min-w-0">
                  <div className="text-xs text-muted truncate min-w-0">{pur.outletName || pur.outletId}</div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-black text-base text-ink tabular-nums">
                      {formatIDR(pur.totalAmount)}
                    </div>
                    {pur.remainingDebt > 0 && (
                      <div className="text-[11px] font-mono font-bold text-danger-ink">
                        Sisa Utang: {formatIDR(pur.remainingDebt)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setSelectedPurchaseId(pur.id)}
                    className="min-h-[44px]"
                    leftIcon={<Eye className="w-3.5 h-3.5" />}
                  >
                    Kelola / Detail
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => downloadPurchaseInvoicePDF(pur, tenantName, currentUserName)}
                    className="min-h-[44px]"
                    leftIcon={<FileDown className="w-3.5 h-3.5" />}
                  >
                    Unduh PDF
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 bg-surface border border-line rounded-2xl px-4 py-3 text-xs">
            <div className="text-muted font-medium tabular-nums">
              Halaman <strong className="text-ink">{pagination.page}</strong> dari{' '}
              <strong className="text-ink">{pagination.totalPages}</strong> ({pagination.totalCount} pembelian)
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

      {/* Create Purchase Modal */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        kicker="Pengadaan Bahan Baku"
        title="Catat Pembelian dari Supplier"
        subtitle="Catat rincian pesanan pembelian bahan baku ke supplier."
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-canvas border border-accent/50 text-ink flex items-start gap-2">
            <Info className="w-4 h-4 text-brand shrink-0 mt-0.5" />
            <span className="text-[11px]">
              Stok bahan baku bertambah setelah Anda mengonfirmasi <strong>Terima Barang</strong> pada detail transaksi.
            </span>
          </div>

          {createError && (
            <div className="p-3 rounded-xl bg-danger/10 border border-danger-ink/25 text-danger-ink font-semibold">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-ink mb-1">Outlet Penerima</label>
              <select
                value={createOutletId}
                onChange={(e) => {
                  const nextOutlet = e.target.value;
                  setCreateOutletId(nextOutlet);
                  const firstIng = ingredients.find((i) => i.outletId === nextOutlet);
                  setLines(
                    firstIng
                      ? [{ ingredientId: firstIng.id, quantity: 1, unit: firstIng.unit, unitPrice: firstIng.costPerUnit || 0 }]
                      : []
                  );
                }}
                className="w-full h-10 px-3 rounded-xl border border-line bg-surface text-xs font-semibold"
              >
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Tanggal Pembelian"
              type="date"
              required
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Nama Supplier"
              required
              placeholder="Contoh: PT Kopi Nusantara Roastery"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
            />
            <Input
              label="No. Invoice Supplier (Opsional)"
              placeholder="Contoh: INV-SUP-2026-088"
              value={supplierInvoice}
              onChange={(e) => setSupplierInvoice(e.target.value)}
            />
          </div>

          {/* Items list */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-ink">Daftar Bahan Baku Dibeli</span>
              {outletIngredientsForCreate.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const ing = outletIngredientsForCreate[0];
                    if (!ing) return;
                    setLines((prev) => [
                      ...prev,
                      { ingredientId: ing.id, quantity: 1, unit: ing.unit, unitPrice: ing.costPerUnit || 0 }
                    ]);
                  }}
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                >
                  Tambah Bahan
                </Button>
              )}
            </div>

            {outletIngredientsForCreate.length === 0 ? (
              <div className="p-4 rounded-xl bg-danger/8 border border-danger-ink/20 text-danger-ink">
                Belum ada bahan baku pada outlet ini. Tambahkan bahan baku terlebih dahulu di tab <strong>Bahan Baku</strong>.
              </div>
            ) : (
              <div className="space-y-2">
                {lines.map((line, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl border border-line bg-canvas grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                  >
                    <div className="sm:col-span-5">
                      <label className="block text-[10px] font-bold text-muted mb-1">Bahan Baku</label>
                      <select
                        value={line.ingredientId}
                        onChange={(e) => {
                          const ing = outletIngredientsForCreate.find((x) => x.id === e.target.value);
                          if (!ing) return;
                          setLines((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, ingredientId: ing.id, unit: ing.unit, unitPrice: ing.costPerUnit || row.unitPrice }
                                : row
                            )
                          );
                        }}
                        className="w-full h-9 px-2 rounded-lg border border-line bg-surface text-xs font-semibold"
                      >
                        {outletIngredientsForCreate.map((ing) => (
                          <option key={ing.id} value={ing.id}>
                            {ing.name} ({ing.unit})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-muted mb-1">Qty</label>
                      <input
                        type="number"
                        step="any"
                        min={0.01}
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, quantity: Number(e.target.value) || 0 } : row))
                          )
                        }
                        className="w-full h-9 px-2 rounded-lg border border-line bg-surface text-right font-mono font-bold"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-muted mb-1">Satuan</label>
                      <select
                        value={line.unit}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value as UnitType } : row))
                          )
                        }
                        className="w-full h-9 px-2 rounded-lg border border-line bg-surface text-xs font-semibold"
                      >
                        {INGREDIENT_UNIT_GROUPS.map((group) => (
                          <optgroup key={group.groupLabel} label={group.groupLabel}>
                            {group.options.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.shortLabel}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-muted mb-1">Harga Beli</label>
                      <input
                        type="number"
                        min={0}
                        value={line.unitPrice}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, unitPrice: Number(e.target.value) || 0 } : row))
                          )
                        }
                        className="w-full h-9 px-2 rounded-lg border border-line bg-surface text-right font-mono font-bold"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-2 text-danger-ink hover:bg-danger/10 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Diskon (Rp)"
              type="number"
              min={0}
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
            />
            <Input
              label="Pajak (Rp)"
              type="number"
              min={0}
              value={taxAmount}
              onChange={(e) => setTaxAmount(e.target.value)}
            />
            <div className="p-2.5 rounded-xl bg-canvas border border-line flex flex-col justify-center">
              <span className="text-[10px] font-bold text-muted">Total Pembelian</span>
              <span className="font-mono font-black text-sm text-ink tabular-nums">
                {formatIDR(totalPreview)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Pembayaran Awal / DP (Rp — 0 jika tempo)"
              type="number"
              min={0}
              max={totalPreview}
              value={initialPaidAmount}
              onChange={(e) => setInitialPaidAmount(e.target.value)}
            />
            <div>
              <label className="block text-xs font-bold text-ink mb-1">Metode Pembayaran</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full h-10 px-3 rounded-xl border border-line bg-surface text-xs font-semibold"
              >
                <option value="TRANSFER">Transfer Bank</option>
                <option value="CASH">Tunai (CASH)</option>
                <option value="QRIS">QRIS</option>
                <option value="DEBIT">Debit</option>
                <option value="E_WALLET">E-Wallet</option>
              </select>
            </div>
          </div>

          <Input
            label="Catatan (Opsional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Contoh: Jatuh tempo pembayaran 14 hari"
          />

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-line">
            <Button variant="secondary" onClick={() => setShowCreateModal(false)} className="min-h-[44px]">
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={creating}
              disabled={outletIngredientsForCreate.length === 0}
              className="min-h-[44px]"
            >
              Simpan Transaksi Pembelian
            </Button>
          </div>
        </form>
      </Modal>

      {/* Purchase Detail Modal */}
      <PurchaseDetailModal
        purchaseId={selectedPurchaseId}
        userRole={userRole}
        ingredients={ingredients}
        tenantName={tenantName}
        currentUserName={currentUserName}
        onClose={() => setSelectedPurchaseId(null)}
        onMutated={() => {
          fetchPurchases();
          onSyncAfterMutation?.();
        }}
      />
    </div>
  );
};
