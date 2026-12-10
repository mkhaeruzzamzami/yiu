import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { createApp } from '../../../server';
import { setDbForTesting } from '../db';
import { resetTestDatabase, bindTestDb, getTestDrizzle } from '../db/testDb';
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

async function getIngredientFromDb(id: string) {
  return withSystemTransaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.ingredients)
      .where(eq(schema.ingredients.id, id))
      .limit(1);
    return row || null;
  });
}

async function getOrderFromDb(id: string) {
  return withSystemTransaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.id, id))
      .limit(1);
    return row || null;
  });
}

async function countTransactionAuditTrails(): Promise<number> {
  return withSystemTransaction(async (tx) => {
    const rows = await tx.select({ id: schema.transactionAuditTrails.id }).from(schema.transactionAuditTrails);
    return rows.length;
  });
}

async function seedMultiTenantFixture() {
  await resetTestDatabase();
  resetOwnerPasswordRateLimitForTesting();
  invalidateUserAuthCache();

  const ownerAPassword = 'OwnerA#Strong2026!';
  const ownerBPassword = 'OwnerB#Strong2026!';
  const cashierAPin = '1234';

  const ownerAHash = await bcrypt.hash(ownerAPassword, 8);
  const ownerBHash = await bcrypt.hash(ownerBPassword, 8);
  const cashierAHash = await bcrypt.hash('CashierPass123!', 8);
  const ownerAPinHash = await bcrypt.hash('9999', 8);
  const cashierAPinHash = await bcrypt.hash(cashierAPin, 8);
  const ownerBPinHash = await bcrypt.hash('8888', 8);
  const expiresAt = new Date(Date.now() + 86400000 * 30);

  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.tenants).values([
      {
        id: 'tenant-a',
        name: 'Kopi A',
        ownerId: 'owner-a',
        currency: 'IDR',
        subscriptionTier: 'BUSINESS',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: expiresAt,
        maxOutlets: 5,
        maxEmployees: 20
      },
      {
        id: 'tenant-b',
        name: 'Kopi B',
        ownerId: 'owner-b',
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
        id: 'outlet-a1',
        tenantId: 'tenant-a',
        name: 'Kopi A Pusat',
        code: 'KA-01',
        address: 'Jl. Merdeka 1',
        phone: '0811111111',
        timezone: 'Asia/Jakarta',
        taxPercentage: 0,
        serviceChargePercentage: 0,
        isTaxEnabled: false,
        isServiceChargeEnabled: false,
        receiptFooterMessage: 'Terima kasih'
      },
      {
        id: 'outlet-b1',
        tenantId: 'tenant-b',
        name: 'Kopi B Pusat',
        code: 'KB-01',
        address: 'Jl. Sudirman 2',
        phone: '0822222222',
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
        id: 'owner-a',
        tenantId: 'tenant-a',
        name: 'Owner Kopi A',
        email: 'owner.a@gmail.com',
        phone: '0811000001',
        role: 'OWNER',
        passwordHash: ownerAHash,
        operationalPin: ownerAPinHash,
        assignedOutletIds: ['outlet-a1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'cashier-a',
        tenantId: 'tenant-a',
        name: 'Kasir A',
        email: 'kasir.a@gmail.com',
        phone: '0811000002',
        role: 'KARYAWAN',
        passwordHash: cashierAHash,
        operationalPin: cashierAPinHash,
        assignedOutletIds: ['outlet-a1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'owner-b',
        tenantId: 'tenant-b',
        name: 'Owner Kopi B',
        email: 'owner.b@gmail.com',
        phone: '0822000001',
        role: 'OWNER',
        passwordHash: ownerBHash,
        operationalPin: ownerBPinHash,
        assignedOutletIds: ['outlet-b1'],
        tokenVersion: 1,
        isActive: true
      }
    ]);

    // Ingredient: Espresso Beans (1000 g @ Rp 200/g) & Milk (5000 ml @ Rp 20/ml)
    await tx.insert(schema.ingredients).values([
      {
        id: 'ing-beans-a',
        tenantId: 'tenant-a',
        outletId: 'outlet-a1',
        name: 'Biji Kopi Arabika',
        category: 'COFFEE',
        unit: 'g',
        costPerUnit: '200',
        currentStock: '1000',
        minimumStock: '200',
        supplierName: 'Roastery Nusantara'
      },
      {
        id: 'ing-milk-a',
        tenantId: 'tenant-a',
        outletId: 'outlet-a1',
        name: 'Fresh Milk',
        category: 'MILK',
        unit: 'ml',
        costPerUnit: '20',
        currentStock: '5000',
        minimumStock: '1000',
        supplierName: 'Dairy Farm'
      }
    ]);

    // Product: Es Kopi Susu (uses 20g beans + 150ml milk -> HPP = 4000 + 3000 = 7000, sells for 25000)
    await tx.insert(schema.products).values({
      id: 'prod-latte-a',
      tenantId: 'tenant-a',
      outletId: 'outlet-a1',
      name: 'Es Kopi Susu',
      category: 'COFFEE',
      basePrice: '25000',
      isAvailable: true,
      recipe: {
        id: 'rec-latte-a',
        productId: 'prod-latte-a',
        totalHPP: 7000,
        items: [
          { ingredientId: 'ing-beans-a', ingredientName: 'Biji Kopi Arabika', amount: 20, unit: 'g', cost: 4000 },
          { ingredientId: 'ing-milk-a', ingredientName: 'Fresh Milk', amount: 150, unit: 'ml', cost: 3000 }
        ]
      }
    });

    // Initial Completed Sale in Tenant A: 2x Es Kopi Susu = Rp 50.000
    await tx.insert(schema.orders).values([
      {
        id: 'ord-a-1',
        tenantId: 'tenant-a',
        outletId: 'outlet-a1',
        employeeId: 'cashier-a',
        employeeName: 'Kasir A',
        shiftId: 'shift-a-1',
        orderNumber: 'INV-A-0001',
        orderType: 'DINE_IN',
        customerName: 'Andi',
        items: [
          {
            id: 'oi-a-1',
            productId: 'prod-latte-a',
            productName: 'Es Kopi Susu',
            basePrice: 25000,
            quantity: 2,
            itemTotal: 50000,
            itemHPP: 7000
          }
        ],
        subtotal: '50000',
        discountAmount: '0',
        taxAmount: '0',
        serviceChargeAmount: '0',
        totalAmount: '50000',
        totalHPP: '14000',
        netProfit: '36000',
        paymentMethod: 'QRIS',
        paymentStatus: 'PAID',
        transactionStatus: 'COMPLETED',
        refundedAmount: '0',
        version: 1
      },
      {
        id: 'ord-b-1',
        tenantId: 'tenant-b',
        outletId: 'outlet-b1',
        employeeId: 'owner-b',
        employeeName: 'Owner Kopi B',
        shiftId: 'shift-b-1',
        orderNumber: 'INV-B-0001',
        orderType: 'TAKEAWAY',
        items: [
          {
            id: 'oi-b-1',
            productId: 'prod-b',
            productName: 'Americano B',
            basePrice: 20000,
            quantity: 1,
            itemTotal: 20000,
            itemHPP: 5000
          }
        ],
        subtotal: '20000',
        discountAmount: '0',
        taxAmount: '0',
        serviceChargeAmount: '0',
        totalAmount: '20000',
        totalHPP: '5000',
        netProfit: '15000',
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        transactionStatus: 'COMPLETED',
        refundedAmount: '0',
        version: 1
      }
    ]);
  });

  const ownerAToken = generateToken({
    userId: 'owner-a',
    tenantId: 'tenant-a',
    role: 'OWNER',
    email: 'owner.a@gmail.com',
    name: 'Owner Kopi A',
    assignedOutletIds: ['outlet-a1'],
    tokenVersion: 1
  });
  const cashierAToken = generateToken({
    userId: 'cashier-a',
    tenantId: 'tenant-a',
    role: 'KARYAWAN',
    email: 'kasir.a@gmail.com',
    name: 'Kasir A',
    assignedOutletIds: ['outlet-a1'],
    tokenVersion: 1
  });
  const ownerBToken = generateToken({
    userId: 'owner-b',
    tenantId: 'tenant-b',
    role: 'OWNER',
    email: 'owner.b@gmail.com',
    name: 'Owner Kopi B',
    assignedOutletIds: ['outlet-b1'],
    tokenVersion: 1
  });

  return {
    ownerAPassword,
    ownerBPassword,
    cashierAPin,
    ownerAToken,
    cashierAToken,
    ownerBToken
  };
}

