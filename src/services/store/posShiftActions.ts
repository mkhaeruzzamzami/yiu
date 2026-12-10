import type { CashShift, Order, ShiftPaymentMethodBreakdown } from '../../types';
import { offlineDB } from '../../db/indexedDB';
import { roundRupiah } from '../../shared/money';
import {
  STORAGE_KEYS,
  getNextDeviceSequence,
  getOrCreateDeviceId,
  hasIndexedDB,
  writeStorage
} from './storage';
import type { StoreContext } from './types';

export function getActiveShift(ctx: StoreContext): CashShift | null {
  const user = ctx.getCurrentUser();
  if (!user) return null;
  const outlet = ctx.getCurrentOutlet();
  if (!outlet) return null;

  const userShift = ctx.state.shifts.find(
    (s) =>
      s.tenantId === user.tenantId &&
      s.outletId === outlet.id &&
      s.employeeId === user.id &&
      s.status === 'OPEN'
  );
  if (userShift) return userShift;

  const openOutletShift = ctx.state.shifts.find(
    (s) => s.tenantId === user.tenantId && s.outletId === outlet.id && s.status === 'OPEN'
  );
  return openOutletShift || null;
}

export function getAllActiveShiftsInOutlet(ctx: StoreContext): CashShift[] {
  const user = ctx.getCurrentUser();
  const outlet = ctx.getCurrentOutlet();
  if (!user || !outlet) return [];
  return ctx.state.shifts.filter(
    (s) => s.tenantId === user.tenantId && s.outletId === outlet.id && s.status === 'OPEN'
  );
}

export function getShifts(ctx: StoreContext): CashShift[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.shifts.filter((s) => s.tenantId === user.tenantId);
}

