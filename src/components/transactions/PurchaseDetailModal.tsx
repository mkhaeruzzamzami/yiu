import React, { useEffect, useState } from 'react';
import {
  FileDown,
  PackageCheck,
  CreditCard,
  Edit3,
  Ban,
  History,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  Lock,
  Truck,
  Plus,
  Trash2
} from 'lucide-react';
import { Modal, Button, Input } from '../common';
import { transactionsApi, type PurchaseDetailResponse } from '../../services/transactionsApi';
import { formatDateTime, formatIDR } from '../../utils/formatters';
import {
  AuditActivityLabel,
  PurchasePaymentStatusLabel,
  PurchaseReceivingStatusLabel,
  PurchaseTxStatusLabel,
  downloadPurchaseInvoicePDF
} from './statusHelpers';
import type { Ingredient, PaymentMethod, UnitType, UserRole } from '../../types';
import { INGREDIENT_UNIT_GROUPS } from '../../shared/units';

interface PurchaseDetailModalProps {
  purchaseId: string | null;
  userRole: UserRole;
  ingredients: Ingredient[];
  tenantName?: string;
  currentUserName?: string;
  onClose: () => void;
  onMutated: () => void;
}

type ModalMode = 'DETAIL' | 'RECEIVE' | 'PAY' | 'CORRECT' | 'CANCEL';
type DetailSubTab = 'ITEMS' | 'PAYMENTS' | 'HISTORY';

interface EditablePurchaseLine {
  id?: string;
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
}

