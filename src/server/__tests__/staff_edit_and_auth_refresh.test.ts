import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { createApp } from '../../../server';
import { bindTestDb, resetTestDatabase } from '../db/testDb';
import * as schema from '../db/schema';
import { withSystemTransaction } from '../repositories/tenantScope';
import { generateToken, invalidateUserAuthCache } from '../middleware/auth';
import { authApi } from '../../services/authApi';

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

async function seedStaffEditFixture() {
  await resetTestDatabase();
  invalidateUserAuthCache();

  const ownerHash = await bcrypt.hash('OwnerStrongPass#2026', 8);
  const admin1Hash = await bcrypt.hash('AdminOneStrong#2026', 8);
  const admin2Hash = await bcrypt.hash('AdminTwoStrong#2026', 8);
  const kasir1Hash = await bcrypt.hash('KasirOneStrong#2026', 8);
  const kasir2Hash = await bcrypt.hash('KasirTwoStrong#2026', 8);
  const pinHash = await bcrypt.hash('1234', 8);
  const expiresAt = new Date(Date.now() + 86400000 * 30);

  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.tenants).values({
      id: 'tenant-staff-edit',
      name: 'Kopi Staff Edit Test',
      ownerId: 'usr-se-owner',
      currency: 'IDR',
      subscriptionTier: 'BUSINESS',
      subscriptionStatus: 'ACTIVE',
      subscriptionExpiresAt: expiresAt,
      maxOutlets: 5,
      maxEmployees: 20
    });

    await tx.insert(schema.outlets).values([
      {
        id: 'outlet-se-1',
        tenantId: 'tenant-staff-edit',
        name: 'Outlet Pusat',
        code: 'SE-01',
        address: 'Jl. Pusat 1',
        phone: '08111111111',
        timezone: 'Asia/Jakarta',
        taxPercentage: 10,
        serviceChargePercentage: 0,
        isTaxEnabled: true,
        isServiceChargeEnabled: false,
        receiptFooterMessage: 'Terima kasih'
      },
      {
        id: 'outlet-se-2',
        tenantId: 'tenant-staff-edit',
        name: 'Outlet Cabang',
        code: 'SE-02',
        address: 'Jl. Cabang 2',
        phone: '08222222222',
        timezone: 'Asia/Jakarta',
        taxPercentage: 10,
        serviceChargePercentage: 0,
        isTaxEnabled: true,
        isServiceChargeEnabled: false,
        receiptFooterMessage: 'Terima kasih'
      }
    ]);

    await tx.insert(schema.users).values([
      {
        id: 'usr-se-owner',
        tenantId: 'tenant-staff-edit',
        name: 'Owner Kedai',
        email: 'owner.se@gmail.com',
        phone: '08120000001',
        role: 'OWNER',
        passwordHash: ownerHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-se-1', 'outlet-se-2'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-se-admin-1',
        tenantId: 'tenant-staff-edit',
        name: 'Admin Outlet Satu',
        email: 'admin1.se@gmail.com',
        phone: '08120000002',
        role: 'ADMIN',
        passwordHash: admin1Hash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-se-1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-se-admin-2',
        tenantId: 'tenant-staff-edit',
        name: 'Admin Outlet Dua',
        email: 'admin2.se@gmail.com',
        phone: '08120000003',
        role: 'ADMIN',
        passwordHash: admin2Hash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-se-1', 'outlet-se-2'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-se-kasir-1',
        tenantId: 'tenant-staff-edit',
        name: 'Kasir Outlet Satu',
        email: 'kasir1.se@gmail.com',
        phone: '08120000004',
        role: 'KARYAWAN',
        passwordHash: kasir1Hash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-se-1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-se-kasir-2',
        tenantId: 'tenant-staff-edit',
        name: 'Kasir Outlet Dua',
        email: 'kasir2.se@gmail.com',
        phone: '08120000005',
        role: 'KARYAWAN',
        passwordHash: kasir2Hash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-se-2'],
        tokenVersion: 1,
        isActive: true
      }
    ]);
  });

  return {
    ownerToken: generateToken({
      userId: 'usr-se-owner',
      tenantId: 'tenant-staff-edit',
      role: 'OWNER',
      email: 'owner.se@gmail.com',
      name: 'Owner Kedai',
      assignedOutletIds: ['outlet-se-1', 'outlet-se-2'],
      tokenVersion: 1
    }),
    admin1Token: generateToken({
      userId: 'usr-se-admin-1',
      tenantId: 'tenant-staff-edit',
      role: 'ADMIN',
      email: 'admin1.se@gmail.com',
      name: 'Admin Outlet Satu',
      assignedOutletIds: ['outlet-se-1'],
      tokenVersion: 1
    }),
    kasir1Token: generateToken({
      userId: 'usr-se-kasir-1',
      tenantId: 'tenant-staff-edit',
      role: 'KARYAWAN',
      email: 'kasir1.se@gmail.com',
      name: 'Kasir Outlet Satu',
      assignedOutletIds: ['outlet-se-1'],
      tokenVersion: 1
    })
  };
}