// =========================================================================
// QA #1 & #14: Multi-Tenant Isolation (Owner only sees own tenant, cross-tenant blocked)
// =========================================================================
test('QA #1 & #14 — Owner hanya dapat mengakses transaksi tenant sendiri; akses lintas tenant diblokir', async () => {
  const fx = await seedMultiTenantFixture();
  await withServer(async (baseUrl) => {
    // Owner A lists sales -> only sees INV-A-0001
    const resA = await fetch(`${baseUrl}/api/transactions/sales`, {
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(resA.status, 200);
    const dataA = await resA.json();
    assert.equal(dataA.sales.length, 1);
    assert.equal(dataA.sales[0].orderNumber, 'INV-A-0001');

    // Owner B tries to read Tenant A's sale detail -> 404
    const crossDetail = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1`, {
      headers: { Authorization: `Bearer ${fx.ownerBToken}` }
    });
    assert.equal(crossDetail.status, 404);

    // Owner B tries to correct Tenant A's sale -> 404
    const crossCorrect = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerBToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerBPassword,
        reason: 'Percobaan akses lintas tenant',
        expectedVersion: 1,
        items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 1, unitPrice: 25000 }]
      })
    });
    assert.equal(crossCorrect.status, 404);
  });
});

// =========================================================================
// QA #2: Cashier cannot edit/void/refund/view audit trails
// =========================================================================
test('QA #2 — Kasir tidak dapat mengedit, void, refund transaksi, atau mengakses Audit Trail', async () => {
  const fx = await seedMultiTenantFixture();
  await withServer(async (baseUrl) => {
    const editRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Kasir mencoba koreksi sendiri',
        expectedVersion: 1,
        items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 1, unitPrice: 25000 }]
      })
    });
    assert.equal(editRes.status, 403);

    const voidRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Kasir mencoba void'
      })
    });
    assert.equal(voidRes.status, 403);

    const auditRes = await fetch(`${baseUrl}/api/transactions/audit-trails`, {
      headers: { Authorization: `Bearer ${fx.cashierAToken}` }
    });
    assert.equal(auditRes.status, 403);
  });
});

// =========================================================================
// QA #3, #5: Wrong password / PIN kasir rejected + Rate limiting + Missing reason rejected
// =========================================================================
test('QA #3 & #5 — Password Owner salah/PIN ditolak, rate limit aktif (429), alasan kosong ditolak (400)', async () => {
  const fx = await seedMultiTenantFixture();
  await withServer(async (baseUrl) => {
    // Missing/short reason with valid password -> 400
    const noReasonRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'ok',
        expectedVersion: 1,
        items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 1, unitPrice: 25000 }]
      })
    });
    assert.equal(noReasonRes.status, 400);

    // Using Cashier PIN or Owner PIN instead of account password -> 403
    for (let attempt = 1; attempt <= 5; attempt++) {
      const badPassRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fx.ownerAToken}`
        },
        body: JSON.stringify({
          ownerPassword: attempt === 1 ? fx.cashierAPin : 'WrongPassword!',
          reason: 'Alasan valid untuk uji password salah',
          expectedVersion: 1,
          items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 1, unitPrice: 25000 }]
        })
      });
      assert.equal(badPassRes.status, 403);
    }

    // 6th attempt triggers persistent rate limiting -> 429
    const lockedRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Percobaan saat terkunci rate limit',
        expectedVersion: 1,
        items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 1, unitPrice: 25000 }]
      })
    });
    assert.equal(lockedRes.status, 429);
  });
});

