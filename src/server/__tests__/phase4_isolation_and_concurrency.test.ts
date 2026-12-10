import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { createApp } from '../../../server';
import { setDbForTesting } from '../db';
import { resetTestDatabase, bindTestDb, getTestPglite } from '../db/testDb';
import * as schema from '../db/schema';
import { withSystemTransaction } from '../repositories/tenantScope';
import { generateToken, invalidateUserAuthCache } from '../middleware/auth';
import { resetOwnerPasswordRateLimitForTesting } from '../routes/transactions';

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

async function seedPhase4Fixture() {
  await resetTestDatabase();
  resetOwnerPasswordRateLimitForTesting();
  invalidateUserAuthCache();

  const pwHash = await bcrypt.hash('Phase4StrongPass#2026', 8);
  const pinHash = await bcrypt.hash('1357', 8);
  const expiresAt = new Date(Date.now() + 86400000 * 30);

  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.tenants).values([
      {
        id: 'tenant-p4-a',
        name: 'Tenant A Coffee',
        ownerId: 'usr-p4-owner-a',
        currency: 'IDR',
        subscriptionTier: 'BUSINESS',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: expiresAt,
        maxOutlets: 5,
        maxEmployees: 20
      },
      {
        id: 'tenant-p4-b',
        name: 'Tenant B Roastery',
        ownerId: 'usr-p4-owner-b',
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
        id: 'outlet-p4-a1',
        tenantId: 'tenant-p4-a',
        name: 'Outlet A1 Pusat',
        code: 'A1',
        address: 'Jl. A1',
        phone: '0811100001',
        timezone: 'Asia/Jakarta',
        taxPercentage: 0,
        serviceChargePercentage: 0,
        isTaxEnabled: false,
        isServiceChargeEnabled: false,
        receiptFooterMessage: 'Terima kasih A1'
      },
      {
        id: 'outlet-p4-a2',
        tenantId: 'tenant-p4-a',
        name: 'Outlet A2 Cabang',
        code: 'A2',
        address: 'Jl. A2',
        phone: '0811100002',
        timezone: 'Asia/Jakarta',
        taxPercentage: 0,
        serviceChargePercentage: 0,
        isTaxEnabled: false,
        isServiceChargeEnabled: false,
        receiptFooterMessage: 'Terima kasih A2'
      },
      {
        id: 'outlet-p4-b1',
        tenantId: 'tenant-p4-b',
        name: 'Outlet B1 Pusat',
        code: 'B1',
        address: 'Jl. B1',
        phone: '0822200001',
        timezone: 'Asia/Jakarta',
        taxPercentage: 0,
        serviceChargePercentage: 0,
        isTaxEnabled: false,
        isServiceChargeEnabled: false,
        receiptFooterMessage: 'Terima kasih B1'
      }
    ]);

    await tx.insert(schema.users).values([
      {
        id: 'usr-p4-owner-a',
        tenantId: 'tenant-p4-a',
        name: 'Owner A',
        email: 'owner.p4.a@gmail.com',
        phone: '0811100011',
        role: 'OWNER',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-p4-a1', 'outlet-p4-a2'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-p4-admin-a1',
        tenantId: 'tenant-p4-a',
        name: 'Admin A1',
        email: 'admin.p4.a1@gmail.com',
        phone: '0811100012',
        role: 'ADMIN',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-p4-a1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-p4-admin-empty',
        tenantId: 'tenant-p4-a',
        name: 'Admin Empty',
        email: 'admin.p4.empty@gmail.com',
        phone: '0811100013',
        role: 'ADMIN',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: [],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-p4-cashier-a1',
        tenantId: 'tenant-p4-a',
        name: 'Cashier A1',
        email: 'cashier.p4.a1@gmail.com',
        phone: '0811100014',
        role: 'KARYAWAN',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-p4-a1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-p4-cashier-empty',
        tenantId: 'tenant-p4-a',
        name: 'Cashier Empty',
        email: 'cashier.p4.empty@gmail.com',
        phone: '0811100015',
        role: 'KARYAWAN',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: [],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-p4-owner-b',
        tenantId: 'tenant-p4-b',
        name: 'Owner B',
        email: 'owner.p4.b@gmail.com',
        phone: '0822200011',
        role: 'OWNER',
        passwordHash: pwHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-p4-b1'],
        tokenVersion: 1,
        isActive: true
      }
    ]);

    await tx.insert(schema.ingredients).values([
      {
        id: 'ing-p4-a1',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a1',
        name: 'Beans A1',
        category: 'COFFEE',
        unit: 'g',
        costPerUnit: '200',
        currentStock: '1000',
        minimumStock: '100'
      },
      {
        id: 'ing-p4-a2',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a2',
        name: 'Beans A2',
        category: 'COFFEE',
        unit: 'g',
        costPerUnit: '220',
        currentStock: '800',
        minimumStock: '100'
      },
      {
        id: 'ing-p4-b1',
        tenantId: 'tenant-p4-b',
        outletId: 'outlet-p4-b1',
        name: 'Beans B1',
        category: 'COFFEE',
        unit: 'g',
        costPerUnit: '250',
        currentStock: '500',
        minimumStock: '50'
      }
    ]);

    await tx.insert(schema.products).values([
      {
        id: 'prd-p4-a1',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a1',
        name: 'Espresso A1',
        category: 'Espresso Based',
        basePrice: '20000',
        isAvailable: true,
        recipe: {
          id: 'rec-p4-a1',
          productId: 'prd-p4-a1',
          totalHPP: 30000,
          items: [{ ingredientId: 'ing-p4-a1', ingredientName: 'Beans A1', amount: 150, unit: 'g', cost: 30000 }]
        }
      },
      {
        id: 'prd-p4-a2',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a2',
        name: 'Espresso A2',
        category: 'Espresso Based',
        basePrice: '22000',
        isAvailable: true,
        recipe: {
          id: 'rec-p4-a2',
          productId: 'prd-p4-a2',
          totalHPP: 33000,
          items: [{ ingredientId: 'ing-p4-a2', ingredientName: 'Beans A2', amount: 150, unit: 'g', cost: 33000 }]
        }
      },
      {
        id: 'prd-p4-b1',
        tenantId: 'tenant-p4-b',
        outletId: 'outlet-p4-b1',
        name: 'Espresso B1',
        category: 'Espresso Based',
        basePrice: '24000',
        isAvailable: true
      }
    ]);

    await tx.insert(schema.inventoryAssets).values([
      {
        id: 'ast-p4-a1',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a1',
        assetCode: 'AST-A1-01',
        name: 'Grinder A1',
        category: 'MESIN',
        unit: 'unit',
        quantity: 5,
        goodQuantity: 5,
        condition: 'BAIK',
        unitValue: '5000000'
      },
      {
        id: 'ast-p4-b1',
        tenantId: 'tenant-p4-b',
        outletId: 'outlet-p4-b1',
        assetCode: 'AST-B1-01',
        name: 'Grinder B1',
        category: 'MESIN',
        unit: 'unit',
        quantity: 3,
        goodQuantity: 3,
        condition: 'BAIK',
        unitValue: '4000000'
      }
    ]);

    await tx.insert(schema.orders).values([
      {
        id: 'ord-p4-a1',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a1',
        employeeId: 'usr-p4-cashier-a1',
        employeeName: 'Cashier A1',
        shiftId: 'shf-p4-seed-a1',
        orderNumber: 'INV-P4-A1',
        orderType: 'DINE_IN',
        items: [{ id: 'oi-a1', productId: 'prd-p4-a1', productName: 'Espresso A1', basePrice: 20000, quantity: 1, itemTotal: 20000, itemHPP: 5000 }],
        subtotal: '20000',
        totalAmount: '20000',
        totalHPP: '5000',
        netProfit: '15000',
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        transactionStatus: 'COMPLETED',
        version: 1
      },
      {
        id: 'ord-p4-a2',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a2',
        employeeId: 'usr-p4-owner-a',
        employeeName: 'Owner A',
        shiftId: 'shf-p4-seed-a2',
        orderNumber: 'INV-P4-A2',
        orderType: 'DINE_IN',
        items: [{ id: 'oi-a2', productId: 'prd-p4-a2', productName: 'Espresso A2', basePrice: 22000, quantity: 1, itemTotal: 22000, itemHPP: 5000 }],
        subtotal: '22000',
        totalAmount: '22000',
        totalHPP: '5000',
        netProfit: '17000',
        paymentMethod: 'QRIS',
        paymentStatus: 'PAID',
        transactionStatus: 'COMPLETED',
        version: 1
      },
      {
        id: 'ord-p4-b1',
        tenantId: 'tenant-p4-b',
        outletId: 'outlet-p4-b1',
        employeeId: 'usr-p4-owner-b',
        employeeName: 'Owner B',
        shiftId: 'shf-p4-seed-b1',
        orderNumber: 'INV-P4-B1',
        orderType: 'DINE_IN',
        items: [{ id: 'oi-b1', productId: 'prd-p4-b1', productName: 'Espresso B1', basePrice: 24000, quantity: 1, itemTotal: 24000, itemHPP: 5000 }],
        subtotal: '24000',
        totalAmount: '24000',
        totalHPP: '5000',
        netProfit: '19000',
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        transactionStatus: 'COMPLETED',
        version: 1
      }
    ]);

    await tx.insert(schema.purchases).values([
      {
        id: 'pur-p4-a1',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a1',
        purchaseNumber: 'PO-P4-A1',
        supplierName: 'Supplier A1',
        items: [],
        subtotal: '100000',
        totalAmount: '100000',
        paidAmount: '0',
        remainingDebt: '100000',
        paymentMethod: 'TRANSFER',
        paymentStatus: 'UNPAID',
        receivingStatus: 'PENDING',
        transactionStatus: 'ACTIVE',
        createdById: 'usr-p4-owner-a',
        createdByName: 'Owner A',
        version: 1
      },
      {
        id: 'pur-p4-a2',
        tenantId: 'tenant-p4-a',
        outletId: 'outlet-p4-a2',
        purchaseNumber: 'PO-P4-A2',
        supplierName: 'Supplier A2',
        items: [],
        subtotal: '150000',
        totalAmount: '150000',
        paidAmount: '0',
        remainingDebt: '150000',
        paymentMethod: 'TRANSFER',
        paymentStatus: 'UNPAID',
        receivingStatus: 'PENDING',
        transactionStatus: 'ACTIVE',
        createdById: 'usr-p4-owner-a',
        createdByName: 'Owner A',
        version: 1
      },
      {
        id: 'pur-p4-b1',
        tenantId: 'tenant-p4-b',
        outletId: 'outlet-p4-b1',
        purchaseNumber: 'PO-P4-B1',
        supplierName: 'Supplier B1',
        items: [],
        subtotal: '200000',
        totalAmount: '200000',
        paidAmount: '0',
        remainingDebt: '200000',
        paymentMethod: 'TRANSFER',
        paymentStatus: 'UNPAID',
        receivingStatus: 'PENDING',
        transactionStatus: 'ACTIVE',
        createdById: 'usr-p4-owner-b',
        createdByName: 'Owner B',
        version: 1
      }
    ]);
  });

  const ownerAToken = generateToken({
    userId: 'usr-p4-owner-a',
    tenantId: 'tenant-p4-a',
    role: 'OWNER',
    email: 'owner.p4.a@gmail.com',
    name: 'Owner A',
    assignedOutletIds: ['outlet-p4-a1', 'outlet-p4-a2'],
    tokenVersion: 1
  });
  const adminA1Token = generateToken({
    userId: 'usr-p4-admin-a1',
    tenantId: 'tenant-p4-a',
    role: 'ADMIN',
    email: 'admin.p4.a1@gmail.com',
    name: 'Admin A1',
    assignedOutletIds: ['outlet-p4-a1'],
    tokenVersion: 1
  });
  const adminEmptyToken = generateToken({
    userId: 'usr-p4-admin-empty',
    tenantId: 'tenant-p4-a',
    role: 'ADMIN',
    email: 'admin.p4.empty@gmail.com',
    name: 'Admin Empty',
    assignedOutletIds: [],
    tokenVersion: 1
  });
  const cashierA1Token = generateToken({
    userId: 'usr-p4-cashier-a1',
    tenantId: 'tenant-p4-a',
    role: 'KARYAWAN',
    email: 'cashier.p4.a1@gmail.com',
    name: 'Cashier A1',
    assignedOutletIds: ['outlet-p4-a1'],
    tokenVersion: 1
  });
  const cashierEmptyToken = generateToken({
    userId: 'usr-p4-cashier-empty',
    tenantId: 'tenant-p4-a',
    role: 'KARYAWAN',
    email: 'cashier.p4.empty@gmail.com',
    name: 'Cashier Empty',
    assignedOutletIds: [],
    tokenVersion: 1
  });
  const ownerBToken = generateToken({
    userId: 'usr-p4-owner-b',
    tenantId: 'tenant-p4-b',
    role: 'OWNER',
    email: 'owner.p4.b@gmail.com',
    name: 'Owner B',
    assignedOutletIds: ['outlet-p4-b1'],
    tokenVersion: 1
  });

  return {
    ownerAToken,
    adminA1Token,
    adminEmptyToken,
    cashierA1Token,
    cashierEmptyToken,
    ownerBToken
  };
}

