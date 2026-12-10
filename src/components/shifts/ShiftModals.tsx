import React, { useState, useEffect } from 'react';
import { repo } from '../../services/store';
import type { CashShift, ShiftSchedule } from '../../types';
import { formatIDR, formatDateTime } from '../../utils/formatters';
import { Button, Input, Modal, Badge } from '../common';
import {
  Clock,
  AlertTriangle,
  CheckCircle,
  DollarSign,
  Calendar,
  Bell,
  ShieldCheck,
  Sliders,
  UserCheck
} from 'lucide-react';

// Helper to calculate shift duration from HH:mm strings
function calculateShiftDuration(start: string, end: string): string {
  if (!start || !end) return '-';
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if (
    sh === undefined ||
    sm === undefined ||
    eh === undefined ||
    em === undefined ||
    isNaN(sh) ||
    isNaN(sm) ||
    isNaN(eh) ||
    isNaN(em)
  ) {
    return '-';
  }

  let startMins = sh * 60 + sm;
  let endMins = eh * 60 + em;
  if (endMins <= startMins) {
    endMins += 24 * 60; // overnight shift
  }
  const diffMins = endMins - startMins;
  const hours = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  if (mins === 0) return `${hours} Jam`;
  return `${hours} Jam ${mins} Menit`;
}

// Helper to parse manual numeric string cleanly without leading-zero glitches
function parseManualNumber(raw: string): number {
  const cleaned = raw.replace(/[^0-9]/g, '');
  if (!cleaned) return 0;
  return parseInt(cleaned, 10);
}

interface OpenShiftModalProps {
  onClose: () => void;
  onSuccess: () => void;
  initialScheduledItem?: ShiftSchedule;
}

