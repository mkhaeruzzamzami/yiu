import type { Attendance, LossIncident } from '../../types';
import { roundRupiah } from '../../shared/money';
import { STORAGE_KEYS, writeStorage } from './storage';
import type { StoreContext } from './types';

export function getTodayAttendance(ctx: StoreContext, employeeId?: string): Attendance | null {
  const user = ctx.getCurrentUser();
  if (!user) return null;
  const targetId = employeeId || user.id;
  const today = new Date().toISOString().split('T')[0] || '';

  return (
    ctx.state.attendances.find(
      (a) => a.tenantId === user.tenantId && a.employeeId === targetId && a.date === today
    ) || null
  );
}

export function getAttendances(ctx: StoreContext): Attendance[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.attendances.filter((a) => a.tenantId === user.tenantId);
}

export function clockIn(ctx: StoreContext, notes?: string): Attendance {
  const user = ctx.getCurrentUser();
  const outlet = ctx.getCurrentOutlet();
  if (!user || !outlet) throw new Error('User atau outlet tidak valid');

  const today = new Date().toISOString().split('T')[0] || '';
  const existing = getTodayAttendance(ctx);
  if (existing && !existing.clockOut) {
    throw new Error('Anda sudah Clock In hari ini.');
  }

  const att: Attendance = {
    id: 'att_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: outlet.id,
    employeeId: user.id,
    employeeName: user.name,
    date: today,
    clockIn: new Date().toISOString(),
    status: 'PRESENT',
    notes: notes || ''
  };

  ctx.state.attendances.unshift(att);
  writeStorage(STORAGE_KEYS.ATTENDANCE, ctx.state.attendances);

  ctx.enqueueOutboxItem({
    id: 'obx_att_in_' + att.id,
    tenantId: user.tenantId,
    type: 'ATTENDANCE',
    payload: { ...att, idempotencyKey: 'idem_att_in_' + att.id },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(user.tenantId, 'CLOCK_IN', 'SHIFT', user.name, `Karyawan ${user.name} Clock In.`);
  ctx.notify();
  return att;
}

export function clockOut(ctx: StoreContext): Attendance {
  const user = ctx.getCurrentUser();
  if (!user) throw new Error('Unauthenticated');

  const att = getTodayAttendance(ctx);
  if (!att || att.clockOut) {
    throw new Error('Tidak ada absensi Clock In aktif untuk Clock Out.');
  }

  const clockOutTime = new Date();
  att.clockOut = clockOutTime.toISOString();
  const diffHours = (clockOutTime.getTime() - new Date(att.clockIn).getTime()) / (1000 * 60 * 60);
  att.totalHoursWorked = Math.round(diffHours * 10) / 10;

  writeStorage(STORAGE_KEYS.ATTENDANCE, ctx.state.attendances);

  ctx.enqueueOutboxItem({
    id: 'obx_att_out_' + att.id,
    tenantId: user.tenantId,
    type: 'ATTENDANCE',
    payload: { ...att, idempotencyKey: 'idem_att_out_' + att.id },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'CLOCK_OUT',
    'SHIFT',
    user.name,
    `Karyawan ${user.name} Clock Out. Total kerja: ${att.totalHoursWorked} jam.`
  );

  ctx.notify();
  return att;
}

export function getIncidents(ctx: StoreContext): LossIncident[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.incidents.filter((i) => i.tenantId === user.tenantId);
}

export function reportIncident(
  ctx: StoreContext,
  data: {
    itemName: string;
    quantity: number;
    unit: string;
    estimatedLossValue: number;
    type: LossIncident['type'];
    chronology: string;
    evidencePhotoUrl?: string;
    involvedEmployeeName?: string;
  }
): LossIncident {
  const user = ctx.getCurrentUser();
  const outlet = ctx.getCurrentOutlet();
  if (!user || !outlet) throw new Error('Unauthenticated');

  const incident: LossIncident = {
    id: 'inc_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: outlet.id,
    reportedByEmployeeId: user.id,
    reportedByEmployeeName: user.name,
    itemName: data.itemName.trim(),
    quantity: data.quantity,
    unit: data.unit,
    estimatedLossValue: roundRupiah(data.estimatedLossValue),
    type: data.type,
    chronology: data.chronology.trim(),
    evidencePhotoUrl: data.evidencePhotoUrl,
    involvedEmployeeName: data.involvedEmployeeName,
    status: 'REPORTED',
    reportedAt: new Date().toISOString()
  };

  ctx.state.incidents.unshift(incident);
  writeStorage(STORAGE_KEYS.INCIDENTS, ctx.state.incidents);

  ctx.enqueueOutboxItem({
    id: 'obx_inc_rep_' + incident.id,
    tenantId: user.tenantId,
    type: 'INCIDENT',
    payload: { ...incident, idempotencyKey: 'idem_inc_rep_' + incident.id },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'REPORT_INCIDENT',
    'INCIDENT',
    user.name,
    `Pelaporan barang rusak/pecah/hilang: ${incident.itemName} (${incident.type}) senilai Rp ${incident.estimatedLossValue.toLocaleString('id-ID')}`
  );

  ctx.notify();
  return incident;
}

export function resolveIncident(
  ctx: StoreContext,
  incidentId: string,
  decision: 'BUSINESS_LOSS' | 'SHARED_RESPONSIBILITY' | 'INDIVIDUAL_RESPONSIBILITY',
  percentage: number,
  notes: string
): void {
  const user = ctx.getCurrentUser();
  if (!user || user.role !== 'OWNER') {
    throw new Error('Hanya Owner yang dapat memberikan keputusan insiden.');
  }

  const inc = ctx.state.incidents.find((i) => i.id === incidentId && i.tenantId === user.tenantId);
  if (!inc) throw new Error('Insiden tidak ditemukan');

  inc.status = 'RESOLVED';
  inc.liabilityDecision = decision;
  inc.liabilityPercentage = percentage;
  inc.ownerResolutionNotes = notes;
  inc.resolvedAt = new Date().toISOString();

  writeStorage(STORAGE_KEYS.INCIDENTS, ctx.state.incidents);

  ctx.enqueueOutboxItem({
    id: 'obx_inc_res_' + inc.id,
    tenantId: user.tenantId,
    type: 'INCIDENT',
    payload: { ...inc, idempotencyKey: 'idem_inc_res_' + inc.id + '_' + inc.resolvedAt },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'RESOLVE_INCIDENT',
    'INCIDENT',
    user.name,
    `Keputusan Owner atas insiden ${inc.itemName}: ${decision} (${percentage}%) - ${notes}`
  );

  ctx.notify();
}
