import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { createApp } from '../../../server';
import { resetTestDatabase, bindTestDb } from '../db/testDb';
import * as schema from '../db/schema';
import { withSystemTransaction } from '../repositories/tenantScope';
import { generateToken, invalidateUserAuthCache } from '../middleware/auth';
import { resetOwnerPasswordRateLimitForTesting } from '../routes/transactions';
import {
  toIntegerRupiah,
  roundRupiah,
  toMilliUnits,
  fromMilliUnits,
  calculatePercentageRupiah,
  calculateLineTotalRupiah,
  calculateDiscountRupiah,
  calculateOrderFinancials,
  calculateCumulativeRefund
} from '../../shared/money';
import {
  parseIntegerRupiah,
  calculateSubscriptionPricing
} from '../services/subscriptionService';

async function withServer(fn: (baseUrl: string) => Promise<void>) {
  const { app } = createApp();
  const server = app.listen(0);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function seedFase5Fixture() {
  await resetTestDatabase();
  resetOwnerPasswordRateLimitForTesting();
  invalidateUserAuthCache();

  const pwHash = await bcrypt.hash('Fase5StrongPass#2026', 8);
  const pinHash = await bcrypt.hash('2468', 8);
  const expiresAt = new Date(Date.now() + 86400000 * 30);

  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.tenants).values([
      {
        id: 'tenant-f5-a',
        name: 'Khaeflow Roastery A',
        ownerId: 'usr-f5-owner-a',
        currency: 'IDR',
        subscriptionTier: 'BUSINESS',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: expiresAt,
        maxOutlets: 5,
        maxEmployees: 20
      },
      {
        id: 'tenant-f5-b',
        name: 'Khaeflow Roastery B',
        ownerId: 'usr-f5-owner-b',
        currency: 'IDR',
        subscriptionTier: 'BUSINESS',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: expiresAt,
        maxOutlets: 5,
        maxEmployees: 20
      }
    ]);

    await tx.insert(schema.outlets).values([
      {
        id: 'outlet-f5-a1',
        tenantId: 'tenant-f5-a',
        name: 'Outlet F5 A1',
        code: 'F5-A1',
        address: 'Jl. Kopi 1',
        phone: '0811100501',
        timezone: 'Asia/Jakarta',
        taxPercentage: 11,
        serviceChargePercentage: 5,
        isTaxEnabled: true,
        isServiceChargeEnabled: true,
        receiptFooterMessage: 'Terima kasih'
      },
      {
        id: 'outlet-f5-b1',
        tenantId: 'tenant-f5-b',
        name: 'Outlet F5 B1',
        code: 'F5-B1',
        address: 'Jl. Kopi 2',
        phone: '0811100502',
        timezone: 'Asia/Jakarta',
        taxPercentage: 0,
        serviceChargePercentage: 0,
        isTaxEnabled: false,
        isServiceChargeEnabled: false,
        receiptFooterMessage: 'Terima kasih'
      }
    ]);

    await tx.insert(schema.users).values([
      {
        id: 'usr-f5-owner-a',
        tenantId: 'tenant-f5-a',
        name: 'Owner F5 A',
        email: 'owner.f5.a@gmail.com',
        phone: '0811100511',
        role: 'OWNER',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-f5-a1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-f5-admin-a',
        tenantId: 'tenant-f5-a',
        name: 'Admin F5 A',
        email: 'admin.f5.a@gmail.com',
        phone: '0811100512',
        role: 'ADMIN',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-f5-a1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-f5-cashier-a',
        tenantId: 'tenant-f5-a',
        name: 'Kasir F5 A',
        email: 'cashier.f5.a@gmail.com',
        phone: '0811100513',
        role: 'KARYAWAN',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-f5-a1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-f5-owner-b',
        tenantId: 'tenant-f5-b',
        name: 'Owner F5 B',
        email: 'owner.f5.b@gmail.com',
        phone: '0811100521',
        role: 'OWNER',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-f5-b1'],
        tokenVersion: 1,
        isActive: true
      }
    ]);

    await tx.insert(schema.ingredients).values([
      {
        id: 'ing-f5-beans',
        tenantId: 'tenant-f5-a',
        outletId: 'outlet-f5-a1',
        name: 'Espresso Beans F5',
        category: 'COFFEE',
        unit: 'g',
        currentStock: '30', // intentionally below 2x18g = 36g to trigger discrepancy
        minimumStock: '10',
        costPerUnit: '300'
      },
      {
        id: 'ing-f5-cup',
        tenantId: 'tenant-f5-a',
        outletId: 'outlet-f5-a1',
        name: 'Paper Cup 8oz',
        category: 'PACKAGING',
        unit: 'pcs',
        currentStock: '50',
        minimumStock: '10',
        costPerUnit: '500'
      }
    ]);

    await tx.insert(schema.products).values([
      {
        id: 'prod-f5-espresso',
        tenantId: 'tenant-f5-a',
        outletId: 'outlet-f5-a1',
        name: 'Double Espresso',
        category: 'Coffee',
        basePrice: '25000',
        isAvailable: true,
        recipe: {
          id: 'rec-f5-espresso',
          productId: 'prod-f5-espresso',
          totalHPP: 5900,
          items: [
            { ingredientId: 'ing-f5-beans', ingredientName: 'Espresso Beans F5', amount: 18, unit: 'g', cost: 5400 },
            { ingredientId: 'ing-f5-cup', ingredientName: 'Paper Cup 8oz', amount: 1, unit: 'pcs', cost: 500 }
          ]
        }
      }
    ]);
  });

  const ownerAToken = generateToken({
    userId: 'usr-f5-owner-a',
    tenantId: 'tenant-f5-a',
    role: 'OWNER',
    email: 'owner.f5.a@gmail.com',
    name: 'Owner F5 A',
    assignedOutletIds: ['outlet-f5-a1'],
    tokenVersion: 1
  });
  const adminAToken = generateToken({
    userId: 'usr-f5-admin-a',
    tenantId: 'tenant-f5-a',
    role: 'ADMIN',
    email: 'admin.f5.a@gmail.com',
    name: 'Admin F5 A',
    assignedOutletIds: ['outlet-f5-a1'],
    tokenVersion: 1
  });
  const cashierAToken = generateToken({
    userId: 'usr-f5-cashier-a',
    tenantId: 'tenant-f5-a',
    role: 'KARYAWAN',
    email: 'cashier.f5.a@gmail.com',
    name: 'Kasir F5 A',
    assignedOutletIds: ['outlet-f5-a1'],
    tokenVersion: 1
  });
  const ownerBToken = generateToken({
    userId: 'usr-f5-owner-b',
    tenantId: 'tenant-f5-b',
    role: 'OWNER',
    email: 'owner.f5.b@gmail.com',
    name: 'Owner F5 B',
    assignedOutletIds: ['outlet-f5-b1'],
    tokenVersion: 1
  });

  return { ownerAToken, adminAToken, cashierAToken, ownerBToken };
}

