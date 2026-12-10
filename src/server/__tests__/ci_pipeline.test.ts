import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  sanitizeMonitoringPayload,
  captureServerError
} from '../monitoring';
import { sanitizeClientErrorData, isIgnorableClientError } from '../../utils/monitoring';
import { eq } from 'drizzle-orm';
import { createApp } from '../../../server';
import { resetTestDatabase } from '../db/testDb';
import * as schema from '../db/schema';
import { withSystemTransaction } from '../repositories/tenantScope';

test('CI/CD Verification — Sensitive Data Scrubbing (Backend Telemetry)', () => {
  const rawPayload = {
    cashierName: 'Budi Kasir',
    pin: '123456',
    passwordHash: '$2a$10$abcdefghijklmnopqrstuv',
    authHeader: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.sig',
    dbError: 'Connection failed to postgres://neondb_owner:SuperSecretPass123@ep-cool.ap-southeast-1.aws.neon.tech/khaeflow',
    nested: {
      jwt_secret: 'my-secret-key',
      safeField: 'outlet-01'
    }
  };

  const sanitized = sanitizeMonitoringPayload(rawPayload);

  assert.equal(sanitized.cashierName, 'Budi Kasir');
  assert.equal(sanitized.pin, '[REDACTED]');
  assert.equal(sanitized.passwordHash, '[REDACTED]');
  assert.ok(!sanitized.authHeader.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'), 'JWT token must be redacted');
  assert.ok(!sanitized.dbError.includes('SuperSecretPass123'), 'Database password must be redacted');
  assert.equal(sanitized.nested.jwt_secret, '[REDACTED]');
  assert.equal(sanitized.nested.safeField, 'outlet-01');
});

test('CI/CD Verification — Sensitive Data Scrubbing & HMR Filtering (Frontend POS Client)', () => {
  const clientData = {
    action: 'checkout_payment',
    pin: '998877',
    authorization: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.signature',
    rawLog: 'Failed with header Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.signature',
    orderTotal: 45000
  };

  const cleaned = sanitizeClientErrorData(clientData);
  assert.equal(cleaned.action, 'checkout_payment');
  assert.equal(cleaned.pin, '[REDACTED]');
  assert.equal(cleaned.authorization, '[REDACTED]');
  assert.equal(cleaned.rawLog, 'Failed with header Bearer [REDACTED_JWT]');
  assert.equal(cleaned.orderTotal, 45000);

  const viteHmrErr = new Error('WebSocket closed without opened.');
  viteHmrErr.stack = 'Error: WebSocket closed without opened.\n    at WebSocket.<anonymous> (https://example.run.app/@vite/client:225:30)';
  assert.equal(isIgnorableClientError(viteHmrErr), true);

  const realPosErr = new Error('IndexedDB transaction aborted on offline checkout');
  assert.equal(isIgnorableClientError(realPosErr), false);
});

test('CI/CD Verification — Server Error Capture returns Event ID cleanly', () => {
  const result = captureServerError(new Error('Simulated Printer Thermal Timeout'), {
    category: 'pos-printer-service',
    tenantId: 'tenant-demo-1',
    outletId: 'outlet-jkt-1',
    severity: 'warning'
  });

  assert.equal(typeof result.eventId, 'string');
  assert.ok(result.eventId.startsWith('KHF-'), 'Event ID should use KHF- prefix');
});

test('CI/CD Verification — Express Health & Real-Time Error Monitoring Endpoints', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const { app } = createApp();
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object', 'Server should bind to an ephemeral port');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Verify Liveness Probe
    const liveRes = await fetch(`${baseUrl}/api/health/live`);
    assert.equal(liveRes.status, 200);
    const liveBody = await liveRes.json();
    assert.equal(liveBody.status, 'UP');

    // 2. Verify Monitoring Status Endpoint
    const statusRes = await fetch(`${baseUrl}/api/monitoring/status`);
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(statusBody.status, 'ACTIVE');
    assert.equal(statusBody.clientRelayAvailable, true);

    // 3. Verify POS Client Error Telemetry Relay (Valid Payload)
    const reportRes = await fetch(`${baseUrl}/api/monitoring/client-error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Cashier Tablet Offline Sync Conflict on Order #KHF-901',
        name: 'SyncConflictError',
        severity: 'error',
        category: 'SyncEngine.push_offline_orders',
        context: {
          tenantId: 'tenant-001',
          outletId: 'outlet-bandung-01',
          userId: 'cashier-07',
          userRole: 'KARYAWAN',
          route: '/app/employee/shift',
          online: true
        },
        metadata: {
          pin: '123456',
          orderId: 'KHF-901'
        }
      })
    });
    assert.equal(reportRes.status, 200);
    const reportBody = await reportRes.json();
    assert.equal(reportBody.success, true);
    assert.ok(typeof reportBody.eventId === 'string' && reportBody.eventId.startsWith('KHF-'));

    // 4. Verify Ignorable Vite HMR WebSocket Error is Filtered Cleanly
    const hmrRes = await fetch(`${baseUrl}/api/monitoring/client-error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'WebSocket closed without opened.',
        stack: 'Error: WebSocket closed without opened.\n    at WebSocket.<anonymous> (/@vite/client:225:30)'
      })
    });
    assert.equal(hmrRes.status, 200);
    const hmrBody = await hmrRes.json();
    assert.equal(hmrBody.ignored, true);

    // 5. Verify Validation Rejects Empty Error Message
    const badRes = await fetch(`${baseUrl}/api/monitoring/client-error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ' })
    });
    assert.equal(badRes.status, 400);

    // 6. Verify Official Google Gmail Enforcement + Free Trial Registration & SaaS Subscription Payment Checkout
    const nonGmailRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Andi Kopi',
        businessName: 'Kopi Nusantara Trial',
        email: `andi.trial.${Date.now()}@kopi.id`,
        phone: '081299887766',
        password: 'KhaeflowPos#2026',
        outletName: 'Cabang Kemang',
        outletAddress: 'Jl. Kemang Raya No. 10',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(nonGmailRes.status, 400);

    const uniqueSuffix = String(Date.now()).slice(-6);
    const regRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Andi Kopi',
        businessName: 'Kopi Nusantara Trial',
        email: `andikopi.nusantara${uniqueSuffix}@gmail.com`,
        phone: '081299887766',
        password: 'KhaeflowPos#2026',
        outletName: 'Cabang Kemang',
        outletAddress: 'Jl. Kemang Raya No. 10',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.success, true);
    assert.equal(regBody.tenant.subscription.tier, 'FREE_TRIAL');
    assert.equal(regBody.tenant.subscription.status, 'ACTIVE');
    assert.equal(regBody.tenant.subscription.maxOutlets, 1);
    assert.equal(regBody.tenant.subscription.maxEmployees, 1);
    assert.equal(regBody.tenant.subscription.pricePerMonth, 0);

    const token = regBody.token;

    // Activate Starter Coffee 7-Day Free Trial first
    const starterTrialRes = await fetch(`${baseUrl}/api/auth/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        tier: 'STARTER',
        billingMode: 'TRIAL',
        billingMonths: 1,
        paymentMethod: 'QRIS',
        idempotencyKey: 'test-idem-sub-starter-trial'
      })
    });
    assert.equal(starterTrialRes.status, 200);
    const starterTrialBody = await starterTrialRes.json();
    assert.equal(starterTrialBody.tenant.subscription.tier, 'STARTER');
    assert.equal(starterTrialBody.tenant.subscription.status, 'TRIAL');
    assert.equal(starterTrialBody.tenant.subscription.maxOutlets, 1);
    assert.equal(starterTrialBody.tenant.subscription.maxEmployees, 3);

    // Upgrade to BUSINESS (6 Months with 10% discount + 11% PPN)
    const checkoutRes = await fetch(`${baseUrl}/api/auth/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        tier: 'BUSINESS',
        billingMonths: 6,
        paymentMethod: 'QRIS',
        idempotencyKey: 'test-idem-sub-001'
      })
    });
    assert.equal(checkoutRes.status, 200);
    const checkoutBody = await checkoutRes.json();
    assert.equal(checkoutBody.success, true);
    assert.equal(checkoutBody.tenant.subscription.tier, 'BUSINESS');
    assert.equal(checkoutBody.tenant.subscription.status, 'ACTIVE');
    assert.equal(checkoutBody.tenant.subscription.maxOutlets, 2);
    assert.equal(checkoutBody.tenant.subscription.maxEmployees, 7);
    assert.equal(checkoutBody.tenant.subscription.pricePerMonth, 249000);
    assert.equal(checkoutBody.invoice.status, 'PAID');
    assert.ok(checkoutBody.invoice.totalAmount > 0);

    // Fetch invoice history
    const invRes = await fetch(`${baseUrl}/api/auth/subscription/invoices`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(invRes.status, 200);
    const invBody = await invRes.json();
    assert.equal(invBody.success, true);
    assert.equal(invBody.invoices.length, 2);

    // 7. Verify Midtrans Payment Notification Webhook (settlement -> auto-upgrade to ENTERPRISE)
    const prevMidtransKey = process.env.MIDTRANS_SERVER_KEY;
    const prevClientKey = process.env.MIDTRANS_CLIENT_KEY;
    const originalFetchForWebhook = globalThis.fetch;
    try {
      const activeServerKey = prevMidtransKey || 'SB-Mid-server-ci-webhook-test-key';
      process.env.MIDTRANS_SERVER_KEY = activeServerKey;
      process.env.MIDTRANS_CLIENT_KEY = 'SB-Mid-client-ci-webhook-test-key';

      globalThis.fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url === 'https://app.sandbox.midtrans.com/snap/v1/transactions') {
          return new Response(
            JSON.stringify({
              token: 'snap_tok_enterprise_12m',
              redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap_tok_enterprise_12m'
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return originalFetchForWebhook(input, init);
      }) as typeof fetch;

      const createSnapForWebhookRes = await originalFetchForWebhook(
        `${baseUrl}/api/auth/subscription/midtrans-token`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            tier: 'ENTERPRISE',
            billingMonths: 12,
            paymentMethod: 'QRIS'
          })
        }
      );
      assert.equal(createSnapForWebhookRes.status, 200);
      const createSnapForWebhookBody = await createSnapForWebhookRes.json();
      const midtransOrderId = createSnapForWebhookBody.orderId as string;
      const webhookGross = `${createSnapForWebhookBody.grossAmount}.00`;
      const webhookStatusCode = '200';
      const webhookSignature = crypto
        .createHash('sha512')
        .update(`${midtransOrderId}${webhookStatusCode}${webhookGross}${activeServerKey}`)
        .digest('hex');

      const webhookRes = await originalFetchForWebhook(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: midtransOrderId,
          status_code: webhookStatusCode,
          gross_amount: webhookGross,
          signature_key: webhookSignature,
          transaction_status: 'settlement',
          fraud_status: 'accept',
          payment_type: 'qris',
          custom_field1: regBody.tenant.id,
          custom_field2: 'ENTERPRISE',
          custom_field3: '12'
        })
      });
      assert.equal(webhookRes.status, 200);
      const webhookBody = await webhookRes.json();
      assert.equal(webhookBody.status, 'OK');
      assert.equal(webhookBody.activated, true);
      assert.equal(webhookBody.tier, 'ENTERPRISE');
    } finally {
      globalThis.fetch = originalFetchForWebhook;
      if (prevMidtransKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
      else process.env.MIDTRANS_SERVER_KEY = prevMidtransKey;
      if (prevClientKey === undefined) delete process.env.MIDTRANS_CLIENT_KEY;
      else process.env.MIDTRANS_CLIENT_KEY = prevClientKey;
    }

    // 8. Verify Super Admin Suspend & Unsuspend Tenant Enforcement
    const { generateToken } = await import('../middleware/auth');
    await withSystemTransaction(async (tx) => {
      await tx
        .insert(schema.tenants)
        .values({
          id: 'tnt_platform_master',
          name: 'Khaeflow Platform Master',
          ownerId: 'usr_sup_test',
          currency: 'IDR',
          subscriptionTier: 'ENTERPRISE',
          subscriptionStatus: 'ACTIVE',
          maxOutlets: 999,
          maxEmployees: 999,
          subscriptionExpiresAt: new Date(Date.now() + 86400000 * 365)
        })
        .onConflictDoNothing();
      await tx
        .insert(schema.users)
        .values({
          id: 'usr_sup_test',
          tenantId: 'tnt_platform_master',
          role: 'SUPER_ADMIN',
          email: 'superadmin@khaeflow.id',
          name: 'Platform Super Admin',
          passwordHash: '$2a$12$abcdefghijklmnopqrstuv',
          assignedOutletIds: [],
          tokenVersion: 1,
          isActive: true
        })
        .onConflictDoNothing();
    });
    const superAdminToken = generateToken({
      userId: 'usr_sup_test',
      tenantId: 'tnt_platform_master',
      role: 'SUPER_ADMIN',
      email: 'superadmin@khaeflow.id',
      name: 'Platform Super Admin',
      assignedOutletIds: [],
      tokenVersion: 1
    });

    const suspendRes = await fetch(
      `${baseUrl}/api/superadmin/tenants/${encodeURIComponent(regBody.tenant.id)}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superAdminToken}`
        },
        body: JSON.stringify({
          action: 'SUSPEND',
          reason: 'Tunggakan tagihan uji coba'
        })
      }
    );
    assert.equal(suspendRes.status, 200);
    const suspendBody = await suspendRes.json();
    assert.equal(suspendBody.success, true);
    assert.equal(suspendBody.tenant.subscription.status, 'SUSPENDED');

    // Attempting login while tenant is SUSPENDED must return 403
    const blockedLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: regBody.user.email,
        password: 'KhaeflowPos#2026'
      })
    });
    assert.equal(blockedLoginRes.status, 403);

    // Unsuspend tenant restores login access
    const unsuspendRes = await fetch(
      `${baseUrl}/api/superadmin/tenants/${encodeURIComponent(regBody.tenant.id)}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superAdminToken}`
        },
        body: JSON.stringify({
          action: 'UNSUSPEND'
        })
      }
    );
    assert.equal(unsuspendRes.status, 200);
    const unsuspendBody = await unsuspendRes.json();
    assert.equal(unsuspendBody.tenant.subscription.status, 'ACTIVE');

    const restoredLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: regBody.user.email,
        password: 'KhaeflowPos#2026'
      })
    });
    assert.equal(restoredLoginRes.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CI/CD Verification — Custom Struk, Bahan Baku & Inventaris Aset Integration + RBAC & Isolation', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const { app } = createApp();
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;

    // 1. Register Tenant A (Owner)
    const regARes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Raka Roastery',
        businessName: 'Kopi Raka',
        email: `rakakopi.${suffix}@gmail.com`,
        phone: '081311223344',
        password: 'KhaeflowPos#2026',
        outletName: 'Outlet Senopati',
        outletAddress: 'Jl. Senopati No. 8',
        tier: 'BUSINESS',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regARes.status, 201);
    const regABody = await regARes.json();
    const ownerToken = regABody.token as string;
    const tenantIdA = regABody.tenant.id as string;

    // Pull initial state to get Tenant A's outletId
    const initialPullRes = await fetch(`${baseUrl}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(initialPullRes.status, 200);
    const initialPullBody = await initialPullRes.json();
    assert.ok(initialPullBody.outlets.length >= 1);
    const outletIdA = initialPullBody.outlets[0].id as string;

    const { generateToken } = await import('../middleware/auth');
    await withSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: 'usr_kar_test_' + suffix,
        tenantId: tenantIdA,
        role: 'KARYAWAN',
        email: `barista.${suffix}@gmail.com`,
        name: 'Barista Uji',
        passwordHash: '$2a$12$abcdefghijklmnopqrstuv',
        assignedOutletIds: [outletIdA],
        tokenVersion: 1,
        isActive: true
      });
    });
    const karyawanTokenA = generateToken({
      userId: 'usr_kar_test_' + suffix,
      tenantId: tenantIdA,
      role: 'KARYAWAN',
      email: `barista.${suffix}@gmail.com`,
      name: 'Barista Uji',
      assignedOutletIds: [outletIdA],
      tokenVersion: 1
    });

    // 2. Custom Struk — OUTLET UPDATE_RECEIPT_SETTINGS push, pull persistence, and KARYAWAN 403 RBAC
    const customSettings = {
      showLogoBadge: true,
      logoSource: 'IMAGE_UPLOAD',
      logoMonogram: 'KR',
      logoImageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      logoSize: 'md',
      logoTone: 'monochrome',
      businessTitle: 'KOPI RAKA ROASTERY',
      tagline: 'Single Origin & Manual Brew',
      addressOverride: 'Jl. Senopati No. 8, Jakarta Selatan',
      phoneOverride: '021-5559988',
      headerNote: 'Open Daily 07:00 - 22:00',
      showOutletInfo: true,
      showCashierName: true,
      showOrderTypeAndTable: true,
      showCustomerName: true,
      showItemVariant: true,
      showItemModifiers: true,
      showItemNotes: true,
      showTaxAndServiceBreakdown: true,
      showPaymentDetails: true,
      showPoweredBy: true,
      wifiInfo: 'WiFi: KopiRaka_Guest / Pass: arabica88',
      socialMedia: '@kopiraka.id',
      footerMessage: 'Terima kasih sudah menikmati seduhan kami!'
    };

    const receiptDeniedRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${karyawanTokenA}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_rcp_deny_${suffix}`,
            tenantId: tenantIdA,
            type: 'OUTLET',
            payload: {
              id: outletIdA,
              action: 'UPDATE_RECEIPT_SETTINGS',
              receiptSettings: customSettings
            }
          }
        ]
      })
    });
    assert.equal(receiptDeniedRes.status, 403, 'KARYAWAN must be rejected when updating receipt settings');

    const receiptPushRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_rcp_ok_${suffix}`,
            tenantId: tenantIdA,
            type: 'OUTLET',
            payload: {
              ...initialPullBody.outlets[0],
              action: 'UPDATE_RECEIPT_SETTINGS',
              receiptFooterMessage: customSettings.footerMessage,
              receiptSettings: customSettings
            }
          }
        ]
      })
    });
    assert.equal(receiptPushRes.status, 200);

    const pullAfterReceiptRes = await fetch(`${baseUrl}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(pullAfterReceiptRes.status, 200);
    const pullAfterReceipt = await pullAfterReceiptRes.json();
    const updatedOutlet = pullAfterReceipt.outlets.find((o: any) => o.id === outletIdA);
    assert.equal(updatedOutlet.receiptSettings.businessTitle, 'KOPI RAKA ROASTERY');
    assert.equal(updatedOutlet.receiptSettings.tagline, 'Single Origin & Manual Brew');
    assert.equal(updatedOutlet.receiptSettings.addressOverride, 'Jl. Senopati No. 8, Jakarta Selatan');
    assert.equal(updatedOutlet.receiptSettings.phoneOverride, '021-5559988');
    assert.equal(updatedOutlet.receiptSettings.logoSource, 'IMAGE_UPLOAD');
    assert.equal(updatedOutlet.receiptSettings.logoSize, 'md');
    assert.equal(updatedOutlet.receiptSettings.logoTone, 'monochrome');
    assert.ok(String(updatedOutlet.receiptSettings.logoImageDataUrl).startsWith('data:image/png;base64,'));
    assert.equal(updatedOutlet.receiptSettings.wifiInfo, 'WiFi: KopiRaka_Guest / Pass: arabica88');
    assert.equal(updatedOutlet.receiptSettings.socialMedia, '@kopiraka.id');
    assert.equal(updatedOutlet.receiptSettings.footerMessage, 'Terima kasih sudah menikmati seduhan kami!');

    // 3. Bahan Baku — POST, PATCH, restock w/ newCostPerUnit, STOCK_MOVEMENT USAGE validation, and movements unit fidelity
    const createIngRes = await fetch(`${baseUrl}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        outletId: outletIdA,
        name: 'Susu Fresh Milk Diamond',
        category: 'Susu',
        unit: 'ml',
        costPerUnit: 22,
        currentStock: 5000,
        minimumStock: 1000,
        supplierName: 'PT Dairy Segar'
      })
    });
    assert.equal(createIngRes.status, 201);
    const createIngBody = await createIngRes.json();
    const ingredientId = createIngBody.ingredient.id as string;
    assert.equal(createIngBody.ingredient.unit, 'ml');

    const patchIngRes = await fetch(`${baseUrl}/api/ingredients/${encodeURIComponent(ingredientId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        minimumStock: 1500,
        costPerUnit: 24,
        supplierName: 'PT Dairy Utama'
      })
    });
    assert.equal(patchIngRes.status, 200);

    const restockRes = await fetch(`${baseUrl}/api/ingredients/${encodeURIComponent(ingredientId)}/restock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        amount: 2000,
        supplier: 'PT Dairy Utama',
        notes: 'Pembelian mingguan',
        newCostPerUnit: 25
      })
    });
    assert.equal(restockRes.status, 200);
    const restockBody = await restockRes.json();
    assert.equal(restockBody.currentStock, 7000);

    // Invalid USAGE with positive delta must fail 400
    const badUsageRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_mvt_bad_${suffix}`,
            tenantId: tenantIdA,
            type: 'STOCK_MOVEMENT',
            payload: {
              id: `mvt_bad_${suffix}`,
              tenantId: tenantIdA,
              outletId: outletIdA,
              ingredientId,
              ingredientName: 'Susu Fresh Milk Diamond',
              type: 'USAGE',
              quantityDelta: 250,
              unit: 'ml',
              reason: 'Harus gagal karena positif'
            }
          }
        ]
      })
    });
    assert.equal(badUsageRes.status, 400);

    // Valid USAGE deduction (-500 ml)
    const validUsageRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_mvt_ok_${suffix}`,
            tenantId: tenantIdA,
            type: 'STOCK_MOVEMENT',
            payload: {
              id: `mvt_ok_${suffix}`,
              tenantId: tenantIdA,
              outletId: outletIdA,
              ingredientId,
              ingredientName: 'Susu Fresh Milk Diamond',
              type: 'USAGE',
              quantityDelta: -500,
              unit: 'ml',
              reason: 'Produksi manual batch pagi'
            }
          }
        ]
      })
    });
    assert.equal(validUsageRes.status, 200);

    const movementsRes = await fetch(`${baseUrl}/api/ingredients/movements`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(movementsRes.status, 200);
    const movementsBody = await movementsRes.json();
    const milkMovements = movementsBody.movements.filter((m: any) => m.ingredientId === ingredientId);
    assert.ok(milkMovements.length >= 2);
    assert.equal(milkMovements[0].unit, 'ml', 'Movement unit must preserve ingredient unit (ml), not hardcode g');

    // 4. Inventaris Aset — INVENTORY_ASSET & INVENTORY_ASSET_MOVEMENT (MASUK, RUSAK, HILANG) + pull + RBAC + Isolation
    const assetId = `ast_esp_${suffix}`;

    const assetDeniedRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${karyawanTokenA}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_ast_deny_${suffix}`,
            tenantId: tenantIdA,
            type: 'INVENTORY_ASSET',
            payload: {
              id: assetId,
              tenantId: tenantIdA,
              outletId: outletIdA,
              assetCode: 'AST-001',
              name: 'Tamper Kalibrasi 58mm',
              category: 'Alat Seduh',
              unit: 'pcs',
              quantity: 4,
              goodQuantity: 4,
              serviceNeededQuantity: 0,
              damagedQuantity: 0,
              lostQuantity: 0,
              condition: 'BAIK',
              unitValue: 350000
            }
          }
        ]
      })
    });
    assert.equal(assetDeniedRes.status, 403, 'KARYAWAN cannot mutate master inventory assets');

    const assetPushRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_ast_create_${suffix}`,
            tenantId: tenantIdA,
            type: 'INVENTORY_ASSET',
            payload: {
              id: assetId,
              tenantId: tenantIdA,
              outletId: outletIdA,
              assetCode: 'AST-001',
              name: 'Tamper Kalibrasi 58mm',
              category: 'Alat Seduh',
              unit: 'pcs',
              quantity: 3,
              goodQuantity: 3,
              serviceNeededQuantity: 0,
              damagedQuantity: 0,
              lostQuantity: 0,
              condition: 'BAIK',
              unitValue: 350000,
              location: 'Bar Espresso'
            }
          },
          {
            id: `obx_amvt_masuk_${suffix}`,
            tenantId: tenantIdA,
            type: 'INVENTORY_ASSET_MOVEMENT',
            payload: {
              id: `amvt_masuk_${suffix}`,
              tenantId: tenantIdA,
              outletId: outletIdA,
              assetId,
              assetCode: 'AST-001',
              assetName: 'Tamper Kalibrasi 58mm',
              type: 'MASUK',
              quantity: 2,
              previousQuantity: 3,
              resultingQuantity: 5,
              conditionAfter: 'BAIK',
              reason: 'Penambahan unit baru',
              performedBy: 'Raka Roastery'
            }
          },
          {
            id: `obx_amvt_rusak_${suffix}`,
            tenantId: tenantIdA,
            type: 'INVENTORY_ASSET_MOVEMENT',
            payload: {
              id: `amvt_rusak_${suffix}`,
              tenantId: tenantIdA,
              outletId: outletIdA,
              assetId,
              assetCode: 'AST-001',
              assetName: 'Tamper Kalibrasi 58mm',
              type: 'RUSAK',
              quantity: 1,
              previousQuantity: 5,
              resultingQuantity: 5,
              conditionAfter: 'RUSAK',
              reason: 'Pegas patah saat pembersihan',
              performedBy: 'Raka Roastery'
            }
          },
          {
            id: `obx_amvt_hilang_${suffix}`,
            tenantId: tenantIdA,
            type: 'INVENTORY_ASSET_MOVEMENT',
            payload: {
              id: `amvt_hilang_${suffix}`,
              tenantId: tenantIdA,
              outletId: outletIdA,
              assetId,
              assetCode: 'AST-001',
              assetName: 'Tamper Kalibrasi 58mm',
              type: 'HILANG',
              quantity: 1,
              previousQuantity: 5,
              resultingQuantity: 4,
              conditionAfter: 'HILANG',
              reason: 'Tidak ditemukan saat audit mingguan',
              performedBy: 'Raka Roastery'
            }
          }
        ]
      })
    });
    assert.equal(assetPushRes.status, 200);

    const pullAssetsRes = await fetch(`${baseUrl}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(pullAssetsRes.status, 200);
    const pullAssetsBody = await pullAssetsRes.json();
    const pulledAsset = pullAssetsBody.inventoryAssets.find((a: any) => a.id === assetId);
    assert.ok(pulledAsset, 'Asset should persist and be returned on sync pull');
    assert.equal(pulledAsset.assetCode, 'AST-001');
    const pulledMovements = pullAssetsBody.inventoryAssetMovements.filter((m: any) => m.assetId === assetId);
    assert.equal(pulledMovements.length, 3);
    const movementTypes = new Set(pulledMovements.map((m: any) => m.type));
    assert.ok(movementTypes.has('MASUK') && movementTypes.has('RUSAK') && movementTypes.has('HILANG'));

    // 5. Cross-tenant isolation: Tenant B cannot see or mutate Tenant A's assets/outlets
    const regBRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Sari Kopi',
        businessName: 'Kopi Sari',
        email: `sarikopi.${suffix}@gmail.com`,
        phone: '081399001122',
        password: 'KhaeflowPos#2026',
        outletName: 'Outlet Menteng',
        outletAddress: 'Jl. Menteng No. 3',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regBRes.status, 201);
    const regBBody = await regBRes.json();
    const ownerBToken = regBBody.token as string;
    const tenantIdB = regBBody.tenant.id as string;

    const pullBRes = await fetch(`${baseUrl}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${ownerBToken}` }
    });
    assert.equal(pullBRes.status, 200);
    const pullBBody = await pullBRes.json();
    assert.equal(
      pullBBody.inventoryAssets.some((a: any) => a.id === assetId),
      false,
      'Tenant B must never see Tenant A inventory assets'
    );

    const crossTenantRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerBToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_cross_${suffix}`,
            tenantId: tenantIdB,
            type: 'INVENTORY_ASSET_MOVEMENT',
            payload: {
              id: `amvt_cross_${suffix}`,
              tenantId: tenantIdB,
              outletId: pullBBody.outlets[0].id,
              assetId,
              assetCode: 'AST-001',
              assetName: 'Tamper Kalibrasi 58mm',
              type: 'HILANG',
              quantity: 1,
              previousQuantity: 4,
              resultingQuantity: 3,
              conditionAfter: 'HILANG',
              reason: 'Cross-tenant hijack attempt',
              performedBy: 'Sari'
            }
          }
        ]
      })
    });
    assert.equal(crossTenantRes.status, 403, 'Tenant B must be blocked from mutating Tenant A assetId');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CI/CD Verification — Super Admin Delete Tenant With Selectable Email Blacklist Option', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const { app } = createApp();
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;
    const ownerEmail = `deleteopt.${suffix}@gmail.com`;

    const { generateToken } = await import('../middleware/auth');
    await withSystemTransaction(async (tx) => {
      await tx
        .insert(schema.tenants)
        .values({
          id: 'tnt_platform_master',
          name: 'Khaeflow Platform Master',
          ownerId: 'usr_sup_deltest',
          currency: 'IDR',
          subscriptionTier: 'ENTERPRISE',
          subscriptionStatus: 'ACTIVE',
          maxOutlets: 999,
          maxEmployees: 999,
          subscriptionExpiresAt: new Date(Date.now() + 86400000 * 365)
        })
        .onConflictDoNothing();
      await tx
        .insert(schema.users)
        .values({
          id: 'usr_sup_deltest',
          tenantId: 'tnt_platform_master',
          role: 'SUPER_ADMIN',
          email: 'superadmin@khaeflow.id',
          name: 'Platform Super Admin',
          passwordHash: '$2a$12$abcdefghijklmnopqrstuv',
          assignedOutletIds: [],
          isActive: true,
          tokenVersion: 1
        })
        .onConflictDoNothing();
    });
    const superAdminToken = generateToken({
      userId: 'usr_sup_deltest',
      tenantId: 'tnt_platform_master',
      role: 'SUPER_ADMIN',
      email: 'superadmin@khaeflow.id',
      name: 'Platform Super Admin',
      assignedOutletIds: [],
      tokenVersion: 1
    });

    // 1. Register Owner & Outlet
    const reg1Res = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Budi Hapus',
        businessName: 'Kopi Hapus Opsional',
        email: ownerEmail,
        phone: '081255667788',
        password: 'KhaeflowPos#2026',
        outletName: 'Outlet Utama',
        outletAddress: 'Jl. Kemang No. 1',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(reg1Res.status, 201);
    const reg1Body = await reg1Res.json();

    // 2. Delete tenant & outlet WITHOUT blacklisting email (blacklistEmail: false)
    const delNoBlacklistRes = await fetch(
      `${baseUrl}/api/superadmin/tenants/${encodeURIComponent(reg1Body.tenant.id)}`,
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superAdminToken}`
        },
        body: JSON.stringify({
          reason: 'Uji hapus tanpa blacklist email',
          blacklistEmail: false
        })
      }
    );
    assert.equal(delNoBlacklistRes.status, 200);
    const delNoBlacklistBody = await delNoBlacklistRes.json();
    assert.equal(delNoBlacklistBody.success, true);
    assert.equal(delNoBlacklistBody.emailBlacklisted, false);
    assert.deepEqual(delNoBlacklistBody.blacklistedEmails, []);
    assert.equal(
      delNoBlacklistBody.suspendedEmails.some((item: any) => item.email === ownerEmail),
      false,
      'Email must NOT be blacklisted when blacklistEmail=false'
    );

    // 3. Verify same email can register again cleanly
    const reg2Res = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Budi Daftar Ulang',
        businessName: 'Kopi Baru Lagi',
        email: ownerEmail,
        phone: '081255667789',
        password: 'KhaeflowPos#2026',
        outletName: 'Outlet Baru',
        outletAddress: 'Jl. Kemang No. 2',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(reg2Res.status, 201, 'Owner email must be allowed to register again after non-blacklist deletion');
    const reg2Body = await reg2Res.json();

    // 4. Delete tenant & outlet WITH blacklisting email (blacklistEmail: true)
    const delWithBlacklistRes = await fetch(
      `${baseUrl}/api/superadmin/tenants/${encodeURIComponent(reg2Body.tenant.id)}`,
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superAdminToken}`
        },
        body: JSON.stringify({
          reason: 'Pelanggaran layanan',
          blacklistEmail: true
        })
      }
    );
    assert.equal(delWithBlacklistRes.status, 200);
    const delWithBlacklistBody = await delWithBlacklistRes.json();
    assert.equal(delWithBlacklistBody.success, true);
    assert.equal(delWithBlacklistBody.emailBlacklisted, true);
    assert.equal(delWithBlacklistBody.blacklistedEmails.includes(ownerEmail), true);

    // 5. Verify same email is now blocked from registering again
    const reg3Res = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Budi Diblokir',
        businessName: 'Kopi Blokir',
        email: ownerEmail,
        phone: '081255667790',
        password: 'KhaeflowPos#2026',
        outletName: 'Outlet Blokir',
        outletAddress: 'Jl. Kemang No. 3',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(reg3Res.status, 403, 'Blacklisted email must be rejected when attempting to register again');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CI/CD Verification — Midtrans Sandbox Snap Token, Status Verification & Isolation', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const { app } = createApp();
  const server = app.listen(0);
  const originalFetch = globalThis.fetch;
  const prevServerKey = process.env.MIDTRANS_SERVER_KEY;
  const prevClientKey = process.env.MIDTRANS_CLIENT_KEY;
  const prevIsProd = process.env.MIDTRANS_IS_PRODUCTION;

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;

    // 1. Register Owner A & Owner B
    const regARes = await originalFetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Dina Midtrans',
        businessName: 'Kopi Dina',
        email: `dinamid.${suffix}@gmail.com`,
        phone: '081344556677',
        password: 'KhaeflowPos#2026',
        outletName: 'Outlet Melawai',
        outletAddress: 'Jl. Melawai No. 1',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regARes.status, 201);
    const regABody = await regARes.json();
    const tokenA = regABody.token as string;

    const regBRes = await originalFetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Tono Lain',
        businessName: 'Kopi Tono',
        email: `tonolain.${suffix}@gmail.com`,
        phone: '081344556688',
        password: 'KhaeflowPos#2026',
        outletName: 'Outlet Blok M',
        outletAddress: 'Jl. Blok M No. 2',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regBRes.status, 201);
    const regBBody = await regBRes.json();
    const tokenB = regBBody.token as string;

    // 2. Unconfigured Midtrans keys -> config returns configured:false, token endpoint returns 503
    delete process.env.MIDTRANS_SERVER_KEY;
    delete process.env.MIDTRANS_CLIENT_KEY;
    process.env.MIDTRANS_IS_PRODUCTION = 'false';

    const unconfRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-config`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(unconfRes.status, 200);
    const unconfBody = await unconfRes.json();
    assert.equal(unconfBody.configured, false);

    const noKeyTokenRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ tier: 'BUSINESS', billingMonths: 6, paymentMethod: 'SNAP_ALL' })
    });
    assert.equal(noKeyTokenRes.status, 503);
    const noKeyBody = await noKeyTokenRes.json();
    assert.equal(noKeyBody.code, 'MIDTRANS_NOT_CONFIGURED');

    // 3. Configure Sandbox Keys & intercept outbound Midtrans Sandbox calls
    process.env.MIDTRANS_SERVER_KEY = 'SB-Mid-server-test-secret';
    process.env.MIDTRANS_CLIENT_KEY = 'SB-Mid-client-test-public';
    process.env.MIDTRANS_IS_PRODUCTION = 'false';

    const confRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-config`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(confRes.status, 200);
    const confBody = await confRes.json();
    assert.equal(confBody.configured, true);
    assert.equal(confBody.isProduction, false);
    assert.equal(confBody.clientKey, 'SB-Mid-client-test-public');
    assert.equal(confBody.snapScriptUrl, 'https://app.sandbox.midtrans.com/snap/snap.js');
    assert.equal('serverKey' in confBody, false, 'Server Key must NEVER be exposed to browser config');

    let capturedSnapRequest: any = null;
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === 'https://app.sandbox.midtrans.com/snap/v1/transactions') {
        capturedSnapRequest = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            token: 'snap_tok_sandbox_12345',
            redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap_tok_sandbox_12345'
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://api.sandbox.midtrans.com/v2/') && url.endsWith('/status')) {
        return new Response(
          JSON.stringify({
            status_code: '200',
            transaction_status: 'settlement',
            payment_type: 'qris',
            gross_amount: String(capturedSnapRequest?.transaction_details?.gross_amount || '0')
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const createSnapRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ tier: 'BUSINESS', billingMonths: 6, paymentMethod: 'SNAP_ALL' })
    });
    assert.equal(createSnapRes.status, 200);
    const createSnapBody = await createSnapRes.json();
    assert.equal(createSnapBody.success, true);
    assert.equal(createSnapBody.snapToken, 'snap_tok_sandbox_12345');
    assert.equal(createSnapBody.invoice.status, 'PENDING');

    // Verify item_details sum matches gross_amount (strict Midtrans requirement)
    const itemsSum = (capturedSnapRequest.item_details as any[]).reduce(
      (sum, item) => sum + Number(item.price) * Number(item.quantity),
      0
    );
    assert.equal(itemsSum, capturedSnapRequest.transaction_details.gross_amount);

    // 4. Tenant B cannot query Tenant A's Midtrans orderId
    const crossStatusRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`
      },
      body: JSON.stringify({ orderId: createSnapBody.orderId })
    });
    assert.equal(crossStatusRes.status, 403);

    // 5. Tenant A verifies status -> settles & activates BUSINESS tier
    const statusRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ orderId: createSnapBody.orderId })
    });
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(statusBody.paid, true);
    assert.equal(statusBody.invoice.status, 'PAID');
    assert.equal(statusBody.tenant.subscription.tier, 'BUSINESS');
    assert.equal(statusBody.tenant.subscription.status, 'ACTIVE');

    // 6. Paid registration via Landing Page starts at FREE_TRIAL until Midtrans settles
    const regPaidRes = await originalFetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Dina Paid',
        businessName: 'Kopi Dina Paid',
        email: `dinapaid.${suffix}@gmail.com`,
        phone: '081355667799',
        password: 'KhaeflowPos#2026',
        outletName: 'Outlet Utama',
        outletAddress: 'Jl. Antasari No. 9',
        tier: 'ENTERPRISE',
        billingMode: 'PAID',
        billingMonths: 12,
        paymentMethod: 'GOPAY'
      })
    });
    assert.equal(regPaidRes.status, 201);
    const regPaidBody = await regPaidRes.json();
    assert.equal(regPaidBody.requiresMidtransPayment, true);
    assert.equal(regPaidBody.pendingUpgrade?.tier, 'ENTERPRISE');
    assert.equal(regPaidBody.tenant.subscription.tier, 'FREE_TRIAL');
    assert.equal(regPaidBody.invoice, undefined);

    const paidRegSnapRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regPaidBody.token}`
      },
      body: JSON.stringify({
        tier: regPaidBody.pendingUpgrade.tier,
        billingMonths: regPaidBody.pendingUpgrade.billingMonths,
        paymentMethod: regPaidBody.pendingUpgrade.paymentMethod
      })
    });
    assert.equal(paidRegSnapRes.status, 200);
    const paidRegSnapBody = await paidRegSnapRes.json();
    assert.deepEqual(capturedSnapRequest.enabled_payments, ['gopay', 'shopeepay']);

    const paidRegStatusRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regPaidBody.token}`
      },
      body: JSON.stringify({ orderId: paidRegSnapBody.orderId })
    });
    assert.equal(paidRegStatusRes.status, 200);
    const paidRegStatusBody = await paidRegStatusRes.json();
    assert.equal(paidRegStatusBody.paid, true);
    assert.equal(paidRegStatusBody.tenant.subscription.tier, 'ENTERPRISE');

    // 7. Verify Midtrans Dashboard "Test Notification URL" ping with MIDTRANS_SIGNATURE_SECRET_KEY
    const prevSigSecret = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    try {
      process.env.MIDTRANS_SIGNATURE_SECRET_KEY = 'sig-secret-test-key-2026';
      const pingOrderId = `payment_notif_test_${suffix}`;
      const pingSig = crypto
        .createHash('sha512')
        .update(`${pingOrderId}20010000.00sig-secret-test-key-2026`)
        .digest('hex');
      const pingRes = await originalFetch(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: pingOrderId,
          status_code: '200',
          gross_amount: '10000.00',
          signature_key: pingSig,
          transaction_status: 'settlement'
        })
      });
      assert.equal(pingRes.status, 200);
      const pingBody = await pingRes.json();
      assert.equal(pingBody.status, 'OK');
      assert.equal(pingBody.testNotification, true);
    } finally {
      if (prevSigSecret === undefined) delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
      else process.env.MIDTRANS_SIGNATURE_SECRET_KEY = prevSigSecret;
    }

    // 8. Verify upstream Midtrans 403 (missing Snap Checkout: Write permission) & 401 diagnostics
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === 'https://app.sandbox.midtrans.com/snap/v1/transactions') {
        return new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const forbiddenSnapRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ tier: 'STARTER', billingMonths: 1, paymentMethod: 'SNAP_ALL' })
    });
    assert.equal(forbiddenSnapRes.status, 502);
    const forbiddenSnapBody = await forbiddenSnapRes.json();
    assert.equal(forbiddenSnapBody.code, 'MIDTRANS_PERMISSION_FORBIDDEN');
    assert.equal(forbiddenSnapBody.source, 'MIDTRANS_UPSTREAM');
    assert.equal(forbiddenSnapBody.midtransStatus, 403);
    assert.match(forbiddenSnapBody.error, /Snap Checkout/i);

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === 'https://app.sandbox.midtrans.com/snap/v1/transactions') {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const unauthSnapRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ tier: 'STARTER', billingMonths: 1, paymentMethod: 'SNAP_ALL' })
    });
    assert.equal(unauthSnapRes.status, 502);
    const unauthSnapBody = await unauthSnapRes.json();
    assert.equal(unauthSnapBody.code, 'MIDTRANS_UNAUTHORIZED');
    assert.equal(unauthSnapBody.midtransStatus, 401);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevServerKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServerKey;
    if (prevClientKey === undefined) delete process.env.MIDTRANS_CLIENT_KEY;
    else process.env.MIDTRANS_CLIENT_KEY = prevClientKey;
    if (prevIsProd === undefined) delete process.env.MIDTRANS_IS_PRODUCTION;
    else process.env.MIDTRANS_IS_PRODUCTION = prevIsProd;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CI/CD Verification — Security Headers, Fail-Closed Webhook, Token Revocation, Hashed PIN & Rate Limit Hardening', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const { app } = createApp();
  const server = app.listen(0);
  const prevServerKey = process.env.MIDTRANS_SERVER_KEY;
  const prevSigKey = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;

    // 1. Verify Security Headers (HSTS, CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, no X-Powered-By)
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-powered-by'), null, 'X-Powered-By must be hidden');
    assert.ok(
      String(healthRes.headers.get('strict-transport-security') || '').includes('max-age=31536000'),
      'HSTS header must be set with max-age=31536000'
    );
    assert.equal(healthRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const cspHeader =
      healthRes.headers.get('content-security-policy') ||
      healthRes.headers.get('content-security-policy-report-only') ||
      '';
    assert.ok(cspHeader.includes("default-src 'self'"), 'CSP must restrict default-src');
    assert.ok(cspHeader.includes('https://app.sandbox.midtrans.com'), 'CSP must allow Midtrans Snap');
    const permPolicy = healthRes.headers.get('permissions-policy') || '';
    assert.ok(permPolicy.includes('camera=()'), 'Permissions-Policy must disable camera');
    assert.ok(permPolicy.includes('bluetooth=(self)'), 'Permissions-Policy must allow thermal printer bluetooth');

    // Public /api/health must not leak internal DB driver or table lists
    const healthBody = await healthRes.json();
    assert.equal(healthBody.status, 'OK');
    assert.equal('driver' in healthBody, false, 'Public /api/health must not expose DB driver');
    assert.equal('missingTables' in healthBody, false, 'Public /api/health must not expose schema tables');

    // 2. Verify Midtrans Webhook Fail-Closed when keys are missing or signature is invalid/forged
    delete process.env.MIDTRANS_SERVER_KEY;
    delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;

    const noKeyWebhookRes = await fetch(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: `KHF-SUB-tnt_fake-ENTERPRISE-12M-${suffix}`,
        status_code: '200',
        gross_amount: '5104224.00',
        transaction_status: 'settlement'
      })
    });
    assert.equal(noKeyWebhookRes.status, 503, 'Webhook must fail-closed (503) when server keys are unconfigured');

    process.env.MIDTRANS_SERVER_KEY = 'SB-Mid-server-strict-key-999';

    const forgedSigWebhookRes = await fetch(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: `KHF-SUB-tnt_fake-ENTERPRISE-12M-${suffix}`,
        status_code: '200',
        gross_amount: '5104224.00',
        signature_key: 'deadbeef0000111122223333444455556666777788889999aaaabbbbccccdddd',
        transaction_status: 'settlement'
      })
    });
    assert.equal(forgedSigWebhookRes.status, 401, 'Webhook must reject invalid signature with 401');

    // 3. Register Owner & Add Employee with Operational PIN -> Verify PIN is hashed & never returned in response
    const ownerRegRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Rama Security',
        businessName: 'Kopi Rama Secure',
        email: `ramasecure.${suffix}@gmail.com`,
        phone: '081277889900',
        password: 'SecureOwnerPass#2026',
        outletName: 'Outlet Sudirman',
        outletAddress: 'Jl. Sudirman No. 1',
        tier: 'BUSINESS',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(ownerRegRes.status, 201);
    const ownerRegBody = await ownerRegRes.json();
    const ownerToken = ownerRegBody.token as string;

    // Activate Starter Trial so we can add staff
    await fetch(`${baseUrl}/api/auth/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        tier: 'STARTER',
        billingMode: 'TRIAL',
        billingMonths: 1,
        paymentMethod: 'FREE_TRIAL'
      })
    });

    // Reject common weak password on employee creation
    const weakPwRes = await fetch(`${baseUrl}/api/auth/add-employee`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        name: 'Kasir Weak',
        email: `kasirweak.${suffix}@gmail.com`,
        phone: '081200001111',
        role: 'KARYAWAN',
        password: '12345678',
        operationalPin: '4321'
      })
    });
    assert.equal(weakPwRes.status, 400, 'Common weak password (12345678) must be rejected');

    const empEmail = `kasirpin.${suffix}@gmail.com`;
    const addEmpRes = await fetch(`${baseUrl}/api/auth/add-employee`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        name: 'Kasir Pin Aman',
        email: empEmail,
        phone: '081233445566',
        role: 'KARYAWAN',
        password: 'StrongCashierPass#88',
        operationalPin: '7531'
      })
    });
    assert.equal(addEmpRes.status, 201);
    const addEmpBody = await addEmpRes.json();
    const employeeId = addEmpBody.employee.id as string;
    assert.equal(addEmpBody.employee.hasOperationalPin, true);
    assert.equal('operationalPin' in addEmpBody.employee, false, 'operationalPin must never be exposed in API payload');

    // Login as Employee -> verify operationalPin is still not leaked even to self, and /api/auth/verify-pin works
    const empLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: empEmail,
        password: 'StrongCashierPass#88'
      })
    });
    assert.equal(empLoginRes.status, 200);
    const empLoginBody = await empLoginRes.json();
    const empToken = empLoginBody.token as string;
    assert.equal(empLoginBody.user.hasOperationalPin, true);
    assert.equal('operationalPin' in empLoginBody.user, false, 'operationalPin must never be returned on login even to self');

    const wrongPinRes = await fetch(`${baseUrl}/api/auth/verify-pin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${empToken}`
      },
      body: JSON.stringify({ pin: '0000' })
    });
    assert.equal(wrongPinRes.status, 401);

    const rightPinRes = await fetch(`${baseUrl}/api/auth/verify-pin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${empToken}`
      },
      body: JSON.stringify({ pin: '7531' })
    });
    assert.equal(rightPinRes.status, 200);
    const rightPinBody = await rightPinRes.json();
    assert.equal(rightPinBody.valid, true);

    // 4. Deactivate employee -> existing JWT token must immediately be rejected (403)
    const deactivateRes = await fetch(`${baseUrl}/api/auth/employees/${encodeURIComponent(employeeId)}/deactivate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      }
    });
    assert.equal(deactivateRes.status, 200);

    const meAfterDeactivateRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${empToken}` }
    });
    assert.equal(meAfterDeactivateRes.status, 403, 'Deactivated user token must be rejected immediately');

    // 5. Logout revokes active token via tokenVersion increment
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(logoutRes.status, 200);

    const meAfterLogoutRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(meAfterLogoutRes.status, 401, 'Logged-out token must be rejected via tokenVersion mismatch');
  } finally {
    if (prevServerKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServerKey;
    if (prevSigKey === undefined) delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    else process.env.MIDTRANS_SIGNATURE_SECRET_KEY = prevSigKey;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CI/CD Verification — Store PIN Unlock Flow, Per-User Verify-PIN Rate Limit, Production Webhook 503 & Atomic Activation, Outlet QRIS RBAC & POS Payment Controls', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const { app } = createApp();
  const server = app.listen(0);
  const originalFetch = globalThis.fetch;
  const prevServerKey = process.env.MIDTRANS_SERVER_KEY;
  const prevClientKey = process.env.MIDTRANS_CLIENT_KEY;
  const prevIsProd = process.env.MIDTRANS_IS_PRODUCTION;

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;

    // 1. Verify tightened CSP has no ws:/wss: wildcard in connect-src and no wildcard https: in img-src
    const healthRes = await originalFetch(`${baseUrl}/api/health`);
    const cspHeader =
      healthRes.headers.get('content-security-policy') ||
      healthRes.headers.get('content-security-policy-report-only') ||
      '';
    assert.equal(cspHeader.includes('wss:'), false, 'CSP connect-src must not contain wildcard wss:');
    assert.equal(cspHeader.includes('ws:'), false, 'CSP connect-src must not contain wildcard ws:');
    assert.equal(cspHeader.includes('img-src \'self\' data: blob: https:;'), false, 'CSP img-src must not contain wildcard https:');

    // 2. Register Owner, activate Starter Trial, and add Cashier with PIN 8642
    const ownerEmail = `owner.followup.${suffix}@gmail.com`;
    const regOwnerRes = await originalFetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Owner Hardening',
        businessName: 'Kopi Hardening',
        email: ownerEmail,
        phone: '081266778899',
        password: 'StrongOwnerPass#2026',
        outletName: 'Outlet Menteng',
        outletAddress: 'Jl. Menteng Raya No. 12',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regOwnerRes.status, 201);
    const regOwnerBody = await regOwnerRes.json();
    const ownerToken = regOwnerBody.token as string;
    const tenantId = regOwnerBody.tenant.id as string;
    const outletId = regOwnerBody.outlet.id as string;

    await originalFetch(`${baseUrl}/api/auth/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        tier: 'STARTER',
        billingMode: 'TRIAL',
        billingMonths: 1,
        paymentMethod: 'FREE_TRIAL'
      })
    });

    const cashierEmail = `cashier.followup.${suffix}@gmail.com`;
    const addCashierRes = await originalFetch(`${baseUrl}/api/auth/add-employee`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        name: 'Kasir Store Flow',
        email: cashierEmail,
        phone: '081266778800',
        role: 'KARYAWAN',
        password: 'StrongCashierPass#99',
        operationalPin: '8642',
        assignedOutletIds: [outletId]
      })
    });
    assert.equal(addCashierRes.status, 201);

    // 3. Test Store-Level Flow: repo.login -> repo.unlockCashierWithPin -> per-user rate limit on /verify-pin -> repo.logout
    const { repo } = await import('../../services/store');
    const { resetVerifyPinRateLimit } = await import('../routes/auth');
    resetVerifyPinRateLimit();

    // Route relative /api/* calls from store/authApi to our ephemeral test server
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (typeof url === 'string' && url.startsWith('/api/')) {
        return originalFetch(`${baseUrl}${url}`, init);
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const storeLoginRes = await repo.login(cashierEmail, 'StrongCashierPass#99');
    assert.equal(storeLoginRes.success, true, 'Store login should succeed');
    assert.equal(
      'operationalPin' in (repo.getCurrentUser() || {}),
      false,
      'Store user object must not carry raw operationalPin'
    );

    const storeCorrectUnlock = await repo.unlockCashierWithPin('8642');
    assert.equal(storeCorrectUnlock.success, true, 'Store unlockCashierWithPin must verify online via /api/auth/verify-pin');

    // Trigger 5 wrong PIN attempts via store -> 6th attempt must be rate-limited (429)
    for (let i = 0; i < 5; i++) {
      const wrongRes = await repo.unlockCashierWithPin('1111');
      assert.equal(wrongRes.success, false);
    }
    const rateLimitedUnlock = await repo.unlockCashierWithPin('8642');
    assert.equal(
      rateLimitedUnlock.success,
      false,
      'After 5 failed PIN attempts, even the correct PIN must be blocked by per-user rate limit (429)'
    );
    assert.match(rateLimitedUnlock.message, /Terlalu banyak percobaan PIN/i);
    resetVerifyPinRateLimit();

    // Verify store logout calls POST /api/auth/logout and revokes token
    const cashierTokenBeforeLogout = (await import('../../services/authApi')).authApi.getToken();
    assert.ok(cashierTokenBeforeLogout);
    const logoutStoreRes = await repo.logout();
    assert.equal(logoutStoreRes.success, true);
    assert.equal(repo.getCurrentUser(), null);

    const meAfterStoreLogout = await originalFetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${cashierTokenBeforeLogout}` }
    });
    assert.equal(meAfterStoreLogout.status, 401, 'Token must be revoked on server after repo.logout()');

    // 4. Re-login cashier for RBAC check on PUT /api/auth/outlets/:id/qris
    const cashierLogin2 = await originalFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: cashierEmail,
        password: 'StrongCashierPass#99'
      })
    });
    assert.equal(cashierLogin2.status, 200);
    const cashierToken2 = (await cashierLogin2.json()).token as string;

    const sampleQris1 =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const sampleQris2 =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEElEQVR42mNk+M9QzwAEjDAGACLBBAX67/6bAAAAAElFTkSuQmCC';

    const cashierQrisDenied = await originalFetch(
      `${baseUrl}/api/auth/outlets/${encodeURIComponent(outletId)}/qris`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cashierToken2}`
        },
        body: JSON.stringify({ qrisImageDataUrl: sampleQris1 })
      }
    );
    assert.equal(cashierQrisDenied.status, 403, 'KARYAWAN must be forbidden from updating outlet QRIS');

    const ownerQrisUpdate1 = await originalFetch(
      `${baseUrl}/api/auth/outlets/${encodeURIComponent(outletId)}/qris`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        },
        body: JSON.stringify({ qrisImageDataUrl: sampleQris1 })
      }
    );
    assert.equal(ownerQrisUpdate1.status, 200);
    const ownerQrisBody1 = await ownerQrisUpdate1.json();
    assert.equal(ownerQrisBody1.outlet.qrisImageDataUrl, sampleQris1);
    assert.equal(ownerQrisBody1.oldImageSha256, 'NONE');
    const expectedHash1 = crypto.createHash('sha256').update(sampleQris1).digest('hex');
    assert.equal(ownerQrisBody1.newImageSha256, expectedHash1);

    const ownerQrisUpdate2 = await originalFetch(
      `${baseUrl}/api/auth/outlets/${encodeURIComponent(outletId)}/qris`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        },
        body: JSON.stringify({ qrisImageDataUrl: sampleQris2 })
      }
    );
    assert.equal(ownerQrisUpdate2.status, 200);
    const ownerQrisBody2 = await ownerQrisUpdate2.json();
    assert.equal(ownerQrisBody2.oldImageSha256, expectedHash1, 'Audit log must record SHA-256 hash of previous QRIS image');
    assert.equal(
      ownerQrisBody2.newImageSha256,
      crypto.createHash('sha256').update(sampleQris2).digest('hex'),
      'Audit log must record SHA-256 hash of new QRIS image'
    );

    // 5. Verify POS Order Sync Payment Reference & Authoritative Total/CashGiven Consistency (Points 9b & 9d)
    const createProdRes = await originalFetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        outletId,
        name: 'Manual Brew V60',
        category: 'Manual Brew',
        basePrice: 35000,
        isAvailable: true
      })
    });
    assert.equal(createProdRes.status, 201);
    const productId = (await createProdRes.json()).product.id as string;

    // 5a. Reject TRANSFER order without paymentReference >= 4 chars
    const missingRefOrderRes = await originalFetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken2}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_ord_noref_${suffix}`,
            tenantId,
            type: 'ORDER',
            payload: {
              id: `ord_noref_${suffix}`,
              tenantId,
              outletId,
              items: [{ productId, productName: 'Manual Brew V60', quantity: 1, unitPrice: 35000, itemTotal: 35000, itemHPP: 0 }],
              subtotal: 35000,
              taxAmount: 3500,
              serviceChargeAmount: 0,
              discountAmount: 0,
              totalAmount: 38500,
              paymentMethod: 'TRANSFER',
              paymentStatus: 'PAID',
              paymentReference: 'AB'
            }
          }
        ]
      })
    });
    assert.equal(missingRefOrderRes.status, 400, 'TRANSFER with paymentReference < 4 chars must be rejected with 400');

    // 5b. Accept ORDER with price/total discrepancy as NEEDS_REVIEW (quarantined) instead of rejecting
    const tamperedTotalRes = await originalFetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken2}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_ord_badtot_${suffix}`,
            tenantId,
            type: 'ORDER',
            payload: {
              id: `ord_badtot_${suffix}`,
              tenantId,
              outletId,
              items: [{ productId, productName: 'Manual Brew V60', quantity: 1, unitPrice: 35000, itemTotal: 35000, itemHPP: 0 }],
              subtotal: 35000,
              taxAmount: 0,
              serviceChargeAmount: 0,
              discountAmount: 0,
              totalAmount: 10000,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              cashGiven: 10000,
              cashChange: 0
            }
          }
        ]
      })
    });
    assert.equal(tamperedTotalRes.status, 200, 'Discrepant client totalAmount must be accepted with 200 and marked NEEDS_REVIEW');

    // 5c. Accept valid TRANSFER order with paymentReference >= 4 chars and consistent totalAmount
    const validTransferOrderRes = await originalFetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken2}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_ord_oktrf_${suffix}`,
            tenantId,
            type: 'ORDER',
            payload: {
              id: `ord_oktrf_${suffix}`,
              tenantId,
              outletId,
              items: [{ productId, productName: 'Manual Brew V60', quantity: 1, unitPrice: 35000, itemTotal: 35000, itemHPP: 0 }],
              subtotal: 35000,
              taxAmount: 3500,
              serviceChargeAmount: 0,
              discountAmount: 0,
              totalAmount: 38500,
              paymentMethod: 'TRANSFER',
              paymentStatus: 'PAID',
              paymentReference: 'BCA-88990011'
            }
          }
        ]
      })
    });
    assert.equal(validTransferOrderRes.status, 200);

    // 6. Verify Midtrans Webhook Hardening (Point 4):
    //    - 404 when server-created invoice does not exist
    //    - 400 when invoice tenant mismatches
    //    - 503 in production when Core API cross-check fails
    //    - Atomic single activation on parallel webhook deliveries
    process.env.MIDTRANS_SERVER_KEY = 'SB-Mid-server-hardening-4455';
    process.env.MIDTRANS_CLIENT_KEY = 'SB-Mid-client-hardening-4455';
    process.env.MIDTRANS_IS_PRODUCTION = 'false';

    const unknownOrderId = `KHF-SUB-${tenantId}-BUSINESS-6M-999999999`;
    const unknownGross = '1492506.00';
    const unknownSig = crypto
      .createHash('sha512')
      .update(`${unknownOrderId}200${unknownGross}${process.env.MIDTRANS_SERVER_KEY}`)
      .digest('hex');

    const unknownInvWebhookRes = await originalFetch(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: unknownOrderId,
        status_code: '200',
        gross_amount: unknownGross,
        signature_key: unknownSig,
        transaction_status: 'settlement',
        fraud_status: 'accept'
      })
    });
    assert.equal(unknownInvWebhookRes.status, 404, 'Webhook must reject unknown order_id not created by server with 404');

    // Create a legitimate server invoice via /midtrans-token
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.includes('/snap/v1/transactions')) {
        return new Response(
          JSON.stringify({
            token: 'snap_tok_atomic_test',
            redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap_tok_atomic_test'
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const snapCreateRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        tier: 'BUSINESS',
        billingMonths: 6,
        paymentMethod: 'QRIS'
      })
    });
    assert.equal(snapCreateRes.status, 200);
    const snapCreateBody = await snapCreateRes.json();
    const realOrderId = snapCreateBody.orderId as string;
    const realGross = `${snapCreateBody.grossAmount}.00`;
    const realSig = crypto
      .createHash('sha512')
      .update(`${realOrderId}200${realGross}${process.env.MIDTRANS_SERVER_KEY}`)
      .digest('hex');

    // 6b. Reject mismatched tenant in custom_field1 with 400
    const mismatchTenantRes = await originalFetch(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: realOrderId,
        status_code: '200',
        gross_amount: realGross,
        signature_key: realSig,
        transaction_status: 'settlement',
        fraud_status: 'accept',
        custom_field1: 'tnt_another_tenant_id'
      })
    });
    assert.equal(mismatchTenantRes.status, 400, 'Webhook must reject mismatched tenantId with 400');

    // 6c. In production mode, if Core API cross-check fails (e.g. 500 or network error), webhook must return 503
    process.env.MIDTRANS_IS_PRODUCTION = 'true';
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === `https://api.midtrans.com/v2/${encodeURIComponent(realOrderId)}/status`) {
        return new Response(JSON.stringify({ status_message: 'Upstream Gateway Timeout' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const prodCoreFailRes = await originalFetch(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: realOrderId,
        status_code: '200',
        gross_amount: realGross,
        signature_key: realSig,
        transaction_status: 'settlement',
        fraud_status: 'accept',
        custom_field1: tenantId
      })
    });
    assert.equal(prodCoreFailRes.status, 503, 'Production webhook must return 503 when Core API cross-check fails');

    // 6d. When Core API cross-check succeeds, two parallel webhook requests must activate atomically only ONCE
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === `https://api.midtrans.com/v2/${encodeURIComponent(realOrderId)}/status`) {
        return new Response(
          JSON.stringify({
            status_code: '200',
            transaction_status: 'settlement',
            fraud_status: 'accept',
            gross_amount: realGross,
            payment_type: 'qris',
            transaction_id: 'mid_tx_atomic_001'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const webhookPayload = JSON.stringify({
      order_id: realOrderId,
      status_code: '200',
      gross_amount: realGross,
      signature_key: realSig,
      transaction_status: 'settlement',
      fraud_status: 'accept',
      payment_type: 'qris',
      custom_field1: tenantId
    });

    const [parallelRes1, parallelRes2] = await Promise.all([
      originalFetch(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: webhookPayload
      }),
      originalFetch(`${baseUrl}/api/auth/subscription/webhook/midtrans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: webhookPayload
      })
    ]);
    assert.equal(parallelRes1.status, 200);
    assert.equal(parallelRes2.status, 200);
    const [body1, body2] = await Promise.all([parallelRes1.json(), parallelRes2.json()]);
    const activatedCount = [body1, body2].filter((b) => b.activated === true && !b.idempotent).length;
    const idempotentCount = [body1, body2].filter((b) => b.idempotent === true).length;
    assert.equal(activatedCount, 1, 'Exactly one parallel webhook request must perform activation');
    assert.equal(idempotentCount, 1, 'The concurrent duplicate webhook request must be handled idempotently');
  } finally {
    globalThis.fetch = originalFetch;
    if (prevServerKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServerKey;
    if (prevClientKey === undefined) delete process.env.MIDTRANS_CLIENT_KEY;
    else process.env.MIDTRANS_CLIENT_KEY = prevClientKey;
    if (prevIsProd === undefined) delete process.env.MIDTRANS_IS_PRODUCTION;
    else process.env.MIDTRANS_IS_PRODUCTION = prevIsProd;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('FASE 1 — Midtrans Subscription Security Hardening (Fail-Closed 503, Signature 401, Integer Rupiah Validation, Forged Order/Tier Rejection, 2x Idempotency, Production Simulation Block & App Restart Persistence)', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const { app: app1 } = createApp();
  const server1 = app1.listen(0);
  const originalFetch = globalThis.fetch;
  const prevServerKey = process.env.MIDTRANS_SERVER_KEY;
  const prevClientKey = process.env.MIDTRANS_CLIENT_KEY;
  const prevSigKey = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
  const prevIsProd = process.env.MIDTRANS_IS_PRODUCTION;
  const prevNodeEnv = process.env.NODE_ENV;

  let server2: ReturnType<typeof app1.listen> | null = null;

  try {
    const address1 = server1.address();
    assert.ok(address1 && typeof address1 === 'object');
    const baseUrl1 = `http://127.0.0.1:${address1.port}`;
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;

    // 1. Register Tenant A and Tenant B
    const regARes = await originalFetch(`${baseUrl1}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Fase Satu Owner A',
        businessName: 'Kopi Fase Satu A',
        email: `fase1a.${suffix}@gmail.com`,
        phone: '081211112222',
        password: 'StrongPassword#2026',
        outletName: 'Cabang Utama A',
        outletAddress: 'Jl. Gatot Subroto No. 10',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regARes.status, 201);
    const regABody = await regARes.json();
    const tokenA = regABody.token as string;
    const tenantIdA = regABody.tenant.id as string;

    const regBRes = await originalFetch(`${baseUrl1}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Fase Satu Owner B',
        businessName: 'Kopi Fase Satu B',
        email: `fase1b.${suffix}@gmail.com`,
        phone: '081233334444',
        password: 'StrongPassword#2026',
        outletName: 'Cabang Utama B',
        outletAddress: 'Jl. Rasuna Said No. 20',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regBRes.status, 201);
    const regBBody = await regBRes.json();
    const tokenB = regBBody.token as string;
    const tenantIdB = regBBody.tenant.id as string;

    // 2. Test Webhook without key (or with placeholder key) -> 503 on POST /api/auth/subscription/midtrans/webhook
    delete process.env.MIDTRANS_SERVER_KEY;
    delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;

    const noKeyRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: `KHF-SUB-${tenantIdA}-STARTER-1M-1000`,
        status_code: '200',
        gross_amount: '143190.00',
        transaction_status: 'settlement'
      })
    });
    assert.equal(noKeyRes.status, 503, 'Webhook without key must return 503 (fail-closed)');

    process.env.MIDTRANS_SERVER_KEY = 'GANTI_DENGAN_SECRET_ACAK_MIN_32_BYTE';
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY = 'GANTI_DENGAN_SECRET_ACAK_MIN_32_BYTE';
    const placeholderKeyRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: `KHF-SUB-${tenantIdA}-STARTER-1M-1000`,
        status_code: '200',
        gross_amount: '143190.00',
        transaction_status: 'settlement'
      })
    });
    assert.equal(placeholderKeyRes.status, 503, 'Webhook with placeholder key must return 503 (fail-closed)');

    // Configure valid Sandbox keys
    const activeServerKey = 'SB-Mid-server-fase1-secure-key-2026';
    process.env.MIDTRANS_SERVER_KEY = activeServerKey;
    process.env.MIDTRANS_CLIENT_KEY = 'SB-Mid-client-fase1-secure-key-2026';
    delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    process.env.MIDTRANS_IS_PRODUCTION = 'false';

    // 3. Create legitimate pending invoice on server via /midtrans-token for STARTER 1 Month (Rp 129.000 + 11% PPN = Rp 143.190)
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === 'https://app.sandbox.midtrans.com/snap/v1/transactions') {
        return new Response(
          JSON.stringify({
            token: 'snap_tok_fase1_starter',
            redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap_tok_fase1_starter'
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const createTokenRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        tier: 'STARTER',
        billingMonths: 1,
        paymentMethod: 'QRIS'
      })
    });
    assert.equal(createTokenRes.status, 200);
    const createTokenBody = await createTokenRes.json();
    const orderIdA = createTokenBody.orderId as string;
    const expectedTotalRupiah = createTokenBody.invoice.totalAmount as number;
    assert.equal(expectedTotalRupiah, 143190);

    // 4. Test invalid signature -> 401
    const badSigRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: orderIdA,
        status_code: '200',
        gross_amount: `${expectedTotalRupiah}.00`,
        signature_key: '0'.repeat(128),
        transaction_status: 'settlement'
      })
    });
    assert.equal(badSigRes.status, 401, 'Webhook with invalid signature must return 401');

    // 5. Test nominal beda (different integer & floating point cents) -> 400 & audit logged
    const tamperedGross = '10000.00';
    const tamperedGrossSig = crypto
      .createHash('sha512')
      .update(`${orderIdA}200${tamperedGross}${activeServerKey}`)
      .digest('hex');

    const auditLogsBefore = await withSystemTransaction(async (tx) => tx.select().from(schema.auditLogs));
    const wrongNominalRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: orderIdA,
        status_code: '200',
        gross_amount: tamperedGross,
        signature_key: tamperedGrossSig,
        transaction_status: 'settlement'
      })
    });
    assert.equal(wrongNominalRes.status, 400, 'Webhook with mismatched gross_amount must be rejected with 400');
    const auditLogsAfter = await withSystemTransaction(async (tx) => tx.select().from(schema.auditLogs));
    assert.ok(
      auditLogsAfter.length > auditLogsBefore.length &&
        auditLogsAfter.some((l: any) => l.action === 'MIDTRANS_WEBHOOK_GROSS_MISMATCH'),
      'Mismatched gross_amount must be recorded in audit logs'
    );

    // Float cents tampering (e.g. "143190.50") must also be rejected by strict integer Rupiah validator
    const floatGross = `${expectedTotalRupiah}.50`;
    const floatGrossSig = crypto
      .createHash('sha512')
      .update(`${orderIdA}200${floatGross}${activeServerKey}`)
      .digest('hex');
    const floatNominalRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: orderIdA,
        status_code: '200',
        gross_amount: floatGross,
        signature_key: floatGrossSig,
        transaction_status: 'settlement'
      })
    });
    assert.equal(floatNominalRes.status, 400, 'Float gross_amount with non-zero cents must be rejected with 400');

    // 6. Test forged order_id or tampered tenant/tier in custom_field -> rejected (404 / 400)
    const forgedOrderId = `KHF-SUB-${tenantIdB}-ENTERPRISE-12M-999999`;
    const forgedOrderSig = crypto
      .createHash('sha512')
      .update(`${forgedOrderId}200${expectedTotalRupiah}.00${activeServerKey}`)
      .digest('hex');
    const forgedOrderRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: forgedOrderId,
        status_code: '200',
        gross_amount: `${expectedTotalRupiah}.00`,
        signature_key: forgedOrderSig,
        transaction_status: 'settlement'
      })
    });
    assert.equal(forgedOrderRes.status, 404, 'Forged order_id without DB invoice record must return 404');

    const validGrossStr = `${expectedTotalRupiah}.00`;
    const validSig = crypto
      .createHash('sha512')
      .update(`${orderIdA}200${validGrossStr}${activeServerKey}`)
      .digest('hex');

    // Tampered custom_field2 trying to escalate STARTER invoice to ENTERPRISE
    const escalateTierRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: orderIdA,
        status_code: '200',
        gross_amount: validGrossStr,
        signature_key: validSig,
        transaction_status: 'settlement',
        custom_field1: tenantIdA,
        custom_field2: 'ENTERPRISE',
        custom_field3: '12'
      })
    });
    assert.equal(escalateTierRes.status, 400, 'Tampered tier in custom_field2 must be rejected with 400');

    // Tampered custom_field1 trying to credit Tenant B using Tenant A's invoice
    const hijackTenantRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: orderIdA,
        status_code: '200',
        gross_amount: validGrossStr,
        signature_key: validSig,
        transaction_status: 'settlement',
        custom_field1: tenantIdB,
        custom_field2: 'STARTER',
        custom_field3: '1'
      })
    });
    assert.equal(hijackTenantRes.status, 400, 'Tampered tenantId in custom_field1 must be rejected with 400');

    // 7. Test verify-status endpoint validates nominal & tenant ownership
    const crossVerifyRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/verify-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`
      },
      body: JSON.stringify({ orderId: orderIdA })
    });
    assert.equal(crossVerifyRes.status, 403, 'verify-status must reject another tenant trying to claim orderIdA');

    // Mock Core API returning wrong gross_amount during verify-status
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === `https://api.sandbox.midtrans.com/v2/${encodeURIComponent(orderIdA)}/status`) {
        return new Response(
          JSON.stringify({
            status_code: '200',
            transaction_status: 'settlement',
            fraud_status: 'accept',
            gross_amount: '5000.00',
            payment_type: 'qris'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const badGrossVerifyRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/verify-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ orderId: orderIdA })
    });
    assert.equal(badGrossVerifyRes.status, 400, 'verify-status must reject mismatched gross_amount with 400');

    // 8. Test status_code and capture fraud_status rules on webhook
    // Reset globalThis.fetch so webhook does not get mocked 5000.00
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === `https://api.sandbox.midtrans.com/v2/${encodeURIComponent(orderIdA)}/status`) {
        return new Response(
          JSON.stringify({
            status_code: '200',
            transaction_status: 'capture',
            fraud_status: 'challenge',
            gross_amount: validGrossStr,
            payment_type: 'credit_card'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const captureChallengeRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: orderIdA,
        status_code: '200',
        gross_amount: validGrossStr,
        signature_key: validSig,
        transaction_status: 'capture',
        fraud_status: 'challenge'
      })
    });
    assert.equal(captureChallengeRes.status, 200);
    const captureChallengeBody = await captureChallengeRes.json();
    assert.equal(captureChallengeBody.activated, false, 'capture with fraud_status=challenge must NOT activate plan');

    // 9. Test webhook sent 2x -> activated only once
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === `https://api.sandbox.midtrans.com/v2/${encodeURIComponent(orderIdA)}/status`) {
        return new Response(
          JSON.stringify({
            status_code: '200',
            transaction_status: 'settlement',
            fraud_status: 'accept',
            gross_amount: validGrossStr,
            payment_type: 'qris',
            transaction_id: 'mid_tx_fase1_ok'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const validWebhookPayload = JSON.stringify({
      order_id: orderIdA,
      status_code: '200',
      gross_amount: validGrossStr,
      signature_key: validSig,
      transaction_status: 'settlement',
      fraud_status: 'accept',
      payment_type: 'qris'
    });

    const firstWebhookRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: validWebhookPayload
    });
    assert.equal(firstWebhookRes.status, 200);
    const firstWebhookBody = await firstWebhookRes.json();
    assert.equal(firstWebhookBody.activated, true);
    assert.equal(firstWebhookBody.idempotent, false);
    assert.equal(firstWebhookBody.tier, 'STARTER');
    const firstExpiresAt = firstWebhookBody.expiresAt;

    const secondWebhookRes = await originalFetch(`${baseUrl1}/api/auth/subscription/midtrans/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: validWebhookPayload
    });
    assert.equal(secondWebhookRes.status, 200);
    const secondWebhookBody = await secondWebhookRes.json();
    assert.equal(secondWebhookBody.activated, false, 'Second webhook delivery must not re-activate');
    assert.equal(secondWebhookBody.idempotent, true, 'Second webhook delivery must return idempotent: true');
    assert.equal(secondWebhookBody.expiresAt, firstExpiresAt, 'Subscription expiry must not be extended twice');

    // 10. Test internal payment simulation blocked in production (NODE_ENV === 'production')
    const prevJwtSecret = process.env.JWT_SECRET;
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = prevJwtSecret || 'khaeflow-test-only-jwt-secret-key-not-for-prod-32c';
    try {
      const prodSimRes = await originalFetch(`${baseUrl1}/api/auth/subscription/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenA}`
        },
        body: JSON.stringify({
          tier: 'BUSINESS',
          billingMonths: 6,
          paymentMethod: 'QRIS'
        })
      });
      assert.equal(prodSimRes.status, 403, 'Internal paid checkout simulation must be blocked with 403 in production');
      const prodSimBody = await prodSimRes.json();
      assert.equal(prodSimBody.code, 'SIMULATION_DISABLED_IN_PRODUCTION');
    } finally {
      process.env.NODE_ENV = prevNodeEnv || 'test';
      if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwtSecret;
    }

    // 11. Test simulated restart (close app1, re-create app2 via createApp()) preserves invoices
    await new Promise<void>((resolve) => server1.close(() => resolve()));
    const { app: app2 } = createApp();
    server2 = app2.listen(0);
    const address2 = server2.address();
    assert.ok(address2 && typeof address2 === 'object');
    const baseUrl2 = `http://127.0.0.1:${address2.port}`;

    const invoicesAfterRestartRes = await originalFetch(`${baseUrl2}/api/auth/subscription/invoices`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(invoicesAfterRestartRes.status, 200);
    const invoicesAfterRestartBody = await invoicesAfterRestartRes.json();
    assert.equal(invoicesAfterRestartBody.success, true);
    const persistedInvoice = invoicesAfterRestartBody.invoices.find(
      (inv: any) => inv.invoiceNumber === orderIdA
    );
    assert.ok(persistedInvoice, 'Invoice must survive app instance re-creation');
    assert.equal(persistedInvoice.status, 'PAID');
    assert.equal(persistedInvoice.totalAmount, 143190);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.NODE_ENV = prevNodeEnv;
    if (prevServerKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServerKey;
    if (prevClientKey === undefined) delete process.env.MIDTRANS_CLIENT_KEY;
    else process.env.MIDTRANS_CLIENT_KEY = prevClientKey;
    if (prevSigKey === undefined) delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    else process.env.MIDTRANS_SIGNATURE_SECRET_KEY = prevSigKey;
    if (prevIsProd === undefined) delete process.env.MIDTRANS_IS_PRODUCTION;
    else process.env.MIDTRANS_IS_PRODUCTION = prevIsProd;
    if (server2) {
      await new Promise<void>((resolve) => server2!.close(() => resolve()));
    } else {
      await new Promise<void>((resolve) => server1.close(() => resolve()));
    }
  }
});

test('FASE 2 — Authentication, Session Rotation, Reuse Family Revocation, Password & PIN Hardening, and Startup Secret Validation', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const { app } = createApp();
  const server = app.listen(0);
  const prevJwtSecret = process.env.JWT_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;

    const { validateEnvironment, isProductionEnvironment } = await import('../../../server');
    const {
      getJwtSecret,
      generateToken,
      invalidateUserAuthCache
    } = await import('../middleware/auth');
    const {
      getBcryptCostFromHash,
      getProgressivePinLockoutMs,
      resetVerifyPinRateLimit
    } = await import('../routes/auth');
    const { safeSecretEqual } = await import('../routes/superadmin');
    const { migrateExistingPlaintextOperationalPins } = await import('../db');
    const bcrypt = (await import('bcryptjs')).default;

    // 1. Weak / Empty / Placeholder JWT_SECRET -> Startup MUST Fail, and non-explicit NODE_ENV is treated as production
    assert.equal(isProductionEnvironment({ NODE_ENV: 'production' }), true);
    assert.equal(isProductionEnvironment({ NODE_ENV: 'staging' }), true, 'NODE_ENV=staging must be treated as production');
    assert.equal(isProductionEnvironment({ NODE_ENV: '' }), true, 'Unset/empty NODE_ENV must be treated as production');
    assert.equal(isProductionEnvironment({ NODE_ENV: 'development' }), false);
    assert.equal(isProductionEnvironment({ NODE_ENV: 'test' }), false);

    // 1a. Empty JWT_SECRET in production or development -> fails startup
    assert.throws(
      () => validateEnvironment({ NODE_ENV: 'production', JWT_SECRET: '' }),
      /JWT_SECRET is not set/i,
      'Empty JWT_SECRET in production must fail startup'
    );
    assert.throws(
      () => validateEnvironment({ NODE_ENV: 'development', JWT_SECRET: '' }),
      /JWT_SECRET is not set/i,
      'Empty JWT_SECRET in development must also fail startup (no hardcoded/ephemeral fallback)'
    );
    assert.throws(
      () => getJwtSecret({ NODE_ENV: 'development', JWT_SECRET: '' }),
      /JWT_SECRET wajib dikonfigurasi/i,
      'getJwtSecret must throw when JWT_SECRET is empty outside test'
    );

    // 1b. Short JWT_SECRET (< 32 chars) -> fails startup even in test/development
    assert.throws(
      () => validateEnvironment({ NODE_ENV: 'test', JWT_SECRET: 'too-short-secret-123' }),
      /at least 32 characters/i,
      'Short JWT_SECRET (< 32 chars) must fail startup'
    );
    assert.throws(
      () => getJwtSecret({ NODE_ENV: 'test', JWT_SECRET: 'too-short-secret-123' }),
      /minimal harus 32 karakter/i,
      'getJwtSecret must reject JWT_SECRET < 32 chars'
    );

    // 1c. Placeholder / Example JWT_SECRET -> fails startup
    assert.throws(
      () =>
        validateEnvironment({
          NODE_ENV: 'development',
          JWT_SECRET: 'GANTI_DENGAN_SECRET_ACAK_MIN_32_BYTE'
        }),
      /forbidden placeholder/i,
      'Example placeholder JWT_SECRET must fail startup'
    );
    assert.throws(
      () =>
        getJwtSecret({
          NODE_ENV: 'production',
          JWT_SECRET: 'khaeflow-saas-secure-jwt-secret-key-32chars'
        }),
      /nilai contoh\/placeholder yang dilarang/i,
      'Legacy hardcoded JWT_SECRET must be rejected'
    );

    // 2. Password Policy: Min 10 Chars, Block Common Passwords, Bcrypt Cost 12, Auto-Rehash Legacy Cost 10 & 8-Char Login
    const shortPwRegRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Short Pass',
        businessName: 'Kopi Short',
        email: `shortpw.${suffix}@gmail.com`,
        phone: '081211112222',
        password: 'Short9Chr', // 9 chars (< 10)
        outletName: 'Outlet 1',
        outletAddress: 'Jl. Short 1'
      })
    });
    assert.equal(shortPwRegRes.status, 400, 'Password < 10 characters must be rejected on registration');

    const commonPwRegRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Common Pass',
        businessName: 'Kopi Common',
        email: `commonpw.${suffix}@gmail.com`,
        phone: '081211112233',
        password: 'password123', // 11 chars, but common weak password
        outletName: 'Outlet 1',
        outletAddress: 'Jl. Common 1'
      })
    });
    assert.equal(commonPwRegRes.status, 400, 'Common 10+ char password (password123) must be rejected');

    // Register valid Owner -> verify password stored with bcrypt cost 12 and refresh cookie issued
    const ownerEmail = `owner.phase2.${suffix}@gmail.com`;
    const ownerRegRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Owner Phase 2',
        businessName: 'Kopi Phase 2',
        email: ownerEmail,
        phone: '081288889999',
        password: 'OwnerStrongPassword#2026',
        outletName: 'Outlet Pusat',
        outletAddress: 'Jl. Gatot Subroto No. 10',
        tier: 'BUSINESS',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(ownerRegRes.status, 201);
    const ownerRegSetCookie = ownerRegRes.headers.get('set-cookie') || '';
    assert.ok(ownerRegSetCookie.includes('khaeflow_refresh_token='), 'Registration must issue refresh token cookie');
    assert.ok(ownerRegSetCookie.includes('HttpOnly'), 'Refresh cookie must be HttpOnly');
    assert.ok(ownerRegSetCookie.includes('Secure'), 'Refresh cookie must be Secure');
    assert.ok(ownerRegSetCookie.includes('SameSite=Strict'), 'Refresh cookie must be SameSite=Strict');

    const ownerRegBody = await ownerRegRes.json();
    const ownerToken = ownerRegBody.token as string;
    const ownerId = ownerRegBody.user.id as string;
    const tenantId = ownerRegBody.tenant.id as string;
    const outletId = ownerRegBody.outlet.id as string;

    const storedOwnerRecord = await withSystemTransaction(async (tx) => {
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, ownerId)).limit(1);
      return row;
    });
    assert.ok(storedOwnerRecord);
    assert.equal(
      getBcryptCostFromHash(storedOwnerRecord.passwordHash),
      12,
      'New account password must be hashed with bcrypt cost 12'
    );

    // Upgrade tenant to BUSINESS trial so we can add ADMIN and KARYAWAN employees
    await fetch(`${baseUrl}/api/auth/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        tier: 'STARTER',
        billingMode: 'TRIAL',
        billingMonths: 1,
        paymentMethod: 'FREE_TRIAL'
      })
    });

    // 2b. Seed a legacy employee with an 8-character password hashed at bcrypt cost 10 and plaintext operationalPin
    const legacyEmail = `legacy8char.${suffix}@gmail.com`;
    const legacyCost10Hash = await bcrypt.hash('Legacy8!', 10);
    assert.equal(getBcryptCostFromHash(legacyCost10Hash), 10);
    const legacyUserId = `usr_legacy_${suffix}`;
    await withSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: legacyUserId,
        name: 'Staf Lama Cost 10',
        email: legacyEmail,
        phone: '081277776666',
        role: 'KARYAWAN',
        tenantId,
        assignedOutletIds: [outletId],
        passwordHash: legacyCost10Hash,
        operationalPin: '9012', // unmigrated plaintext PIN
        tokenVersion: 1,
        isActive: true
      });
    });

    // Run operationalPin migration -> legacy plaintext PIN '9012' must become a bcrypt cost-12 hash
    const pinMigrationResult = await migrateExistingPlaintextOperationalPins();
    assert.ok(pinMigrationResult.migratedCount >= 1, 'Migration must convert existing plaintext operationalPin');
    const migratedLegacyUser = await withSystemTransaction(async (tx) => {
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, legacyUserId)).limit(1);
      return row;
    });
    assert.ok(migratedLegacyUser);
    assert.notEqual(migratedLegacyUser.operationalPin, '9012');
    assert.equal(
      getBcryptCostFromHash(migratedLegacyUser.operationalPin || ''),
      12,
      'Migrated operationalPin must be bcrypt cost 12'
    );

    // Legacy user with 8-character password logs in -> allowed, flagged requiresPasswordUpgrade: true, and auto-rehashed to cost 12!
    const legacyLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: legacyEmail,
        password: 'Legacy8!'
      })
    });
    assert.equal(legacyLoginRes.status, 200, 'Legacy 8-char password account must be allowed to log in');
    const legacyLoginBody = await legacyLoginRes.json();
    assert.equal(legacyLoginBody.requiresPasswordUpgrade, true);
    assert.equal(legacyLoginBody.passwordRehashed, true);
    const rehashedLegacyUser = await withSystemTransaction(async (tx) => {
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, legacyUserId)).limit(1);
      return row;
    });
    assert.equal(
      getBcryptCostFromHash(rehashedLegacyUser?.passwordHash || ''),
      12,
      'Legacy cost-10 passwordHash must be automatically rehashed to cost 12 on login'
    );

    // Verify migrated PIN '9012' works via /api/auth/unlock
    const legacyUnlockRes = await fetch(`${baseUrl}/api/auth/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${legacyLoginBody.token}`
      },
      body: JSON.stringify({ pin: '9012' })
    });
    assert.equal(legacyUnlockRes.status, 200);
    assert.equal((await legacyUnlockRes.json()).valid, true);

    // Legacy user changing password must upgrade to >= 10 characters (8 chars rejected)
    const changeTo8CharRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${legacyLoginBody.token}`
      },
      body: JSON.stringify({
        currentPassword: 'Legacy8!',
        newPassword: 'New8Chr!'
      })
    });
    assert.equal(changeTo8CharRes.status, 400, 'Changing password to < 10 chars must be rejected');

    const changeTo10CharRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${legacyLoginBody.token}`
      },
      body: JSON.stringify({
        currentPassword: 'Legacy8!',
        newPassword: 'UpgradedPassword#2026'
      })
    });
    assert.equal(changeTo10CharRes.status, 200, 'Changing password to >= 10 strong chars must succeed');

    // Old token before password change must immediately be rejected (401)
    const oldTokenAfterPwChangeRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${legacyLoginBody.token}` }
    });
    assert.equal(
      oldTokenAfterPwChangeRes.status,
      401,
      'Old access token must be invalidated immediately when password changes'
    );

    // 3. Add ADMIN employee, verify operationalPin hashed on create & update, then test Role Downgrade & Account Deactivation
    const adminEmail = `admin.phase2.${suffix}@gmail.com`;
    const addAdminRes = await fetch(`${baseUrl}/api/auth/add-employee`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        name: 'Admin Outlet 1',
        email: adminEmail,
        phone: '081255554444',
        role: 'ADMIN',
        password: 'AdminStrongPassword#2026',
        operationalPin: '2468',
        assignedOutletIds: [outletId]
      })
    });
    assert.equal(addAdminRes.status, 201);
    const addAdminBody = await addAdminRes.json();
    const adminId = addAdminBody.employee.id as string;

    const storedAdmin = await withSystemTransaction(async (tx) => {
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, adminId)).limit(1);
      return row;
    });
    assert.ok(storedAdmin);
    assert.notEqual(storedAdmin.operationalPin, '2468', 'operationalPin must never be stored in plaintext');
    assert.equal(
      getBcryptCostFromHash(storedAdmin.operationalPin || ''),
      12,
      'operationalPin on add-employee must be hashed with bcrypt cost 12'
    );

    // Update operationalPin via PATCH /api/auth/employees/:id -> verify new PIN is also stored as bcrypt cost-12 hash
    const updatePinRes = await fetch(`${baseUrl}/api/auth/employees/${encodeURIComponent(adminId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        operationalPin: '1357'
      })
    });
    assert.equal(updatePinRes.status, 200);
    const storedAdminAfterPinUpdate = await withSystemTransaction(async (tx) => {
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, adminId)).limit(1);
      return row;
    });
    assert.ok(storedAdminAfterPinUpdate);
    assert.notEqual(storedAdminAfterPinUpdate.operationalPin, '1357');
    assert.equal(getBcryptCostFromHash(storedAdminAfterPinUpdate.operationalPin || ''), 12);
    assert.equal(await bcrypt.compare('1357', storedAdminAfterPinUpdate.operationalPin || ''), true);

    // Login as ADMIN -> verify ADMIN can access GET /api/auth/employees
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: adminEmail,
        password: 'AdminStrongPassword#2026'
      })
    });
    assert.equal(adminLoginRes.status, 200);
    const adminLoginBody = await adminLoginRes.json();
    const adminTokenBeforeDowngrade = adminLoginBody.token as string;

    const listEmpAsAdminRes = await fetch(`${baseUrl}/api/auth/employees`, {
      headers: { Authorization: `Bearer ${adminTokenBeforeDowngrade}` }
    });
    assert.equal(listEmpAsAdminRes.status, 200, 'ADMIN must be able to list employees');

    // 4. Downgrade Role: ADMIN -> KARYAWAN -> Access Rights Must Change Immediately!
    const downgradeRes = await fetch(`${baseUrl}/api/auth/employees/${encodeURIComponent(adminId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        role: 'KARYAWAN'
      })
    });
    assert.equal(downgradeRes.status, 200);

    // 4a. Old token issued before role downgrade is immediately rejected via tokenVersion increment
    const listEmpWithOldTokenRes = await fetch(`${baseUrl}/api/auth/employees`, {
      headers: { Authorization: `Bearer ${adminTokenBeforeDowngrade}` }
    });
    assert.equal(
      listEmpWithOldTokenRes.status,
      401,
      'Old token issued before role downgrade must be invalidated immediately via tokenVersion increment'
    );

    // 4b. Even if a token has the current tokenVersion=2 but carries stale role="ADMIN" in the JWT payload,
    // authenticateToken loads role="KARYAWAN" from the DB and immediately denies ADMIN endpoints with 403!
    const storedAdminAfterDowngrade = await withSystemTransaction(async (tx) => {
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, adminId)).limit(1);
      return row;
    });
    assert.ok(storedAdminAfterDowngrade);
    assert.equal(storedAdminAfterDowngrade.role, 'KARYAWAN');

    const staleClaimJwtWithCurrentVersion = generateToken({
      userId: adminId,
      tenantId,
      role: 'ADMIN', // stale/elevated role in JWT claim
      email: adminEmail,
      name: 'Admin Outlet 1',
      assignedOutletIds: [outletId],
      tokenVersion: storedAdminAfterDowngrade.tokenVersion
    });

    const adminEndpointAfterDowngradeRes = await fetch(`${baseUrl}/api/auth/employees`, {
      headers: { Authorization: `Bearer ${staleClaimJwtWithCurrentVersion}` }
    });
    assert.equal(
      adminEndpointAfterDowngradeRes.status,
      403,
      'Downgraded user must immediately receive 403 on ADMIN endpoints even if JWT claim still says ADMIN'
    );
    const downgradeDeniedBody = await adminEndpointAfterDowngradeRes.json();
    assert.equal(downgradeDeniedBody.userRole, 'KARYAWAN', 'Authoritative DB role KARYAWAN must override JWT claim');

    // 5. Deactivate Account -> Token Must Immediately Be Rejected
    const deactivateAdminRes = await fetch(
      `${baseUrl}/api/auth/employees/${encodeURIComponent(adminId)}/deactivate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        }
      }
    );
    assert.equal(deactivateAdminRes.status, 200);

    const meAfterDeactivateRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${staleClaimJwtWithCurrentVersion}` }
    });
    assert.equal(
      meAfterDeactivateRes.status,
      403,
      'Deactivated account token must immediately be rejected with 403'
    );

    // 6. Refresh Token Rotation & Reuse Detection (Replaying Old Refresh Token Revokes Entire Token Family!)
    const extractRefreshCookieValue = (setCookieHeader: string | null): string => {
      assert.ok(setCookieHeader, 'Set-Cookie header must be present');
      const match = setCookieHeader.match(/khaeflow_refresh_token=([^;]+)/);
      assert.ok(match && match[1], 'khaeflow_refresh_token cookie value must be non-empty');
      return decodeURIComponent(match[1]);
    };

    const ownerLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: ownerEmail,
        password: 'OwnerStrongPassword#2026'
      })
    });
    assert.equal(ownerLoginRes.status, 200);
    const refreshToken1 = extractRefreshCookieValue(ownerLoginRes.headers.get('set-cookie'));

    // Verify raw refresh token is NEVER stored in DB; only its SHA-256 hash is stored
    const expectedHash1 = crypto.createHash('sha256').update(refreshToken1).digest('hex');
    const dbRefreshRows = await withSystemTransaction(async (tx) => tx.select().from(schema.refreshTokens));
    assert.equal(
      dbRefreshRows.some((r: any) => r.tokenHash === refreshToken1),
      false,
      'Raw refresh token must never be stored in DB'
    );
    const dbRt1 = dbRefreshRows.find((r: any) => r.tokenHash === expectedHash1);
    assert.ok(dbRt1, 'SHA-256 hash of refresh token must be stored in DB');

    // 6a. Rotate refreshToken1 -> receives new access token and refreshToken2
    const rotate1Res = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `khaeflow_refresh_token=${encodeURIComponent(refreshToken1)}`
      }
    });
    assert.equal(rotate1Res.status, 200, 'First refresh token rotation must succeed');
    const rotate1Body = await rotate1Res.json();
    assert.equal(rotate1Body.success, true);
    assert.ok(rotate1Body.token);
    const rotatedAccessToken = rotate1Body.token as string;
    const refreshToken2 = extractRefreshCookieValue(rotate1Res.headers.get('set-cookie'));
    assert.notEqual(refreshToken2, refreshToken1, 'Refresh token must rotate on every use');

    // 6b. Replay/Reuse old refreshToken1 -> MUST be rejected (401) AND revoke the entire token family (including refreshToken2 and rotatedAccessToken)!
    const replayRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `khaeflow_refresh_token=${encodeURIComponent(refreshToken1)}`
      }
    });
    assert.equal(replayRes.status, 401, 'Reused refresh token must be rejected with 401');
    const replayBody = await replayRes.json();
    assert.equal(replayBody.reuseDetected, true, 'Response must indicate token reuse detection');

    // Attempting to use refreshToken2 (from the same family) after reuse detection must now ALSO fail (401)!
    const familyRevokedRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `khaeflow_refresh_token=${encodeURIComponent(refreshToken2)}`
      }
    });
    assert.equal(
      familyRevokedRes.status,
      401,
      'All refresh tokens in the same family must be revoked after token reuse is detected'
    );

    // Attempting to use rotatedAccessToken after reuse detection must also fail (401) due to tokenVersion increment
    const accessAfterReuseRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${rotatedAccessToken}` }
    });
    assert.equal(
      accessAfterReuseRes.status,
      401,
      'Active access tokens for the user must also be invalidated when refresh token reuse is detected'
    );

    // 7. Progressive PIN Lockout Schedule & Constant-Time Bootstrap Secret Comparison
    assert.equal(getProgressivePinLockoutMs(4), 0);
    assert.equal(getProgressivePinLockoutMs(5), 60_000, '5th failed PIN attempt locks for 1 minute');
    assert.equal(getProgressivePinLockoutMs(6), 300_000, '6th failed PIN attempt locks for 5 minutes');
    assert.equal(getProgressivePinLockoutMs(7), 900_000, '7th failed PIN attempt locks for 15 minutes');
    assert.equal(getProgressivePinLockoutMs(8), 3_600_000, '8th+ failed PIN attempt locks for 60 minutes');
    resetVerifyPinRateLimit();

    assert.equal(safeSecretEqual('super-secret-value-2026', 'super-secret-value-2026'), true);
    assert.equal(safeSecretEqual('super-secret-value-2026', 'super-secret-value-2027'), false);
    assert.equal(safeSecretEqual('short', 'super-secret-value-2026'), false);

    // 8. Verify Frontend authApi stores access token ONLY in memory (never in localStorage)
    const { authApi } = await import('../../services/authApi');
    const mockStorage = new Map<string, string>();
    const prevLocalStorage = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => mockStorage.get(k) ?? null,
      setItem: (k: string, v: string) => mockStorage.set(k, v),
      removeItem: (k: string) => mockStorage.delete(k)
    };
    try {
      mockStorage.set('khaeflow_auth_token', 'legacy_leaked_token');
      authApi.setToken('in_memory_only_jwt_token');
      assert.equal(authApi.getToken(), 'in_memory_only_jwt_token');
      assert.equal(
        mockStorage.has('khaeflow_auth_token'),
        false,
        'authApi.setToken must never write token to localStorage and must purge legacy storage keys'
      );
      authApi.clearToken();
      assert.equal(authApi.getToken(), null);
    } finally {
      (globalThis as any).localStorage = prevLocalStorage;
      invalidateUserAuthCache();
    }
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('FASE 3 — Express Hardening: Strict CSP/HSTS, Trust Proxy, Explicit CORS Allowlist, 100kb Body Limit, Strict Zod Financial Validation, Sanitized Error RequestId, DB Reset Gate & Persistent Rate Limits Across Restart', async () => {
  await resetTestDatabase();
  const { invalidateUserAuthCache } = await import('../middleware/auth');
  invalidateUserAuthCache();
  const prevAppUrl = process.env.APP_URL;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowDbReset = process.env.ALLOW_DB_RESET;
  const prevJwtSecret = process.env.JWT_SECRET;

  process.env.APP_URL = 'https://pos.khaeflow.id';
  process.env.JWT_SECRET = 'khaeflow_fase3_test_jwt_secret_key_min_32_bytes_random_2026';

  const { app: app1 } = createApp();
  const server1 = app1.listen(0);
  let server2: ReturnType<typeof app1.listen> | null = null;

  try {
    const addr1 = server1.address();
    assert.ok(addr1 && typeof addr1 === 'object');
    const baseUrl1 = `http://127.0.0.1:${addr1.port}`;
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;

    // 1. Verify Security Headers & Strict CSP (Midtrans Snap, Sentry, Google Fonts ONLY; no unsplash wildcard)
    assert.equal(app1.get('trust proxy'), 1, 'Express trust proxy must be set to 1 for Railway');

    const healthRes = await fetch(`${baseUrl1}/api/health`, {
      headers: {
        Origin: 'https://pos.khaeflow.id',
        'X-Forwarded-For': '203.0.113.42, 10.0.0.1'
      }
    });
    assert.equal(healthRes.status, 200);
    assert.ok(healthRes.headers.get('x-request-id'), 'X-Request-Id header must be present on every response');
    assert.equal(
      healthRes.headers.get('access-control-allow-origin'),
      'https://pos.khaeflow.id',
      'CORS must echo explicit allowed APP_URL origin (never wildcard *)'
    );

    const hstsHeader = healthRes.headers.get('strict-transport-security') || '';
    assert.ok(hstsHeader.includes('max-age=31536000'), 'HSTS max-age=31536000 must be present');
    assert.ok(hstsHeader.includes('includeSubDomains'), 'HSTS includeSubDomains must be present');
    assert.ok(hstsHeader.includes('preload'), 'HSTS preload must be enabled');

    const cspHeader =
      healthRes.headers.get('content-security-policy') ||
      healthRes.headers.get('content-security-policy-report-only') ||
      '';
    assert.ok(cspHeader.includes("default-src 'self'"), 'CSP default-src must be self');
    assert.ok(cspHeader.includes('https://app.midtrans.com'), 'CSP must allow Midtrans Snap');
    assert.ok(cspHeader.includes('https://*.sentry.io'), 'CSP must allow Sentry');
    assert.ok(cspHeader.includes('https://fonts.googleapis.com'), 'CSP must allow Google Fonts CSS');
    assert.ok(cspHeader.includes('https://fonts.gstatic.com'), 'CSP must allow Google Fonts gstatic');
    assert.equal(
      cspHeader.includes('unsplash.com'),
      false,
      'CSP must NOT allow unused third-party image domains like images.unsplash.com'
    );

    // 2. Verify CORS Rejects Foreign Origin with 403 + requestId
    const foreignCorsRes = await fetch(`${baseUrl1}/api/health`, {
      headers: {
        Origin: 'https://evil-phishing-site.example.com'
      }
    });
    assert.equal(foreignCorsRes.status, 403, 'CORS must reject foreign Origin header with 403');
    assert.equal(
      foreignCorsRes.headers.get('access-control-allow-origin'),
      null,
      'Disallowed origin must not receive Access-Control-Allow-Origin header'
    );
    const foreignCorsBody = await foreignCorsRes.json();
    assert.equal(foreignCorsBody.code, 'CORS_ORIGIN_FORBIDDEN');
    assert.ok(foreignCorsBody.requestId, 'CORS error response must include requestId');

    // 3. Register an Owner for authenticated financial endpoint tests
    const ownerEmail = `fase3.owner.${suffix}@gmail.com`;
    const ownerPassword = 'Fase3StrongPassword#2026';
    const regRes = await fetch(`${baseUrl1}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Owner Fase Tiga',
        businessName: 'Kopi Fase Tiga',
        email: ownerEmail,
        phone: '081288889900',
        password: ownerPassword,
        outletName: 'Outlet Pusat Fase 3',
        outletAddress: 'Jl. Gatot Subroto No. 10',
        tier: 'BUSINESS',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    const ownerToken = regBody.token as string;
    const tenantId = regBody.tenant.id as string;

    const pullRes = await fetch(`${baseUrl1}/api/sync/pull`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(pullRes.status, 200);
    const pullBody = await pullRes.json();
    const outletId = pullBody.outlets[0].id as string;

    // 4. Verify Default 100kb Body Limit Rejects >100kb Payload (413) while /api/sync Allows >100kb Batch
    const oversizedPadding = 'A'.repeat(120 * 1024); // ~120KB > 100KB default limit
    const oversizedProductRes = await fetch(`${baseUrl1}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        name: oversizedPadding,
        categoryId: 'cat_coffee',
        basePrice: 25000
      })
    });
    assert.equal(
      oversizedProductRes.status,
      413,
      'Default 100kb body limit must reject >100kb JSON payload on regular routes with 413'
    );
    const oversizedProductBody = await oversizedProductRes.json();
    assert.equal(oversizedProductBody.code, 'PAYLOAD_TOO_LARGE');
    assert.ok(oversizedProductBody.requestId, '413 response must include requestId');

    // Meanwhile /api/sync accepts a ~130KB batch payload (since /api/sync has a 5MB route-specific limit)
    const largeLogoDataUrl = `data:image/png;base64,${'iVBORw0KGgoAAAANSUhEUgAAAAUA'.repeat(4500)}`; // ~126KB
    const syncLargeBatchRes = await fetch(`${baseUrl1}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_large_sync_${suffix}`,
            tenantId,
            type: 'OUTLET',
            payload: {
              ...pullBody.outlets[0],
              action: 'UPDATE_RECEIPT_SETTINGS',
              receiptSettings: {
                paperWidth: '80mm',
                logoSource: 'IMAGE_UPLOAD',
                logoImageDataUrl: largeLogoDataUrl
              }
            }
          }
        ]
      })
    });
    assert.equal(
      syncLargeBatchRes.status,
      200,
      '/api/sync must allow payloads larger than 100kb (up to 5mb) for batch sync & receipt logo upload'
    );

    // 5. Verify Strict Zod Validation on Financial Endpoints (Negative values & Unknown fields rejected with 400 + requestId)
    // 5a. Products: negative basePrice rejected
    const negProductRes = await fetch(`${baseUrl1}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        name: 'Kopi Minus',
        categoryId: 'cat_coffee',
        basePrice: -15000
      })
    });
    assert.equal(negProductRes.status, 400, 'Negative product basePrice must be rejected with 400');
    const negProductBody = await negProductRes.json();
    assert.ok(negProductBody.requestId, 'Validation error response must include requestId');

    // 5b. Products: unknown field rejected (.strict())
    const unknownFieldProductRes = await fetch(`${baseUrl1}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        name: 'Kopi Injeksi',
        categoryId: 'cat_coffee',
        basePrice: 25000,
        injectedAdminFlag: true
      })
    });
    assert.equal(
      unknownFieldProductRes.status,
      400,
      'Unknown field on /api/products must be rejected by strict Zod schema'
    );

    // 5c. Ingredients: negative currentStock or unknown field rejected
    const negIngredientRes = await fetch(`${baseUrl1}/api/ingredients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        outletId,
        name: 'Biji Kopi Negatif',
        unit: 'g',
        currentStock: -100,
        minimumStock: 50,
        costPerUnit: 200
      })
    });
    assert.equal(negIngredientRes.status, 400, 'Negative ingredient stock must be rejected with 400');

    // 5d. Shifts: negative startingCash or unknown field rejected
    const negShiftRes = await fetch(`${baseUrl1}/api/shifts/open`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        outletId,
        cashierId: regBody.user.id,
        startingCash: -50000
      })
    });
    assert.equal(negShiftRes.status, 400, 'Negative shift startingCash must be rejected with 400');

    // 5e. Sync ORDER financial payload: negative item quantity or unknown field rejected
    const negSyncOrderRes = await fetch(`${baseUrl1}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        items: [
          {
            id: `obx_neg_ord_${suffix}`,
            tenantId,
            type: 'ORDER',
            payload: {
              id: `ord_neg_${suffix}`,
              tenantId,
              outletId,
              cashierId: regBody.user.id,
              shiftId: `shf_${suffix}`,
              status: 'PAID',
              orderType: 'DINE_IN',
              subtotal: -25000,
              taxAmount: 0,
              serviceChargeAmount: 0,
              discountAmount: 0,
              totalAmount: -25000,
              paymentMethod: 'CASH',
              items: [
                {
                  id: `item_neg_${suffix}`,
                  productId: 'prd_1',
                  productName: 'Espresso',
                  quantity: -1,
                  unitPrice: 25000,
                  totalPrice: -25000
                }
              ],
              createdAt: new Date().toISOString()
            }
          }
        ]
      })
    });
    assert.equal(negSyncOrderRes.status, 400, 'Sync ORDER with negative quantity/amount must be rejected with 400');

    const unknownSyncFieldRes = await fetch(`${baseUrl1}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        items: [],
        hackedExtraField: 'not_allowed'
      })
    });
    assert.equal(unknownSyncFieldRes.status, 400, 'Unknown top-level field on /api/sync must be rejected with 400');

    // 5f. Transactions: unknown field or negative replacement total rejected
    const unknownTxFieldRes = await fetch(`${baseUrl1}/api/transactions/sales/ord_nonexistent/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        reason: 'Void test dengan field asing',
        ownerPassword,
        unexpectedFinancialOverride: 999999
      })
    });
    assert.equal(
      unknownTxFieldRes.status,
      400,
      'Unknown field on financial transaction void endpoint must be rejected with 400'
    );

    // 6. Verify Error Sanitizer Never Leaks SQL, Stack Trace, or Env Secrets and Always Includes requestId
    const { sanitizePublicErrorMessage } = await import('../monitoring');
    const leakedSqlMsg = sanitizePublicErrorMessage(
      'SELECT password_hash FROM users WHERE email = $1; PG::SyntaxError at /app/applet/src/server/routes/auth.ts:120:15'
    );
    assert.equal(leakedSqlMsg.includes('SELECT'), false, 'Sanitizer must strip SQL statements');
    assert.equal(leakedSqlMsg.includes('/app/applet'), false, 'Sanitizer must strip internal file paths');

    const leakedEnvMsg = sanitizePublicErrorMessage(
      'Connection failed for DATABASE_URL=postgresql://admin:secretpassword@ep-neon.tech/db and JWT_SECRET'
    );
    assert.equal(leakedEnvMsg.includes('secretpassword'), false, 'Sanitizer must strip DB credentials');
    assert.equal(leakedEnvMsg.includes('JWT_SECRET'), false, 'Sanitizer must strip sensitive env var names');

    // 7. Verify /api/superadmin/reset-database Production Gate + Re-Auth Password + Confirm Name
    const bcrypt = (await import('bcryptjs')).default;
    const { generateToken, invalidateUserAuthCache, resolveAuthoritativeUser } = await import('../middleware/auth');
    const superAdminPassword = 'SuperAdminResetPass#2026';
    const superAdminHash = await bcrypt.hash(superAdminPassword, 12);
    const superAdminUserId = `usr_sup_reset_${suffix}`;
    const superAdminName = 'Kepala Super Admin Khaeflow';

    await withSystemTransaction(async (tx) => {
      await tx
        .insert(schema.tenants)
        .values({
          id: 'tnt_platform_master',
          name: 'Khaeflow Platform Master',
          ownerId: superAdminUserId,
          currency: 'IDR',
          subscriptionTier: 'ENTERPRISE',
          subscriptionStatus: 'ACTIVE',
          maxOutlets: 999,
          maxEmployees: 999,
          subscriptionExpiresAt: new Date(Date.now() + 86400000 * 365)
        })
        .onConflictDoNothing();
      await tx.insert(schema.users).values({
        id: superAdminUserId,
        tenantId: 'tnt_platform_master',
        role: 'SUPER_ADMIN',
        email: `superadmin.reset.${suffix}@khaeflow.id`,
        name: superAdminName,
        passwordHash: superAdminHash,
        assignedOutletIds: [],
        isActive: true,
        tokenVersion: 1
      });
    });
    invalidateUserAuthCache(superAdminUserId);
    await resolveAuthoritativeUser(superAdminUserId);

    const superAdminToken = generateToken({
      userId: superAdminUserId,
      tenantId: 'tnt_platform_master',
      role: 'SUPER_ADMIN',
      email: `superadmin.reset.${suffix}@khaeflow.id`,
      name: superAdminName,
      assignedOutletIds: [],
      tokenVersion: 1
    });

    // 7a. In production mode without ALLOW_DB_RESET=true -> 403 DB_RESET_DISABLED_IN_PRODUCTION
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_DB_RESET;

    const resetBlockedProdRes = await fetch(`${baseUrl1}/api/superadmin/reset-database`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        password: superAdminPassword,
        confirmName: superAdminName
      })
    });
    assert.equal(
      resetBlockedProdRes.status,
      403,
      '/api/superadmin/reset-database must be blocked in production when ALLOW_DB_RESET is not true'
    );
    const resetBlockedProdBody = await resetBlockedProdRes.json();
    assert.equal(resetBlockedProdBody.code, 'DB_RESET_DISABLED_IN_PRODUCTION');

    // 7b. Enable ALLOW_DB_RESET=true in production, but send wrong password -> 403
    process.env.ALLOW_DB_RESET = 'true';
    const resetWrongPwRes = await fetch(`${baseUrl1}/api/superadmin/reset-database`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        password: 'WrongSuperAdminPassword#123',
        confirmName: superAdminName
      })
    });
    assert.equal(resetWrongPwRes.status, 403, 'Database reset with wrong Super Admin password must fail with 403');

    // 7c. Send wrong confirmName -> 400
    const resetWrongNameRes = await fetch(`${baseUrl1}/api/superadmin/reset-database`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        password: superAdminPassword,
        confirmName: 'RESET'
      })
    });
    assert.equal(
      resetWrongNameRes.status,
      400,
      'Database reset without exact Super Admin full name confirmation must fail with 400'
    );

    process.env.NODE_ENV = prevNodeEnv;

    // 8. Verify Persistent Rate Limiters Survive Application "Restart" (Re-creating Express App via createApp())
    // AND Login Rate Limiter Uses IP + Email With Progressive Backoff + CAPTCHA Hook Without Locking Out Victim From Another IP
    const attackerIp = `198.51.100.${Number(suffix.slice(-2)) || 42}`;
    const victimOwnIp = `203.0.113.${Number(suffix.slice(-2)) || 99}`;

    // Make 5 failed login attempts for ownerEmail from attackerIp on app1
    for (let i = 1; i <= 5; i++) {
      const failRes = await fetch(`${baseUrl1}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': attackerIp
        },
        body: JSON.stringify({
          emailOrPhone: ownerEmail,
          password: `WrongPassAttempt_${i}`
        })
      });
      assert.equal(failRes.status, 401, `Failed login attempt #${i} should return 401`);
    }

    // Simulate application restart: close server1 and create a brand-new Express application instance (app2)
    const { app: app2 } = createApp();
    server2 = app2.listen(0);
    const addr2 = server2.address();
    assert.ok(addr2 && typeof addr2 === 'object');
    const baseUrl2 = `http://127.0.0.1:${addr2.port}`;

    // 6th attempt from attackerIp for ownerEmail on the NEW server instance (app2) MUST immediately hit 429 progressive backoff + CAPTCHA hook!
    const blockedAfterRestartRes = await fetch(`${baseUrl2}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': attackerIp
      },
      body: JSON.stringify({
        emailOrPhone: ownerEmail,
        password: 'WrongPassAttempt_6'
      })
    });
    assert.equal(
      blockedAfterRestartRes.status,
      429,
      'Login rate limit must persist across application restart (createApp) and block 6th rapid attempt with 429'
    );
    assert.equal(
      blockedAfterRestartRes.headers.get('x-captcha-required'),
      'true',
      '429 response after threshold must set X-Captcha-Required: true header'
    );
    const blockedAfterRestartBody = await blockedAfterRestartRes.json();
    assert.equal(blockedAfterRestartBody.captchaRequired, true, '429 body must include captchaRequired: true hook');
    assert.ok(blockedAfterRestartBody.retryAfterSeconds >= 1);
    assert.ok(blockedAfterRestartBody.requestId, '429 response must include requestId');

    // Meanwhile, the legitimate victim (ownerEmail) logging in from their own IP (victimOwnIp) is NOT locked out by the attacker!
    const legitimateVictimLoginRes = await fetch(`${baseUrl2}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': victimOwnIp
      },
      body: JSON.stringify({
        emailOrPhone: ownerEmail,
        password: ownerPassword
      })
    });
    assert.equal(
      legitimateVictimLoginRes.status,
      200,
      'Attacker brute-forcing from attackerIp must NOT lock out legitimate owner logging in from victimOwnIp'
    );
  } finally {
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
    process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowDbReset === undefined) delete process.env.ALLOW_DB_RESET;
    else process.env.ALLOW_DB_RESET = prevAllowDbReset;
    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;

    await new Promise<void>((resolve) => server1.close(() => resolve()));
    if (server2) {
      await new Promise<void>((resolve) => server2!.close(() => resolve()));
    }
  }
});

