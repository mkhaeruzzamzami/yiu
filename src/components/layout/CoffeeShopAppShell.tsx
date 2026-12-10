import { ThemeToggle } from '../common/ThemeToggle';
import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { useNavigate } from 'react-router-dom';
import { repo } from '../../services/store';
import type { Order, OrderItem, OrderType, PaymentMethod, UserRole, ShiftSchedule } from '../../types';
import { formatIDR } from '../../utils/formatters';
import { getOutletLogoUrl } from '../../utils/receiptLogo';
import { getBrandingEntitlements } from '../../shared/brandingEntitlements';
import {
  AccountProfileModal,
  Button,
  Input,
  Modal,
  OfflineBanner,
  PWAInstallButton,
  ExportMenu
} from '../common';
import { EmptyStateWizard } from '../onboarding/EmptyStateWizard';

// Code-split tab views & heavy modals so each module loads on demand
const POSTab = lazy(() => import('../pos/POSTab').then((m) => ({ default: m.POSTab })));
const TransactionsModuleTab = lazy(() =>
  import('../transactions/TransactionsModuleTab').then((m) => ({ default: m.TransactionsModuleTab }))
);
const InventoryTab = lazy(() => import('../inventory/InventoryTab').then((m) => ({ default: m.InventoryTab })));
const InventarisTab = lazy(() => import('../inventory/InventarisTab').then((m) => ({ default: m.InventarisTab })));
const EmployeesTab = lazy(() => import('../employees/EmployeesTab').then((m) => ({ default: m.EmployeesTab })));
const PayrollTab = lazy(() => import('../employees/EmployeesTab').then((m) => ({ default: m.PayrollTab })));
const IncidentsTab = lazy(() => import('../incidents/IncidentsTab').then((m) => ({ default: m.IncidentsTab })));
const MonitoringTab = lazy(() => import('../monitoring/MonitoringTab').then((m) => ({ default: m.MonitoringTab })));
const SubscriptionsTab = lazy(() =>
  import('../subscription/SubscriptionsTab').then((m) => ({ default: m.SubscriptionsTab }))
);

const PaymentModal = lazy(() => import('../pos/PaymentModal').then((m) => ({ default: m.PaymentModal })));
const ThermalReceiptModal = lazy(() =>
  import('../pos/ThermalReceiptModal').then((m) => ({ default: m.ThermalReceiptModal }))
);
const AddProductModal = lazy(() => import('../pos/AddProductModal').then((m) => ({ default: m.AddProductModal })));
const CFDManagerModal = lazy(() => import('../cfd/CFDManagerModal').then((m) => ({ default: m.CFDManagerModal })));
const PrinterSettingsModal = lazy(() =>
  import('../pos/PrinterSettingsModal').then((m) => ({ default: m.PrinterSettingsModal }))
);
const EDCSettingsModal = lazy(() =>
  import('../pos/EDCSettingsModal').then((m) => ({ default: m.EDCSettingsModal }))
);
const CustomReceiptModal = lazy(() =>
  import('../pos/CustomReceiptModal').then((m) => ({ default: m.CustomReceiptModal }))
);
const OutletLogoModal = lazy(() =>
  import('../pos/OutletLogoModal').then((m) => ({ default: m.OutletLogoModal }))
);
const OpenShiftModal = lazy(() => import('../shifts/ShiftModals').then((m) => ({ default: m.OpenShiftModal })));
const CloseShiftModal = lazy(() => import('../shifts/ShiftModals').then((m) => ({ default: m.CloseShiftModal })));
const AttendanceModal = lazy(() => import('../shifts/ShiftModals').then((m) => ({ default: m.AttendanceModal })));
const CreateShiftScheduleModal = lazy(() =>
  import('../shifts/ShiftModals').then((m) => ({ default: m.CreateShiftScheduleModal }))
);
const EditSalaryPolicyModal = lazy(() =>
  import('../shifts/ShiftModals').then((m) => ({ default: m.EditSalaryPolicyModal }))
);
const ShiftNotificationsModal = lazy(() =>
  import('../shifts/ShiftModals').then((m) => ({ default: m.ShiftNotificationsModal }))
);

import {
  Coffee,
  ShoppingBag,
  Package,
  Clock,
  Users,
  DollarSign,
  AlertOctagon,
  TrendingUp,
  Crown,
  Lock,
  Unlock,
  Store,
  LogOut,
  Monitor,
  ChevronDown,
  ChevronLeft,
  RefreshCw,
  Menu,
  X,
  ChevronRight,
  User as UserIcon,
  Bell,
  Calendar,
  Plus,
  Check,
  Trash2,
  Boxes,
  ReceiptText,
  CreditCard
} from 'lucide-react';

const TabLoadingFallback: React.FC = () => (
  <div className="min-h-[320px] rounded-3xl bg-surface border border-line/70 p-8 flex flex-col items-center justify-center gap-3 text-brand">
    <div className="w-10 h-10 rounded-2xl bg-canvas border border-accent/40 flex items-center justify-center">
      <RefreshCw className="w-5 h-5 text-accent-ink animate-spin" />
    </div>
    <p className="text-xs font-bold tracking-wide">Memuat modul...</p>
  </div>
);

interface CoffeeShopAppShellProps {
  forcedRole?: UserRole;
  defaultTab?: 'pos' | 'transactions' | 'inventaris' | 'ingredients' | 'inventory' | 'shifts' | 'employees' | 'payroll' | 'incidents' | 'monitoring' | 'subscription';
}