test('FASE 5 — Integer Rupiah Money Math: rounding, percentages, discounts, tax, service charge & partial refunds', () => {
  // 1. toIntegerRupiah & roundRupiah
  assert.equal(toIntegerRupiah(25000), 25000);
  assert.equal(toIntegerRupiah('199000.00'), 199000);
  assert.equal(toIntegerRupiah(1234.5), 1235);
  assert.equal(roundRupiah('NaN'), 0);
  assert.equal(roundRupiah(undefined), 0);
  assert.throws(() => toIntegerRupiah(Number.NaN, true), RangeError);
  assert.throws(() => toIntegerRupiah('', true), RangeError);
  assert.throws(() => toIntegerRupiah('abc', true), RangeError);

  // 2. Milli-unit fractional quantities (no IEEE-754 drift)
  assert.equal(toMilliUnits(0.125), 125);
  assert.equal(fromMilliUnits(125), 0.125);
  assert.equal(toMilliUnits(18.5), 18500);
  assert.equal(fromMilliUnits(18500), 18.5);
  assert.equal(toMilliUnits(Number.NaN), 0);

  // 3. Exact basis-point percentage rounding (half-up for positive, symmetric for negative)
  assert.equal(calculatePercentageRupiah(100_000, 11), 11_000);
  assert.equal(calculatePercentageRupiah(15_000, 10.5), 1_575);
  assert.equal(calculatePercentageRupiah(33_333, 11), 3_667); // 3666.63 -> 3667
  assert.equal(calculatePercentageRupiah(5, 10), 1); // 0.5 -> 1 (half-up)
  assert.equal(calculatePercentageRupiah(4, 10), 0); // 0.4 -> 0
  assert.equal(calculatePercentageRupiah(-5, 10), -1); // -0.5 -> -1
  assert.equal(calculatePercentageRupiah(1_000_000_000_000, 11), 110_000_000_000); // BigInt path
  assert.equal(calculatePercentageRupiah(50_000, 0), 0);
  assert.equal(calculatePercentageRupiah(50_000, -5), 0);

  // 4. Line totals with integer & fractional quantities
  assert.equal(calculateLineTotalRupiah(25_000, 3), 75_000);
  assert.equal(calculateLineTotalRupiah(30_000, 1.5), 45_000);
  assert.equal(calculateLineTotalRupiah(10_000, 0.333), 3_330);
  assert.equal(calculateLineTotalRupiah(1001, 0.5), 501); // 500.5 -> 501 half-up
  assert.equal(calculateLineTotalRupiah(25_000, 0), 0);

  // 5. Discounts (FIXED & PERCENTAGE with safe clamping)
  assert.equal(calculateDiscountRupiah(50_000, 'FIXED', 12_500), 12_500);
  assert.equal(calculateDiscountRupiah(50_000, 'FIXED', 999_000), 50_000);
  assert.equal(calculateDiscountRupiah(50_000, 'PERCENTAGE', 15), 7_500);
  assert.equal(calculateDiscountRupiah(50_000, 'PERCENTAGE', 150), 50_000);
  assert.equal(calculateDiscountRupiah(50_000, 'FIXED', -5_000), 0);

  // 6. Full POS Order Breakdown (Subtotal -> Discount -> PPN 11% + Service 5%)
  const breakdown = calculateOrderFinancials({
    subtotal: 50_000,
    discountType: 'FIXED',
    discountValue: 5_000,
    isTaxEnabled: true,
    taxPercentage: 11,
    isServiceChargeEnabled: true,
    serviceChargePercentage: 5
  });
  assert.deepEqual(breakdown, {
    subtotal: 50_000,
    discountAmount: 5_000,
    afterDiscount: 45_000,
    taxAmount: 4_950,
    serviceChargeAmount: 2_250,
    totalAmount: 52_200
  });
  assert.ok(Number.isInteger(breakdown.totalAmount));

  // Percentage discount + disabled tax/service
  const noTaxOrder = calculateOrderFinancials({
    subtotal: 33_333,
    discountType: 'PERCENTAGE',
    discountValue: 10,
    isTaxEnabled: false,
    taxPercentage: 11,
    isServiceChargeEnabled: false,
    serviceChargePercentage: 5
  });
  assert.equal(noTaxOrder.discountAmount, 3_333);
  assert.equal(noTaxOrder.afterDiscount, 30_000);
  assert.equal(noTaxOrder.taxAmount, 0);
  assert.equal(noTaxOrder.serviceChargeAmount, 0);
  assert.equal(noTaxOrder.totalAmount, 30_000);

  // 100% discount yields zero total
  const fullDiscount = calculateOrderFinancials({
    subtotal: 40_000,
    discountType: 'PERCENTAGE',
    discountValue: 100,
    isTaxEnabled: true,
    taxPercentage: 11,
    isServiceChargeEnabled: true,
    serviceChargePercentage: 5
  });
  assert.equal(fullDiscount.totalAmount, 0);

  // 7. Partial & Cumulative Refunds
  const partial1 = calculateCumulativeRefund({
    orderTotalAmount: 52_200,
    alreadyRefundedAmount: 0,
    requestedRefundAmount: 20_000
  });
  assert.deepEqual(partial1, {
    requestedAmount: 20_000,
    newRefundedTotal: 20_000,
    remainingRefundable: 32_200,
    isFullyRefunded: false,
    netSalesAfterRefund: 32_200
  });

  const partial2 = calculateCumulativeRefund({
    orderTotalAmount: 52_200,
    alreadyRefundedAmount: 20_000,
    requestedRefundAmount: 32_200
  });
  assert.deepEqual(partial2, {
    requestedAmount: 32_200,
    newRefundedTotal: 52_200,
    remainingRefundable: 0,
    isFullyRefunded: true,
    netSalesAfterRefund: 0
  });

  // 8. Subscription pricing & Midtrans gross_amount integer parser
  assert.equal(parseIntegerRupiah(220890), 220890);
  assert.equal(parseIntegerRupiah('220890.00'), 220890);
  assert.equal(parseIntegerRupiah('220890.50'), null);
  assert.equal(parseIntegerRupiah(-100), null);
  assert.equal(parseIntegerRupiah(123.45), null);
  assert.equal(parseIntegerRupiah('not-a-number'), null);

  const starter1m = calculateSubscriptionPricing('STARTER', 1);
  assert.ok(Number.isInteger(starter1m.totalAmount));
  assert.equal(starter1m.discountAmount, 0);
  assert.equal(starter1m.totalAmount, starter1m.baseAmount + starter1m.taxAmount);

  const business6m = calculateSubscriptionPricing('BUSINESS', 6);
  assert.equal(business6m.billingMonths, 6);
  assert.equal(business6m.discountAmount, calculatePercentageRupiah(business6m.baseAmount, 10));
  assert.equal(
    business6m.taxAmount,
    calculatePercentageRupiah(business6m.baseAmount - business6m.discountAmount, 11)
  );
  assert.equal(
    business6m.totalAmount,
    business6m.baseAmount - business6m.discountAmount + business6m.taxAmount
  );

  const starterAnnual = calculateSubscriptionPricing('STARTER', 12, 'ANNUAL');
  assert.equal(starterAnnual.billingMonths, 12);
  assert.equal(starterAnnual.baseAmount - starterAnnual.discountAmount, 1_188_000);

  const businessAnnual = calculateSubscriptionPricing('BUSINESS', 12, 'ANNUAL');
  assert.equal(businessAnnual.billingMonths, 12);
  assert.equal(businessAnnual.baseAmount - businessAnnual.discountAmount, 2_388_000);

  const enterprise12m = calculateSubscriptionPricing('ENTERPRISE', 12);
  assert.equal(enterprise12m.billingMonths, 12);
  assert.equal(enterprise12m.baseAmount, 479_000 * 12);
  assert.equal(enterprise12m.baseAmount - enterprise12m.discountAmount, 4_788_000);
  assert.equal(enterprise12m.discountAmount, 960_000);
  assert.ok(Number.isInteger(enterprise12m.totalAmount));

  const freeTrial = calculateSubscriptionPricing('FREE_TRIAL', 12);
  assert.equal(freeTrial.totalAmount, 0);
});