// =========================================================================
// QA #4, #6, #7, #12: Valid Owner correction -> stock adjusted via recipe, payment reconciled,
// immutable Audit Trail written (without password), idempotency + optimistic lock enforced
// =========================================================================
test('QA #4, #6, #7 & #12 — Koreksi valid oleh Owner memperbarui stok, mencatat Audit Trail immutable, & menolak duplikasi/versi usang', async () => {
  const fx = await seedMultiTenantFixture();
  await withServer(async (baseUrl) => {
    const idemKey = 'idem-correct-001';
    // Correct qty from 2 cups -> 3 cups (+1 cup = -20g beans, -150ml milk, +Rp 25.000)
    const res = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Pelanggan tambah 1 cup Es Kopi Susu pada struk yang sama',
        expectedVersion: 1,
        idempotencyKey: idemKey,
        items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 3, unitPrice: 25000 }],
        discountAmount: 0,
        paymentMethod: 'QRIS'
      })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.sale.totalAmount, 75000);
    assert.ok(
      body.sale.transactionStatus === 'EDITED' || body.sale.transactionStatus === 'CORRECTED',
      `Status seharusnya EDITED/CORRECTED, aktual: ${body.sale.transactionStatus}`
    );
    assert.equal(body.sale.version, 2);
    assert.equal(body.paymentDelta, 25000);

    // Ensure password never appears in API response
    assert.ok(!JSON.stringify(body).includes(fx.ownerAPassword), 'Password tidak boleh muncul di respons API');

    // Verify recipe-based stock deduction in real PostgreSQL: beans 1000 -> 980, milk 5000 -> 4850
    const beans = await getIngredientFromDb('ing-beans-a');
    const milk = await getIngredientFromDb('ing-milk-a');
    assert.equal(Number(beans?.currentStock), 980);
    assert.equal(Number(milk?.currentStock), 4850);

    // Verify Audit Trail created & contains no password
    const auditRes = await fetch(`${baseUrl}/api/transactions/audit-trails`, {
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(auditRes.status, 200);
    const auditBody = await auditRes.json();
    assert.ok(auditBody.auditTrails.some((a: any) => a.activityType === 'EDIT' && a.transactionId === 'ord-a-1'));
    assert.ok(auditBody.auditTrails.some((a: any) => a.activityType === 'STOCK_ADJUSTMENT' && a.transactionId === 'ord-a-1'));
    assert.ok(!JSON.stringify(auditBody).includes(fx.ownerAPassword), 'Password tidak boleh tersimpan di Audit Trail');

    // Audit trail is immutable -> DELETE/PUT returns 405
    const delAudit = await fetch(`${baseUrl}/api/transactions/audit-trails/${auditBody.auditTrails[0].id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(delAudit.status, 405);

    // Duplicate idempotencyKey rejected -> 409
    const dupRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Kirim ulang request duplikat',
        expectedVersion: 2,
        idempotencyKey: idemKey,
        items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 4, unitPrice: 25000 }]
      })
    });
    assert.equal(dupRes.status, 409);

    // Stale expectedVersion (1 while current is 2) rejected -> 409
    const staleRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Uji optimistic locking versi usang',
        expectedVersion: 1,
        idempotencyKey: 'idem-correct-002',
        items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 2, unitPrice: 25000 }]
      })
    });
    assert.equal(staleRes.status, 409);
  });
});

// =========================================================================
// QA #8 & #11: Purchase creation does NOT add stock; Goods receipt adds stock & weighted avg HPP;
// Purchase correction adjusts inventory value/HPP; Partial payment stays PARTIAL until full
// =========================================================================
test('QA #8 & #11 — Pembelian tidak menambah stok sampai diterima; koreksi harga memperbarui HPP; pembayaran sebagian tetap PARTIAL', async () => {
  const fx = await seedMultiTenantFixture();
  await withServer(async (baseUrl) => {
    const initialBeans = await getIngredientFromDb('ing-beans-a');
    assert.equal(Number(initialBeans?.currentStock), 1000);

    // 1. Create Purchase: 1000g Biji Kopi @ Rp 300/g = Rp 300.000, DP = Rp 100.000
    const createRes = await fetch(`${baseUrl}/api/transactions/purchases`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-a1',
        supplierName: 'PT Kopi Nusantara',
        supplierInvoiceNumber: 'SUP-INV-01',
        items: [
          { ingredientId: 'ing-beans-a', quantity: 1000, unit: 'g', unitPrice: 300 }
        ],
        initialPaidAmount: 100000,
        paymentMethod: 'TRANSFER',
        idempotencyKey: 'pur-create-01'
      })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    const purchaseId = created.purchase.id;
    const purchaseItemId = created.purchase.items[0].id;

    // Stock MUST NOT increase on purchase creation!
    const beansAfterCreate = await getIngredientFromDb('ing-beans-a');
    assert.equal(Number(beansAfterCreate?.currentStock), 1000);
    assert.equal(created.purchase.receivingStatus, 'PENDING');
    assert.equal(created.purchase.paymentStatus, 'PARTIAL');
    assert.equal(created.purchase.remainingDebt, 200000);

    // 2. Receive full 1000g -> stock becomes 2000g, weighted avg costPerUnit = (1000*200 + 1000*300)/2000 = 250
    const receiveRes = await fetch(`${baseUrl}/api/transactions/purchases/${purchaseId}/receive`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        items: [{ purchaseItemId, receivedQuantity: 1000 }],
        notes: 'Barang diterima penuh',
        idempotencyKey: 'pur-recv-01'
      })
    });
    assert.equal(receiveRes.status, 200);
    const recvBody = await receiveRes.json();
    assert.equal(recvBody.purchase.receivingStatus, 'RECEIVED');

    const beansAfterRecv = await getIngredientFromDb('ing-beans-a');
    assert.equal(Number(beansAfterRecv?.currentStock), 2000);
    assert.equal(Number(beansAfterRecv?.costPerUnit), 250);

    // 3. Partial payment Rp 50.000 -> total paid Rp 150.000, still PARTIAL (NOT PAID), debt Rp 150.000
    const pay1Res = await fetch(`${baseUrl}/api/transactions/purchases/${purchaseId}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        amount: 50000,
        paymentMethod: 'TRANSFER',
        reference: 'TRF-02',
        idempotencyKey: 'pur-pay-02'
      })
    });
    assert.equal(pay1Res.status, 201);
    const pay1Body = await pay1Res.json();
    assert.equal(pay1Body.purchase.paymentStatus, 'PARTIAL');
    assert.equal(pay1Body.purchase.paidAmount, 150000);
    assert.equal(pay1Body.purchase.remainingDebt, 150000);

    // 4. Owner corrects unit price from Rp 300 -> Rp 400 (+Rp 100/g on 1000g received -> total inventory value increases by 100.000 -> costPerUnit = (2000*250 + 100000)/2000 = 300)
    const corrPurRes = await fetch(`${baseUrl}/api/transactions/purchases/${purchaseId}/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Penyesuaian harga sesuai faktur final supplier',
        expectedVersion: pay1Body.purchase.version,
        supplierName: 'PT Kopi Nusantara',
        discountAmount: 0,
        taxAmount: 0,
        items: [
          { id: purchaseItemId, ingredientId: 'ing-beans-a', quantity: 1000, unit: 'g', unitPrice: 400 }
        ],
        idempotencyKey: 'pur-corr-01'
      })
    });
    assert.equal(corrPurRes.status, 200);
    const corrPurBody = await corrPurRes.json();
    assert.equal(corrPurBody.purchase.totalAmount, 400000);
    assert.equal(corrPurBody.purchase.paidAmount, 150000); // Payment history preserved!
    assert.equal(corrPurBody.purchase.remainingDebt, 250000);
    const beansAfterCorr = await getIngredientFromDb('ing-beans-a');
    assert.equal(Number(beansAfterCorr?.costPerUnit), 300);

    // 5. Final payment Rp 250.000 -> status becomes PAID, history has 3 payment rows
    const pay2Res = await fetch(`${baseUrl}/api/transactions/purchases/${purchaseId}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        amount: 250000,
        paymentMethod: 'TRANSFER',
        reference: 'TRF-FINAL',
        idempotencyKey: 'pur-pay-03'
      })
    });
    assert.equal(pay2Res.status, 201);
    const pay2Body = await pay2Res.json();
    assert.equal(pay2Body.purchase.paymentStatus, 'PAID');
    assert.equal(pay2Body.purchase.remainingDebt, 0);
    assert.equal(pay2Body.purchase.payments.length, 3);
  });
});

