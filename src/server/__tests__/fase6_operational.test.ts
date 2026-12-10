import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { createApp } from '../../../server';
import { bindTestDb, resetTestDatabase } from '../db/testDb';
import * as schema from '../db/schema';
import { withSystemTransaction } from '../repositories/tenantScope';
import { generateToken, invalidateUserAuthCache } from '../middleware/auth';
import {
  buildRequestLogContext,
  scrubLogPayload,
  scrubSensitiveStringForLog
} from '../utils/logger';
import { sanitizeMonitoringPayload } from '../monitoring';
import { sanitizeClientErrorData } from '../../utils/monitoring';
import { ensureWorkforceTables } from '../db';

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

async function seedFase6Fixture() {
  await resetTestDatabase();
  invalidateUserAuthCache();

  const ownerHash = await bcrypt.hash('OwnerFase6Strong#2026', 8);
  const staffHash = await bcrypt.hash('StaffFase6Strong#2026', 8);
  const superAdminHash = await bcrypt.hash('SuperFase6Strong#2026', 8);
  const pinHash = await bcrypt.hash('9876', 8);
  const expiresAt = new Date(Date.now() + 86400000 * 30);

  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.tenants).values([
      {
        id: 'tnt_platform_master',
        name: 'KHAEFLOW SaaS Platform Master',
        ownerId: 'usr_f6_super',
        currency: 'IDR',
        subscriptionTier: 'ENTERPRISE',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: expiresAt,
        maxOutlets: 999,
        maxEmployees: 9999
      },
      {
        id: 'tenant-f6-ops',
        name: 'Kopi Operasional F6',
        ownerId: 'usr-f6-owner',
        currency: 'IDR',
        subscriptionTier: 'STARTER',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: expiresAt,
        maxOutlets: 2,
        maxEmployees: 10
      }
    ]);

    await tx.insert(schema.outlets).values({
      id: 'outlet-f6-1',
      tenantId: 'tenant-f6-ops',
      name: 'Outlet Ops 1',
      code: 'OPS-01',
      address: 'Jl. Operasional 1',
      phone: '081234567890',
      timezone: 'Asia/Jakarta',
      taxPercentage: 10,
      serviceChargePercentage: 0,
      isTaxEnabled: true,
      isServiceChargeEnabled: false,
      receiptFooterMessage: 'Terima kasih'
    });

    await tx.insert(schema.users).values([
      {
        id: 'usr_f6_super',
        tenantId: 'tnt_platform_master',
        name: 'Super Admin Ops',
        email: 'superops@gmail.com',
        phone: '081111111111',
        role: 'SUPER_ADMIN',
        passwordHash: superAdminHash,
        assignedOutletIds: [],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-f6-owner',
        tenantId: 'tenant-f6-ops',
        name: 'Owner Ops',
        email: 'ownerops@gmail.com',
        phone: '081234567890',
        role: 'OWNER',
        passwordHash: ownerHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-f6-1'],
        tokenVersion: 1,
        isActive: true
      },
      {
        id: 'usr-f6-staff',
        tenantId: 'tenant-f6-ops',
        name: 'Barista Ops',
        email: 'baristaops@gmail.com',
        phone: '081299998888',
        role: 'KARYAWAN',
        passwordHash: staffHash,
        operationalPin: pinHash,
        assignedOutletIds: ['outlet-f6-1'],
        tokenVersion: 1,
        isActive: true
      }
    ]);
  });

  const ownerToken = generateToken({
    userId: 'usr-f6-owner',
    tenantId: 'tenant-f6-ops',
    role: 'OWNER',
    email: 'ownerops@gmail.com',
    name: 'Owner Ops',
    assignedOutletIds: ['outlet-f6-1'],
    tokenVersion: 1
  });

  const superAdminToken = generateToken({
    userId: 'usr_f6_super',
    tenantId: 'tnt_platform_master',
    role: 'SUPER_ADMIN',
    email: 'superops@gmail.com',
    name: 'Super Admin Ops',
    assignedOutletIds: [],
    tokenVersion: 1
  });

  return { ownerToken, superAdminToken };
}