test('FASE 5 — Critical Paths Integration: Recipe Stock Deduction, Idempotent Sync, Shift Cash Variance, Payroll RBAC & Tenant Pull Isolation', async () => {
  await bindTestDb();
  const { ownerAToken, adminAToken, cashierAToken, ownerBToken } = await seedFase5Fixture();

  await withServer(async (baseUrl) => {
    // 1. Open cashier shift with Rp 200.000 opening cash
    const openShiftRes = await fetch(`${baseUrl}/api/shifts/open`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-f5-a1',
        openingCash: 200000
      })
    });
    assert.equal(openShiftRes.status, 201);
    const openedShift = (await openShiftRes.json()) as { shift: { id: string } };
    const shiftId = openedShift.shift.id;

    // 2a. Structurally invalid discount (> 100%) MUST be rejected (400)
    const malformedOrderRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'outbox-f5-order-malformed',
            tenantId: 'tenant-f5-a',
            type: 'ORDER',
            createdAt: new Date().toISOString(),
            payload: {
              id: 'ord-f5-malformed',
              idempotencyKey: 'idem-f5-malformed',
              tenantId: 'tenant-f5-a',
              outletId: 'outlet-f5-a1',
              shiftId,
              employeeId: 'usr-f5-cashier-a',
              employeeName: 'Kasir F5 A',
              orderNumber: 'ORD-F5-MALFORMED',
              orderType: 'DINE_IN',
              items: [
                {
                  id: 'oi-f5-malformed',
                  productId: 'prod-f5-espresso',
                  productName: 'Double Espresso',
                  quantity: 2,
                  unitPrice: 25000,
                  itemTotal: 50000,
                  itemHPP: 11800
                }
              ],
              subtotal: 50000,
              discountType: 'PERCENT',
              discountValue: 150,
              discountAmount: 75000,
              taxAmount: 0,
              serviceChargeAmount: 0,
              totalAmount: 0,
              totalHPP: 11800,
              netProfit: 0,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              createdAt: new Date().toISOString()
            }
          }
        ]
      })
    });
    assert.equal(malformedOrderRes.status, 400, 'Structurally invalid discount (>100%) must be rejected with 400');

    // 2b. Sync authoritative offline CASH order (2x Double Espresso = 50.000, tax 11% = 5.500, service 5% = 2.500 -> total 58.000)
    // Beans start at 30g, recipe requires 2 * 18g = 36g -> stock clamps to 0 & logs discrepancy
    const orderItem = {
      id: 'outbox-f5-order-1',
      tenantId: 'tenant-f5-a',
      type: 'ORDER',
      createdAt: new Date().toISOString(),
      payload: {
        id: 'ord-f5-001',
        idempotencyKey: 'idem-f5-order-001',
        tenantId: 'tenant-f5-a',
        outletId: 'outlet-f5-a1',
        shiftId,
        employeeId: 'usr-f5-cashier-a',
        employeeName: 'Kasir F5 A',
        orderNumber: 'ORD-F5-001',
        orderType: 'DINE_IN',
        items: [
          {
            id: 'oi-f5-001',
            productId: 'prod-f5-espresso',
            productName: 'Double Espresso',
            quantity: 2,
            unitPrice: 25000,
            itemTotal: 50000,
            itemHPP: 11800
          }
        ],
        subtotal: 50000,
        discountAmount: 0,
        taxAmount: 5500,
        serviceChargeAmount: 2500,
        totalAmount: 58000,
        totalHPP: 11800,
        netProfit: 46200,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        createdAt: new Date().toISOString()
      }
    };

    const syncRes1 = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({ items: [orderItem] })
    });
    const syncBody1 = (await syncRes1.json()) as {
      success: boolean;
      syncedIds?: string[];
      error?: string;
    };
    assert.equal(syncRes1.status, 200, `Expected 200 on syncRes1, got ${syncRes1.status}: ${JSON.stringify(syncBody1)}`);
    assert.equal(syncBody1.success, true);
    assert.deepEqual(syncBody1.syncedIds, ['outbox-f5-order-1']);

    // 3. Idempotent duplicate retry of exact same outbox item -> MUST NOT duplicate order, stock deduction, or shift balance
    const syncRes2 = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({ items: [orderItem] })
    });
    assert.equal(syncRes2.status, 200);

    // Verify exact DB state after duplicate retry
    const dbCheck = await withSystemTransaction(async (tx) => {
      const orders = await tx
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.tenantId, 'tenant-f5-a'));
      const [beans] = await tx
        .select()
        .from(schema.ingredients)
        .where(eq(schema.ingredients.id, 'ing-f5-beans'));
      const [cups] = await tx
        .select()
        .from(schema.ingredients)
        .where(eq(schema.ingredients.id, 'ing-f5-cup'));
      const movements = await tx
        .select()
        .from(schema.stockMovements)
        .where(eq(schema.stockMovements.tenantId, 'tenant-f5-a'));
      const audits = await tx
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.tenantId, 'tenant-f5-a'));
      const [shift] = await tx
        .select()
        .from(schema.cashShifts)
        .where(eq(schema.cashShifts.id, shiftId));
      return { orders, beans, cups, movements, audits, shift };
    });

    assert.equal(dbCheck.orders.length, 1, 'Idempotent retry must not duplicate order');
    assert.equal(Number(dbCheck.orders[0]?.totalAmount), 58000);
    assert.equal(Number(dbCheck.orders[0]?.taxAmount), 5500);
    assert.equal(Number(dbCheck.orders[0]?.serviceChargeAmount), 2500);
    assert.equal(Number(dbCheck.beans?.currentStock), 0, 'Beans stock must clamp safely to 0 on shortage');
    assert.equal(Number(dbCheck.cups?.currentStock), 48, 'Cups must deduct exactly 2 once (50 -> 48)');
    assert.equal(dbCheck.movements.length, 2, 'Exactly 2 stock movements (beans + cups), no duplicate on retry');
    assert.ok(
      dbCheck.audits.some((a) => a.action.includes('STOCK_DISCREPANCY')),
      'Shortage during offline recipe deduction must log stock discrepancy audit'
    );
    assert.equal(
      Number(dbCheck.shift?.expectedCash),
      258000,
      'Cash shift expectedCash must increment once (200000 + 58000 = 258000)'
    );

    // 4. Shift Close Cash Variance (Shortage: actual 255.800 vs expected 258.000 -> -2.200)
    const closeShortageRes = await fetch(`${baseUrl}/api/shifts/close`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        shiftId,
        actualCash: 255800,
        closingNotes: 'Selisih kurang Rp 2.200',
        paymentMethodBreakdown: { CASH: 58000 },
        nonCashVerified: true
      })
    });
    assert.equal(closeShortageRes.status, 200);
    const closeShortageBody = (await closeShortageRes.json()) as {
      success: boolean;
      variance: number;
    };
    assert.equal(closeShortageBody.variance, -2200);

    // 4b. Shift Close Cash Variance (Surplus: opening 100.000, actual 105.000 -> +5.000)
    const openShift2Res = await fetch(`${baseUrl}/api/shifts/open`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-f5-a1',
        openingCash: 100000
      })
    });
    assert.equal(openShift2Res.status, 201);
    const shift2Id = ((await openShift2Res.json()) as { shift: { id: string } }).shift.id;

    // 4c. Client discount/total discrepancy against server catalog is accepted with status NEEDS_REVIEW (Phase 7 offline order quarantine)
    const tamperedOrderRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'outbox-f5-order-tampered',
            tenantId: 'tenant-f5-a',
            type: 'ORDER',
            createdAt: new Date().toISOString(),
            payload: {
              id: 'ord-f5-tampered',
              idempotencyKey: 'idem-f5-tampered',
              tenantId: 'tenant-f5-a',
              outletId: 'outlet-f5-a1',
              shiftId: shift2Id,
              employeeId: 'usr-f5-cashier-a',
              employeeName: 'Kasir F5 A',
              orderNumber: 'ORD-F5-TAMPER',
              orderType: 'DINE_IN',
              items: [
                {
                  id: 'oi-f5-tamper',
                  productId: 'prod-f5-espresso',
                  productName: 'Double Espresso',
                  quantity: 2,
                  unitPrice: 25000,
                  itemTotal: 50000,
                  itemHPP: 11800
                }
              ],
              subtotal: 50000,
              discountAmount: 5000,
              taxAmount: 4950,
              serviceChargeAmount: 2250,
              totalAmount: 52200,
              totalHPP: 11800,
              netProfit: 40400,
              paymentMethod: 'QRIS',
              paymentStatus: 'PAID',
              createdAt: new Date().toISOString()
            }
          }
        ]
      })
    });
    assert.equal(tamperedOrderRes.status, 200, 'Price/discount/total mismatch must be accepted into NEEDS_REVIEW quarantine');
    const [quarantinedOrd] = await withSystemTransaction(async (tx) =>
      tx.select().from(schema.orders).where(eq(schema.orders.id, 'ord-f5-tampered'))
    );
    assert.equal(quarantinedOrd?.transactionStatus, 'NEEDS_REVIEW');

    const closeSurplusRes = await fetch(`${baseUrl}/api/shifts/close`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        shiftId: shift2Id,
        actualCash: 105000,
        closingNotes: 'Selisih lebih Rp 5.000',
        paymentMethodBreakdown: { QRIS: 52200 },
        nonCashVerified: true
      })
    });
    assert.equal(closeSurplusRes.status, 200);
    const closeSurplusBody = (await closeSurplusRes.json()) as { variance: number };
    assert.equal(closeSurplusBody.variance, 5000);

    // 5. Payroll RBAC: KARYAWAN & ADMIN MUST be rejected (403), OWNER succeeds (200)
    const salaryPolicyBatch = {
      items: [
        {
          id: 'outbox-f5-sal-1',
          tenantId: 'tenant-f5-a',
          type: 'SALARY_POLICY',
          createdAt: new Date().toISOString(),
          payload: {
            id: 'sal-f5-cashier',
            employeeId: 'usr-f5-cashier-a',
            baseSalary: 3200000,
            type: 'MONTHLY',
            dailyMealAllowance: 25000,
            transportAllowance: 15000,
            overtimeHourlyRate: 25000
          }
        }
      ]
    };

    const cashierPayrollRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify(salaryPolicyBatch)
    });
    assert.equal(cashierPayrollRes.status, 403, 'KARYAWAN must not be allowed to sync SALARY_POLICY');

    const adminPayrollRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAToken}`
      },
      body: JSON.stringify(salaryPolicyBatch)
    });
    assert.equal(adminPayrollRes.status, 403, 'ADMIN must not be allowed to sync SALARY_POLICY');

    const ownerPayrollRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`
      },
      body: JSON.stringify({
        items: [
          ...salaryPolicyBatch.items,
          {
            id: 'outbox-f5-pyr-1',
            tenantId: 'tenant-f5-a',
            type: 'PAYROLL_RUN',
            createdAt: new Date().toISOString(),
            payload: {
              id: 'pyr-f5-001',
              employeeId: 'usr-f5-cashier-a',
              employeeName: 'Kasir F5 A',
              periodStart: '2026-11-01',
              periodEnd: '2026-11-30',
              baseSalary: 3200000,
              totalShiftsWorked: 24,
              overtimePay: 150000,
              allowances: 960000,
              legalDeductions: 100000,
              netSalary: 4210000,
              isApprovedByOwner: true,
              approvedAt: new Date().toISOString(),
              paymentStatus: 'APPROVED'
            }
          }
        ]
      })
    });
    const ownerPayrollBody = await ownerPayrollRes.json();
    assert.equal(
      ownerPayrollRes.status,
      200,
      `OWNER must succeed syncing SALARY_POLICY & PAYROLL_RUN, got ${ownerPayrollRes.status}: ${JSON.stringify(ownerPayrollBody)}`
    );

    // 6. Cross-Tenant Pull Isolation on GET /api/sync/pull
    const crossTenantPullRes = await fetch(`${baseUrl}/api/sync/pull?tenantId=tenant-f5-a`, {
      headers: { Authorization: `Bearer ${ownerBToken}` }
    });
    assert.equal(crossTenantPullRes.status, 403, 'Tenant B requesting Tenant A state must get 403');

    const tenantBPullRes = await fetch(`${baseUrl}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${ownerBToken}` }
    });
    assert.equal(tenantBPullRes.status, 200);
    const tenantBData = (await tenantBPullRes.json()) as {
      orders?: unknown[];
      salaryPolicies?: unknown[];
      payrollRuns?: unknown[];
    };
    assert.equal(tenantBData.orders?.length ?? 0, 0, 'Tenant B pull must contain 0 orders from Tenant A');
    assert.equal(
      tenantBData.salaryPolicies?.length ?? 0,
      0,
      'Tenant B pull must contain 0 salaryPolicies from Tenant A'
    );
    assert.equal(
      tenantBData.payrollRuns?.length ?? 0,
      0,
      'Tenant B pull must contain 0 payrollRuns from Tenant A'
    );
  });
});

