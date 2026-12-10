import { desc, eq } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { sanitizeTeamUsersForCaller, type AuthenticatedUser } from '../../middleware/auth';
import { extractValidOutletLogoFromSettings } from '../../utils/receiptSettingsValidator';
import {
  forTenant,
  isRestrictedToOutlets,
  resolveAllowedOutlets,
  verifyOutletAccessInTx,
  withTenantTransaction
} from '../tenantScope';
import type {
  Attendance,
  AuditLog,
  CashShift,
  Ingredient,
  InventoryAsset,
  InventoryAssetMovement,
  LossIncident,
  Order,
  OrderItem,
  PayrollRun,
  Product,
  ReceiptSettings,
  SalaryPolicy,
  ShiftNotification,
  ShiftSchedule,
  StockMovement
} from '../../../types';

function formatTimestamp(val: Date | string | null | undefined, fallbackNow = true): string {
  if (!val) return fallbackNow ? new Date().toISOString() : '';
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export async function pullTenantStateFromRepo(
  user: AuthenticatedUser,
  requestedOutletId?: string
): Promise<{ status: number; error?: string; data?: Record<string, unknown> }> {
  const scope = forTenant(user.tenantId);

  return withTenantTransaction(scope, async (tx) => {
    if (requestedOutletId && requestedOutletId !== 'ALL') {
      const outletCheck = await verifyOutletAccessInTx(tx, scope, user, requestedOutletId);
      if (!outletCheck.valid) {
        return { status: outletCheck.status || 403, error: outletCheck.error };
      }
    }

    const canViewAuditLogs =
      user.role === 'OWNER' || user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    const isRestrictedToAssignedOutlets = isRestrictedToOutlets(user.role);
    const allowedOutlets = resolveAllowedOutlets(user);

    const matchesAllowedOutlet = (outletId?: string) => {
      if (!isRestrictedToAssignedOutlets) return true;
      if (!outletId) return false;
      return allowedOutlets.includes(outletId);
    };

    const [
      dbProducts,
      dbIngredients,
      dbOrders,
      dbMovements,
      dbShifts,
      dbAttendances,
      dbIncidents,
      dbAuditLogs,
      dbUsers,
      dbOutlets,
      dbTenantRows,
      dbSalaryPolicies,
      dbPayrollRuns,
      dbShiftSchedules,
      dbShiftNotifications,
      dbInventoryAssets,
      dbInventoryAssetMovements
    ] = await Promise.all([
      tx.select().from(schema.products).where(eq(schema.products.tenantId, scope.tenantId)),
      tx.select().from(schema.ingredients).where(eq(schema.ingredients.tenantId, scope.tenantId)),
      tx
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.tenantId, scope.tenantId))
        .orderBy(desc(schema.orders.createdAt))
        .limit(200),
      tx
        .select()
        .from(schema.stockMovements)
        .where(eq(schema.stockMovements.tenantId, scope.tenantId))
        .orderBy(desc(schema.stockMovements.timestamp))
        .limit(100),
      tx
        .select()
        .from(schema.cashShifts)
        .where(eq(schema.cashShifts.tenantId, scope.tenantId))
        .orderBy(desc(schema.cashShifts.startTime))
        .limit(50),
      tx
        .select()
        .from(schema.attendances)
        .where(eq(schema.attendances.tenantId, scope.tenantId))
        .orderBy(desc(schema.attendances.clockIn))
        .limit(100),
      tx
        .select()
        .from(schema.lossIncidents)
        .where(eq(schema.lossIncidents.tenantId, scope.tenantId))
        .orderBy(desc(schema.lossIncidents.createdAt))
        .limit(50),
      canViewAuditLogs
        ? tx
            .select()
            .from(schema.auditLogs)
            .where(eq(schema.auditLogs.tenantId, scope.tenantId))
            .orderBy(desc(schema.auditLogs.timestamp))
            .limit(100)
        : Promise.resolve([]),
      tx.select().from(schema.users).where(eq(schema.users.tenantId, scope.tenantId)),
      tx.select().from(schema.outlets).where(eq(schema.outlets.tenantId, scope.tenantId)),
      tx
        .select({ ownerId: schema.tenants.ownerId })
        .from(schema.tenants)
        .where(eq(schema.tenants.id, scope.tenantId))
        .limit(1),
      tx.select().from(schema.salaryPolicies).where(eq(schema.salaryPolicies.tenantId, scope.tenantId)),
      tx.select().from(schema.payrollRuns).where(eq(schema.payrollRuns.tenantId, scope.tenantId)),
      tx.select().from(schema.shiftSchedules).where(eq(schema.shiftSchedules.tenantId, scope.tenantId)),
      tx
        .select()
        .from(schema.shiftNotifications)
        .where(eq(schema.shiftNotifications.tenantId, scope.tenantId)),
      tx.select().from(schema.inventoryAssets).where(eq(schema.inventoryAssets.tenantId, scope.tenantId)),
      tx
        .select()
        .from(schema.inventoryAssetMovements)
        .where(eq(schema.inventoryAssetMovements.tenantId, scope.tenantId))
        .orderBy(desc(schema.inventoryAssetMovements.timestamp))
        .limit(200)
    ]);

    const products: Product[] = dbProducts.map((p) => ({
      id: p.id,
      tenantId: p.tenantId,
      outletId: p.outletId,
      name: p.name,
      category: p.category as Product['category'],
      basePrice: Number(p.basePrice),
      description: p.description || undefined,
      variants: (Array.isArray(p.variants) ? p.variants : []) as Product['variants'],
      modifiers: (Array.isArray(p.modifiers) ? p.modifiers : []) as Product['modifiers'],
      recipe: (p.recipe as Product['recipe']) || undefined,
      isAvailable: p.isAvailable,
      createdAt: formatTimestamp(p.createdAt)
    }));

    const ingredients: Ingredient[] = dbIngredients.map((i) => ({
      id: i.id,
      tenantId: i.tenantId,
      outletId: i.outletId,
      name: i.name,
      category: i.category as Ingredient['category'],
      unit: i.unit as Ingredient['unit'],
      costPerUnit: Number(i.costPerUnit),
      currentStock: Number(i.currentStock),
      minimumStock: Number(i.minimumStock),
      supplierName: i.supplierName || undefined,
      lastRestockedAt: i.lastRestockedAt ? formatTimestamp(i.lastRestockedAt) : undefined,
      ingredientType: (i.ingredientType === 'prep' ? 'prep' : 'raw') as Ingredient['ingredientType'],
      prepYieldQty:
        i.prepYieldQty !== null && i.prepYieldQty !== undefined
          ? Number(i.prepYieldQty)
          : undefined,
      prepRecipe: Array.isArray(i.prepRecipe)
        ? (i.prepRecipe as Ingredient['prepRecipe'])
        : undefined
    }));

    const ingredientUnitMap = new Map<string, Ingredient['unit']>();
    for (const ing of ingredients) {
      ingredientUnitMap.set(ing.id, ing.unit);
    }

    const orders: Order[] = dbOrders.map((o) => ({
      id: o.id,
      tenantId: o.tenantId,
      outletId: o.outletId,
      employeeId: o.employeeId,
      employeeName: o.employeeName,
      shiftId: o.shiftId,
      orderNumber: o.orderNumber,
      orderType: o.orderType as Order['orderType'],
      tableNumber: o.tableNumber || undefined,
      customerName: o.customerName || undefined,
      items: (Array.isArray(o.items) ? o.items : []) as OrderItem[],
      subtotal: Number(o.subtotal),
      discountAmount: Number(o.discountAmount),
      taxAmount: Number(o.taxAmount),
      serviceChargeAmount: Number(o.serviceChargeAmount),
      totalAmount: Number(o.totalAmount),
      totalHPP: Number(o.totalHPP),
      netProfit: Number(o.netProfit),
      paymentMethod: o.paymentMethod as Order['paymentMethod'],
      paymentStatus: o.paymentStatus as Order['paymentStatus'],
      transactionStatus: (o.transactionStatus ||
        (o.paymentStatus === 'VOID' ? 'VOIDED' : 'COMPLETED')) as Order['transactionStatus'],
      refundedAmount: Number(o.refundedAmount || 0),
      version: Number(o.version || 1),
      voidedAt: o.voidedAt ? formatTimestamp(o.voidedAt) : undefined,
      voidedBy: o.voidedBy || undefined,
      voidReason: o.voidReason || undefined,
      cashGiven: o.cashGiven ? Number(o.cashGiven) : undefined,
      cashChange: o.cashChange ? Number(o.cashChange) : undefined,
      paymentReference: o.paymentReference || undefined,
      deviceId: o.deviceId || undefined,
      deviceSequence:
        o.deviceSequence !== null && o.deviceSequence !== undefined
          ? Number(o.deviceSequence)
          : undefined,
      receivedAt: o.receivedAt ? formatTimestamp(o.receivedAt) : undefined,
      syncFlags: (o.syncFlags as Order['syncFlags']) || undefined,
      createdAt: formatTimestamp(o.createdAt),
      updatedAt: o.updatedAt ? formatTimestamp(o.updatedAt) : formatTimestamp(o.createdAt)
    }));

    const movements: StockMovement[] = dbMovements.map((m) => ({
      id: m.id,
      tenantId: m.tenantId,
      outletId: m.outletId,
      ingredientId: m.ingredientId,
      ingredientName: m.ingredientName,
      type: m.type as StockMovement['type'],
      quantityDelta: Number(m.quantityChange),
      unit: ingredientUnitMap.get(m.ingredientId) || 'g',
      reason: m.reason,
      referenceId: m.referenceId || undefined,
      performedBy: m.performedBy,
      timestamp: formatTimestamp(m.timestamp)
    }));

    const shifts: CashShift[] = dbShifts.map((s) => ({
      id: s.id,
      tenantId: s.tenantId,
      outletId: s.outletId,
      employeeId: s.employeeId,
      employeeName: s.employeeName,
      startTime: formatTimestamp(s.startTime),
      endTime: s.endTime ? formatTimestamp(s.endTime) : undefined,
      status: s.status as CashShift['status'],
      openingCash: Number(s.openingCash),
      expectedCash: Number(s.expectedCash),
      actualCash: s.actualCash ? Number(s.actualCash) : undefined,
      cashVariance: s.cashVariance ? Number(s.cashVariance) : undefined,
      cashSalesTotal: Number(s.cashSalesTotal),
      nonCashSalesTotal: Number(s.nonCashSalesTotal),
      paymentMethodBreakdown: (s.paymentMethodBreakdown as CashShift['paymentMethodBreakdown']) || undefined,
      nonCashVerified: Boolean(s.nonCashVerified),
      nonCashVerifiedBy: s.nonCashVerifiedBy || undefined,
      nonCashVerifiedAt: s.nonCashVerifiedAt ? formatTimestamp(s.nonCashVerifiedAt) : undefined,
      totalOrdersCount: s.totalOrdersCount,
      closingNotes: s.closingNotes || undefined
    }));

    const attendances: Attendance[] = dbAttendances.map((a) => ({
      id: a.id,
      tenantId: a.tenantId,
      outletId: a.outletId,
      employeeId: a.employeeId,
      employeeName: a.employeeName,
      date: a.date,
      clockIn: formatTimestamp(a.clockIn),
      clockOut: a.clockOut ? formatTimestamp(a.clockOut) : undefined,
      totalHoursWorked: a.totalHoursWorked ? Number(a.totalHoursWorked) : undefined,
      status: a.status as Attendance['status'],
      notes: a.notes || undefined
    }));

    const incidents: LossIncident[] = dbIncidents.map((i) => ({
      id: i.id,
      tenantId: i.tenantId,
      outletId: i.outletId,
      reportedByEmployeeId: 'emp_reported',
      reportedByEmployeeName: i.reportedBy,
      itemName: i.itemName,
      quantity: Number(i.quantity),
      unit: 'pcs',
      estimatedLossValue: Number(i.estimatedLossValue),
      type: i.type as LossIncident['type'],
      chronology: i.notes || '',
      status: i.status === 'RESOLVED' ? 'RESOLVED' : 'REPORTED',
      liabilityDecision: i.liabilityDecision as LossIncident['liabilityDecision'],
      liabilityPercentage: i.liabilityPercentage || undefined,
      ownerResolutionNotes: i.ownerResolutionNotes || undefined,
      resolvedAt: i.resolvedAt ? formatTimestamp(i.resolvedAt) : undefined,
      reportedAt: formatTimestamp(i.createdAt)
    }));

    const auditLogs: AuditLog[] = dbAuditLogs.map((l) => ({
      id: l.id,
      tenantId: l.tenantId,
      action: l.action,
      category: l.category as AuditLog['category'],
      performedBy: l.performedBy,
      details: l.details,
      timestamp: formatTimestamp(l.timestamp)
    }));

    const [dbTenant] = dbTenantRows;
    const users = sanitizeTeamUsersForCaller(dbUsers, user, {
      tenantOwnerId: dbTenant?.ownerId
    });

    const outlets = dbOutlets
      .filter((o) => matchesAllowedOutlet(o.id))
      .map((o) => ({
        id: o.id,
        tenantId: o.tenantId,
        name: o.name,
        code: o.code,
        address: o.address,
        phone: o.phone || '-',
        timezone: o.timezone,
        taxPercentage: o.taxPercentage,
        serviceChargePercentage: o.serviceChargePercentage,
        isTaxEnabled: o.isTaxEnabled,
        isServiceChargeEnabled: o.isServiceChargeEnabled,
        receiptFooterMessage: o.receiptFooterMessage,
        receiptSettings: (o.receiptSettings as ReceiptSettings | null) || undefined,
        logoImageDataUrl:
          extractValidOutletLogoFromSettings(o.receiptSettings as ReceiptSettings | null) || null,
        qrisImageDataUrl: o.qrisImageDataUrl || null,
        createdAt: formatTimestamp(o.createdAt)
      }));

    const inventoryAssets: InventoryAsset[] = dbInventoryAssets
      .filter((a) => matchesAllowedOutlet(a.outletId))
      .map((a) => ({
        id: a.id,
        tenantId: a.tenantId,
        outletId: a.outletId,
        assetCode: a.assetCode,
        name: a.name,
        category: a.category as InventoryAsset['category'],
        unit: a.unit || 'unit',
        quantity: Number(a.quantity),
        goodQuantity: Number(a.goodQuantity ?? a.quantity),
        serviceNeededQuantity: Number(a.serviceNeededQuantity ?? 0),
        damagedQuantity: Number(a.damagedQuantity ?? 0),
        lostQuantity: Number(a.lostQuantity ?? 0),
        condition: a.condition as InventoryAsset['condition'],
        unitValue: Number(a.unitValue),
        location: a.location || undefined,
        notes: a.notes || undefined,
        lastUpdatedAt: formatTimestamp(a.lastUpdatedAt),
        createdAt: formatTimestamp(a.createdAt)
      }));

    const inventoryAssetMovements: InventoryAssetMovement[] = dbInventoryAssetMovements
      .filter((m) => matchesAllowedOutlet(m.outletId))
      .map((m) => ({
        id: m.id,
        tenantId: m.tenantId,
        outletId: m.outletId,
        assetId: m.assetId,
        assetCode: m.assetCode,
        assetName: m.assetName,
        type: m.type as InventoryAssetMovement['type'],
        quantity: Number(m.quantity),
        previousQuantity: Number(m.previousQuantity),
        resultingQuantity: Number(m.resultingQuantity),
        conditionAfter: m.conditionAfter as InventoryAssetMovement['conditionAfter'],
        reason: m.reason,
        performedBy: m.performedBy,
        timestamp: formatTimestamp(m.timestamp)
      }));

    const salaryPolicies: SalaryPolicy[] = dbSalaryPolicies
      .filter((s) => user.role !== 'KARYAWAN' || s.employeeId === user.userId)
      .map((s) => ({
        id: s.id,
        tenantId: s.tenantId,
        employeeId: s.employeeId,
        baseSalary: Number(s.baseSalary),
        type: s.type as SalaryPolicy['type'],
        dailyMealAllowance: Number(s.dailyMealAllowance),
        transportAllowance: Number(s.transportAllowance),
        overtimeHourlyRate: Number(s.overtimeHourlyRate)
      }));

    const payrollRuns: PayrollRun[] = dbPayrollRuns
      .filter((r) => user.role !== 'KARYAWAN' || r.employeeId === user.userId)
      .map((r) => ({
        id: r.id,
        tenantId: r.tenantId,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        baseSalary: Number(r.baseSalary),
        totalShiftsWorked: Number(r.totalShiftsWorked),
        overtimePay: Number(r.overtimePay),
        allowances: Number(r.allowances),
        legalDeductions: Number(r.legalDeductions),
        netSalary: Number(r.netSalary),
        isApprovedByOwner: Boolean(r.isApprovedByOwner),
        approvedAt: r.approvedAt ? formatTimestamp(r.approvedAt) : undefined,
        paymentStatus: r.paymentStatus as PayrollRun['paymentStatus'],
        generatedAt: formatTimestamp(r.generatedAt)
      }));

    const shiftSchedules: ShiftSchedule[] = dbShiftSchedules
      .filter(
        (s) =>
          matchesAllowedOutlet(s.outletId) &&
          (user.role !== 'KARYAWAN' || s.employeeId === user.userId)
      )
      .map((sch) => ({
        id: sch.id,
        tenantId: sch.tenantId,
        outletId: sch.outletId,
        outletName: sch.outletName || undefined,
        employeeId: sch.employeeId,
        employeeName: sch.employeeName,
        date: sch.date,
        shiftName: sch.shiftName,
        startTime: sch.startTime,
        endTime: sch.endTime,
        shiftWage: Number(sch.shiftWage),
        mealAllowance: Number(sch.mealAllowance),
        transportAllowance: Number(sch.transportAllowance),
        totalEstimatedWage: Number(sch.totalEstimatedWage),
        status: sch.status as ShiftSchedule['status'],
        createdByRole: sch.createdByRole as ShiftSchedule['createdByRole'],
        createdByName: sch.createdByName,
        createdAt: formatTimestamp(sch.createdAt),
        notes: sch.notes || undefined
      }));

    const scheduleOutletMap = new Map<string, string>();
    for (const s of shiftSchedules) {
      if (s.id && s.outletId) {
        scheduleOutletMap.set(s.id, s.outletId);
      }
    }

    const shiftNotifications: ShiftNotification[] = dbShiftNotifications
      .filter((n) => {
        if (n.tenantId !== scope.tenantId) return false;
        if (user.role === 'KARYAWAN') {
          return n.recipientEmployeeId === user.userId;
        }
        if (user.role === 'ADMIN') {
          if (n.scheduleId && scheduleOutletMap.has(n.scheduleId)) {
            return matchesAllowedOutlet(scheduleOutletMap.get(n.scheduleId));
          }
          return n.recipientEmployeeId === user.userId;
        }
        return true;
      })
      .map((n) => {
        const notif: ShiftNotification = {
          id: n.id,
          tenantId: n.tenantId,
          recipientEmployeeId: n.recipientEmployeeId,
          title: n.title,
          message: n.message,
          scheduleId: n.scheduleId || undefined,
          shiftWageDetails: (n.shiftWageDetails as ShiftNotification['shiftWageDetails']) || undefined,
          isRead: Boolean(n.isRead),
          createdAt: formatTimestamp(n.createdAt)
        };

        if (user.role === 'KARYAWAN' && notif.recipientEmployeeId !== user.userId) {
          delete notif.shiftWageDetails;
        }
        return notif;
      });

    return {
      status: 200,
      data: {
        success: true,
        source: 'POSTGRESQL',
        products: products.filter((p) => matchesAllowedOutlet(p.outletId)),
        ingredients: ingredients.filter((i) => matchesAllowedOutlet(i.outletId)),
        orders: orders.filter((o) => matchesAllowedOutlet(o.outletId)),
        movements: movements.filter((m) => matchesAllowedOutlet(m.outletId)),
        inventoryAssets,
        inventoryAssetMovements,
        shifts: shifts.filter((s) => matchesAllowedOutlet(s.outletId)),
        attendances: attendances.filter((a) => matchesAllowedOutlet(a.outletId)),
        incidents: incidents.filter((i) => matchesAllowedOutlet(i.outletId)),
        salaryPolicies,
        payrollRuns,
        shiftSchedules,
        shiftNotifications,
        auditLogs,
        users,
        outlets,
        serverTime: new Date().toISOString()
      }
    };
  });
}
