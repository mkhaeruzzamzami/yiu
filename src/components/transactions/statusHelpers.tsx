import React from 'react';
import {
  CheckCircle2,
  XCircle,
  RotateCcw,
  Clock,
  AlertTriangle,
  PackageCheck,
  Truck,
  Ban,
  ShieldCheck
} from 'lucide-react';
import { exportToPDF } from '../../utils/exportDocuments';
import { formatDateTime, formatIDR } from '../../utils/formatters';
import type {
  Order,
  Purchase,
  PurchasePaymentStatus,
  PurchaseReceivingStatus,
  PurchaseTransactionStatus,
  SaleTransactionStatus,
  TransactionAuditActivityType
} from '../../types';

export const SaleStatusLabel: React.FC<{ status?: SaleTransactionStatus | string }> = ({ status }) => {
  const s = (status || 'COMPLETED').toUpperCase();
  if (s === 'VOIDED' || s === 'VOID') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-danger-ink">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Void / Batal</span>
      </span>
    );
  }
  if (s === 'REFUNDED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-danger-ink">
        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
        <span>Refund Penuh</span>
      </span>
    );
  }
  if (s === 'PARTIALLY_REFUNDED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-warn">
        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
        <span>Refund Sebagian</span>
      </span>
    );
  }
  if (s === 'CORRECTED' || s === 'EDITED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-brand">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>Dikoreksi</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ok-ink">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      <span>Selesai</span>
    </span>
  );
};

export const PurchasePaymentStatusLabel: React.FC<{ status: PurchasePaymentStatus | string }> = ({ status }) => {
  const s = status.toUpperCase();
  if (s === 'PAID') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ok-ink">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Lunas (PAID)</span>
      </span>
    );
  }
  if (s === 'PARTIAL') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-warn">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Sebagian (PARTIAL)</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-danger-ink">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
      <span>Belum Bayar (UNPAID)</span>
    </span>
  );
};

export const PurchaseReceivingStatusLabel: React.FC<{ status: PurchaseReceivingStatus | string }> = ({ status }) => {
  const s = status.toUpperCase();
  if (s === 'RECEIVED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ok-ink">
        <PackageCheck className="w-3.5 h-3.5 shrink-0" />
        <span>Diterima Penuh</span>
      </span>
    );
  }
  if (s === 'PARTIALLY_RECEIVED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-warn">
        <Truck className="w-3.5 h-3.5 shrink-0" />
        <span>Diterima Sebagian</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>Menunggu Barang</span>
    </span>
  );
};

export const PurchaseTxStatusLabel: React.FC<{ status: PurchaseTransactionStatus | string }> = ({ status }) => {
  const s = status.toUpperCase();
  if (s === 'CANCELLED') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-danger-ink">
        <Ban className="w-3 h-3 shrink-0" />
        <span>Dibatalkan</span>
      </span>
    );
  }
  if (s === 'RETURNED') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-danger-ink">
        <RotateCcw className="w-3 h-3 shrink-0" />
        <span>Retur Supplier</span>
      </span>
    );
  }
  return null;
};

export const AuditActivityLabel: React.FC<{ activity: TransactionAuditActivityType | string }> = ({ activity }) => {
  const map: Record<string, { label: string; color: string }> = {
    CREATE: { label: 'BUAT TRANSAKSI', color: 'text-ok-ink' },
    EDIT: { label: 'KOREKSI OWNER', color: 'text-brand' },
    VOID: { label: 'VOID / BATAL', color: 'text-danger-ink' },
    REFUND: { label: 'REFUND DANA', color: 'text-danger-ink' },
    PAYMENT: { label: 'PEMBAYARAN', color: 'text-ok-ink' },
    STOCK_ADJUSTMENT: { label: 'PENYESUAIAN STOK', color: 'text-warn' },
    ADJUSTMENT: { label: 'PENYESUAIAN', color: 'text-warn' }
  };
  const cfg = map[activity] || { label: activity, color: 'text-ink' };
  return <span className={`text-[11px] font-black tracking-wide uppercase ${cfg.color}`}>{cfg.label}</span>;
};