test('Midtrans Production Checkout — Starter Coffee real-money Snap token, key-mode mismatch guard, channel fallback & Core API settlement', async () => {
  await resetTestDatabase();
  const prevServerKey = process.env.MIDTRANS_SERVER_KEY;
  const prevClientKey = process.env.MIDTRANS_CLIENT_KEY;
  const prevIsProd = process.env.MIDTRANS_IS_PRODUCTION;
  const prevAppUrl = process.env.APP_URL;
  const originalFetch = globalThis.fetch;

  const { app } = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const regRes = await originalFetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        businessName: `Kedai Real Pay ${suffix}`,
        ownerName: 'Owner Starter Real',
        email: `owner.realpay.${suffix}@gmail.com`,
        phone: '+6281234567890',
        password: 'RealPayPassword#2026',
        outletName: 'Outlet Utama',
        outletAddress: 'Jl. Kopi Nusantara 88',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    const ownerToken = regData.token as string;
    assert.ok(ownerToken);

    // 1. Key-mode mismatch detection (MIDTRANS_IS_PRODUCTION=true + Sandbox SB-Mid- keys)
    process.env.MIDTRANS_IS_PRODUCTION = 'true';
    process.env.MIDTRANS_SERVER_KEY = 'SB-Mid-server-wrong-sandbox-key-2026';
    process.env.MIDTRANS_CLIENT_KEY = 'SB-Mid-client-wrong-sandbox-key-2026';
    process.env.APP_URL = 'https://khaeflow.up.railway.app';

    const mismatchCfgRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-config`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(mismatchCfgRes.status, 200);
    const mismatchCfg = await mismatchCfgRes.json();
    assert.equal(mismatchCfg.keyModeMismatch, true);
    assert.equal(mismatchCfg.readyForProduction, false);

    const mismatchTokenRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({ tier: 'STARTER', billingMonths: 1, paymentMethod: 'SNAP_ALL' })
    });
    assert.equal(mismatchTokenRes.status, 503);
    const mismatchTokenBody = await mismatchTokenRes.json();
    assert.equal(mismatchTokenBody.code, 'MIDTRANS_KEY_ENV_MISMATCH');

    // 2. Valid Production keys -> readyForProduction=true + Production Snap URL + exact Starter Coffee pricing (Rp 143.190)
    process.env.MIDTRANS_SERVER_KEY = 'Mid-server-real-prod-test-key-2026';
    process.env.MIDTRANS_CLIENT_KEY = 'Mid-client-real-prod-test-key-2026';

    const prodCfgRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-config`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(prodCfgRes.status, 200);
    const prodCfg = await prodCfgRes.json();
    assert.equal(prodCfg.isProduction, true);
    assert.equal(prodCfg.readyForProduction, true);
    assert.equal(prodCfg.keyModeMismatch, false);
    assert.equal(prodCfg.snapScriptUrl, 'https://app.midtrans.com/snap/snap.js');

    const capturedPayloads: Array<Record<string, unknown>> = [];
    let snapCallCount = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://app.midtrans.com/snap/v1/transactions') {
        snapCallCount += 1;
        const parsedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        capturedPayloads.push(parsedBody);

        // Simulate merchant Midtrans Production account not having echannel activated on first try -> should auto-fallback without enabled_payments
        if (snapCallCount === 1 && Array.isArray(parsedBody.enabled_payments)) {
          return new Response(
            JSON.stringify({
              error_messages: ['No payment channels available for this merchant']
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify({
            token: 'prod_snap_token_starter_real_2026',
            redirect_url: 'https://app.midtrans.com/snap/v4/redirection/prod_snap_token_starter_real_2026'
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.startsWith('https://api.midtrans.com/v2/') && url.endsWith('/status')) {
        return new Response(
          JSON.stringify({
            status_code: '200',
            transaction_status: 'settlement',
            fraud_status: 'accept',
            gross_amount: '143190.00',
            payment_type: 'qris',
            transaction_id: 'midtrans_prod_tx_starter_001'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return originalFetch(input, init);
    }) as typeof fetch;

    const createProdTokenRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        tier: 'STARTER',
        billingMonths: 1,
        paymentMethod: 'MANDIRI_VA'
      })
    });
    assert.equal(createProdTokenRes.status, 200);
    const prodTokenData = await createProdTokenRes.json();
    assert.equal(prodTokenData.success, true);
    assert.equal(prodTokenData.isProduction, true);
    assert.equal(prodTokenData.grossAmount, 143190);
    assert.equal(prodTokenData.snapScriptUrl, 'https://app.midtrans.com/snap/snap.js');
    assert.equal(snapCallCount, 2, 'Should retry without enabled_payments when specific channel is not activated on merchant Midtrans account');

    const firstPayload = capturedPayloads[0]!;
    const secondPayload = capturedPayloads[1]!;
    assert.deepEqual(firstPayload.enabled_payments, ['echannel']);
    assert.equal(secondPayload.enabled_payments, undefined);
    assert.deepEqual(secondPayload.expiry, { unit: 'hours', duration: 24 });
    assert.deepEqual(secondPayload.callbacks, {
      finish: 'https://khaeflow.up.railway.app/app/owner/dashboard?tab=subscription'
    });
    assert.equal((secondPayload.customer_details as Record<string, unknown>).phone, '+6281234567890');

    // 3. Verify settlement against Midtrans Production Core API activates Starter Coffee (1 Outlet, 3 Staff)
    const verifyRes = await originalFetch(`${baseUrl}/api/auth/subscription/midtrans/verify-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({ orderId: prodTokenData.orderId })
    });
    assert.equal(verifyRes.status, 200);
    const verifyData = await verifyRes.json();
    assert.equal(verifyData.paid, true);
    assert.equal(verifyData.invoice.status, 'PAID');
    assert.equal(verifyData.invoice.totalAmount, 143190);
    assert.equal(verifyData.tenant.subscription.tier, 'STARTER');
    assert.equal(verifyData.tenant.subscription.status, 'ACTIVE');
    assert.equal(verifyData.tenant.subscription.maxOutlets, 1);
    assert.equal(verifyData.tenant.subscription.maxEmployees, 3);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevServerKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServerKey;
    if (prevClientKey === undefined) delete process.env.MIDTRANS_CLIENT_KEY;
    else process.env.MIDTRANS_CLIENT_KEY = prevClientKey;
    if (prevIsProd === undefined) delete process.env.MIDTRANS_IS_PRODUCTION;
    else process.env.MIDTRANS_IS_PRODUCTION = prevIsProd;
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