export const CoffeeShopAppShell: React.FC<CoffeeShopAppShellProps> = ({
  forcedRole,
  defaultTab = 'pos'
}) => {
  const navigate = useNavigate();
  const [, setTick] = useState(0);

  useEffect(() => {
    const unsub = repo.subscribe(() => setTick((t) => t + 1));
    repo
      .syncWithCloud({ minIntervalMs: 3000 })
      .catch((err) => console.warn('[AppShell initial sync warn]', err));
    return unsub;
  }, []);

  const currentUser = repo.getCurrentUser();
  const currentTenant = repo.getCurrentTenant();
  const currentOutlet = repo.getCurrentOutlet();
  const outlets = repo.getOutlets();
  const activeShift = repo.getActiveShift();
  const products = repo.getProducts();
  const ingredients = repo.getIngredients();
  const syncInfo = repo.getSyncStatus();

  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window !== 'undefined' && currentUser?.role === 'OWNER') {
      const params = new URLSearchParams(window.location.search);
      const requestedTab = params.get('tab');
      const midtransOrderId = params.get('order_id');
      if (requestedTab === 'subscription' || (midtransOrderId && midtransOrderId.startsWith('KHF-SUB-'))) {
        return 'subscription' as const;
      }
    }
    return defaultTab === 'inventory' ? 'ingredients' : defaultTab;
  });

  // Modals state
  const [showOpenShiftModal, setShowOpenShiftModal] = useState(false);
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [showAddOutletModal, setShowAddOutletModal] = useState(false);
  const [showCFDModal, setShowCFDModal] = useState(false);
  const [showPrinterModal, setShowPrinterModal] = useState(false);
  const [showEdcModal, setShowEdcModal] = useState(false);
  const [showOutletLogoModal, setShowOutletLogoModal] = useState(false);
  const [showCustomReceiptModal, setShowCustomReceiptModal] = useState(false);
  const [showCreateScheduleModal, setShowCreateScheduleModal] = useState(false);
  const [showSalaryPolicyModal, setShowSalaryPolicyModal] = useState(false);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [selectedScheduleForShift, setSelectedScheduleForShift] = useState<ShiftSchedule | null>(null);
  const [cartResetVersion, setCartResetVersion] = useState(0);

  const unreadCount = currentUser ? repo.getUnreadNotificationsCount(currentUser.id) : 0;

  // Responsive Navigation Drawers (Mobile / Tablet)
  const [showMoreDrawer, setShowMoreDrawer] = useState(false);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);

  // Horizontal tab bar scroll indicators (Tablet / Medium screens)
  const navScrollRef = useRef<HTMLElement | null>(null);
  const [navScrollState, setNavScrollState] = useState({ left: false, right: false });

  const updateNavScrollState = useCallback(() => {
    const el = navScrollRef.current;
    if (!el) return;
    setNavScrollState({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    });
  }, []);

  useEffect(() => {
    updateNavScrollState();
    window.addEventListener('resize', updateNavScrollState);
    return () => window.removeEventListener('resize', updateNavScrollState);
  }, [updateNavScrollState]);

  const scrollTabsBy = (delta: number) => {
    navScrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  // Quick Screen lock state (using cashier operational PIN)
  const [isScreenLocked, setIsScreenLocked] = useState(false);
  const [unlockPin, setUnlockPin] = useState('');
  const [lockScreenError, setLockScreenError] = useState<string | null>(null);
  const [appAlertMessage, setAppAlertMessage] = useState<string | null>(null);
  const [pendingLogoutUnsyncedCount, setPendingLogoutUnsyncedCount] = useState<number | null>(null);
  const [showAccountProfileModal, setShowAccountProfileModal] = useState(false);

  const handleUnlockScreen = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockScreenError(null);
    const res = await repo.unlockCashierWithPin(unlockPin);
    if (res.success) {
      setIsScreenLocked(false);
      setUnlockPin('');
      setLockScreenError(null);
    } else {
      setLockScreenError(res.message);
      if (res.forcedLogout) {
        setIsScreenLocked(false);
        setUnlockPin('');
        navigate('/login');
      }
    }
  };

  const handleRequestLogout = async (force: boolean = false) => {
    const unsyncedCount = repo.getUnsyncedOutboxCount();
    if (!force && unsyncedCount > 0) {
      setPendingLogoutUnsyncedCount(unsyncedCount);
      return;
    }
    setPendingLogoutUnsyncedCount(null);
    setShowProfileDrawer(false);
    await repo.logout();
    navigate('/login');
  };

  // New Outlet form
  const [newOutletName, setNewOutletName] = useState('');
  const [newOutletAddress, setNewOutletAddress] = useState('');
  const [newOutletPhone, setNewOutletPhone] = useState('');

  // Payment checkout state
  const [pendingPaymentData, setPendingPaymentData] = useState<{
    items: OrderItem[];
    subtotal: number;
    tax: number;
    serviceCharge: number;
    discount: number;
    discountType?: 'FIXED' | 'PERCENTAGE';
    discountValue?: number;
    total: number;
    orderType: OrderType;
    tableNumber?: string;
    customerName?: string;
  } | null>(null);

  // Completed order for thermal print
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);

  if (!currentUser || !currentTenant) {
    return null;
  }

  // Handle Checkout Order Finalization
  const handleConfirmPayment = (
    paymentMethod: PaymentMethod,
    cashGiven?: number,
    cashChange?: number,
    reference?: string
  ) => {
    if (!pendingPaymentData) return;

    try {
      const order = repo.checkoutOrder({
        outletId: currentOutlet?.id || '',
        employeeId: currentUser.id,
        employeeName: currentUser.name,
        shiftId: activeShift?.id || '',
        orderType: pendingPaymentData.orderType,
        tableNumber: pendingPaymentData.tableNumber,
        customerName: pendingPaymentData.customerName,
        items: pendingPaymentData.items,
        subtotal: pendingPaymentData.subtotal,
        discountType: pendingPaymentData.discountType,
        discountValue: pendingPaymentData.discountValue,
        discountAmount: pendingPaymentData.discount,
        taxAmount: pendingPaymentData.tax,
        serviceChargeAmount: pendingPaymentData.serviceCharge,
        totalAmount: pendingPaymentData.total,
        totalHPP: pendingPaymentData.items.reduce((sum, it) => sum + it.itemHPP * it.quantity, 0),
        netProfit:
          pendingPaymentData.total -
          pendingPaymentData.items.reduce((sum, it) => sum + it.itemHPP * it.quantity, 0),
        paymentMethod,
        paymentStatus: 'PAID',
        cashGiven,
        cashChange,
        paymentReference: reference
      });

      // Update CFD with success state
      if (currentOutlet) {
        const cfdToken = repo.getActiveCashierDeviceToken(currentOutlet.id);
        if (cfdToken) {
          repo.broadcastCFDState(cfdToken, {
            orderStatus: 'SUCCESS',
            paymentMethod,
            cashGiven,
            cashChange
          });
        }
      }

      // Immediately clear POS cart for the next customer
      setCartResetVersion((v) => v + 1);
      setCompletedOrder(order);
      setPendingPaymentData(null);
    } catch (err: any) {
      setAppAlertMessage('Gagal memproses transaksi: ' + (err.message || err));
    }
  };

  const handleAddOutletSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      repo.addOutlet(newOutletName, newOutletAddress, newOutletPhone);
      setShowAddOutletModal(false);
      setNewOutletName('');
      setNewOutletAddress('');
      setNewOutletPhone('');
    } catch (err: any) {
      setAppAlertMessage(err.message || 'Gagal membuat outlet');
    }
  };

  const isBrandNewTenant = products.length === 0 && ingredients.length === 0;

  // Role permissions helpers
  const isOwnerOrAdmin = currentUser.role === 'OWNER' || currentUser.role === 'ADMIN';
  const isOwner = currentUser.role === 'OWNER';

  return (
    <div className="min-h-[100dvh] bg-canvas text-ink flex flex-col selection:bg-accent/30">
      {/* Offline Status Alert Banner */}
      <OfflineBanner />

      {/* Top Application Header - Warm Espresso & Tungsten Amber LED Bar */}
      <header className="px-2.5 sm:px-4 md:px-6 py-2.5 sm:py-3 bg-panel text-on-panel border-b-2 border-accent/50 sticky top-0 z-30 shadow-[0_6px_24px_rgba(28,19,14,0.35)] flex items-center justify-between gap-1.5 sm:gap-3">
        {/* Brand & Outlet Switcher */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 sm:flex-initial mr-1 sm:mr-0">
          {(() => {
            const brandingEntitlements = getBrandingEntitlements(
              currentTenant.subscription.tier,
              currentTenant.subscription.status,
              currentUser.role
            );
            const activeOutletLogo = brandingEntitlements.canCustomOutletLogo
              ? getOutletLogoUrl(currentOutlet)
              : null;
            const logoSrc = activeOutletLogo || '/khaeflow-mark.png';
            const logoAlt = currentOutlet
              ? `Logo ${currentOutlet.name}`
              : 'Logo Resmi KHAEFLOW';
            if (isOwnerOrAdmin) {
              return (
                <button
                  type="button"
                  onClick={() => setShowOutletLogoModal(true)}
                  title={`Atur Logo Outlet (${currentOutlet?.name || 'Outlet'})`}
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-surface border border-accent/70 hover:border-accent hover:scale-[1.03] active:scale-[0.98] flex items-center justify-center p-1 shadow-md shrink-0 overflow-hidden transition cursor-pointer"
                >
                  <img
                    src={logoSrc}
                    alt={logoAlt}
                    className="w-full h-full object-contain"
                  />
                </button>
              );
            }
            return (
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-surface border border-accent/70 flex items-center justify-center p-1 shadow-md shrink-0 overflow-hidden">
                <img
                  src={logoSrc}
                  alt={logoAlt}
                  className="w-full h-full object-contain"
                />
              </div>
            );
          })()}

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 leading-tight">
              <span className="font-black text-xs sm:text-base text-on-panel tracking-wide truncate max-w-[120px] xs:max-w-[160px] sm:max-w-[220px] md:max-w-xs">
                {currentTenant.name}
              </span>
            </div>

            {/* Multi-Outlet dropdown */}
            <div className="flex items-center gap-1 text-[11px] sm:text-xs text-accent-ink/85 font-semibold mt-0.5 min-w-0">
              <Store className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-accent-ink shrink-0" />
              <div className="relative inline-flex items-center min-w-0 max-w-[105px] xs:max-w-[140px] sm:max-w-[220px]">
                <select
                  value={currentOutlet?.id || ''}
                  onChange={(e) => {
                    if (e.target.value === 'NEW') {
                      setShowAddOutletModal(true);
                    } else {
                      repo.setCurrentOutlet(e.target.value);
                    }
                  }}
                  className="bg-transparent font-bold text-accent-ink text-[11px] sm:text-xs cursor-pointer hover:underline focus:outline-none pr-3.5 truncate w-full [&>option]:text-ink"
                >
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.code})
                    </option>
                  ))}
                  {currentUser.role === 'OWNER' && (
                    <option value="NEW">+ Tambah Outlet Baru...</option>
                  )}
                </select>
                <ChevronDown className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-accent-ink/70 pointer-events-none absolute right-0 shrink-0" />
              </div>
            </div>
          </div>
        </div>

        {/* Action Controls & Navigation Toggles */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <ThemeToggle />
          {/* Shift Status Button ("OPEN / CLOSED" Plaque Style) */}
          {activeShift ? (
            <button
              onClick={() => setShowCloseShiftModal(true)}
              className="flex items-center gap-1 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-ok border border-accent/60 text-on-panel text-xs font-bold transition hover:bg-[#2F4F49] cursor-pointer min-h-[44px] sm:min-h-[40px] whitespace-nowrap shrink-0 shadow-xs"
              title={`Shift aktif: ${activeShift.employeeName} (${formatIDR(activeShift.expectedCash)})`}
              aria-label="Status Shift Kasir"
            >
              <span className="px-1.5 py-0.5 rounded bg-accent text-ink font-black text-[9px] tracking-wider uppercase">
                OPEN
              </span>
              <span className="hidden sm:inline font-extrabold tabular-nums text-xs text-on-panel">
                {formatIDR(activeShift.expectedCash)}
              </span>
            </button>
          ) : (
            <button
              onClick={() => setShowOpenShiftModal(true)}
              className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-panel-2 hover:bg-[#4F3223] text-accent-ink border border-accent/50 text-xs font-bold transition cursor-pointer min-h-[44px] sm:min-h-[40px] whitespace-nowrap shrink-0"
              title="Buka shift kasir"
              aria-label="Buka Shift Kasir"
            >
              <Unlock className="w-3.5 h-3.5 shrink-0 text-accent-ink" />
              <span className="inline sm:hidden text-[11px] font-extrabold">SHIFT</span>
              <span className="hidden sm:inline font-extrabold">Buka Shift</span>
            </button>
          )}

          {/* Cloud Sync Status Indicator & Manual Trigger */}
          <button
            onClick={() => repo.syncWithCloud()}
            disabled={syncInfo.isSyncing}
            className={`flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] shrink-0 ${
              syncInfo.isSyncing
                ? 'bg-amber-950/80 border-amber-500/50 text-amber-300'
                : syncInfo.pendingCount > 0
                ? 'bg-orange-950/80 border-orange-500/50 text-orange-300'
                : syncInfo.status === 'ERROR'
                ? 'bg-red-950/80 border-red-500/50 text-red-300'
                : 'bg-panel-2 hover:bg-panel-2 border-accent/30 text-on-panel'
            }`}
            title={
              syncInfo.isSyncing
                ? 'Menyinkronkan data...'
                : syncInfo.pendingCount > 0
                ? `${syncInfo.pendingCount} antrean menunggu sinkronisasi.`
                : 'Tersinkron cloud. Klik untuk refresh.'
            }
            aria-label="Sinkronisasi Cloud"
          >
            <RefreshCw
              className={`w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0 ${syncInfo.isSyncing ? 'animate-spin text-amber-400' : 'text-accent-ink'}`}
            />
            <span className="hidden md:inline">
              {syncInfo.isSyncing
                ? 'Sinkron...'
                : syncInfo.pendingCount > 0
                ? `Sync (${syncInfo.pendingCount})`
                : 'Cloud'}
            </span>
          </button>

          {/* Shift & Task Notifications Bell */}
          <button
            onClick={() => setShowNotificationsModal(true)}
            className="relative flex items-center justify-center p-2 rounded-xl bg-panel-2 border border-accent/30 hover:bg-panel-2 text-on-panel transition cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] shrink-0"
            title="Notifikasi Shift & Tugas"
            aria-label="Pemberitahuan Shift Kasir"
          >
            <Bell className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-accent-ink" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-danger text-white text-[9px] font-black flex items-center justify-center shadow-xs">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {/* Desktop-Only Action Buttons */}
          <div className="hidden lg:flex items-center gap-1.5 shrink-0">
            {/* Customer Facing Display (CFD) Launcher */}
            <button
              type="button"
              onClick={() => setShowCFDModal(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-panel-2 hover:bg-panel-2 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent border border-accent/30 text-xs font-bold text-on-panel cursor-pointer min-h-[40px] whitespace-nowrap shrink-0 transition-all duration-150"
              title="Kelola Layar Pelanggan (CFD)"
            >
              <Monitor className="w-3.5 h-3.5 text-accent-ink" />
              <span>CFD</span>
            </button>

            {/* Attendance Clock In/Out */}
            <button
              type="button"
              onClick={() => setShowAttendanceModal(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-panel-2 hover:bg-panel-2 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent border border-accent/30 text-xs font-bold text-on-panel cursor-pointer min-h-[40px] whitespace-nowrap shrink-0 transition-all duration-150"
              title="Catat kehadiran kerja harian"
            >
              <Clock className="w-3.5 h-3.5 text-accent-ink" />
              <span>Absensi</span>
            </button>

            {/* Quick Screen Lock Button */}
            <button
              type="button"
              onClick={() => {
                setLockScreenError(null);
                setUnlockPin('');
                setIsScreenLocked(true);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-panel-2 hover:bg-panel-2 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent border border-accent/30 text-xs font-bold text-on-panel cursor-pointer min-h-[40px] whitespace-nowrap shrink-0 transition-all duration-150"
              title="Kunci layar kasir sementara (buka dengan PIN)"
            >
              <Lock className="w-3.5 h-3.5 text-accent-ink" />
              <span>Kunci</span>
            </button>
          </div>

          {/* User Profile & Quick Actions Menu Trigger */}
          <div className="flex items-center gap-1 sm:gap-1.5 pl-1.5 sm:pl-2 border-l border-accent/25 shrink-0">
            {/* Desktop User Profile Trigger */}
            <button
              type="button"
              onClick={() => setShowAccountProfileModal(true)}
              className="hidden lg:flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-panel-2 hover:bg-panel-2 border border-accent/30 text-left transition cursor-pointer min-h-[40px]"
              title="Lihat & kelola profil akun Anda"
            >
              <UserIcon className="w-4 h-4 text-accent-ink shrink-0" />
              <div className="text-right hidden xl:block">
                <div className="text-xs font-extrabold text-on-panel leading-tight truncate max-w-[120px]">
                  {currentUser.name}
                </div>
                <div className="text-[10px] font-bold text-accent-ink">{currentUser.role}</div>
              </div>
              <span className="xl:hidden text-xs font-bold text-on-panel">Profil</span>
            </button>

            {/* Mobile / Tablet Quick Profile & System Actions Trigger */}
            <button
              type="button"
              onClick={() => setShowProfileDrawer(true)}
              className="lg:hidden p-2 rounded-xl text-on-panel hover:bg-panel-2 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent border border-accent/30 transition-all duration-150 cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center shrink-0"
              title="Profil & Pengaturan"
              aria-label="Buka Profil & Sistem"
            >
              <UserIcon className="w-4 h-4 text-accent-ink" />
            </button>

            {/* Desktop Logout Button */}
            <button
              onClick={() => {
                void handleRequestLogout(false);
              }}
              className="hidden lg:flex p-2 rounded-xl text-accent-ink/70 hover:text-red-400 hover:bg-red-950/40 transition cursor-pointer min-h-[40px] min-w-[40px] items-center justify-center"
              title="Keluar Akun"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container - Fluid & Well-Spaced Across Desktop, Tablet, and Mobile */}
      <div className="max-w-[1600px] mx-auto w-full px-3 sm:px-4 md:px-6 py-4 flex-1 flex flex-col pb-24 md:pb-8">
        {/* Compact Coffee Shop Context Strip (Warm Espresso Gradient — No External Image) */}
        {activeTab === 'pos' && (
          <div className="relative rounded-2xl sm:rounded-3xl overflow-hidden mb-4 border border-accent/40 shadow-[0_8px_24px_rgba(28,19,14,0.16)] bg-gradient-to-r from-[#1A110C] via-[#281A12] to-panel">
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(214,163,93,0.18),transparent_60%)]"
            />
            <div className="absolute bottom-0 inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-accent to-transparent" />

            <div className="relative z-10 px-4 sm:px-6 py-3 sm:py-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-accent-ink flex flex-wrap items-center gap-2">
                  <span>{currentOutlet?.name || 'Outlet Pusat'}</span>
                  <span aria-hidden="true" className="text-accent-ink/50">·</span>
                  <span>{activeShift ? `Kasir: ${activeShift.employeeName}` : 'Shift Belum Dibuka'}</span>
                </div>
                <h1 className="text-base sm:text-xl font-black text-on-panel tracking-tight truncate">
                  {currentTenant.name}
                </h1>
              </div>

              <div className="text-[11px] sm:text-xs font-semibold text-on-panel/85 flex items-center gap-2 shrink-0 tabular-nums">
                <span>{products.length} Menu</span>
                <span aria-hidden="true" className="text-accent-ink/60">·</span>
                <span className="text-accent-ink font-bold truncate max-w-[200px] sm:max-w-[280px]">
                  {currentOutlet?.address || 'Dine In & Take Away'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Tabs with Tablet Scroll Fade & Quick-Scroll Arrows */}
        <div className="hidden md:block relative mb-5">
          {navScrollState.left && (
            <button
              type="button"
              onClick={() => scrollTabsBy(-220)}
              aria-label="Geser tab ke kiri"
              className="absolute left-1.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-xl bg-panel/95 border border-accent/40 text-accent-ink flex items-center justify-center shadow-md hover:bg-panel-2 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          {navScrollState.right && (
            <button
              type="button"
              onClick={() => scrollTabsBy(220)}
              aria-label="Geser tab ke kanan"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-xl bg-panel/95 border border-accent/40 text-accent-ink flex items-center justify-center shadow-md hover:bg-panel-2 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
          <nav
            ref={navScrollRef}
            onScroll={updateNavScrollState}
            aria-label="Navigasi modul aplikasi"
            className="flex items-center gap-1 p-1.5 bg-panel rounded-2xl shadow-md border border-accent/35 overflow-x-auto scrollbar-none scroll-smooth"
          >
          <button
            type="button"
            onClick={() => setActiveTab('pos')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              activeTab === 'pos'
                ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
            }`}
          >
            <ShoppingBag className="w-4 h-4 shrink-0" />
            <span>Kasir POS</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('transactions')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              activeTab === 'transactions'
                ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
            }`}
          >
            <ReceiptText className="w-4 h-4 shrink-0" />
            <span>Transaksi</span>
          </button>

          {isOwnerOrAdmin && (
            <button
              onClick={() => setActiveTab('inventaris')}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[40px] ${
                activeTab === 'inventaris'
                  ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                  : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
              }`}
            >
              <Boxes className="w-4 h-4" />
              <span>Inventaris</span>
            </button>
          )}

          {isOwnerOrAdmin && (
            <button
              onClick={() => setActiveTab('ingredients')}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[40px] ${
                activeTab === 'ingredients'
                  ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                  : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>Bahan Baku</span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('shifts')}
            className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[40px] ${
              activeTab === 'shifts'
                ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Shift & Kas Laci</span>
          </button>

          {isOwnerOrAdmin && (
            <button
              onClick={() => setActiveTab('employees')}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[40px] ${
                activeTab === 'employees'
                  ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                  : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Staf & Absensi</span>
            </button>
          )}

          {isOwnerOrAdmin && (
            <button
              onClick={() => setActiveTab('payroll')}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[40px] ${
                activeTab === 'payroll'
                  ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                  : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
              }`}
            >
              <DollarSign className="w-4 h-4" />
              <span>Penggajian & Slip</span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('incidents')}
            className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[40px] ${
              activeTab === 'incidents'
                ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
            }`}
          >
            <AlertOctagon className="w-4 h-4" />
            <span>Insiden & Kerusakan</span>
          </button>

          {isOwnerOrAdmin && (
            <button
              onClick={() => setActiveTab('monitoring')}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[40px] ${
                activeTab === 'monitoring'
                  ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                  : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
              }`}
            >
              <TrendingUp className="w-4 h-4" />
              <span>Owner Monitoring</span>
            </button>
          )}

          {isOwner && (
            <button
              onClick={() => setActiveTab('subscription')}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[40px] ${
                activeTab === 'subscription'
                  ? 'bg-gradient-to-r from-accent to-accent text-ink font-black shadow-sm'
                  : 'text-on-panel/80 hover:bg-panel-2 hover:text-on-panel'
              }`}
            >
              <Crown className="w-4 h-4 text-accent-ink" />
              <span>Langganan SaaS</span>
            </button>
          )}
        </nav>
        </div>

        {/* Empty State Onboarding banner when brand new */}
        {isBrandNewTenant && activeTab === 'pos' && (
          <EmptyStateWizard
            onOpenAddProduct={() => setShowAddProductModal(true)}
            onOpenAddIngredient={() => setActiveTab('ingredients')}
            onOpenAddEmployee={() => setActiveTab('employees')}
            onOpenShift={() => setShowOpenShiftModal(true)}
          />
        )}

        {/* Active Tab Views (Lazy-Loaded per Tab) */}
        <div className="flex-1">
          <Suspense fallback={<TabLoadingFallback />}>
          {activeTab === 'pos' && (
            <POSTab
              cartResetVersion={cartResetVersion}
              onOpenPayment={(
                items,
                subtotal,
                tax,
                serviceCharge,
                discount,
                total,
                orderType,
                tableNo,
                custName,
                discType,
                discValue
              ) => {
                setPendingPaymentData({
                  items,
                  subtotal,
                  tax,
                  serviceCharge,
                  discount,
                  discountType: discType,
                  discountValue: discValue,
                  total,
                  orderType,
                  tableNumber: tableNo,
                  customerName: custName
                });
              }}
              onOpenShiftModal={() => setShowOpenShiftModal(true)}
              onOpenCFDModal={() => setShowCFDModal(true)}
              onOpenAddProduct={() => setShowAddProductModal(true)}
            />
          )}

          {activeTab === 'transactions' && (
            <TransactionsModuleTab onReprintOrder={(order) => setCompletedOrder(order)} />
          )}

          {activeTab === 'inventaris' && <InventarisTab />}

          {activeTab === 'ingredients' && <InventoryTab />}

          {activeTab === 'shifts' && (
            <div className="space-y-4 sm:space-y-6">
              {/* Header Banner */}
              <div className="bg-surface p-4 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xs border border-line/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg sm:text-xl font-black text-ink">Kontrol Shift Kasir & Rekonsiliasi</h2>
                    <span className="text-xs font-bold text-brand">
                      · {currentOutlet?.name}
                    </span>
                  </div>
                  <p className="text-xs text-brand mt-0.5">
                    {isOwner
                      ? 'Kelola jadwal shift, tarif upah, dan rekonsiliasi kas laci.'
                      : isOwnerOrAdmin
                      ? 'Jadwalkan shift kasir dan kelola sesi laci kas.'
                      : 'Pantau sesi shift aktif, jadwal kerja, dan rincian upah Anda.'}
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <ExportMenu
                    compact
                    label="Export Jadwal & Kas Shift"
                    options={() => {
                      const schedules = isOwnerOrAdmin
                        ? repo.getShiftSchedules(currentOutlet?.id)
                        : repo.getMyShiftSchedules(currentUser?.id);
                      return {
                        filename: `laporan-shift-kasir-${currentOutlet?.code || 'outlet'}`,
                        title: 'Laporan Penjadwalan Shift Kasir & Rekonsiliasi Kas Laci',
                        tenantName: currentTenant.name,
                        outletName: currentOutlet?.name,
                        generatedBy: currentUser.name,
                        summaryItems: [
                          {
                            label: 'Status Shift Berjalan',
                            value: activeShift ? `AKTIF (${activeShift.employeeName})` : 'Tidak Ada Shift Aktif'
                          },
                          {
                            label: 'Kas Modal Awal Shift',
                            value: activeShift ? formatIDR(activeShift.openingCash) : 'Rp 0'
                          },
                          {
                            label: 'Ekspektasi Kas Laci',
                            value: activeShift ? formatIDR(activeShift.expectedCash) : 'Rp 0'
                          },
                          {
                            label: 'Total Jadwal Shift',
                            value: `${schedules.length} Jadwal`
                          }
                        ],
                        columns: [
                          { header: 'Nama Shift', key: 'shiftName', width: 1.3 },
                          { header: 'Tanggal', key: 'date', width: 1 },
                          { header: 'Jam Kerja', key: 'hours', width: 1.1, align: 'center' },
                          { header: 'Nama Kasir', key: 'employeeName', width: 1.4 },
                          { header: 'Upah Pokok', key: 'wage', width: 1.1, align: 'right', isCurrency: true },
                          { header: 'Tunjangan', key: 'allowance', width: 1.1, align: 'right', isCurrency: true },
                          { header: 'Total Upah Shift', key: 'totalWage', width: 1.2, align: 'right', isCurrency: true },
                          { header: 'Status', key: 'status', width: 1, align: 'center' }
                        ],
                        rows: schedules.map((sch) => ({
                          shiftName: sch.shiftName,
                          date: sch.date,
                          hours: `${sch.startTime} - ${sch.endTime}`,
                          employeeName: sch.employeeName,
                          wage: formatIDR(sch.shiftWage),
                          allowance: formatIDR((sch.mealAllowance || 0) + (sch.transportAllowance || 0)),
                          totalWage: formatIDR(sch.totalEstimatedWage),
                          status: sch.status
                        }))
                      };
                    }}
                  />

                  {isOwner && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowSalaryPolicyModal(true)}
                      className="min-h-[40px] text-xs font-bold whitespace-nowrap"
                      leftIcon={<DollarSign className="w-3.5 h-3.5 text-accent-ink" />}
                    >
                      Atur Tarif Gaji & Shift
                    </Button>
                  )}

                  {isOwnerOrAdmin && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowCreateScheduleModal(true)}
                      className="min-h-[40px] text-xs font-bold whitespace-nowrap"
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                    >
                      Jadwalkan Shift Kasir
                    </Button>
                  )}

                  {!activeShift ? (
                    isOwnerOrAdmin && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setShowOpenShiftModal(true)}
                        className="min-h-[40px] text-xs font-bold whitespace-nowrap"
                        leftIcon={<Unlock className="w-3.5 h-3.5 text-accent-ink" />}
                      >
                        Buka Shift Kasir Baru
                      </Button>
                    )
                  ) : (
                    isOwnerOrAdmin && (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setShowCloseShiftModal(true)}
                        className="min-h-[40px] text-xs font-bold whitespace-nowrap"
                        leftIcon={<Lock className="w-3.5 h-3.5" />}
                      >
                        Tutup Shift & Rekonsiliasi
                      </Button>
                    )
                  )}
                </div>
              </div>

              {/* Cashier Active Shift Card */}
              {activeShift ? (
                <div className="p-4 sm:p-6 rounded-2xl sm:rounded-3xl bg-surface border border-ok-ink/40 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-line gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-extrabold text-base sm:text-lg text-ink">
                          Shift Kasir Sedang Berjalan: {activeShift.employeeName}
                        </h3>
                        <span className="text-xs font-bold text-ok-ink">
                          · AKTIF
                        </span>
                      </div>
                      {activeShift.openedByAdminName && (
                        <p className="text-xs text-muted mt-0.5">
                          Dibuka resmi oleh: <span className="font-bold text-brand">{activeShift.openedByAdminName}</span>
                        </p>
                      )}
                    </div>
                    <div className="text-left sm:text-right">
                      <span className="text-xs text-muted font-mono tabular-nums block">
                        Mulai: {new Date(activeShift.startTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      {activeShift.assignedWage ? (
                        <span className="text-xs font-black text-ok-ink tabular-nums">
                          Upah Shift Ditetapkan: {formatIDR(activeShift.assignedWage)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="p-3.5 sm:p-4 rounded-2xl bg-canvas border border-line/80 min-w-0">
                      <div className="text-xs text-muted font-medium truncate">Kas Modal Awal</div>
                      <div className="text-lg sm:text-xl font-black text-ink mt-1 tabular-nums truncate">
                        {formatIDR(activeShift.openingCash)}
                      </div>
                    </div>

                    <div className="p-3.5 sm:p-4 rounded-2xl bg-canvas border border-line/80 min-w-0">
                      <div className="text-xs text-muted font-medium truncate">Penjualan Tunai Shift Ini</div>
                      <div className="text-lg sm:text-xl font-black text-ok-ink mt-1 tabular-nums truncate">
                        +{formatIDR(activeShift.cashSalesTotal)}
                      </div>
                    </div>

                    <div className="p-3.5 sm:p-4 rounded-2xl bg-canvas border border-line/80 min-w-0">
                      <div className="text-xs text-muted font-medium truncate">Ekspektasi Uang Fisik di Laci</div>
                      <div className="text-lg sm:text-xl font-black text-brand mt-1 tabular-nums truncate">
                        {formatIDR(activeShift.expectedCash)}
                      </div>
                    </div>

                    <div className="p-3.5 sm:p-4 rounded-2xl bg-canvas border border-line/80 min-w-0">
                      <div className="text-xs text-muted font-medium truncate">Total Transaksi Selesai</div>
                      <div className="text-lg sm:text-xl font-black text-blue-700 mt-1 tabular-nums truncate">
                        {activeShift.totalOrdersCount} Pesanan
                      </div>
                    </div>
                  </div>
                </div>
              ) : !isOwnerOrAdmin ? (
                <div className="p-6 sm:p-8 rounded-3xl bg-surface border border-line/80 text-center space-y-3 shadow-xs">
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
                    <Clock className="w-6 h-6" />
                  </div>
                  <h3 className="font-black text-base text-ink">Belum Ada Shift Kasir Aktif</h3>
                  <p className="text-xs text-muted max-w-md mx-auto">
                    Sesi kasir dibuka oleh Owner atau Admin. Transaksi dan upah shift tercatat otomatis saat shift aktif.
                  </p>
                </div>
              ) : null}

              {/* Staf Kasir Perspective: Jadwal Shift & Upah Saya */}
              {!isOwnerOrAdmin && (
                <div className="bg-surface p-4 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xs border border-line/80 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-line">
                    <div>
                      <h3 className="font-extrabold text-sm sm:text-base text-ink flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-accent-ink" />
                        Jadwal Shift & Upah Saya
                      </h3>
                      <p className="text-xs text-muted mt-0.5">
                        Jadwal kerja dan rincian upah resmi yang ditetapkan oleh Owner/Admin toko.
                      </p>
                    </div>
                    {unreadCount > 0 && (
                      <button
                        onClick={() => setShowNotificationsModal(true)}
                        className="text-xs font-bold text-brand bg-amber-50 px-2.5 py-1 rounded-xl border border-amber-200 hover:bg-amber-100 transition cursor-pointer"
                      >
                        {unreadCount} Pesan Baru
                      </button>
                    )}
                  </div>

                  {repo.getMyShiftSchedules(currentUser?.id).length === 0 ? (
                    <div className="text-center py-6 text-muted text-xs">
                      Belum ada jadwal penugasan shift mendatang untuk Anda.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {repo.getMyShiftSchedules(currentUser?.id).map((sch) => (
                        <div
                          key={sch.id}
                          className={`p-4 rounded-2xl border transition ${
                            sch.status === 'ACTIVE'
                              ? 'bg-ok/5 border-ok-ink/30'
                              : 'bg-canvas border-line'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="font-black text-sm text-ink block">
                                {sch.shiftName}
                              </span>
                              <span className="text-xs text-muted font-medium tabular-nums">
                                Tanggal: {sch.date} · Jam {sch.startTime} - {sch.endTime}
                              </span>
                            </div>
                            <span className="text-[11px] font-bold text-brand">
                              {sch.status === 'ACTIVE'
                                ? 'Sedang Bertugas'
                                : sch.status === 'CONFIRMED'
                                ? 'Siap Hadir'
                                : 'Perlu Konfirmasi'}
                            </span>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-line/70 flex items-center justify-between text-xs">
                            <span className="font-bold text-muted">Total Upah Shift:</span>
                            <span className="font-black text-sm text-ok-ink tabular-nums">
                              {formatIDR(sch.totalEstimatedWage)}
                            </span>
                          </div>

                          {sch.status === 'SCHEDULED' && (
                            <div className="mt-3 pt-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => repo.confirmShiftSchedule(sch.id)}
                                className="w-full text-xs font-bold"
                                leftIcon={<Check className="w-3.5 h-3.5 text-ok-ink" />}
                              >
                                Konfirmasi Siap Hadir
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Admin / Owner Perspective: Daftar Penjadwalan Shift & Upah Kasir */}
              {isOwnerOrAdmin && (
                <div className="bg-surface p-4 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xs border border-line/80 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-line gap-2">
                    <div>
                      <h3 className="font-extrabold text-sm sm:text-base text-ink flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-accent-ink" />
                        Daftar Penjadwalan Shift & Upah Kasir
                      </h3>
                      <p className="text-xs text-muted mt-0.5">
                        Kelola jadwal jam shift kasir yang telah disesuaikan dan buka sesi laci kas langsung dari jadwal.
                      </p>
                    </div>

                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setShowCreateScheduleModal(true)}
                      className="min-h-[38px] text-xs font-bold self-start sm:self-auto whitespace-nowrap"
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                    >
                      Jadwalkan Shift Baru
                    </Button>
                  </div>

                  {repo.getShiftSchedules(currentOutlet?.id).length === 0 ? (
                    <div className="text-center py-10 bg-canvas rounded-2xl border border-dashed border-line text-muted space-y-2">
                      <Calendar className="w-8 h-8 mx-auto opacity-50" />
                      <p className="text-xs font-medium text-muted">Belum ada jadwal shift kasir untuk outlet ini.</p>
                      <button
                        onClick={() => setShowCreateScheduleModal(true)}
                        className="text-xs font-bold text-brand underline hover:text-ink cursor-pointer"
                      >
                        Buat jadwal shift kasir pertama
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {repo.getShiftSchedules(currentOutlet?.id).map((sch) => (
                        <div
                          key={sch.id}
                          className="p-4 rounded-2xl bg-canvas border border-line/90 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition hover:border-accent/60"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-black text-sm text-ink">
                                {sch.shiftName}
                              </span>
                              <span className="text-xs font-bold text-brand">
                                · {sch.status === 'ACTIVE'
                                  ? 'Sedang Berjalan'
                                  : sch.status === 'CONFIRMED'
                                  ? 'Terkonfirmasi'
                                  : sch.status === 'COMPLETED'
                                  ? 'Selesai'
                                  : 'Terjadwal'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted tabular-nums">
                              <span className="flex items-center gap-1">
                                <UserIcon className="w-3.5 h-3.5 text-brand" />
                                Kasir: <strong className="text-ink">{sch.employeeName}</strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Tanggal: <strong className="text-ink">{sch.date}</strong></span>
                              <span aria-hidden="true">·</span>
                              <span>Jam Kerja: <strong className="text-ink font-mono">{sch.startTime} - {sch.endTime}</strong></span>
                            </div>

                            <div className="text-[11px] text-muted tabular-nums">
                              Rincian: Upah Pokok {formatIDR(sch.shiftWage)} · Makan {formatIDR(sch.mealAllowance)} · Transport {formatIDR(sch.transportAllowance)}
                              {sch.notes ? ` · Catatan: "${sch.notes}"` : ''}
                            </div>
                          </div>

                          <div className="flex items-center justify-between lg:justify-end gap-4 pt-3 lg:pt-0 border-t lg:border-t-0 border-line/80 shrink-0">
                            <div className="text-left lg:text-right">
                              <span className="text-[10px] text-muted block font-semibold">Total Upah Shift</span>
                              <span className="text-sm sm:text-base font-black text-ok-ink tabular-nums">
                                {formatIDR(sch.totalEstimatedWage)}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {sch.status !== 'ACTIVE' && sch.status !== 'COMPLETED' && !activeShift && (
                                <button
                                  onClick={() => {
                                    setSelectedScheduleForShift(sch);
                                    setShowOpenShiftModal(true);
                                  }}
                                  className="px-3.5 py-2 rounded-xl bg-panel hover:bg-panel-2 text-on-panel text-xs font-bold transition cursor-pointer min-h-[38px] whitespace-nowrap"
                                  title="Buka shift kasir langsung untuk jadwal ini"
                                >
                                  Buka Shift
                                </button>
                              )}

                              <button
                                onClick={() => repo.deleteShiftSchedule(sch.id)}
                                className="p-2 rounded-xl text-muted hover:text-red-700 hover:bg-red-50 transition cursor-pointer min-h-[38px]"
                                title="Hapus Jadwal Shift"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'employees' && <EmployeesTab />}

          {activeTab === 'payroll' && <PayrollTab />}

          {activeTab === 'incidents' && <IncidentsTab />}

          {activeTab === 'monitoring' && (
            <MonitoringTab
              onOpenPrinterSettings={() => setShowPrinterModal(true)}
              onOpenOutletLogo={() => setShowOutletLogoModal(true)}
              onOpenCustomReceipt={() => setShowCustomReceiptModal(true)}
              onOpenEdcSettings={() => setShowEdcModal(true)}
            />
          )}

          {activeTab === 'subscription' && <SubscriptionsTab />}
          </Suspense>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar (md:hidden) - With Safe Area Padding & 100% Menu Access */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface/95 backdrop-blur-md border-t border-line pb-safe shadow-lg">
        <div className="flex items-center justify-around px-2 py-1.5 h-14">
          {/* Kasir POS */}
          <button
            onClick={() => setActiveTab('pos')}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-bold transition min-h-[44px] ${
              activeTab === 'pos' ? 'text-brand' : 'text-muted hover:text-muted'
            }`}
          >
            <ShoppingBag className="w-5 h-5" />
            <span>Kasir</span>
          </button>

          {/* Bahan Baku */}
          {isOwnerOrAdmin && (
            <button
              onClick={() => setActiveTab('ingredients')}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-bold transition min-h-[44px] ${
                activeTab === 'ingredients'
                  ? 'text-brand'
                  : 'text-muted hover:text-muted'
              }`}
            >
              <Package className="w-5 h-5" />
              <span>Bahan</span>
            </button>
          )}

          {/* Shift Kasir */}
          <button
            onClick={() => setActiveTab('shifts')}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-bold transition min-h-[44px] ${
              activeTab === 'shifts' ? 'text-brand' : 'text-muted hover:text-muted'
            }`}
          >
            <Clock className="w-5 h-5" />
            <span>Shift</span>
          </button>

          {/* Laporan Monitoring (for Owner/Admin) */}
          {isOwnerOrAdmin && (
            <button
              onClick={() => setActiveTab('monitoring')}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-bold transition min-h-[44px] ${
                activeTab === 'monitoring' ? 'text-brand' : 'text-muted hover:text-muted'
              }`}
            >
              <TrendingUp className="w-5 h-5" />
              <span>Monitoring</span>
            </button>
          )}

          {/* Menu Lainnya Button (Buka Bottom Sheet Semua Menu) */}
          <button
            onClick={() => setShowMoreDrawer(true)}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-bold transition min-h-[44px] relative ${
              ['transactions', 'inventaris', 'employees', 'payroll', 'incidents', 'subscription'].includes(activeTab)
                ? 'text-brand'
                : 'text-muted hover:text-muted'
            }`}
            title="Buka menu lengkap lainnya"
          >
            <Menu className="w-5 h-5" />
            <span>Lainnya</span>
            {['transactions', 'inventaris', 'employees', 'payroll', 'incidents', 'subscription'].includes(activeTab) && (
              <span className="w-1.5 h-1.5 rounded-full bg-primary absolute top-1 right-1/4" />
            )}
          </button>
        </div>
      </nav>

      {/* Mobile "Menu Lainnya" Bottom Sheet Drawer (Guarantees 100% Mobile Access) */}
      {showMoreDrawer && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-xs md:hidden animate-in fade-in">
          <div
            className="fixed inset-0"
            onClick={() => setShowMoreDrawer(false)}
            aria-label="Tutup menu"
          />
          <div className="relative w-full bg-surface rounded-t-3xl shadow-2xl p-5 pb-safe z-10 max-h-[85dvh] overflow-y-auto animate-in slide-up">
            <div className="w-12 h-1.5 rounded-full bg-gray-300 mx-auto mb-4" />

            <div className="flex items-center justify-between pb-3 border-b border-line mb-4">
              <div className="flex items-center gap-2">
                <Store className="w-5 h-5 text-brand" />
                <h3 className="font-black text-base text-ink">Menu Lengkap</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowMoreDrawer(false)}
                aria-label="Tutup menu"
                className="min-h-[44px] min-w-[44px] rounded-xl text-muted hover:text-ink bg-subtle flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs font-bold text-ink">
              <button
                onClick={() => {
                  setActiveTab('pos');
                  setShowMoreDrawer(false);
                }}
                className={`w-full flex items-center justify-between p-3 rounded-2xl transition ${
                  activeTab === 'pos' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                }`}
              >
                <div className="flex items-center gap-3">
                  <ShoppingBag className="w-4 h-4" />
                  <span>Kasir POS Utama</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>

              <button
                onClick={() => {
                  setActiveTab('transactions');
                  setShowMoreDrawer(false);
                }}
                className={`w-full flex items-center justify-between p-3 rounded-2xl transition min-h-[44px] ${
                  activeTab === 'transactions' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                }`}
              >
                <div className="flex items-center gap-3">
                  <ReceiptText className="w-4 h-4" />
                  <span>Riwayat & Kontrol Transaksi</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>

              {isOwnerOrAdmin && (
                <>
                  <button
                    onClick={() => {
                      setActiveTab('inventaris');
                      setShowMoreDrawer(false);
                    }}
                    className={`w-full flex items-center justify-between p-3 rounded-2xl transition ${
                      activeTab === 'inventaris' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Boxes className="w-4 h-4" />
                      <span>Inventaris (Aset & Perlengkapan)</span>
                    </div>
                    <ChevronRight className="w-4 h-4 opacity-50" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('ingredients');
                      setShowMoreDrawer(false);
                    }}
                    className={`w-full flex items-center justify-between p-3 rounded-2xl transition ${
                      activeTab === 'ingredients'
                        ? 'bg-panel text-on-panel'
                        : 'hover:bg-canvas'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Package className="w-4 h-4" />
                      <span>Bahan Baku & Resep Auto-Deduct</span>
                    </div>
                    <ChevronRight className="w-4 h-4 opacity-50" />
                  </button>
                </>
              )}

              <button
                onClick={() => {
                  setActiveTab('shifts');
                  setShowMoreDrawer(false);
                }}
                className={`w-full flex items-center justify-between p-3 rounded-2xl transition ${
                  activeTab === 'shifts' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Clock className="w-4 h-4" />
                  <span>Shift & Rekonsiliasi Kas Laci</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>

              {isOwnerOrAdmin && (
                <button
                  onClick={() => {
                    setActiveTab('employees');
                    setShowMoreDrawer(false);
                  }}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl transition ${
                    activeTab === 'employees' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Users className="w-4 h-4" />
                    <span>Manajemen Staf & Absensi</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-50" />
                </button>
              )}

              {isOwnerOrAdmin && (
                <button
                  onClick={() => {
                    setActiveTab('payroll');
                    setShowMoreDrawer(false);
                  }}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl transition ${
                    activeTab === 'payroll' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <DollarSign className="w-4 h-4" />
                    <span>Penggajian (Payroll) & Slip Gaji</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-50" />
                </button>
              )}

              <button
                onClick={() => {
                  setActiveTab('incidents');
                  setShowMoreDrawer(false);
                }}
                className={`w-full flex items-center justify-between p-3 rounded-2xl transition ${
                  activeTab === 'incidents' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                }`}
              >
                <div className="flex items-center gap-3">
                  <AlertOctagon className="w-4 h-4" />
                  <span>Insiden, Barang Pecah & Kerusakan</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>

              {isOwnerOrAdmin && (
                <button
                  onClick={() => {
                    setActiveTab('monitoring');
                    setShowMoreDrawer(false);
                  }}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl transition ${
                    activeTab === 'monitoring' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <TrendingUp className="w-4 h-4" />
                    <span>Owner Remote Monitoring & Omzet</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-50" />
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('subscription');
                    setShowMoreDrawer(false);
                  }}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl transition-colors duration-150 cursor-pointer ${
                    activeTab === 'subscription' ? 'bg-panel text-on-panel' : 'hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Crown className="w-4 h-4 text-accent-ink" />
                    <span>Paket Langganan SaaS</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-50" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile / Tablet Quick Profile & System Actions Drawer */}
      {showProfileDrawer && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-xs lg:hidden animate-in fade-in">
          <div
            className="fixed inset-0"
            onClick={() => setShowProfileDrawer(false)}
            aria-label="Tutup profil"
          />
          <div className="relative w-full bg-surface rounded-t-3xl shadow-2xl p-5 pb-safe z-10 max-h-[85dvh] overflow-y-auto animate-in slide-up">
            <div className="w-12 h-1.5 rounded-full bg-gray-300 mx-auto mb-4" />

            <div className="flex items-center justify-between pb-3 border-b border-line mb-4">
              <div>
                <h3 className="font-black text-base text-ink">{currentUser.name}</h3>
                <p className="text-xs text-muted">{currentUser.email || currentUser.phone}</p>
                <span className="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-panel text-on-panel">
                  Role: {currentUser.role}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileDrawer(false)}
                aria-label="Tutup profil"
                className="min-h-[44px] min-w-[44px] rounded-xl text-muted hover:text-ink bg-subtle flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-xs font-bold text-ink">
              <button
                onClick={() => {
                  setShowProfileDrawer(false);
                  setShowAccountProfileModal(true);
                }}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-panel text-on-panel hover:bg-panel-2 transition cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <UserIcon className="w-4 h-4 text-accent-ink" />
                  <span>Profil & Biodata Akun Saya</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-70" />
              </button>

              <button
                onClick={() => {
                  setShowProfileDrawer(false);
                  setShowAttendanceModal(true);
                }}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-canvas hover:bg-subtle transition"
              >
                <div className="flex items-center gap-3">
                  <Clock className="w-4 h-4 text-brand" />
                  <span>Catat Kehadiran Absensi</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>

              <button
                onClick={() => {
                  setShowProfileDrawer(false);
                  setLockScreenError(null);
                  setUnlockPin('');
                  setIsScreenLocked(true);
                }}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-canvas hover:bg-subtle transition"
              >
                <div className="flex items-center gap-3">
                  <Lock className="w-4 h-4 text-brand" />
                  <span>Kunci Layar Kasir Sementara</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>

              <button
                onClick={() => {
                  setShowProfileDrawer(false);
                  setShowCFDModal(true);
                }}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-canvas hover:bg-subtle transition"
              >
                <div className="flex items-center gap-3">
                  <Monitor className="w-4 h-4 text-accent-ink" />
                  <span>Kelola Layar Pelanggan (CFD)</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>

              <button
                onClick={() => {
                  setShowProfileDrawer(false);
                  setShowEdcModal(true);
                }}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-canvas hover:bg-subtle transition"
              >
                <div className="flex items-center gap-3">
                  <CreditCard className="w-4 h-4 text-brand" />
                  <span>Pengaturan & Koneksi Mesin EDC</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>

              {/* Download / Install Aplikasi APK & PWA untuk Mobile & Tablet */}
              <PWAInstallButton variant="menu-item" />

              <div className="pt-2">
                <button
                  onClick={() => {
                    void handleRequestLogout(false);
                  }}
                  className="w-full flex items-center justify-center gap-2 p-3 rounded-2xl bg-red-50 text-red-700 hover:bg-red-100 transition font-black min-h-[44px]"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Keluar Akun (Logout)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lazy-Loaded Operational Modals */}
      <Suspense fallback={null}>
        {/* Payment Processing Modal */}
        {pendingPaymentData && (
          <PaymentModal
            totalAmount={pendingPaymentData.total}
            subtotal={pendingPaymentData.subtotal}
            taxAmount={pendingPaymentData.tax}
            serviceChargeAmount={pendingPaymentData.serviceCharge}
            discountAmount={pendingPaymentData.discount}
            orderType={pendingPaymentData.orderType}
            tableNumber={pendingPaymentData.tableNumber}
            customerName={pendingPaymentData.customerName}
            onConfirm={handleConfirmPayment}
            onClose={() => setPendingPaymentData(null)}
          />
        )}

        {/* Thermal Receipt Print & Preview Modal */}
        {completedOrder && (
          <ThermalReceiptModal
            order={completedOrder}
            outlet={
              outlets.find((o) => o.id === completedOrder.outletId) || currentOutlet
            }
            tenant={currentTenant}
            onClose={() => setCompletedOrder(null)}
          />
        )}

        {/* Shift Modals */}
        {showOpenShiftModal && (
          <OpenShiftModal
            initialScheduledItem={selectedScheduleForShift || undefined}
            onClose={() => {
              setShowOpenShiftModal(false);
              setSelectedScheduleForShift(null);
            }}
            onSuccess={() => {
              setShowOpenShiftModal(false);
              setSelectedScheduleForShift(null);
            }}
          />
        )}

        {showCloseShiftModal && activeShift && (
          <CloseShiftModal
            shift={activeShift}
            onClose={() => setShowCloseShiftModal(false)}
            onSuccess={() => setShowCloseShiftModal(false)}
          />
        )}

        {showCreateScheduleModal && (
          <CreateShiftScheduleModal
            onClose={() => setShowCreateScheduleModal(false)}
            onSuccess={() => setShowCreateScheduleModal(false)}
          />
        )}

        {showSalaryPolicyModal && (
          <EditSalaryPolicyModal
            onClose={() => setShowSalaryPolicyModal(false)}
            onSuccess={() => setShowSalaryPolicyModal(false)}
          />
        )}

        {showNotificationsModal && (
          <ShiftNotificationsModal
            onClose={() => setShowNotificationsModal(false)}
          />
        )}

        {/* Attendance Modal */}
        {showAttendanceModal && (
          <AttendanceModal
            onClose={() => setShowAttendanceModal(false)}
          />
        )}

        {/* Add Product Modal */}
        {showAddProductModal && (
          <AddProductModal
            onClose={() => setShowAddProductModal(false)}
            onSuccess={() => setShowAddProductModal(false)}
          />
        )}

        {/* CFD Manager Modal */}
        {showCFDModal && (
          <CFDManagerModal onClose={() => setShowCFDModal(false)} />
        )}

        {/* Thermal Printer Settings & Connection Modal */}
        {showPrinterModal && (
          <PrinterSettingsModal
            isOpen={showPrinterModal}
            onClose={() => setShowPrinterModal(false)}
            outletName={currentOutlet?.name}
            onOpenCustomReceipt={
              isOwnerOrAdmin
                ? () => {
                    setShowPrinterModal(false);
                    setShowCustomReceiptModal(true);
                  }
                : undefined
            }
          />
        )}

        {/* Physical EDC Terminal Settings & Hardware Pairing Modal */}
        {showEdcModal && (
          <EDCSettingsModal
            isOpen={showEdcModal}
            onClose={() => setShowEdcModal(false)}
            outletName={currentOutlet?.name}
          />
        )}

        {/* Outlet Logo Manager Modal (Strictly decoupled from Custom Receipt) */}
        {showOutletLogoModal && (
          <OutletLogoModal
            isOpen={showOutletLogoModal}
            onClose={() => setShowOutletLogoModal(false)}
            onOpenCustomReceipt={() => {
              setShowOutletLogoModal(false);
              setShowCustomReceiptModal(true);
            }}
            onNavigateToSubscription={
              isOwner
                ? () => {
                    setShowOutletLogoModal(false);
                    setActiveTab('subscription');
                  }
                : undefined
            }
          />
        )}

        {/* Custom Receipt Designer Modal */}
        {showCustomReceiptModal && (
          <CustomReceiptModal
            isOpen={showCustomReceiptModal}
            onClose={() => setShowCustomReceiptModal(false)}
            onOpenPrinterSettings={() => {
              setShowCustomReceiptModal(false);
              setShowPrinterModal(true);
            }}
            onOpenOutletLogo={() => {
              setShowCustomReceiptModal(false);
              setShowOutletLogoModal(true);
            }}
            onNavigateToSubscription={
              isOwner
                ? () => {
                    setShowCustomReceiptModal(false);
                    setActiveTab('subscription');
                  }
                : undefined
            }
          />
        )}
      </Suspense>

      {/* Add Outlet Modal */}
      <Modal
        isOpen={showAddOutletModal}
        onClose={() => setShowAddOutletModal(false)}
        title="Tambah Cabang Outlet Baru"
        subtitle="Daftarkan cabang baru untuk ekspansi operasional bisnis Anda."
        maxWidth="sm"
      >
        <form onSubmit={handleAddOutletSubmit} className="space-y-4">
          <Input
            label="Nama Outlet"
            required
            placeholder="Contoh: Outlet Cabang Dago"
            value={newOutletName}
            onChange={(e) => setNewOutletName(e.target.value)}
          />

          <Input
            label="Alamat Outlet"
            required
            placeholder="Jl. Ir. H. Juanda No. 12"
            value={newOutletAddress}
            onChange={(e) => setNewOutletAddress(e.target.value)}
          />

          <Input
            label="Nomor Telepon"
            type="tel"
            required
            placeholder="08123456789"
            value={newOutletPhone}
            onChange={(e) => setNewOutletPhone(e.target.value)}
          />

          <div className="flex gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowAddOutletModal(false)}
              className="flex-1"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="flex-1"
            >
              Simpan Outlet
            </Button>
          </div>
        </form>
      </Modal>

      {/* System Alert Modal (Replaces native browser alert) */}
      <Modal
        isOpen={!!appAlertMessage}
        onClose={() => setAppAlertMessage(null)}
        title="Pemberitahuan Sistem"
        kicker="Peringatan Operasional"
        maxWidth="sm"
        footer={
          <Button
            type="button"
            variant="primary"
            onClick={() => setAppAlertMessage(null)}
            className="w-full"
          >
            Mengerti & Tutup
          </Button>
        }
      >
        <div className="p-3.5 rounded-xl bg-danger/10 border border-danger-ink/25 text-xs text-danger-ink font-semibold leading-relaxed">
          {appAlertMessage}
        </div>
      </Modal>

      {/* Screen Lock Overlay (Protected by Cashier Operational PIN) */}
      {isScreenLocked && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in"
          role="dialog"
          aria-modal="true"
          aria-label="Layar Kasir Terkunci"
        >
          <div className="w-full max-w-sm rounded-3xl bg-surface shadow-2xl border border-line overflow-hidden text-center text-ink">
            <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-primary" />
            <div className="p-6">
              <div className="w-13 h-13 rounded-2xl bg-canvas border border-line flex items-center justify-center mx-auto mb-2.5 text-brand shadow-2xs">
                <Lock className="w-6 h-6" />
              </div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-brand">
                Keamanan Sesi POS
              </p>
              <h3 className="text-lg font-black text-ink mt-0.5">Layar Kasir Terkunci</h3>
              <p className="text-xs text-brand mt-0.5">
                {currentTenant.name} • {currentOutlet?.name}
              </p>
              <div className="mt-3 p-2.5 rounded-xl bg-canvas text-xs font-semibold text-ink border border-line">
                Kasir aktif: <span className="font-black text-ink">{currentUser.name}</span>
              </div>

              {lockScreenError && (
                <div className="mt-3 p-2.5 rounded-xl bg-danger/10 text-danger-ink text-xs font-bold border border-danger-ink/20">
                  {lockScreenError}
                </div>
              )}

              <form onSubmit={handleUnlockScreen} className="mt-4 space-y-3">
                <Input
                  label="PIN Operasional Kasir (4 Digit)"
                  type="password"
                  maxLength={4}
                  autoFocus
                  required
                  placeholder="••••"
                  value={unlockPin}
                  onChange={(e) => {
                    setLockScreenError(null);
                    setUnlockPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  className="font-mono text-center font-black text-lg tracking-widest tabular-nums"
                />

                {/* Touch Numeric Keypad for POS Tablet / Touchscreen */}
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                    <button
                      key={digit}
                      type="button"
                      onClick={() => {
                        setLockScreenError(null);
                        setUnlockPin((prev) => (prev.length < 4 ? prev + digit : prev));
                      }}
                      className="py-2.5 rounded-xl bg-canvas hover:bg-subtle active:scale-95 border border-line text-sm font-black text-ink transition-all cursor-pointer tabular-nums"
                    >
                      {digit}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setLockScreenError(null);
                      setUnlockPin('');
                    }}
                    className="py-2.5 rounded-xl bg-subtle hover:bg-subtle active:scale-95 text-xs font-bold text-muted transition-all cursor-pointer"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLockScreenError(null);
                      setUnlockPin((prev) => (prev.length < 4 ? prev + '0' : prev));
                    }}
                    className="py-2.5 rounded-xl bg-canvas hover:bg-subtle active:scale-95 border border-line text-sm font-black text-ink transition-all cursor-pointer tabular-nums"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLockScreenError(null);
                      setUnlockPin((prev) => prev.slice(0, -1));
                    }}
                    className="py-2.5 rounded-xl bg-subtle hover:bg-subtle active:scale-95 text-xs font-bold text-muted transition-all cursor-pointer"
                  >
                    ⌫ Hapus
                  </button>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                >
                  Buka Layar Kasir
                </Button>

                <div className="pt-2 border-t border-line">
                  <button
                    type="button"
                    onClick={() => {
                      void handleRequestLogout(false);
                    }}
                    className="text-[11px] text-muted hover:text-danger-ink underline font-semibold cursor-pointer"
                  >
                    Bukan Anda? Keluar Akun & Login Ulang
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Unsynced Outbox Logout Warning Modal */}
      {pendingLogoutUnsyncedCount !== null && (
        <Modal
          isOpen={true}
          onClose={() => setPendingLogoutUnsyncedCount(null)}
          title="Peringatan Antrean Offline Belum Sinkron"
          subtitle="Terdapat transaksi atau data operasional yang belum terkirim ke server."
          maxWidth="sm"
        >
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
              Masih ada <strong>{pendingLogoutUnsyncedCount} item outbox</strong> yang belum tersinkronisasi ke cloud. Disarankan menekan <strong>Sinkronkan Sekarang</strong> terlebih dahulu sebelum keluar akun.
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPendingLogoutUnsyncedCount(null)}
                className="flex-1"
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  void handleRequestLogout(true);
                }}
                className="flex-1"
              >
                Tetap Logout
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Account Profile Modal (Biodata & Security for OWNER, ADMIN, KARYAWAN) */}
      <AccountProfileModal
        isOpen={showAccountProfileModal}
        onClose={() => setShowAccountProfileModal(false)}
      />
    </div>
  );
};