test('FASE 6 — Pino & Sentry scrub passwords, tokens, PINs, and contact phone numbers + requestId/tenantId/userId correlation', () => {
  const fakeJwt = [
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
    'eyJ1c2VySWQiOiJ1c3ItMSJ9',
    'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
  ].join('.');
  const rawPayload = {
    password: 'SecretPassword123!',
    ownerPassword: 'OwnerSecret456!',
    operationalPin: '123456',
    pin: '654321',
    accessToken: fakeJwt,
    refreshToken: 'rt_raw_secret_token',
    phone: '081234567890',
    ownerPhone: '+6281298765432',
    whatsapp: '0813-5555-7777',
    nested: {
      note: `Hubungi +6281234567890 atau 0812-9876-5432 dengan Bearer ${fakeJwt}`
    }
  };

  const scrubbedPino = scrubLogPayload(rawPayload);
  const scrubbedServerSentry = sanitizeMonitoringPayload(rawPayload);
  const scrubbedClientSentry = sanitizeClientErrorData(rawPayload);

  for (const res of [scrubbedPino, scrubbedServerSentry, scrubbedClientSentry]) {
    assert.equal(res.password, '[REDACTED]');
    assert.equal(res.ownerPassword, '[REDACTED]');
    assert.equal(res.operationalPin, '[REDACTED]');
    assert.equal(res.pin, '[REDACTED]');
    assert.equal(res.accessToken, '[REDACTED]');
    assert.equal(res.refreshToken, '[REDACTED]');
    assert.equal(res.phone, '[REDACTED]');
    assert.equal(res.ownerPhone, '[REDACTED]');
    assert.equal(res.whatsapp, '[REDACTED]');
    assert.ok(!res.nested.note.includes('0812'));
    assert.ok(!res.nested.note.includes('+6281234567890'));
    assert.ok(!res.nested.note.includes(fakeJwt));
    assert.ok(res.nested.note.includes('[REDACTED_PHONE]'));
    assert.ok(res.nested.note.includes('[REDACTED_JWT]'));
  }

  const scrubbedFreeText = scrubSensitiveStringForLog(
    `postgres://user:supersecret@db.neon.tech/neondb phone 081234567890 jwt ${fakeJwt}`
  );
  assert.ok(!scrubbedFreeText.includes('supersecret'));
  assert.ok(!scrubbedFreeText.includes('081234567890'));
  assert.ok(!scrubbedFreeText.includes(fakeJwt));

  const mockReq = {
    requestId: 'req-f6-123',
    method: 'POST',
    path: '/api/transactions/sales',
    headers: {},
    user: { tenantId: 'tenant-f6-ops', userId: 'usr-f6-owner', role: 'OWNER' }
  } as unknown as Request;
  const mockRes = { statusCode: 201 } as unknown as Response;

  const ctx = buildRequestLogContext(mockReq, mockRes, 18, '127.0.0.1');
  assert.equal(ctx.requestId, 'req-f6-123');
  assert.equal(ctx.tenantId, 'tenant-f6-ops');
  assert.equal(ctx.userId, 'usr-f6-owner');
  assert.equal(ctx.statusCode, 201);
});

test('FASE 6 — PostgreSQL append-only triggers block UPDATE and unauthorized DELETE on audit_logs and transaction_audit_trails', async () => {
  await bindTestDb();
  await seedFase6Fixture();

  const auditId = 'aud-immutable-1';
  const txAuditId = 'txaud-immutable-1';

  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.auditLogs).values({
      id: auditId,
      tenantId: 'tenant-f6-ops',
      action: 'TEST_IMMUTABLE_EVENT',
      category: 'SECURITY',
      performedBy: 'usr-f6-owner',
      details: 'Initial immutable log record',
      timestamp: new Date()
    });

    await tx.insert(schema.transactionAuditTrails).values({
      id: txAuditId,
      tenantId: 'tenant-f6-ops',
      outletId: 'outlet-f6-1',
      transactionId: 'ord-f6-1',
      transactionType: 'SALE',
      transactionNumber: 'INV-F6-001',
      userId: 'usr-f6-owner',
      userName: 'Owner Ops',
      userRole: 'OWNER',
      activityType: 'VOID',
      reason: 'Uji append-only',
      requestId: 'req-f6-audit'
    });
  });

  await assert.rejects(
    async () => {
      await withSystemTransaction(async (tx) => {
        await tx
          .update(schema.auditLogs)
          .set({ details: 'Tampered details' })
          .where(eq(schema.auditLogs.id, auditId));
      });
    },
    (err: unknown) => {
      const msg = String((err as { cause?: { message?: string }; message?: string })?.cause?.message || (err as Error)?.message || '');
      return /append-only|immutable/i.test(msg);
    }
  );

  await assert.rejects(
    async () => {
      await withSystemTransaction(async (tx) => {
        await tx.delete(schema.auditLogs).where(eq(schema.auditLogs.id, auditId));
      });
    },
    (err: unknown) => {
      const msg = String((err as { cause?: { message?: string }; message?: string })?.cause?.message || (err as Error)?.message || '');
      return /append-only|app\.allow_audit_purge/i.test(msg);
    }
  );

  await assert.rejects(
    async () => {
      await withSystemTransaction(async (tx) => {
        await tx
          .update(schema.transactionAuditTrails)
          .set({ reason: 'Tampered reason' })
          .where(eq(schema.transactionAuditTrails.id, txAuditId));
      });
    },
    (err: unknown) => {
      const msg = String((err as { cause?: { message?: string }; message?: string })?.cause?.message || (err as Error)?.message || '');
      return /append-only|immutable/i.test(msg);
    }
  );

  await assert.rejects(
    async () => {
      await withSystemTransaction(async (tx) => {
        await tx
          .delete(schema.transactionAuditTrails)
          .where(eq(schema.transactionAuditTrails.id, txAuditId));
      });
    },
    (err: unknown) => {
      const msg = String((err as { cause?: { message?: string }; message?: string })?.cause?.message || (err as Error)?.message || '');
      return /append-only|app\.allow_audit_purge/i.test(msg);
    }
  );
});

