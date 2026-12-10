import React, { useEffect, useState } from 'react';
import { repo } from '../../services/store';
import { printerService, resolveReceiptSettings } from '../../services/printerService';
import { edcService } from '../../services/edcService';
import { formatIDR, formatDateTime } from '../../utils/formatters';
import { getOutletLogoUrl, isValidRasterLogoDataUrl } from '../../utils/receiptLogo';
import { getBrandingEntitlements } from '../../shared/brandingEntitlements';
import {
  TrendingUp,
  DollarSign,
  Coffee,
  AlertTriangle,
  ShieldCheck,
  CheckCircle,
  Layers,
  Printer,
  SlidersHorizontal,
  Receipt,
  Store,
  CreditCard
} from 'lucide-react';
import { ExportMenu } from '../common/ExportMenu';

interface MonitoringTabProps {
  onOpenPrinterSettings?: () => void;
  onOpenOutletLogo?: () => void;
  onOpenCustomReceipt?: () => void;
  onOpenEdcSettings?: () => void;
}

export const MonitoringTab: React.FC<MonitoringTabProps> = ({
  onOpenPrinterSettings,
  onOpenOutletLogo,
  onOpenCustomReceipt,
  onOpenEdcSettings
}) => {
  const currentUser = repo.getCurrentUser();
  const currentTenant = repo.getCurrentTenant();
  const currentOutlet = repo.getCurrentOutlet();
  const outlets = repo.getOutlets();
  const orders = repo.getOrders();
  const ingredients = repo.getIngredients();
  const auditLogs = repo.getAuditLogs();

  const [dateFilter, setDateFilter] = useState<'TODAY' | 'WEEK' | 'MONTH' | 'ALL'>('TODAY');
  const [selectedOutletFilter, setSelectedOutletFilter] = useState<string>('ALL');
  const [printerStatus, setPrinterStatus] = useState(printerService.getStatus());
  const [printerConfig, setPrinterConfig] = useState(printerService.getConfig());
  const [edcStatus, setEdcStatus] = useState(edcService.getStatus());
  const [edcConfig, setEdcConfig] = useState(edcService.getConfig());

  useEffect(() => {
    const unsubPrinter = printerService.subscribe(() => {
      setPrinterStatus(printerService.getStatus());
      setPrinterConfig(printerService.getConfig());
    });
    const unsubEdc = edcService.subscribe(() => {
      setEdcStatus(edcService.getStatus());
      setEdcConfig(edcService.getConfig());
    });
    return () => {
      unsubPrinter();
      unsubEdc();
    };
  }, []);

  const receiptSettings = currentOutlet
    ? repo.getReceiptSettings(currentOutlet.id)
    : resolveReceiptSettings(currentOutlet, currentTenant);

  // Filter orders (exclude VOIDED transactions so voided sales are never counted in revenue/HPP)
  const todayStr = new Date().toISOString().slice(0, 10);
  const periodOrders = orders.filter((o) => {
    const matchOutlet = selectedOutletFilter === 'ALL' || o.outletId === selectedOutletFilter;
    if (!matchOutlet) return false;

    if (dateFilter === 'TODAY') {
      return o.createdAt.startsWith(todayStr);
    }
    return true;
  });

  const filteredOrders = periodOrders.filter(
    (o) => o.transactionStatus !== 'VOIDED' && o.paymentStatus !== 'VOID'
  );
  const voidedOrdersCount = periodOrders.length - filteredOrders.length;

  // Financial Metrics (net of completed refunds, zero double-counting)
  const totalRefunded = filteredOrders.reduce((sum, o) => sum + Number(o.refundedAmount || 0), 0);
  const grossRevenue = filteredOrders.reduce(
    (sum, o) => sum + Math.max(0, Number(o.totalAmount || 0) - Number(o.refundedAmount || 0)),
    0
  );
  const totalHPP = filteredOrders.reduce((sum, o) => sum + Number(o.totalHPP || 0), 0);
  const grossProfit = grossRevenue - totalHPP;
  const averageOrderValue = filteredOrders.length > 0 ? Math.round(grossRevenue / filteredOrders.length) : 0;

  // Best Selling Items Calculation (active non-voided orders only)
  const itemCounts: Record<string, { count: number; revenue: number; profit: number }> = {};
  filteredOrders.forEach((o) => {
    o.items.forEach((item) => {
      const entry =
        itemCounts[item.productName] ??
        (itemCounts[item.productName] = { count: 0, revenue: 0, profit: 0 });
      entry.count += item.quantity;
      entry.revenue += item.itemTotal;
      entry.profit += item.itemTotal - item.itemHPP * item.quantity;
    });
  });

  const topSelling = Object.entries(itemCounts)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5);

  const lowStockIngredients = ingredients.filter((i) => i.currentStock <= i.minimumStock);

  return (
    <div className="space-y-6">
      {/* Top Header & Filter - Backlit Espresso Board Aesthetic */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#1E140E] text-on-panel p-4 sm:p-5 rounded-3xl shadow-md border border-accent/40">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-on-panel">Owner Monitoring & Finansial</h2>
          <p className="text-xs text-on-panel/75 mt-0.5">
            Omzet, HPP, laba kotor, dan stok seluruh outlet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Outlet Filter */}
          <select
            value={selectedOutletFilter}
            onChange={(e) => setSelectedOutletFilter(e.target.value)}
            className="px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl border border-accent/40 text-base sm:text-xs font-bold bg-panel-2 text-on-panel"
          >
            <option value="ALL">Semua Outlet ({outlets.length})</option>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>

          {/* Time Filter */}
          <div className="flex p-1 bg-panel-2 rounded-xl border border-accent/30 text-xs font-bold">
            <button
              onClick={() => setDateFilter('TODAY')}
              className={`px-3 py-1.5 min-h-[36px] rounded-lg transition cursor-pointer ${
                dateFilter === 'TODAY' ? 'bg-accent text-ink font-black' : 'text-on-panel/75'
              }`}
            >
              Hari Ini
            </button>
            <button
              onClick={() => setDateFilter('ALL')}
              className={`px-3 py-1.5 min-h-[36px] rounded-lg transition cursor-pointer ${
                dateFilter === 'ALL' ? 'bg-accent text-ink font-black' : 'text-on-panel/75'
              }`}
            >
              Semua Waktu
            </button>
          </div>

          <ExportMenu
            label="Download Laporan Keuangan"
            options={() => ({
              filename: `laporan-keuangan-pos-${dateFilter.toLowerCase()}`,
              title: 'Laporan Keuangan, Omzet, HPP & Laba Kotor POS',
              subtitle: `Periode: ${dateFilter === 'TODAY' ? 'Hari Ini' : 'Semua Waktu'} • Filter Outlet: ${
                selectedOutletFilter === 'ALL'
                  ? 'Semua Outlet'
                  : outlets.find((o) => o.id === selectedOutletFilter)?.name || '-'
              }`,
              tenantName: currentTenant?.name,
              outletName: currentOutlet?.name,
              summaryItems: [
                { label: 'Omzet Bersih (Setelah Refund)', value: formatIDR(grossRevenue) },
                { label: 'Total Refund Selesai', value: formatIDR(totalRefunded) },
                { label: 'Total HPP Bahan', value: formatIDR(totalHPP) },
                { label: 'Laba Kotor', value: formatIDR(grossProfit) },
                { label: 'Transaksi Aktif / Void', value: `${filteredOrders.length} Aktif (${voidedOrdersCount} Void)` }
              ],
              columns: [
                { header: 'No. Struk', key: 'orderNumber', width: 1.1 },
                { header: 'Waktu Transaksi', key: 'createdAt', width: 1.3 },
                { header: 'Kasir', key: 'employeeName', width: 1 },
                { header: 'Tipe', key: 'orderType', width: 0.8 },
                { header: 'Rincian Menu', key: 'itemsSummary', width: 2.2 },
                { header: 'Metode', key: 'paymentMethod', width: 0.8 },
                { header: 'Omzet Bersih', key: 'totalAmountFormatted', width: 1.1, align: 'right', isCurrency: true },
                { header: 'HPP Bahan', key: 'hppFormatted', width: 1, align: 'right', isCurrency: true },
                { header: 'Laba Bersih', key: 'profitFormatted', width: 1.1, align: 'right', isCurrency: true }
              ],
              rows: filteredOrders.map((o) => {
                const netAmount = Math.max(0, Number(o.totalAmount || 0) - Number(o.refundedAmount || 0));
                return {
                  orderNumber: o.orderNumber,
                  createdAt: formatDateTime(o.createdAt),
                  employeeName: o.employeeName,
                  orderType: o.orderType === 'DINE_IN' ? 'Dine In' : 'Take Away',
                  itemsSummary: o.items.map((it) => `${it.quantity}x ${it.productName}`).join(', '),
                  paymentMethod: o.paymentMethod,
                  totalAmountFormatted: formatIDR(netAmount),
                  hppFormatted: formatIDR(o.totalHPP || 0),
                  profitFormatted: formatIDR(netAmount - (o.totalHPP || 0))
                };
              })
            })}
          />
        </div>
      </div>

      {/* KPI Cards - Warm Tungsten & Slate Door Palette */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {/* Omzet / Gross Revenue */}
        <div className="min-w-0 p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-panel text-on-panel border border-accent/40 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 text-accent-ink mb-2">
            <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider leading-tight truncate">
              Omzet Penjualan Bersih
            </span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-accent/20 text-accent-ink shrink-0">
              <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-on-panel tabular-nums truncate">
            {formatIDR(grossRevenue)}
          </div>
          <div className="text-[11px] text-on-panel/70 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>{filteredOrders.length} transaksi aktif</span>
            {voidedOrdersCount > 0 && <span>· {voidedOrdersCount} void</span>}
            {totalRefunded > 0 && <span>· Refund {formatIDR(totalRefunded)}</span>}
          </div>
        </div>

        {/* Total HPP / COGS */}
        <div className="min-w-0 p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-accent/35 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 text-muted mb-2">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-brand leading-tight truncate">
              Total HPP (Bahan Baku)
            </span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0">
              <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-ink tabular-nums truncate">
            {formatIDR(totalHPP)}
          </div>
          <div className="text-[11px] text-muted mt-1">
            {grossRevenue > 0 ? `${Math.round((totalHPP / grossRevenue) * 100)}% dari omzet` : '0%'}
          </div>
        </div>

        {/* Laba Kotor / Gross Profit */}
        <div className="min-w-0 p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-ok text-on-panel border border-accent/50 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 text-accent-ink mb-2">
            <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider leading-tight truncate">
              Laba Kotor (Gross Profit)
            </span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-accent text-ink shrink-0">
              <DollarSign className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-on-panel tabular-nums truncate">
            {formatIDR(grossProfit)}
          </div>
          <div className="text-[11px] text-on-panel/80 mt-1">
            Margin Kotor: {grossRevenue > 0 ? `${Math.round((grossProfit / grossRevenue) * 100)}%` : '0%'}
          </div>
        </div>

        {/* Average Order Value */}
        <div className="min-w-0 p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-accent/35 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 text-muted mb-2">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-brand leading-tight truncate">
              Rata-Rata Order (AOV)
            </span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-canvas border border-accent/40 text-brand shrink-0">
              <Coffee className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-ink tabular-nums truncate">
            {formatIDR(averageOrderValue)}
          </div>
          <div className="text-[11px] text-muted mt-1">Per tiket transaksi</div>
        </div>
      </div>

      {/* Hardware Printer, EDC, Logo Outlet & Custom Struk Management (Strictly Decoupled Controls) */}
      {(onOpenPrinterSettings || onOpenEdcSettings || onOpenOutletLogo || onOpenCustomReceipt) && (() => {
        const entitlements = getBrandingEntitlements(
          currentTenant?.subscription.tier,
          currentTenant?.subscription.status,
          currentUser?.role
        );
        const activeOutletLogo = entitlements.canCustomOutletLogo
          ? getOutletLogoUrl(currentOutlet)
          : null;
        const hasCustomReceiptLogo =
          entitlements.canCustomReceipt &&
          Boolean(
            isValidRasterLogoDataUrl(receiptSettings.logoImageDataUrl) ||
              receiptSettings.logoImageUrl?.trim()
          );
        return (
          <div className="min-w-0 p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-accent/35 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 overflow-hidden ${
                  activeOutletLogo
                    ? 'bg-surface border border-accent/60 p-1 shadow-2xs'
                    : printerStatus.isConnected
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-canvas text-brand border border-accent/40'
                }`}
              >
                {activeOutletLogo ? (
                  <img
                    src={activeOutletLogo}
                    alt={`Logo ${currentOutlet?.name || 'Outlet'}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <Receipt className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="font-extrabold text-sm sm:text-base text-ink">
                  Branding Outlet, Custom Struk & Mesin Printer
                </h3>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted mt-1">
                  <span className={activeOutletLogo ? 'font-bold text-ok-ink' : 'font-semibold text-muted'}>
                    Logo Outlet:{' '}
                    {!entitlements.canCustomOutletLogo
                      ? 'Default KHAEFLOW (Khusus Business Multi-Outlet+)'
                      : activeOutletLogo
                        ? `Kustom (${currentOutlet?.name || 'Cabang'})`
                        : 'Default KHAEFLOW'}
                  </span>
                  <span aria-hidden="true" className="text-gray-300">·</span>
                  <span className={hasCustomReceiptLogo ? 'font-bold text-ok-ink' : 'font-semibold text-muted'}>
                    Struk:{' '}
                    {!entitlements.canCustomReceipt
                      ? 'Standar (Paket Free)'
                      : hasCustomReceiptLogo
                        ? 'Custom Logo & Desain Aktif'
                        : 'Custom Teks / Monogram'}
                  </span>
                  <span aria-hidden="true" className="text-gray-300">·</span>
                  <span className={printerStatus.isConnected ? 'font-bold text-emerald-700' : 'font-semibold text-brand'}>
                    {printerStatus.isConnected
                      ? `Printer: ${printerStatus.deviceName}`
                      : `Browser Print (${printerConfig.paperWidth})`}
                  </span>
                  <span aria-hidden="true" className="text-gray-300">·</span>
                  <span className={edcStatus.isConnected ? 'font-bold text-emerald-700' : 'font-semibold text-brand'}>
                    {edcStatus.isConnected
                      ? `EDC: ${edcStatus.deviceName}`
                      : `EDC ${edcConfig.acquirer} (${edcConfig.mode === 'MANUAL' ? 'Manual' : 'Belum Terhubung'})`}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2 w-full xl:w-auto shrink-0">
              {onOpenOutletLogo && (
                <button
                  type="button"
                  onClick={onOpenOutletLogo}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-surface hover:bg-canvas text-ink border border-accent/70 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  <Store className="w-4 h-4 text-brand shrink-0" />
                  <span>Atur Logo Outlet</span>
                </button>
              )}

              {onOpenCustomReceipt && (
                <button
                  type="button"
                  onClick={onOpenCustomReceipt}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-canvas hover:bg-subtle text-ink border border-accent/60 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  <SlidersHorizontal className="w-4 h-4 text-brand shrink-0" />
                  <span>Custom Tampilan Struk</span>
                </button>
              )}

              {onOpenEdcSettings && (
                <button
                  type="button"
                  onClick={onOpenEdcSettings}
                  className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[40px] border ${
                    edcStatus.isConnected
                      ? 'bg-ok hover:bg-ok text-on-panel border-ok-ink'
                      : 'bg-surface hover:bg-canvas text-ink border-accent/70'
                  }`}
                >
                  <CreditCard className={`w-4 h-4 shrink-0 ${edcStatus.isConnected ? 'text-accent-ink' : 'text-brand'}`} />
                  <span>{edcStatus.isConnected ? 'Mesin EDC Aktif' : 'Pengaturan EDC'}</span>
                </button>
              )}

              {onOpenPrinterSettings && (
                <button
                  type="button"
                  onClick={onOpenPrinterSettings}
                  className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[40px] border ${
                    printerStatus.isConnected
                      ? 'bg-ok hover:bg-ok text-on-panel border-ok-ink'
                      : 'bg-panel hover:bg-panel-2 text-on-panel border-strong'
                  }`}
                >
                  <Printer className="w-4 h-4 text-accent-ink shrink-0" />
                  <span>{printerStatus.isConnected ? 'Mesin Printer' : 'Sambungkan Printer'}</span>
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Middle Section: Top Selling Items & Low Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* Top Selling Drinks */}
        <div className="min-w-0 p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-line shadow-sm">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-line mb-4">
            <h3 className="font-extrabold text-sm text-ink flex items-center gap-2 min-w-0">
              <span className="truncate">Menu Terlaris & Margin Tertinggi</span>
            </h3>
            <span className="text-[10px] text-muted font-bold uppercase tracking-wider shrink-0">Top 5</span>
          </div>

          {topSelling.length === 0 ? (
            <div className="text-center py-8 text-muted text-xs">
              Belum ada data transaksi menu pada periode ini.
            </div>
          ) : (
            <div className="space-y-2.5 sm:space-y-3">
              {topSelling.map(([name, stat], idx) => (
                <div
                  key={name}
                  className="p-3 rounded-2xl bg-canvas border border-line flex items-center justify-between gap-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-panel text-accent-ink flex items-center justify-center font-black text-xs shrink-0">
                      #{idx + 1}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-ink truncate">{name}</div>
                      <div className="text-[10px] text-muted">Terjual: {stat.count} cup</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-bold text-ink">{formatIDR(stat.revenue)}</div>
                    <div className="text-[10px] font-bold text-ok-ink">
                      Laba +{formatIDR(stat.profit)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Critical Low Stock Warnings */}
        <div className="min-w-0 p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-line shadow-sm">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-line mb-4">
            <h3 className="font-extrabold text-sm text-ink flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-danger-ink shrink-0" />
              <span className="truncate">Peringatan Stok Kritis (Under Minimum)</span>
            </h3>
            <span className="text-[10px] text-red-600 font-bold bg-red-50 px-2 py-0.5 rounded-full shrink-0">
              {lowStockIngredients.length} Kritis
            </span>
          </div>

          {lowStockIngredients.length === 0 ? (
            <div className="text-center py-8 text-muted text-xs flex flex-col items-center">
              <CheckCircle className="w-8 h-8 text-ok-ink mb-1" />
              <span className="text-ink font-bold">Stok bahan baku aman</span>
              <span className="text-muted text-[11px]">Semua bahan di atas batas minimum.</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {lowStockIngredients.map((ing) => (
                <div
                  key={ing.id}
                  className="p-3 rounded-2xl bg-red-50/60 border border-red-200 flex items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-red-900 truncate">{ing.name}</div>
                    <div className="text-[10px] text-red-700 break-words">
                      Ambang Batas Min: {ing.minimumStock} {ing.unit} • Supplier: {ing.supplierName || '-'}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <span className="font-black text-xs sm:text-sm text-danger-ink whitespace-nowrap">
                      {ing.currentStock} {ing.unit}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="min-w-0 p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-line shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line mb-3">
          <h3 className="font-extrabold text-sm text-ink flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-brand" />
            <span>Audit Trail & Log Aktivitas Bisnis ({auditLogs.length})</span>
          </h3>
          <ExportMenu
            compact
            label="Export Log Audit"
            options={() => ({
              filename: `audit-trail-operasional`,
              title: 'Laporan Audit Trail & Aktivitas Operasional Outlet',
              tenantName: currentTenant?.name,
              outletName: currentOutlet?.name,
              summaryItems: [
                { label: 'Total Aktivitas Tercatat', value: `${auditLogs.length} Entri` }
              ],
              columns: [
                { header: 'Waktu', key: 'timestamp', width: 1.3 },
                { header: 'Kategori', key: 'category', width: 1 },
                { header: 'Pelaksana', key: 'performedBy', width: 1.2 },
                { header: 'Rincian Aktivitas', key: 'details', width: 3 }
              ],
              rows: auditLogs.map((log) => ({
                timestamp: formatDateTime(log.timestamp),
                category: log.category,
                performedBy: log.performedBy,
                details: log.details
              }))
            })}
          />
        </div>

        {auditLogs.length === 0 ? (
          <div className="text-center py-8 text-muted text-xs">Belum ada aktivitas audit.</div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden space-y-2.5 max-h-96 overflow-y-auto">
              {auditLogs.slice(0, 20).map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-2xl bg-canvas border border-line/70 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-surface border border-line text-ink">
                      {log.category}
                    </span>
                    <span className="text-[11px] text-muted tabular-nums">
                      {formatDateTime(log.timestamp)}
                    </span>
                  </div>
                  <div className="font-bold text-ink">{log.performedBy}</div>
                  <p className="text-ink leading-snug">{log.details}</p>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas text-muted font-bold uppercase tracking-wider text-[10px] sticky top-0">
                  <tr>
                    <th className="p-2.5 rounded-l-xl">Waktu</th>
                    <th className="p-2.5">Kategori</th>
                    <th className="p-2.5">Pelaksana</th>
                    <th className="p-2.5 rounded-r-xl">Aktivitas / Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {auditLogs.slice(0, 20).map((log) => (
                    <tr key={log.id} className="hover:bg-canvas/50">
                      <td className="p-2.5 text-muted whitespace-nowrap tabular-nums">
                        {formatDateTime(log.timestamp)}
                      </td>
                      <td className="p-2.5">
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-black bg-subtle text-ink">
                          {log.category}
                        </span>
                      </td>
                      <td className="p-2.5 font-bold text-ink whitespace-nowrap">{log.performedBy}</td>
                      <td className="p-2.5 text-ink">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