test('Staff account editing RBAC: Owner edits Admin & Kasir; Admin edits Kasir only; Kasir denied', async () => {
  await bindTestDb();
  const { ownerToken, admin1Token, kasir1Token } = await seedStaffEditFixture();

  await withServer(async (baseUrl) => {
      // 1. OWNER can edit ADMIN (name, phone, outlets, password, PIN)
      const ownerEditAdminRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-admin-1`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        },
        body: JSON.stringify({
          name: 'Admin Satu Updated',
          phone: '08129999001',
          operationalPin: '5678',
          password: 'NewAdminPass#2026'
        })
      });
      assert.equal(ownerEditAdminRes.status, 200);
      const ownerEditAdminData = await ownerEditAdminRes.json();
      assert.equal(ownerEditAdminData.success, true);
      assert.equal(ownerEditAdminData.employee.name, 'Admin Satu Updated');
      assert.equal(ownerEditAdminData.employee.phone, '08129999001');

      // Verify new password works and old password fails
      const oldPwLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: 'admin1.se@gmail.com',
          password: 'AdminOneStrong#2026'
        })
      });
      assert.equal(oldPwLogin.status, 401);

      const newPwLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: 'admin1.se@gmail.com',
          password: 'NewAdminPass#2026'
        })
      });
      assert.equal(newPwLogin.status, 200);
      const refreshedAdmin1Token = (await newPwLogin.json()).token as string;
      assert.ok(refreshedAdmin1Token);

      // 2. OWNER can edit KARYAWAN including role promotion to ADMIN and back
      const ownerEditKasirRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-kasir-2`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        },
        body: JSON.stringify({
          name: 'Kasir Dua Promoted',
          role: 'ADMIN',
          assignedOutletIds: ['outlet-se-1', 'outlet-se-2']
        })
      });
      assert.equal(ownerEditKasirRes.status, 200);
      const promotedData = await ownerEditKasirRes.json();
      assert.equal(promotedData.employee.role, 'ADMIN');

      // Revert kasir-2 back to KARYAWAN on outlet-se-2
      const ownerRevertKasirRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-kasir-2`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        },
        body: JSON.stringify({
          role: 'KARYAWAN',
          assignedOutletIds: ['outlet-se-2']
        })
      });
      assert.equal(ownerRevertKasirRes.status, 200);

      // 3. Invalid 3-digit PIN rejected with 400
      const invalidPinRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-kasir-1`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        },
        body: JSON.stringify({ operationalPin: '123' })
      });
      assert.equal(invalidPinRes.status, 400);

      // 4. ADMIN can edit KARYAWAN within their assigned outlet
      const adminEditKasirRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-kasir-1`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${refreshedAdmin1Token}`
        },
        body: JSON.stringify({
          name: 'Kasir Satu Edited By Admin',
          phone: '08128888777',
          operationalPin: '4321'
        })
      });
      assert.equal(adminEditKasirRes.status, 200);
      const adminEditKasirData = await adminEditKasirRes.json();
      assert.equal(adminEditKasirData.employee.name, 'Kasir Satu Edited By Admin');

      // 5. ADMIN CANNOT edit another ADMIN -> 403
      const adminEditOtherAdminRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-admin-2`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${refreshedAdmin1Token}`
        },
        body: JSON.stringify({ name: 'Hijacked Admin' })
      });
      assert.equal(adminEditOtherAdminRes.status, 403);

      // 6. ADMIN CANNOT edit OWNER -> 403
      const adminEditOwnerRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-owner`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${refreshedAdmin1Token}`
        },
        body: JSON.stringify({ name: 'Hijacked Owner' })
      });
      assert.equal(adminEditOwnerRes.status, 403);

      // 7. ADMIN CANNOT promote KARYAWAN to ADMIN -> 403
      const adminPromoteKasirRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-kasir-1`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${refreshedAdmin1Token}`
        },
        body: JSON.stringify({ role: 'ADMIN' })
      });
      assert.equal(adminPromoteKasirRes.status, 403);

      // 8. ADMIN CANNOT edit KARYAWAN from outside their outlet -> 403
      const adminEditForeignKasirRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-kasir-2`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${refreshedAdmin1Token}`
        },
        body: JSON.stringify({ name: 'Cross Outlet Edit' })
      });
      assert.equal(adminEditForeignKasirRes.status, 403);

      // 9. ADMIN CANNOT assign KARYAWAN to an outlet outside Admin's scope -> 403
      const adminAssignForeignOutletRes = await fetch(
        `${baseUrl}/api/auth/employees/usr-se-kasir-1`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${refreshedAdmin1Token}`
          },
          body: JSON.stringify({ assignedOutletIds: ['outlet-se-2'] })
        }
      );
      assert.equal(adminAssignForeignOutletRes.status, 403);

      // 10. KARYAWAN CANNOT edit anyone -> 403
      const kasirEditRes = await fetch(`${baseUrl}/api/auth/employees/usr-se-kasir-1`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${kasir1Token}`
        },
        body: JSON.stringify({ name: 'Self Edit' })
      });
      assert.equal(kasirEditRes.status, 403);

      // 11. Old admin1Token (pre-password-change) is rejected with 401
      const staleAdminTokenRes = await fetch(`${baseUrl}/api/auth/employees`, {
        headers: { Authorization: `Bearer ${admin1Token}` }
      });
      assert.equal(staleAdminTokenRes.status, 401);

      // 12. Audit logs recorded EMPLOYEE_PROFILE_UPDATED and EMPLOYEE_ROLE_CHANGED
      const logs = await withSystemTransaction(async (tx) =>
        tx
          .select()
          .from(schema.auditLogs)
          .where(eq(schema.auditLogs.tenantId, 'tenant-staff-edit'))
      );
      const actions = new Set(logs.map((l) => l.action));
      assert.ok(actions.has('EMPLOYEE_PROFILE_UPDATED'));
      assert.ok(actions.has('EMPLOYEE_ROLE_CHANGED'));
      assert.ok(actions.has('EMPLOYEE_PASSWORD_CHANGED'));
      assert.ok(actions.has('EMPLOYEE_PIN_UPDATED'));
  });
});