export function openShift(
  ctx: StoreContext,
  openingCash: number,
  targetEmployeeId?: string,
  targetEmployeeName?: string,
  assignedWage?: number,
  scheduleId?: string
): CashShift {
  const user = ctx.getCurrentUser();
  const outlet = ctx.getCurrentOutlet();
  if (!user || !outlet) throw new Error('Data user atau outlet tidak valid.');

  const active = getActiveShift(ctx);
  if (active) {
    throw new Error('Shift sudah aktif di outlet ini. Harap tutup shift sebelumnya terlebih dahulu.');
  }

  const employeeId = targetEmployeeId || user.id;
  const employeeName = targetEmployeeName || user.name;
  const normalizedOpeningCash = roundRupiah(openingCash);
  const normalizedWage = assignedWage !== undefined ? roundRupiah(assignedWage) : undefined;

  const newShift: CashShift = {
    id: 'shf_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: outlet.id,
    employeeId,
    employeeName,
    startTime: new Date().toISOString(),
    status: 'OPEN',
    openingCash: normalizedOpeningCash,
    expectedCash: normalizedOpeningCash,
    cashSalesTotal: 0,
    nonCashSalesTotal: 0,
    totalOrdersCount: 0,
    openedByAdminId: user.id,
    openedByAdminName: user.name,
    assignedWage: normalizedWage
  };

  if (scheduleId) {
    const sch = ctx.state.shiftSchedules.find(
      (s) => s.id === scheduleId && s.tenantId === user.tenantId
    );
    if (sch) {
      sch.status = 'ACTIVE';
      writeStorage(STORAGE_KEYS.SHIFT_SCHEDULES, ctx.state.shiftSchedules);
      ctx.enqueueOutboxItem(
        {
          id: 'obx_sch_act_' + sch.id,
          tenantId: user.tenantId,
          type: 'SHIFT_SCHEDULE',
          payload: {
            ...sch,
            action: 'UPSERT',
            idempotencyKey: 'idem_sch_act_' + sch.id
          },
          status: 'PENDING',
          retryCount: 0,
          createdAt: new Date().toISOString()
        },
        false
      );
    }
  }

  if (employeeId !== user.id) {
    ctx.state.shiftNotifications.unshift({
      id: 'notif_shf_' + Math.random().toString(36).substring(2, 9),
      tenantId: user.tenantId,
      recipientEmployeeId: employeeId,
      title: 'Shift Kasir Sedang Berjalan',
      message: `Admin ${user.name} telah membuka sesi shift kasir Anda di ${outlet.name} dengan modal awal Rp ${normalizedOpeningCash.toLocaleString('id-ID')}${normalizedWage ? ` (Upah Shift: Rp ${normalizedWage.toLocaleString('id-ID')})` : ''}.`,
      isRead: false,
      createdAt: new Date().toISOString()
    });
    writeStorage(STORAGE_KEYS.SHIFT_NOTIFICATIONS, ctx.state.shiftNotifications);
  }

  ctx.state.shifts.unshift(newShift);
  writeStorage(STORAGE_KEYS.SHIFTS, ctx.state.shifts);
  if (hasIndexedDB()) {
    offlineDB.activeLocalShift.put(newShift).catch(console.error);
  }

  ctx.enqueueOutboxItem({
    id: 'obx_' + newShift.id,
    tenantId: user.tenantId,
    type: 'SHIFT',
    payload: {
      ...newShift,
      idempotencyKey: 'idem_shf_open_' + newShift.id
    },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'OPEN_SHIFT',
    'SHIFT',
    user.name,
    `Buka kasir shift untuk ${employeeName} oleh ${user.name} dengan modal awal Rp ${normalizedOpeningCash.toLocaleString('id-ID')}`
  );

  ctx.notify();
  return newShift;
}

export function getShiftPaymentBreakdown(
  ctx: StoreContext,
  shiftId: string
): ShiftPaymentMethodBreakdown {
  const user = ctx.getCurrentUser();
  const breakdown: ShiftPaymentMethodBreakdown = {
    CASH: 0,
    QRIS: 0,
    TRANSFER: 0,
    CARD: 0
  };
  if (!user || !shiftId) return breakdown;

  const shiftOrders = ctx.state.orders.filter(
    (o) =>
      o.tenantId === user.tenantId &&
      o.shiftId === shiftId &&
      o.paymentStatus === 'PAID' &&
      o.transactionStatus !== 'VOIDED'
  );

  for (const ord of shiftOrders) {
    const amount = Math.max(0, roundRupiah(ord.totalAmount || 0) - roundRupiah(ord.refundedAmount || 0));
    const method: string = ord.paymentMethod;
    if (method === 'CASH') {
      breakdown.CASH += amount;
    } else if (method === 'QRIS') {
      breakdown.QRIS += amount;
    } else if (method === 'TRANSFER') {
      breakdown.TRANSFER += amount;
    } else if (method === 'CARD' || method === 'DEBIT') {
      breakdown.CARD += amount;
    }
  }
  return breakdown;
}

export function closeShift(
  ctx: StoreContext,
  actualCash: number,
  closingNotes?: string,
  options?: { nonCashVerified?: boolean }
): CashShift {
  const user = ctx.getCurrentUser();
  const active = getActiveShift(ctx);
  if (!user || !active) throw new Error('Tidak ada shift yang sedang terbuka.');

  const normalizedActualCash = roundRupiah(actualCash);
  const variance = normalizedActualCash - roundRupiah(active.expectedCash);
  const endIso = new Date().toISOString();
  const breakdown = getShiftPaymentBreakdown(ctx, active.id);
  const canVerifyNonCash =
    user.role === 'OWNER' || user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  const verifiedNonCash = canVerifyNonCash && Boolean(options?.nonCashVerified);

  active.status = 'CLOSED';
  active.endTime = endIso;
  active.actualCash = normalizedActualCash;
  active.cashVariance = variance;
  active.paymentMethodBreakdown = breakdown;
  active.nonCashVerified = verifiedNonCash;
  if (verifiedNonCash) {
    active.nonCashVerifiedBy = `${user.name} (${user.role})`;
    active.nonCashVerifiedAt = endIso;
  }
  active.closingNotes = closingNotes || '';

  const activeSch = ctx.state.shiftSchedules.find(
    (s) => s.tenantId === user.tenantId && s.employeeId === active.employeeId && s.status === 'ACTIVE'
  );
  if (activeSch) {
    activeSch.status = 'COMPLETED';
    writeStorage(STORAGE_KEYS.SHIFT_SCHEDULES, ctx.state.shiftSchedules);
    ctx.enqueueOutboxItem(
      {
        id: 'obx_sch_cmp_' + activeSch.id,
        tenantId: user.tenantId,
        type: 'SHIFT_SCHEDULE',
        payload: {
          ...activeSch,
          action: 'UPSERT',
          idempotencyKey: 'idem_sch_cmp_' + activeSch.id
        },
        status: 'PENDING',
        retryCount: 0,
        createdAt: new Date().toISOString()
      },
      false
    );
  }

  writeStorage(STORAGE_KEYS.SHIFTS, ctx.state.shifts);
  if (hasIndexedDB()) {
    offlineDB.activeLocalShift.delete(active.id).catch(console.error);
  }

  ctx.enqueueOutboxItem({
    id: 'obx_cls_' + active.id,
    tenantId: user.tenantId,
    type: 'SHIFT',
    payload: {
      ...active,
      idempotencyKey: 'idem_shf_cls_' + active.id
    },
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'CLOSE_SHIFT',
    'SHIFT',
    user.name,
    `Tutup kasir shift oleh ${user.name}. Diharapkan: Rp ${active.expectedCash.toLocaleString(
      'id-ID'
    )}, Aktual: Rp ${normalizedActualCash.toLocaleString('id-ID')}, Selisih: Rp ${variance.toLocaleString(
      'id-ID'
    )}, Non-Tunai Terverifikasi: ${verifiedNonCash ? 'YA' : 'BELUM'}`
  );

  ctx.notify();
  return active;
}

export function checkoutOrder(
  ctx: StoreContext,
  orderData: Omit<Order, 'id' | 'tenantId' | 'orderNumber' | 'createdAt'>
): Order {
  const user = ctx.getCurrentUser();
  const outlet = ctx.getCurrentOutlet();
  if (!user || !outlet) throw new Error('User atau outlet tidak valid.');

  const activeShift = getActiveShift(ctx);
  if (!activeShift) {
    throw new Error('Shift belum dibuka. Wajib membuka shift kasir terlebih dahulu untuk melakukan transaksi.');
  }

  const cleanPaymentRef =
    typeof orderData.paymentReference === 'string' ? orderData.paymentReference.trim() : '';
  const paymentMethod: string = orderData.paymentMethod;
  if (paymentMethod === 'TRANSFER' || paymentMethod === 'CARD' || paymentMethod === 'DEBIT') {
    if (cleanPaymentRef.length < 4) {
      throw new Error(
        `Nomor referensi pembayaran (paymentReference) wajib diisi minimal 4 karakter untuk metode ${paymentMethod}.`
      );
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const todayStr = todayIso.replace(/-/g, '');
  const todaysOrdersCount = ctx.state.orders.filter(
    (o) => o.tenantId === user.tenantId && o.createdAt.startsWith(todayIso)
  ).length;
  const orderNumber = `KPR-${todayStr}-${String(todaysOrdersCount + 1).padStart(4, '0')}`;
  const idempotencyKey =
    orderData.idempotencyKey || 'idem_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now();

  const normalizedItems = orderData.items.map((item) => {
    const resolvedUnitPrice = roundRupiah(item.unitPrice ?? item.basePrice);
    return {
      ...item,
      basePrice: roundRupiah(item.basePrice ?? resolvedUnitPrice),
      unitPrice: resolvedUnitPrice,
      itemTotal: roundRupiah(item.itemTotal),
      itemHPP: roundRupiah(item.itemHPP),
      selectedModifiers: Array.isArray(item.selectedModifiers)
        ? item.selectedModifiers.map((m) => ({
            id: m.id,
            name: m.name,
            price: roundRupiah(m.price)
          }))
        : []
    };
  });

  const normalizedTotal = roundRupiah(orderData.totalAmount);
  const resolvedDeviceId = orderData.deviceId || getOrCreateDeviceId();
  const resolvedDeviceSeq =
    typeof orderData.deviceSequence === 'number' && Number.isFinite(orderData.deviceSequence)
      ? orderData.deviceSequence
      : getNextDeviceSequence(user.tenantId, resolvedDeviceId);
  const isOfflineNow =
    orderData.isOfflineCreated !== undefined
      ? Boolean(orderData.isOfflineCreated)
      : typeof navigator !== 'undefined' && navigator.onLine === false;
  const createdIso = new Date().toISOString();

  const newOrder: Order = {
    ...orderData,
    items: normalizedItems,
    subtotal: roundRupiah(orderData.subtotal),
    discountAmount: roundRupiah(orderData.discountAmount),
    taxAmount: roundRupiah(orderData.taxAmount),
    serviceChargeAmount: roundRupiah(orderData.serviceChargeAmount),
    totalAmount: normalizedTotal,
    totalHPP: roundRupiah(orderData.totalHPP),
    netProfit: roundRupiah(orderData.netProfit),
    paymentReference: cleanPaymentRef || undefined,
    id: 'ord_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: outlet.id,
    employeeId: user.id,
    employeeName: user.name,
    shiftId: activeShift.id,
    orderNumber,
    idempotencyKey,
    deviceId: resolvedDeviceId,
    deviceSequence: resolvedDeviceSeq,
    isOfflineCreated: isOfflineNow,
    createdAt: createdIso
  };

  ctx.state.orders.unshift(newOrder);
  writeStorage(STORAGE_KEYS.ORDERS, ctx.state.orders);
  if (hasIndexedDB()) {
    offlineDB.offlineOrders.put(newOrder).catch(console.error);
  }

  activeShift.totalOrdersCount += 1;
  if (newOrder.paymentMethod === 'CASH') {
    activeShift.cashSalesTotal = roundRupiah(activeShift.cashSalesTotal) + normalizedTotal;
    activeShift.expectedCash = roundRupiah(activeShift.expectedCash) + normalizedTotal;
  } else {
    activeShift.nonCashSalesTotal = roundRupiah(activeShift.nonCashSalesTotal) + normalizedTotal;
  }
  writeStorage(STORAGE_KEYS.SHIFTS, ctx.state.shifts);

  for (const item of newOrder.items) {
    const product = ctx.state.products.find((p) => p.id === item.productId);
    if (product && product.recipe && product.recipe.items) {
      for (const recipeItem of product.recipe.items) {
        const ing = ctx.state.ingredients.find((i) => i.id === recipeItem.ingredientId);
        if (ing) {
          const deduction = recipeItem.amount * item.quantity;
          ing.currentStock = Math.max(0, ing.currentStock - deduction);

          ctx.recordStockMovement(
            {
              ingredientId: ing.id,
              ingredientName: ing.name,
              outletId: outlet.id,
              type: 'POS_SALE',
              quantityDelta: -deduction,
              unit: ing.unit,
              reason: `Order ${orderNumber} (${item.quantity}x ${product.name})`
            },
            false
          );
        }
      }
    }
  }
  writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);

  ctx.enqueueOutboxItem({
    id: 'obx_' + newOrder.id,
    tenantId: user.tenantId,
    type: 'ORDER',
    payload: newOrder,
    status: 'PENDING',
    retryCount: 0,
    createdAt: new Date().toISOString()
  });

  ctx.logAudit(
    user.tenantId,
    'ORDER_CHECKOUT',
    'POS',
    user.name,
    `Pesanan ${orderNumber} berhasil dibuat: Rp ${newOrder.totalAmount.toLocaleString('id-ID')} (${newOrder.paymentMethod})`
  );

  ctx.notify();
  return newOrder;
}

export function getOrders(ctx: StoreContext): Order[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.orders.filter((o) => o.tenantId === user.tenantId);
}