// =========================================================================
// 1. Fail-Closed 503 Behavior (Zero localStore Fallback in Production/Runtime)
// =========================================================================
test('FASE 4 — Fail-closed HTTP 503 DATABASE_UNAVAILABLE saat koneksi DB tidak tersedia (tanpa fallback localStore)', async () => {
  const tokens = await seedPhase4Fixture();
  await withServer(async (baseUrl) => {
    // Warm auth cache once, then drop DB to test BOTH middleware AND route handlers failing closed
    const warmRes = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${tokens.ownerAToken}` }
    });
    assert.equal(warmRes.status, 200);

    setDbForTesting(null);
    try {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 503);
      const healthBody = await healthRes.json();
      assert.equal(healthBody.status, 'DEGRADED');

      const protectedUrls = [
        '/api/products',
        '/api/ingredients',
        '/api/shifts/active',
        '/api/transactions/sales',
        '/api/sync/pull'
      ];

      // 1a. Warm cache hits repository layer -> must fail-closed 503
      for (const path of protectedUrls) {
        const res = await fetch(`${baseUrl}${path}`, {
          headers: { Authorization: `Bearer ${tokens.ownerAToken}` }
        });
        assert.equal(res.status, 503, `${path} must return 503 when DB is unavailable`);
        const body = await res.json();
        assert.equal(body.code, 'DATABASE_UNAVAILABLE');
      }

      // 1b. Cold cache hits authenticateToken -> must fail-closed 503 (never fall back to localStore)
      invalidateUserAuthCache();
      const coldAuthRes = await fetch(`${baseUrl}/api/products`, {
        headers: { Authorization: `Bearer ${tokens.ownerAToken}` }
      });
      assert.equal(coldAuthRes.status, 503);
      const coldAuthBody = await coldAuthRes.json();
      assert.equal(coldAuthBody.code, 'DATABASE_UNAVAILABLE');
    } finally {
      bindTestDb();
      invalidateUserAuthCache();
    }
  });
});

// =========================================================================
// 2. Layer-2 PostgreSQL Row-Level Security (FORCE RLS + app.tenant_id / app.bypass_rls)
// =========================================================================
test('FASE 4 — PostgreSQL Row-Level Security (Layer-2) mengisolasi baris antar tenant dengan SET LOCAL ROLE rls_tester', async () => {
  await seedPhase4Fixture();
  const pglite = getTestPglite();
  assert.ok(pglite, 'PGlite client must be initialized');

  // 2a. Scoped to tenant-p4-a: only Tenant A rows visible across orders/products/ingredients/outlets
  await pglite.exec('BEGIN');
  try {
    await pglite.exec(`
      SET LOCAL ROLE rls_tester;
      SELECT set_config('app.tenant_id', 'tenant-p4-a', true), set_config('app.bypass_rls', 'off', true);
    `);

    const visibleOrders = await pglite.query<{ id: string; tenant_id: string }>(
      'SELECT id, tenant_id FROM orders ORDER BY id'
    );
    assert.deepEqual(
      visibleOrders.rows.map((r) => r.id),
      ['ord-p4-a1', 'ord-p4-a2']
    );

    const visibleProducts = await pglite.query<{ id: string }>(
      'SELECT id FROM products ORDER BY id'
    );
    assert.deepEqual(
      visibleProducts.rows.map((r) => r.id),
      ['prd-p4-a1', 'prd-p4-a2']
    );

    // Cross-tenant INSERT must fail RLS WITH CHECK policy (42501)
    await assert.rejects(
      async () => {
        await pglite.query(
          `INSERT INTO products (id, tenant_id, outlet_id, name, category, base_price)
           VALUES ('prd-rls-forged', 'tenant-p4-b', 'outlet-p4-b1', 'Forged', 'Coffee', 10000)`
        );
      },
      (err: any) => err?.code === '42501' || /row-level security/i.test(String(err?.message))
    );
  } finally {
    await pglite.exec('ROLLBACK');
  }

  // 2b. Empty app.tenant_id with bypass_rls='off' returns 0 rows (fail-closed RLS)
  await pglite.exec('BEGIN');
  try {
    await pglite.exec(`
      SET LOCAL ROLE rls_tester;
      SELECT set_config('app.tenant_id', '', true), set_config('app.bypass_rls', 'off', true);
    `);
    const zeroOrders = await pglite.query('SELECT id FROM orders');
    assert.equal(zeroOrders.rows.length, 0, 'Empty app.tenant_id must see 0 tenant-scoped rows');
  } finally {
    await pglite.exec('ROLLBACK');
  }

  // 2c. System bypass mode (app.bypass_rls='on') sees all tenants
  await pglite.exec('BEGIN');
  try {
    await pglite.exec(`
      SET LOCAL ROLE rls_tester;
      SELECT set_config('app.tenant_id', '', true), set_config('app.bypass_rls', 'on', true);
    `);
    const allOrders = await pglite.query('SELECT id FROM orders');
    assert.equal(allOrders.rows.length, 3);
  } finally {
    await pglite.exec('ROLLBACK');
  }
});

// =========================================================================
// 3. Parallel Race Conditions (Stock Deduction, Open Shift, Close Shift)
// =========================================================================
test('FASE 4 — Race Condition: 5 order paralel memotong stok akurat tanpa lost-update, serta open-shift & close-shift paralel terproteksi lock', async () => {
  const tokens = await seedPhase4Fixture();

  await withServer(async (baseUrl) => {
    // 3a. Concurrent POST /api/shifts/open for the same (tenant, outlet, employee)
    const [openRes1, openRes2] = await Promise.all([
      fetch(`${baseUrl}/api/shifts/open`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokens.cashierA1Token}`
        },
        body: JSON.stringify({ outletId: 'outlet-p4-a1', openingCash: 250000 })
      }),
      fetch(`${baseUrl}/api/shifts/open`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokens.cashierA1Token}`
        },
        body: JSON.stringify({ outletId: 'outlet-p4-a1', openingCash: 250000 })
      })
    ]);

    const openStatuses = [openRes1.status, openRes2.status].sort((a, b) => a - b);
    assert.deepEqual(
      openStatuses,
      [201, 409],
      'Exactly one concurrent open-shift must succeed (201) and the second must conflict (409)'
    );

    const openedBody = await (openRes1.status === 201 ? openRes1 : openRes2).json();
    const openedShiftId = openedBody.shift.id as string;

    const openShiftsInDb = await withSystemTransaction(async (tx) =>
      tx
        .select()
        .from(schema.cashShifts)
        .where(eq(schema.cashShifts.employeeId, 'usr-p4-cashier-a1'))
    );
    assert.equal(openShiftsInDb.length, 1, 'Database must contain exactly 1 shift record');
    assert.equal(openShiftsInDb[0]?.status, 'OPEN');

    // 3b. 5 Concurrent POST /api/sync ORDER requests deducting Beans A1 (start=1000g, 150g/cup -> expected=250g)
    const orderResponses = await Promise.all(
      [1, 2, 3, 4, 5].map((idx) =>
        fetch(`${baseUrl}/api/sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokens.cashierA1Token}`
          },
          body: JSON.stringify({
            items: [
              {
                id: `obx-race-${idx}`,
                tenantId: 'tenant-p4-a',
                type: 'ORDER',
                payload: {
                  id: `ord-race-${idx}`,
                  tenantId: 'tenant-p4-a',
                  outletId: 'outlet-p4-a1',
                  employeeId: 'usr-p4-cashier-a1',
                  employeeName: 'Cashier A1',
                  shiftId: openedShiftId,
                  orderNumber: `INV-RACE-${idx}`,
                  orderType: 'DINE_IN',
                  items: [
                    {
                      id: `oi-race-${idx}`,
                      productId: 'prd-p4-a1',
                      productName: 'Espresso A1',
                      unitPrice: 20000,
                      quantity: 1,
                      itemTotal: 20000,
                      itemHPP: 30000
                    }
                  ],
                  subtotal: 20000,
                  discountAmount: 0,
                  taxAmount: 0,
                  serviceChargeAmount: 0,
                  totalAmount: 20000,
                  totalHPP: 30000,
                  netProfit: -10000,
                  paymentMethod: 'CASH',
                  paymentStatus: 'PAID',
                  createdAt: new Date().toISOString()
                }
              }
            ]
          })
        })
      )
    );

    for (const res of orderResponses) {
      assert.equal(res.status, 200, 'All 5 parallel ORDER sync calls must succeed cleanly');
    }

    const beansAfterRace = await withSystemTransaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(schema.ingredients)
        .where(eq(schema.ingredients.id, 'ing-p4-a1'))
        .limit(1);
      return row;
    });
    assert.equal(
      Number(beansAfterRace?.currentStock),
      250,
      '5 parallel orders consuming 150g each from 1000g must result in exactly 250g without lost updates'
    );

    // 3c. Concurrent POST /api/shifts/close for the same shiftId
    // Expected cash after openingCash 250.000 + 5 CASH orders @ 20.000 = 350.000
    const [closeRes1, closeRes2] = await Promise.all([
      fetch(`${baseUrl}/api/shifts/close`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokens.cashierA1Token}`
        },
        body: JSON.stringify({
          shiftId: openedShiftId,
          actualCash: 350000,
          closingNotes: 'Tutup shift paralel 1'
        })
      }),
      fetch(`${baseUrl}/api/shifts/close`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokens.cashierA1Token}`
        },
        body: JSON.stringify({
          shiftId: openedShiftId,
          actualCash: 350000,
          closingNotes: 'Tutup shift paralel 2'
        })
      })
    ]);

    const closeStatuses = [closeRes1.status, closeRes2.status].sort((a, b) => a - b);
    assert.equal(closeStatuses[0], 200, 'One concurrent close-shift must succeed (200)');
    assert.ok(
      closeStatuses[1] === 400 || closeStatuses[1] === 409,
      `Second concurrent close-shift must fail (400/409), got ${closeStatuses[1]}`
    );

    const closedShiftInDb = await withSystemTransaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(schema.cashShifts)
        .where(eq(schema.cashShifts.id, openedShiftId))
        .limit(1);
      return row;
    });
    assert.equal(closedShiftInDb?.status, 'CLOSED');
    assert.equal(Number(closedShiftInDb?.expectedCash), 350000);
    assert.equal(Number(closedShiftInDb?.cashVariance), 0);
  });
});

// =========================================================================
// 4. Exhaustive Cross-Tenant & Cross-Outlet IDOR Isolation (Products, Ingredients, Shifts, Transactions, Sync)
// =========================================================================
test('FASE 4 — Isolasi lintas tenant, isolasi antar outlet, anti-IDOR, dan pembatasan assignedOutletIds kosong pada seluruh grup endpoint', async () => {
  const tokens = await seedPhase4Fixture();

  await withServer(async (baseUrl) => {
    // --- A. PRODUCTS ---
    // Cross-tenant update/delete -> 403/404
    const crossUpdateProd = await fetch(`${baseUrl}/api/products/prd-p4-a1/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ownerBToken}` },
      body: JSON.stringify({ name: 'Hijacked' })
    });
    assert.ok([403, 404].includes(crossUpdateProd.status));

    // Admin A1 cannot access Outlet A2 products or create in Outlet A2
    const adminA1CrossOutletList = await fetch(`${baseUrl}/api/products?outletId=outlet-p4-a2`, {
      headers: { Authorization: `Bearer ${tokens.adminA1Token}` }
    });
    assert.equal(adminA1CrossOutletList.status, 403);

    const adminA1CrossCreate = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.adminA1Token}` },
      body: JSON.stringify({
        outletId: 'outlet-p4-a2',
        name: 'Illegal A2',
        category: 'Espresso Based',
        basePrice: 15000
      })
    });
    assert.equal(adminA1CrossCreate.status, 403);

    // Admin with empty assignedOutletIds sees 0 products (no leak!)
    const emptyAdminProds = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${tokens.adminEmptyToken}` }
    });
    assert.equal(emptyAdminProds.status, 200);
    assert.deepEqual((await emptyAdminProds.json()).products, []);

    // --- B. INGREDIENTS ---
    // Owner B cannot restock Tenant A ingredient
    const crossRestock = await fetch(`${baseUrl}/api/ingredients/ing-p4-a1/restock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ownerBToken}` },
      body: JSON.stringify({ amount: 500 })
    });
    assert.equal(crossRestock.status, 404);

    // Admin A1 cannot restock/adjust Outlet A2 ingredient
    const adminA1RestockA2 = await fetch(`${baseUrl}/api/ingredients/ing-p4-a2/restock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.adminA1Token}` },
      body: JSON.stringify({ amount: 100 })
    });
    assert.equal(adminA1RestockA2.status, 403);

    const emptyAdminIngs = await fetch(`${baseUrl}/api/ingredients`, {
      headers: { Authorization: `Bearer ${tokens.adminEmptyToken}` }
    });
    assert.equal(emptyAdminIngs.status, 200);
    assert.deepEqual((await emptyAdminIngs.json()).ingredients, []);

    // --- C. SHIFTS ---
    // Cashier A1 cannot open shift on Outlet A2
    const crossOutletShiftOpen = await fetch(`${baseUrl}/api/shifts/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.cashierA1Token}` },
      body: JSON.stringify({ outletId: 'outlet-p4-a2', openingCash: 100000 })
    });
    assert.equal(crossOutletShiftOpen.status, 403);

    // Owner A opens shift on A1, Owner B tries to close it -> 404/403
    const ownerAOpenRes = await fetch(`${baseUrl}/api/shifts/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ownerAToken}` },
      body: JSON.stringify({ outletId: 'outlet-p4-a1', openingCash: 100000 })
    });
    assert.equal(ownerAOpenRes.status, 201);
    const shiftA1Id = (await ownerAOpenRes.json()).shift.id as string;

    const ownerBCloseA1 = await fetch(`${baseUrl}/api/shifts/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ownerBToken}` },
      body: JSON.stringify({ shiftId: shiftA1Id, actualCash: 100000 })
    });
    assert.ok([403, 404].includes(ownerBCloseA1.status));

    // --- D. TRANSACTIONS (SALES, PURCHASES, PURCHASE PAYMENTS IDOR FIX) ---
    // Admin A1 cannot read Outlet A2 sale, nor record payment on Outlet A2 purchase (IDOR fixed!)
    const adminA1SaleA2 = await fetch(`${baseUrl}/api/transactions/sales/ord-p4-a2`, {
      headers: { Authorization: `Bearer ${tokens.adminA1Token}` }
    });
    assert.equal(adminA1SaleA2.status, 403);

    const adminA1PurchaseA2 = await fetch(`${baseUrl}/api/transactions/purchases/pur-p4-a2`, {
      headers: { Authorization: `Bearer ${tokens.adminA1Token}` }
    });
    assert.equal(adminA1PurchaseA2.status, 403);

    const adminA1PayPurchaseA2 = await fetch(`${baseUrl}/api/transactions/purchases/pur-p4-a2/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.adminA1Token}` },
      body: JSON.stringify({ amount: 10000, paymentMethod: 'TRANSFER' })
    });
    assert.equal(
      adminA1PayPurchaseA2.status,
      403,
      'ADMIN assigned only to outlet-a1 must be blocked (403) from paying purchase on outlet-a2'
    );

    // Owner B cannot pay Tenant A purchase
    const ownerBPayPurchaseA1 = await fetch(`${baseUrl}/api/transactions/purchases/pur-p4-a1/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ownerBToken}` },
      body: JSON.stringify({ amount: 10000, paymentMethod: 'TRANSFER' })
    });
    assert.equal(ownerBPayPurchaseA1.status, 404);

    // Users with assignedOutletIds: [] must see EMPTY sales & purchases (never all tenant outlets)
    const emptyCashierSales = await fetch(`${baseUrl}/api/transactions/sales`, {
      headers: { Authorization: `Bearer ${tokens.cashierEmptyToken}` }
    });
    assert.equal(emptyCashierSales.status, 200);
    assert.deepEqual((await emptyCashierSales.json()).sales, []);

    const emptyAdminPurchases = await fetch(`${baseUrl}/api/transactions/purchases`, {
      headers: { Authorization: `Bearer ${tokens.adminEmptyToken}` }
    });
    assert.equal(emptyAdminPurchases.status, 200);
    assert.deepEqual((await emptyAdminPurchases.json()).purchases, []);

    // --- E. SYNC PUSH & PULL ---
    // Cross-tenant ORDER push -> 403
    const crossSyncOrder = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ownerBToken}` },
      body: JSON.stringify({
        items: [
          {
            id: 'obx-cross-ord',
            tenantId: 'tenant-p4-b',
            type: 'ORDER',
            payload: {
              id: 'ord-cross-hijack',
              outletId: 'outlet-p4-a1',
              subtotal: 10000,
              totalAmount: 10000,
              items: [{ productId: 'prd-p4-a1', productName: 'Espresso', quantity: 1, unitPrice: 10000 }]
            }
          }
        ]
      })
    });
    assert.equal(crossSyncOrder.status, 403);

    // Cross-outlet ASSET movement where asset belongs to outlet-a1 but payload claims outlet-a2 -> 403
    const mismatchAssetRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ownerAToken}` },
      body: JSON.stringify({
        items: [
          {
            id: 'obx-asset-mismatch',
            tenantId: 'tenant-p4-a',
            type: 'INVENTORY_ASSET_MOVEMENT',
            payload: {
              id: 'amvt-mismatch',
              outletId: 'outlet-p4-a2',
              assetId: 'ast-p4-a1',
              type: 'MASUK',
              quantity: 2,
              reason: 'Mismatch outlet test'
            }
          }
        ]
      })
    });
    assert.equal(mismatchAssetRes.status, 403);

    // Cross-tenant pull ?tenantId=tenant-p4-a by ownerB -> 403
    const crossPullRes = await fetch(`${baseUrl}/api/sync/pull?tenantId=tenant-p4-a`, {
      headers: { Authorization: `Bearer ${tokens.ownerBToken}` }
    });
    assert.equal(crossPullRes.status, 403);

    // Cross-outlet pull ?outletId=outlet-p4-a2 by adminA1 -> 403
    const adminA1PullA2 = await fetch(`${baseUrl}/api/sync/pull?outletId=outlet-p4-a2`, {
      headers: { Authorization: `Bearer ${tokens.adminA1Token}` }
    });
    assert.equal(adminA1PullA2.status, 403);

    // Empty assignedOutletIds pull returns empty arrays for tenant entities
    const emptyAdminPull = await fetch(`${baseUrl}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${tokens.adminEmptyToken}` }
    });
    assert.equal(emptyAdminPull.status, 200);
    const emptyPullBody = await emptyAdminPull.json();
    assert.deepEqual(emptyPullBody.outlets, []);
    assert.deepEqual(emptyPullBody.products, []);
    assert.deepEqual(emptyPullBody.ingredients, []);
    assert.deepEqual(emptyPullBody.orders, []);
    assert.deepEqual(emptyPullBody.inventoryAssets, []);
  });
});