export const PurchaseDetailModal: React.FC<PurchaseDetailModalProps> = ({
  purchaseId,
  userRole,
  ingredients,
  tenantName,
  currentUserName,
  onClose,
  onMutated
}) => {
  const isOwner = userRole === 'OWNER';
  const canOperate = userRole === 'OWNER' || userRole === 'ADMIN';

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [detail, setDetail] = useState<PurchaseDetailResponse | null>(null);
  const [mode, setMode] = useState<ModalMode>('DETAIL');
  const [subTab, setSubTab] = useState<DetailSubTab>('ITEMS');

  // Receive form state
  const [receiveQtyMap, setReceiveQtyMap] = useState<Record<string, string>>({});
  const [receiveNotes, setReceiveNotes] = useState('');

  // Payment form state
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('TRANSFER');
  const [payReference, setPayReference] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Owner Correction & Cancel state
  const [ownerPassword, setOwnerPassword] = useState('');
  const [reason, setReason] = useState('');
  const [cancelMode, setCancelMode] = useState<'CANCEL' | 'RETURN'>('CANCEL');

  const [editSupplierName, setEditSupplierName] = useState('');
  const [editSupplierInvoice, setEditSupplierInvoice] = useState('');
  const [editDiscount, setEditDiscount] = useState('0');
  const [editTax, setEditTax] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [editItems, setEditItems] = useState<EditablePurchaseLine[]>([]);

  const loadDetail = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await transactionsApi.getPurchaseDetail(id);
      setDetail(data);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat detail pembelian bahan baku.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (purchaseId) {
      setMode('DETAIL');
      setSubTab('ITEMS');
      setActionError(null);
      setActionSuccess(null);
      setOwnerPassword('');
      setReason('');
      loadDetail(purchaseId);
    } else {
      setDetail(null);
    }
  }, [purchaseId]);

  const purchase = detail?.purchase;
  const isClosed =
    purchase?.transactionStatus === 'CANCELLED' || purchase?.transactionStatus === 'RETURNED';

  const openReceiveMode = () => {
    if (!purchase) return;
    const init: Record<string, string> = {};
    for (const it of purchase.items || []) {
      const rem = Math.max(0, Number(it.quantity) - Number(it.receivedQuantity || 0));
      init[it.id] = rem > 0 ? String(rem) : '0';
    }
    setReceiveQtyMap(init);
    setReceiveNotes('');
    setActionError(null);
    setActionSuccess(null);
    setMode('RECEIVE');
  };

  const openPayMode = () => {
    if (!purchase) return;
    setPayAmount(String(purchase.remainingDebt || 0));
    setPayMethod((purchase.paymentMethod as PaymentMethod) || 'TRANSFER');
    setPayReference('');
    setPayNotes('');
    setActionError(null);
    setActionSuccess(null);
    setMode('PAY');
  };

  const openCorrectMode = () => {
    if (!purchase) return;
    setEditSupplierName(purchase.supplierName);
    setEditSupplierInvoice(purchase.supplierInvoiceNumber || '');
    setEditDiscount(String(purchase.discountAmount || 0));
    setEditTax(String(purchase.taxAmount || 0));
    setEditNotes(purchase.notes || '');
    setEditItems(
      (purchase.items || []).map((it) => ({
        id: it.id,
        ingredientId: it.ingredientId,
        ingredientName: it.ingredientName,
        quantity: it.quantity,
        unit: it.unit,
        unitPrice: it.unitPrice
      }))
    );
    setOwnerPassword('');
    setReason('');
    setActionError(null);
    setActionSuccess(null);
    setMode('CORRECT');
  };

  const openCancelMode = () => {
    if (!purchase) return;
    const hasReceived = purchase.receivingStatus !== 'PENDING';
    setCancelMode(hasReceived ? 'RETURN' : 'CANCEL');
    setOwnerPassword('');
    setReason('');
    setActionError(null);
    setActionSuccess(null);
    setMode('CANCEL');
  };

  const handleReceiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchase) return;
    setActionError(null);

    const entries = Object.entries(receiveQtyMap)
      .map(([purchaseItemId, raw]) => ({ purchaseItemId, receivedQuantity: Number(raw) }))
      .filter((x) => Number.isFinite(x.receivedQuantity) && x.receivedQuantity > 0);

    if (entries.length === 0) {
      setActionError('Masukkan minimal 1 item dengan jumlah penerimaan lebih besar dari 0.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await transactionsApi.receivePurchase(purchase.id, {
        items: entries,
        notes: receiveNotes.trim() || undefined
      });
      setActionSuccess(res.message || 'Penerimaan barang berhasil dicatat dan stok bahan baku diperbarui.');
      setMode('DETAIL');
      await loadDetail(purchase.id);
      onMutated();
    } catch (err: any) {
      setActionError(err.message || 'Gagal mencatat penerimaan barang.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchase) return;
    setActionError(null);

    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setActionError('Nominal pembayaran harus lebih besar dari Rp 0.');
      return;
    }
    if (amt > Number(purchase.remainingDebt || 0)) {
      setActionError(`Nominal pembayaran melebihi sisa utang (${formatIDR(purchase.remainingDebt)}).`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await transactionsApi.recordPurchasePayment(purchase.id, {
        amount: amt,
        paymentMethod: payMethod,
        reference: payReference.trim() || undefined,
        notes: payNotes.trim() || undefined
      });
      setActionSuccess(res.message || 'Pembayaran supplier berhasil dicatat.');
      setMode('DETAIL');
      setSubTab('PAYMENTS');
      await loadDetail(purchase.id);
      onMutated();
    } catch (err: any) {
      setActionError(err.message || 'Gagal mencatat pembayaran supplier.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchase) return;
    setActionError(null);

    if (editItems.length === 0) {
      setActionError('Minimal 1 item bahan baku wajib ada pada transaksi pembelian.');
      return;
    }
    if (reason.trim().length < 5) {
      setActionError('Alasan koreksi wajib diisi minimal 5 karakter.');
      return;
    }
    if (!ownerPassword) {
      setActionError('Password akun Owner wajib dimasukkan.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await transactionsApi.correctPurchase(purchase.id, {
        ownerPassword,
        reason: reason.trim(),
        expectedVersion: purchase.version || 1,
        supplierName: editSupplierName.trim(),
        supplierInvoiceNumber: editSupplierInvoice.trim() || undefined,
        discountAmount: Math.max(0, Number(editDiscount) || 0),
        taxAmount: Math.max(0, Number(editTax) || 0),
        notes: editNotes.trim() || undefined,
        items: editItems.map((it) => ({
          id: it.id,
          ingredientId: it.ingredientId,
          quantity: Number(it.quantity),
          unit: it.unit,
          unitPrice: Number(it.unitPrice)
        }))
      });
      setOwnerPassword('');
      setActionSuccess(res.message || 'Koreksi pembelian berhasil disimpan.');
      setMode('DETAIL');
      await loadDetail(purchase.id);
      onMutated();
    } catch (err: any) {
      setActionError(err.message || 'Gagal menyimpan koreksi pembelian.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchase) return;
    setActionError(null);

    if (reason.trim().length < 5) {
      setActionError('Alasan pembatalan/retur wajib diisi minimal 5 karakter.');
      return;
    }
    if (!ownerPassword) {
      setActionError('Password akun Owner wajib dimasukkan.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await transactionsApi.cancelPurchase(purchase.id, {
        ownerPassword,
        reason: reason.trim(),
        mode: cancelMode,
        expectedVersion: purchase.version || 1
      });
      setOwnerPassword('');
      setActionSuccess(res.message || 'Transaksi pembelian berhasil dibatalkan/diretur.');
      setMode('DETAIL');
      await loadDetail(purchase.id);
      onMutated();
    } catch (err: any) {
      setActionError(err.message || 'Gagal membatalkan transaksi pembelian.');
    } finally {
      setSubmitting(false);
    }
  };

  const outletIngredients = purchase
    ? ingredients.filter((i) => i.outletId === purchase.outletId)
    : ingredients;

  const editSubtotal = editItems.reduce(
    (s, it) => s + Math.max(0, Number(it.quantity || 0)) * Math.max(0, Number(it.unitPrice || 0)),
    0
  );
  const editTotal = Math.max(0, editSubtotal - (Number(editDiscount) || 0) + (Number(editTax) || 0));

  return (
    <Modal
      isOpen={Boolean(purchaseId)}
      onClose={onClose}
      kicker={
        mode === 'DETAIL'
          ? 'Detail Pembelian Bahan Baku'
          : mode === 'RECEIVE'
          ? 'Penerimaan Barang ke Inventaris'
          : mode === 'PAY'
          ? 'Catat Pembayaran Supplier'
          : mode === 'CORRECT'
          ? 'Otorisasi Koreksi Pembelian (Owner)'
          : 'Pembatalan / Retur Pembelian'
      }
      title={purchase ? purchase.purchaseNumber : 'Memuat Pembelian...'}
      subtitle={
        purchase
          ? `${purchase.supplierName} · ${purchase.outletName || purchase.outletId} · v${purchase.version || 1}`
          : undefined
      }
      maxWidth="3xl"
    >
      {loading && (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-brand">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="text-xs font-semibold">Memuat rincian pembelian & histori pembayaran...</span>
        </div>
      )}

      {!loading && error && (
        <div className="p-4 rounded-xl bg-danger/10 border border-danger-ink/25 text-xs font-semibold text-danger-ink">
          {error}
        </div>
      )}

      {!loading && purchase && (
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
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
                <div className="flex flex-wrap items-center gap-3">
                  <PurchasePaymentStatusLabel status={purchase.paymentStatus} />
                  <span className="text-gray-300">·</span>
                  <PurchaseReceivingStatusLabel status={purchase.receivingStatus} />
                  <PurchaseTxStatusLabel status={purchase.transactionStatus} />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => downloadPurchaseInvoicePDF(purchase, tenantName, currentUserName)}
                    leftIcon={<FileDown className="w-3.5 h-3.5" />}
                    className="min-h-[40px]"
                  >
                    Unduh PDF
                  </Button>

                  {canOperate && !isClosed && purchase.receivingStatus !== 'RECEIVED' && (
                    <Button
                      size="sm"
                      variant="success"
                      onClick={openReceiveMode}
                      leftIcon={<PackageCheck className="w-3.5 h-3.5" />}
                      className="min-h-[40px]"
                    >
                      Terima Barang
                    </Button>
                  )}

                  {canOperate && !isClosed && purchase.remainingDebt > 0 && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={openPayMode}
                      leftIcon={<CreditCard className="w-3.5 h-3.5" />}
                      className="min-h-[40px]"
                    >
                      Bayar Supplier
                    </Button>
                  )}

                  {isOwner && !isClosed && (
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
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={openCancelMode}
                        leftIcon={<Ban className="w-3.5 h-3.5" />}
                        className="min-h-[40px]"
                      >
                        Batal / Retur
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {/* Tabs */}
              <div className="flex items-center gap-1 border-b border-line">
                <button
                  type="button"
                  onClick={() => setSubTab('ITEMS')}
                  className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    subTab === 'ITEMS'
                      ? 'border-strong text-ink'
                      : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Item & Penerimaan ({purchase.items.length})</span>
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
                  <span>Pembayaran Supplier ({purchase.payments?.length || 0})</span>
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

              {/* Tab 1: Items */}
              {subTab === 'ITEMS' && (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-canvas p-3.5 rounded-xl border border-line">
                    <div>
                      <div className="text-[11px] text-muted">Supplier</div>
                      <div className="font-bold text-ink mt-0.5">{purchase.supplierName}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">No. Invoice Supplier</div>
                      <div className="font-mono font-bold text-ink mt-0.5">
                        {purchase.supplierInvoiceNumber || '-'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">Tanggal Pembelian</div>
                      <div className="font-mono font-bold text-ink mt-0.5 tabular-nums">
                        {formatDateTime(purchase.purchaseDate)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">Outlet Penerima</div>
                      <div className="font-bold text-ink mt-0.5">
                        {purchase.outletName || purchase.outletId}
                      </div>
                    </div>
                  </div>

                  <div className="border border-line rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-canvas text-muted font-bold border-b border-line">
                        <tr>
                          <th className="px-3 py-2.5">Bahan Baku</th>
                          <th className="px-3 py-2.5 text-right">Dipesan</th>
                          <th className="px-3 py-2.5 text-right">Diterima</th>
                          <th className="px-3 py-2.5 text-right">Harga Beli</th>
                          <th className="px-3 py-2.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {purchase.items.map((it) => (
                          <tr key={it.id}>
                            <td className="px-3 py-2.5 font-bold text-ink">{it.ingredientName}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {it.quantity} {it.unit}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              <span
                                className={
                                  it.receivedQuantity >= it.quantity
                                    ? 'font-bold text-ok-ink'
                                    : it.receivedQuantity > 0
                                    ? 'font-bold text-warn'
                                    : 'text-muted'
                                }
                              >
                                {it.receivedQuantity} {it.unit}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {formatIDR(it.unitPrice)}/{it.unit}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-ink">
                              {formatIDR(Number(it.totalAmount ?? it.subtotal ?? 0))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="bg-canvas p-4 rounded-xl border border-line space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-muted">Subtotal</span>
                      <span className="font-mono font-semibold tabular-nums">{formatIDR(purchase.subtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Diskon</span>
                      <span className="font-mono font-semibold text-ok-ink tabular-nums">
                        -{formatIDR(purchase.discountAmount || 0)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Pajak</span>
                      <span className="font-mono font-semibold tabular-nums">{formatIDR(purchase.taxAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-line text-sm font-black text-ink">
                      <span>Total Pembelian</span>
                      <span className="font-mono tabular-nums">{formatIDR(purchase.totalAmount)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-ok-ink">
                      <span>Sudah Dibayar</span>
                      <span className="font-mono tabular-nums">{formatIDR(purchase.paidAmount)}</span>
                    </div>
                    <div className="flex justify-between font-black text-danger-ink">
                      <span>Sisa Utang Supplier</span>
                      <span className="font-mono tabular-nums">{formatIDR(purchase.remainingDebt)}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: Supplier Payments History */}
              {subTab === 'PAYMENTS' && (
                <div className="space-y-3 text-xs">
                  {(!purchase.payments || purchase.payments.length === 0) ? (
                    <div className="p-6 text-center text-muted bg-canvas rounded-xl border border-line">
                      Belum ada pembayaran yang dicatat ke supplier untuk pembelian ini.
                    </div>
                  ) : (
                    <div className="divide-y divide-line border border-line rounded-xl">
                      {purchase.payments.map((pay) => (
                        <div key={pay.id} className="p-3.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-ink">
                              {pay.paymentMethod} · <span className="text-muted">{pay.reference || 'Pembayaran Supplier'}</span>
                            </div>
                            <div className="text-[11px] text-muted mt-0.5">
                              Dicatat oleh {pay.recordedByName} · {formatDateTime(pay.paymentDate)}
                            </div>
                            {pay.notes && <div className="text-[11px] text-muted mt-0.5">{pay.notes}</div>}
                          </div>
                          <div className="font-mono font-black text-ok-ink tabular-nums">
                            {formatIDR(pay.amount)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Audit History */}
              {subTab === 'HISTORY' && (
                <div className="space-y-2.5 text-xs">
                  {detail.auditTrails.length === 0 ? (
                    <div className="p-6 text-center text-muted bg-canvas rounded-xl border border-line">
                      Belum ada catatan perubahan.
                    </div>
                  ) : (
                    detail.auditTrails.map((a) => (
                      <div key={a.id} className="p-3.5 rounded-xl border border-line bg-canvas space-y-1.5">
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
                            <span className="font-bold">Catatan:</span> {a.reason}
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

          {/* ==================== MODE: RECEIVE GOODS ==================== */}
          {mode === 'RECEIVE' && (
            <form onSubmit={handleReceiveSubmit} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-ok/8 border border-ok-ink/25 text-ok-ink">
                <div className="font-bold">Konfirmasi Penerimaan Barang Fisik</div>
                <p className="text-[11px] mt-0.5">
                  Stok bahan baku dan HPP rata-rata tertimbang (weighted average) hanya bertambah sejumlah kuantitas fisik yang diterima saat ini.
                </p>
              </div>

              <div className="divide-y divide-line border border-line rounded-xl">
                {purchase.items.map((it) => {
                  const remaining = Math.max(0, Number(it.quantity) - Number(it.receivedQuantity || 0));
                  return (
                    <div key={it.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-ink">{it.ingredientName}</div>
                        <div className="text-[11px] text-muted">
                          Dipesan: {it.quantity} {it.unit} · Sudah diterima: {it.receivedQuantity} {it.unit} · Sisa:{' '}
                          <strong className="text-ink">
                            {remaining} {it.unit}
                          </strong>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="any"
                          min={0}
                          max={remaining}
                          disabled={remaining <= 0}
                          value={receiveQtyMap[it.id] ?? '0'}
                          onChange={(e) =>
                            setReceiveQtyMap((prev) => ({ ...prev, [it.id]: e.target.value }))
                          }
                          className="w-28 h-10 px-3 rounded-lg border border-line text-right font-mono font-bold bg-surface disabled:bg-subtle"
                        />
                        <span className="text-xs font-bold text-muted w-10">{it.unit}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <Input
                label="Catatan Penerimaan (Opsional)"
                value={receiveNotes}
                onChange={(e) => setReceiveNotes(e.target.value)}
                placeholder="Misal: Diterima lengkap kondisi baik oleh kepala bar"
              />

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-line">
                <Button variant="secondary" onClick={() => setMode('DETAIL')} className="min-h-[44px]">
                  Batal
                </Button>
                <Button type="submit" variant="success" isLoading={submitting} className="min-h-[44px]">
                  Simpan Penerimaan & Tambah Stok
                </Button>
              </div>
            </form>
          )}

          {/* ==================== MODE: RECORD SUPPLIER PAYMENT ==================== */}
          {mode === 'PAY' && (
            <form onSubmit={handlePaySubmit} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-canvas border border-line flex items-center justify-between">
                <span className="font-bold text-muted">Sisa Utang Pembelian</span>
                <span className="font-mono font-black text-base text-danger-ink tabular-nums">
                  {formatIDR(purchase.remainingDebt)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Nominal Dibayar (Rp)"
                  type="number"
                  min={1}
                  max={purchase.remainingDebt}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                />
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Metode Pembayaran</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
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
                label="Nomor Referensi / Bukti Transfer (Opsional)"
                value={payReference}
                onChange={(e) => setPayReference(e.target.value)}
                placeholder="Contoh: TRF-BCA-20261119"
              />

              <Input
                label="Catatan Pembayaran (Opsional)"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Contoh: Pelunasan termin ke-2"
              />

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-line">
                <Button variant="secondary" onClick={() => setMode('DETAIL')} className="min-h-[44px]">
                  Batal
                </Button>
                <Button type="submit" variant="primary" isLoading={submitting} className="min-h-[44px]">
                  Simpan Pembayaran Supplier
                </Button>
              </div>
            </form>
          )}

          {/* ==================== MODE: OWNER CORRECTION ==================== */}
          {mode === 'CORRECT' && isOwner && (
            <form onSubmit={handleCorrectSubmit} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-canvas border border-accent/50 flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-ink">Koreksi Pembelian oleh Owner</div>
                  <p className="text-[11px] text-muted mt-0.5">
                    Histori pembayaran supplier sebelumnya tidak akan dihapus. Jika barang sudah diterima, perubahan jumlah atau harga beli akan otomatis menyesuaikan stok & valuasi HPP.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Nama Supplier"
                  required
                  value={editSupplierName}
                  onChange={(e) => setEditSupplierName(e.target.value)}
                />
                <Input
                  label="No. Invoice Supplier"
                  value={editSupplierInvoice}
                  onChange={(e) => setEditSupplierInvoice(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-ink">Daftar Item Bahan Baku</span>
                  {outletIngredients.length > 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const ing = outletIngredients[0];
                        if (!ing) return;
                        setEditItems((prev) => [
                          ...prev,
                          {
                            ingredientId: ing.id,
                            ingredientName: ing.name,
                            quantity: 1,
                            unit: ing.unit,
                            unitPrice: ing.costPerUnit || 0
                          }
                        ]);
                      }}
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                    >
                      Tambah Item
                    </Button>
                  )}
                </div>

                <div className="space-y-2">
                  {editItems.map((it, idx) => (
                    <div
                      key={`${it.id || 'new'}_${idx}`}
                      className="p-3 rounded-xl border border-line bg-canvas grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                    >
                      <div className="sm:col-span-5">
                        <label className="block text-[10px] font-bold text-muted mb-1">Bahan Baku</label>
                        <select
                          value={it.ingredientId}
                          onChange={(e) => {
                            const picked = outletIngredients.find((x) => x.id === e.target.value);
                            if (!picked) return;
                            setEditItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      ingredientId: picked.id,
                                      ingredientName: picked.name,
                                      unit: picked.unit
                                    }
                                  : row
                              )
                            );
                          }}
                          className="w-full h-9 px-2 rounded-lg border border-line bg-surface text-xs font-semibold"
                        >
                          {outletIngredients.map((ing) => (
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
                          value={it.quantity}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, quantity: Number(e.target.value) || 0 } : row
                              )
                            )
                          }
                          className="w-full h-9 px-2 rounded-lg border border-line bg-surface text-right font-mono font-bold"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold text-muted mb-1">Satuan</label>
                        <select
                          value={it.unit}
                          onChange={(e) =>
                            setEditItems((prev) =>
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
                        <label className="block text-[10px] font-bold text-muted mb-1">Harga / Satuan</label>
                        <input
                          type="number"
                          min={0}
                          value={it.unitPrice}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, unitPrice: Number(e.target.value) || 0 } : row
                              )
                            )
                          }
                          className="w-full h-9 px-2 rounded-lg border border-line bg-surface text-right font-mono font-bold"
                        />
                      </div>
                      <div className="sm:col-span-1 flex justify-end">
                        {editItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setEditItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-2 text-danger-ink hover:bg-danger/10 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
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
                <Input
                  label="Pajak (Rp)"
                  type="number"
                  min={0}
                  value={editTax}
                  onChange={(e) => setEditTax(e.target.value)}
                />
                <div className="p-2.5 rounded-xl bg-canvas border border-line flex flex-col justify-center">
                  <span className="text-[10px] text-muted font-bold">Total Setelah Koreksi</span>
                  <span className="font-mono font-black text-sm text-ink tabular-nums">
                    {formatIDR(editTotal)}
                  </span>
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
                  placeholder="Contoh: Koreksi harga beli biji kopi sesuai faktur asli supplier"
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

          {/* ==================== MODE: CANCEL / RETURN PURCHASE ==================== */}
          {mode === 'CANCEL' && isOwner && (
            <form onSubmit={handleCancelSubmit} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-danger/8 border border-danger-ink/25 text-danger-ink">
                <div className="font-bold">Pembatalan atau Retur Pembelian Supplier</div>
                <p className="text-[11px] mt-1">
                  Jika barang sudah diterima sebagian/penuh, stok bahan baku akan dikurangi kembali secara otomatis melalui stock movement retur.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCancelMode('CANCEL')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    cancelMode === 'CANCEL'
                      ? 'border-strong bg-canvas text-ink'
                      : 'border-line bg-surface text-muted'
                  }`}
                >
                  <div className="font-bold">Batalkan Pembelian (CANCEL)</div>
                  <div className="text-[11px] text-muted mt-0.5">Pembelian dibatalkan sebelum/sesudah pengiriman.</div>
                </button>
                <button
                  type="button"
                  onClick={() => setCancelMode('RETURN')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    cancelMode === 'RETURN'
                      ? 'border-strong bg-canvas text-ink'
                      : 'border-line bg-surface text-muted'
                  }`}
                >
                  <div className="font-bold">Retur ke Supplier (RETURN)</div>
                  <div className="text-[11px] text-muted mt-0.5">Barang dikembalikan ke supplier karena cacat/tidak sesuai.</div>
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">
                  Alasan Pembatalan / Retur <span className="text-danger-ink">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Kemasan susu rusak saat diterima sehingga diretur penuh ke supplier"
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
                  Konfirmasi {cancelMode === 'RETURN' ? 'Retur Supplier' : 'Pembatalan'}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
};