test('FASE 6 — Sensitive actions (repeated failed logins, role change, plan change, failed DB reset) write immutable audit_logs', async () => {
  await bindTestDb();
  const { ownerToken, superAdminToken } = await seedFase6Fixture();

  await withServer(async (baseUrl) => {
    // 1. Repeated failed logins (>= 3 times)
    for (let i = 0; i < 3; i++) {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: 'baristaops@gmail.com',
          password: 'WrongPasswordAttempt99!'
        })
      });
      assert.equal(loginRes.status, 401);
    }

    // 2. Employee role change (KARYAWAN -> ADMIN)
    const roleRes = await fetch(`${baseUrl}/api/auth/employees/usr-f6-staff`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({ role: 'ADMIN' })
    });
    assert.equal(roleRes.status, 200);

    // 3. Super Admin plan change (STARTER -> BUSINESS)
    const planRes = await fetch(`${baseUrl}/api/superadmin/tenants/tenant-f6-ops/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        action: 'UPDATE_PLAN',
        tier: 'BUSINESS',
        extendDays: 30
      })
    });
    assert.equal(planRes.status, 200);

    // 4. Failed Super Admin reset-database attempt (wrong password)
    const resetFailRes = await fetch(`${baseUrl}/api/superadmin/reset-database`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        password: 'WrongSuperPassword123!',
        confirmName: 'Super Admin Ops'
      })
    });
    assert.equal(resetFailRes.status, 403);
  });

  const logs = await withSystemTransaction(async (tx) => {
    return tx
      .select({
        action: schema.auditLogs.action,
        tenantId: schema.auditLogs.tenantId,
        details: schema.auditLogs.details
      })
      .from(schema.auditLogs);
  });

  const actions = new Set(logs.map((l) => l.action));
  assert.ok(actions.has('REPEATED_FAILED_LOGIN'), 'Expected REPEATED_FAILED_LOGIN audit record');
  assert.ok(actions.has('EMPLOYEE_ROLE_CHANGED'), 'Expected EMPLOYEE_ROLE_CHANGED audit record');
  assert.ok(actions.has('SUPERADMIN_UPDATE_PLAN'), 'Expected SUPERADMIN_UPDATE_PLAN audit record');
  assert.ok(
    actions.has('FAILED_DATABASE_RESET_ATTEMPT'),
    'Expected FAILED_DATABASE_RESET_ATTEMPT audit record'
  );

  // Confirm no raw password leaked into audit details
  for (const row of logs) {
    assert.ok(!row.details.includes('WrongPasswordAttempt99!'));
    assert.ok(!row.details.includes('WrongSuperPassword123!'));
  }
});

test('FASE 6 — Production runtime DDL guard and operational config files are in place', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    // Must cleanly no-op without trying to execute runtime CREATE TABLE DDL in production
    await ensureWorkforceTables();
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
  }

  const root = process.cwd();
  const railwayJson = JSON.parse(fs.readFileSync(path.join(root, 'railway.json'), 'utf8')) as {
    deploy?: { startCommand?: string };
  };
  assert.equal(railwayJson.deploy?.startCommand, 'npm run db:migrate:prod && npm start');

  const procfile = fs.readFileSync(path.join(root, 'Procfile'), 'utf8').trim();
  assert.equal(procfile, 'web: npm run db:migrate:prod && npm start');

  assert.ok(fs.existsSync(path.join(root, '.github/dependabot.yml')));
  assert.ok(fs.existsSync(path.join(root, '.github/workflows/scheduled-audit.yml')));
  assert.ok(fs.existsSync(path.join(root, 'docs/RUNBOOK_OPERATIONAL.md')));
  assert.ok(fs.existsSync(path.join(root, 'docs/GO_LIVE_CHECKLIST.md')));

  // Verify migration 0010 and 0011 are registered in Drizzle journal
  const journal = JSON.parse(
    fs.readFileSync(path.join(root, 'drizzle/migrations/meta/_journal.json'), 'utf8')
  ) as { entries: Array<{ tag: string }> };
  assert.ok(
    journal.entries.some((e) => e.tag === '0010_phase6_append_only_audit_and_ops'),
    'Migration 0010 must be registered in _journal.json'
  );
  assert.ok(
    journal.entries.some((e) => e.tag === '0011_phase7_trial_guard_and_offline_sync'),
    'Migration 0011 must be registered in _journal.json'
  );

  // Suppress unused import lint if sql is used for future checks
  assert.ok(typeof sql === 'function');
});

test('FASE 7 — isProductionEnvironment() blocks simulation even when NODE_ENV is unset/misconfigured, and one-time STARTER trial (trial_used_at) rejects subsequent trial requests', async () => {
  await bindTestDb();
  const { ownerToken } = await seedFase6Fixture();

  await withServer(async (baseUrl) => {
    // 1. Verify isProductionEnvironment() blocks paid simulation when RAILWAY_ENVIRONMENT=production even if NODE_ENV='test'
    const prevRailwayEnv = process.env.RAILWAY_ENVIRONMENT;
    const prevJwtSecret = process.env.JWT_SECRET;
    try {
      process.env.RAILWAY_ENVIRONMENT = 'production';
      process.env.JWT_SECRET = prevJwtSecret || 'khaeflow-test-only-jwt-secret-key-not-for-prod-32c';
      const simBlockedRes = await fetch(`${baseUrl}/api/auth/subscription/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        },
        body: JSON.stringify({
          tier: 'BUSINESS',
          billingMonths: 1,
          paymentMethod: 'QRIS',
          simulate: true
        })
      });
      assert.equal(simBlockedRes.status, 403);
      const simBlockedBody = (await simBlockedRes.json()) as { code?: string };
      assert.equal(simBlockedBody.code, 'SIMULATION_DISABLED_IN_PRODUCTION');
    } finally {
      if (prevRailwayEnv === undefined) {
        delete process.env.RAILWAY_ENVIRONMENT;
      } else {
        process.env.RAILWAY_ENVIRONMENT = prevRailwayEnv;
      }
      if (prevJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = prevJwtSecret;
      }
    }

    // 2. First STARTER 7-day trial activation on tenant-f6-ops succeeds and records trial_used_at
    const firstTrialRes = await fetch(`${baseUrl}/api/auth/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        tier: 'STARTER',
        billingMonths: 1,
        paymentMethod: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(firstTrialRes.status, 200);
    const firstTrialBody = (await firstTrialRes.json()) as {
      success: boolean;
      tenant: { subscription: { tier: string; status: string; trialUsedAt?: string | null } };
    };
    assert.equal(firstTrialBody.success, true);
    assert.equal(firstTrialBody.tenant.subscription.tier, 'STARTER');
    assert.equal(firstTrialBody.tenant.subscription.status, 'TRIAL');
    assert.ok(firstTrialBody.tenant.subscription.trialUsedAt, 'trialUsedAt must be set on first STARTER trial');

    // 3. Downgrade to FREE_TRIAL (Paket Free), then attempt a second STARTER trial -> must be rejected with 403 STARTER_TRIAL_ALREADY_USED
    const switchFreeRes = await fetch(`${baseUrl}/api/auth/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        tier: 'FREE_TRIAL',
        billingMonths: 1,
        paymentMethod: 'FREE_TRIAL'
      })
    });
    assert.equal(switchFreeRes.status, 200);

    const secondTrialRes = await fetch(`${baseUrl}/api/auth/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify({
        tier: 'STARTER',
        billingMonths: 1,
        paymentMethod: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(secondTrialRes.status, 403, 'Second STARTER trial request must be rejected with 403');
    const secondTrialBody = (await secondTrialRes.json()) as { code?: string; error?: string };
    assert.equal(secondTrialBody.code, 'STARTER_TRIAL_ALREADY_USED');
  });
});

test('FASE 7 — Startup & db:check fail when DB role has rolbypassrls=true or superuser, and pass for non-superuser NOBYPASSRLS role', async () => {
  await bindTestDb();
  const { checkDatabaseRoleRlsSecurity, verifyDatabaseConnectivity } = await import('../db');
  const { evaluateDbRoleRlsRow } = await import('../db/check');

  // 1. Unit test evaluateDbRoleRlsRow used by npm run db:check
  const superRoleEval = evaluateDbRoleRlsRow({
    rolname: 'postgres',
    rolsuper: true,
    rolbypassrls: true
  });
  assert.equal(superRoleEval.safe, false);
  assert.match(superRoleEval.error || '', /SUPERUSER.*BYPASSRLS/);

  const bypassOnlyEval = evaluateDbRoleRlsRow({
    rolname: 'neondb_owner',
    rolsuper: false,
    rolbypassrls: true
  });
  assert.equal(bypassOnlyEval.safe, false);
  assert.match(bypassOnlyEval.error || '', /BYPASSRLS/);

  const appRoleEval = evaluateDbRoleRlsRow({
    rolname: 'khaeflow_app',
    rolsuper: false,
    rolbypassrls: false
  });
  assert.equal(appRoleEval.safe, true);

  // 2. Integration test against PGlite: default connection role is superuser -> fails when enforceRoleSecurity=true
  const defaultRoleCheck = await checkDatabaseRoleRlsSecurity();
  assert.equal(defaultRoleCheck.safe, false, 'Default PGlite superuser must fail RLS role security check');
  const enforcedHealthFail = await verifyDatabaseConnectivity({ enforceRoleSecurity: true });
  assert.equal(enforcedHealthFail.healthy, false, 'verifyDatabaseConnectivity({ enforceRoleSecurity: true }) must fail on superuser/bypassrls role');

  // 3. Inside a transaction with SET LOCAL ROLE rls_tester (NOSUPERUSER NOBYPASSRLS), checkDatabaseRoleRlsSecurity passes!
  await withSystemTransaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE rls_tester;`);
    const appRoleCheck = await checkDatabaseRoleRlsSecurity(tx as any);
    assert.equal(appRoleCheck.safe, true, 'Non-superuser NOBYPASSRLS role rls_tester must pass checkDatabaseRoleRlsSecurity');
    assert.equal(appRoleCheck.roleName, 'rls_tester');
    assert.equal(appRoleCheck.isSuperuser, false);
    assert.equal(appRoleCheck.hasBypassRls, false);
  });
});

