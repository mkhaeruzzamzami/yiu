import React, { useEffect, useState } from 'react';
import {
  Printer,
  FileDown,
  Edit3,
  Ban,
  RotateCcw,
  History,
  Receipt,
  CreditCard,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  Plus,
  Minus,
  Trash2,
  Lock
} from 'lucide-react';
import { Modal, Button, Input } from '../common';
import { transactionsApi, type SaleDetailResponse } from '../../services/transactionsApi';
import { formatDateTime, formatIDR } from '../../utils/formatters';
import {
  AuditActivityLabel,
  SaleStatusLabel,
  downloadSaleReceiptPDF
} from './statusHelpers';
import type { Order, OrderItem, PaymentMethod, UserRole } from '../../types';

interface SaleDetailModalProps {
  saleId: string | null;
  userRole: UserRole;
  tenantName?: string;
  currentUserName?: string;
  onClose: () => void;
  onReprintOrder: (order: Order) => void;
  onMutated: () => void;
}

type ModalMode = 'DETAIL' | 'CORRECT' | 'VOID' | 'REFUND';
type DetailSubTab = 'SUMMARY' | 'PAYMENTS' | 'HISTORY';

export const SaleDetailModal: React.FC<SaleDetailModalProps> = ({
  saleId,
  userRole,
  tenantName,
  currentUserName,
  onClose,
  onReprintOrder,
  onMutated
}) => {
  const isOwner = userRole === 'OWNER';

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [detail, setDetail] = useState<SaleDetailResponse | null>(null);
  const [mode, setMode] = useState<ModalMode>('DETAIL');
  const [subTab, setSubTab] = useState<DetailSubTab>('SUMMARY');

  // Owner verification fields (shared across modes, always cleared on mode switch)
  const [ownerPassword, setOwnerPassword] = useState('');
  const [reason, setReason] = useState('');

  // Correction form fields
  const [editItems, setEditItems] = useState<OrderItem[]>([]);
  const [editDiscount, setEditDiscount] = useState<string>('0');
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod>('CASH');
  const [editCustomerName, setEditCustomerName] = useState<string>('');
  const [editTableNumber, setEditTableNumber] = useState<string>('');

  // Void form fields
  const [voidRestock, setVoidRestock] = useState<boolean>(true);

  // Refund form fields
  const [refundAmount, setRefundAmount] = useState<string>('');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('CASH');
  const [refundMarkCompleted, setRefundMarkCompleted] = useState<boolean>(true);
  const [refundRestock, setRefundRestock] = useState<boolean>(false);

  // Pending refund completion state
  const [completingRefundId, setCompletingRefundId] = useState<string | null>(null);
  const [completeRefundPassword, setCompleteRefundPassword] = useState('');

  const loadDetail = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await transactionsApi.getSaleDetail(id);
      setDetail(data);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat detail transaksi penjualan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (saleId) {
      setMode('DETAIL');
      setSubTab('SUMMARY');
      setActionError(null);
      setActionSuccess(null);
      setOwnerPassword('');
      setReason('');
      setCompletingRefundId(null);
      setCompleteRefundPassword('');
      loadDetail(saleId);
    } else {
      setDetail(null);
    }
  }, [saleId]);

  const sale = detail?.sale;
  const isVoided = sale?.transactionStatus === 'VOIDED' || sale?.paymentStatus === 'VOID';
  const remainingRefundable = sale
    ? Math.max(0, Number(sale.totalAmount || 0) - Number(sale.refundedAmount || 0))
    : 0;

  const openCorrectMode = () => {
    if (!sale) return;
    setEditItems(
      sale.items.map((it) => ({
        ...it,
        basePrice: Number(it.basePrice ?? it.unitPrice ?? 0),
        unitPrice: Number(it.unitPrice ?? it.basePrice ?? 0)
      }))
    );
    setEditDiscount(String(sale.discountAmount || 0));
    setEditPaymentMethod(sale.paymentMethod);
    setEditCustomerName(sale.customerName || '');
    setEditTableNumber(sale.tableNumber || '');
    setOwnerPassword('');
    setReason('');
    setActionError(null);
    setActionSuccess(null);
    setMode('CORRECT');
  };

  const openVoidMode = () => {
    setVoidRestock(true);
    setOwnerPassword('');
    setReason('');
    setActionError(null);
    setActionSuccess(null);
    setMode('VOID');
  };

  const openRefundMode = () => {
    if (!sale) return;
    setRefundAmount(String(remainingRefundable));
    setRefundMethod(sale.paymentMethod);
    setRefundMarkCompleted(true);
    setRefundRestock(false);
    setOwnerPassword('');
    setReason('');
    setActionError(null);
    setActionSuccess(null);
    setMode('REFUND');
  };

  const computedEditSubtotal = editItems.reduce(
    (sum, it) =>
      sum + Math.max(0, Number(it.quantity || 0)) * Math.max(0, Number(it.unitPrice ?? it.basePrice ?? 0)),
    0
  );
  const computedEditDiscount = Math.max(0, Number(editDiscount) || 0);
  const computedEditBase = Math.max(0, computedEditSubtotal - computedEditDiscount);
  // Preserve original tax/service proportions if any
  const originalBase = sale ? Math.max(1, Number(sale.subtotal || 0) - Number(sale.discountAmount || 0)) : 1;
  const taxRate = sale && sale.taxAmount > 0 ? sale.taxAmount / originalBase : 0;
  const serviceRate = sale && sale.serviceChargeAmount > 0 ? sale.serviceChargeAmount / originalBase : 0;
  const computedEditTotal = Math.round(computedEditBase + computedEditBase * taxRate + computedEditBase * serviceRate);
  const totalDelta = sale ? computedEditTotal - Number(sale.totalAmount || 0) : 0;

  const handleCorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sale) return;
    setActionError(null);
    setActionSuccess(null);

    if (editItems.length === 0) {
      setActionError('Minimal 1 item produk harus dipertahankan. Gunakan Void untuk membatalkan transaksi.');
      return;
    }
    if (reason.trim().length < 5) {
      setActionError('Alasan koreksi wajib diisi minimal 5 karakter.');
      return;
    }
    if (!ownerPassword) {
      setActionError('Password akun Owner wajib dimasukkan untuk otorisasi koreksi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await transactionsApi.correctSale(sale.id, {
        ownerPassword,
        reason: reason.trim(),
        expectedVersion: sale.version || 1,
        items: editItems.map((it) => ({
          productId: it.productId,
          productName: it.productName,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
          itemHPP: Number(it.itemHPP || 0),
          notes: it.notes
        })),
        discountAmount: computedEditDiscount,
        paymentMethod: editPaymentMethod,
        customerName: editCustomerName.trim() || undefined,
        tableNumber: editTableNumber.trim() || undefined
      });
      setOwnerPassword('');
      setActionSuccess(res.message || 'Transaksi berhasil dikoreksi.');
      setMode('DETAIL');
      await loadDetail(sale.id);
      onMutated();
    } catch (err: any) {
      setActionError(err.message || 'Gagal menyimpan koreksi transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sale) return;
    setActionError(null);
    setActionSuccess(null);

    if (reason.trim().length < 5) {
      setActionError('Alasan void transaksi wajib diisi minimal 5 karakter.');
      return;
    }
    if (!ownerPassword) {
      setActionError('Password akun Owner wajib dimasukkan untuk membatalkan (Void) transaksi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await transactionsApi.voidSale(sale.id, {
        ownerPassword,
        reason: reason.trim(),
        expectedVersion: sale.version || 1,
        restockIngredients: voidRestock
      });
      setOwnerPassword('');
      setActionSuccess(res.message || 'Transaksi berhasil di-VOID.');
      setMode('DETAIL');
      await loadDetail(sale.id);
      onMutated();
    } catch (err: any) {
      setActionError(err.message || 'Gagal melakukan void transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sale) return;
    setActionError(null);
    setActionSuccess(null);

    const amt = Number(refundAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setActionError('Nominal refund harus lebih besar dari Rp 0.');
      return;
    }
    if (amt > remainingRefundable) {
      setActionError(`Nominal refund melebihi sisa nilai transaksi (${formatIDR(remainingRefundable)}).`);
      return;
    }
    if (reason.trim().length < 5) {
      setActionError('Alasan refund wajib diisi minimal 5 karakter.');
      return;
    }
    if (!ownerPassword) {
      setActionError('Password akun Owner wajib dimasukkan untuk otorisasi refund.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await transactionsApi.refundSale(sale.id, {
        ownerPassword,
        reason: reason.trim(),
        amount: amt,
        method: refundMethod,
        markCompleted: refundMarkCompleted,
        restockItems: refundRestock,
        returnedItems: refundRestock
          ? sale.items.map((it) => ({ productId: it.productId, quantity: it.quantity }))
          : [],
        expectedVersion: sale.version || 1
      });
      setOwnerPassword('');
      setActionSuccess(res.message || 'Refund berhasil dicatat.');
      setMode('DETAIL');
      setSubTab('PAYMENTS');
      await loadDetail(sale.id);
      onMutated();
    } catch (err: any) {
      setActionError(err.message || 'Gagal memproses refund.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompletePendingRefund = async (refundId: string) => {
    if (!sale || !completeRefundPassword) {
      setActionError('Masukkan password akun Owner untuk mengonfirmasi dana telah dikembalikan.');
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await transactionsApi.completeSaleRefund(sale.id, refundId, {
        ownerPassword: completeRefundPassword
      });
      setCompletingRefundId(null);
      setCompleteRefundPassword('');
      setActionSuccess(res.message || 'Status refund diperbarui menjadi SELESAI.');
      await loadDetail(sale.id);
      onMutated();
    } catch (err: any) {
      setActionError(err.message || 'Gagal mengonfirmasi penyelesaian refund.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(saleId)}
      onClose={onClose}
      kicker={mode === 'DETAIL' ? 'Detail Transaksi Penjualan' : mode === 'CORRECT' ? 'Otorisasi Koreksi Owner' : mode === 'VOID' ? 'Pembatalan Transaksi (Void)' : 'Pengembalian Dana (Refund)'}
      title={sale ? sale.orderNumber : 'Memuat Transaksi...'}
      subtitle={sale ? `${sale.outletName || sale.outletId} · Kasir: ${sale.employeeName} · v${sale.version || 1}` : undefined}
      maxWidth="3xl"
    >
      {loading && (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-brand">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="text-xs font-semibold">Memuat rincian transaksi & audit trail...</span>
        </div>
      )}

      {!loading && error && (
        <div className="p-4 rounded-xl bg-danger/10 border border-danger-ink/25 text-xs font-semibold text-danger-ink">
          {error}
        </div>
      )}

      {!loading && sale && (
        <div className="space-y-4">
          {actionSuccess && (
            <div className="p-3 rounded-xl bg-ok/10 border border-ok-ink/25 text-xs font-semibold text-ok-ink flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{actionSuccess}</span>
            </div>
          )}

          {actionError && (
            <div className="p-3 rounded-xl bg-danger/10 border border-danger-ink/25 text-xs font-semibold text-danger-ink flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{actionError}</span>
            </div>
          )}

          {/* ==================== MODE: DETAIL ==================== */}
          {mode === 'DETAIL' && (
            <>
              {/* Header Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
                <div className="flex flex-wrap items-center gap-3">
                  <SaleStatusLabel status={sale.transactionStatus} />
                  <span className="text-xs text-muted font-mono tabular-nums">
                    {formatDateTime(sale.createdAt)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onReprintOrder(sale)}
                    leftIcon={<Printer className="w-3.5 h-3.5" />}
                    className="min-h-[40px]"
                  >
                    Cetak Struk
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => downloadSaleReceiptPDF(sale, tenantName, currentUserName)}
                    leftIcon={<FileDown className="w-3.5 h-3.5" />}
                    className="min-h-[40px]"
                  >
                    Unduh PDF
                  </Button>

                  {isOwner && !isVoided && (
                    <>
                      <Button
                        size="sm"
                        variant="accent"
                        onClick={openCorrectMode}
                        leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                        className="min-h-[40px]"
                      >
                        Koreksi
                      </Button>
                      {remainingRefundable > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={openRefundMode}
                          leftIcon={<RotateCcw className="w-3.5 h-3.5 text-danger-ink" />}
                          className="min-h-[40px] border-danger-ink/30 text-danger-ink hover:bg-danger/5"
                        >
                          Refund
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={openVoidMode}
                        leftIcon={<Ban className="w-3.5 h-3.5" />}
                        className="min-h-[40px]"
                      >
                        Void
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {isVoided && sale.voidReason && (
                <div className="p-3 rounded-xl bg-danger/8 border border-danger-ink/25 text-xs text-danger-ink">
                  <span className="font-bold">Transaksi Dibatalkan (VOID):</span> {sale.voidReason}
                  {sale.voidedAt && ` (${formatDateTime(sale.voidedAt)})`}
                </div>
              )}

              {/* Sub-navigation tabs */}
              <div className="flex items-center gap-1 border-b border-line">
                <button
                  type="button"
                  onClick={() => setSubTab('SUMMARY')}
                  className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    subTab === 'SUMMARY'
                      ? 'border-strong text-ink'
                      : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Rincian Produk</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('PAYMENTS')}
                  className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    subTab === 'PAYMENTS'
                      ? 'border-strong text-ink'
                      : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Pembayaran & Refund ({(detail?.payments.length || 0) + (detail?.refunds.length || 0)})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('HISTORY')}
                  className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    subTab === 'HISTORY'
                      ? 'border-strong text-ink'
                      : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Histori Perubahan ({detail?.auditTrails.length || 0})</span>
                </button>
              </div>

              {/* Tab 1: Summary & Items */}
              {subTab === 'SUMMARY' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-canvas p-3.5 rounded-xl border border-line">
                    <div>
                      <div className="text-[11px] text-muted">Pelanggan / Meja</div>
                      <div className="font-bold text-ink mt-0.5">
                        {sale.customerName || 'Walk-in'} {sale.tableNumber ? `(Meja ${sale.tableNumber})` : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">Tipe Pesanan</div>
                      <div className="font-bold text-ink mt-0.5">
                        {sale.orderType === 'DINE_IN' ? 'Dine In' : 'Take Away'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">Metode Bayar</div>
                      <div className="font-bold text-ink mt-0.5">
                        {sale.paymentMethod} · {sale.paymentStatus}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">Kasir</div>
                      <div className="font-bold text-ink mt-0.5">{sale.employeeName}</div>
                    </div>
                  </div>

                  {/* Items table */}
                  <div className="border border-line rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-canvas text-muted font-bold border-b border-line">
                        <tr>
                          <th className="px-3 py-2.5">Produk</th>
                          <th className="px-3 py-2.5 text-center">Qty</th>
                          <th className="px-3 py-2.5 text-right">Harga Satuan</th>
                          <th className="px-3 py-2.5 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {(sale.items || []).map((it, idx) => (
                          <tr key={`${it.productId}_${idx}`}>
                            <td className="px-3 py-2.5 font-semibold text-ink">
                              <div>{it.productName}</div>
                              {it.notes && <div className="text-[11px] text-muted font-normal">{it.notes}</div>}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono tabular-nums">{it.quantity}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {formatIDR(Number(it.unitPrice ?? it.basePrice ?? 0))}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold font-mono tabular-nums text-ink">
                              {formatIDR(it.itemTotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Totals breakdown */}
                  <div className="bg-canvas p-4 rounded-xl border border-line space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted">Subtotal</span>
                      <span className="font-mono tabular-nums font-semibold">{formatIDR(sale.subtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Diskon</span>
                      <span className="font-mono tabular-nums font-semibold text-danger-ink">
                        -{formatIDR(sale.discountAmount || 0)}
                      </span>
                    </div>
                    {(sale.taxAmount || 0) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-muted">Pajak</span>
                        <span className="font-mono tabular-nums font-semibold">{formatIDR(sale.taxAmount)}</span>
                      </div>
                    )}
                    {(sale.serviceChargeAmount || 0) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-muted">Biaya Layanan</span>
                        <span className="font-mono tabular-nums font-semibold">{formatIDR(sale.serviceChargeAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between pt-2 border-t border-line text-sm font-black text-ink">
                      <span>Total Transaksi</span>
                      <span className="font-mono tabular-nums">{formatIDR(sale.totalAmount)}</span>
                    </div>
                    {(sale.refundedAmount || 0) > 0 && (
                      <>
                        <div className="flex justify-between text-danger-ink font-bold">
                          <span>Total Refund Selesai</span>
                          <span className="font-mono tabular-nums">-{formatIDR(sale.refundedAmount || 0)}</span>
                        </div>
                        <div className="flex justify-between text-ok-ink font-black">
                          <span>Nilai Bersih Akhir</span>
                          <span className="font-mono tabular-nums">{formatIDR(remainingRefundable)}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 2: Payments, Refunds & Stock Impact */}
              {subTab === 'PAYMENTS' && (
                <div className="space-y-4 text-xs">
                  <div>
                    <h4 className="font-extrabold text-ink mb-2">Catatan Pembayaran & Rekonsiliasi</h4>
                    {detail.payments.length === 0 ? (
                      <p className="text-muted bg-canvas p-3 rounded-xl border border-line">
                        Pembayaran awal {sale.paymentMethod} sebesar {formatIDR(sale.totalAmount)} ({sale.paymentStatus}).
                      </p>
                    ) : (
                      <div className="divide-y divide-line border border-line rounded-xl">
                        {detail.payments.map((p) => (
                          <div key={p.id} className="p-3 flex items-center justify-between gap-2">
                            <div>
                              <div className="font-bold text-ink">
                                {p.method} · <span className="text-muted">{p.status}</span>
                              </div>
                              <div className="text-[11px] text-muted">
                                {p.reference || 'Pembayaran transaksi'} · {formatDateTime(p.createdAt)}
                              </div>
                            </div>
                            <div
                              className={`font-mono font-black tabular-nums ${
                                p.amount < 0 ? 'text-danger-ink' : 'text-ok-ink'
                              }`}
                            >
                              {p.amount >= 0 ? `+${formatIDR(p.amount)}` : formatIDR(p.amount)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h4 className="font-extrabold text-ink mb-2">Histori Refund Pelanggan</h4>
                    {detail.refunds.length === 0 ? (
                      <p className="text-muted bg-canvas p-3 rounded-xl border border-line">
                        Belum ada pengembalian dana (refund) pada transaksi ini.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {detail.refunds.map((rf) => (
                          <div key={rf.id} className="p-3.5 rounded-xl border border-line bg-canvas space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="font-black text-danger-ink font-mono tabular-nums">
                                  -{formatIDR(rf.amount)} ({rf.method})
                                </div>
                                <div className="text-[11px] text-muted mt-0.5">
                                  Alasan: {rf.reason} · Diproses oleh {rf.processedByName}
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-black ${
                                  rf.status === 'COMPLETED' ? 'text-ok-ink' : 'text-warn'
                                }`}
                              >
                                {rf.status === 'COMPLETED' ? 'DANA DIKEMBALIKAN' : 'MENUNGGU PENCAIRAN'}
                              </span>
                            </div>

                            {isOwner && rf.status === 'PENDING' && (
                              <div className="pt-2 border-t border-line">
                                {completingRefundId === rf.id ? (
                                  <div className="flex flex-col sm:flex-row gap-2">
                                    <input
                                      type="password"
                                      placeholder="Masukkan password akun Owner..."
                                      value={completeRefundPassword}
                                      onChange={(e) => setCompleteRefundPassword(e.target.value)}
                                      className="flex-1 px-3 py-2 rounded-lg border border-line bg-surface text-xs"
                                    />
                                    <Button
                                      size="sm"
                                      variant="success"
                                      isLoading={submitting}
                                      onClick={() => handleCompletePendingRefund(rf.id)}
                                    >
                                      Konfirmasi Selesai
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setCompletingRefundId(null);
                                        setCompleteRefundPassword('');
                                      }}
                                    >
                                      Batal
                                    </Button>
                                  </div>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setCompletingRefundId(rf.id)}
                                  >
                                    Konfirmasi Dana Sudah Dikembalikan
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {detail.stockMovements.length > 0 && (
                    <div>
                      <h4 className="font-extrabold text-ink mb-2">Mutasi Stok Bahan Baku Terkait</h4>
                      <div className="divide-y divide-line border border-line rounded-xl">
                        {detail.stockMovements.map((m) => (
                          <div key={m.id} className="p-2.5 flex items-center justify-between gap-2">
                            <div>
                              <div className="font-bold text-ink">{m.ingredientName}</div>
                              <div className="text-[11px] text-muted">{m.reason}</div>
                            </div>
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                m.quantityChange >= 0 ? 'text-ok-ink' : 'text-danger-ink'
                              }`}
                            >
                              {m.quantityChange >= 0 ? `+${m.quantityChange}` : m.quantityChange}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Change History / Audit Trail */}
              {subTab === 'HISTORY' && (
                <div className="space-y-2.5 text-xs">
                  {detail.auditTrails.length === 0 ? (
                    <div className="p-6 text-center text-muted bg-canvas rounded-xl border border-line">
                      Belum ada histori koreksi atau pembatalan pada transaksi ini.
                    </div>
                  ) : (
                    detail.auditTrails.map((a) => (
                      <div key={a.id} className="p-3.5 rounded-xl border border-line bg-canvas space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AuditActivityLabel activity={a.activityType} />
                            <span className="text-muted">·</span>
                            <span className="font-bold text-ink">
                              {a.userName} ({a.userRole})
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-muted tabular-nums">
                            {formatDateTime(a.createdAt)}
                          </span>
                        </div>
                        {a.reason && (
                          <div className="text-ink">
                            <span className="font-bold">Alasan:</span> {a.reason}
                          </div>
                        )}
                        <div className="text-[10px] text-muted font-mono">Request ID: {a.requestId}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}

          {/* ==================== MODE: CORRECT (OWNER ONLY) ==================== */}
          {mode === 'CORRECT' && isOwner && (
            <form onSubmit={handleCorrectSubmit} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-canvas border border-accent/50 text-ink flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Koreksi Transaksi dengan Otorisasi Password Owner</div>
                  <p className="text-[11px] text-muted mt-0.5">
                    Perubahan jumlah produk akan otomatis menyesuaikan stok bahan baku sesuai resep, merekonsiliasi selisih pembayaran, dan mencatat snapshot sebelum/sesudah ke Audit Trail.
                  </p>
                </div>
              </div>

              {/* Editable items list */}
              <div className="space-y-2">
                <div className="font-extrabold text-ink">Daftar Item (Sebelum vs Sesudah)</div>
                <div className="divide-y divide-line border border-line rounded-xl">
                  {editItems.map((it, idx) => {
                    const orig = sale.items.find((o) => o.productId === it.productId);
                    return (
                      <div key={`${it.productId}_${idx}`} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-ink">{it.productName}</div>
                          {orig && (
                            <div className="text-[11px] text-muted">
                              Sebelumnya: {orig.quantity}x @ {formatIDR(Number(orig.unitPrice ?? orig.basePrice ?? 0))}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center border border-line rounded-lg bg-surface">
                            <button
                              type="button"
                              onClick={() =>
                                setEditItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, quantity: Math.max(1, row.quantity - 1) } : row
                                  )
                                )
                              }
                              className="p-2 hover:bg-canvas cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={it.quantity}
                              onChange={(e) =>
                                setEditItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) } : row
                                  )
                                )
                              }
                              className="w-12 text-center font-mono font-bold text-xs focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setEditItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, quantity: row.quantity + 1 } : row
                                  )
                                )
                              }
                              className="p-2 hover:bg-canvas cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <input
                            type="number"
                            min={0}
                            value={it.unitPrice}
                            onChange={(e) =>
                              setEditItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, unitPrice: Math.max(0, Number(e.target.value) || 0) } : row
                                )
                              )
                            }
                            className="w-28 px-2.5 py-2 rounded-lg border border-line text-right font-mono font-bold"
                            aria-label="Harga satuan"
                          />

                          {editItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setEditItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-2 rounded-lg text-danger-ink hover:bg-danger/10 cursor-pointer"
                              title="Hapus item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label="Diskon (Rp)"
                  type="number"
                  min={0}
                  value={editDiscount}
                  onChange={(e) => setEditDiscount(e.target.value)}
                />
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Metode Pembayaran</label>
                  <select
                    value={editPaymentMethod}
                    onChange={(e) => setEditPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full h-10 px-3 rounded-xl border border-line bg-surface text-xs font-semibold"
                  >
                    <option value="CASH">Tunai (CASH)</option>
                    <option value="QRIS">QRIS</option>
                    <option value="DEBIT">Debit</option>
                    <option value="E_WALLET">E-Wallet</option>
                    <option value="TRANSFER">Transfer Bank</option>
                  </select>
                </div>
                <Input
                  label="Nama Pelanggan"
                  value={editCustomerName}
                  onChange={(e) => setEditCustomerName(e.target.value)}
                  placeholder="Opsional"
                />
              </div>

              {/* Impact comparison box */}
              <div className="p-3.5 rounded-xl bg-canvas border border-line grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-2 text-left sm:text-center">
                <div className="min-w-0 flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-muted">Total Sebelumnya</div>
                  <div className="font-mono font-bold text-sm tabular-nums sm:mt-0.5 truncate">{formatIDR(sale.totalAmount)}</div>
                </div>
                <div className="min-w-0 flex sm:block items-center justify-between gap-2 border-t sm:border-t-0 border-line/70 pt-2 sm:pt-0">
                  <div className="text-[11px] text-muted">Total Setelah Koreksi</div>
                  <div className="font-mono font-black text-sm text-ink tabular-nums sm:mt-0.5 truncate">
                    {formatIDR(computedEditTotal)}
                  </div>
                </div>
                <div className="min-w-0 flex sm:block items-center justify-between gap-2 border-t sm:border-t-0 border-line/70 pt-2 sm:pt-0">
                  <div className="text-[11px] text-muted">Selisih Rekonsiliasi</div>
                  <div
                    className={`font-mono font-black text-sm tabular-nums sm:mt-0.5 truncate ${
                      totalDelta > 0 ? 'text-ok-ink' : totalDelta < 0 ? 'text-danger-ink' : 'text-muted'
                    }`}
                  >
                    {totalDelta > 0 ? `+${formatIDR(totalDelta)}` : formatIDR(totalDelta)}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">
                  Alasan Koreksi <span className="text-danger-ink">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Jelaskan alasan koreksi (minimal 5 karakter), misal: Kasir salah input jumlah cup dari 3 ke 2..."
                  className="w-full px-3 py-2 rounded-xl border border-line text-xs focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <Input
                label="Password Akun Owner (Bukan PIN Kasir)"
                type="password"
                required
                autoComplete="current-password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder="Masukkan password login akun Owner Anda"
              />

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-line">
                <Button variant="secondary" onClick={() => setMode('DETAIL')} className="min-h-[44px]">
                  Batal
                </Button>
                <Button type="submit" variant="primary" isLoading={submitting} className="min-h-[44px]">
                  Verifikasi & Simpan Koreksi
                </Button>
              </div>
            </form>
          )}

          {/* ==================== MODE: VOID (OWNER ONLY) ==================== */}
          {mode === 'VOID' && isOwner && (
            <form onSubmit={handleVoidSubmit} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-danger/8 border border-danger-ink/25 text-danger-ink">
                <div className="font-bold">Peringatan Pembatalan Transaksi (VOID)</div>
                <p className="mt-1 text-[11px]">
                  Transaksi <span className="font-mono font-bold">{sale.orderNumber}</span> senilai{' '}
                  <span className="font-mono font-bold">{formatIDR(sale.totalAmount)}</span> akan ditandai{' '}
                  <strong>VOIDED</strong> tanpa menghapus data historis, dikeluarkan dari laporan omzet, dan tidak dapat dikoreksi lagi.
                </p>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-canvas border border-line cursor-pointer">
                <input
                  type="checkbox"
                  checked={voidRestock}
                  onChange={(e) => setVoidRestock(e.target.checked)}
                  className="mt-0.5"
                />
                <div>
                  <div className="font-bold text-ink">Kembalikan stok bahan baku sesuai resep</div>
                  <div className="text-[11px] text-muted">
                    Nonaktifkan jika minuman/produk sudah terlanjur dibuat dan tidak dapat dikembalikan ke stok.
                  </div>
                </div>
              </label>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">
                  Alasan Void <span className="text-danger-ink">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Transaksi duplikat karena kasir menekan bayar dua kali"
                  className="w-full px-3 py-2 rounded-xl border border-line text-xs focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <Input
                label="Password Akun Owner (Bukan PIN Kasir)"
                type="password"
                required
                autoComplete="current-password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder="Masukkan password login akun Owner Anda"
              />

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-line">
                <Button variant="secondary" onClick={() => setMode('DETAIL')} className="min-h-[44px]">
                  Kembali
                </Button>
                <Button type="submit" variant="danger" isLoading={submitting} className="min-h-[44px]">
                  Konfirmasi Void Transaksi
                </Button>
              </div>
            </form>
          )}

          {/* ==================== MODE: REFUND (OWNER ONLY) ==================== */}
          {mode === 'REFUND' && isOwner && (
            <form onSubmit={handleRefundSubmit} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-canvas border border-line">
                <div className="font-bold text-ink">Pengembalian Dana Pelanggan (Refund Penuh / Sebagian)</div>
                <div className="text-[11px] text-muted mt-0.5">
                  Sisa nominal yang dapat di-refund:{' '}
                  <span className="font-mono font-black text-ink">{formatIDR(remainingRefundable)}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Nominal Refund (Rp)"
                  type="number"
                  min={1}
                  max={remainingRefundable}
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                />
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Metode Pengembalian Dana</label>
                  <select
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                    className="w-full h-10 px-3 rounded-xl border border-line bg-surface text-xs font-semibold"
                  >
                    <option value="CASH">Tunai (CASH)</option>
                    <option value="TRANSFER">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="E_WALLET">E-Wallet</option>
                    <option value="DEBIT">Debit</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-canvas border border-line cursor-pointer">
                  <input
                    type="checkbox"
                    checked={refundMarkCompleted}
                    onChange={(e) => setRefundMarkCompleted(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-bold text-ink">Dana sudah benar-benar dikembalikan ke pelanggan</div>
                    <div className="text-[11px] text-muted">
                      Jika tidak dicentang, refund dicatat sebagai PENDING dan belum memotong omzet sampai dikonfirmasi selesai.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-canvas border border-line cursor-pointer">
                  <input
                    type="checkbox"
                    checked={refundRestock}
                    onChange={(e) => setRefundRestock(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-bold text-ink">Kembalikan stok bahan baku ke inventaris</div>
                    <div className="text-[11px] text-muted">
                      Aktifkan hanya untuk produk kemasan/siap jual yang masih layak masuk stok kembali.
                    </div>
                  </div>
                </label>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">
                  Alasan Refund <span className="text-danger-ink">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Pelanggan membatalkan 1 item pastry sebelum disajikan"
                  className="w-full px-3 py-2 rounded-xl border border-line text-xs focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <Input
                label="Password Akun Owner (Bukan PIN Kasir)"
                type="password"
                required
                autoComplete="current-password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder="Masukkan password login akun Owner Anda"
              />

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-line">
                <Button variant="secondary" onClick={() => setMode('DETAIL')} className="min-h-[44px]">
                  Kembali
                </Button>
                <Button type="submit" variant="danger" isLoading={submitting} className="min-h-[44px]">
                  Proses Refund
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
};