export const OpenShiftModal: React.FC<OpenShiftModalProps> = ({
  onClose,
  onSuccess,
  initialScheduledItem
}) => {
  const currentUser = repo.getCurrentUser();
  const employees = repo.getUsers().filter((u) => u.isActive && (u.role === 'KARYAWAN' || u.role === 'ADMIN'));

  const isOwnerOrAdmin = currentUser?.role === 'OWNER' || currentUser?.role === 'ADMIN';
  const isOwner = currentUser?.role === 'OWNER';

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    initialScheduledItem?.employeeId || (isOwnerOrAdmin ? (employees[0]?.id || currentUser?.id || '') : currentUser?.id || '')
  );

  const selectedEmployee = employees.find((e) => e.id === selectedEmployeeId) || currentUser;

  const getEmployeeDefaultWage = (empId: string) => {
    const policies = repo.getSalaryPolicies();
    const p = policies.find((item) => item.employeeId === empId) || {
      baseSalary: 80000,
      type: 'PER_SHIFT' as const,
      dailyMealAllowance: 25000,
      transportAllowance: 15000,
      overtimeHourlyRate: 20000
    };
    return p.type === 'PER_SHIFT'
      ? p.baseSalary + p.dailyMealAllowance + p.transportAllowance
      : Math.round(p.baseSalary / 25) + p.dailyMealAllowance + p.transportAllowance;
  };

  const initialWage =
    initialScheduledItem?.shiftWage !== undefined
      ? initialScheduledItem.shiftWage + (initialScheduledItem.mealAllowance || 0) + (initialScheduledItem.transportAllowance || 0)
      : getEmployeeDefaultWage(selectedEmployeeId);

  const [assignedWageStr, setAssignedWageStr] = useState<string>(String(initialWage));
  const [openingCashStr, setOpeningCashStr] = useState<string>('200000');
  const [operationalPinStr, setOperationalPinStr] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Sync wage ONLY when selected employee ID changes
  useEffect(() => {
    if (initialScheduledItem) return;
    const wage = getEmployeeDefaultWage(selectedEmployeeId);
    setAssignedWageStr(String(wage));
  }, [selectedEmployeeId, initialScheduledItem]);

  const assignedWage = parseManualNumber(assignedWageStr);
  const openingCash = parseManualNumber(openingCashStr);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const cleanPin = operationalPinStr.trim();
      if (cleanPin && typeof navigator !== 'undefined' && navigator.onLine !== false) {
        const pinRes = await repo.provisionOfflinePin(cleanPin);
        if (!pinRes.success) {
          setError(pinRes.message);
          setIsSubmitting(false);
          return;
        }
      }
      repo.openShift(
        openingCash,
        selectedEmployee?.id,
        selectedEmployee?.name,
        assignedWage,
        initialScheduledItem?.id
      );
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Gagal membuka shift kasir');
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Buka Shift Kasir & Laci Kas"
      subtitle={
        isOwnerOrAdmin
          ? 'Tentukan kasir yang bertugas, kas modal awal laci, dan upah sesi shift'
          : 'Mulai sesi transaksi kasir dengan memasukkan kas modal awal (cash float)'
      }
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger-ink/25 text-danger-ink text-xs flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {isOwnerOrAdmin && (
          <div className="p-4 rounded-2xl bg-canvas border border-line/90 space-y-3">
            <div>
              <label className="block text-xs font-bold text-ink mb-1.5">
                Kasir yang Bertugas di Laci Kas
              </label>
              <select
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                className="w-full bg-surface text-ink text-xs sm:text-sm font-bold rounded-xl border border-line min-h-[42px] px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-accent"
                required
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.role}) — {emp.phone || emp.email}
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-2.5 border-t border-line/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold text-muted block">Total Upah Sesi Shift Ini</span>
                <span className="text-sm font-black text-ok-ink tabular-nums">
                  {formatIDR(assignedWage)} <span className="text-[11px] text-muted font-normal">/ shift</span>
                </span>
              </div>
              <div className="w-full sm:w-48">
                <Input
                  label={isOwner ? 'Sesuaikan Upah (Rp)' : 'Upah Sesuai Kebijakan (Rp)'}
                  type="text"
                  inputMode="numeric"
                  value={assignedWageStr}
                  disabled={!isOwner}
                  onChange={(e) => setAssignedWageStr(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  className="font-bold text-xs tabular-nums bg-surface"
                  required
                />
              </div>
            </div>
          </div>
        )}

        <div>
          <Input
            label="Modal Awal Laci Kasir (Rp)"
            type="text"
            inputMode="numeric"
            value={openingCashStr}
            onChange={(e) => setOpeningCashStr(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="200000"
            helperText={`Nominal aktif: ${formatIDR(openingCash)}`}
            className="font-black text-base tabular-nums"
            required
            autoFocus
          />

          <div className="mt-2.5">
            <span className="block text-[11px] font-bold text-muted mb-1.5">Pilihan Cepat Modal Laci:</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[100000, 200000, 300000, 500000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setOpeningCashStr(String(amt))}
                  className={`px-3 py-2 text-xs font-bold rounded-xl border transition cursor-pointer min-h-[40px] tabular-nums flex items-center justify-center whitespace-nowrap ${
                    openingCash === amt
                      ? 'bg-panel text-on-panel border-strong'
                      : 'bg-surface text-ink border-line hover:bg-subtle'
                  }`}
                >
                  {formatIDR(amt)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <Input
            label="PIN Operasional Kasir (Opsional — Aktifkan Kunci Layar Offline 12 Jam)"
            type="password"
            inputMode="numeric"
            maxLength={8}
            value={operationalPinStr}
            onChange={(e) => setOperationalPinStr(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="Masukkan 4-8 digit PIN saat online"
            helperText="Disimpan terenkripsi (PBKDF2 + salt perangkat di IndexedDB) selama 12 jam untuk buka kunci layar saat internet terputus."
            className="font-bold text-sm tracking-widest"
          />
        </div>

        <div className="flex gap-2.5 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex-1"
          >
            Batal
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isSubmitting}
            disabled={isSubmitting}
            className="flex-1"
          >
            Buka Shift Sekarang
          </Button>
        </div>
      </form>
    </Modal>
  );
};

interface CloseShiftModalProps {
  shift: CashShift;
  onClose: () => void;
  onSuccess: () => void;
}

export const CloseShiftModal: React.FC<CloseShiftModalProps> = ({ shift, onClose, onSuccess }) => {
  const [actualCashStr, setActualCashStr] = useState<string>(String(shift.expectedCash));
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [nonCashVerified, setNonCashVerified] = useState<boolean>(Boolean(shift.nonCashVerified));
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const currentUser = repo.getCurrentUser();
  const canVerifyNonCash =
    currentUser?.role === 'OWNER' ||
    currentUser?.role === 'ADMIN' ||
    currentUser?.role === 'SUPER_ADMIN';
  const methodBreakdown = repo.getShiftPaymentBreakdown(shift.id);
  const actualCash = parseManualNumber(actualCashStr);
  const variance = actualCash - shift.expectedCash;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      repo.closeShift(actualCash, closingNotes, {
        nonCashVerified: canVerifyNonCash ? nonCashVerified : false
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Gagal menutup shift');
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Tutup Shift Kasir & Rekonsiliasi"
      subtitle={`Rekonsiliasi kas register kasir: ${shift.employeeName} (Dilakukan oleh: ${currentUser?.name || 'Admin'})`}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger-ink/25 text-danger-ink text-xs flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-canvas border border-line/80">
            <span className="text-muted block font-medium">Modal Awal</span>
            <span className="font-bold text-sm text-ink tabular-nums mt-0.5 block">
              {formatIDR(shift.openingCash)}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-canvas border border-line/80">
            <span className="text-muted block font-medium">Penjualan Tunai</span>
            <span className="font-bold text-sm text-ok-ink tabular-nums mt-0.5 block">
              +{formatIDR(shift.cashSalesTotal)}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-canvas border border-line/80 col-span-2 sm:col-span-1">
            <span className="text-muted block font-medium">Penjualan Non-Tunai</span>
            <span className="font-bold text-sm text-brand tabular-nums mt-0.5 block">
              {formatIDR(shift.nonCashSalesTotal)}
            </span>
          </div>
        </div>

        {/* Per-Method Sales Recap (CASH, QRIS, TRANSFER, CARD) */}
        <div className="p-3.5 rounded-2xl bg-canvas border border-line/80 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-brand">
              Rekap Penjualan per Metode Pembayaran
            </span>
            <span className="text-[11px] font-bold text-muted">
              {shift.totalOrdersCount} Transaksi
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-surface border border-line/70">
              <span className="text-[10px] text-muted font-semibold block">Tunai (CASH)</span>
              <span className="font-black text-ink tabular-nums mt-0.5 block">
                {formatIDR(methodBreakdown.CASH)}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-surface border border-line/70">
              <span className="text-[10px] text-muted font-semibold block">QRIS Outlet</span>
              <span className="font-black text-ink tabular-nums mt-0.5 block">
                {formatIDR(methodBreakdown.QRIS)}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-surface border border-line/70">
              <span className="text-[10px] text-muted font-semibold block">Transfer Bank</span>
              <span className="font-black text-ink tabular-nums mt-0.5 block">
                {formatIDR(methodBreakdown.TRANSFER)}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-surface border border-line/70">
              <span className="text-[10px] text-muted font-semibold block">Kartu EDC</span>
              <span className="font-black text-ink tabular-nums mt-0.5 block">
                {formatIDR(methodBreakdown.CARD)}
              </span>
            </div>
          </div>

          {canVerifyNonCash && (
            <label className="flex items-start gap-2.5 pt-2 border-t border-line/70 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={nonCashVerified}
                onChange={(e) => setNonCashVerified(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-line text-ok-ink focus:ring-accent"
              />
              <span className="text-[11px] text-ink font-semibold leading-snug">
                Konfirmasi Owner/Admin: Mutasi non-tunai (QRIS, Transfer Bank, &amp; Settlement EDC) sebesar{' '}
                <strong className="text-ink">{formatIDR(shift.nonCashSalesTotal)}</strong> telah sesuai dengan rekening outlet.
              </span>
            </label>
          )}
        </div>

        {shift.assignedWage ? (
          <div className="p-3 rounded-xl bg-ok/10 border border-ok-ink/20 flex items-center justify-between text-xs">
            <span className="font-bold text-ok-ink">Upah Shift Kasir Sesi Ini:</span>
            <span className="font-black text-sm text-ok-ink tabular-nums">
              {formatIDR(shift.assignedWage)}
            </span>
          </div>
        ) : null}

        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200/80 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-amber-900 block">Ekspektasi Uang Fisik di Laci:</span>
            <span className="text-[11px] text-amber-700">Modal Awal + Total Penjualan Tunai</span>
          </div>
          <span className="text-lg font-black text-amber-950 tabular-nums">
            {formatIDR(shift.expectedCash)}
          </span>
        </div>

        <div>
          <Input
            label="Uang Fisik Kas Aktual di Laci (Rp)"
            type="text"
            inputMode="numeric"
            value={actualCashStr}
            onChange={(e) => setActualCashStr(e.target.value.replace(/[^0-9]/g, ''))}
            className="font-black text-base tabular-nums"
            required
            autoFocus
          />

          <div
            className={`mt-2 p-3 rounded-xl border text-xs font-bold flex items-center justify-between ${
              variance === 0
                ? 'bg-ok/10 border-ok-ink/20 text-ok-ink'
                : variance < 0
                ? 'bg-danger/10 border-danger-ink/20 text-danger-ink'
                : 'bg-blue-50 border-blue-200 text-blue-800'
            }`}
          >
            <span>Selisih Kas (Variance):</span>
            <span className="font-black tabular-nums text-sm">
              {variance === 0
                ? 'Pas / Seimbang (Rp 0)'
                : variance < 0
                ? `Kurang ${formatIDR(Math.abs(variance))}`
                : `Lebih +${formatIDR(variance)}`}
            </span>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-ink mb-1.5">
            Catatan Rekonsiliasi & Kronologi Penutupan
          </label>
          <textarea
            value={closingNotes}
            onChange={(e) => setClosingNotes(e.target.value)}
            rows={2}
            placeholder="Tuliskan catatan rekonsiliasi, alasan jika terdapat selisih uang kas fisik, atau serah terima laci..."
            className="w-full bg-canvas text-ink text-xs font-medium rounded-xl border border-line/90 p-3 placeholder:text-muted focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>

        <div className="flex gap-2.5 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex-1"
          >
            Batal
          </Button>
          <Button
            type="submit"
            variant="danger"
            isLoading={isSubmitting}
            disabled={isSubmitting}
            className="flex-1"
          >
            Tutup & Rekonsiliasi Kas
          </Button>
        </div>
      </form>
    </Modal>
  );
};

// Create Shift Schedule Modal (Owner / Admin schedules cashier shift with fully customizable hours)
interface CreateShiftScheduleModalProps {
  onClose: () => void;
  onSuccess: () => void;
}

const SHIFT_PRESETS = [
  { id: 'PAGI', label: 'Shift Pagi', start: '07:00', end: '15:00' },
  { id: 'SIANG', label: 'Shift Siang', start: '11:00', end: '19:00' },
  { id: 'SORE', label: 'Shift Sore / Closing', start: '15:00', end: '23:00' },
  { id: 'FULL', label: 'Full Day', start: '08:00', end: '20:00' },
  { id: 'CUSTOM', label: 'Jam Bebas', start: '', end: '' }
];

export const CreateShiftScheduleModal: React.FC<CreateShiftScheduleModalProps> = ({
  onClose,
  onSuccess
}) => {
  const currentUser = repo.getCurrentUser();
  const currentOutlet = repo.getCurrentOutlet();
  const isOwner = currentUser?.role === 'OWNER';
  const employees = repo.getUsers().filter((u) => u.isActive && (u.role === 'KARYAWAN' || u.role === 'ADMIN'));

  const [employeeId, setEmployeeId] = useState<string>(employees[0]?.id || '');
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0] || '');
  const [shiftPreset, setShiftPreset] = useState<string>('PAGI');
  const [shiftLabel, setShiftLabel] = useState<string>('Shift Pagi');
  const [startTime, setStartTime] = useState<string>('07:00');
  const [endTime, setEndTime] = useState<string>('15:00');

  const getEmployeePolicyValues = (empId: string) => {
    const policies = repo.getSalaryPolicies();
    const p = policies.find((item) => item.employeeId === empId) || {
      baseSalary: 80000,
      type: 'PER_SHIFT' as const,
      dailyMealAllowance: 25000,
      transportAllowance: 15000,
      overtimeHourlyRate: 20000
    };
    const base = p.type === 'PER_SHIFT' ? p.baseSalary : Math.round(p.baseSalary / 25);
    return {
      shiftWage: base,
      mealAllowance: p.dailyMealAllowance,
      transportAllowance: p.transportAllowance
    };
  };

  const initialValues = getEmployeePolicyValues(employeeId);
  const [shiftWageStr, setShiftWageStr] = useState<string>(String(initialValues.shiftWage));
  const [mealAllowanceStr, setMealAllowanceStr] = useState<string>(String(initialValues.mealAllowance));
  const [transportAllowanceStr, setTransportAllowanceStr] = useState<string>(String(initialValues.transportAllowance));
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Sync policy ONLY when employeeId changes
  useEffect(() => {
    if (!employeeId) return;
    const vals = getEmployeePolicyValues(employeeId);
    setShiftWageStr(String(vals.shiftWage));
    setMealAllowanceStr(String(vals.mealAllowance));
    setTransportAllowanceStr(String(vals.transportAllowance));
  }, [employeeId]);

  const handleSelectPreset = (presetId: string) => {
    setShiftPreset(presetId);
    const found = SHIFT_PRESETS.find((p) => p.id === presetId);
    if (found && presetId !== 'CUSTOM') {
      setShiftLabel(found.label);
      setStartTime(found.start);
      setEndTime(found.end);
    } else if (presetId === 'CUSTOM' && !shiftLabel) {
      setShiftLabel('Shift Operasional');
    }
  };

  const handleStartTimeChange = (newStart: string) => {
    setStartTime(newStart);
    const matchingPreset = SHIFT_PRESETS.find((p) => p.id !== 'CUSTOM' && p.start === newStart && p.end === endTime);
    setShiftPreset(matchingPreset ? matchingPreset.id : 'CUSTOM');
  };

  const handleEndTimeChange = (newEnd: string) => {
    setEndTime(newEnd);
    const matchingPreset = SHIFT_PRESETS.find((p) => p.id !== 'CUSTOM' && p.start === startTime && p.end === newEnd);
    setShiftPreset(matchingPreset ? matchingPreset.id : 'CUSTOM');
  };

  const shiftWage = parseManualNumber(shiftWageStr);
  const mealAllowance = parseManualNumber(mealAllowanceStr);
  const transportAllowance = parseManualNumber(transportAllowanceStr);
  const totalEstimatedWage = shiftWage + mealAllowance + transportAllowance;
  const durationText = calculateShiftDuration(startTime, endTime);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!currentOutlet) {
      setError('Outlet aktif tidak ditemukan.');
      return;
    }
    if (!employeeId) {
      setError('Silakan pilih staf kasir terlebih dahulu.');
      return;
    }
    if (!startTime || !endTime) {
      setError('Jam mulai dan jam selesai shift wajib diisi.');
      return;
    }

    const cleanLabel = shiftLabel.trim() || 'Shift Kasir';
    const formattedShiftName = `${cleanLabel} (${startTime} - ${endTime})`;

    setError(null);
    setIsSubmitting(true);
    try {
      repo.createShiftSchedule({
        outletId: currentOutlet.id,
        employeeId,
        date,
        shiftName: formattedShiftName,
        startTime,
        endTime,
        shiftWage,
        mealAllowance,
        transportAllowance,
        notes
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Gagal menjadwalkan shift.');
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Jadwalkan Shift Kasir Baru"
      subtitle="Atur penugasan kasir, sesuaikan jam kerja secara bebas, dan tetapkan rincian kompensasi shift"
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger-ink/25 text-danger-ink text-xs flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Section 1: Kasir & Tanggal */}
        <div className="p-4 rounded-2xl bg-canvas border border-line/80 space-y-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-ink flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-brand" />
              1. Staf Kasir & Tanggal Penugasan
            </span>
            <span className="text-[11px] text-muted font-medium">
              Outlet: <strong className="text-ink">{currentOutlet?.name || '-'}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <label className="block text-xs font-bold text-ink mb-1.5">
                Pilih Kasir yang Ditugaskan <span className="text-danger-ink">*</span>
              </label>
              <select
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="w-full bg-surface text-ink text-xs sm:text-sm font-bold rounded-xl border border-line/90 min-h-[42px] sm:min-h-[44px] px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-accent"
                required
              >
                {employees.length === 0 ? (
                  <option value="">Belum ada staf terdaftar</option>
                ) : (
                  employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.role})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="sm:col-span-5">
              <Input
                label="Tanggal Shift"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="bg-surface font-semibold tabular-nums"
                required
              />
            </div>
          </div>
        </div>

        {/* Section 2: Pengaturan Jam & Nama Shift (Bebas Disesuaikan) */}
        <div className="p-4 rounded-2xl bg-surface border border-line/90 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-ink flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-accent-ink" />
              2. Pengaturan Waktu & Jam Shift (Bebas Disesuaikan)
            </span>
            <span className="text-xs font-bold text-brand tabular-nums">
              Durasi: <strong className="text-ink">{durationText}</strong>
            </span>
          </div>

          {/* Preset Cepat */}
          <div>
            <span className="block text-[11px] font-semibold text-muted mb-1.5">
              Template Cepat (Atau Ubah Langsung Jam di Bawah):
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {SHIFT_PRESETS.map((preset) => {
                const isActive = shiftPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                      isActive
                        ? 'bg-panel text-on-panel border-strong'
                        : 'bg-canvas text-ink border-line hover:bg-subtle'
                    }`}
                  >
                    <div className="text-[11px] font-extrabold leading-tight truncate">
                      {preset.label}
                    </div>
                    <div className={`text-[10px] mt-0.5 tabular-nums ${isActive ? 'text-accent-ink' : 'text-muted'}`}>
                      {preset.start && preset.end ? `${preset.start} - ${preset.end}` : 'Atur Sendiri'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Input Nama Shift & Jam Mulai - Jam Selesai (Selalu Terbuka) */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
            <div className="sm:col-span-6">
              <Input
                label="Nama / Kategori Shift"
                type="text"
                value={shiftLabel}
                onChange={(e) => setShiftLabel(e.target.value)}
                placeholder="Contoh: Shift Pagi / Opening"
                required
              />
            </div>

            <div className="sm:col-span-3">
              <Input
                label="Jam Mulai"
                type="time"
                value={startTime}
                onChange={(e) => handleStartTimeChange(e.target.value)}
                className="font-mono font-bold tabular-nums"
                required
              />
            </div>

            <div className="sm:col-span-3">
              <Input
                label="Jam Selesai"
                type="time"
                value={endTime}
                onChange={(e) => handleEndTimeChange(e.target.value)}
                className="font-mono font-bold tabular-nums"
                required
              />
            </div>
          </div>

          <div className="text-[11px] text-muted flex items-center justify-between pt-1 border-t border-line">
            <span>Pratinjau Jadwal:</span>
            <span className="font-bold text-ink tabular-nums">
              {shiftLabel.trim() || 'Shift Kasir'} ({startTime || '--:--'} - {endTime || '--:--'})
            </span>
          </div>
        </div>

        {/* Section 3: Rincian Upah Shift */}
        <div className="p-4 rounded-2xl bg-canvas border border-line/80 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-ink flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-ok-ink" />
              3. Kompensasi & Tunjangan Shift Ini
            </span>
            <span className="text-[11px] font-semibold text-muted">
              {isOwner ? 'Dapat disesuaikan langsung oleh Owner' : 'Mengikuti kebijakan tarif Owner'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Upah Pokok Shift (Rp)"
              type="text"
              inputMode="numeric"
              value={shiftWageStr}
              disabled={!isOwner}
              onChange={(e) => setShiftWageStr(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
              helperText={formatIDR(shiftWage)}
              className="bg-surface font-bold text-xs tabular-nums"
              required
            />

            <Input
              label="Uang Makan (Rp)"
              type="text"
              inputMode="numeric"
              value={mealAllowanceStr}
              disabled={!isOwner}
              onChange={(e) => setMealAllowanceStr(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
              helperText={formatIDR(mealAllowance)}
              className="bg-surface font-bold text-xs tabular-nums"
              required
            />

            <Input
              label="Uang Transport (Rp)"
              type="text"
              inputMode="numeric"
              value={transportAllowanceStr}
              disabled={!isOwner}
              onChange={(e) => setTransportAllowanceStr(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
              helperText={formatIDR(transportAllowance)}
              className="bg-surface font-bold text-xs tabular-nums"
              required
            />
          </div>

          <div className="p-3 rounded-xl bg-surface border border-line/80 flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-ink block">Total Estimasi Upah Shift</span>
              <span className="text-[11px] text-muted">Upah Pokok + Uang Makan + Uang Transport</span>
            </div>
            <span className="text-base sm:text-lg font-black text-ok-ink tabular-nums">
              {formatIDR(totalEstimatedWage)}
            </span>
          </div>
        </div>

        {/* Section 4: Catatan */}
        <div>
          <Input
            label="Catatan / Instruksi Operasional untuk Kasir (Opsional)"
            type="text"
            placeholder="Contoh: Persiapkan kalibrasi mesin espresso dan stok susu sebelum jam buka..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex-1 min-h-[44px]"
          >
            Batal
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isSubmitting}
            disabled={isSubmitting}
            className="flex-1 min-h-[44px]"
          >
            Simpan Jadwal & Kirim Notifikasi
          </Button>
        </div>
      </form>
    </Modal>
  );
};

// Edit Salary Policy Modal (Exclusively adjustable by OWNER)
interface EditSalaryPolicyModalProps {
  onClose: () => void;
  onSuccess: () => void;
  targetEmployeeId?: string;
}

export const EditSalaryPolicyModal: React.FC<EditSalaryPolicyModalProps> = ({
  onClose,
  onSuccess,
  targetEmployeeId
}) => {
  const currentUser = repo.getCurrentUser();
  const isOwner = currentUser?.role === 'OWNER';
  const employees = repo.getUsers().filter((u) => u.isActive && (u.role === 'KARYAWAN' || u.role === 'ADMIN'));

  const [employeeId, setEmployeeId] = useState<string>(targetEmployeeId || employees[0]?.id || '');

  const loadPolicyForEmployee = (empId: string) => {
    const policies = repo.getSalaryPolicies();
    const found = policies.find((p) => p.employeeId === empId);
    if (found) {
      return {
        type: found.type || ('PER_SHIFT' as const),
        baseSalary: String(found.baseSalary ?? 80000),
        dailyMealAllowance: String(found.dailyMealAllowance ?? 25000),
        transportAllowance: String(found.transportAllowance ?? 15000),
        overtimeHourlyRate: String(found.overtimeHourlyRate ?? 20000)
      };
    }
    const emp = employees.find((e) => e.id === empId);
    return {
      type: 'MONTHLY' as const,
      baseSalary: String(emp?.role === 'ADMIN' ? 3500000 : 2500000),
      dailyMealAllowance: '25000',
      transportAllowance: '15000',
      overtimeHourlyRate: '20000'
    };
  };

  const initialPolicy = loadPolicyForEmployee(employeeId);

  const [type, setType] = useState<'PER_SHIFT' | 'MONTHLY' | 'HOURLY'>(initialPolicy.type);
  const [baseSalaryStr, setBaseSalaryStr] = useState<string>(initialPolicy.baseSalary);
  const [dailyMealAllowanceStr, setDailyMealAllowanceStr] = useState<string>(initialPolicy.dailyMealAllowance);
  const [transportAllowanceStr, setTransportAllowanceStr] = useState<string>(initialPolicy.transportAllowance);
  const [overtimeHourlyRateStr, setOvertimeHourlyRateStr] = useState<string>(initialPolicy.overtimeHourlyRate);

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Sync state ONLY when employeeId changes (never on keystroke re-renders)
  useEffect(() => {
    if (!employeeId) return;
    const loaded = loadPolicyForEmployee(employeeId);
    setType(loaded.type);
    setBaseSalaryStr(loaded.baseSalary);
    setDailyMealAllowanceStr(loaded.dailyMealAllowance);
    setTransportAllowanceStr(loaded.transportAllowance);
    setOvertimeHourlyRateStr(loaded.overtimeHourlyRate);
  }, [employeeId]);

  const baseSalary = parseManualNumber(baseSalaryStr);
  const dailyMealAllowance = parseManualNumber(dailyMealAllowanceStr);
  const transportAllowance = parseManualNumber(transportAllowanceStr);
  const overtimeHourlyRate = parseManualNumber(overtimeHourlyRateStr);

  const simulatedShiftBase =
    type === 'PER_SHIFT'
      ? baseSalary
      : type === 'HOURLY'
      ? baseSalary * 8
      : Math.round(baseSalary / 25);

  const simulatedSingleShiftTotal = simulatedShiftBase + dailyMealAllowance + transportAllowance;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!isOwner) {
      setError('Hanya Owner yang memiliki wewenang mengubah tarif gaji, uang makan, transport, dan lembur.');
      return;
    }
    if (!employeeId) {
      setError('Pilih karyawan terlebih dahulu.');
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      repo.updateSalaryPolicy(employeeId, {
        type,
        baseSalary,
        dailyMealAllowance,
        transportAllowance,
        overtimeHourlyRate
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Gagal menyimpan kebijakan tarif gaji.');
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Pengaturan Tarif Gaji & Shift Kasir"
      subtitle="Khusus Owner: Sesuaikan secara manual gaji pokok, uang makan harian, uang transport, dan tarif lembur staf"
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {!isOwner && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5 font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0 text-amber-700" />
            <span>
              Pengaturan nominal gaji pokok, tunjangan, dan tarif lembur dikunci khusus untuk <strong>Owner</strong>.
            </span>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger-ink/25 text-danger-ink text-xs flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Pilih Karyawan */}
        <div className="p-4 rounded-2xl bg-canvas border border-line/80 space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-extrabold text-ink flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-brand" />
              Pilih Staf / Kasir
            </label>
            <span className="text-[11px] font-semibold text-brand">
              Otorisasi: Owner Only
            </span>
          </div>

          <select
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            className="w-full bg-surface text-ink text-xs sm:text-sm font-bold rounded-xl border border-line min-h-[44px] px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-accent"
            required
          >
            {employees.length === 0 ? (
              <option value="">Belum ada staf terdaftar</option>
            ) : (
              employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.role}) — {emp.email}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Skema Penggajian */}
        <div>
          <label className="block text-xs font-bold text-ink mb-2">
            Skema Perhitungan Gaji Pokok
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              { id: 'PER_SHIFT', label: 'Per Shift Kasir', desc: 'Dihitung per sesi shift hadir' },
              { id: 'MONTHLY', label: 'Gaji Bulanan', desc: 'Gaji pokok tetap per bulan' },
              { id: 'HOURLY', label: 'Per Jam Kerja', desc: 'Dikalikan durasi jam kerja' }
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={!isOwner}
                onClick={() => setType(item.id as any)}
                className={`p-3 rounded-xl border text-left transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  type === item.id
                    ? 'bg-panel text-on-panel border-strong'
                    : 'bg-surface text-ink border-line hover:bg-canvas'
                }`}
              >
                <div className="text-xs font-extrabold">{item.label}</div>
                <div className={`text-[11px] mt-0.5 ${type === item.id ? 'text-accent-ink' : 'text-muted'}`}>
                  {item.desc}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Input Manual 4 Komponen Utama */}
        <div className="p-4 rounded-2xl bg-surface border border-line/90 space-y-4">
          <div className="flex items-center justify-between border-b border-line pb-2.5">
            <span className="text-xs font-extrabold text-ink">
              Input Nominal Manual (Rupiah)
            </span>
            <span className="text-[11px] text-muted">
              Ketik nominal bebas sesuai kebijakan Owner
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={
                type === 'PER_SHIFT'
                  ? 'Gaji / Upah Pokok Per Shift (Rp)'
                  : type === 'MONTHLY'
                  ? 'Gaji Pokok Bulanan (Rp)'
                  : 'Tarif Gaji Pokok Per Jam (Rp)'
              }
              type="text"
              inputMode="numeric"
              disabled={!isOwner}
              value={baseSalaryStr}
              onChange={(e) => setBaseSalaryStr(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Contoh: 2500000"
              helperText={`Terbaca: ${formatIDR(baseSalary)}`}
              className="font-black text-sm tabular-nums"
              required
            />

            <Input
              label="Uang Makan Harian / Per Shift (Rp)"
              type="text"
              inputMode="numeric"
              disabled={!isOwner}
              value={dailyMealAllowanceStr}
              onChange={(e) => setDailyMealAllowanceStr(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Contoh: 25000"
              helperText={`Terbaca: ${formatIDR(dailyMealAllowance)} / hari`}
              className="font-bold text-sm tabular-nums"
              required
            />

            <Input
              label="Uang Transport Harian (Rp)"
              type="text"
              inputMode="numeric"
              disabled={!isOwner}
              value={transportAllowanceStr}
              onChange={(e) => setTransportAllowanceStr(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Contoh: 15000"
              helperText={`Terbaca: ${formatIDR(transportAllowance)} / hari`}
              className="font-bold text-sm tabular-nums"
              required
            />

            <Input
              label="Tarif Lembur Per Jam (Rp)"
              type="text"
              inputMode="numeric"
              disabled={!isOwner}
              value={overtimeHourlyRateStr}
              onChange={(e) => setOvertimeHourlyRateStr(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Contoh: 20000"
              helperText={`Terbaca: ${formatIDR(overtimeHourlyRate)} / jam`}
              className="font-bold text-sm tabular-nums"
              required
            />
          </div>
        </div>

        {/* Simulasi Penerimaan */}
        <div className="p-4 rounded-2xl bg-canvas border border-line/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-extrabold text-ink">
              Simulasi Penerimaan 1 Shift Kerja
            </div>
            <div className="text-[11px] text-muted tabular-nums">
              Pokok {formatIDR(simulatedShiftBase)} · Makan {formatIDR(dailyMealAllowance)} · Transport {formatIDR(transportAllowance)} · Lembur {formatIDR(overtimeHourlyRate)}/jam
            </div>
          </div>
          <div className="text-left sm:text-right">
            <span className="text-[10px] font-bold text-muted block">Estimasi Per Shift</span>
            <span className="text-base sm:text-lg font-black text-ok-ink tabular-nums">
              {formatIDR(simulatedSingleShiftTotal)}
            </span>
          </div>
        </div>

        <div className="flex gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex-1 min-h-[44px]"
          >
            Batal
          </Button>
          {isOwner && (
            <Button
              type="submit"
              variant="primary"
              isLoading={isSubmitting}
              disabled={isSubmitting}
              className="flex-1 min-h-[44px]"
            >
              Simpan Pengaturan Tarif
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
};

// Shift Notifications Modal for Cashier
interface ShiftNotificationsModalProps {
  onClose: () => void;
}

export const ShiftNotificationsModal: React.FC<ShiftNotificationsModalProps> = ({ onClose }) => {
  const currentUser = repo.getCurrentUser();
  const notifications = repo.getNotifications(currentUser?.id);

  const handleMarkAllRead = () => {
    repo.markAllNotificationsAsRead(currentUser?.id);
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Pemberitahuan & Jadwal Shift Kasir"
      subtitle={`Daftar notifikasi penugasan kerja dan upah shift resmi akun: ${currentUser?.name}`}
      maxWidth="md"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-line">
          <span className="text-xs font-bold text-muted">
            Total {notifications.length} Notifikasi
          </span>
          {notifications.some((n) => !n.isRead) && (
            <button
              onClick={handleMarkAllRead}
              className="text-xs font-bold text-brand hover:underline cursor-pointer"
            >
              Tandai Semua Terbaca
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="text-center py-8 text-muted">
            <Bell className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p className="text-xs font-medium">Belum ada notifikasi shift baru.</p>
          </div>
        ) : (
          <div className="max-h-[60dvh] overflow-y-auto space-y-2.5 pr-1">
            {notifications.map((notif) => (
              <div
                key={notif.id}
                onClick={() => repo.markNotificationAsRead(notif.id)}
                className={`p-3.5 rounded-2xl border transition cursor-pointer ${
                  notif.isRead
                    ? 'bg-surface border-line'
                    : 'bg-amber-50/70 border-amber-300 shadow-xs'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {!notif.isRead && (
                      <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
                    )}
                    <h4 className="font-extrabold text-xs text-ink">
                      {notif.title}
                    </h4>
                  </div>
                  <span className="text-[10px] text-muted font-mono whitespace-nowrap">
                    {new Date(notif.createdAt).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </span>
                </div>

                <p className="text-xs text-muted mt-1 leading-relaxed">
                  {notif.message}
                </p>

                {notif.shiftWageDetails && (
                  <div className="mt-2.5 p-2 rounded-xl bg-ok/10 border border-ok-ink/20 flex items-center justify-between text-xs">
                    <span className="font-bold text-ok-ink">Total Upah Resmi:</span>
                    <span className="font-black text-ok-ink tabular-nums">
                      {formatIDR(notif.shiftWageDetails.totalWage)}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="pt-2 border-t border-line">
          <Button type="button" variant="outline" onClick={onClose} className="w-full">
            Tutup
          </Button>
        </div>
      </div>
    </Modal>
  );
};

interface AttendanceModalProps {
  onClose: () => void;
}

export const AttendanceModal: React.FC<AttendanceModalProps> = ({ onClose }) => {
  const currentAttendance = repo.getTodayAttendance();
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const handleClockIn = () => {
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      repo.clockIn(notes);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Gagal Clock In');
      setIsSubmitting(false);
    }
  };

  const handleClockOut = () => {
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      repo.clockOut();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Gagal Clock Out');
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Catat Kehadiran Absensi Staf"
      subtitle="Catat waktu masuk (Clock In) dan waktu pulang (Clock Out) operasional barista"
      maxWidth="sm"
    >
      <div className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger-ink/25 text-danger-ink text-xs flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="p-4 rounded-2xl bg-canvas border border-line/80 text-center space-y-1.5">
          <span className="text-xs text-muted font-medium block">Status Absensi Hari Ini:</span>
          {!currentAttendance ? (
            <div className="text-sm font-bold text-ink">Belum Clock In</div>
          ) : !currentAttendance.clockOut ? (
            <div className="text-sm font-bold text-ok-ink flex items-center justify-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-ok animate-ping" />
              <span>Clock In: {formatDateTime(currentAttendance.clockIn)}</span>
            </div>
          ) : (
            <div className="text-sm font-bold text-ink">
              Selesai Bekerja: <span className="text-ok-ink">{currentAttendance.totalHoursWorked || 0} Jam</span>
            </div>
          )}
        </div>

        {!currentAttendance && (
          <Input
            label="Catatan Shift / Jadwal (Opsional)"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Contoh: Shift Pagi Barista / Shift Siang Closing..."
          />
        )}

        <div className="pt-2">
          {!currentAttendance ? (
            <Button
              type="button"
              variant="success"
              size="lg"
              onClick={handleClockIn}
              isLoading={isSubmitting}
              disabled={isSubmitting}
              className="w-full"
              leftIcon={<CheckCircle className="w-4 h-4" />}
            >
              Clock In Sekarang
            </Button>
          ) : !currentAttendance.clockOut ? (
            <Button
              type="button"
              variant="danger"
              size="lg"
              onClick={handleClockOut}
              isLoading={isSubmitting}
              disabled={isSubmitting}
              className="w-full"
              leftIcon={<Clock className="w-4 h-4" />}
            >
              Clock Out (Selesai Hari Kerja)
            </Button>
          ) : (
            <div className="text-center text-xs text-brand p-2.5 rounded-xl bg-subtle font-medium border border-line/60">
              Absensi hari ini telah tuntas dicatat.
            </div>
          )}
        </div>

        <div className="pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="w-full"
          >
            Tutup
          </Button>
        </div>
      </div>
    </Modal>
  );
};