// =========================================================================
// QA #9, #10 & #15: Pending vs Completed Partial Refund, Void retains history & blocks re-edit,
// Financial summary excludes voided & deducts refunded accurately without double-counting
// =========================================================================
test('QA #9, #10 & #15 — Refund sebagian (Pending vs Selesai), Void menolak edit ulang, & Laporan Keuangan tetap akurat', async () => {
  const fx = await seedMultiTenantFixture();

  // Add a second order (Rp 30.000) to test Void alongside Partial Refund on ord-a-1
  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.orders).values({
      id: 'ord-a-2',
      tenantId: 'tenant-a',
      outletId: 'outlet-a1',
      employeeId: 'cashier-a',
      employeeName: 'Kasir A',
      shiftId: 'shift-a-1',
      orderNumber: 'INV-A-0002',
      orderType: 'TAKEAWAY',
      items: [
        {
          id: 'oi-a-2',
          productId: 'prod-latte-a',
          productName: 'Es Kopi Susu',
          basePrice: 30000,
          quantity: 1,
          itemTotal: 30000,
          itemHPP: 7000
        }
      ],
      subtotal: '30000',
      discountAmount: '0',
      taxAmount: '0',
      serviceChargeAmount: '0',
      totalAmount: '30000',
      totalHPP: '7000',
      netProfit: '23000',
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      transactionStatus: 'COMPLETED',
      refundedAmount: '0',
      version: 1
    });
  });

  await withServer(async (baseUrl) => {
    // 1. Create PENDING partial refund of Rp 15.000 on ord-a-1 -> order refundedAmount stays 0 until completed!
    const pendingRefundRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/refund`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Refund sebagian menunggu transfer bank',
        amount: 15000,
        method: 'TRANSFER',
        markCompleted: false,
        restockItems: false,
        expectedVersion: 1,
        idempotencyKey: 'rf-pending-1'
      })
    });
    assert.equal(pendingRefundRes.status, 201);
    const pendingBody = await pendingRefundRes.json();
    assert.equal(pendingBody.refund.status, 'PENDING');
    assert.equal(pendingBody.sale.refundedAmount, 0);
    assert.equal(pendingBody.sale.transactionStatus, 'COMPLETED');

    // 2. Confirm funds disbursed -> refundedAmount becomes 15000, status becomes PARTIALLY_REFUNDED
    const completeRes = await fetch(
      `${baseUrl}/api/transactions/sales/ord-a-1/refunds/${pendingBody.refund.id}/complete`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fx.ownerAToken}`
        },
        body: JSON.stringify({ ownerPassword: fx.ownerAPassword })
      }
    );
    assert.equal(completeRes.status, 200);
    const completeBody = await completeRes.json();
    assert.equal(completeBody.sale.refundedAmount, 15000);
    assert.equal(completeBody.sale.transactionStatus, 'PARTIALLY_REFUNDED');

    // 3. Void ord-a-2 (Rp 30.000) -> remains in history, marked VOIDED, cannot be edited afterward
    const voidRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-2/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Pembatalan transaksi duplikat',
        expectedVersion: 1,
        restockIngredients: true,
        idempotencyKey: 'void-ord-2'
      })
    });
    assert.equal(voidRes.status, 200);
    const voidBody = await voidRes.json();
    assert.equal(voidBody.sale.transactionStatus, 'VOIDED');

    // Attempt to edit voided order -> rejected with 400
    const editVoidedRes = await fetch(`${baseUrl}/api/transactions/sales/ord-a-2/correct`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        ownerPassword: fx.ownerAPassword,
        reason: 'Mencoba edit transaksi yang sudah void',
        expectedVersion: voidBody.sale.version,
        items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 1, unitPrice: 25000 }]
      })
    });
    assert.equal(editVoidedRes.status, 400);

    // 4. Verify Financial Summary (QA #15):
    // ord-a-1: 50.000 - 15.000 refund = 35.000 net; ord-a-2: VOIDED (excluded!)
    const listRes = await fetch(`${baseUrl}/api/transactions/sales`, {
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.summary.totalTransactions, 2); // Void history retained
    assert.equal(listBody.summary.activeTransactions, 1);
    assert.equal(listBody.summary.voidedTransactions, 1);
    assert.equal(listBody.summary.totalRefunded, 15000);
    assert.equal(listBody.summary.netRevenue, 35000);
  });
});

// =========================================================================
// QA #13: Real PostgreSQL failure mid-transaction triggers ACID rollback without partial mutation
// =========================================================================
test('QA #13 — Kegagalan database di tengah transaksi memicu rollback PostgreSQL tanpa mutasi parsial', async () => {
  const fx = await seedMultiTenantFixture();
  const originalOrder = await getOrderFromDb('ord-a-1');
  const originalBeans = await getIngredientFromDb('ing-beans-a');
  const originalOrderTotal = Number(originalOrder?.totalAmount);
  const originalBeansStock = Number(originalBeans?.currentStock);

  const realDb = getTestDrizzle();
  assert.ok(realDb, 'Test Drizzle PostgreSQL instance must be active');

  let txCount = 0;
  // Wrap real Drizzle instance so transaction #1 (verifyOwnerCredentialsForTenant) commits normally,
  // while transaction #2 (correctSaleInRepo) executes ingredient + order updates on real PostgreSQL
  // and then throws on tx.delete(orderItems) -> proving PostgreSQL ACID rolls back all prior updates!
  const faultInjectedDb = new Proxy(realDb, {
    get(target, prop, receiver) {
      if (prop === 'transaction') {
        return async (cb: (tx: any) => Promise<any>) => {
          txCount += 1;
          const isMutationTx = txCount >= 2;
          return target.transaction(async (realTx: any) => {
            if (!isMutationTx) {
              return cb(realTx);
            }
            const wrappedTx = new Proxy(realTx, {
              get(txTarget, txProp, txReceiver) {
                if (txProp === 'delete') {
                  return () => {
                    throw new Error('SIMULATED_DB_FAILURE_TRIGGER_ROLLBACK');
                  };
                }
                const val = Reflect.get(txTarget, txProp, txReceiver);
                return typeof val === 'function' ? val.bind(txTarget) : val;
              }
            });
            return cb(wrappedTx);
          });
        };
      }
      const val = Reflect.get(target, prop, receiver);
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  setDbForTesting(faultInjectedDb);
  try {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/transactions/sales/ord-a-1/correct`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fx.ownerAToken}`
        },
        body: JSON.stringify({
          ownerPassword: fx.ownerAPassword,
          reason: 'Uji rollback kegagalan database',
          expectedVersion: 1,
          items: [{ productId: 'prod-latte-a', productName: 'Es Kopi Susu', quantity: 5, unitPrice: 25000 }]
        })
      });
      assert.equal(res.status, 500);
    });
  } finally {
    bindTestDb();
  }

  // Verify real PostgreSQL rolled back orders, ingredients, and transactionAuditTrails cleanly!
  const orderAfter = await getOrderFromDb('ord-a-1');
  const beansAfter = await getIngredientFromDb('ing-beans-a');
  const auditCount = await countTransactionAuditTrails();

  assert.equal(Number(orderAfter?.totalAmount), originalOrderTotal);
  assert.equal(Number(orderAfter?.version), 1);
  assert.equal(Number(beansAfter?.currentStock), originalBeansStock);
  assert.equal(auditCount, 0);
});

