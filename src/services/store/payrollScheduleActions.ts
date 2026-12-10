import type { PayrollRun, SalaryPolicy, ShiftNotification, ShiftSchedule } from '../../types';
import { calculateLineTotalRupiah, roundRupiah } from '../../shared/money';
import { STORAGE_KEYS, writeStorage } from './storage';
import type { StoreContext } from './types';

export function getSalaryPolicies(ctx: StoreContext): SalaryPolicy[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.salaryPolicies.filter((s) => s.tenantId === user.tenantId);
}

export function updateSalaryPolicy(
  ctx: StoreContext,
  employeeId: string,
  updates: Partial<SalaryPolicy>
): SalaryPolicy {
  const user = ctx.getCurrentUser();
  if (!user || user.role !== 'OWNER') {
    throw new Error(
      'Hanya Owner yang berwenang menyesuaikan tarif gaji pokok, uang makan, uang transport, dan tarif lembur.'
    );
  }

  let targetPolicy: SalaryPolicy;
  const index = ctx.state.salaryPolicies.findIndex(
    (s) => s.employeeId === employeeId && s.tenantId === user.tenantId
  );
  const existing = index >= 0 ? ctx.state.salaryPolicies[index] : undefined;
  if (existing) {
    targetPolicy = {
      ...existing,
      ...updates,
      baseSalary:
        updates.baseSalary !== undefined ? roundRupiah(updates.baseSalary) : existing.baseSalary,
      dailyMealAllowance:
        updates.dailyMealAllowance !== undefined
          ? roundRupiah(updates.dailyMealAllowance)
          : existing.dailyMealAllowance,
      transportAllowance:
        updates.transportAllowance !== undefined
          ? roundRupiah(updates.transportAllowance)
          : existing.transportAllowance,
      overtimeHourlyRate:
        updates.overtimeHourlyRate !== undefined
          ? roundRupiah(updates.overtimeHourlyRate)
          : existing.overtimeHourlyRate
    };
    ctx.state.salaryPolicies[index] = targetPolicy;
  } else {
    targetPolicy = {
      id: 'sal_' + Math.random().toString(36).substring(2, 9),
      tenantId: user.tenantId,
      employeeId,
      baseSalary: updates.baseSalary !== undefined ? roundRupiah(updates.baseSalary) : 2500000,
      type: updates.type || 'MONTHLY',
      dailyMealAllowance:
        updates.dailyMealAllowance !== undefined ? roundRupiah(updates.dailyMealAllowance) : 25000,
      transportAllowance:
        updates.transportAllowance !== undefined ? roundRupiah(updates.transportAllowance) : 15000,
      overtimeHourlyRate:
        updates.overtimeHourlyRate !== undefined ? roundRupiah(updates.overtimeHourlyRate) : 20000
    };
    ctx.state.salaryPolicies.push(targetPolicy);
  }
  writeStorage(STORAGE_KEYS.SALARY_POLICIES, ctx.state.salaryPolicies);

  ctx.enqueueOutboxItem({
    id: 'obx_sal_' + targetPolicy.id,
    tenantId: user.tenantId,
    type: 'SALARY_POLICY',
    payload: {
      ...targetPolicy,
      idempotencyKey:
        'idem_sal_' +
        targetPolicy.id +
        '_' +
        targetPolicy.baseSalary +
        '_' +
        targetPolicy.dailyMealAllowance +
        '_' +
        targetPolicy.transportAllowance
    },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  const emp = ctx.state.users.find((u) => u.id === employeeId);
  ctx.logAudit(
    user.tenantId,
    'UPDATE_SALARY_POLICY',
    'PAYROLL',
    user.name,
    `Owner memperbarui tarif gaji untuk ${emp?.name || employeeId}: Pokok Rp ${(updates.baseSalary ?? 0).toLocaleString('id-ID')}, Makan Rp ${(updates.dailyMealAllowance ?? 0).toLocaleString('id-ID')}, Transport Rp ${(updates.transportAllowance ?? 0).toLocaleString('id-ID')}, Lembur Rp ${(updates.overtimeHourlyRate ?? 0).toLocaleString('id-ID')}/jam.`
  );
  ctx.notify();
  return targetPolicy;
}

export function getShiftSchedules(
  ctx: StoreContext,
  outletId?: string,
  date?: string
): ShiftSchedule[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  const outlet = outletId ? { id: outletId } : ctx.getCurrentOutlet();
  return ctx.state.shiftSchedules.filter((s) => {
    if (s.tenantId !== user.tenantId) return false;
    if (outlet && s.outletId !== outlet.id) return false;
    if (date && s.date !== date) return false;
    return true;
  });
}

export function getMyShiftSchedules(ctx: StoreContext, employeeId?: string): ShiftSchedule[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  const targetId = employeeId || user.id;
  return ctx.state.shiftSchedules.filter(
    (s) => s.tenantId === user.tenantId && s.employeeId === targetId
  );
}

export function createShiftSchedule(
  ctx: StoreContext,
  params: {
    outletId: string;
    employeeId: string;
    date: string;
    shiftName: string;
    startTime: string;
    endTime: string;
    shiftWage?: number;
    mealAllowance?: number;
    transportAllowance?: number;
    notes?: string;
  }
): ShiftSchedule {
  const user = ctx.getCurrentUser();
  if (!user || (user.role !== 'OWNER' && user.role !== 'ADMIN')) {
    throw new Error('Hanya Owner dan Admin yang dapat membuat jadwal shift.');
  }

  const employee = ctx.state.users.find(
    (u) => u.id === params.employeeId && u.tenantId === user.tenantId
  );
  if (!employee) throw new Error('Karyawan tidak ditemukan.');

  const outlet = ctx.state.outlets.find(
    (o) => o.id === params.outletId && o.tenantId === user.tenantId
  );
  const outletName = outlet ? outlet.name : 'Outlet';

  const policy = ctx.state.salaryPolicies.find(
    (p) => p.employeeId === params.employeeId && p.tenantId === user.tenantId
  ) || {
    baseSalary: 80000,
    type: 'PER_SHIFT' as const,
    dailyMealAllowance: 25000,
    transportAllowance: 15000,
    overtimeHourlyRate: 20000
  };

  const wage =
    params.shiftWage !== undefined
      ? roundRupiah(params.shiftWage)
      : policy.type === 'PER_SHIFT'
      ? roundRupiah(policy.baseSalary)
      : roundRupiah(policy.baseSalary / 25);
  const meal =
    params.mealAllowance !== undefined
      ? roundRupiah(params.mealAllowance)
      : roundRupiah(policy.dailyMealAllowance);
  const transport =
    params.transportAllowance !== undefined
      ? roundRupiah(params.transportAllowance)
      : roundRupiah(policy.transportAllowance);
  const totalWage = wage + meal + transport;

  const newSchedule: ShiftSchedule = {
    id: 'sch_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: params.outletId,
    outletName,
    employeeId: employee.id,
    employeeName: employee.name,
    date: params.date,
    shiftName: params.shiftName,
    startTime: params.startTime,
    endTime: params.endTime,
    shiftWage: wage,
    mealAllowance: meal,
    transportAllowance: transport,
    totalEstimatedWage: totalWage,
    status: 'SCHEDULED',
    createdByRole: user.role,
    createdByName: user.name,
    createdAt: new Date().toISOString(),
    notes: params.notes || ''
  };

  ctx.state.shiftSchedules.unshift(newSchedule);
  writeStorage(STORAGE_KEYS.SHIFT_SCHEDULES, ctx.state.shiftSchedules);

  ctx.enqueueOutboxItem({
    id: 'obx_sch_new_' + newSchedule.id,
    tenantId: user.tenantId,
    type: 'SHIFT_SCHEDULE',
    payload: {
      ...newSchedule,
      action: 'UPSERT',
      idempotencyKey: 'idem_sch_new_' + newSchedule.id
    },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  const notifId = 'notif_sch_' + newSchedule.id;
  const notif: ShiftNotification = {
    id: notifId,
    tenantId: user.tenantId,
    recipientEmployeeId: employee.id,
    title: `Jadwal Shift Baru: ${params.shiftName}`,
    message: `${user.role === 'OWNER' ? 'Owner' : 'Admin'} ${user.name} telah menjadwalkan shift untuk Anda pada ${params.date} (${params.startTime} - ${params.endTime}) di ${outletName}. Total upah shift yang ditentukan: Rp ${totalWage.toLocaleString('id-ID')} (Upah Pokok Rp ${wage.toLocaleString('id-ID')} + Tunjangan Rp ${(meal + transport).toLocaleString('id-ID')}).`,
    scheduleId: newSchedule.id,
    shiftWageDetails: {
      shiftName: params.shiftName,
      date: params.date,
      outletName,
      totalWage,
      breakdown: `Upah: Rp ${wage.toLocaleString('id-ID')} | Uang Makan: Rp ${meal.toLocaleString('id-ID')} | Transport: Rp ${transport.toLocaleString('id-ID')}`
    },
    isRead: false,
    createdAt: new Date().toISOString()
  };

  ctx.state.shiftNotifications.unshift(notif);
  writeStorage(STORAGE_KEYS.SHIFT_NOTIFICATIONS, ctx.state.shiftNotifications);

  ctx.enqueueOutboxItem({
    id: 'obx_notif_' + newSchedule.id,
    tenantId: user.tenantId,
    type: 'SHIFT_NOTIFICATION',
    payload: {
      id: notif.id,
      tenantId: user.tenantId,
      recipientEmployeeId: employee.id,
      title: notif.title,
      message: notif.message,
      scheduleId: newSchedule.id,
      shiftWageDetails: notif.shiftWageDetails,
      isRead: false,
      createdAt: notif.createdAt,
      idempotencyKey: 'idem_' + notif.id
    },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'SCHEDULE_SHIFT',
    'SHIFT',
    user.name,
    `Menjadwalkan shift ${params.shiftName} (${params.startTime} - ${params.endTime}) untuk ${employee.name} pada ${params.date} dengan upah Rp ${totalWage.toLocaleString('id-ID')}.`
  );

  ctx.notify();
  return newSchedule;
}

export function getNotifications(ctx: StoreContext, employeeId?: string): ShiftNotification[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  const targetId = employeeId || user.id;
  return ctx.state.shiftNotifications.filter(
    (n) => n.tenantId === user.tenantId && n.recipientEmployeeId === targetId
  );
}

export function getUnreadNotificationsCount(ctx: StoreContext, employeeId?: string): number {
  return getNotifications(ctx, employeeId).filter((n) => !n.isRead).length;
}

export function markNotificationAsRead(ctx: StoreContext, id: string): void {
  const user = ctx.getCurrentUser();
  if (!user) return;
  const notif = ctx.state.shiftNotifications.find((n) => n.id === id && n.tenantId === user.tenantId);
  if (notif) {
    notif.isRead = true;
    writeStorage(STORAGE_KEYS.SHIFT_NOTIFICATIONS, ctx.state.shiftNotifications);

    ctx.enqueueOutboxItem({
      id: 'obx_notif_read_' + notif.id,
      tenantId: user.tenantId,
      type: 'SHIFT_NOTIFICATION',
      payload: {
        id: notif.id,
        tenantId: user.tenantId,
        recipientEmployeeId: notif.recipientEmployeeId,
        isRead: true,
        action: 'MARK_READ',
        idempotencyKey: 'idem_notif_read_' + notif.id
      },
      status: 'PENDING',
      retryCount: 0,
      createdAt: new Date().toISOString()
    });

    ctx.notify();
  }
}

export function markAllNotificationsAsRead(ctx: StoreContext, employeeId?: string): void {
  const user = ctx.getCurrentUser();
  if (!user) return;
  const targetId = employeeId || user.id;
  ctx.state.shiftNotifications.forEach((n) => {
    if (n.tenantId === user.tenantId && n.recipientEmployeeId === targetId && !n.isRead) {
      n.isRead = true;
      ctx.enqueueOutboxItem({
        id: 'obx_notif_read_' + n.id,
        tenantId: user.tenantId,
        type: 'SHIFT_NOTIFICATION',
        payload: {
          id: n.id,
          tenantId: user.tenantId,
          recipientEmployeeId: n.recipientEmployeeId,
          isRead: true,
          action: 'MARK_READ',
          idempotencyKey: 'idem_notif_read_' + n.id
        },
        status: 'PENDING',
        retryCount: 0,
        createdAt: new Date().toISOString()
      });
    }
  });
  writeStorage(STORAGE_KEYS.SHIFT_NOTIFICATIONS, ctx.state.shiftNotifications);
  ctx.notify();
}

export function confirmShiftSchedule(ctx: StoreContext, id: string): void {
  const user = ctx.getCurrentUser();
  if (!user) return;
  const sch = ctx.state.shiftSchedules.find((s) => s.id === id && s.tenantId === user.tenantId);
  if (sch) {
    sch.status = 'CONFIRMED';
    writeStorage(STORAGE_KEYS.SHIFT_SCHEDULES, ctx.state.shiftSchedules);
    ctx.enqueueOutboxItem({
      id: 'obx_sch_cnf_' + sch.id,
      tenantId: user.tenantId,
      type: 'SHIFT_SCHEDULE',
      payload: { ...sch, action: 'UPSERT', idempotencyKey: 'idem_sch_cnf_' + sch.id },
      status: 'PENDING',
      retryCount: 0,
      createdAt: new Date().toISOString()
    });
    ctx.notify();
  }
}

export function deleteShiftSchedule(ctx: StoreContext, id: string): void {
  const user = ctx.getCurrentUser();
  if (!user || (user.role !== 'OWNER' && user.role !== 'ADMIN')) {
    throw new Error('Tidak memiliki izin menghapus jadwal shift.');
  }
  const existing = ctx.state.shiftSchedules.find((s) => s.id === id && s.tenantId === user.tenantId);
  ctx.state.shiftSchedules = ctx.state.shiftSchedules.filter(
    (s) => !(s.id === id && s.tenantId === user.tenantId)
  );
  writeStorage(STORAGE_KEYS.SHIFT_SCHEDULES, ctx.state.shiftSchedules);

  const outletId = existing?.outletId || ctx.state.currentOutletId || ctx.getCurrentOutlet()?.id || '';
  if (outletId) {
    ctx.enqueueOutboxItem({
      id: 'obx_sch_del_' + id,
      tenantId: user.tenantId,
      type: 'SHIFT_SCHEDULE',
      payload: {
        ...(existing || { id, tenantId: user.tenantId, outletId }),
        action: 'DELETE',
        idempotencyKey: 'idem_sch_del_' + id
      },
      status: 'PENDING',
      retryCount: 0,
      createdAt: new Date().toISOString()
    });
  }
  ctx.notify();
}

export function getPayrollRuns(ctx: StoreContext): PayrollRun[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.payrollRuns.filter((p) => p.tenantId === user.tenantId);
}

export function generatePayroll(
  ctx: StoreContext,
  periodStart: string,
  periodEnd: string
): PayrollRun[] {
  const user = ctx.getCurrentUser();
  if (!user || user.role !== 'OWNER') throw new Error('Hanya Owner yang dapat menjalankan payroll.');

  const employees = ctx.getUsers().filter((u) => u.role !== 'OWNER' && u.isActive !== false);
  const newRuns: PayrollRun[] = [];

  for (const emp of employees) {
    const policy = ctx.state.salaryPolicies.find(
      (p) => p.employeeId === emp.id && p.tenantId === user.tenantId
    ) || {
      baseSalary: 2500000,
      type: 'MONTHLY' as const,
      dailyMealAllowance: 25000,
      transportAllowance: 15000,
      overtimeHourlyRate: 20000
    };

    const attendances = ctx.state.attendances.filter(
      (a) =>
        a.tenantId === user.tenantId &&
        a.employeeId === emp.id &&
        a.date >= periodStart &&
        a.date <= periodEnd
    );
    const daysWorked = attendances.length || 1;
    const totalHours = attendances.reduce((acc, a) => acc + (a.totalHoursWorked || 8), 0);
    const overtimeHours = attendances.reduce(
      (acc, a) => acc + Math.max(0, (a.totalHoursWorked || 0) - 8),
      0
    );
    const overtimePay = calculateLineTotalRupiah(policy.overtimeHourlyRate || 0, overtimeHours);
    const allowances =
      (roundRupiah(policy.dailyMealAllowance) + roundRupiah(policy.transportAllowance)) * daysWorked;
    const base =
      policy.type === 'MONTHLY'
        ? roundRupiah(policy.baseSalary)
        : policy.type === 'HOURLY'
        ? calculateLineTotalRupiah(policy.baseSalary, totalHours || 8)
        : roundRupiah(policy.baseSalary) * daysWorked;
    const net = base + allowances + overtimePay;

    newRuns.push({
      id: 'pyr_' + Math.random().toString(36).substring(2, 9),
      tenantId: user.tenantId,
      periodStart,
      periodEnd,
      employeeId: emp.id,
      employeeName: emp.name,
      baseSalary: base,
      totalShiftsWorked: daysWorked,
      overtimePay,
      allowances,
      legalDeductions: 0,
      netSalary: net,
      isApprovedByOwner: false,
      paymentStatus: 'DRAFT',
      generatedAt: new Date().toISOString()
    });
  }

  ctx.state.payrollRuns.unshift(...newRuns);
  writeStorage(STORAGE_KEYS.PAYROLL_RUNS, ctx.state.payrollRuns);

  for (let i = 0; i < newRuns.length; i++) {
    const run = newRuns[i];
    if (!run) continue;
    ctx.enqueueOutboxItem(
      {
        id: 'obx_pyr_gen_' + run.id,
        tenantId: user.tenantId,
        type: 'PAYROLL_RUN',
        payload: { ...run, idempotencyKey: 'idem_pyr_gen_' + run.id },
        status: 'PENDING',
        retryCount: 0,
        createdAt: new Date().toISOString()
      },
      i === newRuns.length - 1
    );
  }

  ctx.logAudit(
    user.tenantId,
    'GENERATE_PAYROLL',
    'PAYROLL',
    user.name,
    `Generate draft payroll periode ${periodStart} s/d ${periodEnd} untuk ${newRuns.length} karyawan.`
  );

  ctx.notify();
  return newRuns;
}

export function approvePayrollRun(ctx: StoreContext, runId: string): void {
  const user = ctx.getCurrentUser();
  if (!user || user.role !== 'OWNER') {
    throw new Error('Hanya Owner yang berwenang menyetujui payroll.');
  }

  const run = ctx.state.payrollRuns.find((p) => p.id === runId && p.tenantId === user.tenantId);
  if (!run) throw new Error('Payroll tidak ditemukan');

  run.isApprovedByOwner = true;
  run.approvedAt = new Date().toISOString();
  run.paymentStatus = 'APPROVED';

  writeStorage(STORAGE_KEYS.PAYROLL_RUNS, ctx.state.payrollRuns);

  ctx.enqueueOutboxItem({
    id: 'obx_pyr_app_' + run.id,
    tenantId: user.tenantId,
    type: 'PAYROLL_RUN',
    payload: { ...run, idempotencyKey: 'idem_pyr_app_' + run.id },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'APPROVE_PAYROLL',
    'PAYROLL',
    user.name,
    `Persetujuan payroll untuk ${run.employeeName}: Rp ${run.netSalary.toLocaleString('id-ID')}`
  );

  ctx.notify();
}