test('Single-flight authApi.authenticatedFetch hydrates expired/reloaded Owner session across parallel /api/transactions/sales, /api/sync/pull, and /api/sync without refresh reuse revocation', async () => {
  await bindTestDb();
  const originalFetch = globalThis.fetch;
  try {
    await seedStaffEditFixture();

    await withServer(async (baseUrl) => {
      // Login as Owner to receive valid HttpOnly refresh cookie
      const loginRes = await originalFetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: 'owner.se@gmail.com',
          password: 'OwnerStrongPass#2026'
        })
      });
      assert.equal(loginRes.status, 200);

      let cookieJar = '';
      const updateCookies = (res: Response) => {
        const setCookie = res.headers.get('set-cookie');
        if (!setCookie) return;
        const match = setCookie.match(/khaeflow_refresh_token=[^;]+/);
        if (match) {
          cookieJar = match[0];
        }
      };
      updateCookies(loginRes);
      assert.ok(cookieJar.startsWith('khaeflow_refresh_token='), 'Expected refresh cookie on login');

      // Simulate cold page reload: RAM access token is cleared while HttpOnly refresh cookie remains
      authApi.clearToken();
      assert.equal(authApi.getToken(), null);

      let refreshRequestCount = 0;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const rawUrl = typeof input === 'string' ? input : input.toString();
        const targetUrl = rawUrl.startsWith('http') ? rawUrl : `${baseUrl}${rawUrl}`;
        if (rawUrl.includes('/api/auth/refresh')) {
          refreshRequestCount += 1;
        }
        const headers = new Headers(init?.headers);
        if (cookieJar) {
          headers.set('cookie', cookieJar);
        }
        const res = await originalFetch(targetUrl, { ...init, headers });
        updateCookies(res);
        return res;
      }) as typeof fetch;

      // Fire all 3 endpoints that previously returned 401 in parallel!
      const [salesRes, pullRes, syncRes] = await Promise.all([
        authApi.authenticatedFetch(
          '/api/transactions/sales?outletId=ALL&cashierId=ALL&paymentMethod=ALL&status=ALL&page=1&limit=20',
          { method: 'GET' }
        ),
        authApi.authenticatedFetch('/api/sync/pull?outletId=outlet-se-1', { method: 'GET' }),
        authApi.authenticatedFetch('/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: [] })
        })
      ]);

      assert.equal(salesRes.status, 200, 'Owner GET /api/transactions/sales must return 200 after refresh');
      assert.equal(pullRes.status, 200, 'Owner GET /api/sync/pull must return 200 after refresh');
      assert.equal(syncRes.status, 200, 'Owner POST /api/sync must return 200 after refresh');
      assert.equal(
        refreshRequestCount,
        1,
        'Concurrent requests must share ONE single-flight /api/auth/refresh call to prevent token reuse revocation'
      );
      assert.ok(authApi.getToken(), 'In-memory access token should be hydrated');
    });
  } finally {
    globalThis.fetch = originalFetch;
    authApi.clearToken();
  }
});