test('Subtotal Discounts (% & Rp), Custom Menu Categories, and Custom Asset Categories', async () => {
  await bindTestDb();
  const { ownerAToken, cashierAToken } = await seedFase5Fixture();

  await withServer(async (baseUrl) => {
    // Open fresh shift for cashier A
    const openShiftRes = await fetch(`${baseUrl}/api/shifts/open`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({ outletId: 'outlet-f5-a1', openingCash: 150000 })
    });
    assert.equal(openShiftRes.status, 201);
    const openedShiftJson = (await openShiftRes.json()) as { shift: { id: string } };
    const openShiftId = openedShiftJson.shift.id;

    // 1. Valid PERCENTAGE subtotal discount (10% of 50,000 = 5,000; after=45,000; tax 11%=4,950; svc 5%=2,250; total=52,200)
    const pctOrderRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'outbox-f5-disc-pct',
            tenantId: 'tenant-f5-a',
            type: 'ORDER',
            createdAt: new Date().toISOString(),
            payload: {
              id: 'ord-f5-disc-pct',
              idempotencyKey: 'idem-f5-disc-pct',
              tenantId: 'tenant-f5-a',
              outletId: 'outlet-f5-a1',
              shiftId: openShiftId,
              employeeId: 'usr-f5-cashier-a',
              employeeName: 'Kasir F5 A',
              orderNumber: 'ORD-F5-PCT',
              orderType: 'DINE_IN',
              items: [
                {
                  id: 'oi-f5-pct',
                  productId: 'prod-f5-espresso',
                  productName: 'Double Espresso',
                  quantity: 2,
                  unitPrice: 25000,
                  itemTotal: 50000,
                  itemHPP: 11800
                }
              ],
              subtotal: 50000,
              discountType: 'PERCENTAGE',
              discountValue: 10,
              discountAmount: 5000,
              taxAmount: 4950,
              serviceChargeAmount: 2250,
              totalAmount: 52200,
              totalHPP: 11800,
              netProfit: 40400,
              paymentMethod: 'CARD',
              paymentReference: 'EDC-BCA APPR:882910',
              paymentStatus: 'PAID',
              createdAt: new Date().toISOString()
            }
          }
        ]
      })
    });
    assert.equal(pctOrderRes.status, 200, 'Valid PERCENTAGE subtotal discount must sync with 200');

    // 2. Valid FIXED Rp subtotal discount (Rp 10,000 off 50,000 -> after=40,000; tax 11%=4,400; svc 5%=2,000; total=46,400)
    const fixedOrderRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'outbox-f5-disc-fixed',
            tenantId: 'tenant-f5-a',
            type: 'ORDER',
            createdAt: new Date().toISOString(),
            payload: {
              id: 'ord-f5-disc-fixed',
              idempotencyKey: 'idem-f5-disc-fixed',
              tenantId: 'tenant-f5-a',
              outletId: 'outlet-f5-a1',
              shiftId: openShiftId,
              employeeId: 'usr-f5-cashier-a',
              employeeName: 'Kasir F5 A',
              orderNumber: 'ORD-F5-FIX',
              orderType: 'TAKE_AWAY',
              items: [
                {
                  id: 'oi-f5-fix',
                  productId: 'prod-f5-espresso',
                  productName: 'Double Espresso',
                  quantity: 2,
                  unitPrice: 25000,
                  itemTotal: 50000,
                  itemHPP: 11800
                }
              ],
              subtotal: 50000,
              discountType: 'FIXED',
              discountValue: 10000,
              discountAmount: 10000,
              taxAmount: 4400,
              serviceChargeAmount: 2000,
              totalAmount: 46400,
              totalHPP: 11800,
              netProfit: 34600,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              createdAt: new Date().toISOString()
            }
          }
        ]
      })
    });
    assert.equal(fixedOrderRes.status, 200, 'Valid FIXED subtotal discount must sync with 200');

    // 3. Invalid percentage discount > 100% must be rejected with 400
    const badPctRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'outbox-f5-disc-bad',
            tenantId: 'tenant-f5-a',
            type: 'ORDER',
            createdAt: new Date().toISOString(),
            payload: {
              id: 'ord-f5-disc-bad',
              idempotencyKey: 'idem-f5-disc-bad',
              tenantId: 'tenant-f5-a',
              outletId: 'outlet-f5-a1',
              shiftId: openShiftId,
              employeeId: 'usr-f5-cashier-a',
              employeeName: 'Kasir F5 A',
              orderNumber: 'ORD-F5-BAD',
              orderType: 'DINE_IN',
              items: [
                {
                  id: 'oi-f5-bad',
                  productId: 'prod-f5-espresso',
                  productName: 'Double Espresso',
                  quantity: 1,
                  unitPrice: 25000,
                  itemTotal: 25000,
                  itemHPP: 5900
                }
              ],
              subtotal: 25000,
              discountType: 'PERCENTAGE',
              discountValue: 150,
              discountAmount: 25000,
              taxAmount: 0,
              serviceChargeAmount: 0,
              totalAmount: 0,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              createdAt: new Date().toISOString()
            }
          }
        ]
      })
    });
    assert.equal(badPctRes.status, 400, 'Percentage discount > 100% must be rejected with 400');

    // 4. Custom Menu Category creation & dynamic retrieval
    const customCatName = 'Signature Cold Brew Artisan';
    const createProdRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-f5-a1',
        name: 'Nitro Cold Brew Oat',
        category: customCatName,
        basePrice: 32000,
        isAvailable: true
      })
    });
    assert.equal(createProdRes.status, 201, 'Creating product with custom category must return 201');

    const catsRes = await fetch(`${baseUrl}/api/products/categories`, {
      headers: { Authorization: `Bearer ${ownerAToken}` }
    });
    assert.equal(catsRes.status, 200);
    const catsJson = (await catsRes.json()) as { categories: string[] };
    assert.ok(
      catsJson.categories.includes(customCatName),
      'GET /api/products/categories must include custom tenant category'
    );

    // 5. Custom Asset Category sync & pull
    const customAssetCategory = 'Roasting & Cupping Lab';
    const assetSyncRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'outbox-f5-custom-asset',
            tenantId: 'tenant-f5-a',
            type: 'INVENTORY_ASSET',
            createdAt: new Date().toISOString(),
            payload: {
              id: 'ast-f5-custom-1',
              outletId: 'outlet-f5-a1',
              assetCode: 'AST-LAB-01',
              name: 'Sample Roaster 500g',
              category: customAssetCategory,
              unit: 'unit',
              quantity: 1,
              goodQuantity: 1,
              serviceNeededQuantity: 0,
              damagedQuantity: 0,
              lostQuantity: 0,
              condition: 'BAIK',
              unitValue: 18500000,
              location: 'Lab Quality Control',
              lastUpdatedAt: new Date().toISOString(),
              createdAt: new Date().toISOString()
            }
          }
        ]
      })
    });
    assert.equal(assetSyncRes.status, 200, 'Custom asset category sync must return 200');

    const pullRes = await fetch(`${baseUrl}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${ownerAToken}` }
    });
    assert.equal(pullRes.status, 200);
    const pullData = (await pullRes.json()) as {
      inventoryAssets?: Array<{ id: string; category: string }>;
    };
    const syncedAsset = pullData.inventoryAssets?.find((a) => a.id === 'ast-f5-custom-1');
    assert.equal(
      syncedAsset?.category,
      customAssetCategory,
      'Pulled inventory asset must preserve custom category'
    );

    // 6. Custom Raw Material (Ingredient) Category creation & persistence
    const customIngredientCategory = 'Single Origin Micro-Lot';
    const createIngRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-f5-a1',
        name: 'Gayo Wine Process Beans',
        category: customIngredientCategory,
        unit: 'g',
        costPerUnit: 450,
        currentStock: 2000,
        minimumStock: 300
      })
    });
    assert.equal(createIngRes.status, 201, 'Creating ingredient with custom category must return 201');
    const createdIngJson = (await createIngRes.json()) as {
      ingredient?: { category: string };
    };
    assert.equal(
      createdIngJson.ingredient?.category,
      customIngredientCategory,
      'Created ingredient must preserve custom category'
    );

    // 7. Expanded measurement units (e.g., botol, ons, sachet, karton) & invalid unit rejection
    const botolIngRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-f5-a1',
        name: 'Sirup Hazelnut Premium 750ml',
        category: 'Sirup & Flavor',
        unit: 'botol',
        costPerUnit: 115000,
        currentStock: 6,
        minimumStock: 2
      })
    });
    assert.equal(botolIngRes.status, 201, 'Creating ingredient with expanded unit "botol" must return 201');
    const botolIngJson = (await botolIngRes.json()) as {
      ingredient?: { unit: string };
    };
    assert.equal(botolIngJson.ingredient?.unit, 'botol');

    const meterIngRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-f5-a1',
        name: 'Plastik Seal Cup Roll',
        category: 'Kemasan',
        unit: 'm',
        costPerUnit: 500,
        currentStock: 100,
        minimumStock: 15
      })
    });
    assert.equal(meterIngRes.status, 201, 'Creating ingredient with length unit "m" must return 201');
    const meterIngJson = (await meterIngRes.json()) as {
      ingredient?: { unit: string };
    };
    assert.equal(meterIngJson.ingredient?.unit, 'm');

    const badUnitRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-f5-a1',
        name: 'Invalid Unit Item',
        category: 'Lainnya',
        unit: 'ember_raksasa',
        costPerUnit: 1000,
        currentStock: 1,
        minimumStock: 0
      })
    });
    assert.equal(badUnitRes.status, 400, 'Unknown ingredient unit must be rejected with HTTP 400');
  });
});