test('FASE 7 — Tenant deletion and db:reset work with append-only audit triggers via controlled transaction-local bypass while direct DELETE/UPDATE remains blocked', async () => {
  await bindTestDb();
  const { superAdminToken } = await seedFase6Fixture();

  // Seed audit_logs and transaction_audit_trails for tenant-f6-ops
  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.auditLogs).values({
      id: 'aud-del-test-1',
      tenantId: 'tenant-f6-ops',
      action: 'SENSITIVE_TEST_OP',
      category: 'SECURITY',
      performedBy: 'usr-f6-owner',
      details: 'Audit row prior to tenant deletion',
      timestamp: new Date()
    });
    await tx.insert(schema.transactionAuditTrails).values({
      id: 'txaud-del-test-1',
      tenantId: 'tenant-f6-ops',
      outletId: 'outlet-f6-1',
      transactionId: 'ord-del-1',
      transactionType: 'SALE',
      transactionNumber: 'INV-DEL-001',
      userId: 'usr-f6-owner',
      userName: 'Owner Ops',
      userRole: 'OWNER',
      activityType: 'VOID',
      reason: 'Void before tenant delete',
      requestId: 'req-del-1'
    });
  });

  // 1. Direct DELETE without controlled bypass app.allow_audit_purge='on' is blocked by trigger
  await assert.rejects(
    async () => {
      await withSystemTransaction(async (tx) => {
        await tx.delete(schema.auditLogs).where(eq(schema.auditLogs.tenantId, 'tenant-f6-ops'));
      });
    },
    (err: unknown) => {
      const msg = String(
        (err as { cause?: { message?: string }; message?: string })?.cause?.message ||
          (err as Error)?.message ||
          ''
      );
      return /append-only|app\.allow_audit_purge/i.test(msg);
    }
  );

  // 2. Super Admin DELETE /api/superadmin/tenants/:tenantId succeeds using controlled transaction-local bypass
  await withServer(async (baseUrl) => {
    const delRes = await fetch(`${baseUrl}/api/superadmin/tenants/tenant-f6-ops`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({
        reason: 'Uji penghapusan tenant dengan trigger append-only'
      })
    });
    assert.equal(delRes.status, 200, 'Super Admin tenant deletion must succeed with controlled trigger bypass');

    // 3. Re-seed and test Super Admin POST /api/superadmin/reset-database (equivalent to db:reset controlled bypass)
    await seedFase6Fixture();
    const prevAllowReset = process.env.ALLOW_DB_RESET;
    try {
      process.env.ALLOW_DB_RESET = 'true';
      const resetRes = await fetch(`${baseUrl}/api/superadmin/reset-database`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superAdminToken}`
        },
        body: JSON.stringify({
          password: 'SuperFase6Strong#2026',
          confirmName: 'Super Admin Ops'
        })
      });
      assert.equal(resetRes.status, 200, 'Super Admin database reset must succeed with controlled trigger bypass');
    } finally {
      if (prevAllowReset === undefined) {
        delete process.env.ALLOW_DB_RESET;
      } else {
        process.env.ALLOW_DB_RESET = prevAllowReset;
      }
    }
  });
});

test('FASE 7 — E2E Cashier Screen Lock (Offline PBKDF2 PIN + 12h expiry + 5 failed attempts lockout), Checkout & Offline Sync (deviceId, sequence gap, time drift, NEEDS_REVIEW price discrepancy)', async () => {
  await bindTestDb();
  await seedFase6Fixture();

  // Seed a product and open shift for tenant-f6-ops
  await withSystemTransaction(async (tx) => {
    await tx.insert(schema.products).values({
      id: 'prod-f7-kopi',
      tenantId: 'tenant-f6-ops',
      outletId: 'outlet-f6-1',
      name: 'Kopi Susu Gula Aren',
      category: 'Coffee',
      basePrice: '20000',
      variants: [],
      modifiers: [],
      isAvailable: true
    });
  });

  const { repo } = await import('../../services/store');
  const { resetDeviceSequenceForTesting } = await import('../../services/store/storage');
  const { resetVerifyPinRateLimit } = await import('../routes/auth');
  resetVerifyPinRateLimit();
  resetDeviceSequenceForTesting();

  const originalFetch = globalThis.fetch;
  const originalNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const setNavigatorOnline = (online: boolean) => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: online, userAgent: 'Khaeflow-E2E-Test' },
      configurable: true,
      writable: true
    });
  };

  await withServer(async (baseUrl) => {
    try {
      globalThis.fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input.url;
        if (typeof url === 'string' && url.startsWith('/api/')) {
          return originalFetch(`${baseUrl}${url}`, init);
        }
        return originalFetch(input, init);
      }) as typeof fetch;

      // 1. Online login as cashier & provision offline PIN at shift start
      setNavigatorOnline(true);
      const loginRes = await repo.login('baristaops@gmail.com', 'StaffFase6Strong#2026');
      assert.equal(loginRes.success, true, 'Cashier online login must succeed');
      await repo.syncWithCloud({ minIntervalMs: 0 });

      const baseNowMs = Date.now();
      const provisionRes = await repo.provisionOfflinePin('9876', { nowMs: baseNowMs });
      assert.equal(provisionRes.success, true, 'Provisioning offline PIN while online at shift start must succeed');

      // Open shift for cashier
      const shift = repo.openShift(200000);
      assert.equal(shift.status, 'OPEN');
      await repo.syncOutbox();

      // 2. Switch to OFFLINE mode -> verify screen lock with PBKDF2 PIN in IndexedDB
      setNavigatorOnline(false);

      const offlineUnlockOk = await repo.unlockCashierWithPin('9876', {
        nowMs: baseNowMs + 2 * 60 * 60 * 1000 // +2 hours (within 12h TTL)
      });
      assert.equal(offlineUnlockOk.success, true, 'Offline PIN unlock must succeed within 12 hours');
      assert.equal(offlineUnlockOk.offlineVerified, true);

      // 3. Test 12-hour expiration: at +12h 1m, offline unlock must fail and force re-login
      const expiredAttempt = await repo.unlockCashierWithPin('9876', {
        nowMs: baseNowMs + 12 * 60 * 60 * 1000 + 60_000
      });
      assert.equal(expiredAttempt.success, false, 'Offline PIN unlock after 12 hours must fail');
      assert.equal(expiredAttempt.forcedLogout, true, 'Expired offline PIN must force re-login');
      assert.equal(repo.getCurrentUser(), null, 'User session must be logged out on 12h PIN expiry');

      // 4. Re-login online, re-provision PIN, then go offline and test 5 failed attempts -> forced logout
      setNavigatorOnline(true);
      const reloginRes = await repo.login('baristaops@gmail.com', 'StaffFase6Strong#2026');
      assert.equal(reloginRes.success, true);
      await repo.syncWithCloud({ minIntervalMs: 0 });
      await repo.provisionOfflinePin('9876', { nowMs: baseNowMs });

      setNavigatorOnline(false);
      for (let attempt = 1; attempt <= 4; attempt++) {
        const failRes = await repo.unlockCashierWithPin('0000', { nowMs: baseNowMs + 1000 });
        assert.equal(failRes.success, false);
        assert.equal(failRes.forcedLogout, false);
        assert.equal(failRes.remainingAttempts, 5 - attempt);
        assert.ok(repo.getCurrentUser(), `Session must remain active on failed attempt #${attempt}`);
      }
      const fifthFailRes = await repo.unlockCashierWithPin('0000', { nowMs: baseNowMs + 2000 });
      assert.equal(fifthFailRes.success, false);
      assert.equal(fifthFailRes.forcedLogout, true, '5th failed offline PIN attempt must force logout');
      assert.equal(repo.getCurrentUser(), null, 'User session must be cleared after 5th wrong offline PIN');

      // 5. Re-login online, open/resume shift, then go offline to create offline orders with deviceId & deviceSequence
      setNavigatorOnline(true);
      await repo.login('baristaops@gmail.com', 'StaffFase6Strong#2026');
      await repo.syncWithCloud({ minIntervalMs: 0 });
      resetDeviceSequenceForTesting('tenant-f6-ops');

      setNavigatorOnline(false);
      // Offline Order #1 (deviceSequence = 1, normal price Rp 20.000 + 10% tax = Rp 22.000)
      const order1 = repo.checkoutOrder({
        outletId: 'outlet-f6-1',
        employeeId: 'usr-f6-staff',
        employeeName: 'Barista Ops',
        shiftId: shift.id,
        orderType: 'DINE_IN',
        items: [
          {
            id: 'itm-f7-1',
            productId: 'prod-f7-kopi',
            productName: 'Kopi Susu Gula Aren',
            basePrice: 20000,
            unitPrice: 20000,
            selectedModifiers: [],
            quantity: 1,
            itemTotal: 20000,
            itemHPP: 0
          }
        ],
        subtotal: 20000,
        discountAmount: 0,
        taxAmount: 2000,
        serviceChargeAmount: 0,
        totalAmount: 22000,
        totalHPP: 0,
        netProfit: 22000,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        cashGiven: 22000,
        cashChange: 0
      });
      assert.ok(order1.deviceId, 'Offline order must include deviceId');
      assert.equal(order1.deviceSequence, 1, 'First offline order on device must have deviceSequence = 1');
      assert.equal(order1.isOfflineCreated, true);

      // Simulate server catalog price change while cashier device is still offline (Rp 20.000 -> Rp 25.000)
      await withSystemTransaction(async (tx) => {
        await tx
          .update(schema.products)
          .set({ basePrice: '25000' })
          .where(eq(schema.products.id, 'prod-f7-kopi'));
      });

      // Offline Order #2 created with a sequence gap (deviceSequence = 3, skipping 2),
      // 2-hour clock drift in createdAt, AND old offline price (Rp 20.000 vs server Rp 25.000)
      const twoHoursAgoIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const order2 = repo.checkoutOrder({
        outletId: 'outlet-f6-1',
        employeeId: 'usr-f6-staff',
        employeeName: 'Barista Ops',
        shiftId: shift.id,
        orderType: 'TAKE_AWAY',
        deviceId: order1.deviceId,
        deviceSequence: 3, // Intentional gap (skips 2)
        items: [
          {
            id: 'itm-f7-2',
            productId: 'prod-f7-kopi',
            productName: 'Kopi Susu Gula Aren',
            basePrice: 20000,
            unitPrice: 20000,
            selectedModifiers: [],
            quantity: 1,
            itemTotal: 20000,
            itemHPP: 0
          }
        ],
        subtotal: 20000,
        discountAmount: 0,
        taxAmount: 2000,
        serviceChargeAmount: 0,
        totalAmount: 22000,
        totalHPP: 0,
        netProfit: 22000,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        cashGiven: 22000,
        cashChange: 0
      });
      // Override createdAt in outbox payload to simulate 2-hour device clock drift
      const outboxItems = repo.getOutboxItems();
      const obxOrder2 = outboxItems.find((i) => i.id === `obx_${order2.id}`);
      assert.ok(obxOrder2);
      (obxOrder2.payload as any).createdAt = twoHoursAgoIso;

      // 6. Reconnect online and sync outbox to server
      setNavigatorOnline(true);
      await repo.syncOutbox();
      assert.equal(repo.getUnsyncedOutboxCount(), 0, 'All offline orders must sync without rejection');

      // 7. Verify server persisted receivedAt, deviceId, deviceSequence, sequenceGap, timeDriftFlagged, and NEEDS_REVIEW status
      const dbOrders = await withSystemTransaction(async (tx) => {
        return tx
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.tenantId, 'tenant-f6-ops'));
      });
      const dbOrd1 = dbOrders.find((o) => o.id === order1.id);
      const dbOrd2 = dbOrders.find((o) => o.id === order2.id);
      assert.ok(dbOrd1, 'Offline order 1 must be persisted in PostgreSQL');
      assert.ok(dbOrd2, 'Offline order 2 must be persisted in PostgreSQL');

      assert.equal(dbOrd1.deviceId, order1.deviceId);
      assert.equal(dbOrd1.deviceSequence, 1);
      assert.ok(dbOrd1.receivedAt, 'Server must record receivedAt timestamp');
      assert.equal(dbOrd1.transactionStatus, 'NEEDS_REVIEW', 'Order 1 with stale offline price must be accepted as NEEDS_REVIEW');

      const flags2 = dbOrd2.syncFlags as any;
      assert.equal(dbOrd2.deviceId, order1.deviceId);
      assert.equal(dbOrd2.deviceSequence, 3);
      assert.ok(dbOrd2.receivedAt);
      assert.equal(dbOrd2.transactionStatus, 'NEEDS_REVIEW');
      assert.equal(flags2?.sequenceGap, true, 'Server must flag sequence gap (expected 2, received 3)');
      assert.equal(flags2?.expectedSequence, 2);
      assert.equal(flags2?.receivedSequence, 3);
      assert.equal(flags2?.timeDriftFlagged, true, 'Server must flag >15m time drift');
      assert.ok(flags2?.timeDriftSeconds >= 7000);
      assert.equal(flags2?.quarantined, true);

      // 8. Verify structurally broken order payload (e.g., negative quantity) is STILL rejected with 400
      const cashToken = (await import('../../services/authApi')).authApi.getToken();
      const malformedRes = await originalFetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cashToken}`
        },
        body: JSON.stringify({
          items: [
            {
              id: 'obx_malformed_struct',
              tenantId: 'tenant-f6-ops',
              type: 'ORDER',
              payload: {
                id: 'ord_malformed_struct',
                tenantId: 'tenant-f6-ops',
                outletId: 'outlet-f6-1',
                items: [] // Structurally invalid empty items array
              }
            }
          ]
        })
      });
      assert.equal(malformedRes.status, 400, 'Structurally malformed order must still be rejected with 400');
    } finally {
      globalThis.fetch = originalFetch;
      if (originalNavigatorDesc) {
        Object.defineProperty(globalThis, 'navigator', originalNavigatorDesc);
      }
    }
  });
});

test('Email & Indonesian Phone Normalization — allows @yahoo.com, @icloud.com, custom business domains (owner@kopisenja.id), normalizes email lowercase, and normalizes 08... to 628... (10-15 digits)', async () => {
  await bindTestDb();
  await seedFase6Fixture();

  const { validateOfficialGoogleEmail } = await import('../utils/googleEmailValidator');
  const { normalizeIndonesianPhone, validateNormalizedIndonesianPhone } = await import(
    '../validation/schemas'
  );

  // 1. Verify non-Gmail domains (@yahoo.com, @icloud.com, custom business domain owner@kopisenja.id) and .trim().toLowerCase()
  const yahooCheck = await validateOfficialGoogleEmail('  Budi.Kopi@Yahoo.COM  ');
  assert.equal(yahooCheck.valid, true);
  assert.equal(yahooCheck.normalizedEmail, 'budi.kopi@yahoo.com');

  const icloudCheck = await validateOfficialGoogleEmail('Sari_Barista@iCloud.com');
  assert.equal(icloudCheck.valid, true);
  assert.equal(icloudCheck.normalizedEmail, 'sari_barista@icloud.com');

  const customDomainCheck = await validateOfficialGoogleEmail('  Owner@KopiSenja.ID ');
  assert.equal(customDomainCheck.valid, true);
  assert.equal(customDomainCheck.normalizedEmail, 'owner@kopisenja.id');

  // 2. Verify Indonesian phone normalization (strips spaces, -, + and converts 08... to 628...) and 10-15 digits rule
  assert.equal(normalizeIndonesianPhone('0812-3456-7899'), '6281234567899');
  assert.equal(normalizeIndonesianPhone('+62 812-3456-7899'), '6281234567899');
  assert.equal(validateNormalizedIndonesianPhone('0812 3456 7899').valid, true);
  assert.equal(validateNormalizedIndonesianPhone('0812-123').valid, false, '<10 digits must fail');
  assert.equal(
    validateNormalizedIndonesianPhone('08123456789012345').valid,
    false,
    '>15 digits must fail'
  );
  assert.equal(
    validateNormalizedIndonesianPhone('0812-ABCD-7890').valid,
    false,
    'Non-digit characters must fail'
  );

  // 3. End-to-end registration & login with custom domain (Owner@KopiSenja.ID) and formatted phone (0812-3456-7899)
  await withServer(async (baseUrl) => {
    const regCustomRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Senja Owner',
        businessName: 'Kopi Senja',
        email: '  Owner@KopiSenja.ID  ',
        phone: '0812-3456-7899',
        password: 'SenjaStrongPassword#2026',
        outletName: 'Cabang Senja',
        outletAddress: 'Jl. Senja No. 1',
        tier: 'FREE_TRIAL',
        billingMode: 'TRIAL'
      })
    });
    assert.equal(regCustomRes.status, 201, 'Custom business domain owner@kopisenja.id must succeed');
    const regCustomBody = (await regCustomRes.json()) as {
      user: { email: string; phone: string };
      outlet: { phone: string };
    };
    assert.equal(regCustomBody.user.email, 'owner@kopisenja.id');
    assert.equal(regCustomBody.user.phone, '6281234567899');
    assert.equal(regCustomBody.outlet.phone, '6281234567899');

    // Duplicate email with different uppercase/lowercase must be rejected with 409
    const dupEmailRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Senja Dup Email',
        businessName: 'Kopi Senja 2',
        email: 'OWNER@kopisenja.id',
        phone: '0813-9999-8888',
        password: 'SenjaStrongPassword#2026',
        outletName: 'Cabang 2',
        outletAddress: 'Jl. Senja No. 2'
      })
    });
    assert.equal(dupEmailRes.status, 409, 'Case-insensitive duplicate email must be rejected with 409');

    // Duplicate phone in different format (+62 812 3456 7899 vs 0812-3456-7899) must be rejected with 409
    const dupPhoneRes = await fetch(`${baseUrl}/api/auth/register-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Senja Dup Phone',
        businessName: 'Kopi Senja 3',
        email: 'owner2@yahoo.com',
        phone: '+62 812 3456 7899',
        password: 'SenjaStrongPassword#2026',
        outletName: 'Cabang 3',
        outletAddress: 'Jl. Senja No. 3'
      })
    });
    assert.equal(dupPhoneRes.status, 409, 'Normalized duplicate phone must be rejected with 409');

    // Login works with uppercase email or 08... phone format
    const loginUpperRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: '  OWNER@KOPISENJA.ID ',
        password: 'SenjaStrongPassword#2026'
      })
    });
    assert.equal(loginUpperRes.status, 200, 'Login with uppercase email must succeed');

    const loginPhoneRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrPhone: '0812-3456-7899',
        password: 'SenjaStrongPassword#2026'
      })
    });
    assert.equal(loginPhoneRes.status, 200, 'Login with unnormalized 08... phone format must succeed');
  });
});