// =========================================================================
// Regression: Real frontend POS checkout payload (basePrice, variant, selectedModifiers, errorMessage)
// syncs cleanly via POST /api/sync and appears immediately in GET /api/transactions/sales
// =========================================================================
test('Regression — Order POS berformat frontend (basePrice, variant, selectedModifiers, retry errorMessage) berhasil sinkron dan tampil di Riwayat Penjualan', async () => {
  const fx = await seedMultiTenantFixture();

  // Add variants & modifiers to prod-latte-a and open an active cash shift
  await withSystemTransaction(async (tx) => {
    await tx
      .update(schema.products)
      .set({
        variants: [
          { id: 'var-lg', name: 'Large', priceAdjustment: 5000, hppAdjustment: 1500 }
        ],
        modifiers: [
          { id: 'mod-shot', name: 'Extra Espresso Shot', price: 6000 }
        ]
      })
      .where(eq(schema.products.id, 'prod-latte-a'));

    await tx.insert(schema.cashShifts).values({
      id: 'shift-a-live',
      tenantId: 'tenant-a',
      outletId: 'outlet-a1',
      employeeId: 'cashier-a',
      employeeName: 'Kasir A',
      startTime: new Date(),
      openingCash: '200000',
      cashSalesTotal: '0',
      nonCashSalesTotal: '0',
      expectedCash: '200000',
      totalOrdersCount: 0,
      status: 'OPEN'
    });
  });

  await withServer(async (baseUrl) => {
    const syncRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'obx_ord_frontend_001',
            tenantId: 'tenant-a',
            type: 'ORDER',
            status: 'PENDING',
            retryCount: 1,
            errorMessage: 'Previous transient network error',
            createdAt: new Date().toISOString(),
            payload: {
              id: 'ord_frontend_001',
              tenantId: 'tenant-a',
              outletId: 'outlet-a1',
              employeeId: 'cashier-a',
              employeeName: 'Kasir A',
              shiftId: 'shift-a-live',
              orderNumber: 'KPR-20261126-0009',
              orderType: 'DINE_IN',
              tableNumber: '04',
              customerName: 'Budi Santoso',
              items: [
                {
                  id: 'itm_fe_1',
                  productId: 'prod-latte-a',
                  productName: 'Es Kopi Susu',
                  basePrice: 36000,
                  variant: { id: 'var-lg', name: 'Large', priceAdjustment: 5000, hppAdjustment: 1500 },
                  selectedModifiers: [
                    {
                      id: 'mod-shot',
                      name: 'Extra Espresso Shot',
                      price: 6000,
                      recipeItem: {
                        ingredientId: 'ing-beans-a',
                        ingredientName: 'Biji Kopi Arabika',
                        amount: 10,
                        unit: 'g',
                        cost: 2000
                      }
                    }
                  ],
                  quantity: 1,
                  notes: 'Less ice',
                  itemTotal: 36000,
                  itemHPP: 8500
                }
              ],
              subtotal: 36000,
              discountAmount: 0,
              taxAmount: 0,
              serviceChargeAmount: 0,
              totalAmount: 36000,
              totalHPP: 8500,
              netProfit: 27500,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              cashGiven: 50000,
              cashChange: 14000,
              isOfflineCreated: false,
              idempotencyKey: 'idem_ord_frontend_001',
              createdAt: new Date().toISOString()
            }
          }
        ]
      })
    });

    const syncBody = await syncRes.json();
    assert.equal(syncRes.status, 200, `Expected 200 on /api/sync, got ${syncRes.status}: ${JSON.stringify(syncBody)}`);
    assert.equal(syncBody.success, true);
    assert.deepEqual(syncBody.syncedIds, ['obx_ord_frontend_001']);

    // Owner immediately opens Riwayat & Kontrol Transaksi -> synced POS order must appear!
    const salesRes = await fetch(`${baseUrl}/api/transactions/sales`, {
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(salesRes.status, 200);
    const salesBody = await salesRes.json();
    const syncedOrder = salesBody.sales.find((s: any) => s.orderNumber === 'KPR-20261126-0009');
    assert.ok(syncedOrder, 'Order POS yang baru disinkronkan harus tampil di Riwayat Penjualan');
    assert.equal(syncedOrder.totalAmount, 36000);
    assert.equal(syncedOrder.customerName, 'Budi Santoso');
    assert.equal(syncedOrder.paymentMethod, 'CASH');
  });
});

test('9. Optional Pajak Restoran (10%) on POS sync accepts taxed & untaxed orders while blocking tampered totals', async () => {
  const fx = await seedMultiTenantFixture();

  await withSystemTransaction(async (tx) => {
    await tx
      .update(schema.outlets)
      .set({ isTaxEnabled: true, taxPercentage: 10 })
      .where(eq(schema.outlets.id, 'outlet-a1'));
  });

  await withServer(async (baseUrl) => {
    // 9a. Order WITH 10% restaurant tax (25.000 + 2.500 = 27.500) -> 200 OK
    const withTaxRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'obx_opt_tax_on',
            tenantId: 'tenant-a',
            type: 'ORDER',
            payload: {
              id: 'ord_opt_tax_on',
              tenantId: 'tenant-a',
              outletId: 'outlet-a1',
              orderNumber: 'KPR-OPT-TAX-ON',
              orderType: 'DINE_IN',
              items: [
                {
                  id: 'itm_tax_on',
                  productId: 'prod-latte-a',
                  productName: 'Es Kopi Susu',
                  basePrice: 25000,
                  unitPrice: 25000,
                  quantity: 1,
                  itemTotal: 25000,
                  itemHPP: 5000
                }
              ],
              subtotal: 25000,
              discountAmount: 0,
              taxAmount: 2500,
              serviceChargeAmount: 0,
              totalAmount: 27500,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              cashGiven: 30000,
              cashChange: 2500,
              idempotencyKey: 'idem_opt_tax_on'
            }
          }
        ]
      })
    });
    assert.equal(withTaxRes.status, 200);

    // 9b. Order WITHOUT optional restaurant tax (25.000 + 0 = 25.000) -> 200 OK
    const withoutTaxRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'obx_opt_tax_off',
            tenantId: 'tenant-a',
            type: 'ORDER',
            payload: {
              id: 'ord_opt_tax_off',
              tenantId: 'tenant-a',
              outletId: 'outlet-a1',
              orderNumber: 'KPR-OPT-TAX-OFF',
              orderType: 'TAKE_AWAY',
              items: [
                {
                  id: 'itm_tax_off',
                  productId: 'prod-latte-a',
                  productName: 'Es Kopi Susu',
                  basePrice: 25000,
                  unitPrice: 25000,
                  quantity: 1,
                  itemTotal: 25000,
                  itemHPP: 5000
                }
              ],
              subtotal: 25000,
              discountAmount: 0,
              taxAmount: 0,
              serviceChargeAmount: 0,
              totalAmount: 25000,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              cashGiven: 25000,
              cashChange: 0,
              idempotencyKey: 'idem_opt_tax_off'
            }
          }
        ]
      })
    });
    assert.equal(withoutTaxRes.status, 200);

    // 9c. Discrepant tax amount (500 instead of 2500) -> 200 Accepted with NEEDS_REVIEW status
    const badTaxRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'obx_opt_tax_bad',
            tenantId: 'tenant-a',
            type: 'ORDER',
            payload: {
              id: 'ord_opt_tax_bad',
              tenantId: 'tenant-a',
              outletId: 'outlet-a1',
              orderNumber: 'KPR-OPT-TAX-BAD',
              items: [
                {
                  id: 'itm_tax_bad',
                  productId: 'prod-latte-a',
                  productName: 'Es Kopi Susu',
                  basePrice: 25000,
                  unitPrice: 25000,
                  quantity: 1,
                  itemTotal: 25000,
                  itemHPP: 5000
                }
              ],
              subtotal: 25000,
              discountAmount: 0,
              taxAmount: 500,
              serviceChargeAmount: 0,
              totalAmount: 25500,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              cashGiven: 25500,
              cashChange: 0,
              idempotencyKey: 'idem_opt_tax_bad'
            }
          }
        ]
      })
    });
    assert.equal(badTaxRes.status, 200);

    // 9d. Discrepant total even when taxAmount = 0 -> 200 Accepted with NEEDS_REVIEW status
    const badTotalNoTaxRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: 'obx_opt_tax_badtot',
            tenantId: 'tenant-a',
            type: 'ORDER',
            payload: {
              id: 'ord_opt_tax_badtot',
              tenantId: 'tenant-a',
              outletId: 'outlet-a1',
              orderNumber: 'KPR-OPT-TAX-BADTOT',
              items: [
                {
                  id: 'itm_tax_badtot',
                  productId: 'prod-latte-a',
                  productName: 'Es Kopi Susu',
                  basePrice: 25000,
                  unitPrice: 25000,
                  quantity: 1,
                  itemTotal: 25000,
                  itemHPP: 5000
                }
              ],
              subtotal: 25000,
              discountAmount: 0,
              taxAmount: 0,
              serviceChargeAmount: 0,
              totalAmount: 10000,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              cashGiven: 10000,
              cashChange: 0,
              idempotencyKey: 'idem_opt_tax_badtot'
            }
          }
        ]
      })
    });
    assert.equal(badTotalNoTaxRes.status, 200);

    // Verify legitimate orders persisted as COMPLETED and discrepant orders persisted as NEEDS_REVIEW
    const storedOn = await getOrderFromDb('ord_opt_tax_on');
    const storedOff = await getOrderFromDb('ord_opt_tax_off');
    const storedBadTax = await getOrderFromDb('ord_opt_tax_bad');
    const storedBadTot = await getOrderFromDb('ord_opt_tax_badtot');
    assert.ok(storedOn);
    assert.ok(storedOff);
    assert.ok(storedBadTax);
    assert.ok(storedBadTot);
    assert.equal(Number(storedOn.taxAmount), 2500);
    assert.equal(Number(storedOn.totalAmount), 27500);
    assert.equal(storedOn.transactionStatus, 'COMPLETED');
    assert.equal(Number(storedOff.taxAmount), 0);
    assert.equal(Number(storedOff.totalAmount), 25000);
    assert.equal(storedOff.transactionStatus, 'COMPLETED');
    assert.equal(storedBadTax.transactionStatus, 'NEEDS_REVIEW');
    assert.equal((storedBadTax.syncFlags as any)?.quarantined, true);
    assert.equal(storedBadTot.transactionStatus, 'NEEDS_REVIEW');
    assert.equal((storedBadTot.syncFlags as any)?.quarantined, true);
  });
});