export function downloadSaleReceiptPDF(order: Order, tenantName?: string, generatedBy?: string): void {
  const refunded = Number(order.refundedAmount || 0);
  const netTotal = Math.max(0, Number(order.totalAmount || 0) - refunded);
  exportToPDF({
    filename: `struk-${order.orderNumber}`,
    title: `Struk Penjualan - ${order.orderNumber}`,
    subtitle: `Tanggal: ${formatDateTime(order.createdAt)} | Kasir: ${order.employeeName} | Status: ${order.transactionStatus || 'COMPLETED'}`,
    tenantName: tenantName || 'KHAEFLOW POS',
    outletName: order.outletName || order.outletId,
    generatedBy,
    summaryItems: [
      { label: 'Subtotal', value: formatIDR(order.subtotal) },
      { label: 'Diskon', value: formatIDR(order.discountAmount || 0) },
      { label: 'Pajak & Layanan', value: formatIDR((order.taxAmount || 0) + (order.serviceChargeAmount || 0)) },
      { label: 'Total Akhir', value: formatIDR(order.totalAmount) },
      ...(refunded > 0 ? [{ label: 'Total Refund / Bersih', value: `${formatIDR(refunded)} / ${formatIDR(netTotal)}` }] : []),
      { label: 'Metode Pembayaran', value: `${order.paymentMethod} (${order.paymentStatus})` }
    ],
    columns: [
      { header: 'Produk', key: 'productName', width: 2.4 },
      { header: 'Qty', key: 'quantity', width: 0.6, align: 'center' },
      { header: 'Harga Satuan', key: 'unitPrice', width: 1.2, align: 'right', isCurrency: true },
      { header: 'Subtotal Item', key: 'itemTotal', width: 1.3, align: 'right', isCurrency: true }
    ],
    rows: (order.items || []).map((it) => ({
      productName: it.notes ? `${it.productName} (${it.notes})` : it.productName,
      quantity: String(it.quantity),
      unitPrice: formatIDR(it.unitPrice),
      itemTotal: formatIDR(it.itemTotal)
    })),
    footerNote: `Invoice ${order.orderNumber} | Versi v${order.version || 1} | Diterbitkan resmi oleh KHAEFLOW.`
  });
}

export function downloadPurchaseInvoicePDF(purchase: Purchase, tenantName?: string, generatedBy?: string): void {
  exportToPDF({
    filename: `invoice-pembelian-${purchase.purchaseNumber}`,
    title: `Dokumen Pembelian Bahan Baku - ${purchase.purchaseNumber}`,
    subtitle: `Supplier: ${purchase.supplierName} | Inv. Supplier: ${purchase.supplierInvoiceNumber || '-'} | Tanggal: ${formatDateTime(purchase.purchaseDate)}`,
    tenantName: tenantName || 'KHAEFLOW POS',
    outletName: purchase.outletName || purchase.outletId,
    generatedBy,
    summaryItems: [
      { label: 'Total Pembelian', value: formatIDR(purchase.totalAmount) },
      { label: 'Sudah Dibayar', value: formatIDR(purchase.paidAmount) },
      { label: 'Sisa Utang', value: formatIDR(purchase.remainingDebt) },
      { label: 'Status Bayar / Terima', value: `${purchase.paymentStatus} / ${purchase.receivingStatus}` }
    ],
    columns: [
      { header: 'Bahan Baku', key: 'ingredientName', width: 2.2 },
      { header: 'Dipesan', key: 'ordered', width: 0.9, align: 'right' },
      { header: 'Diterima', key: 'received', width: 0.9, align: 'right' },
      { header: 'Harga Satuan', key: 'unitPrice', width: 1.2, align: 'right', isCurrency: true },
      { header: 'Total Item', key: 'itemTotal', width: 1.3, align: 'right', isCurrency: true }
    ],
    rows: (purchase.items || []).map((it) => ({
      ingredientName: it.ingredientName,
      ordered: `${it.quantity} ${it.unit}`,
      received: `${it.receivedQuantity} ${it.unit}`,
      unitPrice: formatIDR(it.unitPrice),
      itemTotal: formatIDR(it.totalAmount)
    })),
    footerNote: `No. Pembelian ${purchase.purchaseNumber} | Versi v${purchase.version || 1} | Status: ${purchase.transactionStatus}.`
  });
}
