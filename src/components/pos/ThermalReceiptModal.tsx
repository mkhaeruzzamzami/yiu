import React, { useEffect, useRef, useState } from 'react';
import type { Order, Outlet, Tenant } from '../../types';
import { formatIDR, formatDateTime } from '../../utils/formatters';
import { exportToPDF } from '../../utils/exportDocuments';
import { printerService, resolveReceiptSettings } from '../../services/printerService';
import { repo } from '../../services/store';
import { getBrandingEntitlements } from '../../shared/brandingEntitlements';
import {
  convertLogoToPdfJpeg,
  resolveReceiptLogoDisplay
} from '../../utils/receiptLogo';
import {
  Printer,
  Check,
  X,
  Share2,
  FileText,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

interface ThermalReceiptModalProps {
  order: Order | null;
  outlet: Outlet | null;
  tenant: Tenant | null;
  onClose: () => void;
}

export const ThermalReceiptModal: React.FC<ThermalReceiptModalProps> = ({
  order,
  outlet,
  tenant,
  onClose
}) => {
  const [copied, setCopied] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [, setStoreVersion] = useState(0);
  const [printerStatus, setPrinterStatus] = useState(printerService.getStatus());
  const [printerConfig, setPrinterConfig] = useState(printerService.getConfig());
  const [printFeedback, setPrintFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [logoImgFailed, setLogoImgFailed] = useState(false);
  const autoPrintedOrderIdRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubPrinter = printerService.subscribe(() => {
      setPrinterStatus(printerService.getStatus());
      setPrinterConfig(printerService.getConfig());
    });
    const unsubRepo = repo.subscribe(() => {
      setStoreVersion((v) => v + 1);
    });
    return () => {
      unsubPrinter();
      unsubRepo();
    };
  }, []);

  const targetOutletId = order?.outletId || outlet?.id;
  const liveOutlet =
    (targetOutletId ? repo.getOutlets().find((o) => o.id === targetOutletId) : null) || outlet;

  useEffect(() => {
    if (!order || !liveOutlet || !tenant) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [order, liveOutlet, tenant, onClose]);

  const currentUser = repo.getCurrentUser();
  const brandingEntitlements = getBrandingEntitlements(
    tenant?.subscription.tier,
    tenant?.subscription.status,
    currentUser?.role
  );

  const rawReceiptSettings = liveOutlet
    ? repo.getReceiptSettings(liveOutlet.id)
    : resolveReceiptSettings(liveOutlet, tenant);

  const receiptSettings = brandingEntitlements.canCustomReceipt
    ? rawReceiptSettings
    : resolveReceiptSettings(
        liveOutlet ? { ...liveOutlet, receiptSettings: undefined } : liveOutlet,
        tenant
      );
  const logoVisual = resolveReceiptLogoDisplay(receiptSettings);

  useEffect(() => {
    setLogoImgFailed(false);
  }, [logoVisual.imageUrl]);

  useEffect(() => {
    if (!order || !liveOutlet || !tenant) return;
    setPrintFeedback(null);
    setLogoImgFailed(false);

    if (
      printerConfig.autoPrintOnCheckout &&
      printerStatus.isConnected &&
      autoPrintedOrderIdRef.current !== order.id
    ) {
      autoPrintedOrderIdRef.current = order.id;
      const latestSettings = brandingEntitlements.canCustomReceipt
        ? repo.getReceiptSettings(liveOutlet.id)
        : resolveReceiptSettings({ ...liveOutlet, receiptSettings: undefined }, tenant);
      printerService.printOrder(order, liveOutlet, tenant, false, latestSettings).then((res) => {
        setPrintFeedback({
          type: res.success ? 'success' : 'error',
          text: res.message
        });
      });
    }
  }, [
    order,
    liveOutlet,
    tenant,
    brandingEntitlements.canCustomReceipt,
    printerConfig.autoPrintOnCheckout,
    printerStatus.isConnected
  ]);

  if (!order || !liveOutlet || !tenant) return null;

  const activeOutlet = liveOutlet;
  const brandTitle = (receiptSettings.businessTitle || tenant.name).trim();
  const displayAddress = (receiptSettings.addressOverride || activeOutlet.address).trim();
  const displayPhone = (receiptSettings.phoneOverride || activeOutlet.phone).trim();
  const footerText = (receiptSettings.footerMessage || activeOutlet.receiptFooterMessage).trim();

  const handlePrint = async () => {
    setPrintFeedback(null);
    const res = await printerService.printOrder(order, activeOutlet, tenant, false, receiptSettings);
    if (res.mode === 'HARDWARE') {
      setPrintFeedback({
        type: res.success ? 'success' : 'error',
        text: res.message
      });
    }
  };

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    try {
      const logoJpeg =
        logoVisual.enabled && logoVisual.imageUrl
          ? await convertLogoToPdfJpeg(logoVisual.imageUrl, 180)
          : null;

      exportToPDF({
        filename: `struk-${order.orderNumber}`,
        title: `STRUK TRANSAKSI POS - ${order.orderNumber}`,
        subtitle: [
          receiptSettings.showOutletInfo ? `${activeOutlet.name} (${activeOutlet.code})` : null,
          receiptSettings.showCashierName ? `Kasir: ${order.employeeName}` : null,
          formatDateTime(order.createdAt)
        ]
          .filter(Boolean)
          .join(' | '),
        tenantName: brandTitle,
        outletName: activeOutlet.name,
        generatedBy: order.employeeName,
        logoJpeg,
        summaryItems: [
          { label: 'No. Struk', value: order.orderNumber },
          {
            label: 'Tipe Pesanan',
            value: `${order.orderType === 'DINE_IN' ? 'Dine In' : 'Take Away'}${
              order.tableNumber ? ` (Meja ${order.tableNumber})` : ''
            }`
          },
          { label: 'Metode Bayar', value: order.paymentMethod },
          { label: 'Total Lunas', value: formatIDR(order.totalAmount) }
        ],
        columns: [
          { header: 'Item Menu', key: 'itemName', width: 2.2 },
          { header: 'Qty', key: 'qty', width: 0.6, align: 'center' },
          { header: 'Harga Satuan', key: 'unitPrice', width: 1.1, align: 'right', isCurrency: true },
          { header: 'Subtotal', key: 'total', width: 1.2, align: 'right', isCurrency: true }
        ],
        rows: [
          ...order.items.map((it) => ({
            itemName: `${it.productName}${
              receiptSettings.showItemVariant && it.variant ? ` [${it.variant.name}]` : ''
            }${
              receiptSettings.showItemModifiers && it.selectedModifiers.length > 0
                ? ` (+${it.selectedModifiers.map((m) => m.name).join(', ')})`
                : ''
            }`,
            qty: `${it.quantity}x`,
            unitPrice: formatIDR(it.basePrice),
            total: formatIDR(it.itemTotal)
          })),
          ...(receiptSettings.showTaxAndServiceBreakdown
            ? [
                {
                  itemName: `Pajak (${activeOutlet.taxPercentage}%) & Service`,
                  qty: '-',
                  unitPrice: '-',
                  total: formatIDR(order.taxAmount + order.serviceChargeAmount)
                }
              ]
            : []),
          {
            itemName: 'TOTAL PEMBAYARAN (LUNAS)',
            qty: '',
            unitPrice: order.paymentMethod,
            total: formatIDR(order.totalAmount)
          }
        ],
        footerNote: [
          footerText,
          receiptSettings.wifiInfo?.trim() ? `Wi-Fi: ${receiptSettings.wifiInfo.trim()}` : null,
          receiptSettings.socialMedia?.trim() || null
        ]
          .filter(Boolean)
          .join(' | ')
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleCopyReceiptText = () => {
    const textLines = [
      `================================`,
      receiptSettings.showLogoBadge && receiptSettings.logoMonogram
        ? `             [${receiptSettings.logoMonogram}]             `
        : '',
      `       ${brandTitle.toUpperCase()}       `,
      receiptSettings.tagline?.trim() ? `       ${receiptSettings.tagline.trim()}       ` : '',
      receiptSettings.showOutletInfo ? `     ${activeOutlet.name} - ${activeOutlet.code}     ` : '',
      receiptSettings.showOutletInfo && displayAddress ? `   ${displayAddress}   ` : '',
      receiptSettings.showOutletInfo && displayPhone ? `        Telp: ${displayPhone}        ` : '',
      receiptSettings.headerNote?.trim() ? `   ${receiptSettings.headerNote.trim()}   ` : '',
      `================================`,
      `No. Struk : ${order.orderNumber}`,
      `Waktu     : ${formatDateTime(order.createdAt)}`,
      receiptSettings.showCashierName ? `Kasir     : ${order.employeeName}` : '',
      receiptSettings.showOrderTypeAndTable
        ? `Tipe      : ${order.orderType === 'DINE_IN' ? 'Dine In' : 'Take Away'}${
            order.tableNumber ? ` (Meja ${order.tableNumber})` : ''
          }`
        : '',
      receiptSettings.showCustomerName && order.customerName
        ? `Pelanggan : ${order.customerName}`
        : '',
      `--------------------------------`,
      ...order.items.map(
        (it) =>
          `${it.quantity}x ${it.productName}${
            receiptSettings.showItemVariant && it.variant ? ` [${it.variant.name}]` : ''
          }\n` +
          (receiptSettings.showItemModifiers && it.selectedModifiers.length > 0
            ? `   + ${it.selectedModifiers.map((m) => m.name).join(', ')}\n`
            : '') +
          (receiptSettings.showItemNotes && it.notes ? `   Note: ${it.notes}\n` : '') +
          `   @${it.basePrice.toLocaleString('id-ID')}   = ${formatIDR(it.itemTotal)}`
      ),
      `--------------------------------`,
      `Subtotal       : ${formatIDR(order.subtotal)}`,
      order.discountAmount > 0 ? `Diskon         : -${formatIDR(order.discountAmount)}` : '',
      receiptSettings.showTaxAndServiceBreakdown && order.taxAmount > 0
        ? `Pajak (${activeOutlet.taxPercentage}%)     : ${formatIDR(order.taxAmount)}`
        : '',
      receiptSettings.showTaxAndServiceBreakdown && order.serviceChargeAmount > 0
        ? `Service Charge : ${formatIDR(order.serviceChargeAmount)}`
        : '',
      `TOTAL          : ${formatIDR(order.totalAmount)}`,
      `================================`,
      receiptSettings.showPaymentDetails ? `Metode Bayar   : ${order.paymentMethod}` : '',
      receiptSettings.showPaymentDetails && order.paymentMethod === 'CASH' && order.cashGiven
        ? `Bayar Tunai    : ${formatIDR(order.cashGiven)}\nKembalian      : ${formatIDR(order.cashChange)}`
        : '',
      receiptSettings.showPaymentDetails ? `================================` : '',
      `   ${footerText}   `,
      receiptSettings.wifiInfo?.trim() ? `   Wi-Fi: ${receiptSettings.wifiInfo.trim()}   ` : '',
      receiptSettings.socialMedia?.trim() ? `   ${receiptSettings.socialMedia.trim()}   ` : '',
      receiptSettings.showPoweredBy ? `    Powered by KHAEFLOW POS    ` : '',
      `================================`
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard.writeText(textLines).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  return (
    <div className="receipt-print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-panel-2/65 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      {/* Backdrop click dismiss */}
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-sm rounded-3xl bg-white shadow-2xl border border-accent/30 text-ink z-10 max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Top Accent Strip */}
        <div className="h-1.5 w-full bg-gradient-to-r from-ok via-accent to-panel shrink-0" />

        {/* Sticky Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-ok/15 text-ok-ink flex items-center justify-center shrink-0">
              <Check className="w-5 h-5 font-bold" />
            </span>
            <div>
              <div className="text-[10px] font-black uppercase tracking-wider text-ok-ink">
                Pembayaran Lunas
              </div>
              <h3 className="font-black text-base text-ink">Transaksi Berhasil!</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer"
            title="Tutup (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Receipt Body */}
        <div className="px-5 py-4 overflow-y-auto flex-1 space-y-3">
          {/* Printer Hardware Connection Status */}
          <div className="p-2.5 rounded-xl bg-canvas border border-line flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <Printer className={`w-3.5 h-3.5 shrink-0 ${printerStatus.isConnected ? 'text-emerald-600' : 'text-brand'}`} />
              <span className="font-bold text-ink truncate">
                {printerStatus.isConnected
                  ? `Printer: ${printerStatus.deviceName} (${printerConfig.paperWidth})`
                  : `Mode Browser Print (${printerConfig.paperWidth})`}
              </span>
            </div>
            <span className="text-[10px] font-semibold text-muted whitespace-nowrap shrink-0">
              Atur di Owner Monitoring
            </span>
          </div>

          {printFeedback && (
            <div
              className={`p-2.5 rounded-xl border text-[11px] font-semibold flex items-start gap-2 ${
                printFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {printFeedback.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
              )}
              <span>{printFeedback.text}</span>
            </div>
          )}

          {/* Thermal Print Target Container */}
          <div
            id="thermal-receipt"
            data-paper-width={printerConfig.paperWidth}
            className="p-4 rounded-2xl bg-canvas border border-dashed border-accent font-mono text-[11px] leading-relaxed select-all tabular-nums shadow-inner"
          >
            <div className="text-center pb-2.5 border-b border-dashed border-line space-y-0.5">
              {logoVisual.enabled && (
                logoVisual.imageUrl && !logoImgFailed ? (
                  <div className="flex justify-center mb-1.5">
                    <img
                      src={logoVisual.imageUrl}
                      alt={`Logo ${brandTitle}`}
                      referrerPolicy={logoVisual.imageUrl.startsWith('data:') ? undefined : 'no-referrer'}
                      onError={() => setLogoImgFailed(true)}
                      className={`w-auto object-contain mx-auto rounded ${logoVisual.sizeClass} ${logoVisual.toneClass}`}
                    />
                  </div>
                ) : (
                  logoVisual.monogram && (
                    <div className="inline-flex items-center justify-center px-2.5 py-0.5 mb-1 rounded border-2 border-strong bg-panel text-on-panel font-black text-xs tracking-widest">
                      {logoVisual.monogram}
                    </div>
                  )
                )
              )}
              <div className="font-extrabold text-sm tracking-wider text-ink">
                {brandTitle.toUpperCase()}
              </div>
              {receiptSettings.tagline?.trim() && (
                <div className="text-[9px] text-brand font-sans font-bold">
                  {receiptSettings.tagline.trim()}
                </div>
              )}
              {receiptSettings.showOutletInfo && (
                <>
                  <div className="text-[10px] text-muted font-sans font-bold">
                    {activeOutlet.name} · {activeOutlet.code}
                  </div>
                  {displayAddress && (
                    <div className="text-[9px] text-muted font-sans">{displayAddress}</div>
                  )}
                  {displayPhone && (
                    <div className="text-[9px] text-muted font-sans">Telp: {displayPhone}</div>
                  )}
                </>
              )}
              {receiptSettings.headerNote?.trim() && (
                <div className="mt-1 pt-1 border-t border-dotted border-line text-[9px] font-sans font-semibold text-brand">
                  {receiptSettings.headerNote.trim()}
                </div>
              )}
            </div>

            <div className="py-2.5 border-b border-dashed border-line space-y-0.5 text-[10px]">
              <div className="flex justify-between">
                <span>No:</span>
                <span className="font-bold text-ink">{order.orderNumber}</span>
              </div>
              <div className="flex justify-between">
                <span>Waktu:</span>
                <span>{formatDateTime(order.createdAt)}</span>
              </div>
              {receiptSettings.showCashierName && (
                <div className="flex justify-between">
                  <span>Kasir:</span>
                  <span>{order.employeeName}</span>
                </div>
              )}
              {receiptSettings.showOrderTypeAndTable && (
                <div className="flex justify-between">
                  <span>Pesanan:</span>
                  <span>
                    {order.orderType === 'DINE_IN' ? 'Dine In' : 'Take Away'}
                    {order.tableNumber ? ` (Meja ${order.tableNumber})` : ''}
                  </span>
                </div>
              )}
              {receiptSettings.showCustomerName && order.customerName && (
                <div className="flex justify-between">
                  <span>Pelanggan:</span>
                  <span>{order.customerName}</span>
                </div>
              )}
            </div>

            {/* Items */}
            <div className="py-2.5 border-b border-dashed border-line space-y-2">
              {order.items.map((item, idx) => (
                <div key={idx} className="space-y-0.5">
                  <div className="flex justify-between font-bold text-ink">
                    <span>
                      {item.quantity}x {item.productName}
                    </span>
                    <span>{formatIDR(item.itemTotal)}</span>
                  </div>
                  {receiptSettings.showItemVariant && item.variant && (
                    <div className="text-[9px] text-muted pl-3">
                      Ukuran/Varian: {item.variant.name}
                    </div>
                  )}
                  {receiptSettings.showItemModifiers &&
                    item.selectedModifiers.map((mod, mIdx) => (
                      <div key={mIdx} className="text-[9px] text-muted pl-3">
                        + {mod.name} ({formatIDR(mod.price)})
                      </div>
                    ))}
                  {receiptSettings.showItemNotes && item.notes && (
                    <div className="text-[9px] text-amber-700 italic pl-3">
                      Catatan: {item.notes}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="py-2.5 border-b border-dashed border-line space-y-1 text-[10px]">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatIDR(order.subtotal)}</span>
              </div>
              {order.discountAmount > 0 && (
                <div className="flex justify-between text-red-600">
                  <span>Diskon</span>
                  <span>-{formatIDR(order.discountAmount)}</span>
                </div>
              )}
              {receiptSettings.showTaxAndServiceBreakdown && order.taxAmount > 0 && (
                <div className="flex justify-between">
                  <span>Pajak ({activeOutlet.taxPercentage}%)</span>
                  <span>{formatIDR(order.taxAmount)}</span>
                </div>
              )}
              {receiptSettings.showTaxAndServiceBreakdown && order.serviceChargeAmount > 0 && (
                <div className="flex justify-between">
                  <span>Service Charge</span>
                  <span>{formatIDR(order.serviceChargeAmount)}</span>
                </div>
              )}
              <div className="flex justify-between font-extrabold text-xs pt-1.5 border-t border-line text-ink">
                <span>TOTAL</span>
                <span>{formatIDR(order.totalAmount)}</span>
              </div>
            </div>

            {/* Payment */}
            {receiptSettings.showPaymentDetails && (
              <div className="py-2.5 border-b border-dashed border-line space-y-0.5 text-[10px]">
                <div className="flex justify-between">
                  <span>Metode:</span>
                  <span className="font-bold">{order.paymentMethod}</span>
                </div>
                {order.paymentMethod === 'CASH' && order.cashGiven !== undefined && (
                  <>
                    <div className="flex justify-between">
                      <span>Tunai Diterima:</span>
                      <span>{formatIDR(order.cashGiven)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-ok-ink">
                      <span>Kembalian:</span>
                      <span>{formatIDR(order.cashChange)}</span>
                    </div>
                  </>
                )}
                {order.paymentReference && (
                  <div className="flex justify-between text-[9px] text-muted">
                    <span>Ref:</span>
                    <span>{order.paymentReference}</span>
                  </div>
                )}
              </div>
            )}

            {/* Footer */}
            <div className="text-center pt-2.5 text-[9px] text-muted space-y-0.5 font-sans">
              <div className="font-semibold text-ink">{footerText}</div>
              {receiptSettings.wifiInfo?.trim() && (
                <div className="text-[9px] text-muted font-mono">
                  Wi-Fi: {receiptSettings.wifiInfo.trim()}
                </div>
              )}
              {receiptSettings.socialMedia?.trim() && (
                <div className="text-[9px] text-muted">{receiptSettings.socialMedia.trim()}</div>
              )}
              {receiptSettings.showPoweredBy && (
                <div className="text-[8px] text-muted">KHAEFLOW POS · Sistem Kasir SaaS Terpadu</div>
              )}
            </div>
          </div>
        </div>

        {/* Sticky Action Buttons */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-t border-line bg-canvas/60 flex flex-col gap-2 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={printerStatus.isPrinting}
              onClick={handlePrint}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 min-h-[42px] rounded-xl bg-panel text-on-panel font-bold text-xs hover:bg-panel-2 disabled:opacity-50 active:scale-95 transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-accent-ink shrink-0" />
              <span>{printerStatus.isPrinting ? 'Mencetak...' : 'Cetak Struk'}</span>
            </button>
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => void handleDownloadPdf()}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 min-h-[42px] rounded-xl bg-red-50 border border-red-200 text-red-800 font-extrabold text-xs hover:bg-red-100 disabled:opacity-50 active:scale-95 transition cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>{isExportingPdf ? 'Membuat...' : 'Unduh PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyReceiptText}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 min-h-[42px] rounded-xl bg-white border border-line text-ink font-semibold text-xs hover:bg-subtle active:scale-95 transition cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>{copied ? 'Tersalin!' : 'Salin Teks'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 min-h-[44px] rounded-xl bg-accent text-ink font-extrabold text-xs hover:bg-accent active:scale-95 transition cursor-pointer"
          >
            Selesai & Transaksi Baru
          </button>
        </div>
      </div>
    </div>
  );
};


