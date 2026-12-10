import React, { useState, useEffect } from 'react';
import { repo } from '../../services/store';
import {
  normalizeClientEmail,
  validateClientIndonesianPhone
} from '../../services/authApi';
import type { PayrollRun, User } from '../../types';
import { formatIDR, formatDate, formatDateTime } from '../../utils/formatters';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { ExportMenu } from '../common/ExportMenu';
import { exportToPDF, exportToExcel } from '../../utils/exportDocuments';
import { EditSalaryPolicyModal } from '../shifts/ShiftModals';
import {
  UserPlus,
  ShieldCheck,
  DollarSign,
  Calendar,
  AlertCircle,
  KeyRound,
  Sliders,
  FileText,
  FileSpreadsheet,
  Pencil,
  CheckCircle2
} from 'lucide-react';

function maskEmailForNonOwner(email: string, canViewFull: boolean): string {
  if (canViewFull || !email || !email.includes('@')) return email || '-';
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

function maskPhoneForNonOwner(phone: string | undefined, canViewFull: boolean): string {
  if (!phone) return '-';
  if (canViewFull || phone.length < 7) return phone;
  return `${phone.slice(0, 4)}••••${phone.slice(-3)}`;
}

export const EmployeesTab: React.FC = () => {
  const currentUser = repo.getCurrentUser();
  const currentOutlet = repo.getCurrentOutlet();
  const outlets = repo.getOutlets();
  const allTenantEmployees = repo.getUsers();
  const attendances = repo.getAttendances();
  const isOwner = currentUser?.role === 'OWNER';
  const isAdmin = currentUser?.role === 'ADMIN';
  const accessibleOutlets = isOwner
    ? outlets
    : outlets.filter((o) => currentUser?.assignedOutletIds?.includes(o.id));

  const [outletScopeFilter, setOutletScopeFilter] = useState<string>('ACTIVE');
  const [activeSubTab, setActiveSubTab] = useState<'LIST' | 'ATTENDANCE'>('LIST');
  const [showAddModal, setShowAddModal] = useState(false);
  const [salaryPolicyTargetId, setSalaryPolicyTargetId] = useState<string | null>(null);
  const [showSalaryPolicyModal, setShowSalaryPolicyModal] = useState(false);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Edit employee modal state
  const [editTarget, setEditTarget] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<'ADMIN' | 'KARYAWAN'>('KARYAWAN');
  const [editOutletIds, setEditOutletIds] = useState<string[]>([]);
  const [editInitialOutletIds, setEditInitialOutletIds] = useState<string[]>([]);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [editNewPin, setEditNewPin] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);

  const canEditEmployee = (emp: User): boolean => {
    if (isOwner) {
      return emp.role === 'ADMIN' || emp.role === 'KARYAWAN';
    }
    if (isAdmin) {
      if (emp.role !== 'KARYAWAN') return false;
      const adminOutlets = currentUser?.assignedOutletIds || [];
      return (emp.assignedOutletIds || []).some((id) => adminOutlets.includes(id));
    }
    return false;
  };

  const openEditModal = (emp: User) => {
    setEditTarget(emp);
    setEditName(emp.name || '');
    setEditPhone(emp.phone || '');
    setEditRole(emp.role === 'ADMIN' ? 'ADMIN' : 'KARYAWAN');
    const accessibleIds = new Set(accessibleOutlets.map((o) => o.id));
    const initialOutlets = (emp.assignedOutletIds || []).filter((id) => accessibleIds.has(id));
    const normalizedInitial =
      initialOutlets.length > 0
        ? initialOutlets
        : accessibleOutlets[0]?.id
        ? [accessibleOutlets[0].id]
        : [];
    setEditOutletIds(normalizedInitial);
    setEditInitialOutletIds(normalizedInitial);
    setEditIsActive(emp.isActive !== false);
    setEditNewPassword('');
    setEditNewPin('');
    setEditError(null);
  };

  const toggleEditOutlet = (outletId: string) => {
    setEditOutletIds((prev) =>
      prev.includes(outletId) ? prev.filter((id) => id !== outletId) : [...prev, outletId]
    );
  };

  const handleSaveEditEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError(null);

    if (editName.trim().length < 2) {
      setEditError('Nama lengkap minimal 2 karakter.');
      return;
    }
    if (editOutletIds.length === 0) {
      setEditError('Pilih minimal 1 outlet penempatan.');
      return;
    }
    const phoneCheck = validateClientIndonesianPhone(editPhone);
    if (!phoneCheck.valid) {
      setEditError(
        phoneCheck.error ||
          'Nomor HP/WhatsApp tidak valid. Gunakan format 08..., 628..., atau +628... (10–15 digit angka).'
      );
      return;
    }
    if (editNewPin.trim() && !/^\d{4}$/.test(editNewPin.trim())) {
      setEditError('PIN layar kasir baru harus terdiri dari 4 digit angka.');
      return;
    }
    if (editNewPassword && editNewPassword.length < 10) {
      setEditError('Password baru minimal harus 10 karakter.');
      return;
    }

    const outletsChanged =
      editOutletIds.length !== editInitialOutletIds.length ||
      editOutletIds.some((id) => !editInitialOutletIds.includes(id));
    const roleChanged = isOwner && editRole !== editTarget.role;
    const statusChanged = editIsActive !== (editTarget.isActive !== false);

    setIsEditSubmitting(true);
    try {
      const updated = await repo.updateEmployee(editTarget.id, {
        name: editName.trim(),
        phone: phoneCheck.normalizedPhone,
        role: roleChanged ? editRole : undefined,
        assignedOutletIds: outletsChanged ? editOutletIds : undefined,
        isActive: statusChanged ? editIsActive : undefined,
        password: editNewPassword || undefined,
        operationalPin: editNewPin.trim() || undefined
      });
      setEditTarget(null);
      setSuccessNotice(`Akun ${updated.name} (${updated.role}) berhasil diperbarui.`);
      setTimeout(() => setSuccessNotice(null), 4500);
    } catch (err: any) {
      setEditError(err?.message || 'Gagal memperbarui akun staf.');
    } finally {
      setIsEditSubmitting(false);
    }
  };

  // Sync authoritative employee list from backend GET /api/auth/employees
  useEffect(() => {
    if (isOwner || isAdmin) {
      repo.fetchEmployeesFromServer().catch(() => {});
    }
  }, [isOwner, isAdmin, currentOutlet?.id]);

  // Filter employees according to tenant, role, and outlet scope
  const employees = allTenantEmployees.filter((emp) => {
    if (emp.role === 'OWNER') {
      // Only the current tenant's authoritative OWNER can appear
      return isOwner ? emp.id === currentUser?.id : true;
    }
    if (isAdmin) {
      const adminOutlets = currentUser?.assignedOutletIds || [];
      const sharesAdminOutlet = (emp.assignedOutletIds || []).some((id) => adminOutlets.includes(id));
      if (!sharesAdminOutlet) return false;
    }
    if (outletScopeFilter === 'ACTIVE' && currentOutlet?.id) {
      return (emp.assignedOutletIds || []).includes(currentOutlet.id);
    }
    if (outletScopeFilter !== 'ALL' && outletScopeFilter !== 'ACTIVE') {
      return (emp.assignedOutletIds || []).includes(outletScopeFilter);
    }
    return true;
  });

  // Form states
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'ADMIN' | 'KARYAWAN'>('KARYAWAN');
  const [employeePassword, setEmployeePassword] = useState('');
  const [operationalPin, setOperationalPin] = useState('1234');
  const [selectedOutletId, setSelectedOutletId] = useState(
    currentOutlet?.id || accessibleOutlets[0]?.id || outlets[0]?.id || ''
  );
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = normalizeClientEmail(email);
    const emailParts = cleanEmail.split('@');
    if (emailParts.length !== 2 || !emailParts[0] || !emailParts[1]?.includes('.')) {
      setError(
        'Format alamat email tidak valid (contoh: staf@kopisenja.id atau dimas@gmail.com).'
      );
      return;
    }

    const phoneCheck = validateClientIndonesianPhone(phone);
    if (!phoneCheck.valid) {
      setError(
        phoneCheck.error ||
          'Nomor HP/WhatsApp tidak valid. Gunakan format 08..., 628..., atau +628... (10–15 digit angka).'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const targetOutletId =
        selectedOutletId || currentOutlet?.id || accessibleOutlets[0]?.id || outlets[0]?.id || '';
      await repo.addEmployee({
        name: name.trim(),
        email: cleanEmail,
        phone: phoneCheck.normalizedPhone,
        role: isOwner ? role : 'KARYAWAN',
        password: employeePassword,
        operationalPin,
        assignedOutletIds: targetOutletId ? [targetOutletId] : []
      });
      setShowAddModal(false);
      setName('');
      setEmail('');
      setPhone('');
      setRole('KARYAWAN');
      setEmployeePassword('');
      setOperationalPin('1234');
      setError(null);
      setSuccessNotice('Akun staf baru berhasil ditambahkan.');
      setTimeout(() => setSuccessNotice(null), 4500);
    } catch (err: any) {
      setError(err.message || 'Gagal menambahkan staf');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface p-5 rounded-3xl shadow-xs border border-line">
        <div>
          <h2 className="text-xl font-black text-ink">Manajemen Karyawan & Staf Operasional</h2>
          <p className="text-xs text-brand mt-0.5">
            Kelola akun staf, hak akses outlet, PIN kasir, dan rekap kehadiran.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {accessibleOutlets.length > 1 && activeSubTab === 'LIST' && (
            <select
              value={outletScopeFilter}
              onChange={(e) => setOutletScopeFilter(e.target.value)}
              aria-label="Filter Outlet Karyawan"
              className="px-3 py-1.5 rounded-2xl bg-canvas border border-line text-xs font-bold text-ink min-h-[36px]"
            >
              <option value="ACTIVE">
                Outlet Aktif ({currentOutlet?.name || 'Saat Ini'})
              </option>
              <option value="ALL">
                {isOwner ? 'Semua Outlet Bisnis' : 'Semua Outlet Ditugaskan'}
              </option>
              {accessibleOutlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
          <div className="flex p-1 bg-canvas rounded-2xl border border-line text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveSubTab('LIST')}
              className={`px-3 py-1.5 rounded-xl transition cursor-pointer min-h-[36px] whitespace-nowrap ${
                activeSubTab === 'LIST' ? 'bg-panel text-on-panel' : 'text-muted hover:text-ink'
              }`}
            >
              Daftar Staf ({employees.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('ATTENDANCE')}
              className={`px-3 py-1.5 rounded-xl transition cursor-pointer min-h-[36px] whitespace-nowrap ${
                activeSubTab === 'ATTENDANCE' ? 'bg-panel text-on-panel' : 'text-muted hover:text-ink'
              }`}
            >
              Rekap Absensi ({attendances.length})
            </button>
          </div>

          <ExportMenu
            compact
            label={activeSubTab === 'LIST' ? 'Export Data Staf' : 'Export Absensi'}
            options={() => {
              const tenantName = repo.getCurrentTenant()?.name;
              if (activeSubTab === 'LIST') {
                return {
                  filename: `daftar-karyawan-${currentOutlet?.code || 'all'}`,
                  title: 'Daftar Karyawan, Staf Operasional & Hak Akses RBAC',
                  tenantName,
                  outletName: currentOutlet?.name,
                  generatedBy: currentUser?.name,
                  summaryItems: [
                    { label: 'Total Staf Tercatat', value: `${employees.length} Orang` }
                  ],
                  columns: [
                    { header: 'Nama Lengkap', key: 'name', width: 1.5 },
                    { header: 'Alamat Email', key: 'email', width: 1.8 },
                    { header: 'No. WhatsApp', key: 'phone', width: 1.1 },
                    { header: 'Peran (Role)', key: 'role', width: 1, align: 'center' },
                    { header: 'Status', key: 'status', width: 0.9, align: 'center' },
                    { header: 'Penempatan Outlet', key: 'outletsText', width: 1.8 }
                  ],
                  rows: employees.map((emp) => ({
                    name: emp.name,
                    email: emp.email,
                    phone: emp.phone || '-',
                    role: emp.role,
                    status: emp.isActive ? 'AKTIF' : 'NONAKTIF',
                    outletsText:
                      emp.role === 'OWNER'
                        ? 'Semua Outlet (Owner)'
                        : (emp.assignedOutletIds || [])
                            .map((id) => outlets.find((o) => o.id === id)?.name || id)
                            .join(', ') || '-'
                  }))
                };
              }
              return {
                filename: `rekap-absensi-karyawan-${currentOutlet?.code || 'all'}`,
                title: 'Rekap Kehadiran (Clock-In & Clock-Out) Karyawan',
                tenantName,
                outletName: currentOutlet?.name,
                generatedBy: currentUser?.name,
                summaryItems: [
                  { label: 'Total Kehadiran Tercatat', value: `${attendances.length} Sesi` }
                ],
                columns: [
                  { header: 'Nama Karyawan', key: 'employeeName', width: 1.5 },
                  { header: 'Jam Masuk (Clock In)', key: 'clockIn', width: 1.4 },
                  { header: 'Jam Keluar (Clock Out)', key: 'clockOut', width: 1.4 },
                  { header: 'Status', key: 'status', width: 1, align: 'center' },
                  { header: 'Catatan', key: 'notes', width: 1.8 }
                ],
                rows: attendances.map((att) => ({
                  employeeName: att.employeeName,
                  clockIn: formatDateTime(att.clockIn),
                  clockOut: att.clockOut ? formatDateTime(att.clockOut) : 'Belum Checkout',
                  status: att.status,
                  notes: att.notes || '-'
                }))
              };
            }}
          />

          {isOwner && (
            <Button
              variant="outline"
              size="md"
              leftIcon={<Sliders className="w-4 h-4 text-brand" />}
              onClick={() => {
                setSalaryPolicyTargetId(null);
                setShowSalaryPolicyModal(true);
              }}
              className="min-h-[44px]"
            >
              Atur Tarif Gaji
            </Button>
          )}
          {(isOwner || isAdmin) && (
            <Button
              variant="primary"
              size="md"
              leftIcon={<UserPlus className="w-4 h-4 text-accent-ink" />}
              onClick={() => {
                setSelectedOutletId(currentOutlet?.id || accessibleOutlets[0]?.id || outlets[0]?.id || '');
                setRole('KARYAWAN');
                setShowAddModal(true);
              }}
              className="min-h-[44px]"
            >
              Tambah Staf
            </Button>
          )}
        </div>
      </div>

      {successNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successNotice}</span>
        </div>
      )}

      {activeSubTab === 'LIST' && (
        <div className="bg-surface rounded-3xl p-4 sm:p-5 shadow-xs border border-line">
          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas text-brand font-bold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-3.5 rounded-l-xl">Nama Karyawan</th>
                  <th className="p-3.5">Role / Izin</th>
                  <th className="p-3.5">Kontak</th>
                  <th className="p-3.5">Outlet Penempatan</th>
                  <th className="p-3.5">PIN Layar Kasir</th>
                  <th className="p-3.5">Status</th>
                  {(isOwner || isAdmin) && <th className="p-3.5 rounded-r-xl text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {employees.map((emp) => {
                  const assignedOutlets = outlets.filter((o) => emp.assignedOutletIds.includes(o.id));
                  const canViewFullPii = isOwner || emp.id === currentUser?.id;
                  return (
                    <tr key={emp.id} className="hover:bg-canvas/40 transition">
                      <td className="p-3.5 font-bold text-ink">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-accent/20 text-brand flex items-center justify-center font-black text-xs shrink-0">
                            {emp.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-ink">{emp.name}</div>
                            <div className="text-[11px] text-muted font-normal">
                              {maskEmailForNonOwner(emp.email, canViewFullPii)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <Badge
                          variant={
                            emp.role === 'OWNER'
                              ? 'primary'
                              : emp.role === 'ADMIN'
                              ? 'info'
                              : 'success'
                          }
                          size="sm"
                        >
                          {emp.role}
                        </Badge>
                      </td>
                      <td className="p-3.5 text-muted font-medium tabular-nums">
                        {maskPhoneForNonOwner(emp.phone, canViewFullPii)}
                      </td>
                      <td className="p-3.5 text-muted">
                        {emp.role === 'OWNER'
                          ? 'Semua Outlet'
                          : assignedOutlets.map((o) => o.name).join(', ') || 'Belum diatur'}
                      </td>
                      <td className="p-3.5 text-muted font-mono">
                        <span className="inline-flex items-center gap-1.5 bg-subtle px-2.5 py-1 rounded-lg text-xs font-bold text-ink">
                          <KeyRound className="w-3.5 h-3.5 text-muted" />
                          {emp.hasOperationalPin || emp.operationalPin ? '•••• (Aktif)' : 'Belum diatur'}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <Badge variant={emp.isActive !== false ? 'success' : 'danger'} size="sm">
                          {emp.isActive !== false ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                      {(isOwner || isAdmin) && (
                        <td className="p-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canEditEmployee(emp) && (
                              <Button
                                variant="outline"
                                size="sm"
                                leftIcon={<Pencil className="w-3.5 h-3.5 text-brand" />}
                                onClick={() => openEditModal(emp)}
                                className="min-h-[34px] text-xs font-bold whitespace-nowrap"
                              >
                                Edit
                              </Button>
                            )}
                            {isOwner && emp.role !== 'OWNER' && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setSalaryPolicyTargetId(emp.id);
                                  setShowSalaryPolicyModal(true);
                                }}
                                className="min-h-[34px] text-xs font-bold whitespace-nowrap"
                              >
                                Atur Gaji
                              </Button>
                            )}
                            {!canEditEmployee(emp) && !(isOwner && emp.role !== 'OWNER') && (
                              <span className="text-[11px] text-muted">
                                {emp.role === 'OWNER' ? 'Owner Bisnis' : 'Hanya Owner'}
                              </span>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List View (< 768px) */}
          <div className="md:hidden space-y-3">
            {employees.map((emp) => {
              const assignedOutlets = outlets.filter((o) => emp.assignedOutletIds.includes(o.id));
              const canViewFullPii = isOwner || emp.id === currentUser?.id;
              return (
                <div
                  key={emp.id}
                  className="p-3.5 sm:p-4 rounded-2xl bg-canvas/60 border border-line/80 space-y-3 min-w-0 overflow-hidden"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-full bg-accent/20 text-brand flex items-center justify-center font-black text-sm shrink-0">
                        {emp.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-ink text-sm truncate">{emp.name}</div>
                        <div className="text-xs text-muted truncate">
                          {maskEmailForNonOwner(emp.email, canViewFullPii)}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      <Badge
                        variant={
                          emp.role === 'OWNER'
                            ? 'primary'
                            : emp.role === 'ADMIN'
                            ? 'info'
                            : 'success'
                        }
                        size="sm"
                      >
                        {emp.role}
                      </Badge>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-line/60 text-xs">
                    <div className="min-w-0">
                      <span className="text-[11px] text-muted block">No. WhatsApp</span>
                      <span className="font-semibold text-ink tabular-nums truncate block">
                        {maskPhoneForNonOwner(emp.phone, canViewFullPii)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-muted block">Penempatan</span>
                      <span className="font-semibold text-ink truncate block">
                        {emp.role === 'OWNER'
                          ? 'Semua Outlet'
                          : assignedOutlets.map((o) => o.name).join(', ') || 'Belum diatur'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/60 text-xs">
                    <div className="flex items-center gap-1.5 text-muted shrink-0">
                      <KeyRound className="w-3.5 h-3.5 text-muted" />
                      <span className="font-mono text-[11px] font-bold">
                        {emp.hasOperationalPin || emp.operationalPin ? 'PIN Aktif' : 'PIN Kosong'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {canEditEmployee(emp) && (
                        <button
                          type="button"
                          onClick={() => openEditModal(emp)}
                          className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg bg-surface border border-line text-xs font-bold text-ink hover:bg-subtle cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-brand" />
                          Edit
                        </button>
                      )}
                      {isOwner && emp.role !== 'OWNER' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSalaryPolicyTargetId(emp.id);
                            setShowSalaryPolicyModal(true);
                          }}
                          className="px-2.5 min-h-[36px] rounded-lg bg-surface border border-line text-xs font-bold text-brand hover:bg-subtle cursor-pointer"
                        >
                          Atur Gaji
                        </button>
                      )}
                      <Badge variant={emp.isActive !== false ? 'success' : 'danger'} size="sm">
                        {emp.isActive !== false ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeSubTab === 'ATTENDANCE' && (
        <div className="bg-surface rounded-3xl p-4 sm:p-5 shadow-xs border border-line">
          <div className="pb-3 border-b border-line mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <h3 className="font-bold text-sm text-ink">Riwayat Kehadiran Mandiri (Clock In / Out)</h3>
            <span className="text-xs text-muted">Mencatat jam operasional kerja staf harian</span>
          </div>

          {attendances.length === 0 ? (
            <div className="text-center py-12 text-muted text-xs bg-canvas rounded-2xl border border-dashed border-line">
              Belum ada data absensi tercatat. Karyawan dapat menekan tombol "Absensi" di pojok kanan atas untuk Clock In.
            </div>
          ) : (
            <>
              {/* Desktop Attendance Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas text-brand font-bold uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5 rounded-l-xl">Tanggal</th>
                      <th className="p-3.5">Nama Karyawan</th>
                      <th className="p-3.5">Jam Masuk (Clock In)</th>
                      <th className="p-3.5">Jam Keluar (Clock Out)</th>
                      <th className="p-3.5">Total Jam</th>
                      <th className="p-3.5 rounded-r-xl">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {attendances.map((att) => (
                      <tr key={att.id} className="hover:bg-canvas/40 transition">
                        <td className="p-3.5 font-semibold text-ink tabular-nums">{formatDate(att.date)}</td>
                        <td className="p-3.5 font-bold text-ink">{att.employeeName}</td>
                        <td className="p-3.5 text-ok-ink font-semibold tabular-nums">
                          {formatDateTime(att.clockIn)}
                        </td>
                        <td className="p-3.5 text-muted tabular-nums">
                          {att.clockOut ? (
                            formatDateTime(att.clockOut)
                          ) : (
                            <Badge variant="warning" size="sm">Sedang Bekerja</Badge>
                          )}
                        </td>
                        <td className="p-3.5 font-bold text-ink tabular-nums">
                          {att.totalHoursWorked ? `${att.totalHoursWorked} jam` : '-'}
                        </td>
                        <td className="p-3.5">
                          <Badge variant="success" size="sm">
                            {att.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Attendance Cards */}
              <div className="md:hidden space-y-3">
                {attendances.map((att) => (
                  <div
                    key={att.id}
                    className="p-3.5 sm:p-4 rounded-2xl bg-canvas/60 border border-line/80 space-y-2.5 text-xs min-w-0 overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="font-bold text-sm text-ink truncate">{att.employeeName}</span>
                      <div className="shrink-0">
                        <Badge variant={att.clockOut ? 'success' : 'warning'} size="sm">
                          {att.clockOut ? att.status : 'Sedang Bekerja'}
                        </Badge>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-muted pt-2 border-t border-line/60">
                      <div className="min-w-0">
                        <span className="text-[11px] text-muted block">Tanggal</span>
                        <span className="font-semibold tabular-nums truncate block">{formatDate(att.date)}</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[11px] text-muted block">Total Jam Kerja</span>
                        <span className="font-bold text-ink tabular-nums truncate block">
                          {att.totalHoursWorked ? `${att.totalHoursWorked} jam` : '-'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-muted pt-2 border-t border-line/60 text-[11px]">
                      <div className="min-w-0">
                        <span className="text-muted block">Masuk (Clock In):</span>
                        <span className="font-medium text-ok-ink tabular-nums break-words">{formatDateTime(att.clockIn)}</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted block">Keluar (Clock Out):</span>
                        <span className="font-medium text-ink tabular-nums break-words">
                          {att.clockOut ? formatDateTime(att.clockOut) : 'Belum checkout'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Modal: Edit Salary Policy (Owner Only) */}
      {showSalaryPolicyModal && (
        <EditSalaryPolicyModal
          targetEmployeeId={salaryPolicyTargetId || undefined}
          onClose={() => {
            setShowSalaryPolicyModal(false);
            setSalaryPolicyTargetId(null);
          }}
          onSuccess={() => {
            setShowSalaryPolicyModal(false);
            setSalaryPolicyTargetId(null);
          }}
        />
      )}

      {/* Modal: Add Employee */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Daftarkan Karyawan / Staf Baru"
        subtitle="Akun staf resmi dengan hak akses RBAC dan PIN kasir"
        maxWidth="md"
      >
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 text-danger-ink text-xs border border-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleAddEmployee} className="space-y-4">
          <Input
            label="Nama Lengkap"
            required
            placeholder="Contoh: Dimas Pratama"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Alamat Email Staf"
              type="email"
              required
              placeholder="staf@kopisenja.id atau dimas@gmail.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              label="No. WhatsApp"
              type="tel"
              required
              placeholder="081234567890 atau +6281234567890"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Peran (Role)"
              value={isOwner ? role : 'KARYAWAN'}
              onChange={(e) => setRole(e.target.value as any)}
              disabled={!isOwner}
            >
              <option value="KARYAWAN">Karyawan / Kasir</option>
              {isOwner && <option value="ADMIN">Admin Outlet</option>}
            </Select>

            <Input
              label="PIN Layar Kasir (4 Digit)"
              type="password"
              maxLength={4}
              required
              placeholder="1234"
              value={operationalPin}
              onChange={(e) => setOperationalPin(e.target.value)}
              className="font-mono text-center tracking-widest font-bold"
            />
          </div>

          <Input
            label="Password Akun (Min 10 Karakter)"
            type="password"
            minLength={10}
            required
            placeholder="Minimal 10 karakter unik"
            value={employeePassword}
            onChange={(e) => setEmployeePassword(e.target.value)}
            helperText="Gunakan minimal 10 karakter unik untuk login staf"
          />

          <Select
            label="Penempatan Outlet"
            value={selectedOutletId || accessibleOutlets[0]?.id || ''}
            onChange={(e) => setSelectedOutletId(e.target.value)}
          >
            {accessibleOutlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} {o.code ? `(${o.code})` : ''}
              </option>
            ))}
          </Select>

          <div className="p-3 rounded-xl bg-canvas text-xs text-muted border border-line flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-brand shrink-0" />
            <span>PIN 4-digit digunakan untuk membuka kunci layar POS saat shift berjalan.</span>
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowAddModal(false)}
              className="flex-1 min-h-[44px]"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={isSubmitting}
              isLoading={isSubmitting}
              className="flex-1 min-h-[44px]"
            >
              Simpan Akun Karyawan
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Employee Account */}
      <Modal
        isOpen={Boolean(editTarget)}
        onClose={() => {
          if (!isEditSubmitting) setEditTarget(null);
        }}
        title="Edit Akun Staf"
        subtitle={
          isOwner
            ? 'Perbarui profil, peran (Admin/Kasir), outlet, PIN, atau password staf'
            : 'Perbarui profil, outlet penempatan, PIN, atau password kasir'
        }
        maxWidth="md"
      >
        {editError && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 text-danger-ink text-xs border border-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{editError}</span>
          </div>
        )}

        {editTarget && (
          <form onSubmit={handleSaveEditEmployee} className="space-y-4">
            <Input
              label="Nama Lengkap"
              required
              minLength={2}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Email Login (Tetap)"
                type="email"
                value={editTarget.email || '-'}
                disabled
                helperText="Email login tidak dapat diubah"
              />
              <Input
                label="No. WhatsApp"
                type="tel"
                placeholder="081234567890 atau +6281234567890"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Peran (Role)"
                value={isOwner ? editRole : 'KARYAWAN'}
                onChange={(e) => setEditRole(e.target.value as 'ADMIN' | 'KARYAWAN')}
                disabled={!isOwner}
                helperText={!isOwner ? 'Admin hanya dapat mengedit Kasir' : undefined}
              >
                <option value="KARYAWAN">Karyawan / Kasir</option>
                {isOwner && <option value="ADMIN">Admin Outlet</option>}
              </Select>

              <Select
                label="Status Akun"
                value={editIsActive ? 'ACTIVE' : 'INACTIVE'}
                onChange={(e) => setEditIsActive(e.target.value === 'ACTIVE')}
              >
                <option value="ACTIVE">Aktif</option>
                <option value="INACTIVE">Nonaktif (Cabut Akses)</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-ink">
                Penempatan Outlet <span className="text-danger-ink">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2.5 rounded-xl bg-canvas border border-line">
                {accessibleOutlets.map((o) => {
                  const checked = editOutletIds.includes(o.id);
                  return (
                    <label
                      key={o.id}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-xs font-semibold cursor-pointer transition min-h-[40px] ${
                        checked
                          ? 'bg-surface border-primary text-ink'
                          : 'bg-white/60 border-line text-muted'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEditOutlet(o.id)}
                        className="w-4 h-4 accent-primary rounded"
                      />
                      <span className="truncate">{o.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-line">
              <Input
                label="Reset Password Baru (Opsional)"
                type="password"
                minLength={10}
                placeholder="Kosongkan jika tetap"
                value={editNewPassword}
                onChange={(e) => setEditNewPassword(e.target.value)}
                helperText="Min 10 karakter; sesi lama otomatis keluar"
              />
              <Input
                label="Reset PIN Kasir 4 Digit (Opsional)"
                type="password"
                maxLength={4}
                inputMode="numeric"
                placeholder="Kosongkan jika tetap"
                value={editNewPin}
                onChange={(e) => setEditNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="font-mono text-center tracking-widest font-bold"
              />
            </div>

            {!editIsActive && (
              <div className="p-3 rounded-xl bg-amber-50 text-amber-800 text-xs border border-amber-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Menonaktifkan akun akan segera mencabut semua sesi login staf ini.</span>
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditTarget(null)}
                disabled={isEditSubmitting}
                className="flex-1 min-h-[44px]"
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={isEditSubmitting}
                isLoading={isEditSubmitting}
                className="flex-1 min-h-[44px]"
              >
                Simpan Perubahan
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

export const PayrollTab: React.FC = () => {
  const currentUser = repo.getCurrentUser();
  const isOwner = currentUser?.role === 'OWNER';
  const payrollRuns = repo.getPayrollRuns();
  const employees = repo.getUsers().filter((u) => u.role !== 'OWNER' && u.isActive);
  const salaryPolicies = repo.getSalaryPolicies();

  const [selectedRun, setSelectedRun] = useState<PayrollRun | null>(null);
  const [periodStart, setPeriodStart] = useState('2026-10-01');
  const [periodEnd, setPeriodEnd] = useState('2026-10-31');
  const [showSalaryPolicyModal, setShowSalaryPolicyModal] = useState(false);
  const [salaryPolicyTargetId, setSalaryPolicyTargetId] = useState<string | null>(null);

  const handleGeneratePayroll = () => {
    repo.generatePayroll(periodStart, periodEnd);
  };

  const handleApprove = (runId: string) => {
    repo.approvePayrollRun(runId);
  };

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-surface p-5 rounded-3xl shadow-xs border border-line">
        <div>
          <h2 className="text-xl font-black text-ink">Penggajian & Slip Gaji (Payroll)</h2>
          <p className="text-xs text-brand mt-0.5">
            Kelola perhitungan gaji, tunjangan, lembur, dan penerbitan slip gaji staf.
          </p>
        </div>

        {isOwner && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="md"
              leftIcon={<Sliders className="w-4 h-4 text-brand" />}
              onClick={() => {
                setSalaryPolicyTargetId(null);
                setShowSalaryPolicyModal(true);
              }}
              className="min-h-[44px]"
            >
              Pengaturan Tarif Gaji & Shift
            </Button>

            <div className="flex items-center gap-1.5 text-xs bg-canvas p-1 rounded-xl border border-line">
              <input
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="px-2 py-1 bg-surface rounded-lg text-xs font-semibold border border-line text-ink tabular-nums"
              />
              <span className="text-muted font-bold">-</span>
              <input
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="px-2 py-1 bg-surface rounded-lg text-xs font-semibold border border-line text-ink tabular-nums"
              />
            </div>
            <Button
              variant="primary"
              size="md"
              leftIcon={<Calendar className="w-4 h-4 text-accent-ink" />}
              onClick={handleGeneratePayroll}
              className="min-h-[44px]"
            >
              Generate Payroll Periode Ini
            </Button>
          </div>
        )}
      </div>

      {/* Master Salary Policy Table (Visible to Owner) */}
      {isOwner && employees.length > 0 && (
        <div className="bg-surface rounded-3xl p-4 sm:p-5 shadow-xs border border-line space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-line">
            <div>
              <h3 className="font-extrabold text-sm text-ink flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-accent-ink" />
                Daftar Tarif Gaji Pokok, Tunjangan & Lembur Staf (Khusus Owner)
              </h3>
              <p className="text-xs text-muted mt-0.5">
                Klik "Ubah Tarif" untuk menyesuaikan manual gaji pokok, uang makan harian, uang transport, dan tarif lembur.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas text-brand font-bold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-3 rounded-l-xl">Nama Staf</th>
                  <th className="p-3">Skema</th>
                  <th className="p-3">Gaji / Upah Pokok</th>
                  <th className="p-3">Uang Makan Harian</th>
                  <th className="p-3">Uang Transport</th>
                  <th className="p-3">Tarif Lembur / Jam</th>
                  <th className="p-3 rounded-r-xl text-right">Aksi Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {employees.map((emp) => {
                  const pol = salaryPolicies.find((p) => p.employeeId === emp.id) || {
                    baseSalary: emp.role === 'ADMIN' ? 3500000 : 2500000,
                    type: 'MONTHLY' as const,
                    dailyMealAllowance: 25000,
                    transportAllowance: 15000,
                    overtimeHourlyRate: 20000
                  };
                  return (
                    <tr key={emp.id} className="hover:bg-canvas/40 transition">
                      <td className="p-3 font-bold text-ink">
                        {emp.name}{' '}
                        <span className="text-[11px] font-normal text-muted">· {emp.role}</span>
                      </td>
                      <td className="p-3 text-muted font-medium">
                        {pol.type === 'PER_SHIFT'
                          ? 'Per Shift'
                          : pol.type === 'HOURLY'
                          ? 'Per Jam'
                          : 'Bulanan'}
                      </td>
                      <td className="p-3 font-bold text-ink tabular-nums">
                        {formatIDR(pol.baseSalary)}
                      </td>
                      <td className="p-3 text-ink tabular-nums">
                        {formatIDR(pol.dailyMealAllowance)}
                      </td>
                      <td className="p-3 text-ink tabular-nums">
                        {formatIDR(pol.transportAllowance)}
                      </td>
                      <td className="p-3 text-ink tabular-nums">
                        {formatIDR(pol.overtimeHourlyRate)}
                      </td>
                      <td className="p-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSalaryPolicyTargetId(emp.id);
                            setShowSalaryPolicyModal(true);
                          }}
                          className="min-h-[34px] text-xs font-bold whitespace-nowrap"
                        >
                          Ubah Tarif
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Concise Legal Compliance Note */}
      <div className="p-3.5 rounded-2xl bg-ok/5 border border-ok-ink/20 text-xs text-ok-ink flex items-center gap-2.5">
        <ShieldCheck className="w-4 h-4 text-ok-ink shrink-0" />
        <span>
          <strong>Kepatuhan Ketenagakerjaan:</strong> Potongan gaji hanya diproses berdasarkan berita acara insiden yang telah diverifikasi dan disetujui.
        </span>
      </div>

      {/* Payroll Runs List */}
      <div className="bg-surface rounded-3xl p-4 sm:p-5 shadow-xs border border-line">
        <div className="pb-3 border-b border-line mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm text-ink">Daftar Penggajian Staf ({payrollRuns.length} Rekap)</h3>
            <p className="text-[11px] text-muted">Ekspor rekap penggajian kolektif ke PDF atau Excel untuk pencairan bank</p>
          </div>
          <ExportMenu
            compact
            label="Export Rekap Payroll"
            options={() => ({
              filename: `rekap-payroll-gaji-${periodStart}-sd-${periodEnd}`,
              title: 'Rekapitulasi Penggajian (Payroll) Karyawan & Staf Operasional',
              subtitle: `Periode Perhitungan: ${formatDate(periodStart)} - ${formatDate(periodEnd)}`,
              tenantName: repo.getCurrentTenant()?.name,
              outletName: repo.getCurrentOutlet()?.name,
              generatedBy: currentUser?.name,
              summaryItems: [
                { label: 'Total Slip Staf', value: `${payrollRuns.length} Karyawan` },
                {
                  label: 'Total Pencairan Gaji Bersih',
                  value: formatIDR(payrollRuns.reduce((sum, r) => sum + r.netSalary, 0))
                }
              ],
              columns: [
                { header: 'Nama Karyawan', key: 'employeeName', width: 1.5 },
                { header: 'Periode', key: 'period', width: 1.5 },
                { header: 'Shift Hadir', key: 'shifts', width: 0.9, align: 'center' },
                { header: 'Gaji Pokok', key: 'baseSalary', width: 1.2, align: 'right', isCurrency: true },
                { header: 'Tunjangan', key: 'allowances', width: 1.1, align: 'right', isCurrency: true },
                { header: 'Lembur', key: 'overtime', width: 1, align: 'right', isCurrency: true },
                { header: 'Potongan Sah', key: 'deductions', width: 1, align: 'right', isCurrency: true },
                { header: 'Gaji Bersih (Net)', key: 'netSalary', width: 1.3, align: 'right', isCurrency: true },
                { header: 'Status Approval', key: 'status', width: 1.1, align: 'center' }
              ],
              rows: payrollRuns.map((run) => ({
                employeeName: run.employeeName,
                period: `${formatDate(run.periodStart)} - ${formatDate(run.periodEnd)}`,
                shifts: `${run.totalShiftsWorked} Hari`,
                baseSalary: formatIDR(run.baseSalary),
                allowances: formatIDR(run.allowances),
                overtime: formatIDR(run.overtimePay),
                deductions: formatIDR(run.legalDeductions),
                netSalary: formatIDR(run.netSalary),
                status: run.isApprovedByOwner ? 'DISETUJUI OWNER' : 'MENUNGGU APPROVAL'
              }))
            })}
          />
        </div>

        {payrollRuns.length === 0 ? (
          <div className="text-center py-12 text-muted text-xs bg-canvas rounded-2xl border border-dashed border-line">
            Belum ada rekap payroll yang digenerate. Klik tombol "Generate Payroll Periode Ini" di atas untuk menghitung gaji staf.
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas text-brand font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="p-3.5 rounded-l-xl">Nama Karyawan</th>
                    <th className="p-3.5">Periode</th>
                    <th className="p-3.5">Shift Masuk</th>
                    <th className="p-3.5">Gaji Pokok</th>
                    <th className="p-3.5">Tunjangan</th>
                    <th className="p-3.5">Gaji Bersih (Net)</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 rounded-r-xl text-right">Slip Gaji</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {payrollRuns.map((run) => (
                    <tr key={run.id} className="hover:bg-canvas/40 transition">
                      <td className="p-3.5 font-bold text-ink">{run.employeeName}</td>
                      <td className="p-3.5 text-muted tabular-nums">
                        {formatDate(run.periodStart)} - {formatDate(run.periodEnd)}
                      </td>
                      <td className="p-3.5 font-semibold text-ink tabular-nums">{run.totalShiftsWorked} hari</td>
                      <td className="p-3.5 text-muted tabular-nums">{formatIDR(run.baseSalary)}</td>
                      <td className="p-3.5 text-muted tabular-nums">{formatIDR(run.allowances)}</td>
                      <td className="p-3.5 font-black text-sm text-ok-ink tabular-nums">
                        {formatIDR(run.netSalary)}
                      </td>
                      <td className="p-3.5">
                        <Badge
                          variant={run.isApprovedByOwner ? 'success' : 'warning'}
                          size="sm"
                        >
                          {run.isApprovedByOwner ? 'Disetujui Owner' : 'Menunggu Approval'}
                        </Badge>
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {!run.isApprovedByOwner && isOwner && (
                            <Button
                              variant="success"
                              size="sm"
                              onClick={() => handleApprove(run.id)}
                              className="min-h-[36px]"
                            >
                              Setujui
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setSelectedRun(run)}
                            className="min-h-[36px]"
                          >
                            Lihat Slip
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View (< 768px) */}
            <div className="md:hidden space-y-3">
              {payrollRuns.map((run) => (
                <div
                  key={run.id}
                  className="p-4 rounded-2xl bg-canvas/60 border border-line/80 space-y-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-ink">{run.employeeName}</div>
                      <div className="text-[11px] text-muted tabular-nums">
                        {formatDate(run.periodStart)} - {formatDate(run.periodEnd)}
                      </div>
                    </div>
                    <Badge
                      variant={run.isApprovedByOwner ? 'success' : 'warning'}
                      size="sm"
                    >
                      {run.isApprovedByOwner ? 'Disetujui' : 'Draft'}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-muted pt-2 border-t border-line/60">
                    <div>
                      <span className="text-[11px] text-muted block">Shift Kerja</span>
                      <span className="font-semibold text-ink tabular-nums">{run.totalShiftsWorked} hari</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted block">Gaji Pokok</span>
                      <span className="font-semibold text-ink tabular-nums">{formatIDR(run.baseSalary)}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted block">Tunjangan</span>
                      <span className="font-semibold text-ink tabular-nums">{formatIDR(run.allowances)}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted block">Gaji Bersih (Net)</span>
                      <span className="font-black text-sm text-ok-ink tabular-nums">
                        {formatIDR(run.netSalary)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-line/60">
                    {!run.isApprovedByOwner && isOwner && (
                      <Button
                        variant="success"
                        size="md"
                        onClick={() => handleApprove(run.id)}
                        className="flex-1 min-h-[44px]"
                      >
                        Setujui
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => setSelectedRun(run)}
                      className="flex-1 min-h-[44px]"
                    >
                      Lihat Slip
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Modal: Edit Salary Policy (Owner Only) */}
      {showSalaryPolicyModal && (
        <EditSalaryPolicyModal
          targetEmployeeId={salaryPolicyTargetId || undefined}
          onClose={() => {
            setShowSalaryPolicyModal(false);
            setSalaryPolicyTargetId(null);
          }}
          onSuccess={() => {
            setShowSalaryPolicyModal(false);
            setSalaryPolicyTargetId(null);
          }}
        />
      )}

      {/* Modal: Slip Gaji Preview */}
      <Modal
        isOpen={!!selectedRun}
        onClose={() => setSelectedRun(null)}
        title="SLIP GAJI KARYAWAN"
        subtitle={
          selectedRun
            ? `${selectedRun.employeeName} • Periode: ${formatDate(selectedRun.periodStart)} - ${formatDate(selectedRun.periodEnd)}`
            : undefined
        }
        maxWidth="sm"
      >
        {selectedRun && (
          <div className="space-y-4">
            <div className="space-y-2.5 text-xs py-2 border-y border-dashed border-line">
              <div className="flex justify-between text-muted">
                <span>Gaji Pokok:</span>
                <span className="font-semibold tabular-nums text-ink">{formatIDR(selectedRun.baseSalary)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>Total Hari Bekerja:</span>
                <span className="font-semibold tabular-nums text-ink">{selectedRun.totalShiftsWorked} Shift</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>Uang Makan & Transport:</span>
                <span className="font-semibold tabular-nums text-ink">{formatIDR(selectedRun.allowances)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>Lembur (Overtime):</span>
                <span className="font-semibold tabular-nums text-ink">{formatIDR(selectedRun.overtimePay)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>Potongan Sah:</span>
                <span className="font-semibold tabular-nums text-danger-ink">-{formatIDR(selectedRun.legalDeductions)}</span>
              </div>

              <div className="pt-2 border-t border-line flex justify-between items-center text-sm font-black text-ink">
                <span>GAJI BERSIH (NET)</span>
                <span className="text-ok-ink tabular-nums text-base">{formatIDR(selectedRun.netSalary)}</span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-canvas border border-line text-[11px] text-brand text-center">
              Diterbitkan secara digital oleh KHAEFLOW Business Platform
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  exportToPDF({
                    filename: `slip-gaji-${selectedRun.employeeName}-${selectedRun.periodEnd}`,
                    title: `SLIP GAJI RESMI KARYAWAN — ${selectedRun.employeeName}`,
                    subtitle: `Periode Gaji: ${formatDate(selectedRun.periodStart)} s/d ${formatDate(
                      selectedRun.periodEnd
                    )} • Status: ${selectedRun.isApprovedByOwner ? 'Disetujui Owner' : 'Draft'}`,
                    tenantName: repo.getCurrentTenant()?.name,
                    outletName: repo.getCurrentOutlet()?.name,
                    generatedBy: currentUser?.name,
                    summaryItems: [
                      { label: 'Nama Karyawan', value: selectedRun.employeeName },
                      { label: 'Total Kehadiran', value: `${selectedRun.totalShiftsWorked} Shift` },
                      { label: 'Gaji Bersih Diterima', value: formatIDR(selectedRun.netSalary) }
                    ],
                    columns: [
                      { header: 'Komponen Penghasilan / Potongan', key: 'component', width: 2.2 },
                      { header: 'Keterangan', key: 'description', width: 1.8 },
                      { header: 'Nominal (IDR)', key: 'amount', width: 1.3, align: 'right', isCurrency: true }
                    ],
                    rows: [
                      {
                        component: '1. Gaji / Upah Pokok',
                        description: 'Upah pokok sesuai kebijakan staf',
                        amount: formatIDR(selectedRun.baseSalary)
                      },
                      {
                        component: '2. Tunjangan Makan & Transport',
                        description: `Kehadiran ${selectedRun.totalShiftsWorked} hari kerja`,
                        amount: formatIDR(selectedRun.allowances)
                      },
                      {
                        component: '3. Upah Lembur (Overtime)',
                        description: 'Jam kerja tambahan terverifikasi',
                        amount: formatIDR(selectedRun.overtimePay)
                      },
                      {
                        component: '4. Potongan Sah & Akuntabel',
                        description: 'Sesuai persetujuan tertulis',
                        amount: `-${formatIDR(selectedRun.legalDeductions)}`
                      },
                      {
                        component: 'TOTAL GAJI BERSIH (TAKE HOME PAY)',
                        description: selectedRun.isApprovedByOwner ? 'LUNAS / DISETUJUI OWNER' : 'MENUNGGU APPROVAL',
                        amount: formatIDR(selectedRun.netSalary)
                      }
                    ]
                  })
                }
                className="flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] rounded-xl bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 font-extrabold text-xs transition cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>Download Slip PDF</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  exportToExcel({
                    filename: `slip-gaji-${selectedRun.employeeName}-${selectedRun.periodEnd}`,
                    title: `SLIP GAJI RESMI KARYAWAN — ${selectedRun.employeeName}`,
                    subtitle: `Periode: ${formatDate(selectedRun.periodStart)} - ${formatDate(
                      selectedRun.periodEnd
                    )}`,
                    tenantName: repo.getCurrentTenant()?.name,
                    outletName: repo.getCurrentOutlet()?.name,
                    generatedBy: currentUser?.name,
                    summaryItems: [
                      { label: 'Nama Karyawan', value: selectedRun.employeeName },
                      { label: 'Gaji Bersih (Net)', value: formatIDR(selectedRun.netSalary) }
                    ],
                    columns: [
                      { header: 'Komponen Slip Gaji', key: 'component', width: 2.2 },
                      { header: 'Keterangan', key: 'description', width: 1.8 },
                      { header: 'Nominal (IDR)', key: 'amount', width: 1.3, align: 'right', isCurrency: true }
                    ],
                    rows: [
                      {
                        component: 'Gaji / Upah Pokok',
                        description: `${selectedRun.totalShiftsWorked} Shift hadir`,
                        amount: formatIDR(selectedRun.baseSalary)
                      },
                      {
                        component: 'Tunjangan Makan & Transport',
                        description: 'Tunjangan operasional harian',
                        amount: formatIDR(selectedRun.allowances)
                      },
                      {
                        component: 'Lembur (Overtime)',
                        description: 'Upah lembur',
                        amount: formatIDR(selectedRun.overtimePay)
                      },
                      {
                        component: 'Potongan Sah',
                        description: 'Potongan terverifikasi',
                        amount: `-${formatIDR(selectedRun.legalDeductions)}`
                      },
                      {
                        component: 'TOTAL GAJI BERSIH (NET)',
                        description: selectedRun.isApprovedByOwner ? 'Disetujui Owner' : 'Draft',
                        amount: formatIDR(selectedRun.netSalary)
                      }
                    ]
                  })
                }
                className="flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold text-xs transition cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Download Excel</span>
              </button>
            </div>

            <Button
              variant="primary"
              onClick={() => setSelectedRun(null)}
              className="w-full min-h-[44px]"
            >
              Tutup Slip Gaji
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
};