test('10. DELETE /api/ingredients/:id enforces RBAC, cleans recipes & movements, and blocks ingredients tied to purchase history', async () => {
  const fx = await seedMultiTenantFixture();

  await withServer(async (baseUrl) => {
    // Create a fresh ingredient via API (creates initial stock_movement as well)
    const createRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-a1',
        name: 'Sirup Hazelnut Uji Hapus',
        category: 'Sirup',
        unit: 'ml',
        costPerUnit: 80,
        currentStock: 500,
        minimumStock: 100
      })
    });
    assert.equal(createRes.status, 201);
    const createdIng = (await createRes.json()).ingredient;
    assert.ok(createdIng?.id);

    // KARYAWAN must be rejected with 403
    const cashierDelRes = await fetch(`${baseUrl}/api/ingredients/${createdIng.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${fx.cashierAToken}` }
    });
    assert.equal(cashierDelRes.status, 403);

    // Cross-tenant Owner B must be rejected with 404 (tenant isolation)
    const tenantBDelRes = await fetch(`${baseUrl}/api/ingredients/${createdIng.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${fx.ownerBToken}` }
    });
    assert.equal(tenantBDelRes.status, 404);

    // Owner A deletes the unused ingredient -> 200 OK (cleans stock_movements cleanly)
    const ownerDelRes = await fetch(`${baseUrl}/api/ingredients/${createdIng.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(ownerDelRes.status, 200);
    const ownerDelBody = await ownerDelRes.json();
    assert.equal(ownerDelBody.success, true);

    // Verify removed from DB
    const afterDel = await getIngredientFromDb(createdIng.id);
    assert.equal(afterDel, null);

    // Create a purchase linked to ing-beans-a, then attempt to delete ing-beans-a -> must return 409 Conflict
    const poRes = await fetch(`${baseUrl}/api/transactions/purchases`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-a1',
        supplierName: 'PT Kopi Nusantara',
        items: [
          {
            ingredientId: 'ing-beans-a',
            quantity: 100,
            unit: 'g',
            unitPrice: 200
          }
        ],
        receiveImmediately: true,
        paymentMethod: 'CASH',
        initialPaidAmount: 20000
      })
    });
    assert.equal(poRes.status, 201);

    const linkedDelRes = await fetch(`${baseUrl}/api/ingredients/ing-beans-a`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(linkedDelRes.status, 409);
  });
});

test('11. Logo Outlet & Custom Struk are strictly decoupled per outlet, sync via pull, enforce RBAC + XSS validation, and enforce SaaS tier (Free vs Starter Trial)', async () => {
  const fx = await seedMultiTenantFixture();
  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.outlets).values({
      id: 'outlet-a2',
      tenantId: 'tenant-a',
      name: 'Kopi A Cabang Utara',
      code: 'KA-02',
      address: 'Jl. Utara No. 88',
      phone: '0811223344',
      timezone: 'Asia/Jakarta',
      taxPercentage: 10,
      serviceChargePercentage: 0,
      isTaxEnabled: true,
      isServiceChargeEnabled: false,
      receiptFooterMessage: 'Terima kasih dari Cabang Utara'
    });
  });

  const samplePngA =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const samplePngB =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  await withServer(async (baseUrl) => {
    // 1. KARYAWAN must be rejected with 403 on BOTH Logo Outlet and Custom Struk
    const cashierLogoRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: samplePngA })
    });
    assert.equal(cashierLogoRes.status, 403);

    const cashierReceiptRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          showLogoBadge: true,
          logoSource: 'IMAGE_UPLOAD',
          logoImageDataUrl: samplePngA,
          footerMessage: 'Coba ubah oleh kasir'
        }
      })
    });
    assert.equal(cashierReceiptRes.status, 403);

    // 2. Cross-tenant Owner B attempting to modify outlet-a1 must be rejected (403/404)
    const crossTenantLogoRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerBToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: samplePngA })
    });
    assert.ok(crossTenantLogoRes.status === 403 || crossTenantLogoRes.status === 404);

    const crossTenantReceiptRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerBToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          showLogoBadge: true,
          logoSource: 'IMAGE_UPLOAD',
          logoImageDataUrl: samplePngA,
          footerMessage: 'Cross-tenant attempt'
        }
      })
    });
    assert.ok(crossTenantReceiptRes.status === 403 || crossTenantReceiptRes.status === 404);

    // 3. Unsafe SVG data URL & javascript: URL must be rejected with 400 on BOTH endpoints
    const svgLogoRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        logoImageDataUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'
      })
    });
    assert.equal(svgLogoRes.status, 400);

    const svgReceiptRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          showLogoBadge: true,
          logoSource: 'IMAGE_UPLOAD',
          logoImageDataUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
          footerMessage: 'XSS SVG test'
        }
      })
    });
    assert.equal(svgReceiptRes.status, 400);

    const jsUrlRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          showLogoBadge: true,
          logoSource: 'IMAGE_URL',
          logoImageUrl: 'javascript:alert(1)',
          footerMessage: 'XSS JS URL test'
        }
      })
    });
    assert.equal(jsUrlRes.status, 400);

    // 4. STRICT DECOUPLING: Set Logo Outlet on outlet-a1 (samplePngA) — must NOT populate receipt logo
    const saveLogoA1 = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: samplePngA })
    });
    assert.equal(saveLogoA1.status, 200);
    const logoBodyA1 = await saveLogoA1.json();
    assert.equal(logoBodyA1.success, true);
    assert.equal(logoBodyA1.outlet.logoImageDataUrl, samplePngA);
    assert.equal(logoBodyA1.outlet.receiptSettings?.logoImageDataUrl, undefined);

    // Set Custom Struk on outlet-a1 (samplePngB) — must NOT alter outlet.logoImageDataUrl (samplePngA)
    const saveReceiptA1 = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          businessTitle: 'Kopi Cabang Selatan',
          showLogoBadge: true,
          logoSource: 'IMAGE_UPLOAD',
          logoImageDataUrl: samplePngB,
          outletLogoDataUrl: samplePngB, // Must be stripped server-side!
          logoSize: 'lg',
          logoTone: 'original',
          footerMessage: 'Terima kasih dari Cabang Selatan!'
        }
      })
    });
    assert.equal(saveReceiptA1.status, 200);
    const receiptBodyA1 = await saveReceiptA1.json();
    assert.equal(receiptBodyA1.success, true);
    assert.equal(receiptBodyA1.outlet.logoImageDataUrl, samplePngA);
    assert.equal(receiptBodyA1.outlet.receiptSettings.logoImageDataUrl, samplePngB);
    assert.equal(receiptBodyA1.outlet.receiptSettings.logoSource, 'IMAGE_UPLOAD');

    // Set opposite independent logos on outlet-a2 (Outlet Logo = samplePngB, Receipt Logo = samplePngA)
    const saveLogoA2 = await fetch(`${baseUrl}/api/auth/outlets/outlet-a2/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: samplePngB })
    });
    assert.equal(saveLogoA2.status, 200);

    const saveReceiptA2 = await fetch(`${baseUrl}/api/auth/outlets/outlet-a2/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          businessTitle: 'Kopi Cabang Utara',
          showLogoBadge: true,
          logoSource: 'IMAGE_UPLOAD',
          logoImageDataUrl: samplePngA,
          logoSize: 'md',
          logoTone: 'monochrome',
          footerMessage: 'Terima kasih dari Cabang Utara!'
        }
      })
    });
    assert.equal(saveReceiptA2.status, 200);

    // 5. Pull state returns both outlets with completely independent Logo Outlet vs Custom Struk logos
    const pullRes = await fetch(`${baseUrl}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(pullRes.status, 200);
    const pullBody = await pullRes.json();
    const pulledA1 = pullBody.outlets.find((o: any) => o.id === 'outlet-a1');
    const pulledA2 = pullBody.outlets.find((o: any) => o.id === 'outlet-a2');
    assert.equal(pulledA1?.logoImageDataUrl, samplePngA);
    assert.equal(pulledA1?.receiptSettings?.logoImageDataUrl, samplePngB);
    assert.equal(pulledA2?.logoImageDataUrl, samplePngB);
    assert.equal(pulledA2?.receiptSettings?.logoImageDataUrl, samplePngA);

    // 6. Deleting Outlet Logo on outlet-a1 must preserve Custom Struk logo (samplePngB)
    const delLogoA1 = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: null })
    });
    assert.equal(delLogoA1.status, 200);
    const delLogoBody = await delLogoA1.json();
    assert.equal(delLogoBody.outlet.logoImageDataUrl, undefined);
    assert.equal(delLogoBody.outlet.receiptSettings.logoImageDataUrl, samplePngB);

    // 7. SaaS Tier Gate: Paket Free (FREE_TRIAL, ACTIVE) must return 403 on BOTH endpoints
    await withSystemTransaction(async (tx) => {
      await tx
        .update(schema.tenants)
        .set({ subscriptionTier: 'FREE_TRIAL', subscriptionStatus: 'ACTIVE' })
        .where(eq(schema.tenants.id, 'tenant-a'));
    });

    const freeLogoRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: samplePngA })
    });
    assert.equal(freeLogoRes.status, 403);

    const freeReceiptRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          showLogoBadge: true,
          logoSource: 'IMAGE_UPLOAD',
          logoImageDataUrl: samplePngA,
          footerMessage: 'Blocked on Free'
        }
      })
    });
    assert.equal(freeReceiptRes.status, 403);

    // 8. SaaS Tier Gate: Starter Coffee Free Trial 1 Minggu (STARTER, TRIAL)
    //    -> Custom Logo Outlet MUST be blocked (403, Business Multi-Outlet+ only),
    //    -> Custom Struk MUST be allowed (200)!
    await withSystemTransaction(async (tx) => {
      await tx
        .update(schema.tenants)
        .set({ subscriptionTier: 'STARTER', subscriptionStatus: 'TRIAL' })
        .where(eq(schema.tenants.id, 'tenant-a'));
    });

    const starterLogoRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: samplePngA })
    });
    assert.equal(starterLogoRes.status, 403);

    const starterReceiptRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          showLogoBadge: true,
          logoSource: 'IMAGE_UPLOAD',
          logoImageDataUrl: samplePngB,
          footerMessage: 'Allowed on Starter Free Trial'
        }
      })
    });
    assert.equal(starterReceiptRes.status, 200);

    // 9. SaaS Tier Gate: Business Multi-Outlet (BUSINESS, ACTIVE) unlocks Custom Logo Outlet (200) & Custom Struk (200)
    await withSystemTransaction(async (tx) => {
      await tx
        .update(schema.tenants)
        .set({ subscriptionTier: 'BUSINESS', subscriptionStatus: 'ACTIVE' })
        .where(eq(schema.tenants.id, 'tenant-a'));
    });

    const businessLogoRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: samplePngA })
    });
    assert.equal(businessLogoRes.status, 200);

    // 10. SaaS Tier Gate: Expired Starter Trial (STARTER, EXPIRED -> auto fallback to Free) must return 403 on BOTH
    await withSystemTransaction(async (tx) => {
      await tx
        .update(schema.tenants)
        .set({ subscriptionTier: 'STARTER', subscriptionStatus: 'EXPIRED' })
        .where(eq(schema.tenants.id, 'tenant-a'));
    });

    const expiredLogoRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/logo`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({ logoImageDataUrl: samplePngA })
    });
    assert.equal(expiredLogoRes.status, 403);

    const expiredReceiptRes = await fetch(`${baseUrl}/api/auth/outlets/outlet-a1/receipt-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        receiptSettings: {
          showLogoBadge: true,
          logoSource: 'IMAGE_UPLOAD',
          logoImageDataUrl: samplePngB,
          footerMessage: 'Blocked on Expired Trial'
        }
      })
    });
    assert.equal(expiredReceiptRes.status, 403);
  });
});

