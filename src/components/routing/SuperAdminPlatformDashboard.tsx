import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { repo } from '../../services/store';
import { authApi } from '../../services/authApi';
import { formatIDR, formatDate } from '../../utils/formatters';
import {
  Shield,
  Building2,
  Users,
  CheckCircle,
  LogOut,
  ArrowRight,
  Trash2,
  RefreshCw,
  Ban,
  PlayCircle,
  Search,
  SlidersHorizontal,
  Activity,
  CreditCard,
  Clock,
  FileText,
  AlertCircle,
  User as UserIcon,
  Mail,
  Phone,
  Store,
  Calendar
} from 'lucide-react';
import { AccountProfileModal, Button, Badge, Modal, Input, ExportMenu } from '../common';

interface PlatformMetrics {
  totalTenants: number;
  activeTenants: number;
  trialTenants: number;
  suspendedTenants: number;
  mrr: number;
  arr: number;
  totalOutlets: number;
  totalUsers: number;
  totalOrders: number;
  totalGtv: number;
}

export const SuperAdminPlatformDashboard: React.FC = () => {
  const navigate = useNavigate();
  const currentUser = repo.getCurrentUser();
  const [tenants, setTenants] = useState<any[]>(repo.getAllTenants());
  const [metrics, setMetrics] = useState<PlatformMetrics | null>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [suspendedEmails, setSuspendedEmails] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'TRIAL' | 'SUSPENDED'>('ALL');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE'>('ALL');

  // Suspend / Unsuspend / Edit Plan / Delete Tenant Modal State
  const [suspendTarget, setSuspendTarget] = useState<any | null>(null);
  const [suspendReason, setSuspendReason] = useState('Tunggakan tagihan langganan / Evaluasi akun');
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleteReason, setDeleteReason] = useState('Akun bisnis dihapus permanen oleh Super Admin');
  const [blacklistEmailOnDelete, setBlacklistEmailOnDelete] = useState<boolean>(true);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [actionBanner, setActionBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [editPlanTarget, setEditPlanTarget] = useState<any | null>(null);
  const [selectedOverrideTier, setSelectedOverrideTier] = useState<'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE'>('BUSINESS');
  const [selectedExtendDays, setSelectedExtendDays] = useState<number>(30);

  // Database Reset Modal State
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  // Super Admin Own Profile Modal & Selected Tenant Owner Biodata Modal
  const [showMyProfileModal, setShowMyProfileModal] = useState(false);
  const [selectedOwnerProfileTenant, setSelectedOwnerProfileTenant] = useState<any | null>(null);

  const fetchPlatformData = async () => {
    try {
      setIsLoading(true);
      const res = await authApi.authenticatedFetch('/api/superadmin/tenants', {
        method: 'GET'
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.tenants)) {
          setTenants(data.tenants);
        }
        if (data.metrics) {
          setMetrics(data.metrics);
        }
        if (Array.isArray(data.recentAuditLogs)) {
          setAuditLogs(data.recentAuditLogs);
        }
        if (Array.isArray(data.suspendedEmails)) {
          setSuspendedEmails(data.suspendedEmails);
        }
      }
    } catch (err) {
      console.warn('Failed to fetch remote platform data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPlatformData();
  }, []);

  const filteredTenants = useMemo(() => {
    return tenants.filter((t) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (t.name && t.name.toLowerCase().includes(q)) ||
        (t.id && t.id.toLowerCase().includes(q)) ||
        (t.ownerName && t.ownerName.toLowerCase().includes(q)) ||
        (t.ownerEmail && t.ownerEmail.toLowerCase().includes(q));

      const tStatus = (t.subscription?.status || 'TRIAL').toUpperCase();
      const matchesStatus = statusFilter === 'ALL' || tStatus === statusFilter;

      const tTier = (t.subscription?.tier || 'BUSINESS').toUpperCase();
      const matchesTier = tierFilter === 'ALL' || tTier === tierFilter;

      return matchesSearch && matchesStatus && matchesTier;
    });
  }, [tenants, searchQuery, statusFilter, tierFilter]);

  if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
    navigate('/unauthorized');
    return null;
  }

  const handleOpenOwnerProfile = (tenantRecord: any) => {
    setSelectedOwnerProfileTenant(tenantRecord);
  };

  const handleTenantStatusAction = async (
    tenantId: string,
    payload: {
      action: 'SUSPEND' | 'UNSUSPEND' | 'UPDATE_PLAN';
      reason?: string;
      tier?: string;
      extendDays?: number;
    }
  ) => {
    try {
      setIsSubmittingAction(true);
      setActionBanner(null);
      const res = await authApi.authenticatedFetch(
        `/api/superadmin/tenants/${encodeURIComponent(tenantId)}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal memperbarui status tenant.');
      }

      setActionBanner({
        type: 'success',
        text: data.message || 'Status tenant berhasil diperbarui.'
      });
      setSuspendTarget(null);
      setEditPlanTarget(null);
      await fetchPlatformData();
      setTimeout(() => setActionBanner(null), 5000);
    } catch (err: any) {
      setActionBanner({
        type: 'error',
        text: err.message || 'Terjadi kesalahan saat mengubah status tenant.'
      });
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleDeleteTenantAndSuspendGmail = async (
    tenantId: string,
    reason: string,
    blacklistEmail: boolean
  ) => {
    try {
      setIsSubmittingAction(true);
      setActionBanner(null);
      const res = await authApi.authenticatedFetch(
        `/api/superadmin/tenants/${encodeURIComponent(tenantId)}`,
        {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ reason, blacklistEmail })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal menghapus tenant dan data outlet.');
      }

      repo.removeTenantLocalCache(tenantId);
      if (Array.isArray(data.suspendedEmails)) {
        setSuspendedEmails(data.suspendedEmails);
      }
      setActionBanner({
        type: 'success',
        text:
          data.message ||
          (blacklistEmail
            ? 'Tenant & outlet berhasil dihapus permanen serta email telah di-blacklist.'
            : 'Tenant & seluruh outlet berhasil dihapus permanen tanpa mem-blacklist email.')
      });
      setDeleteTarget(null);
      await fetchPlatformData();
      setTimeout(() => setActionBanner(null), 7000);
    } catch (err: any) {
      setActionBanner({
        type: 'error',
        text: err.message || 'Terjadi kesalahan saat menghapus tenant.'
      });
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleUnblockSuspendedEmail = async (email: string) => {
    try {
      setIsSubmittingAction(true);
      const res = await authApi.authenticatedFetch('/api/superadmin/suspended-emails/unblock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ email })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal mencabut blokir email.');
      }
      if (Array.isArray(data.suspendedEmails)) {
        setSuspendedEmails(data.suspendedEmails);
      }
      setActionBanner({
        type: 'success',
        text: data.message || `Blokir email ${email} berhasil dicabut.`
      });
      await fetchPlatformData();
    } catch (err: any) {
      setActionBanner({
        type: 'error',
        text: err.message || 'Gagal mencabut blokir email.'
      });
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleExecuteReset = async () => {
    const expectedAdminName = (currentUser.name || 'Platform Super Admin').trim();
    if (resetConfirmText.trim() !== expectedAdminName) {
      setResetError(`Ketik nama lengkap Super Admin ("${expectedAdminName}") secara persis untuk konfirmasi.`);
      return;
    }
    if (!resetPassword) {
      setResetError('Masukkan password akun Super Admin Anda untuk otorisasi ulang.');
      return;
    }

    try {
      setIsResetting(true);
      setResetError(null);
      setResetMessage(null);
      const res = await authApi.authenticatedFetch('/api/superadmin/reset-database', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          password: resetPassword,
          confirmName: resetConfirmText.trim()
        })
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal mereset database.');
      }

      setResetMessage(
        'Database berhasil di-reset. Seluruh data transaksi & outlet telah dibersihkan. Akun Super Admin tetap aktif.'
      );
      setResetConfirmText('');
      setResetPassword('');
      await fetchPlatformData();
      setTimeout(() => {
        setShowResetModal(false);
        setResetMessage(null);
      }, 2500);
    } catch (err: any) {
      setResetError(err.message || 'Terjadi kesalahan saat mereset database.');
    } finally {
      setIsResetting(false);
    }
  };

  const customerTenantsCount =
    metrics?.totalTenants ?? tenants.filter((t) => t.id !== 'tnt_platform_master').length;
  const activeCount =
    metrics?.activeTenants ??
    tenants.filter((t) => t.id !== 'tnt_platform_master' && t.subscription?.status === 'ACTIVE').length;
  const trialCount =
    metrics?.trialTenants ??
    tenants.filter((t) => t.id !== 'tnt_platform_master' && t.subscription?.status === 'TRIAL').length;
  const suspendedCount =
    metrics?.suspendedTenants ??
    tenants.filter((t) => t.id !== 'tnt_platform_master' && t.subscription?.status === 'SUSPENDED').length;
  const mrrValue = metrics?.mrr ?? 0;
  const arrValue = metrics?.arr ?? mrrValue * 12;

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col p-6">
      {/* Header */}
      <header className="max-w-7xl w-full mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-line">
        <div className="flex items-center gap-3">
          <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-surface border border-line flex items-center justify-center p-1.5 shadow-md shrink-0 overflow-hidden">
            <img
              src="/khaeflow-mark.png"
              alt="Logo Resmi KHAEFLOW"
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-black text-xl text-ink">KHAEFLOW SaaS Control Plane</h1>
              <Badge variant="primary" size="sm">SUPER ADMIN</Badge>
            </div>
            <p className="text-xs text-brand">
              Pusat Komando Multi-Tenant, Pendapatan Langganan (MRR), Kontrol Suspend/Unsuspend & Audit Keamanan
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<UserIcon className="w-3.5 h-3.5 text-accent-ink" />}
            onClick={() => setShowMyProfileModal(true)}
          >
            Profil Saya ({currentUser.name})
          </Button>

          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
            onClick={fetchPlatformData}
          >
            Muat Ulang Data
          </Button>

          <Button
            variant="danger"
            size="sm"
            leftIcon={<Trash2 className="w-3.5 h-3.5" />}
            onClick={() => {
              setResetError(null);
              setResetMessage(null);
              setResetConfirmText('');
              setShowResetModal(true);
            }}
            title="Reset database (pengecualian SUPER_ADMIN)"
          >
            Reset Database
          </Button>

          <Button
            variant="outline"
            size="sm"
            leftIcon={<LogOut className="w-3.5 h-3.5" />}
            onClick={() => {
              repo.logout();
              navigate('/login');
            }}
          >
            Keluar
          </Button>
        </div>
      </header>

      {/* Main Body */}
      <main className="max-w-7xl w-full mx-auto py-7 space-y-6">
        {actionBanner && (
          <div
            className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between ${
              actionBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionBanner.type === 'success' ? (
                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span>{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              className="text-xs font-extrabold px-2 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* 5 Executive SaaS KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
          {/* 1. MRR & ARR */}
          <div className="p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-line shadow-xs flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-brand uppercase tracking-wider truncate">
                Pendapatan Langganan (MRR)
              </span>
              <span className="p-2 rounded-xl bg-canvas text-ink shrink-0">
                <CreditCard className="w-4 h-4 text-accent-ink" />
              </span>
            </div>
            <div className="text-lg sm:text-xl xl:text-2xl font-black text-ink mt-2 tabular-nums leading-tight break-words">{formatIDR(mrrValue)}</div>
            <div className="text-[11px] text-muted mt-1 flex flex-wrap items-center justify-between gap-1">
              <span>Estimasi Tahunan (ARR):</span>
              <strong className="text-ok-ink tabular-nums">{formatIDR(arrValue)}</strong>
            </div>
          </div>

          {/* 2. Distribusi Status Tenant */}
          <div className="p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-line shadow-xs flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-brand uppercase tracking-wider truncate">
                Status Akun Bisnis (Tenant)
              </span>
              <span className="p-2 rounded-xl bg-canvas text-ink shrink-0">
                <Building2 className="w-4 h-4 text-brand" />
              </span>
            </div>
            <div className="text-lg sm:text-xl xl:text-2xl font-black text-ink mt-2 tabular-nums leading-tight">
              {customerTenantsCount} <span className="text-xs font-bold text-muted">Bisnis Terdaftar</span>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10px] font-extrabold">
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                Active: {activeCount}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200">
                Trial: {trialCount}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200">
                Suspended: {suspendedCount}
              </span>
            </div>
          </div>

          {/* 3. Total Cabang & Pengguna */}
          <div className="p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-line shadow-xs flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-brand uppercase tracking-wider truncate">
                Skala Cabang & Pengguna
              </span>
              <span className="p-2 rounded-xl bg-canvas text-ink shrink-0">
                <Users className="w-4 h-4 text-brand" />
              </span>
            </div>
            <div className="text-lg sm:text-xl font-black text-ink mt-2 tabular-nums leading-tight break-words">
              {metrics?.totalOutlets ?? tenants.reduce((s, t) => s + (t.outletCount || 0), 0)} Outlet •{' '}
              {metrics?.totalUsers ?? tenants.reduce((s, t) => s + (t.employeeCount || 0), 0)} User
            </div>
            <div className="text-[11px] text-muted mt-1">
              Terisolasi per-tenant dengan kuota otomatis
            </div>
          </div>

          {/* 4. Kesehatan Infrastruktur & Webhook */}
          <div className="p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-line shadow-xs flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-brand uppercase tracking-wider truncate">
                Status Layanan & Payment
              </span>
              <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700 shrink-0">
                <Activity className="w-4 h-4" />
              </span>
            </div>
            <div className="text-lg sm:text-xl font-black text-ok-ink flex items-center gap-1.5 mt-2 min-w-0">
              <CheckCircle className="w-5 h-5 shrink-0" />
              <span className="truncate">99.9% Operational</span>
            </div>
            <div className="text-[11px] text-muted mt-1 break-words">
              PostgreSQL • Midtrans SaaS • Sentry Telemetry
            </div>
          </div>

          {/* 5. Keamanan & Tata Kelola */}
          <div className="p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface border border-line shadow-xs flex flex-col justify-between min-w-0 sm:col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-brand uppercase tracking-wider truncate">
                Kontrol Akses & Proteksi
              </span>
              <span className="p-2 rounded-xl bg-canvas text-ink shrink-0">
                <Shield className="w-4 h-4 text-accent-ink" />
              </span>
            </div>
            <div className="text-sm sm:text-base font-black text-ink mt-2 break-words">
              Kill-Switch Suspend Aktif
            </div>
            <div className="text-[11px] text-muted mt-1 break-words">
              Tenant berstatus SUSPENDED otomatis diblokir saat login
            </div>
          </div>
        </div>

        {/* Tenant Management Table with Search, Filter, Suspend/Unsuspend & Plan Override */}
        <div className="bg-surface rounded-3xl p-4 sm:p-6 shadow-xs border border-line space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-black text-ink">
                Manajemen Tenant & Kontrol Lisensi
              </h2>
              <p className="text-xs text-muted">
                Kelola status akses, paket langganan, masa berlaku, dan suspend tenant.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Search Box */}
              <div className="relative flex-1 sm:flex-initial min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari bisnis, owner, email..."
                  className="w-full pl-8 pr-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl border border-line bg-canvas text-base sm:text-xs font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              {/* Filter Status */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl border border-line bg-surface font-bold text-base sm:text-xs"
              >
                <option value="ALL">Semua Status</option>
                <option value="ACTIVE">ACTIVE (Lunas)</option>
                <option value="TRIAL">TRIAL (Uji Coba)</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>

              {/* Filter Tier */}
              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value as any)}
                className="px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl border border-line bg-surface font-bold text-base sm:text-xs"
              >
                <option value="ALL">Semua Paket</option>
                <option value="FREE_TRIAL">FREE TRIAL</option>
                <option value="STARTER">STARTER</option>
                <option value="BUSINESS">BUSINESS</option>
                <option value="ENTERPRISE">ENTERPRISE</option>
              </select>

              <ExportMenu
                compact
                label="Export Data Tenant"
                options={() => ({
                  filename: `laporan-tenant-saas-platform`,
                  title: 'Laporan Daftar Tenant SaaS, MRR & Status Lisensi Platform',
                  tenantName: 'KHAEFLOW Platform Master (Super Admin)',
                  generatedBy: currentUser?.name,
                  summaryItems: [
                    { label: 'Total Tenant Pelanggan', value: `${customerTenantsCount} Bisnis` },
                    { label: 'MRR (Bulanan)', value: formatIDR(mrrValue) },
                    { label: 'ARR (Tahunan)', value: formatIDR(arrValue) },
                    { label: 'Tenant Suspended', value: `${suspendedCount} Akun` }
                  ],
                  columns: [
                    { header: 'ID Tenant', key: 'id', width: 1.2 },
                    { header: 'Nama Brand Bisnis', key: 'name', width: 1.6 },
                    { header: 'Nama Owner', key: 'ownerName', width: 1.3 },
                    { header: 'Email Gmail Resmi', key: 'ownerEmail', width: 1.7 },
                    { header: 'Paket SaaS', key: 'tier', width: 1 },
                    { header: 'Status', key: 'status', width: 0.9, align: 'center' },
                    { header: 'Kuota Outlet', key: 'outlets', width: 0.9, align: 'center' },
                    { header: 'Biaya / Bln', key: 'priceFormatted', width: 1.1, align: 'right', isCurrency: true },
                    { header: 'Berlaku s/d', key: 'expiresAt', width: 1.1 }
                  ],
                  rows: filteredTenants.map((t) => ({
                    id: t.id,
                    name: t.name,
                    ownerName: t.ownerName || 'Owner',
                    ownerEmail: t.ownerEmail || '-',
                    tier: t.subscription?.tier || 'FREE_TRIAL',
                    status: (t.subscription?.status || 'TRIAL').toUpperCase(),
                    outlets: `${t.outletCount ?? 1}/${t.subscription?.maxOutlets ?? 1}`,
                    priceFormatted: formatIDR(t.subscription?.pricePerMonth || 0),
                    expiresAt: t.subscription?.expiresAt ? formatDate(t.subscription.expiresAt) : '-'
                  }))
                })}
              />
            </div>
          </div>

          {/* Mobile Tenant Cards */}
          <div className="md:hidden space-y-3">
            {filteredTenants.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted bg-canvas rounded-2xl">
                Tidak ada tenant yang cocok dengan filter.
              </div>
            ) : (
              filteredTenants.map((t) => {
                const isMaster = t.id === 'tnt_platform_master';
                const status = (t.subscription?.status || 'TRIAL').toUpperCase();
                const isSuspended = status === 'SUSPENDED';
                const expiresAt = t.subscription?.expiresAt;
                const isExpired = expiresAt ? new Date(expiresAt).getTime() < Date.now() : false;

                return (
                  <div
                    key={t.id}
                    className={`p-3.5 sm:p-4 rounded-2xl border space-y-3 text-xs min-w-0 overflow-hidden ${
                      isSuspended
                        ? 'bg-red-50/50 border-red-200'
                        : 'bg-canvas border-line/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="font-black text-sm text-ink flex items-center gap-1.5 flex-wrap">
                          <span className="truncate">{t.name}</span>
                          {isMaster && (
                            <span className="px-1.5 py-0.5 rounded bg-panel text-accent-ink text-[9px] font-black shrink-0">
                              MASTER
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted truncate mt-0.5">
                          Owner: <strong>{t.ownerName || 'Owner'}</strong> · {t.ownerEmail || '-'}
                        </div>
                        {t.ownerPhone && t.ownerPhone !== '-' && (
                          <div className="text-[10px] text-muted truncate">
                            WA Owner: {t.ownerPhone}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase shrink-0 ${
                          isSuspended
                            ? 'bg-red-100 text-red-800 border border-red-300'
                            : status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-line/70 tabular-nums">
                      <div className="min-w-0">
                        <div className="text-[10px] text-muted">Paket</div>
                        <div className="font-black text-brand truncate">{t.subscription?.tier}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] text-muted">Transaksi</div>
                        <div className="font-bold text-ink break-words">
                          {formatIDR(t.totalGtv || 0)} ({t.orderCount || 0})
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] text-muted">Kuota</div>
                        <div className="font-semibold text-ink break-words">
                          {t.outletCount ?? 1}/{t.subscription?.maxOutlets ?? 1} Outlet · {t.employeeCount ?? 0}/{t.subscription?.maxEmployees ?? 3} Staf
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] text-muted">Masa Aktif</div>
                        <div className={`font-semibold truncate ${isExpired && !isMaster ? 'text-red-700' : 'text-ink'}`}>
                          {expiresAt ? formatDate(expiresAt) : '-'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line/70">
                      {!isMaster && (
                        <>
                          {isSuspended ? (
                            <button
                              type="button"
                              disabled={isSubmittingAction}
                              onClick={() => handleTenantStatusAction(t.id, { action: 'UNSUSPEND' })}
                              className="flex-1 min-h-[40px] px-2.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <PlayCircle className="w-3.5 h-3.5" />
                              <span>Unsuspend</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isSubmittingAction}
                              onClick={() => {
                                setSuspendReason('Tunggakan tagihan langganan / Evaluasi akun');
                                setSuspendTarget(t);
                              }}
                              className="flex-1 min-h-[40px] px-2.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-extrabold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Suspend</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setEditPlanTarget(t);
                              setSelectedOverrideTier(t.subscription?.tier || 'BUSINESS');
                              setSelectedExtendDays(30);
                            }}
                            className="min-h-[40px] px-3 py-2 rounded-xl border border-line bg-surface text-ink font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5 text-brand" />
                            <span>Paket</span>
                          </button>

                          <button
                            type="button"
                            disabled={isSubmittingAction}
                            onClick={() => {
                              setBlacklistEmailOnDelete(true);
                              setDeleteReason(
                                'Akun bisnis dihapus permanen oleh Super Admin & email diblokir dari pendaftaran ulang'
                              );
                              setDeleteTarget(t);
                            }}
                            className="min-h-[40px] px-3 py-2 rounded-xl bg-danger hover:bg-danger text-white font-extrabold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => handleOpenOwnerProfile(t)}
                        className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-panel hover:bg-panel-2 text-on-panel font-extrabold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UserIcon className="w-3.5 h-3.5 text-accent-ink" />
                        <span>Profil Owner</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Tenants Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas text-brand font-bold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-3 rounded-l-xl">Bisnis & Biodata Profil Owner</th>
                  <th className="p-3">Paket SaaS</th>
                  <th className="p-3">Pemakaian Kuota</th>
                  <th className="p-3">Transaksi POS</th>
                  <th className="p-3">Status & Masa Aktif</th>
                  <th className="p-3 rounded-r-xl text-right">Kontrol Super Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredTenants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-muted">
                      Tidak ada tenant yang cocok dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredTenants.map((t) => {
                    const isMaster = t.id === 'tnt_platform_master';
                    const status = (t.subscription?.status || 'TRIAL').toUpperCase();
                    const isSuspended = status === 'SUSPENDED';
                    const expiresAt = t.subscription?.expiresAt;
                    const isExpired = expiresAt ? new Date(expiresAt).getTime() < Date.now() : false;

                    return (
                      <tr
                        key={t.id}
                        className={`transition-colors ${
                          isSuspended ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-canvas/50'
                        }`}
                      >
                        <td className="p-3">
                          <div className="font-black text-ink flex items-center gap-1.5">
                            <span>{t.name}</span>
                            {isMaster && (
                              <span className="px-1.5 py-0.2 rounded bg-panel text-accent-ink text-[9px] font-black">
                                MASTER
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-ink mt-0.5">
                            Owner: <strong className="text-ink">{t.ownerName || 'Owner'}</strong> • {t.ownerEmail || '-'}
                          </div>
                          <div className="text-[10px] text-muted mt-0.5">
                            WA Owner: <span className="font-semibold text-ink">{t.ownerPhone || '-'}</span> • ID: <code className="font-mono">{t.id}</code>
                          </div>
                        </td>

                        <td className="p-3">
                          <div className="font-black text-brand">{t.subscription?.tier}</div>
                          <div className="text-[10px] text-muted tabular-nums">
                            {isMaster
                              ? 'Internal Platform'
                              : t.subscription?.tier === 'FREE_TRIAL'
                              ? 'Rp 0 (Uji Coba)'
                              : `${formatIDR(t.subscription?.pricePerMonth || 0)}/bln`}
                          </div>
                        </td>

                        <td className="p-3 tabular-nums">
                          <div className="font-bold text-ink">
                            {t.outletCount ?? 1} / {t.subscription?.maxOutlets ?? 1} Outlet
                          </div>
                          <div className="text-[11px] text-muted">
                            {t.employeeCount ?? 0} / {t.subscription?.maxEmployees ?? 3} Staf
                          </div>
                        </td>

                        <td className="p-3 tabular-nums">
                          <div className="font-bold text-ink">{formatIDR(t.totalGtv || 0)}</div>
                          <div className="text-[11px] text-muted">{t.orderCount || 0} Pesanan</div>
                        </td>

                        <td className="p-3">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                isSuspended
                                  ? 'bg-red-100 text-red-800 border border-red-300'
                                  : status === 'ACTIVE'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {status}
                            </span>
                            {isExpired && !isMaster && (
                              <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 text-[9px] font-bold">
                                KEDALUWARSA
                              </span>
                            )}
                          </div>
                          {expiresAt && (
                            <div className="text-[10px] text-muted mt-1 flex items-center gap-1 tabular-nums">
                              <Clock className="w-3 h-3" />
                              <span>Exp: {formatDate(expiresAt)}</span>
                            </div>
                          )}
                        </td>

                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {!isMaster && (
                              <>
                                {isSuspended ? (
                                  <button
                                    type="button"
                                    disabled={isSubmittingAction}
                                    onClick={() =>
                                      handleTenantStatusAction(t.id, { action: 'UNSUSPEND' })
                                    }
                                    className="px-2.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[11px] flex items-center gap-1 cursor-pointer transition"
                                    title="Aktifkan kembali akses tenant ini"
                                  >
                                    <PlayCircle className="w-3.5 h-3.5" />
                                    <span>Unsuspend</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isSubmittingAction}
                                    onClick={() => {
                                      setSuspendReason('Tunggakan tagihan langganan / Evaluasi akun');
                                      setSuspendTarget(t);
                                    }}
                                    className="px-2.5 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-extrabold text-[11px] flex items-center gap-1 cursor-pointer transition"
                                    title="Tangguhkan (Suspend) akses login tenant ini"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                    <span>Suspend</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditPlanTarget(t);
                                    setSelectedOverrideTier(t.subscription?.tier || 'BUSINESS');
                                    setSelectedExtendDays(30);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl border border-line hover:border-strong bg-surface text-ink font-bold text-[11px] flex items-center gap-1 cursor-pointer transition"
                                  title="Ubah Paket atau Perpanjang Masa Aktif"
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5 text-brand" />
                                  <span>Paket</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={isSubmittingAction}
                                  onClick={() => {
                                    setBlacklistEmailOnDelete(true);
                                    setDeleteReason(
                                      'Akun bisnis dihapus permanen oleh Super Admin & email diblokir dari pendaftaran ulang'
                                    );
                                    setDeleteTarget(t);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl bg-danger hover:bg-danger text-white font-extrabold text-[11px] flex items-center gap-1 cursor-pointer transition"
                                  title="Hapus Tenant & Outlet Permanen (dengan opsi blacklist email)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => handleOpenOwnerProfile(t)}
                              className="px-2.5 py-1.5 rounded-xl bg-panel hover:bg-panel-2 text-on-panel font-extrabold text-[11px] flex items-center gap-1.5 cursor-pointer transition"
                              title="Lihat Biodata Profil Owner"
                            >
                              <UserIcon className="w-3.5 h-3.5 text-accent-ink" />
                              <span>Profil Owner</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Suspended / Blacklisted Gmail Registry */}
        <div className="bg-surface rounded-3xl p-4 sm:p-6 shadow-xs border border-line space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-danger-ink" />
                <h3 className="text-sm font-black text-ink">
                  Daftar Email Ter-Suspend ({suspendedEmails.length})
                </h3>
              </div>
              <p className="text-xs text-muted mt-0.5">
                Email tenant terhapus yang diblokir dari pendaftaran ulang.
              </p>
            </div>

            <ExportMenu
              compact
              label="Export Blacklist Gmail"
              options={() => ({
                filename: `daftar-blacklist-gmail-suspended`,
                title: 'Daftar Hitam (Blacklist) Akun Gmail Ter-Suspend Permanen',
                tenantName: 'KHAEFLOW Platform Master (Super Admin)',
                generatedBy: currentUser?.name,
                summaryItems: [
                  { label: 'Total Gmail Diblokir', value: `${suspendedEmails.length} Alamat Email` }
                ],
                columns: [
                  { header: 'Alamat Gmail Diblokir', key: 'email', width: 1.8 },
                  { header: 'Eks-Tenant Bisnis', key: 'tenantName', width: 1.5 },
                  { header: 'Peran', key: 'role', width: 0.9, align: 'center' },
                  { header: 'Alasan Pemblokiran', key: 'reason', width: 2.2 },
                  { header: 'Tanggal Diblokir', key: 'suspendedAt', width: 1.2 }
                ],
                rows: suspendedEmails.map((item) => ({
                  email: item.email,
                  tenantName: item.tenantName || '-',
                  role: item.role || 'OWNER',
                  reason: item.reason || '-',
                  suspendedAt: formatDate(item.suspendedAt)
                }))
              })}
            />
          </div>

          {suspendedEmails.length === 0 ? (
            <div className="p-4 rounded-2xl bg-canvas border border-line text-xs text-muted text-center">
              Belum ada email/Gmail yang di-suspend permanen akibat penghapusan tenant.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {suspendedEmails.map((item) => (
                <div
                  key={item.email}
                  className="p-3.5 rounded-2xl bg-red-50/50 border border-red-200 flex flex-col justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-danger-ink break-all">{item.email}</span>
                      <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[9px] font-black uppercase shrink-0">
                        DIBLOKIR
                      </span>
                    </div>
                    <div className="text-[11px] text-ink font-semibold mt-1">
                      Eks-Tenant: <strong>{item.tenantName}</strong> ({item.role})
                    </div>
                    <div className="text-[10px] text-muted mt-0.5">
                      Alasan: {item.reason}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-red-200/60 text-[10px] text-muted">
                    <span>{formatDate(item.suspendedAt)}</span>
                    <button
                      type="button"
                      disabled={isSubmittingAction}
                      onClick={() => handleUnblockSuspendedEmail(item.email)}
                      className="px-2.5 py-1 rounded-lg bg-surface border border-line hover:border-strong text-ink font-bold cursor-pointer transition"
                    >
                      Buka Blokir Email
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Grid: Platform Audit Trail & Detailed Explanation of Account Suspension */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Platform Governance Audit Trail */}
          <div className="bg-surface rounded-3xl p-6 shadow-xs border border-line space-y-3">
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-brand" />
              <div>
                <h3 className="text-sm font-black text-ink">
                  Log Audit Keamanan & Aktivitas Platform Terbaru
                </h3>
                <p className="text-[11px] text-muted">
                  Jejak audit registrasi tenant, suspend/unsuspend, penghapusan tenant & blokir email
                </p>
              </div>
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {auditLogs.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted">
                  Belum ada catatan audit aktivitas platform.
                </div>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-2xl bg-canvas border border-line text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-ink text-[11px]">{log.action}</span>
                      <span className="text-[10px] text-muted">{formatDate(log.timestamp)}</span>
                    </div>
                    <p className="text-[11px] text-ink leading-relaxed">{log.details}</p>
                    <div className="text-[10px] text-muted">
                      Oleh: <strong>{log.performedBy}</strong> • Tenant: <code>{log.tenantId}</code>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Detailed Description of What Happens When an Account is Suspended vs Deleted */}
          <div className="bg-surface rounded-3xl p-6 shadow-xs border border-line space-y-3">
            <div>
              <h3 className="text-sm font-black text-ink">
                Penjelasan Sistem: Akun yang Di-Suspend Itu Akan Kenapa?
              </h3>
              <p className="text-[11px] text-muted">
                Perbedaan dampak antara tombol <strong>Suspend (Sementara)</strong> dan <strong>Hapus (Permanen + Blokir Gmail)</strong>
              </p>
            </div>

            <div className="space-y-2.5 text-xs text-ink">
              <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
                <div className="font-black text-ink flex items-center gap-1.5">
                  <Ban className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>A. Apa yang Terjadi Saat Akun Di-SUSPEND (Penangguhan Sementara)?</span>
                </div>
                <ul className="list-disc pl-5 space-y-1 text-[11px] text-ink leading-relaxed">
                  <li>
                    <strong>1. Akses Login Diblokir Seketika (Kill-Switch):</strong> Owner, Admin, dan seluruh Kasir/Barista pada semua cabang outlet tidak dapat masuk (login) ke aplikasi.
                  </li>
                  <li>
                    <strong>2. Operasional Kasir POS & Sinkronisasi Cloud Dihentikan Sementara:</strong> Kasir tidak dapat membuat pesanan baru, membuka shift laci kas, atau menyinkronkan data ke cloud.
                  </li>
                  <li>
                    <strong>3. Pemberitahuan Otomatis Saat Login:</strong> Jika Owner/Staf mencoba login, sistem menolak akses dan menampilkan pesan bahwa akun sedang ditangguhkan beserta instruksi menyelesaikan tagihan/menghubungi Admin.
                  </li>
                  <li>
                    <strong>4. Data Bisnis 100% Aman & Tidak Hilang:</strong> Seluruh menu, resep HPP, stok bahan baku, laporan keuangan, dan akun staf tetap utuh. Begitu Super Admin menekan <strong>Unsuspend</strong>, bisnis langsung aktif kembali seperti semula.
                  </li>
                </ul>
              </div>

              <div className="p-3.5 rounded-2xl bg-red-50/70 border border-red-200 space-y-1.5">
                <div className="font-black text-danger-ink flex items-center gap-1.5">
                  <Trash2 className="w-4 h-4 text-danger-ink shrink-0" />
                  <span>B. Apa yang Terjadi Saat Akun DIHAPUS (Hapus Permanen + Opsi Blacklist Email)?</span>
                </div>
                <ul className="list-disc pl-5 space-y-1 text-[11px] text-ink leading-relaxed">
                  <li>
                    <strong>1. Penghapusan Seluruh Data Bisnis & Outlet:</strong> Data owner, seluruh outlet, menu, stok, transaksi POS, dan akun pengguna dihapus permanen dari database.
                  </li>
                  <li>
                    <strong>2. Pilihan Blacklist Email (Ceklis / Tidak Ceklis):</strong> Saat konfirmasi hapus, Super Admin dapat memilih apakah email Owner &amp; staf ikut <strong>di-blacklist permanen</strong> (mencegah daftar ulang) atau <strong>tidak di-blacklist</strong> sehingga email tersebut tetap bebas dipakai mendaftar akun baru.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Modal: Konfirmasi Suspend Tenant */}
      <Modal
        isOpen={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        title={`Suspend Tenant: ${suspendTarget?.name || ''}`}
        kicker="Penangguhan Sementara (Kill-Switch)"
        subtitle="Seluruh pengguna (Owner, Admin, Kasir) pada bisnis ini tidak akan bisa login selama di-suspend"
        maxWidth="md"
      >
        {suspendTarget && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 leading-relaxed space-y-1.5">
              <div className="font-black text-ink">
                Dampak Jika {suspendTarget.name} Di-Suspend:
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[11px]">
                <li>
                  <strong>Login Diblokir:</strong> Owner ({suspendTarget.ownerEmail}) dan seluruh staf tidak dapat login ke sistem.
                </li>
                <li>
                  <strong>POS & Cloud Sync Berhenti Sementara:</strong> Kasir tidak dapat memproses pesanan atau membuka shift baru.
                </li>
                <li>
                  <strong>Data Tetap Aman (Tidak Terhapus):</strong> Seluruh histori transaksi, stok, resep HPP, dan outlet tetap tersimpan utuh dan dapat dipulihkan 100% kapan saja dengan tombol <strong>Unsuspend</strong>.
                </li>
              </ul>
            </div>

            <div>
              <label className="block font-bold text-ink mb-1">
                Alasan Penangguhan (Tercatat di Audit Log):
              </label>
              <input
                type="text"
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Contoh: Tunggakan tagihan langganan bulan berjalan"
                className="w-full px-3.5 py-2.5 rounded-xl border border-line font-medium"
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSuspendTarget(null)}
                disabled={isSubmittingAction}
                className="flex-1"
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={isSubmittingAction}
                onClick={() =>
                  handleTenantStatusAction(suspendTarget.id, {
                    action: 'SUSPEND',
                    reason: suspendReason
                  })
                }
                className="flex-1"
              >
                Konfirmasi Suspend Tenant
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Konfirmasi Hapus Tenant Permanen & Opsi Blacklist Email */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={
          blacklistEmailOnDelete
            ? `Hapus Bisnis & Blacklist Email: ${deleteTarget?.name || ''}`
            : `Hapus Bisnis & Outlet: ${deleteTarget?.name || ''}`
        }
        kicker={
          blacklistEmailOnDelete
            ? 'Penghapusan Permanen & Blacklist Email'
            : 'Penghapusan Permanen (Tanpa Blacklist Email)'
        }
        subtitle={
          blacklistEmailOnDelete
            ? 'Menghapus akun owner beserta seluruh outlet dan memblokir email agar tidak bisa mendaftar ulang'
            : 'Menghapus akun owner beserta seluruh outlet secara permanen, sementara email tetap dapat digunakan mendaftar lagi'
        }
        maxWidth="md"
      >
        {deleteTarget && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 leading-relaxed space-y-1.5">
              <div className="font-black text-danger-ink">
                Peringatan Tindakan Permanen:
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[11px]">
                <li>
                  Seluruh data akun owner &amp; bisnis <strong>{deleteTarget.name}</strong> (ID: <code>{deleteTarget.id}</code>) beserta <strong>seluruh outlet</strong>, menu, stok, dan riwayat pesanan akan <strong>dihapus permanen</strong>.
                </li>
                {blacklistEmailOnDelete ? (
                  <>
                    <li>
                      Email/Gmail Owner (<strong>{deleteTarget.ownerEmail || '-'}</strong>) dan seluruh email staf terdaftar pada bisnis ini akan <strong>dimasukkan ke Blacklist (Suspend Permanen)</strong>.
                    </li>
                    <li>
                      Email yang di-blacklist <strong>tidak akan bisa digunakan lagi</strong> untuk mendaftar akun bisnis baru maupun akun karyawan.
                    </li>
                  </>
                ) : (
                  <li>
                    Email/Gmail Owner (<strong>{deleteTarget.ownerEmail || '-'}</strong>) dan staf <strong>TIDAK akan di-blacklist</strong> — setelah dihapus, email tersebut tetap dapat dipakai mendaftar akun baru.
                  </li>
                )}
              </ul>
            </div>

            {/* Checkbox pilihan blacklist email */}
            <label
              htmlFor="blacklist-email-checkbox"
              className={`flex items-start gap-3 p-3.5 rounded-xl border transition-all cursor-pointer select-none ${
                blacklistEmailOnDelete
                  ? 'bg-red-50/70 border-red-300 ring-1 ring-red-200'
                  : 'bg-canvas border-line hover:border-primary'
              }`}
            >
              <input
                id="blacklist-email-checkbox"
                type="checkbox"
                checked={blacklistEmailOnDelete}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setBlacklistEmailOnDelete(checked);
                  const defaultBlacklistReason =
                    'Akun bisnis dihapus permanen oleh Super Admin & email diblokir dari pendaftaran ulang';
                  const defaultNoBlacklistReason =
                    'Akun bisnis & seluruh outlet dihapus permanen oleh Super Admin (tanpa blacklist email)';
                  if (
                    deleteReason === defaultBlacklistReason ||
                    deleteReason === defaultNoBlacklistReason ||
                    !deleteReason.trim()
                  ) {
                    setDeleteReason(checked ? defaultBlacklistReason : defaultNoBlacklistReason);
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-line accent-danger-ink cursor-pointer shrink-0"
              />
              <div className="space-y-0.5">
                <div className="font-extrabold text-ink flex items-center gap-1.5">
                  <Ban className={`w-3.5 h-3.5 ${blacklistEmailOnDelete ? 'text-danger-ink' : 'text-muted'}`} />
                  <span>Blacklist (blokir permanen) email owner &amp; staf terdaftar</span>
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  {blacklistEmailOnDelete
                    ? 'Dicentang: Email terkait diblokir permanen di Daftar Blacklist sehingga tidak bisa digunakan mendaftar lagi.'
                    : 'Tidak dicentang: Hanya hapus akun owner & seluruh outlet, tanpa memblokir email.'}
                </p>
              </div>
            </label>

            <div>
              <label className="block font-bold text-ink mb-1">
                {blacklistEmailOnDelete
                  ? 'Alasan Penghapusan & Blacklist Email (Tercatat di Audit Log):'
                  : 'Alasan Penghapusan Akun & Outlet (Tercatat di Audit Log):'}
              </label>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder={
                  blacklistEmailOnDelete
                    ? 'Contoh: Penyalahgunaan akun / Pelanggaran ketentuan layanan'
                    : 'Contoh: Permintaan hapus akun / Uji coba selesai'
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-line font-medium"
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={isSubmittingAction}
                className="flex-1"
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={isSubmittingAction}
                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() =>
                  handleDeleteTenantAndSuspendGmail(
                    deleteTarget.id,
                    deleteReason,
                    blacklistEmailOnDelete
                  )
                }
                className="flex-1"
              >
                {blacklistEmailOnDelete
                  ? 'Hapus & Blacklist Email'
                  : 'Hapus Tanpa Blacklist'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Ubah Paket / Perpanjang Masa Aktif oleh Super Admin */}
      <Modal
        isOpen={Boolean(editPlanTarget)}
        onClose={() => setEditPlanTarget(null)}
        title={`Kelola Lisensi SaaS: ${editPlanTarget?.name || ''}`}
        subtitle="Override paket langganan atau tambah masa aktif tenant secara manual"
        maxWidth="md"
      >
        {editPlanTarget && (
          <div className="space-y-4 text-xs">
            <div>
              <label className="block font-bold text-ink mb-1.5">Pilih Paket SaaS Baru:</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'FREE_TRIAL', label: 'FREE • Rp 0 (1 Outlet • 1 Staf)' },
                  { id: 'STARTER', label: 'STARTER • Rp 129rb (1 Outlet • 3 Staf)' },
                  { id: 'BUSINESS', label: 'BUSINESS • Rp 249rb (2 Outlet • 7 Staf)' },
                  { id: 'ENTERPRISE', label: 'ENTERPRISE • Rp 479rb (Unlimited)' }
                ].map((tierOpt) => (
                  <button
                    key={tierOpt.id}
                    type="button"
                    onClick={() => setSelectedOverrideTier(tierOpt.id as any)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      selectedOverrideTier === tierOpt.id
                        ? 'bg-panel text-on-panel border-strong font-black'
                        : 'bg-canvas text-ink border-line font-semibold'
                    }`}
                  >
                    {tierOpt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-bold text-ink mb-1.5">
                Tambah Perpanjangan Masa Aktif:
              </label>
              <select
                value={selectedExtendDays}
                onChange={(e) => setSelectedExtendDays(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-line bg-surface font-bold text-xs"
              >
                <option value={0}>Tidak mengubah tanggal kedaluwarsa saat ini</option>
                <option value={7}>+7 Hari (Free Trial Starter 1 Minggu)</option>
                <option value={30}>+30 Hari (1 Bulan)</option>
                <option value={180}>+180 Hari (6 Bulan)</option>
                <option value={365}>+365 Hari (1 Tahun)</option>
              </select>
            </div>

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditPlanTarget(null)}
                disabled={isSubmittingAction}
                className="flex-1"
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="primary"
                isLoading={isSubmittingAction}
                onClick={() =>
                  handleTenantStatusAction(editPlanTarget.id, {
                    action: 'UPDATE_PLAN',
                    tier: selectedOverrideTier,
                    extendDays: selectedExtendDays
                  })
                }
                className="flex-1"
              >
                Simpan Perubahan Paket
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reset Database Confirmation Modal */}
      <Modal
        isOpen={showResetModal}
        onClose={() => {
          setShowResetModal(false);
          setResetError(null);
          setResetMessage(null);
        }}
        title="Konfirmasi Reset Database"
        subtitle="Pengecualian: Akun SUPER_ADMIN tetap aman"
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-900 text-xs font-medium leading-relaxed">
            Tindakan ini akan <strong>menghapus seluruh data bisnis</strong> (orders, transaksi, pembayaran, outlets, produk, bahan baku, absensi, karyawan) dari database PostgreSQL Neon.
          </div>

          <p className="text-xs text-brand">
            Akun <strong>Super Admin ({currentUser.email})</strong> dan Platform Master Tenant tidak akan dihapus.
          </p>

          <Input
            label={`Ketik nama lengkap Super Admin ("${currentUser.name || 'Platform Super Admin'}") untuk konfirmasi:`}
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder={currentUser.name || 'Platform Super Admin'}
            className="font-bold"
            autoFocus
          />

          <Input
            label="Password Super Admin (Re-Autentikasi Wajib):"
            type="password"
            value={resetPassword}
            onChange={(e) => setResetPassword(e.target.value)}
            placeholder="Masukkan password akun Super Admin Anda"
          />

          {resetError && (
            <div className="p-3 rounded-xl bg-danger/10 text-danger-ink text-xs border border-danger-ink/25 font-medium">
              {resetError}
            </div>
          )}

          {resetMessage && (
            <div className="p-3 rounded-xl bg-ok/10 text-ok-ink text-xs border border-ok-ink/25 font-medium">
              {resetMessage}
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setShowResetModal(false);
                setResetError(null);
                setResetMessage(null);
                setResetPassword('');
                setResetConfirmText('');
              }}
              disabled={isResetting}
              className="flex-1"
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleExecuteReset}
              isLoading={isResetting}
              disabled={
                isResetting ||
                resetConfirmText.trim() !== (currentUser.name || 'Platform Super Admin').trim() ||
                !resetPassword
              }
              className="flex-1"
              leftIcon={!isResetting ? <Trash2 className="w-3.5 h-3.5" /> : undefined}
            >
              Eksekusi Reset
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Biodata Profil Owner (Khusus Tampilan Super Admin — Hanya Biodata Profil Owner) */}
      <Modal
        isOpen={Boolean(selectedOwnerProfileTenant)}
        onClose={() => setSelectedOwnerProfileTenant(null)}
        title={`Biodata Profil Owner: ${selectedOwnerProfileTenant?.ownerName || 'Owner'}`}
        kicker="Data Pemilik Bisnis (Owner Profile Only)"
        subtitle={`Bisnis: ${selectedOwnerProfileTenant?.name || '-'}`}
        maxWidth="md"
      >
        {selectedOwnerProfileTenant && (
          <div className="space-y-4 text-xs">
            {/* Owner Header Card */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-panel via-panel-2 to-panel text-on-panel border border-accent/40 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-accent/20 border border-accent text-accent-ink font-black text-base flex items-center justify-center shrink-0">
                  {(selectedOwnerProfileTenant.ownerName || 'O')
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((p: string) => p[0]?.toUpperCase() || '')
                    .join('')}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-black text-on-panel truncate">
                      {selectedOwnerProfileTenant.ownerName || 'Owner'}
                    </h4>
                    <Badge variant="primary" size="sm">
                      OWNER
                    </Badge>
                  </div>
                  <div className="text-[11px] text-on-panel/80 truncate mt-0.5">
                    {selectedOwnerProfileTenant.ownerEmail || '-'}
                  </div>
                  <div className="text-[10px] text-accent-ink font-mono mt-0.5">
                    ID Owner: {selectedOwnerProfileTenant.ownerId || '-'}
                  </div>
                </div>
              </div>

              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase shrink-0 ${
                  (selectedOwnerProfileTenant.subscription?.status || '').toUpperCase() === 'SUSPENDED'
                    ? 'bg-red-500/25 text-red-200 border border-red-400/40'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                }`}
              >
                {(selectedOwnerProfileTenant.subscription?.status || '').toUpperCase() === 'SUSPENDED'
                  ? 'SUSPENDED'
                  : 'AKTIF'}
              </span>
            </div>

            {/* Biodata Profil Owner Grid */}
            <div className="p-4 rounded-2xl bg-canvas border border-line space-y-3">
              <div className="text-[11px] font-black uppercase tracking-wider text-brand">
                Rincian Biodata Profil Owner
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-start gap-2.5">
                  <UserIcon className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-muted uppercase">Nama Lengkap Owner</div>
                    <div className="font-black text-ink break-words">
                      {selectedOwnerProfileTenant.ownerName || '-'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Shield className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-muted uppercase">Jabatan Akun</div>
                    <div className="font-black text-ink">Owner (Pemilik Bisnis)</div>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Mail className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-muted uppercase">Email Resmi Owner</div>
                    <div className="font-bold text-ink break-all">
                      {selectedOwnerProfileTenant.ownerEmail || '-'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Phone className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-muted uppercase">No. WhatsApp / Telepon Owner</div>
                    <div className="font-bold text-ink">
                      {selectedOwnerProfileTenant.ownerPhone || '-'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Building2 className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-muted uppercase">Nama Brand / Bisnis</div>
                    <div className="font-bold text-ink break-words">
                      {selectedOwnerProfileTenant.name || '-'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Calendar className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-muted uppercase">Tanggal Terdaftar</div>
                    <div className="font-bold text-ink">
                      {selectedOwnerProfileTenant.ownerCreatedAt || selectedOwnerProfileTenant.createdAt
                        ? formatDate(
                            selectedOwnerProfileTenant.ownerCreatedAt ||
                              selectedOwnerProfileTenant.createdAt
                          )
                        : '-'}
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-2 flex items-start gap-2.5 pt-2 border-t border-line/70">
                  <Store className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-muted uppercase">
                      Outlet Utama & Alamat Bisnis Owner
                    </div>
                    <div className="font-bold text-ink">
                      {selectedOwnerProfileTenant.primaryOutletName || 'Outlet Utama'}
                    </div>
                    <div className="text-[11px] text-muted mt-0.5">
                      {selectedOwnerProfileTenant.primaryOutletAddress || '-'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-900">
              Sesuai kebijakan privasi multi-tenant, tampilan pada akun Super Admin dibatasi hanya menampilkan <strong>biodata profil Owner</strong> (tanpa mengekspos akun staf/kasir internal maupun layar operasional toko).
            </div>

            <div className="flex justify-end pt-1">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setSelectedOwnerProfileTenant(null)}
              >
                Tutup Biodata Owner
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Profil Akun Super Admin Sendiri */}
      <AccountProfileModal
        isOpen={showMyProfileModal}
        onClose={() => setShowMyProfileModal(false)}
      />
    </div>
  );
};