test('12. Prep Ingredients (Bahan Olahan / Batch): creation, prep-in-prep rejection, weighted-average HPP, atomic /produce with idempotency, and 409 delete guard on raw constituents', async () => {
  const fx = await seedMultiTenantFixture();

  await withServer(async (baseUrl) => {
    // 1. Create two raw constituent ingredients in tenant-a / outlet-a1
    const rawSugarRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-a1',
        name: 'Gula Aren Curah',
        category: 'Pemanis',
        unit: 'g',
        costPerUnit: 50,
        currentStock: 1000,
        minimumStock: 100
      })
    });
    assert.equal(rawSugarRes.status, 201);
    const rawSugar = (await rawSugarRes.json()).ingredient;
    assert.equal(rawSugar.ingredientType, 'raw');

    const rawWaterRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-a1',
        name: 'Air Mineral',
        category: 'Bahan Dasar',
        unit: 'ml',
        costPerUnit: 10,
        currentStock: 2000,
        minimumStock: 200
      })
    });
    assert.equal(rawWaterRes.status, 201);
    const rawWater = (await rawWaterRes.json()).ingredient;

    // 2. Create a prep ingredient composed of rawSugar (250g @ 50 = 12,500) + rawWater (300ml @ 10 = 3,000)
    // Total batch cost = 15,500 for prepYieldQty = 500ml -> estimated costPerUnit = 31
    const prepCreateRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-a1',
        name: 'Sirup Gula Aren Batch',
        category: 'Bahan Olahan',
        unit: 'ml',
        currentStock: 0,
        minimumStock: 250,
        ingredientType: 'prep',
        prepYieldQty: 500,
        prepRecipe: [
          { ingredientId: rawSugar.id, ingredientName: rawSugar.name, amount: 250, unit: 'g' },
          { ingredientId: rawWater.id, ingredientName: rawWater.name, amount: 300, unit: 'ml' }
        ]
      })
    });
    assert.equal(prepCreateRes.status, 201);
    const prepSyrup = (await prepCreateRes.json()).ingredient;
    assert.equal(prepSyrup.ingredientType, 'prep');
    assert.equal(prepSyrup.prepYieldQty, 500);
    assert.equal(prepSyrup.costPerUnit, 31);
    assert.equal(prepSyrup.prepRecipe.length, 2);

    // 3. Reject prep-inside-prep (attempting to use prepSyrup as a constituent in another prep ingredient)
    const nestedPrepRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        outletId: 'outlet-a1',
        name: 'Saus Karamel Berlapis',
        category: 'Bahan Olahan',
        unit: 'ml',
        ingredientType: 'prep',
        prepYieldQty: 200,
        prepRecipe: [
          { ingredientId: prepSyrup.id, ingredientName: prepSyrup.name, amount: 100, unit: 'ml' }
        ]
      })
    });
    assert.equal(nestedPrepRes.status, 400);

    // 4. Reject deleting a raw ingredient that is used inside a prep ingredient's prepRecipe (HTTP 409)
    const deleteUsedRawRes = await fetch(`${baseUrl}/api/ingredients/${rawSugar.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${fx.ownerAToken}` }
    });
    assert.equal(deleteUsedRawRes.status, 409);

    // 5. Produce Batch 1 (by operational/barista role KARYAWAN) with idempotency key
    const produce1Res = await fetch(`${baseUrl}/api/ingredients/${prepSyrup.id}/produce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`,
        'x-idempotency-key': 'idem-prep-produce-batch-1'
      },
      body: JSON.stringify({
        batchMultiplier: 1,
        actualYieldQty: 500,
        notes: 'Masak sirup shift pagi'
      })
    });
    assert.equal(produce1Res.status, 200);
    const produce1Body = await produce1Res.json();
    assert.equal(produce1Body.duplicate, false);
    assert.equal(produce1Body.currentStock, 500);
    assert.equal(produce1Body.costPerUnit, 31);
    assert.ok(produce1Body.referenceId);

    // Verify all 3 stock movements share the same batch referenceId
    const movementsAfterBatch1 = await withSystemTransaction(async (tx) => {
      return tx
        .select()
        .from(schema.stockMovements)
        .where(eq(schema.stockMovements.referenceId, produce1Body.referenceId));
    });
    assert.equal(movementsAfterBatch1.length, 3);
    const usageMovements = movementsAfterBatch1.filter((m) => m.type === 'USAGE');
    const purchaseMovements = movementsAfterBatch1.filter((m) => m.type === 'PURCHASE');
    assert.equal(usageMovements.length, 2);
    assert.equal(purchaseMovements.length, 1);

    // 6. Idempotency check: repeating the same request with the same idempotency key must NOT deduct stock twice
    const produce1ReplayRes = await fetch(`${baseUrl}/api/ingredients/${prepSyrup.id}/produce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.cashierAToken}`,
        'x-idempotency-key': 'idem-prep-produce-batch-1'
      },
      body: JSON.stringify({
        batchMultiplier: 1,
        actualYieldQty: 500,
        notes: 'Masak sirup shift pagi'
      })
    });
    assert.equal(produce1ReplayRes.status, 200);
    const produce1ReplayBody = await produce1ReplayRes.json();
    assert.equal(produce1ReplayBody.duplicate, true);
    assert.equal(produce1ReplayBody.currentStock, 500);

    const sugarAfterBatch1 = await getIngredientFromDb(rawSugar.id);
    const waterAfterBatch1 = await getIngredientFromDb(rawWater.id);
    assert.equal(Number(sugarAfterBatch1?.currentStock), 750);
    assert.equal(Number(waterAfterBatch1?.currentStock), 1700);

    // 7. Raw ingredient price increases (50 -> 90). Must NOT overwrite existing prep ingredient costPerUnit (still 31)!
    const patchRawPriceRes = await fetch(`${baseUrl}/api/ingredients/${rawSugar.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({ costPerUnit: 90 })
    });
    assert.equal(patchRawPriceRes.status, 200);

    const prepBeforeBatch2 = await getIngredientFromDb(prepSyrup.id);
    assert.equal(Number(prepBeforeBatch2?.costPerUnit), 31);
    assert.equal(Number(prepBeforeBatch2?.currentStock), 500);

    // 8. Produce Batch 2 -> weighted average HPP:
    // stokLama = 500, costLama = 31 (old value = 15,500)
    // biayaBatch = (250 * 90) + (300 * 10) = 22,500 + 3,000 = 25,500
    // actualYieldQty = 500 -> newCostPerUnit = (15,500 + 25,500) / (500 + 500) = 41,000 / 1,000 = 41
    const produce2Res = await fetch(`${baseUrl}/api/ingredients/${prepSyrup.id}/produce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        batchMultiplier: 1,
        actualYieldQty: 500,
        idempotencyKey: 'idem-prep-produce-batch-2'
      })
    });
    assert.equal(produce2Res.status, 200);
    const produce2Body = await produce2Res.json();
    assert.equal(produce2Body.currentStock, 1000);
    assert.equal(produce2Body.costPerUnit, 41);

    // 9. Insufficient raw stock & atomicity:
    // Remaining rawSugar = 500g, remaining rawWater = 1400ml.
    // Requesting batchMultiplier = 3 requires 750g of rawSugar (> 500g available) and 900ml of rawWater (<= 1400ml available).
    // Must reject with 400 and leave BOTH rawWater (1400ml) and rawSugar (500g) and prepSyrup (1000ml) untouched!
    const insufficientRes = await fetch(`${baseUrl}/api/ingredients/${prepSyrup.id}/produce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fx.ownerAToken}`
      },
      body: JSON.stringify({
        batchMultiplier: 3,
        actualYieldQty: 1500
      })
    });
    assert.equal(insufficientRes.status, 400);

    const sugarAfterFailed = await getIngredientFromDb(rawSugar.id);
    const waterAfterFailed = await getIngredientFromDb(rawWater.id);
    const prepAfterFailed = await getIngredientFromDb(prepSyrup.id);
    assert.equal(Number(sugarAfterFailed?.currentStock), 500);
    assert.equal(Number(waterAfterFailed?.currentStock), 1400);
    assert.equal(Number(prepAfterFailed?.currentStock), 1000);
    assert.equal(Number(prepAfterFailed?.costPerUnit), 41);
  });
});

